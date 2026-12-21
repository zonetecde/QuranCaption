use tauri::Manager;

#[cfg(target_os = "android")]
use tauri_plugin_android_media::AndroidMediaExt;

/// Transmet les octets de l'aperçu à la WebView sans fichier ni accès à l'écran système.
///
/// @param app_handle Handle de l'application.
/// @returns Données binaires de l'image ou erreur native.
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn capture_android_preview(
    app_handle: tauri::AppHandle,
) -> Result<tauri::ipc::Response, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    tokio::task::spawn_blocking(move || {
        let image = app_handle
            .android_media()
            .capture_preview()
            .map_err(|error| error.to_string())?;
        STANDARD
            .decode(image)
            .map(tauri::ipc::Response::new)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Résout un dossier Tauri sans conserver le verrou des plugins pendant l'appel Android.
///
/// @param app_handle Handle de l'application.
/// @param directory Répertoire système à résoudre.
/// @param path Chemin relatif optionnel dans ce répertoire.
/// @returns Chemin absolu résolu ou erreur native.
#[tauri::command]
pub async fn resolve_android_directory(
    app_handle: tauri::AppHandle,
    directory: tauri::path::BaseDirectory,
    path: Option<std::path::PathBuf>,
) -> Result<std::path::PathBuf, String> {
    tokio::task::spawn_blocking(move || {
        app_handle
            .path()
            .resolve(path.unwrap_or_default(), directory)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Enregistre un fichier texte dans le dossier public Download du téléphone.
///
/// @param app_handle Handle de l'application.
/// @param file_name Nom du fichier à créer.
/// @param content Contenu UTF-8 à enregistrer.
/// @returns URI Android ou chemin du fichier enregistré.
#[tauri::command]
pub async fn save_android_download_file(
    app_handle: tauri::AppHandle,
    file_name: String,
    content: String,
    folder: Option<String>,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        return tokio::task::spawn_blocking(move || {
            app_handle
                .android_media()
                .save_text_file_to_downloads(file_name, content,folder)
                .map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| format!("Android download task failed: {}", error))?;
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = folder;
        let safe_file_name = std::path::Path::new(&file_name)
            .file_name()
            .ok_or_else(|| "Invalid download file name".to_string())?;
        let destination = dirs::download_dir()
            .ok_or_else(|| "Unable to determine download directory".to_string())?
            .join(safe_file_name);
        std::fs::write(&destination, content)
            .map_err(|error| format!("Unable to write download file: {}", error))?;
        Ok(destination.to_string_lossy().to_string())
    }
}

/// Publie un rendu privé dans le dossier public Download Android.
///
/// @param app_handle Handle de l'application.
/// @param source_path Chemin réel du rendu FFmpeg.
/// @param destination_uri Nom proposé pour le fichier publié.
/// @returns URI ou chemin effectivement publié.
#[tauri::command]
pub async fn publish_android_export(
    app_handle: tauri::AppHandle,
    source_path: String,
    destination_uri: String,
    folder: Option<String>,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        return tokio::task::spawn_blocking(move || {
            app_handle
                .android_media()
                .publish_file(source_path, destination_uri, folder)
                .map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| format!("Android publication task failed: {}", error))?;
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = folder;
        let destination_path = destination_uri
            .strip_prefix("file://")
            .unwrap_or(&destination_uri);
        std::fs::copy(&source_path, destination_path)
            .map_err(|error| format!("Unable to publish export: {}", error))?;
        Ok(destination_path.to_string())
    }
}

/// Ouvre une URI de média publiée avec une application Android compatible.
///
/// @param app_handle Handle de l'application.
/// @param uri URI du média.
/// @param mime_type Type MIME transmis à ACTION_VIEW.
/// @returns `true` lorsqu'une application a été ouverte.
#[tauri::command]
pub async fn open_android_export(
    app_handle: tauri::AppHandle,
    uri: String,
    mime_type: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .open_uri(uri, mime_type)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, uri, mime_type);
        Ok(false)
    }
}

/// Partage un fichier exporté avec une application Android compatible.
///
/// @param app_handle Handle de l'application.
/// @param uri URI ou chemin local du fichier.
/// @param mime_type Type MIME transmis à ACTION_SEND.
/// @returns `true` lorsque la feuille de partage a été ouverte.
#[tauri::command]
pub async fn share_android_export(
    app_handle: tauri::AppHandle,
    uri: String,
    mime_type: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .share_uri(uri, mime_type)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, uri, mime_type);
        Ok(false)
    }
}

/// Copie un média SAF vers un chemin privé persistant utilisable par FFmpeg.
///
/// @param app_handle Handle de l'application.
/// @param uri URI renvoyée par le fournisseur de documents Android.
/// @param project_id Identifiant du projet propriétaire.
/// @returns Chemin absolu du fichier importé.
#[tauri::command]
pub async fn import_android_media(
    app_handle: tauri::AppHandle,
    uri: String,
    project_id: i64,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let root = crate::storage::v4_dir(&app_handle).map_err(|error| error.to_string())?;
        // Les documents temporaires n'appartiennent à aucun montage.
        let folder = if project_id == 0 {
            root.join("media")
        } else {
            root.join("assets")
        };
        let destination_dir = folder
            .join(project_id.to_string())
            .to_string_lossy()
            .to_string();
        return tokio::task::spawn_blocking(move || {
            app_handle
                .android_media()
                .import_uri(uri, destination_dir)
                .map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| format!("Android import task failed: {}", error))?;
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, project_id);
        Ok(uri)
    }
}

