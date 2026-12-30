use super::{audio_merge::recitation_mix, resources};
use serde_json::Value;
#[cfg(not(target_os = "android"))]
use std::{
    io::{BufRead, BufReader, Read},
    process::Stdio,
};
#[cfg(not(target_os = "android"))]
use tauri::Emitter;

/// Réutilise le mix mono 16 kHz de la segmentation pour Tilawa et ses extraits ciblés.
#[tauri::command]
pub async fn tilawa_audio(
    plan: Value,
    operation_id: Option<u32>,
    excerpt: Option<(f64, f64)>,
) -> Result<tauri::ipc::Response, String> {
    let op = super::operation::Operation::get(operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let audio = recitation_mix(plan, &op, excerpt)?;
        op.check()?;
        let bytes = std::fs::read(&audio.0).map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    }).await.map_err(|e| e.to_string())?
}

/// Lance le port Rust isolé du processus de rendu, sans serveur ni données du projet sur disque durable.
#[tauri::command]
pub async fn segment_quran_audio_local(
    app: tauri::AppHandle,
    plan: Value,
    operation_id: Option<u32>,
    madd: Option<bool>,
) -> Result<Value, String> {
    let op = super::operation::Operation::get(operation_id)?;
    let (root, letters) = op.until_cancelled(resources::installed(&app)).await?;
    tauri::async_runtime::spawn_blocking(move || align(app, &root, plan, op, madd.unwrap_or(false), letters))
        .await
        .map_err(|e| e.to_string())?
}

