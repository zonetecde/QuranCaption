use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager};
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt},
    sync::Mutex,
};

static INSTALL: Mutex<()> = Mutex::const_new(());

#[derive(serde::Deserialize)]
struct File {
    name: String,
    url: String,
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
    let part = root.join(format!("{}.part", file.name));
    let offset = fs::metadata(&part).await.map_or(0, |m| m.len());
    let mut request = client.get(&file.url);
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
            let _ = app.emit("qrtt-progress", progress);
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

/// Le manifeste embarqué fixe la version et les empreintes, y compris pour les URL mobiles.
pub(super) async fn prepare(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if !cfg!(any(
        all(windows, target_arch = "x86_64"),
        target_os = "android"
    )) {
        return Err("QRTT platform".into());
    }
    let _lock = INSTALL.lock().await;
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_android_media::AndroidMediaExt;
        let handle = app.clone();
        tauri::async_runtime::spawn_blocking(move || handle.android_media().prepare_recitation())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
    }
    let manifest = include_str!("qrtt.json");
    let mut files: Vec<File> = serde_json::from_str(manifest).map_err(|e| e.to_string())?;
    if cfg!(target_os = "android") {
        files.retain(|file| {
            matches!(
                file.name.as_str(),
                "tokens.txt"
                    | "ordered_quran_phonemes.json"
                    | "ref_norm_ph.txt"
                    | "ph_index.npy"
                    | "zip.onnx"
                    | "vad.onnx"
            )
        });
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("qrtt")
        .join(&format!("{:x}", Sha256::digest(manifest))[..16]);
    fs::create_dir_all(&root).await.map_err(|e| e.to_string())?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .read_timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let total = files.iter().map(|f| f.size).sum();
    let mut done = 0;
    for file in files {
        fetch(&client, &root, &file, app, done, total)
            .await
            .map_err(|e| e.to_string())?;
        done += file.size;
    }
    Ok(root)
}
