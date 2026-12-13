use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;

use crate::binaries;
use crate::path_utils;
use crate::utils::process::configure_command_no_window;
use tauri::Emitter;

/// Options facultatives du téléchargement ; les valeurs absentes conservent les réglages actuels.
#[derive(Default, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct YoutubeDownloadOptions {
    start_time: Option<f64>,
    end_time: Option<f64>,
    max_height: Option<u32>,
    audio_bitrate: Option<u32>,
    precise_cuts: bool,
}

/// Emet un evenement de progression du telechargement YouTube vers le frontend.
///
/// @param app_handle Gestionnaire Tauri utilise pour publier l'evenement.
/// @param download_request_id Identifiant de correlation du telechargement.
/// @param progress Pourcentage de progression entre 0 et 100.
/// @param status Etat textuel du telechargement courant.
fn emit_youtube_download_progress(
    app_handle: &tauri::AppHandle,
    download_request_id: &str,
    progress: f64,
    status: &str,
) {
    let payload = serde_json::json!({
        "downloadRequestId": download_request_id,
        "progress": progress,
        "status": status
    });

    let _ = app_handle.emit("youtube-download-progress", payload);
}

/// Emet un evenement d'erreur de telechargement YouTube vers le frontend.
///
/// @param app_handle Gestionnaire Tauri utilise pour publier l'evenement.
/// @param download_request_id Identifiant de correlation du telechargement.
/// @param error Message d'erreur a transmettre.
fn emit_youtube_download_error(
    app_handle: &tauri::AppHandle,
    download_request_id: &str,
    error: &str,
) {
    let payload = serde_json::json!({
        "downloadRequestId": download_request_id,
        "error": error
    });

    let _ = app_handle.emit("youtube-download-error", payload);
}

/// Extrait un pourcentage de progression depuis une ligne de sortie yt-dlp.
///
/// @param line Ligne brute lue depuis stderr.
/// @returns Le pourcentage trouve, ou `None` si la ligne ne contient pas d'avancement.
fn parse_ytdlp_progress_percent(line: &str) -> Option<f64> {
    let percent_index = line.find('%')?;
    let before_percent = line[..percent_index].trim_end();
    let number_start = before_percent
        .rfind(|c: char| !c.is_ascii_digit() && c != '.' && c != ',')
        .map(|idx| idx + 1)
        .unwrap_or(0);
    let percent_str = before_percent[number_start..].trim().replace(',', ".");

    if percent_str.is_empty() || percent_str.eq_ignore_ascii_case("n/a") {
        return None;
    }

    percent_str.parse::<f64>().ok()
}

fn find_downloaded_file_by_suffix(
    download_path: &Path,
    extension: &str,
    file_suffix: &str,
) -> Result<PathBuf, String> {
    let entries =
        fs::read_dir(download_path).map_err(|e| format!("Error reading directory: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }

        let has_extension = path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.eq_ignore_ascii_case(extension))
            .unwrap_or(false);
        if !has_extension {
            continue;
        }

        let file_name_matches = path
            .file_stem()
            .and_then(|name| name.to_str())
            .map(|name| name.ends_with(file_suffix))
            .unwrap_or(false);
        if !file_name_matches {
            continue;
        }

        return Ok(path);
    }

    Err("Downloaded file not found".to_string())
}

