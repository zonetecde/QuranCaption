use std::collections::HashSet;
use std::fs;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};

use reqwest::header::{ACCEPT, ACCEPT_ENCODING, CONTENT_RANGE, RANGE, USER_AGENT};
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::path_utils;
use tauri::Emitter;

const PROJECT_PACKAGE_VERSION: u32 = 1;
const PROJECT_PACKAGE_MANIFEST: &str = "manifest.json";
const PROJECT_PACKAGE_MAX_ASSETS: usize = 10_000;
const PROJECT_PACKAGE_MAX_MANIFEST_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageAssetInput {
    pub id: i64,
    pub source_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageAsset {
    pub id: i64,
    pub file_name: String,
    pub size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageCustomImageInput {
    pub clip_id: i64,
    pub source_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageCustomImage {
    pub clip_id: i64,
    pub file_name: String,
    pub size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageStyleImageInput {
    pub kind: String,
    pub style_id: String,
    pub source_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageStyleImage {
    pub kind: String,
    pub style_id: String,
    pub file_name: String,
    pub size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageFontInput {
    pub family: String,
    pub source_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageFont {
    pub family: String,
    pub file_name: String,
    pub size: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPackageManifest {
    pub version: u32,
    pub project: serde_json::Value,
    pub assets: Vec<ProjectPackageAsset>,
    #[serde(default)]
    pub custom_images: Vec<ProjectPackageCustomImage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub linked_images: Vec<ProjectPackageStyleImage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fonts: Vec<ProjectPackageFont>,
}

/// Vérifie qu'un nom d'asset ne peut pas sortir du dossier d'extraction.
fn validate_project_package_file_name(file_name: &str) -> Result<(), String> {
    if file_name.is_empty()
        || file_name == "."
        || file_name == ".."
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains(':')
        || file_name
            .chars()
            .any(|character| character == '\0' || character.is_control())
    {
        return Err(format!("Invalid project package asset name: {}", file_name));
    }
    Ok(())
}

/// Valide le manifeste avant toute écriture sur le disque.
fn validate_project_package_manifest(manifest: &ProjectPackageManifest) -> Result<(), String> {
    if manifest.version != PROJECT_PACKAGE_VERSION {
        return Err("Unsupported project package version".to_string());
    }
    if !manifest.project.is_object() {
        return Err("Project package does not contain a project object".to_string());
    }
    let package_file_count = manifest
        .assets
        .len()
        .saturating_add(manifest.custom_images.len())
        .saturating_add(manifest.linked_images.len())
        .saturating_add(manifest.fonts.len());
    if package_file_count > PROJECT_PACKAGE_MAX_ASSETS {
        return Err("Project package contains too many assets".to_string());
    }

    let mut file_names = HashSet::with_capacity(package_file_count);
    let mut asset_ids = HashSet::with_capacity(manifest.assets.len());
    for asset in &manifest.assets {
        validate_project_package_file_name(&asset.file_name)?;
        if !file_names.insert(asset.file_name.as_str()) {
            return Err("Project package contains duplicate asset names".to_string());
        }
        if !asset_ids.insert(asset.id) {
            return Err("Project package contains duplicate asset IDs".to_string());
        }
    }
    let mut custom_image_clip_ids = HashSet::with_capacity(manifest.custom_images.len());
    for custom_image in &manifest.custom_images {
        validate_project_package_file_name(&custom_image.file_name)?;
        if !file_names.insert(custom_image.file_name.as_str()) {
            return Err("Project package contains duplicate asset names".to_string());
        }
        if !custom_image_clip_ids.insert(custom_image.clip_id) {
            return Err("Project package contains duplicate custom image clip IDs".to_string());
        }
    }
    if manifest.linked_images.len() > 1 {
        return Err("Project package contains duplicate style images".to_string());
    }
    for image in &manifest.linked_images {
        validate_project_package_file_name(&image.file_name)?;
        if !file_names.insert(image.file_name.as_str()) {
            return Err("Project package contains duplicate asset names".to_string());
        }
        if image.kind != "style" || image.style_id != "ayah-container-image" {
            return Err("Invalid project package style image metadata".to_string());
        }
    }
    let mut font_families = HashSet::with_capacity(manifest.fonts.len());
    for font in &manifest.fonts {
        validate_project_package_file_name(&font.file_name)?;
        if !file_names.insert(font.file_name.as_str()) {
            return Err("Project package contains duplicate asset names".to_string());
        }
        if !font.family.starts_with("QCImported-") || !font_families.insert(font.family.as_str()) {
            return Err("Invalid project package font metadata".to_string());
        }
    }
    Ok(())
}

/// Construit le chemin temporaire utilisé avant de finaliser un paquet.
fn project_package_temp_path(path: &std::path::Path) -> PathBuf {
    let mut temp_path = path.as_os_str().to_os_string();
    temp_path.push(".part");
    PathBuf::from(temp_path)
}

/// Empaquette un projet JSON et ses fichiers media dans une archive ZIP.
#[tauri::command]
pub fn pack_project_archive(
    destination: String,
    project_json: String,
    assets: Vec<ProjectPackageAssetInput>,
    custom_images: Vec<ProjectPackageCustomImageInput>,
    linked_images: Vec<ProjectPackageStyleImageInput>,
    fonts: Vec<ProjectPackageFontInput>,
) -> Result<(), String> {
    let package_file_count = assets
        .len()
        .saturating_add(custom_images.len())
        .saturating_add(linked_images.len())
        .saturating_add(fonts.len());
    if package_file_count > PROJECT_PACKAGE_MAX_ASSETS {
        return Err("Project package contains too many assets".to_string());
    }

    let project = serde_json::from_str(&project_json)
        .map_err(|error| format!("Invalid project JSON: {}", error))?;
    let mut prepared_assets = Vec::with_capacity(assets.len());
    let mut file_names = HashSet::with_capacity(package_file_count);

    for asset in assets {
        validate_project_package_file_name(&asset.file_name)?;
        if !file_names.insert(asset.file_name.clone()) {
            return Err("Project package contains duplicate asset names".to_string());
        }

        let source_path = path_utils::normalize_existing_path(&asset.source_path);
        let metadata = fs::metadata(&source_path)
            .map_err(|error| format!("Unable to read project asset: {}", error))?;
        if !metadata.is_file() {
            return Err(format!(
                "Project asset is not a file: {}",
                asset.source_path
            ));
        }

        prepared_assets.push((
            source_path,
            ProjectPackageAsset {
                id: asset.id,
                file_name: asset.file_name,
                size: metadata.len(),
            },
        ));
    }

    let mut prepared_custom_images = Vec::with_capacity(custom_images.len());
    for custom_image in custom_images {
        validate_project_package_file_name(&custom_image.file_name)?;
        if !file_names.insert(custom_image.file_name.clone()) {
            return Err("Project package contains duplicate asset names".to_string());
        }

        let source_path = path_utils::normalize_existing_path(&custom_image.source_path);
        let metadata = fs::metadata(&source_path)
            .map_err(|error| format!("Unable to read project custom image: {}", error))?;
        if !metadata.is_file() {
            return Err(format!(
                "Project custom image is not a file: {}",
                custom_image.source_path
            ));
        }

        prepared_custom_images.push((
            source_path,
            ProjectPackageCustomImage {
                clip_id: custom_image.clip_id,
                file_name: custom_image.file_name,
                size: metadata.len(),
            },
        ));
    }

    let mut prepared_style_images = Vec::with_capacity(linked_images.len());
    for style_image in linked_images {
        validate_project_package_file_name(&style_image.file_name)?;
        if !file_names.insert(style_image.file_name.clone()) {
            return Err("Project package contains duplicate asset names".to_string());
        }

        let source_path = path_utils::normalize_existing_path(&style_image.source_path);
        let metadata = fs::metadata(&source_path)
            .map_err(|error| format!("Unable to read project style image: {}", error))?;
        if !metadata.is_file() {
            return Err(format!(
                "Project style image is not a file: {}",
                style_image.source_path
            ));
        }

        prepared_style_images.push((
            source_path,
            ProjectPackageStyleImage {
                kind: style_image.kind,
                style_id: style_image.style_id,
                file_name: style_image.file_name,
                size: metadata.len(),
            },
        ));
    }

    let mut prepared_fonts = Vec::with_capacity(fonts.len());
    for font in fonts {
        validate_project_package_file_name(&font.file_name)?;
        if !file_names.insert(font.file_name.clone()) {
            return Err("Project package contains duplicate asset names".to_string());
        }

        let source_path = path_utils::normalize_existing_path(&font.source_path);
        let metadata = fs::metadata(&source_path)
            .map_err(|error| format!("Unable to read project font: {}", error))?;
        if !metadata.is_file() {
            return Err(format!("Project font is not a file: {}", font.source_path));
        }

        prepared_fonts.push((
            source_path,
            ProjectPackageFont {
                family: font.family,
                file_name: font.file_name,
                size: metadata.len(),
            },
        ));
    }

    let manifest = ProjectPackageManifest {
        version: PROJECT_PACKAGE_VERSION,
        project,
        assets: prepared_assets
            .iter()
            .map(|(_, asset)| asset.clone())
            .collect(),
        custom_images: prepared_custom_images
            .iter()
            .map(|(_, custom_image)| custom_image.clone())
            .collect(),
        linked_images: prepared_style_images
            .iter()
            .map(|(_, style_image)| style_image.clone())
            .collect(),
        fonts: prepared_fonts
            .iter()
            .map(|(_, font)| font.clone())
            .collect(),
    };
    validate_project_package_manifest(&manifest)?;
    let manifest_bytes = serde_json::to_vec(&manifest)
        .map_err(|error| format!("Unable to serialize project package: {}", error))?;
    if manifest_bytes.len() as u64 > PROJECT_PACKAGE_MAX_MANIFEST_BYTES {
        return Err("Project package manifest is too large".to_string());
    }

    let output_path = path_utils::normalize_output_path(&destination);
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let temp_path = project_package_temp_path(&output_path);

    let result = (|| -> Result<(), String> {
        let output = fs::File::create(&temp_path).map_err(|error| error.to_string())?;
        let mut archive = ZipWriter::new(BufWriter::new(output));
        let options =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);

        archive
            .start_file(PROJECT_PACKAGE_MANIFEST, options)
            .map_err(|error| format!("Unable to create project package manifest: {}", error))?;
        archive
            .write_all(&manifest_bytes)
            .map_err(|error| error.to_string())?;

        for (source_path, asset) in &prepared_assets {
            archive
                .start_file(format!("assets/{}", asset.file_name), options)
                .map_err(|error| format!("Unable to add project asset: {}", error))?;
            let mut source =
                BufReader::new(fs::File::open(source_path).map_err(|error| error.to_string())?);
            let copied =
                std::io::copy(&mut source, &mut archive).map_err(|error| error.to_string())?;
            if copied != asset.size {
                return Err(format!(
                    "Project asset changed while it was being packaged: {}",
                    asset.file_name
                ));
            }
        }

        for (source_path, custom_image) in &prepared_custom_images {
            archive
                .start_file(format!("assets/{}", custom_image.file_name), options)
                .map_err(|error| format!("Unable to add project custom image: {}", error))?;
            let mut source =
                BufReader::new(fs::File::open(source_path).map_err(|error| error.to_string())?);
            let copied =
                std::io::copy(&mut source, &mut archive).map_err(|error| error.to_string())?;
            if copied != custom_image.size {
                return Err(format!(
                    "Project custom image changed while it was being packaged: {}",
                    custom_image.file_name
                ));
            }
        }

        for (source_path, style_image) in &prepared_style_images {
            archive
                .start_file(format!("assets/{}", style_image.file_name), options)
                .map_err(|error| format!("Unable to add project style image: {}", error))?;
            let mut source =
                BufReader::new(fs::File::open(source_path).map_err(|error| error.to_string())?);
            let copied =
                std::io::copy(&mut source, &mut archive).map_err(|error| error.to_string())?;
            if copied != style_image.size {
                return Err(format!(
                    "Project style image changed while it was being packaged: {}",
                    style_image.file_name
                ));
            }
        }

        for (source_path, font) in &prepared_fonts {
            archive
                .start_file(format!("fonts/{}", font.file_name), options)
                .map_err(|error| format!("Unable to add project font: {}", error))?;
            let mut source =
                BufReader::new(fs::File::open(source_path).map_err(|error| error.to_string())?);
            let copied =
                std::io::copy(&mut source, &mut archive).map_err(|error| error.to_string())?;
            if copied != font.size {
                return Err(format!(
                    "Project font changed while it was being packaged: {}",
                    font.file_name
                ));
            }
        }

        archive
            .finish()
            .map_err(|error| format!("Unable to finalize project package: {}", error))?;
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(error);
    }

    if output_path.exists() {
        if let Err(error) = fs::remove_file(&output_path) {
            let _ = fs::remove_file(&temp_path);
            return Err(error.to_string());
        }
    }
    if let Err(error) = fs::rename(&temp_path, &output_path) {
        let _ = fs::remove_file(&temp_path);
        return Err(error.to_string());
    }
    Ok(())
}

/// Décompresse un paquet `.qc` dans le dossier d'assets d'un nouveau projet.
#[tauri::command]
pub fn unpack_project_archive(
    source: String,
    destination: String,
) -> Result<ProjectPackageManifest, String> {
    let source_path = path_utils::normalize_existing_path(&source);
    if !source_path.is_file() {
        return Err("Project package file was not found".to_string());
    }

    let destination_path = path_utils::normalize_output_path(&destination);
    if destination_path.exists() {
        return Err("Project package destination already exists".to_string());
    }

    let result = (|| -> Result<ProjectPackageManifest, String> {
        let input = fs::File::open(&source_path).map_err(|error| error.to_string())?;
        let mut archive = ZipArchive::new(BufReader::new(input))
            .map_err(|error| format!("Invalid project package archive: {}", error))?;
        let manifest_length = archive
            .by_name(PROJECT_PACKAGE_MANIFEST)
            .map_err(|error| format!("Project package manifest is missing: {}", error))?
            .size();
        if manifest_length > PROJECT_PACKAGE_MAX_MANIFEST_BYTES {
            return Err("Project package manifest is too large".to_string());
        }

        let mut manifest_bytes = Vec::with_capacity(manifest_length as usize);
        {
            let mut manifest_file = archive
                .by_name(PROJECT_PACKAGE_MANIFEST)
                .map_err(|error| format!("Project package manifest is missing: {}", error))?;
            manifest_file
                .read_to_end(&mut manifest_bytes)
                .map_err(|error| error.to_string())?;
        }
        let manifest: ProjectPackageManifest = serde_json::from_slice(&manifest_bytes)
            .map_err(|error| format!("Invalid project package manifest: {}", error))?;
        validate_project_package_manifest(&manifest)?;

        fs::create_dir_all(&destination_path).map_err(|error| error.to_string())?;
        for asset in &manifest.assets {
            let entry_name = format!("assets/{}", asset.file_name);
            let mut archive_asset = archive.by_name(&entry_name).map_err(|_error| {
                format!("Project package asset is missing: {}", asset.file_name)
            })?;
            if archive_asset.size() != asset.size {
                return Err(format!(
                    "Project package asset size is invalid: {}",
                    asset.file_name
                ));
            }

            let output_path = destination_path.join(&asset.file_name);
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(output_path)
                .map_err(|error| error.to_string())?;
            let copied = std::io::copy(&mut archive_asset, &mut output)
                .map_err(|error| error.to_string())?;
            if copied != asset.size {
                return Err(format!(
                    "Project package asset copy is incomplete: {}",
                    asset.file_name
                ));
            }
            output.flush().map_err(|error| error.to_string())?;
        }

        for custom_image in &manifest.custom_images {
            let entry_name = format!("assets/{}", custom_image.file_name);
            let mut archive_asset = archive.by_name(&entry_name).map_err(|_error| {
                format!(
                    "Project package custom image is missing: {}",
                    custom_image.file_name
                )
            })?;
            if archive_asset.size() != custom_image.size {
                return Err(format!(
                    "Project package custom image size is invalid: {}",
                    custom_image.file_name
                ));
            }

            let output_path = destination_path.join(&custom_image.file_name);
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(output_path)
                .map_err(|error| error.to_string())?;
            let copied = std::io::copy(&mut archive_asset, &mut output)
                .map_err(|error| error.to_string())?;
            if copied != custom_image.size {
                return Err(format!(
                    "Project package custom image copy is incomplete: {}",
                    custom_image.file_name
                ));
            }
            output.flush().map_err(|error| error.to_string())?;
        }

        for style_image in &manifest.linked_images {
            let entry_name = format!("assets/{}", style_image.file_name);
            let mut archive_asset = archive.by_name(&entry_name).map_err(|_error| {
                format!(
                    "Project package style image is missing: {}",
                    style_image.file_name
                )
            })?;
            if archive_asset.size() != style_image.size {
                return Err(format!(
                    "Project package style image size is invalid: {}",
                    style_image.file_name
                ));
            }

            let output_path = destination_path.join(&style_image.file_name);
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(output_path)
                .map_err(|error| error.to_string())?;
            let copied = std::io::copy(&mut archive_asset, &mut output)
                .map_err(|error| error.to_string())?;
            if copied != style_image.size {
                return Err(format!(
                    "Project package style image copy is incomplete: {}",
                    style_image.file_name
                ));
            }
            output.flush().map_err(|error| error.to_string())?;
        }

        let fonts_path = destination_path.join("fonts");
        if !manifest.fonts.is_empty() {
            fs::create_dir_all(&fonts_path).map_err(|error| error.to_string())?;
        }
        for font in &manifest.fonts {
            let entry_name = format!("fonts/{}", font.file_name);
            let mut archive_font = archive
                .by_name(&entry_name)
                .map_err(|_error| format!("Project package font is missing: {}", font.file_name))?;
            if archive_font.size() != font.size {
                return Err(format!(
                    "Project package font size is invalid: {}",
                    font.file_name
                ));
            }

            let output_path = fonts_path.join(&font.file_name);
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(output_path)
                .map_err(|error| error.to_string())?;
            let copied =
                std::io::copy(&mut archive_font, &mut output).map_err(|error| error.to_string())?;
            if copied != font.size {
                return Err(format!(
                    "Project package font copy is incomplete: {}",
                    font.file_name
                ));
            }
            output.flush().map_err(|error| error.to_string())?;
        }

        Ok(manifest)
    })();

    if result.is_err() {
        let _ = fs::remove_dir_all(&destination_path);
    }
    result
}

/// Calcule un pourcentage de copie borné entre 0 et 100.
///
/// @param copied Nombre d'octets déjà copiés.
/// @param total Taille totale du fichier.
/// @returns Pourcentage de progression.
fn copy_progress_percent(copied: u64, total: u64) -> u8 {
    if total == 0 {
        return 100;
    }
    ((copied.saturating_mul(100) / total).min(100)) as u8
}

/// Recherche dans le dossier téléchargements un fichier créé après `start_time`.
#[tauri::command]
pub fn get_new_file_path(start_time: u64, asset_name: &str) -> Result<String, String> {
    let download_path = dirs::download_dir()
        .ok_or_else(|| "Unable to determine download directory".to_string())?
        .to_string_lossy()
        .to_string();

    let entries = fs::read_dir(&download_path)
        .map_err(|e| format!("Unable to read download directory: {}", e))?;
    for entry in entries.flatten() {
        if let Ok(metadata) = entry.metadata() {
            if let Ok(created) = metadata.created() {
                let created_time = created
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|_| "Time went backwards")?
                    .as_millis() as u64;
                if created_time > start_time {
                    let file_path = entry.path();
                    let file_path_str = file_path.to_string_lossy().to_string();
                    let _asset_name_trimmed = asset_name.trim();
                    return Ok(file_path_str);
                }
            }
        }
    }
    Err("Downloaded file not found".to_string())
}

/// Écrit un fichier binaire en créant son dossier parent si nécessaire.
#[tauri::command]
pub fn save_binary_file(path: String, content: Vec<u8>) -> Result<(), String> {
    let path_buf = path_utils::normalize_output_path(&path);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::write(&path_buf, content).map_err(|e| format!("Failed to write file: {}", e))
}

/// Copie un fichier sans charger son contenu en mémoire JS.
#[tauri::command]
pub fn copy_file(source: String, destination: String) -> Result<(), String> {
    let src = path_utils::normalize_output_path(&source);
    let dst = path_utils::normalize_output_path(&destination);
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::copy(&src, &dst).map_err(|e| format!("Failed to copy file: {}", e))?;
    Ok(())
}

/// Copie un fichier par blocs via un fichier temporaire et publie sa progression.
///
/// @param source_path Chemin du fichier source.
/// @param destination_path Chemin final dans les assets du projet.
/// @param copy_request_id Identifiant de corrélation de la copie.
/// @param app_handle Gestionnaire Tauri utilisé pour publier la progression.
/// @returns Chemin final après renommage du fichier temporaire.
#[tauri::command]
pub fn copy_file_with_progress(
    source_path: String,
    destination_path: String,
    copy_request_id: String,
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let source = path_utils::normalize_existing_path(&source_path);
    let destination = path_utils::normalize_output_path(&destination_path);
    if !source.is_file() {
        return Err("Source file not found".to_string());
    }
    if destination.exists() {
        return Err("Destination file already exists".to_string());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    let mut temp_name = destination.as_os_str().to_os_string();
    temp_name.push(".part");
    let temp_path = std::path::PathBuf::from(temp_name);
    let _ = fs::remove_file(&temp_path);

    let result = (|| -> Result<(), String> {
        let total = fs::metadata(&source)
            .map_err(|error| error.to_string())?
            .len();
        let input = fs::File::open(&source).map_err(|error| error.to_string())?;
        let output = fs::File::create(&temp_path).map_err(|error| error.to_string())?;
        let mut reader = BufReader::new(input);
        let mut writer = BufWriter::new(output);
        let mut buffer = vec![0_u8; 256 * 1024];
        let mut copied = 0_u64;
        let mut last_progress = 0_u8;

        let _ = app_handle.emit(
            "batch-file-copy-progress",
            serde_json::json!({
                "copyRequestId": copy_request_id,
                "progress": 0,
                "status": "copying"
            }),
        );
        loop {
            let read = reader
                .read(&mut buffer)
                .map_err(|error| error.to_string())?;
            if read == 0 {
                break;
            }
            writer
                .write_all(&buffer[..read])
                .map_err(|error| error.to_string())?;
            copied += read as u64;
            let progress = copy_progress_percent(copied, total);
            if progress >= last_progress.saturating_add(1) {
                last_progress = progress;
                let _ = app_handle.emit(
                    "batch-file-copy-progress",
                    serde_json::json!({
                        "copyRequestId": copy_request_id,
                        "progress": progress,
                        "status": "copying"
                    }),
                );
            }
        }
        writer.flush().map_err(|error| error.to_string())?;
        fs::rename(&temp_path, &destination).map_err(|error| error.to_string())?;
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Failed to copy file: {}", error));
    }

    let _ = app_handle.emit(
        "batch-file-copy-progress",
        serde_json::json!({
            "copyRequestId": copy_request_id,
            "progress": 100,
            "status": "finished"
        }),
    );
    Ok(destination.to_string_lossy().to_string())
}

/// Écrit un fichier texte en créant son dossier parent si nécessaire.
#[tauri::command]
pub fn save_file(location: String, content: String) -> Result<(), String> {
    let path_buf = path_utils::normalize_output_path(&location);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    fs::write(&path_buf, content).map_err(|e| format!("Failed to write file: {}", e))
}

/// Télécharge un fichier HTTP puis l'écrit de manière asynchrone sur disque.
#[tauri::command]
pub async fn download_file(
    url: String,
    path: String,
    app_handle: tauri::AppHandle,
    download_id: Option<String>,
) -> Result<u64, String> {
    let path_buf = path_utils::normalize_output_path(&path);
    if let Some(parent) = path_buf.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }

    let mut temp_os = path_buf.as_os_str().to_os_string();
    temp_os.push(".part");
    let temp_path = std::path::PathBuf::from(temp_os);
    let _ = tokio::fs::remove_file(&temp_path).await;

    // Pas de timeout total : les longues sourates (>100 Mo) peuvent dépasser
    // n'importe quelle limite fixe sur une connexion lente. On borne uniquement
    // le temps d'inactivité entre deux lectures pour couper une connexion morte
    // sans jamais tuer un téléchargement qui progresse encore.
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    // 5 essais : laisse la place à un fallback « reprise Range échouée →
    // repart d'un GET complet » sans épuiser les tentatives.
    let max_retries = 5usize;
    let mut downloaded = 0u64;
    let mut last_error = String::new();

    // Progression : émise seulement si le caller fournit un `download_id`.
    // `total` reste None quand l'hôte ne renvoie pas de Content-Length (ex. le
    // proxy audio du space, transcodé à la volée) → l'UI affiche alors les Mo
    // téléchargés sans pourcentage.
    let mut total: Option<u64> = None;
    let emit_progress = |downloaded: u64, total: Option<u64>| {
        if let Some(id) = download_id.as_deref() {
            let _ = app_handle.emit(
                "download-progress",
                serde_json::json!({
                    "downloadId": id,
                    "downloaded": downloaded,
                    "total": total,
                }),
            );
        }
    };

    for attempt in 1..=max_retries {
        let mut request = client
            .get(&url)
            .header(USER_AGENT, "QuranCaption/3")
            .header(ACCEPT, "*/*")
            .header(ACCEPT_ENCODING, "identity");

        if downloaded > 0 {
            request = request.header(RANGE, format!("bytes={}-", downloaded));
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(e) => {
                last_error = format!(
                    "Request failed (attempt {}/{}): {}",
                    attempt, max_retries, e
                );
                continue;
            }
        };

        if !response.status().is_success() {
            last_error = format!(
                "HTTP error (attempt {}/{}): {}",
                attempt,
                max_retries,
                response.status()
            );
            // Certains hôtes (miroirs MP3Quran) rejettent une requête Range
            // ouverte (`bytes=N-`) avec 400/416. Dans ce cas on abandonne la
            // reprise partielle et on repart d'un GET complet à l'essai suivant.
            if downloaded > 0 {
                downloaded = 0;
                let _ = tokio::fs::remove_file(&temp_path).await;
            }
            continue;
        }

        if downloaded > 0 && response.status() == reqwest::StatusCode::OK {
            downloaded = 0;
        }

        // Taille totale : Content-Length sur un 200 complet, ou le total après
        // le `/` d'un Content-Range sur une reprise 206. Absente sinon.
        if total.is_none() {
            total = if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
                response
                    .headers()
                    .get(CONTENT_RANGE)
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.rsplit('/').next())
                    .and_then(|value| value.trim().parse::<u64>().ok())
            } else {
                response.content_length().map(|len| downloaded + len)
            };
        }
        emit_progress(downloaded, total);

        let mut file = if downloaded == 0 {
            tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&temp_path)
                .await
                .map_err(|e| format!("Failed to open temp file: {}", e))?
        } else {
            tokio::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&temp_path)
                .await
                .map_err(|e| format!("Failed to open temp file: {}", e))?
        };

        let mut response = response;
        let mut request_completed = false;
        let mut last_emit = Instant::now();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    file.write_all(&chunk)
                        .await
                        .map_err(|e| format!("Failed to write file: {}", e))?;
                    downloaded += chunk.len() as u64;
                    // Throttle : au plus ~5 events/s pour ne pas noyer le front.
                    if last_emit.elapsed() >= Duration::from_millis(200) {
                        emit_progress(downloaded, total);
                        last_emit = Instant::now();
                    }
                }
                Ok(None) => {
                    file.flush()
                        .await
                        .map_err(|e| format!("Failed to flush file: {}", e))?;
                    emit_progress(downloaded, total.or(Some(downloaded)));
                    request_completed = true;
                    break;
                }
                Err(e) => {
                    last_error = format!(
                        "Failed to read response (attempt {}/{}): {}",
                        attempt, max_retries, e
                    );
                    break;
                }
            }
        }

        if request_completed {
            tokio::fs::rename(&temp_path, &path_buf)
                .await
                .map_err(|e| format!("Failed to finalize file: {}", e))?;
            return Ok(downloaded);
        }
    }

    let _ = tokio::fs::remove_file(&temp_path).await;
    if last_error.is_empty() {
        Err("Download failed after retries".to_string())
    } else {
        Err(last_error)
    }
}

/// Supprime un fichier existant.
#[tauri::command]
pub fn delete_file(path: String) -> Result<(), String> {
    let path_buf = path_utils::normalize_existing_path(&path);
    let token = super::export_media::begin_media_removal(path)?;
    let result = fs::remove_file(path_buf).map_err(|e| format!("Failed to delete file: {}", e));
    super::export_media::end_media_removal(token);
    result
}

/// Effectue une requête HTTP GET et renvoie le code de statut.
#[tauri::command]
pub async fn send_http_get(url: String) -> Result<u16, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "QuranCaption/3")
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {}", e))?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(format!("HTTP error: {}", status));
    }
    Ok(status)
}

