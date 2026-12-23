use tauri::AppHandle;

use tauri_plugin_android_media::AndroidMediaExt;

const SESSION_KEY: &str = "quran_auth_session";
const PENDING_VERIFIER_KEY: &str = "quran_auth_pending_verifier";
const HF_CLOUD_TOKEN_KEY: &str = "hugging_face_cloud_token";

/// Refuse toute clé qui n'appartient pas au flux OAuth Quran.com.
fn normalize_key(key: &str) -> Result<String, String> {
    match key {
        SESSION_KEY | PENDING_VERIFIER_KEY | "quran_auth_pending_window" | HF_CLOUD_TOKEN_KEY => {
            Ok(key.to_string())
        }
        _ => Err("Unsupported secure storage key".to_string()),
    }
}

/// Stocke une valeur OAuth dans le coffre-fort Android natif.
#[tauri::command]
pub fn quran_auth_secure_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    let key = normalize_key(&key)?;

    app.android_media()
        .secure_set(key, value)
        .map_err(|error| error.to_string())
}

/// Lit une valeur OAuth depuis le coffre-fort Android natif.
#[tauri::command]
pub fn quran_auth_secure_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let key = normalize_key(&key)?;

    app.android_media()
        .secure_get(key)
        .map_err(|error| error.to_string())
}

/// Supprime une valeur OAuth du coffre-fort Android natif.
#[tauri::command]
pub fn quran_auth_secure_delete(app: AppHandle, key: String) -> Result<(), String> {
    let key = normalize_key(&key)?;

    app.android_media()
        .secure_delete(key)
        .map_err(|error| error.to_string())
}

/// Retrouve le coffre-fort initialisé par le plugin Android.
fn app() -> Result<AppHandle, String> {
    crate::android::media::ANDROID_APP_HANDLE
        .get()
        .cloned()
        .ok_or_else(|| "Android".into())
}

/// Lit le jeton de segmentation depuis le coffre-fort Android.
pub(super) fn get_hugging_face_token() -> Result<Option<String>, String> {
    quran_auth_secure_get(app()?, HF_CLOUD_TOKEN_KEY.into())
}

/// Enregistre le jeton validé dans le coffre-fort Android.
pub(super) fn set_hugging_face_token(token: &str) -> Result<(), String> {
    quran_auth_secure_set(app()?, HF_CLOUD_TOKEN_KEY.into(), token.into())
}

/// Supprime le jeton de segmentation du coffre-fort Android.
#[tauri::command]
pub fn hugging_face_account_disconnect() -> Result<(), String> {
    quran_auth_secure_delete(app()?, HF_CLOUD_TOKEN_KEY.into())
}

/// Laisse Android transférer les sessions sans les renvoyer à la WebView.
pub(super) fn migrate_accounts() -> bool {
    app().is_ok_and(|app| app.android_media().migrate_accounts().unwrap_or(false))
}
