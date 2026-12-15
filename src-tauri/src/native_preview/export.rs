use super::*;
use crate::commands::export_media;
use std::io::{BufWriter, Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use wgpu::{BufferUsages, TexelCopyBufferLayout, TextureFormat, TextureUsages};

struct Temp(PathBuf);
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
    cancel: AtomicBool,
    done: AtomicU32,
}
static JOBS: LazyLock<Mutex<HashMap<String, Arc<Job>>>> = LazyLock::new(Default::default);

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
    #[serde(flatten)]
    rate: FrameRate,
    ranges: Vec<Range>,
    codec: String,
    profile: String,
    promotion: Option<String>,
    alpha: bool,
    images: Option<Vec<f64>>,
    overwrite: bool,
}

/// Annule uniquement le traitement identifié dans le moniteur.
#[tauri::command]
pub fn cancel_export(export_id: String) -> bool {
    let jobs = JOBS.lock().unwrap();
    if let Some(job) = jobs.get(&export_id) {
        job.cancel.store(true, Ordering::Release);
        return true;
    }
    // Fermer la réservation sous le verrou du démarrage interdit tout lancement tardif.
    export_media::release_export_media(export_id);
    false
}

/// Renvoie l'avancement en millièmes sans transférer d'images à l'interface.
#[tauri::command]
pub fn render_progress(export_id: String) -> u32 {
    JOBS.lock()
        .unwrap()
        .get(&export_id)
        .map_or(0, |j| j.done.load(Ordering::Acquire))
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
    let job = Arc::new(Job::default());
    {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.contains_key(&export_id) {
            return Err("duplicate export".into());
        }
        export_media::start(&export_id)?;
        jobs.insert(export_id.clone(), job.clone());
    }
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
        media.resolve(false)?;
        let atlas = text::Atlas::default().prepare(captions)?;
        run(media, Arc::new(atlas), output, &job)
    })
    .await;
    export_media::finished(&export_id);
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

const SAMPLE_RATE: u64 = 48_000;
const CHANNELS: usize = 2;

struct AudioSpan<'a> {
    clip: &'a media::Clip,
    start: u64,
    end: u64,
    offset: f64,
}

struct AudioDecoder<'a> {
    span: AudioSpan<'a>,
    input: Box<dyn Read>,
    pipe: platform::Pipe,
}
impl<'a> AudioDecoder<'a> {
    /// Ouvre uniquement la portion utilisée d'un clip et produit exactement ses échantillons.
    fn open(span: AudioSpan<'a>) -> Result<Self, String> {
        let (pipe, input) = platform::Pipe::reader(
            [
                "-v",
                "error",
                "-nostdin",
                "-ss",
                &format!("{:.8}", span.offset),
                "-threads",
                "1",
                "-i",
                &span.clip.path,
                "-map",
                "0:a:0",
                "-vn",
                "-filter_threads",
                "1",
                "-af",
                &format!(
                    "aresample={SAMPLE_RATE},apad,atrim=end_sample={}",
                    span.end - span.start
                ),
                "-ac",
                "2",
                "-ar",
                "48000",
                "-f",
                "f32le",
                "pipe:1",
            ]
            .map(String::from)
            .to_vec(),
        )?;
        Ok(Self {
            span,
            input: Box::new(input),
            pipe,
        })
    }
}

/// Convertit la grille temporelle du montage en une grille PCM à 48 kHz.
fn audio_sample(us: u64) -> u64 {
    ((u128::from(us) * u128::from(SAMPLE_RATE) + 500_000) / 1_000_000) as u64
}

/// Projette les intersections clip/plage sur l'horloge de sortie, en conservant les trous.
fn audio_spans<'a>(media: &'a media::ProjectMedia, ranges: &[Range]) -> Vec<AudioSpan<'a>> {
    let mut spans = Vec::new();
    let mut elapsed = 0;
    for range in ranges {
        let from = time::from_ms(range.start);
        let to = time::from_ms(range.end);
        for clip in &media.audios {
            let at = time::from_seconds(clip.start).max(from);
            let stop = time::from_seconds(clip.end).min(to);
            if at >= stop || clip.silent() {
                continue;
            }
            let start = audio_sample(elapsed + (at - from));
            let end = audio_sample(elapsed + (stop - from));
            if end > start {
                spans.push(AudioSpan {
                    clip,
                    start,
                    end,
                    offset: clip.offset + (time::seconds(at) - clip.start).max(0.),
                });
            }
        }
        elapsed += range.duration_us();
    }
    spans.sort_by_key(|span| span.start);
    spans
}

