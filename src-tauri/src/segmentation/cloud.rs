use super::types::QURAN_MULTI_ALIGNER_API_V1_URL;
use crate::{
    auth::hugging_face_cloud_token,
    utils::temp_file::{unique_temp_path, TempFileGuard},
};
use futures_util::{stream, StreamExt};
use reqwest::{
    multipart::{Form, Part},
    Client, Response,
};
use std::{fs, time::Duration};
use tauri::Emitter;
use tokio::io::AsyncReadExt;

fn emit_status_for_item(
    app: &tauri::AppHandle,
    step: &str,
    progress: Option<f64>,
    batch_id: Option<&str>,
    item_id: Option<&str>,
) {
    let _ = app.emit(
        "segmentation-status",
        serde_json::json!({
            "step": step,
            "message": step,
            "progress": progress,
            "batchId": batch_id,
            "itemId": item_id,
        }),
    );
}
fn url(path: &str) -> String {
    let base = std::env::var("QURAN_MULTI_ALIGNER_API_V1_URL")
        .unwrap_or_else(|_| QURAN_MULTI_ALIGNER_API_V1_URL.to_string());
    format!("{}{}", base.trim_end_matches('/'), path)
}
fn validate_model(value: Option<String>) -> Result<String, String> {
    let value = value.unwrap_or_else(|| "Base".into());
    if matches!(value.as_str(), "Base" | "Large") {
        Ok(value)
    } else {
        Err(format!("Invalid model_name '{}'.", value))
    }
}
fn validate_device(value: Option<String>) -> Result<String, String> {
    let value = value.unwrap_or_else(|| "GPU".into()).to_uppercase();
    if matches!(value.as_str(), "GPU" | "CPU") {
        Ok(value)
    } else {
        Err(format!("Invalid device '{}'.", value))
    }
}
fn validate_riwayah(value: Option<String>) -> Result<String, String> {
    let value = value.unwrap_or_else(|| "hafs".into()).to_lowercase();
    if matches!(value.as_str(), "hafs" | "warsh" | "qalun" | "shuba") {
        Ok(value)
    } else {
        Err(format!("Invalid riwayah '{}'.", value))
    }
}
async fn error_text(response: Response, context: &str) -> String {
    let status = response.status();
    let retry = response.headers().get("retry-after")
        .and_then(|v| v.to_str().ok()?.parse::<u32>().ok())
        .map(|seconds| format!(" [retry-after: {seconds}]"))
        .unwrap_or_default();
    let request_id = response
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .map(|id| format!(" [request-id: {id}]"))
        .unwrap_or_default();
    let body = response.text().await.unwrap_or_default();
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&body) {
        if value.get("message").is_some() {
            let code = value
                .get("code")
                .and_then(|v| v.as_str())
                .unwrap_or("api_error");
            return format!("{context} ({status} {code}){request_id}{retry}: {value}");
        }
    }
    format!("{context} ({status}){request_id}{retry}: {body}")
}
async fn json(response: Response, context: &str) -> Result<serde_json::Value, String> {
    if !response.status().is_success() {
        return Err(error_text(response, context).await);
    }
    response
        .json()
        .await
        .map_err(|e| format!("Invalid {} response: {}", context, e))
}
fn client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(timeout)
        .build()
        .map_err(|e| e.to_string())
}

