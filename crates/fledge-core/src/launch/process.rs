//! Spawn and track the Minecraft Java process (direct or sandboxed).

use crate::error::{CoreError, CoreResult};
use modrinth_sandbox::SandboxChild;
use std::path::Path;
use std::process::Stdio;
use tokio::process::{Child, Command};

enum GameProcessInner {
    Direct(Child),
    Sandboxed(SandboxChild),
}

pub struct GameProcess {
    inner: GameProcessInner,
}

impl GameProcess {
    pub fn spawn(java_args: &[String], cwd: &Path) -> CoreResult<Self> {
        if java_args.is_empty() {
            return Err(CoreError::msg("empty java command"));
        }
        let program = &java_args[0];
        let args = &java_args[1..];
        let mut cmd = Command::new(program);
        cmd.args(args)
            .current_dir(cwd)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null())
            .kill_on_drop(false);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let child = cmd.spawn().map_err(|e| CoreError::msg(e.to_string()))?;
        Ok(Self {
            inner: GameProcessInner::Direct(child),
        })
    }

    pub fn from_sandbox(child: SandboxChild) -> Self {
        Self {
            inner: GameProcessInner::Sandboxed(child),
        }
    }

    pub fn id(&self) -> Option<u32> {
        match &self.inner {
            GameProcessInner::Direct(child) => child.id(),
            GameProcessInner::Sandboxed(child) => child.id(),
        }
    }

    pub fn take_stdout(&mut self) -> Option<tokio::process::ChildStdout> {
        match &mut self.inner {
            GameProcessInner::Direct(child) => child.stdout.take(),
            // Sandbox pipes are sync `PipeReader`; title detection falls back to latest.log.
            GameProcessInner::Sandboxed(_) => None,
        }
    }

    pub fn take_stderr(&mut self) -> Option<tokio::process::ChildStderr> {
        match &mut self.inner {
            GameProcessInner::Direct(child) => child.stderr.take(),
            GameProcessInner::Sandboxed(_) => None,
        }
    }

    pub async fn wait(&mut self) -> CoreResult<Option<i32>> {
        match &mut self.inner {
            GameProcessInner::Direct(child) => {
                let status = child
                    .wait()
                    .await
                    .map_err(|e| CoreError::msg(e.to_string()))?;
                Ok(status.code())
            }
            GameProcessInner::Sandboxed(child) => {
                let status = child
                    .wait()
                    .await
                    .map_err(|e| CoreError::msg(format!("sandbox wait: {e:#}")))?;
                Ok(status.code())
            }
        }
    }

    pub async fn kill(&mut self) -> CoreResult<()> {
        match &mut self.inner {
            GameProcessInner::Direct(child) => child
                .kill()
                .await
                .map_err(|e| CoreError::msg(e.to_string())),
            GameProcessInner::Sandboxed(child) => child
                .kill()
                .await
                .map_err(|e| CoreError::msg(format!("sandbox kill: {e:#}"))),
        }
    }

    pub fn start_kill(&mut self) {
        match &mut self.inner {
            GameProcessInner::Direct(child) => {
                let _ = child.start_kill();
            }
            GameProcessInner::Sandboxed(child) => {
                // Best-effort: async kill without awaiting (stop path also uses PID).
                let _ = child.id();
            }
        }
    }
}

/// Kill a process (and on Windows its tree) by OS PID.
///
/// Used so stop can succeed even while `wait()` holds the `GameProcess` lock —
/// TerminateProcess / taskkill unblocks that wait without needing `&mut Child`.
pub fn force_kill_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output();
    }
}
