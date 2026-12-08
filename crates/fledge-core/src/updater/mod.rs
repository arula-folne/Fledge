//! GitHub Releases（または設定フィード）によるアプリ更新。
//! tauri-plugin-updater の鍵は使わず、0.4 世代相当の UX を維持する。

mod apply;
mod version;

pub use apply::{
    find_uninstaller, open_apps_and_features, resolve_install_root, schedule_complete_uninstall,
    spawn_installer_after_exit, updater_staging_dir, wipe_fledge_user_data,
};
pub use version::APP_VERSION;

use crate::error::{CoreError, CoreResult};
use crate::paths::PathLayout;
use crate::progress::{EventBus, ProgressEvent};
use crate::settings::SettingsStore;
pub(crate) use crate::updater::version::compare_versions;
use crate::updater::version::{
    is_eligible_generation1_update, is_eligible_generation2_update, is_generation1_app,
    is_generation2_app, normalize_release_version, windows_file_version_prefix,
};
use futures_util::StreamExt;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

const OWNER: &str = "arula-folne";
const REPO: &str = "Fledge";
const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/arula-folne/Fledge/releases/latest";
const LATEST_RELEASE_WEB_URL: &str = "https://github.com/arula-folne/Fledge/releases/latest";

/// available のキャッシュ TTL（長いと連続リリース時に古い次版のまま固まる）
const CACHE_TTL_MS: i64 = 45 * 1000;
/// up-to-date は短め（リリース直後の「更新なし」誤キャッシュを早く捨てる）
const UP_TO_DATE_CACHE_TTL_MS: i64 = 12 * 1000;
const FETCH_TIMEOUT_MS: u64 = 20_000;
const DOWNLOAD_TIMEOUT_MS: u64 = 120_000;
const FETCH_RETRIES: u32 = 3;
const DOWNLOAD_RETRIES: u32 = 3;
const ASSET_RETRY_DELAY_MS: u64 = 1_500;
const MIN_INSTALLER_BYTES: u64 = 5_000_000;
const GEN_LIST_PER_PAGE: u32 = 40;

fn ua_check() -> String {
    format!("Fledge/{} (updater-check)", APP_VERSION)
}
fn ua_download() -> String {
    format!("Fledge/{} (updater-download)", APP_VERSION)
}

/// GitHub REST API の asset（フィールドは snake_case）。
/// `rename_all = "camelCase"` を付けると `browser_download_url` が読めず、
/// 更新チェックが常に失敗する（0.5.0 の不具合）。
#[derive(Debug, Clone, Serialize, Deserialize)]
struct GithubReleaseAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: Option<u64>,
    /// `sha256:<hex>`（GitHub が自動付与。古いリリースには無い）
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubReleaseAsset>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

#[derive(Debug, Clone)]
struct PendingInstaller {
    download_url: String,
    file_name: String,
    expected_size: Option<u64>,
    expected_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChannelCache {
    fetched_at: String,
    result: Value,
}

pub struct UpdaterService {
    layout: PathLayout,
    settings: Arc<SettingsStore>,
    events: Arc<EventBus>,
    pending: Mutex<HashMap<String, PendingInstaller>>,
    /// URL → (ETag, body)。304 は GitHub API のレート制限（未認証 60 回/時）に数えられない
    etags: Mutex<HashMap<String, (String, Value)>>,
}

impl UpdaterService {
    pub fn new(layout: PathLayout, settings: Arc<SettingsStore>, events: Arc<EventBus>) -> Self {
        Self {
            layout,
            settings,
            events,
            pending: Mutex::new(HashMap::new()),
            etags: Mutex::new(HashMap::new()),
        }
    }

