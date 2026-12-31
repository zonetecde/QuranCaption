use super::{resolver, windows_probe};
use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Cursor, Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use tokio::io::AsyncWriteExt;

const SEED: &str = include_str!("windows-media-tools.seed.json");
const CATALOGUE_URL: &str =
    "https://github.com/zonetecde/QuranCaption/releases/download/windows-media-tools/catalogue.json";
const MAX_CATALOGUE_BYTES: usize = 32 * 1024;
const MAX_PAYLOAD_BYTES: u64 = 512 * 1024 * 1024;
// Le ZIP de secours contient les mêmes exécutables que le 7z de cette révision.
const MEDIA_7Z_HASH: &str = "1a86f2c8b51b4990ae9a0b0f8bd4f345f5c79389d293ac3fda128a58ec507b16";
const MEDIA_ZIP_SIZE: u64 = 264_268_459;
static MANAGER: OnceLock<Dependencies> = OnceLock::new();

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Package {
    Media,
    YtDlp,
    Deno,
}

impl Package {
    const ALL: [Self; 3] = [Self::Media, Self::YtDlp, Self::Deno];

    /// Noms logiques autorisés, indépendants du contenu de l'archive.
    fn tools(self) -> &'static [&'static str] {
        match self {
            Self::Media => &["ffmpeg", "ffprobe"],
            Self::YtDlp => &["yt-dlp"],
            Self::Deno => &["deno"],
        }
    }

    /// Dossier persistant propre au composant.
    fn directory(self) -> &'static str {
        match self {
            Self::Media => "media",
            Self::YtDlp => "yt-dlp",
            Self::Deno => "deno",
        }
    }
}

#[derive(Clone, Deserialize)]
struct PayloadFile {
    name: String,
    size: u64,
    sha256: String,
}

#[derive(Clone, Deserialize)]
struct Payload {
    version: String,
    url: String,
    size: u64,
    sha256: String,
    files: Vec<PayloadFile>,
}

