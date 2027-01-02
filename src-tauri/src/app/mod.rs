#[cfg(desktop)]
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::Manager;
use tauri_plugin_log::{Target, TargetKind};

use crate::binaries;

mod invoke;
#[cfg(any(desktop, target_os = "android"))]
pub(crate) mod crashes;
#[cfg(desktop)]
mod screenshot;
mod updater;

#[cfg(desktop)]
static NEXT_WINDOW_ID: AtomicU64 = AtomicU64::new(1);

#[cfg(desktop)]
/// Indique si le second lancement correspond à un deep link Quran Caption.
fn is_deep_link_launch(argv: &[String]) -> bool {
    argv.iter()
        .any(|arg| arg.to_ascii_lowercase().starts_with("qurancaption://"))
}

#[cfg(desktop)]
/// Ouvre une nouvelle fenêtre principale en réutilisant la configuration Tauri existante.
fn open_additional_window(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Some(base_config) = app.config().app.windows.first() else {
            return;
        };
        let mut config = base_config.clone();
        config.label = format!("main{}", NEXT_WINDOW_ID.fetch_add(1, Ordering::Relaxed));

        if let Ok(builder) = tauri::WebviewWindowBuilder::from_config(&app, &config) {
            if let Ok(window) = builder.build() {
                #[cfg(all(feature = "native-preview", any(windows, target_os = "macos")))]
                let _ = crate::render::prepare(&window);
            }
        }
    });
}

/// Construit et lance l'application Tauri avec plugins, setup et commandes IPC.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    if crashes::desktop::monitor_launch() {
        return;
    }
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = if cfg!(debug_assertions) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // Le plugin deep-link traite déjà le callback avant cette closure.
            if !is_deep_link_launch(&argv) {
                open_additional_window(app);
            }
        }))
    };
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_process::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_android_media::init());
    let builder = invoke::register_invoke_handler(builder);

    let builder = builder
        .on_page_load(|view, payload| {
            #[cfg(all(target_os = "linux", feature = "linux-ci"))]
            if payload.event() == tauri::webview::PageLoadEvent::Finished && view.label() == "main" {
                crate::render::linux::check_bundle(view);
            }
            #[cfg(all(target_os = "macos", feature = "macos-ci"))]
            if payload.event() == tauri::webview::PageLoadEvent::Finished && view.label() == "main"
            {
                crate::render::macos::check_bundle(view);
            }
            // Un rechargement complet de la WebView peut contourner le démontage Svelte.
            if payload.event() == tauri::webview::PageLoadEvent::Started
                && view.label().starts_with("main")
            {
                crate::segmentation::operation::cancel_window(view.label());
                #[cfg(all(feature = "native-preview", desktop))]
                {
                    let label = view.label().to_owned();
                    std::thread::spawn(move || crate::render::stop(&label));
                }
            }
        })
        .on_window_event(|window, event| {
            #[cfg(all(feature = "native-preview", target_os = "android"))]
            if matches!(event, tauri::WindowEvent::Suspended | tauri::WindowEvent::Resumed) {
                crate::render::export::BACKGROUND.store(
                    matches!(event, tauri::WindowEvent::Suspended),
                    std::sync::atomic::Ordering::Release,
                );
            }
            if matches!(event, tauri::WindowEvent::Destroyed) && window.label().starts_with("main")
            {
                crate::segmentation::operation::cancel_window(window.label());
                #[cfg(all(feature = "native-preview", any(desktop, target_os = "android")))]
                {
                    let label = window.label().to_owned();
                    std::thread::spawn(move || crate::render::stop(&label));
                }
            }
        });
    builder
        .setup(|app| {
            #[cfg(desktop)]
            crashes::desktop::start();
            #[cfg(all(feature = "native-preview", any(windows, target_os = "macos")))]
            if let Some(window) = app.get_webview_window("main") {
                crate::render::prepare(&window)?;
            }
            #[cfg(target_os = "android")]
            crate::android::media::initialize_ffmpeg(app.handle().clone())
                .map_err(std::io::Error::other)?;

            // Initialisation de la résolution des binaires embarqués.
            if let Ok(resource_dir) = app.path().resource_dir() {
                binaries::init_resource_dir(resource_dir);
            }
            #[cfg(windows)]
            binaries::managed::init(app.handle());
            #[cfg(any(all(any(windows, target_os="linux"), target_arch = "x86_64"), target_os="macos", target_os="android"))]
            tauri::async_runtime::spawn(crate::segmentation::resources::initialize_recitation_engine(app.handle().clone()));

            // Initialisation du plugin updater (desktop uniquement).
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            // Activation du logging Tauri en debug pour faciliter le diagnostic local.
            #[cfg(target_os = "macos")]
            if !cfg!(debug_assertions) {
                use tauri_plugin_log::RotationStrategy;
                let start = std::time::Instant::now();
                // Les erreurs des décodeurs peuvent contenir des chemins de projets personnels.
                let paths = regex::Regex::new(r"/(?:Users|Volumes|private|var)/[^\r\n]+")?;
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .filter(|m| {
                            m.target().contains("native_preview")
                                || m.target().ends_with("::render::gpu")
                                || m.target().ends_with("::render::player")
                                || (m.target().ends_with("::render") && m.level() <= log::Level::Warn)
                                || (m.target().starts_with("wgpu") && m.level() <= log::Level::Warn)
                        })
                        .format(move |out, message, record| {
                            let text = message.to_string();
                            out.finish(format_args!(
                                "[+{:.3}s] [{}] [{}] {}",
                                start.elapsed().as_secs_f64(),
                                record.level(),
                                record.target(),
                                paths.replace_all(&text, "<path>")
                            ));
                        })
                        .max_file_size(2_000_000)
                        .rotation_strategy(RotationStrategy::KeepOne)
                        .targets([Target::new(TargetKind::Folder {
                            path: crate::storage::v4_dir(app.handle())?.join("logs"),
                            file_name: Some("video".into()),
                        })])
                        .build(),
                )?;
                log::info!(target: "native_preview", "Quran Caption {} macOS {} {} ({}) build={}",
                    env!("CARGO_PKG_VERSION"), std::env::consts::ARCH,
                    std::process::Command::new("/usr/bin/sw_vers").arg("-productVersion").output()
                        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned()).unwrap_or_default(),
                    app.config().identifier, option_env!("GITHUB_SHA").unwrap_or("local"));
            }
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .level_for("wgpu_hal", log::LevelFilter::Warn)
                        .targets([
                            Target::new(TargetKind::Stdout),
                            Target::new(TargetKind::Folder {
                                path: crate::storage::v4_dir(app.handle())?.join("logs"),
                                file_name: None,
                            }),
                        ])
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
