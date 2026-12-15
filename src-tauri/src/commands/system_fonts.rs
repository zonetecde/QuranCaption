use std::collections::HashSet;
use std::fs;
use std::path::Path;
#[cfg(desktop)]
use std::path::PathBuf;

#[cfg(desktop)]
use font_kit::file_type::FileType;
#[cfg(desktop)]
use font_kit::font::Font;
#[cfg(desktop)]
use font_kit::handle::Handle;
#[cfg(desktop)]
use font_kit::properties::Style;
#[cfg(desktop)]
use font_kit::source::SystemSource;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFontSource {
    pub family: String,
    pub source_family: String,
    pub full_name: String,
    pub postscript_name: Option<String>,
    pub path: String,
    pub font_index: u32,
    pub format: Option<String>,
    pub font_weight: u16,
    pub font_weight_range: Option<String>,
    pub font_style: String,
}

/// Retourne les familles de polices installées dans les dossiers système Android.
#[tauri::command]
#[cfg(target_os = "android")]
pub fn get_system_fonts() -> Result<Vec<String>, String> {
    let mut families = HashSet::new();
    for directory in [
        "/system/fonts",
        "/product/fonts",
        "/system_ext/fonts",
        "/vendor/fonts",
        "/data/fonts",
    ] {
        collect_android_font_families(Path::new(directory), &mut families);
    }

    let mut families: Vec<String> = families.into_iter().collect();
    families.sort();
    Ok(families)
}

/// Parcourt un dossier Android et collecte les familles déclarées par chaque fichier de police.
///
/// @param directory Dossier de polices à parcourir.
/// @param families Ensemble des familles déjà trouvées.
/// @returns Rien.
#[cfg(target_os = "android")]
fn collect_android_font_families(directory: &Path, families: &mut HashSet<String>) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_android_font_families(&path, families);
        } else if is_android_font_path(&path) {
            collect_font_file_families(&path, families);
        }
    }
}

/// Lit les métadonnées OpenType d'un fichier et ajoute ses noms de famille.
///
/// @param path Fichier de police Android.
/// @param families Ensemble des familles déjà trouvées.
/// @returns Rien.
#[cfg(target_os = "android")]
fn collect_font_file_families(path: &Path, families: &mut HashSet<String>) {
    let Ok(data) = fs::read(path) else {
        return;
    };
    let face_count = ttf_parser::fonts_in_collection(&data).unwrap_or(1);

    for face_index in 0..face_count {
        let Ok(face) = ttf_parser::Face::parse(&data, face_index) else {
            continue;
        };
        families.extend(font_face_family_names(&face));
    }
}

/// Retourne les noms de famille CSS déclarés par une face OpenType.
///
/// @param face Face de police analysée.
/// @returns Noms typographiques, ou anciens noms de famille en repli.
#[cfg(any(windows, target_os = "android"))]
fn font_face_family_names(face: &ttf_parser::Face<'_>) -> Vec<String> {
    let mut legacy_families = Vec::new();
    let mut typographic_families = Vec::new();

    for name in face.names() {
        let Some(value) = name.to_string() else {
            continue;
        };
        let value = value.trim();
        if value.is_empty() {
            continue;
        }

        if name.name_id == ttf_parser::name_id::TYPOGRAPHIC_FAMILY {
            typographic_families.push(value.to_string());
        } else if name.name_id == ttf_parser::name_id::FAMILY {
            legacy_families.push(value.to_string());
        }
    }

    if typographic_families.is_empty() {
        legacy_families
    } else {
        typographic_families
    }
}

/// Retourne la première valeur Unicode d'un champ de nom OpenType.
///
/// @param face Face de police analysée.
/// @param name_id Identifiant OpenType du champ demandé.
/// @returns Nom décodé lorsqu'il existe.
#[cfg(any(windows, target_os = "android"))]
fn font_face_name(face: &ttf_parser::Face<'_>, name_id: u16) -> Option<String> {
    face.names()
        .into_iter()
        .filter(|name| name.name_id == name_id)
        .find_map(|name| name.to_string())
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
}

