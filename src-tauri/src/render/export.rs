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
    cancel: Arc<AtomicBool>,
    done: AtomicU32,
    pause: Arc<reservations::ExportPause>,
    publishing: Mutex<bool>,
}
static JOBS: LazyLock<Mutex<HashMap<String, Arc<Job>>>> = LazyLock::new(Default::default);

impl Job {
    /// Transmet uniquement des codes et compteurs, après la fermeture du flux vidéo.
    #[cfg(target_os = "android")]
    fn report_incident(&self, attempt: u32, incident: &str, reason: Option<&str>, stall_ms: u32) {
        use tauri::Emitter;
        if let Some(app) = crate::android::media::ANDROID_APP_HANDLE.get() {
            let _ = app.emit("export-log-main", serde_json::json!({
                "exportId": self.export_id, "incident": incident, "attempt": attempt,
                "reason": reason, "stallMs": stall_ms,
                "progressPermille": self.done.load(Ordering::Acquire)
            }));
        }
    }

    /// Arbitre la dernière annulation avant la publication, sans verrou pendant la copie.
    fn begin_publication(&self) -> Result<(), String> {
        let mut publishing = self.publishing.lock().unwrap();
        if self.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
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
        let publishing = job.publishing.lock().unwrap();
        if *publishing {
            return None;
        }
        job.cancel.store(true, Ordering::Release);
        job.pause.set(false);
        return Some(true);
    }
    // Fermer la réservation sous le verrou du démarrage interdit tout lancement tardif.
    reservations::release_export_media(export_id).then_some(false)
}

/// Une annulation et une publication ne peuvent jamais être acceptées toutes les deux.
#[test]
fn cancellation_stops_at_publication() {
    let id = "publication-test".to_string();
    reservations::reserve_export_media(id.clone(), vec![], "publication-test.mp4".into()).unwrap();
    assert_eq!(cancel_export(id.clone()), Some(false));
    let job = Arc::new(Job::default());
    JOBS.lock().unwrap().insert(id.clone(), job.clone());
    assert_eq!(cancel_export(id.clone()), Some(true));
    assert_eq!(job.begin_publication().unwrap_err(), "EXPORT_CANCELLED");
    let job = Arc::new(Job::default());
    JOBS.lock().unwrap().insert(id.clone(), job.clone());
    job.begin_publication().unwrap();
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
        platform::available_formats(width, height, rate, bitrate)
    })
    .await
    .map_err(err)?
}

/// Isole la composition demandée du projet en cours de modification.
#[tauri::command]
pub async fn render_project(
    app: tauri::AppHandle,
    export_id: String,
    mut media: media::ProjectMedia,
    captions: Vec<text::Caption>,
    output: Output,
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
            pause: reservations::start(&export_id)?,
            ..Job::default()
        });
        jobs.insert(export_id.clone(), job.clone());
        job
    };
    let started = Instant::now();
    log::info!(
        "export: {} fps, codec={}, profile={}, ranges={}, captions={}",
        output.rate,
        output.codec,
        output.profile,
        output.ranges.len(),
        captions.len()
    );
    let result = tauri::async_runtime::spawn_blocking(move || {
        let video = output.images.is_none();
        let phase = VideoPhase::default();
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
            if !video || error == "EXPORT_CANCELLED" {
                return error;
            }
            let stage = phase.stage.get().unwrap_or("prepare");
            let details = serde_json::json!({
                "stage": stage, "error": error, "recoveryPath": phase.recovery.take()
            });
            format!("QC_EXPORT:{details}")
        })
    })
    .await;
    reservations::finished(&export_id);
    JOBS.lock().unwrap().remove(&export_id);
    let result = result.map_err(err).and_then(|r| r);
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
    #[cfg(target_os = "android")]
    retry_encoder: Cell<bool>,
    #[cfg(all(test, windows))]
    lose_gpu: Cell<bool>,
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

