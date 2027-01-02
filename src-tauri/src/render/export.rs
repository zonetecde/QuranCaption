mod audio;
pub mod offscreen;
mod publication;
use offscreen::Offscreen;
use std::cell::Cell;

use super::*;
use crate::exports::reservations;
#[cfg(all(test, desktop))]
use std::io::Read;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use wgpu::BufferUsages;

pub(crate) struct Temp(pub(crate) PathBuf);
impl Drop for Temp {
    /// Retire la sortie privée en cas d'erreur, d'annulation ou après publication.
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

use std::collections::HashMap;
use std::sync::{atomic::AtomicU32, LazyLock};

#[derive(Default)]
struct Job {
    #[cfg(target_os = "android")]
    export_id: String,
    #[cfg(target_os = "android")]
    can_resume: AtomicBool,
    cancel: Arc<AtomicBool>,
    done: AtomicU32,
    retries: AtomicU32,
    #[cfg(target_os = "android")]
    advanced: AtomicBool,
    pause: Arc<reservations::ExportPause>,
    publishing: Mutex<bool>,
}
static JOBS: LazyLock<Mutex<HashMap<String, Arc<Job>>>> = LazyLock::new(Default::default);

#[cfg(target_os = "android")]
pub(crate) static BACKGROUND: AtomicBool = AtomicBool::new(false);

impl Job {
    /// Après épuisement des reprises immédiates, certains téléphones ne relancent le moteur
    /// qu'au retour dans l'application. Garder la réservation sans bloquer la file indéfiniment.
    #[cfg(target_os = "android")]
    fn wait_for_resume(&self) -> Result<bool, String> {
        if !BACKGROUND.load(Ordering::Acquire) || !self.can_resume.swap(false, Ordering::AcqRel)
            || *self.publishing.lock().map_err(err)? {
            return Ok(false);
        }
        let start = Instant::now();
        while BACKGROUND.load(Ordering::Acquire) {
            if start.elapsed() >= Duration::from_secs(180) {
                return Ok(false);
            }
            thread::sleep(Duration::from_millis(250));
            self.pause.wait(&self.cancel)?;
        }
        Ok(true)
    }

    /// Signale chaque bloc traité, même si le nombre de millièmes n'a pas encore changé.
    fn progress(&self, done: u32) {
        self.done.store(done, Ordering::Release);
        #[cfg(target_os = "android")]
        self.advanced.store(true, Ordering::Release);
    }

    /// Numérote dans l’éditeur les tentatives du même export, même si le moteur redémarre.
    #[cfg(any(test, target_os = "android"))]
    fn incident_attempt(&self, retry: bool) -> u32 {
        self.retries.fetch_add(u32::from(retry), Ordering::Relaxed) + 1
    }

    /// Transmet uniquement des codes et compteurs, avant la remise à zéro de la progression.
    #[cfg(target_os = "android")]
    fn report_incident(&self, reason: Option<&str>, stall_ms: u32) {
        let progress = self.done.load(Ordering::Acquire);
        if service::worker() {
            let _ = service::host(service::Host::Incident(
                self.export_id.clone(), reason.map(str::to_owned), stall_ms, progress,
            ));
        } else {
            emit_incident(&self.export_id, reason, stall_ms, progress, true);
        }
    }

    /// Annule le travail tant que l’éditeur ne s’est pas engagé à publier le fichier.
    fn request_cancel(&self) -> bool {
        let publishing = self.publishing.lock().unwrap();
        if *publishing {
            return false;
        }
        self.cancel.store(true, Ordering::Release);
        self.pause.set(false);
        true
    }

    /// Arbitre la dernière annulation avant la publication, sans verrou pendant la copie.
    fn begin_publication(&self) -> Result<(), String> {
        let mut publishing = self.publishing.lock().unwrap();
        if self.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        #[cfg(target_os = "android")]
        if service::worker() {
            service::host(service::Host::Commit(self.export_id.clone()))?;
        }
        *publishing = true;
        Ok(())
    }
}

#[derive(Deserialize)]
struct Range {
    start: f64,
    end: f64,
}
impl Range {
    /// Durée de la coupe dans le même repère que les trames vidéo et les retards audio.
    fn duration_us(&self) -> u64 {
        time::from_ms(self.end).saturating_sub(time::from_ms(self.start))
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    path: String,
    #[serde(default)]
    renderer: gpu::Renderer,
    #[serde(flatten)]
    rate: FrameRate,
    ranges: Vec<Range>,
    codec: String,
    profile: String,
    dimensions: Option<[u32; 2]>,
    #[cfg(target_os = "android")]
    folder: Option<String>,
    encoder: Option<String>,
    preset: Option<String>,
    crf: Option<u32>,
    bitrate: Option<f64>,
    keyframes: Option<u32>,
    audio_kbps: Option<u32>,
    promotion: Option<String>,
    alpha: bool,
    images: Option<Vec<f64>>,
    overwrite: bool,
}

/// Renvoie vrai pour un moteur actif, faux avant démarrage et rien si le résultat est déjà engagé.
#[tauri::command]
pub fn cancel_export(export_id: String) -> Option<bool> {
    let jobs = JOBS.lock().unwrap();
    if let Some(job) = jobs.get(&export_id) {
        return job.request_cancel().then_some(true);
    }
    // Fermer la réservation sous le verrou du démarrage interdit tout lancement tardif.
    reservations::release_export_media(export_id).then_some(false)
}

/// Annule même WebView suspendue, en fermant aussi la réservation d'un rendu encore en préparation.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_com_qurancaption_androidmedia_ExportForegroundService_nativeCancelExport(
    mut env: jni::JNIEnv,
    _service: jni::objects::JObject,
    id: jni::objects::JString,
) -> jni::sys::jboolean {
    let Ok(value) = env.get_string(&id) else { return 1 };
    let id: String = value.into();
    std::panic::catch_unwind(|| cancel_export(id).is_some()).unwrap_or(true).into()
}

/// Une annulation et une publication ne peuvent jamais être acceptées toutes les deux.
#[test]
fn cancellation_stops_at_publication() {
    let id = "publication-test".to_string();
    reservations::reserve_export_media(id.clone(), vec![], "publication-test.mp4".into()).unwrap();
    assert_eq!(cancel_export(id.clone()), Some(false));
    assert_eq!(reservations::start(&id).unwrap_err(), "EXPORT_CANCELLED");
    let job = Arc::new(Job::default());
    JOBS.lock().unwrap().insert(id.clone(), job.clone());
    job.pause.set(true);
    assert!(job.request_cancel());
    assert_eq!(job.pause.wait(&job.cancel).unwrap_err(), "EXPORT_CANCELLED");
    assert_eq!(cancel_export(id.clone()), Some(true));
    assert_eq!(job.begin_publication().unwrap_err(), "EXPORT_CANCELLED");
    let job = Arc::new(Job::default());
    JOBS.lock().unwrap().insert(id.clone(), job.clone());
    job.begin_publication().unwrap();
    assert!(!job.request_cancel());
    assert_eq!(cancel_export(id.clone()), None);
    assert!(!job.cancel.load(Ordering::Acquire));
    JOBS.lock().unwrap().remove(&id);
    assert_eq!(cancel_export(id), None);
}

/// Renvoie l'avancement en millièmes sans transférer d'images à l'interface.
#[tauri::command]
pub fn render_progress(export_id: String) -> u32 {
    JOBS.lock()
        .unwrap()
        .get(&export_id)
        .map_or(0, |j| j.done.load(Ordering::Acquire))
}

/// Teste l'accélération Windows avec les dimensions et la cadence de l'export.
#[cfg(windows)]
#[tauri::command]
pub async fn windows_video_encoder(
    codec: String,
    width: u32,
    height: u32,
    rate: FrameRate,
) -> Result<Option<String>, String> {
    if !matches!(codec.as_str(), "h264" | "h265") || !rate.valid()
        || !(2..=8192).contains(&width) || !(2..=8192).contains(&height)
        || width * height > 8192 * 4320
    {
        return Err("Invalid video format".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        platform::hardware_encoder(&codec, width, height, rate)
    })
    .await
    .map_err(err)?
}

/// Teste les formats Android hors du fil de l'interface, sans créer de fichier.
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn android_video_formats(
    width: u32,
    height: u32,
    rate: FrameRate,
    bitrate: f64,
) -> Result<Vec<String>, String> {
    if !rate.valid() || !(0.0..=200.0).contains(&bitrate)
        || !(2..=8192).contains(&width) || !(2..=8192).contains(&height)
        || width * height > 8192 * 4320
    {
        return Err("Invalid video format".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let safe = ["h264", "h265"].map(|codec| service::safe_export(codec, false).unwrap_or(false));
        let probe = |software| service::call(&service::Task::Formats(width, height, rate, bitrate, software));
        let reply = match probe(safe) {
            Err(error) if error.starts_with("EXPORT_PROCESS_EXIT") => probe([true; 2])?,
            other => other?,
        };
        serde_json::from_slice(&reply).map_err(err)
    })
    .await
    .map_err(err)?
}

/// Attribue le numéro avant l’envoi à la WebView. Un ralentissement ne crée pas de tentative.
#[cfg(target_os = "android")]
pub(super) fn emit_incident(id: &str, reason: Option<&str>, stall_ms: u32, progress: u32, restart: bool) {
    use tauri::Emitter;
    let Some(job) = JOBS.lock().ok().and_then(|jobs| jobs.get(id).cloned()) else { return };
    let attempt = job.incident_attempt(reason.is_some());
    if let Some(app) = crate::android::media::ANDROID_APP_HANDLE.get() {
        let _ = app.emit("export-log-main", serde_json::json!({
            "exportId": id, "attempt": attempt, "progressPermille": progress,
            "incident": if reason.is_some() { "export_retry" } else { "encoder_stall" },
            "reason": reason, "stallMs": stall_ms, "restart": restart,
        }));
    }
}

/// Les attentes et reprises des moteurs successifs conservent un seul compteur par travail.
#[test]
fn export_retry_numbering() {
    let job = Job::default();
    assert_eq!(job.incident_attempt(false), 1);
    assert_eq!(job.incident_attempt(true), 1);
    assert_eq!(job.incident_attempt(true), 2);
    assert_eq!(job.incident_attempt(false), 3);
    assert_eq!(Job::default().incident_attempt(false), 1);
}

/// Distingue une annulation d'une longue pause et d'un moteur sans progression.
#[cfg(target_os = "android")]
pub(super) fn heartbeat(id: &str) -> Option<bool> {
    let jobs = JOBS.lock().ok()?;
    let job = jobs.get(id)?;
    (!job.cancel.load(Ordering::Acquire)).then(|| job.advanced.swap(false, Ordering::AcqRel))
}

/// L'éditeur reste l'unique arbitre entre une annulation et la publication finale.
#[cfg(target_os = "android")]
pub(super) fn sync(id: &str, progress: Option<(u32, bool)>) -> Result<Vec<u8>, String> {
    let jobs = JOBS.lock().map_err(err)?;
    let job = jobs.get(id).ok_or("EXPORT_CANCELLED")?;
    if let Some((done, advanced)) = progress {
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        let paused = job.pause.paused();
        if job.done.swap(done, Ordering::AcqRel) != done || advanced || paused {
            job.advanced.store(true, Ordering::Release);
        }
        Ok(vec![paused.into()])
    } else {
        job.begin_publication()?;
        Ok(vec![])
    }
}

/// Une pause confirmée et une trame sans changement de millième gardent le rendu vivant.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_heartbeat() {
    let id = "heartbeat-test";
    let job = Arc::new(Job::default());
    JOBS.lock().unwrap().insert(id.into(), job.clone());
    sync(id, Some((1, false))).unwrap();
    assert_eq!(heartbeat(id), Some(true));
    sync(id, Some((1, false))).unwrap();
    assert_eq!(heartbeat(id), Some(false));
    sync(id, Some((1, true))).unwrap();
    assert_eq!(heartbeat(id), Some(true));
    job.pause.set(true);
    assert_eq!(sync(id, Some((1, false))).unwrap(), [1]);
    assert_eq!(heartbeat(id), Some(true));
    assert_eq!(cancel_export(id.into()), Some(true));
    assert_eq!(heartbeat(id), None);
    assert_eq!(sync(id, None).unwrap_err(), "EXPORT_CANCELLED");
    JOBS.lock().unwrap().remove(id);
}

