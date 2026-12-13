use super::*;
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

/// Annule uniquement le traitement identifié dans le moniteur V3.
#[tauri::command]
pub fn cancel_export(export_id: String) -> bool {
    if let Some(job) = JOBS.lock().unwrap().get(&export_id) {
        job.cancel.store(true, Ordering::Release);
        return true;
    }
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
    settings: Settings,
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
        run(media, settings, Arc::new(atlas), output, &job)
    })
    .await;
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

/// Découpe chaque piste aux bornes d'export puis la place sur l'horloge de sortie.
/// Les silences et les superpositions ne nécessitent aucun fichier intermédiaire.
fn audio(
    args: &mut Vec<String>,
    media: &media::ProjectMedia,
    out: &Output,
    total: f64,
    lead: f64,
    extra: f64,
    transition: f64,
) {
    let mut parts = Vec::new();
    let mut elapsed = 0_u64;
    let mut labels = String::new();
    for r in &out.ranges {
        let start = time::seconds(time::from_ms(r.start));
        let end = time::seconds(time::from_ms(r.end));
        for c in &media.audios {
            let a = start.max(c.start);
            let b = end.min(c.end);
            if b <= a {
                continue;
            }
            args.extend([
                "-ss".into(),
                format!("{:.8}", a - c.start + c.offset),
                "-t".into(),
                format!("{:.8}", b - a),
                "-i".into(),
                c.path.clone(),
            ]);
            let idx = parts.len() + 1;
            let offset_us = elapsed + time::from_seconds(a - start);
            let delay = (offset_us * 48 + 500) / 1000;
            parts.push(format!("[{idx}:a:0]aresample=48000,asetpts=PTS-STARTPTS,atrim=duration={:.8},volume={},adelay={delay}S:all=1[a{idx}]",b-a,c.volume));
            labels.push_str(&format!("[a{idx}]"));
        }
        elapsed += r.duration_us();
    }
    if parts.is_empty() {
        args.extend(["-map", "0:v:0", "-an"].map(String::from));
        return;
    }
    let mut mix = format!(
        "{labels}amix=inputs={}:normalize=0:dropout_transition=0,apad,atrim=duration={total:.8}",
        parts.len()
    );
    let fade = &media.fade;
    let d = (fade.fade_duration_ms / 1000.).min(total);
    if d > 0. && fade.audio_fade_in_enabled {
        mix += &format!(",afade=t=in:d={d:.6}");
    }
    if d > 0. && fade.audio_fade_out_enabled {
        mix += &format!(",afade=t=out:st={:.6}:d={d:.6}", total - d);
    }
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
    parts.push(mix + "[sound]");
    let codec = if out.path.ends_with(".webm") {
        "libopus"
    } else {
        "aac"
    };
    args.extend(
        [
            "-filter_complex",
            &parts.join(";"),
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
}

/// Produit les trames vidéo ou les images finales demandées par l'onglet Images.
fn run(
    media: media::ProjectMedia,
    settings: Settings,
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
    let [width, height] = atlas.output([1920, 1080]);
    let view = View {
        size: [width, height],
        rect: [0., 0., width as f32, height as f32],
        clip: [0., 0., width as f32, height as f32],
    };
    let mut gpu = gpu::Gpu::new(None, &view)?;
    gpu.single_background =
        cfg!(target_os = "android") && media.front.is_none() && out.images.is_none();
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
        audio(&mut args, &media, &out, total, lead, extra, transition);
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
        job.done
            .store(((n + 1) * 990 / count) as u32, Ordering::Release);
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
            layers.upload(
                &mut gpu,
                &media,
                time::seconds(time::from_ms(time_ms)),
                n,
                fps,
            )?;
        }
        let fade = if out.images.is_some() {
            1.
        } else {
            media.fade.level(t, total, false)
        };
        let mut commands = gpu.draw(&target, &view, &settings, layers.mix, time_ms, card, fade)?;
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
