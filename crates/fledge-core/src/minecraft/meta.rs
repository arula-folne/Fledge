//! Mojang の version manifest → version JSON 取得。

use crate::download::download_json;
use crate::error::{CoreError, CoreResult};
use parking_lot::Mutex;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use tokio::sync::OnceCell;

const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

type JsonCell = Arc<OnceCell<Value>>;

fn cells() -> &'static Mutex<HashMap<String, JsonCell>> {
    static CELLS: OnceLock<Mutex<HashMap<String, JsonCell>>> = OnceLock::new();
    CELLS.get_or_init(Default::default)
}

/// 初回セットアップでは Java の選定とインストールが同時に同じ JSON を求めるので、
/// 通信は 1 回にまとめる。失敗は保持しない（次の呼び出しで取り直す）。
pub async fn fetch_version_json(minecraft_version: &str) -> CoreResult<Value> {
    let cell = cells()
        .lock()
        .entry(minecraft_version.to_string())
        .or_default()
        .clone();
    cell.get_or_try_init(|| async {
        let manifest = download_json(MANIFEST_URL).await?;
        let url = manifest
            .get("versions")
            .and_then(|v| v.as_array())
            .ok_or_else(|| CoreError::msg("invalid version manifest"))?
            .iter()
            .find(|v| v.get("id").and_then(|x| x.as_str()) == Some(minecraft_version))
            .ok_or_else(|| CoreError::msg(format!("Version not found: {minecraft_version}")))?
            .get("url")
            .and_then(|v| v.as_str())
            .ok_or_else(|| CoreError::msg("version meta missing url"))?
            .to_string();
        download_json(&url).await
    })
    .await
    .cloned()
}

/// `javaVersion.majorVersion`（古い JSON には無い）。
pub fn java_major_of(version_json: &Value) -> Option<u32> {
    version_json
        .pointer("/javaVersion/majorVersion")
        .and_then(|v| v.as_u64())
        .filter(|m| *m >= 8)
        .and_then(|m| u32::try_from(m).ok())
}
