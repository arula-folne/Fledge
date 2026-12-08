//! Fledge-managed Temurin JDKs (ports `packages/core/src/java/JavaManager.ts`).

use crate::concurrency::ConcurrencyGate;
use crate::concurrency::GateClass;
use crate::download::{content_http_client, stream_download_to_file};
use crate::error::{CoreError, CoreResult};
use crate::paths::PathLayout;
use crate::minecraft::meta::{fetch_version_json, java_major_of};
use crate::progress::{EventBus, ProgressEvent};
use crate::thread_priority::BelowNormalPriority;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::json;
use std::collections::HashMap;
use std::fs;
use std::io::copy;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Instant;

pub const JAVA_MANAGED_MAJORS: [u32; 4] = [25, 21, 17, 8];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeView {
    pub major: u32,
    pub installed: bool,
    pub java_path: Option<String>,
    pub display_path: String,
    pub install_dir: String,
    pub removable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaVerifyResult {
    pub ok: bool,
    pub major: u32,
    pub detail: String,
    pub detected_major: Option<u32>,
}

/// 版の JSON が取れないとき（オフライン等）の推定。`1.20.5-rc1` や `24w14a` も扱う。
/// 16 指定の版（1.17 系）は 17 で動くので 17 を返す。
pub fn required_java_major(minecraft_version: &str) -> u32 {
    fn leading(part: Option<&str>) -> Option<u32> {
        let digits: String = part?.chars().take_while(|c| c.is_ascii_digit()).collect();
        digits.parse().ok()
    }

    if let Some((year, week)) = snapshot_year_week(minecraft_version) {
        return match (year, week) {
            (..=20, _) | (21, ..=18) => 8,
            (21..=23, _) | (24, ..=13) => 17,
            (24 | 25, _) => 21,
            _ => 25,
        };
    }

    let mut parts = minecraft_version.split('.');
    // a1.x / b1.x / rd- / c0.x / inf- などの旧版は数字で始まらない
    let Some(major) = leading(parts.next()) else {
        return 8;
    };
    let minor = leading(parts.next()).unwrap_or(0);
    let patch = leading(parts.next()).unwrap_or(0);
    if major >= 26 {
        return 25;
    }
    if major != 1 {
        return 21;
    }
    match (minor, patch) {
        (..=16, _) => 8,
        (17..=19, _) | (20, ..=4) => 17,
        _ => 21,
    }
}

/// `24w14a` / `20w14infinite` → (24, 14)
fn snapshot_year_week(version: &str) -> Option<(u32, u32)> {
    let bytes = version.as_bytes();
    if bytes.len() < 5 || bytes[2] != b'w' {
        return None;
    }
    let year = version.get(..2)?.parse().ok()?;
    let week = version.get(3..5)?.parse().ok()?;
    Some((year, week))
}

pub struct JavaManager {
    concurrency: Arc<ConcurrencyGate>,
    layout: PathLayout,
    events: Arc<EventBus>,
    path_memo: Mutex<HashMap<u32, String>>,
    inflight: Mutex<HashMap<u32, ()>>,
}

impl JavaManager {
    pub fn new(
        layout: PathLayout,
        events: Arc<EventBus>,
        concurrency: Arc<ConcurrencyGate>,
    ) -> Self {
        Self {
            layout,
            events,
            concurrency,
            path_memo: Mutex::new(HashMap::new()),
            inflight: Mutex::new(HashMap::new()),
        }
    }

    pub fn install_dir(&self, major: u32) -> PathBuf {
        PathBuf::from(&self.layout.java).join(format!("java{major}"))
    }

    fn marker_path(&self, major: u32) -> PathBuf {
        self.install_dir(major).join(".fledge-java")
    }

    fn legacy_install_dir(&self, major: u32) -> PathBuf {
        PathBuf::from(&self.layout.root)
            .join("Data")
            .join("Java")
            .join(format!("temurin-{major}"))
    }

    fn legacy_marker_path(&self, major: u32) -> PathBuf {
        PathBuf::from(&self.layout.root)
            .join("Data")
            .join("Java")
            .join(format!("java-{major}.path"))
    }

    pub fn list_runtimes(&self) -> CoreResult<Vec<JavaRuntimeView>> {
        fs::create_dir_all(&self.layout.java)?;
        let mut views = Vec::new();
        for major in JAVA_MANAGED_MAJORS {
            views.push(self.get_runtime_view(major)?);
        }
        Ok(views)
    }

    pub fn get_runtime_view(&self, major: u32) -> CoreResult<JavaRuntimeView> {
        let install_dir = self.install_dir(major);
        let _ = self.maybe_flatten_existing(major);
        let detected = self.detect_managed_java(major)?;
        let leftover = install_dir.exists()
            || self.legacy_install_dir(major).exists()
            || self.legacy_marker_path(major).exists();
        let display_path = detected
            .as_ref()
            .and_then(|p| Path::new(p).parent().map(|d| d.to_string_lossy().into_owned()))
            .unwrap_or_else(|| install_dir.to_string_lossy().into_owned());
        Ok(JavaRuntimeView {
            major,
            installed: detected.is_some(),
            java_path: detected,
            display_path,
            install_dir: install_dir.to_string_lossy().into_owned(),
            removable: leftover,
        })
    }

    pub async fn install(&self, major: u32) -> CoreResult<JavaRuntimeView> {
        self.ensure_managed_major(major)?;
        self.begin_exclusive(major)?;
        let result = self
            .download_and_link(major, &format!("java-install-{major}"), false)
            .await;
        self.end_exclusive(major);
        result?;
        self.get_runtime_view(major)
    }

    pub async fn reinstall(&self, major: u32) -> CoreResult<JavaRuntimeView> {
        self.ensure_managed_major(major)?;
        self.begin_exclusive(major)?;
        let result = self
            .download_and_link(major, &format!("java-reinstall-{major}"), true)
            .await;
        self.end_exclusive(major);
        result?;
        self.get_runtime_view(major)
    }

    pub async fn uninstall(&self, major: u32) -> CoreResult<JavaRuntimeView> {
        self.ensure_managed_major(major)?;
        self.begin_exclusive(major)?;
        self.remove_managed(major);
        self.end_exclusive(major);
        self.get_runtime_view(major)
    }

    fn remove_managed(&self, major: u32) {
        self.path_memo.lock().remove(&major);
        let targets = [
            self.install_dir(major),
            self.legacy_install_dir(major),
            self.legacy_marker_path(major),
            PathBuf::from(&self.layout.temp).join(format!("temurin-{major}.zip")),
        ];
        for target in targets {
            let _ = fs::remove_dir_all(&target);
            let _ = fs::remove_file(&target);
        }
    }

    pub fn verify(&self, major: u32) -> CoreResult<JavaVerifyResult> {
        self.ensure_managed_major(major)?;
        let Some(java_path) = self.detect_managed_java(major)? else {
            return Ok(JavaVerifyResult {
                ok: false,
                major,
                detail: "not_installed".into(),
                detected_major: None,
            });
        };
        match self.run_java_version(&java_path) {
            Ok(output) => {
                let detected = parse_major(&output);
                if detected == Some(major) {
                    Ok(JavaVerifyResult {
                        ok: true,
                        major,
                        detail: "ok".into(),
                        detected_major: detected,
                    })
                } else {
                    Ok(JavaVerifyResult {
                        ok: false,
                        major,
                        detail: "version_mismatch".into(),
                        detected_major: detected,
                    })
                }
            }
            Err(_) => Ok(JavaVerifyResult {
                ok: false,
                major,
                detail: "exec_failed".into(),
                detected_major: None,
            }),
        }
    }

    pub async fn ensure_java(&self, minecraft_version: &str, session_id: &str) -> CoreResult<String> {
        let needed = self.resolve_required_major(minecraft_version).await;
        let major = self.to_managed_major(needed);
        if let Some(path) = self.detect_managed_java(major)? {
            tracing::info!("Using Fledge-managed Java {major}: {path}");
            return Ok(path);
        }
        tracing::info!("Fledge Java {major} not found. Installing…");
        self.begin_exclusive(major)?;
        let result = self.download_and_link(major, session_id, false).await;
        self.end_exclusive(major);
        result?;
        self.detect_managed_java(major)?
            .ok_or_else(|| {
                CoreError::msg(format!(
                    "Java {major} install finished but java.exe was not found"
                ))
            })
    }

    /// 版の JSON にある `javaVersion.majorVersion` が正。初回セットアップではまだ手元に無いので
    /// Mojang から取る（インストール側と同じ取得を共有する）。取れないときだけ版番号から推定。
    async fn resolve_required_major(&self, minecraft_version: &str) -> u32 {
        let json_path = PathBuf::from(&self.layout.minecraft)
            .join("versions")
            .join(minecraft_version)
            .join(format!("{minecraft_version}.json"));
        let local = fs::read_to_string(json_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok());
        if let Some(major) = local.as_ref().and_then(java_major_of) {
            return major;
        }
        match fetch_version_json(minecraft_version).await {
            Ok(json) => {
                if let Some(major) = java_major_of(&json) {
                    return major;
                }
            }
            Err(err) => {
                tracing::warn!(error = %err, %minecraft_version, "version JSON unavailable; guessing Java major");
            }
        }
        required_java_major(minecraft_version)
    }

    fn to_managed_major(&self, major: u32) -> u32 {
        if JAVA_MANAGED_MAJORS.contains(&major) {
            return major;
        }
        let mut ascending = JAVA_MANAGED_MAJORS;
        ascending.sort();
        ascending
            .into_iter()
            .find(|m| *m >= major)
            .unwrap_or(*ascending.last().unwrap())
    }

    fn ensure_managed_major(&self, major: u32) -> CoreResult<()> {
        if JAVA_MANAGED_MAJORS.contains(&major) {
            Ok(())
        } else {
            Err(CoreError::msg("Unsupported Java major"))
        }
    }

    fn begin_exclusive(&self, major: u32) -> CoreResult<()> {
        let mut guard = self.inflight.lock();
        if guard.contains_key(&major) {
            return Err(CoreError::msg("settings.java.busy"));
        }
        guard.insert(major, ());
        Ok(())
    }

    fn end_exclusive(&self, major: u32) {
        self.inflight.lock().remove(&major);
    }

    async fn download_and_link(
        &self,
        major: u32,
        session_id: &str,
        force: bool,
    ) -> CoreResult<()> {
        if !force {
            if self.detect_managed_java(major)?.is_some() {
                return Ok(());
            }
        }
        let job_id = uuid::Uuid::new_v4().to_string();
        self.emit_java_progress(
            session_id,
            &job_id,
            0.0,
            1.0,
            "settings.java.downloading",
            Some("running"),
            force,
            major,
        );

        if force {
            self.path_memo.lock().remove(&major);
            let _ = fs::remove_dir_all(self.install_dir(major));
        }

        let java_home = self
            .download_temurin(major, session_id, &job_id)
            .await?;
        fs::create_dir_all(self.install_dir(major))?;
        fs::write(self.marker_path(major), &java_home)?;
        self.path_memo.lock().insert(major, java_home);
        self.emit_java_progress(
            session_id,
            &job_id,
            1.0,
            1.0,
            "settings.java.downloading",
            Some("completed"),
            force,
            major,
        );
        Ok(())
    }

    fn emit_java_progress(
        &self,
        session_id: &str,
        job_id: &str,
        current: f64,
        total: f64,
        message_key: &str,
        status: Option<&str>,
        force: bool,
        major: u32,
    ) {
        let percent = if total > 0.0 {
            Some((current / total) * 100.0)
        } else {
            None
        };
        self.events.emit_progress(ProgressEvent {
            scope: "transfer".into(),
            kind: Some("java".into()),
            session_id: Some(session_id.into()),
            job_id: Some(job_id.into()),
            current,
            total,
            percent,
            bytes_per_second: None,
            message_key: Some(message_key.into()),
            status: status.map(|s| s.into()),
            meta: Some(json!({
              "major": major,
              "action": if force { "reinstall" } else { "install" }
            })),
        });
    }

    async fn download_temurin(
        &self,
        major: u32,
        session_id: &str,
        job_id: &str,
    ) -> CoreResult<String> {
        let dest_zip = PathBuf::from(&self.layout.temp).join(format!("temurin-{major}.zip"));
        let dest_dir = self.install_dir(major);
        fs::create_dir_all(&self.layout.temp)?;

        // 起動に必要なのは JRE だけ（JDK の 1/3〜1/4 のサイズ）。JRE が無い版だけ JDK
        let mut downloaded = Err(CoreError::msg("no Temurin image"));
        for image in ["jre", "jdk"] {
            let api = format!(
                "https://api.adoptium.net/v3/binary/latest/{major}/ga/windows/x64/{image}/hotspot/normal/eclipse?project=jdk"
            );
            downloaded = self
                .download_temurin_archive(&api, &dest_zip, major, session_id, job_id)
                .await;
            if downloaded.is_ok() {
                break;
            }
            tracing::warn!("Temurin {major} {image} download failed, trying next image");
        }
        downloaded?;

        self.emit_java_progress(
            session_id,
            job_id,
            1.0,
            1.0,
            "settings.java.extracting",
            Some("running"),
            false,
            major,
        );

        let dest_zip_bg = dest_zip.clone();
        let dest_dir_bg = dest_dir.clone();
        let _io = self.concurrency.acquire_io(GateClass::Interactive).await;
        tokio::task::spawn_blocking(move || {
            let _priority = BelowNormalPriority::enter();
            let _ = fs::remove_dir_all(&dest_dir_bg);
            fs::create_dir_all(&dest_dir_bg)?;
            let result = extract_zip(&dest_zip_bg, &dest_dir_bg);
            let _ = fs::remove_file(&dest_zip_bg);
            result
        })
        .await
        .map_err(|e| CoreError::msg(e.to_string()))??;
        drop(_io);

        let version_label = self.flatten_jdk_layout(&dest_dir)?;
        let java_exe = dest_dir.join("bin").join("java.exe");
        let resolved = if java_exe.is_file() {
            java_exe
        } else {
            find_java_exe(&dest_dir).ok_or_else(|| {
                CoreError::msg(format!(
                    "Java {major} archive extracted but java.exe was not found"
                ))
            })?
        };
        let version = version_label
            .or_else(|| read_jdk_release_version(&dest_dir))
            .unwrap_or_else(|| {
                resolved
                    .parent()
                    .and_then(|p| p.parent())
                    .map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned())
                    .unwrap_or_else(|| major.to_string())
            });
        write_version_doc(&dest_dir, &version, major)?;
        Ok(resolved.to_string_lossy().into_owned())
    }

    async fn download_temurin_archive(
        &self,
        api: &str,
        dest_zip: &Path,
        major: u32,
        session_id: &str,
        job_id: &str,
    ) -> CoreResult<()> {
        let events = Arc::clone(&self.events);
        let session_id_owned = session_id.to_string();
        let job_id_owned = job_id.to_string();
        let mut last_emit = Instant::now();
        stream_download_to_file(
            content_http_client(),
            api,
            dest_zip,
            None,
            Some(&self.concurrency),
            GateClass::Interactive,
            |current, total| {
                if last_emit.elapsed().as_millis() < 200 && current + 1 < total {
                    return;
                }
                last_emit = Instant::now();
                events.emit_progress(ProgressEvent {
                    scope: "transfer".into(),
                    kind: Some("java".into()),
                    session_id: Some(session_id_owned.clone()),
                    job_id: Some(job_id_owned.clone()),
                    current: current as f64,
                    total: total.max(1) as f64,
                    percent: Some((current as f64 / total.max(1) as f64) * 100.0),
                    bytes_per_second: None,
                    message_key: Some("settings.java.downloading".into()),
                    status: Some("running".into()),
                    meta: Some(json!({
                      "major": major,
                      "action": "install"
                    })),
                });
            },
        )
        .await
    }

    fn detect_managed_java(&self, major: u32) -> CoreResult<Option<String>> {
        if let Some(memo) = self.path_memo.lock().get(&major).cloned() {
            if Path::new(&memo).is_file() {
                return Ok(Some(memo));
            }
            self.path_memo.lock().remove(&major);
        }

        for marker in [self.marker_path(major), self.legacy_marker_path(major)] {
            if let Ok(stored) = fs::read_to_string(&marker) {
                let stored = stored.trim().to_string();
                if !stored.is_empty() && Path::new(&stored).is_file() {
                    self.path_memo.lock().insert(major, stored.clone());
                    return Ok(Some(stored));
                }
            }
        }

        for dir in [self.install_dir(major), self.legacy_install_dir(major)] {
            if let Some(exe) = find_java_exe(&dir) {
                if self.is_exact_major(&exe, major) {
                    let s = exe.to_string_lossy().into_owned();
                    self.path_memo.lock().insert(major, s.clone());
                    return Ok(Some(s));
                }
            }
        }
        Ok(None)
    }

    fn is_exact_major(&self, java_path: &Path, major: u32) -> bool {
        match self.run_java_version(java_path) {
            Ok(out) => parse_major(&out) == Some(major),
            Err(_) => false,
        }
    }

    fn run_java_version(&self, java_path: impl AsRef<Path>) -> CoreResult<String> {
        let mut cmd = Command::new(java_path.as_ref());
        cmd.arg("-version")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        // Windows で java.exe のコンソール黒窓が一瞬出るのを防ぐ
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let output = cmd.output().map_err(|e| CoreError::msg(e.to_string()))?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        Ok(format!("{stdout}\n{stderr}"))
    }

    fn flatten_jdk_layout(&self, dest_dir: &Path) -> CoreResult<Option<String>> {
        let flat = dest_dir.join("bin").join("java.exe");
        if flat.is_file() {
            return Ok(read_jdk_release_version(dest_dir));
        }
        let entries = match fs::read_dir(dest_dir) {
            Ok(e) => e,
            Err(_) => return Ok(None),
        };
        for entry in entries.flatten() {
            if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let nested = entry.path();
            if !nested.join("bin").join("java.exe").is_file() {
                continue;
            }
            for nested_entry in fs::read_dir(&nested)?.flatten() {
                let name = nested_entry.file_name();
                fs::rename(nested_entry.path(), dest_dir.join(&name))?;
            }
            let _ = fs::remove_dir_all(&nested);
            let label = entry
                .file_name()
                .to_string_lossy()
                .trim_start_matches("jdk-")
                .trim_end_matches("-jre")
                .to_string();
            return Ok(Some(label));
        }
        Ok(None)
    }

    fn maybe_flatten_existing(&self, major: u32) -> CoreResult<()> {
        let dest_dir = self.install_dir(major);
        if !dest_dir.exists() {
            return Ok(());
        }
        let flat = dest_dir.join("bin").join("java.exe");
        if flat.is_file() {
            if !has_version_doc(&dest_dir) {
                let version = read_jdk_release_version(&dest_dir).unwrap_or_else(|| major.to_string());
                write_version_doc(&dest_dir, &version, major)?;
            }
            return Ok(());
        }
        let version_label = self.flatten_jdk_layout(&dest_dir)?;
        let resolved = if flat.is_file() {
            flat
        } else if let Some(exe) = find_java_exe(&dest_dir) {
            exe
        } else {
            return Ok(());
        };
        fs::write(self.marker_path(major), resolved.to_string_lossy().as_bytes())?;
        self.path_memo
            .lock()
            .insert(major, resolved.to_string_lossy().into_owned());
        if !has_version_doc(&dest_dir) {
            let version = version_label
                .or_else(|| read_jdk_release_version(&dest_dir))
                .unwrap_or_else(|| major.to_string());
            write_version_doc(&dest_dir, &version, major)?;
        }
        Ok(())
    }
}