/// Prépare un seul flux PCM à encoder. Les décodeurs sont ouverts et libérés au fil du montage.
fn mix_audio(
    path: PathBuf,
    media: &media::ProjectMedia,
    out: &Output,
    total_us: u64,
    job: &Job,
) -> Result<Option<Temp>, String> {
    let spans = audio_spans(media, &out.ranges);
    if spans.is_empty() {
        return Ok(None);
    }
    let file = std::fs::File::create_new(&path).map_err(err)?;
    let temp = Temp(path);
    let mut file = BufWriter::new(file);
    let mut pending = spans.into_iter().peekable();
    let mut active = Vec::new();
    const BLOCK: u64 = 4_096;
    let limit = if cfg!(target_os = "android") { 16 } else { 64 };
    let channels_per_block = BLOCK as usize * CHANNELS;
    let mut input = vec![0; channels_per_block * 4];
    let mut mix = vec![0f32; channels_per_block];
    let total = audio_sample(total_us);
    let mut start = 0;
    while start < total {
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        // Un bloc s'arrête aux changements d'ensemble actif, pour borner les décodeurs
        // au nombre réel de sources simultanées, même dans un projet à coupes rapprochées.
        while pending.peek().is_some_and(|span| span.start <= start) {
            if active.len() == limit {
                log::error!("Audio compositor: more than {limit} simultaneous sources");
                return Err("MULTITRACK_RESOURCE_LIMIT".into());
            }
            active.push(AudioDecoder::open(pending.next().unwrap())?);
        }
        let next_end = active
            .iter()
            .map(|decoder| decoder.span.end)
            .min()
            .unwrap_or(total);
        let next_start = pending.peek().map_or(total, |span| span.start);
        let end = (start + BLOCK).min(next_start).min(next_end).min(total);
        let count = (end - start) as usize * CHANNELS;
        mix[..count].fill(0.);
        for decoder in &mut active {
            let bytes = &mut input[..count * 4];
            if let Err(e) = decoder.input.read_exact(bytes) {
                decoder.pipe.finish()?;
                return Err(format!(
                    "Audio compositor: {} · {e}",
                    decoder.span.clip.path
                ));
            }
            let span = &decoder.span;
            let local =
                span.offset - span.clip.offset + (start - span.start) as f64 / SAMPLE_RATE as f64;
            for (i, (frame, raw)) in mix[..count]
                .chunks_exact_mut(2)
                .zip(bytes.chunks_exact(8))
                .enumerate()
            {
                let gains = span.clip.gains(local + i as f64 / SAMPLE_RATE as f64);
                for (channel, sample) in raw.chunks_exact(4).enumerate() {
                    frame[channel] +=
                        f32::from_le_bytes(sample.try_into().unwrap()) * gains[channel];
                }
            }
        }
        let bytes = &mut input[..count * 4];
        for (raw, sample) in bytes.chunks_exact_mut(4).zip(&mix[..count]) {
            raw.copy_from_slice(&sample.to_le_bytes());
        }
        file.write_all(bytes).map_err(err)?;
        let mut i = 0;
        while i < active.len() {
            if active[i].span.end == end {
                let mut decoder = active.remove(i);
                decoder.pipe.finish()?;
            } else {
                i += 1;
            }
        }
        start = end;
        job.done
            .store((start * 50 / total) as u32, Ordering::Release);
    }
    file.flush().map_err(err)?;
    Ok(Some(temp))
}

/// Lie le fichier PCM final à la vidéo et conserve les fondus de promotion.
fn audio(
    args: &mut Vec<String>,
    source: Option<&Temp>,
    out: &Output,
    total: f64,
    lead: f64,
    extra: f64,
    transition: f64,
) -> Result<(), String> {
    let Some(source) = source else {
        args.extend(["-map", "0:v:0", "-an"].map(String::from));
        return Ok(());
    };
    args.extend(
        [
            "-f",
            "f32le",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-i",
            source.0.to_str().ok_or("UTF-8")?,
        ]
        .map(String::from),
    );
    let mut mix = format!("[1:a:0]apad,atrim=duration={total:.8}");
    if extra > 0. {
        if lead > 0. {
            mix += &format!(
                ",afade=t=in:d={transition:.6},adelay={}S:all=1",
                (lead * 48000.).round() as u64
            );
        } else {
            mix += &format!(
                ",afade=t=out:st={:.6}:d={transition:.6},apad=pad_dur={extra:.6}",
                total - transition
            );
        }
    }
    mix.push_str("[sound]");
    let codec = if out.path.ends_with(".webm") {
        "libopus"
    } else {
        "aac"
    };
    args.extend(
        [
            "-filter_complex",
            &mix,
            "-map",
            "0:v:0",
            "-map",
            "[sound]",
            "-c:a",
            codec,
            "-b:a",
            "256k",
            "-ar",
            "48000",
        ]
        .map(String::from),
    );
    Ok(())
}