/// Conserve les réservations et l'atlas pour une seule reprise par composant défaillant.
fn run(
    media: media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    mut out: Output,
    job: &Job,
    phase: &VideoPhase,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    let mut number = 1;
    loop {
        let result = super::catch_render(|| attempt(&media, atlas.clone(), &out, job, phase));
        #[cfg(target_os = "android")]
        {
            let stall_ms = platform::ENCODER_STALL_MS.take();
            if stall_ms > 0 {
                job.report_incident(number, "encoder_stall", None, stall_ms);
            }
        }
        let error = match result {
            Ok(path) => return Ok(path),
            Err(error) => error,
        };
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        match phase.stage.get() {
            #[cfg(target_os = "android")]
            Some("encode") if phase.mediacodec.get() && !phase.retry_encoder.get()
                && retry_mediacodec(&error) => {
                log::warn!("MediaCodec stopped during export, retrying with a software encoder");
                phase.retry_encoder.set(true);
                phase.mediacodec.set(false);
            }
            Some("render") if out.renderer == gpu::Renderer::Auto && !phase.software.get()
                && !phase.compatibility.get() && gpu::recoverable(&error) => {
                if gpu::cpu_available() {
                    log::warn!("Retrying export on CPU after graphics failure");
                    out.renderer = gpu::Renderer::Cpu;
                } else if cfg!(target_os = "android") && out.images.is_none()
                    && error.lines().next() == Some("GPU_DEVICE_LOST") {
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
            job.report_incident(number, "export_retry", Some(reason), 0);
            number += 1;
        }
        // FFmpeg ne peut pas reprendre une vidéo partielle. Le premier temporaire est déjà fermé.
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
    #[cfg(desktop)]
    let base = PathBuf::from(&out.path);
    #[cfg(target_os = "android")]
    let base = PathBuf::from(platform::cache()?).join(if out.alpha {
        if out.path.ends_with(".mov") {
            "export.mov"
        } else {
            "export.webm"
        }
    } else {
        "export.mp4"
    });
    #[cfg(target_os = "android")]
    platform::check_destination(out.folder.clone())?;
    publication::check_destination(&base, out.overwrite)?;
    let ext = base.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    let temp = tempfile::TempPath::from_path(
        base.with_file_name(format!(".qc-{:016x}.{ext}", rand::random::<u64>())),
    );
    let sound = audio::mix(
        temp.with_extension("f32le"),
        media,
        &out.ranges,
        total_us,
        job,
    )?;
    let audio_progress = if sound.is_some() { 50 } else { 0 };
    phase.stage.set(Some("render"));
    let [width, height] = out.dimensions.unwrap_or_else(|| atlas.output([1920, 1080]));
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
                #[cfg(target_os = "android")]
                phase.retry_encoder.get(),
            )? };
            #[cfg(target_os = "android")]
            // Seul H.264 dispose aussi d'un encodeur logiciel dans le paquet Android.
            phase.mediacodec.set(encoding.iter().any(|arg| arg == "h264_mediacodec"));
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
        if !filters.is_empty() {
            args.extend(["-vf".into(), filters.join(",")]);
        }
        // Le flux brut contient déjà exactement les images de la plage et atrim borne le son.
        // Un second -t arrondirait à l'image la plus proche et pourrait supprimer la dernière.
        args.push(temp.to_str().ok_or("UTF-8")?.into());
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
            #[cfg(target_os = "android")]
            if error.kind() == std::io::ErrorKind::BrokenPipe {
                // Le lecteur du FIFO est déjà fermé. Récupérer la cause avant l'annulation par Drop.
                if let Err(detail) = encoder.finish() {
                    return Err(format!("{error}: {detail}"));
                }
            }
            return Err(err(error));
        }
        phase.stage.set(Some("render"));
        drop(bytes);
        buffer.unmap();
        job.done.store(
            (audio_progress + (n + 1) * (990 - audio_progress) / count) as u32,
            Ordering::Release,
        );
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
    drop(input);
    encoder.finish()?;
    job.begin_publication()?;
    phase.stage.set(Some("publish"));
    publication::publish(temp, out, phase)
}

/// Une panne du muxage par manque de place peut aussi fermer le FIFO de l'encodeur.
#[cfg(test)]
#[test]
fn android_encoder_retry() {
    assert!(retry_mediacodec("FFmpegKit FIFO write timeout"));
    assert!(!retry_mediacodec("FFmpegKit · timeout"));
    assert!(retry_mediacodec("Broken pipe (os error 32)"));
    assert!(retry_mediacodec("FFmpegKit h264_mediacodec failure"));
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
