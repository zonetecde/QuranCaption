use crate::utils::path::normalize_output_path;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, LazyLock, Mutex,
    },
};

#[derive(Default)]
struct Reservations {
    jobs: HashMap<String, Reservation>,
    removals: HashMap<String, PathBuf>,
    next_token: u64,
}

struct Reservation {
    inputs: Vec<PathBuf>,
    output: PathBuf,
    running: bool,
    pause: Arc<ExportPause>,
}

static MEDIA: LazyLock<Mutex<Reservations>> = LazyLock::new(Default::default);

/// Résout les alias existants et les URI, y compris les destinations encore absentes.
fn key(raw: &str) -> PathBuf {
    let path = Path::new(raw).canonicalize().unwrap_or_else(|_| {
        let path = normalize_output_path(raw);
        // Un dossier intermédiaire peut ne pas encore exister lors de la réservation.
        for ancestor in path.ancestors().skip(1) {
            if let Ok(existing) = ancestor.canonicalize() {
                return existing.join(path.strip_prefix(ancestor).unwrap());
            }
        }
        path
    });
    #[cfg(any(windows, target_os = "macos"))]
    let path = PathBuf::from(path.to_string_lossy().to_lowercase());
    path
}

/// Réserve les sources et la destination dans la même section critique que les suppressions.
#[tauri::command]
pub fn reserve_export_media(
    export_id: String,
    paths: Vec<String>,
    destination: String,
) -> Result<(), String> {
    let inputs: Vec<_> = paths.iter().map(|p| key(p)).collect();
    let output = key(&destination);
    let mut media = MEDIA.lock().unwrap();
    if media.jobs.contains_key(&export_id) {
        return Err("duplicate export".into());
    }
    if media.jobs.values().any(|job| job.output == output) {
        return Err("EXPORT_FILE_EXISTS".into());
    }
    if inputs.contains(&output)
        || media
            .jobs
            .values()
            .any(|job| job.inputs.contains(&output) || inputs.contains(&job.output))
        || media
            .removals
            .values()
            .any(|dir| output.starts_with(dir) || inputs.iter().any(|p| p.starts_with(dir)))
    {
        return Err("MEDIA_IN_USE".into());
    }
    // La suppression peut avoir abouti pendant le choix de destination ou du fond.
    for raw in &paths {
        let path = Path::new(raw);
        if path.is_absolute() && !path.is_file() {
            return Err(format!("Missing media: {raw}"));
        }
    }
    media.jobs.insert(
        export_id,
        Reservation {
            inputs,
            output,
            running: false,
            pause: Arc::default(),
        },
    );
    Ok(())
}

/// Partagée dès la réservation pour accepter une pause pendant l'initialisation.
#[derive(Debug, Default)]
pub(crate) struct ExportPause {
    paused: Mutex<bool>,
    ready: Condvar,
}

impl ExportPause {
    /// Lit l'état demandé par l'éditeur sans immobiliser le canal de contrôle Android.
    #[cfg(target_os = "android")]
    pub(crate) fn paused(&self) -> bool {
        *self.paused.lock().unwrap()
    }

    /// Réveille le rendu à la reprise ou à l'annulation.
    pub(crate) fn set(&self, paused: bool) {
        *self.paused.lock().unwrap() = paused;
        if !paused {
            self.ready.notify_all();
        }
    }

    /// Attend entre deux blocs sans retenir le verrou global des exports.
    pub(crate) fn wait(&self, cancel: &AtomicBool) -> Result<(), String> {
        let mut paused = self.paused.lock().unwrap();
        while *paused && !cancel.load(Ordering::Acquire) {
            paused = self.ready.wait(paused).unwrap();
        }
        if cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        Ok(())
    }
}

/// Suspend ou reprend uniquement le rendu désigné, sans fermer son encodeur.
#[tauri::command]
pub fn set_export_paused(export_id: String, paused: bool) -> bool {
    let media = MEDIA.lock().unwrap();
    let Some(job) = media.jobs.get(&export_id) else {
        return false;
    };
    job.pause.set(paused);
    true
}

