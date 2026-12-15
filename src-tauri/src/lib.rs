//! Entrypoint de la bibliothèque Tauri QuranCaption.
//!
//! Cette unité reste volontairement mince: elle déclare les modules de domaine
//! puis délègue l'exécution à `app::run()`.

// Tauri ne lie son manifeste Common Controls v6 qu'aux binaires applicatifs.
// Le lanceur de tests de la bibliothèque est lui aussi un exécutable MSVC.
#[cfg(all(test, windows, target_env = "msvc"))]
#[link(name = "resource.lib", kind = "static", modifiers = "-bundle,+verbatim")]
extern "C" {}

mod ai;
#[cfg(any(target_os = "android", test))]
mod android;
mod app;
mod auth;
mod binaries;
mod exports;
mod integrations;
mod media;
mod path_utils;
mod quran_resources;
#[cfg(all(feature = "native-preview", any(windows, target_os = "macos", target_os = "android")))]
mod render;
mod segmentation;
mod storage;
mod utils;

/// Lance l'application Tauri.
pub fn run() {
    app::run();
}
