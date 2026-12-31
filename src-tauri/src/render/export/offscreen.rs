use super::{err, fonts, gpu, media, text, time, Job, View};
#[cfg(target_os = "android")]
use super::service;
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

/// Les vignettes suivent la compatibilité du lecteur. Les exports choisissent leur propre moteur.
pub(super) fn create(
    atlas: Arc<text::Atlas>,
    size: [u32; 2],
    alpha: bool,
    video: bool,
) -> Result<Offscreen, String> {
    let renderer = gpu::Renderer::Auto;
    #[cfg(target_os = "android")]
    let renderer = if gpu::Gpu::compatible_preview(renderer) {
        gpu::Renderer::Gles
    } else {
        renderer
    };
    create_with_renderer(atlas, size, alpha, video, renderer)
}

/// Respecte le moteur figé à la mise en file, sans réduire la résolution de sortie.
pub(super) fn create_with_renderer(
    atlas: Arc<text::Atlas>,
    [width, height]: [u32; 2],
    alpha: bool,
    video: bool,
    renderer: gpu::Renderer,
) -> Result<Offscreen, String> {
    let view = View {
        size: [width, height],
        rect: [0., 0., width as f32, height as f32],
        clip: [0., 0., width as f32, height as f32],
    };
    let mut gpu = gpu::Gpu::with_renderer(None, &view, renderer)?;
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
        && gpu.device.limits().max_storage_buffers_per_shader_stage > 0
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
pub(in crate::render) fn copy_rgba(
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
pub(in crate::render) fn submit(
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
pub(in crate::render) fn wait(
    device: &wgpu::Device,
    submission: wgpu::SubmissionIndex,
    rx: Mapped,
) -> Result<(), String> {
    let result = device.poll(wgpu::PollType::WaitForSubmissionIndex(submission));
    #[cfg(target_os = "android")]
    if let Err(wgpu::PollError::Timeout) = result {
        return Err("GPU_SUBMISSION_TIMEOUT".into());
    }
    result.map_err(err)?;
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
        super::super::FRAME_MS.set(Some(time_ms.round() as u64));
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
        let result = wait(&gpu.device, submission, rx);
        gpu.check_device()?;
        result?;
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
    renderer: gpu::Renderer,
    phase: &super::VideoPhase,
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
    let mut scene = create_with_renderer(atlas, size, false, false, renderer)?;
    phase.software.set(scene.gpu.software);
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
        job.progress(((n + 1) * 990 / times.len()) as u32);
    }
    phase.stage.set(Some("publish"));
    job.begin_publication()?;
    if base.exists() {
        return Err(format!("EEXIST {path}"));
    }
    std::fs::rename(images.path(), &base).map_err(err)?;
    Ok(path.to_owned())
}

/// Encode directement la composition à sa résolution d'origine, y compris les dimensions impaires.
pub(in crate::render) fn preset(
    mut media: media::ProjectMedia,
    caption: text::Caption,
    times: &[f64],
) -> Result<Vec<u8>, String> {
    let size = caption.output;
    let atlas = text::Atlas::default().prepare(vec![caption])?;
    if times.is_empty()
        || times
            .iter()
            .any(|&t| !t.is_finite() || t < 0. || atlas.at(t).is_none())
    {
        return Err("invalid preset time".into());
    }
    if times.len() > 1 && (times.len() > 48 || size[0] > 512 || size[1] > 512) {
        return Err("MULTITRACK_RESOURCE_LIMIT".into());
    }
    media.audios.clear();
    media.resolve(false)?;
    let mut scene = create(Arc::new(atlas), size, false, false)?;
    #[cfg(target_os = "android")]
    {
        // Les vignettes publiées gardent les effets, sauf si le pilote plante à la compilation.
        scene.gpu.basic_preview = super::super::limited_driver();
    }
    let buffer = scene.gpu.device.create_buffer(&scene.descriptor);
    let mut jpeg = Vec::new();
    // Empile les images d'une animation en une bande JPEG avec une seule scène GPU.
    let mut strip = Vec::new();
    for &time_ms in times {
        scene.still(&media, &buffer, time_ms, |pixels, width, height| {
            if times.len() == 1 {
                return image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 92)
                    .encode(pixels, width, height, image::ColorType::Rgba8)
                    .map_err(err);
            }
            strip.extend_from_slice(pixels);
            Ok(())
        })?;
    }
    if times.len() > 1 {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 87)
            .encode(
                &strip,
                size[0],
                size[1] * times.len() as u32,
                image::ColorType::Rgba8,
            )
            .map_err(err)?;
    }
    Ok(jpeg)
}

#[cfg(desktop)]
type InputCaption = text::Caption;
#[cfg(target_os = "android")]
type InputCaption = serde_json::Value;

