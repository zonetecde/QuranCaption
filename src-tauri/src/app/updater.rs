use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTarget {
    platform: &'static str,
    arch: &'static str,
    android_version_code: Option<i64>,
}

/// Retourne la cible native et le code de l'application Android installée.
#[tauri::command]
pub fn update_target() -> UpdateTarget {
    UpdateTarget {
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        #[cfg(target_os = "android")]
        android_version_code: android_version_code("nativeInstalledVersionCode").ok(),
        #[cfg(not(target_os = "android"))]
        android_version_code: None,
    }
}

/// Lit le code proposé par Google Play, ou l'absence de mise à jour pour cet appareil.
#[tauri::command]
pub async fn play_update_code() -> Result<Option<i64>, String> {
    #[cfg(target_os = "android")]
    {
        let code = tokio::task::spawn_blocking(|| android_version_code("nativePlayUpdateCode"))
            .await
            .map_err(|error| error.to_string())??;
        if code < 0 {
            return Err("Play update availability unknown".into());
        }
        Ok((code > 0).then_some(code))
    }
    #[cfg(not(target_os = "android"))]
    Ok(None)
}

/// Appelle la méthode Kotlin qui lit un code de version, depuis un thread JNI attaché.
///
/// @param method Nom de la méthode Java.
/// @returns Code de version ou erreur JNI.
#[cfg(target_os = "android")]
fn android_version_code(method: &str) -> Result<i64, String> {
    use jni::JavaVM;
    let context = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|e| e.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
    crate::android::media::call_activity(&mut env, method, "()J", &[])?
        .j()
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: u32,
    current_version: String,
    version: String,
}

/// Vérifie le manifeste statique du tag QC approuvé pour la cible d'installation.
#[cfg(desktop)]
#[tauri::command]
pub async fn check_qc_update(
    webview: tauri::Webview<tauri::Wry>,
    tag: String,
) -> Result<Option<UpdateMetadata>, String> {
    use tauri::Manager;
    use tauri_plugin_updater::UpdaterExt;

    let version = tag
        .strip_prefix("QC-")
        .ok_or("Invalid desktop release tag")?;
    if version.split('.').count() != 3
        || !version.split('.').all(|part| {
            part.parse::<u32>()
                .is_ok_and(|number| number.to_string() == part)
        })
    {
        return Err("Invalid desktop release version".into());
    }
    let target = tauri_plugin_updater::target().ok_or("Unsupported desktop update target")?;
    let path = format!("/zonetecde/QuranCaption/releases/download/{tag}/");
    let endpoint = format!("https://github.com{path}latest.json")
        .parse()
        .map_err(|error| format!("Invalid updater endpoint: {error}"))?;
    let updater = webview
        .updater_builder()
        .timeout(std::time::Duration::from_secs(30))
        .endpoints(vec![endpoint])
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())?;
    // Ne jamais transmettre les URL de redirection signées dans le diagnostic.
    let Some(update) = updater.check().await.map_err(|error| {
        use tauri_plugin_updater::Error;
        match error {
            Error::Reqwest(e) if e.is_timeout() => "Manifest timeout (30s)",
            Error::Reqwest(e) if e.is_connect() => "Manifest connection failed",
            Error::Reqwest(e) if e.is_decode() => "Invalid manifest JSON",
            Error::Serialization(_) => "Invalid manifest JSON",
            Error::TargetNotFound(_) | Error::TargetsNotFound(_) => "Missing manifest target",
            Error::ReleaseNotFound => "Manifest unavailable",
            _ => "Manifest check failed",
        }
    })?
    else {
        return Ok(None);
    };
    let url = &update.download_url;
    let valid_asset = url
        .path()
        .strip_prefix(&path)
        .is_some_and(|asset| !asset.is_empty() && asset != "latest.json" && !asset.contains('/'));
    // Tauri sélectionne d'abord la clé OS-architecture-installateur du paquet local.
    let target_matches = update.raw_json["platforms"]
        .as_object()
        .is_some_and(|platforms| {
            platforms.iter().any(|(key, artifact)| {
                (key == &target
                    || key
                        .strip_prefix(&target)
                        .is_some_and(|suffix| suffix.starts_with('-')))
                    && artifact["url"].as_str() == Some(url.as_str())
                    && artifact["signature"].as_str() == Some(update.signature.as_str())
            })
        });
    if update.version != version
        || !target_matches
        || url.scheme() != "https"
        || url.host_str() != Some("github.com")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !valid_asset
    {
        return Err("Unexpected desktop update manifest".into());
    }

    Ok(Some(UpdateMetadata {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        rid: webview.resources_table().add(update),
    }))
}

/// Ignore la vérification des mises à jour desktop sur mobile.
#[cfg(mobile)]
#[tauri::command]
pub async fn check_qc_update(tag: String) -> Result<Option<UpdateMetadata>, String> {
    drop(tag);
    Ok(None)
}
