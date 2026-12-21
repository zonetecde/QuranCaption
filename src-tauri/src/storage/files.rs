use crate::utils::path;
use std::fs;
use std::io::{BufReader, BufWriter, Read, Write};
use tauri::Emitter;

/// Calcule un pourcentage de copie borné entre 0 et 100.
///
/// @param copied Nombre d'octets déjà copiés.
/// @param total Taille totale du fichier.
/// @returns Pourcentage de progression.
fn copy_progress_percent(copied: u64, total: u64) -> u8 {
    if total == 0 {
        return 100;
    }
    ((copied.saturating_mul(100) / total).min(100)) as u8
}

/// Recherche dans le dossier téléchargements un fichier créé après `start_time`.
#[tauri::command]
pub fn get_new_file_path(start_time: u64, asset_name: &str) -> Result<String, String> {
    let download_path = dirs::download_dir()
        .ok_or_else(|| "Unable to determine download directory".to_string())?
        .to_string_lossy()
        .to_string();

    let entries = fs::read_dir(&download_path)
        .map_err(|e| format!("Unable to read download directory: {}", e))?;
    for entry in entries.flatten() {
        if let Ok(metadata) = entry.metadata() {
            if let Ok(created) = metadata.created() {
                let created_time = created
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|_| "Time went backwards")?
                    .as_millis() as u64;
                if created_time > start_time {
                    let file_path = entry.path();
                    let file_path_str = file_path.to_string_lossy().to_string();
                    let _asset_name_trimmed = asset_name.trim();
                    return Ok(file_path_str);
                }
            }
        }
    }
    Err("Downloaded file not found".to_string())
}

/// Écrit un fichier binaire en créant son dossier parent si nécessaire.
#[tauri::command]
pub fn save_binary_file(path: String, content: Vec<u8>) -> Result<(), String> {
    let path_buf = path::normalize_output_path(&path);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::write(&path_buf, content).map_err(|e| format!("Failed to write file: {}", e))
}

/// Copie un fichier sans charger son contenu en mémoire JS.
#[tauri::command]
pub fn copy_file(source: String, destination: String) -> Result<(), String> {
    let src = path::normalize_output_path(&source);
    let dst = path::normalize_output_path(&destination);
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::copy(&src, &dst).map_err(|e| format!("Failed to copy file: {}", e))?;
    Ok(())
}

