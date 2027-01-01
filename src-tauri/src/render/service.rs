//! Les ressources et la progression circulent indépendamment des commandes.
//! Le lecteur et les vignettes ont aussi chacun leur canal.
use super::*;
use jni::objects::{JObject, JValue};
use serde_json::Value;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::net::UnixStream;
use std::sync::atomic::Ordering;
use std::sync::OnceLock;

pub(super) const BIND_FAILED: &str = "EXPORT_BIND_FAILED";
pub(super) const BIND_REFUSED: &str = "EXPORT_BIND_FAILED: connection failed";
pub(super) const CHANNEL_INTERRUPTED: &str = "Export engine disconnected";
pub(super) const LOW_MEMORY: &str = "Export engine closed by Android: out of memory";
pub(super) const CHANNEL_TIMEOUT: &str = "Export service timeout";
pub(super) const CHANNEL_PIPE: &str = "Broken pipe to export service";
const MESSAGE_LIMIT: usize = 256 * 1024 * 1024;

struct Session {
    stream: UnixStream,
    presets: Option<Arc<Mutex<UnixStream>>>,
    idle: Option<Instant>,
}

static PREVIEW: Mutex<Option<Session>> = Mutex::new(None);
static EXPORT: Mutex<Option<Session>> = Mutex::new(None);
static HOST: OnceLock<Mutex<UnixStream>> = OnceLock::new();

#[derive(Serialize, Deserialize)]
pub(super) enum Task {
    Preview(Value),
    Preset(Value, Value, Vec<f64>),
    Formats(u32, u32, FrameRate, f64, [bool; 2]),
    Export(String, Value, Value, Value, bool),
    Cpu,
}

#[derive(Serialize, Deserialize)]
pub(super) enum Host {
    Mode(i32),
    Font(String, u16, bool),
    Asset(String),
    Local(String),
    Cache,
    Destination(Option<String>),
    Progress(String, u32, bool),
    Commit(String),
    Incident(String, Option<String>, u32, u32),
}

/// Le processus enfant ne possède ni AppHandle ni WebView.
pub(super) fn worker() -> bool {
    HOST.get().is_some()
}

/// Encadre aussi les réponses binaires (polices et vignettes) sans conversion base64.
fn write(stream: &mut UnixStream, result: Result<&[u8], &str>) -> io::Result<()> {
    let flag = if result.is_err() { 1u32 << 31 } else { 0 };
    let bytes = result.unwrap_or_else(str::as_bytes);
    if bytes.len() > MESSAGE_LIMIT {
        return Err(io::Error::other("render message too large"));
    }
    stream.write_all(&(flag | bytes.len() as u32).to_le_bytes())?;
    stream.write_all(bytes)
}

/// Une coupure, même au milieu d'une réponse, invalide uniquement ce canal.
fn read(stream: &mut UnixStream) -> io::Result<Result<Vec<u8>, String>> {
    let mut header = [0; 4];
    stream.read_exact(&mut header)?;
    let size = u32::from_le_bytes(header);
    let len = (size & 0x7fffffff) as usize;
    let mut bytes = Vec::new();
    if len > MESSAGE_LIMIT || bytes.try_reserve_exact(len).is_err() {
        return Err(io::Error::other("render message too large"));
    }
    bytes.resize(len, 0);
    stream.read_exact(&mut bytes)?;
    Ok(if size >> 31 == 0 {
        Ok(bytes)
    } else {
        Err(String::from_utf8_lossy(&bytes).into_owned())
    })
}

/// Ne transmet jamais un résultat partiel au lecteur après la mort de l'autre processus.
fn serve<T: serde::de::DeserializeOwned>(
    mut stream: UnixStream,
    mut dispatch: impl FnMut(T) -> Result<Vec<u8>, String>,
) {
    while let Ok(Ok(bytes)) = read(&mut stream) {
        let reply = catch_render(|| {
            let request = serde_json::from_slice(&bytes).map_err(err)?;
            drop(bytes);
            dispatch(request)
        });
        if write(&mut stream, reply.as_deref().map_err(String::as_str)).is_err() {
            break;
        }
    }
}

