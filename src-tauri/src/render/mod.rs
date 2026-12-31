mod compatibility;
mod diagnostics;
use compatibility::*;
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
#[cfg(target_os = "android")]
mod service;
mod text;
mod time;
use time::FrameRate;

#[cfg(target_os = "android")]
/// Partage le mode de compatibilité entre la WebView et le prochain lecteur natif.
#[tauri::command]
pub fn android_preview_mode(mode: Option<u8>, notice: Option<bool>) -> Result<i32, String> {
    // -1 lit le mode courant, -2 consomme uniquement le message de récupération.
    preview_setting(if notice == Some(true) { -2 } else { mode.map_or(-1, i32::from) })
}

/// Expose uniquement les dimensions techniques autorisées aux diagnostics et aux préférences.
#[cfg(target_os = "android")]
#[tauri::command]
pub fn android_compatibility(share: Option<bool>) -> Result<serde_json::Value, String> {
    if let Some(enabled) = share {
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }.map_err(err)?;
        let mut env = vm.attach_current_thread().map_err(err)?;
        crate::android::media::call_activity(
            &mut env, "nativeStabilityConsent", "(Z)V", &[jni::objects::JValue::Bool(enabled.into())],
        )?;
    }
    android_json("nativeCompatibility")
}

/// Interroge le profil du pilote indépendamment du réglage choisi pour la WebView.
#[cfg(target_os = "android")]
fn basic_preview() -> bool {
    limited_driver() || android_preview_mode(None, None) == Ok(2)
}

/// Certains pilotes ne savent pas non plus compiler les shaders OpenGL.
#[cfg(target_os = "android")]
fn limited_driver() -> bool {
    compatibility().basic
}

/// Accède aux réglages de l'activité depuis les threads du lecteur et des vignettes.
#[cfg(target_os = "android")]
fn preview_setting(change: i32) -> Result<i32, String> {
    if service::worker() {
        return service::host(service::Host::Mode(change))?.first().copied().map(i32::from).ok_or("mode".into());
    }
    let context = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(context.vm().cast()) }.map_err(err)?;
    let mut env = vm.attach_current_thread().map_err(err)?;
    crate::android::media::call_activity(
        &mut env,
        "nativePreviewMode",
        "(I)I",
        &[jni::objects::JValue::Int(change)],
    )?
    .i()
    .map_err(err)
}

/// Convertit les diagnostics des bibliothèques en erreur IPC.
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
use serde::{Deserialize, Serialize};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

// Le lecteur et chaque export ont leur propre thread de rendu, y compris en parallèle.
thread_local! {
    static FRAME_MS: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
    static ADAPTER: std::cell::Cell<Option<gpu::diagnostics::Context>> = const { std::cell::Cell::new(None) };
}

