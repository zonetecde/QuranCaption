use crate::utils::temp_file::atomic_write;
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static EXPORTS_FILE_LOCK: Mutex<()> = Mutex::new(());

/// Résout le dossier commun aux fenêtres et au coordinateur Android.
fn directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = crate::storage::v4_dir(app).map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Vérifie l'identité des entrées avant toute fusion ou restauration.
fn validate(entries: &[Value]) -> Result<(), String> {
    let mut ids = HashSet::new();
    for entry in entries {
        let id = entry["exportId"].as_i64().ok_or("Invalid exportId")?;
        if !ids.insert(id)
            || !entry["finalFilePath"].is_string()
            || !entry["finalFileName"].is_string()
            || !entry["currentState"].is_string()
        {
            return Err(format!("Invalid export entry {id}"));
        }
    }
    Ok(())
}

/// Seule l'absence du fichier est assimilée à un index non encore créé.
fn read(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{}: {error}", path.display())),
    }
}

/// Décode l'index complet avant de le considérer comme une copie exploitable.
fn decode(bytes: &[u8]) -> Result<Vec<Value>, String> {
    let entries = serde_json::from_slice::<Vec<Value>>(bytes).map_err(|e| e.to_string())?;
    validate(&entries)?;
    Ok(entries)
}

/// Conserve les octets invalides sous un nom unique avant de restaurer la copie.
fn preserve(path: &Path) -> Result<PathBuf, String> {
    let mut file = tempfile::Builder::new()
        .prefix("exports-corrupt-")
        .suffix(".json")
        .tempfile_in(path.parent().ok_or("Invalid exports path")?)
        .map_err(|e| e.to_string())?;
    let mut source = fs::File::open(path).map_err(|e| e.to_string())?;
    std::io::copy(&mut source, &mut file).map_err(|e| e.to_string())?;
    file.as_file().sync_all().map_err(|e| e.to_string())?;
    file.keep().map(|(_, path)| path).map_err(|e| e.to_string())
}

/// Restaure seulement une sauvegarde validée. En cas d'échec, les originaux restent en place.
fn load(dir: &Path) -> Result<(Vec<Value>, Option<String>), String> {
    let path = dir.join("exports.json");
    let primary = read(&path)?;
    let error = match &primary {
        Some(bytes) => match decode(bytes) {
            Ok(entries) => return Ok((entries, None)),
            Err(error) => error,
        },
        None => "Missing exports.json".to_string(),
    };
    let Some(backup) = read(&dir.join("exports.backup.json"))? else {
        return if primary.is_none() {
            Ok((vec![], None))
        } else {
            Err(error)
        };
    };
    let entries = decode(&backup).map_err(|e| format!("{error}, backup: {e}"))?;
    let warning = if primary.is_some() {
        format!("{error}: {}", preserve(&path)?.display())
    } else {
        error
    };
    atomic_write(&path, &backup)?;
    Ok((entries, Some(warning)))
}

/// Lit sous le même verrou que les fusions et signale toute récupération à l'hôte.
#[tauri::command]
pub async fn load_export_entries(
    app_handle: tauri::AppHandle,
) -> Result<(Vec<Value>, Option<String>), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = EXPORTS_FILE_LOCK.lock().map_err(|e| e.to_string())?;
        load(&directory(&app_handle)?)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Limite les remplacements et suppressions aux identifiants de la fenêtre appelante.
fn merge(dir: &Path, owned: Vec<i64>, exports: Vec<Value>) -> Result<Option<String>, String> {
    publish(dir, owned, exports, atomic_write)
}

/// Le remplacement de l'index principal engage la transaction, même si sa copie échoue.
fn publish(
    dir: &Path,
    owned: Vec<i64>,
    mut exports: Vec<Value>,
    write_backup: impl FnOnce(&Path, &[u8]) -> Result<(), String>,
) -> Result<Option<String>, String> {
    validate(&exports)?;
    let owned: HashSet<_> = owned.into_iter().collect();
    if exports
        .iter()
        .any(|entry| !owned.contains(&entry["exportId"].as_i64().unwrap()))
    {
        return Err("Unowned exportId".to_string());
    }
    let (existing, mut warning) = load(dir)?;
    exports.extend(
        existing
            .into_iter()
            .filter(|entry| !owned.contains(&entry["exportId"].as_i64().unwrap())),
    );
    let bytes = serde_json::to_vec_pretty(&exports).map_err(|e| e.to_string())?;
    let backup = dir.join("exports.backup.json");
    if let Some(old) = read(&backup)? {
        if decode(&old).is_err() {
            warning = Some(format!("Invalid backup: {}", preserve(&backup)?.display()));
        }
    }
    atomic_write(&dir.join("exports.json"), &bytes)?;
    if let Err(error) = write_backup(&backup, &bytes) {
        let detail = warning.map_or_else(String::new, |w| format!("; {w}"));
        return Ok(Some(format!("BACKUP_WRITE_FAILED: {error}{detail}")));
    }
    Ok(warning)
}

