use super::{audio_merge::recitation_mix, resources};
use serde_json::Value;
#[cfg(not(target_os = "android"))]
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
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
    let audio = recitation_mix(plan, &op)?;
    op.check()?;
    #[cfg(target_os = "android")]
    let mut result: Value = {
        use tauri_plugin_android_media::AndroidMediaExt;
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
        let mut command = Command::new(root.join("qrtt_vad.exe"));
        crate::utils::process::configure_command_no_window(&mut command);
        let mut child = command
            .current_dir(root)
            .env("ORT_DYLIB_PATH", root.join("onnxruntime.dll"))
            .env("ONNX_NUM_THREADS", "1")
            .arg("--audio")
            .arg(&audio.0)
            .arg("--export-dir")
            .arg(output.path())
            .arg("--data-dir")
            .arg(root)
            .args([
                "--model",
                "vad.onnx",
                "--zip-model",
                "zip.onnx",
                "--tokens",
                "tokens.txt",
                "--progress",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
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
        let status = result?;
        if !status.success() {
            return Err(format!("QRTT {status}"));
        }
        let file = std::fs::File::open(output.path().join("qurancaption_segments.json"))
            .map_err(|e| e.to_string())?;
        serde_json::from_reader(BufReader::new(file)).map_err(|e| e.to_string())?
    };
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