/// Sert les ressources depuis l'application, propriétaire des packs et des autorisations SAF.
fn handle(request: Host, cache: &std::path::Path) -> Result<Vec<u8>, String> {
    match request {
        Host::Mode(change) => Ok(vec![preview_setting(change)? as u8]),
        Host::Font(name, weight, italic) => {
            let (mut bytes, index) = fonts::source(&name, weight, italic)?;
            bytes.extend(index.to_le_bytes());
            Ok(bytes)
        }
        Host::Asset(path) => fonts::asset(&path),
        Host::Local(path) => platform::local(path).map(String::into_bytes),
        Host::Cache => Ok(cache.to_string_lossy().as_bytes().to_vec()),
        Host::Destination(folder) => platform::check_destination(folder).map(|_| vec![]),
        Host::Progress(id, done, advanced) => export::sync(&id, Some((done, advanced))),
        Host::Commit(id) => export::sync(&id, None),
        Host::Incident(id, reason, stall_ms, progress) => {
            export::emit_incident(&id, reason.as_deref(), stall_ms, progress, false);
            Ok(vec![])
        }
    }
}

/// Utilise le canal retour, indépendant du thread qui attend la fin de l'export.
pub(super) fn host(request: Host) -> Result<Vec<u8>, String> {
    let mut stream = HOST.get().ok_or("render host")?.lock().map_err(err)?;
    write(&mut stream, Ok(&serde_json::to_vec(&request).map_err(err)?)).map_err(err)?;
    read(&mut stream).map_err(err)?
}

/// Détache aussi les liaisons invalidées qui n'auront plus de session à expirer.
fn release(export: bool, stalled: bool, failed: bool) {
    if let Ok(vm) = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) } {
        if let Ok(mut env) = vm.attach_current_thread() {
            let _ = crate::android::media::call_activity(
                &mut env,
                "nativeRenderRelease",
                "(ZZZ)V",
                &[JValue::Bool(export.into()), JValue::Bool(stalled.into()), JValue::Bool(failed.into())],
            );
        }
    }
}

/// Récupère la mémoire du GPU entre projets ou après un lot, sans attendre un rendu en cours.
fn release_idle() {
    loop {
        thread::sleep(Duration::from_secs(5));
        for (export, channel) in [(false, &PREVIEW), (true, &EXPORT)] {
            let Ok(mut slot) = channel.try_lock() else {
                continue;
            };
            if slot
                .as_ref()
                .filter(|s| !s.presets.as_ref().is_some_and(|p| Arc::strong_count(p) > 1))
                .and_then(|s| s.idle)
                .is_some_and(|t| t.elapsed() >= Duration::from_secs(15))
            {
                release(export, false, false);
                *slot = None;
            }
        }
    }
}

/// Les descripteurs du service sont dupliqués par Binder avant le retour de JNI.
fn connect(export: bool) -> Result<Session, String> {
    static REAPER: std::sync::Once = std::sync::Once::new();
    REAPER.call_once(|| {
        thread::spawn(release_idle);
    });
    let cache = tempfile::Builder::new()
        .prefix("qc-render-")
        .tempdir_in(platform::cache()?)
        .map_err(err)?;
    let (client, commands) = UnixStream::pair().map_err(err)?;
    let (server, host) = UnixStream::pair().map_err(err)?;
    let presets = (!export).then(UnixStream::pair).transpose().map_err(err)?;
    let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }
        .map_err(err)?;
    let mut env = vm.attach_current_thread().map_err(err)?;
    let status = crate::android::media::call_activity(
        &mut env,
        "nativeRenderConnect",
        "(ZIII)I",
        &[
            JValue::Bool(export.into()),
            JValue::Int(commands.as_raw_fd()),
            JValue::Int(host.as_raw_fd()),
            JValue::Int(presets.as_ref().map_or(-1, |(_, fd)| fd.as_raw_fd())),
        ],
    )
    .map_err(|error| {
        log::error!("Android nativeRenderConnect: {error}");
        BIND_FAILED.to_owned()
    })?
    .i()
    .map_err(err)?;
    match status {
        0 => {}
        1 => return Err(BIND_REFUSED.into()),
        2 => return Err("Export engine timeout".into()),
        3 => return Err("Export engine permission denied".into()),
        _ => return Err(format!("{BIND_FAILED}: initialization failed")),
    }
    thread::spawn(move || {
        serve(server, |request| handle(request, cache.path()));
    });
    Ok(Session {
        stream: client,
        presets: presets.map(|(socket, _)| Arc::new(Mutex::new(socket))),
        idle: Some(Instant::now()),
    })
}

