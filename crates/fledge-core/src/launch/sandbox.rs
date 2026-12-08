//! Optional Minecraft process sandboxing via vendored `modrinth-sandbox`.
//!
//! Default path stays `GameProcess::spawn`. When settings enable sandboxing,
//! we build a `MinecraftCommand` and spawn through `SandboxEnv` instead.

use crate::error::{CoreError, CoreResult};
use crate::launch::args::{build_java_command, LaunchArgInput};
use crate::minecraft::{library_artifact_rel_path, natives_root};
use modrinth_sandbox::minecraft::{setup_minecraft_command, MinecraftCommand};
use modrinth_sandbox::{SandboxChild, SandboxEnv, SandboxStdio};
use std::path::{Path, PathBuf};

/// True when settings.json asks for sandboxing.
pub fn sandbox_enabled_from_settings(settings: &serde_json::Value) -> bool {
    settings
        .get("sandboxEnabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

/// JRE home directory from a `java` / `javaw` executable path.
fn jre_home_from_java_bin(java_bin: &Path) -> PathBuf {
    java_bin
        .parent()
        .and_then(|bin| bin.parent())
        .unwrap_or(java_bin)
        .to_path_buf()
}

/// Shared persistent dirs for sandboxed mods (isolated HOME/APPDATA redirects).
fn sandbox_persistent_dir(data_root: &Path) -> PathBuf {
    data_root.join("sandbox-persistent")
}

fn classpath_paths(
    minecraft_root: &Path,
    resolved: &crate::minecraft::ResolvedVersion,
    version_id: &str,
) -> Vec<PathBuf> {
    let mut entries = Vec::new();
    for lib in &resolved.libraries {
        if lib.is_native_only {
            continue;
        }
        if let Some(rel) = library_artifact_rel_path(lib) {
            entries.push(minecraft_root.join("libraries").join(rel));
        }
    }
    let jar_id = resolved
        .jar
        .as_deref()
        .or(resolved.minecraft_version.as_deref())
        .unwrap_or(version_id);
    entries.push(
        minecraft_root
            .join("versions")
            .join(jar_id)
            .join(format!("{jar_id}.jar")),
    );
    entries
}

pub async fn spawn_sandboxed_minecraft(input: &LaunchArgInput) -> CoreResult<SandboxChild> {
    let flat = build_java_command(input);
    let main = input.resolved.main_class.as_str();
    let main_idx = flat
        .iter()
        .position(|a| a == main)
        .ok_or_else(|| CoreError::msg("sandbox: main class missing from launch args"))?;

    let skip = |arg: &str| {
        arg == "-cp"
            || arg == "-classpath"
            || arg.starts_with("-Djava.library.path=")
            || arg.starts_with("-Djna.tmpdir=")
            || arg.starts_with("-Dorg.lwjgl.system.SharedLibraryExtractPath=")
            || arg.starts_with("-Dio.netty.native.workdir=")
            || arg.starts_with("-Duser.home=")
            || arg.starts_with("-Dlog4j.configurationFile=")
            || arg.starts_with("-javaagent:")
            || arg.contains("${classpath}")
            || arg.contains("${natives_directory}")
    };

    // JVM args = between java binary and main class, skipping sandbox-managed ones
    // and the classpath value that follows -cp.
    let mut jvm_args = Vec::new();
    let mut i = 1usize; // skip java path
    while i < main_idx {
        let arg = &flat[i];
        if arg == "-cp" || arg == "-classpath" {
            i += 2; // skip flag + value
            continue;
        }
        if skip(arg) {
            i += 1;
            continue;
        }
        jvm_args.push(arg.clone().into());
        i += 1;
    }

    let main_class_args: Vec<_> = flat[main_idx + 1..]
        .iter()
        .map(|s| s.clone().into())
        .collect();

    let data_root = input
        .minecraft_root
        .parent()
        .unwrap_or(input.minecraft_root.as_path());
    let persistent = sandbox_persistent_dir(data_root);
    std::fs::create_dir_all(&persistent)
        .map_err(|e| CoreError::msg(format!("sandbox persistent dir: {e}")))?;

    let mut command = MinecraftCommand::default();
    command.jre_path = jre_home_from_java_bin(Path::new(&input.java_path));
    command.classpath = classpath_paths(
        &input.minecraft_root,
        &input.resolved,
        &input.version_id,
    );
    command.natives_path = natives_root(&input.minecraft_root, &input.version_id);
    command.assets_path = input.minecraft_root.join("assets");
    command.instance_path = input.instance_dir.clone();
    command.persistent_dir = Some(persistent);
    command.allow_network = true;
    command.jvm_args = jvm_args;
    command.main_class = input.resolved.main_class.clone().into();
    command.main_class_args = main_class_args;
    command.stdin = SandboxStdio::Null;
    command.stdout = SandboxStdio::Pipe;
    command.stderr = SandboxStdio::Pipe;
    command.read_only_paths.push(input.minecraft_root.clone());

    let mut sandbox_cmd = setup_minecraft_command(command)
        .await
        .map_err(|e| CoreError::msg(format!("sandbox setup: {e:#}")))?;
    sandbox_cmd.app_container_name = "FledgeMinecraftSandbox".into();
    sandbox_cmd.app_container_description =
        "Sandbox for Minecraft instances launched by Fledge".into();

    let env = SandboxEnv::new()
        .await
        .map_err(|e| CoreError::msg(format!("sandbox env: {e:#}")))?;

    env.spawn(sandbox_cmd)
        .await
        .map_err(|e| CoreError::msg(format!("sandbox spawn: {e:#}")))
}
