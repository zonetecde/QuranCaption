//! Laisse WKWebView gérer les contrôles et les événements au-dessus de la vidéo Metal.

use super::{err, Window};
use objc2::{rc::Retained, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSAutoresizingMaskOptions, NSView, NSWindowOrderingMode};
use std::sync::mpsc;
use wgpu::rwh::{
    AppKitWindowHandle, DisplayHandle, HandleError, HasDisplayHandle, HasWindowHandle, WindowHandle,
};

/// La surface wgpu conserve ce propriétaire jusqu'à la libération de la couche Metal.
/// Seul le thread AppKit manipule la référence forte à NSView.
struct VideoView {
    window: Window,
    address: usize,
}

impl HasWindowHandle for VideoView {
    /// Emprunte la vue tant que la surface est propriétaire de sa référence forte.
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        MainThreadMarker::new().ok_or(HandleError::Unavailable)?;
        let ptr = std::ptr::NonNull::new(self.address as *mut _).ok_or(HandleError::Unavailable)?;
        // La référence issue de into_raw n'est libérée que dans Drop.
        Ok(unsafe { WindowHandle::borrow_raw(AppKitWindowHandle::new(ptr).into()) })
    }
}

impl HasDisplayHandle for VideoView {
    /// Décrit l'affichage AppKit sans transporter de pointeur d'écran.
    fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
        Ok(DisplayHandle::appkit())
    }
}

impl Drop for VideoView {
    /// Retire la vue du projet précédent même lors d'un changement d'onglet.
    fn drop(&mut self) {
        let address = self.address;
        let _ = self.window.run_on_main_thread(move || unsafe {
            // Le propriétaire est unique, cette opération équilibre exactement into_raw.
            if let Some(view) = Retained::from_raw(address as *mut NSView) {
                view.removeFromSuperview();
            }
        });
    }
}

/// Construit la surface sur le thread AppKit. La demande d'adaptateur et le rendu
/// restent sur le thread du lecteur pour ne pas bloquer les interactions Svelte.
pub(super) fn surface(
    instance: &wgpu::Instance,
    window: &Window,
) -> Result<wgpu::Surface<'static>, String> {
    let (tx, rx) = mpsc::channel();
    let instance = instance.clone();
    let owner = window.clone();
    window
        .with_webview(move |webview| {
            let result = (|| {
                let mtm = MainThreadMarker::new().ok_or("AppKit thread")?;
                // Tauri fournit un WKWebView valide (sous-classe de NSView) pendant ce rappel.
                let view = unsafe {
                    let web = &*webview.inner().cast::<NSView>();
                    let parent = web.superview().ok_or("WKWebView parent")?;
                    let view = NSView::initWithFrame(NSView::alloc(mtm), web.frame());
                    view.setAutoresizingMask(
                        NSAutoresizingMaskOptions::ViewWidthSizable
                            | NSAutoresizingMaskOptions::ViewHeightSizable,
                    );
                    parent.addSubview_positioned_relativeTo(
                        &view,
                        NSWindowOrderingMode::Below,
                        Some(web),
                    );
                    view
                };
                let target = VideoView {
                    window: owner,
                    address: Retained::into_raw(view) as usize,
                };
                instance.create_surface(target).map_err(err)
            })();
            let _ = tx.send(result);
        })
        .map_err(err)?;
    rx.recv_timeout(super::Duration::from_secs(10))
        .map_err(err)?
}

/// Pilote les commandes IPC du DMG de test dans sa vraie WKWebView, uniquement dans Actions.
#[cfg(feature = "macos-ci")]
pub(crate) fn check_bundle(view: &tauri::Webview) {
    use tauri::{Listener, Manager};
    let Ok(dir) = std::env::var("QC_V4_SMOKE") else {
        return;
    };
    let app = view.app_handle().clone();
    let main = view.clone();
    app.once("qc-macos-frame", move |_| {
        // Échantillonne uniquement notre fenêtre, après composition AppKit et WKWebView.
        let _ = main.with_webview(|web| {
            use core_graphics::{display::CGRectNull, window::*};
            // Le pointeur de Tauri est valide pendant ce rappel sur le thread AppKit.
            let (id, bounds) = unsafe {
                let Some(window) = web.ns_window().cast::<objc2_app_kit::NSWindow>().as_ref()
                else {
                    return;
                };
                (window.windowNumber() as u32, CGRectNull)
            };
            let Some(frame) = create_image(
                bounds,
                kCGWindowListOptionIncludingWindow,
                id,
                kCGWindowImageBoundsIgnoreFraming | kCGWindowImageNominalResolution,
            ) else {
                return;
            };
            if frame.bits_per_pixel() == 32 && frame.width() >= 640 && frame.height() >= 360 {
                let data = frame.data();
                let samples = [(65, 65), (580, 40)].map(|(x, y)| {
                    let i = y * frame.bytes_per_row() + x * 4;
                    &data.bytes()[i..i + 4]
                });
                println!("QC_MAC_FRAME {samples:?}");
            }
        });
    });
    app.clone().once("qc-macos-result", move |event| {
        let report = event.payload();
        println!("QC_MAC_RESULT {report}");
        let result = serde_json::from_str::<serde_json::Value>(report).unwrap_or_default();
        app.exit(if result["error"] == "" { 0 } else { 1 });
    });
    let args = serde_json::json!({
        "dir": dir,
        "metal": std::env::var("QC_METAL").as_deref() == Ok("1"),
        "audio": std::env::var("QC_AUDIO").as_deref() == Ok("1"),
    });
    let script = include_str!("../../../tests/macos/preview.js")
        .trim()
        .trim_end_matches(';');
    if let Err(e) = view.eval(format!("({script})({args});")) {
        eprintln!("WKWebView: {e}");
        view.app_handle().exit(1);
    }
}

/// Vérifie aussi la génération Metal sur les VM dépourvues de périphérique graphique.
#[test]
fn translate_shaders_to_metal() {
    for (source, expected) in [
        (include_str!("shaders/scene.wgsl"), &["vs", "fs", "blur_single"][..]),
        (include_str!("shaders/media.wgsl"), &["vs", "fs", "overlay"][..]),
        (include_str!("shaders/screen.wgsl"), &["vs", "glyph", "halo", "fxArchive"][..]),
        (include_str!("shaders/yuv.wgsl"), &["convert"][..]),
        (include_str!("shaders/text.wgsl"), &["vertex", "fragment"][..]),
    ] {
        let shader = naga::front::wgsl::parse_str(source).unwrap();
        let info = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&shader)
        .unwrap();
        // wgpu-hal cible Metal 3.0 sous Ventura. Garder aussi la vérification de base.
        for lang_version in [(1, 0), (3, 0)] {
            let options = naga::back::msl::Options { lang_version, ..Default::default() };
            let (_, translated) =
                naga::back::msl::write_string(&shader, &info, &options, &Default::default()).unwrap();
            assert_eq!(translated.entry_point_names.len(), shader.entry_points.len());
            for function in translated.entry_point_names {
                function.unwrap();
            }
        }
        for name in expected {
            assert!(shader.entry_points.iter().any(|entry| entry.name == *name));
        }
    }
}