/// Confirme le motif de sortie via Android, sans confondre un manque de mémoire avec un pilote défaillant.
fn exit_reason(export: bool) -> Result<i32, String> {
    let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }
        .map_err(err)?;
    let mut env = vm.attach_current_thread().map_err(err)?;
    crate::android::media::call_activity(
        &mut env,
        "nativeRenderExit",
        "(Z)I",
        &[JValue::Bool(export.into())],
    )?
    .i()
    .map_err(err)
}

/// Associe la reprise validée au codec du téléphone, indépendamment du profil de prévisualisation.
pub(super) fn safe_export(codec: &str, remember: bool) -> Result<bool, String> {
    let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }
        .map_err(err)?;
    let mut env = vm.attach_current_thread().map_err(err)?;
    let codec = env.auto_local(env.new_string(codec).map_err(err)?);
    crate::android::media::call_activity(
        &mut env,
        "nativeSafeExport",
        "(Ljava/lang/String;Z)Z",
        &[JValue::Object(&codec), JValue::Bool(remember.into())],
    )?
    .z()
    .map_err(err)
}

/// Borne les blocages de transport sans imposer de durée maximale au rendu ou à la pause.
fn exchange(stream: &mut UnixStream, task: &Task) -> io::Result<Result<Vec<u8>, String>> {
    // Une erreur locale de sérialisation ne doit pas déclencher une relance du service.
    let bytes = match serde_json::to_vec(&(
        crate::quran_resources::GENERATION.load(Ordering::Relaxed),
        task,
    )) {
        Ok(bytes) if bytes.len() <= MESSAGE_LIMIT => bytes,
        Ok(_) => return Ok(Err("render message too large".into())),
        Err(error) => return Ok(Err(err(error))),
    };
    let timeout = Some(Duration::from_secs(90));
    stream.set_write_timeout(timeout)?;
    stream.set_read_timeout(timeout)?;
    write(stream, Ok(&bytes))?;
    drop(bytes);
    if let Task::Export(id, ..) = task {
        let mut fd = libc::pollfd {
            fd: stream.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        let mut last = Instant::now();
        loop {
            let ready = unsafe { libc::poll(&mut fd, 1, 5_000) };
            if ready > 0 {
                break;
            }
            if ready < 0 {
                let error = io::Error::last_os_error();
                if error.kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(error);
            }
            let limit = match export::heartbeat(id) {
                Some(true) => {
                    last = Instant::now();
                    continue;
                }
                Some(false) => 180,
                None => 15,
            };
            if last.elapsed() >= Duration::from_secs(limit) {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "render service stalled",
                ));
            }
        }
    }
    read(stream)
}

/// Une réponse incomplète ne prouve pas que le processus de rendu a planté.
fn channel_failure(kind: io::ErrorKind, reason: i32) -> &'static str {
    // ApplicationExitInfo, pour le PID et la session vérifiés par RenderLink.
    match (kind, reason) {
        (io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock, _) => CHANNEL_TIMEOUT,
        (_, 3) => LOW_MEMORY,
        (_, 4) => "EXPORT_PROCESS_EXIT_JAVA",
        (_, 5) => "EXPORT_PROCESS_EXIT_NATIVE",
        (_, 6) => "EXPORT_PROCESS_EXIT_ANR",
        (io::ErrorKind::BrokenPipe, _) => CHANNEL_PIPE,
        _ => CHANNEL_INTERRUPTED,
    }
}

