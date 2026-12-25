use super::{audio_merge::recitation_mix, resources};
use serde_json::Value;
#[cfg(not(target_os = "android"))]
use std::{
    io::{BufRead, BufReader, Read},
    process::Stdio,
};
#[cfg(not(target_os = "android"))]
use tauri::Emitter;

/// Lance le port Rust isolé du processus de rendu, sans serveur ni données du projet sur disque durable.
#[tauri::command]
pub async fn segment_quran_audio_local(
    app: tauri::AppHandle,
    plan: Value,
    operation_id: Option<u32>,
) -> Result<Value, String> {
    let op = super::operation::Operation::get(operation_id)?;
    let root = op.until_cancelled(resources::installed(&app)).await?;
    tauri::async_runtime::spawn_blocking(move || align(app, &root, plan, op))
        .await
        .map_err(|e| e.to_string())?
}

/// Exécute l’inférence bloquante et réduit l’export avant son passage par IPC.
fn align(
    app: tauri::AppHandle,
    root: &std::path::Path,
    plan: Value,
    op: super::operation::Operation,
) -> Result<Value, String> {
    let audio = recitation_mix(plan, &op, None)?;
    op.check()?;
    #[cfg(target_os = "android")]
    let mut result: Value = {
        use tauri_plugin_android_media::AndroidMediaExt;
        *op.input.lock().unwrap() = Some(audio.0.clone());
        op.check()?;
        let json = app
            .android_media()
            .align_recitation(
                root.to_str().ok_or("UTF-8")?,
                audio.0.to_str().ok_or("UTF-8")?,
            )
            .map_err(|e| e.to_string())?;
        serde_json::from_str(&json).map_err(|e| e.to_string())?
    };
    #[cfg(not(target_os = "android"))]
    let mut result: Value = {
        let output = tempfile::tempdir().map_err(|e| e.to_string())?;
        let mut command = super::desktop::command(root, &audio.0, output.path());
        crate::utils::process::configure_command_no_window(&mut command);
        let mut child = command
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("QRTT launch: {e}"))?;
        // Vider stderr en parallèle, sans conserver un journal entier en mémoire.
        let mut stderr = child.stderr.take().unwrap();
        let diagnostics = std::thread::spawn(move || {
            let mut tail = Vec::new();
            let mut buf = [0; 4096];
            while let Ok(n) = stderr.read(&mut buf) {
                if n == 0 {
                    break;
                }
                tail.extend_from_slice(&buf[..n]);
                tail.drain(..tail.len().saturating_sub(8192));
            }
            String::from_utf8_lossy(&tail).trim().to_owned()
        });
        let stdout = child.stdout.take().unwrap();
        let reader = std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Ok(event) = serde_json::from_str::<Value>(&line) {
                    let _ = app.emit(
                        "segmentation-status",
                        serde_json::json!({"step": event["stage"], "progress": event["percent"]}),
                    );
                }
            }
        });
        let result = op.wait(&mut child);
        let _ = reader.join();
        let details = diagnostics.join().unwrap_or_default();
        let status = result?;
        if !status.success() {
            let reason = if details.is_empty() {
                "No stderr output"
            } else {
                details.as_str()
            };
            return Err(format!("QRTT {status}\nQRTT stderr: {reason}"));
        }
        let file = std::fs::File::open(output.path().join("qurancaption_segments.json"))
            .map_err(|e| format!("QRTT output: {e}"))?;
        serde_json::from_reader(BufReader::new(file)).map_err(|e| format!("QRTT JSON: {e}"))?
    };
    drop(audio);
    op.check()?;
    for segment in result["segments"].as_array_mut().ok_or("QRTT segments")? {
        // Le matcher remplace aussi les scores de mots absents par 1, même sur une reprise erronée.
        let words = segment["words"].as_array_mut().ok_or("QRTT words")?;
        for word in words.iter_mut() {
            let fields = word.as_object_mut().ok_or("QRTT word")?;
            fields.remove("phonemes");
            if fields.get("score").and_then(Value::as_f64) == Some(1.0) {
                fields.remove("score");
            }
        }
        if !words.iter().any(|w| w["score"].is_number())
            || segment["confidence"].as_f64() == Some(1.0)
        {
            segment
                .as_object_mut()
                .ok_or("QRTT segment")?
                .remove("confidence");
        }
    }
    Ok(result)
}

/// Vérifie que le module installé prend en charge les mots ciblés, sans lancer le modèle.
#[tauri::command]
pub async fn recitation_engine_word_alignment_available(app: tauri::AppHandle) -> bool {
    if resources::recitation_engine_status() != resources::Status::Ready {
        return false;
    }
    #[cfg(not(target_os = "android"))]
    let Ok(root) = resources::installed(&app).await else {
        return false;
    };
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "android")]
        {
            use tauri_plugin_android_media::AndroidMediaExt;
            app.android_media()
                .word_alignment_available()
                .unwrap_or(false)
        }
        #[cfg(not(target_os = "android"))]
        super::word_worker::word_alignment_available(&root)
    })
    .await
    .unwrap_or(false)
}

/// Aligne les mots Hafs attendus sur un seul passage issu du mixage du projet.
#[tauri::command]
pub async fn align_quran_words_local(
    app: tauri::AppHandle,
    plan: Value,
    start_ms: f64,
    end_ms: f64,
    words: Vec<String>,
    operation_id: Option<u32>,
) -> Result<Value, String> {
    if !start_ms.is_finite()
        || !end_ms.is_finite()
        || start_ms < 0.
        || !(100.0..=90_000.0).contains(&(end_ms - start_ms))
        || words.is_empty()
        || words.len() > 160
        || words.iter().any(|word| {
            word.len() > 16
                || word.split(':').count() != 3
                || word.split(':').any(|part| part.parse::<u16>().is_err())
        })
    {
        return Err("QRTT excerpt or word references".into());
    }
    static WORKER: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let op = super::operation::Operation::get(operation_id)?;
    let _slot = op
        .until_cancelled(async { WORKER.acquire().await.map_err(|error| error.to_string()) })
        .await?;
    let root = op.until_cancelled(resources::installed(&app)).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let audio = recitation_mix(plan, &op, Some((start_ms, end_ms)))?;
        op.check()?;
        #[cfg(target_os = "android")]
        let result = {
            use tauri_plugin_android_media::AndroidMediaExt;
            *op.input.lock().unwrap() = Some(audio.0.clone());
            op.check()?;
            let result = app
                .android_media()
                .align_words(
                    root.to_str().ok_or("UTF-8")?,
                    audio.0.to_str().ok_or("UTF-8")?,
                    &serde_json::to_string(&words).map_err(|error| error.to_string())?,
                )
                .map_err(|error| error.to_string())?;
            serde_json::from_str::<Value>(&result).map_err(|error| error.to_string())?
        };
        #[cfg(not(target_os = "android"))]
        let result = super::word_worker::align_words(&root, &audio.0, &words, &op)?;
        op.check()?;
        Ok(result)
    })
    .await
    .map_err(|error| error.to_string())?
}
