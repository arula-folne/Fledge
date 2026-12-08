//! CurseForge Core API (v1) client.
//!
//! API キーはプロセス環境変数 `FLEDGE_CURSEFORGE_API_KEY`（またはビルド時
//! `option_env!`）からのみ読む。IPC / ログ / フロントへは絶対に出さない。

use crate::content::modrinth::ResolvedContentFile;
use crate::error::{CoreError, CoreResult};
use crate::updater::APP_VERSION;
use serde_json::{json, Value};
use std::env;
use std::sync::OnceLock;

const API: &str = "https://api.curseforge.com/v1";
const MINECRAFT_GAME_ID: i32 = 432;

/// CurseForge Minecraft classId
const CLASS_MOD: i32 = 6;
const CLASS_RESOURCEPACK: i32 = 12;
const CLASS_MODPACK: i32 = 4471;
const CLASS_SHADER: i32 = 6552;
const CLASS_DATAPACK: i32 = 6945;

fn user_agent() -> String {
    format!("Fledge/{APP_VERSION} (https://github.com/arula-folne/Fledge; curseforge)")
}

/// ランタイム env → コンパイル時埋め込みの順。値そのものは返すが呼び出し側で漏洩させないこと。
pub fn api_key() -> Option<String> {
    static KEY: OnceLock<Option<String>> = OnceLock::new();
    KEY.get_or_init(|| {
        env::var("FLEDGE_CURSEFORGE_API_KEY")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                option_env!("FLEDGE_CURSEFORGE_API_KEY")
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            })
    })
    .clone()
}

pub fn is_available() -> bool {
    api_key().is_some()
}

pub struct CurseForgeProvider;

impl CurseForgeProvider {
    pub fn new() -> Self {
        Self
    }

    async fn api_get(&self, path_and_query: &str) -> CoreResult<Value> {
        let key = api_key().ok_or_else(|| {
            CoreError::msg(
                "CurseForge API key is not configured (set FLEDGE_CURSEFORGE_API_KEY)",
            )
        })?;
        let url = format!("{API}{path_and_query}");
        let ua = user_agent();
        crate::content::api_http::cached_json_get_with_headers(
            &url,
            &ua,
            None,
            &[("x-api-key", key.as_str())],
        )
        .await
    }

    pub async fn search(&self, query: &Value) -> CoreResult<Value> {
        let category = query
            .get("category")
            .and_then(|v| v.as_str())
            .unwrap_or("mod");
        let class_id = class_id_for_category(category).ok_or_else(|| {
            CoreError::msg(format!("Unsupported CurseForge category: {category}"))
        })?;
        let limit = query
            .get("limit")
            .and_then(|v| v.as_u64())
            .unwrap_or(20)
            .min(50);
        let offset = query.get("offset").and_then(|v| v.as_u64()).unwrap_or(0);
        let sort = query
            .get("sort")
            .and_then(|v| v.as_str())
            .unwrap_or("relevance");

        let mut params: Vec<(String, String)> = vec![
            ("gameId".into(), MINECRAFT_GAME_ID.to_string()),
            ("classId".into(), class_id.to_string()),
            ("pageSize".into(), limit.to_string()),
            ("index".into(), offset.to_string()),
            ("sortField".into(), sort_field(sort).to_string()),
            ("sortOrder".into(), "desc".into()),
        ];
        if let Some(q) = query.get("query").and_then(|v| v.as_str()) {
            let trimmed = q.trim();
            if !trimmed.is_empty() {
                params.push(("searchFilter".into(), trimmed.to_string()));
            }
        }
        if let Some(gv) = query.get("gameVersion").and_then(|v| v.as_str()) {
            if !gv.is_empty() {
                params.push(("gameVersion".into(), gv.to_string()));
            }
        }
        if let Some(loaders) = query.get("loaders").and_then(|v| v.as_array()) {
            if let Some(lt) = loaders
                .iter()
                .filter_map(|v| v.as_str())
                .find_map(mod_loader_type)
            {
                // API: modLoaderType は gameVersion とセットが推奨
                params.push(("modLoaderType".into(), lt.to_string()));
            }
        }

        let qs = encode_params(&params);
        let data = self.api_get(&format!("/mods/search?{qs}")).await?;
        let mods = data
            .get("data")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let hits: Vec<Value> = mods.iter().filter_map(|m| mod_to_project(m, category)).collect();
        let total = data
            .pointer("/pagination/totalCount")
            .and_then(|v| v.as_u64())
            .unwrap_or(hits.len() as u64);
        Ok(json!({
          "hits": hits,
          "total": total,
          "offset": offset,
          "limit": limit
        }))
    }

