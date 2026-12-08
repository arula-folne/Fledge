use crate::error::CoreResult;
use crate::paths::PathLayout;
use crate::updater::resolve_install_root;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

pub struct FactoryResetProgress {
    pub current: u32,
    pub total: u32,
    pub message_key: &'static str,
}

/// Wipe launcher settings and game data folders (binary install stays).
///
/// Empty folders are recreated on the next process start via `ensure_path_layout`.
/// Recreating them before exit can leave Windows holding handles that then delete
/// freshly written login/settings data.
pub fn factory_reset(
    layout: &PathLayout,
    settings_root: &Path,
    config_root: &Path,
    extra_data_roots: &[PathBuf],
    mut on_progress: impl FnMut(FactoryResetProgress),
) -> CoreResult<()> {
    let data_roots = unique_roots(
        std::iter::once(config_root.to_path_buf())
            .chain(extra_data_roots.iter().cloned()),
    );
    let total_steps = 2 + data_roots.len() as u32 + 1;
    let mut step = 0u32;

    on_progress(FactoryResetProgress {
        current: step,
        total: total_steps,
        message_key: "settings.factoryReset.progress.stopping",
    });

    // Caller stops games / proxies before this; brief pause for file handles.
    thread::sleep(Duration::from_millis(600));
    step += 1;

    on_progress(FactoryResetProgress {
        current: step,
        total: total_steps,
        message_key: "settings.factoryReset.progress.settings",
    });
    let settings_targets = [
        layout.settings.as_str(),
        layout.accounts.as_str(),
        layout.cache.as_str(),
        layout.minecraft.as_str(),
        layout.java.as_str(),
        layout.logs.as_str(),
        layout.news.as_str(),
        layout.temp.as_str(),
        layout.skins.as_str(),
        layout.instances.as_str(),
        layout.content_library.as_str(),
    ];
    for target in settings_targets {
        safe_rm_retry(Path::new(target));
    }
    step += 1;

    for root in &data_roots {
        on_progress(FactoryResetProgress {
            current: step,
            total: total_steps,
            message_key: "settings.factoryReset.progress.data",
        });
        wipe_game_data_root(root);
        step += 1;
    }

    on_progress(FactoryResetProgress {
        current: step,
        total: total_steps,
        message_key: "settings.factoryReset.progress.pointers",
    });
    clear_root_pointers(settings_root, &data_roots);
    // Legacy / accidental nesting under settings root
    safe_rm_retry(&settings_root.join("data"));

    on_progress(FactoryResetProgress {
        current: total_steps,
        total: total_steps,
        message_key: "settings.factoryReset.progress.done",
    });
    tracing::info!("factory reset completed ({} data root candidate(s))", data_roots.len());
    Ok(())
}

/// Candidate game-data roots to wipe (active + default + install-side leftovers).
pub fn collect_factory_reset_data_roots(
    settings_root: &Path,
    config_root: &Path,
    default_config_root: &Path,
    configured_config_root: &Path,
) -> Vec<PathBuf> {
    let install = resolve_install_root();
    let from_env = std::env::var_os("FLEDGE_ROOT").map(PathBuf::from);
    unique_roots(
        [
            Some(config_root.to_path_buf()),
            Some(default_config_root.to_path_buf()),
            Some(configured_config_root.to_path_buf()),
            from_env,
            Some(settings_root.join("data")),
            Some(install.join("data")),
            Some(install.join("Data")),
            Some(install.join("Instance")),
        ]
        .into_iter()
        .flatten(),
    )
}

fn wipe_game_data_root(root: &Path) {
    wipe_config_root(root);
    if is_dedicated_game_data_bundle(root) {
        safe_rm_retry(root);
    }
}

fn wipe_config_root(root: &Path) {
    let names = [
        "instances",
        "meta",
        "caches",
        "temp",
        "skins",
        "java",
        "logs",
        "news",
        "synced-options",
        "content-library",
        "Data",
        "Instances",
        "profiles",
        "data-root.json",
    ];
    for name in names {
        safe_rm_retry(&root.join(name));
    }
}

fn clear_root_pointers(settings_root: &Path, data_roots: &[PathBuf]) {
    safe_rm_retry(&settings_root.join("custom-root.json"));
    for root in data_roots {
        safe_rm_retry(&root.join("data-root.json"));
    }
    // Install-side redundant pointer: <install>/data/data-root.json
    let install_pointer = resolve_install_root().join("data").join("data-root.json");
    safe_rm_retry(&install_pointer);
}

fn is_dedicated_game_data_bundle(root: &Path) -> bool {
    root.file_name()
        .and_then(|s| s.to_str())
        .map(|s| {
            let lower = s.to_lowercase();
            lower == "data" || lower == "instance"
        })
        .unwrap_or(false)
}

fn unique_roots(roots: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for root in roots {
        if root.as_os_str().is_empty() {
            continue;
        }
        let resolved = root.canonicalize().unwrap_or(root);
        let key = resolved.to_string_lossy().to_lowercase();
        if !seen.insert(key) {
            continue;
        }
        out.push(resolved);
    }
    out
}

fn safe_rm_retry(path: &Path) {
    if !path.exists() {
        return;
    }
    let mut last_err = None;
    for attempt in 0..5 {
        let result = if path.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        };
        match result {
            Ok(()) => return,
            Err(err) => {
                last_err = Some(err);
                thread::sleep(Duration::from_millis(250 * (attempt + 1) as u64));
            }
        }
    }
    if let Some(err) = last_err {
        tracing::warn!("factory reset could not remove {}: {err}", path.display());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use uuid::Uuid;

    #[test]
    fn wipes_settings_and_data_roots() {
        let dir = std::env::temp_dir().join(format!("fledge-factory-{}", Uuid::new_v4().simple()));
        let settings_root = dir.join("settings-root");
        let config_root = dir.join("data");
        fs::create_dir_all(settings_root.join("Settings")).unwrap();
        fs::write(settings_root.join("Settings").join("settings.json"), "{}").unwrap();
        fs::create_dir_all(settings_root.join("Accounts")).unwrap();
        fs::write(settings_root.join("custom-root.json"), r#"{"root":"x"}"#).unwrap();
        fs::create_dir_all(config_root.join("instances").join("demo")).unwrap();
        fs::create_dir_all(config_root.join("meta").join("versions")).unwrap();
        fs::write(config_root.join("data-root.json"), r#"{"root":"x"}"#).unwrap();

        let layout = crate::paths::resolve_path_layout(&config_root, &settings_root);
        factory_reset(&layout, &settings_root, &config_root, &[], |_| {}).unwrap();

        assert!(!settings_root.join("Settings").exists());
        assert!(!settings_root.join("Accounts").exists());
        assert!(!settings_root.join("custom-root.json").exists());
        assert!(!config_root.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