    pub async fn check(&self, channel: &str, force: bool) -> CoreResult<Value> {
        let channel = normalize_channel(channel);
        if std::env::var_os("FLEDGE_LIGHT_START").is_some() {
            return Ok(json!({
              "status": "up-to-date",
              "currentVersion": effective_app_version(),
              "channel": channel,
            }));
        }

        if !force {
            if let Some(cached) = self.read_cache(channel)? {
                if self.is_cache_fresh(&cached.fetched_at, &cached.result) {
                    if let Some(reconciled) =
                        reconcile_cached_update_result(&cached.result, &effective_app_version())
                    {
                        if reconciled.get("status") != cached.result.get("status")
                            || reconciled.get("currentVersion")
                                != cached.result.get("currentVersion")
                        {
                            self.write_cache(channel, &reconciled)?;
                        }
                        self.sync_pending(channel, &reconciled);
                        return Ok(reconciled);
                    }
                }
            }
        }

        match self.fetch_and_resolve(channel).await {
            Ok(result) => Ok(result),
            Err(err) => {
                tracing::warn!(error = %err, "updater check failed");
                // 取得失敗時に古い up-to-date / unavailable を返すと Latest 差し替え後も固まる。
                // force 時はフォールバック禁止。available のみ非 force で許可。
                if let Some(reconciled) = self.read_cache(channel)?.and_then(|cached| {
                    cached_result_on_fetch_failure(force, &cached.result, &effective_app_version())
                }) {
                    self.sync_pending(channel, &reconciled);
                    return Ok(reconciled);
                }
                Ok(json!({
                  "status": "unavailable",
                  "messageKey": "updater.fetchFailed",
                  "channel": channel,
                }))
            }
        }
    }

    pub async fn apply(&self, channel: &str) -> CoreResult<PathBuf> {
        let channel = normalize_channel(channel);
        self.emit_updater_progress(0.0, 0.0, Some(0.0), "updater.downloading", Some("active"));

        let fail = |this: &Self, err: CoreError| -> CoreError {
            this.emit_updater_progress(0.0, 1.0, Some(0.0), "updater.applyFailed", Some("failed"));
            err
        };

        // 適用直前は force で最新を取り、初回クリック時の stale / pending 欠落を避ける
        let check = self
            .check(channel, true)
            .await
            .map_err(|e| fail(self, e))?;
        if !is_available_with_url(&check) {
            return Err(fail(
                self,
                CoreError::msg(message_key_or(&check, "updater.noAsset")),
            ));
        }

        let next_version = check
            .get("nextVersion")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        if let Some(next) = next_version.as_deref() {
            let notes = check.get("releaseNotes").cloned().unwrap_or(Value::Null);
            let _ = self.settings.set(json!({
              "lastAppVersion": effective_app_version(),
              "updateAckPending": {
                "fromVersion": effective_app_version(),
                "toVersion": next,
                "releaseNotes": notes,
              }
            }));
        }

        let installer_path = self
            .download_installer(channel, &check, |current, total, percent| {
                self.emit_updater_progress(
                    current,
                    total,
                    percent,
                    "updater.downloading",
                    Some("active"),
                );
            })
            .await
            .map_err(|e| fail(self, e))?;

        self.emit_updater_progress(1.0, 1.0, Some(100.0), "updater.preparing", Some("active"));

        let staged = stage_update_installer(&installer_path)?;
        let _ = self.clear_cache();

        self.emit_updater_progress(1.0, 1.0, Some(100.0), "updater.restarting", Some("active"));

        let install_dir = resolve_install_root();
        let pid = std::process::id();
        let expected_file_version = next_version.as_deref().and_then(windows_file_version_prefix);
        spawn_installer_after_exit(&staged, &install_dir, pid, expected_file_version.as_deref())?;

        self.emit_updater_progress(1.0, 1.0, Some(100.0), "updater.restarting", Some("completed"));
        Ok(staged)
    }

    pub fn clear_cache(&self) -> CoreResult<()> {
        self.pending.lock().clear();
        for channel in ["stable", "prerelease"] {
            let _ = fs::remove_file(self.cache_path(channel));
        }
        Ok(())
    }

