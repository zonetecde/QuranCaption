use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[cfg(desktop)]
pub(crate) mod desktop;
#[cfg(target_os = "android")]
mod tombstone;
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
            "id": id, "time": time, "size": if is_anr(&meta) { 0 } else { size },
            "anr": is_anr(&meta), "version": meta["version"],
            "component": meta["component"]
        }));
    }
    reports.sort_by_key(|r| std::cmp::Reverse(r["time"].as_u64()));
    // Une série de blocages ne doit pas effacer les minidumps encore en attente.
    let mut counts = [0; 2];
    reports.retain(|report| {
        let count = &mut counts[usize::from(report["anr"] == true)];
        *count += 1;
        if *count > 3 {
            discard(&dir.join(report["id"].as_str().unwrap()));
        }
        *count <= 3
    });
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
        upload(&path, logs, attach, "https://api.qurancaption.com/crashes").await?;
    }
    discard(&path);
    Ok(())
}

/// Un blocage confirmé par Android n'est jamais un rapport avec minidump.
fn is_anr(meta: &Value) -> bool {
    meta["platform"] == "android" && meta["reason"] == "ANR"
}

/// Conserve uniquement le contexte du rendu si le partage matériel est désactivé.
#[cfg(any(test, target_os = "android"))]
fn remove_profile(meta: &mut Value) {
    if let Some(fields) = meta.as_object_mut() {
        fields.retain(|key, _| {
            !key.starts_with("android_") && !key.starts_with("compatibility_") && key != "backend"
        });
        if let Some(context) = fields.get_mut("context").and_then(Value::as_object_mut) {
            context.retain(|key, _| key == "renders");
            if context.is_empty() {
                fields.remove("context");
            }
        }
    }
}

/// Retire les extensions une seule fois sans altérer la copie locale.
fn legacy_report(meta: &mut Value) -> bool {
    let Some(fields) = meta.as_object_mut() else {
        return false;
    };
    let context = fields.remove("context");
    fields.remove("site").is_some() || context.is_some()
}

/// Vérifie aussi la taille et la nature du fichier lors du repli, sans doubler la mémoire.
async fn read_dump(file: &Path) -> Result<Option<Vec<u8>>, ()> {
    let Ok(attr) = file.symlink_metadata() else {
        return Ok(None);
    };
    if !attr.is_file() || attr.len() > MAX {
        return Err(());
    }
    let bytes = tokio::fs::read(file).await.map_err(|_| ())?;
    #[cfg(desktop)]
    if !bytes.starts_with(b"MDMP") {
        return Err(());
    }
    Ok(Some(bytes))
}

