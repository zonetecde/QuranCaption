#[cfg(desktop)]
mod encoding;
pub mod export;
mod fonts;
mod gpu;
#[cfg(target_os = "linux")]
pub(crate) mod linux;
#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg(target_os = "macos")]
use macos::surface;
#[cfg(all(test, windows))]
#[path = "../../tests/preview/ipc.rs"]
mod ipc;
mod media;
mod motion;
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
#[derive(Deserialize)]
pub struct Request {
    action: String,
    revision: Option<u32>,
    #[serde(rename = "viewRevision")]
    view_revision: Option<u32>,
    #[serde(default)]
    backdrop: f32,
    #[serde(rename = "knownGeometry")]
    known_geometry: Option<u64>,
    #[serde(default)]
    scrub: bool,
    media: Option<media::ProjectMedia>,
    quality: Option<u8>,
    speed: Option<f64>,
    time: Option<f64>,
    #[serde(rename = "auditionEnd")]
    audition_end: Option<f64>,
    view: Option<View>,
    captions: Option<Vec<text::Caption>>,
    composition: Option<media::Composition>,
    #[serde(skip)]
    received: Option<tauri::async_runtime::Sender<()>>,
}
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    #[cfg(target_os = "linux")]
    #[serde(skip)]
    frame: Vec<u8>,
    error: String,
    time: f64,
    duration: f64,
    playing: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    preparing: Option<(u32, &'static str)>,
    presented: u32,
    view_revision: u32,
    presentation: u64,
    sample_us: u64,
    geometry_id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    geometry: Option<text::FrameGeometry>,
}

impl Status {
    /// Publie en une fois l'échantillon et ses boîtes après présentation de la surface.
    fn publish(
        &mut self,
        revision: u32,
        view_revision: u32,
        sample_us: u64,
        geometry: text::FrameGeometry,
    ) {
        self.preparing = None;
        self.presented = revision;
        self.view_revision = view_revision;
        self.presentation += 1;
        self.sample_us = sample_us;
        if self.geometry.as_ref() != Some(&geometry) {
            self.geometry_id = self.presentation;
            self.geometry = Some(geometry);
        }
    }

    /// Ne copie les calques que pour une lecture explicite d'une géométrie inconnue.
    fn response(&self, poll: bool, known: Option<u64>) -> Self {
        Self {
            #[cfg(target_os = "linux")]
            frame: Vec::new(),
            error: self.error.clone(),
            time: self.time,
            duration: self.duration,
            playing: self.playing,
            preparing: self.preparing,
            presented: self.presented,
            view_revision: self.view_revision,
            presentation: self.presentation,
            sample_us: self.sample_us,
            geometry_id: self.geometry_id,
            geometry: if poll && known != Some(self.geometry_id) {
                self.geometry.clone()
            } else {
                None
            },
        }
    }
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

/// Rend la WebView transparente pour présenter la vidéo sous les contrôles de l’éditeur.
#[cfg(any(windows, target_os = "macos"))]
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
    let mut received = (request.scrub
        || matches!(request.action.as_str(), "view" | "load" | "paint"))
    .then(|| {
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
        let poll = request.action == "status";
        let known = request.known_geometry;
        if !poll {
            worker
                .tx
                .send(request)
                .map_err(|_| worker.status.lock().unwrap().error.clone())?;
        }
        let result = worker.status.lock().unwrap().response(poll, known);
        result
    };
    if let Some(received) = &mut received {
        if received.recv().await.is_none() {
            let slot = ACTIVE.lock().unwrap();
            let reason = slot
                .get(&label)
                .map(|w| w.status.lock().unwrap().error.clone());
            return Err(reason
                .filter(|e| !e.is_empty())
                .unwrap_or_else(|| "preview".into()));
        }
    }
    Ok(result)
}

#[cfg(test)]
mod presentation_tests {
    use super::*;

    /// Les accusés et les sondages inchangés ne transportent aucune boîte, même après un seek.
    #[test]
    fn geometry_is_sent_only_on_change_and_can_be_recovered() {
        let mut state = Status::default();
        assert!(state.response(true, None).geometry.is_none());
        let mut first = text::FrameGeometry::default();
        first.begin([1920., 1080.], 0);
        state.publish(7, 2, 123_456, first.clone());
        assert!(state.response(false, None).geometry.is_none());
        let response = state.response(true, None);
        assert_eq!(response.geometry, Some(first.clone()));
        state.publish(8, 3, 0, first);
        let next = state.response(true, Some(response.geometry_id));
        assert_eq!(
            (next.presented, next.view_revision, next.sample_us),
            (8, 3, 0)
        );
        assert_eq!(next.presentation, 2);
        let json = serde_json::to_value(next).unwrap();
        assert_eq!(json["geometryId"], 1);
        assert!(json.get("geometry").is_none());
        assert!(state.response(true, None).geometry.is_some());
        state.publish(8, 3, 33_333, Default::default());
        let empty = state.response(true, Some(1));
        assert_eq!(empty.geometry_id, 3);
        assert_eq!(empty.geometry, Some(text::FrameGeometry::default()));
    }
}