/// Suit la pause et l'annulation même quand l'encodeur attend de pouvoir écrire.
#[cfg(target_os = "android")]
pub(super) fn remote(
    id: String,
    media: serde_json::Value,
    captions: serde_json::Value,
    output: serde_json::Value,
    safe: bool,
) -> Result<String, String> {
    let job = Arc::new(Job { export_id: id.clone(), ..Job::default() });
    if let Some(retries) = output["diagnosticRetries"].as_u64() {
        job.retries.store(retries.min(u16::MAX as u64) as u32, Ordering::Relaxed);
    }
    let control = Arc::downgrade(&job);
    let state = service::host(service::Host::Progress(id.clone(), 0, true))?;
    job.pause.set(state == [1]);
    thread::spawn(move || {
        loop {
            thread::sleep(Duration::from_millis(80));
            let Some(job) = control.upgrade() else { break };
            match service::host(service::Host::Progress(
                id.clone(), job.done.load(Ordering::Acquire), job.advanced.swap(false, Ordering::AcqRel),
            )) {
                Ok(state) => job.pause.set(state == [1]),
                Err(_) => {
                    job.cancel.store(true, Ordering::Release);
                    job.pause.set(false);
                    break;
                }
            }
        }
    });
    let mut output: Output = serde_json::from_value(output).map_err(err)?;
    if safe && output.renderer == gpu::Renderer::Auto
        && super::compatibility().allow_gles && !super::limited_driver()
    {
        output.renderer = gpu::Renderer::PreferGles;
    }
    compose(
        job,
        serde_json::from_value(media).map_err(err)?,
        serde_json::from_value(captions).map_err(err)?,
        output,
        safe,
    )
}

/// Partage le traitement des scènes, les diagnostics et les reprises avec le bureau.
fn compose(
    job: Arc<Job>,
    mut media: media::ProjectMedia,
    captions: Vec<text::Caption>,
    output: Output,
    _safe: bool,
) -> Result<String, String> {
    log::info!(
        "export: {} fps, codec={}, profile={}, ranges={}, captions={}",
        output.rate,
        output.codec,
        output.profile,
        output.ranges.len(),
        captions.len()
    );
    let video = output.images.is_none();
    let phase = VideoPhase::default();
    #[cfg(target_os = "android")]
    if _safe {
        phase.compatibility.set(true);
        phase.retry_encoder.set(true);
    }
    super::catch_render(|| {
        if output.alpha {
            media.videos.retain(|clip| clip.foreground());
        }
        job.pause.wait(&job.cancel)?;
        media.resolve(false)?;
        let atlas = text::Atlas::default().prepare(captions)?;
        run(media, Arc::new(atlas), output, &job, &phase)
    })
    .map_err(|error| {
        #[cfg(target_os = "android")]
        if error.starts_with("ENCODER_REOPEN") {
            return error;
        }
        if !video || error == "EXPORT_CANCELLED" {
            return error;
        }
        phase.failure(error)
    })
}

#[cfg(desktop)]
type InputMedia = media::ProjectMedia;
#[cfg(desktop)]
type InputCaptions = Vec<text::Caption>;
#[cfg(desktop)]
type InputOutput = Output;
#[cfg(target_os = "android")]
type InputMedia = serde_json::Value;
#[cfg(target_os = "android")]
type InputCaptions = serde_json::Value;
#[cfg(target_os = "android")]
type InputOutput = serde_json::Value;

/// Distingue la préparation locale d'une rupture du canal pendant le rendu.
#[cfg(target_os = "android")]
pub(super) fn preparation_failure(error: String) -> String {
    VideoPhase::default().failure(error)
}

/// Redemande une seule liaison rapide avant envoi, indépendamment de la reprise du rendu.
#[cfg(target_os = "android")]
fn submit_video(
    job: &Job,
    retried_bind: &mut bool,
    mut send: impl FnMut() -> Result<Vec<u8>, String>,
) -> Result<(), String> {
    loop {
        let started = Instant::now();
        match send() {
            Err(e) if e.starts_with(service::BIND_FAILED) => {
                // L'ancien processus peut prendre une seconde à quitter avant même bindService.
                // Un refus explicite garantit que le projet n'a jamais été envoyé.
                if *retried_bind || (e != service::BIND_REFUSED && started.elapsed() >= Duration::from_secs(1)) {
                    if e == service::BIND_REFUSED && job.wait_for_resume()? {
                        continue;
                    }
                    let detail = e.replacen(service::BIND_FAILED, "Export engine unavailable", 1);
                    return Err(preparation_failure(detail));
                }
                *retried_bind = true;
                thread::sleep(Duration::from_millis(250));
                job.pause.wait(&job.cancel)?;
            }
            result => return result.map(|_| ()),
        }
    }
}

