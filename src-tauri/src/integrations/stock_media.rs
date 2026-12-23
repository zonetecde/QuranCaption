pub mod pinterest;

use serde::{Deserialize, Serialize};
use tauri::Listener;

#[derive(Debug, Serialize, Deserialize)]
pub struct StockMediaItem {
    pub id: String,
    pub source: String,
    #[serde(rename = "type")]
    pub media_type: String,
    #[serde(rename = "previewUrl")]
    pub preview_url: String,
    #[serde(rename = "thumbnailUrl")]
    pub thumbnail_url: String,
    #[serde(rename = "downloadUrl")]
    pub download_url: String,
    #[serde(rename = "previewVideoUrl")]
    pub preview_video_url: String,
    pub width: u32,
    pub height: u32,
    pub duration: Option<f64>,
    #[serde(rename = "authorName")]
    pub author_name: String,
    #[serde(rename = "authorUrl")]
    pub author_url: String,
    #[serde(rename = "pageUrl")]
    pub page_url: String,
}

#[derive(Debug, Serialize)]
pub struct StockMediaResponse {
    pub results: Vec<StockMediaItem>,
    pub page: u32,
    #[serde(rename = "hasMore")]
    pub has_more: bool,
    #[serde(rename = "totalResults")]
    pub total_results: u32,
    #[serde(rename = "pinterestBookmarks", skip_serializing_if = "Option::is_none")]
    pub pinterest_bookmarks: Option<[Option<String>; 2]>,
}

/// Encode une chaine pour une URL de requete.
fn urlencoding(s: &str) -> String {
    let mut result = String::new();
    for byte in s.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                result.push(byte as char);
            }
            b' ' => result.push('+'),
            _ => {
                result.push('%');
                result.push_str(&format!("{:02X}", byte));
            }
        }
    }
    result
}

/// Recherche Pinterest locale. Les autres fournisseurs passent par l'API Quran Caption.
/// @param app Application qui reçoit l’annulation.
/// @param request_id Identifiant de cette page.
/// @param query Termes recherchés.
/// @param media_type Type de média demandé.
/// @param page Numéro de page.
/// @param per_page Nombre de médias demandés.
/// @param pinterest_bookmarks Curseurs photo et vidéo.
/// @returns Page de résultats Pinterest.
#[tauri::command]
pub async fn search_stock_media(
    app: tauri::AppHandle,
    request_id: u64,
    query: String,
    media_type: String,
    page: u32,
    per_page: u32,
    pinterest_bookmarks: Option<[Option<String>; 2]>,
) -> Result<StockMediaResponse, String> {
    let (search, cancel) = futures_util::future::abortable(pinterest::search(
        query.trim(),
        &media_type,
        page,
        per_page.min(80),
        pinterest_bookmarks,
    ));
    let listener = app.once(format!("cancel-stock-{request_id}"), move |_| {
        cancel.abort()
    });
    let result = search.await;
    app.unlisten(listener);
    result.map_err(|_| "Cancelled".to_owned())?
}