/// Récupère la position avant le dépilage, sans exposer le message ni les chemins de compilation.
fn catch_render<T>(render: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    use std::panic;
    thread_local! {
        static SITE: std::cell::Cell<Option<String>> = const { std::cell::Cell::new(None) };
    }
    static INSTALL: std::sync::Once = std::sync::Once::new();
    INSTALL.call_once(|| {
        let previous = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            // Les autres threads gardent leur gestionnaire habituel.
            let _ = SITE.try_with(|site| {
                if site.take().is_some() {
                    if let Some(at) = info.location() {
                        let path = at.file().replace('\\', "/");
                        let file = path.rsplit_once("src/render/").map_or_else(
                            || path.rsplit('/').next().unwrap_or("unknown"),
                            |(_, file)| file,
                        );
                        let prefix = if path.contains("/wgpu-") { "wgpu/" } else { "" };
                        site.set(Some(format!("{prefix}{file}:{}:{}", at.line(), at.column())));
                    }
                }
            });
            previous(info);
        }));
    });
    let previous_frame = FRAME_MS.take();
    let previous_adapter = ADAPTER.replace(Some(Default::default()));
    let outer = SITE.replace(Some(String::new()));
    let result = panic::catch_unwind(panic::AssertUnwindSafe(render));
    let frame = FRAME_MS.replace(previous_frame);
    let adapter = ADAPTER.replace(previous_adapter);
    let site = SITE.replace(outer).filter(|s| !s.is_empty());
    if let Ok(Err(mut error)) = result {
        if matches!(error.as_str(), "GPU_DEVICE_LOST" | "GPU_SURFACE_ERROR" | "GPU_SUBMISSION_TIMEOUT")
            || (error.starts_with("Renderer ") && !error.contains("\nGraphics "))
        {
            let message = error.clone();
            if let Some(ms) = frame {
                error.push_str(&format!("\nTime {ms} ms"));
            }
            if let Some(context) = adapter {
                context.append(&mut error, &message);
            }
        }
        return Err(error);
    }
    result.unwrap_or_else(|payload| {
        let message = payload
            .downcast_ref::<String>()
            .map(String::as_str)
            .or_else(|| payload.downcast_ref::<&str>().copied())
            .unwrap_or_default();
        let code = if message.starts_with("index out of bounds:") {
            "index_out_of_bounds"
        } else {
            "rust_panic"
        };
        let site = site.as_deref().unwrap_or("unknown:0:0");
        let mut error = format!(
            "Render panic: {code} at {site}\nQC {} {} {}",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH
        );
        if let Some((len, index)) = message
            .strip_prefix("index out of bounds: the len is ")
            .and_then(|s| s.split_once(" but the index is "))
        {
            if let (Ok(len), Ok(index)) = (len.parse::<usize>(), index.parse::<usize>()) {
                error.push_str(&format!("\nLength {len} index {index}"));
            }
        }
        if let Some(ms) = frame {
            error.push_str(&format!("\nTime {ms} ms"));
        }
        if let Some(context) = adapter {
            context.append(&mut error, message);
        }
        log::error!(target: "native_preview", "{error}");
        Err(error)
    })
}

#[derive(Clone, Copy, Deserialize, Debug, Serialize)]
pub struct View {
    size: [u32; 2],
    rect: [f32; 4],
    clip: [f32; 4],
}
#[derive(Deserialize)]
pub struct Request {
    action: String,
    #[serde(default)]
    renderer: gpu::Renderer,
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
    #[serde(default, rename = "auditionSkips")]
    audition_skips: std::collections::VecDeque<[f64; 2]>,
    view: Option<View>,
    captions: Option<Vec<text::Caption>>,
    composition: Option<media::Composition>,
    #[serde(skip)]
    received: Option<tauri::async_runtime::Sender<()>>,
}
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    retry_cpu: bool,
    software: bool,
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
            retry_cpu: self.retry_cpu,
            software: self.software,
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

/// Recherche la puce Intel sans initialiser de moteur de rendu.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn intel_renderer_name() -> Option<String> {
    tauri::async_runtime::spawn_blocking(gpu::intel_name).await.ok().flatten()
}

/// Sonde le pilote logiciel hors du thread d’interface à l’ouverture des réglages.
#[tauri::command]
pub async fn cpu_renderer_available() -> bool {
    #[cfg(target_os = "android")]
    return tauri::async_runtime::spawn_blocking(|| service::call(&service::Task::Cpu) == Ok(vec![1]))
        .await.unwrap_or(false);
    #[cfg(desktop)]
    tauri::async_runtime::spawn_blocking(gpu::cpu_available).await.unwrap_or(false)
}

