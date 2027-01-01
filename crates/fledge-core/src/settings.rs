use crate::error::CoreResult;
use crate::fs_atomic::write_atomic;
use crate::paths::PathLayout;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

fn default_settings() -> Value {
    json!({
      "selectedInstanceId": null,
      "lastPlayedInstanceId": null,
      "locale": "ja",
      "defaultMemoryMaxMb": 4096,
      "defaultJvmArgs": [],
      "minecraftInitialSettings": {},
      "showSnapshots": false,
      "gameFullscreen": false,
      "gameWindowWidth": 1280,
      "gameWindowHeight": 720,
      "launcherWindowWidth": 1280,
      "launcherWindowHeight": 720,
      "uiScale": "normal",
      "uiScaleVersion": 3,
      "libraryCardSize": 3,
      "startupPage": "home",
      "themeFamily": "standard",
      "themeMode": "light",
      "seasonThemeId": null,
      "customThemeImageId": null,
      "customThemeHistory": [],
      "themeColor": { "r": 247, "g": 250, "b": 252 },
      "themeAccentColor": { "r": 107, "g": 197, "b": 217 },
      "hardwareAcceleration": true,
      "sandboxEnabled": false,
      "minimizeOnLaunch": false,
      "focusOnGameExit": false,
      "discordRichPresence": false,
      "homeNewsVisible": true,
      "privacyNoticeAcknowledged": false,
      "installOnboardingCompleted": false,
      "termsAcceptedInApp": false,
      "updateAckPending": null,
      "javaPreferredMajors": [21, 17, 8],
      "concurrentDownloads": 10,
      "maxWriteConcurrency": 10,
      "selectedSkinId": "steve",
      "skinModel": "wide",
      "skinCapeIds": {},
      "librarySortMode": "name",
      "libraryInstanceOrder": [],
      "contentFavorites": []
    })
}

pub struct SettingsStore {
    layout: PathLayout,
    cache: Mutex<Option<Value>>,
    /// 読み込み→マージ→保存を直列化する（`cache` だけでは同時 `set` の取りこぼしを防げない）
    write_lock: Mutex<()>,
}

impl SettingsStore {
    pub fn new(layout: PathLayout) -> Self {
        Self {
            layout,
            cache: Mutex::new(None),
            write_lock: Mutex::new(()),
        }
    }

    fn file_path(&self) -> PathBuf {
        PathBuf::from(&self.layout.settings).join("settings.json")
    }

    pub fn get(&self) -> CoreResult<Value> {
        if let Some(cached) = self.cache.lock().clone() {
            return Ok(cached);
        }
        let _guard = self.write_lock.lock();
        self.load_locked()
    }

