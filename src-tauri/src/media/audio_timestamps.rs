use super::ffmpeg::{run_media_ffmpeg, run_media_ffprobe};
use crate::utils::path;
use std::path::PathBuf;

/// Estime l'écart (en millisecondes) entre la durée du flux audio (basée sur
/// les timestamps de présentation) et la durée réelle du contenu audio décodé.
/// Un écart positif notable signale des timestamps "étirés" :
/// le lecteur avance plus vite que le son réel, ce qui désynchronise les
/// sous-titres générés par alignement (de plus en plus vers la fin du média).
///
/// Détection bon marché : aucune décode complète, on s'appuie sur l'index des
/// paquets (ffprobe `-count_packets`). Retourne 0 quand l'estimation n'est pas
/// fiable, afin d'éviter les faux positifs.
#[tauri::command]
pub fn audio_timestamp_stretch_ms(file_path: String) -> Result<i64, String> {
    let file_path = path::normalize_existing_path(&file_path);
    let file_path_str = file_path.to_string_lossy().to_string();
    if !file_path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    // Caractéristiques du flux AUDIO : durée (PTS), codec, sample rate, nb paquets.
    // On compare la durée du flux audio — et non celle du conteneur, qui suit la
    // vidéo — à la durée réelle du contenu audio décodé. (Crucial pour les
    // conteneurs vidéo : la vidéo n'est pas re-timée, donc `format=duration`
    // resterait "étiré" même après correction de l'audio.)
    let stdout = run_media_ffprobe(&[
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-count_packets",
        "-show_entries",
        "stream=codec_name,profile,sample_rate,nb_read_packets,duration",
        "-of",
        "default=noprint_wrappers=1",
        &file_path_str,
    ])?;
    let mut codec_name = String::new();
    let mut profile = String::new();
    let mut sample_rate: f64 = 0.0;
    let mut packets: f64 = 0.0;
    let mut audio_duration_s: f64 = 0.0;
    for line in stdout.lines() {
        if let Some(v) = line.strip_prefix("codec_name=") {
            codec_name = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("profile=") {
            profile = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("sample_rate=") {
            sample_rate = v.trim().parse().unwrap_or(0.0);
        } else if let Some(v) = line.strip_prefix("nb_read_packets=") {
            packets = v.trim().parse().unwrap_or(0.0);
        } else if let Some(v) = line.strip_prefix("duration=") {
            audio_duration_s = v.trim().parse().unwrap_or(0.0);
        }
    }

    if sample_rate <= 0.0 || packets <= 0.0 || audio_duration_s <= 0.0 {
        // Estimation impossible : on s'abstient plutôt que de risquer un faux positif.
        return Ok(0);
    }

    // Échantillons par trame selon le codec (1024 par défaut, AAC-LC).
    let is_he_aac = profile.contains("HE");
    let samples_per_frame: f64 = match codec_name.as_str() {
        "aac" if is_he_aac => 2048.0,
        "aac" => 1024.0,
        "mp3" => 1152.0,
        "ac3" | "eac3" => 1536.0,
        "opus" => 960.0,
        _ => 1024.0,
    };

    let content_duration_s = packets * samples_per_frame / sample_rate;
    let stretch_s = audio_duration_s - content_duration_s;

    // Garde-fou : un écart > 25% de la durée trahit presque toujours une mauvaise
    // hypothèse de taille de trame (ex. variante de codec), pas un vrai étirement.
    if stretch_s.abs() > audio_duration_s * 0.25 {
        return Ok(0);
    }

    Ok((stretch_s * 1000.0).round() as i64)
}

/// Sonde le flux audio `a:0` pour décider de la stratégie de re-timing.
/// Retourne `(codec_name, profile, sample_rate, tb_num, tb_den, bit_rate)`.
/// En cas d'échec de ffprobe, retourne des valeurs nulles, ce qui force le
/// repli sûr (ré-encodage) côté appelant.
fn probe_audio_for_retime(file_path_str: &str) -> (String, String, u32, u32, u32, u32) {
    let empty = (String::new(), String::new(), 0u32, 0u32, 0u32, 0u32);
    let Ok(stdout) = run_media_ffprobe(&[
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name,profile,sample_rate,time_base,bit_rate",
        "-of",
        "default=noprint_wrappers=1",
        file_path_str,
    ]) else {
        return empty;
    };
    let mut codec = String::new();
    let mut profile = String::new();
    let mut sample_rate: u32 = 0;
    let mut tb_num: u32 = 0;
    let mut tb_den: u32 = 0;
    let mut bit_rate: u32 = 0;
    for line in stdout.lines() {
        if let Some(v) = line.strip_prefix("codec_name=") {
            codec = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("profile=") {
            profile = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("sample_rate=") {
            sample_rate = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("time_base=") {
            if let Some((n, d)) = v.trim().split_once('/') {
                tb_num = n.parse().unwrap_or(0);
                tb_den = d.parse().unwrap_or(0);
            }
        } else if let Some(v) = line.strip_prefix("bit_rate=") {
            bit_rate = v.trim().parse().unwrap_or(0);
        }
    }
    (codec, profile, sample_rate, tb_num, tb_den, bit_rate)
}

/// Régénère des timestamps audio contigus (PTS == temps réel du contenu) en
/// remuxant le fichier sur place. Le flux vidéo éventuel est toujours copié tel
/// quel (jamais de ré-encodage vidéo).
///
/// Deux stratégies :
/// - **Sans perte (préférée)** : pour l'AAC (taille de trame fixe) avec une base
///   de temps audio `1/sample_rate` — cas dominant (mp4/m4a) — on réécrit
///   uniquement les timestamps des paquets via le bitstream filter `setts`, en
///   COPIANT le flux (`-c copy`). Aucun ré-encodage : pas de perte, pas de
///   gonflement du débit, quasi instantané.
/// - **Repli (ré-encodage)** : sinon, on ré-encode l'audio avec `asetpts=N/SR/TB`
///   en PRÉSERVANT le débit source (pas de gonflement).
///
/// Remplacement sur place (temp -> rename), sans ré-encodage vidéo.
#[tauri::command]
pub fn normalize_audio_timestamps(file_path: String) -> Result<(), String> {
    let file_path = path::normalize_existing_path(&file_path);
    let file_path_str = file_path.to_string_lossy().to_string();
    if !file_path.exists() {
        return Err(format!("File not found: {}", file_path_str));
    }

    let extension = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("mp4");
    let file_stem = file_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("temp");
    let temp_path = if let Some(parent_dir) = file_path.parent() {
        parent_dir.join(format!("{}_retime_temp.{}", file_stem, extension))
    } else {
        PathBuf::from(format!("{}_retime_temp.{}", file_stem, extension))
    };
    let backup_path = if let Some(parent_dir) = file_path.parent() {
        parent_dir.join(format!("{}_retime_backup.{}", file_stem, extension))
    } else {
        PathBuf::from(format!("{}_retime_backup.{}", file_stem, extension))
    };

    let is_audio_only = matches!(
        extension.to_lowercase().as_str(),
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "opus" | "weba"
    );

    // Décision de stratégie d'après les caractéristiques du flux audio.
    let (codec_name, profile, sample_rate, tb_num, tb_den, source_bitrate) =
        probe_audio_for_retime(&file_path_str);
    if codec_name.is_empty() {
        return Ok(());
    }

    // Sans perte uniquement si la taille de trame est fixe ET connue, et si la
    // base de temps audio est exactement 1/sample_rate (alors PTS_paquet = N*trame).
    let samples_per_frame: u32 = if profile.contains("HE") { 2048 } else { 1024 };
    // Sans perte réservé à l'AAC-LC (trame fixe de 1024) avec base de temps
    // 1/sample_rate. On exclut explicitement HE-AAC (SBR) : sa taille de trame
    // effective ne se déduit pas de façon fiable du nombre de paquets.
    let can_lossless = codec_name == "aac"
        && !profile.contains("HE")
        && sample_rate > 0
        && tb_num == 1
        && tb_den == sample_rate;

    let temp_str = temp_path.to_string_lossy().to_string();
    let mut args: Vec<String> = vec!["-i".into(), file_path_str.clone()];

    if can_lossless {
        // Réécriture des timestamps sans ré-encodage : on copie le(s) flux et on
        // applique `setts` sur l'audio (PTS/DTS = index_paquet * échantillons/trame).
        let setts = format!("setts=pts=N*{spf}:dts=N*{spf}", spf = samples_per_frame);
        if is_audio_only {
            args.extend(["-map", "0:a:0", "-c", "copy", "-bsf:a"].map(String::from));
            args.push(setts);
        } else {
            args.extend(
                ["-map", "0:v:0", "-map", "0:a:0", "-c", "copy", "-bsf:a"].map(String::from),
            );
            args.push(setts);
            args.extend(["-movflags", "+faststart"].map(String::from));
        }
    } else {
        // Repli : ré-encodage audio en PRÉSERVANT le débit source (pas de gonflement).
        // Débit source inconnu -> 128k par défaut (raisonnable pour de la voix).
        let bitrate = if source_bitrate > 0 {
            source_bitrate.to_string()
        } else {
            "128k".to_string()
        };
        if is_audio_only {
            // Pas de `-c:a` : ffmpeg choisit l'encodeur par défaut du conteneur de
            // sortie (mp3 -> mp3, m4a -> aac, etc.), ce qui évite tout codec invalide.
            args.extend(["-map", "0:a:0", "-af", "asetpts=N/SR/TB", "-b:a"].map(String::from));
            args.push(bitrate);
        } else {
            args.extend(
                [
                    "-map",
                    "0:v:0",
                    "-map",
                    "0:a:0",
                    "-c:v",
                    "copy",
                    "-af",
                    "asetpts=N/SR/TB",
                    "-c:a",
                    "aac",
                    "-b:a",
                ]
                .map(String::from),
            );
            args.push(bitrate);
            args.extend(["-movflags", "+faststart"].map(String::from));
        }
    }
    args.push("-y".into());
    args.push(temp_str);

    match run_media_ffmpeg(&args) {
        Ok((true, _)) => {
            // Échange sûr : déplacer l'original de côté (backup) AVANT de le
            // remplacer, afin de ne jamais laisser le fichier source manquant
            // (cette opération tourne automatiquement pendant la segmentation).
            let _ = std::fs::remove_file(&backup_path); // nettoie un résidu éventuel
            if let Err(e) = std::fs::rename(&file_path, &backup_path) {
                let _ = std::fs::remove_file(&temp_path);
                return Err(format!("Failed to back up original file: {}", e));
            }
            if let Err(e) = std::fs::rename(&temp_path, &file_path) {
                // Restaure l'original depuis le backup.
                let _ = std::fs::rename(&backup_path, &file_path);
                let _ = std::fs::remove_file(&temp_path);
                return Err(format!("Failed to replace original file: {}", e));
            }
            let _ = std::fs::remove_file(&backup_path);
            Ok(())
        }
        Ok((false, stderr)) => {
            let _ = std::fs::remove_file(&temp_path);
            Err(format!("ffmpeg error: {stderr}"))
        }
        Err(error) => {
            let _ = std::fs::remove_file(&temp_path);
            Err(error)
        }
    }
}
