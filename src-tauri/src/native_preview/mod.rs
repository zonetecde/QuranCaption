pub mod export;
mod fonts;
mod gpu;
#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg(target_os = "macos")]
use macos::surface;
mod media;
#[cfg_attr(target_os = "android", path = "android.rs")]
mod platform;
mod player;
mod text;
mod time;
use time::FrameRate;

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
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Settings {
    values: [[f32; 4]; 3],
    enabled: bool,
}
impl Default for Settings {
    /// Réglages d'un clip opaque, centré et sans incrustation chromatique.
    fn default() -> Self {
        Self {
            values: [[0., 1., 0., 0.], [0., 0., 1., 1.], [0.; 4]],
            enabled: false,
        }
    }
}
#[derive(Deserialize)]
pub struct Request {
    action: String,
    revision: Option<u32>,
    media: Option<media::ProjectMedia>,
    speed: Option<f64>,
    time: Option<f64>,
    view: Option<View>,
    captions: Option<Vec<text::Caption>>,
    composition: Option<media::Composition>,
    #[serde(skip)]
    received: Option<tauri::async_runtime::Sender<()>>,
}
#[derive(Serialize, Clone, Default)]
pub struct Status {
    error: String,
    time: f64,
    duration: f64,
    playing: bool,
    presented: u32,
}
type Shared = Arc<Mutex<Status>>;
struct Worker {
    tx: mpsc::Sender<Request>,
    thread: thread::JoinHandle<()>,
    status: Shared,
}
use std::{collections::HashMap, sync::LazyLock};
static ACTIVE: LazyLock<Mutex<HashMap<String, Worker>>> = LazyLock::new(Default::default);

#[cfg(target_os = "android")]
use platform::surface;
#[cfg(target_os = "android")]
type Window = usize;
#[cfg(desktop)]
type Window = tauri::WebviewWindow;

/// Utilise le HWND Tao, derrière le contrôle WebView2 de la même fenêtre.
#[cfg(windows)]
fn surface(instance: &wgpu::Instance, window: &Window) -> Result<wgpu::Surface<'static>, String> {
    instance
        .create_surface(window.clone())
        .map_err(|e| e.to_string())
}

/// Rend la WebView transparente pour présenter la vidéo sous les contrôles V3.
#[cfg(desktop)]
pub fn prepare(window: &Window) -> tauri::Result<()> {
    window.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)))?;
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let hwnd = window.hwnd()?.0;
        let style = GetWindowLongW(hwnd, GWL_STYLE);
        SetWindowLongW(hwnd, GWL_STYLE, style & !(WS_CLIPCHILDREN as i32));
    }
    Ok(())
}

/// Arrête la présentation avant de libérer la cible native.
pub fn stop(label: &str) {
    let worker = ACTIVE.lock().unwrap().remove(label);
    if let Some(worker) = worker {
        drop(worker.tx);
        let _ = worker.thread.join();
    }
}

/// Transporte uniquement les commandes, les références et les statistiques.
#[tauri::command]
pub async fn native_preview(
    window: tauri::WebviewWindow,
    request: Request,
) -> Result<Status, String> {
    let label = window.label().to_owned();
    if !label.starts_with("main") || (cfg!(target_os = "android") && label != "main") {
        return Err("window".into());
    }
    use tauri::Manager;
    fonts::init(window.app_handle());
    if let Some(view) = &request.view {
        log::info!("preview {label}: {view:?}");
    }
    if request.action == "stop" {
        // La libération du périphérique peut attendre le thread graphique Windows.
        tauri::async_runtime::spawn_blocking(move || stop(&label))
            .await
            .map_err(err)?;
        #[cfg(target_os = "android")]
        platform::position(None)?;
        return Ok(Status::default());
    }
    let mut request = request;
    #[cfg(target_os = "android")]
    if request.view.is_some() {
        platform::position(request.view.as_mut())?;
        if platform::RETIRED.swap(false, std::sync::atomic::Ordering::AcqRel) {
            stop(&label);
        }
    }
    #[cfg(target_os = "android")]
    let window = 0;
    // La WebView attend que le lecteur prenne la scène avant d'en publier une autre.
    let mut received = matches!(request.action.as_str(), "view" | "load" | "paint").then(|| {
        let (sender, receiver) = tauri::async_runtime::channel(1);
        request.received = Some(sender);
        receiver
    });
    let result = {
        let mut slot = ACTIVE.lock().unwrap();
        if slot
            .get(&label)
            .is_some_and(|worker| worker.thread.is_finished())
            && request.view.is_some()
        {
            slot.remove(&label);
        }
        if !slot.contains_key(&label) {
            let view = request.view.ok_or("viewport")?;
            let status = Shared::default();
            let data = status.clone();
            let (tx, rx) = mpsc::channel();
            let thread = thread::spawn(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    player::run(window, view, rx, &data)
                }));
                if let Err(e) = result.unwrap_or_else(|_| Err("wgpu panic".into())) {
                    #[cfg(windows)]
                    eprintln!("wgpu: {e}");
                    log::error!("preview init: {e}");
                    data.lock().unwrap().error = e;
                }
            });
            slot.insert(label.clone(), Worker { tx, thread, status });
        }
        let worker = &slot[&label];
        if request.action != "status" {
            worker
                .tx
                .send(request)
                .map_err(|_| worker.status.lock().unwrap().error.clone())?;
        }
        let result = worker.status.lock().unwrap().clone();
        result
    };
    if let Some(received) = &mut received {
        received.recv().await.ok_or("preview")?;
    }
    Ok(result)
}
