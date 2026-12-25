use std::path::PathBuf;

use crate::media::ffmpeg::run_media_ffmpeg;
use crate::utils::path;
use crate::utils::temp_file::{unique_temp_path, TempFileGuard};

use super::types::SegmentationAudioClip;

/// Fusionne des clips audio temporels en un seul WAV 16-bit aligné sur la timeline.
pub(crate) fn merge_audio_clips_for_segmentation(
    clips: &[SegmentationAudioClip],
) -> Result<(PathBuf, TempFileGuard), String> {
    if clips.is_empty() {
        return Err("No audio clips provided for merge".to_string());
    }

    // Normalisation des clips: chemins canoniques et bornes de temps valides.
    let mut normalized: Vec<(PathBuf, i64, i64, i64)> = Vec::new();
    for clip in clips {
        let path = path::normalize_existing_path(&clip.path);
        if !path.exists() {
            return Err(format!("Audio file not found: {}", path.to_string_lossy()));
        }

        let start_ms = clip.start_ms.max(0);
        let end_ms = clip.end_ms.max(start_ms);
        if end_ms == start_ms {
            continue;
        }
        normalized.push((path, start_ms, end_ms, clip.source_start_ms.max(0)));
    }
    if normalized.is_empty() {
        return Err("No valid audio clips to merge".to_string());
    }

    let total_end_ms = normalized
        .iter()
        .map(|(_, _, end_ms, _)| *end_ms)
        .max()
        .unwrap_or(0);
    let merged_path = unique_temp_path("qurancaption-seg-merged", "wav")?;
    let guard = TempFileGuard(merged_path.clone());

    // Construction dynamique d'un filtre ffmpeg pour trim + delay + mix.
    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
    ];
    for (path, _, _, _) in &normalized {
        args.push("-i".to_string());
        args.push(path.to_string_lossy().to_string());
    }

    let total_s = total_end_ms as f64 / 1000.0;
    let mut filters = vec![format!(
        "anullsrc=r=48000:cl=stereo,atrim=start=0:end={:.6}[asilence]",
        total_s
    )];
    for (idx, (_, start_ms, end_ms, source_start_ms)) in normalized.iter().enumerate() {
        let duration_ms = (end_ms - start_ms).max(0);
        let source_start_s = *source_start_ms as f64 / 1000.0;
        let source_end_s = source_start_ms.saturating_add(duration_ms) as f64 / 1000.0;
        filters.push(format!(
            "[{}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS,adelay=delays={}:all=1[a{}]",
            idx, source_start_s, source_end_s, start_ms, idx
        ));
    }

    let mut inputs = "[asilence]".to_string();
    for idx in 0..normalized.len() {
        inputs.push_str(&format!("[a{}]", idx));
    }
    filters.push(format!(
        "{}amix=inputs={}:duration=longest:normalize=0:dropout_transition=0,atrim=start=0:end={:.6},asetpts=PTS-STARTPTS[mix]",
        inputs,
        normalized.len() + 1,
        total_s
    ));

    let filter_complex = filters.join(";");
    args.extend([
        "-filter_complex".to_string(),
        filter_complex,
        "-map".to_string(),
        "[mix]".to_string(),
        "-c:a".to_string(),
        "pcm_s16le".to_string(),
        "-t".to_string(),
        format!("{:.6}", total_s),
        merged_path.to_string_lossy().to_string(),
    ]);

    let (success, error) = run_media_ffmpeg(&args)?;
    if !success {
        return Err(format!("ffmpeg merge error: {}", error));
    }
    Ok((merged_path, guard))
}

/// Produit le même WAV mono pour QUD et QuranReciteToText.
pub(super) fn recitation_mix(
    plan: serde_json::Value,
    op: &super::operation::Operation,
    excerpt: Option<(f64, f64)>,
) -> Result<TempFileGuard, String> {
    #[cfg(all(feature = "native-preview", any(desktop, target_os = "android")))]
    {
        op.check()?;
        let wav = TempFileGuard(unique_temp_path("qc-recitation", "wav")?);
        #[cfg(desktop)]
        cleanup_once();
        crate::render::export::segmentation_wav(plan, op.stop.clone(), excerpt, &wav.0)?;
        op.check()?;
        Ok(wav)
    }
    #[cfg(not(all(feature = "native-preview", any(desktop, target_os = "android"))))]
    Err("Native audio mixer unavailable".into())
}

#[cfg(desktop)]
static RESERVED: std::sync::Mutex<u64> = std::sync::Mutex::new(0);
#[cfg(desktop)]
static RELEASED: std::sync::Condvar = std::sync::Condvar::new();

#[cfg(desktop)]
pub(super) struct Space(u64);

#[cfg(desktop)]
impl Drop for Space {
    /// Rend le budget dès la fin de la conversion, même après erreur ou annulation.
    fn drop(&mut self) {
        *RESERVED.lock().unwrap() -= self.0;
        RELEASED.notify_all();
    }
}