/// Produit les trames vidéo ou les images finales demandées par l'onglet Images.
fn run(
    media: media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    out: Output,
    job: &Job,
) -> Result<String, String> {
    let fps = out.rate;
    if !fps.valid()
        || out.ranges.is_empty()
        || out
            .ranges
            .iter()
            .any(|r| r.start < 0. || r.duration_us() == 0)
    {
        return Err("fps / range".into());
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
    let extra = if out.promotion.is_some() && !out.alpha && out.images.is_none() {
        3.5 - transition
    } else {
        0.
    };
    let lead = if out.promotion.as_deref() == Some("start") {
        extra
    } else {
        0.
    };
    let count = out.images.as_ref().map_or_else(
        || fps.first_at_or_after(total_us + time::from_seconds(extra)),
        |v| v.len() as u64,
    );
    if count == 0 {
        return Err("range".into());
    }
    #[cfg(any(windows, target_os = "macos"))]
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
    if out.images.is_none() && base.exists() && !out.overwrite {
        return Err(format!("EEXIST {}", out.path));
    }
    let ext = base.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    let temp = Temp(base.with_file_name(format!(".qc-{:016x}.{ext}", rand::random::<u64>())));
    let sound = if out.images.is_none() {
        mix_audio(temp.0.with_extension("f32le"), &media, &out, total_us, job)?
    } else {
        None
    };
    let audio_progress = if sound.is_some() { 50 } else { 0 };
    let [width, height] = atlas.output([1920, 1080]);
    let view = View {
        size: [width, height],
        rect: [0., 0., width as f32, height as f32],
        clip: [0., 0., width as f32, height as f32],
    };
    let mut gpu = gpu::Gpu::new(None, &view)?;
    let limit = gpu.device.limits().max_texture_dimension_2d;
    if width == 0 || height == 0 || width > limit || height > limit {
        log::error!("Video compositor: export {width}x{height}, GPU texture limit {limit}");
        return Err("MULTITRACK_RESOURCE_LIMIT".into());
    }
    gpu.captions(atlas);
    gpu.alpha = out.alpha;
    // Quatre octets par mot, soit huit pixels par groupe de quatre échantillons de chrominance.
    let yuv_size = u64::from(width) * u64::from(height) * 3 / 2;
    let gpu_yuv = cfg!(target_os = "android")
        && !out.alpha
        && out.images.is_none()
        && width % 8 == 0
        && height >= 8
        && height % 2 == 0
        && yuv_size <= u64::from(gpu.device.limits().max_storage_buffer_binding_size);
    let image = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        dimension: wgpu::TextureDimension::D2,
        format: TextureFormat::Rgba8Unorm,
        usage: TextureUsages::RENDER_ATTACHMENT
            | if gpu_yuv {
                TextureUsages::TEXTURE_BINDING
            } else {
                TextureUsages::COPY_SRC
            },
        mip_level_count: 1,
        sample_count: 1,
        view_formats: &[],
    });
    let target = image.create_view(&Default::default());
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
            module: &device.create_shader_module(wgpu::include_wgsl!("yuv.wgsl")),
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
    let stride = (width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
    let descriptor = wgpu::BufferDescriptor {
        label: None,
        size: if gpu_yuv {
            yuv_size
        } else {
            u64::from(stride) * u64::from(height)
        },
        usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
        mapped_at_creation: false,
    };
    let depth = if !cfg!(target_os = "android") && out.images.is_none() && count > 1 {
        2
    } else {
        1
    };
    let buffers: Vec<_> = (0..depth)
        .map(|_| gpu.device.create_buffer(&descriptor))
        .collect();
    let input_width = if gpu_yuv { width } else { stride / 4 };
    let mut pending = None;
    let mut pipe = if out.images.is_none() {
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
        audio(
            &mut args,
            sound.as_ref(),
            &out,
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
            args.extend(platform::encoder(
                &out.codec,
                &out.profile,
                width,
                height,
                fps,
            )?);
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
        args.push(temp.0.to_str().ok_or("UTF-8")?.into());
        Some(platform::Pipe::writer(args)?)
    } else {
        std::fs::create_dir_all(&base).map_err(err)?;
        None
    };
    let device = gpu.device.clone();
    // L'écriture libère le tampon avant la copie GPU suivante.
    let mut write_frame = |n: u64,
                           time_ms: f64,
                           buffer: &wgpu::Buffer,
                           submission: wgpu::SubmissionIndex,
                           rx: mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>|
     -> Result<(), String> {
        device
            .poll(wgpu::PollType::WaitForSubmissionIndex(submission))
            .map_err(err)?;
        rx.recv().map_err(err)?.map_err(err)?;
        let bytes = buffer.slice(..).get_mapped_range();
        if let Some((_, input)) = &mut pipe {
            input.write_all(&bytes).map_err(err)?;
        } else {
            // Seule la sortie PNG exige des lignes contiguës sans les octets d'alignement.
            let mut packed;
            let pixels: &[u8] = if stride == width * 4 {
                &bytes
            } else {
                let row = (width * 4) as usize;
                packed = Vec::with_capacity(row * height as usize);
                for line in bytes.chunks_exact(stride as usize) {
                    packed.extend_from_slice(&line[..row]);
                }
                &packed
            };
            let target = base.join(format!("{:04}_{:.0}ms.png", n + 1, time_ms));
            image::save_buffer(target, pixels, width, height, image::ColorType::Rgba8)
                .map_err(err)?;
        }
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
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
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
        let time_ms = if let Some(times) = &out.images {
            layers = media::Layers::default();
            times[n as usize]
        } else {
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
        if !out.alpha && card < 1. {
            layers.upload(&gpu, &media, time::seconds(time::from_ms(time_ms)), n, fps)?;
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
        if let Some((frame, time, previous, submission, rx)) = pending.take() {
            gpu.queue.submit([commands.finish()]);
            write_frame(frame, time, previous, submission, rx)?;
            commands = gpu.device.create_command_encoder(&Default::default());
        }
        if let Some((pixels, _, _)) = &converter {
            commands.copy_buffer_to_buffer(pixels, 0, buffer, 0, yuv_size);
        } else {
            commands.copy_texture_to_buffer(
                image.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer,
                    layout: TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(stride),
                        rows_per_image: None,
                    },
                },
                image.size(),
            );
        }
        let submission = gpu.queue.submit([commands.finish()]);
        let slice = buffer.slice(..);
        let (tx, rx) = mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        // Sur desktop, la copie peut déjà être en vol dans l'autre tampon.
        #[cfg(desktop)]
        if let Some((frame, time, previous, submission, rx)) = pending.take() {
            write_frame(frame, time, previous, submission, rx)?;
        }
        if n + 1 == count || out.images.is_some() {
            write_frame(n, time_ms, buffer, submission, rx)?;
        } else {
            pending = Some((n, time_ms, buffer, submission, rx));
        }
    }
    if let Some((mut encoder, input)) = pipe {
        drop(input);
        encoder.finish()?;
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        #[cfg(any(windows, target_os = "macos"))]
        if out.overwrite {
            std::fs::rename(&temp.0, &base).map_err(err)?;
            return Ok(out.path);
        }
        return platform::publish(&temp.0, &out.path);
    }
    Ok(out.path)
}

/// Vérifie les positions des pistes qui se chevauchent après concaténation de plages.
#[cfg(test)]
#[test]
fn audio_spans_keep_offsets_across_discontinuous_ranges() {
    let source = |path, track, start, end, offset| {
        serde_json::json!({
            "path": path, "track": track, "start": start, "end": end, "offset": offset,
            "image": false, "repeat": false, "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0}
        })
    };
    let media: media::ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 8., "videos": [],
        "audios": [source("voix", 0, 0., 8., 1.), source("ambiance", 1, 4., 7., 2.)],
        "transition": "none", "transitionMs": 0.
    }))
    .unwrap();
    let spans = audio_spans(
        &media,
        &[
            Range {
                start: 1000.,
                end: 2000.,
            },
            Range {
                start: 3000.,
                end: 6000.,
            },
        ],
    );
    assert_eq!(spans.len(), 3);
    assert_eq!(
        (spans[0].start, spans[0].end, spans[0].offset),
        (0, 48_000, 2.)
    );
    assert_eq!(
        (spans[1].start, spans[1].end, spans[1].offset),
        (48_000, 192_000, 4.)
    );
    assert_eq!(
        (spans[2].start, spans[2].end, spans[2].offset),
        (96_000, 192_000, 2.)
    );
}

