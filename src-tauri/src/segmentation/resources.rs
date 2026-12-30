use reqwest::{Client, StatusCode};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::Emitter;
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt},
    sync::Mutex,
};

#[derive(Clone, Copy, serde::Serialize, PartialEq, Debug)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Status {
    Platform,
    Architecture,
    #[cfg(target_os = "android")]
    Module,
    Checking,
    #[cfg(target_os = "android")]
    Installing,
    Missing,
    Downloading { progress: u64 },
    Retry,
    Storage,
    Invalid,
    Ready { letters: bool },
}

/// Détermine le support du binaire avant toute requête.
const fn platform() -> Status {
    if !cfg!(any(desktop, target_os = "android")) {
        Status::Platform
    } else if cfg!(any(
        all(any(windows, target_os = "linux"), target_arch = "x86_64"),
        all(
            any(target_os = "macos", target_os = "android"),
            any(target_arch = "aarch64", target_arch = "x86_64")
        )
    )) {
        Status::Checking
    } else {
        Status::Architecture
    }
}

static STATUS: std::sync::Mutex<Status> = std::sync::Mutex::new(platform());

/// Inclut la progression antérieure à l'ouverture de la modale.
#[tauri::command]
pub fn recitation_engine_status() -> Status {
    *STATUS.lock().unwrap()
}

/// Publie uniquement les transitions et la progression entière.
fn publish(app: &tauri::AppHandle, state: Status) {
    let mut current = STATUS.lock().unwrap();
    if *current != state {
        *current = state;
        drop(current);
        let _ = app.emit("qrtt-status", state);
    }
}

static INSTALL: Mutex<()> = Mutex::const_new(());

#[derive(serde::Deserialize)]
struct File {
    name: String,
    asset: String,
    size: u64,
    sha256: String,
}

impl From<std::io::Error> for Status {
    /// Une erreur locale de lecture ou d’écriture ne justifie pas un téléchargement.
    fn from(_: std::io::Error) -> Self {
        Self::Storage
    }
}

impl From<reqwest::Error> for Status {
    /// Différencie une ressource retirée des coupures de connexion.
    fn from(error: reqwest::Error) -> Self {
        if error.status() == Some(StatusCode::NOT_FOUND) {
            Self::Invalid
        } else if error.is_connect() {
            Self::Missing
        } else {
            Self::Retry
        }
    }
}

/// Vérifie aussi les fichiers déjà présents avant de lancer un exécutable.
async fn valid(path: &Path, file: &File) -> std::io::Result<bool> {
    let mut input = match fs::File::open(path).await {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        result => result?,
    };
    let meta = input.metadata().await?;
    if meta.len() != file.size {
        return Ok(false);
    }
    // Les modèles et références sont immuables entre deux installations. Ne jamais
    // dispenser les exécutables, bibliothèques ou téléchargements partiels du contrôle.
    static VERIFIED: std::sync::LazyLock<Mutex<std::collections::HashMap<PathBuf, (std::time::SystemTime, String)>>> =
        std::sync::LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));
    let stamp = meta.modified().ok().filter(|_| {
        matches!(path.extension().and_then(|s| s.to_str()), Some("onnx" | "npy" | "json" | "txt"))
    });
    if let Some(time) = stamp {
        if VERIFIED.lock().await.get(path).is_some_and(|(previous, digest)| *previous == time && *digest == file.sha256) {
            return Ok(true);
        }
    }
    let mut hash = Sha256::new();
    let mut block = vec![0; 131072];
    loop {
        let n = input.read(&mut block).await?;
        if n == 0 {
            break;
        }
        hash.update(&block[..n]);
    }
    let matches = format!("{:x}", hash.finalize()) == file.sha256;
    if matches {
        if let Some(time) = stamp {
            VERIFIED.lock().await.insert(path.to_owned(), (time, file.sha256.clone()));
        }
    }
    Ok(matches)
}

