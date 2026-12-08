//! Fledge launcher core — path layout, settings, and domain services.

#![recursion_limit = "256"]

mod app;
mod auth;
mod concurrency;
mod content;
mod custom_root;
mod download;
mod discord;
mod env_file;
mod error;
mod factory_reset;
mod fs_atomic;
mod instances;
mod java;
mod launch;
mod minecraft;
mod news;
mod paths;
mod progress;
mod settings;
mod settings_options_flg;
mod skins;
mod theme_custom;
mod thread_priority;
mod updater;
mod versions;

pub use concurrency::{ConcurrencyGate, GateClass};

pub use app::AppState;
pub use auth::{
    auth_authorize_url, extract_code_from_url, AccountView, AuthProvider, AuthStatus,
    SessionJoinProxy, TokenVault, DEFAULT_MSA_CLIENT_ID, MSA_REDIRECT_URI,
};
pub use content::ContentService;
pub use theme_custom::{
    import_custom_image, remove_custom_image, resolve_custom_image_path, CUSTOM_THEME_HISTORY_MAX,
};
pub use custom_root::{peek_hardware_acceleration, CustomRootState};
pub use discord::{DiscordPresence, PresencePhase};
pub use error::{CoreError, CoreResult};
pub use factory_reset::{collect_factory_reset_data_roots, factory_reset, FactoryResetProgress};
pub use instances::{CreateDefaults, InstanceStore};
pub use java::{JavaManager, JavaRuntimeView, JavaVerifyResult, JAVA_MANAGED_MAJORS};
pub use launch::LaunchOrchestrator;
pub use minecraft::MinecraftService;
pub use news::NewsService;
pub use paths::{
    default_settings_root, ensure_path_layout, resolve_path_layout, PathLayout,
};
pub use progress::{EventBus, ProgressEvent};
pub use settings::SettingsStore;
pub use settings_options_flg::{
    build_options_flg_text, parse_options_flg_text, read_and_import_options_flg_file,
    write_options_flg_file,
};
pub use skins::{
    decode_thumb_data_url, fetch_active_minecraft_skin, fetch_cape_texture_data_url, hash_skin_png,
    SkinApplier, SkinStore,
};
pub use updater::{
    find_uninstaller, open_apps_and_features, resolve_install_root, schedule_complete_uninstall,
    spawn_installer_after_exit, updater_staging_dir, wipe_fledge_user_data, UpdaterService,
    APP_VERSION,
};
pub use versions::{LoaderVersionListResult, VersionListResult, VersionService};