/// Ouvre le sélecteur Android de dossiers pour la pool d'arrière-plans.
///
/// @param app_handle Handle de l'application.
/// @returns Chemin privé contenant les médias du dossier sélectionné.
#[tauri::command]
pub async fn pick_android_background_folder(
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        return tokio::task::spawn_blocking(move || {
            app_handle
                .android_media()
                .pick_background_folder()
                .map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| format!("Android background folder task failed: {}", error))?;
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = app_handle;
        Err("Background folder picker is only available on Android".to_string())
    }
}

/// Choisit une destination persistante pour les exports Android.
/// @param app_handle Fenêtre de sélection. @returns URI du dossier ou chaîne vide.
#[tauri::command]
pub async fn pick_android_export_folder(app_handle: tauri::AppHandle) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        app_handle.android_media().pick_export_folder().map_err(|error| error.to_string())
    }).await.map_err(|error| error.to_string())?
}

/// Maintient l'écran Android allumé pendant le rendu visible.
///
/// @param app_handle Handle de l'application.
/// @param enabled État souhaité du drapeau Android.
/// @returns État effectivement appliqué.
#[tauri::command]
pub async fn set_android_export_keep_screen_on(
    app_handle: tauri::AppHandle,
    enabled: bool,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .set_keep_screen_on(enabled)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = app_handle;
        Ok(enabled)
    }
}

/// Force le paysage Android pour la prévisualisation plein écran ou restaure le portrait.
///
/// @param allowed `true` pour forcer le paysage, `false` pour forcer le portrait.
/// @returns Erreur native éventuelle.
#[tauri::command]
pub fn set_android_landscape_allowed(allowed: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        return crate::android::media::set_landscape_allowed(allowed);
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = allowed;
        Ok(())
    }
}

/// Démarre le service Android au premier plan et sa notification de progression.
///
/// @param app_handle Handle de l'application.
/// @param export_id Identifiant de l'export actif.
/// @param file_name Nom affiché dans la notification.
/// @param state État initial brut.
/// @param state_labels Table JSON des états localisés.
/// @param capturing_hint Consigne affichée pendant les captures WebView.
/// @param background_hint Consigne affichée pendant le rendu natif.
/// @param completion_hint Message affiché après publication.
/// @param cancel_label Libellé de l'action d'annulation.
/// @param cancelling_label Libellé affiché après annulation.
/// @param channel_name Nom localisé du canal Android.
/// @returns `true` lorsque le service a été demandé.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn start_android_export_foreground_service(
    app_handle: tauri::AppHandle,
    export_id: String,
    file_name: String,
    state: String,
    state_labels: String,
    capturing_hint: String,
    background_hint: String,
    completion_hint: String,
    cancel_label: String,
    cancelling_label: String,
    channel_name: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .start_export_service(
                export_id,
                file_name,
                state,
                state_labels,
                capturing_hint,
                background_hint,
                completion_hint,
                cancel_label,
                cancelling_label,
                channel_name,
            )
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (
            app_handle,
            export_id,
            file_name,
            state,
            state_labels,
            capturing_hint,
            background_hint,
            completion_hint,
            cancel_label,
            cancelling_label,
            channel_name,
        );
        Ok(true)
    }
}

/// Met à jour la notification et renvoie une éventuelle annulation Android.
///
/// @param app_handle Handle de l'application.
/// @param export_id Identifiant de l'export actif.
/// @param progress Pourcentage de la phase courante.
/// @param state État brut utilisé pour la traduction native.
/// @returns `true` lorsqu'une annulation a été demandée depuis la notification.
#[tauri::command]
pub async fn update_android_export_foreground_service(
    app_handle: tauri::AppHandle,
    export_id: String,
    progress: i32,
    state: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .update_export_service(export_id, progress.clamp(0, 100), state)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, export_id, progress, state);
        Ok(false)
    }
}

/// Autorise la mise en arrière-plan après la dernière capture WebView.
///
/// @param app_handle Handle de l'application.
/// @param export_id Identifiant de l'export actif.
/// @returns `true` lorsque le service a reçu la bascule.
#[tauri::command]
pub async fn mark_android_export_background_ready(
    app_handle: tauri::AppHandle,
    export_id: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .mark_export_background_ready(export_id)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, export_id);
        Ok(true)
    }
}

/// Arrête le service Android lorsque l'export a terminé son nettoyage.
///
/// @param app_handle Handle de l'application.
/// @param export_id Identifiant de l'export terminé.
/// @returns `true` lorsque l'arrêt a été demandé.
#[tauri::command]
pub async fn stop_android_export_foreground_service(
    app_handle: tauri::AppHandle,
    export_id: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .stop_export_service(export_id)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, export_id);
        Ok(true)
    }
}

/// Lit le marqueur d'annulation posé depuis la notification.
///
/// @param app_handle Handle de l'application.
/// @param export_id Identifiant de l'export actif.
/// @returns `true` si l'utilisateur a utilisé l'action Android.
#[tauri::command]
pub async fn is_android_export_notification_cancelled(
    app_handle: tauri::AppHandle,
    export_id: String,
) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        return app_handle
            .android_media()
            .is_export_cancellation_requested(export_id)
            .map_err(|error| error.to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = (app_handle, export_id);
        Ok(false)
    }
}

/// Lit le nom effectivement attribué au document exporté.
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_export_name(app_handle: tauri::AppHandle, uri: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        app_handle.android_media().export_display_name(uri).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}