/// Conserve l'incident initial avant la reprise, même si la nouvelle liaison échoue ensuite.
#[cfg(target_os = "android")]
fn retry_render(
    job: &Job,
    error: String,
    mut encode: impl FnMut(bool) -> Result<String, String>,
) -> Result<String, String> {
    let reason = match error.as_str() {
        "EXPORT_PROCESS_EXIT" | "EXPORT_PROCESS_EXIT_NATIVE" | "EXPORT_PROCESS_EXIT_JAVA"
            | "EXPORT_PROCESS_EXIT_ANR" => "process_exit",
        service::LOW_MEMORY => "resource_limit",
        "ENCODER_REOPEN" | "ENCODER_REOPEN_CPU" => "encoder_reopen",
        service::CHANNEL_TIMEOUT => "timeout",
        service::CHANNEL_PIPE => "broken_pipe",
        service::CHANNEL_INTERRUPTED => "unknown",
        _ => return Err(error),
    };
    if *job.publishing.lock().map_err(err)? {
        return Err(error);
    }
    job.pause.wait(&job.cancel)?;
    job.report_incident(Some(reason), 0);
    let cpu = error == "ENCODER_REOPEN_CPU";
    let mut reply = encode(cpu);
    // Après un crash MediaCodec, le premier essai logiciel peut encore devoir changer de GPU.
    if !cpu && matches!(&reply, Err(e) if e == "ENCODER_REOPEN_CPU")
        && !*job.publishing.lock().map_err(err)? {
        job.pause.wait(&job.cancel)?;
        job.report_incident(Some("encoder_reopen"), 0);
        reply = encode(true);
    }
    if matches!(&reply, Err(e) if matches!(e.as_str(), service::CHANNEL_INTERRUPTED | service::CHANNEL_PIPE))
        && job.wait_for_resume()? {
        job.report_incident(Some("unknown"), 0);
        reply = encode(cpu);
    }
    reply.map_err(|error| {
        let phase = VideoPhase::default();
        match error.as_str() {
            "ENCODER_REOPEN" | "ENCODER_REOPEN_CPU" => {
                phase.stage.set(Some("encode"));
                phase.failure("Encoder failed to reopen".into())
            }
            service::CHANNEL_TIMEOUT | service::CHANNEL_PIPE | service::CHANNEL_INTERRUPTED
            | service::LOW_MEMORY | "EXPORT_PROCESS_EXIT_JAVA" | "EXPORT_PROCESS_EXIT_ANR" => {
                phase.stage.set(Some("render"));
                phase.failure(error)
            }
            _ => error,
        }
    })
}

/// Une seconde coupure ou un double refus en arrière-plan ne doit pas épuiser la reprise au retour.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_background_recovery() {
    for failure in [service::CHANNEL_INTERRUPTED, service::BIND_REFUSED] {
        let job = Job::default();
        job.can_resume.store(true, Ordering::Release);
        let mut retried = false;
        let mut attempts = 0;
        let mut send = || {
            submit_video(&job, &mut retried, || {
                attempts += 1;
                if attempts == 2 {
                    BACKGROUND.store(true, Ordering::Release);
                    thread::spawn(|| {
                        thread::sleep(Duration::from_millis(100));
                        BACKGROUND.store(false, Ordering::Release);
                    });
                }
                if attempts <= 2 {
                    return Err(failure.into());
                }
                assert!(!BACKGROUND.load(Ordering::Acquire));
                Ok(vec![])
            })?;
            Ok("video.mp4".into())
        };
        let result = send().or_else(|error| retry_render(&job, error, |_| send()));
        assert_eq!(result.unwrap(), "video.mp4");
        assert_eq!(attempts, 3);
    }
}

/// Une coupure et un refus de liaison dans les deux ordres ne coûtent qu'une reprise du rendu.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_bind_retry_budget() {
    for failures in [
        [service::BIND_FAILED, service::CHANNEL_INTERRUPTED],
        [service::CHANNEL_INTERRUPTED, service::BIND_FAILED],
    ] {
        let id = "bind-retry".to_owned();
        let job = Arc::new(Job { export_id: id.clone(), ..Job::default() });
        JOBS.lock().unwrap().insert(id.clone(), job.clone());
        let mut replies = failures.into_iter();
        let mut retried = false;
        let mut send = || {
            submit_video(&job, &mut retried, || {
                replies.next().map_or(Ok(vec![]), |error| Err(error.into()))
            })?;
            Ok("video.mp4".into())
        };
        let error = send().unwrap_err();
        assert_eq!(error, service::CHANNEL_INTERRUPTED);
        assert_eq!(job.retries.load(Ordering::Relaxed), 0);
        assert_eq!(retry_render(&job, error, |_| send()).unwrap(), "video.mp4");
        assert_eq!(job.retries.load(Ordering::Relaxed), 1);
        assert!(retried);
        JOBS.lock().unwrap().remove(&id);
    }
}

/// Une liaison lente ou déjà retentée ne doit pas ajouter une seconde attente Binder.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_bind_limit() {
    let job = Job::default();
    let mut attempts = 0;
    let mut retried = false;
    let error = submit_video(&job, &mut retried, || {
        attempts += 1;
        Err(service::BIND_FAILED.into())
    }).unwrap_err();
    assert_eq!(attempts, 2);
    assert_eq!(error, preparation_failure("Export engine unavailable".into()));
    assert_eq!(submit_video(&job, &mut retried, || Err(service::BIND_FAILED.into())).unwrap_err(), error);
    let mut slow = false;
    assert_eq!(submit_video(&job, &mut slow, || {
        thread::sleep(Duration::from_secs(1));
        Err(service::BIND_FAILED.into())
    }).unwrap_err(), error);
    assert!(!slow);
    let error = submit_video(&job, &mut retried, || Err(service::BIND_REFUSED.into())).unwrap_err();
    assert_eq!(error, preparation_failure("Export engine unavailable: connection failed".into()));
}

/// Après expiration de la session, l'attente de l'ancien Binder ne doit pas épuiser le secours.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_bind_refused_after_retirement() {
    let mut replies = [Err(service::BIND_REFUSED.into()), Ok(vec![])].into_iter();
    let mut retried = false;
    submit_video(&Job::default(), &mut retried, || {
        if replies.len() == 2 {
            thread::sleep(Duration::from_secs(1));
        }
        replies.next().unwrap()
    }).unwrap();
    assert!(retried && replies.next().is_none());
}

/// Une annulation reçue entre deux liaisons empêche toute nouvelle soumission.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_bind_cancel() {
    let job = Job::default();
    let mut attempts = 0;
    let error = submit_video(&job, &mut false, || {
        attempts += 1;
        job.request_cancel();
        Err(service::BIND_FAILED.into())
    }).unwrap_err();
    assert_eq!(error, "EXPORT_CANCELLED");
    assert_eq!(attempts, 1);
}

/// Les erreurs locales restent en préparation et une coupure après envoi reste une erreur moteur.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_bind_preserves_errors() {
    let job = Job::default();
    for error in [preparation_failure("ENOSPC".into()), "EXPORT_PROCESS_EXIT_NATIVE".into()] {
        let mut retried = false;
        assert_eq!(submit_video(&job, &mut retried, || Err(error.clone())).unwrap_err(), error);
        assert!(!retried);
    }
    let local = preparation_failure("No space left on device (os error 28)".into());
    assert_eq!(retry_render(&job, local.clone(), |_| unreachable!()).unwrap_err(), local);
    job.begin_publication().unwrap();
    assert_eq!(retry_render(&job, service::CHANNEL_INTERRUPTED.into(), |_| unreachable!()).unwrap_err(),
        service::CHANNEL_INTERRUPTED);
}

/// La dernière erreur décrit l'étape en échec, y compris après un repli sur le CPU.
#[cfg(all(test, target_os = "android"))]
#[test]
fn export_restart_failure_stage() {
    for (signal, stage, message) in [
        ("ENCODER_REOPEN", "encode", "Encoder failed to reopen"),
        ("ENCODER_REOPEN_CPU", "encode", "Encoder failed to reopen"),
        (service::CHANNEL_TIMEOUT, "render", service::CHANNEL_TIMEOUT),
        (service::CHANNEL_PIPE, "render", service::CHANNEL_PIPE),
        (service::CHANNEL_INTERRUPTED, "render", service::CHANNEL_INTERRUPTED),
        (service::LOW_MEMORY, "render", service::LOW_MEMORY),
    ] {
        let mut attempts = vec![];
        let error = retry_render(&Job::default(), service::CHANNEL_INTERRUPTED.into(), |cpu| {
            attempts.push(cpu);
            Err(signal.into())
        }).unwrap_err();
        let details: serde_json::Value = serde_json::from_str(error.strip_prefix("QC_EXPORT:").unwrap()).unwrap();
        assert_eq!(details["stage"], stage);
        assert_eq!(details["error"], message);
        assert_eq!(attempts, if signal == "ENCODER_REOPEN_CPU" { vec![false, true] } else { vec![false] });
    }
}