/// L'éditeur positionne la vue et conserve la propriété de la fenêtre Android.
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_preview(
    window: tauri::WebviewWindow,
    mut request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use tauri::Manager;
    if window.label() != "main" {
        return Err("window".into());
    }
    fonts::init(window.app_handle());
    tauri::async_runtime::spawn_blocking(move || {
        if !request["view"].is_null() {
            let mut view: View = serde_json::from_value(request["view"].take()).map_err(err)?;
            platform::position(Some(&mut view))?;
            request["view"] = serde_json::to_value(view).map_err(err)?;
        }
        use std::sync::atomic::{AtomicU8, Ordering};
        // Une tentative par lecteur, même si plusieurs milliers de statuts sont demandés.
        static ATTEMPT: AtomicU8 = AtomicU8::new(0);
        let stop = request["action"] == "stop";
        let retry = request["retry"] == true;
        if request["action"] == "load" && ATTEMPT.compare_exchange(
            0, 1, Ordering::Relaxed, Ordering::Relaxed,
        ).is_ok() {
            Stability::Opened.report();
        }
        let reply = service::call(&service::Task::Preview(request));
        if stop {
            if !retry {
                ATTEMPT.store(0, Ordering::Relaxed);
            }
            platform::position(None)?;
            return Ok(serde_json::json!({}));
        }
        let status = reply.and_then(|data| serde_json::from_slice::<serde_json::Value>(&data).map_err(err));
        let failed = match &status {
            Ok(data) => data["error"].as_str().is_some_and(|s| !s.is_empty()),
            Err(e) => e != "viewport",
        };
        if failed {
            if ATTEMPT.compare_exchange(1, 2, Ordering::Relaxed, Ordering::Relaxed).is_ok() {
                Stability::Failed.report();
            }
        } else if status.as_ref().is_ok_and(|s| s["presented"].as_u64().unwrap_or(0) > 0)
            && ATTEMPT.compare_exchange(2, 3, Ordering::Relaxed, Ordering::Relaxed).is_ok()
        {
            Stability::Recovered.report();
        }
        status
    }).await.map_err(err)?
}

/// Transporte uniquement les commandes, les références et les statistiques.
#[cfg(desktop)]
#[tauri::command]
pub async fn native_preview(
    window: tauri::WebviewWindow,
    request: Request,
) -> Result<Status, String> {
    let label = window.label().to_owned();
    if !label.starts_with("main") {
        return Err("window".into());
    }
    use tauri::Manager;
    fonts::init(window.app_handle());
    dispatch(label, window, request).await
}

/// Pilote le lecteur dans le processus propriétaire du périphérique graphique.
async fn dispatch(label: String, window: Window, request: Request) -> Result<Status, String> {
    if let Some(view) = &request.view {
        log::info!("preview {label}: {view:?}");
    }
    if request.action == "warm" {
        tauri::async_runtime::spawn_blocking(move || gpu::Gpu::warm(request.renderer));
        return Ok(Status::default());
    }
    if request.action == "stop" {
        // La libération du périphérique peut attendre le thread graphique Windows.
        tauri::async_runtime::spawn_blocking(move || stop(&label))
            .await
            .map_err(err)?;
        return Ok(Status::default());
    }
    let mut request = request;
    // La WebView attend que le lecteur prenne la scène avant d'en publier une autre.
    let mut received = (request.scrub
        || request.view.is_some()
        || matches!(request.action.as_str(), "load" | "paint"))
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
            if request.action == "rebind" {
                return Err("viewport".into());
            }
            let view = request.view.ok_or("viewport")?;
            let renderer = request.renderer;
            let status = Shared::default();
            let data = status.clone();
            let (tx, rx) = mpsc::channel();
            let thread = thread::spawn(move || {
                if let Err(e) = catch_render(|| player::run(window, view, renderer, rx, &data)) {
                    #[cfg(windows)]
                    eprintln!("wgpu: {e}");
                    log::error!("preview init: {e}");
                    let retry = renderer == gpu::Renderer::Auto && gpu::recoverable(&e)
                        && !data.lock().unwrap().software && gpu::cpu_available();
                    let mut status = data.lock().unwrap();
                    status.retry_cpu = retry;
                    status.playing = false;
                    status.error = e;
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

    /// Reproduit un accès hors limites et vérifie que le rendu suivant reste indépendant.
    #[test]
    fn render_panic_location() {
        let empty = Vec::<u32>::new();
        let error = catch_render(|| {
            FRAME_MS.set(Some(55500));
            Ok(empty[0])
        })
        .unwrap_err();
        assert!(error.contains("Length 0 index 0"));
        assert!(error.contains("Time 55500 ms"));
        assert!(error.starts_with("Render panic: index_out_of_bounds at mod.rs:"));
        let error = catch_render::<()>(|| panic!("/Users/private/project.mp4")).unwrap_err();
        assert!(error.starts_with("Render panic: rust_panic at mod.rs:"));
        assert!(!error.contains("private"));
        assert!(!error.contains("Time "));
        assert_eq!(catch_render(|| Ok(42)), Ok(42));
        assert_eq!(
            catch_render::<()>(|| Err("cancel".into())),
            Err("cancel".into())
        );
    }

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
