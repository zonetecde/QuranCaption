//! Une passe par effet actif, intercalée entre les groupes de médias et de glyphes.
use super::*;
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub(in crate::render) struct Effect {
    z: i32,
    code: u32,
    start: f64,
    end: f64,
    speed: media::Curve,
    seed: u32,
    intensity: media::Curve,
    opacity: media::Curve,
    tint: [f32; 3],
    blend: u32,
    protection: media::Curve,
    margin: media::Curve,
    knobs: [media::Curve; 8],
    #[serde(flatten)]
    fades: media::ClipFades,
    #[serde(default)]
    pub(in crate::render) preview: bool,
}

pub(super) type Params = [[f32; 4]; 13];

#[derive(Default)]
pub(super) struct Passes {
    back: Stage,
    front: Stage,
    shader: Option<ShaderModule>,
    dust: Option<(RenderPipeline, Buffer, BindGroup)>,
    hover: Option<(std::time::Instant, f64)>,
}

#[derive(Default)]
struct Stage {
    pipelines: std::collections::HashMap<&'static str, RenderPipeline>,
    size: [u32; 2],
    images: Vec<TextureView>,
    mask: Option<TextureView>,
    nature: Option<TextureView>,
    loading: Option<std::thread::JoinHandle<image::RgbaImage>>,
    slots: Vec<Slot>,
}

struct Slot {
    entry: &'static str,
    buffer: Buffer,
    group: BindGroup,
    mask: Option<BindGroup>,
}

/// Réserve une surface réutilisée jusqu'au prochain changement de dimensions.
fn surface(d: &Device, [width, height]: [u32; 2], format: TextureFormat) -> TextureView {
    d.create_texture(&TextureDescriptor {
        label: Some("Screen layer"),
        size: Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format,
        usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
    .create_view(&Default::default())
}

/// La planche prémultipliée contient quatre niveaux de détail consécutifs,
/// du plus grand au plus petit. Seul un décor végétal déclenche son chargement.
fn nature_texture(gpu: &Gpu, atlas: image::RgbaImage) -> TextureView {
    use wgpu::util::{DeviceExt, TextureDataOrder};
    gpu.device
        .create_texture_with_data(
            &gpu.queue,
            &TextureDescriptor {
                label: Some("Nature"),
                size: Extent3d {
                    width: atlas.width(),
                    height: atlas.width(),
                    depth_or_array_layers: 1,
                },
                mip_level_count: 4,
                sample_count: 1,
                dimension: TextureDimension::D2,
                format: TextureFormat::Rgba8Unorm,
                usage: TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            TextureDataOrder::MipMajor,
            atlas.as_raw(),
        )
        .create_view(&Default::default())
}

// Même ordre que screenCatalogue. Chaque passe est spécialisée à sa première utilisation.
const SCREEN_EFFECTS: [&str; 20] = [
    "fxRain",
    "fxGlass",
    "fxSnow",
    "fxFog",
    "fxDust",
    "fxStars",
    "fxRays",
    "fxBokeh",
    "fxGrain",
    "fxStaticTv",
    "fxVhs",
    "fxGlitch",
    "fxFireflies",
    "fxMeteors",
    "fxLeaves",
    "fxLeak",
    "fxAurora",
    "fxEmbers",
    "fxHeat",
    "fxArchive",
];

/// Le pilote compile seulement la famille effectivement demandée.
pub(super) fn fragment(p: &Params) -> &'static str {
    if p[11][0] == 1. {
        return match p[3][2] as u32 {
            0 => "camera",
            2 | 10 | 12..=21 => "architecture",
            22 => "plants",
            23 => "blossoms",
            24 => "canes",
            25 | 26 | 30 | 31 => "fields",
            27 => "woods",
            28 => "firs",
            29 => "oasis",
            5 | 38 | 39 => "cloudScenes",
            32 | 40 => "polarScenes",
            3 | 4 | 33 | 35 => "skyScenes",
            34 | 36 | 37 => "orbits",
            41..=52 => "shapes",
            53..=59 => "waterScenes",
            60..=64 => "books",
            _ => "rooms",
        };
    }
    if p[8][0] != 0. || p[8][1] != 0. {
        "camera"
    } else if p[3][0] < 0. {
        "backdrop"
    } else {
        SCREEN_EFFECTS
            .get(p[3][0] as usize)
            .copied()
            .unwrap_or("fxRain")
    }
}

/// Les entrées partagent les mêmes paramètres, avec un mélange spécifique au halo et aux poussières.
fn pipeline(
    d: &Device,
    module: &ShaderModule,
    format: TextureFormat,
    entry: &str,
) -> RenderPipeline {
    let mask = entry == "halo";
    let max = BlendComponent {
        src_factor: BlendFactor::One,
        dst_factor: BlendFactor::One,
        operation: BlendOperation::Max,
    };
    let layouts = [VertexBufferLayout {
        array_stride: std::mem::size_of::<text::Instance>() as u64,
        step_mode: VertexStepMode::Instance,
        attributes: &vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4,3=>Float32x4,4=>Float32x4,5=>Float32x4,6=>Float32x4],
    }];
    d.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some(entry),
        layout: None,
        vertex: VertexState {
            module,
            entry_point: Some(if mask { "glyph" } else { "vs" }),
            compilation_options: Default::default(),
            buffers: if mask { &layouts } else { &[] },
        },
        fragment: Some(FragmentState {
            module,
            entry_point: Some(entry),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState {
                format: if mask { TextureFormat::R8Unorm } else { format },
                blend: match entry {
                    "halo" => Some(BlendState {
                        color: max,
                        alpha: max,
                    }),
                    "frontDust" => Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    _ => None,
                },
                write_mask: ColorWrites::ALL,
            })],
        }),
        primitive: PrimitiveState {
            topology: PrimitiveTopology::TriangleStrip,
            ..Default::default()
        },
        depth_stencil: None,
        multisample: Default::default(),
        multiview: None,
        cache: None,
    })
}