/// Isole la composition demandée du projet en cours de modification.
#[tauri::command]
pub async fn render_project(
    app: tauri::AppHandle,
    export_id: String,
    media: InputMedia,
    captions: InputCaptions,
    output: InputOutput,
) -> Result<String, String> {
    fonts::init(&app);
    let job = {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.contains_key(&export_id) {
            return Err("duplicate export".into());
        }
        let job = Arc::new(Job {
            #[cfg(target_os = "android")]
            export_id: export_id.clone(),
            #[cfg(target_os = "android")]
            can_resume: AtomicBool::new(output["images"].is_null()),
            pause: reservations::start(&export_id)?,
            ..Job::default()
        });
        jobs.insert(export_id.clone(), job.clone());
        job
    };
    let started = Instant::now();
    #[cfg(target_os = "android")]
    let video = output["images"].is_null();
    let result = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(desktop)]
        return compose(job, media, captions, output, false);
        #[cfg(target_os = "android")]
        {
            job.pause.wait(&job.cancel)?;
            let target = output["images"].is_null()
                .then(|| serde_json::from_value::<Output>(output.clone())).transpose()
                .map_err(|error| preparation_failure(err(error)))?;
            let codec = target.as_ref().filter(|out| !out.alpha).map_or("", |out| out.codec.as_str());
            let mut task = service::Task::Export(job.export_id.clone(), media, captions, output, false);
            let mut retried_bind = false;
            let mut encode = |safe, cpu| {
                let service::Task::Export(_, _, _, request, mode) = &mut task else { unreachable!() };
                *mode = safe;
                if cpu {
                    request["renderer"] = serde_json::json!("cpu");
                }
                // L'éditeur garde la propriété du fichier, même si le moteur disparaît en fin de copie.
                let Some(out) = &target else {
                    return String::from_utf8(service::call(&task)?).map_err(err);
                };
                let ext = if !out.alpha { "mp4" } else if out.path.ends_with(".mov") { "mov" } else { "webm" };
                let temp = tempfile::TempPath::from_path(PathBuf::from(platform::cache().map_err(preparation_failure)?)
                    .join(format!(".qc-{:016x}.{ext}", rand::random::<u64>())));
                request["path"] = serde_json::Value::String(temp.to_string_lossy().into_owned());
                request["diagnosticRetries"] = serde_json::json!(job.retries.load(Ordering::Relaxed));
                submit_video(&job, &mut retried_bind, || service::call(&task))?;
                job.begin_publication()?;
                let phase = VideoPhase::default();
                phase.stage.set(Some("publish"));
                super::catch_render(|| publication::publish(temp, out, &phase))
                    .map_err(|error| phase.failure(error))
            };
            let reply = encode(service::safe_export(codec, false).unwrap_or(false), false);
            let Err(error) = reply else { return reply };
            let native = error == "EXPORT_PROCESS_EXIT_NATIVE";
            let reply = retry_render(&job, error, |cpu| encode(true, cpu));
            if reply.is_ok() {
                super::Stability::Recovered.report();
                if native {
                    let _ = service::safe_export(codec, true);
                }
            }
            reply
        }
    }).await;
    reservations::finished(&export_id);
    let finished = JOBS.lock().unwrap().remove(&export_id);
    // Une annulation acceptée reste prioritaire si le dernier moteur disparaît en s’arrêtant.
    let result = if finished.is_some_and(|job| job.cancel.load(Ordering::Acquire)) {
        Err("EXPORT_CANCELLED".into())
    } else {
        result.map_err(err).and_then(|r| r)
    };
    #[cfg(target_os = "android")]
    if video {
        match &result {
            Ok(_) => super::Stability::Exported.report(),
            Err(e) if e != "EXPORT_CANCELLED" => super::Stability::ExportFailed.report(),
            _ => {}
        }
    }
    match &result {
        Ok(_) => log::info!("export complete in {:.2}s", started.elapsed().as_secs_f64()),
        Err(e) => log::error!(
            "export failed after {:.2}s: {e}",
            started.elapsed().as_secs_f64()
        ),
    }
    result
}

/// Contexte du thread d’export, conservé même si une trame déclenche une panique.
#[derive(Default)]
struct VideoPhase {
    stage: Cell<Option<&'static str>>,
    recovery: Cell<Option<PathBuf>>,
    software: Cell<bool>,
    compatibility: Cell<bool>,
    #[cfg(target_os = "android")]
    mediacodec: Cell<bool>,
    #[cfg(windows)]
    auto_encoder: Cell<Option<String>>,
    retry_encoder: Cell<bool>,
    #[cfg(all(test, windows))]
    lose_gpu: Cell<bool>,
    #[cfg(all(test, windows))]
    fail_encoder: Cell<bool>,
}

impl VideoPhase {
    /// Transmet aussi le fichier récupérable lorsque la publication échoue dans l'éditeur.
    fn failure(&self, error: String) -> String {
        let details = serde_json::json!({
            "stage": self.stage.get().unwrap_or("prepare"), "error": error, "recoveryPath": self.recovery.take()
        });
        format!("QC_EXPORT:{details}")
    }
}

/// Ne rejoue que les ruptures du flux vidéo susceptibles de disparaître en encodage logiciel.
#[cfg(any(test, target_os = "android"))]
fn retry_mediacodec(error: &str) -> bool {
    let message = error.to_ascii_lowercase();
    ![
        "no space left",
        "enospc",
        "os error 28",
        "permission denied",
        "out of memory",
        "read-only file system",
        "file too large",
        "export_cancelled",
    ]
    .iter()
    .any(|s| message.contains(s))
        && (message.contains("broken pipe")
            || message.contains("mediacodec")
            || message == "ffmpegkit fifo write timeout")
}

/// Une rupture de canal seule ne distingue pas un échec du pilote d'un problème de fichier.
#[cfg(windows)]
fn retry_windows_encoder(name: &str, error: &str) -> bool {
    let message = error.to_ascii_lowercase();
    if [
        "no space left", "disk full", "permission denied", "access is denied", "file too large",
        "read-only file system", "out of memory", "error writing", "error muxing", "to the muxer",
    ]
    .iter()
    .any(|reason| message.contains(reason))
    {
        return false;
    }
    let encoder = format!("[enc:{name} @");
    message.contains(&format!("[{name} @"))
        || message.lines().any(|line| line.contains(&encoder) && !line.contains("before eof"))
        || message.contains("error while opening encoder for output stream #0:0")
}

/// FFmpeg peut intercepter le signal d'arrêt avant que le processus disparaisse.
#[cfg(any(test, target_os = "android"))]
fn interrupted_encoder(error: &str) -> bool {
    let detail = error.strip_prefix("Broken pipe (os error 32): ").unwrap_or(error);
    detail == "FFmpegKit 255" || detail.starts_with("FFmpegKit 255 ")
}