/// Mixes the genuine audio before and after each trimmed source edge.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Requires local FFmpeg"]
fn audio_crossfade_exports_both_source_handles() {
    use serde_json::{from_value, json};
    let dir = tempfile::tempdir().unwrap();
    let source = |name, edge, before, after| {
        let path = dir.path().join(name);
        let sample = format!(r"if(lt(t\,{edge})\,{before}\,{after})");
        let (mut pipe, _) = platform::Pipe::reader(
            [
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                &format!("aevalsrc={sample}|{sample}:s=48000:d=3"),
                "-c:a",
                "pcm_f32le",
                path.to_str().unwrap(),
            ]
            .map(String::from)
            .to_vec(),
        )
        .unwrap();
        pipe.finish().unwrap();
        path
    };
    let clip = |path, start, end, offset, edit_start, edit_end, incoming| {
        json!({
            "path": path, "start": start, "end": end, "offset": offset, "image": false,
            "repeat": false, "editStart": edit_start, "editEnd": edit_end,
            "audioTransitions": [{"startMs": 1500, "endMs": 2500, "effect": "cross-fade-0db",
                "curve": [1. / 3., 2. / 3.], "incoming": incoming}],
            "appearance": {"volume": 100, "balance": 0, "fadeIn": 0, "fadeOut": 0}
        })
    };
    let media = from_value(json!({
        "fps": 24, "duration": 4, "videos": [], "transition": "none", "transitionMs": 0,
        "audios": [
            clip(source("out.wav", 2.25, 0.2, 0.6), 0., 2.5, 0.25, 0., 2., false),
            clip(source("in.wav", 1., 0.4, 0.8), 1.5, 4., 0.5, 2., 4., true)
        ]
    }))
    .unwrap();
    let out = from_value(json!({
        "path": "", "fps": 24, "ranges": [{"start": 1000, "end": 3000}],
        "codec": "h264", "profile": "balanced", "alpha": false, "overwrite": false
    }))
    .unwrap();
    let pcm = mix_audio(
        dir.path().join("mix.f32le"),
        &media,
        &out,
        2_000_000,
        &Job::default(),
    )
    .unwrap()
    .unwrap();
    let samples = std::fs::read(&pcm.0).unwrap();
    for (frame, expected) in [(0, 0.2), (36_000, 0.25), (60_000, 0.75), (84_000, 0.8)] {
        let at = frame * 8;
        let sample = f32::from_le_bytes(samples[at..at + 4].try_into().unwrap());
        assert!((sample - expected).abs() < 0.0001, "{frame}: {sample}");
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
    let mut media: media::ProjectMedia = from_value(json!({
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
    })).unwrap();
    media.resolve(false).unwrap();
    let captions = from_value(json!([{"fps":10, "start":0, "end":1000,
        "size":[320,240], "output":[320,240], "rows":[{"id":"global"}]}]))
    .unwrap();
    let atlas = text::Atlas::default().prepare(captions).unwrap();
    let out = from_value(
        json!({"path":path, "fps":10, "ranges":[{"start":0,"end":1000}],
        "codec":"h264", "profile":"balanced", "alpha":false, "overwrite":false}),
    )
    .unwrap();
    run(media, Arc::new(atlas), out, &Job::default()).unwrap();

    let file = path.to_str().unwrap();
    let rgb = ffmpeg(&[
        "-v", "error", "-i", file, "-map", "0:v", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
    ]);
    let red = |frame: usize, x: usize| rgb[((frame * 240 + 120) * 320 + x) * 3];
    assert!(red(0, 100) < 10 && red(4, 100) > 190);
    assert!(red(8, 100) < 10 && red(8, 220) > 190);
    let pcm = ffmpeg(&[
        "-v", "error", "-i", file, "-map", "0:a", "-ac", "2", "-f", "f32le", "pipe:1",
    ]);
    let peak = |offset: usize| {
        pcm.chunks_exact(8)
            .map(|pair| f32::from_le_bytes(pair[offset..offset + 4].try_into().unwrap()).abs())
            .fold(0., f32::max)
    };
    assert!(peak(0) > 0.02 && peak(4) < 0.005);
}
