use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[cfg(desktop)]
pub(crate) mod desktop;
const MAX: u64 = 64 * 1024 * 1024;
const WEEK: u64 = 7 * 86400 * 1000;

/// Horodatage UTC du rapport.
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Seuls des identifiants générés localement peuvent désigner une pièce jointe.
fn valid(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit())
}

/// Demande à Android de relever les arrêts confirmés avant d'énumérer les rapports.
#[cfg(target_os = "android")]
fn root() -> Option<PathBuf> {
    let context = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(context.vm().cast()) }.ok()?;
    let mut env = vm.attach_current_thread().ok()?;
    let path = crate::android::media::call_activity(
        &mut env,
        "nativeCrashDirectory",
        "()Ljava/lang/String;",
        &[],
    )
    .ok()?
    .l()
    .ok()?;
    let text = jni::objects::JString::from(path);
    let value: String = env.get_string(&text).ok()?.into();
    Some(PathBuf::from(value))
}

#[cfg(desktop)]
use desktop::root;

/// Supprime uniquement les fichiers du rapport accepté, refusé ou expiré.
fn discard(path: &Path) {
    for ext in ["dmp", "json"] {
        let _ = fs::remove_file(path.with_extension(ext));
    }
}

/// Retourne les rapports récents sans exposer de fichier ou de chemin à la WebView.
fn list(dir: &Path) -> Vec<Value> {
    let mut reports = Vec::new();
    for file in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = file.path();
        let Some(id) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|id| valid(id))
        else {
            continue;
        };
        let Ok(attr) = path.symlink_metadata() else {
            continue;
        };
        if !attr.is_file() {
            continue;
        }
        if attr
            .modified()
            .ok()
            .and_then(|m| m.elapsed().ok())
            .is_some_and(|age| age.as_millis() > WEEK as u128)
        {
            let _ = fs::remove_file(&path);
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("json") || attr.len() > 32768 {
            continue;
        }
        let Some(meta) = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        else {
            continue;
        };
        let Some(time) = meta["time"].as_u64() else {
            continue;
        };
        if time.saturating_add(WEEK) < now() {
            discard(&path);
            continue;
        }
        let size = path
            .with_extension("dmp")
            .symlink_metadata()
            .ok()
            .filter(|a| a.is_file())
            .map_or(0, |a| a.len());
        reports.push(json!({
            "id": id, "time": time, "size": size, "version": meta["version"],
            "component": meta["component"]
        }));
    }
    reports.sort_by_key(|r| std::cmp::Reverse(r["time"].as_u64()));
    for report in reports.drain(3.min(reports.len())..) {
        discard(&dir.join(report["id"].as_str().unwrap()));
    }
    reports
}

/// Une seule fenêtre peut proposer les rapports au démarrage.
#[tauri::command]
pub async fn pending_crashes(window: tauri::WebviewWindow) -> Vec<Value> {
    if window.label() != "main" {
        return Vec::new();
    }
    tokio::task::spawn_blocking(|| root().map_or_else(Vec::new, |dir| list(&dir)))
        .await
        .unwrap_or_default()
}

/// N'enregistre jamais les titres de projets, noms de fichiers ni contenus de sous-titres.
#[tauri::command]
pub fn crash_activity(tab: String) {
    if matches!(
        tab.as_str(),
        "Home"
            | "Video editor"
            | "Subtitles editor"
            | "Translations"
            | "Style"
            | "Animations"
            | "Export"
            | "Batch"
    ) {
        #[cfg(desktop)]
        desktop::activity(&tab);
    }
}

/// Envoie après accord à l'API fixe. Une erreur laisse la copie locale disponible pour une nouvelle tentative.
#[tauri::command]
pub async fn resolve_crash(
    window: tauri::WebviewWindow,
    id: String,
    send: bool,
    attach: bool,
    logs: Option<Vec<String>>,
) -> Result<(), ()> {
    if window.label() != "main" || !valid(&id) {
        return Err(());
    }
    let path = tokio::task::spawn_blocking(move || root().map(|dir| dir.join(id)))
        .await
        .map_err(|_| ())?
        .ok_or(())?;
    if send {
        upload(&path, logs, attach).await?;
    }
    discard(&path);
    Ok(())
}