/// Conserve les réservations et l'atlas pour une seule reprise par composant défaillant.
fn run(
    media: media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    mut out: Output,
    job: &Job,
    phase: &VideoPhase,
) -> Result<String, String> {
    let mut serial_after_cpu = false;
    loop {
        let result = super::catch_render(|| attempt(&media, atlas.clone(), &out, job, phase));
        #[cfg(target_os = "android")]
        {
            let stall_ms = platform::ENCODER_STALL_MS.take();
            if stall_ms > 0 {
                job.report_incident(None, stall_ms);
            }
        }
        let error = match result {
            Ok(path) => return Ok(path),
            Err(error) => error,
        };
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        // Une reprise Kvazaar impose un nouveau processus. Conserver le repli graphique déjà choisi.
        #[cfg(target_os = "android")]
        if error == "ENCODER_REOPEN" || phase.stage.get() == Some("encode") && interrupted_encoder(&error) {
            return Err(if out.renderer == gpu::Renderer::Cpu {
                "ENCODER_REOPEN_CPU"
            } else {
                "ENCODER_REOPEN"
            }.into());
        }
        match phase.stage.get() {
            #[cfg(windows)]
            Some("encode") if !phase.retry_encoder.get() && phase.auto_encoder.take()
                .is_some_and(|name| retry_windows_encoder(&name, &error)) => {
                log::warn!("Hardware encoding failed, restarting export with a software encoder");
                phase.retry_encoder.set(true);
            }
            #[cfg(target_os = "android")]
            Some("encode") if phase.mediacodec.get() && !phase.retry_encoder.get()
                && retry_mediacodec(&error) => {
                log::warn!("MediaCodec stopped during export, retrying with a software encoder");
                phase.retry_encoder.set(true);
                phase.mediacodec.set(false);
            }
            // Un adaptateur CPU énuméré peut encore refuser la création du périphérique.
            Some("render") if serial_after_cpu && out.renderer == gpu::Renderer::Cpu
                && (error.starts_with("Renderer Cpu:") || gpu::recoverable(&error)) => {
                out.renderer = gpu::Renderer::Auto;
                phase.compatibility.set(true);
            }
            Some("render") if out.renderer == gpu::Renderer::Auto && !phase.software.get()
                && !serial_after_cpu && (error == gpu::UNSUPPORTED_EFFECTS
                    || !phase.compatibility.get() && gpu::recoverable(&error)) => {
                let serial = cfg!(target_os = "android") && out.images.is_none()
                    && matches!(error.lines().next(), Some("GPU_DEVICE_LOST" | "GPU_SUBMISSION_TIMEOUT"));
                if gpu::cpu_available() {
                    log::warn!("Retrying export on CPU after graphics failure");
                    serial_after_cpu = serial;
                    out.renderer = gpu::Renderer::Cpu;
                } else if serial {
                    log::warn!("Retrying Android export with a fresh device and serial RGBA readback");
                    phase.compatibility.set(true);
                } else {
                    return Err(error);
                }
            }
            _ => return Err(error),
        }
        #[cfg(target_os = "android")]
        {
            let reason = if phase.stage.get() == Some("render") {
                "gpu"
            } else if error.eq_ignore_ascii_case("FFmpegKit FIFO write timeout") {
                "timeout"
            } else if error.to_ascii_lowercase().contains("broken pipe") {
                "broken_pipe"
            } else {
                "codec"
            };
            job.report_incident(Some(reason), 0);
        }
        // FFmpeg ne peut pas reprendre une vidéo partielle. Le premier temporaire est déjà fermé.
        job.retries.fetch_add(1, Ordering::Relaxed);
        job.done.store(0, Ordering::Release);
        phase.stage.set(None);
        job.pause.wait(&job.cancel)?;
    }
}

