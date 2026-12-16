use super::{err, fonts, gpu, media, text, time, Job, View};
use std::{
    path::PathBuf,
    sync::{atomic::Ordering, mpsc, Arc},
};
use wgpu::{BufferUsages, TexelCopyBufferLayout, TextureFormat, TextureUsages};

pub(super) struct Offscreen {
    pub gpu: gpu::Gpu,
    pub view: View,
    pub image: wgpu::Texture,
    pub target: wgpu::TextureView,
    pub stride: u32,
    pub descriptor: wgpu::BufferDescriptor<'static>,
    pub gpu_yuv: bool,
    pub yuv_size: u64,
}

type Mapped = mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>;

/// Alloue la même cible hors écran pour les vidéos, les PNG et les vignettes.
pub(super) fn create(
    atlas: Arc<text::Atlas>,
    [width, height]: [u32; 2],
    alpha: bool,
    video: bool,
) -> Result<Offscreen, String> {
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
    gpu.alpha = alpha;
    // Quatre octets par mot, soit huit pixels par groupe de quatre échantillons de chrominance.
    let yuv_size = u64::from(width) * u64::from(height) * 3 / 2;
    let gpu_yuv = cfg!(target_os = "android")
        && !alpha
        && video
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

    Ok(Offscreen {
        gpu,
        view,
        image,
        target,
        stride,
        descriptor,
        gpu_yuv,
        yuv_size,
    })
}

/// Copie les lignes de la texture RGBA en respectant l'alignement wgpu.
pub(super) fn copy_rgba(
    commands: &mut wgpu::CommandEncoder,
    image: &wgpu::Texture,
    buffer: &wgpu::Buffer,
    stride: u32,
) {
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

/// Lance la lecture sans bloquer la préparation de la prochaine trame vidéo.
pub(super) fn submit(
    gpu: &gpu::Gpu,
    commands: wgpu::CommandEncoder,
    buffer: &wgpu::Buffer,
) -> (wgpu::SubmissionIndex, Mapped) {
    let submission = gpu.queue.submit([commands.finish()]);
    let slice = buffer.slice(..);
    let (tx, rx) = mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });

    (submission, rx)
}

/// Attend uniquement la soumission qui remplit ce tampon.
pub(super) fn wait(
    device: &wgpu::Device,
    submission: wgpu::SubmissionIndex,
    rx: Mapped,
) -> Result<(), String> {
    device
        .poll(wgpu::PollType::WaitForSubmissionIndex(submission))
        .map_err(err)?;
    rx.recv().map_err(err)?.map_err(err)?;

    Ok(())
}

impl Offscreen {
    /// Compose une image indépendante et expose ses pixels contigus le temps de l'encodage.
    fn still(
        &mut self,
        media: &media::ProjectMedia,
        buffer: &wgpu::Buffer,
        time_ms: f64,
        encode: impl FnOnce(&[u8], u32, u32) -> Result<(), String>,
    ) -> Result<(), String> {
        let Self {
            gpu,
            view,
            image,
            target,
            stride,
            ..
        } = self;
        let [width, height] = view.size;
        let stride = *stride;
        let mut layers = media::Layers::default();
        layers.upload(
            gpu,
            media,
            time::seconds(time::from_ms(time_ms)),
            0,
            media.rate,
        )?;
        let mut commands = gpu.draw(target, view, &layers, time_ms, 0.)?;
        copy_rgba(&mut commands, image, buffer, stride);
        let (submission, rx) = submit(gpu, commands, buffer);
        wait(&gpu.device, submission, rx)?;
        let bytes = buffer.slice(..).get_mapped_range();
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

        let result = encode(pixels, width, height);
        drop(bytes);
        buffer.unmap();
        result
    }
}

/// Publie le dossier PNG uniquement quand toutes les images ont été encodées.
pub(super) fn images(
    media: &media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    times: &[f64],
    path: &str,
    job: &Job,
) -> Result<String, String> {
    let base = PathBuf::from(path);
    if base.exists() {
        return Err(format!("EEXIST {path}"));
    }
    let parent = base.parent().ok_or("missing output folder")?;
    std::fs::create_dir_all(parent).map_err(err)?;
    let images = tempfile::Builder::new()
        .prefix(".qc-images-")
        .tempdir_in(parent)
        .map_err(err)?;
    let size = atlas.output([1920, 1080]);
    let mut scene = create(atlas, size, false, false)?;
    let buffer = scene.gpu.device.create_buffer(&scene.descriptor);
    for (n, &time_ms) in times.iter().enumerate() {
        if job.cancel.load(Ordering::Acquire) {
            return Err("EXPORT_CANCELLED".into());
        }
        let target = images
            .path()
            .join(format!("{:04}_{:.0}ms.png", n + 1, time_ms));
        scene.still(media, &buffer, time_ms, |pixels, width, height| {
            image::save_buffer(target, pixels, width, height, image::ColorType::Rgba8).map_err(err)
        })?;
        job.done
            .store(((n + 1) * 990 / times.len()) as u32, Ordering::Release);
    }
    if job.cancel.load(Ordering::Acquire) {
        return Err("EXPORT_CANCELLED".into());
    }
    if base.exists() {
        return Err(format!("EEXIST {path}"));
    }
    std::fs::rename(images.path(), &base).map_err(err)?;
    Ok(path.to_owned())
}