/// Indique si un chemin Android correspond à un format de police OpenType pris en charge.
///
/// @param path Chemin à vérifier.
/// @returns `true` pour une police TTF, TTC, OTF ou OTC.
#[cfg(target_os = "android")]
fn is_android_font_path(path: &Path) -> bool {
    path.extension()
        .map(|extension| {
            matches!(
                extension.to_string_lossy().to_ascii_lowercase().as_str(),
                "ttf" | "ttc" | "otf" | "otc"
            )
        })
        .unwrap_or(false)
}

/// Résout les familles Android demandées vers leurs fichiers de police système.
#[tauri::command]
#[cfg(target_os = "android")]
pub fn get_system_font_sources(
    font_families: Vec<String>,
) -> Result<Vec<SystemFontSource>, String> {
    let requested: HashSet<String> = font_families
        .into_iter()
        .map(|family| family.trim().to_string())
        .filter(|family| !family.is_empty())
        .collect();
    let mut sources = Vec::new();
    let mut seen_sources = HashSet::new();

    for directory in [
        "/system/fonts",
        "/product/fonts",
        "/system_ext/fonts",
        "/vendor/fonts",
        "/data/fonts",
    ] {
        collect_android_font_sources(
            Path::new(directory),
            &requested,
            &mut seen_sources,
            &mut sources,
        );
    }

    sources.sort_by(|a, b| {
        a.family
            .cmp(&b.family)
            .then(a.font_weight.cmp(&b.font_weight))
            .then(a.font_style.cmp(&b.font_style))
            .then(a.path.cmp(&b.path))
    });
    Ok(sources)
}

/// Parcourt les dossiers Android pour retrouver les fichiers des familles demandées.
///
/// @param directory Dossier de polices à parcourir.
/// @param requested Familles demandées par le navigateur.
/// @param seen_sources Identifiants des faces déjà ajoutées.
/// @param sources Sources résolues.
/// @returns Rien.
#[cfg(target_os = "android")]
fn collect_android_font_sources(
    directory: &Path,
    requested: &HashSet<String>,
    seen_sources: &mut HashSet<String>,
    sources: &mut Vec<SystemFontSource>,
) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_android_font_sources(&path, requested, seen_sources, sources);
        } else if is_android_font_path(&path) {
            collect_opentype_sources(&path, seen_sources, sources, |family, full, postscript| {
                requested
                    .get(family)
                    .filter(|name| {
                        font_source_matches_requested_family(name, family, full, postscript)
                    })
                    .cloned()
            });
        }
    }
}

/// Lit les noms et indices physiques de chaque face sans dépendre de l'ordre des familles OS.
#[cfg(any(windows, target_os = "android"))]
fn collect_opentype_sources(
    path: &Path,
    seen_sources: &mut HashSet<String>,
    sources: &mut Vec<SystemFontSource>,
    requested: impl Fn(&str, &str, Option<&str>) -> Option<String>,
) {
    let Ok(data) = fs::read(path) else {
        return;
    };
    let face_count = ttf_parser::fonts_in_collection(&data).unwrap_or(1);

    for face_index in 0..face_count {
        let Ok(face) = ttf_parser::Face::parse(&data, face_index) else {
            continue;
        };
        let full_name = font_face_name(&face, ttf_parser::name_id::FULL_NAME).unwrap_or_default();
        let postscript_name = font_face_name(&face, ttf_parser::name_id::POST_SCRIPT_NAME);
        let Some((source_family, family)) =
            font_face_family_names(&face).into_iter().find_map(|name| {
                requested(&name, &full_name, postscript_name.as_deref())
                    .map(|family| (name, family))
            })
        else {
            continue;
        };
        let key = format!("{}:{}:{}", family, path.display(), face_index);
        if !seen_sources.insert(key) {
            continue;
        }

        let full_name = if full_name.is_empty() {
            family.clone()
        } else {
            full_name
        };
        let font_style = if face.is_italic() {
            "italic"
        } else if face.is_oblique() {
            "oblique"
        } else {
            "normal"
        };

        #[cfg(windows)]
        let font_weight_range =
            font_weight_range_for_source(path, &full_name, postscript_name.as_deref());
        sources.push(SystemFontSource {
            family,
            source_family,
            full_name,
            postscript_name,
            path: path.to_string_lossy().to_string(),
            font_index: face_index,
            format: font_format_for_path(path),
            font_weight: face.weight().to_number(),
            #[cfg(target_os = "android")]
            font_weight_range: None,
            #[cfg(windows)]
            font_weight_range,
            font_style: font_style.to_string(),
        });
    }
}