#[derive(Clone, Deserialize)]
struct Catalogue {
    revision: u64,
    packages: BTreeMap<Package, Payload>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Receipt {
    document: String,
    signature: Option<String>,
}

#[derive(Clone)]
struct Release {
    catalogue: Catalogue,
    receipt: Receipt,
}

struct Installed {
    directory: PathBuf,
    release: Release,
}

type VerifiedFiles = HashMap<PathBuf, ((u64, SystemTime), String)>;

struct Dependencies {
    root: PathBuf,
    key: String,
    release: Mutex<Release>,
    verified: Mutex<VerifiedFiles>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DependencyError {
    Unavailable,
    Busy,
    CatalogueChanged,
    Network,
    Verification,
    Installation,
    #[serde(untagged)]
    Detailed {
        code: Box<DependencyError>,
        detail: String,
        step: &'static str,
        os_code: Option<i32>,
        http_status: Option<u16>,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStatus {
    package: Package,
    windows_build: Option<u32>,
    zip_size: Option<u64>,
    state: &'static str,
    installed_version: Option<String>,
    available_version: String,
    update_available: bool,
    revision: u64,
    size: u64,
}

#[derive(Serialize, Clone)]
pub struct DependencyProgress {
    phase: &'static str,
    received: u64,
    total: u64,
}

/// Associe la gestion des outils au stockage local de l'utilisateur et à la clé de l'application.
pub fn init(app: &tauri::AppHandle) {
    let Ok(data) = crate::storage::v4_dir(app) else {
        return;
    };
    let key = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater["pubkey"].as_str());
    let receipt = Receipt {
        document: SEED.to_owned(),
        signature: None,
    };
    if let Ok(release) = verify_receipt(receipt, "") {
        let _ = MANAGER.set(Dependencies {
            root: data.join("media-tools"),
            key: key.unwrap_or_default().to_owned(),
            release: Mutex::new(release),
            verified: Mutex::default(),
        });
    }
}

/// Retourne une erreur stable à l'interface et conserve le diagnostic natif.
fn report(code: DependencyError, error: impl std::fmt::Display) -> DependencyError {
    log::warn!("media-tools: {error}");
    DependencyError::Detailed {
        code: Box::new(code),
        detail: error.to_string(),
        step: "unknown",
        os_code: None,
        http_status: None,
    }
}

/// Sépare les codes de diagnostic du texte local qui peut contenir un chemin privé.
fn io_failure(code: DependencyError, step: &'static str, error: io::Error) -> DependencyError {
    let detail = format!("{step}: {error}");
    log::warn!("media-tools: {detail}");
    DependencyError::Detailed {
        code: Box::new(code),
        detail,
        step,
        os_code: error.raw_os_error(),
        http_status: None,
    }
}

/// Valide la signature avant d'interpréter le catalogue, puis vérifie son contrat d'installation.
fn verify_receipt(receipt: Receipt, key: &str) -> io::Result<Release> {
    if let Some(signature) = &receipt.signature {
        let decode = |value: &str| -> io::Result<String> {
            let bytes = STANDARD.decode(value.trim()).map_err(io::Error::other)?;
            String::from_utf8(bytes).map_err(io::Error::other)
        };
        let key = PublicKey::decode(&decode(key)?).map_err(io::Error::other)?;
        let signature = Signature::decode(&decode(signature)?).map_err(io::Error::other)?;
        key.verify(receipt.document.as_bytes(), &signature, false)
            .map_err(io::Error::other)?;
    } else if receipt.document.replace("\r\n", "\n") != SEED.replace("\r\n", "\n") {
        return Err(io::Error::other("Unsigned media tools catalogue"));
    }

    let catalogue: Catalogue = serde_json::from_str(&receipt.document)?;
    let valid_hash = |hash: &str| {
        hash.len() == 64
            && hash
                .bytes()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    };
    let valid_size = |size| (1..=MAX_PAYLOAD_BYTES).contains(&size);
    if catalogue.revision == 0 || catalogue.packages.len() != Package::ALL.len() {
        return Err(io::Error::other("Invalid media tools catalogue"));
    }
    for package in Package::ALL {
        let tools = package.tools();
        let payload = catalogue
            .packages
            .get(&package)
            .ok_or_else(|| io::Error::other("Media tool missing from catalogue"))?;
        if payload.version.is_empty()
            || !reqwest::Url::parse(&payload.url).is_ok_and(|url| url.scheme() == "https")
            || !valid_size(payload.size)
            || !valid_hash(&payload.sha256)
            || payload.files.len() != tools.len()
            || !tools.iter().all(|name| {
                payload.files.iter().any(|file| {
                    file.name == format!("{name}.exe")
                        && valid_size(file.size)
                        && valid_hash(&file.sha256)
                })
            })
        {
            return Err(io::Error::other("Invalid media tool payload"));
        }
    }
    Ok(Release { catalogue, receipt })
}

impl Dependencies {
    /// Mémorise le catalogue authentifié le plus récent, y compris après un redémarrage.
    fn remember(&self, release: &Release) {
        let mut current = self.release.lock().unwrap();
        if release.catalogue.revision > current.catalogue.revision {
            *current = release.clone();
        }
    }

    /// Énumère les publications terminées de la plus récente à la plus ancienne.
    fn publications(&self, package: Package) -> Vec<PathBuf> {
        let root = self.root.join(package.directory());
        let mut paths: Vec<_> = fs::read_dir(root)
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .filter(|entry| {
                entry.file_type().is_ok_and(|kind| kind.is_dir())
                    && entry.file_name().to_string_lossy().starts_with("ready-")
                    && !incomplete_publication(&entry.path())
            })
            .map(|entry| entry.path())
            .collect();
        paths.sort_unstable_by(|a, b| b.cmp(a));
        paths
    }

    /// Vérifie un fichier installé une fois par processus et après toute modification détectée.
    fn verified_file(&self, path: &Path, file: &PayloadFile) -> io::Result<()> {
        let stamp = windows_probe::stamp(path)?;
        if stamp.0 != file.size {
            return Err(io::Error::other("Unexpected executable size"));
        }
        if self
            .verified
            .lock()
            .unwrap()
            .get(path)
            .is_some_and(|(key, hash)| *key == stamp && *hash == file.sha256)
        {
            return Ok(());
        }
        let mut digest = Sha256::new();
        let mut input = File::open(path)?;
        let mut bytes = vec![0; 128 * 1024];
        loop {
            let size = input.read(&mut bytes)?;
            if size == 0 {
                break;
            }
            digest.update(&bytes[..size]);
        }
        if format!("{:x}", digest.finalize()) != file.sha256 || windows_probe::stamp(path)? != stamp
        {
            return Err(io::Error::other("Unexpected executable SHA-256"));
        }
        self.verified
            .lock()
            .unwrap()
            .insert(path.to_owned(), (stamp, file.sha256.clone()));
        Ok(())
    }

    /// Ignore les dossiers partiels ou corrompus et revient à la dernière version fonctionnelle.
    fn installed(&self, package: Package) -> Option<Installed> {
        for directory in self.publications(package) {
            let mut json = Vec::new();
            let Ok(file) = File::open(directory.join("receipt.json")) else {
                continue;
            };
            if file
                .take(MAX_CATALOGUE_BYTES as u64 + 1)
                .read_to_end(&mut json)
                .is_err()
                || json.len() > MAX_CATALOGUE_BYTES
            {
                continue;
            }
            let release = serde_json::from_slice(&json)
                .map_err(io::Error::other)
                .and_then(|receipt| verify_receipt(receipt, &self.key));
            let Ok(release) = release else {
                continue;
            };
            self.remember(&release);
            let payload = &release.catalogue.packages[&package];
            if payload.files.iter().all(|file| {
                self.verified_file(&directory.join(&file.name), file)
                    .is_ok()
            }) && package.tools().iter().all(|name| {
                windows_probe::check(&directory.join(format!("{name}.exe")), name).is_ok()
            }) {
                return Some(Installed { directory, release });
            }
        }
        None
    }

    /// Combine l'état des outils gérés et des installations Windows déjà compatibles.
    fn status(&self) -> Vec<DependencyStatus> {
        let windows_build = sysinfo::System::kernel_version().and_then(|v| v.parse().ok());
        let installed = Package::ALL.map(|package| self.installed(package));
        let release = self.release.lock().unwrap().clone();
        Package::ALL
            .into_iter()
            .zip(installed)
            .map(|(package, managed)| {
                let payload = &release.catalogue.packages[&package];
                let (state, installed_version, update_available) = if let Some(active) = managed {
                    let old = &active.release.catalogue.packages[&package];
                    (
                        "installed",
                        Some(old.version.clone()),
                        active.release.catalogue.revision < release.catalogue.revision
                            && old.sha256 != payload.sha256,
                    )
                } else {
                    let debug = package
                        .tools()
                        .iter()
                        .map(|name| resolver::resolve_binary_debug(name))
                        .collect::<Vec<_>>();
                    let ready = debug.iter().all(|tool| tool.resolved_path.is_some());
                    if ready {
                        ("detected", None, false)
                    } else if package == Package::Deno && resolver::resolve_binary("node").is_some()
                    {
                        ("detected", Some("Node.js".to_owned()), false)
                    } else if !self.publications(package).is_empty()
                        || debug.iter().any(|tool| {
                            tool.attempts.iter().any(|attempt| {
                                attempt.outcome != "missing" && attempt.outcome != "ok"
                            })
                        })
                    {
                        ("incompatible", None, false)
                    } else {
                        ("missing", None, false)
                    }
                };
                DependencyStatus {
                    package,
                    windows_build,
                    zip_size: (package == Package::Media && payload.sha256 == MEDIA_7Z_HASH)
                        .then_some(MEDIA_ZIP_SIZE),
                    state,
                    installed_version,
                    update_available,
                    size: payload.size,
                    available_version: payload.version.clone(),
                    revision: release.catalogue.revision,
                }
            })
            .collect()
    }
}

/// Retourne uniquement un chemin géré dont la publication est valide.
pub fn resolve(name: &str) -> Option<PathBuf> {
    let package = Package::ALL
        .into_iter()
        .find(|package| package.tools().contains(&name))?;
    let installed = MANAGER.get()?.installed(package)?;
    Some(installed.directory.join(format!("{name}.exe")))
}

/// Choisit un moteur JavaScript compatible pour les challenges YouTube.
pub fn js_runtime() -> Option<String> {
    ["deno", "node"]
        .into_iter()
        .find_map(|name| resolver::resolve_binary(name).map(|path| format!("{name}:{path}")))
}

/// Utilise HTTPS également après redirection et borne les attentes en cas de réseau interrompu.
fn client(timeout: Duration) -> Result<reqwest::Client, DependencyError> {
    reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(8))
        .read_timeout(Duration::from_secs(25))
        .timeout(timeout)
        .build()
        .map_err(|error| report(DependencyError::Network, error))
}

/// Détecte les composants utilisables sans contact réseau.
#[tauri::command]
pub async fn media_dependencies_status() -> Result<Vec<DependencyStatus>, DependencyError> {
    let manager = MANAGER.get().ok_or(DependencyError::Unavailable)?;
    tauri::async_runtime::spawn_blocking(move || manager.status())
        .await
        .map_err(|error| report(DependencyError::Installation, error))
}

/// Récupère un nouveau catalogue signé sans intervenir sur les installations en service.
#[tauri::command]
pub async fn media_dependencies_check_updates() -> Result<Vec<DependencyStatus>, DependencyError> {
    let manager = MANAGER.get().ok_or(DependencyError::Unavailable)?;
    let mut response = client(Duration::from_secs(12))?
        .get(CATALOGUE_URL)
        .send()
        .await
        .map_err(|error| report(DependencyError::Network, error))?;
    // La première distribution peut utiliser uniquement le catalogue signé avec l'application.
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return media_dependencies_status().await;
    }
    response = response
        .error_for_status()
        .map_err(|error| report(DependencyError::Network, error))?;
    let mut json = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| report(DependencyError::Network, error))?
    {
        if json.len() + chunk.len() > MAX_CATALOGUE_BYTES {
            return Err(DependencyError::Verification);
        }
        json.extend_from_slice(&chunk);
    }
    let receipt: Receipt = serde_json::from_slice(&json)
        .map_err(|error| report(DependencyError::Verification, error))?;
    if receipt.signature.is_none() {
        return Err(DependencyError::Verification);
    }
    let release = verify_receipt(receipt, &manager.key)
        .map_err(|error| report(DependencyError::Verification, error))?;
    manager.remember(&release);
    media_dependencies_status().await
}

