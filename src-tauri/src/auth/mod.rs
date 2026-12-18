#[cfg(desktop)]
#[path = "desktop.rs"]
pub mod storage;
#[cfg(target_os = "android")]
#[path = "android.rs"]
pub mod storage;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HuggingFaceAccountStatus {
    configured: bool,
    valid: bool,
    username: Option<String>,
}

/// Vérifie le token auprès de Hugging Face sans le persister.
async fn validate_hugging_face_token(token: &str) -> Result<HuggingFaceAccountStatus, String> {
    let response = reqwest::Client::new()
        .get("https://huggingface.co/api/whoami-v2")
        .timeout(std::time::Duration::from_secs(10))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|error| format!("Unable to contact Hugging Face: {error}"))?;

    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Ok(HuggingFaceAccountStatus {
            configured: true,
            valid: false,
            username: None,
        });
    }
    if !response.status().is_success() {
        return Err(format!(
            "Hugging Face token validation failed ({})",
            response.status()
        ));
    }

    let body: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("Invalid Hugging Face account response: {error}"))?;
    Ok(HuggingFaceAccountStatus {
        configured: true,
        valid: true,
        username: body
            .get("name")
            .and_then(serde_json::Value::as_str)
            .map(str::to_string),
    })
}

/// Valide et stocke le token Hugging Face cloud dans le coffre-fort du système.
#[tauri::command]
pub async fn hugging_face_account_connect(
    token: String,
) -> Result<HuggingFaceAccountStatus, String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("Enter a Hugging Face token.".to_string());
    }
    let status = validate_hugging_face_token(token).await?;
    if !status.valid {
        return Err("This Hugging Face token is invalid or has been revoked.".to_string());
    }
    storage::set_hugging_face_token(token)?;
    Ok(status)
}

/// Renvoie l'état du compte Hugging Face cloud configuré.
#[tauri::command]
pub async fn hugging_face_account_status(operation_id:Option<u32>) -> Result<HuggingFaceAccountStatus, String> {
    let Some(token) = storage::get_hugging_face_token()? else {
        return Ok(HuggingFaceAccountStatus {
            configured: false,
            valid: false,
            username: None,
        });
    };
    crate::segmentation::operation::Operation::get(operation_id)?.until_cancelled(validate_hugging_face_token(&token)).await
}

/// Lit le token cloud et ignore les tokens refusés par Hugging Face.
pub(crate) async fn hugging_face_cloud_token() -> Result<Option<String>, String> {
    let Some(token) = storage::get_hugging_face_token()?.filter(|token| !token.trim().is_empty()) else {
        return Ok(None);
    };
    if matches!(validate_hugging_face_token(token.trim()).await, Ok(status) if !status.valid) {
        return Ok(None);
    }
    // Une erreur réseau de validation ne doit pas supprimer une authentification valide.
    Ok(Some(token))
}