#[derive(Default)]
struct ApiSse {
    event: String,
    data: String,
    result: Option<serde_json::Value>,
}
impl ApiSse {
    fn line(
        &mut self,
        line: &str,
        app: &tauri::AppHandle,
    ) -> Result<Option<serde_json::Value>, String> {
        let line = line.trim_end_matches('\r');
        if line.is_empty() {
            return self.flush(app);
        }
        if let Some(v) = line.strip_prefix("event:") {
            self.event = v.trim().into();
        } else if let Some(v) = line.strip_prefix("data:") {
            if !self.data.is_empty() {
                self.data.push('\n');
            }
            self.data.push_str(v.trim());
        }
        Ok(None)
    }
    fn flush(&mut self, app: &tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
        let event = std::mem::take(&mut self.event);
        let data = std::mem::take(&mut self.data);
        if data.trim().is_empty() || data.trim() == "[DONE]" {
            return Ok(None);
        }
        let value: serde_json::Value = serde_json::from_str(data.trim())
            .map_err(|e| format!("Invalid API stream event: {}", e))?;
        match event.as_str() {
            "progress" => {
                let stage = value
                    .get("stage")
                    .and_then(|v| v.as_str())
                    .unwrap_or("processing");
                let progress = match (
                    value.get("step").and_then(|v| v.as_f64()),
                    value.get("steps").and_then(|v| v.as_f64()),
                ) {
                    (Some(step), Some(steps)) if steps > 0.0 => {
                        Some((step / steps * 100.0).clamp(0.0, 100.0))
                    }
                    _ => None,
                };
                emit_status_for_item(
                    app,
                    stage,
                    progress,
                    value.get("batch_id").and_then(|v| v.as_str()),
                    value.get("item_id").and_then(|v| v.as_str()),
                );
                Ok(None)
            }
            "result" => {
                self.result = Some(value.clone());
                Ok(Some(value))
            }
            "error" if value["status"] == 429 => Err(format!("Cloud alignment failed (429): {value}")),
            "error" => Err(format!("Cloud alignment failed: {value}")),
            _ => Ok(None),
        }
    }
    fn finish(mut self, app: &tauri::AppHandle) -> Result<serde_json::Value, String> {
        if let Some(value) = self.flush(app)? {
            return Ok(value);
        }
        self.result
            .ok_or_else(|| "API stream ended without a result event".into())
    }
}

async fn read_sse(response: Response, app: &tauri::AppHandle) -> Result<serde_json::Value, String> {
    let mut parser = ApiSse::default();
    let mut buffer = Vec::new();
    let mut result = None;
    let mut chunks = response.bytes_stream();
    'outer: while let Some(chunk) = chunks.next().await {
        buffer.extend_from_slice(&chunk.map_err(|e| format!("Cloud response stream: {e}"))?);
        while let Some(pos) = buffer.iter().position(|b| *b == b'\n') {
            let raw = buffer.drain(..=pos).collect::<Vec<_>>();
            let line = String::from_utf8_lossy(&raw[..raw.len() - 1]);
            if let Some(value) = parser.line(&line, app)? {
                result = Some(value);
                break 'outer;
            }
        }
    }
    if result.is_none() && !buffer.is_empty() {
        result = parser.line(&String::from_utf8_lossy(&buffer), app)?;
    }
    match result {
        Some(value) => Ok(value),
        None => parser.finish(app),
    }
}

/// Prépare le mix une fois, même si la connexion au service doit être rétablie.
fn prepared_alignment_audio(
    op: &super::operation::Operation,
    app: &tauri::AppHandle,
    plan: serde_json::Value,
    batch_id: Option<&str>,
    item_id: Option<&str>,
) -> Result<TempFileGuard, String> {
    emit_status_for_item(app, "preparing", None, batch_id, item_id);
    #[cfg(desktop)]
    let space = batch_id
        .map(|_| super::audio_merge::reserve_space(&plan, op))
        .transpose()?;
    let source = super::audio_merge::recitation_mix(plan, op, None)?;
    let path = unique_temp_path("qurancaption-seg", "ogg")?;
    let guard = TempFileGuard(path.clone());
    let args = [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        &source.0.to_string_lossy(),
        "-c:a",
        "libopus",
        "-b:a",
        "64k",
        "-vbr",
        "on",
        "-vn",
        &path.to_string_lossy(),
    ]
    .map(str::to_owned);
    op.convert(&args)?;
    drop(source);
    // Le fichier compressé reste seul sur disque pendant l’envoi.
    #[cfg(desktop)]
    drop(space);
    Ok(guard)
}