    pub async fn get_project(&self, project_id: &str) -> CoreResult<Value> {
        let id = parse_mod_id(project_id)?;
        let data = self.api_get(&format!("/mods/{id}")).await?;
        let raw = data
            .get("data")
            .cloned()
            .ok_or_else(|| CoreError::msg("CurseForge mod not found"))?;
        let category = category_from_class(raw.get("classId").and_then(|v| v.as_i64()).unwrap_or(CLASS_MOD as i64));
        let project = mod_to_detail(&raw, &category)?;
        Ok(json!({ "project": project, "versions": [] }))
    }

    pub async fn list_versions(
        &self,
        project_id: &str,
        game_version: Option<&str>,
        loaders: &[String],
    ) -> CoreResult<Vec<Value>> {
        let id = parse_mod_id(project_id)?;
        let mut params = vec![("pageSize".into(), "50".into())];
        if let Some(gv) = game_version.filter(|s| !s.is_empty()) {
            params.push(("gameVersion".into(), gv.to_string()));
        }
        if let Some(lt) = loaders.iter().map(|s| s.as_str()).find_map(mod_loader_type) {
            params.push(("modLoaderType".into(), lt.to_string()));
        }
        let qs = encode_params(&params);
        let data = self.api_get(&format!("/mods/{id}/files?{qs}")).await?;
        let files = data
            .get("data")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(files.into_iter().take(40).map(map_file_version).collect())
    }