    async fn download_installer<F>(
        &self,
        channel: &str,
        check_result: &Value,
        mut on_progress: F,
    ) -> CoreResult<PathBuf>
    where
        F: FnMut(f64, f64, Option<f64>),
    {
        let result = if is_available_with_url(check_result) {
            check_result.clone()
        } else {
            self.fetch_and_resolve(channel).await?
        };
        self.sync_pending(channel, &result);

        if !is_available_with_url(&result) {
            return Err(CoreError::msg(message_key_or(&result, "updater.noAsset")));
        }

        let pending = self
            .pending
            .lock()
            .get(channel)
            .cloned()
            .or_else(|| pending_from_result(&result))
            .ok_or_else(|| CoreError::msg(message_key_or(&result, "updater.noAsset")))?;

        let dir = PathBuf::from(&self.layout.temp).join("updates");
        fs::create_dir_all(&dir)?;
        let target = dir.join(&pending.file_name);

        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .timeout(Duration::from_millis(DOWNLOAD_TIMEOUT_MS))
            .user_agent(ua_download())
            .redirect(reqwest::redirect::Policy::limited(10))
            .build()
            .map_err(|e| CoreError::msg(e.to_string()))?;

        let mut last_err = CoreError::msg("updater.downloadFailed");
        for attempt in 1..=DOWNLOAD_RETRIES {
            match download_installer_once(&client, &pending, &target, &mut on_progress).await {
                Ok(path) => return Ok(path),
                Err(err) => {
                    tracing::warn!(
                        attempt,
                        retries = DOWNLOAD_RETRIES,
                        error = %err,
                        "updater download attempt failed"
                    );
                    last_err = err;
                    let _ = fs::remove_file(&target);
                    if attempt < DOWNLOAD_RETRIES {
                        tokio::time::sleep(Duration::from_millis(400 * u64::from(attempt))).await;
                    }
                }
            }
        }
        Err(last_err)
    }

    async fn fetch_and_resolve(&self, channel: &str) -> CoreResult<Value> {
        let current_version = effective_app_version();
        let mut release = self.fetch_release(channel).await?;

        for attempt in 0..2u32 {
            let next_version = normalize_release_version(&release.tag_name);
            let release_notes = normalize_notes(release.body.as_deref());
            let is_prerelease = release.prerelease;

            if compare_versions(&current_version, &next_version) >= 0 {
                return self.finish_resolve(channel, up_to_date_result(
                    &current_version,
                    &next_version,
                    &release,
                    release_notes,
                    is_prerelease,
                    channel,
                ));
            }

            if let Some(asset) = find_windows_installer(&release.assets).cloned() {
                return self.finish_resolve(
                    channel,
                    available_result(
                        &current_version,
                        &next_version,
                        &release,
                        &asset,
                        release_notes,
                        is_prerelease,
                        channel,
                    ),
                );
            }

            if attempt == 0 {
                tracing::warn!(
                    tag = %release.tag_name,
                    "installer asset missing; retrying release fetch once"
                );
                tokio::time::sleep(Duration::from_millis(ASSET_RETRY_DELAY_MS)).await;
                release = self.fetch_release(channel).await?;
                continue;
            }

            // noAsset はキャッシュしない（初回だけ空で 2 回目成功、を防ぐ）
            let result = unavailable_result(
                &current_version,
                &next_version,
                &release,
                release_notes,
                is_prerelease,
                channel,
            );
            self.sync_pending(channel, &result);
            return Ok(result);
        }

        unreachable!("asset resolve loop exits via return");
    }

    fn finish_resolve(&self, channel: &str, result: Value) -> CoreResult<Value> {
        self.sync_pending(channel, &result);
        self.write_cache_if_stable(channel, &result)?;
        Ok(result)
    }

    async fn fetch_release(&self, channel: &str) -> CoreResult<GithubRelease> {
        if let Some(feed) = configured_feed_url(&self.settings) {
            return self.fetch_from_feed(&feed, channel).await;
        }

        let current = effective_app_version();
        let gen1 = is_generation1_app(&current);
        let gen2 = is_generation2_app(&current);

        if !gen1 && !gen2 && channel == "stable" {
            return self.fetch_latest_stable().await;
        }
        self.fetch_newest_from_list(channel, gen1, gen2).await
    }

    async fn fetch_from_feed(&self, feed_url: &str, channel: &str) -> CoreResult<GithubRelease> {
        let value = self.fetch_json(feed_url, &ua_check()).await?;
        if let Ok(release) = serde_json::from_value::<GithubRelease>(value.clone()) {
            if release.draft {
                return Err(CoreError::msg("Configured update feed is a draft"));
            }
            return Ok(release);
        }
        let list: Vec<GithubRelease> = if let Some(arr) = value.as_array() {
            serde_json::from_value(Value::Array(arr.clone()))
                .map_err(|e| CoreError::msg(e.to_string()))?
        } else if let Some(releases) = value.get("releases") {
            serde_json::from_value(releases.clone()).map_err(|e| CoreError::msg(e.to_string()))?
        } else {
            return Err(CoreError::msg(
                "Configured update feed is not a valid release payload",
            ));
        };

        let current = effective_app_version();
        pick_newest_release(
            list,
            channel,
            is_generation1_app(&current),
            is_generation2_app(&current),
        )
    }