/// Reprend uniquement le préfixe de la version demandée. Le chemin actif reste intact en cas d'échec.
async fn fetch(
    client: &Client,
    release: &str,
    root: &Path,
    file: &File,
    progress: impl Fn(u64),
) -> Result<(), Status> {
    let target = root.join(&file.name);
    let part = root.join(format!("{}.part", file.asset.replace('/', "-")));
    let mut offset = match fs::metadata(&part).await {
        Ok(meta) => meta.len(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => 0,
        Err(e) => return Err(e.into()),
    };
    if offset >= file.size {
        if valid(&part, file).await? {
            return Ok(fs::rename(part, target).await?);
        }
        offset = 0;
    }
    loop {
        let mut request = client
            .get(format!("{release}/{}", file.asset))
            .header(reqwest::header::ACCEPT_ENCODING, "identity");
        if offset > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={offset}-"));
        }
        let mut response = request.send().await?;
        match response.status() {
            StatusCode::OK => offset = 0,
            StatusCode::PARTIAL_CONTENT
                if crate::storage::http::partial_total(&response, offset) == Some(file.size) => {}
            StatusCode::BAD_REQUEST
            | StatusCode::RANGE_NOT_SATISFIABLE
            | StatusCode::PARTIAL_CONTENT
                if offset > 0 =>
            {
                offset = 0;
                continue;
            }
            _ => {
                response.error_for_status()?;
                return Err(Status::Invalid);
            }
        }
        let mut output = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(offset == 0)
            .append(offset > 0)
            .open(&part)
            .await?;
        let mut received = offset;
        while let Some(chunk) = response.chunk().await? {
            received += chunk.len() as u64;
            if received > file.size {
                return Err(Status::Invalid);
            }
            output.write_all(&chunk).await?;
            progress(received);
        }
        output.flush().await?;
        drop(output);
        if received != file.size {
            return Err(Status::Retry);
        }
        if valid(&part, file).await? {
            return Ok(fs::rename(part, target).await?);
        }
        fs::remove_file(&part).await?;
        if offset == 0 {
            return Err(Status::Invalid);
        }
        // Un préfixe corrompu ne doit pas bloquer la réparation.
        offset = 0;
    }
}

/// Compare les ressources individuellement et ne compte que celles à réparer dans la progression.
async fn sync_files(
    client: &Client,
    release: &str,
    root: &Path,
    files: &[File],
    progress: impl Fn(u64),
) -> Result<(), Status> {
    fs::create_dir_all(root).await?;
    let mut pending = Vec::new();
    let mut total = 0;
    for file in files {
        if !valid(&root.join(&file.name), file).await? {
            pending.push(file);
            total += file.size;
        }
    }
    // zip.onnx signale une installation existante. Le recevoir en dernier pour qu'une
    // interruption pendant le téléchargement du moteur ne sélectionne pas le classique.
    if pending.iter().any(|file| file.name.starts_with("qrtt_letters")) {
        pending.sort_by_key(|file| file.name == "zip.onnx");
    }
    let mut done = 0;
    for file in pending {
        progress(done * 100 / total);
        let report = |n| progress((done + n) * 100 / total);
        match fetch(client, release, root, file, report).await {
            Err(Status::Missing | Status::Retry | Status::Invalid)
                if release == crate::quran_resources::RELEASE =>
            {
                fetch(client, crate::quran_resources::MIRROR, root, file, report).await?;
            }
            result => result?,
        }
        done += file.size;
    }
    #[cfg(target_os = "macos")]
    for file in files.iter().filter(|f| matches!(f.name.as_str(), super::desktop::ENGINE | super::desktop::LETTERS)) {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(
            root.join(&file.name),
            std::fs::Permissions::from_mode(0o700),
        )
        .await?;
    }
    // Ce répertoire plat est réservé au moteur. Attendre la validation de toute l'installation.
    let mut entries = fs::read_dir(root).await?;
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name();
        if entry.file_type().await?.is_file()
            && !files.iter().any(|f| name == f.name.as_str()) {
            fs::remove_file(entry.path()).await?;
        }
    }
    Ok(())
}

/// Vérifie les fichiers avant chaque exécution, sans démarrer d'installation en cours d'analyse.
pub(super) async fn installed(app: &tauri::AppHandle) -> Result<(PathBuf, bool), String> {
    let _lock = INSTALL.lock().await;
    let Status::Ready { letters } = recitation_engine_status() else {
        return Err("QRTT unavailable".into());
    };
    let (root, files, _) = manifest(app, letters).map_err(|e| format!("{e:?}"))?;
    for file in files {
        let status = match valid(&root.join(&file.name), &file).await {
            Ok(true) => continue,
            Ok(false) => Status::Missing,
            Err(_) => Status::Storage,
        };
        publish(app, status);
        return Err("QRTT resources".into());
    }
    Ok((root, letters))
}

