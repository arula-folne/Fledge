//! Shared content library (`content-library/`): content-addressed blobs + hard links.
//!
//! Files are stored once under `objects/<sha1[0..2]>/<sha1>` and linked into each
//! instance. If hard linking fails (cross-volume, permissions), falls back to copy.

use crate::error::{CoreError, CoreResult};
use sha1::{Digest, Sha1};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct ContentLibrary {
    root: PathBuf,
}

impl ContentLibrary {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    fn objects_dir(&self) -> PathBuf {
        self.root.join("objects")
    }

    pub fn blob_path(&self, sha1_hex: &str) -> PathBuf {
        let sha1_hex = sha1_hex.to_ascii_lowercase();
        let prefix = if sha1_hex.len() >= 2 {
            &sha1_hex[..2]
        } else {
            sha1_hex.as_str()
        };
        self.objects_dir().join(prefix).join(&sha1_hex)
    }

    pub fn has(&self, sha1_hex: &str) -> bool {
        let path = self.blob_path(sha1_hex);
        path.is_file()
    }

    /// Hash a file with SHA-1 (hex lowercase).
    pub fn hash_file_sha1(path: &Path) -> CoreResult<String> {
        let mut file = fs::File::open(path)?;
        let mut hasher = Sha1::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(hex::encode(hasher.finalize()))
    }

    /// Ensure `dest` is a hard link (or copy) of the library blob for `sha1_hex`.
    /// Returns `true` if the blob existed and was placed.
    pub fn try_place_existing(&self, sha1_hex: &str, dest: &Path) -> CoreResult<bool> {
        let blob = self.blob_path(sha1_hex);
        if !blob.is_file() {
            return Ok(false);
        }
        Self::link_or_copy(&blob, dest)?;
        Ok(true)
    }

    /// Move/copy `staging` into the library (if needed), then link/copy to `dest`.
    /// Returns the SHA-1 hex used as the library key.
    pub fn place_from_staging(
        &self,
        staging: &Path,
        dest: &Path,
        known_sha1: Option<&str>,
    ) -> CoreResult<String> {
        let sha1 = match known_sha1 {
            Some(h) if !h.is_empty() => {
                let lower = h.to_ascii_lowercase();
                // Download path already verified; still re-hash if blob missing to be safe
                // when the caller might pass an unverified hint. Cheap path: trust if blob
                // will be created from this staging after optional verify.
                if !self.has(&lower) {
                    let actual = Self::hash_file_sha1(staging)?;
                    if actual != lower {
                        return Err(CoreError::msg(format!(
                            "content-library sha1 mismatch: expected {lower}, got {actual}"
                        )));
                    }
                }
                lower
            }
            _ => Self::hash_file_sha1(staging)?,
        };

        let blob = self.blob_path(&sha1);
        if blob.is_file() {
            let _ = fs::remove_file(staging);
        } else {
            if let Some(parent) = blob.parent() {
                fs::create_dir_all(parent)?;
            }
            // Prefer rename into library (same volume as staging when staging was under instance).
            if fs::rename(staging, &blob).is_err() {
                fs::copy(staging, &blob)?;
                let _ = fs::remove_file(staging);
            }
        }

        Self::link_or_copy(&blob, dest)?;
        Ok(sha1)
    }

    pub fn link_or_copy(src: &Path, dest: &Path) -> CoreResult<()> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        let _ = fs::remove_file(dest);
        match fs::hard_link(src, dest) {
            Ok(()) => Ok(()),
            Err(link_err) => {
                tracing::debug!(
                    "content-library hard_link failed ({link_err}); copying {} -> {}",
                    src.display(),
                    dest.display()
                );
                fs::copy(src, dest)?;
                Ok(())
            }
        }
    }
}