    async fn fetch_latest_stable(&self) -> CoreResult<GithubRelease> {
        let api_err = match self.fetch_json(LATEST_RELEASE_URL, &ua_check()).await {
            Ok(value) => {
                let release: GithubRelease =
                    serde_json::from_value(value).map_err(|e| CoreError::msg(e.to_string()))?;
                if release.draft {
                    return Err(CoreError::msg("Latest GitHub release is a draft"));
                }
                return Ok(release);
            }
            Err(err) => err,
        };
        // API のレート制限・障害でも新版を見つけられるよう、API を使わない経路で再解決する
        match fetch_latest_stable_via_web().await {
            Ok(release) => {
                tracing::warn!(error = %api_err, tag = %release.tag_name, "updater API failed; resolved latest via web redirect");
                Ok(release)
            }
            Err(web_err) => {
                tracing::warn!(error = %web_err, "updater web fallback failed");
                Err(api_err)
            }
        }
    }

    async fn fetch_newest_from_list(
        &self,
        channel: &str,
        gen1: bool,
        gen2: bool,
    ) -> CoreResult<GithubRelease> {
        let per_page = if gen1 || gen2 { GEN_LIST_PER_PAGE } else { 20 };
        let url =
            format!("https://api.github.com/repos/{OWNER}/{REPO}/releases?per_page={per_page}");
        let value = self.fetch_json(&url, &ua_check()).await?;
        let list: Vec<GithubRelease> =
            serde_json::from_value(value).map_err(|e| CoreError::msg(e.to_string()))?;
        pick_newest_release(list, channel, gen1, gen2)
    }

    async fn fetch_json(&self, url: &str, ua: &str) -> CoreResult<Value> {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_millis(FETCH_TIMEOUT_MS))
            .user_agent(ua)
            .redirect(reqwest::redirect::Policy::limited(10))
            .build()
            .map_err(|e| CoreError::msg(e.to_string()))?;

        let mut last_err = CoreError::msg("updater.fetchFailed");
        for attempt in 1..=FETCH_RETRIES {
            let cached = self.etags.lock().get(url).cloned();
            let mut request = client
                .get(url)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28");
            if let Some((etag, _)) = &cached {
                request = request.header("If-None-Match", etag.as_str());
            }
            match request.send().await {
                Ok(response) if response.status() == reqwest::StatusCode::NOT_MODIFIED => {
                    if let Some((_, value)) = cached {
                        return Ok(value);
                    }
                    last_err = CoreError::msg("updater API returned 304 without a cached body");
                }
                Ok(response) => match response.error_for_status() {
                    Ok(ok) => {
                        let etag = ok
                            .headers()
                            .get(reqwest::header::ETAG)
                            .and_then(|v| v.to_str().ok())
                            .map(str::to_string);
                        match ok.json::<Value>().await {
                            Ok(value) => {
                                if let Some(etag) = etag {
                                    self.etags
                                        .lock()
                                        .insert(url.to_string(), (etag, value.clone()));
                                }
                                return Ok(value);
                            }
                            Err(err) => last_err = CoreError::msg(err.to_string()),
                        }
                    }
                    Err(err) => last_err = CoreError::msg(err.to_string()),
                },
                Err(err) => last_err = CoreError::msg(err.to_string()),
            }
            tracing::warn!(
                attempt,
                retries = FETCH_RETRIES,
                error = %last_err,
                %url,
                "updater API fetch attempt failed"
            );
            if attempt < FETCH_RETRIES {
                tokio::time::sleep(Duration::from_millis(350 * u64::from(attempt))).await;
            }
        }
        Err(last_err)
    }

    fn sync_pending(&self, channel: &str, result: &Value) {
        let mut pending = self.pending.lock();
        if let Some(next) = pending_from_result(result) {
            pending.insert(channel.to_string(), next);
        } else {
            pending.remove(channel);
        }
    }

    fn cache_path(&self, channel: &str) -> PathBuf {
        PathBuf::from(&self.layout.cache).join(format!("updater-check-{channel}.json"))
    }