impl Stage {
    /// Seules les textures de travail et leurs liaisons dépendent de la taille.
    fn resize(&mut self, size: [u32; 2]) {
        if self.size != size {
            self.size = size;
            self.images.clear();
            self.slots.clear();
            self.mask = None;
        }
    }

    /// En alternant deux cibles, le dernier effet écrit directement dans la destination.
    fn reserve(
        &mut self,
        gpu: &Gpu,
        shader: &ShaderModule,
        effects: &[(i32, Params)],
        rows: &[(i32, u32, bool)],
        back: bool,
    ) {
        let d = &gpu.device;
        let format = if back {
            TextureFormat::Rgba8Unorm
        } else {
            gpu.format
        };
        if self.mask.is_none()
            && effects
                .iter()
                .any(|(z, p)| p[7][1] > 0. && rows.iter().any(|r| r.0 < *z && r.2))
        {
            self.pipelines
                .entry("halo")
                .or_insert_with(|| pipeline(d, shader, format, "halo"));
            self.mask = Some(surface(
                d,
                self.size.map(|v| v.div_ceil(4)),
                TextureFormat::R8Unorm,
            ));
            self.slots.clear();
        }
        while self.images.len() < effects.len().min(2) {
            self.images.push(surface(d, self.size, format));
        }
        for (i, (_, params)) in effects.iter().enumerate() {
            let entry = fragment(params);
            if self.slots.get(i).is_some_and(|s| s.entry == entry) {
                continue;
            }
            // Les groupes implicites de wgpu sont propres à chaque pipeline.
            self.slots.truncate(i);
            let effect = self
                .pipelines
                .entry(entry)
                .or_insert_with(|| pipeline(d, shader, format, entry));
            if let Some(load) = self.loading.take() {
                self.nature = Some(nature_texture(gpu, load.join().expect("nature atlas")));
            }
            let buffer = Gpu::media_params(d, std::mem::size_of::<Params>() as u64);
            let source = &self.images[i % 2];
            let screen = entry.starts_with("fx");
            let entries = [
                BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(source),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::Sampler(&gpu.filter),
                },
                BindGroupEntry {
                    binding: if screen { 3 } else { 4 },
                    resource: BindingResource::TextureView(if screen {
                        self.mask.as_ref().unwrap_or(source)
                    } else if back {
                        source
                    } else {
                        &gpu.picture
                    }),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::TextureView(self.nature.as_ref().unwrap_or(source)),
                },
            ];
            let bind = |pipeline: &RenderPipeline, n| {
                d.create_bind_group(&BindGroupDescriptor {
                    label: None,
                    layout: &pipeline.get_bind_group_layout(0),
                    entries: &entries[..n],
                })
            };
            let count = match entry {
                "backdrop" => 3,
                "plants" | "blossoms" | "canes" | "woods" | "firs" | "oasis" | "fields"
                | "waterScenes" => 5,
                _ => 4,
            };
            let group = bind(effect, count);
            let mask = (screen && self.mask.is_some()).then(|| bind(&self.pipelines["halo"], 1));
            self.slots.push(Slot {
                entry,
                buffer,
                group,
                mask,
            });
        }
    }
}