/// Télécharge un média YouTube (audio MP3, vidéo MP4 ou vidéo MP4 sans audio) via yt-dlp.
/// Lance un telechargement YouTube et emet sa progression si un identifiant est fourni.
///
/// @param url URL publique a telecharger.
/// @param _type Type de telechargement demande (`audio`, `video` ou `video_no_audio`).
/// @param download_path Dossier de destination.
/// @param download_request_id Identifiant optionnel pour relayer la progression au frontend.
/// @param options Plage temporelle et qualité facultatives.
/// @param app_handle Gestionnaire Tauri utilise pour emettre les evenements.
#[tauri::command]
pub async fn download_from_youtube(
    url: String,
    _type: String,
    download_path: String,
    download_request_id: Option<String>,
    options: Option<YoutubeDownloadOptions>,
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let options = options.unwrap_or_default();
    let start_time = options.start_time.unwrap_or(0.0);
    if !start_time.is_finite()
        || start_time < 0.0
        || options
            .end_time
            .map_or(false, |end| !end.is_finite() || end <= start_time)
        || options.max_height.map_or(false, |height| {
            ![360, 480, 720, 1080, 1440, 2160].contains(&height)
        })
        || options.audio_bitrate.map_or(false, |bitrate| {
            ![96, 128, 192, 256, 320].contains(&bitrate)
        })
    {
        return Err("invalid_download_options".to_string());
    }

    let download_path_buf = path_utils::normalize_input_path(&download_path);
    let download_path_str = download_path_buf.to_string_lossy().to_string();
    if let Err(e) = fs::create_dir_all(&download_path_buf) {
        return Err(format!("Unable to create directory: {}", e));
    }

    let yt_dlp_path = binaries::resolve_binary("yt-dlp").ok_or(if cfg!(windows) {
        "media_dependencies_missing"
    } else {
        "yt-dlp binary not found"
    })?;
    let ffmpeg_path = binaries::resolve_binary("ffmpeg").ok_or(if cfg!(windows) {
        "media_dependencies_missing"
    } else {
        "ffmpeg binary not found"
    })?;
    let ffmpeg_dir = Path::new(&ffmpeg_path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_string_lossy().to_string());

    // Construction des arguments selon le type de téléchargement demandé.
    let mut args: Vec<&str> = vec![
        "--restrict-filenames",
        "--trim-filenames",
        "120",
        "--no-colors",
    ];
    #[cfg(not(windows))]
    args.extend_from_slice(&[
        "--js-runtimes",
        "node",
        "--js-runtimes",
        "bun",
        "--js-runtimes",
        "deno",
    ]);
    #[cfg(windows)]
    let runtime = binaries::managed::js_runtime().ok_or("media_dependencies_missing")?;
    #[cfg(windows)]
    args.extend_from_slice(&[
        "--ignore-config", "--no-update", "--no-js-runtimes", "--js-runtimes", &runtime,
    ]);
    let ffmpeg_dir_str;
    if let Some(dir) = ffmpeg_dir {
        ffmpeg_dir_str = dir;
        args.push("--ffmpeg-location");
        args.push(&ffmpeg_dir_str);
    }
    let download_request_id = download_request_id.unwrap_or_else(|| {
        format!(
            "req-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_millis())
                .unwrap_or(0)
        )
    });
    // yt-dlp applique la limite à son modèle de sortie. Garder le dossier à part
    // et réserver la fin du nom à l'identifiant, même avec un titre très long.
    let title_limit = 120usize.saturating_sub(download_request_id.len() + 24);
    if title_limit == 0
        || download_request_id.is_empty()
        || !download_request_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    {
        return Err("invalid_download_options".to_string());
    }
    let output_pattern = format!(
        "%(title).{title_limit}s (%(uploader).20s){download_request_id}.%(ext)s"
    );
    let download_directory = format!("home:{download_path_str}");
    args.extend_from_slice(&["--paths", &download_directory]);

    let audio_quality = options
        .audio_bitrate
        .map_or_else(|| "0".to_string(), |bitrate| format!("{bitrate}K"));
    let audio_settings = format!(
        "ffmpeg:-b:a {}k -ar 44100",
        options.audio_bitrate.unwrap_or(320)
    );
    let video_format = options.max_height.map_or_else(
        || "bv*+ba/b".to_string(),
        |height| format!("bv*[height<={height}]+ba/b[height<={height}]"),
    );
    let video_only_format = format!(
        "bestvideo[height<={0}][ext=mp4]/bestvideo[height<={0}]",
        options.max_height.unwrap_or(1080)
    );

    match _type.as_str() {
        "audio" => args.extend_from_slice(&[
            "--extract-audio",
            "--audio-format",
            "mp3",
            "--audio-quality",
            &audio_quality,
            "--postprocessor-args",
            &audio_settings,
            "--newline",
            "-o",
            &output_pattern,
        ]),
        "video_no_audio" => args.extend_from_slice(&[
            "--format",
            &video_only_format,
            "--remux-video",
            "mp4",
            "--newline",
            "-o",
            &output_pattern,
        ]),
        "video" => args.extend_from_slice(&[
            "--format",
            &video_format,
            "--merge-output-format",
            "mp4",
            "--newline",
            "-o",
            &output_pattern,
        ]),
        _ => return Err("Invalid type: must be 'audio', 'video' or 'video_no_audio'".to_string()),
    }

    let download_section = if options.start_time.is_some() || options.end_time.is_some() {
        Some(format!(
            "*{}-{}",
            start_time,
            options
                .end_time
                .map_or_else(|| "inf".to_string(), |end| end.to_string())
        ))
    } else {
        None
    };
    if let Some(section) = &download_section {
        args.extend_from_slice(&["--download-sections", section]);
        if options.precise_cuts && _type != "audio" {
            args.push("--force-keyframes-at-cuts");
        }
    }

    let lowered_url = url.to_ascii_lowercase();
    let has_playlist = lowered_url.contains("list=");
    let has_explicit_video = lowered_url.contains("v=") || lowered_url.contains("youtu.be/");
    if has_playlist && has_explicit_video {
        args.push("--no-playlist");
    }
    args.extend_from_slice(&["--", &url]);

    let mut cmd = Command::new(&yt_dlp_path);
    cmd.args(&args);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    configure_command_no_window(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Unable to execute yt-dlp: {}", e))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture yt-dlp stdout".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Failed to capture yt-dlp stderr".to_string())?;
    let stdout_buffer = Arc::new(Mutex::new(String::new()));
    let stderr_buffer = Arc::new(Mutex::new(String::new()));
    let stdout_buffer_clone = Arc::clone(&stdout_buffer);
    let stderr_buffer_clone = Arc::clone(&stderr_buffer);
    let app_handle_for_progress = app_handle.clone();
    let download_request_id_for_progress = download_request_id.clone();

    let stdout_handle = thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if let Ok(mut buffer) = stdout_buffer_clone.lock() {
                buffer.push_str(&line);
                buffer.push('\n');
            }

            if let Some(progress) = parse_ytdlp_progress_percent(&line) {
                emit_youtube_download_progress(
                    &app_handle_for_progress,
                    &download_request_id_for_progress,
                    progress.clamp(0.0, 100.0),
                    "downloading",
                );
            }
        }
    });

    let stderr_handle = thread::spawn(move || {
        let reader = BufReader::new(stderr);
        for line in reader.lines().map_while(Result::ok) {
            if let Ok(mut buffer) = stderr_buffer_clone.lock() {
                buffer.push_str(&line);
                buffer.push('\n');
            }
        }
    });

    let status = child
        .wait()
        .map_err(|e| format!("Unable to wait for yt-dlp: {}", e))?;

    let _ = stdout_handle.join();
    let _ = stderr_handle.join();

    if status.success() {
        emit_youtube_download_progress(&app_handle, &download_request_id, 100.0, "finished");

        let output_str = stdout_buffer
            .lock()
            .map(|buffer| buffer.clone())
            .unwrap_or_default();
        if !output_str.trim().is_empty() {
            println!("yt-dlp output: {}", output_str);
        }

        let extension = if _type == "audio" { "mp3" } else { "mp4" };
        match find_downloaded_file_by_suffix(&download_path_buf, extension, &download_request_id) {
            Ok(path) => {
                if _type == "video" {
                    // Je commente cette ligne car au final ça sert à rien
                    // transcode_to_web_compatible_mp4(&path, &ffmpeg_path)?;
                }
                Ok(path.to_string_lossy().to_string())
            }
            Err(error) => Err(error),
        }
    } else {
        let stderr = stderr_buffer
            .lock()
            .map(|buffer| buffer.clone())
            .unwrap_or_default();
        let stdout = stdout_buffer
            .lock()
            .map(|buffer| buffer.clone())
            .unwrap_or_default();
        let error = format!("yt-dlp error: {}\n{}", stderr, stdout);
        emit_youtube_download_error(&app_handle, &download_request_id, &error);
        Err(error)
    }
}
