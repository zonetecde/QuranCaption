pub mod explorer;
pub mod files;
pub mod http;
pub mod project_archive;

/// Racine des données internes, partagée avec le chemin V4 de l'interface.
pub(crate) fn v4_dir(app: &tauri::AppHandle) -> tauri::Result<std::path::PathBuf> {
    use tauri::Manager;
    app.path().app_data_dir().map(|dir| dir.join("v4"))
}
