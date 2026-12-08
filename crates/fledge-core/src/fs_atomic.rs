use crate::error::CoreResult;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::thread;
use std::time::Duration;

/// 一時ファイルへ書いてから rename で差し替える。途中で落ちても既存ファイルは壊れない。
/// Windows ではウイルス対策や読み取り中のハンドルで rename が一時的に失敗するため数回やり直す。
pub fn write_atomic(dest: &Path, bytes: &[u8]) -> CoreResult<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let file_name = dest
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tmp = dest.with_file_name(format!(
        ".{file_name}.{}.tmp",
        uuid::Uuid::new_v4().simple()
    ));
    let mut last = None;
    for attempt in 0..6u64 {
        let result = (|| -> std::io::Result<()> {
            let mut file = fs::File::create(&tmp)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&tmp, dest)
        })();
        match result {
            Ok(()) => return Ok(()),
            Err(err) => {
                let _ = fs::remove_file(&tmp);
                last = Some(err);
                thread::sleep(Duration::from_millis(40 * (attempt + 1)));
            }
        }
    }
    Err(last
        .unwrap_or_else(|| std::io::Error::other("atomic write failed"))
        .into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_existing_file_without_leftovers() {
        let dir = std::env::temp_dir().join(format!("fledge-atomic-{}", uuid::Uuid::new_v4().simple()));
        let dest = dir.join("a.json");
        write_atomic(&dest, b"one").unwrap();
        write_atomic(&dest, b"two").unwrap();
        assert_eq!(fs::read(&dest).unwrap(), b"two");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        let _ = fs::remove_dir_all(&dir);
    }
}