    pub async fn resolve_install(
        &self,
        project_id: &str,
        category: &str,
        version_id: Option<&str>,
        game_version: Option<&str>,
        loaders: &[String],
    ) -> CoreResult<ResolvedContentFile> {
        let id = parse_mod_id(project_id)?;
        let page = self.get_project(project_id).await?;
        let project = page
            .get("project")
            .cloned()
            .ok_or_else(|| CoreError::msg("CurseForge mod not found"))?;

        let file = if let Some(vid) = version_id.filter(|s| !s.is_empty()) {
            let file_id = parse_mod_id(vid)?;
            let data = self.api_get(&format!("/mods/{id}/files/{file_id}")).await?;
            data.get("data")
                .cloned()
                .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?
        } else {
            let versions = self.list_versions(project_id, game_version, loaders).await?;
            let picked = crate::content::modrinth::pick_modrinth_version(versions)
                .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?;
            // list_versions は正規化済み。生ファイルが必要なので再取得
            let file_id = picked
                .get("id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?;
            let fid = parse_mod_id(file_id)?;
            let data = self.api_get(&format!("/mods/{id}/files/{fid}")).await?;
            data.get("data")
                .cloned()
                .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?
        };

        to_resolved_file(&project, &file, category)
    }

    pub async fn find_update(
        &self,
        project_id: &str,
        current_version_id: &str,
        _category: &str,
        game_version: Option<&str>,
        loaders: &[String],
    ) -> CoreResult<Option<(String, String)>> {
        let versions = self.list_versions(project_id, game_version, loaders).await?;
        let Some(latest) = crate::content::modrinth::pick_modrinth_version(versions) else {
            return Ok(None);
        };
        let vid = latest
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if vid.is_empty() || vid == current_version_id {
            return Ok(None);
        }
        let vnum = latest
            .get("versionNumber")
            .and_then(|v| v.as_str())
            .unwrap_or(vid.as_str())
            .to_string();
        Ok(Some((vid, vnum)))
    }
}

fn class_id_for_category(category: &str) -> Option<i32> {
    match category {
        "mod" => Some(CLASS_MOD),
        "resourcepack" => Some(CLASS_RESOURCEPACK),
        "modpack" => Some(CLASS_MODPACK),
        "shader" => Some(CLASS_SHADER),
        "datapack" => Some(CLASS_DATAPACK),
        _ => None,
    }
}

fn category_from_class(class_id: i64) -> String {
    match class_id as i32 {
        CLASS_RESOURCEPACK => "resourcepack".into(),
        CLASS_MODPACK => "modpack".into(),
        CLASS_SHADER => "shader".into(),
        CLASS_DATAPACK => "datapack".into(),
        _ => "mod".into(),
    }
}

fn sort_field(sort: &str) -> i32 {
    match sort {
        "downloads" => 6, // TotalDownloads
        "follows" | "relevance" => 2, // Popularity
        "newest" => 11,   // ReleasedDate
        "updated" => 3,   // LastUpdated
        _ => 2,
    }
}

fn mod_loader_type(loader: &str) -> Option<i32> {
    match loader.to_ascii_lowercase().as_str() {
        "forge" => Some(1),
        "fabric" => Some(4),
        "quilt" => Some(5),
        "neoforge" => Some(6),
        _ => None,
    }
}

fn parse_mod_id(raw: &str) -> CoreResult<u64> {
    raw.trim()
        .parse::<u64>()
        .map_err(|_| CoreError::msg(format!("Invalid CurseForge id: {raw}")))
}

fn release_type_to_channel(t: i64) -> &'static str {
    match t {
        1 => "release",
        2 => "beta",
        3 => "alpha",
        _ => "release",
    }
}