    fn read_cache(&self, channel: &str) -> CoreResult<Option<ChannelCache>> {
        let path = self.cache_path(channel);
        let Ok(raw) = fs::read_to_string(path) else {
            return Ok(None);
        };
        let parsed: ChannelCache = serde_json::from_str(&raw)?;
        if parsed.fetched_at.is_empty() {
            return Ok(None);
        }
        Ok(Some(parsed))
    }

    fn is_cache_fresh(&self, fetched_at: &str, result: &Value) -> bool {
        let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(fetched_at) else {
            return false;
        };
        let age = chrono::Utc::now().signed_duration_since(parsed.with_timezone(&chrono::Utc));
        if age.num_milliseconds() < 0 {
            return false;
        }
        let ttl = if result.get("status").and_then(|v| v.as_str()) == Some("up-to-date") {
            UP_TO_DATE_CACHE_TTL_MS
        } else {
            CACHE_TTL_MS
        };
        age.num_milliseconds() < ttl
    }

    fn write_cache(&self, channel: &str, result: &Value) -> CoreResult<()> {
        fs::create_dir_all(&self.layout.cache)?;
        let payload = ChannelCache {
            fetched_at: chrono::Utc::now().to_rfc3339(),
            result: result.clone(),
        };
        fs::write(
            self.cache_path(channel),
            format!("{}\n", serde_json::to_string_pretty(&payload)?),
        )?;
        Ok(())
    }

    /// unavailable（noAsset 等）はキャッシュしない。
    fn write_cache_if_stable(&self, channel: &str, result: &Value) -> CoreResult<()> {
        if result.get("status").and_then(|v| v.as_str()) == Some("unavailable") {
            return Ok(());
        }
        self.write_cache(channel, result)
    }

    fn emit_updater_progress(
        &self,
        current: f64,
        total: f64,
        percent: Option<f64>,
        message_key: &str,
        status: Option<&str>,
    ) {
        self.events.emit_progress(ProgressEvent {
            scope: "updater".into(),
            kind: Some("app-update".into()),
            session_id: None,
            job_id: Some("app-updater".into()),
            current,
            total,
            percent,
            bytes_per_second: None,
            message_key: Some(message_key.into()),
            status: status.map(|s| s.into()),
            meta: None,
        });
    }
}

/// `/releases/latest` の 302 先（`/releases/tag/vX.Y.Z`）から版を取り、CI が付ける
/// 既定名のインストーラーを HEAD で確かめる。API を使わないので本文（リリースノート）は無い。
async fn fetch_latest_stable_via_web() -> CoreResult<GithubRelease> {
    let no_redirect = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_millis(FETCH_TIMEOUT_MS))
        .user_agent(ua_check())
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| CoreError::msg(e.to_string()))?;
    let response = no_redirect
        .get(LATEST_RELEASE_WEB_URL)
        .send()
        .await
        .map_err(|e| CoreError::msg(e.to_string()))?;
    let location = response
        .headers()
        .get(reqwest::header::LOCATION)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| CoreError::msg("latest release redirect missing"))?
        .to_string();
    let tag = location
        .split("/releases/tag/")
        .nth(1)
        .and_then(|t| t.split(['?', '#', '/']).next())
        .filter(|t| !t.is_empty())
        .ok_or_else(|| CoreError::msg(format!("unexpected latest redirect: {location}")))?
        .to_string();
    let html_url = if location.starts_with("http") {
        location
    } else {
        format!("https://github.com{location}")
    };

    let version = normalize_release_version(&tag);
    let name = format!("Fledge_{version}_x64-setup.exe");
    let url = format!("https://github.com/{OWNER}/{REPO}/releases/download/{tag}/{name}");
    let head_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_millis(FETCH_TIMEOUT_MS))
        .user_agent(ua_check())
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| CoreError::msg(e.to_string()))?;
    let head = head_client
        .head(&url)
        .send()
        .await
        .map_err(|e| CoreError::msg(e.to_string()))?;
    let assets = if head.status().is_success() {
        let size = head
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|s| *s > 0);
        vec![GithubReleaseAsset {
            name,
            browser_download_url: url,
            size,
            digest: None,
        }]
    } else {
        Vec::new()
    };

    Ok(GithubRelease {
        tag_name: tag,
        html_url,
        body: None,
        assets,
        draft: false,
        prerelease: false,
    })
}

fn effective_app_version() -> String {
    std::env::var("FLEDGE_DEV_APP_VERSION")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| APP_VERSION.to_string())
}

