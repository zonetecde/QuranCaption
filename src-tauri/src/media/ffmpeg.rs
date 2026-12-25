//! Exécution des outils FFmpeg et FFprobe sur desktop et via FFmpegKit.
use crate::binaries::commands::format_ffprobe_exec_failed;
#[cfg(desktop)]
use crate::{
    binaries::{self, commands::map_ffprobe_resolve_error},
    utils::process::configure_command_no_window,
};
#[cfg(desktop)]
use std::process::Command;

/// Exécute une commande avec FFmpegKit sur Android ou le binaire local ailleurs.
///
/// @param arguments Arguments FFmpeg sans nom de binaire.
/// @returns État de réussite et sortie d'erreur éventuelle du processus.
pub(crate) fn run_media_ffmpeg(arguments: &[String]) -> Result<(bool, String), String> {
    #[cfg(target_os = "android")]
    {
        let output = crate::android::media::execute_ffmpeg(arguments)?;
        return Ok((output.success, output.output));
    }

    #[cfg(target_os = "ios")]
    return Err("FFmpeg is unavailable on iOS".into());

    #[cfg(desktop)]
    {
        let ffmpeg_path = binaries::resolve_binary("ffmpeg")
            .ok_or_else(|| "ffmpeg binary not found".to_string())?;
        let mut command = Command::new(ffmpeg_path);
        command.args(arguments);
        configure_command_no_window(&mut command);
        let output = command
            .output()
            .map_err(|error| format!("Unable to execute ffmpeg: {error}"))?;
        return Ok((
            output.status.success(),
            String::from_utf8_lossy(&output.stderr).to_string(),
        ));
    }
}

/// Exécute la même requête FFprobe via FFmpegKit ou le binaire desktop.
pub(super) fn run_media_ffprobe(arguments: &[&str]) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let args = arguments
            .iter()
            .map(|arg| arg.to_string())
            .collect::<Vec<_>>();
        let output = crate::android::media::execute_ffprobe(&args)?;
        if !output.success {
            return Err(format_ffprobe_exec_failed(&output.output));
        }
        Ok(output.output)
    }
    #[cfg(target_os = "ios")]
    return super::metadata::probe_ios(arguments.last().ok_or("Missing media path")?);

    #[cfg(desktop)]
    {
        let path =
            binaries::resolve_binary_detailed("ffprobe").map_err(map_ffprobe_resolve_error)?;
        let mut cmd = Command::new(path);
        cmd.args(arguments);
        configure_command_no_window(&mut cmd);
        let output = cmd.output().map_err(|e| {
            format_ffprobe_exec_failed(&format!("Unable to execute ffprobe: {}", e))
        })?;
        if !output.status.success() {
            return Err(format_ffprobe_exec_failed(&String::from_utf8_lossy(
                &output.stderr,
            )));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }
}
