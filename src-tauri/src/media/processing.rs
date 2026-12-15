use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(not(target_os = "android"))]
use crate::binaries;
use crate::path_utils;
#[cfg(not(target_os = "android"))]
use crate::utils::process::configure_command_no_window;
#[cfg(desktop)]
use crate::utils::temp_file::unique_temp_path;

use crate::binaries::commands::format_ffprobe_exec_failed;
#[cfg(not(target_os = "android"))]
use crate::binaries::commands::map_ffprobe_resolve_error;

/// Retourne la durée d'un média en millisecondes.
#[tauri::command]
pub fn get_duration(file_path: &str) -> Result<i64, String> {
    let file_path = path_utils::normalize_existing_path(file_path);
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
#[cfg(not(target_os = "android"))]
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

    #[cfg(not(target_os = "android"))]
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

/// Ouvre l'explorateur de fichiers en sélectionnant le fichier donné.
#[tauri::command]
pub fn open_explorer_with_file_selected(file_path: String) -> Result<(), String> {
    let path = path_utils::normalize_existing_path(&file_path);
    let file_path_str = path.to_string_lossy().to_string();
    if !path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    // Branchements OS pour ouvrir le gestionnaire de fichiers natif.
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer");
        cmd.args(["/select,", &file_path_str]);
        configure_command_no_window(&mut cmd);
        return cmd
            .output()
            .map(|_| ())
            .map_err(|e| format!("Failed to execute explorer command: {}", e));
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("open").args(["-R", &file_path_str]).output();
        return match output {
            Ok(result) => {
                if result.status.success() {
                    Ok(())
                } else if let Some(parent) = path.parent() {
                    let fallback_output = Command::new("open").arg(parent).output();
                    match fallback_output {
                        Ok(fallback_result) if fallback_result.status.success() => Ok(()),
                        Ok(_) => Err("Failed to open Finder".to_string()),
                        Err(e) => Err(format!("Failed to execute open command: {}", e)),
                    }
                } else {
                    Err("Failed to open Finder and no parent directory found".to_string())
                }
            }
            Err(e) => Err(format!("Failed to execute open command: {}", e)),
        };
    }

    #[cfg(target_os = "linux")]
    {
        let file_managers = ["nautilus", "dolphin", "thunar", "pcmanfm", "caja"];
        let parent_dir = path.parent().ok_or("No parent directory found")?;

        for manager in &file_managers {
            if Command::new(manager)
                .arg(parent_dir)
                .output()
                .map(|result| result.status.success())
                .unwrap_or(false)
            {
                return Ok(());
            }
        }

        let output = Command::new("xdg-open").arg(parent_dir).output();
        return match output {
            Ok(result) if result.status.success() => Ok(()),
            Ok(_) => Err("Failed to open file manager".to_string()),
            Err(e) => Err(format!("Failed to execute xdg-open command: {}", e)),
        };
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Err("Unsupported operating system".to_string())
    }
}

/// Ouvre un dossier dans le gestionnaire de fichiers natif.
#[tauri::command]
pub fn open_directory(directory_path: String) -> Result<(), String> {
    let path = path_utils::normalize_existing_path(&directory_path);
    let path_str = path.to_string_lossy().to_string();
    if !path.exists() {
        return Err(format!("Directory not found: {}", path_str));
    }
    if !path.is_dir() {
        return Err(format!("Path is not a directory: {}", path_str));
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer");
        cmd.arg(&path_str);
        configure_command_no_window(&mut cmd);
        return cmd
            .output()
            .map(|_| ())
            .map_err(|e| format!("Failed to execute explorer command: {}", e));
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("open").arg(&path_str).output();
        return match output {
            Ok(result) if result.status.success() => Ok(()),
            Ok(_) => Err("Failed to open Finder".to_string()),
            Err(e) => Err(format!("Failed to execute open command: {}", e)),
        };
    }

    #[cfg(target_os = "linux")]
    {
        let file_managers = ["nautilus", "dolphin", "thunar", "pcmanfm", "caja"];

        for manager in &file_managers {
            if Command::new(manager)
                .arg(&path)
                .output()
                .map(|result| result.status.success())
                .unwrap_or(false)
            {
                return Ok(());
            }
        }

        let output = Command::new("xdg-open").arg(&path).output();
        return match output {
            Ok(result) if result.status.success() => Ok(()),
            Ok(_) => Err("Failed to open directory".to_string()),
            Err(e) => Err(format!("Failed to execute xdg-open command: {}", e)),
        };
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Err("Unsupported operating system".to_string())
    }
}