/// Une mise à jour validée reste active même si un ancien client demande le classique.
fn use_letters(root: &Path, upgrade: bool) -> bool {
    upgrade || root.with_file_name("letters").is_file() || !root.join("zip.onnx").is_file()
}

/// Enregistre la mise à jour uniquement après vérification complète du moteur.
fn mark_updated(root: &Path) -> Result<(), Status> {
    std::fs::write(root.with_file_name("letters"), b"1")?;
    Ok(())
}

/// Sépare les bibliothèques livrées par Play des données téléchargeables.
fn manifest(app: &tauri::AppHandle, upgrade: bool) -> Result<(PathBuf, Vec<File>, bool), Status> {
    let root = crate::storage::v4_dir(app)
        .map_err(|_| Status::Storage)?
        .join("qrtt")
        .join("runtime");
    let letters = use_letters(&root, upgrade);
    let manifest = include_str!("qrtt.json");
    let mut groups: std::collections::HashMap<String, Vec<File>> =
        serde_json::from_str(manifest).map_err(|_| Status::Invalid)?;
    let mut files = groups.remove("shared").ok_or(Status::Invalid)?;
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        let bin = app.path().resource_dir()
            .map_err(|_| Status::Storage)?
            .join("binaries/qrtt");
        if !bin.join(super::desktop::ENGINE).is_file() || !bin.join("libonnxruntime.so").is_file()
            || (letters && !bin.join(super::desktop::LETTERS).is_file()) {
            return Err(Status::Platform);
        }
        let _ = super::desktop::LINUX_BIN.set(bin);
    }
    if !cfg!(any(target_os = "android", target_os = "linux")) {
        let platform = if cfg!(windows) {
            "win-x64"
        } else if cfg!(target_arch = "aarch64") {
            "osx-arm64"
        } else {
            "osx-x64"
        };
        let mut native = groups.remove(platform).ok_or(Status::Invalid)?;
        // Les versions antérieures au recalage ciblé restent utilisables. La taille
        // choisit la référence du manifeste, puis valid() contrôle toujours son empreinte.
        if !letters {
            if let Some(legacy) = groups.remove(&format!("{platform}-legacy")).and_then(|mut v| v.pop()) {
                if root.join(&legacy.name).metadata().is_ok_and(|m| m.len() == legacy.size) {
                    native[0] = legacy;
                }
            }
        }
        files.extend(native);
        if letters {
            files.extend(groups.remove(&format!("{platform}-letters")).ok_or(Status::Invalid)?);
        }
    }
    Ok((root, files, letters))
}

/// Compte les données encore à transférer, y compris les reprises partielles.
#[tauri::command]
pub async fn recitation_engine_download_size(
    app: tauri::AppHandle,
    tilawa: Option<bool>,
) -> Result<u64, String> {
    let (root, files) = if tilawa == Some(true) {
        tilawa_files(&app)
    } else {
        manifest(&app, false).map(|(root, files, _)| (root, files))
    }.map_err(|status| format!("{status:?}"))?;
    let mut remaining = 0;
    for file in files {
        if valid(&root.join(&file.name), &file).await.map_err(|error| error.to_string())? {
            continue;
        }
        let offset = fs::metadata(root.join(format!("{}.part", file.asset.replace('/', "-"))))
            .await
            .map(|metadata| metadata.len())
            .unwrap_or(0);
        remaining += file.size - if offset < file.size { offset } else { 0 };
    }
    Ok(remaining)
}

/// Détecte l'installation existante au lancement, sans télécharger de fichier.
pub(crate) async fn initialize_recitation_engine(app: tauri::AppHandle) {
    let status = async {
        if platform() != Status::Checking {
            return Err(platform());
        }
        #[cfg(target_os = "android")]
        prepare_android_module(&app, true).await?;
        let (root, files, letters) = manifest(&app, false)?;
        for file in files {
            if !valid(&root.join(&file.name), &file).await? {
                return Err(Status::Missing);
            }
        }
        Ok(Status::Ready { letters })
    }.await.unwrap_or_else(|status| status);
    // L'utilisateur a pu ouvrir la configuration pendant la vérification.
    if recitation_engine_status() == Status::Checking {
        publish(&app, status);
    }
}