/// Lit un dossier privé et transmet uniquement le rapport choisi. Un doublon réseau garde le même identifiant.
async fn upload(path: &Path, logs: Option<Vec<String>>, attach: bool, url: &str) -> Result<(), ()> {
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
    // Les ANR ne quittent jamais l'appareil avec une pièce jointe, même résiduelle.
    let anr = is_anr(&meta);
    let mut data = if anr { None } else { read_dump(&file).await? };
    if let Some(bytes) = data.as_ref() {
        #[cfg(desktop)]
        let _ = desktop::describe(bytes, &mut meta).await;
        #[cfg(target_os = "android")]
        if bytes.len() <= 4 * 1024 * 1024 {
            // Le décodage reste local et facultatif, même en cas de trace tronquée.
            let bytes = data.take().ok_or(())?;
            let (bytes, summary) = tokio::task::spawn_blocking(move || {
                let summary = tombstone::describe(&bytes);
                (bytes, summary)
            })
            .await
            .map_err(|_| ())?;
            data = Some(bytes);
            if let Some((site, stack)) = summary {
                meta["site"] = json!(site);
                meta["stack"] = json!(stack);
            }
        }
    }
    if !attach {
        data = None;
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|_| ())?;
    let attached = data.is_some();
    loop {
        // Le partage technique peut avoir été retiré depuis la collecte locale de ce rapport.
        #[cfg(target_os = "android")]
        {
            #[cfg(feature = "native-preview")]
            let sharing = crate::render::android_compatibility(None)
                .is_ok_and(|profile| profile["sharing"] == true);
            #[cfg(not(feature = "native-preview"))]
            let sharing = false;
            if !sharing {
                remove_profile(&mut meta);
            }
        }
        let mut body = Form::new().text("report", meta.to_string());
        if let Some(bytes) = data.take() {
            body = body.part("dump", Part::bytes(bytes).file_name("crash.dmp"));
        }
        let status = client
            .post(url)
            .multipart(body)
            .send()
            .await
            .map_err(|_| ())?
            .status();
        // Une ancienne API stricte ne connaît pas ces deux champs. Même ID, un seul repli.
        if status != reqwest::StatusCode::BAD_REQUEST || !legacy_report(&mut meta) {
            return status.is_success().then_some(()).ok_or(());
        }
        if attached {
            data = read_dump(&file).await?;
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    /// Les données matérielles ne survivent pas au retrait du partage, même après un redémarrage.
    #[test]
    fn report_respects_consent_and_can_fall_back_once() {
        let mut meta = json!({
            "id": "test", "reason": "ANR", "platform": "android", "site": "app.show",
            "android_gpu": "gpu", "compatibility_mode": 1, "backend": "Vulkan",
            "context": { "total_ram_mb": 8192, "renders": [{"kind": "preview"}] }
        });
        remove_profile(&mut meta);
        assert!(is_anr(&meta));
        assert_eq!(meta["context"], json!({"renders":[{"kind":"preview"}]}));
        assert!(legacy_report(&mut meta));
        assert!(!legacy_report(&mut meta));
        assert_eq!(
            meta,
            json!({"id":"test","platform":"android","reason":"ANR"})
        );
        meta["context"] = json!({"thermal_status": 2});
        remove_profile(&mut meta);
        assert!(meta.get("context").is_none());
    }

    /// Une ancienne API reçoit le même ANR sans les extensions et sans pièce jointe.
    #[tokio::test]
    async fn anr_upload_retries_once_without_extensions() {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/crashes", listener.local_addr().unwrap());
        let dir = tempfile::tempdir().unwrap();
        let id = format!("{:032x}", 42);
        let path = dir.path().join(&id);
        fs::write(
            path.with_extension("json"),
            json!({
                "platform":"android", "reason":"ANR", "time":now(), "site":"app.show",
                "context":{"total_ram_mb":8192}
            })
            .to_string(),
        )
        .unwrap();
        fs::write(path.with_extension("dmp"), b"private trace").unwrap();
        let server = async {
            for status in ["400 Bad Request", "204 No Content"] {
                let (stream, _) = listener.accept().await.unwrap();
                let mut stream = BufReader::new(stream);
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    assert!(stream.read_line(&mut line).await.unwrap() > 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(size) = line.to_lowercase().strip_prefix("content-length:") {
                        length = size.trim().parse::<usize>().unwrap();
                    }
                }
                let mut body = vec![0; length];
                stream.read_exact(&mut body).await.unwrap();
                let body = String::from_utf8(body).unwrap();
                assert!(body.contains(&id) && body.contains("ANR"));
                assert!(!body.contains("private trace") && !body.contains("crash.dmp"));
                assert_eq!(body.contains("app.show"), status.starts_with("400"));
                assert_eq!(body.contains("total_ram_mb"), status.starts_with("400"));
                stream
                    .write_all(
                        format!(
                            "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        };
        let (result, _) = tokio::time::timeout(Duration::from_secs(8), async {
            tokio::join!(upload(&path, None, true, &url), server)
        })
        .await
        .unwrap();
        assert_eq!(result, Ok(()));
    }

    /// Une pièce résiduelle ne doit pas rendre un blocage téléchargeable.
    #[test]
    fn anr_has_no_attachment_or_raw_trace() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{:032x}", 123));
        fs::write(
            path.with_extension("json"),
            json!({
                "time":now(), "reason":"ANR", "platform":"android", "stack":["app.onCreate"]
            })
            .to_string(),
        )
        .unwrap();
        fs::write(path.with_extension("dmp"), b"MDMP").unwrap();
        let reports = list(dir.path());
        assert_eq!(reports[0]["anr"], true);
        assert_eq!(reports[0]["size"], 0);
        assert!(reports[0].get("stack").is_none());
        for i in 1..=4 {
            fs::write(
                dir.path().join(format!("{i:032x}.json")),
                json!({
                    "time":now()+i, "platform":"android", "reason":"ANR"
                })
                .to_string(),
            )
            .unwrap();
        }
        let crash = dir.path().join(format!("{:032x}", 100));
        fs::write(
            crash.with_extension("json"),
            json!({"time":now()-1}).to_string(),
        )
        .unwrap();
        let reports = list(dir.path());
        assert_eq!(reports.len(), 4);
        assert!(reports
            .iter()
            .any(|r| r["id"] == format!("{:032x}", 100) && r["anr"] == false));
    }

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
