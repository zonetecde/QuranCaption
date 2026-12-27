use std::collections::HashSet;
use std::fs;
use std::io::{BufReader, BufWriter, Read, Write};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::utils::path;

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

/// Empaquette un projet JSON et ses fichiers media dans une archive ZIP.
#[tauri::command]
pub fn pack_project_archive(
    destination: String,
    overwrite: Option<bool>,
    project_json: String,
    assets: Vec<ProjectPackageAssetInput>,
    linked_images: Vec<ProjectPackageStyleImageInput>,
    fonts: Vec<ProjectPackageFontInput>,
) -> Result<(), String> {
    let package_file_count = assets
        .len()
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

        let source_path = path::normalize_existing_path(&asset.source_path);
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

    let mut prepared_style_images = Vec::with_capacity(linked_images.len());
    for style_image in linked_images {
        validate_project_package_file_name(&style_image.file_name)?;
        if !file_names.insert(style_image.file_name.clone()) {
            return Err("Project package contains duplicate asset names".to_string());
        }

        let source_path = path::normalize_existing_path(&style_image.source_path);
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

        let source_path = path::normalize_existing_path(&font.source_path);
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

    let output_path = path::normalize_output_path(&destination);
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let mut temporary =
        tempfile::NamedTempFile::new_in(output_path.parent().unwrap_or(std::path::Path::new(".")))
            .map_err(|error| error.to_string())?;
    {
        let output = temporary.as_file_mut();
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
            .map_err(|error| error.to_string())?
            .flush()
            .map_err(|error| error.to_string())?;
    }
    super::files::publish_export(temporary, &output_path, overwrite.unwrap_or(false))
}

/// Lit uniquement les documents JSON de l’archive choisie, sans extraire ses chemins.
#[tauri::command]
pub async fn legacy_projects(source: String, index: Option<usize>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let input = fs::File::open(path::normalize_existing_path(&source)).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(BufReader::new(input)).map_err(|e| e.to_string())?;
        if archive.len() > PROJECT_PACKAGE_MAX_ASSETS {
            return Err("ZIP".into());
        }
        let mut result = Vec::new();
        let mut size = 0u64;
        for i in 0..archive.len() {
            if index.is_some_and(|n| n != i) {
                continue;
            }
            let entry = archive.by_index(i).map_err(|e| e.to_string())?;
            if !entry.is_file() || !entry.name().map_err(|e| e.to_string())?.to_ascii_lowercase().ends_with(".json") {
                continue;
            }
            size = size.saturating_add(entry.size());
            if entry.enclosed_name().is_none() || entry.is_symlink()
                || entry.size() > PROJECT_PACKAGE_MAX_MANIFEST_BYTES || size > 2_147_483_648 {
                return Err("ZIP".into());
            }
            if index.is_some() {
                let mut text = String::new();
                entry.take(PROJECT_PACKAGE_MAX_MANIFEST_BYTES + 1).read_to_string(&mut text)
                    .map_err(|e| e.to_string())?;
                if text.len() as u64 > PROJECT_PACKAGE_MAX_MANIFEST_BYTES {
                    return Err("ZIP".into());
                }
                result.push(text);
            } else {
                result.push(i.to_string());
            }
        }
        Ok(result)
    }).await.map_err(|e| e.to_string())?
}

/// Décompresse un paquet `.qc` dans le dossier d'assets d'un nouveau projet.
#[tauri::command]
pub fn unpack_project_archive(
    source: String,
    destination: String,
) -> Result<ProjectPackageManifest, String> {
    let source_path = path::normalize_existing_path(&source);
    if !source_path.is_file() {
        return Err("Project package file was not found".to_string());
    }

    let destination_path = path::normalize_output_path(&destination);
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Un ZIP historique peut contenir des homonymes mais aucun chemin sortant.
    #[tokio::test]
    async fn legacy_zip_reads_by_index_without_extracting() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("projects.zip");
        let path = archive.to_string_lossy().into_owned();
        for last in ["b/1.json", "../1.json"] {
            let mut zip = ZipWriter::new(fs::File::create(&archive).unwrap());
            for name in ["a/1.json", "notes.txt", last] {
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
                zip.write_all(name.as_bytes()).unwrap();
            }
            zip.finish().unwrap();
            let list = legacy_projects(path.clone(), None).await;
            if last.starts_with("..") {
                assert!(list.is_err());
            } else {
                assert_eq!(list.unwrap(), ["0", "2"]);
                assert_eq!(legacy_projects(path.clone(), Some(2)).await.unwrap(), [last]);
            }
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    /// Contrôle les chemins Unicode dans le manifeste, le ZIP et le dossier de sortie.
    #[test]
    fn unicode_archive_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("إلقاء.wav");
        fs::write(&source, b"audio").unwrap();
        let archive = dir
            .path()
            .join("Récitation.qcp")
            .to_string_lossy()
            .into_owned();
        let output = dir.path().join("Déballé");
        let project = serde_json::json!({"type": "speech", "title": "خطبة"});
        pack_project_archive(
            archive.clone(),
            None,
            project.to_string(),
            vec![ProjectPackageAssetInput {
                id: 7,
                source_path: source.to_string_lossy().into_owned(),
                file_name: "صوت.wav".into(),
            }],
            vec![],
            vec![],
        )
        .unwrap();
        let saved = fs::read(&archive).unwrap();
        assert_eq!(
            pack_project_archive(
                archive.clone(),
                None,
                project.to_string(),
                vec![],
                vec![],
                vec![]
            )
            .unwrap_err(),
            "EXPORT_EXISTS"
        );
        assert!(pack_project_archive(
            archive.clone(),
            Some(true),
            "invalid".into(),
            vec![],
            vec![],
            vec![]
        )
        .is_err());
        assert_eq!(fs::read(&archive).unwrap(), saved);
        let manifest =
            unpack_project_archive(archive, output.to_string_lossy().into_owned()).unwrap();
        assert_eq!(manifest.project, project);
        assert_eq!(manifest.assets[0].id, 7);
        assert_eq!(fs::read(output.join("صوت.wav")).unwrap(), b"audio");
    }

    /// Un manifeste invalide est refusé avant toute extraction.
    #[test]
    fn rejects_invalid_archive_manifest() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("invalid.qcp");
        let output = dir.path().join("extracted");
        let mut zip = ZipWriter::new(fs::File::create(&archive).unwrap());
        zip.start_file(PROJECT_PACKAGE_MANIFEST, SimpleFileOptions::default())
            .unwrap();
        zip.write_all(
            br#"{"version":1,"project":{},"assets":[{"id":7,"fileName":"../file","size":1}]}"#,
        )
        .unwrap();
        zip.finish().unwrap();
        let error = unpack_project_archive(
            archive.to_string_lossy().into_owned(),
            output.to_string_lossy().into_owned(),
        )
        .unwrap_err();
        assert!(
            error.contains("Invalid project package asset name"),
            "{error}"
        );
        assert!(!output.exists());
    }
}