/// Encode directement la composition à sa résolution d'origine, y compris les dimensions impaires.
fn preset(
    mut media: media::ProjectMedia,
    caption: text::Caption,
    time_ms: f64,
) -> Result<Vec<u8>, String> {
    let size = caption.output;
    let atlas = text::Atlas::default().prepare(vec![caption])?;
    if time_ms < 0. || atlas.at(time_ms).is_none() {
        return Err("invalid preset time".into());
    }
    media.audios.clear();
    media.resolve(false)?;
    let mut scene = create(Arc::new(atlas), size, false, false)?;
    let buffer = scene.gpu.device.create_buffer(&scene.descriptor);
    let mut jpeg = Vec::new();
    scene.still(&media, &buffer, time_ms, |pixels, width, height| {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 92)
            .encode(pixels, width, height, image::ColorType::Rgba8)
            .map_err(err)
    })?;
    Ok(jpeg)
}

/// Retourne un JPEG binaire sans fenêtre, session de lecture, encodeur vidéo ni fichier de sortie.
#[tauri::command]
pub async fn render_preset_preview(
    app: tauri::AppHandle,
    media: media::ProjectMedia,
    caption: text::Caption,
    time_ms: f64,
) -> Result<tauri::ipc::Response, String> {
    fonts::init(&app);
    tauri::async_runtime::spawn_blocking(move || preset(media, caption, time_ms))
        .await
        .map_err(err)?
        .map(tauri::ipc::Response::new)
}

/// Refuse un instant hors du segment avant toute allocation GPU.
#[test]
fn rejects_stale_preset_segment() {
    use serde_json::{from_value, json};
    let media = from_value(json!({"duration":1,"videos":[],"audios":[]})).unwrap();
    let caption =
        from_value(json!({"start":0,"end":500,"size":[640,360],"output":[640,360],"rows":[]}))
            .unwrap();
    assert_eq!(
        preset(media, caption, 500.).unwrap_err(),
        "invalid preset time"
    );
}

/// Compare les pixels d'une vignette au PNG de la même composition en plein fondu.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg, FFprobe et un périphérique wgpu"]
fn preset_matches_png() {
    use serde_json::{from_value, json};
    let dir = tempfile::tempdir().unwrap();
    let clip = |id, color| {
        let path = dir.path().join(format!("{id}.png"));
        image::RgbaImage::from_pixel(120, 200, image::Rgba(color))
            .save(&path)
            .unwrap();
        json!({"id":id,"path":path,"start":0,"end":1,"offset":0,"repeat":false,"image":true,
            "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0,"settings":{
                "x":0,"y":0,"zoomX":100,"zoomY":100,"anchorX":50,"anchorY":50,"rotation":0,
                "opacity":100,"fill":true,"zoom":1,"left":0,"right":0,"top":0,"bottom":0,
                "flipX":false,"flipY":false,"chroma":false,"color":[0,1,0],"tolerance":28,"softness":12,"spill":60}}})
    };
    let sources = json!({"duration":1,"audios":[],"videos":[clip(1,[255,0,0,255]),clip(2,[0,0,255,255])],
        "transitions":[{"outgoingId":1,"incomingId":2,"startMs":200,"endMs":800,"effect":"cross-dissolve","curve":[1./3.,2./3.]}]});
    let mut scene =
        json!({"start":0,"end":1000,"size":[180,300],"output":[180,300],"rows":[{"id":"global"}]});
    let mut media: media::ProjectMedia = from_value(sources.clone()).unwrap();
    media.resolve(false).unwrap();
    let atlas = text::Atlas::default()
        .prepare(vec![from_value(scene.clone()).unwrap()])
        .unwrap();
    let folder = dir.path().join("reference");
    images(
        &media,
        Arc::new(atlas),
        &[100., 500.],
        folder.to_str().unwrap(),
        &Job::default(),
    )
    .unwrap();
    let png = image::open(folder.join("0002_500ms.png"))
        .unwrap()
        .to_rgb8();
    let jpeg = preset(
        from_value(sources.clone()).unwrap(),
        from_value(scene.clone()).unwrap(),
        500.,
    )
    .unwrap();
    let actual = image::load_from_memory(&jpeg).unwrap().to_rgb8();
    assert_eq!(actual.dimensions(), (180, 300));
    let center = actual.get_pixel(90, 150);
    assert!(center[0] > 75 && center[2] > 75, "{center:?}");
    assert!(png
        .iter()
        .zip(actual.iter())
        .all(|(a, b)| a.abs_diff(*b) < 5));
    // Un logo centré reste à sa taille d'origine et échappe à la teinte du fond.
    let mut logo = clip(3, [0, 255, 0, 255]);
    let settings = &mut logo["appearance"]["settings"];
    settings["fill"] = json!(false);
    settings["naturalSize"] = json!(true);
    settings["overlayZ"] = json!(2);
    let mut tinted = scene.clone();
    tinted["rows"][0]["styles"] =
        json!({"overlay-enable":1, "overlay-opacity":1, "overlay-color":"#ff0000"});
    let logo_frame = preset(
        from_value(json!({"duration":1,"audios":[],"videos":[logo]})).unwrap(),
        from_value(tinted).unwrap(),
        500.,
    )
    .unwrap();
    let logo_frame = image::load_from_memory(&logo_frame).unwrap().to_rgb8();
    assert!(logo_frame.get_pixel(90, 150)[1] > 245);
    assert!(logo_frame.get_pixel(8, 150)[0] > 245);
    scene["output"] = json!([181, 301]);
    let odd = preset(
        from_value(sources).unwrap(),
        from_value(scene).unwrap(),
        500.,
    )
    .unwrap();
    assert_eq!(
        image::load_from_memory(&odd)
            .unwrap()
            .to_rgb8()
            .dimensions(),
        (181, 301)
    );
}