/// Consulte ou installe le module Play avant de vérifier les ressources.
#[cfg(target_os = "android")]
async fn prepare_android_module(app: &tauri::AppHandle, check_only: bool) -> Result<(), Status> {
    use tauri_plugin_android_media::AndroidMediaExt;
    let handle = app.clone();
    let state = tauri::async_runtime::spawn_blocking(move || {
        handle.android_media().prepare_recitation(check_only)
    })
    .await
    .map_err(|_| Status::Module)?
    .map_err(|_| Status::Module)?;
    match state.as_str() {
        "ready" => Ok(()),
        "retry" => Err(Status::Retry),
        "missing" => Err(Status::Missing),
        "storage" => Err(Status::Storage),
        _ => Err(Status::Module),
    }
}

/// Installe uniquement les modules et données de la distribution en cours.
async fn install(app: &tauri::AppHandle, upgrade: bool) -> Result<Status, Status> {
    if platform() != Status::Checking {
        return Err(platform());
    }
    publish(app, Status::Checking);
    #[cfg(target_os = "android")]
    {
        publish(app, Status::Installing);
        prepare_android_module(app, false).await?;
        publish(app, Status::Checking);
    }
    let (root, files, letters) = manifest(app, upgrade)?;
    let client = Client::builder()
        .https_only(true)
        .connect_timeout(std::time::Duration::from_secs(15))
        .read_timeout(std::time::Duration::from_secs(60))
        .build()?;
    sync_files(
        &client,
        crate::quran_resources::RELEASE,
        &root,
        &files,
        |percent| {
            publish(app, Status::Downloading { progress: percent });
        },
    )
    .await?;
    if letters {
        mark_updated(&root)?;
    }
    Ok(Status::Ready { letters })
}

/// Sérialise le démarrage et les reprises, sans mettre en file plusieurs installations.
#[tauri::command]
pub async fn prepare_recitation_engine(
    app: tauri::AppHandle,
    operation_id: Option<u32>,
    letters: Option<bool>,
) -> Result<(), String> {
    let Ok(_lock) = INSTALL.try_lock() else {
        return Ok(());
    };
    let op = super::operation::Operation::get(operation_id)?;
    let previous = recitation_engine_status();
    let result = op.until_cancelled(async { Ok(install(&app, letters.unwrap_or(false)).await) }).await;
    let status = match result {
        Ok(Ok(ready)) => ready,
        _ if matches!(previous, Status::Ready { .. }) => previous,
        Ok(Err(status)) => status,
        Err(_) => Status::Retry,
    };
    publish(&app, status);
    match result? {
        Err(error) if matches!(previous, Status::Ready { .. }) => Err(format!("{error:?}")),
        _ => Ok(()),
    }
}

/// Ressources officielles immuables de Tilawa v6, indépendantes du moteur QRTT.
fn tilawa_files(app: &tauri::AppHandle) -> Result<(PathBuf, Vec<File>), Status> {
    let root = crate::storage::v4_dir(app).map_err(|_| Status::Storage)?.join("tilawa-v6");
    let files = serde_json::from_str(include_str!("../../../src/lib/services/segmentation/tilawa.json")).map_err(|_| Status::Invalid)?;
    Ok((root, files))
}

