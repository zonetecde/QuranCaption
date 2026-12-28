use super::ffmpeg::{run_media_ffmpeg, run_media_ffprobe};
#[cfg(not(target_os = "android"))]
use crate::utils::temp_file::unique_temp_path;
use std::fs;
use std::path::Path;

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
    // Autoriser la lecture par plages HTTP uniquement sur les flux officiels Listen2Quran.
    let remote_audio = !is_video
        && source_path.starts_with("https://")
        && regex::Regex::new(
            r"^https://listen2quraan\.pages\.dev/audio/(flac/)?[a-z0-9-]+/[0-9]{3}$",
        )
        .unwrap()
        .is_match(source_path);
    if !remote_audio && !Path::new(source_path).exists() {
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
        if remote_audio {
            arguments.extend(
                [
                    "-protocol_whitelist",
                    "https,tls,tcp",
                    "-rw_timeout",
                    "15000000",
                ]
                .map(str::to_string),
            );
        }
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
        if cfg!(target_os = "android") {
            "-y"
        } else {
            "-n"
        },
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
        ]);
        // FFmpegKit Full sur Android ne fournit pas libx264 ni ses options privées.
        if cfg!(target_os = "android") {
            args.extend(["-c:v", "mpeg4", "-q:v", "2"].map(String::from));
        } else {
            args.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"].map(String::from));
        }
        args.extend([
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
        // FFmpegKit conserve parfois -n sur un thread réutilisé ensuite avec -y.
        // Réserver le fichier comme pour l'export Android sans écraser un média existant.
        #[cfg(target_os = "android")]
        fs::File::create_new(&output_path).map_err(|error| error.to_string())?;
        let result = run_media_ffmpeg(&args);
        #[cfg(target_os = "android")]
        if !matches!(result, Ok((true, _))) {
            let _ = fs::remove_file(&output_path);
        }
        match result? {
            (true, _) => Ok(()),
            (false, error) => Err(format!("ffmpeg error: {error}")),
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
    #[cfg(not(target_os = "android"))]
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
                assert_eq!(
                    args.iter().any(|arg| arg == "-n"),
                    !cfg!(target_os = "android")
                );
                assert_eq!(
                    args.iter().any(|arg| arg == "-y"),
                    cfg!(target_os = "android")
                );
                let x264 = is_video && !cfg!(target_os = "android");
                for option in ["libx264", "-preset", "-crf"] {
                    assert_eq!(args.iter().any(|arg| arg == option), x264);
                }
                assert_eq!(
                    args.iter().any(|arg| arg == "mpeg4"),
                    is_video && cfg!(target_os = "android")
                );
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
