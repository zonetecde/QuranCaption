use std::collections::HashMap;
use std::process::Command;

use super::constants;
use super::ffmpeg_utils;
use super::types::ExportPerformanceProfile;

// ---------------------------------------------------------------------------
// Détection de la résolution
// ---------------------------------------------------------------------------

/// Détermine si les dimensions de l'export correspondent à de la haute résolution.
///
/// Le grand côté et le petit côté ont les mêmes seuils en portrait et en paysage.
pub fn is_high_resolution_export(width: i32, height: i32) -> bool {
    width.max(height) >= 2560 || width.min(height) >= 1440
}

/// Débit vidéo automatique de VideoToolbox en kbit/s, indépendamment de l’orientation.
fn videotoolbox_kbps(width: i32, height: i32, fps: u32, hevc: bool) -> u32 {
    let pixels = i64::from(width) * i64::from(height);
    let (avc, hevc_rate) = match pixels {
        ..=230_400 => (1_000, 750),       // 360p
        ..=409_920 => (2_500, 1_875),     // 480p
        ..=921_600 => (5_000, 3_750),     // 720p
        ..=2_073_600 => (8_000, 6_000),   // 1080p
        ..=3_686_400 => (16_000, 12_000), // 1440p
        _ => (35_000, 25_000),            // 4K
    };
    let rate = if hevc { hevc_rate } else { avc };
    if fps >= 48 {
        rate * 3 / 2
    } else {
        rate
    }
}

/// Applique la même marge de crête aux deux codecs matériels Apple.
fn videotoolbox_params(width: i32, height: i32, fps: u32, hevc: bool) -> Vec<String> {
    let rate = videotoolbox_kbps(width, height, fps, hevc);
    vec![
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-b:v".into(),
        format!("{rate}k"),
        "-maxrate".into(),
        format!("{}k", rate * 3 / 2),
        "-bufsize".into(),
        format!("{}k", rate * 2),
        "-allow_sw".into(),
        "1".into(),
    ]
}

/// Indique si les dimensions respectent le minimum requis par H.264 NVENC.
pub fn supports_h264_nvenc_dimensions(width: i32, height: i32) -> bool {
    width >= 145 && height >= 49
}

// ---------------------------------------------------------------------------
// Gestion des threads FFmpeg
// ---------------------------------------------------------------------------

/// Calcule le nombre maximal de threads FFmpeg selon le profil de performance.
///
/// - `Balanced` : ~75% des cœurs (min 2)
/// - `MaxQuality` : pas de limite
pub fn compute_ffmpeg_thread_cap(profile: ExportPerformanceProfile) -> Option<usize> {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1);

    match profile {
        ExportPerformanceProfile::Balanced => Some((((cores * 3) + 3) / 4).max(2)),
        ExportPerformanceProfile::MaxQuality => None,
    }
}

/// Interroge `ffmpeg -encoders` et retourne la liste des encodeurs hardware supportés.
///
/// Les encodeurs reconnus : h264/hevc NVENC, VideoToolbox, QSV et AMF.
/// Le résultat est mis en cache par exécutable FFmpeg.
pub fn probe_hw_encoders() -> Vec<String> {
    let Some(path) = ffmpeg_utils::resolve_ffmpeg_binary() else {
        return Vec::new();
    };
    let exe = path.as_str();

    // Vérification du cache
    if let Ok(cache) = constants::HW_ENCODER_CACHE.lock() {
        if let Some(encoders) = cache.get(exe) {
            return encoders.clone();
        }
    }

    let mut cmd = Command::new(exe);
    cmd.args(&["-hide_banner", "-encoders"]);
    ffmpeg_utils::configure_command_no_window(&mut cmd);

    let output = match cmd.output() {
        Ok(output) => output,
        Err(_) => return Vec::new(),
    };

    let txt = String::from_utf8_lossy(&output.stdout).to_lowercase();
    let mut found = Vec::new();

    if txt.contains("h264_nvenc") {
        found.push("h264_nvenc".to_string());
    }
    if txt.contains("h264_videotoolbox") {
        found.push("h264_videotoolbox".to_string());
    }
    if txt.contains("h264_qsv") {
        found.push("h264_qsv".to_string());
    }
    if txt.contains("h264_amf") {
        found.push("h264_amf".to_string());
    }
    if txt.contains("hevc_nvenc") {
        found.push("hevc_nvenc".to_string());
    }
    if txt.contains("hevc_videotoolbox") {
        found.push("hevc_videotoolbox".to_string());
    }
    if txt.contains("hevc_qsv") {
        found.push("hevc_qsv".to_string());
    }
    if txt.contains("hevc_amf") {
        found.push("hevc_amf".to_string());
    }

    // Mise en cache
    if let Ok(mut cache) = constants::HW_ENCODER_CACHE.lock() {
        cache.insert(exe.to_string(), found.clone());
    }

    found
}

