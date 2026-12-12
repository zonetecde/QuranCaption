use crate::binaries;
use std::process::Command;

/// Résout le chemin vers l'exécutable FFmpeg.
///
/// Cherche d'abord dans les binaires embarqués (`binaries::resolve_binary`),
/// puis tente le PATH système.
pub fn resolve_ffmpeg_binary() -> Option<String> {
    if let Some(path) = binaries::resolve_binary("ffmpeg") {
        return Some(path);
    }

    // En dernier recours, utiliser ffmpeg du PATH système
    println!("[ffmpeg] Tentative d'utilisation de ffmpeg du système (PATH)");
    let mut cmd = std::process::Command::new("ffmpeg");
    cmd.arg("-version");
    configure_command_no_window(&mut cmd);
    if cmd.output().is_ok() {
        println!("[ffmpeg] ✓ FFmpeg trouvé dans le PATH système");
        return Some("ffmpeg".to_string());
    }

    None
}

/// Configure une `Command` pour ne pas afficher de fenêtre console sur Windows.
pub fn configure_command_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}
