pub mod export;
mod fonts;
mod gpu;
mod media;
mod platform;
mod player;
mod text;

/// Convertit les diagnostics des bibliothèques en erreur IPC.
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
use serde::{Deserialize, Serialize};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Deserialize, Debug)]
pub struct View {
    size: [u32; 2],
    rect: [f32; 4],
    clip: [f32; 4],
}
#[derive(Clone, Copy, Deserialize)]
pub struct Settings {
    values: [[f32; 4]; 3],
    enabled: bool,
}
#[derive(Deserialize)]
pub struct Request {
    action: String,
    media: Option<media::ProjectMedia>,
    speed: Option<f64>,
    time: Option<f64>,
    view: Option<View>,
    settings: Option<Settings>,
    captions: Option<Vec<text::Caption>>,
}
#[derive(Serialize, Clone, Default)]
pub struct Status {
    error: String,
    time: f64,
    duration: f64,
    playing: bool,
}
type Shared = Arc<Mutex<Status>>;
struct Worker {
    tx: mpsc::Sender<Request>,
    thread: thread::JoinHandle<()>,
    status: Shared,
}
static ACTIVE: Mutex<Option<Worker>> = Mutex::new(None);

type Window = usize;
use platform::surface;

/// Arrête la présentation avant de libérer la cible native.
pub fn stop() {
    let mut slot = ACTIVE.lock().unwrap();
    if let Some(worker) = slot.take() {
        drop(worker.tx);
        let _ = worker.thread.join();
    }
}

/// Transporte uniquement les commandes, les références et les statistiques.
#[tauri::command]
pub async fn native_preview(
    window: tauri::WebviewWindow,
    mut request: Request,
) -> Result<Status, String> {
    if window.label() != "main" {
        return Err("window".into());
    }
    use tauri::Manager;
    fonts::init(window.app_handle());
    if request.action == "stop" {
        stop();
        platform::position(None)?;
        return Ok(Status::default());
    }
    if request.view.is_some() {
        platform::position(request.view.as_mut())?;
        if platform::RETIRED.swap(false, std::sync::atomic::Ordering::AcqRel) {
            stop();
        }
    }
    let window = 0;
    let mut slot = ACTIVE.lock().unwrap();
    if slot.is_none() {
        let view = request.view.ok_or("viewport")?;
        let settings = request.settings.ok_or("settings")?;
        let status = Shared::default();
        let data = status.clone();
        let (tx, rx) = mpsc::channel();
        let thread = thread::spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                player::run(window, view, settings, rx, &data)
            }));
            if let Err(e) = result.unwrap_or_else(|_| Err("wgpu panic".into())) {
                eprintln!("wgpu: {e}");
                data.lock().unwrap().error = e;
            }
        });
        *slot = Some(Worker { tx, thread, status });
    }
    let worker = slot.as_ref().unwrap();
    if request.action != "status" {
        worker
            .tx
            .send(request)
            .map_err(|_| worker.status.lock().unwrap().error.clone())?;
    }
    let result = worker.status.lock().unwrap().clone();
    Ok(result)
}