/// Produit les trames vidéo ou les images finales demandées par l'onglet Images.
fn attempt(
    media: &media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    out: &Output,
    job: &Job,
    phase: &VideoPhase,
) -> Result<String, String> {
    let fps = out.rate;
    let software = out.encoder.as_deref() == Some("software");
    let hardware = cfg!(windows) && out.encoder.as_deref() == Some("hardware");
    let invalid_software = software
        && ((!out.bitrate.is_some_and(|v| v > 0.) && out.crf.is_some_and(|v| v > 51))
            || !matches!(out.preset.as_deref(), None | Some("veryfast" | "fast" | "medium" | "slow")));
    if out.audio_kbps.is_some_and(|v| !matches!(v, 96 | 128 | 192 | 256 | 320))
        || (!out.alpha && (invalid_software
            || out.keyframes.is_some_and(|v| v > 60)
            || out.bitrate.is_some_and(|v| v != 0. && !(0.1..=200.).contains(&v))
            || !matches!(out.codec.as_str(), "h264" | "h265")
            || (!hardware && !matches!(out.encoder.as_deref(), None | Some("auto" | "software")))))
    {
        return Err("Invalid export encoding".into());
    }
    if !fps.valid()
        || out.ranges.is_empty()
        || out
            .ranges
            .iter()
            .any(|r| r.start < 0. || r.duration_us() == 0)
    {
        return Err("fps / range".into());
    }
    if let Some(times) = &out.images {
        if times.is_empty() {
            return Err("range".into());
        }
        phase.stage.set(Some("render"));
        return offscreen::images(media, atlas, times, &out.path, job, out.renderer, phase);
    }
    let total_us = out
        .ranges
        .iter()
        .map(|r| r.duration_us() as u128)
        .sum::<u128>();
    if total_us > (1 << 53) {
        return Err("range".into());
    }
    let total_us = total_us as u64;
    let total = time::seconds(total_us);
    let transition = 0.4f64.min(total / 2.);
    let extra = if out.promotion.is_some() && !out.alpha {
        3.5 - transition
    } else {
        0.
    };
    let lead = if out.promotion.as_deref() == Some("start") {
        extra
    } else {
        0.
    };
    let count = fps.first_at_or_after(total_us + time::from_seconds(extra));
    if count == 0 {
        return Err("range".into());
    }
    let [width, height] = out.dimensions.unwrap_or_else(|| atlas.output([1920, 1080]));
    let mut diagnostics = super::diagnostics::Capture::start(
        "export", [width, height], job.retries.load(Ordering::Relaxed) as u16,
    );
    let base = PathBuf::from(&out.path);
    #[cfg(target_os = "android")]
    platform::check_destination(out.folder.clone())?;
    publication::check_destination(&base, out.overwrite)?;
    let ext = base.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    #[cfg(desktop)]
    let temp = tempfile::TempPath::from_path(
        base.with_file_name(format!(".qc-{:016x}.{ext}", rand::random::<u64>())),
    );
    #[cfg(target_os = "android")]
    let mut temp = tempfile::TempPath::from_path(base.clone());
    #[cfg(target_os = "android")]
    let audio_path = PathBuf::from(platform::cache()?).join(temp.file_name().unwrap());
    #[cfg(desktop)]
    let audio_path = &temp;
    let sound = audio::mix(
        audio_path.with_extension("f32le"),
        media,
        &out.ranges,
        total_us,
        job,
    )?;
    let audio_progress = if sound.is_some() { 50 } else { 0 };
    phase.stage.set(Some("render"));
    if let Some(capture) = diagnostics.as_mut() {
        capture.timing(fps, job.done.load(Ordering::Relaxed));
        capture.stage("render");
    }
    let Offscreen {
        mut gpu,
        view,
        image,
        target,
        stride,
        descriptor,
        gpu_yuv,
        yuv_size,
    } = offscreen::create_with_renderer(
        atlas, [width, height], out.alpha, !phase.compatibility.get(), out.renderer,
    )?;
    gpu.diagnostics = diagnostics;
    phase.software.set(gpu.software);
    // Le GPU convertit la trame suivante pendant que FFmpegKit lit la précédente.
    let converter = gpu_yuv.then(|| {
        let device = &gpu.device;
        let pixels = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: yuv_size,
            usage: BufferUsages::STORAGE | BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: None,
            layout: None,
            module: &device.create_shader_module(wgpu::include_wgsl!("shaders/yuv.wgsl")),
            entry_point: None,
            compilation_options: Default::default(),
            cache: None,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&target),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: pixels.as_entire_binding(),
                },
            ],
        });
        (pixels, pipeline, group)
    });
    let depth = if !cfg!(target_os = "android") && count > 1 {
        2
    } else {
        1
    };
    let buffers: Vec<_> = (0..depth)
        .map(|_| gpu.device.create_buffer(&descriptor))
        .collect();
    let input_width = if gpu_yuv { width } else { stride / 4 };
    let mut pending = None;
    phase.stage.set(Some("encode"));
    let (mut encoder, mut input) = {
        let mut args = [
            "-v",
            "error",
            "-nostdin",
            "-n",
            "-f",
            "rawvideo",
            "-pix_fmt",
            if gpu_yuv { "yuv420p" } else { "rgba" },
            "-video_size",
            &format!("{input_width}x{height}"),
            "-framerate",
            &fps.to_string(),
            "-i",
            "pipe:0",
        ]
        .map(String::from)
        .to_vec();
        audio::append_args(
            &mut args,
            sound.as_ref(),
            out,
            total,
            lead,
            extra,
            transition,
        )?;
        let mut filters = Vec::<String>::new();
        // La trame RGBA inclut l'alignement wgpu. Rogner à droite sans recopier ses pixels en Rust.
        if input_width != width {
            filters.push(format!("crop={width}:{height}:0:0"));
        }
        if out.alpha {
            if ext == "mov" {
                args.extend(
                    [
                        "-c:v",
                        "prores_ks",
                        "-profile:v",
                        "4",
                        "-pix_fmt",
                        "yuva444p10le",
                    ]
                    .map(String::from),
                );
            } else if ext == "webm" {
                args.extend(
                    [
                        "-c:v",
                        "libvpx-vp9",
                        "-auto-alt-ref",
                        "0",
                        "-pix_fmt",
                        "yuva420p",
                        "-b:v",
                        "0",
                        "-crf",
                        "17",
                    ]
                    .map(String::from),
                );
            } else {
                return Err("alpha".into());
            }
            filters.push("unpremultiply=inplace=1".into());
        } else {
            let mut encoding = if software {
                let preset = match out.preset.as_deref() {
                    Some("fast") => "fast",
                    Some("medium") => "medium",
                    Some("slow") => "slow",
                    _ => "veryfast",
                };
                let name = if out.codec == "h265" { "libx265" } else { "libx264" };
                vec!["-c:v".into(), name.into(), "-preset".into(), preset.into()]
            } else { platform::encoder(
                &out.codec,
                &out.profile,
                width,
                height,
                fps,
                #[cfg(desktop)]
                hardware,
                #[cfg(target_os = "android")]
                out.bitrate.unwrap_or_default(),
                phase.retry_encoder.get(),
            )? };
            #[cfg(all(test, windows))]
            if phase.fail_encoder.replace(false) {
                // Forcer un périphérique absent après la sonde, sans perturber le GPU de rendu.
                let name = if out.codec == "h265" { "hevc_nvenc" } else { "h264_nvenc" };
                encoding = ["-c:v", name, "-gpu", "9999"].map(String::from).to_vec();
            }
            #[cfg(windows)]
            phase.auto_encoder.set(encoding.get(1).filter(|name| {
                !hardware && (name.ends_with("_nvenc") || name.ends_with("_qsv") || name.ends_with("_amf"))
            }).cloned());
            #[cfg(target_os = "android")]
            phase.mediacodec.set(encoding.iter().any(|arg| arg.ends_with("_mediacodec")));
            if let Some(rate) = out.bitrate.filter(|rate| *rate > 0.) {
                for option in ["-crf", "-b:v", "-maxrate", "-bufsize", "-cq", "-global_quality", "-rc", "-qp"] {
                    if let Some(i) = encoding.iter().position(|v| v == option) {
                        encoding.drain(i..i+2);
                    }
                }
                encoding.extend(["-b:v".into(), format!("{}k", (rate.clamp(0.1, 200.) * 1000.) as u32)]);
            } else if software {
                encoding.extend(["-crf".into(), out.crf.unwrap_or(16).min(51).to_string()]);
            }
            if let Some(seconds) = out.keyframes.filter(|v| *v > 0).or(software.then_some(2)) {
                if let Some(i) = encoding.iter().position(|v| v == "-g") {
                    encoding.drain(i..i+2);
                }
                encoding.extend(["-g".into(), (fps.rounded()*seconds.min(60)).to_string()]);
            }
            #[cfg(all(test, desktop))]
            if software && std::env::var_os("QC_RENDER_PROJECTS").is_some() {
                // Même parallélisme x264 que les références, indépendamment des cœurs du runner.
                let threads = (height.div_ceil(16) / 2).clamp(1, 30);
                encoding.extend(["-threads:v".into(), threads.to_string()]);
            }
            #[cfg(target_os = "android")]
            if encoding.iter().any(|arg| arg == "libkvazaar") {
                // FFmpeg exige des multiples de huit. Le recadrage HEVC restaure les dimensions demandées.
                let (w, h) = (width.next_multiple_of(8), height.next_multiple_of(8));
                if (w, h) != (width, height) {
                    filters.push(format!("pad={w}:{h}:0:0"));
                    if let Some(metadata) = encoding.iter_mut().find(|arg| arg.starts_with("hevc_metadata=")) {
                        metadata.push_str(&format!(":crop_right={}:crop_bottom={}", w - width, h - height));
                    }
                }
                encoding.extend(["-kvazaar-params".into(), "threads=2,owf=1".into()]);
            }
            args.extend(encoding);
            if !gpu_yuv {
                filters.push("scale=out_color_matrix=bt709:out_range=tv,format=yuv420p".into());
            }
            args.extend(
                [
                    "-colorspace",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                    "-color_trc",
                    "bt709",
                    "-movflags",
                    "+faststart",
                ]
                .map(String::from),
            );
        }
        #[cfg(target_os = "android")]
        if phase.compatibility.get() && !out.alpha {
            // Limiter les trames en vol lors de la reprise logicielle, sans changer la résolution.
            args.extend(["-filter_threads", "1", "-threads:v", "2"].map(String::from));
        }
        if !filters.is_empty() {
            args.extend(["-vf".into(), filters.join(",")]);
        }
        // Le flux brut contient déjà exactement les images de la plage et atrim borne le son.
        // Un second -t arrondirait à l'image la plus proche et pourrait supprimer la dernière.
        args.push(temp.to_str().ok_or("UTF-8")?.into());
        if let Some(capture) = gpu.diagnostics.as_mut() {
            capture.encoder(&args);
        }
        platform::Pipe::writer(
            args,
            #[cfg(target_os = "android")]
            job.cancel.clone(),
        )?
    };
    phase.stage.set(Some("render"));
    // L'écriture libère le tampon avant la copie GPU suivante.
    let mut write_frame = |gpu: &gpu::Gpu,
                           n: u64,
                           buffer: &wgpu::Buffer,
                           submission: wgpu::SubmissionIndex,
                           rx: mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>|
     -> Result<(), String> {
        let result = offscreen::wait(&gpu.device, submission, rx);
        gpu.check_device()?;
        result?;
        let bytes = buffer.slice(..).get_mapped_range();
        phase.stage.set(Some("encode"));
        if let Err(error) = input.write_all(&bytes) {
            #[cfg(any(windows, target_os = "android"))]
            if error.kind() == std::io::ErrorKind::BrokenPipe {
                // Le lecteur est déjà fermé. Récupérer la cause avant l'annulation par Drop.
                if let Err(detail) = encoder.finish() {
                    return Err(format!("{error}: {detail}"));
                }
            }
            return Err(err(error));
        }
        phase.stage.set(Some("render"));
        drop(bytes);
        buffer.unmap();
        job.progress((audio_progress + (n + 1) * (990 - audio_progress) / count) as u32);
        Ok(())
    };
    let mut layers = media::Layers::default();
    let mut segment = 0;
    let mut elapsed = 0_u64;
    for n in 0..count {
        job.pause.wait(&job.cancel)?;
        #[cfg(all(test, windows))]
        if n == 3 && !gpu.software && phase.lose_gpu.replace(false) {
            return Err("GPU_DEVICE_LOST".into());
        }
        let frame_us = fps.time_us(n);
        let t = time::seconds(frame_us) - lead;
        let card = if extra == 0. {
            0.
        } else if lead > 0. {
            1. - t / transition
        } else {
            1. + (t - total) / transition
        }
        .clamp(0., 1.) as f32;
        let time_ms = {
            let time = frame_us
                .saturating_sub(time::from_seconds(lead))
                .min(total_us - 1);
            while segment + 1 < out.ranges.len()
                && time >= elapsed + out.ranges[segment].duration_us()
            {
                elapsed += out.ranges[segment].duration_us();
                segment += 1;
                layers = media::Layers::default();
            }
            (time::from_ms(out.ranges[segment].start) + (time - elapsed)) as f64 / 1000.
        };
        super::FRAME_MS.set(Some(time_ms.round() as u64));
        // L'onde audio utilise aussi les calques, même sans vidéo ni effet d'écran.
        if card < 1. {
            layers.upload(&gpu, media, time::seconds(time::from_ms(time_ms)), n, fps)?;
        }
        if let Some(capture) = gpu.diagnostics.as_mut() {
            capture.timing(fps, job.done.load(Ordering::Relaxed));
        }
        let mut commands = gpu.draw(&target, &view, &layers, time_ms, card)?;
        if let Some((_, pipeline, group)) = &converter {
            let mut pass = commands.begin_compute_pass(&Default::default());
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.dispatch_workgroups(width.div_ceil(32), height.div_ceil(16), 1);
        }
        let buffer = &buffers[n as usize % depth];
        // Sur Android, lancer le dessin puis libérer l'unique tampon avant sa réutilisation.
        #[cfg(target_os = "android")]
        if let Some((frame, previous, submission, rx)) = pending.take() {
            gpu.queue.submit([commands.finish()]);
            write_frame(&gpu, frame, previous, submission, rx)?;
            commands = gpu.device.create_command_encoder(&Default::default());
        }
        if let Some((pixels, _, _)) = &converter {
            commands.copy_buffer_to_buffer(pixels, 0, buffer, 0, yuv_size);
        } else {
            offscreen::copy_rgba(&mut commands, &image, buffer, stride);
        }
        let (submission, rx) = offscreen::submit(&gpu, commands, buffer);
        // Sur desktop, la copie peut déjà être en vol dans l'autre tampon.
        #[cfg(desktop)]
        if let Some((frame, previous, submission, rx)) = pending.take() {
            write_frame(&gpu, frame, previous, submission, rx)?;
        }
        // Après une perte Vulkan, terminer la lecture avant de soumettre la trame suivante.
        if n + 1 == count || phase.compatibility.get() {
            write_frame(&gpu, n, buffer, submission, rx)?;
        } else {
            pending = Some((n, buffer, submission, rx));
        }
    }
    phase.stage.set(Some("encode"));
    if let Some(capture) = gpu.diagnostics.as_mut() {
        capture.timing(fps, job.done.load(Ordering::Relaxed));
        capture.stage("encode");
    }
    drop(input);
    encoder.finish()?;
    #[cfg(target_os = "android")]
    {
        temp.disable_cleanup(true);
        Ok(out.path.clone())
    }
    #[cfg(desktop)]
    {
        job.begin_publication()?;
        phase.stage.set(Some("publish"));
        if let Some(capture) = gpu.diagnostics.as_mut() {
            capture.stage("publish");
        }
        publication::publish(temp, out, phase)
    }
}