/// Contrôle hors ligne ou installe les poids demandés, sans toucher à QRTT.
#[tauri::command]
pub async fn tilawa_status(
    app: tauri::AppHandle,
    operation_id: Option<u32>,
    install: Option<bool>,
) -> Result<Status, String> {
    if !cfg!(any(desktop, target_os = "android")) {
        return Ok(Status::Platform);
    }
    let op = super::operation::Operation::get(operation_id)?;
    let (root, files) = tilawa_files(&app).map_err(|e| format!("{e:?}"))?;
    if install == Some(true) {
        static LOCK: Mutex<()> = Mutex::const_new(());
        let _lock = op.until_cancelled(async { Ok(LOCK.lock().await) }).await?;
        let client = Client::builder()
            .https_only(true)
            .connect_timeout(std::time::Duration::from_secs(15))
            .read_timeout(std::time::Duration::from_secs(60))
            .build().map_err(|e| e.to_string())?;
        let last = std::sync::atomic::AtomicU64::new(u64::MAX);
        let result = op.until_cancelled(async {
            Ok(sync_files(&client, "https://tilawa.dev/v6", &root, &files, |progress| {
                if last.swap(progress, std::sync::atomic::Ordering::Relaxed) != progress {
                    let _ = app.emit("tilawa-status", Status::Downloading { progress });
                }
            }).await)
        }).await;
        let state = match result {
            Ok(Ok(())) => Status::Ready { letters: false },
            Ok(Err(Status::Storage)) => Status::Storage,
            _ => Status::Retry,
        };
        let _ = app.emit("tilawa-status", state);
        return Ok(state);
    }
    for file in files {
        if !valid(&root.join(&file.name), &file).await.map_err(|e| e.to_string())? {
            return Ok(Status::Missing);
        }
    }
    Ok(Status::Ready { letters: false })
}