/// Lit un dossier privé et transmet uniquement le rapport choisi. Un doublon réseau garde le même identifiant.
async fn upload(path: &Path, logs: Option<Vec<String>>, attach: bool) -> Result<(), ()> {
    use reqwest::multipart::{Form, Part};
    let manifest = path.with_extension("json");
    let attr = manifest.symlink_metadata().map_err(|_| ())?;
    if !attr.is_file() || attr.len() > 32768 {
        return Err(());
    }
    let mut meta: Value = serde_json::from_slice(&tokio::fs::read(manifest).await.map_err(|_| ())?)
        .map_err(|_| ())?;
    meta["id"] = json!(path.file_name().and_then(|v| v.to_str()).ok_or(())?);
    if let Some(logs) = logs {
        meta["logs"] = json!(logs
            .into_iter()
            .filter(|s| !s.is_empty() && s.len() <= 512 && !s.contains(char::is_control))
            .take(10)
            .collect::<Vec<_>>());
    }
    // Identifiant aléatoire propre aux rapports, créé au premier envoi accepté.
    let token = path.with_file_name("installation");
    let installation = fs::read_to_string(&token)
        .ok()
        .filter(|s| valid(s))
        .unwrap_or_else(|| {
            let value = format!("{:032x}", rand::random::<u128>());
            let _ = fs::write(token, &value);
            value
        });
    meta["installation"] = json!(installation);
    let file = path.with_extension("dmp");
    let mut data = None;
    if let Ok(attr) = file.symlink_metadata() {
        if !attr.is_file() || attr.len() > MAX {
            return Err(());
        }
        let bytes = tokio::fs::read(file).await.map_err(|_| ())?;
        #[cfg(desktop)]
        {
            if !bytes.starts_with(b"MDMP") {
                return Err(());
            }
            let _ = desktop::describe(&bytes, &mut meta).await;
        }
        if attach {
            data = Some(bytes);
        }
    }
    // Le partage technique peut avoir été retiré depuis la collecte locale de ce rapport.
    #[cfg(target_os = "android")]
    {
        #[cfg(feature = "native-preview")]
        let sharing = crate::render::android_compatibility(None)
            .is_ok_and(|profile| profile["sharing"] == true);
        #[cfg(not(feature = "native-preview"))]
        let sharing = false;
        if !sharing {
            if let Some(fields) = meta.as_object_mut() {
                fields.retain(|key, _| !key.starts_with("android_") && !key.starts_with("compatibility_"));
            }
        }
    }
    let mut body = Form::new().text("report", meta.to_string());
    if let Some(bytes) = data {
        body = body.part("dump", Part::bytes(bytes).file_name("crash.dmp"));
    }
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|_| ())?
        .post("https://api.qurancaption.com/crashes")
        .multipart(body)
        .send()
        .await
        .map_err(|_| ())?
        .status()
        .is_success()
        .then_some(())
        .ok_or(())
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    /// Ignore les arrêts sans preuve de crash et purge les rapports refusés ou expirés.
    #[test]
    fn pending_reports_are_private_bounded_and_removable() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        assert!(!valid("../other"));
        fs::write(path.join(format!("{:032x}.partial", 1)), b"unfinished").unwrap();
        assert!(list(path).is_empty());
        for i in 1..=5 {
            let item = path.join(format!("{i:032x}"));
            let time = if i == 1 { 1 } else { now() + i };
            fs::write(
                item.with_extension("json"),
                json!({"time":time,"version":"4.1.4","actions":["Batch"]}).to_string(),
            )
            .unwrap();
            fs::write(item.with_extension("dmp"), b"MDMP").unwrap();
        }
        let reports = list(path);
        assert_eq!(reports.len(), 3);
        assert_eq!(reports[0]["id"], format!("{:032x}", 5));
        assert!(reports[0].get("actions").is_none());
        for i in 1..=2 {
            assert!(!path.join(format!("{i:032x}.dmp")).exists());
        }
        for item in reports {
            discard(&path.join(item["id"].as_str().unwrap()));
        }
        assert!(list(path).is_empty());
    }
}