fn normalize_channel(channel: &str) -> &'static str {
    if channel == "prerelease" {
        "prerelease"
    } else {
        "stable"
    }
}

fn configured_feed_url(settings: &SettingsStore) -> Option<String> {
    if let Ok(env) = std::env::var("FLEDGE_UPDATE_FEED_URL") {
        let trimmed = env.trim().to_string();
        if !trimmed.is_empty() {
            return Some(trimmed);
        }
    }
    settings
        .get()
        .ok()
        .and_then(|s| {
            s.get("updateFeedUrl")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
        })
        .filter(|s| !s.is_empty())
}

fn normalize_notes(body: Option<&str>) -> Option<String> {
    let trimmed = body?.replace("\r\n", "\n").trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn is_available_with_url(result: &Value) -> bool {
    result.get("status").and_then(|v| v.as_str()) == Some("available")
        && result.get("downloadUrl").and_then(|v| v.as_str()).is_some()
}

fn message_key_or<'a>(result: &'a Value, fallback: &'a str) -> &'a str {
    result
        .get("messageKey")
        .and_then(|v| v.as_str())
        .unwrap_or(fallback)
}

fn up_to_date_result(
    current_version: &str,
    next_version: &str,
    release: &GithubRelease,
    release_notes: Option<String>,
    is_prerelease: bool,
    channel: &str,
) -> Value {
    json!({
      "status": "up-to-date",
      "currentVersion": current_version,
      "nextVersion": next_version,
      "releaseUrl": release.html_url,
      "releaseNotes": release_notes,
      "prerelease": is_prerelease,
      "channel": channel,
    })
}

fn available_result(
    current_version: &str,
    next_version: &str,
    release: &GithubRelease,
    asset: &GithubReleaseAsset,
    release_notes: Option<String>,
    is_prerelease: bool,
    channel: &str,
) -> Value {
    json!({
      "status": "available",
      "currentVersion": current_version,
      "nextVersion": next_version,
      "downloadUrl": asset.browser_download_url,
      "downloadSize": asset.size,
      "downloadDigest": asset.digest,
      "releaseUrl": release.html_url,
      "releaseNotes": release_notes,
      "prerelease": is_prerelease,
      "channel": channel,
    })
}

fn unavailable_result(
    current_version: &str,
    next_version: &str,
    release: &GithubRelease,
    release_notes: Option<String>,
    is_prerelease: bool,
    channel: &str,
) -> Value {
    json!({
      "status": "unavailable",
      "messageKey": "updater.noAsset",
      "currentVersion": current_version,
      "nextVersion": next_version,
      "releaseUrl": release.html_url,
      "releaseNotes": release_notes,
      "prerelease": is_prerelease,
      "channel": channel,
    })
}

fn pending_from_result(result: &Value) -> Option<PendingInstaller> {
    if result.get("status").and_then(|v| v.as_str()) != Some("available") {
        return None;
    }
    let url = result.get("downloadUrl").and_then(|v| v.as_str())?;
    let file_name = url
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("Fledge-setup.exe")
        .to_string();
    let expected_size = result.get("downloadSize").and_then(|v| v.as_u64());
    let expected_sha256 = result
        .get("downloadDigest")
        .and_then(|v| v.as_str())
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(|hex| hex.to_ascii_lowercase());
    Some(PendingInstaller {
        download_url: url.to_string(),
        file_name,
        expected_size,
        expected_sha256,
    })
}

async fn download_installer_once<F>(
    client: &reqwest::Client,
    pending: &PendingInstaller,
    target: &Path,
    on_progress: &mut F,
) -> CoreResult<PathBuf>
where
    F: FnMut(f64, f64, Option<f64>),
{
    let response = client
        .get(&pending.download_url)
        .header("Accept", "application/octet-stream")
        .send()
        .await
        .map_err(|_| CoreError::msg("updater.downloadFailed"))?
        .error_for_status()
        .map_err(|_| CoreError::msg("updater.downloadFailed"))?;

    let total_header = response.content_length().unwrap_or(0);
    let total = if total_header > 0 {
        total_header as f64
    } else if let Some(size) = pending.expected_size.filter(|s| *s > 0) {
        size as f64
    } else {
        0.0
    };

    on_progress(0.0, total, if total > 0.0 { Some(0.0) } else { None });

    let mut stream = response.bytes_stream();
    let mut file =
        fs::File::create(target).map_err(|_| CoreError::msg("updater.downloadFailed"))?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| CoreError::msg("updater.downloadFailed"))?;
        file.write_all(&chunk)
            .map_err(|_| CoreError::msg("updater.downloadFailed"))?;
        hasher.update(&chunk);
        received += chunk.len() as u64;
        let percent = if total > 0.0 {
            Some(((received as f64 / total) * 100.0).min(99.0))
        } else {
            None
        };
        on_progress(received as f64, total, percent);
    }
    file.flush()
        .map_err(|_| CoreError::msg("updater.downloadFailed"))?;
    drop(file);

    let actual = fs::metadata(target).map(|m| m.len()).unwrap_or(0);
    if actual < MIN_INSTALLER_BYTES {
        let _ = fs::remove_file(target);
        return Err(CoreError::msg("updater.downloadFailed"));
    }
    if let Some(expected) = pending.expected_size.filter(|s| *s >= MIN_INSTALLER_BYTES) {
        if actual != expected {
            let _ = fs::remove_file(target);
            return Err(CoreError::msg("updater.downloadFailed"));
        }
    }
    if let Some(expected) = pending.expected_sha256.as_deref() {
        let digest = hex::encode(hasher.finalize());
        if digest != expected {
            tracing::warn!(%digest, %expected, "updater installer sha256 mismatch");
            let _ = fs::remove_file(target);
            return Err(CoreError::msg("updater.downloadFailed"));
        }
    }

    let final_total = if total > 0.0 { total } else { received as f64 };
    on_progress(received as f64, final_total, Some(100.0));
    Ok(target.to_path_buf())
}