// ---------------------------------------------------------------------------
// Choix du meilleur codec
// ---------------------------------------------------------------------------

/// Sélectionne le codec vidéo optimal en fonction du matériel, de la résolution
/// et du contexte d'utilisation (intermédiaire ou final).
///
/// # Retourne
/// Un tuple `(codec, params_supplémentaires, extra)` où :
/// - `codec` : nom du codec FFmpeg (ex: "libx264", "h264_nvenc")
/// - `params_supplémentaires` : arguments FFmpeg supplémentaires (pix_fmt, crf, bitrate...)
/// - `extra` : options optionnelles (preset)
pub fn choose_best_codec(
    hardware: Option<&str>,
    width: i32,
    height: i32,
    fps: u32,
    performance_profile: ExportPerformanceProfile,
) -> (String, Vec<String>, HashMap<String, Option<String>>) {
    let high_resolution = is_high_resolution_export(width, height);
    let max_quality = matches!(performance_profile, ExportPerformanceProfile::MaxQuality);

    // MaxQuality reprend le chemin libx264 haute qualité historique, sans encodeur matériel.
    if max_quality {
        println!(
            "[codec] profile={:?} resolution={}x{} selected=libx264",
            performance_profile, width, height
        );

        let mut extra = HashMap::new();
        let (preset, crf) = ("veryfast", "16");
        extra.insert("preset".to_string(), Some(preset.to_string()));

        return (
            "libx264".to_string(),
            vec![
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
                "-crf".to_string(),
                crf.to_string(),
            ],
            extra,
        );
    }

    if let Some(codec) = hardware {
        let mut params = if codec == "h264_videotoolbox" {
            videotoolbox_params(width, height, fps, false)
        } else {
            vec!["-pix_fmt".to_string(), "yuv420p".to_string()]
        };
        let mut extra = HashMap::new();
        if codec == "h264_nvenc" {
            // Le débit NVENC par défaut est insuffisant pour les fonds animés.
            params.extend(["-rc", "constqp", "-qp", "14"].map(String::from));
            extra.insert("preset".to_string(), Some("fast".to_string()));
        }
        return (codec.to_string(), params, extra);
    }

    // Conserver la qualité logicielle actuelle si aucun encodeur matériel ne fonctionne.
    if high_resolution {
        println!(
            "[codec] Export haute résolution détecté ({}x{}), fallback libx264 haute qualité",
            width, height
        );
        println!(
            "[codec] profile={:?} resolution={}x{} selected=libx264",
            performance_profile, width, height
        );

        let codec = "libx264".to_string();
        let mut extra = HashMap::new();
        let (preset, crf) = ("veryfast", "16");
        extra.insert("preset".to_string(), Some(preset.to_string()));

        return (
            codec,
            vec![
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
                "-crf".to_string(),
                crf.to_string(),
            ],
            extra,
        );
    }

    // Fallback : libx264 logiciel
    let codec = "libx264".to_string();
    println!(
        "[codec] profile={:?} resolution={}x{} selected={}",
        performance_profile, width, height, codec
    );
    let mut extra = HashMap::new();
    let params = {
        extra.insert("preset".to_string(), Some("ultrafast".to_string()));
        vec![
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-crf".to_string(),
            "22".to_string(),
            "-tune".to_string(),
            "zerolatency".to_string(),
            "-bf".to_string(),
            "0".to_string(),
        ]
    };

    (codec, params, extra)
}