fn parse_major(version_output: &str) -> Option<u32> {
    let re = regex_lite_version(version_output)?;
    re.parse().ok()
}

fn regex_lite_version(output: &str) -> Option<&str> {
    // version "21.0.1" or version 1.8.0_xxx
    let lower = output;
    let idx = lower.to_ascii_lowercase().find("version")?;
    let rest = &lower[idx + "version".len()..];
    let rest = rest.trim_start();
    let rest = rest.trim_start_matches('"');
    if rest.starts_with("1.") {
        let after = &rest[2..];
        let end = after
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(after.len());
        Some(&after[..end])
    } else {
        let end = rest
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(rest.len());
        Some(&rest[..end])
    }
}

fn find_java_exe(root: &Path) -> Option<PathBuf> {
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if entry.file_name().to_string_lossy().eq_ignore_ascii_case("java.exe") {
                return Some(path);
            }
        }
    }
    None
}

fn has_version_doc(install_dir: &Path) -> bool {
    fs::read_dir(install_dir)
        .ok()
        .map(|entries| {
            entries.flatten().any(|e| {
                let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                name.starts_with("jdk-") && name.ends_with(".md")
            })
        })
        .unwrap_or(false)
}

fn read_jdk_release_version(java_home: &Path) -> Option<String> {
    let raw = fs::read_to_string(java_home.join("release")).ok()?;
    for key in ["SEMANTIC_VERSION=", "JAVA_VERSION="] {
        if let Some(line) = raw.lines().find(|l| l.starts_with(key)) {
            let value = line.trim_start_matches(key).trim().trim_matches('"');
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
    }
    None
}

fn write_version_doc(install_dir: &Path, version: &str, major: u32) -> CoreResult<()> {
    let label = version.trim_start_matches("jdk-");
    let file_name = format!("jdk-{label}.md");
    let body = format!(
        "# Eclipse Temurin {label}\n\nFledge が導入した Java ランタイムです。\n\n- Major: {major}\n- Version: {label}\n- Layout: `java{major}/bin`\n"
    );
    if let Ok(entries) = fs::read_dir(install_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let lower = name.to_ascii_lowercase();
            if lower.starts_with("jdk-") && lower.ends_with(".md") && name != file_name {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    fs::write(install_dir.join(file_name), body)?;
    Ok(())
}

fn extract_zip(zip_path: &Path, dest_dir: &Path) -> CoreResult<()> {
    let file = std::io::BufReader::with_capacity(1 << 20, fs::File::open(zip_path)?);
    let mut archive = zip::ZipArchive::new(file).map_err(|e| CoreError::msg(e.to_string()))?;
    for i in 0..archive.len() {
        let mut file = archive
            .by_index(i)
            .map_err(|e| CoreError::msg(e.to_string()))?;
        let Some(rel) = file.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out = dest_dir.join(rel);
        if file.is_dir() {
            fs::create_dir_all(&out)?;
        } else {
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut outfile = fs::File::create(&out)?;
            copy(&mut file, &mut outfile)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minecraft::meta::java_major_of;
    use serde_json::json;

    #[test]
    fn guesses_release_versions() {
        assert_eq!(required_java_major("1.16.5"), 8);
        assert_eq!(required_java_major("1.17.1"), 17);
        assert_eq!(required_java_major("1.20.4"), 17);
        assert_eq!(required_java_major("1.20.5"), 21);
        assert_eq!(required_java_major("1.21.11"), 21);
        assert_eq!(required_java_major("26.1"), 25);
    }

    #[test]
    fn guesses_pre_releases_and_snapshots() {
        assert_eq!(required_java_major("1.20.5-rc1"), 21);
        assert_eq!(required_java_major("1.21-pre1"), 21);
        assert_eq!(required_java_major("1.18-pre2"), 17);
        assert_eq!(required_java_major("26.1-snapshot-1"), 25);
        assert_eq!(required_java_major("21w18a"), 8);
        assert_eq!(required_java_major("21w19a"), 17);
        assert_eq!(required_java_major("24w13a"), 17);
        assert_eq!(required_java_major("24w14a"), 21);
        assert_eq!(required_java_major("25w14craftmine"), 21);
        assert_eq!(required_java_major("20w14infinite"), 8);
    }

    #[test]
    fn guesses_legacy_versions() {
        assert_eq!(required_java_major("b1.7.3"), 8);
        assert_eq!(required_java_major("rd-132211"), 8);
        assert_eq!(required_java_major("c0.30_01c"), 8);
    }

    #[test]
    fn reads_java_major_from_version_json() {
        assert_eq!(java_major_of(&json!({ "javaVersion": { "majorVersion": 21 } })), Some(21));
        assert_eq!(java_major_of(&json!({ "id": "1.6.4" })), None);
    }
}

