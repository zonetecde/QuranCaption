mod audio;

use super::*;
use crate::exports::reservations;
#[cfg(all(test, desktop))]
use std::io::Read;
use std::io::Write;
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
    reservations::release_export_media(export_id);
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
        reservations::start(&export_id)?;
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
    #[cfg(target_os = "android")]
    let base = if out.images.is_some() {
        PathBuf::from(&out.path)
    } else {
        base
    };
    if base.exists() && (out.images.is_some() || !out.overwrite) {
        return Err(format!("EEXIST {}", out.path));
    }
    let ext = base.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    let temp = Temp(base.with_file_name(format!(".qc-{:016x}.{ext}", rand::random::<u64>())));
    let sound = if out.images.is_none() {
        audio::mix(temp.0.with_extension("f32le"), &media, &out, total_us, job)?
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
    // Les images ne deviennent visibles qu'une fois la série complète.
    let images = if out.images.is_some() {
        let parent = base.parent().ok_or("missing output folder")?;
        std::fs::create_dir_all(parent).map_err(err)?;
        Some(
            tempfile::Builder::new()
                .prefix(".qc-images-")
                .tempdir_in(parent)
                .map_err(err)?,
        )
    } else {
        None
    };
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
        audio::append_args(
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
            let target = images
                .as_ref()
                .ok_or("missing image folder")?
                .path()
                .join(format!("{:04}_{:.0}ms.png", n + 1, time_ms));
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
    if let Some(images) = images {
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        if base.exists() {
            return Err(format!("EEXIST {}", out.path));
        }
        std::fs::rename(images.path(), &base).map_err(err)?;
    }
    Ok(out.path)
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