/// Ouvre une passe de composition sans relire le contenu précédent de la cible.
fn pass<'a>(
    encoder: &'a mut CommandEncoder,
    target: &TextureView,
    clear: Color,
    clip: Option<[u32; 4]>,
) -> RenderPass<'a> {
    let mut draw = encoder.begin_render_pass(&RenderPassDescriptor {
        color_attachments: &[Some(RenderPassColorAttachment {
            view: target,
            depth_slice: None,
            resolve_target: None,
            ops: Operations {
                load: LoadOp::Clear(clear),
                store: StoreOp::Store,
            },
        })],
        ..Default::default()
    });
    if let Some([x, y, w, h]) = clip {
        draw.set_scissor_rect(x, y, w, h);
    }
    draw
}

impl Passes {
    /// Décode l'atlas en parallèle de la préparation du texte et du premier pipeline végétal.
    pub(super) fn prepare_nature(&mut self, kind: u32) {
        if matches!(kind, 22..=31 | 54 | 56 | 59)
            && self.back.nature.is_none()
            && self.back.loading.is_none()
        {
            self.back.slots.clear();
            self.back.loading = Some(std::thread::spawn(|| {
                image::load_from_memory(include_bytes!("../../../../resources/render/nature.webp"))
                    .expect("embedded nature atlas")
                    .into_rgba8()
            }));
        }
    }

    /// La caméra de premier plan peut lire l'ancienne texture même si la fenêtre n'a pas changé.
    pub(super) fn invalidate_picture(&mut self) {
        self.front.slots.clear();
    }

    /// Seule la vignette survolée possède une horloge temporaire hors du montage.
    pub(super) fn prepare(
        &mut self,
        effects: &[Effect],
        ms: f64,
        alpha: bool,
        preview: bool,
    ) -> Vec<(i32, Params)> {
        let hover_ms = if preview && effects.iter().any(|e| e.preview) {
            let (clock, origin) = self
                .hover
                .get_or_insert_with(|| (std::time::Instant::now(), ms));
            *origin + clock.elapsed().as_secs_f64() * 1000.
        } else {
            self.hover = None;
            ms
        };
        if alpha {
            return vec![];
        }
        let mut active = Vec::new();
        for e in effects {
            let hover = preview && e.preview;
            let local = (if hover { hover_ms } else { ms }) - e.start;
            if !hover && (local < 0. || ms >= e.end) {
                continue;
            }
            let t = e.speed.integral(local) / 1000.;
            let opacity = e.opacity.at(local) * e.fades.at(local, e.end - e.start);
            let strength = e.intensity.at(local);
            if opacity <= 0. || strength <= 0. {
                continue;
            }
            let mut u = Params::default();
            u[3] = [e.code as f32, t as f32, opacity, e.seed as f32];
            u[4] = [e.tint[0], e.tint[1], e.tint[2], strength];
            for (i, knob) in e.knobs.iter().enumerate() {
                u[5 + i / 4][i % 4] = knob.at(local);
            }
            u[7] = [e.blend as f32, e.protection.at(local), e.margin.at(local), 0.];
            active.push((e.z, u));
        }
        active.sort_by_key(|e| e.0);
        active
    }

