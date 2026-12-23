//! Processus QRTT persistant pour les extraits sur ordinateur.

use super::{desktop::engine, operation::Operation};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Stdio},
    sync::{mpsc, Mutex},
    time::{Duration, Instant},
};

/// Interroge la version installée avant de montrer l'option d'alignement ciblé.
pub(super) fn word_alignment_available(root: &Path) -> bool {
    let mut command = engine(root);
    crate::utils::process::configure_command_no_window(&mut command);
    command
        .arg("--word-alignment-version")
        .output()
        .is_ok_and(|output| {
            output.status.success() && String::from_utf8_lossy(&output.stdout).trim() == "1"
        })
}

struct WordWorker {
    root: PathBuf,
    child: Child,
    input: ChildStdin,
    output: mpsc::Receiver<std::io::Result<String>>,
    last_used: Instant,
}

impl Drop for WordWorker {
    /// Ferme le processus et libère la session ONNX en cas d'erreur ou d'annulation.
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl WordWorker {
    /// Démarre le processus avec un lecteur dédié pour rendre les appels annulables.
    fn open(root: &Path) -> Result<Self, String> {
        let mut command = engine(root);
        crate::utils::process::configure_command_no_window(&mut command);
        let mut child = command
            .arg("--word-alignment")
            .arg(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| error.to_string())?;
        let input = child.stdin.take().expect("piped stdin");
        let stdout = child.stdout.take().expect("piped stdout");
        let (sender, output) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                if sender.send(line).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            root: root.into(),
            child,
            input,
            output,
            last_used: Instant::now(),
        })
    }

    /// Envoie le chemin du WAV et les mots, puis attend une seule réponse JSON.
    fn request(&mut self, audio: &Path, words: &[String], op: &Operation) -> Result<Value, String> {
        let message = json!({"audio": audio, "words": words});
        writeln!(self.input, "{message}").map_err(|error| error.to_string())?;
        let started = Instant::now();
        loop {
            op.check()?;
            if started.elapsed() > Duration::from_secs(120) {
                return Err("QRTT inference timed out".into());
            }
            match self.output.recv_timeout(Duration::from_millis(30)) {
                Ok(line) => {
                    let line = line.map_err(|error| error.to_string())?;
                    return serde_json::from_str(&line).map_err(|error| error.to_string());
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err("QRTT worker exited".into())
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
            }
        }
    }
}

/// Réutilise la session entre les passages rapprochés. Le worker se ferme après 90 s d'inactivité.
pub(super) fn align_words(
    root: &Path,
    audio: &Path,
    words: &[String],
    op: &Operation,
) -> Result<Value, String> {
    static WORKER: Mutex<Option<WordWorker>> = Mutex::new(None);
    let mut worker = WORKER.lock().unwrap();
    if worker.as_mut().is_some_and(|worker| {
        worker.root != root
            || worker.last_used.elapsed() > Duration::from_secs(80)
            || worker.child.try_wait().ok().flatten().is_some()
    }) {
        *worker = None;
    }
    op.check()?;
    if worker.is_none() {
        if !word_alignment_available(root) {
            return Err("QRTT targeted engine unavailable".into());
        }
        *worker = Some(WordWorker::open(root)?);
    }
    let engine = worker.as_mut().expect("initialized worker");
    match engine.request(audio, words, op) {
        Ok(value) => {
            engine.last_used = Instant::now();
            if let Some(error) = value["error"].as_str() {
                Err(error.into())
            } else {
                Ok(value)
            }
        }
        Err(error) => {
            *worker = None;
            Err(error)
        }
    }
}
