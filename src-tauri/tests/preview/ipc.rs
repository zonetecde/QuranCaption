//! Mesure locale du trajet WebView2 → commande Tauri → lecteur → WebView2.
use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

/// Témoin de la taille et du chemin de lecture avant l'ajout de la géométrie.
#[derive(Serialize)]
struct Clock {
    error: String,
    time: f64,
    duration: f64,
    playing: bool,
    presented: u32,
}

/// Lit le même verrou que native_preview avec les seuls champs de l'ancienne réponse.
#[tauri::command]
async fn clock_only(window: Window, request: Request) -> Clock {
    assert_eq!(request.action, "status");
    let workers = ACTIVE.lock().unwrap();
    let state = workers[window.label()].status.lock().unwrap();
    Clock {
        error: state.error.clone(),
        time: state.time,
        duration: state.duration,
        playing: state.playing,
        presented: state.presented,
    }
}

/// Termine la boucle d'événements sans quitter le processus de test.
#[tauri::command]
fn report(app: tauri::AppHandle, result: String, success: bool) {
    println!("WebView2 {result}");
    app.state::<Arc<AtomicBool>>()
        .store(success, Ordering::Release);
    app.exit(0);
}

/// Lance une fenêtre locale cachée, sans session utilisateur, serveur HTTP ou fichier projet.
#[test]
#[ignore = "Nécessite WebView2 et un adaptateur wgpu"]
fn preview_ipc_cost() {
    let dir = tempfile::tempdir().unwrap();
    let profile = dir.path().to_owned();
    let passed = Arc::new(AtomicBool::new(false));
    let app = tauri::Builder::default()
        .manage(passed.clone())
        .any_thread()
        .invoke_handler(tauri::generate_handler![native_preview, clock_only, report, cpu_renderer_available])
        .setup(move |app| {
            let window =
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                    .data_directory(profile)
                    .inner_size(640., 360.)
                    .visible(false)
                    .build()?;
            prepare(&window)?;
            let handle = window.app_handle().clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_secs(60));
                handle.exit(2);
            });
            Ok(())
        })
        .build(tauri::generate_context!("tests/preview/tauri.conf.json"))
        .unwrap();
    app.run_return(|_, _| {});
    assert!(
        passed.load(Ordering::Acquire),
        "WebView2 benchmark failed or timed out"
    );
}