/// Effectue une requête HTTP GET et renvoie le corps de la réponse.
#[tauri::command]
pub async fn send_http_text(url: String) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "QuranCaption/3")
        .header(ACCEPT, "application/json,text/plain,*/*")
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {}", e))?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(format!("HTTP error: {}", status));
    }

    response
        .text()
        .await
        .map_err(|e| format!("Failed to read HTTP response body: {}", e))
}

/// Déplace un fichier avec fallback copy+delete sur erreur cross-device.
#[tauri::command]
pub fn move_file(source: String, destination: String) -> Result<(), String> {
    let source_path = path_utils::normalize_existing_path(&source);
    let dest_path = path_utils::normalize_output_path(&destination);

    if dest_path.exists() {
        std::fs::remove_file(&dest_path).map_err(|e| e.to_string())?;
    }

    match std::fs::rename(&source_path, &dest_path) {
        Ok(()) => Ok(()),
        Err(e) => {
            if e.raw_os_error() == Some(17) || e.raw_os_error() == Some(18) {
                std::fs::copy(&source_path, &dest_path).map_err(|e| e.to_string())?;
                std::fs::remove_file(&source_path).map_err(|e| e.to_string())?;
                Ok(())
            } else {
                Err(e.to_string())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{copy_progress_percent, delete_file};
    use crate::commands::export_media;

    /// Une suppression réelle reste bloquée en file et pendant le rendu, puis réussit.
    #[test]
    fn delete_waits_for_export_reader() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("voix.wav");
        let path = file.display().to_string();
        std::fs::write(&file, b"audio").unwrap();
        let id = "delete_waits_for_export_reader";
        export_media::reserve_export_media(
            id.into(),
            vec![path.clone()],
            root.path().join("video.mp4").display().to_string(),
        )
        .unwrap();
        assert_eq!(delete_file(path.clone()).unwrap_err(), "MEDIA_IN_USE");
        export_media::start(id).unwrap();
        export_media::release_export_media(id.into());
        assert_eq!(delete_file(path.clone()).unwrap_err(), "MEDIA_IN_USE");
        assert_eq!(std::fs::read(&file).unwrap(), b"audio");
        export_media::finished(id);
        delete_file(path).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn copy_progress_is_bounded() {
        assert_eq!(copy_progress_percent(0, 10), 0);
        assert_eq!(copy_progress_percent(5, 10), 50);
        assert_eq!(copy_progress_percent(20, 10), 100);
        assert_eq!(copy_progress_percent(0, 0), 100);
    }
}
