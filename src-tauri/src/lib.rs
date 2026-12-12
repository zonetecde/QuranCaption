//! Entrypoint de la bibliothèque Tauri QuranCaption.
//!
//! Cette unité reste volontairement mince: elle déclare les modules de domaine
//! puis délègue l'exécution à `app::run()`.

#[cfg(all(feature = "native-preview", target_os = "android"))]
mod native_preview;
mod app;
mod binaries;
mod commands;

mod path_utils;
mod segmentation;
mod utils;

/// Lance l'application Tauri.
pub fn run() {
    app::run();
}