/// Exécute l’inférence bloquante et réduit l’export avant son passage par IPC.
fn align(
    app: tauri::AppHandle,
    root: &std::path::Path,
    plan: Value,
    op: super::operation::Operation,
    madd: bool,
    letters: bool,
) -> Result<Value, String> {
    let audio = recitation_mix(plan, &op, None)?;
    op.check()?;
    #[cfg(target_os = "android")]
    let result: Value = {
        use tauri_plugin_android_media::AndroidMediaExt;
        *op.input.lock().unwrap() = Some(audio.0.clone());
        op.check()?;
        let json = app
            .android_media()
            .align_recitation(
                root.to_str().ok_or("UTF-8")?,
                audio.0.to_str().ok_or("UTF-8")?,
                letters, madd,
            )
            .map_err(|e| e.to_string())?;
        serde_json::from_str(&json).map_err(|e| e.to_string())?
    };
    #[cfg(not(target_os = "android"))]
    let result: Value = {
        let output = tempfile::tempdir().map_err(|e| e.to_string())?;
        let mut command = super::desktop::command(root, &audio.0, output.path(), letters, madd);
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
    reduce(result, &audio.0, madd, &op)
}

/// Ne conserve que les repères utiles au montage et les voyelles demandées.
pub(super) fn reduce(
    mut result: Value,
    audio: &std::path::Path,
    madd: bool,
    op: &super::operation::Operation,
) -> Result<Value, String> {
    let mut wav = madd.then(|| std::fs::File::open(audio).ok()).flatten();
    op.check()?;
    for segment in result["segments"].as_array_mut().ok_or("QRTT segments")? {
        op.check()?;
        // Le matcher remplace aussi les scores de mots absents par 1, même sur une reprise erronée.
        let words = segment["words"].as_array_mut().ok_or("QRTT words")?;
        for word in words.iter_mut() {
            let fields = word.as_object_mut().ok_or("QRTT word")?;
            let timed = fields.remove("letters");
            if let Some(Value::Array(phones)) = fields.remove("phonemes").filter(|_| madd) {
                let mut vowels = Vec::new();
                for (i, phone) in phones.iter().enumerate() {
                    let token = phone["phoneme"].as_str().unwrap_or_default();
                    let Some(vowel @ ('ا' | 'ۦ' | 'ۥ')) = token.chars().next() else {
                        continue;
                    };
                    if token.chars().count() < 2 || !token.chars().all(|c| c == vowel) {
                        continue;
                    }
                    let (Some(start), Some(mut end)) =
                        (phone["start"].as_f64(), phone["end"].as_f64())
                    else {
                        continue;
                    };
                    if let (Some(file), Some(next)) = (wav.as_mut(), phones.get(i + 1)) {
                        end = vowel_end(file, start, end, next, vowel).unwrap_or(end);
                    }
                    vowels.push(match vowel_letter(timed.as_ref(), phone) {
                        Some(index) => serde_json::json!([vowel, start, end, index]),
                        None => serde_json::json!([vowel, start, end]),
                    });
                }
                fields.insert("vowels".into(), Value::Array(vowels));
            }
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

/// Retrouve la lettre qui porte le son avant toute correction acoustique de sa fin.
/// Les repères du moteur sont absolus et arrondis à la milliseconde.
fn vowel_letter(letters: Option<&Value>, phone: &Value) -> Option<u64> {
    let start = phone["start"].as_f64()?;
    let end = phone["end"].as_f64()?;
    let mut matches = letters?.as_array()?.iter().filter(|entry| {
        entry[1].as_f64().is_some_and(|a| a <= start + 0.001)
            && entry[2].as_f64().is_some_and(|b| b >= end - 0.001)
    });
    let index = matches.next()?[0].as_u64()?;
    matches.next().is_none().then_some(index)
}

/// Recale les longues voyelles avant une liquide ou une nasale sur la chute d'énergie
/// du formant. Le WAV mono PCM16 du mixeur est lu par fenêtres de 10 ms autour du repère CTC.
fn vowel_end(
    file: &mut std::fs::File,
    start: f64,
    end: f64,
    next: &Value,
    vowel: char,
) -> Option<f64> {
    use std::io::{Read, Seek, SeekFrom};
    if end - start < 0.6 || !next["phoneme"].as_str()?.starts_with(['ل', 'ن', 'م']) {
        return None;
    }
    let limit = (next["end"].as_f64()? - if vowel == 'ا' { 0.2 } else { 0.11 }).min(end + 1.);
    let first = ((end - 0.33) * 100.).round() as u64;
    let frames = ((limit * 100.).floor() as u64).checked_sub(first)? + 11;
    if !(22..=150).contains(&frames) {
        return None;
    }
    // FFmpeg ajoute parfois un bloc LIST avant les données PCM.
    file.rewind().ok()?;
    let mut header = [0; 512];
    file.read_exact(&mut header).ok()?;
    let data = header.windows(4).position(|s| s == b"data")? + 8;
    file.seek(SeekFrom::Start(data as u64 + first * 320)).ok()?;
    let mut power = vec![0.];
    for _ in 0..frames {
        let mut bytes = [0; 320];
        file.read_exact(&mut bytes).ok()?;
        let sample = |i: usize| i16::from_le_bytes([bytes[2 * i], bytes[2 * i + 1]]) as f64;
        // Le /a/ porte surtout dans le médium, le /i/ dans les harmoniques hautes.
        let energy: f64 = (8..160)
            .map(|i| {
                let d = if vowel == 'ا' {
                    sample(i) - sample(i - 8)
                } else {
                    sample(i) - 2. * sample(i - 1) + sample(i - 2)
                };
                d * d
            })
            .sum();
        power.push(power.last()? + 10. * (1. + energy / 152.).log10());
    }
    let mut best = 4.;
    let mut result = None;
    for (i, w) in power.windows(23).enumerate() {
        let at = (first as usize + i + 11) as f64 / 100.;
        let drop = (w[10] - w[0] - w[22] + w[12]) / 10. - (at - end).abs() * 5.;
        if drop > best {
            best = drop;
            result = Some(at);
        }
    }
    result
}

/// Vérifie que le module installé prend en charge les mots ciblés, sans lancer le modèle.
#[tauri::command]
pub async fn recitation_engine_word_alignment_available(app: tauri::AppHandle) -> bool {
    if !matches!(resources::recitation_engine_status(), resources::Status::Ready { .. }) {
        return false;
    }
    #[cfg(not(target_os = "android"))]
    let Ok((root, _)) = resources::installed(&app).await
    else {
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
    let (root, _) = op.until_cancelled(resources::installed(&app)).await?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Les sons absents et partagés doivent conserver la recherche phonétique.
    #[test]
    fn assigns_only_unambiguous_letter_times() {
        let phone = json!({"start":44.065, "end":49.905});
        let letters = json!([[2,43.32,44.065],[5,44.065,49.905],[7,49.905,50.545]]);
        assert_eq!(vowel_letter(Some(&letters), &phone), Some(5));
        assert_eq!(vowel_letter(None, &phone), None);
        let shared = json!([[5,44.065,49.905],[6,44.065,49.905]]);
        assert_eq!(vowel_letter(Some(&shared), &phone), None);
        assert_eq!(vowel_letter(Some(&letters), &json!({"start":2.0,"end":2.3})), None);
    }
}