fn author_name(mod_obj: &Value) -> Option<String> {
    mod_obj
        .get("authors")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|a| a.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn logo_url(mod_obj: &Value) -> Option<String> {
    mod_obj
        .pointer("/logo/thumbnailUrl")
        .or_else(|| mod_obj.pointer("/logo/url"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn game_versions_from_file(file: &Value) -> Vec<String> {
    file.get("gameVersions")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .filter(|s| {
                    // ローダー名や "Client"/"Server" を除外し版っぽいものだけ
                    let lower = s.to_ascii_lowercase();
                    !(lower == "forge"
                        || lower == "fabric"
                        || lower == "quilt"
                        || lower == "neoforge"
                        || lower == "client"
                        || lower == "server"
                        || lower == "minecraft")
                        && (s.contains('.') || s.chars().all(|c| c.is_ascii_digit() || c == '.'))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn loaders_from_file(file: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = file.get("sortableGameVersions").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(name) = item
                .get("gameVersionName")
                .and_then(|v| v.as_str())
                .map(|s| s.to_ascii_lowercase())
            {
                if matches!(name.as_str(), "forge" | "fabric" | "quilt" | "neoforge") {
                    if !out.iter().any(|x| x == &name) {
                        out.push(name);
                    }
                }
            }
        }
    }
    if out.is_empty() {
        if let Some(arr) = file.get("gameVersions").and_then(|v| v.as_array()) {
            for v in arr {
                if let Some(s) = v.as_str() {
                    let lower = s.to_ascii_lowercase();
                    if matches!(lower.as_str(), "forge" | "fabric" | "quilt" | "neoforge") {
                        if !out.iter().any(|x| x == &lower) {
                            out.push(lower);
                        }
                    }
                }
            }
        }
    }
    out
}

fn loaders_from_mod_index(m: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let push = |out: &mut Vec<String>, name: &str| {
        if !out.iter().any(|x| x == name) {
            out.push(name.to_string());
        }
    };
    if let Some(arr) = m.get("latestFilesIndexes").and_then(|v| v.as_array()) {
        for f in arr {
            if let Some(lt) = f.get("modLoader").and_then(|v| v.as_i64()) {
                match lt {
                    1 => push(&mut out, "forge"),
                    4 => push(&mut out, "fabric"),
                    5 => push(&mut out, "quilt"),
                    6 => push(&mut out, "neoforge"),
                    _ => {}
                }
            }
        }
    }
    if out.is_empty() {
        if let Some(arr) = m.get("latestFiles").and_then(|v| v.as_array()) {
            for f in arr {
                for name in loaders_from_file(f) {
                    push(&mut out, &name);
                }
            }
        }
    }
    out
}

fn mod_to_project(m: &Value, fallback_category: &str) -> Option<Value> {
    let id = m.get("id")?.as_u64()?.to_string();
    let class_id = m.get("classId").and_then(|v| v.as_i64()).unwrap_or(CLASS_MOD as i64);
    let project_type = category_from_class(class_id);
    let _ = fallback_category;
    let cats: Vec<String> = m
        .get("categories")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|c| c.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let loaders = loaders_from_mod_index(m);
    Some(json!({
      "provider": "curseforge",
      "id": id,
      "slug": m.get("slug").and_then(|v| v.as_str()).unwrap_or(""),
      "name": m.get("name").and_then(|v| v.as_str()).unwrap_or(""),
      "description": m.get("summary").and_then(|v| v.as_str()).unwrap_or(""),
      "iconUrl": logo_url(m),
      "downloads": m.get("downloadCount").and_then(|v| v.as_u64()).unwrap_or(0),
      "follows": 0,
      "author": author_name(m),
      "displayCategories": cats,
      "dateModified": m.get("dateModified"),
      "categories": cats,
      "gameVersions": [],
      "loaders": loaders,
      "projectType": project_type
    }))
}

fn mod_to_detail(m: &Value, category: &str) -> CoreResult<Value> {
    let id = m
        .get("id")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| CoreError::msg("CurseForge mod missing id"))?
        .to_string();
    let cats: Vec<String> = m
        .get("categories")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|c| c.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let body = m
        .pointer("/links/websiteUrl")
        .and_then(|v| v.as_str())
        .map(|u| format!("[CurseForge]({u})\n"))
        .unwrap_or_default();
    // 説明本文は別エンドポイントだが、summary を本文代わりに使う
    let summary = m.get("summary").and_then(|v| v.as_str()).unwrap_or("");
    let body = format!("{body}{summary}");
    Ok(json!({
      "provider": "curseforge",
      "id": id,
      "slug": m.get("slug").and_then(|v| v.as_str()).unwrap_or(""),
      "name": m.get("name").and_then(|v| v.as_str()).unwrap_or(""),
      "description": summary,
      "iconUrl": logo_url(m),
      "downloads": m.get("downloadCount").and_then(|v| v.as_u64()).unwrap_or(0),
      "follows": 0,
      "author": author_name(m),
      "displayCategories": cats,
      "dateModified": m.get("dateModified"),
      "categories": cats,
      "gameVersions": m.get("latestFilesIndexes")
        .and_then(|v| v.as_array())
        .map(|a| {
          a.iter()
            .filter_map(|f| f.get("gameVersion").and_then(|g| g.as_str()).map(|s| s.to_string()))
            .collect::<Vec<_>>()
        })
        .unwrap_or_default(),
      "loaders": loaders_from_mod_index(m),
      "projectType": category,
      "body": body,
      "publishedAt": m.get("dateCreated"),
      "issuesUrl": m.pointer("/links/issuesUrl"),
      "sourceUrl": m.pointer("/links/sourceUrl"),
      "wikiUrl": m.pointer("/links/wikiUrl"),
      "donationUrls": [],
      "members": [],
      "gallery": m.get("screenshots").and_then(|v| v.as_array()).map(|a| {
        a.iter().filter_map(|s| {
          let url = s.get("url").and_then(|v| v.as_str())?;
          Some(json!({
            "url": url,
            "title": s.get("title").and_then(|v| v.as_str()).unwrap_or(""),
          }))
        }).collect::<Vec<_>>()
      }).unwrap_or_default()
    }))
}

fn map_file_version(file: Value) -> Value {
    let id = file
        .get("id")
        .and_then(|v| v.as_u64())
        .map(|n| n.to_string())
        .unwrap_or_default();
    let name = file
        .get("displayName")
        .and_then(|v| v.as_str())
        .or_else(|| file.get("fileName").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let version_number = file
        .get("displayName")
        .and_then(|v| v.as_str())
        .unwrap_or(name.as_str())
        .to_string();
    let release = file
        .get("releaseType")
        .and_then(|v| v.as_i64())
        .unwrap_or(1);
    json!({
      "id": id,
      "name": name,
      "versionNumber": version_number,
      "gameVersions": game_versions_from_file(&file),
      "loaders": loaders_from_file(&file),
      "featured": file.get("isAvailable").and_then(|v| v.as_bool()).unwrap_or(true),
      "datePublished": file.get("fileDate"),
      "downloads": file.get("downloadCount").and_then(|v| v.as_u64()).unwrap_or(0),
      "versionType": release_type_to_channel(release)
    })
}

fn file_download_url(file: &Value) -> Option<String> {
    if let Some(url) = file.get("downloadUrl").and_then(|v| v.as_str()) {
        if !url.is_empty() {
            return Some(url.to_string());
        }
    }
    // downloadUrl が null の場合のフォールバック（公開 CDN）
    let file_id = file.get("id").and_then(|v| v.as_u64())?;
    let file_name = file.get("fileName").and_then(|v| v.as_str())?;
    let id1 = file_id / 1000;
    let id2 = file_id % 1000;
    Some(format!(
        "https://edge.forgecdn.net/files/{id1}/{id2}/{}",
        urlencoding_simple(file_name)
    ))
}

fn sha1_from_file(file: &Value) -> Option<String> {
    file.get("hashes")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter().find_map(|h| {
                let algo = h.get("algo").and_then(|v| v.as_i64())?;
                // 1 = Sha1
                if algo == 1 {
                    h.get("value").and_then(|v| v.as_str()).map(|s| s.to_string())
                } else {
                    None
                }
            })
        })
}

fn to_resolved_file(project: &Value, file: &Value, category: &str) -> CoreResult<ResolvedContentFile> {
    let project_id = if let Some(s) = project.get("id").and_then(|v| v.as_str()) {
        s.to_string()
    } else if let Some(n) = file.get("modId").and_then(|v| v.as_u64()) {
        n.to_string()
    } else {
        return Err(CoreError::msg("Compatible version not found on CurseForge"));
    };
    let version_id = file
        .get("id")
        .and_then(|v| v.as_u64())
        .map(|n| n.to_string())
        .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?;
    let file_name = file
        .get("fileName")
        .and_then(|v| v.as_str())
        .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?
        .to_string();
    let download_url = file_download_url(file)
        .ok_or_else(|| CoreError::msg("Compatible version not found on CurseForge"))?;
    Ok(ResolvedContentFile {
        provider: "curseforge".into(),
        project_id,
        version_id,
        slug: project
            .get("slug")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        name: project
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        version_number: file
            .get("displayName")
            .and_then(|v| v.as_str())
            .unwrap_or(file_name.as_str())
            .to_string(),
        category: category.to_string(),
        file_name,
        download_url,
        icon_url: project
            .get("iconUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        sha1: sha1_from_file(file),
        sha512: None,
        size: file.get("fileLength").and_then(|v| v.as_u64()),
        env: None,
    })
}

fn encode_params(params: &[(String, String)]) -> String {
    params
        .iter()
        .map(|(k, v)| format!("{}={}", urlencoding_simple(k), urlencoding_simple(v)))
        .collect::<Vec<_>>()
        .join("&")
}

fn urlencoding_simple(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}