    /// Peint les intervalles en profondeur, avant ou après le filtre de composition.
    pub(super) fn render(
        &mut self,
        gpu: &Gpu,
        encoder: &mut CommandEncoder,
        out: &TextureView,
        clear: Color,
        scene: Option<(&RenderPipeline, &BindGroup)>,
        media: &[(i32, BindGroup)],
        rows: &[(i32, u32, bool)],
        range: std::ops::Range<u32>,
        effects: &[(i32, Params)],
        dust: Option<(usize, Params)>,
        view: &View,
        logical: [f32; 2],
    ) {
        let back = scene.is_none();
        let size = if back {
            [
                gpu.picture.texture().width(),
                gpu.picture.texture().height(),
            ]
        } else {
            view.size
        };
        let [w, h] = size.map(|x| x as f32);
        let stage = if back {
            &mut self.back
        } else {
            &mut self.front
        };
        stage.resize(size);
        if !effects.is_empty() || dust.is_some() {
            let d = &gpu.device;
            let shader = self.shader.get_or_insert_with(|| {
                d.create_shader_module(include_wgsl!("../shaders/screen.wgsl"))
            });
            if !effects.is_empty() {
                stage.reserve(gpu, shader, effects, rows, back);
            }
            if dust.is_some() && self.dust.is_none() {
                let pipeline = pipeline(d, shader, gpu.format, "frontDust");
                let buffer = Gpu::media_params(d, std::mem::size_of::<Params>() as u64);
                let group = d.create_bind_group(&BindGroupDescriptor {
                    label: None,
                    layout: &pipeline.get_bind_group_layout(0),
                    entries: &[BindGroupEntry {
                        binding: 0,
                        resource: buffer.as_entire_binding(),
                    }],
                });
                self.dust = Some((pipeline, buffer, group));
            }
        }
        // Le fond du lecteur correspond à scene.wgsl. Laisser au shader la conversion sRGB.
        let mut clear = clear;
        let clip = (!back && gpu.preview && !gpu.alpha && !gpu.srgb).then(|| {
            clear = Color {
                r: 0.07,
                g: 0.09,
                b: 0.12,
                a: 1.,
            };
            let [x, y, width, height] = view.rect;
            let [left, top, right, bottom] = view.clip;
            let x0 = left.max(x).clamp(0., w) as u32;
            let y0 = top.max(y).clamp(0., h) as u32;
            let x1 = right.min(x + width).ceil().clamp(x0 as f32, w) as u32;
            let y1 = bottom.min(y + height).ceil().clamp(y0 as f32, h) as u32;
            [x0, y0, x1 - x0, y1 - y0]
        });
        let mut first = 0;
        let mut from = range.start;
        let mut last_mask = None;
        for i in 0..=effects.len() {
            // En mode remplacement, le décor recouvre le fond sans lire son contenu.
            if i == 0
                && back
                && effects
                    .first()
                    .is_some_and(|(_, p)| p[11][0] == 1. && p[3][0] == 0.)
            {
                continue;
            }
            let target = if i == effects.len() {
                out
            } else {
                &stage.images[i % 2]
            };
            let mut draw = if i == 0 {
                let mut draw = pass(encoder, target, clear, clip);
                if let Some((pipeline, group)) = scene {
                    draw.set_pipeline(pipeline);
                    draw.set_bind_group(0, group, &[]);
                    draw.draw(0..3, 0..1);
                }
                draw
            } else {
                let slot = &stage.slots[i - 1];
                let (z, mut u) = effects[i - 1];
                u[0] = if back { [0., 0., w, h] } else { view.rect };
                u[1] = if back { [0., 0., w, h] } else { view.clip };
                u[2] = [logical[0], logical[1], w, h];
                u[7][3] = (!back && gpu.srgb) as u8 as f32;
                // Deux effets consécutifs de même marge peuvent partager le masque de cette image.
                let subtitle = if u[7][1] > 0. {
                    rows.iter().rposition(|r| r.0 < z && r.2)
                } else {
                    None
                };
                if subtitle.is_none() {
                    u[7][1] = 0.;
                }
                gpu.queue
                    .write_buffer(&slot.buffer, 0, bytemuck::cast_slice(&u));
                let mask_key = (subtitle, u[7][2]);
                if u[7][1] > 0. && last_mask != Some(mask_key) {
                    last_mask = Some(mask_key);
                    let mut mask = pass(
                        encoder,
                        stage.mask.as_ref().unwrap(),
                        Color::TRANSPARENT,
                        None,
                    );
                    mask.set_pipeline(&stage.pipelines["halo"]);
                    mask.set_bind_group(0, slot.mask.as_ref().unwrap(), &[]);
                    mask.set_vertex_buffer(0, gpu.text.vertices.slice(..));
                    for (n, &(depth, start, subtitle)) in rows.iter().enumerate() {
                        if depth >= z {
                            break;
                        }
                        if subtitle {
                            let end = rows.get(n + 1).map_or(range.end, |r| r.1);
                            if end > start {
                                mask.draw(0..4, start..end);
                            }
                        }
                    }
                }
                let mut draw = pass(encoder, target, clear, clip);
                draw.set_pipeline(&stage.pipelines[slot.entry]);
                draw.set_bind_group(0, &slot.group, &[]);
                draw.draw(0..4, 0..1);
                draw
            };
            let (last, to) = if back
                && effects
                    .get(i)
                    .is_some_and(|(_, p)| p[8][0] != 0. || p[8][1] != 0.)
            {
                (media.len(), range.start)
            } else if let Some((z, _)) = effects.get(i) {
                (
                    media.partition_point(|m| m.0 < *z).max(first),
                    rows.iter()
                        .find(|r| r.0 >= *z)
                        .map_or(range.end, |r| r.1)
                        .clamp(from, range.end),
                )
            } else {
                (media.len(), range.end)
            };
            gpu.paint_layers(&mut draw, &media[first..last], rows, from..to, back);
            if let Some((_, mut u)) = dust.filter(|(index, _)| *index == i) {
                let (pipeline, buffer, group) = self.dust.as_ref().unwrap();
                u[0] = view.rect;
                u[1] = view.clip;
                gpu.queue.write_buffer(buffer, 0, bytemuck::cast_slice(&u));
                draw.set_pipeline(pipeline);
                draw.set_bind_group(0, group, &[]);
                draw.draw(0..4, 0..1);
            }
            first = last;
            from = to;
        }
    }
}

