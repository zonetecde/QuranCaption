use crate::utils::path;

/// Synchronise les lecteurs sur le fil principal, dans l'ordre des commandes de la vue.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn play_ios_audio(clips: Vec<serde_json::Value>) -> Result<(), String> {
    use std::ffi::{c_char, CString};
    extern "C" {
        fn qc_play_audio(json: *const c_char) -> bool;
    }
    let json = CString::new(serde_json::to_string(&clips).map_err(|e| e.to_string())?).unwrap();
    // L'appel ne conserve pas le pointeur après le décodage JSON.
    if unsafe { qc_play_audio(json.as_ptr()) } {
        Ok(())
    } else {
        Err("AVAudioPlayer: playback failed".into())
    }
}

/// Finalise le mixage dans un fichier distinct sur un fil de travail.
#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn mix_ios_audio(
    source: String,
    destination: String,
    clips: Vec<serde_json::Value>,
    duration_ms: i64,
    fps: i32,
    fps_denominator: i32,
) -> Result<(), String> {
    use std::ffi::{c_char, CString};
    extern "C" {
        fn qc_mix_audio(
            source: *const c_char, destination: *const c_char, json: *const c_char,
            duration_ms: i64, fps: i32, denominator: i32,
        ) -> bool;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let source = CString::new(source).map_err(|e| e.to_string())?;
        let destination = CString::new(destination).map_err(|e| e.to_string())?;
        let json = CString::new(serde_json::to_string(&clips).map_err(|e| e.to_string())?).unwrap();
        // La session attend la fermeture du MP4 avant de rendre la main.
        if unsafe {
            qc_mix_audio(
                source.as_ptr(), destination.as_ptr(), json.as_ptr(),
                duration_ms, fps, fps_denominator,
            )
        } {
            Ok(())
        } else {
            Err("AVFoundation: audio mix failed".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lit les pics déjà agrégés par AVAssetReader sur un fil de travail.
#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn get_audio_waveform(file_path: String) -> Result<Vec<f32>, String> {
    use std::ffi::{c_char, c_void, CString};
    extern "C" {
        fn qc_peaks(source: *const c_char, count: *mut usize) -> *mut f32;
        fn free(ptr: *mut c_void);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let path = CString::new(file_path).map_err(|e| e.to_string())?;
        let mut count = 0;
        // AVFoundation fournit une copie contiguë dont la durée de vie est limitée à cet appel.
        unsafe {
            let peaks = qc_peaks(path.as_ptr(), &mut count);
            if peaks.is_null() {
                return Err("AVFoundation: audio unavailable".to_string());
            }
            let values = std::slice::from_raw_parts(peaks, count).to_vec();
            free(peaks.cast());
            Ok(values)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(not(target_os = "ios"))]
/// Extrait une forme d'onde simplifiée (pics normalisés) d'un fichier audio.
#[tauri::command]
pub async fn get_audio_waveform(file_path: String) -> Result<Vec<f32>, String> {
    // L'ouverture d'un projet peut déclencher une extraction par fichier audio.
    static WORKERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let permit = WORKERS.acquire().await.map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        extract_peaks(&file_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Décode le signal mono et l'agrège à 100 pics par seconde hors du fil asynchrone.
#[cfg(not(target_os = "ios"))]
fn extract_peaks(file_path: &str) -> Result<Vec<f32>, String> {
    let path_buf = path::normalize_existing_path(file_path);
    if !path_buf.exists() {
        return Err(format!("File not found: {}", path_buf.to_string_lossy()));
    }

    let source = path_buf.to_string_lossy();
    let args = [
        "-v",
        "error",
        "-nostdin",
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