/// Retourne la liste des polices système disponibles (noms de familles uniques).
#[tauri::command]
#[cfg(desktop)]
pub fn get_system_fonts() -> Result<Vec<String>, String> {
    let source = SystemSource::new();
    // all_families() is the most portable API and avoids loading every single font file.
    if let Ok(mut families) = source.all_families() {
        families.sort();
        families.dedup();
        return Ok(families);
    }

    // Fallback path: enumerate handles and ignore fonts that fail to load.
    let fonts = source.all_fonts().map_err(|e| e.to_string())?;
    let mut font_names = Vec::new();
    let mut seen_names = HashSet::new();

    for font in fonts {
        if let Ok(handle) = font.load() {
            let family = handle.family_name();
            if seen_names.insert(family.clone()) {
                font_names.push(family);
            }
        }
    }

    font_names.sort();
    Ok(font_names)
}

/// Resolves selected system font families to concrete font files.
///
/// The preview renderer can use `font-family: Some Installed Font` directly, but the export
/// screenshotter needs URL-backed @font-face rules so it can embed the font in the cloned SVG.
#[tauri::command]
#[cfg(desktop)]
pub fn get_system_font_sources(
    font_families: Vec<String>,
) -> Result<Vec<SystemFontSource>, String> {
    let mut sources = Vec::new();
    let mut requested_families = HashSet::new();
    let mut seen_sources = HashSet::new();

    let requested: Vec<String> = font_families
        .into_iter()
        .filter_map(|family| {
            let family = family.trim().to_string();
            if family.is_empty() || !requested_families.insert(family.clone()) {
                None
            } else {
                Some(family)
            }
        })
        .collect();

    if requested.is_empty() {
        return Ok(sources);
    }

    for directory in default_system_font_directories() {
        collect_font_sources_from_directory(
            &directory,
            &requested,
            &mut seen_sources,
            &mut sources,
        );
    }

    sources.sort_by(|a, b| {
        a.family
            .cmp(&b.family)
            .then(a.font_style.cmp(&b.font_style))
            .then(a.font_weight.cmp(&b.font_weight))
            .then(a.full_name.cmp(&b.full_name))
            .then(a.path.cmp(&b.path))
    });

    Ok(sources)
}

#[cfg(desktop)]
fn collect_font_sources_from_directory(
    directory: &Path,
    requested_families: &[String],
    seen_sources: &mut HashSet<String>,
    sources: &mut Vec<SystemFontSource>,
) {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_font_sources_from_directory(&path, requested_families, seen_sources, sources);
            continue;
        }

        if !is_supported_font_path(&path) {
            continue;
        }

        // DirectWrite peut retourner la première famille pour plusieurs indices d'un TTC.
        #[cfg(windows)]
        if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ttc") || ext.eq_ignore_ascii_case("otc"))
        {
            collect_opentype_sources(&path, seen_sources, sources, |family, full, postscript| {
                requested_families
                    .iter()
                    .find(|name| {
                        font_source_matches_requested_family(name, family, full, postscript)
                    })
                    .cloned()
            });
            continue;
        }

        let mut file = match fs::File::open(&path) {
            Ok(file) => file,
            Err(_) => continue,
        };

        let file_type = match Font::analyze_file(&mut file) {
            Ok(file_type) => file_type,
            Err(_) => continue,
        };

        match file_type {
            FileType::Single => {
                add_font_source_if_requested(&path, 0, requested_families, seen_sources, sources);
            }
            FileType::Collection(font_count) => {
                for font_index in 0..font_count {
                    add_font_source_if_requested(
                        &path,
                        font_index,
                        requested_families,
                        seen_sources,
                        sources,
                    );
                }
            }
        }
    }
}

