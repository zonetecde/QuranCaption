use crate::utils::process::configure_command_no_window;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Seek};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

type Stamp = (u64, SystemTime);
type Versions = HashMap<(PathBuf, String), (Stamp, String)>;
static VERSIONS: OnceLock<Mutex<Versions>> = OnceLock::new();

/// Identifie une version de fichier pour invalider les contrôles après un remplacement.
pub fn stamp(path: &Path) -> io::Result<Stamp> {
    let metadata = fs::metadata(path)?;
    Ok((metadata.len(), metadata.modified()?))
}

/// Exécute une sonde locale avec une durée et un volume de sortie bornés.
pub fn output(path: &Path, args: &[&str]) -> io::Result<String> {
    // Le premier lancement des outils téléchargés peut être ralenti par l’analyse antivirus.
    output_with_timeout(path, args, Duration::from_secs(60))
}

/// Borne le temps d'attente et arrête la sonde si le processus ne répond pas.
fn output_with_timeout(path: &Path, args: &[&str], timeout: Duration) -> io::Result<String> {
    let mut stdout = tempfile::tempfile()?;
    let mut stderr = tempfile::tempfile()?;
    let mut command = Command::new(path);
    configure_command_no_window(&mut command);
    let mut child = command
        .args(args)
        .stdin(Stdio::null())
        .stderr(stderr.try_clone()?)
        .stdout(stdout.try_clone()?)
        .spawn()?;
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            if !status.success() {
                stderr.rewind()?;
                let mut detail = Vec::new();
                stderr.take(2048).read_to_end(&mut detail)?;
                return Err(io::Error::other(format!(
                    "{} exited with {status}: {}",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    String::from_utf8_lossy(&detail).trim()
                )));
            }
            stdout.rewind()?;
            let mut text = Vec::new();
            stdout.take(256 * 1024).read_to_end(&mut text)?;
            return Ok(String::from_utf8_lossy(&text).into_owned());
        }
        if started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                format!("Media tool probe timed out after {} s", timeout.as_secs()),
            ));
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Extrait les trois nombres d'une version, indépendamment du suffixe du fournisseur.
fn version(text: &str) -> Option<(u32, u32, u32)> {
    let mut fields = text
        .trim_start_matches('v')
        .split(|ch: char| !ch.is_ascii_digit());
    Some((
        fields.next()?.parse().ok()?,
        fields.next()?.parse().ok()?,
        fields.next()?.parse().ok()?,
    ))
}

/// Vérifie les codecs et filtres nécessaires aux sorties et traitements de Quran Caption.
fn check_ffmpeg(path: &Path) -> io::Result<()> {
    let encoders = output(path, &["-hide_banner", "-encoders"])?;
    let filters = output(path, &["-hide_banner", "-filters"])?;
    let has = |result: &str, name: &str| {
        result
            .lines()
            .any(|line| line.split_whitespace().nth(1) == Some(name))
    };
    for (result, names) in [
        (
            &encoders,
            &[
                "libx264",
                "libx265",
                "libvpx-vp9",
                "prores_ks",
                "aac",
                "libmp3lame",
            ][..],
        ),
        (
            &filters,
            &["afftdn", "amix", "aresample", "atempo", "loudnorm"][..],
        ),
    ] {
        if let Some(name) = names.iter().find(|name| !has(result, name)) {
            return Err(io::Error::other(format!("FFmpeg feature missing: {name}")));
        }
    }
    Ok(())
}

/// Vérifie l'identité, la version et les capacités du binaire. Les échecs restent réessayables.
pub fn check(path: &Path, name: &str) -> io::Result<String> {
    let stamp = stamp(path)?;
    let key = (path.to_owned(), name.to_owned());
    let cache = VERSIONS.get_or_init(Mutex::default);
    if let Some((old, line)) = cache.lock().unwrap().get(&key) {
        if *old == stamp {
            return Ok(line.clone());
        }
    }

    let result = match name {
        // Ne pas charger les réglages ni les extensions de l'utilisateur pendant le test.
        "yt-dlp" => output(path, &["--ignore-config", "--no-plugin-dirs", "--version"]),
        "node" => output_with_timeout(path, &["--version"], Duration::from_secs(15)),
        "ffmpeg" | "ffprobe" => output(path, &["-version"]),
        _ => output(path, &["--version"]),
    }?;
    let line = result.lines().next().unwrap_or("").trim();
    let compatible = match name {
        "ffmpeg" | "ffprobe" => line.starts_with(&format!("{name} version ")),
        "yt-dlp" => version(line).is_some_and(|v| v >= (2026, 12, 6)),
        "deno" => line
            .strip_prefix("deno ")
            .and_then(version)
            .is_some_and(|v| v >= (2, 3, 0)),
        "node" => version(line).is_some_and(|v| v >= (22, 0, 0)),
        _ => false,
    };
    if !compatible {
        return Err(io::Error::other(format!(
            "Incompatible {name} version: {line}"
        )));
    }
    if name == "ffmpeg" {
        check_ffmpeg(path)?;
    }
    cache.lock().unwrap().insert(key, (stamp, line.to_owned()));
    Ok(line.to_owned())
}