/// Rouvre le fichier compressé au début de chaque tentative.
fn alignment_part(
    op: &super::operation::Operation,
    app: &tauri::AppHandle,
    guard: std::sync::Arc<TempFileGuard>,
    batch_id: Option<&str>,
    item_id: Option<&str>,
) -> Result<Part, String> {
    op.check()?;
    let file = fs::File::open(&guard.0).map_err(|e| e.to_string())?;
    let length = file.metadata().map_err(|e| e.to_string())?.len();
    if length == 0 {
        return Err("Prepared audio is empty".into());
    }
    emit_status_for_item(app, "uploading", Some(0.0), batch_id, item_id);
    let app_for_upload = app.clone();
    let batch_id = batch_id.map(str::to_owned);
    let item_id = item_id.map(str::to_owned);
    let upload = op.clone();
    let body = stream::try_unfold(
        (tokio::fs::File::from_std(file), guard, 0u64, 0u64),
        move |(mut file, guard, offset, last)| {
            let app = app_for_upload.clone();
            let upload = upload.clone();
            let batch_id = batch_id.clone();
            let item_id = item_id.clone();
            async move {
                if upload.check().is_err() {
                    return Err(std::io::Error::from(std::io::ErrorKind::Interrupted));
                }
                let mut chunk = vec![0; 256 * 1024];
                let n = file.read(&mut chunk).await?;
                if n == 0 {
                    return Ok::<_, std::io::Error>(None);
                }
                chunk.truncate(n);
                let end = offset + n as u64;
                let p = end as f64 / length as f64 * 100.;
                let rounded = p.floor() as u64;
                if rounded > last {
                    emit_status_for_item(
                        &app,
                        "uploading",
                        Some(p),
                        batch_id.as_deref(),
                        item_id.as_deref(),
                    );
                }
                Ok(Some((chunk, (file, guard, end, rounded.max(last)))))
            }
        },
    );
    Part::stream_with_length(reqwest::Body::wrap_stream(body), length)
        .file_name("audio.ogg")
        .mime_str("audio/ogg")
        .map_err(|e| e.to_string())
}

/// Ne rejoue jamais un POST après envoi possible de l'audio. Seules les lectures peuvent
/// être répétées après un refus temporaire de la passerelle.
async fn send_cloud(
    build: impl Fn() -> Result<reqwest::RequestBuilder, String>,
) -> Result<Response, String> {
    let (client, request) = build()?.build_split();
    let request = request.map_err(|e| e.without_url().to_string())?;
    let read_only = request.method() == reqwest::Method::GET;
    let first = client.execute(request).await;
    let retry = match &first {
        Err(e) => e.is_connect() || (read_only && e.is_timeout()),
        Ok(r) => {
            read_only
                && matches!(r.status().as_u16(), 502..=504)
                && !r.headers().contains_key("retry-after")
        }
    };
    let response = if retry {
        drop(first);
        tokio::time::sleep(Duration::from_secs(1)).await;
        build()?.send().await
    } else {
        first
    };
    response.map_err(|e| format!("Cloud request failed: {}", e.without_url()))
}

/// Ajoute le token du compte Hugging Face configuré sans l'exposer au frontend.
async fn authenticated(
    request: reqwest::RequestBuilder,
) -> Result<reqwest::RequestBuilder, String> {
    let token = hugging_face_cloud_token().await?;
    Ok(
        match token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
        {
            Some(token) => request.bearer_auth(token),
            None => request,
        },
    )
}