#[cfg(desktop)]
fn add_font_source_if_requested(
    path: &Path,
    font_index: u32,
    requested_families: &[String],
    seen_sources: &mut HashSet<String>,
    sources: &mut Vec<SystemFontSource>,
) {
    let handle = Handle::from_path(path.to_owned(), font_index);
    let font = match handle.load() {
        Ok(font) => font,
        Err(_) => return,
    };

    let source_family = font.family_name();
    let full_name = font.full_name();
    let postscript_name = font.postscript_name();
    let Some(requested_family) = requested_families.iter().find(|family| {
        font_source_matches_requested_family(
            family,
            &source_family,
            &full_name,
            postscript_name.as_deref(),
        )
    }) else {
        return;
    };

    let properties = font.properties();
    let font_style = match properties.style {
        Style::Normal => "normal",
        Style::Italic => "italic",
        Style::Oblique => "oblique",
    }
    .to_string();
    let font_weight = properties.weight.0.round().clamp(1.0, 1000.0) as u16;
    let font_weight_range =
        font_weight_range_for_source(path, &full_name, postscript_name.as_deref());
    let path_string = path.to_string_lossy().to_string();
    let key = format!(
        "{}:{}:{}:{}:{:?}:{}",
        requested_family, path_string, font_index, font_weight, font_weight_range, font_style
    );

    if !seen_sources.insert(key) {
        return;
    }

    sources.push(SystemFontSource {
        family: requested_family.to_string(),
        source_family,
        full_name,
        postscript_name,
        path: path_string,
        font_index,
        format: font_format_for_path(path),
        font_weight,
        font_weight_range,
        font_style,
    });
}

/// Vérifie qu'une face appartient bien à la famille demandée sans accepter une variante de largeur.
fn font_source_matches_requested_family(
    requested_family: &str,
    source_family: &str,
    full_name: &str,
    postscript_name: Option<&str>,
) -> bool {
    let requested = requested_family.to_ascii_lowercase();
    let source = source_family.to_ascii_lowercase();
    let full = full_name.to_ascii_lowercase();
    let postscript = postscript_name.unwrap_or_default().to_ascii_lowercase();
    let family_matches = source == requested
        || full == requested
        || full
            .strip_prefix(&requested)
            .is_some_and(|suffix| suffix.starts_with([' ', '-']));
    if !family_matches {
        return false;
    }

    ["narrow", "condensed", "compressed", "expanded", "extended"]
        .into_iter()
        .all(|variant| {
            requested.contains(variant)
                || (!full.contains(variant) && !postscript.contains(variant))
        })
}

#[cfg(desktop)]
fn font_weight_range_for_source(
    path: &Path,
    full_name: &str,
    postscript_name: Option<&str>,
) -> Option<String> {
    let path_text = path.to_string_lossy().to_ascii_lowercase();
    let full_name = full_name.to_ascii_lowercase();
    let postscript_name = postscript_name.unwrap_or_default().to_ascii_lowercase();

    let has_weight_axis = (path_text.contains("variablefont") && path_text.contains("wght"))
        || path_text.contains("[wght]")
        || full_name.contains("variable")
        || postscript_name.contains("variable");

    if has_weight_axis {
        Some("100 900".to_string())
    } else {
        None
    }
}

