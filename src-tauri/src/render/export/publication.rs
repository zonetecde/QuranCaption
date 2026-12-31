//! Contrôle le dossier de sortie et protège les vidéos dont l’encodage est terminé.
use super::{err, Output, VideoPhase};
use std::path::Path;
use tempfile::TempPath;

/// Espace utilisable par le compte courant, sur le volume réel de la destination.
#[cfg(windows)]
fn available(directory: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let path: Vec<u16> = directory.as_os_str().encode_wide().chain([0]).collect();
    let mut bytes = 0;
    // Le chemin est terminé par zéro et les deux compteurs facultatifs sont omis.
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            path.as_ptr(),
            &mut bytes,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(bytes)
}

/// Espace accessible sans les blocs réservés au système.
#[cfg(unix)]
fn available(directory: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(directory.as_os_str().as_bytes()).ok()?;
    let mut stats = std::mem::MaybeUninit::uninit();
    // statvfs n’initialise la structure qu’en cas de succès.
    unsafe {
        if libc::statvfs(path.as_ptr(), stats.as_mut_ptr()) != 0 {
            return None;
        }
        let stats = stats.assume_init();
        Some((stats.f_bavail as u64).saturating_mul(stats.f_frsize as u64))
    }
}

/// Ne bloque jamais sur une estimation du débit vidéo ni sur un volume non mesurable.
pub(super) fn check_space(path: &Path, required: u64) -> Result<(), String> {
    if path
        .parent()
        .and_then(available)
        .is_some_and(|free| free < required)
    {
        return Err("ENOSPC".into());
    }
    Ok(())
}

/// Vérifie la création et la suppression dans le dossier exact sans toucher à la cible.
pub(super) fn check_destination(base: &Path, overwrite: bool) -> Result<(), String> {
    #[cfg(desktop)]
    if base.try_exists().map_err(err)? {
        if !overwrite {
            return Err("EXPORT_FILE_EXISTS".into());
        }
        if !base.is_file() || base.metadata().map_err(err)?.permissions().readonly() {
            return Err("EACCES".into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // Demander DELETE sans supprimer détecte les lecteurs qui interdisent le remplacement.
            crate::binaries::managed::retry_locked(|| {
                std::fs::OpenOptions::new()
                    .access_mode(windows_sys::Win32::Storage::FileSystem::DELETE)
                    .open(base)
            })
            .map_err(err)?;
        }
    }
    #[cfg(target_os = "android")]
    let _ = overwrite;
    check_space(base, 1)?;
    let dir = base.parent().ok_or("Missing destination folder")?;
    tempfile::Builder::new()
        .prefix(".qc-check-")
        .tempfile_in(dir)
        .and_then(|file| file.close())
        .map_err(err)
}

/// Publie sur le même volume sans écraser un fichier arrivé après la réservation.
#[cfg(desktop)]
fn commit(mut temp: TempPath, out: &Output) -> Result<String, (TempPath, String)> {
    let mut delays = [100, 250, 500, 1000, 1500].into_iter();
    loop {
        let failure = if out.overwrite {
            temp.persist(&out.path)
        } else {
            temp.persist_noclobber(&out.path)
        };
        let Err(failure) = failure else {
            return Ok(out.path.clone());
        };
        temp = failure.path;
        let error = failure.error;
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            return Err((temp, "EXPORT_FILE_EXISTS".into()));
        }
        if matches!(
            error.kind(),
            std::io::ErrorKind::WouldBlock | std::io::ErrorKind::ResourceBusy
        ) || (cfg!(windows) && matches!(error.raw_os_error(), Some(5 | 32 | 33)))
        {
            if let Some(ms) = delays.next() {
                std::thread::sleep(std::time::Duration::from_millis(ms));
                continue;
            }
        }
        return Err((temp, err(error)));
    }
}

/// Le fournisseur Android choisit le nom libre et supprime ses copies incomplètes.
#[cfg(target_os = "android")]
fn commit(mut temp: TempPath, out: &Output) -> Result<String, (TempPath, String)> {
    let result = super::platform::publish(&temp, &out.path, out.folder.clone());
    // Le fournisseur a copié le fichier privé, il peut maintenant être supprimé.
    if result.is_ok() {
        temp.disable_cleanup(false);
    }
    result.map_err(|error| (temp, error))
}

