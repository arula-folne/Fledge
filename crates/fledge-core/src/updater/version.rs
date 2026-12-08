//! Version compare / generation lock — mirrors packages/shared.

pub const APP_VERSION: &str = "0.8.0";

// 更新判定はこの値で行う。Cargo.toml だけ上がった（`pnpm version:sync` 漏れ）ビルドは
// 新版を入れても旧版と名乗り続け、更新が終わらなくなるのでビルド自体を止める。
const _: () = assert!(
    same_version(APP_VERSION, env!("CARGO_PKG_VERSION")),
    "APP_VERSION does not match Cargo.toml version; run `pnpm version:sync`"
);

/// `0.3.0ut` (APP_VERSION) == `0.3.0-ut` (semver) — the sync script inserts the dash.
const fn same_version(app: &str, pkg: &str) -> bool {
    let a = app.as_bytes();
    let p = pkg.as_bytes();
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < p.len() {
        if p[j] == b'-' {
            j += 1;
            continue;
        }
        if a[i] != p[j] {
            return false;
        }
        i += 1;
        j += 1;
    }
    i == a.len() && j == p.len()
}

const GEN2_MIN_MINOR: u32 = 3;
const GEN3_MIN_MINOR: u32 = 5;

fn suffix_rank(suffix: &str) -> i32 {
    match suffix {
        "" => 8,
        "a" => 1,
        "b" => 2,
        "c" => 3,
        "ut" => 4,
        "up" => 5,
        "f" => 6,
        "rc" => 7,
        _ => 0,
    }
}

fn parse_segments(version: &str) -> Vec<(u32, String)> {
    let normalized = {
        let t = version.trim();
        if t.len() >= 4 && t[..4].eq_ignore_ascii_case("ver.") {
            &t[4..]
        } else if t.starts_with('v') || t.starts_with('V') {
            &t[1..]
        } else {
            t
        }
    };

    let mut segments: Vec<(u32, String)> = Vec::new();
    for part in normalized.split(['.', '-']) {
        let bytes = part.as_bytes();
        let mut i = 0;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        let num = if i > 0 {
            part[..i].parse::<u32>().unwrap_or(0)
        } else {
            0
        };
        let suffix = part[i..].to_ascii_lowercase();
        if i == 0 && !suffix.is_empty() {
            if let Some(prev) = segments.last_mut() {
                if prev.1.is_empty() {
                    prev.1 = suffix;
                    continue;
                }
            }
        }
        segments.push((num, suffix));
    }
    segments
}

/// Returns -1 if a < b, 0 if equal, 1 if a > b.
pub fn compare_versions(a: &str, b: &str) -> i32 {
    let pa = parse_segments(a);
    let pb = parse_segments(b);
    let len = pa.len().max(pb.len());
    for i in 0..len {
        let (da_num, da_suf) = pa.get(i).cloned().unwrap_or((0, String::new()));
        let (db_num, db_suf) = pb.get(i).cloned().unwrap_or((0, String::new()));
        if da_num < db_num {
            return -1;
        }
        if da_num > db_num {
            return 1;
        }
        if da_suf != db_suf {
            let ra = suffix_rank(&da_suf);
            let rb = suffix_rank(&db_suf);
            if ra != rb {
                return if ra < rb { -1 } else { 1 };
            }
            return if da_suf < db_suf { -1 } else { 1 };
        }
    }
    0
}

pub fn normalize_release_version(tag: &str) -> String {
    let t = tag.trim();
    if t.starts_with('v') || t.starts_with('V') {
        t[1..].to_string()
    } else {
        t.to_string()
    }
}

/// `0.x` の minor。世代ロックは 0.x 系だけの話なので、1.0 以降は常に最新世代扱い。
fn generation_minor(version: &str) -> u32 {
    let normalized = normalize_release_version(version);
    let mut parts = normalized.split('.');
    let major: String = parts
        .next()
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    if major.parse::<u32>().unwrap_or(0) > 0 {
        return u32::MAX;
    }
    let digits: String = parts
        .next()
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().unwrap_or(0)
}

/// `X.Y.Z` prefix of the Windows FileVersion (`X.Y.Z.0`) the installer should leave behind.
pub fn windows_file_version_prefix(version: &str) -> Option<String> {
    let normalized = normalize_release_version(version);
    let mut out = Vec::with_capacity(3);
    for part in normalized.split(['.', '-']).take(3) {
        let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() {
            return None;
        }
        out.push(digits.parse::<u32>().ok()?.to_string());
    }
    (out.len() == 3).then(|| out.join("."))
}

pub fn is_generation1_app(version: &str) -> bool {
    generation_minor(version) < GEN2_MIN_MINOR
}

pub fn is_eligible_generation1_update(target: &str) -> bool {
    generation_minor(target) < GEN2_MIN_MINOR
}

pub fn is_generation2_app(version: &str) -> bool {
    let minor = generation_minor(version);
    minor >= GEN2_MIN_MINOR && minor < GEN3_MIN_MINOR
}

pub fn is_eligible_generation2_update(target: &str) -> bool {
    generation_minor(target) < GEN3_MIN_MINOR
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compare_basic() {
        assert_eq!(compare_versions("0.4.6", "0.5.0"), -1);
        assert_eq!(compare_versions("0.5.0", "0.5.0"), 0);
        assert_eq!(compare_versions("0.5.0a", "0.5.0"), -1);
    }

    #[test]
    fn gen_locks() {
        assert!(is_generation2_app("0.4.6"));
        assert!(!is_generation2_app("0.5.0"));
        assert!(!is_eligible_generation2_update("0.5.0"));
    }

    #[test]
    fn major_releases_are_latest_generation() {
        assert!(!is_generation1_app("1.0.0"));
        assert!(!is_generation2_app("1.3.0"));
        assert!(!is_eligible_generation1_update("1.0.0"));
        assert!(!is_eligible_generation2_update("2.4.0"));
        assert!(is_generation1_app("0.2.4f"));
    }

    #[test]
    fn file_version_prefix() {
        assert_eq!(windows_file_version_prefix("0.7.4").as_deref(), Some("0.7.4"));
        assert_eq!(windows_file_version_prefix("v1.0.12").as_deref(), Some("1.0.12"));
        assert_eq!(windows_file_version_prefix("0.3.0ut").as_deref(), Some("0.3.0"));
        assert_eq!(windows_file_version_prefix("0.7"), None);
    }

    #[test]
    fn same_version_ignores_semver_dash() {
        assert!(same_version("0.7.4", "0.7.4"));
        assert!(same_version("0.3.0ut", "0.3.0-ut"));
        assert!(!same_version("0.7.4", "0.7.3"));
        assert!(!same_version("0.7.4", "0.7.40"));
    }
}
