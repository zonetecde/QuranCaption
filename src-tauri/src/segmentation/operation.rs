//! Une réservation par appel IPC annulable. Le signal est mémorisé avant le premier await.
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc, LazyLock, Mutex,
    },
};
use tokio::sync::Notify;

#[derive(Default, Clone)]
pub(crate) struct Operation {
    owner: String,
    pub stop: Arc<AtomicBool>,
    wake: Arc<Notify>,
    #[cfg(target_os = "android")]
    pub input: Arc<Mutex<Option<std::path::PathBuf>>>,
}
static ACTIVE: LazyLock<Mutex<HashMap<u32, Operation>>> = LazyLock::new(Default::default);

/// Réserve l'identifiant avant l'envoi du montage pour ne pas perdre une annulation précoce.
#[tauri::command]
pub fn begin_segmentation_operation(window: tauri::Window) -> u32 {
    reserve(window.label())
}

/// Associe la réservation à la fenêtre qui doit en recevoir le résultat.
fn reserve(owner: &str) -> u32 {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    ACTIVE.lock().unwrap().insert(
        id,
        Operation {
            owner: owner.to_owned(),
            ..Operation::default()
        },
    );
    id
}

/// Retire uniquement la réservation demandée et réveille la tâche réseau éventuelle.
#[tauri::command]
pub fn cancel_segmentation_operation(operation_id: u32) {
    if let Some(op) = ACTIVE.lock().unwrap().remove(&operation_id) {
        op.cancel();
    }
}

/// Un rechargement peut contourner le démontage Svelte et son bloc finally.
pub(crate) fn cancel_window(label: &str) {
    ACTIVE.lock().unwrap().retain(|_, op| {
        if op.owner != label {
            return true;
        }
        op.cancel();
        false
    });
}

impl Operation {
    /// Réveille le transport en attente et signale les traitements bloquants.
    fn cancel(&self) {
        self.stop.store(true, Ordering::Release);
        self.wake.notify_one();
        // La bibliothèque Android vérifie le WAV temporaire entre les appels ONNX.
        #[cfg(target_os = "android")]
        if let Some(path) = self.input.lock().unwrap().take() {
            let _ = std::fs::remove_file(path);
        }
    }
    /// Les appels sans signal (par exemple une correction manuelle) sont autonomes.
    pub fn get(id: Option<u32>) -> Result<Self, String> {
        match id {
            None => Ok(Self::default()),
            Some(id) => ACTIVE
                .lock()
                .unwrap()
                .get(&id)
                .cloned()
                .ok_or_else(|| "Cancelled".into()),
        }
    }
    /// Interrompt une étape synchrone avant d'ouvrir la ressource suivante.
    pub fn check(&self) -> Result<(), String> {
        if self.stop.load(Ordering::Acquire) {
            Err("Cancelled".into())
        } else {
            Ok(())
        }
    }
    /// Abandonne la requête, le corps en cours d'envoi ou le flux SSE dès l'annulation.
    pub async fn until_cancelled<T>(
        &self,
        future: impl std::future::Future<Output = Result<T, String>>,
    ) -> Result<T, String> {
        self.check()?;
        tokio::select! {biased;
        _=self.wake.notified()=>Err("Cancelled".into()),
        result=future=>result,
        }
    }
    /// Attend le processus sans dépendre de sa prochaine ligne de sortie.
    #[cfg(desktop)]
    pub fn wait(
        &self,
        child: &mut std::process::Child,
    ) -> Result<std::process::ExitStatus, String> {
        loop {
            match child.try_wait() {
                Ok(Some(status)) => return Ok(status),
                Ok(None) if !self.stop.load(Ordering::Acquire) => {
                    std::thread::sleep(std::time::Duration::from_millis(30))
                }
                result => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(result
                        .err()
                        .map_or_else(|| "Cancelled".to_string(), |e| e.to_string()));
                }
            }
        }
    }
    /// Convertit le mix en WAV ou Opus et attend la libération du fichier de sortie.
    pub fn convert(&self, args: &[String]) -> Result<(), String> {
        self.check()?;
        #[cfg(desktop)]
        {
            use std::io::Read;
            use std::process::{Command, Stdio};
            let path = crate::binaries::resolve_binary("ffmpeg").ok_or("FFmpeg unavailable")?;
            let mut command = Command::new(path);
            crate::utils::process::configure_command_no_window(&mut command);
            let mut child = command
                .args(args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| e.to_string())?;
            let mut errors = child.stderr.take().unwrap();
            let reader = std::thread::spawn(move || {
                let mut log = String::new();
                let _ = errors.read_to_string(&mut log);
                log
            });
            let status = self.wait(&mut child);
            let log = reader.join().unwrap_or_default();
            if !status?.success() {
                return Err(log);
            }
        }
        #[cfg(target_os = "android")]
        {
            let output =
                crate::android::media::execute_ffmpeg_cancellable(args, |_| {}, &self.stop)?;
            if !output.success {
                return Err(output.output);
            }
        }
        self.check()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Un arrêt avant ou pendant le réseau reste isolé des autres exécutions.
    #[tokio::test]
    async fn cancellation_is_scoped() {
        let id = reserve("first");
        let op = Operation::get(Some(id)).unwrap();
        let next = reserve("second");
        let (result, ()) = tokio::join!(
            op.until_cancelled(std::future::pending::<Result<(), String>>()),
            async { cancel_window("first") }
        );
        assert!(result.is_err());
        assert!(Operation::get(Some(id)).is_err());
        assert!(Operation::get(Some(next)).unwrap().check().is_ok());
        cancel_segmentation_operation(next);
    }
}
