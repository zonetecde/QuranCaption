use crate::path_utils;

/// Extrait une forme d'onde simplifiée (pics normalisés) d'un fichier audio.
#[tauri::command]
pub async fn get_audio_waveform(file_path: String) -> Result<Vec<f32>, String> {
    let path_buf = path_utils::normalize_existing_path(&file_path);
    if !path_buf.exists() {
        return Err(format!("File not found: {}", path_buf.to_string_lossy()));
    }

    let source = path_buf.to_string_lossy();
    let args = [
        "-i",
        &source,
        "-ac",
        "1",
        "-filter:a",
        "aresample=4000",
        "-map",
        "0:a",
        "-c:a",
        "pcm_s16le",
        "-f",
        "s16le",
    ];
    #[cfg(target_os = "android")]
    let raw_data = {
        use crate::utils::temp_file::{app_temp_dir, TempFileGuard};
        // FFmpegKit ne transmet pas les octets PCM dans le journal de session.
        let app = crate::android::media::ANDROID_APP_HANDLE
            .get()
            .ok_or("Android")?;
        let temp = TempFileGuard(
            app_temp_dir(app)?.join(format!("waveform-{:016x}.pcm", rand::random::<u64>())),
        );
        let mut arguments = args.map(String::from).to_vec();
        arguments.push(temp.0.to_string_lossy().into_owned());
        let output = crate::android::media::execute_ffmpeg(&arguments)?;
        if !output.success {
            return Err(format!("ffmpeg error: {}", output.output));
        }
        std::fs::read(&temp.0).map_err(|e| e.to_string())?
    };
    #[cfg(not(target_os = "android"))]
    let raw_data = {
        let ffmpeg_path =
            crate::binaries::resolve_binary("ffmpeg").ok_or("ffmpeg binary not found")?;
        let mut cmd = std::process::Command::new(ffmpeg_path);
        cmd.args(args).arg("-");
        crate::utils::process::configure_command_no_window(&mut cmd);
        let output = cmd
            .output()
            .map_err(|e| format!("Unable to execute ffmpeg: {}", e))?;
        if !output.status.success() {
            return Err(format!(
                "ffmpeg error: {}",
                String::from_utf8_lossy(&output.stderr)
            ));
        }
        output.stdout
    };

    // Agrégation des pics: 100 pics/s sur signal downsamplé 4kHz.
    let mut peaks = Vec::new();
    let samples_per_peak = 40;
    let mut chunk_max = 0.0;
    let mut sample_count = 0;

    for chunk in raw_data.chunks_exact(2) {
        let sample = i16::from_le_bytes([chunk[0], chunk[1]]);
        let abs_sample = (sample as f32).abs() / 32768.0;
        if abs_sample > chunk_max {
            chunk_max = abs_sample;
        }
        sample_count += 1;
        if sample_count >= samples_per_peak {
            peaks.push(chunk_max);
            chunk_max = 0.0;
            sample_count = 0;
        }
    }
    if sample_count > 0 {
        peaks.push(chunk_max);
    }

    Ok(peaks)
}