/// Copie un fichier par blocs via un fichier temporaire et publie sa progression.
///
/// @param source_path Chemin du fichier source.
/// @param destination_path Chemin final dans les assets du projet.
/// @param copy_request_id Identifiant de corrélation de la copie.
/// @param app_handle Gestionnaire Tauri utilisé pour publier la progression.
/// @returns Chemin final après renommage du fichier temporaire.
#[tauri::command]
pub fn copy_file_with_progress(
    source_path: String,
    destination_path: String,
    copy_request_id: String,
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let source = path::normalize_existing_path(&source_path);
    let destination = path::normalize_output_path(&destination_path);
    if !source.is_file() {
        return Err("Source file not found".to_string());
    }
    if destination.exists() {
        return Err("Destination file already exists".to_string());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    let mut temp_name = destination.as_os_str().to_os_string();
    temp_name.push(".part");
    let temp_path = std::path::PathBuf::from(temp_name);
    let _ = fs::remove_file(&temp_path);

    let result = (|| -> Result<(), String> {
        let total = fs::metadata(&source)
            .map_err(|error| error.to_string())?
            .len();
        let input = fs::File::open(&source).map_err(|error| error.to_string())?;
        let output = fs::File::create(&temp_path).map_err(|error| error.to_string())?;
        let mut reader = BufReader::new(input);
        let mut writer = BufWriter::new(output);
        let mut buffer = vec![0_u8; 256 * 1024];
        let mut copied = 0_u64;
        let mut last_progress = 0_u8;

        let _ = app_handle.emit(
            "batch-file-copy-progress",
            serde_json::json!({
                "copyRequestId": copy_request_id,
                "progress": 0,
                "status": "copying"
            }),
        );
        loop {
            let read = reader
                .read(&mut buffer)
                .map_err(|error| error.to_string())?;
            if read == 0 {
                break;
            }
            writer
                .write_all(&buffer[..read])
                .map_err(|error| error.to_string())?;
            copied += read as u64;
            let progress = copy_progress_percent(copied, total);
            if progress >= last_progress.saturating_add(1) {
                last_progress = progress;
                let _ = app_handle.emit(
                    "batch-file-copy-progress",
                    serde_json::json!({
                        "copyRequestId": copy_request_id,
                        "progress": progress,
                        "status": "copying"
                    }),
                );
            }
        }
        writer.flush().map_err(|error| error.to_string())?;
        fs::rename(&temp_path, &destination).map_err(|error| error.to_string())?;
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Failed to copy file: {}", error));
    }

    let _ = app_handle.emit(
        "batch-file-copy-progress",
        serde_json::json!({
            "copyRequestId": copy_request_id,
            "progress": 100,
            "status": "finished"
        }),
    );
    Ok(destination.to_string_lossy().to_string())
}

/// Écrit un fichier texte en créant son dossier parent si nécessaire.
#[tauri::command]
pub fn save_file(location: String, content: String) -> Result<(), String> {
    let path_buf = path::normalize_output_path(&location);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::write(&path_buf, content).map_err(|e| format!("Failed to write file: {}", e))
}

/// Supprime un fichier existant.
#[tauri::command]
pub fn delete_file(path: String) -> Result<(), String> {
    let path_buf = path::normalize_existing_path(&path);
    let token = crate::exports::reservations::begin_media_removal(path)?;
    let result = fs::remove_file(path_buf).map_err(|e| format!("Failed to delete file: {}", e));
    crate::exports::reservations::end_media_removal(token);
    result
}

/// Déplace un fichier avec fallback copy+delete sur erreur cross-device.
#[tauri::command]
pub fn move_file(source: String, destination: String) -> Result<(), String> {
    let source_path = path::normalize_existing_path(&source);
    let dest_path = path::normalize_output_path(&destination);

    if dest_path.exists() {
        std::fs::remove_file(&dest_path).map_err(|e| e.to_string())?;
    }

    match std::fs::rename(&source_path, &dest_path) {
        Ok(()) => Ok(()),
        Err(e) => {
            if e.raw_os_error() == Some(17) || e.raw_os_error() == Some(18) {
                std::fs::copy(&source_path, &dest_path).map_err(|e| e.to_string())?;
                std::fs::remove_file(&source_path).map_err(|e| e.to_string())?;
                Ok(())
            } else {
                Err(e.to_string())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{copy_progress_percent, delete_file};
    use crate::exports::reservations;

    /// Une suppression réelle reste bloquée en file et pendant le rendu, puis réussit.
    #[test]
    fn delete_waits_for_export_reader() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("voix.wav");
        let path = file.display().to_string();
        std::fs::write(&file, b"audio").unwrap();
        let id = "delete_waits_for_export_reader";
        reservations::reserve_export_media(
            id.into(),
            vec![path.clone()],
            root.path().join("video.mp4").display().to_string(),
        )
        .unwrap();
        assert_eq!(delete_file(path.clone()).unwrap_err(), "MEDIA_IN_USE");
        reservations::start(id).unwrap();
        reservations::release_export_media(id.into());
        assert_eq!(delete_file(path.clone()).unwrap_err(), "MEDIA_IN_USE");
        assert_eq!(std::fs::read(&file).unwrap(), b"audio");
        reservations::finished(id);
        delete_file(path).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn copy_progress_is_bounded() {
        assert_eq!(copy_progress_percent(0, 10), 0);
        assert_eq!(copy_progress_percent(5, 10), 50);
        assert_eq!(copy_progress_percent(20, 10), 100);
        assert_eq!(copy_progress_percent(0, 0), 100);
    }
}

/// Publie le fichier complet sans écraser un homonyme créé entre-temps.
pub(super) fn publish_export(
    file: tempfile::NamedTempFile,
    path: &std::path::Path,
    overwrite: bool,
) -> Result<(), String> {
    file.as_file().sync_all().map_err(|e| e.to_string())?;
    let result = if overwrite {
        file.persist(path)
    } else {
        file.persist_noclobber(path)
    };
    result.map(|_| ()).map_err(|e| {
        if !overwrite && e.error.kind() == std::io::ErrorKind::AlreadyExists {
            "EXPORT_EXISTS".to_owned()
        } else {
            e.to_string()
        }
    })
}

/// Écrit les exports texte à côté du fichier cible avant publication atomique.
#[tauri::command]
pub fn save_export_file(location: String, content: String, overwrite: bool) -> Result<(), String> {
    use std::io::Write;
    let path = std::path::Path::new(&location);
    let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("Invalid export path")?)
        .map_err(|e| e.to_string())?;
    file.write_all(content.as_bytes())
        .map_err(|e| e.to_string())?;
    publish_export(file, path, overwrite)
}

/// Vérifie le refus de collision et le remplacement sur fichiers réels.
#[test]
fn export_collision() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.json");
    let name = path.to_string_lossy().to_string();
    save_export_file(name.clone(), "original".into(), false).unwrap();
    assert_eq!(
        save_export_file(name.clone(), "copy".into(), false).unwrap_err(),
        "EXPORT_EXISTS"
    );
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "original");
    save_export_file(name, "replacement".into(), true).unwrap();
    assert_eq!(std::fs::read_to_string(path).unwrap(), "replacement");
}