/// Sérialise les commandes d'un même moteur sans bloquer l'autre ni le fil Android.
pub(super) fn call(task: &Task) -> Result<Vec<u8>, String> {
    let export = matches!(task, Task::Formats(..) | Task::Export(..));
    let video = matches!(task, Task::Export(_, _, _, out, _) if out["images"].is_null());
    let mut slot = match task {
        // Le formulaire peut mettre la prochaine vidéo en file. Le moteur vérifiera son codec au départ.
        Task::Formats(..) => EXPORT.try_lock().map_err(|_| "EXPORT_BUSY")?,
        Task::Export(..) => EXPORT.lock().map_err(err)?,
        _ => PREVIEW.lock().map_err(err)?,
    };
    let action = match task {
        Task::Preview(value) => value["action"].as_str().unwrap_or_default(),
        _ => "",
    };
    if slot.is_none() {
        if action == "stop" {
            return Ok(b"{}".to_vec());
        }
        if matches!(task, Task::Preview(value) if value["view"].is_null() && action != "warm") {
            return Err("viewport".into());
        }
        *slot = Some(connect(export).map_err(|error| {
            log::error!("Android render connection: {error}");
            if video {
                return if error.starts_with(BIND_FAILED) {
                    error
                } else {
                    export::preparation_failure(error)
                };
            }
            if export {
                "EXPORT_PROCESS_EXIT".into()
            } else {
                "PREVIEW_PROCESS_EXIT".into()
            }
        })?);
    }
    let response = if matches!(task, Task::Preset(..)) {
        // Une vignette ne doit pas retarder une pause, une recherche ou la destruction du lecteur.
        let presets = slot.as_ref().unwrap().presets.clone().ok_or("presets")?;
        drop(slot);
        let response = exchange(&mut *presets.lock().map_err(err)?, task);
        slot = PREVIEW.lock().map_err(err)?;
        if !slot
            .as_ref()
            .and_then(|s| s.presets.as_ref())
            .is_some_and(|p| Arc::ptr_eq(p, &presets))
        {
            return Err("PREVIEW_PROCESS_EXIT".into());
        }
        response
    } else {
        exchange(&mut slot.as_mut().unwrap().stream, task)
    };
    match response {
        Ok(reply) => {
            // Le codeur HEVC logiciel de FFmpegKit détruit un verrou global à sa fermeture.
            // Le processus libère ses ressources en quittant nativeRun, sans tuer l'éditeur.
            if matches!(task, Task::Export(_, _, _, out, _) if out["codec"] == "h265")
                || matches!(&reply, Err(e) if e.starts_with("ENCODER_REOPEN"))
            {
                release(true, false, false);
                *slot = None;
                return reply;
            }
            let session = slot.as_mut().unwrap();
            if action == "stop" || session.idle.is_some() {
                session.idle = Some(Instant::now());
            }
            if matches!(task, Task::Preview(value) if !value["view"].is_null()) {
                session.idle = None;
            }
            reply
        }
        Err(error) => {
            let stalled = matches!(
                error.kind(),
                io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
            );
            release(export, stalled, true);
            *slot = None;
            log::error!("Android render service: {error}");
            let reason = if stalled { 0 } else { exit_reason(export).unwrap_or(0) };
            if video {
                return Err(channel_failure(error.kind(), reason).into());
            }
            Err(match (export, reason == 5) {
                (true, true) => "EXPORT_PROCESS_EXIT_NATIVE",
                (true, false) => "EXPORT_PROCESS_EXIT",
                _ => "PREVIEW_PROCESS_EXIT",
            }
            .into())
        }
    }
}

/// Réutilise les mêmes fonctions de composition et les mêmes modèles que le bureau.
fn dispatch((generation, task): (usize, Task), export: bool) -> Result<Vec<u8>, String> {
    crate::quran_resources::GENERATION.fetch_max(generation, Ordering::Relaxed);
    match task {
        Task::Preview(request) if !export => {
            let status = tauri::async_runtime::block_on(super::dispatch(
                "main".into(),
                0,
                serde_json::from_value(request).map_err(err)?,
            ))?;
            serde_json::to_vec(&status).map_err(err)
        }
        Task::Preset(media, caption, times) if !export => export::offscreen::preset(
            serde_json::from_value(media).map_err(err)?,
            serde_json::from_value(caption).map_err(err)?,
            &times,
        ),
        Task::Formats(w, h, rate, bitrate, software) if export => {
            serde_json::to_vec(&platform::available_formats(w, h, rate, bitrate, software)?)
                .map_err(err)
        }
        Task::Export(id, media, captions, output, safe) if export => {
            export::remote(id, media, captions, output, safe).map(String::into_bytes)
        }
        Task::Cpu if !export => Ok(vec![gpu::cpu_available().into()]),
        _ => Err("render service".into()),
    }
}