/// Retourne un JPEG binaire sans fenêtre, session de lecture, encodeur vidéo ni fichier de sortie.
#[tauri::command]
pub async fn render_preset_preview(
    app: tauri::AppHandle,
    media: super::InputMedia,
    caption: InputCaption,
    time_ms: f64,
    frame_times: Option<Vec<f64>>,
) -> Result<tauri::ipc::Response, String> {
    fonts::init(&app);
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "android")]
        return service::call(&service::Task::Preset(media, caption, frame_times.unwrap_or_else(|| vec![time_ms])));
        #[cfg(desktop)]
        preset(media, caption, frame_times.as_deref().unwrap_or(&[time_ms]))
    })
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
        preset(media, caption, &[500.]).unwrap_err(),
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
        gpu::Renderer::Auto,
        &super::VideoPhase::default(),
    )
    .unwrap();
    let png = image::open(folder.join("0002_500ms.png"))
        .unwrap()
        .to_rgb8();
    let jpeg = preset(
        from_value(sources.clone()).unwrap(),
        from_value(scene.clone()).unwrap(),
        &[500.],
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
    let strip = preset(
        from_value(sources.clone()).unwrap(),
        from_value(scene.clone()).unwrap(),
        &[100., 500.],
    )
    .unwrap();
    let strip = image::load_from_memory(&strip).unwrap().to_rgb8();
    assert_eq!(strip.dimensions(), (180, 600));
    assert_ne!(strip.get_pixel(90, 150), strip.get_pixel(90, 450));
    let mut logo = clip(3, [0, 255, 0, 255]);
    let settings = &mut logo["appearance"]["settings"];
    settings["fill"] = json!(false);
    settings["naturalSize"] = json!(true);
    settings["z"] = json!(2);
    let mut tinted = scene.clone();
    tinted["rows"][0]["styles"] =
        json!({"overlay-enable":1, "overlay-opacity":1, "overlay-color":"#ff0000"});
    let logo_frame = preset(
        from_value(json!({"duration":1,"audios":[],"videos":[logo]})).unwrap(),
        from_value(tinted).unwrap(),
        &[500.],
    )
    .unwrap();
    let logo_frame = image::load_from_memory(&logo_frame).unwrap().to_rgb8();
    assert!(logo_frame.get_pixel(90, 150)[1] > 245);
    assert!(logo_frame.get_pixel(8, 150)[0] > 245);
    // La transition masque la bannière du dessous. Le filtre atténue les deux plans,
    // puis le logo passe devant sans subir la teinte.
    let mut stack = sources.clone();
    for video in stack["videos"].as_array_mut().unwrap() {
        video["appearance"]["settings"]["z"] = json!(-2);
    }
    let mut logo = clip(4, [0u8, 255, 0, 255]);
    logo["track"] = json!(1);
    logo["appearance"]["settings"]["zoomX"] = json!(20);
    logo["appearance"]["settings"]["zoomY"] = json!(20);
    logo["appearance"]["settings"]["z"] = json!(3);
    let banner = logo["path"].clone();
    stack["videos"].as_array_mut().unwrap().push(logo);
    let mut mixed = scene.clone();
    mixed["rows"] = json!([
        {"id":"global","styles":{"overlay-enable":1,"overlay-opacity":0.5,"overlay-color":"#000000","overlay-blur":2}},
        {"id":"ayah-container","z":-3,"styles":{"bitmap":banner,"stretch":true}},
        {"id":"video-frame","z":1,"styles":{"video-frame-enable":1,"video-frame-color":"#ffffff"}}
    ]);
    let render = |scene: serde_json::Value| {
        let bytes = preset(
            from_value(stack.clone()).unwrap(),
            from_value(scene).unwrap(),
            &[500.],
        )
        .unwrap();
        image::load_from_memory(&bytes).unwrap().to_rgb8()
    };
    let frame = render(mixed.clone());
    let p = frame.get_pixel(45, 150);
    assert!(
        p[0].abs_diff(64) < 12 && p[1] < 10 && p[2].abs_diff(64) < 12,
        "{p:?}"
    );
    assert!(frame.get_pixel(90, 150)[1] > 245);
    assert!(frame.get_pixel(4, 150).0.iter().all(|v| *v > 235));
    mixed["rows"][1]["z"] = json!(-1);
    let frame = render(mixed.clone());
    assert!(frame.get_pixel(45, 150)[1].abs_diff(128) < 10);
    mixed["rows"][1]["z"] = json!(2);
    assert!(render(mixed).get_pixel(4, 150)[1] > 245);
    scene["output"] = json!([181, 301]);
    let odd = preset(
        from_value(sources).unwrap(),
        from_value(scene).unwrap(),
        &[500.],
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

/// Valide chaque effet isolément aux mêmes instants, sur une seule surface par composition.
#[cfg(all(test, desktop))]
pub(super) fn check_word_layers(
    media: &media::ProjectMedia,
    atlas: Arc<text::Atlas>,
    controls: &serde_json::Map<String, serde_json::Value>,
) {
    let size = atlas.output([640, 360]);
    let mut surface = create_with_renderer(atlas, size, false, false, gpu::Renderer::Cpu).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let mut reference = Vec::new();
    for time in [140., 320., 660., 1200., 2050.] {
        surface
            .still(media, &buffer, time, |pixels, _, _| {
                reference.push((time, pixels.to_vec()));
                Ok(())
            })
            .unwrap();
    }
    for (name, captions) in controls {
        let alternate = text::Atlas::default()
            .prepare(serde_json::from_value(captions.clone()).unwrap())
            .unwrap();
        surface.gpu.captions(Arc::new(alternate));
        let changed = reference.iter().any(|(time, original)| {
            let mut changed = false;
            surface
                .still(media, &buffer, *time, |pixels, _, _| {
                    changed = pixels
                        .chunks_exact(4)
                        .zip(original.chunks_exact(4))
                        .filter(|(a, b)| (0..3).any(|i| a[i].abs_diff(b[i]) > 16))
                        .nth(7)
                        .is_some();
                    Ok(())
                })
                .unwrap();
            changed
        });
        assert!(changed, "No visible difference without {name}");
    }
}

/// L’onde doit défiler sans piste vidéo et retrouver les mêmes pixels après une recherche.
#[cfg(all(test, any(windows, target_os = "android")))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn visualizer_pixels() {
    use base64::Engine;
    use serde_json::{from_value, json};
    let mut peaks = [0u8; 200];
    peaks[45..55].fill(200);
    let mut media: media::ProjectMedia = from_value(json!({
        "duration":2, "videos":[], "audios":[],
        "visualizer":{"clips":[{"path":"voice","start":0,"end":2,"offset":0,"image":false,
            "repeat":false,"appearance":{"volume":100,"balance":0}}],
            "peaks":{"voice":base64::engine::general_purpose::STANDARD.encode(peaks)}}
    }))
    .unwrap();
    media.resolve(false).unwrap();
    let scene = json!([{
        "start":0,"end":2000,"size":[640,360],"output":[640,360],
        "rows":[{"id":"global"},{"id":"audio-visualizer","z":1,"styles":{
            "audio-visualizer-enable":true,"audio-visualizer-mirror":true,
            "audio-visualizer-color":"#94ccff","audio-visualizer-end-color":"#e1faff",
            "audio-visualizer-floor":0}}]
    }]);
    let atlas = text::Atlas::default()
        .prepare(from_value(scene).unwrap())
        .unwrap();
    let mut surface = create(Arc::new(atlas), [640, 360], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let mut render = |time, preview| {
        surface.gpu.preview = preview;
        let mut bytes = Vec::new();
        surface
            .still(&media, &buffer, time, |pixels, _, _| {
                bytes.extend_from_slice(pixels);
                Ok(())
            })
            .unwrap();
        bytes
    };
    let frame = render(500., true);
    assert!(frame.chunks_exact(4).filter(|p| p[2] > 64).count() > 100);
    assert!(frame != render(700., true));
    assert!(render(1600., true).chunks_exact(4).all(|p| p[2] == 0));
    assert!(frame == render(500., false));
}

/// Vérifie les pixels de repli dans une traduction, en aperçu et en sortie hors écran.
#[cfg(all(test, any(windows, target_os = "android")))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn salawat_ltr_fallback_pixels() {
    use serde_json::{from_value, json};
    let mut surface = create(Arc::default(), [640, 180], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let media = from_value(json!({"duration":2,"videos":[],"audios":[]})).unwrap();
    let mut render = |text: &str, preview| {
        let scene = json!([{
            "start":0,"end":2000,"size":[640,180],"output":[640,180],
            "rows":[{"id":"global"},{"id":"en","subtitle":true,"ranges":[[0,2000]],
                "runs":[{"text":text}],
                "styles":{"font-size":52,"font-family":if cfg!(windows) {"Georgia"} else {"sans-serif"},
                    "text-color":"#ffffff"}}]
        }]);
        let atlas = text::Atlas::default()
            .prepare(from_value(scene).unwrap())
            .unwrap();
        surface.gpu.captions(Arc::new(atlas));
        surface.gpu.preview = preview;
        let mut bytes = Vec::new();
        surface
            .still(&media, &buffer, 500., |pixels, _, _| {
                bytes.extend_from_slice(pixels);
                Ok(())
            })
            .unwrap();
        bytes
    };
    let placeholder = render("�", false);
    assert!(render("A\u{10ffff}B", true) != render("AB", true));
    for text in ["ﷺ", "Prophet ﷺ,", "😀"] {
        let pixels = render(text, true);
        assert!(
            pixels.chunks_exact(4).filter(|p| p[0] > 64).count() > 40,
            "{text}"
        );
        assert!(pixels != placeholder, "{text}");
        assert!(pixels == render(text, false), "{text}");
    }
}

/// Le mot voisin garde son cadrage et son décor en devenant le mot courant.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn camera_style_boundary() {
    use serde_json::{from_value, json};
    let mut surface = create(Arc::default(), [640, 360], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let media = from_value(json!({"duration":60,"videos":[],"audios":[]})).unwrap();
    let styles = json!({
        "font-size":100,"width":95,"line-height":1.6,"vertical-position":-65,
        "vertical-text-alignment":"bottom","text-color":"#ffffff","text-glow-enable":true,
        "line-background-enable":true,"line-background-color":"#f5deb3","line-background-position":15,
        "line-background-height":50,"line-background-padding":25,"line-background-roundness":100,
        "line-background-3d":"visible-words","wbw-enable":true,
        "animation-3":r##"{"variant":9,"design":{"color":"#79ebce","opacity":96,"accent":"#f9d48b","weight":13,"offset":86,"reach":16}}"##,
        "animation-11":r#"{"variant":20,"sync":"word"}"#,
        "animation-13":r#"{"variant":10,"camera":{}}"#
    });
    let row = |sequence: usize, words: &str, edges: &[i32]| {
        let start = edges[0];
        let end = edges[edges.len() - 1];
        let runs = words
            .split_whitespace()
            .enumerate()
            .map(|(i, text)| json!({"font":"Hafs","text":text,"words":[i]}))
            .collect::<Vec<_>>();
        json!({"start":start,"end":end,"size":[1280,720],"output":[640,360],
            "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"sequence":sequence,
            "ranges":[[start,end]],"styles":styles,"times":edges.windows(2).collect::<Vec<_>>(),
            "runs":runs}]})
    };
    let mut scene = vec![
        row(0, "ٱهۡدِنَا ٱلصِّرَٰطَ ٱلۡمُسۡتَقِيمَ", &[28255, 29215, 30475, 32285]),
        row(
            1,
            "صِرَٰطَ ٱلَّذِينَ أَنۡعَمۡتَ عَلَيۡهِمۡ",
            &[32285, 33365, 34585, 35855, 38375],
        ),
    ];
    for layered in [false, true] {
        if layered {
            // Les contours et les tubes de néon doivent rester stables sous perspective.
            for caption in &mut scene {
                let s = &mut caption["rows"][1]["styles"];
                s["outline-enable"] = json!(true);
                s["text-outline"] = json!(2);
                s["text-outline-color"] = json!("#bb7744");
                s["text-neon-enable"] = json!(true);
                s["text-neon-color"] = json!("#23ffdd");
                s["text-intensity"] = json!(6);
            }
        }
        let atlas = text::Atlas::default()
            .prepare(from_value(json!(scene)).unwrap())
            .unwrap();
        surface.gpu.captions(Arc::new(atlas));
        let mut render = |t, preview| {
            surface.gpu.preview = preview;
            let mut bytes = Vec::new();
            surface
                .still(&media, &buffer, t, |pixels, _, _| {
                    bytes.extend_from_slice(pixels);
                    Ok(())
                })
                .unwrap();
            bytes
        };
        let before = render(32284.99, true);
        let after = render(32285.01, true);
        assert!(after == render(32285.01, false));
        assert!(before == render(32284.99, false));
        let lit = before.chunks_exact(4).filter(|p| p[1] > 15).count();
        let changed = before
            .chunks_exact(4)
            .zip(after.chunks_exact(4))
            .filter(|(a, b)| a[1].abs_diff(b[1]) > 15)
            .count();
        assert!(
            lit > 100 && changed < lit / 20,
            "{changed} pixels modifiés pour {lit} éclairés, effets cumulés = {layered}"
        );
    }
}