    fn load_locked(&self) -> CoreResult<Value> {
        if let Some(cached) = self.cache.lock().clone() {
            return Ok(cached);
        }
        let path = self.file_path();
        let (settings, dirty) = match fs::read_to_string(&path) {
            Ok(raw) => {
                let mut parsed: Value = serde_json::from_str(&raw)?;
                let dirty = self.migrate_inplace(&mut parsed);
                (merge_defaults(default_settings(), parsed), dirty)
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => (default_settings(), false),
            Err(err) => return Err(err.into()),
        };
        if dirty {
            self.save(&settings)?;
        } else {
            *self.cache.lock() = Some(settings.clone());
        }
        Ok(settings)
    }

    pub fn set(&self, partial: Value) -> CoreResult<Value> {
        let _guard = self.write_lock.lock();
        let mut current = self.load_locked()?;
        // オブジェクト全体を差し替えるキー（deep merge だと空 {} でも子キーが残る）
        const REPLACE_ROOT_KEYS: &[&str] = &[
            "minecraftInitialSettings",
            "skinCapeIds",
            "contentFavorites",
            "libraryInstanceOrder",
        ];
        let mut patch = partial;
        if let (Some(c), Some(p)) = (current.as_object_mut(), patch.as_object_mut()) {
            for key in REPLACE_ROOT_KEYS {
                if let Some(v) = p.remove(*key) {
                    c.insert((*key).to_string(), v);
                }
            }
        }
        deep_merge(&mut current, &patch);
        let _ = self.migrate_inplace(&mut current);
        self.save(&current)?;
        Ok(current)
    }

    pub fn reset(&self) -> CoreResult<Value> {
        // ウェルカム／利用規約は完全リセット時のみ再表示する。設定リセットでは完了フラグを残す。
        // スキン選択は Electron 0.4 と同様に既定へ戻す（アカウント／Java は触らない）。
        let _guard = self.write_lock.lock();
        let previous = self.load_locked().ok();
        let mut settings = default_settings();
        if let (Some(prev), Some(obj)) = (previous.as_ref(), settings.as_object_mut()) {
            for key in [
                "installOnboardingCompleted",
                "termsAcceptedInApp",
                "privacyNoticeAcknowledged",
            ] {
                if let Some(v) = prev.get(key) {
                    obj.insert(key.into(), v.clone());
                }
            }
        }
        self.save(&settings)?;
        Ok(settings)
    }

    pub fn clear_cache(&self) {
        *self.cache.lock() = None;
    }

    pub fn reload(&self) -> CoreResult<Value> {
        let _guard = self.write_lock.lock();
        self.clear_cache();
        self.load_locked()
    }

    fn save(&self, settings: &Value) -> CoreResult<()> {
        let pretty = serde_json::to_string_pretty(settings)?;
        write_atomic(&self.file_path(), pretty.as_bytes())?;
        *self.cache.lock() = Some(settings.clone());
        Ok(())
    }

    /// 移行で値が変わったら true（TS SettingsStore と揃える）
    fn migrate_inplace(&self, parsed: &mut Value) -> bool {
        let Some(obj) = parsed.as_object_mut() else {
            return false;
        };
        let mut dirty = false;

        // 旧ランチャー窓設定キーを Minecraft 表示設定へ移行
        if obj.get("gameFullscreen").is_none() {
            if let Some(v) = obj.get("fullscreen").cloned() {
                obj.insert("gameFullscreen".into(), v);
                dirty = true;
            }
        }
        if obj.get("gameWindowWidth").is_none() {
            if let Some(v) = obj.get("windowWidth").cloned() {
                obj.insert("gameWindowWidth".into(), v);
                dirty = true;
            }
        }
        if obj.get("gameWindowHeight").is_none() {
            if let Some(v) = obj.get("windowHeight").cloned() {
                obj.insert("gameWindowHeight".into(), v);
                dirty = true;
            }
        }
        for key in ["fullscreen", "windowWidth", "windowHeight"] {
            if obj.remove(key).is_some() {
                dirty = true;
            }
        }

        if let Some(mem) = obj.get("defaultMemoryMaxMb").and_then(|v| v.as_u64()) {
            if mem > 49152 {
                obj.insert("defaultMemoryMaxMb".into(), Value::from(49152u64));
                dirty = true;
            }
        }

        for key in [
            "curseforgeApiKey",
            "curseforgeApiKeyConfigured",
            "curseforgeApiKeyFromEnv",
            "useOsWindowChrome",
            "varietyThemeId",
            "varietyVariantId",
            "themeImageLight",
            "themeImageDark",
        ] {
            if obj.remove(key).is_some() {
                dirty = true;
            }
        }

        // 廃止したテーマ系統はスタンダードへ戻す
        if matches!(
            obj.get("themeFamily").and_then(|v| v.as_str()),
            Some("variety") | Some("image")
        ) {
            obj.insert("themeFamily".into(), Value::from("standard"));
            dirty = true;
        }

        // カスタム背景は名前なし（旧 fileName を落とす）
        if let Some(Value::Array(history)) = obj.get_mut("customThemeHistory") {
            for entry in history.iter_mut() {
                if let Some(map) = entry.as_object_mut() {
                    if map.remove("fileName").is_some() {
                        dirty = true;
                    }
                }
            }
        }

        // 旧既定（同時DL 8 / 書き込み 4）は両方 10 へ
        let concurrent = obj.get("concurrentDownloads").and_then(|v| v.as_u64());
        let write = obj.get("maxWriteConcurrency").and_then(|v| v.as_u64());
        if concurrent == Some(8) && write == Some(4) {
            obj.insert("concurrentDownloads".into(), Value::from(10u64));
            obj.insert("maxWriteConcurrency".into(), Value::from(10u64));
            dirty = true;
        }

        const LAUNCHER_MIN_W: u64 = 960;
        const LAUNCHER_MIN_H: u64 = 540;
        const GAME_MIN_W: u64 = 1280;
        const GAME_MIN_H: u64 = 720;
        if let Some(w) = obj.get("launcherWindowWidth").and_then(|v| v.as_u64()) {
            if w < LAUNCHER_MIN_W {
                obj.insert("launcherWindowWidth".into(), Value::from(LAUNCHER_MIN_W));
                dirty = true;
            }
        }
        if let Some(h) = obj.get("launcherWindowHeight").and_then(|v| v.as_u64()) {
            if h < LAUNCHER_MIN_H {
                obj.insert("launcherWindowHeight".into(), Value::from(LAUNCHER_MIN_H));
                dirty = true;
            }
        }
        if let Some(w) = obj.get("gameWindowWidth").and_then(|v| v.as_u64()) {
            if w < GAME_MIN_W {
                obj.insert("gameWindowWidth".into(), Value::from(GAME_MIN_W));
                dirty = true;
            }
        }
        if let Some(h) = obj.get("gameWindowHeight").and_then(|v| v.as_u64()) {
            if h < GAME_MIN_H {
                obj.insert("gameWindowHeight".into(), Value::from(GAME_MIN_H));
                dirty = true;
            }
        }

        // カラーテーマにアクセントが無い旧設定へ既定値を足す
        if obj.get("themeMode").and_then(|v| v.as_str()) == Some("color")
            && (obj.get("themeAccentColor").is_none()
                || obj.get("themeAccentColor").map(|v| v.is_null()).unwrap_or(false))
        {
            obj.insert(
                "themeAccentColor".into(),
                json!({ "r": 107, "g": 197, "b": 217 }),
            );
            dirty = true;
        }

        // 既存ユーザーの settings.json にはインストールチュートリアル未実施扱いにしない
        if !obj.contains_key("installOnboardingCompleted") {
            obj.insert("installOnboardingCompleted".into(), Value::Bool(true));
            dirty = true;
        }

        // インスタンスカードサイズ: 旧 string → 1〜5 の数値
        match obj.get("libraryCardSize").cloned() {
            Some(Value::String(s)) => {
                let n = match s.as_str() {
                    "compact" => 2,
                    "large" => 4,
                    _ => 3,
                };
                obj.insert("libraryCardSize".into(), Value::from(n));
                dirty = true;
            }
            Some(Value::Number(n)) => {
                let v = n.as_i64().unwrap_or(3).clamp(1, 5) as i64;
                if n.as_i64() != Some(v) {
                    obj.insert("libraryCardSize".into(), Value::from(v));
                    dirty = true;
                }
            }
            _ => {}
        }

        // UIサイズ: minimal→compact / 旧 normal(1.0)→一時 large → 標準を normal(1.0) に戻す
        let version = obj
            .get("uiScaleVersion")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        if version < 2 {
            match obj.get("uiScale").and_then(|v| v.as_str()) {
                Some("minimal") => {
                    obj.insert("uiScale".into(), Value::String("compact".into()));
                }
                Some("normal") => {
                    obj.insert("uiScale".into(), Value::String("large".into()));
                }
                _ => {}
            }
            obj.insert("uiScaleVersion".into(), Value::from(2));
            dirty = true;
        }
        let version = obj
            .get("uiScaleVersion")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        if version < 3 {
            // v2 で標準サイズ扱いだった large を、新しい標準 normal へ寄せる
            if obj.get("uiScale").and_then(|v| v.as_str()) == Some("large") {
                obj.insert("uiScale".into(), Value::String("normal".into()));
            }
            obj.insert("uiScaleVersion".into(), Value::from(3));
            dirty = true;
        }
        dirty
    }
}

fn merge_defaults(mut defaults: Value, overlay: Value) -> Value {
    deep_merge(&mut defaults, &overlay);
    defaults
}

fn deep_merge(target: &mut Value, patch: &Value) {
    match (target, patch) {
        (Value::Object(t), Value::Object(p)) => {
            for (k, v) in p {
                if v.is_null() {
                    t.insert(k.clone(), Value::Null);
                    continue;
                }
                match t.get_mut(k) {
                    Some(existing) if existing.is_object() && v.is_object() => {
                        deep_merge(existing, v);
                    }
                    _ => {
                        t.insert(k.clone(), v.clone());
                    }
                }
            }
        }
        (t, p) => *t = p.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::resolve_path_layout;
    use std::sync::Arc;

    #[test]
    fn concurrent_set_keeps_every_key() {
        let root = std::env::temp_dir().join(format!("fledge-settings-{}", uuid::Uuid::new_v4().simple()));
        let store = Arc::new(SettingsStore::new(resolve_path_layout(&root, &root)));
        let threads: Vec<_> = (0..8)
            .map(|t| {
                let store = Arc::clone(&store);
                std::thread::spawn(move || {
                    for i in 0..25 {
                        store.set(json!({ format!("k{t}_{i}"): i })).unwrap();
                    }
                })
            })
            .collect();
        for th in threads {
            th.join().unwrap();
        }
        let on_disk = store.reload().unwrap();
        let missing = (0..8)
            .flat_map(|t| (0..25).map(move |i| format!("k{t}_{i}")))
            .filter(|k| on_disk.get(k).is_none())
            .count();
        let _ = fs::remove_dir_all(&root);
        assert_eq!(missing, 0, "lost {missing} of 200 concurrent settings updates");
    }
}