/// Transmet uniquement un fichier validé du manifeste Tilawa au worker.
#[tauri::command]
pub async fn tilawa_resource(app: tauri::AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    let (root, files) = tilawa_files(&app).map_err(|e| format!("{e:?}"))?;
    let file = files.iter().find(|f| f.name == name).ok_or("Tilawa resource")?;
    let path = root.join(&file.name);
    if !valid(&path, file).await.map_err(|e| e.to_string())? {
        return Err("Tilawa checksum".into());
    }
    Ok(tauri::ipc::Response::new(fs::read(path).await.map_err(|e| e.to_string())?))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Décrit une ressource de test avec le même adressage que les fichiers publiés.
    fn resource(name: &str, data: &[u8]) -> File {
        let sha256 = format!("{:x}", Sha256::digest(data));
        File {
            name: name.into(),
            asset: format!("qrtt-{}-{name}", &sha256[..16]),
            size: data.len() as u64,
            sha256,
        }
    }

    /// Enregistre chaque requête HTTP et ferme le serveur après les réponses prévues.
    pub(crate) async fn server(
        responses: Vec<(&'static str, Vec<u8>)>,
    ) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            use tokio::io::AsyncBufReadExt;
            let mut requests = Vec::new();
            for (status, body) in responses {
                let (mut socket, _) =
                    tokio::time::timeout(std::time::Duration::from_secs(10), listener.accept())
                        .await
                        .unwrap()
                        .unwrap();
                let mut lines = tokio::io::BufReader::new(&mut socket).lines();
                let mut request = String::new();
                while let Some(line) = lines.next_line().await.unwrap() {
                    if line.is_empty() {
                        break;
                    }
                    request.push_str(&line);
                    request.push('\n');
                }
                requests.push(request);
                let header = format!(
                    "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                    body.len()
                );
                socket.write_all(header.as_bytes()).await.unwrap();
                socket.write_all(&body).await.unwrap();
            }
            requests
        });
        (url, task)
    }

    /// Contrôle le téléchargement publié dans un dossier vide, le choix après
    /// redémarrage, la mise à jour et l'exécution des deux moteurs hors ligne.
    #[cfg(windows)]
    #[tokio::test]
    #[ignore = "Requires quran-resources and a 16 kHz Al-Fatiha WAV in QC_QRTT_AUDIO"]
    async fn published_windows_install_and_madd() {
        let wav = PathBuf::from(std::env::var_os("QC_QRTT_AUDIO").unwrap());
        let client = Client::builder().https_only(true).build().unwrap();
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("runtime");
        let mut groups: std::collections::HashMap<String, Vec<File>> =
            serde_json::from_str(include_str!("qrtt.json")).unwrap();
        let mut files = groups.remove("shared").unwrap();
        files.extend(groups.remove("win-x64").unwrap());
        let count = files.len();
        files.extend(groups.remove("win-x64-letters").unwrap());
        assert!(use_letters(&root, false));
        sync_files(&client, crate::quran_resources::RELEASE, &root, &files, |_| {}).await.unwrap();
        mark_updated(&root).unwrap();
        assert!(use_letters(&root, false));
        let model = root.join("zip.onnx");
        let modified = model.metadata().unwrap().modified().unwrap();
        for (letters, madd) in [(true, true), (false, true), (true, false)] {
            if !letters {
                // Simule une installation antérieure dans le dossier temporaire.
                fs::remove_file(root.with_file_name("letters")).await.unwrap();
                fs::remove_file(root.join(super::super::desktop::LETTERS)).await.unwrap();
            } else if !madd {
                assert!(!use_letters(&root, false));
                sync_files(&client, crate::quran_resources::RELEASE, &root, &files, |_| {}).await.unwrap();
                mark_updated(&root).unwrap();
            }
            assert_eq!(use_letters(&root, false), letters);
            let required = if letters { &files[..] } else { &files[..count] };
            sync_files(&client, "http://127.0.0.1:0", &root, required, |_| panic!("offline")).await.unwrap();
            assert_eq!(model.metadata().unwrap().modified().unwrap(), modified);
            let output = tempfile::tempdir().unwrap();
            let status = super::super::desktop::command(&root, &wav, output.path(), letters, madd)
                .status().unwrap();
            assert!(status.success());
            let data = fs::read(output.path().join("qurancaption_segments.json")).await.unwrap();
            let reduced = super::super::local::reduce(
                serde_json::from_slice(&data).unwrap(), &wav, madd, &Default::default()
            ).unwrap();
            let words: Vec<_> = reduced["segments"].as_array().unwrap().iter()
                .flat_map(|s| s["words"].as_array().unwrap()).collect();
            assert!(words.iter().all(|w| w.get("phonemes").is_none() && w.get("letters").is_none()));
            let last = words.iter().find(|w| w["location"] == "1:7:9").unwrap();
            if madd {
                let vowels = last["vowels"].as_array().unwrap();
                assert_eq!(vowels.len(), 2);
                for (vowel, index) in vowels.iter().zip([5, 10]) {
                    assert!(vowel[1].as_f64().unwrap() < vowel[2].as_f64().unwrap());
                    assert_eq!(vowel[3].as_u64(), letters.then_some(index));
                }
            } else {
                assert!(last.get("vowels").is_none());
            }
        }
        assert!(super::super::word_worker::word_alignment_available(&root));
    }

    /// Vérifie la reprise, la conservation du classique en cas d’échec et la mise à jour définitive.
    #[tokio::test]
    async fn optional_upgrade_keeps_installed_models_and_cannot_be_reversed() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("runtime");
        let client = Client::builder().no_proxy().build().unwrap();
        let mut files = vec![resource("zip.onnx", b"model"), resource("qrtt_vad.exe", b"classic")];
        assert!(use_letters(&root, false));
        let (url, requests) = server(vec![("200 OK", b"model".to_vec()), ("200 OK", b"classic".to_vec())]).await;
        sync_files(&client, &url, &root, &files, |_| {}).await.unwrap();
        assert_eq!(requests.await.unwrap().len(), 2);
        assert!(!use_letters(&root, false));
        assert!(use_letters(&root, true));
        files.push(resource("qrtt_letters.exe", b"new"));
        let fresh = temp.path().join("fresh");
        let (url, requests) = server(vec![("200 OK", b"classic".to_vec()), ("200 OK", b"bad".to_vec())]).await;
        assert_eq!(sync_files(&client, &url, &fresh, &files, |_| {}).await, Err(Status::Invalid));
        assert_eq!(requests.await.unwrap().len(), 2);
        assert!(use_letters(&fresh, false));
        let (bad, requests) = server(vec![("200 OK", b"bad".to_vec())]).await;
        assert_eq!(sync_files(&client, &bad, &root, &files, |_| {}).await, Err(Status::Invalid));
        requests.await.unwrap();
        assert!(!use_letters(&root, false));
        assert!(valid(&root.join("qrtt_vad.exe"), &files[1]).await.unwrap());
        let (url, requests) = server(vec![("200 OK", b"new".to_vec())]).await;
        sync_files(&client, &url, &root, &files, |_| {}).await.unwrap();
        assert_eq!(requests.await.unwrap().len(), 1);
        mark_updated(&root).unwrap();
        assert!(use_letters(&root, false));
        sync_files(&client, &url, &root, &files, |_| panic!("offline")).await.unwrap();
        assert!(use_letters(&root, false));
        assert_eq!(serde_json::to_value(Status::Ready { letters: true }).unwrap(),
            serde_json::json!({"state":"ready","letters":true}));
    }

    /// Une référence remplacée dans la même session doit repasser la validation.
    #[tokio::test]
    async fn rechecks_changed_model_data() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("model.onnx");
        let file = resource("model.onnx", b"abc");
        fs::write(&path, b"abc").await.unwrap();
        assert!(valid(&path, &file).await.unwrap());
        assert!(valid(&path, &file).await.unwrap());
        fs::write(&path, b"xyz").await.unwrap();
        std::fs::File::options().write(true).open(&path).unwrap().set_modified(
            std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000)
        ).unwrap();
        assert!(!valid(&path, &file).await.unwrap());
    }

    #[tokio::test]
    async fn only_changed_file_is_requested() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let client = Client::builder().no_proxy().build().unwrap();
        // Les tests courants utilisent des contenus courts. Le même scénario accepte le cache publié.
        let fixtures = std::env::var_os("QC_QRTT_FIXTURES").map(PathBuf::from);
        let mut groups: std::collections::HashMap<String, Vec<File>> =
            serde_json::from_str(include_str!("qrtt.json")).unwrap();
        let mut files = groups.remove("shared").unwrap();
        files.extend(groups.remove("win-x64").unwrap());
        let mut program = Vec::new();
        for file in &mut files {
            let bytes = if let Some(dir) = &fixtures {
                fs::read(dir.join(&file.name)).await.unwrap()
            } else {
                let bytes = file.name.as_bytes().to_vec();
                *file = resource(&file.name, &bytes);
                bytes
            };
            if file.name == "qrtt_vad.exe" {
                program = bytes;
            } else {
                fs::write(root.join(&file.name), bytes).await.unwrap();
            }
        }
        let index = files.iter().position(|f| f.name == "qrtt_vad.exe").unwrap();
        let latest = std::mem::replace(&mut files[index], resource("qrtt_vad.exe", b"old"));
        fs::write(root.join(&latest.name), b"old").await.unwrap();
        sync_files(&client, "http://127.0.0.1:0", root, &files, |_| {
            panic!("offline")
        })
        .await
        .unwrap();
        files[index] = latest;

        fs::write(root.join("retired.dll"), b"old").await.unwrap();
        fs::write(root.join("old.part"), b"old").await.unwrap();
        let (url, requests) = server(vec![("200 OK", program)]).await;
        sync_files(&client, &url, root, &files, |_| {})
            .await
            .unwrap();
        let log = requests.await.unwrap();
        assert_eq!(log.len(), 1);
        assert!(log[0].starts_with(&format!("GET /{} ", files[index].asset)));
        let total: u64 = files.iter().map(|file| file.size).sum();
        println!(
            "{} files, {} bytes, {} GET, {} bytes transferred",
            files.len(),
            total,
            log.len(),
            files[index].size
        );
        assert!(!root.join("retired.dll").exists());
        assert!(!root.join("old.part").exists());
        sync_files(&client, &url, root, &files, |_| panic!("offline"))
            .await
            .unwrap();

        let model = root.join("zip.onnx");
        let mut bytes = fs::read(&model).await.unwrap();
        bytes[0] ^= 1;
        fs::write(&model, &bytes).await.unwrap();
        bytes[0] ^= 1;
        let (url, requests) = server(vec![("200 OK", bytes)]).await;
        sync_files(&client, &url, root, &files, |_| {})
            .await
            .unwrap();
        let asset = &files.iter().find(|f| f.name == "zip.onnx").unwrap().asset;
        assert!(requests.await.unwrap()[0].starts_with(&format!("GET /{asset} ")));
    }

    /// Une reprise valide ne transfère que la fin. Les reprises refusées ou incohérentes repartent à zéro.
    #[tokio::test]
    async fn partial_downloads_are_versioned_and_verified() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let client = Client::builder().no_proxy().build().unwrap();
        let mut file = resource("model", b"abcdef");
        file.asset = "models/tilawa-v6-lite-int8/2/model.onnx".into();
        let part = root.join("models-tilawa-v6-lite-int8-2-model.onnx.part");
        let (url, requests) = server(vec![
            ("200 OK", b"abc".to_vec()),
            ("200 OK", b"abcdef".to_vec()),
        ])
        .await;
        assert_eq!(
            fetch(&client, &url, root, &file, |_| {}).await,
            Err(Status::Retry)
        );
        assert_eq!(fs::read(&part).await.unwrap(), b"abc");
        fetch(&client, &url, root, &file, |_| {}).await.unwrap();
        assert!(requests.await.unwrap()[1]
            .to_lowercase()
            .contains("range: bytes=3-"));
        assert_eq!(fs::read(root.join("model")).await.unwrap(), b"abcdef");

        let valid_range = "206 Partial Content\r\nContent-Range: bytes 3-5/6";
        for (prefix, status, retry) in [
            (b"abc", valid_range, false),
            (b"bad", valid_range, true),
            (
                b"abc",
                "206 Partial Content\r\nContent-Range: bytes 2-4/6",
                true,
            ),
            (b"abc", "416 Range Not Satisfiable", true),
        ] {
            fs::write(&part, prefix).await.unwrap();
            let mut responses = vec![(status, b"def".to_vec())];
            if retry {
                responses.push(("200 OK", b"abcdef".to_vec()));
            }
            let (url, requests) = server(responses).await;
            fetch(&client, &url, root, &file, |_| {}).await.unwrap();
            let log = requests.await.unwrap();
            assert!(log[0].to_lowercase().contains("range: bytes=3-"));
            if retry {
                assert!(!log[1].to_lowercase().contains("range:"));
            }
            assert_eq!(fs::read(root.join("model")).await.unwrap(), b"abcdef");
        }
        let next = resource("model", b"ghijkl");
        fs::write(&part, b"abc").await.unwrap();
        let (url, requests) = server(vec![("200 OK", b"broken".to_vec())]).await;
        assert_eq!(
            fetch(&client, &url, root, &next, |_| {}).await,
            Err(Status::Invalid)
        );
        assert!(!requests.await.unwrap()[0].to_lowercase().contains("range:"));
        assert_eq!(fs::read(root.join("model")).await.unwrap(), b"abcdef");
        fs::write(root.join(format!("{}.part", next.asset)), b"ghijkl")
            .await
            .unwrap();
        fetch(&client, &url, root, &next, |_| {}).await.unwrap();
        assert_eq!(fs::read(root.join("model")).await.unwrap(), b"ghijkl");
    }

    /// Les données téléchargées sur Android ne doivent contenir aucun code exécutable.
    #[test]
    fn manifest_separates_native_code() {
        let groups: std::collections::HashMap<String, Vec<File>> =
            serde_json::from_str(include_str!("qrtt.json")).unwrap();
        for (group, expected) in [
            (
                "shared",
                &[
                    "QRTT-NOTICES.txt",
                    "tokens.txt",
                    "ordered_quran_phonemes.json",
                    "ref_norm_ph.txt",
                    "ph_index.npy",
                    "vad.onnx",
                    "zip.onnx",
                ][..],
            ),
            ("win-x64-legacy", &["qrtt_vad.exe"]),
            ("osx-x64-legacy", &["qrtt_vad"]),
            ("osx-arm64-legacy", &["qrtt_vad"]),
            ("win-x64-letters", &["qrtt_letters.exe"]),
            ("osx-x64-letters", &["qrtt_letters"]),
            ("osx-arm64-letters", &["qrtt_letters"]),
            ("win-x64", &["qrtt_vad.exe", "onnxruntime.dll"]),
            ("osx-x64", &["qrtt_vad", "libonnxruntime.dylib"]),
            ("osx-arm64", &["qrtt_vad", "libonnxruntime.dylib"]),
        ] {
            let files = &groups[group];
            assert_eq!(files.len(), expected.len());
            for name in expected {
                let file = files.iter().find(|f| f.name == *name).unwrap();
                assert!(file.size > 0);
                assert_eq!(file.sha256.len(), 64);
                assert_eq!(file.asset, format!("qrtt-{}-{name}", &file.sha256[..16]));
            }
        }
    }
}