/// Envoie la progression depuis le téléchargement et les étapes locales.
fn progress(channel: &Channel<DependencyProgress>, phase: &'static str, received: u64, total: u64) {
    let _ = channel.send(DependencyProgress {
        phase,
        received,
        total,
    });
}

/// Télécharge en flux et vérifie exactement la taille et la somme authentifiées.
async fn download(
    payload: &Payload,
    path: &Path,
    channel: &Channel<DependencyProgress>,
) -> Result<(), DependencyError> {
    let io_error = |error| io_failure(DependencyError::Installation, "write_download", error);
    let network_error = |error: reqwest::Error| {
        let mut failure = report(DependencyError::Network, &error);
        if let DependencyError::Detailed {
            step, http_status, ..
        } = &mut failure
        {
            *step = if error.is_timeout() {
                "timeout"
            } else if error.is_connect() {
                "connect"
            } else {
                "download"
            };
            *http_status = error.status().map(|status| status.as_u16());
        }
        failure
    };
    let mut response = client(Duration::from_secs(20 * 60))?
        .get(&payload.url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(network_error)?;
    let mut file = tokio::fs::File::create(path).await.map_err(io_error)?;
    let mut digest = Sha256::new();
    let mut received = 0;
    let mut updated = Instant::now();
    progress(channel, "downloading", 0, payload.size);
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        received += chunk.len() as u64;
        if received > payload.size {
            return Err(io_failure(
                DependencyError::Verification,
                "archive_size",
                io::Error::other("Download too large"),
            ));
        }
        digest.update(&chunk);
        file.write_all(&chunk).await.map_err(io_error)?;
        if updated.elapsed() >= Duration::from_millis(100) {
            progress(channel, "downloading", received, payload.size);
            updated = Instant::now();
        }
    }
    file.flush().await.map_err(io_error)?;
    progress(channel, "verifying", received, payload.size);
    if received != payload.size {
        return Err(io_failure(
            DependencyError::Verification,
            "archive_size",
            io::Error::other("Incomplete download"),
        ));
    }
    if format!("{:x}", digest.finalize()) != payload.sha256 {
        return Err(io_failure(
            DependencyError::Verification,
            "archive_hash",
            io::Error::other("Unexpected archive SHA-256"),
        ));
    }
    Ok(())
}