/// Exerce les liaisons de chaque famille, puis change uniquement la définition du fond.
#[cfg(all(test, any(desktop, target_os = "android")))]
#[test]
#[ignore = "Nécessite un adaptateur wgpu"]
fn screen_environment_resizes() {
    use serde_json::json;
    let view = View {
        size: [96, 54],
        rect: [0., 0., 96., 54.],
        clip: [0., 0., 96., 54.],
    };
    let mut gpu = Gpu::new(None, &view).unwrap();
    let target = Gpu::render_texture(&gpu.device, view.size);
    let mut layers = media::Layers::default();
    gpu.preview = true;
    let draw = |gpu: &mut Gpu, layers: &media::Layers| {
        let encoder = gpu.draw(&target, &view, layers, 100., 0.).unwrap();
        gpu.queue.submit([encoder.finish()]);
    };
    for kind in [
        0, 62, 2, 6, 3, 5, 32, 34, 41, 53, 56, 25, 23, 24, 27, 28, 29, 22,
    ] {
        let start = std::time::Instant::now();
        let captions = serde_json::from_value(json!([{
            "start":0,"end":1000,"size":[960,540],"output":[96,54],"rows":[{"id":"global"}],
            "environment":{
                "kind":kind,"pilot":"arabic","mode":if kind == 62 { 0 } else { 2 },"blend":0,"opacity":1,"parallax":0.6,
                "pan_x":0,"pan_y":0,"zoom":1,"edge":0,"edge_blur":0,"blur":0,"brightness":1,
                "tint":[1,0.6,0.2],"follow":1,"depth":1,"light":1,"floor":0,"fog":0.4,
                "dust":0.1,"reflection":0.5,"seed":123,"start":0,"end":1000
            }
        }]))
        .unwrap();
        gpu.captions(Arc::new(gpu.atlas.prepare(captions).unwrap()));
        draw(&mut gpu, &layers);
        if kind == 0 {
            assert!(gpu.effects.shader.is_none());
            layers.has_background = true;
            // Le profil PowerVR doit éviter aussi bien la caméra que le flou des modales.
            gpu.basic_preview = true;
            gpu.backdrop = 4.;
            draw(&mut gpu, &layers);
            assert!(gpu.effects.shader.is_none());
            gpu.basic_preview = false;
            gpu.profile = Some(crate::render::Compatibility {
                effects: false, environment: false, ..Default::default()
            });
            draw(&mut gpu, &layers);
            assert!(gpu.effects.shader.is_none());
            // L'export simple reste possible. Une passe à risque exige le même rendu sur CPU.
            let software = gpu.software;
            gpu.software = false;
            gpu.preview = false;
            gpu.limited_driver = true;
            gpu.profile = None;
            layers.has_background = false;
            draw(&mut gpu, &layers);
            layers.has_background = true;
            let error = gpu.draw(&target, &view, &layers, 100., 0.).unwrap_err();
            assert_eq!(error, super::UNSUPPORTED_EFFECTS);
            assert!(gpu.effects.shader.is_none());
            gpu.software = true;
            draw(&mut gpu, &layers);
            assert!(gpu.effects.shader.is_some());
            assert!(gpu.effects.front.slots.is_empty());
            gpu.backdrop = 0.;
            gpu.software = software;
            gpu.preview = true;
            gpu.limited_driver = false;
        } else if kind == 62 {
            // Le décor désactivé doit toujours masquer le fichier, même s'il est indécodable.
            let mut media: media::ProjectMedia = serde_json::from_value(json!({
                "duration":1,"audios":[],"videos":[{
                    "id":1,"path":std::env::current_exe().unwrap(),"start":0,"end":1,
                    "offset":0,"image":false,"repeat":false,"appearance":{"volume":0,"balance":0}
                }]
            })).unwrap();
            media.resolve(true).unwrap();
            gpu.basic_preview = true;
            assert!(layers.upload(&gpu, &media, 0.1, 3, Default::default()).unwrap());
            assert!(layers.has_background && layers.picture.is_empty());
            gpu.basic_preview = false;
        }
        gpu.device.poll(PollType::Wait).unwrap();
        eprintln!("environment={kind} first frame={:?}", start.elapsed());
    }
    assert!(gpu.effects.front.images.is_empty());
    assert!(gpu.effects.back.mask.is_none());
    assert!(gpu.media_pipeline.is_none() && gpu.overlay_pipeline.is_none());
    let pipeline = gpu.effects.back.pipelines["plants"].clone();
    let nature = gpu.effects.back.nature.clone().unwrap();
    gpu.backdrop = 4.;
    gpu.preview_scale = 0.5;
    draw(&mut gpu, &layers);
    assert_eq!(gpu.picture.texture().width(), 48);
    let group = gpu.effects.front.slots[0].group.clone();
    gpu.preview_scale = 1.;
    draw(&mut gpu, &layers);
    assert_ne!(gpu.effects.front.slots[0].group, group);
    assert_eq!(gpu.picture.texture().width(), 96);
    assert_eq!(gpu.effects.back.pipelines["plants"], pipeline);
    assert_eq!(gpu.effects.back.nature.as_ref(), Some(&nature));
    gpu.device.poll(PollType::Wait).unwrap();
}