/// Un coordinateur fermé ou annulé ne peut plus démarrer le moteur.
pub(crate) fn start(id: &str) -> Result<Arc<ExportPause>, String> {
    let mut media = MEDIA.lock().unwrap();
    let job = media.jobs.get_mut(id).ok_or("EXPORT_CANCELLED")?;
    job.running = true;
    Ok(job.pause.clone())
}

/// Le moteur est le seul à pouvoir libérer ses sources une fois le rendu commencé.
pub(crate) fn finished(id: &str) {
    MEDIA.lock().unwrap().jobs.remove(id);
}

/// Abandonne une demande avant rendu sans interrompre les lecteurs natifs actifs.
#[tauri::command]
pub fn release_export_media(export_id: String) -> bool {
    let mut media = MEDIA.lock().unwrap();
    if media.jobs.get(&export_id).is_some_and(|job| !job.running) {
        media.jobs.remove(&export_id);
        return true;
    }
    false
}

/// Maintient le chemin indisponible jusqu'à la fin effective de la suppression.
#[tauri::command]
pub fn begin_media_removal(path: String) -> Result<String, String> {
    let path = key(&path);
    let mut media = MEDIA.lock().unwrap();
    if media
        .jobs
        .values()
        .any(|job| job.output.starts_with(&path) || job.inputs.iter().any(|p| p.starts_with(&path)))
    {
        return Err("MEDIA_IN_USE".into());
    }
    media.next_token += 1;
    let token = media.next_token.to_string();
    media.removals.insert(token.clone(), path);
    Ok(token)
}

/// Termine une suppression réussie ou abandonnée.
#[tauri::command]
pub fn end_media_removal(token: String) {
    MEDIA.lock().unwrap().removals.remove(&token);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vérifie la pause avant lancement, la reprise et l'annulation pendant l'attente.
    #[test]
    fn pause_resume_and_cancel() {
        use std::{sync::mpsc, time::Duration};
        let cancel = Arc::new(AtomicBool::new(false));
        reserve_export_media("pause-test".into(), vec![], "pause-test.mp4".into()).unwrap();
        assert!(set_export_paused("pause-test".into(), true));
        let pause = start("pause-test").unwrap();
        for canceled in [false, true] {
            pause.set(true);
            let (tx, rx) = mpsc::channel();
            let gate = pause.clone();
            let flag = cancel.clone();
            let worker = std::thread::spawn(move || tx.send(gate.wait(&flag)).unwrap());
            assert!(rx.recv_timeout(Duration::from_millis(30)).is_err());
            cancel.store(canceled, Ordering::Release);
            assert!(set_export_paused("pause-test".into(), false));
            let result = rx.recv_timeout(Duration::from_secs(2)).unwrap();
            assert_eq!(result.is_err(), canceled);
            worker.join().unwrap();
        }
        finished("pause-test");
        assert!(!set_export_paused("pause-test".into(), true));
    }

    /// Deux demandes partagent une source, une annulation ne déverrouille pas l'autre.
    #[test]
    fn protects_inputs_until_last_reader_exits() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().display().to_string();
        let file = root.path().join("input").display().to_string();
        std::fs::write(&file, b"").unwrap();
        let reserve = |id: &str, name: &str| {
            reserve_export_media(
                id.into(),
                vec![file.clone()],
                root.path().join(name).display().to_string(),
            )
        };
        let token = begin_media_removal(dir.clone()).unwrap();
        assert_eq!(reserve("a", "first").unwrap_err(), "MEDIA_IN_USE");
        end_media_removal(token);
        reserve("a", "first").unwrap();
        assert_eq!(reserve("b", "first").unwrap_err(), "EXPORT_FILE_EXISTS");
        reserve("b", "second").unwrap();
        assert!(begin_media_removal(file.clone()).is_err());
        release_export_media("a".into());
        assert_eq!(start("a").unwrap_err(), "EXPORT_CANCELLED");
        start("b").unwrap();
        release_export_media("b".into());
        assert!(begin_media_removal(dir).is_err());
        assert!(begin_media_removal(file.clone()).is_err());
        finished("b");
        end_media_removal(begin_media_removal(file.clone()).unwrap());
        std::fs::remove_file(&file).unwrap();
        assert!(reserve("c", "first")
            .unwrap_err()
            .starts_with("Missing media"));
    }
}