/// Les erreurs du conteneur et les échecs audio peuvent aussi fermer le canal vidéo.
#[cfg(all(test, windows))]
#[test]
fn windows_encoder_retry() {
    for name in ["h264_nvenc", "hevc_qsv", "h264_amf"] {
        let detail = format!("[{name} @ 0x1] Failed to create hardware device");
        assert!(retry_windows_encoder(name, &detail));
        assert!(retry_windows_encoder(name, &format!("os error 232: ffmpeg {detail}")));
        for cause in ["No space left on device", "Permission denied", "Error writing trailer"] {
            assert!(!retry_windows_encoder(name, &format!("{detail}\n{cause}")));
        }
    }
    assert!(retry_windows_encoder("hevc_nvenc", "[enc:hevc_nvenc @ 0x1] Error while opening encoder"));
    assert!(!retry_windows_encoder("hevc_nvenc", "[enc:hevc_nvenc @ 0x1] Could not open encoder before EOF"));
    assert!(!retry_windows_encoder("hevc_nvenc", "[aac @ 0x1] Error while opening encoder"));
    assert!(!retry_windows_encoder("h264_nvenc", "Broken pipe (os error 109)"));
    assert!(!retry_windows_encoder("hevc_qsv", "[vost#0:0/hevc_qsv @ 0x1] Error submitting a packet to the muxer"));
}

/// Une panne du muxage par manque de place peut aussi fermer le FIFO de l'encodeur.
#[cfg(test)]
#[test]
fn android_encoder_retry() {
    assert!(interrupted_encoder("Broken pipe (os error 32): FFmpegKit 255 [rawvideo] Invalid buffer size"));
    assert!(interrupted_encoder("FFmpegKit 255 "));
    assert!(!interrupted_encoder("FFmpegKit 1 file FFmpegKit 255 "));
    assert!(!interrupted_encoder("EXPORT_CANCELLED"));
    assert!(retry_mediacodec("FFmpegKit FIFO write timeout"));
    assert!(!retry_mediacodec("FFmpegKit · timeout"));
    assert!(retry_mediacodec("Broken pipe (os error 32)"));
    assert!(retry_mediacodec("FFmpegKit h264_mediacodec failure"));
    assert!(retry_mediacodec("FFmpegKit 1 hevc_mediacodec failure"));
    assert!(!retry_mediacodec("FFmpegKit 1 hevc_mediacodec: No space left on device"));
    assert!(!retry_mediacodec("FFmpegKit FIFO · timeout"));
    assert!(!retry_mediacodec("Broken pipe (os error 32): No space left on device"));
    assert!(!retry_mediacodec("Broken pipe (os error 32): File too large"));
    assert!(!retry_mediacodec("mediacodec: out of memory"));
    assert!(!retry_mediacodec("EXPORT_CANCELLED"));
}

/// Rejoue les projets de référence avec le même export hors écran que l'éditeur.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "scripts/render-regression.py prépare les médias et les projets"]
fn visual_regression() {
    use serde_json::{from_value, Value};

    let path = std::env::var_os("QC_RENDER_PROJECTS").unwrap();
    let projects: Vec<Value> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert!(!projects.is_empty());
    for mut project in projects {
        println!("Export {}", project["output"]["path"]);
        let mut media: media::ProjectMedia = from_value(project["media"].take()).unwrap();
        media.resolve(false).unwrap();
        let captions = from_value(project["captions"].take()).unwrap();
        let atlas = Arc::new(text::Atlas::default().prepare(captions).unwrap());
        if let Some(controls) = project["controls"].as_object() {
            offscreen::check_word_layers(&media, atlas.clone(), controls);
        }
        run(
            media,
            atlas,
            from_value(project["output"].take()).unwrap(),
            &Job::default(),
            &VideoPhase::default(),
        )
        .unwrap();
    }
}