/// Estime le WAV mono (32 ko/s) et l’Opus variable, silences compris.
#[cfg(desktop)]
fn required_bytes(plan: &serde_json::Value) -> u64 {
    let seconds = plan["audios"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|clip| clip["end"].as_f64())
        .fold(0., f64::max);
    (seconds * 48_000.).ceil() as u64
}

/// Attend uniquement les autres préparations du lot, sans bloquer le réseau.
#[cfg(desktop)]
pub(super) fn reserve_space(
    plan: &serde_json::Value,
    op: &super::operation::Operation,
) -> Result<Space, String> {
    cleanup_once();
    let needed = required_bytes(plan).max(1);
    let directory = std::env::temp_dir();
    let mut disks = sysinfo::Disks::new_with_refreshed_list();
    let disk = disks
        .list_mut()
        .iter_mut()
        .filter(|disk| directory.starts_with(disk.mount_point()))
        .max_by_key(|disk| disk.mount_point().as_os_str().len());
    let Some(disk) = disk else {
        return Ok(Space(0));
    };
    wait_for_space(needed, op, || {
        disk.refresh().then(|| disk.available_space())
    })
}

/// Réveille les tâches au retour du budget et vérifie aussi les annulations en attente.
#[cfg(desktop)]
fn wait_for_space(
    needed: u64,
    op: &super::operation::Operation,
    mut available: impl FnMut() -> Option<u64>,
) -> Result<Space, String> {
    let mut reserved = RESERVED.lock().unwrap();
    loop {
        op.check()?;
        let Some(free) = available() else {
            return Ok(Space(0));
        };
        if *reserved == 0 || free.saturating_sub(*reserved) >= needed.saturating_add(64 << 20) {
            if free < needed {
                return Err(format!(
                    "Insufficient temporary disk space: {needed} bytes required, {free} available"
                ));
            }
            *reserved += needed;
            return Ok(Space(needed));
        }
        reserved = RELEASED
            .wait_timeout(reserved, std::time::Duration::from_millis(500))
            .unwrap()
            .0;
    }
}

/// Après un arrêt brutal, ne retire que les fichiers de segmentation de processus disparus.
#[cfg(desktop)]
fn cleanup_once() {
    static CLEAN: std::sync::Once = std::sync::Once::new();
    CLEAN.call_once(|| cleanup_in(&std::env::temp_dir()));
}

/// Limite le nettoyage aux trois formats de noms produits par la segmentation.
#[cfg(desktop)]
fn cleanup_in(directory: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    let pattern = regex::Regex::new(
        r"^(qc-recitation|qc-mix|qurancaption-seg)-([0-9]+)-[0-9]{18,20}-[0-9]+\.(wav|f32le|ogg)$",
    )
    .unwrap();
    let mut system = sysinfo::System::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let Some(parts) = pattern.captures(name) else {
            continue;
        };
        if !matches!(
            (&parts[1], &parts[3]),
            ("qc-recitation", "wav") | ("qc-mix", "f32le") | ("qurancaption-seg", "ogg")
        ) {
            continue;
        }
        let Ok(pid) = parts[2].parse::<u32>() else {
            continue;
        };
        if pid == std::process::id() || system.refresh_process(sysinfo::Pid::from_u32(pid)) {
            continue;
        }
        if entry.file_type().is_ok_and(|t| t.is_file()) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(all(test, desktop))]
#[test]
/// La réservation couvre aussi les silences et se libère après annulation.
fn segmentation_space_budget() {
    let plan = serde_json::json!({"audios":[{"end": 3600.0}, {"end": 50.0}]});
    assert_eq!(required_bytes(&plan), 172_800_000);
    let op = super::operation::Operation::default();
    let needed = required_bytes(&plan);
    assert!(wait_for_space(needed, &op, || Some(needed - 1)).is_err());
    let first = wait_for_space(needed, &op, || Some(needed * 2)).unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    let second = std::thread::spawn(move || {
        wait_for_space(needed, &op, || {
            let _ = tx.send(());
            Some(needed * 2)
        })
    });
    rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
    assert!(!second.is_finished());
    drop(first);
    drop(second.join().unwrap().unwrap());
    assert_eq!(*RESERVED.lock().unwrap(), 0);
    let cancelled = super::operation::Operation::default();
    cancelled
        .stop
        .store(true, std::sync::atomic::Ordering::Release);
    assert!(wait_for_space(needed, &cancelled, || Some(u64::MAX)).is_err());
}

/// Vérifie qu’un ancien fichier isolé est supprimé sans toucher au processus courant.
#[cfg(all(test, desktop))]
#[test]
fn segmentation_cleanup() {
    let dir = tempfile::tempdir().unwrap();
    let stale = dir
        .path()
        .join("qc-recitation-4294967294-1798047445000000000-1.wav");
    let own = dir.path().join(format!(
        "qc-recitation-{}-1798047445000000000-1.wav",
        std::process::id()
    ));
    let other = dir
        .path()
        .join("qc-mix-4294967294-1798047445000000000-1.wav");
    for path in [&stale, &own, &other] {
        std::fs::write(path, []).unwrap();
    }
    cleanup_in(dir.path());
    assert!(!stale.exists() && own.exists() && other.exists());
}