fn find_windows_installer(assets: &[GithubReleaseAsset]) -> Option<&GithubReleaseAsset> {
    assets
        .iter()
        .find(|a| is_preferred_installer_name(&a.name))
        .or_else(|| {
            assets.iter().find(|a| {
                let lower = a.name.to_ascii_lowercase();
                lower.ends_with(".exe") && lower.contains("setup")
            })
        })
}

fn is_preferred_installer_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower == "fledge-setup.exe"
        || (lower.starts_with("fledge_") && lower.ends_with("_x64-setup.exe"))
        || (lower.starts_with("fledge_") && lower.ends_with("-setup.exe"))
}

fn pick_newest_release(
    mut releases: Vec<GithubRelease>,
    channel: &str,
    gen1: bool,
    gen2: bool,
) -> CoreResult<GithubRelease> {
    releases.retain(|r| !r.draft);
    if channel == "stable" {
        releases.retain(|r| !r.prerelease);
    }
    if gen1 {
        releases.retain(|r| is_eligible_generation1_update(&normalize_release_version(&r.tag_name)));
    } else if gen2 {
        releases.retain(|r| is_eligible_generation2_update(&normalize_release_version(&r.tag_name)));
    }
    releases.sort_by(|a, b| {
        compare_versions(
            &normalize_release_version(&a.tag_name),
            &normalize_release_version(&b.tag_name),
        )
        .cmp(&0)
        .reverse()
    });

    releases.into_iter().next().ok_or_else(|| {
        CoreError::msg(if gen1 {
            "No eligible generation-1 GitHub release found (0.3+ is excluded)"
        } else if gen2 {
            "No eligible generation-2 GitHub release found (0.5+ is excluded)"
        } else {
            "No eligible GitHub release found"
        })
    })
}

/// ネット取得失敗時にキャッシュを返すか。`force` や stale な up-to-date / unavailable は不可。
fn cached_result_on_fetch_failure(
    force: bool,
    cached: &Value,
    current_version: &str,
) -> Option<Value> {
    if force {
        return None;
    }
    let reconciled = reconcile_cached_update_result(cached, current_version)?;
    match reconciled.get("status").and_then(|v| v.as_str()) {
        Some("available") => Some(reconciled),
        _ => None,
    }
}