/// Relit l'export encodé pour contrôler le fondu, le déplacement animé et la balance.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg, FFprobe et un périphérique wgpu"]
fn inspector_export() {
    use serde_json::{from_value, json};
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("source.mp4");
    let path = dir.path().join("export.mp4");
    let ffmpeg = |args: &[&str]| {
        let (mut pipe, mut stdout) =
            platform::Pipe::reader(args.iter().map(|s| s.to_string()).collect()).unwrap();
        let mut bytes = vec![];
        stdout.read_to_end(&mut bytes).unwrap();
        pipe.finish().unwrap();
        bytes
    };
    ffmpeg(&[
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=red:s=320x240:r=10:d=1",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:v",
        "mpeg4",
        "-c:a",
        "aac",
        source.to_str().unwrap(),
    ]);
    let scene = json!({
        "fps":10, "duration":1, "transition":"none", "transitionMs":0,
        "videos":[{"id":1, "path":source, "start":0, "end":1, "offset":0, "image":false, "repeat":false,
          "appearance":{"volume":100, "balance":0, "fadeIn":400, "fadeOut":0, "settings":{
            "x":[{"time":0,"value":0},{"time":800,"value":50}], "y":0, "zoomX":100, "zoomY":100,
            "anchorX":50, "anchorY":50, "rotation":0, "opacity":100, "fill":false, "zoom":1,
            "left":0, "right":0, "top":0, "bottom":0, "flipX":false, "flipY":false, "chroma":false,
            "color":[0,1,0], "tolerance":28, "softness":12, "spill":60
          }}}],
        "audios":[{"id":2, "path":source, "start":0, "end":1, "offset":0, "image":false, "repeat":false,
          "appearance":{"volume":100, "balance":-100, "fadeIn":0, "fadeOut":0}}]
    });
    let mut media: media::ProjectMedia = from_value(scene.clone()).unwrap();
    media.resolve(false).unwrap();
    // La bannière doit cumuler son opacité, le zoom entrant et le fondu sortant.
    let banner = dir.path().join("banner.png");
    image::RgbaImage::from_pixel(32, 32, image::Rgba([0u8, 255, 0, 255]))
        .save(&banner)
        .unwrap();
    let row = |id: &str, y: i32, opacity: f64, enter: usize, exit: usize| {
        json!({"id":id,"span":[0,1000],"styles":{"bitmap":banner,"box-width":20,"box-height":20,
            "vertical-position":y,"opacity":opacity,
            "animation-0":json!({"variant":enter,"duration":400,"easing":"linear"}).to_string(),
            "animation-1":json!({"variant":exit,"duration":400,"easing":"linear"}).to_string()}})
    };
    let captions = from_value(json!([{"fps":10, "start":0, "end":1000,
        "size":[320,240], "output":[320,240], "rows":[{"id":"global"},
        row("ayah",0,0.6,8,0),row("top",-70,0.4,0,8),row("bottom",70,1.0,0,0)]}]))
    .unwrap();
    let atlas = text::Atlas::default().prepare(captions).unwrap();
    let out = from_value(
        json!({"path":path, "fps":10, "ranges":[{"start":0,"end":1000}],
        "codec":"h264", "profile":"balanced", "alpha":false, "overwrite":false}),
    )
    .unwrap();
    let atlas = Arc::new(atlas);
    run(
        media,
        atlas.clone(),
        out,
        &Job::default(),
        &VideoPhase::default(),
    )
    .unwrap();

    let file = path.to_str().unwrap();
    let rgb = ffmpeg(&[
        "-v", "error", "-i", file, "-map", "0:v", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
    ]);
    let red = |frame: usize, x: usize| rgb[((frame * 240 + 120) * 320 + x) * 3];
    assert!(red(0, 100) < 10 && red(4, 100) > 190);
    assert!(red(8, 100) < 10 && red(8, 220) > 190);
    for (y, peak) in [(120, 153u8), (50, 102), (190, 255)] {
        let levels = [0usize, 2, 5, 8].map(|frame| rgb[((frame * 240 + y) * 320 + 160) * 3 + 1]);
        for (level, expected) in levels.into_iter().zip([0, peak / 2, peak, peak / 2]) {
            assert!(level.abs_diff(expected) < 12, "y={y}: {levels:?}");
        }
    }
    let pcm = ffmpeg(&[
        "-v", "error", "-i", file, "-map", "0:a", "-ac", "2", "-f", "f32le", "pipe:1",
    ]);
    let peak = |offset: usize| {
        pcm.chunks_exact(8)
            .map(|pair| f32::from_le_bytes(pair[offset..offset + 4].try_into().unwrap()).abs())
            .fold(0., f32::max)
    };
    assert!(peak(0) > 0.02 && peak(4) < 0.005);

    // Un échec pendant l'écriture ou à la fermeture doit produire un seul fichier complet.
    #[cfg(windows)]
    for (codec, end, tag) in [("h264", 1000, "libx264"), ("h265", 100, "libx265")] {
        let mut media: media::ProjectMedia = from_value(scene.clone()).unwrap();
        media.resolve(false).unwrap();
        let recovered = dir.path().join(format!("{codec}.mp4"));
        let out = from_value(json!({
            "path":recovered, "fps":10, "ranges":[{"start":0,"end":end}],
            "codec":codec, "profile":"balanced", "encoder":"auto", "alpha":false, "overwrite":false
        })).unwrap();
        let phase = VideoPhase::default();
        phase.fail_encoder.set(true);
        run(media, atlas.clone(), out, &Job::default(), &phase).unwrap();
        assert!(phase.retry_encoder.get());
        let file = recovered.to_str().unwrap();
        let info = platform::probe(["-v", "error", "-show_entries", "stream=codec_name,codec_tag_string:stream_tags=encoder", file]
            .map(String::from).to_vec()).unwrap();
        assert!(info.contains(tag) && info.contains("codec_name=aac"), "{info}");
        assert!(codec != "h265" || info.contains("hvc1"));
        let frames = ffmpeg(&[
            "-v", "error", "-i", file, "-map", "0:v", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
        ]);
        assert_eq!(frames.len(), end / 100 * 320 * 240 * 3);
        assert!(dir.path().read_dir().unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().starts_with(".qc-")));
    }

    // Le redimensionnement et la carte ne changent ni le cadrage ni la durée utile.
    let mut media: media::ProjectMedia = from_value(scene).unwrap();
    media.resolve(false).unwrap();
    let scaled = dir.path().join("scaled.mp4");
    let out = from_value(json!({
        "path":scaled, "fps":10, "ranges":[{"start":0,"end":1000}],
        "codec":"h264", "profile":"balanced", "alpha":false, "overwrite":false,
        "dimensions":[640,480], "encoder":"software", "preset":"fast",
        "audioKbps":128, "crf":15, "keyframes":1, "promotion":"start"
    })).unwrap();
    let phase = VideoPhase::default();
    #[cfg(windows)]
    phase.lose_gpu.set(gpu::cpu_available());
    run(media, atlas, out, &Job::default(), &phase).unwrap();
    #[cfg(windows)]
    assert_eq!(phase.software.get(), gpu::cpu_available());
    let scaled_rgb = ffmpeg(&[
        "-v", "error", "-i", scaled.to_str().unwrap(), "-map", "0:v",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
    ]);
    assert_eq!(scaled_rgb.len(), 41 * 640 * 480 * 3);
    let sample = |frame: usize, x: usize| scaled_rgb[((frame * 480 + 240) * 640 + x) * 3];
    assert!(sample(35, 200) > 190);
    assert!(sample(39, 200) < 10 && sample(39, 440) > 190);
    assert!(sample(33, 200) < sample(35, 200));

}

/// Convertit le mix en WAV mono par blocs, sans stocker le PCM stéréo sur disque.
pub(crate) fn segmentation_wav(
    plan: serde_json::Value,
    cancel: Arc<AtomicBool>,
    excerpt: Option<(f64, f64)>,
    path: &std::path::Path,
) -> Result<(), String> {
    let args = [
        "-n", "-v", "error", "-f", "f32le", "-ar", "48000", "-ac", "2", "-i", "pipe:0",
        "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", &path.to_string_lossy(),
    ];
    let (mut encoder, input) = platform::Pipe::writer(
        args.into_iter().map(String::from).collect(),
        #[cfg(target_os = "android")]
        cancel.clone(),
    )?;
    segmentation_mix(plan, cancel, excerpt, input)?;
    encoder.finish()
}

/// Réutilise les décodeurs, gains, fondus et transitions de l’export sans couper les silences.
fn segmentation_mix(
    plan: serde_json::Value,
    cancel: Arc<AtomicBool>,
    excerpt: Option<(f64, f64)>,
    output: impl Write,
) -> Result<(), String> {
    let mut media: media::ProjectMedia = serde_json::from_value(plan).map_err(err)?;
    media.resolve(false)?;
    let (start, end) = excerpt.unwrap_or_else(|| {
        (
            0.,
            media
                .audios
                .iter()
                .map(|c| c.end * 1000.)
                .fold(0., f64::max),
        )
    });
    audio::recitation(
        output,
        &media,
        Range { start, end },
        &Job {
            cancel,
            ..Job::default()
        },
    )
}

/// Une coupe de segmentation suit les mêmes gains, décalages et trous que le mix complet.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg"]
fn segmentation_mix_excerpt_preserves_clip_timing() {
    use serde_json::json;
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("source.wav");
    let (mut pipe, mut stdout) = platform::Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000:duration=2",
            "-ac",
            "2",
            "-f",
            "wav",
            "pipe:1",
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    let mut wav = Vec::new();
    stdout.read_to_end(&mut wav).unwrap();
    pipe.finish().unwrap();
    std::fs::write(&source, wav).unwrap();

    let plan = json!({
        "fps": 30, "duration": 3, "videos": [],
        "audios": [{
            "id": 1, "path": source, "start": 1, "end": 2.5, "offset": 0.1,
            "image": false, "repeat": false,
            "appearance": {"volume": 80, "balance": -15, "fadeIn": 300, "fadeOut": 500}
        }]
    });
    let mut full = Vec::new();
    let mut cut = Vec::new();
    segmentation_mix(plan.clone(), Arc::default(), None, &mut full).unwrap();
    let wav = dir.path().join("stream.wav");
    segmentation_wav(plan.clone(), Arc::default(), None, &wav).unwrap();
    let bytes = std::fs::read(wav).unwrap();
    assert_eq!(&bytes[..4], b"RIFF");
    assert_eq!(&bytes[22..24], &1u16.to_le_bytes());
    assert_eq!(&bytes[24..28], &16000u32.to_le_bytes());
    let cancelled = Arc::new(AtomicBool::new(true));
    assert!(segmentation_mix(plan.clone(), cancelled, None, Vec::new()).is_err());
    segmentation_mix(
        plan,
        Arc::new(AtomicBool::new(false)),
        Some((750.0, 2250.0)),
        &mut cut,
    )
    .unwrap();
    let bytes_per_ms = 48 * 8;
    let range = &full[750 * bytes_per_ms..2250 * bytes_per_ms];
    assert_eq!(cut.len(), range.len());
    assert!(cut[..250 * bytes_per_ms].iter().all(|byte| *byte == 0));
    assert!(cut[300 * bytes_per_ms..600 * bytes_per_ms]
        .iter()
        .any(|byte| *byte != 0));
    for (a, b) in cut.chunks_exact(4).zip(range.chunks_exact(4)) {
        let a = f32::from_le_bytes(a.try_into().unwrap());
        let b = f32::from_le_bytes(b.try_into().unwrap());
        assert!((a - b).abs() < 1e-6);
    }
}