/// Sélectionne le codec H.265 final en privilégiant l'encodeur matériel si disponible.
pub fn choose_h265_codec(
    hardware: Option<&str>,
    width: i32,
    height: i32,
    fps: u32,
    performance_profile: ExportPerformanceProfile,
) -> (String, Vec<String>, HashMap<String, Option<String>>) {
    if let Some(codec) = hardware {
        let mut extra = HashMap::new();
        if codec == "hevc_nvenc" {
            extra.insert("preset".to_string(), Some("fast".to_string()));
        }
        let mut params = if codec == "hevc_videotoolbox" {
            videotoolbox_params(width, height, fps, true)
        } else {
            vec!["-pix_fmt".to_string(), "yuv420p".to_string()]
        };
        params.extend(["-tag:v".to_string(), "hvc1".to_string()]);
        return (codec.to_string(), params, extra);
    }

    let mut extra = HashMap::new();
    extra.insert("preset".to_string(), Some("medium".to_string()));
    println!(
        "[codec] h265 profile={:?} selected=libx265",
        performance_profile
    );
    (
        "libx265".to_string(),
        vec![
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-crf".to_string(),
            "24".to_string(),
            "-tag:v".to_string(),
            "hvc1".to_string(),
        ],
        extra,
    )
}

// ---------------------------------------------------------------------------
// Tests unitaires
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    // -----------------------------------------------------------------------
    // is_high_resolution_export
    // -----------------------------------------------------------------------

    #[test]
    fn test_high_resolution_by_width() {
        // 2560x1080 n'est pas >= 1440 en hauteur mais >= 2560 en largeur
        assert!(is_high_resolution_export(2560, 1080));
        // 3840x2160 est clairement haute résolution
        assert!(is_high_resolution_export(3840, 2160));
    }

    #[test]
    fn test_high_resolution_by_height() {
        // 1920x1440 est haute résolution via la hauteur
        assert!(is_high_resolution_export(1920, 1440));
        // 1920x1080 n'est pas haute résolution
        assert!(!is_high_resolution_export(1920, 1080));
    }

    /// Vérifie les deux seuils lorsque la vidéo est verticale.
    #[test]
    fn test_portrait_resolution() {
        assert!(!is_high_resolution_export(1080, 1920));
        assert!(is_high_resolution_export(1080, 2560));
        assert!(is_high_resolution_export(1440, 1920));
    }

    /// Compare les débits selon le codec, la cadence et l’orientation.
    #[test]
    fn test_videotoolbox_bitrates() {
        for (w, h) in [(1920, 1080), (1080, 1920)] {
            assert_eq!(videotoolbox_kbps(w, h, 30, false), 8_000);
            assert_eq!(videotoolbox_kbps(w, h, 30, true), 6_000);
            assert_eq!(videotoolbox_kbps(w, h, 60, true), 9_000);
        }
        assert_eq!(videotoolbox_kbps(1280, 720, 30, false), 5_000);
        assert_eq!(videotoolbox_kbps(2560, 1440, 30, false), 16_000);
        assert_eq!(videotoolbox_kbps(2160, 3840, 30, true), 25_000);
    }

    #[test]
    fn test_standard_resolution() {
        assert!(!is_high_resolution_export(1920, 1080));
        assert!(!is_high_resolution_export(1280, 720));
        assert!(!is_high_resolution_export(2559, 1439));
    }

    /// Sans encodeur matériel, conserver le codec demandé en mode automatique.
    #[test]
    fn software_fallback_keeps_codec() {
        let profile = ExportPerformanceProfile::Balanced;
        assert_eq!(
            choose_best_codec(None, 1920, 1080, 30, profile).0,
            "libx264"
        );
        assert_eq!(
            choose_h265_codec(None, 1920, 1080, 30, profile).0,
            "libx265"
        );
    }

    #[test]
    fn test_nvenc_minimum_dimensions() {
        assert!(supports_h264_nvenc_dimensions(145, 49));
        assert!(!supports_h264_nvenc_dimensions(140, 90));
        assert!(!supports_h264_nvenc_dimensions(146, 48));
    }

    // -----------------------------------------------------------------------
    // compute_ffmpeg_thread_cap
    // -----------------------------------------------------------------------

    /// Vérifie que le profil de qualité maximale peut utiliser tous les cœurs disponibles.
    #[test]
    fn test_max_quality_profile_has_no_thread_cap() {
        assert_eq!(
            compute_ffmpeg_thread_cap(ExportPerformanceProfile::MaxQuality),
            None
        );
    }

    #[test]
    fn test_balanced_profile_has_thread_cap() {
        // Au moins 2 threads pour Balanced
        let cap = compute_ffmpeg_thread_cap(ExportPerformanceProfile::Balanced);
        assert!(cap.is_some());
        assert!(cap.unwrap() >= 2);
    }
}