/// Un groupe de traduction tient sur sa ligne, même en fin de phrase et après une recherche.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn translation_spiral() {
    use serde_json::{from_value, json};
    let mut surface = create(Arc::default(), [832, 468], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let media = from_value(json!({"duration":60,"videos":[],"audios":[]})).unwrap();
    let mut runs = Vec::new();
    for (text, group) in "not those You are displeased with, or those who are astray."
        .split_whitespace()
        .zip([0, 1, 1, 1, 1, 2, 3, 4, 4, 4, 4])
    {
        if !runs.is_empty() {
            runs.push(json!({"text":" "}));
        }
        runs.push(json!({"text":text,"words":[group]}));
    }
    let mut scene = json!([{
        "start":38975,"end":52950,"size":[1920,1080],"output":[832,468],
        "rows":[{"id":"global"},{"id":"en","subtitle":true,"runs":runs,"ranges":[[38975,52950]],
        "times":[[38975,39685],[39685,41335],[41335,42785],[42785,44195],[44195,52950]],
        "styles":{"font-size":60,"font-family":"Georgia","width":80,"text-color":"#ffffff",
          "animation-13":r#"{"variant":2,"camera":{"rhythm":2}}"#}}]
    }]);
    let mut render = |scene: &serde_json::Value, t, preview| {
        let atlas = text::Atlas::default()
            .prepare(from_value(scene.clone()).unwrap())
            .unwrap();
        surface.gpu.captions(Arc::new(atlas));
        surface.gpu.preview = preview;
        let mut bytes = Vec::new();
        surface
            .still(&media, &buffer, t, |pixels, _, _| {
                bytes.extend_from_slice(pixels);
                Ok(())
            })
            .unwrap();
        bytes
    };
    let last = render(&scene, 51020., true);
    let aligned = render(&scene, 42460., true);
    assert!(last == render(&scene, 51020., false));
    scene[0]["rows"][1]["runs"][2]["words"] = json!([1, 2]);
    let shared = render(&scene, 42460., false);
    scene[0]["rows"][1]["styles"]["animation-11"] = json!(r#"{"variant":13,"sync":"word"}"#);
    assert!(shared == render(&scene, 42460., true));
    scene[0]["rows"][1]["styles"]["animation-13"] = json!(r#"{"variant":2,"enabled":false}"#);
    let isolated = render(&scene, 42460., true);
    scene[0]["rows"][1]["styles"]
        .as_object_mut()
        .unwrap()
        .remove("animation-13");
    assert!(isolated == render(&scene, 42460., false));
    scene[0]["rows"][1]["styles"]
        .as_object_mut()
        .unwrap()
        .remove("animation-11");
    assert!(isolated != render(&scene, 42460., false));
    let rows = last
        .chunks_exact(832 * 4)
        .enumerate()
        .filter(|(_, row)| row.chunks_exact(4).any(|p| p[0] > 180))
        .map(|(i, _)| i)
        .collect::<Vec<_>>();
    assert!(
        !rows.is_empty() && rows.last().unwrap() - rows[0] < 52,
        "{rows:?}"
    );
    assert!(shared != aligned);
    assert!(shared != isolated);
}

/// La caméra globale doit déplacer le sous-titre avec l'image, même au premier dixième de pourcent.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn composition_keeps_text() {
    use serde_json::{from_value, json};
    let scene = json!({
        "start":0,"end":2000,"size":[320,180],"output":[320,180],
        "rows":[{"id":"global"},{"id":"arabic","z":2,"subtitle":true,"ranges":[[0,2000]],
            "runs":[{"font":"Hafs","text":"الله"}],
            "styles":{"font-size":36,"text-color":"#ffffff"}}],
        "camera_motion":[{"kind":"freeCamera","target":"composition","layer":"arabic",
            "start":0,"end":2000,"intensity":100,"speed":100,"seed":123,
            "x":[{"time":0,"value":0},{"time":500,"value":-0.1},{"time":1000,"value":10}],
            "y":0,"zoom":100,"rotation":0,"pivot_x":50,"pivot_y":50,
            "edge":0,"edge_blur":0.6,"damping":55,"hold":32,"direction":0}]
    });
    let jpeg = preset(
        from_value(json!({"duration":2,"videos":[],"audios":[]})).unwrap(),
        from_value(scene).unwrap(),
        &[0., 500., 1000.],
    )
    .unwrap();
    let strip = image::load_from_memory(&jpeg).unwrap().to_luma8();
    let mut centers = [0.; 3];
    for (frame, center) in centers.iter_mut().enumerate() {
        let mut count = 0;
        for (x, y, pixel) in strip.enumerate_pixels() {
            if y / 180 == frame as u32 && pixel[0] > 170 {
                *center += x as f32;
                count += 1;
            }
        }
        assert!(count > 30, "frame {frame}: {count}");
        *center /= count as f32;
    }
    assert!((centers[1] - centers[0]).abs() < 2., "{centers:?}");
    assert!((centers[2] - centers[0] - 32.).abs() < 3., "{centers:?}");
}

/// Compare le texte et le décor de la même scène sur l’adaptateur matériel et WARP.
#[cfg(all(test, windows))]
#[test]
#[ignore = "Nécessite WARP et un GPU"]
fn renderer_cpu_matches_gpu() {
    use serde_json::{from_value, json};
    assert!(gpu::cpu_available());
    let media = from_value(json!({"duration":1,"videos":[],"audios":[]})).unwrap();
    let scene_input = json!({
        "start":0,"end":1000,"size":[320,180],"output":[320,180],
        "rows":[{"id":"global"},{"id":"arabic","z":2,"subtitle":true,"ranges":[[0,1000]],
            "runs":[{"font":"Hafs","text":"الْحَمْدُ لِلَّهِ"}],
            "styles":{"font-size":46,"text-color":"#00ff00"}}],
        "environment":{"kind":2,"pilot":"arabic","mode":0,"blend":0,"opacity":1,"parallax":0,
            "pan_x":0,"pan_y":0,"zoom":1,"edge":0,"edge_blur":0,"blur":0,"brightness":1,
            "tint":[1,0.6,0.2],"follow":1,"depth":1,"light":1,"floor":0,"fog":0.4,
            "dust":0,"reflection":0.5,"seed":123,"start":0,"end":1000}
    });
    let caption = from_value(scene_input).unwrap();
    let atlas = Arc::new(text::Atlas::default().prepare(vec![caption]).unwrap());
    let render = |renderer| {
        let mut scene = create_with_renderer(atlas.clone(), [320, 180], false, false, renderer).unwrap();
        assert_eq!(scene.gpu.software, renderer == gpu::Renderer::Cpu);
        let buffer = scene.gpu.device.create_buffer(&scene.descriptor);
        let mut pixels = Vec::new();
        scene.still(&media, &buffer, 500., |bytes, _, _| {
            pixels.extend_from_slice(bytes);
            Ok(())
        }).unwrap();
        assert!(pixels.chunks_exact(4).any(|p| p[1] > 180 && p[0] < 80));
        pixels
    };
    let hardware = render(gpu::Renderer::Gpu);
    let software = render(gpu::Renderer::Cpu);
    let mae = hardware.iter().zip(&software)
        .map(|(x, y)| x.abs_diff(*y) as f64).sum::<f64>() / hardware.len() as f64;
    assert!(mae < 3., "Mean absolute error: {mae}");
}

/// Vérifie les trois cibles dans Golden Hall, y compris au retour à la première clé.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn free_camera_golden_hall() {
    use serde_json::{from_value, json};
    let mut surface = create(Arc::default(), [640, 360], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let media = from_value(json!({"duration":3,"videos":[],"audios":[]})).unwrap();
    let mut scene = json!([{
        "start":0,"end":3000,"size":[640,360],"output":[640,360],
        "rows":[{"id":"global"},{"id":"arabic","z":2,"subtitle":true,"ranges":[[0,3000]],
            "runs":[{"font":"Hafs","text":"الْحَمْدُ لِلَّهِ"}],
            "styles":{"font-size":56,"text-color":"#00ff00"}}],
        "environment":{"kind":2,"pilot":"arabic","mode":0,"blend":0,"opacity":1,"parallax":0,
            "pan_x":0,"pan_y":0,"zoom":1,"edge":0,"edge_blur":0,"blur":0,"brightness":1,
            "tint":[1,0.6,0.2],"follow":1,"depth":1,"light":1,"floor":0,"fog":0.4,
            "dust":0,"reflection":0.5,"seed":123,"start":0,"end":3000},
        "camera_motion":[{"kind":"freeCamera","target":"background","layer":"arabic",
            "start":0,"end":3000,"intensity":100,"speed":100,"seed":123,
            "x":0,"y":0,"zoom":100,"rotation":0,"pivot_x":50,"pivot_y":50,
            "edge":0,"edge_blur":0.6,"damping":55,"hold":32,"direction":0}]
    }]);
    let mut render = |scene: &serde_json::Value, t, preview| {
        let atlas = text::Atlas::default()
            .prepare(from_value(scene.clone()).unwrap())
            .unwrap();
        surface.gpu.captions(Arc::new(atlas));
        surface.gpu.preview = preview;
        let mut bytes = Vec::new();
        surface
            .still(&media, &buffer, t, |pixels, _, _| {
                bytes.extend_from_slice(pixels);
                Ok(())
            })
            .unwrap();
        bytes
    };
    let ink = |frame: &[u8]| {
        frame
            .chunks_exact(4)
            .filter(|p| p[1] > 220 && p[0] < 30)
            .count()
    };
    let original = render(&scene, 0., false);
    let still = render(&scene, 1000., true);
    assert!(ink(&original) > 40);
    for (field, initial, end) in [
        ("z", 0, 40),
        ("pitch", 0, 15),
        ("yaw", 0, -20),
        ("fov", 64, 88),
    ] {
        scene[0]["camera_motion"][0][field] =
            json!([{"time":0,"value":initial},{"time":1000,"value":end}]);
        let moved = render(&scene, 1000., true);
        assert!(moved != still, "{field}");
        assert!(ink(&moved).abs_diff(ink(&original)) < 30, "{field}");
        assert!(render(&scene, 0., true) == original);
        assert!(render(&scene, 1000., false) == moved);
        scene[0]["camera_motion"][0][field] = json!(initial);
    }
    scene[0]["camera_motion"][0]["z"] = json!(50);
    scene[0]["camera_motion"][0]["target"] = json!("composition");
    let full = render(&scene, 500., true);
    assert!(ink(&full) > ink(&original));
    scene[0]["camera_motion"][0]["target"] = json!("text");
    let text = render(&scene, 500., false);
    assert!(ink(&text) > ink(&original));
    assert!(text[..640 * 80 * 4] == original[..640 * 80 * 4]);
    assert!(text[..640 * 80 * 4] != full[..640 * 80 * 4]);

    scene[0]["camera_motion"][0]["z"] =
        json!([{"time":0,"value":0},{"time":500,"value":240},{"time":1000,"value":0}]);
    for target in ["composition", "text", "background"] {
        scene[0]["camera_motion"][0]["target"] = json!(target);
        let crossed = render(&scene, 500., true);
        assert_eq!(ink(&crossed) > 40, target == "background", "{target}");
        assert!(render(&scene, 1000., true) == still);
        assert!(render(&scene, 500., false) == crossed);
    }
    scene[0]["camera_motion"][0]["z"] = json!(50);

    // Carousel et le mouvement ambiant restent actifs pendant le déplacement manuel.
    scene[0]["environment"]["ambient"] = json!(2);
    scene[0]["environment"]["ambient_strength"] = json!(0.35);
    scene[0]["environment"]["ambient_speed"] = json!(0.35);
    scene[0]["rows"][1]["styles"]["animation-13"] = json!(r#"{"variant":10}"#);
    scene[0]["camera_path"] = json!([scene[0]["rows"][1]]);
    scene[0]["camera_motion"][0]["target"] = json!("background");
    let combined = render(&scene, 950., true);
    assert!(combined == render(&scene, 950., false));
    scene[0]["camera_motion"][0]["z"] = json!(0);
    assert!(combined != render(&scene, 950., true));

    // Contrôler les douze trajets sur le même verset après un saut dans le temps.
    for variant in 15..27 {
        scene[0]["rows"][1]["styles"]["animation-13"] =
            json!(json!({"variant":variant}).to_string());
        scene[0]["camera_path"] = json!([scene[0]["rows"][1]]);
        let reading = render(&scene, 1500., true);
        assert!(ink(&reading) > 40, "{variant}");
        let edge = if variant == 23 { 2850. } else { 150. };
        assert!(render(&scene, edge, true) != reading, "{variant}");
        assert!(render(&scene, 1500., false) == reading, "{variant}");
    }
}

/// Le fond lié suit le fondu et la sortie du bloc, le fond permanent reste en place.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn subtitle_background_timing() {
    use serde_json::{from_value, json};
    for mode in ["follow-subtitles", "always-visible"] {
        let scene = json!({
            "start":0,"end":2000,"size":[320,180],"output":[320,180],
            "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,2000]],
                "background":[],"runs":[{"font":"Hafs","text":"الله"}],
                "styles":{"width":80,"max-height":90,"font-size":36,
                    "background-enable":true,"background-color":"#ff0000","background-timing":mode,
                    "animation-0":r#"{"variant":0,"duration":500}"#,
                    "animation-1":r#"{"variant":2,"duration":500}"#}
            }]
        });
        let jpeg = preset(
            from_value(json!({"duration":2,"videos":[],"audios":[]})).unwrap(),
            from_value(scene).unwrap(),
            &[0., 1000., 1999.],
        )
        .unwrap();
        let strip = image::load_from_memory(&jpeg).unwrap().to_rgb8();
        for (frame, y) in [90, 270, 450].into_iter().enumerate() {
            let red = strip.get_pixel(80, y)[0];
            assert_eq!(
                red > 200,
                frame == 1 || mode == "always-visible",
                "{mode} {frame} {red}"
            );
        }
    }
}

/// Chaque variante doit modifier de vrais pixels au fil du temps, sur une même scène sans fondu.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un périphérique wgpu"]
fn animation_catalogue_pixels() {
    use serde_json::{from_value, json};
    use std::{
        collections::hash_map::DefaultHasher,
        hash::{Hash, Hasher},
    };
    let mut surface = create(Arc::default(), [320, 180], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let media = from_value(json!({"duration":1,"videos":[],"audios":[]})).unwrap();
    let mut failures = Vec::new();
    for family in 0..12 {
        let start = std::time::Instant::now();
        let mut frames = 0;
        let count = match family {
            0 | 1 => 32,
            2 => 16,
            11 => 21,
            _ => 14,
        };
        for variant in 0..count {
            let timed = |v| {
                matches!(
                    (family, v),
                    (3, 4 | 7 | 8 | 10 | 11 | 13)
                        | (4 | 7 | 8, 7)
                        | (4, 9 | 12)
                        | (7, 11)
                        | (8, 12)
                        | (9, 3 | 11 | 13)
                        | (10, 2 | 13)
                        | (11, _)
                )
            };
            let mut styles = json!({
                "font-size":52, "width":74, "max-height":210, "text-color":"#eedebb",
                "wbw-color":"#44ffff", "wbw-enable":family==11, "effects-enable":family==10,
                "line-background-enable":family==3, "line-background-color":"#227799", "line-background-height":64,
                "text-glow-enable":family==4, "text-glow-color":"#ffeaba", "text-glow-blur":8,
                "background-enable":family==5, "background-color":"#347878",
                "border-enable":family==6, "border-width":4, "border-color":"#ffc090",
                "outline-enable":family==7, "text-outline":2, "text-outline-color":"#bb7744",
                "shadow-enable":family==8, "text-shadow":7, "text-shadow-color":"#aabbcc",
                "text-neon-enable":family==9, "text-neon-color":"#23ffdd", "text-intensity":6
            });
            let clip_end = std::cell::Cell::new(5000_f64);
            let mut render = |params: serde_json::Value| {
                styles[format!("animation-{family}")] = json!(params.to_string());
                let caption = from_value(json!({
                    "start":0,"end":5000,"size":[640,360],"output":[320,180],
                    "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,clip_end.get()]],"ayah":if family == 1 {[-1000,5000]} else {[0,6000]},"background":[],
                        "styles":styles,"times":[[1000,1300],[1300,1800],[2400,2900],[3100,4000]],
                        "runs":[{"font":"Hafs","text":"الْحَمْدُ ","words":[0],"color":"#da5f98"},
                            {"font":"Hafs","text":"لِلَّهِ ","words":[1],"lineBreak":true},
                            {"font":"Hafs","text":"رَبِّ","words":[2],"lineBreak":true},
                            {"font":"Hafs","text":"العالمين","words":[3],"color":"#ff4455","madds":[[7,3100,clip_end.get().min(3900.)]]}]
                    }]
                })).unwrap();
                surface.gpu.captions(Arc::new(
                    text::Atlas::default().prepare(vec![caption]).unwrap(),
                ));
                let mut signatures = Vec::new();
                for time in [
                    80., 815., 1130., 1580., 1920., 2310., 2660., 3380., 3790., 4100., 4870.,
                ] {
                    surface
                        .still(&media, &buffer, time, |pixels, _, _| {
                            let mut hasher = DefaultHasher::new();
                            pixels.hash(&mut hasher);
                            signatures.push(hasher.finish());
                            Ok(())
                        })
                        .unwrap();
                }
                frames += signatures.len();
                signatures
            };
            let signatures = render(json!({"variant":variant,"sync":"clip"}));
            if !timed(variant) {
                for (sync, samples) in [
                    ("clip", signatures.clone()),
                    (
                        "fixed",
                        render(json!({"variant":variant,"sync":"fixed","duration":4000})),
                    ),
                    ("ayah", render(json!({"variant":variant,"sync":"ayah"}))),
                ] {
                    if samples.iter().all(|hash| *hash == samples[0]) {
                        failures.push((family, variant, sync));
                    }
                }
            }
            // Une ancienne configuration temporelle ne doit laisser aucune trace en mode mot.
            let words = render(json!({"variant":variant,"sync":"word"}));
            if words.iter().all(|hash| *hash == words[0]) {
                failures.push((family, variant, "word"));
            }
            if family >= 2 && variant == 0 {
                let (first, second) = match family {
                    2 => (1, 2),
                    3 | 4 => (0, 6),
                    5 => (0, 4),
                    6 => (1, 3),
                    7 => (0, 3),
                    8 => (1, 2),
                    9 => (1, 6),
                    _ => (1, 4),
                };
                let sync = if family == 11 { "word" } else { "clip" };
                let one = json!({"variant":first,"sync":sync});
                let two = json!({"variant":second,"sync":sync});
                let mut both = one.clone();
                both["additional"] = json!([two]);
                let stacked = render(both.clone());
                assert_ne!(stacked, render(one), "Deuxième animation {family}");
                assert_ne!(stacked, render(two.clone()), "Première animation {family}");
                both["enabled"] = json!(false);
                assert_eq!(render(both), render(two), "Masquage individuel {family}");

                let others: Vec<_> = (1..count)
                    .map(|v| json!({"variant":v,"sync":if timed(v) { "word" } else { "clip" }}))
                    .collect();
                let all = render(json!({"variant":0,"sync":sync,"additional":others}));
                assert!(
                    all.iter().any(|hash| *hash != all[0]),
                    "Cumul complet {family}"
                );
            }
            if family == 11 && variant < 14 {
                for (field, value) in [("fadeIn", 450), ("fadeOut", 1800), ("moveDuration", 400)] {
                    if field == "moveDuration" && variant != 3 {
                        continue;
                    }
                    let adjusted = render(json!({"variant":variant,"sync":"word",(field):value}));
                    assert_ne!(words, adjusted, "Mot à mot {variant} / {field}");
                }
            }
            // Par défaut le trait reste en place après le phonème.
            if (family, variant) == (11, 20) {
                assert_ne!(words[7], words[8]);
                // À 4100 ms, le balayage de 300 ms est encore en cours.
                assert_ne!(words[9], words[10]);
                let fast = render(json!({"variant":20,"sync":"word","maddReveal":100}));
                assert_eq!(fast[9], fast[10]);
                assert_ne!(words, render(json!({"variant":20,"sync":"word","maddFixed":false})));
                let shrink = render(json!({"variant":20,"sync":"word","maddEnd":"shrink"}));
                assert_ne!(shrink[9], shrink[10]);
                assert_eq!(words, render(json!({"variant":20,"sync":"word","maddEnd":"next"})));
                assert_ne!(words, render(json!({"variant":20,"sync":"word","easing":"easeIn"})));
                assert_ne!(words, render(json!({"variant":20,"sync":"word","maddMin":900})));
                // À 3790 ms, le mot coupé à 3840 ms doit déjà être entièrement lisible.
                clip_end.set(3840.);
                let clipped = render(json!({"variant":20,"sync":"word"}));
                let visible = render(json!({"variant":20,"sync":"word","maddVisible":true}));
                assert_ne!(clipped[7], visible[7]);
                assert_eq!(clipped[8], visible[8]);
                continue;
            }
            // Les pauses figent la progression, sauf la rémanence après le mot.
            if !matches!((family, variant), (11, 7) | (4, 12)) {
                for i in [0, 4, 9] {
                    assert_eq!(words[i], words[i + 1], "Pause {family}/{variant} à {i}");
                }
            }
            let stale = render(json!({"variant":variant,"sync":"word","easing":"easeIn",
                "delay":900,"duration":50,"repeat":0,"pingPong":true,"wholeAyah":true}));
            assert_eq!(words, stale, "Paramètres masqués {family}/{variant}");
            if (family, variant) == (2, 10) {
                let block = render(json!({"variant":variant,"unit":"block"}));
                let line = render(json!({"variant":variant,"unit":"line"}));
                let word = render(json!({"variant":variant,"unit":"word"}));
                assert_ne!(block, line);
                assert_ne!(line, word);
                assert_ne!(block, word);
                for (unit, delayed) in [("line", line), ("word", word)] {
                    let simultaneous = render(json!({"variant":variant,"unit":unit,"stagger":0}));
                    assert_ne!(simultaneous, delayed);
                }
            }
            if matches!(
                (family, variant),
                (2, 0) | (4, 1) | (5, 3) | (6, 4) | (7, 3) | (8, 1) | (9, 1) | (10, 4)
            ) {
                let inverted = render(json!({"variant":variant,"sync":"clip","reverse":true}));
                assert_ne!(signatures, inverted, "Pulsation {family}/{variant}");
            }
            if family < 2 && variant == 30 {
                for unit in ["block", "line"] {
                    assert_ne!(
                        render(json!({"variant":variant,"unit":unit,"intensity":0})),
                        render(json!({"variant":variant,"unit":unit,"intensity":1}))
                    );
                }
            }
        }
        println!(
            "family={family}, {:.3} ms/frame, including readback",
            start.elapsed().as_secs_f64() * 1000. / frames as f64
        );
    }
    assert!(failures.is_empty(), "No pixel changes for {failures:?}");
}

/// Mesure la composition seule sur le même périphérique, hors compilation et lecture CPU.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un adaptateur wgpu"]
fn screen_cost() {
    let mut scene = create(Arc::default(), [1280, 720], false, false).unwrap();
    let mut layers = media::Layers::default();
    let effect = |code: i32, z: i32, knobs: [f32; 8]| serde_json::json!({"code":code,"z":z,"speed":1,"seed":123,"start":0,"end":600000,"opacity":1,"intensity":0.8,"blend":1,"tint":[0.9,0.95,1],"protection":1,"margin":55,"knobs":knobs});
    let rain = effect(0, 1, [0.62, 0.38, 0.54, 0.39, 0.65, 0.18, 0., 0.]);
    let glass = effect(1, 2, [0.55, 0.48, 0.55, 0.65, 0.22, 0.46, 0.66, 0.42]);
    let fog = effect(3, 4, [0.57, 0.58, 0.68, 0.65, 0.54, 0.65, 0., 0.]);
    for effects in [
        vec![],
        vec![rain.clone()],
        vec![glass.clone()],
        vec![rain, glass, fog],
    ] {
        let media: media::ProjectMedia = serde_json::from_value(serde_json::json!({
           "fps":30,"duration":600,"videos":[],"audios":[],"screen":effects
        }))
        .unwrap();
        let gpu = &mut scene.gpu;
        for n in [12, 180, 180, 180] {
            let start = std::time::Instant::now();
            for frame in 0..n {
                let t = frame as f64 / 30.;
                layers.upload(gpu, &media, t, frame, media.rate).unwrap();
                let encoder = gpu
                    .draw(&scene.target, &scene.view, &layers, t * 1000., 0.)
                    .unwrap();
                gpu.queue.submit([encoder.finish()]);
            }
            gpu.device.poll(wgpu::PollType::Wait).unwrap();
            eprintln!(
                "{} effects={} n={n} ms={:.3}",
                gpu.name,
                effects.len(),
                start.elapsed().as_secs_f64() * 1000. / n as f64
            );
        }
    }
}

/// Vérifie les pixels de part et d'autre d'une limite rouge/bleu avec les deux flous.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un adaptateur wgpu"]
fn clip_grade_and_overlay_blur() {
    use serde_json::{from_value, json};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("split.png");
    image::RgbImage::from_fn(384, 216, |x, _| {
        image::Rgb(if x < 192 { [255, 0, 0] } else { [0, 0, 255] })
    })
    .save(&path)
    .unwrap();
    let mut surface = create(Arc::default(), [384, 216], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let mut frame = |blur: i32, overlay: i32, saturation: i32| {
        let captions = from_value(json!([{"start":0,"end":1000,"size":[384,216],"output":[384,216],
            "rows":[{"id":"global","styles":{"overlay-enable":1,"overlay-opacity":0,"overlay-blur":overlay}}]}])).unwrap();
        surface
            .gpu
            .captions(Arc::new(text::Atlas::default().prepare(captions).unwrap()));
        let settings = json!({"x":0,"y":0,"zoomX":100,"zoomY":100,"rotation":0,
            "anchorX":50,"anchorY":50,"opacity":100,"left":0,"right":0,"top":0,"bottom":0,
            "fill":false,"flipX":false,"flipY":false,"zoom":1,"chroma":false,"color":[0,1,0],
            "tolerance":28,"softness":12,"spill":60,"blur":blur,"saturation":saturation});
        let mut media: media::ProjectMedia = from_value(json!({
            "fps":30,"duration":1,"audios":[],"videos":[{"id":1,"path":path,"start":0,"end":1,
            "offset":0,"image":true,"repeat":false,"appearance":{"volume":100,"balance":0,
            "fadeIn":0,"fadeOut":0,"settings":settings}}]
        }))
        .unwrap();
        media.resolve(false).unwrap();
        let mut pixel = [0; 3];
        surface
            .still(&media, &buffer, 100., |bytes, _, _| {
                let i = (108 * 384 + 188) * 4;
                pixel.copy_from_slice(&bytes[i..i + 3]);
                Ok(())
            })
            .unwrap();
        pixel
    };
    let sharp = frame(0, 0, 0);
    let soft = frame(20, 0, 0);
    let both = frame(20, 20, 0);
    assert!(
        sharp[0] > soft[0] && soft[0] > both[0],
        "{sharp:?} {soft:?} {both:?}"
    );
    let gray = frame(20, 20, -100);
    assert!(
        gray[0] > 0 && gray[0] == gray[1] && gray[1] == gray[2],
        "{gray:?}"
    );
}

/// Vérifie le déterminisme, les réglages déclarés et la protection, sur de vrais pixels GPU.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un adaptateur wgpu"]
fn screen_catalogue_pixels() {
    use serde_json::{from_value, json};
    let mut surface = create(Arc::default(), [384, 216], false, false).unwrap();
    let buffer = surface.gpu.device.create_buffer(&surface.descriptor);
    let background = r##"<svg xmlns="http://www.w3.org/2000/svg" width="384" height="216"><rect width="384" height="216" fill="#243959"/><circle cx="130" cy="106" r="88" fill="#ed9347"/><path d="M0 180L384 40V100L0 212" fill="#788397"/></svg>"##;
    let captions=from_value(json!([{"start":0,"end":60000,"size":[768,432],"output":[384,216],
      "rows":[{"id":"global"},{"id":"overlay-svg","z":-3,"styles":{"bitmap":background,"stretch":true}},
        {"id":"arabic","z":2,"subtitle":true,"ranges":[[0,60000]],"styles":{"font-size":72,"text-color":"#ffffff"},
          "runs":[{"font":"Hafs","text":"الْحَمْدُ لِلَّهِ"}]}]}])).unwrap();
    surface
        .gpu
        .captions(Arc::new(text::Atlas::default().prepare(captions).unwrap()));
    let mut frame = |screen: serde_json::Value, t, preview, alpha, backdrop| {
        surface.gpu.backdrop = backdrop;
        surface.gpu.preview = preview;
        surface.gpu.alpha = alpha;
        let media =
            from_value(json!({"duration":60,"videos":[],"audios":[],"screen":screen})).unwrap();
        let mut bytes = Vec::new();
        surface
            .still(&media, &buffer, t, |pixels, _, _| {
                bytes.extend_from_slice(pixels);
                Ok(())
            })
            .unwrap();
        bytes
    };
    // La modale doit adoucir les glyphes blancs et laisser la même image après fermeture.
    let base = frame(json!([]), 100., false, false, 0.);
    let blurred = frame(json!([]), 100., true, false, 8.);
    assert!(base
        .chunks_exact(4)
        .zip(blurred.chunks_exact(4))
        .any(|(a, b)| a[..3] == [255; 3] && b[0] < 240));
    assert!(base == frame(json!([]), 100., true, false, 0.));
    assert!(base == frame(json!([]), 100., false, false, 8.));
    let mut render = |screen, t, preview, alpha| frame(screen, t, preview, alpha, 0.);
    let transparent = render(json!([]), 100., false, true);
    let mut missing = Vec::new();
    for (code, count) in [6, 8, 6, 6, 8, 6, 7, 6, 4, 4, 6, 8, 6, 6, 6, 5, 5, 6, 5, 6]
        .into_iter()
        .enumerate()
    {
        let knobs = [0.53; 8];
        let mut effects = json!([{"z":4,"code":code,"speed":1,"seed":123,"start":0,"end":20000,
            "opacity":1,"intensity":0.8,"tint":[1,0.8,0.5],"protection":0,"margin":36,"blend":1,"knobs":knobs}]);
        let times = [100., 790., 1470., 2990.];
        let frames = times.map(|t| render(effects.clone(), t, false, false));
        assert!(
            frames[0] == render(effects.clone(), times[0], true, false),
            "aperçu {code}"
        );
        assert!(
            transparent == render(effects.clone(), times[0], false, true),
            "alpha {code}"
        );
        let mut draw = |screen, t| render(screen, t, false, false);
        assert!(frames.iter().any(|f| f != &frames[0]), "immobile {code}");
        assert!(
            frames[0] == draw(effects.clone(), times[0]),
            "recherche {code}"
        );
        assert!(base == draw(effects.clone(), 21000.), "plage {code}");
        for k in 0..count {
            let mut changed = effects.clone();
            changed[0]["knobs"][k] = json!(0.91);
            if times
                .iter()
                .enumerate()
                .all(|(i, &t)| frames[i] == draw(changed.clone(), t))
            {
                missing.push((code, k));
            }
        }
        if code == 1 || code == 10 || code == 11 {
            effects[0]["protection"] = json!(1.);
            let protected = draw(effects.clone(), 100.);
            assert!(protected != frames[0], "protection {code}");
            assert!(base
                .chunks_exact(4)
                .zip(protected.chunks_exact(4))
                .all(|(a, b)| a[..3] != [255; 3] || a == b));
            effects[0]["z"] = json!(1);
            let behind = draw(effects.clone(), 100.);
            effects[0]["protection"] = json!(0.);
            assert!(behind == draw(effects.clone(), 100.));
            assert!(behind != frames[0]);
        }
    }
    assert!(missing.is_empty(), "Réglages sans effet {missing:?}");
}