/// Sérialise le cycle lecture, fusion et publication entre toutes les fenêtres.
#[tauri::command]
pub async fn merge_export_entries(
    app_handle: tauri::AppHandle,
    owned_export_ids: Vec<i64>,
    exports: Vec<Value>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = EXPORTS_FILE_LOCK.lock().map_err(|e| e.to_string())?;
        merge(&directory(&app_handle)?, owned_export_ids, exports)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Construit une entrée avec les champs communs aux sorties texte, image et vidéo.
    fn entry(id: i64) -> Value {
        json!({"exportId":id,"currentState":"Exported","finalFileName":"test","finalFilePath":"/test"})
    }

    /// Une suppression ne doit jamais effacer les modifications d'une autre fenêtre.
    #[test]
    fn keeps_other_windows_and_recovers_latest_commit() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert_eq!(load(root).unwrap(), (vec![], None));
        merge(root, vec![1], vec![entry(1)]).unwrap();
        merge(root, vec![2], vec![entry(2)]).unwrap();
        merge(root, vec![1], vec![]).unwrap();
        let path = root.join("exports.json");
        fs::write(&path, b"[truncated").unwrap();
        let (entries, warning) = load(root).unwrap();
        assert_eq!(entries, vec![entry(2)]);
        assert!(warning.is_some());
        assert_eq!(load(root).unwrap(), (entries, None));
        assert!(fs::read_dir(root)
            .unwrap()
            .any(|file| fs::read(file.unwrap().path()).unwrap() == b"[truncated"));
        fs::write(root.join("exports.backup.json"), b"broken").unwrap();
        assert!(merge(root, vec![], vec![]).unwrap().is_some());
        assert!(fs::read_dir(root)
            .unwrap()
            .any(|file| fs::read(file.unwrap().path()).unwrap() == b"broken"));
        fs::remove_file(path).unwrap();
        assert!(load(root).unwrap().1.is_some());
    }

    /// Un index invalide sans copie saine reste récupérable manuellement.
    #[test]
    fn refuses_invalid_data_and_io_errors() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = root.join("exports.json");
        fs::write(&path, b"[{}]").unwrap();
        assert!(merge(root, vec![2], vec![entry(2)]).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"[{}]");
        fs::write(root.join("exports.backup.json"), b"broken").unwrap();
        assert!(load(root).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"[{}]");
        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        assert!(load(root).is_err());
    }

    /// Une demande invalide ou un obstacle à la publication laisse l'index lisible.
    #[test]
    fn retries_without_overwriting_valid_entries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        merge(root, vec![1], vec![entry(1)]).unwrap();
        assert!(merge(root, vec![1], vec![entry(2)]).is_err());
        assert!(merge(root, vec![1], vec![entry(1), entry(1)]).is_err());
        let backup = root.join("exports.backup.json");
        fs::remove_file(&backup).unwrap();
        fs::create_dir(&backup).unwrap();
        assert!(merge(root, vec![2], vec![entry(2)]).is_err());
        assert_eq!(load(root).unwrap().0, vec![entry(1)]);
        fs::remove_dir(&backup).unwrap();
        merge(root, vec![2], vec![entry(2)]).unwrap();
        assert_eq!(load(root).unwrap().0, vec![entry(2), entry(1)]);
    }

    /// Simule un lecteur Windows qui autorise la lecture mais bloque le remplacement.
    #[cfg(windows)]
    fn lock_backup(path: &Path) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        fs::File::options()
            .read(true)
            .share_mode(1) // FILE_SHARE_READ, sans FILE_SHARE_DELETE
            .open(path)
            .unwrap()
    }

    /// Une ouverture brève ne doit ni déclencher d'alerte ni dupliquer l'export.
    #[cfg(windows)]
    #[test]
    fn retries_locked_backup_without_republishing_the_job() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        merge(root, vec![1], vec![entry(1)]).unwrap();
        let backup = root.join("exports.backup.json");
        let reader = lock_backup(&backup);
        let release = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(100));
            drop(reader);
        });
        let warning = merge(root, vec![2], vec![entry(2)]).unwrap();
        release.join().unwrap();
        assert_eq!(warning, None);
        assert_eq!(
            decode(&fs::read(backup).unwrap()).unwrap(),
            vec![entry(2), entry(1)]
        );
    }

    /// Si le verrou persiste, le prochain enregistrement répare la copie.
    #[cfg(windows)]
    #[test]
    fn reports_persistent_lock_and_preserves_backup() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        merge(root, vec![1], vec![entry(1)]).unwrap();
        let backup = root.join("exports.backup.json");
        let reader = lock_backup(&backup);
        let warning = merge(root, vec![2], vec![entry(2)]).unwrap().unwrap();
        assert!(warning.starts_with("BACKUP_WRITE_FAILED:"));
        assert!(warning.contains("exports.backup.json"));
        assert_eq!(load(root).unwrap().0, vec![entry(2), entry(1)]);
        assert_eq!(decode(&fs::read(&backup).unwrap()).unwrap(), vec![entry(1)]);
        drop(reader);
        assert_eq!(merge(root, vec![], vec![]).unwrap(), None);
        assert_eq!(
            fs::read(backup).unwrap(),
            fs::read(root.join("exports.json")).unwrap()
        );
    }

    /// Une panne de la seconde écriture ne doit pas faire abandonner un export déjà publié.
    #[test]
    fn backup_failure_after_commit_is_a_warning() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        merge(root, vec![1], vec![entry(1)]).unwrap();
        let warning = publish(
            root,
            vec![2],
            vec![entry(2)],
            |_, _| Err("disk full".into()),
        )
        .unwrap();
        assert_eq!(warning.as_deref(), Some("BACKUP_WRITE_FAILED: disk full"));
        assert_eq!(load(root).unwrap().0, vec![entry(2), entry(1)]);
        let backup = root.join("exports.backup.json");
        assert_eq!(decode(&fs::read(&backup).unwrap()).unwrap(), vec![entry(1)]);
        merge(root, vec![], vec![]).unwrap();
        assert_eq!(
            decode(&fs::read(backup).unwrap()).unwrap(),
            load(root).unwrap().0
        );
    }
}
