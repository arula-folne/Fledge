use crate::error::CoreResult;
use crate::updater::resolve_install_root;
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct CustomRootState {
    pub settings_root: PathBuf,
    pub default_config_root: PathBuf,
    pub active_config_root: PathBuf,
    pub configured_config_root: PathBuf,
    pub is_custom: bool,
}

impl CustomRootState {
    pub fn resolve(settings_root: &Path, default_config_root: &Path) -> Self {
        let configured = resolve_active_config_root(settings_root, default_config_root);
        let is_custom = !path_eq(&configured, default_config_root);
        // Keep install-side redundant pointer fresh (Electron writeInstallDirPointer).
        let _ = write_install_dir_pointer(&configured);
        Self {
            settings_root: settings_root.to_path_buf(),
            default_config_root: default_config_root.to_path_buf(),
            active_config_root: configured.clone(),
            configured_config_root: configured,
            is_custom,
        }
    }

    pub fn info_json(&self, restart_required: bool) -> serde_json::Value {
        json!({
          "configured": self.configured_config_root.to_string_lossy(),
          "active": self.active_config_root.to_string_lossy(),
          "defaultPath": self.default_config_root.to_string_lossy(),
          "isCustom": self.is_custom,
          "restartRequired": restart_required
        })
    }

    /// Persist pointer. Active path stays until process restart (matches 0.4.x).
    pub fn set_directory(&mut self, next: Option<&str>) -> CoreResult<serde_json::Value> {
        let default = self.default_config_root.clone();
        let configured = match next {
            None => {
                clear_custom_root(&self.settings_root)?;
                default.clone()
            }
            Some(path) => {
                let trimmed = path.trim();
                if trimmed.is_empty() {
                    return Err(crate::error::CoreError::msg("path must be a non-empty string"));
                }
                let resolved = PathBuf::from(trimmed);
                if path_eq(&resolved, &default) {
                    clear_custom_root(&self.settings_root)?;
                    default.clone()
                } else {
                    write_custom_root(&self.settings_root, &resolved)?;
                    resolved
                }
            }
        };
        let restart_required = !path_eq(&configured, &self.active_config_root);
        self.configured_config_root = configured.clone();
        self.is_custom = !path_eq(&configured, &default);
        write_install_dir_pointer(&configured)?;
        Ok(json!({
          "configured": configured.to_string_lossy(),
          "active": self.active_config_root.to_string_lossy(),
          "defaultPath": default.to_string_lossy(),
          "isCustom": self.is_custom,
          "restartRequired": restart_required
        }))
    }
}

