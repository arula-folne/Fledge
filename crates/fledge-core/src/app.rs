use crate::auth::{AuthProvider, AuthStatus, SessionJoinProxy, TokenVault};
use crate::concurrency::ConcurrencyGate;
use crate::content::ContentService;
use crate::custom_root::CustomRootState;
use crate::discord::{DiscordPresence, PresencePhase};
use crate::error::CoreResult;
use crate::instances::InstanceStore;
use crate::java::JavaManager;
use crate::launch::LaunchOrchestrator;
use crate::minecraft::MinecraftService;
use crate::news::NewsService;
use crate::paths::{
    default_config_root, default_settings_root, ensure_path_layout, resolve_path_layout, PathLayout,
};
use crate::progress::EventBus;
use crate::settings::SettingsStore;
use crate::skins::{SkinApplier, SkinStore};
use crate::updater::UpdaterService;
use crate::versions::VersionService;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

pub struct AppState {
    pub layout: PathLayout,
    pub settings: Arc<SettingsStore>,
    pub instances: Arc<InstanceStore>,
    pub settings_root: PathBuf,
    pub config_root: PathBuf,
    pub is_dev: bool,
    pub custom_root: Mutex<CustomRootState>,
    pub default_config_root: PathBuf,
    pub auth: Arc<AuthProvider>,
    pub session_proxy: Arc<SessionJoinProxy>,
    pub events: Arc<EventBus>,
    pub concurrency: Arc<ConcurrencyGate>,
    pub java: Arc<JavaManager>,
    pub versions: Arc<VersionService>,
    pub minecraft: Arc<MinecraftService>,
    pub launch: Arc<LaunchOrchestrator>,
    pub content: Arc<ContentService>,
    pub skins: Arc<SkinStore>,
    pub skin_applier: Arc<SkinApplier>,
    pub news: Arc<NewsService>,
    pub updater: Arc<UpdaterService>,
    pub discord: Arc<DiscordPresence>,
    update_failed: OnceLock<Value>,
}

impl AppState {
    pub fn bootstrap(dev_root: Option<&Path>) -> CoreResult<Arc<Self>> {
        // 秘密情報は .env / OS 環境変数のみ。ソース・IPC・ログに出さない。
        // dev_root は apps/desktop/.fledge-root なので、親を数段たどってリポジトリ直下の .env も拾う。
        {
            let mut candidates: Vec<std::path::PathBuf> = Vec::new();
            if let Ok(cwd) = std::env::current_dir() {
                candidates.extend(crate::env_file::dotenv_candidates_from(&cwd, 6));
            }
            if let Some(root) = dev_root {
                candidates.extend(crate::env_file::dotenv_candidates_from(root, 6));
            }
            candidates.sort();
            candidates.dedup();
            let refs: Vec<&Path> = candidates.iter().map(|p| p.as_path()).collect();
            crate::env_file::load_dotenv_files(&refs);
        }

        let is_dev = dev_root.is_some() || std::env::var_os("FLEDGE_DEV").is_some();
        let settings_root = default_settings_root(dev_root);
        let default_config = default_config_root(dev_root);
        let custom = CustomRootState::resolve(&settings_root, &default_config);
        let config_root = custom.active_config_root.clone();
        let layout = resolve_path_layout(&config_root, &settings_root);
        ensure_path_layout(&layout)?;

        let settings = Arc::new(SettingsStore::new(layout.clone()));
        let instances = Arc::new(InstanceStore::new(layout.clone()));
        let settings_value = settings.get()?;
        let concurrency = ConcurrencyGate::from_settings(&settings_value);
        let msa = settings_value
            .get("msaClientId")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let vault = TokenVault::new(&layout.accounts);
        let auth = Arc::new(AuthProvider::new(vault));
        auth.set_client_id(msa.as_deref());
        let _ = auth.hydrate_from_vault();
        let session_proxy = Arc::new(SessionJoinProxy::new(Arc::clone(&auth)));
        let events = Arc::new(EventBus::new());
        let java = Arc::new(JavaManager::new(
            layout.clone(),
            Arc::clone(&events),
            Arc::clone(&concurrency),
        ));
        let versions = Arc::new(VersionService::new(&layout));
        let minecraft = Arc::new(MinecraftService::new(
            layout.clone(),
            Arc::clone(&events),
            Arc::clone(&settings),
            Arc::clone(&concurrency),
        ));
        let launch = Arc::new(LaunchOrchestrator::new(
            Arc::clone(&auth),
            Arc::clone(&session_proxy),
            Arc::clone(&java),
            Arc::clone(&minecraft),
            Arc::clone(&events),
            Arc::clone(&instances),
            Arc::clone(&settings),
        ));

        let default_skins_dir = resolve_default_skins_dir(dev_root);
        let skins = Arc::new(SkinStore::new(layout.clone(), default_skins_dir));
        let skin_applier = Arc::new(SkinApplier::new(Arc::clone(&skins), Arc::clone(&auth)));
        let content = Arc::new(ContentService::new(
            Arc::clone(&instances),
            Arc::clone(&settings),
            Arc::clone(&versions),
            Arc::clone(&events),
            Arc::clone(&concurrency),
            PathBuf::from(&layout.content_library),
        ));
        let news = Arc::new(NewsService::new(layout.clone(), Arc::clone(&events)));
        let updater = Arc::new(UpdaterService::new(
            layout.clone(),
            Arc::clone(&settings),
            Arc::clone(&events),
        ));
        let discord = Arc::new(DiscordPresence::new());
        if settings_value
            .get("discordRichPresence")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            discord.set_enabled(true);
        }