#[cfg(desktop)]
fn default_system_font_directories() -> Vec<PathBuf> {
    let mut directories = Vec::new();

    #[cfg(target_os = "macos")]
    {
        directories.push(PathBuf::from("/System/Library/Fonts"));
        directories.push(PathBuf::from("/Library/Fonts"));
        directories.push(PathBuf::from("/Network/Library/Fonts"));
        if let Some(home_dir) = dirs::home_dir() {
            directories.push(home_dir.join("Library").join("Fonts"));
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(windir) = std::env::var_os("WINDIR") {
            directories.push(PathBuf::from(windir).join("Fonts"));
        }
        if let Some(local_data) = dirs::data_local_dir() {
            directories.push(local_data.join("Microsoft/Windows/Fonts"));
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        directories.push(PathBuf::from("/usr/share/fonts"));
        directories.push(PathBuf::from("/usr/local/share/fonts"));
        directories.push(PathBuf::from("/run/host/fonts"));
        directories.push(PathBuf::from("/run/host/local-fonts"));
        directories.push(PathBuf::from("/run/host/user-fonts"));
        if let Some(home_dir) = dirs::home_dir() {
            directories.push(home_dir.join(".fonts"));
            directories.push(home_dir.join(".local").join("share").join("fonts"));
        }
        if let Some(data_dir) = dirs::data_dir() {
            directories.push(data_dir.join("fonts"));
        }
    }

    directories.sort();
    directories.dedup();
    directories
}

#[cfg(desktop)]
fn is_supported_font_path(path: &Path) -> bool {
    let Some(extension) = path.extension() else {
        return false;
    };
    matches!(
        extension.to_string_lossy().to_ascii_lowercase().as_str(),
        "ttf" | "ttc" | "otf" | "otc" | "woff" | "woff2"
    )
}

fn font_format_for_path(path: &Path) -> Option<String> {
    let extension = path.extension()?.to_string_lossy().to_ascii_lowercase();
    match extension.as_str() {
        "ttf" | "ttc" => Some("truetype".to_string()),
        "otf" | "otc" => Some("opentype".to_string()),
        "woff" => Some("woff".to_string()),
        "woff2" => Some("woff2".to_string()),
        _ => None,
    }
}

#[cfg(test)]
mod system_font_source_tests {
    use super::*;

    /// Contrôle l'index de la seconde famille dans une collection TTC.
    #[cfg(desktop)]
    #[test]
    fn resolves_collection_face_index() {
        let directory = tempfile::tempdir().unwrap();
        fs::write(
            directory.path().join("collection.ttc"),
            include_bytes!("../../tests/fixtures/palette.ttc"),
        )
        .unwrap();
        let mut sources = Vec::new();
        collect_font_sources_from_directory(
            directory.path(),
            &["QC Tajweed".into()],
            &mut HashSet::new(),
            &mut sources,
        );
        assert_eq!(sources.len(), 1);
        assert_eq!(sources[0].font_index, 1);
    }

    /// Vérifie que l'export recherche aussi les polices installées pour l'utilisateur Windows.
    #[cfg(target_os = "windows")]
    #[test]
    fn searches_current_user_font_directory() {
        let user_fonts = dirs::data_local_dir()
            .unwrap()
            .join("Microsoft/Windows/Fonts");
        assert!(default_system_font_directories().contains(&user_fonts));
    }

    /// Vérifie qu'Arial et Arial Narrow restent deux familles distinctes pendant l'export.
    #[cfg(target_os = "windows")]
    #[test]
    fn distinguishes_arial_from_arial_narrow() {
        let sources = get_system_font_sources(vec!["Arial".to_string()]).unwrap();
        let narrow_sources = get_system_font_sources(vec!["Arial Narrow".to_string()]).unwrap();

        assert!(!sources.is_empty());
        assert!(
            sources
                .iter()
                .all(|source| !source.full_name.to_ascii_lowercase().contains("narrow")),
            "Resolved Arial sources: {sources:#?}"
        );
        assert!(!narrow_sources.is_empty());
        assert!(narrow_sources
            .iter()
            .all(|source| source.full_name.to_ascii_lowercase().contains("narrow")));
    }
}