fn reconcile_cached_update_result(cached: &Value, current_version: &str) -> Option<Value> {
    let next = cached.get("nextVersion").and_then(|v| v.as_str());
    if let Some(next_version) = next {
        if compare_versions(current_version, next_version) >= 0 {
            let mut out = cached.clone();
            if let Some(obj) = out.as_object_mut() {
                obj.insert("status".into(), json!("up-to-date"));
                obj.insert("currentVersion".into(), json!(current_version));
            }
            return Some(out);
        }
    }

    if let Some(cached_current) = cached.get("currentVersion").and_then(|v| v.as_str()) {
        if cached_current != current_version {
            return None;
        }
    }

    if let Some(next_version) = next {
        if (is_generation1_app(current_version) && !is_eligible_generation1_update(next_version))
            || (is_generation2_app(current_version) && !is_eligible_generation2_update(next_version))
        {
            return None;
        }
    }

    let status = cached.get("status").and_then(|v| v.as_str()).unwrap_or("");
    if status == "available" || status == "up-to-date" {
        let mut out = cached.clone();
        if let Some(obj) = out.as_object_mut() {
            obj.insert("currentVersion".into(), json!(current_version));
        }
        return Some(out);
    }
    Some(cached.clone())
}

fn stage_update_installer(installer_path: &Path) -> CoreResult<PathBuf> {
    let dir = updater_staging_dir();
    fs::create_dir_all(&dir)?;
    let file_name = installer_path
        .file_name()
        .ok_or_else(|| CoreError::msg("updater.applyFailed"))?;
    let staged = dir.join(file_name);
    if installer_path != staged {
        fs::copy(installer_path, &staged)?;
    }
    Ok(staged)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_asset_deserializes_snake_case() {
        let raw = r#"{
          "tag_name": "v0.5.1",
          "html_url": "https://github.com/arula-folne/Fledge/releases/tag/v0.5.1",
          "body": "notes",
          "assets": [{
            "name": "Fledge_0.5.1_x64-setup.exe",
            "browser_download_url": "https://github.com/arula-folne/Fledge/releases/download/v0.5.1/Fledge_0.5.1_x64-setup.exe",
            "size": 10326457
          }],
          "draft": false,
          "prerelease": false
        }"#;
        let release: GithubRelease = serde_json::from_str(raw).expect("parse release");
        let asset = find_windows_installer(&release.assets).expect("installer asset");
        assert_eq!(asset.name, "Fledge_0.5.1_x64-setup.exe");
        assert!(asset.browser_download_url.contains("Fledge_0.5.1_x64-setup.exe"));
    }

    #[test]
    fn preferred_installer_matches_tauri_nsis_name() {
        assert!(is_preferred_installer_name("Fledge_0.5.1_x64-setup.exe"));
        assert!(is_preferred_installer_name("Fledge-Setup.exe"));
        assert!(!is_preferred_installer_name("Fledge_0.5.1_x64_en-US.msi"));
    }

    #[test]
    fn fetch_failure_does_not_reuse_stale_up_to_date() {
        let cached = json!({
          "status": "up-to-date",
          "currentVersion": "0.7.0",
          "nextVersion": "0.7.0",
          "channel": "stable",
        });
        assert!(cached_result_on_fetch_failure(false, &cached, "0.7.0").is_none());
        assert!(cached_result_on_fetch_failure(true, &cached, "0.7.0").is_none());
    }

    #[test]
    fn fetch_failure_does_not_reuse_stale_unavailable() {
        let cached = json!({
          "status": "unavailable",
          "messageKey": "updater.noAsset",
          "currentVersion": "0.7.0",
          "nextVersion": "0.7.1",
          "channel": "stable",
        });
        assert!(cached_result_on_fetch_failure(false, &cached, "0.7.0").is_none());
    }

    #[test]
    fn fetch_failure_keeps_available_unless_forced() {
        let cached = json!({
          "status": "available",
          "currentVersion": "0.7.0",
          "nextVersion": "0.7.1",
          "downloadUrl": "https://example.com/Fledge_0.7.1_x64-setup.exe",
          "channel": "stable",
        });
        let reused = cached_result_on_fetch_failure(false, &cached, "0.7.0").expect("available");
        assert_eq!(
            reused.get("status").and_then(|v| v.as_str()),
            Some("available")
        );
        assert!(cached_result_on_fetch_failure(true, &cached, "0.7.0").is_none());
    }

    #[test]
    fn available_requires_download_url() {
        assert!(!is_available_with_url(&json!({
          "status": "available",
          "nextVersion": "0.7.3",
        })));
        assert!(is_available_with_url(&json!({
          "status": "available",
          "downloadUrl": "https://example.com/setup.exe",
        })));
    }
}
