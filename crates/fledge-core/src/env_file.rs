//! Load gitignored `.env` into the process environment (without overriding existing vars).
//! Used so `FLEDGE_CURSEFORGE_API_KEY` などをチャットやソースに書かずに渡せる。

use std::fs;
use std::path::{Path, PathBuf};

/// `start` 自身と親ディレクトリを最大 `max_up` 段たどり、各所の `.env` を候補にする。
pub fn dotenv_candidates_from(start: &Path, max_up: usize) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut cur = Some(start.to_path_buf());
    for _ in 0..=max_up {
        let Some(dir) = cur else { break };
        out.push(dir.join(".env"));
        cur = dir.parent().map(|p| p.to_path_buf());
    }
    out
}

/// `KEY=VALUE` 行だけを読む。既に環境にあるキーは上書きしない。空値・コメントは無視。
pub fn load_dotenv_files(candidates: &[&Path]) {
    for path in candidates {
        let Ok(text) = fs::read_to_string(path) else {
            continue;
        };
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let Some((key, value)) = line.split_once('=') else {
                continue;
            };
            let key = key.trim();
            if key.is_empty() {
                continue;
            }
            let value = value.trim().trim_matches('"').trim_matches('\'');
            if value.is_empty() {
                continue;
            }
            // 空文字で既にセットされている場合はファイルの値で埋める
            match std::env::var_os(key) {
                Some(existing) if !existing.is_empty() => continue,
                _ => std::env::set_var(key, value),
            }
        }
    }
}