/// Après validation de l’encodeur, conserver la sortie même si le nom final est bloqué.
pub(super) fn publish(
    mut temp: TempPath,
    out: &Output,
    phase: &VideoPhase,
) -> Result<String, String> {
    // Même en cas de panique du fournisseur, le nettoyage ne doit plus effacer la vidéo.
    temp.disable_cleanup(true);
    phase.recovery.set(Some(temp.to_path_buf()));
    match commit(temp, out) {
        Ok(path) => {
            phase.recovery.set(None);
            Ok(path)
        }
        Err((temp, message)) => {
            let name = temp.file_name().unwrap().to_string_lossy();
            let recovery =
                temp.with_file_name(format!("QC-Recovery-{}", name.trim_start_matches(".qc-")));
            if temp.persist_noclobber(&recovery).is_ok() {
                phase.recovery.set(Some(recovery));
            }
            Err(message)
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;
    use std::fs;

    /// Simule une vidéo complètement encodée dans le dossier du fichier demandé.
    fn encoded(dir: &Path) -> (TempPath, Output) {
        let path = dir.join(".qc-test.mp4");
        fs::write(&path, b"complete video").unwrap();
        let out = serde_json::from_value(serde_json::json!({
            "path":dir.join("video.mp4"), "fps":30, "ranges":[{"start":0,"end":1000}],
            "codec":"h264", "profile":"balanced", "alpha":false, "overwrite":false
        }))
        .unwrap();
        (TempPath::from_path(path), out)
    }

    /// Une collision tardive laisse intacts l’original, la copie de secours et la vidéo.
    #[test]
    fn late_collision_does_not_destroy_either_file() {
        let dir = tempfile::tempdir().unwrap();
        let (temp, out) = encoded(dir.path());
        let dest = Path::new(&out.path);
        check_destination(dest, false).unwrap();
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(check_space(dest, u64::MAX).unwrap_err(), "ENOSPC");
        fs::write(dest, b"other").unwrap();
        assert!(check_destination(dest, false).is_err());
        let phase = VideoPhase::default();
        assert_eq!(
            publish(temp, &out, &phase).unwrap_err(),
            "EXPORT_FILE_EXISTS"
        );
        assert_eq!(fs::read(dest).unwrap(), b"other");
        let saved = phase.recovery.take().unwrap();
        assert_eq!(fs::read(&saved).unwrap(), b"complete video");
        let (temp, out) = encoded(dir.path());
        assert!(publish(temp, &out, &phase).is_err());
        assert_eq!(
            phase.recovery.take().unwrap(),
            dir.path().join(".qc-test.mp4")
        );
        assert_eq!(fs::read(saved).unwrap(), b"complete video");
        assert_eq!(
            fs::read(dir.path().join(".qc-test.mp4")).unwrap(),
            b"complete video"
        );
    }

    /// Un verrou court se résout sans relancer FFmpeg. Un verrou durable préserve les deux vidéos.
    #[cfg(windows)]
    #[test]
    fn locked_destination_is_detected_retried_and_recoverable() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (temp, mut out) = encoded(dir.path());
        out.overwrite = true;
        let dest = Path::new(&out.path);
        fs::write(dest, b"old").unwrap();
        check_destination(dest, true).unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(dest)
            .unwrap();
        assert!(check_destination(dest, true).is_err());
        let phase = VideoPhase::default();
        assert!(publish(temp, &out, &phase).is_err());
        assert_eq!(fs::read(dest).unwrap(), b"old");
        let saved = phase.recovery.take().unwrap();
        assert_eq!(fs::read(&saved).unwrap(), b"complete video");
        /// Simule la fin de lecture par un processus externe.
        fn release_later(lock: fs::File) -> std::thread::JoinHandle<()> {
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(180));
                drop(lock);
            })
        }
        let release = release_later(lock);
        check_destination(dest, true).unwrap();
        release.join().unwrap();
        assert_eq!(fs::read(dest).unwrap(), b"old");
        let release = release_later(fs::OpenOptions::new().read(true).share_mode(1).open(dest).unwrap());
        publish(TempPath::from_path(saved), &out, &phase).unwrap();
        release.join().unwrap();
        assert_eq!(fs::read(dest).unwrap(), b"complete video");
        assert!(phase.recovery.take().is_none());
    }
}
