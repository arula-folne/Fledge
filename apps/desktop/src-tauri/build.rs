use std::fs;
use std::path::Path;

fn main() {
    check_versions_in_sync();
    tauri_build::build()
}

/// インストーラの FileVersion（tauri.conf）・更新判定（fledge-core の APP_VERSION）・
/// UI 表示（version.ts）が食い違うと、更新しても「旧版のまま」と判定され続ける。
/// `pnpm version:sync` 漏れをビルド時点で止める。
fn check_versions_in_sync() {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let repo = manifest_dir.join("../../..");
    let sources = [
        manifest_dir.join("tauri.conf.json"),
        repo.join("packages/shared/src/version.ts"),
        repo.join("crates/fledge-core/src/updater/version.rs"),
    ];
    for path in &sources {
        println!("cargo:rerun-if-changed={}", path.display());
    }

    let crate_version = env!("CARGO_PKG_VERSION").replace('-', "");
    let tauri_conf = read(&sources[0]);
    let tauri_version = tauri_conf
        .split("\"version\"")
        .nth(1)
        .and_then(|rest| rest.split('"').nth(1))
        .unwrap_or("")
        .replace('-', "");
    let ts_version = between(&read(&sources[1]), "export const APP_VERSION = '", "'");
    let rust_version = between(&read(&sources[2]), "pub const APP_VERSION: &str = \"", "\"");

    let all = [
        ("apps/desktop/src-tauri/Cargo.toml", crate_version.as_str()),
        ("apps/desktop/src-tauri/tauri.conf.json", tauri_version.as_str()),
        ("packages/shared/src/version.ts", ts_version.as_str()),
        ("crates/fledge-core/src/updater/version.rs", rust_version.as_str()),
    ];
    if all.iter().any(|(_, v)| *v != ts_version) {
        let detail = all
            .iter()
            .map(|(file, v)| format!("  {file}: {v}"))
            .collect::<Vec<_>>()
            .join("\n");
        panic!("app versions are out of sync; run `pnpm version:sync`\n{detail}");
    }
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
}

fn between(text: &str, start: &str, end: &str) -> String {
    text.split(start)
        .nth(1)
        .and_then(|rest| rest.split(end).next())
        .unwrap_or("")
        .to_string()
}