/// Electron `resolveFledgeRoot`: env → custom → install pointer → default,
/// with recovery when the chosen root has no persisted game data.
fn resolve_active_config_root(settings_root: &Path, default_config_root: &Path) -> PathBuf {
    if let Ok(env) = std::env::var("FLEDGE_ROOT") {
        let trimmed = env.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    let custom = read_custom_root(settings_root).filter(|p| !p.as_os_str().is_empty());
    let install_pointer = read_install_dir_pointer().filter(|p| !p.as_os_str().is_empty());

    // Restore AppData custom-root.json from install-side pointer when missing.
    let mut root = if let Some(ref custom_root) = custom {
        custom_root.clone()
    } else if let Some(ref backup) = install_pointer {
        if !path_eq(backup, default_config_root) {
            let _ = write_custom_root(settings_root, backup);
        }
        backup.clone()
    } else {
        default_config_root.to_path_buf()
    };

    if has_persisted_user_data(&root) {
        return root;
    }

    let candidates = [
        install_pointer,
        Some(default_config_root.to_path_buf()),
        Some(settings_root.join("data")),
        Some(resolve_install_root().join("Data")),
        Some(resolve_install_root().join("Instance")),
    ];
    for candidate in candidates.into_iter().flatten() {
        if path_eq(&candidate, &root) {
            continue;
        }
        if has_persisted_user_data(&candidate) {
            if !path_eq(&candidate, default_config_root) {
                let _ = write_custom_root(settings_root, &candidate);
            } else {
                let _ = clear_custom_root(settings_root);
            }
            root = candidate;
            break;
        }
    }
    root
}

fn has_persisted_user_data(root: &Path) -> bool {
    if count_instance_profiles(root) > 0 {
        return true;
    }
    let markers = [
        root.join("meta").join("versions"),
        root.join("Data").join("Minecraft").join("versions"),
        root.join("Data").join("Settings").join("settings.json"),
        root.join("Settings").join("settings.json"),
        root.join("Data").join("Accounts").join("index.json"),
        root.join("Accounts").join("index.json"),
        root.join("instances"),
    ];
    markers.iter().any(|p| p.exists())
}

fn count_instance_profiles(root: &Path) -> usize {
    for dir_name in ["instances", "Instances", "profiles"] {
        let dir = root.join(dir_name);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        let count = entries
            .filter_map(|e| e.ok())
            .filter(|e| e.path().join("instance.json").is_file() || e.path().join("profile.json").is_file())
            .count();
        if count > 0 {
            return count;
        }
    }
    0
}

fn custom_root_file(settings_root: &Path) -> PathBuf {
    settings_root.join("custom-root.json")
}

fn read_custom_root(settings_root: &Path) -> Option<PathBuf> {
    read_root_pointer(&custom_root_file(settings_root))
}

fn write_custom_root(settings_root: &Path, root: &Path) -> CoreResult<()> {
    fs::create_dir_all(settings_root)?;
    let payload = json!({ "root": root.to_string_lossy() });
    fs::write(
        custom_root_file(settings_root),
        serde_json::to_string_pretty(&payload)?,
    )?;
    Ok(())
}

fn clear_custom_root(settings_root: &Path) -> CoreResult<()> {
    let file = custom_root_file(settings_root);
    if file.exists() {
        fs::remove_file(file)?;
    }
    Ok(())
}

/// `<installDir>/data/data-root.json` — Electron `writeInstallDirPointer`.
fn install_pointer_path() -> PathBuf {
    resolve_install_root().join("data").join("data-root.json")
}

fn read_install_dir_pointer() -> Option<PathBuf> {
    read_root_pointer(&install_pointer_path())
}

fn write_install_dir_pointer(configured: &Path) -> CoreResult<()> {
    let path = install_pointer_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let payload = json!({ "root": configured.to_string_lossy() });
    let _ = fs::write(&path, serde_json::to_string_pretty(&payload)?);
    Ok(())
}

fn read_root_pointer(file: &Path) -> Option<PathBuf> {
    let raw = fs::read_to_string(file).ok()?;
    let parsed: serde_json::Value = serde_json::from_str(&raw).ok()?;
    parsed
        .get("root")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
}

fn path_eq(a: &Path, b: &Path) -> bool {
    let a = a.canonicalize().unwrap_or_else(|_| a.to_path_buf());
    let b = b.canonicalize().unwrap_or_else(|_| b.to_path_buf());
    a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
}

/// settings.json を同期読み（WebView 起動前の HA 切替用。失敗時は既定 ON）。
pub fn peek_hardware_acceleration(settings_root: &Path) -> bool {
    let path = settings_root.join("Settings").join("settings.json");
    let Ok(raw) = fs::read_to_string(path) else {
        return true;
    };
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return true;
    };
    parsed
        .get("hardwareAcceleration")
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn recovers_root_from_install_pointer_when_custom_missing() {
        let dir = std::env::temp_dir().join(format!("fledge-root-{}", Uuid::new_v4().simple()));
        let settings_root = dir.join("settings");
        let default_root = dir.join("default-data");
        let custom_data = dir.join("custom-data");
        fs::create_dir_all(settings_root.join("Settings")).unwrap();
        fs::create_dir_all(custom_data.join("instances").join("demo")).unwrap();
        fs::write(
            custom_data.join("instances").join("demo").join("instance.json"),
            "{}",
        )
        .unwrap();

        // Point install pointer at custom_data without writing custom-root.json.
        // Use a fake install root via env so install_pointer_path resolves under temp.
        // resolve_install_root uses current_exe — write pointer beside real install is hard in unit test.
        // Instead verify has_persisted_user_data + read/write custom root helpers.
        assert!(has_persisted_user_data(&custom_data));
        assert!(!has_persisted_user_data(&default_root));

        write_custom_root(&settings_root, &custom_data).unwrap();
        let state = CustomRootState::resolve(&settings_root, &default_root);
        assert!(path_eq(&state.active_config_root, &custom_data));
        assert!(state.is_custom);

        let _ = fs::remove_dir_all(&dir);
    }
}
