use super::ffmpeg::run_media_ffprobe;
use crate::utils::path;
#[cfg(desktop)]
use crate::{
    binaries::{
        self,
        commands::{format_ffprobe_exec_failed, map_ffprobe_resolve_error},
    },
    utils::process::configure_command_no_window,
};
#[cfg(desktop)]
use std::process::Command;

/// Retourne la durée d'un média en millisecondes.
#[tauri::command]
pub fn get_duration(file_path: &str) -> Result<i64, String> {
    let file_path = path::normalize_existing_path(file_path);
    if !file_path.exists() {
        return Ok(-1);
    }

    get_duration_from_path(&file_path)
}

/// Retourne la durée d'un média en millisecondes depuis un chemin normalisé.
///
/// @param file_path Chemin normalisé du fichier média.
/// @returns Durée du média en millisecondes.
#[cfg(target_os = "android")]
fn get_duration_from_path(file_path: &std::path::Path) -> Result<i64, String> {
    println!(
        "[android-media] probing duration without ffprobe: {}",
        file_path.to_string_lossy()
    );
    crate::android::media::get_duration_ms(file_path)
}

/// Retourne la durée d'un média en millisecondes depuis un chemin normalisé.
///
/// @param file_path Chemin normalisé du fichier média.
/// @returns Durée du média en millisecondes.
#[cfg(target_os = "ios")]
fn get_duration_from_path(file_path: &std::path::Path) -> Result<i64, String> {
    let json = probe_ios(&file_path.to_string_lossy())?;
    let info: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    let seconds = info["format"]["duration"].as_str().and_then(|v| v.parse::<f64>().ok());
    Ok((seconds.ok_or("Invalid duration")? * 1000.).round() as i64)
}

/// Récupère les métadonnées AVFoundation au format attendu par le chutier.
#[cfg(target_os = "ios")]
pub(super) fn probe_ios(path: &str) -> Result<String, String> {
    use std::ffi::{c_char, c_void, CStr, CString};
    extern "C" {
        fn qc_probe(path: *const c_char) -> *mut c_char;
        fn free(ptr: *mut c_void);
    }
    let path = CString::new(path).map_err(|e| e.to_string())?;
    // qc_probe renvoie une copie allouée par strdup, indépendante de l'autoreleasepool.
    unsafe {
        let data = qc_probe(path.as_ptr());
        if data.is_null() {
            return Err("AVFoundation: unreadable media".into());
        }
        let info = CStr::from_ptr(data).to_string_lossy().into_owned();
        free(data.cast());
        Ok(info)
    }
}

/// Lit la durée via ffprobe sur ordinateur.
#[cfg(desktop)]
fn get_duration_from_path(file_path: &std::path::Path) -> Result<i64, String> {
    let ffprobe_path = match binaries::resolve_binary_detailed("ffprobe") {
        Ok(p) => p,
        Err(err) => return Err(map_ffprobe_resolve_error(err)),
    };

    let mut cmd = Command::new(&ffprobe_path);
    cmd.args([
        "-v",
        "quiet",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        file_path.to_string_lossy().as_ref(),
    ]);
    configure_command_no_window(&mut cmd);
    let output = cmd.output();

    match output {
        Ok(result) => {
            if result.status.success() {
                let output_str = String::from_utf8_lossy(&result.stdout);
                let duration_line = output_str.trim();
                if let Ok(duration_seconds) = duration_line.parse::<f64>() {
                    Ok((duration_seconds * 1000.0).round() as i64)
                } else {
                    Err("Unable to parse duration from ffprobe output".to_string())
                }
            } else {
                let stderr = String::from_utf8_lossy(&result.stderr);
                Err(format_ffprobe_exec_failed(&stderr))
            }
        }
        Err(e) => Err(format_ffprobe_exec_failed(&format!(
            "Unable to execute ffprobe: {}",
            e
        ))),
    }
}

/// Interroge les flux du chutier avec le même résolveur que le reste de l'éditeur.
#[tauri::command]
pub async fn timeline_streams(file_path: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = path::normalize_existing_path(&file_path);
        let output = run_media_ffprobe(&[
            "-v",
            "error",
            "-of",
            "json",
            "-show_entries",
            "format=start_time:stream=codec_type,start_time,duration",
            &path.to_string_lossy(),
        ])?;
        serde_json::from_str(&output).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Retourne les dimensions vidéo (width/height) du premier stream vidéo.
#[tauri::command]
pub fn get_video_dimensions(file_path: &str) -> Result<serde_json::Value, String> {
    let file_path = path::normalize_existing_path(file_path);
    let file_path_str = file_path.to_string_lossy().to_string();
    if !file_path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    #[cfg(target_os = "android")]
    match crate::android::media::get_video_dimensions(&file_path) {
        Ok((width, height)) => {
            return Ok(serde_json::json!({ "width": width, "height": height }));
        }
        Err(error) => println!(
            "[android-media] video dimension probe failed for {}: {}. Falling back to ffprobe.",
            file_path_str, error
        ),
    }

    let output_str = run_media_ffprobe(&[
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_streams",
        "-select_streams",
        "v:0",
        &file_path_str,
    ])?;
    let json_value: serde_json::Value = serde_json::from_str(&output_str)
        .map_err(|e| format!("Failed to parse ffprobe JSON output: {}", e))?;
    if let Some(stream) = json_value.get("streams").and_then(|s| s.get(0)) {
        let width = stream.get("width").and_then(|w| w.as_i64()).unwrap_or(0);
        let height = stream.get("height").and_then(|h| h.as_i64()).unwrap_or(0);
        Ok(serde_json::json!({ "width": width, "height": height }))
    } else {
        Err("No video stream found in file".to_string())
    }
}
