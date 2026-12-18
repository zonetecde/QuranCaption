use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager};
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt},
    sync::Mutex,
};

#[derive(Clone, Copy, serde::Serialize, PartialEq, Debug)]
#[serde(tag = "state", content = "progress", rename_all = "camelCase")]
pub enum Status {
    Platform,
    Architecture,
    #[cfg(target_os = "android")]
    Module,
    Checking,
    #[cfg(target_os = "android")]
    Installing,
    Missing,
    Downloading(u64),
    Retry,
    Storage,
    Invalid,
    Ready,
}

/// Détermine le support du binaire avant toute requête.
const fn platform() -> Status {
    if !cfg!(any(windows, target_os = "macos", target_os = "android")) {
        Status::Platform
    } else if cfg!(any(
        all(windows, target_arch = "x86_64"),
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

/// Vérifie aussi les fichiers déjà présents avant de lancer un exécutable.
async fn valid(path: &Path, file: &File) -> std::io::Result<bool> {
    let mut input = fs::File::open(path).await?;
    if input.metadata().await?.len() != file.size {
        return Ok(false);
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
    Ok(format!("{:x}", hash.finalize()) == file.sha256)
}

/// Reprend un téléchargement interrompu ou repart de zéro si le serveur ignore Range.
async fn fetch(
    client: &reqwest::Client,
    root: &Path,
    file: &File,
    app: &tauri::AppHandle,
    done: u64,
    total: u64,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let target = root.join(&file.name);
    if valid(&target, file).await.unwrap_or(false) {
        return Ok(());
    }
    publish(app, Status::Downloading(done * 100 / total));
    let part = root.join(format!("{}.part", file.name));
    let offset = fs::metadata(&part).await.map_or(0, |m| m.len());
    let mut request = client.get(format!(
        "{}/{}",
        crate::quran_resources::RELEASE,
        file.asset
    ));
    if offset > 0 && offset < file.size {
        request = request.header("Range", format!("bytes={offset}-"));
    }
    let mut response = request.send().await?.error_for_status()?;
    let resume = response.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let mut received = if resume { offset } else { 0 };
    let mut output = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(!resume)
        .append(resume)
        .open(&part)
        .await?;
    let mut last = 0;
    while let Some(chunk) = response.chunk().await? {
        received += chunk.len() as u64;
        if received > file.size {
            return Err("QRTT size".into());
        }
        output.write_all(&chunk).await?;
        let progress = (done + received) * 100 / total;
        if progress != last {
            publish(app, Status::Downloading(progress));
            last = progress;
        }
    }
    output.flush().await?;
    drop(output);
    if received != file.size {
        return Err("QRTT incomplete".into());
    }
    if !valid(&part, file).await? {
        fs::remove_file(part).await?;
        return Err("QRTT SHA-256".into());
    }
    fs::rename(part, target).await?;
    Ok(())
}

/// Vérifie les fichiers avant chaque exécution, sans démarrer d'installation en cours d'analyse.
pub(super) async fn installed(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let _lock = INSTALL.lock().await;
    if recitation_engine_status() != Status::Ready {
        return Err("QRTT unavailable".into());
    }
    let (root, files) = manifest(app).map_err(|e| format!("{e:?}"))?;
    for file in files {
        if !valid(&root.join(&file.name), &file).await.unwrap_or(false) {
            publish(app, Status::Missing);
            return Err("QRTT resources".into());
        }
    }
    Ok(root)
}

/// Sépare les bibliothèques livrées par Play des données téléchargeables.
fn manifest(app: &tauri::AppHandle) -> Result<(PathBuf, Vec<File>), Status> {
    let manifest = include_str!("qrtt.json");
    let mut groups: std::collections::HashMap<String, Vec<File>> =
        serde_json::from_str(manifest).map_err(|_| Status::Invalid)?;
    let mut files = groups.remove("shared").ok_or(Status::Invalid)?;
    if !cfg!(target_os = "android") {
        let platform = if cfg!(windows) {
            "win-x64"
        } else if cfg!(target_arch = "aarch64") {
            "osx-arm64"
        } else {
            "osx-x64"
        };
        files.extend(groups.remove(platform).ok_or(Status::Invalid)?);
    }
    let mut version = Sha256::new();
    for file in &files {
        version.update(&file.sha256);
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| Status::Storage)?
        .join("qrtt")
        .join(&format!("{:x}", version.finalize())[..16]);
    Ok((root, files))
}

/// Installe uniquement les modules et données de la distribution en cours.
async fn install(app: &tauri::AppHandle) -> Result<(), Status> {
    if platform() != Status::Checking {
        return Err(platform());
    }
    publish(app, Status::Checking);
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_android_media::AndroidMediaExt;
        publish(app, Status::Installing);
        let handle = app.clone();
        let state = tauri::async_runtime::spawn_blocking(move || {
            handle.android_media().prepare_recitation()
        })
        .await
        .map_err(|_| Status::Module)?
        .map_err(|_| Status::Module)?;
        match state.as_str() {
            "ready" => publish(app, Status::Checking),
            "retry" => return Err(Status::Retry),
            "storage" => return Err(Status::Storage),
            _ => return Err(Status::Module),
        }
    }
    let (root, files) = manifest(app)?;
    fs::create_dir_all(&root)
        .await
        .map_err(|_| Status::Storage)?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .read_timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|_| Status::Retry)?;
    let total = files.iter().map(|f| f.size).sum();
    let mut done = 0;
    for file in files {
        fetch(&client, &root, &file, app, done, total)
            .await
            .map_err(|e| {
                if e.is::<std::io::Error>() {
                    Status::Storage
                } else if let Some(http) = e.downcast_ref::<reqwest::Error>() {
                    if http.status() == Some(reqwest::StatusCode::NOT_FOUND) {
                        Status::Invalid
                    } else if http.is_connect() {
                        Status::Missing
                    } else {
                        Status::Retry
                    }
                } else if e.to_string() == "QRTT incomplete" {
                    Status::Retry
                } else {
                    Status::Invalid
                }
            })?;
        #[cfg(target_os = "macos")]
        if file.name == super::desktop::ENGINE {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(root.join(file.name), std::fs::Permissions::from_mode(0o700))
                .await
                .map_err(|_| Status::Storage)?;
        }
        done += file.size;
    }
    Ok(())
}

/// Sérialise le démarrage et les reprises, sans mettre en file plusieurs installations.
#[tauri::command]
pub async fn prepare_recitation_engine(app: tauri::AppHandle) {
    let Ok(_lock) = INSTALL.try_lock() else {
        return;
    };
    let status = install(&app).await.err().unwrap_or(Status::Ready);
    publish(&app, status);
}

#[cfg(test)]
mod tests {
    use super::*;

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
