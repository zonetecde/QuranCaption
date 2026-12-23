use std::fs;
use std::time::{Duration, Instant};

use reqwest::header::{ACCEPT, ACCEPT_ENCODING, CONTENT_RANGE, RANGE, USER_AGENT};
use tokio::io::AsyncWriteExt;

use crate::utils::path;
use tauri::Emitter;

/// Vérifie que le serveur renvoie exactement la fin demandée avant de la concaténer au fichier.
pub(crate) fn partial_total(response: &reqwest::Response, offset: u64) -> Option<u64> {
    let range = response.headers().get(CONTENT_RANGE)?.to_str().ok()?;
    let (interval, total) = range.strip_prefix("bytes ")?.split_once('/')?;
    let (start, end) = interval.split_once('-')?;
    let total = total.parse::<u64>().ok()?;
    (start.parse::<u64>().ok()? == offset
        && offset < total
        && end.parse::<u64>().ok()?.checked_add(1)? == total
        && response
            .content_length()
            .map_or(true, |n| n == total - offset))
    .then_some(total)
}

/// Télécharge un fichier HTTP puis l'écrit de manière asynchrone sur disque.
#[tauri::command]
pub async fn download_file(
    url: String,
    path: String,
    app_handle: tauri::AppHandle,
    download_id: Option<String>,
) -> Result<u64, String> {
    let path_buf = path::normalize_output_path(&path);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }

    let mut temp_os = path_buf.as_os_str().to_os_string();
    temp_os.push(".part");
    let temp_path = std::path::PathBuf::from(temp_os);
    let _ = tokio::fs::remove_file(&temp_path).await;

    // Pas de timeout total : les longues sourates (>100 Mo) peuvent dépasser
    // n'importe quelle limite fixe sur une connexion lente. On borne uniquement
    // le temps d'inactivité entre deux lectures pour couper une connexion morte
    // sans jamais tuer un téléchargement qui progresse encore.
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    // 5 essais : laisse la place à un fallback « reprise Range échouée →
    // repart d'un GET complet » sans épuiser les tentatives.
    let max_retries = 5usize;
    let mut downloaded = 0u64;
    let mut last_error = String::new();

    // Progression : émise seulement si le caller fournit un `download_id`.
    // `total` reste None quand l'hôte ne renvoie pas de Content-Length (ex. le
    // proxy audio du space, transcodé à la volée) → l'UI affiche alors les Mo
    // téléchargés sans pourcentage.
    let mut total: Option<u64> = None;
    let emit_progress = |downloaded: u64, total: Option<u64>| {
        if let Some(id) = download_id.as_deref() {
            let _ = app_handle.emit(
                "download-progress",
                serde_json::json!({
                    "downloadId": id,
                    "downloaded": downloaded,
                    "total": total,
                }),
            );
        }
    };

    for attempt in 1..=max_retries {
        let mut request = client
            .get(&url)
            .header(USER_AGENT, "QuranCaption/3")
            .header(ACCEPT, "*/*")
            .header(ACCEPT_ENCODING, "identity");

        if downloaded > 0 {
            request = request.header(RANGE, format!("bytes={}-", downloaded));
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(e) => {
                last_error = format!(
                    "Request failed (attempt {}/{}): {}",
                    attempt, max_retries, e
                );
                continue;
            }
        };

        if !response.status().is_success() {
            last_error = format!(
                "HTTP error (attempt {}/{}): {}",
                attempt,
                max_retries,
                response.status()
            );
            // Certains hôtes (miroirs MP3Quran) rejettent une requête Range
            // ouverte (`bytes=N-`) avec 400/416. Dans ce cas on abandonne la
            // reprise partielle et on repart d'un GET complet à l'essai suivant.
            if downloaded > 0 && matches!(response.status().as_u16(), 400 | 416) {
                downloaded = 0;
                total = None;
                let _ = tokio::fs::remove_file(&temp_path).await;
            }
            continue;
        }

        if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            let length = partial_total(&response, downloaded);
            if length.is_none() || (total.is_some() && total != length) {
                last_error = "Invalid Content-Range".into();
                downloaded = 0;
                total = None;
                continue;
            }
            total = length;
        } else {
            // Le serveur peut ignorer Range et renvoyer une nouvelle représentation complète.
            downloaded = 0;
            total = response.content_length();
        }
        emit_progress(downloaded, total);

        let mut file = if downloaded == 0 {
            tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&temp_path)
                .await
                .map_err(|e| format!("Failed to open temp file: {}", e))?
        } else {
            tokio::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&temp_path)
                .await
                .map_err(|e| format!("Failed to open temp file: {}", e))?
        };

        let mut response = response;
        let mut request_completed = false;
        let mut last_emit = Instant::now();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    file.write_all(&chunk)
                        .await
                        .map_err(|e| format!("Failed to write file: {}", e))?;
                    downloaded += chunk.len() as u64;
                    // Throttle : au plus ~5 events/s pour ne pas noyer le front.
                    if last_emit.elapsed() >= Duration::from_millis(200) {
                        emit_progress(downloaded, total);
                        last_emit = Instant::now();
                    }
                }
                Ok(None) => {
                    if total.is_some_and(|expected| downloaded != expected) {
                        last_error = "Incomplete download".into();
                        break;
                    }
                    file.flush()
                        .await
                        .map_err(|e| format!("Failed to flush file: {}", e))?;
                    emit_progress(downloaded, total.or(Some(downloaded)));
                    request_completed = true;
                    break;
                }
                Err(e) => {
                    last_error = format!(
                        "Failed to read response (attempt {}/{}): {}",
                        attempt, max_retries, e
                    );
                    break;
                }
            }
        }

        if request_completed {
            tokio::fs::rename(&temp_path, &path_buf)
                .await
                .map_err(|e| format!("Failed to finalize file: {}", e))?;
            return Ok(downloaded);
        }
    }

    let _ = tokio::fs::remove_file(&temp_path).await;
    if last_error.is_empty() {
        Err("Download failed after retries".to_string())
    } else {
        Err(last_error)
    }
}

/// Effectue une requête HTTP GET et renvoie le code de statut.
#[tauri::command]
pub async fn send_http_get(url: String) -> Result<u16, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "QuranCaption/3")
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {}", e))?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(format!("HTTP error: {}", status));
    }
    Ok(status)
}

/// Effectue une requête HTTP GET et renvoie le corps de la réponse.
#[tauri::command]
pub async fn send_http_text(url: String) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "QuranCaption/3")
        .header(ACCEPT, "application/json,text/plain,*/*")
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {}", e))?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(format!("HTTP error: {}", status));
    }

    response
        .text()
        .await
        .map_err(|e| format!("Failed to read HTTP response body: {}", e))
}