/// Récupère les timestamps MFA en réutilisant une session cloud existante.
#[tauri::command]
pub async fn get_segmentation_mfa_timestamps_session(
    operation_id: Option<u32>,
    audio_id: String,
    segments: serde_json::Value,
    granularity: Option<String>,
) -> Result<serde_json::Value, String> {
    if audio_id.trim().is_empty() || !segments.is_array() {
        return Err("audio_id and a segments array are required.".into());
    }
    let op = super::operation::Operation::get(operation_id)?;
    op.until_cancelled(async {
    let request = client(Duration::from_secs(300))?.post(url(&format!("/sessions/{}/timestamps", audio_id)))
        .json(&serde_json::json!({"segments": segments, "granularity": granularity.unwrap_or_else(|| "words".into())}));
    let response = authenticated(request)
        .await?
        .send()
        .await
        .map_err(|e| format!("Session timestamps request failed: {}", e))?;
    json(response, "session timestamps").await
    }).await
}
/// Liste les récitations Preload disponibles (catalogue + chapitres) côté cloud.
#[tauri::command]
pub async fn preload_recitations() -> Result<serde_json::Value, String> {
    let http = client(Duration::from_secs(60))?;
    let response = send_cloud(|| Ok(http.get(url("/recitations")))).await?;
    json(response, "recitations catalog").await
}
/// Récupère les segments pré-alignés (+ timestamps mot à mot) d'une récitation/chapitre Preload.
#[tauri::command]
pub async fn preload_segments(
    recitation: String,
    chapter: i64,
    verse_from: i64,
    verse_to: i64,
    include_timestamps: Option<bool>,
) -> Result<serde_json::Value, String> {
    let http = client(Duration::from_secs(120))?;
    let path = format!("/recitations/{recitation}/chapters/{chapter}/segments");
    let response = send_cloud(|| {
        Ok(http.get(url(&path)).query(&[
            ("verse_from", verse_from.to_string()),
            ("verse_to", verse_to.to_string()),
            (
                "include_timestamps",
                include_timestamps.unwrap_or(true).to_string(),
            ),
        ]))
    })
    .await?;
    json(response, "preload segments").await
}
/// Liste les récitations audio-only (non publiées, audio seul) côté cloud.
#[tauri::command]
pub async fn preload_audio_recitations() -> Result<serde_json::Value, String> {
    let http = client(Duration::from_secs(60))?;
    let response = send_cloud(|| Ok(http.get(url("/audio-recitations")))).await?;
    json(response, "audio recitations catalog").await
}
/// Récupère l'URL audio directe d'un chapitre audio-only (sans segments).
#[tauri::command]
pub async fn preload_audio(recitation: String, chapter: i64) -> Result<serde_json::Value, String> {
    let http = client(Duration::from_secs(60))?;
    let path = format!("/recitations/{recitation}/chapters/{chapter}/audio");
    let response = send_cloud(|| Ok(http.get(url(&path)))).await?;
    json(response, "preload audio").await
}
/// Lance une segmentation Quran cloud via l'API Multi-Aligner.
#[tauri::command]
pub async fn segment_quran_audio(
    operation_id: Option<u32>,
    app_handle: tauri::AppHandle,
    plan: serde_json::Value,
    model_name: Option<String>,
    device: Option<String>,
    riwayah: Option<String>,
    pad_left_ms: Option<u32>,
    max_words: Option<u32>,
    require_stop_sign: Option<bool>,
    pad_right_ms: Option<u32>,
) -> Result<serde_json::Value, String> {
    let model_name = validate_model(model_name)?;
    let requested_device = validate_device(device)?;
    let selected_riwayah = validate_riwayah(riwayah)?;
    let pad_left_ms = pad_left_ms.unwrap_or(100).min(1000);
    let pad_right_ms = pad_right_ms.unwrap_or(200).min(1000);
    let op = super::operation::Operation::get(operation_id)?;
    let worker = op.clone();
    let handle = app_handle.clone();
    let audio = tauri::async_runtime::spawn_blocking(move || {
        prepared_alignment_audio(&worker, &handle, plan, None, None)
    })
    .await
    .map_err(|e| e.to_string())??;
    op.until_cancelled(async {
    let http = client(Duration::from_secs(60 * 60))?;
    let request = authenticated(http.post(url("/align/audio/stream"))).await?;
    let audio = std::sync::Arc::new(audio);
    let response = send_cloud(|| {
        let form = Form::new()
            .part("audio", alignment_part(&op, &app_handle, audio.clone(), None, None)?)
            .text("pad_left_ms", pad_left_ms.to_string())
            .text("pad_right_ms", pad_right_ms.to_string())
            .text("model_name", model_name.clone())
            .text("device", requested_device.clone())
            .text("riwayah", selected_riwayah.clone());
        Ok(request.try_clone().ok_or("alignment request")?.multipart(form))
    }).await?;
    drop(audio);
    if !response.status().is_success() {
        return Err(error_text(response, "alignment request").await);
    }
    let mut result = read_sse(response, &app_handle).await?;
    if let Some(limit) = max_words.filter(|n| *n > 0) {
        let id = result["audio_id"].as_str().ok_or("Missing session")?;
        let request = http.post(url(&format!("/sessions/{id}/split")))
            .json(&serde_json::json!({"max_verses":1,"max_words":limit,"require_stop_sign":require_stop_sign.unwrap_or(false)}));
        let split = authenticated(request)
            .await?
            .send()
            .await
            .map_err(|e| e.to_string())?;
        result["segments"] = json(split, "split").await?["segments"].take();
    }
    Ok(result)
    }).await
}