/// Exécute la même requête FFprobe via FFmpegKit ou le binaire desktop.
fn run_media_ffprobe(arguments: &[&str]) -> Result<String, String> {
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
    #[cfg(not(target_os = "android"))]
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

/// Interroge les flux du chutier avec le même résolveur que le reste de l'éditeur.
#[tauri::command]
pub async fn timeline_streams(file_path: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = path_utils::normalize_existing_path(&file_path);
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
    let file_path = path_utils::normalize_existing_path(file_path);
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

/// Coupe une portion audio à la position demandée.
#[tauri::command]
pub async fn cut_audio(
    source_path: String,
    start_ms: u64,
    end_ms: u64,
    output_path: String,
) -> Result<(), String> {
    cut_media(&source_path, start_ms, end_ms, &output_path, false).await
}

/// Identifie le codec à utiliser pour conserver le canal alpha des vidéos MOV et WebM.
fn trim_alpha_codec(source_path: &str) -> Option<&'static str> {
    let extension = Path::new(source_path)
        .extension()?
        .to_str()?
        .to_ascii_lowercase();
    if !matches!(extension.as_str(), "mov" | "webm") {
        return None;
    }

    let arguments = [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,pix_fmt:stream_tags=alpha_mode",
        "-of",
        "default=noprint_wrappers=1",
        source_path,
    ];
    let probe = run_media_ffprobe(&arguments).ok()?;
    if extension == "webm"
        && probe
            .lines()
            .any(|line| line.eq_ignore_ascii_case("TAG:alpha_mode=1"))
    {
        if probe.lines().any(|line| line == "codec_name=vp9") {
            return Some("libvpx-vp9");
        }
        if probe.lines().any(|line| line == "codec_name=vp8") {
            return Some("libvpx");
        }
    }
    if extension == "mov"
        && probe.lines().any(|line| {
            line.strip_prefix("pix_fmt=").is_some_and(|format| {
                matches!(
                    format,
                    "argb" | "abgr" | "rgba" | "bgra" | "ayuv64le" | "ayuv64be"
                ) || format.starts_with("yuva")
                    || format.starts_with("gbrap")
            })
        })
    {
        return Some("qtrle");
    }
    None
}

/// Décode la plage demandée et réencode les flux média avec une origine temporelle commune.
async fn cut_media(
    source_path: &str,
    start_ms: u64,
    end_ms: u64,
    output_path: &str,
    is_video: bool,
) -> Result<(), String> {
    if !Path::new(source_path).exists() {
        return Err(format!("Source file not found: {}", source_path));
    }
    if end_ms <= start_ms {
        return Err("Duration must be positive".to_string());
    }

    let start_secs = start_ms as f64 / 1000.0;
    let duration_secs = (end_ms - start_ms) as f64 / 1000.0;
    let source_path = source_path.to_owned();
    let output_path = output_path.to_owned();

    tauri::async_runtime::spawn_blocking(move || {
        let alpha_codec = if is_video {
            trim_alpha_codec(&source_path)
        } else {
            None
        };
        let mut arguments = Vec::new();
        if let Some(codec) = alpha_codec.filter(|codec| *codec != "qtrle") {
            // Les décodeurs VP8/VP9 natifs n'exposent pas le canal alpha WebM.
            arguments.extend(["-c:v:0", codec].map(str::to_string));
        }
        arguments.extend(
            [
                "-ss",
                &start_secs.to_string(),
                "-i",
                &source_path,
                "-t",
                &duration_secs.to_string(),
            ]
            .map(str::to_string),
        );
        if is_video {
            arguments.extend(
                [
                    "-map",
                    "0",
                    "-c:s",
                    "copy",
                    "-c:d",
                    "copy",
                    "-c:t",
                    "copy",
                    "-fps_mode:v",
                    "passthrough",
                    "-enc_time_base:v",
                    "1:1000",
                ]
                .map(str::to_string),
            );
            if let Some(codec) = alpha_codec {
                let pixel_format = if codec == "qtrle" { "argb" } else { "yuva420p" };
                arguments
                    .extend(["-c:v:0", codec, "-pix_fmt:v:0", pixel_format].map(str::to_string));
                if codec == "libvpx" {
                    arguments.extend(["-auto-alt-ref:v:0", "0"].map(str::to_string));
                }
            }
        } else {
            arguments.extend(["-map", "0:a:0"].map(str::to_string));
        }
        arguments.extend(["-y", &output_path].map(str::to_string));
        let (success, error) = run_media_ffmpeg(&arguments)?;
        if success {
            Ok(())
        } else {
            Err(format!("ffmpeg error: {error}"))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Construit les arguments de changement de vitesse en préservant la hauteur audio.
fn media_speed_args(
    source_path: &str,
    output_path: &str,
    rate: f64,
    is_video: bool,
) -> Result<Vec<String>, String> {
    if !(1.0 / 3.0..=3.0).contains(&rate) {
        return Err("Media speed must be between 1/3 and 3".to_string());
    }
    let tempo = rate.sqrt();
    let mut args: Vec<String> = [
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-n",
        "-i",
        source_path,
    ]
    .into_iter()
    .map(str::to_string)
    .collect();
    if is_video {
        args.extend([
            "-map".to_string(),
            "0:v:0".to_string(),
            "-map".to_string(),
            "0:a:0?".to_string(),
            "-vf".to_string(),
            format!("setpts=(PTS-STARTPTS)/{rate},pad=ceil(iw/2)*2:ceil(ih/2)*2"),
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            "veryfast".to_string(),
            "-crf".to_string(),
            "18".to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
        ]);
    } else {
        args.extend(["-map".to_string(), "0:a:0".to_string(), "-vn".to_string()]);
    }
    args.extend([
        "-af".to_string(),
        format!("asetpts=PTS-STARTPTS,atempo={tempo},atempo={tempo}"),
        "-c:a".to_string(),
        if is_video { "aac" } else { "pcm_s16le" }.to_string(),
        output_path.to_string(),
    ]);
    Ok(args)
}

/// Crée une source audio ou vidéo à vitesse modifiée sans bloquer l'interface.
#[tauri::command]
pub async fn change_media_speed(
    source_path: String,
    output_path: String,
    rate: f64,
    is_video: bool,
) -> Result<(), String> {
    let args = media_speed_args(&source_path, &output_path, rate, is_video)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !Path::new(&source_path).is_file() {
            return Err(format!("Source file not found: {source_path}"));
        }
        let (success, error) = run_media_ffmpeg(&args)?;
        if success {
            Ok(())
        } else {
            Err(format!("ffmpeg error: {error}"))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Construit les arguments FFmpeg d'un préréglage d'effet audio autorisé.
fn apply_audio_effect_args(
    source_path: &str,
    output_path: &str,
    effect: &str,
    primary: f64,
    secondary: f64,
    start_ms: Option<u64>,
    duration_ms: Option<u64>,
) -> Result<Vec<String>, String> {
    let filter = match effect {
        "denoise" if (1.0..=30.0).contains(&primary) && (-80.0..=-20.0).contains(&secondary) => {
            format!("afftdn=nr={primary}:nf={secondary}")
        }
        "clarity" if (40.0..=200.0).contains(&primary) && (0.0..=6.0).contains(&secondary) => {
            format!("highpass=f={primary},lowpass=f=14000,equalizer=f=3000:t=q:w=1:g={secondary}")
        }
        "echo" if (20.0..=300.0).contains(&primary) && (5.0..=40.0).contains(&secondary) => {
            format!("aecho=0.8:0.7:{primary}:{}", secondary / 100.0)
        }
        "reverb" if (15.0..=120.0).contains(&primary) && (5.0..=30.0).contains(&secondary) => {
            format!(
                "aecho=0.8:0.75:{primary}|{}:{}|{}",
                primary * 2.0,
                secondary / 100.0,
                secondary / 200.0
            )
        }
        "denoise" | "clarity" | "echo" | "reverb" => {
            return Err(format!("Invalid parameters for audio effect: {effect}"));
        }
        _ => return Err(format!("Unsupported audio effect: {effect}")),
    };

    let mut args = Vec::new();
    if let Some(start_ms) = start_ms {
        args.extend(["-ss".to_string(), (start_ms as f64 / 1000.0).to_string()]);
    }
    args.extend(["-i".to_string(), source_path.to_string()]);
    if let Some(duration_ms) = duration_ms {
        if duration_ms == 0 {
            return Err("Audio effect duration must be positive".to_string());
        }
        args.extend(["-t".to_string(), (duration_ms as f64 / 1000.0).to_string()]);
    }
    args.extend([
        "-map".to_string(),
        "0:a:0".to_string(),
        "-vn".to_string(),
        "-af".to_string(),
        filter,
        "-c:a".to_string(),
        "pcm_s16le".to_string(),
        "-y".to_string(),
        output_path.to_string(),
    ]);
    Ok(args)
}

/// Exécute FFmpeg avec un effet audio validé et une plage facultative.
fn run_audio_effect(
    source_path: &str,
    output_path: &str,
    effect: &str,
    primary: f64,
    secondary: f64,
    start_ms: Option<u64>,
    duration_ms: Option<u64>,
) -> Result<(), String> {
    if !Path::new(source_path).exists() {
        return Err(format!("Source file not found: {}", source_path));
    }

    let arguments = apply_audio_effect_args(
        source_path,
        output_path,
        effect,
        primary,
        secondary,
        start_ms,
        duration_ms,
    )?;
    let (success, error) = run_media_ffmpeg(&arguments)?;
    if success {
        Ok(())
    } else {
        Err(format!("ffmpeg error: {error}"))
    }
}

/// Mesure la sonie et la crête vraie de la plage utilisée par un clip.
/// `None` indique une plage sans sonie mesurable.
#[tauri::command]
pub async fn measure_audio_loudness(
    source_path: String,
    start_ms: f64,
    duration_ms: f64,
) -> Result<Option<[f64; 2]>, String> {
    if !start_ms.is_finite() || start_ms < 0.0 || !duration_ms.is_finite() || duration_ms <= 0.0 {
        return Err("Invalid audio clip range".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !Path::new(&source_path).is_file() {
            return Err(format!("Source file not found: {source_path}"));
        }
        // Borne la source avant l'analyse et complète les extraits de moins de 400 ms.
        let arguments = [
            "-hide_banner",
            "-nostats",
            "-ss",
            &format!("{:.6}", start_ms / 1000.0),
            "-t",
            &format!("{:.6}", duration_ms / 1000.0),
            "-i",
            &source_path,
            "-map",
            "0:a:0",
            "-af",
            "apad=whole_dur=0.4,loudnorm=dual_mono=true:print_format=json",
            "-f",
            "null",
            "-",
        ]
        .map(str::to_string);
        let (success, stderr) = run_media_ffmpeg(&arguments)?;
        if !success {
            return Err(format!("ffmpeg error: {stderr}"));
        }
        let stats = stderr
            .rfind('{')
            .and_then(|start| {
                stderr
                    .rfind('}')
                    .filter(|end| *end > start)
                    .map(|end| &stderr[start..=end])
            })
            .ok_or_else(|| "Missing loudness statistics".to_string())?;
        let stats: serde_json::Value =
            serde_json::from_str(stats).map_err(|error| error.to_string())?;
        let read_db = |key: &str| -> Result<f64, String> {
            stats[key]
                .as_str()
                .and_then(|value| value.parse().ok())
                .ok_or_else(|| format!("Invalid loudness statistic: {key}"))
        };
        let loudness = read_db("input_i")?;
        let peak = read_db("input_tp")?;
        Ok((loudness.is_finite() && peak.is_finite()).then_some([loudness, peak]))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Applique un effet audio paramétré à la source complète.
#[tauri::command]
pub fn apply_audio_effect(
    source_path: String,
    output_path: String,
    effect: String,
    primary: f64,
    secondary: f64,
) -> Result<(), String> {
    run_audio_effect(
        &source_path,
        &output_path,
        &effect,
        primary,
        secondary,
        None,
        None,
    )
}

/// Crée un extrait temporaire paramétré pour la préécoute d'un effet audio.
#[tauri::command]
pub fn preview_audio_effect(
    source_path: String,
    effect: String,
    primary: f64,
    secondary: f64,
    start_ms: u64,
    duration_ms: u64,
) -> Result<String, String> {
    #[cfg(desktop)]
    let output_path = unique_temp_path("qurancaption-audio-effect-preview", "wav")?;
    #[cfg(target_os = "android")]
    let output_path = crate::utils::temp_file::app_temp_dir(
        crate::android::media::ANDROID_APP_HANDLE
            .get()
            .ok_or("Android")?,
    )?
    .join(format!("preview-{:016x}.wav", rand::random::<u64>()));
    let output = output_path.to_string_lossy().to_string();
    if let Err(error) = run_audio_effect(
        &source_path,
        &output,
        &effect,
        primary,
        secondary,
        Some(start_ms),
        Some(duration_ms),
    ) {
        let _ = fs::remove_file(&output_path);
        return Err(error);
    }
    Ok(output)
}

/// Coupe une portion vidéo en préservant l'alignement des flux audio et vidéo.
#[tauri::command]
pub async fn cut_video(
    source_path: String,
    start_ms: u64,
    end_ms: u64,
    output_path: String,
) -> Result<(), String> {
    cut_media(&source_path, start_ms, end_ms, &output_path, true).await
}

/// Concatène plusieurs fichiers audio à l'aide du demuxer concat de ffmpeg.
#[tauri::command]
pub fn concat_audio(source_paths: Vec<String>, output_path: String) -> Result<(), String> {
    if source_paths.is_empty() {
        return Err("No source files provided".to_string());
    }

    let list_file_path = crate::utils::temp_file::unique_temp_path("concat_audio", "txt")?;
    let _guard = crate::utils::temp_file::TempFileGuard(list_file_path.clone());
    let mut list_content = String::new();
    for path in &source_paths {
        let escaped_path = path.replace("'", "'\\''");
        list_content.push_str(&format!("file '{}'\n", escaped_path));
    }
    fs::write(&list_file_path, list_content)
        .map_err(|e| format!("Failed to write concat list: {}", e))?;

    let args = [
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        &list_file_path.to_string_lossy(),
        "-c",
        "copy",
        "-y",
        &output_path,
    ]
    .map(str::to_owned);
    let (success, error) = run_media_ffmpeg(&args)?;
    if !success {
        return Err(format!("ffmpeg error: {error}"));
    }
    Ok(())
}

#[cfg(test)]
mod media_speed_tests {
    use super::media_speed_args;

    /// Vérifie la validation des vitesses reçues depuis le frontend.
    #[test]
    fn rejects_invalid_rates() {
        for rate in [f64::NAN, f64::INFINITY, -3.0, 0.0, 0.3, 3.01] {
            assert!(media_speed_args("input.wav", "output.wav", rate, false).is_err());
        }
    }

    /// Vérifie les deux bornes et les filtres audio/vidéo correspondants.
    #[test]
    fn builds_audio_and_video_speed_filters() {
        for rate in [1.0 / 3.0, 1.0, 3.0] {
            for is_video in [false, true] {
                let args = media_speed_args("input.mp4", "output", rate, is_video).unwrap();
                let tempo = rate.sqrt();
                assert!(args.contains(&format!(
                    "asetpts=PTS-STARTPTS,atempo={tempo},atempo={tempo}"
                )));
                assert_eq!(args.contains(&"-vf".to_string()), is_video);
                assert!(args.contains(&if is_video { "aac" } else { "pcm_s16le" }.to_string()));
                assert!(args.contains(&"-n".to_string()));
            }
        }
    }
}

#[cfg(test)]
mod audio_effect_tests {
    use super::apply_audio_effect_args;

    /// Vérifie que chaque préréglage utilise le filtre FFmpeg attendu et une sortie WAV PCM.
    #[test]
    fn builds_supported_audio_effects() {
        let cases = [
            ("denoise", 18.0, -55.0, "afftdn=nr=18:nf=-55"),
            (
                "clarity",
                100.0,
                4.0,
                "highpass=f=100,lowpass=f=14000,equalizer=f=3000:t=q:w=1:g=4",
            ),
            ("echo", 120.0, 35.0, "aecho=0.8:0.7:120:0.35"),
            ("reverb", 50.0, 24.0, "aecho=0.8:0.75:50|100:0.24|0.12"),
        ];

        for (effect, primary, secondary, filter) in cases {
            let args = apply_audio_effect_args(
                "input.mp3",
                "output.wav",
                effect,
                primary,
                secondary,
                None,
                None,
            )
            .unwrap();
            assert!(args.iter().any(|arg| arg == filter));
            assert!(args.windows(2).any(|pair| pair == ["-c:a", "pcm_s16le"]));
        }
    }

    /// Vérifie que la préécoute limite FFmpeg aux dix secondes centrales demandées.
    #[test]
    fn builds_audio_effect_preview_range() {
        let args = apply_audio_effect_args(
            "input.mp3",
            "output.wav",
            "denoise",
            12.0,
            -50.0,
            Some(55_000),
            Some(10_000),
        )
        .unwrap();

        assert!(args.windows(2).any(|pair| pair == ["-ss", "55"]));
        assert!(args.windows(2).any(|pair| pair == ["-t", "10"]));
    }

    /// Vérifie qu'un effet inconnu ne peut pas injecter un filtre FFmpeg arbitraire.
    #[test]
    fn rejects_unknown_audio_effects() {
        assert!(apply_audio_effect_args(
            "input.mp3",
            "output.wav",
            "volume=10",
            1.0,
            1.0,
            None,
            None,
        )
        .is_err());
    }

    /// Vérifie que les paramètres hors limites sont rejetés.
    #[test]
    fn rejects_out_of_range_audio_effect_parameters() {
        assert!(apply_audio_effect_args(
            "input.mp3",
            "output.wav",
            "echo",
            1_000.0,
            100.0,
            None,
            None,
        )
        .is_err());
    }
}

/// Estime l'écart (en millisecondes) entre la durée du flux audio (basée sur
/// les timestamps de présentation) et la durée réelle du contenu audio décodé.
/// Un écart positif notable signale des timestamps "étirés" :
/// le lecteur avance plus vite que le son réel, ce qui désynchronise les
/// sous-titres générés par alignement (de plus en plus vers la fin du média).
///
/// Détection bon marché : aucune décode complète, on s'appuie sur l'index des
/// paquets (ffprobe `-count_packets`). Retourne 0 quand l'estimation n'est pas
/// fiable, afin d'éviter les faux positifs.
#[tauri::command]
pub fn audio_timestamp_stretch_ms(file_path: String) -> Result<i64, String> {
    let file_path = path_utils::normalize_existing_path(&file_path);
    let file_path_str = file_path.to_string_lossy().to_string();
    if !file_path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    // Caractéristiques du flux AUDIO : durée (PTS), codec, sample rate, nb paquets.
    // On compare la durée du flux audio — et non celle du conteneur, qui suit la
    // vidéo — à la durée réelle du contenu audio décodé. (Crucial pour les
    // conteneurs vidéo : la vidéo n'est pas re-timée, donc `format=duration`
    // resterait "étiré" même après correction de l'audio.)
    let stdout = run_media_ffprobe(&[
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-count_packets",
        "-show_entries",
        "stream=codec_name,profile,sample_rate,nb_read_packets,duration",
        "-of",
        "default=noprint_wrappers=1",
        &file_path_str,
    ])?;
    let mut codec_name = String::new();
    let mut profile = String::new();
    let mut sample_rate: f64 = 0.0;
    let mut packets: f64 = 0.0;
    let mut audio_duration_s: f64 = 0.0;
    for line in stdout.lines() {
        if let Some(v) = line.strip_prefix("codec_name=") {
            codec_name = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("profile=") {
            profile = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("sample_rate=") {
            sample_rate = v.trim().parse().unwrap_or(0.0);
        } else if let Some(v) = line.strip_prefix("nb_read_packets=") {
            packets = v.trim().parse().unwrap_or(0.0);
        } else if let Some(v) = line.strip_prefix("duration=") {
            audio_duration_s = v.trim().parse().unwrap_or(0.0);
        }
    }

    if sample_rate <= 0.0 || packets <= 0.0 || audio_duration_s <= 0.0 {
        // Estimation impossible : on s'abstient plutôt que de risquer un faux positif.
        return Ok(0);
    }

    // Échantillons par trame selon le codec (1024 par défaut, AAC-LC).
    let is_he_aac = profile.contains("HE");
    let samples_per_frame: f64 = match codec_name.as_str() {
        "aac" if is_he_aac => 2048.0,
        "aac" => 1024.0,
        "mp3" => 1152.0,
        "ac3" | "eac3" => 1536.0,
        "opus" => 960.0,
        _ => 1024.0,
    };

    let content_duration_s = packets * samples_per_frame / sample_rate;
    let stretch_s = audio_duration_s - content_duration_s;

    // Garde-fou : un écart > 25% de la durée trahit presque toujours une mauvaise
    // hypothèse de taille de trame (ex. variante de codec), pas un vrai étirement.
    if stretch_s.abs() > audio_duration_s * 0.25 {
        return Ok(0);
    }

    Ok((stretch_s * 1000.0).round() as i64)
}

/// Sonde le flux audio `a:0` pour décider de la stratégie de re-timing.
/// Retourne `(codec_name, profile, sample_rate, tb_num, tb_den, bit_rate)`.
/// En cas d'échec de ffprobe, retourne des valeurs nulles, ce qui force le
/// repli sûr (ré-encodage) côté appelant.
fn probe_audio_for_retime(file_path_str: &str) -> (String, String, u32, u32, u32, u32) {
    let empty = (String::new(), String::new(), 0u32, 0u32, 0u32, 0u32);
    let Ok(stdout) = run_media_ffprobe(&[
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name,profile,sample_rate,time_base,bit_rate",
        "-of",
        "default=noprint_wrappers=1",
        file_path_str,
    ]) else {
        return empty;
    };
    let mut codec = String::new();
    let mut profile = String::new();
    let mut sample_rate: u32 = 0;
    let mut tb_num: u32 = 0;
    let mut tb_den: u32 = 0;
    let mut bit_rate: u32 = 0;
    for line in stdout.lines() {
        if let Some(v) = line.strip_prefix("codec_name=") {
            codec = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("profile=") {
            profile = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("sample_rate=") {
            sample_rate = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("time_base=") {
            if let Some((n, d)) = v.trim().split_once('/') {
                tb_num = n.parse().unwrap_or(0);
                tb_den = d.parse().unwrap_or(0);
            }
        } else if let Some(v) = line.strip_prefix("bit_rate=") {
            bit_rate = v.trim().parse().unwrap_or(0);
        }
    }
    (codec, profile, sample_rate, tb_num, tb_den, bit_rate)
}

/// Régénère des timestamps audio contigus (PTS == temps réel du contenu) en
/// remuxant le fichier sur place. Le flux vidéo éventuel est toujours copié tel
/// quel (jamais de ré-encodage vidéo).
///
/// Deux stratégies :
/// - **Sans perte (préférée)** : pour l'AAC (taille de trame fixe) avec une base
///   de temps audio `1/sample_rate` — cas dominant (mp4/m4a) — on réécrit
///   uniquement les timestamps des paquets via le bitstream filter `setts`, en
///   COPIANT le flux (`-c copy`). Aucun ré-encodage : pas de perte, pas de
///   gonflement du débit, quasi instantané.
/// - **Repli (ré-encodage)** : sinon, on ré-encode l'audio avec `asetpts=N/SR/TB`
///   en PRÉSERVANT le débit source (pas de gonflement).
///
/// Remplacement sur place (temp -> rename), sans ré-encodage vidéo.
#[tauri::command]
pub fn normalize_audio_timestamps(file_path: String) -> Result<(), String> {
    let file_path = path_utils::normalize_existing_path(&file_path);
    let file_path_str = file_path.to_string_lossy().to_string();
    if !file_path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    let extension = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("mp4");
    let file_stem = file_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("temp");
    let temp_path = if let Some(parent_dir) = file_path.parent() {
        parent_dir.join(format!("{}_retime_temp.{}", file_stem, extension))
    } else {
        PathBuf::from(format!("{}_retime_temp.{}", file_stem, extension))
    };
    let backup_path = if let Some(parent_dir) = file_path.parent() {
        parent_dir.join(format!("{}_retime_backup.{}", file_stem, extension))
    } else {
        PathBuf::from(format!("{}_retime_backup.{}", file_stem, extension))
    };

    let is_audio_only = matches!(
        extension.to_lowercase().as_str(),
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "opus" | "weba"
    );

    // Décision de stratégie d'après les caractéristiques du flux audio.
    let (codec_name, profile, sample_rate, tb_num, tb_den, source_bitrate) =
        probe_audio_for_retime(&file_path_str);
    if codec_name.is_empty() {
        return Ok(());
    }

    // Sans perte uniquement si la taille de trame est fixe ET connue, et si la
    // base de temps audio est exactement 1/sample_rate (alors PTS_paquet = N*trame).
    let samples_per_frame: u32 = if profile.contains("HE") { 2048 } else { 1024 };
    // Sans perte réservé à l'AAC-LC (trame fixe de 1024) avec base de temps
    // 1/sample_rate. On exclut explicitement HE-AAC (SBR) : sa taille de trame
    // effective ne se déduit pas de façon fiable du nombre de paquets.
    let can_lossless = codec_name == "aac"
        && !profile.contains("HE")
        && sample_rate > 0
        && tb_num == 1
        && tb_den == sample_rate;

    let temp_str = temp_path.to_string_lossy().to_string();
    let mut args: Vec<String> = vec!["-i".into(), file_path_str.clone()];

    if can_lossless {
        // Réécriture des timestamps sans ré-encodage : on copie le(s) flux et on
        // applique `setts` sur l'audio (PTS/DTS = index_paquet * échantillons/trame).
        let setts = format!("setts=pts=N*{spf}:dts=N*{spf}", spf = samples_per_frame);
        if is_audio_only {
            args.extend(["-map", "0:a:0", "-c", "copy", "-bsf:a"].map(String::from));
            args.push(setts);
        } else {
            args.extend(
                ["-map", "0:v:0", "-map", "0:a:0", "-c", "copy", "-bsf:a"].map(String::from),
            );
            args.push(setts);
            args.extend(["-movflags", "+faststart"].map(String::from));
        }
    } else {
        // Repli : ré-encodage audio en PRÉSERVANT le débit source (pas de gonflement).
        // Débit source inconnu -> 128k par défaut (raisonnable pour de la voix).
        let bitrate = if source_bitrate > 0 {
            source_bitrate.to_string()
        } else {
            "128k".to_string()
        };
        if is_audio_only {
            // Pas de `-c:a` : ffmpeg choisit l'encodeur par défaut du conteneur de
            // sortie (mp3 -> mp3, m4a -> aac, etc.), ce qui évite tout codec invalide.
            args.extend(["-map", "0:a:0", "-af", "asetpts=N/SR/TB", "-b:a"].map(String::from));
            args.push(bitrate);
        } else {
            args.extend(
                [
                    "-map",
                    "0:v:0",
                    "-map",
                    "0:a:0",
                    "-c:v",
                    "copy",
                    "-af",
                    "asetpts=N/SR/TB",
                    "-c:a",
                    "aac",
                    "-b:a",
                ]
                .map(String::from),
            );
            args.push(bitrate);
            args.extend(["-movflags", "+faststart"].map(String::from));
        }
    }
    args.push("-y".into());
    args.push(temp_str);

    match run_media_ffmpeg(&args) {
        Ok((true, _)) => {
            // Échange sûr : déplacer l'original de côté (backup) AVANT de le
            // remplacer, afin de ne jamais laisser le fichier source manquant
            // (cette opération tourne automatiquement pendant la segmentation).
            let _ = std::fs::remove_file(&backup_path); // nettoie un résidu éventuel
            if let Err(e) = std::fs::rename(&file_path, &backup_path) {
                let _ = std::fs::remove_file(&temp_path);
                return Err(format!("Failed to back up original file: {}", e));
            }
            if let Err(e) = std::fs::rename(&temp_path, &file_path) {
                // Restaure l'original depuis le backup.
                let _ = std::fs::rename(&backup_path, &file_path);
                let _ = std::fs::remove_file(&temp_path);
                return Err(format!("Failed to replace original file: {}", e));
            }
            let _ = std::fs::remove_file(&backup_path);
            Ok(())
        }
        Ok((false, stderr)) => {
            let _ = std::fs::remove_file(&temp_path);
            Err(format!("ffmpeg error: {stderr}"))
        }
        Err(error) => {
            let _ = std::fs::remove_file(&temp_path);
            Err(error)
        }
    }
}