/// À 00:00 en pause, seul le calque survolé avance avec ses fondus et ses clés.
#[test]
fn paused_hover_advances_fade_and_intensity() {
    let effect: Effect = serde_json::from_value(serde_json::json!({
        "z": 1, "code": 0, "start": 0, "end": 4000, "speed": 2, "seed": 1,
        "intensity": [{"time": 0, "value": 0}, {"time": 2000, "value": 1}],
        "opacity": 1, "fadeIn": 1000, "tint": [1, 1, 1], "blend": 0,
        "protection": 0, "margin": 0, "knobs": [0, 0, 0, 0, 0, 0, 0, 0], "preview": true
    }))
    .unwrap();
    let mut fixed = effect.clone();
    fixed.preview = false;
    let effects = [effect, fixed];
    let mut passes = Passes::default();
    passes.hover = Some((
        std::time::Instant::now() - std::time::Duration::from_millis(500),
        0.,
    ));
    let active = passes.prepare(&effects, 0., false, true);
    assert_eq!(active.len(), 1);
    let params = active[0].1;
    let seconds = params[3][1] / 2.;
    assert!(seconds >= 0.5);
    assert_eq!(params[3][2], seconds.min(1.));
    assert_eq!(params[4][3], (seconds / 2.).min(1.));
    assert!(passes.prepare(&effects, 0., false, false).is_empty());
}

/// Les paramètres évoluent en temps local, même après un saut arrière ou une pause de la vitesse.
#[test]
fn keyed_screen_parameters() {
    let effect: Effect = serde_json::from_value(serde_json::json!({
        "z": 1, "code": 0, "start": 1000, "end": 5000, "seed": 1,
        "speed": [{"time": 0, "value": 2}, {"time": 2000, "value": 0}],
        "intensity": 1, "opacity": [{"time": 0, "value": 0}, {"time": 2000, "value": 1}],
        "tint": [1, 1, 1], "blend": 0, "protection": 0, "margin": 0,
        "knobs": [[{"time": 0, "value": 1}, {"time": 2000, "value": 0}], 0, 0, 0, 0, 0, 0, 0]
    })).unwrap();
    let mut passes = Passes::default();
    let effects = [effect];
    assert_eq!(passes.prepare(&effects, 4000., false, false)[0].1[3][1], 2.);
    let u = passes.prepare(&effects, 2000., false, false)[0].1;
    assert_eq!(u[3][1], 1.5);
    assert_eq!(u[3][2], 0.5);
    assert_eq!(u[5][0], 0.5);
}