        Ok(Arc::new(Self {
            layout,
            settings,
            instances,
            settings_root,
            config_root,
            is_dev,
            custom_root: Mutex::new(custom),
            default_config_root: default_config,
            auth,
            session_proxy,
            events,
            concurrency,
            java,
            versions,
            minecraft,
            launch,
            content,
            skins,
            skin_applier,
            news,
            updater,
            discord,
            update_failed: OnceLock::new(),
        }))
    }

    /// Sync Discord Rich Presence from a launch-state event payload.
    pub fn sync_discord_from_launch_state(&self, payload: &Value) {
        let state = payload
            .get("state")
            .and_then(|v| v.as_str())
            .unwrap_or("idle");
        let Some(phase) = PresencePhase::from_launch_state(state) else {
            return;
        };

        if matches!(
            phase,
            PresencePhase::Preparing | PresencePhase::Launching | PresencePhase::Running
        ) {
            let profile_id = payload
                .get("profileId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| {
                    self.settings
                        .get()
                        .ok()
                        .and_then(|s| {
                            s.get("selectedInstanceId")
                                .and_then(|v| v.as_str())
                                .map(|x| x.to_string())
                        })
                });
            let instance_name = profile_id.and_then(|id| {
                self.instances
                    .get(&id)
                    .ok()
                    .flatten()
                    .and_then(|p| p.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
            });
            self.discord.set_context(phase, instance_name);
            return;
        }

        // idle / exited / error — fall back to another busy session if any
        let busy = self.launch.list_sessions();
        if let Some(session) = busy.iter().find(|s| {
            matches!(
                s.get("state").and_then(|v| v.as_str()),
                Some("preparing" | "launching" | "running")
            )
        }) {
            let phase = session
                .get("state")
                .and_then(|v| v.as_str())
                .and_then(PresencePhase::from_launch_state)
                .unwrap_or(PresencePhase::Idle);
            let instance_name = session
                .get("profileId")
                .and_then(|v| v.as_str())
                .and_then(|id| {
                    self.instances
                        .get(id)
                        .ok()
                        .flatten()
                        .and_then(|p| p.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
                });
            self.discord.set_context(phase, instance_name);
            return;
        }

        self.discord.set_context(PresencePhase::Idle, None);
    }
    pub fn path_info(&self) -> Value {
        serde_json::to_value(&self.layout).unwrap_or(json!({}))
    }

    pub fn app_directory_info(&self) -> Value {
        self.custom_root.lock().info_json(false)
    }

    pub fn set_app_directory(&self, next: Option<&str>) -> CoreResult<Value> {
        self.custom_root.lock().set_directory(next)
    }

    pub fn startup_info(&self) -> Value {
        let update_failed = self
            .update_failed
            .get_or_init(|| self.detect_failed_update())
            .clone();
        let _ = self.prepare_post_update_settings();
        let updated = argv_has("--updated");
        let post_install = argv_has("--fledge-post-install");
        let notice = self.resolve_update_notice(updated, post_install);
        json!({
          "isUpdatedStart": updated,
          "isPostInstallStart": post_install,
          "updateNotice": notice,
          "updateFailed": update_failed,
        })
    }

    /// 更新を適用したのに旧版のまま起動した（インストーラが本体を置き換えられなかった）。
    /// 「更新しました」と誤表示せず、失敗として案内して再試行できるようにする。
    fn detect_failed_update(&self) -> Value {
        use crate::updater::{compare_versions, APP_VERSION};
        let Ok(settings) = self.settings.get() else {
            return Value::Null;
        };
        let Some(target) = settings
            .get("updateAckPending")
            .and_then(|p| p.get("toVersion"))
            .and_then(|v| v.as_str())
            .filter(|t| !t.is_empty())
            .map(str::to_string)
        else {
            return Value::Null;
        };
        if compare_versions(APP_VERSION, &target) >= 0 {
            return Value::Null;
        }
        tracing::warn!(current = APP_VERSION, target = %target, "app update was not applied");
        let _ = self.settings.set(json!({ "updateAckPending": Value::Null }));
        json!({ "fromVersion": APP_VERSION, "toVersion": target })
    }

    fn prepare_post_update_settings(&self) -> CoreResult<()> {
        use crate::updater::APP_VERSION;
        let settings = self.settings.get()?;
        let updated = argv_has("--updated");
        let post_install = argv_has("--fledge-post-install");
        let last = settings
            .get("lastAppVersion")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let pending = settings.get("updateAckPending").cloned();
        let pending_for_current = pending.as_ref().is_some_and(|p| {
            p.get("toVersion")
                .and_then(|v| v.as_str())
                .map(|t| t == APP_VERSION || t.is_empty())
                .unwrap_or(false)
        });
        let version_bumped = last.as_ref().is_some_and(|l| l != APP_VERSION);
        let onboarding_done = settings
            .get("installOnboardingCompleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        // Fresh after factory reset
        if last.is_none() && !onboarding_done && pending.is_none() && !post_install {
            let _ = self.settings.set(json!({
              "lastAppVersion": APP_VERSION,
              "updateAckPending": Value::Null,
            }));
            return Ok(());
        }

        // Brand-new install: record version, no update dialog
        if post_install && !updated {
            if last.as_deref() != Some(APP_VERSION) {
                let _ = self.settings.set(json!({ "lastAppVersion": APP_VERSION }));
            }
            return Ok(());
        }

        let looks_like_update = updated || pending_for_current || version_bumped;
        if !looks_like_update {
            if pending.is_none() && last.as_deref() != Some(APP_VERSION) {
                let _ = self.settings.set(json!({ "lastAppVersion": APP_VERSION }));
            }
            return Ok(());
        }

        let mut patch = json!({});
        if !onboarding_done {
            patch
                .as_object_mut()
                .unwrap()
                .insert("installOnboardingCompleted".into(), json!(true));
            patch
                .as_object_mut()
                .unwrap()
                .insert("termsAcceptedInApp".into(), json!(true));
            patch
                .as_object_mut()
                .unwrap()
                .insert("privacyNoticeAcknowledged".into(), json!(true));
        }
        if !pending_for_current {
            let from = pending
                .as_ref()
                .and_then(|p| p.get("fromVersion"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| last.clone())
                .unwrap_or_default();
            let notes = pending
                .as_ref()
                .and_then(|p| p.get("releaseNotes"))
                .cloned()
                .unwrap_or(Value::Null);
            patch.as_object_mut().unwrap().insert(
                "updateAckPending".into(),
                json!({
                  "fromVersion": from,
                  "toVersion": APP_VERSION,
                  "releaseNotes": notes,
                }),
            );
        }
        if patch.as_object().map(|o| !o.is_empty()).unwrap_or(false) {
            let _ = self.settings.set(patch);
        }
        Ok(())
    }

    fn resolve_update_notice(&self, updated: bool, post_install: bool) -> Value {
        use crate::updater::APP_VERSION;
        let Ok(settings) = self.settings.get() else {
            return Value::Null;
        };
        let pending = settings.get("updateAckPending");
        let last = settings
            .get("lastAppVersion")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let onboarding_done = settings
            .get("installOnboardingCompleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let pending_for_current = pending.is_some_and(|p| {
            p.get("toVersion")
                .and_then(|v| v.as_str())
                .map(|t| t == APP_VERSION)
                .unwrap_or(false)
        });
        let version_bumped = !last.is_empty() && last != APP_VERSION;

        if last.is_empty() && !onboarding_done && pending.is_none() && !post_install {
            return Value::Null;
        }
        if !pending_for_current && !updated && !version_bumped {
            return Value::Null;
        }
        if post_install && !updated && !pending_for_current {
            return Value::Null;
        }

        let from = pending
            .and_then(|p| p.get("fromVersion"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(last);
        let notes = pending
            .and_then(|p| p.get("releaseNotes"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        json!({
          "fromVersion": from,
          "toVersion": APP_VERSION,
          "releaseNotes": notes,
        })
    }

    /// ダウンロード用 caches / temp を消し、バージョン一覧・更新チェックのディスクキャッシュも落とす。
    pub fn clear_download_cache(&self) -> CoreResult<()> {
        let _ = self.updater.clear_cache();
        recreate_empty_dir(Path::new(&self.layout.cache))?;
        recreate_empty_dir(Path::new(&self.layout.temp))?;
        let _ = self.versions.clear_cache();
        tracing::info!("download cache cleared");
        Ok(())
    }

    pub fn factory_reset(&self) -> CoreResult<()> {
        let emit = |current: u32, total: u32, message_key: &str, status: &str| {
            let total_f = f64::from(total.max(1));
            let current_f = f64::from(current);
            self.events.emit_progress(crate::progress::ProgressEvent {
                scope: "download".into(),
                kind: Some("factory-reset".into()),
                session_id: None,
                job_id: Some("factory-reset".into()),
                current: current_f,
                total: total_f,
                percent: Some(((current_f / total_f) * 100.0).round()),
                bytes_per_second: None,
                message_key: Some(message_key.into()),
                status: Some(status.into()),
                meta: None,
            });
        };

        emit(0, 1, "settings.factoryReset.progress.stopping", "active");
        self.launch.stop_all();
        self.session_proxy.stop();
        self.discord.destroy();
        let _ = self.auth.vault().clear();
        let _ = self.versions.clear_cache();

        let custom = self.custom_root.lock().clone();
        let extra_roots = crate::factory_reset::collect_factory_reset_data_roots(
            &self.settings_root,
            &self.config_root,
            &self.default_config_root,
            &custom.configured_config_root,
        );

        let result = crate::factory_reset::factory_reset(
            &self.layout,
            &self.settings_root,
            &self.config_root,
            &extra_roots,
            |progress| {
                emit(
                    progress.current,
                    progress.total,
                    progress.message_key,
                    "active",
                );
            },
        );

        self.settings.clear_cache();

        match result {
            Ok(()) => {
                emit(1, 1, "settings.factoryReset.progress.done", "completed");
                Ok(())
            }
            Err(err) => {
                emit(0, 1, "settings.factoryReset.progress.failed", "failed");
                Err(err)
            }
        }
    }

    pub fn string_list_from_settings(&self, key: &str) -> Vec<String> {
        self.settings
            .get()
            .ok()
            .and_then(|s| s.get(key).cloned())
            .and_then(|v| v.as_array().cloned())
            .map(|arr| {
                arr.into_iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn auth_status_payload(status: AuthStatus, account: Option<crate::auth::AccountView>) -> Value {
        let mut obj = json!({ "status": status.as_str() });
        if let Some(account) = account {
            obj.as_object_mut()
                .unwrap()
                .insert("account".into(), serde_json::to_value(account).unwrap_or(Value::Null));
        }
        obj
    }
}

fn resolve_default_skins_dir(dev_root: Option<&Path>) -> Option<PathBuf> {
    if let Ok(env) = std::env::var("FLEDGE_SKINS_DIR") {
        let p = PathBuf::from(env);
        if p.is_dir() {
            return Some(p);
        }
    }
    if let Some(dev) = dev_root {
        // apps/desktop/.fledge-root → apps/desktop/resources/skins
        let candidate = dev
            .parent()
            .map(|p| p.join("resources").join("skins"))
            .unwrap_or_else(|| PathBuf::from("resources/skins"));
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            for candidate in [
                parent.join("skins"),
                parent.join("resources").join("skins"),
            ] {
                if candidate.is_dir() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn recreate_empty_dir(path: &Path) -> CoreResult<()> {
    if path.exists() {
        fs::remove_dir_all(path)?;
    }
    fs::create_dir_all(path)?;
    Ok(())
}

fn argv_has(flag: &str) -> bool {
    std::env::args().any(|a| a == flag)
}