/// Attend un verrou Windows temporaire sans rejouer l'extraction ni ignorer les erreurs d'intégrité.
pub(crate) fn retry_locked<T>(mut operation: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for delay in [100, 200, 400, 800, 1600] {
        match operation() {
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 33)) => {
                std::thread::sleep(Duration::from_millis(delay));
            }
            result => return result,
        }
    }
    operation()
}

/// Extrait une entrée à destination d'un fichier choisi par l'application.
fn copy_entry(reader: &mut dyn Read, directory: &Path, file: &PayloadFile) -> io::Result<()> {
    let mut output = retry_locked(|| File::create_new(directory.join(&file.name)))?;
    if io::copy(&mut reader.take(file.size + 1), &mut output)? != file.size {
        return Err(io::Error::other("Unexpected extracted size"));
    }
    Ok(())
}

/// Extrait seulement les exécutables attendus. Les chemins déclarés par l'archive ne sont jamais utilisés.
fn extract(
    package: Package,
    payload: &Payload,
    archive: &Path,
    directory: &Path,
) -> io::Result<()> {
    match package {
        Package::YtDlp => fs::rename(archive, directory.join("yt-dlp.exe")),
        Package::Deno => {
            let mut archive =
                zip::ZipArchive::new(File::open(archive)?).map_err(io::Error::other)?;
            let mut entry = archive.by_name("deno.exe").map_err(io::Error::other)?;
            copy_entry(&mut entry, directory, &payload.files[0])
        }
        Package::Media if payload.url.ends_with(".zip") => {
            let mut archive = zip::ZipArchive::new(retry_locked(|| File::open(archive))?)
                .map_err(io::Error::other)?;
            for file in &payload.files {
                let path = format!("ffmpeg-{}-full_build/bin/{}", payload.version, file.name);
                let mut entry = archive.by_name(&path).map_err(io::Error::other)?;
                copy_entry(&mut entry, directory, file)?;
            }
            Ok(())
        }
        Package::Media => {
            // BCJ2 alterne les lectures par octet entre plusieurs flux. Charger l'archive
            // déjà vérifiée en mémoire évite de repositionner le fichier à chaque lecture.
            let source = Cursor::new(retry_locked(|| fs::read(archive))?);
            let mut archive =
                sevenz_rust2::ArchiveReader::new(source, sevenz_rust2::Password::empty())
                    .map_err(io::Error::other)?;
            archive
                .for_each_entries(|entry, reader| {
                    let name = entry.name().rsplit('/').next().unwrap_or("");
                    if let Some(file) = payload.files.iter().find(|file| file.name == name) {
                        copy_entry(reader, directory, file)?;
                    } else {
                        // Les entrées d'un bloc solide partagent le même flux décompressé.
                        io::copy(reader, &mut io::sink())?;
                    }
                    Ok(true)
                })
                .map_err(io::Error::other)
        }
    }
}