/// Point d'entrée du service privé. Les descripteurs détachés appartiennent désormais à Rust.
#[no_mangle]
pub unsafe extern "system" fn Java_com_qurancaption_RenderService_nativeRun(
    mut env: jni::JNIEnv,
    service: JObject,
    commands: i32,
    host: i32,
    presets: i32,
) {
    let stream = UnixStream::from_raw_fd(commands);
    let host = UnixStream::from_raw_fd(host);
    let presets = (presets >= 0).then(|| UnixStream::from_raw_fd(presets));
    let Ok(vm) = env.get_java_vm() else { return };
    let Ok(reference) = env.new_global_ref(service) else {
        return;
    };
    if HOST.set(Mutex::new(host)).is_err() {
        return;
    }
    ndk_context::initialize_android_context(
        vm.get_java_vm_pointer().cast(),
        reference.as_obj().as_raw().cast(),
    );
    if crate::android::media::RENDER_SERVICE
        .set(reference)
        .is_err()
    {
        return;
    }
    let export = presets.is_none();
    if let Some(socket) = presets {
        thread::spawn(move || serve(socket, |task| dispatch(task, false)));
    }
    serve(stream, |task| {
        env.with_local_frame(32, |_| Ok::<_, jni::errors::Error>(dispatch(task, export)))
            .map_err(err)?
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Une sonde ne doit pas immobiliser le formulaire pendant un export en pause.
    #[test]
    fn formats_skip_busy_export() {
        let _active = EXPORT.lock().unwrap();
        let probe = Task::Formats(1280, 720, FrameRate::default(), 0., [false; 2]);
        assert_eq!(call(&probe).unwrap_err(), "EXPORT_BUSY");
    }

    /// Une vignette qui attend son JPEG ne doit pas bloquer les commandes du lecteur.
    #[test]
    fn preview_commands_during_preset() {
        let (stream, mut commands) = UnixStream::pair().unwrap();
        let (socket, mut presets) = UnixStream::pair().unwrap();
        commands
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        presets
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        *PREVIEW.lock().unwrap() = Some(Session {
            stream,
            presets: Some(Arc::new(Mutex::new(socket))),
            idle: None,
        });
        let preset = thread::spawn(|| call(&Task::Preset(Value::Null, Value::Null, vec![0.])));
        read(&mut presets).unwrap().unwrap();
        let preview = thread::spawn(|| call(&Task::Preview(serde_json::json!({"action":"pause"}))));
        read(&mut commands).unwrap().unwrap();
        write(&mut commands, Ok(b"paused")).unwrap();
        assert_eq!(preview.join().unwrap().unwrap(), b"paused");
        write(&mut presets, Ok(b"jpeg")).unwrap();
        assert_eq!(preset.join().unwrap().unwrap(), b"jpeg");
        PREVIEW.lock().unwrap().take();
    }

    /// Une scène plus grande qu'une transaction Binder doit garder toutes ses données.
    #[test]
    fn binary_and_error_frames() {
        let (mut client, mut server) = UnixStream::pair().unwrap();
        let sender = thread::spawn(move || {
            write(&mut server, Ok(&vec![0xab; 2_000_000])).unwrap();
            write(&mut server, Err("erreur vidéo")).unwrap();
            write(&mut server, Ok(&[])).unwrap();
        });
        assert_eq!(read(&mut client).unwrap().unwrap(), vec![0xab; 2_000_000]);
        assert_eq!(read(&mut client).unwrap().unwrap_err(), "erreur vidéo");
        assert!(read(&mut client).unwrap().unwrap().is_empty());
        sender.join().unwrap();
    }

    /// Une fermeture au milieu du message n'est jamais un résultat de rendu valide.
    #[test]
    fn process_exit_during_response() {
        let (mut client, mut server) = UnixStream::pair().unwrap();
        server.write_all(&42u32.to_le_bytes()).unwrap();
        server.write_all(b"partiel").unwrap();
        drop(server);
        let kind = read(&mut client).unwrap_err().kind();
        assert_eq!(kind, io::ErrorKind::UnexpectedEof);
        assert_eq!(channel_failure(kind, 0), CHANNEL_INTERRUPTED);
        assert_eq!(channel_failure(kind, 3), LOW_MEMORY);
        assert_eq!(channel_failure(kind, 4), "EXPORT_PROCESS_EXIT_JAVA");
        assert_eq!(channel_failure(kind, 5), "EXPORT_PROCESS_EXIT_NATIVE");
        assert_eq!(channel_failure(kind, 6), "EXPORT_PROCESS_EXIT_ANR");
    }

    /// Le délai du service et l'écriture interrompue sont des symptômes de transport distincts.
    #[test]
    fn export_channel_failures() {
        assert_eq!(channel_failure(io::ErrorKind::TimedOut, 5), CHANNEL_TIMEOUT);
        assert_eq!(channel_failure(io::ErrorKind::WouldBlock, 0), CHANNEL_TIMEOUT);
        assert_eq!(channel_failure(io::ErrorKind::BrokenPipe, 0), CHANNEL_PIPE);
        assert_eq!(channel_failure(io::ErrorKind::ConnectionReset, 0), CHANNEL_INTERRUPTED);
    }
}