/// Register settings shared by every chapter in one cloud alignment batch.
#[tauri::command]
pub async fn create_quran_alignment_batch(
    model_name: Option<String>,
    device: Option<String>,
    riwayah: Option<String>,
    pad_left_ms: Option<u32>,
    pad_right_ms: Option<u32>,
    include_word_timestamps: Option<bool>,
) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "model_name": validate_model(model_name)?,
        "device": validate_device(device)?,
        "riwayah": validate_riwayah(riwayah.clone())?,
        "pad_left_ms": pad_left_ms.unwrap_or(100).min(1000),
        "pad_right_ms": pad_right_ms.unwrap_or(200).min(1000),
        "include_word_timestamps": include_word_timestamps.unwrap_or(true),
        "include_review_checks": riwayah.as_deref().unwrap_or("hafs") == "hafs",
        "include_basmala_voice": matches!(riwayah.as_deref(), None | Some("hafs" | "shuba")),
        "include_merge_groups": true,
    });
    let http = client(Duration::from_secs(60))?;
    let request = http.post(url("/batches")).json(&body);
    let response = authenticated(request)
        .await?
        .send()
        .await
        .map_err(|e| format!("Batch creation failed: {}", e))?;
    json(response, "batch creation").await
}

/// Process one chapter using a previously registered native cloud batch.
#[tauri::command]
pub async fn segment_quran_audio_batch(
    operation_id: Option<u32>,
    app_handle: tauri::AppHandle,
    plan: serde_json::Value,
    batch_id: String,
    item_id: String,
) -> Result<serde_json::Value, String> {
    if batch_id.len() != 32
        || !batch_id
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    {
        return Err("Invalid batch_id".into());
    }
    if item_id.is_empty()
        || item_id.len() > 80
        || !item_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err("Invalid batch item_id".into());
    }
    let op = super::operation::Operation::get(operation_id)?;
    let worker = op.clone();
    let batch_id_copy = batch_id.clone();
    let item_id_copy = item_id.clone();
    let handle = app_handle.clone();
    let audio = tauri::async_runtime::spawn_blocking(move || {
        prepared_alignment_audio(
            &worker,
            &handle,
            plan,
            Some(&batch_id_copy),
            Some(&item_id_copy),
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    op.until_cancelled(async {
        let http = client(Duration::from_secs(60 * 60))?;
        let path = format!("/batches/{batch_id}/items/{item_id}/audio/stream");
        let request = authenticated(http.post(url(&path))).await?;
        let audio = std::sync::Arc::new(audio);
        let response = send_cloud(|| {
            let part = alignment_part(
                &op,
                &app_handle,
                audio.clone(),
                Some(&batch_id),
                Some(&item_id),
            )?;
            Ok(request
                .try_clone()
                .ok_or("batch item request")?
                .multipart(Form::new().part("audio", part)))
        })
        .await?;
        drop(audio);
        if !response.status().is_success() {
            return Err(error_text(response, "batch item request").await);
        }
        read_sse(response, &app_handle).await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::validate_riwayah;

    /// Une erreur de passerelle autorise une deuxième lecture mais pas un deuxième traitement.
    #[tokio::test]
    async fn retry_cloud_read_only() {
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        for (method, count) in [(reqwest::Method::GET, 2), (reqwest::Method::POST, 1)] {
            let responses = vec![("502 Bad Gateway", vec![]), ("200 OK", vec![])];
            let (url, requests) =
                crate::segmentation::resources::tests::server(responses[..count].to_vec()).await;
            let response = super::send_cloud(|| Ok(client.request(method.clone(), &url)))
                .await
                .unwrap();
            assert_eq!(response.status().is_success(), count == 2);
            assert_eq!(requests.await.unwrap().len(), count);
        }
    }

    #[test]
    fn validates_riwayat() {
        for value in ["hafs", "warsh", "qalun", "shuba"] {
            assert_eq!(validate_riwayah(Some(value.into())).unwrap(), value);
        }
        assert!(validate_riwayah(Some("bad".into())).is_err());
    }
}