/// Encode et relit une image afin de vérifier le fonctionnement réel des deux outils ensemble.
fn test_media(directory: &Path) -> io::Result<()> {
    let sample = directory.join("probe.mp4");
    let output = sample
        .to_str()
        .ok_or_else(|| io::Error::other("Invalid media tool path"))?;
    let probe = |name: &str, args: &[&str]| {
        retry_locked(|| windows_probe::output(&directory.join(name), args))
    };
    probe(
        "ffmpeg.exe",
        &[
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=s=16x16:r=10",
            "-frames:v",
            "1",
            "-c:v",
            "libx264",
            output,
        ],
    )?;
    let codec = probe(
        "ffprobe.exe",
        &[
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name",
            "-of",
            "default=nw=1:nk=1",
            output,
        ],
    )?;
    if codec.trim() != "h264" {
        return Err(io::Error::other("FFprobe could not verify the sample"));
    }
    retry_locked(|| fs::remove_file(&sample))
}

/// Un reçu absent ou vide signale une préparation interrompue. Un refus de lecture ne justifie pas une suppression.
fn incomplete_publication(dir: &Path) -> bool {
    match fs::metadata(dir.join("receipt.json")) {
        Ok(meta) => meta.len() == 0,
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    }
}

/// Nettoie les dossiers de préparation d'une installation interrompue sous le verrou Windows.
fn clean_staging(root: &Path) {
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if entry.file_type().is_ok_and(|kind| kind.is_dir())
                && (name.starts_with(".stage-")
                    || (name.starts_with("ready-") && incomplete_publication(&entry.path())))
            {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

/// Réserve le chemin définitif et le reçu exclusif avant de télécharger les outils.
fn prepare_publication(
    root: &Path,
    revision: u64,
) -> Result<(tempfile::TempDir, File), DependencyError> {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let staging = tempfile::Builder::new()
        .prefix(&format!("ready-{revision:020}-{time:039}-"))
        .tempdir_in(root)
        .map_err(|e| io_failure(DependencyError::Installation, "create_staging_folder", e))?;
    let receipt = retry_locked(|| {
        File::options()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .open(staging.path().join("receipt.json"))
    })
    .map_err(|e| io_failure(DependencyError::Installation, "write_receipt", e))?;
    Ok((staging, receipt))
}

/// Prépare, authentifie et teste un composant avant de publier sa nouvelle version en une opération.
#[tauri::command]
pub async fn install_media_dependency(
    package: Package,
    revision: u64,
    repair: bool,
    use_zip: Option<bool>,
    on_progress: Channel<DependencyProgress>,
) -> Result<Vec<DependencyStatus>, DependencyError> {
    if !cfg!(target_arch = "x86_64") {
        return Err(DependencyError::Unavailable);
    }
    let manager = MANAGER.get().ok_or(DependencyError::Unavailable)?;
    let io_error = |step, error| io_failure(DependencyError::Installation, step, error);
    let root = manager.root.join(package.directory());
    fs::create_dir_all(&root).map_err(|e| io_error("create_folder", e))?;
    // Windows libère le verrou même si le processus est interrompu.
    let lock = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .share_mode(0)
        .open(root.join("install.lock"))
        .map_err(|error| {
            let code = if error.raw_os_error() == Some(32) {
                DependencyError::Busy
            } else {
                DependencyError::Installation
            };
            io_failure(code, "lock_folder", error)
        })?;
    let previous = tauri::async_runtime::spawn_blocking(move || manager.installed(package))
        .await
        .map_err(|error| report(DependencyError::Installation, error))?;
    let release = manager.release.lock().unwrap().clone();
    if release.catalogue.revision != revision {
        return Err(DependencyError::CatalogueChanged);
    }
    let mut payload = release.catalogue.packages[&package].clone();
    if !repair
        && previous
            .as_ref()
            .is_some_and(|item| item.release.catalogue.packages[&package].sha256 == payload.sha256)
    {
        return media_dependencies_status().await;
    }
    // Garder le reçu d'origine pour vérifier les deux exécutables à chaque démarrage.
    if use_zip == Some(true) {
        if package != Package::Media || payload.sha256 != MEDIA_7Z_HASH {
            return Err(DependencyError::CatalogueChanged);
        }
        payload.url =
            "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-full_build.zip"
                .into();
        payload.size = MEDIA_ZIP_SIZE;
        payload.sha256 = "f9a83be8f97b8989a223a15e4af234accd0842bacf7c126af5a3aae759785e48".into();
    }
    clean_staging(&root);
    let (staging, receipt_file) = prepare_publication(&root, revision)?;
    let archive = staging.path().join("download");
    download(&payload, &archive, &on_progress).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut receipt_file = receipt_file;
        let dir = staging.path();
        progress(&on_progress, "extracting", payload.size, payload.size);
        extract(package, &payload, &archive, dir).map_err(|e| io_error("extract", e))?;
        if archive.is_file() {
            retry_locked(|| fs::remove_file(&archive))
                .map_err(|e| io_error("remove_archive", e))?;
        }
        progress(&on_progress, "testing", payload.size, payload.size);
        for file in &payload.files {
            retry_locked(|| manager.verified_file(&dir.join(&file.name), file))
                .map_err(|e| io_failure(DependencyError::Verification, "verify_executable", e))?;
        }
        for name in package.tools() {
            retry_locked(|| windows_probe::check(&dir.join(format!("{name}.exe")), name))
                .map_err(|e| io_error(name, e))?;
        }
        if package == Package::Media {
            test_media(dir).map_err(|e| io_error("test_mp4", e))?;
        }
        let receipt = serde_json::to_vec(&release.receipt)
            .map_err(|error| report(DependencyError::Installation, error))?;
        // Windows peut bloquer le renommage du dossier après les sondes. Seule la fermeture
        // du reçu complet rend ces fichiers accessibles au résolveur.
        receipt_file
            .write_all(&receipt)
            .map_err(|e| io_error("write_receipt", e))?;
        let ready = staging.keep();
        drop(receipt_file);
        for outdated in manager.publications(package) {
            if outdated != ready
                && !previous
                    .as_ref()
                    .is_some_and(|item| item.directory == outdated)
            {
                // Un ancien export peut encore utiliser le binaire. Windows diffère alors le nettoyage.
                let _ = fs::remove_dir_all(outdated);
            }
        }
        drop(lock);
        Ok(manager.status())
    })
    .await
    .map_err(|error| report(DependencyError::Installation, error))?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vérifie la reprise après un verrou et la remontée immédiate d'un disque plein.
    #[test]
    fn retries_only_windows_locks() {
        let mut attempts = 0;
        let result = retry_locked(|| {
            attempts += 1;
            Err::<(), _>(io::Error::from_raw_os_error(if attempts == 1 {
                32
            } else {
                112
            }))
        });
        assert_eq!(attempts, 2);
        let failure = io_failure(
            DependencyError::Installation,
            "extract",
            result.unwrap_err(),
        );
        let data = serde_json::to_value(failure).unwrap();
        assert_eq!(data["code"], "installation");
        assert_eq!(data["step"], "extract");
        assert_eq!(data["os_code"], 112);
    }

    /// Simule un lecteur Windows qui autorise les accès mais interdit le renommage du dossier.
    fn lock_directory(dir: &Path) -> File {
        File::options()
            .read(true)
            .share_mode(3) // FILE_SHARE_READ | FILE_SHARE_WRITE, sans FILE_SHARE_DELETE
            .custom_flags(0x02000000) // FILE_FLAG_BACKUP_SEMANTICS
            .open(dir)
            .unwrap()
    }

    /// Le reçu reste invisible pendant la préparation, même si Windows bloque le renommage.
    #[test]
    fn publishes_without_renaming_locked_directory() {
        let root = tempfile::tempdir().unwrap();
        let (staging, mut receipt) = prepare_publication(root.path(), 1)
            .unwrap_or_else(|e| panic!("{}", serde_json::to_string(&e).unwrap()));
        let dir = staging.path();
        let _reader = lock_directory(dir);
        assert!(matches!(
            fs::rename(dir, root.path().join("moved"))
                .unwrap_err()
                .raw_os_error(),
            Some(5 | 32)
        ));
        assert!(incomplete_publication(dir));
        receipt.write_all(b"{}").unwrap();
        assert!(File::open(dir.join("receipt.json")).is_err());
        let ready = staging.keep();
        drop(receipt);
        assert!(!incomplete_publication(&ready));
        assert_eq!(fs::read(ready.join("receipt.json")).unwrap(), b"{}");
    }

    /// Au redémarrage, seuls les dossiers interrompus sont éliminés sous le verrou d'installation.
    #[test]
    fn cleans_only_unpublished_directories() {
        let root = tempfile::tempdir().unwrap();
        let previous = root.path().join("ready-previous");
        fs::create_dir(&previous).unwrap();
        fs::write(previous.join("receipt.json"), b"previous").unwrap();
        let (pending, receipt) = prepare_publication(root.path(), 1)
            .unwrap_or_else(|e| panic!("{}", serde_json::to_string(&e).unwrap()));
        drop(receipt);
        let interrupted = pending.keep();
        fs::create_dir(root.path().join("ready-empty")).unwrap();
        fs::create_dir(root.path().join(".stage-old")).unwrap();
        clean_staging(root.path());
        assert!(!interrupted.exists());
        assert!(!root.path().join("ready-empty").exists());
        assert!(!root.path().join(".stage-old").exists());
        assert!(previous.join("receipt.json").is_file());
    }

    /// Vérifie les deux archives publiées dans un dossier isolé, sans toucher aux outils de l'utilisateur.
    #[test]
    #[ignore = "Télécharge les archives Windows de FFmpeg (340 Mo)"]
    fn install_real_media_archives() {
        let temp = tempfile::tempdir().unwrap();
        let release = verify_receipt(
            Receipt {
                document: SEED.into(),
                signature: None,
            },
            "",
        )
        .unwrap();
        let revision = release.catalogue.revision;
        assert!(MANAGER
            .set(Dependencies {
                root: temp.path().join("Données de test").join("media-tools"),
                key: String::new(),
                release: Mutex::new(release),
                verified: Mutex::default(),
            })
            .is_ok());
        let manager = MANAGER.get().unwrap();
        let root = manager.root.join(Package::Media.directory());
        let mut previous = None;
        for zip in [false, true] {
            let reader = std::sync::Arc::new(OnceLock::new());
            let hold = reader.clone();
            let folder = root.clone();
            let result = tauri::async_runtime::block_on(install_media_dependency(
                Package::Media,
                revision,
                true,
                Some(zip),
                Channel::new(move |_| {
                    hold.get_or_init(|| {
                        let dir = fs::read_dir(&folder)
                            .unwrap()
                            .flatten()
                            .map(|entry| entry.path())
                            .find(|path| path.is_dir() && incomplete_publication(path))
                            .unwrap();
                        assert_eq!(manager.publications(Package::Media).len(), usize::from(zip));
                        lock_directory(&dir)
                    });
                    Ok(())
                }),
            ))
            .unwrap_or_else(|e| panic!("zip={zip}: {}", serde_json::to_string(&e).unwrap()));
            assert!(result
                .iter()
                .any(|tool| tool.package == Package::Media && tool.state == "installed"));
            assert!(reader.get().is_some());
            let active = manager.installed(Package::Media).unwrap().directory;
            assert_eq!(resolve("ffmpeg").unwrap(), active.join("ffmpeg.exe"));
            assert_eq!(resolve("ffprobe").unwrap(), active.join("ffprobe.exe"));
            if let Some(old) = previous {
                assert_ne!(active, old);
                fs::write(active.join("ffprobe.exe"), b"invalid").unwrap();
                assert_eq!(manager.installed(Package::Media).unwrap().directory, old);
            }
            previous = Some(active);
            eprintln!("FFmpeg + FFprobe OK (zip={zip})");
        }
    }

    /// Le catalogue intégré est valide, mais toute modification non signée est rejetée.
    #[test]
    fn only_embedded_catalogue_may_be_unsigned() {
        let receipt = Receipt {
            document: SEED.to_owned(),
            signature: None,
        };
        assert!(verify_receipt(receipt.clone(), "").is_ok());
        assert!(verify_receipt(
            Receipt {
                document: format!("{SEED}\n"),
                ..receipt
            },
            ""
        )
        .is_err());
    }

    /// Une archive ne peut ni dépasser la taille d'entrée signée ni remplacer un fichier extrait.
    #[test]
    fn extraction_checks_size_and_disallows_duplicates() {
        let staging = tempfile::tempdir().unwrap();
        let file = PayloadFile {
            name: "test.exe".to_owned(),
            size: 2,
            sha256: String::new(),
        };
        assert!(copy_entry(&mut &b"test"[..], staging.path(), &file).is_err());
        assert!(copy_entry(&mut &b"ok"[..], staging.path(), &file).is_err());
    }
}
