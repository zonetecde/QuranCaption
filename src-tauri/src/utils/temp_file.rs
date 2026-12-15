use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "android")]
use tauri::Manager;

/// Retourne le dossier de cache privé et inscriptible de l'application.
#[cfg(target_os = "android")]
pub(crate) fn app_temp_dir(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app_handle
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Unable to resolve app cache directory: {}", e))?;
    fs::create_dir_all(&path)
        .map_err(|e| format!("Unable to create app cache directory: {}", e))?;
    Ok(path)
}

static NEXT_TEMP_FILE_ID: AtomicU64 = AtomicU64::new(1);

/// Construit un chemin temporaire unique pour les traitements concurrents.
pub fn unique_temp_path(prefix: &str, extension: &str) -> Result<PathBuf, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let nonce = NEXT_TEMP_FILE_ID.fetch_add(1, Ordering::Relaxed);
    #[cfg(target_os = "android")]
    let directory = app_temp_dir(
        crate::android::media::ANDROID_APP_HANDLE
            .get()
            .ok_or("Android")?,
    )?;
    #[cfg(not(target_os = "android"))]
    let directory = std::env::temp_dir();
    Ok(directory.join(format!(
        "{}-{}-{}-{}.{}",
        prefix,
        std::process::id(),
        stamp,
        nonce,
        extension.trim_start_matches('.')
    )))
}

/// Garde RAII qui supprime automatiquement un fichier temporaire à la sortie de scope.
pub struct TempFileGuard(pub PathBuf);

impl Drop for TempFileGuard {
    /// Tente de supprimer le fichier temporaire sans propager d'erreur.
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Remplace le fichier seulement après écriture complète dans le même dossier.
pub(crate) fn atomic_write(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut tmp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or("path")?).map_err(|e| e.to_string())?;
    tmp.write_all(bytes).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::unique_temp_path;
    use std::collections::HashSet;
    use std::sync::{Arc, Barrier};
    use std::thread;

    #[test]
    fn concurrent_temp_paths_are_unique() {
        let workers = 32;
        let barrier = Arc::new(Barrier::new(workers));
        let handles = (0..workers)
            .map(|_| {
                let barrier = Arc::clone(&barrier);
                thread::spawn(move || {
                    barrier.wait();
                    unique_temp_path("qurancaption-test", "wav").unwrap()
                })
            })
            .collect::<Vec<_>>();
        let paths = handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect::<HashSet<_>>();

        assert_eq!(paths.len(), workers);
    }
}
