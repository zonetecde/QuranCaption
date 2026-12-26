//! Une passe par effet actif, intercalée entre les groupes de médias et de glyphes.
use super::*;
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub(in crate::render) struct Effect {
    z: i32,
    code: u32,
    start: f64,
    end: f64,
    speed: f64,
    seed: u32,
    intensity: media::Curve,
    opacity: f32,
    tint: [f32; 3],
    blend: u32,
    protection: f32,
    margin: f32,
    knobs: [f32; 8],
    #[serde(flatten)]
    fades: media::ClipFades,
    #[serde(default)]
    pub(in crate::render) preview: bool,
}

pub(super) type Params = [[f32; 4]; 12];

#[derive(Default)]
pub(super) struct Passes {
    back: Option<Stage>,
    front: Option<Stage>,
    hover: Option<(std::time::Instant, f64)>,
}

struct Stage {
    pipeline: RenderPipeline,
    protect: RenderPipeline,
    size: [u32; 2],
    images: Vec<TextureView>,
    mask: TextureView,
    nature: Option<TextureView>,
    slots: Vec<(Buffer, BindGroup, BindGroup)>,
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
fn nature_texture(gpu: &Gpu) -> TextureView {
    use wgpu::util::{DeviceExt, TextureDataOrder};
    let atlas = image::load_from_memory(include_bytes!("../../../../resources/render/nature.webp"))
        .expect("embedded nature atlas")
        .into_rgba8();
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

impl Stage {
    /// Le masque est une union douce des primitives de sous-titres déjà transformées.
    fn new(d: &Device, format: TextureFormat, size: [u32; 2]) -> Self {
        let module = d.create_shader_module(include_wgsl!("../shaders/screen.wgsl"));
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
        let pipeline = |mask: bool| {
            d.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some("Screen effects"),
                layout: None,
                vertex: VertexState {
                    module: &module,
                    entry_point: Some(if mask { "glyph" } else { "vs" }),
                    compilation_options: Default::default(),
                    buffers: if mask { &layouts } else { &[] },
                },
                fragment: Some(FragmentState {
                    module: &module,
                    entry_point: Some(if mask { "halo" } else { "fs" }),
                    compilation_options: Default::default(),
                    targets: &[Some(ColorTargetState {
                        format: if mask { TextureFormat::R8Unorm } else { format },
                        blend: mask.then_some(BlendState {
                            color: max,
                            alpha: max,
                        }),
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
        };
        Self {
            pipeline: pipeline(false),
            protect: pipeline(true),
            size,
            images: vec![],
            nature: None,
            slots: vec![],
            mask: surface(d, size.map(|v| v.div_ceil(4)), TextureFormat::R8Unorm),
        }
    }

    /// En alternant deux cibles, le dernier effet écrit directement dans la destination.
    fn reserve(
        &mut self,
        gpu: &Gpu,
        size: [u32; 2],
        format: TextureFormat,
        count: usize,
        back: bool,
    ) {
        let d = &gpu.device;
        if self.size != size {
            self.size = size;
            self.images.clear();
            self.slots.clear();
            self.mask = surface(d, size.map(|v| v.div_ceil(4)), TextureFormat::R8Unorm);
        }
        while self.images.len() < count.min(2) {
            self.images.push(surface(d, size, format));
        }
        while self.slots.len() < count {
            let buffer = Gpu::media_params(d, std::mem::size_of::<Params>() as u64);
            let plate = gpu.picture.create_view(&Default::default());
            let entries = [
                BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(&self.images[self.slots.len() % 2]),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::Sampler(&gpu.filter),
                },
                BindGroupEntry {
                    binding: 3,
                    resource: BindingResource::TextureView(&self.mask),
                },
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(if back { &self.mask } else { &plate }),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::TextureView(
                        self.nature.as_ref().unwrap_or(&self.mask),
                    ),
                },
            ];
            let bind = |pipeline: &RenderPipeline, n| {
                d.create_bind_group(&BindGroupDescriptor {
                    label: None,
                    layout: &pipeline.get_bind_group_layout(0),
                    entries: &entries[..n],
                })
            };
            let group = bind(&self.pipeline, entries.len());
            let mask = bind(&self.protect, 1);
            self.slots.push((buffer, group, mask));
        }
    }
}

/// Ouvre une passe de composition sans relire le contenu précédent de la cible.
fn pass<'a>(encoder: &'a mut CommandEncoder, target: &TextureView, clear: Color) -> RenderPass<'a> {
    encoder.begin_render_pass(&RenderPassDescriptor {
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
    })
}

impl Passes {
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
            let t = local / 1000.;
            let opacity = e.opacity * e.fades.at(local, e.end - e.start);
            let strength = e.intensity.at(local);
            if opacity <= 0. || strength <= 0. {
                continue;
            }
            let mut u = Params::default();
            u[3] = [e.code as f32, (t * e.speed) as f32, opacity, e.seed as f32];
            u[4] = [e.tint[0], e.tint[1], e.tint[2], strength];
            u[5].copy_from_slice(&e.knobs[..4]);
            u[6].copy_from_slice(&e.knobs[4..]);
            u[7] = [e.blend as f32, e.protection, e.margin, 0.];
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
        view: &View,
        logical: [f32; 2],
    ) {
        let back = scene.is_none();
        let size = if back {
            [gpu.picture.width(), gpu.picture.height()]
        } else {
            view.size
        };
        let [w, h] = size.map(|x| x as f32);
        let stage = if back {
            &mut self.back
        } else {
            &mut self.front
        };
        if !effects.is_empty() {
            let format = if back {
                TextureFormat::Rgba8Unorm
            } else {
                gpu.format
            };
            let stage = stage.get_or_insert_with(|| Stage::new(&gpu.device, format, size));
            if back
                && stage.nature.is_none()
                && effects.iter().any(|(_, p)| {
                    p[11][0] == 1. && matches!(p[3][2], 22.0..=31.0 | 54.0 | 56.0 | 59.0)
                })
            {
                stage.nature = Some(nature_texture(gpu));
                stage.slots.clear();
            }
            stage.reserve(gpu, size, format, effects.len(), back);
        }
        let mut first = 0;
        let mut from = range.start;
        let mut last_mask = None;
        for i in 0..=effects.len() {
            let target = if i == effects.len() {
                out
            } else {
                &stage.as_ref().unwrap().images[i % 2]
            };
            let mut draw = if i == 0 {
                let mut draw = pass(encoder, target, clear);
                if let Some((pipeline, group)) = scene {
                    draw.set_pipeline(pipeline);
                    draw.set_bind_group(0, group, &[]);
                    draw.draw(0..3, 0..1);
                }
                draw
            } else {
                let stage = stage.as_ref().unwrap();
                let (buffer, group, protect) = &stage.slots[i - 1];
                let (z, mut u) = effects[i - 1];
                u[0] = if back { [0., 0., w, h] } else { view.rect };
                u[1] = if back { [0., 0., w, h] } else { view.clip };
                u[2] = [logical[0], logical[1], w, h];
                u[7][3] = (!back && gpu.srgb) as u8 as f32;
                // Deux effets consécutifs de même marge peuvent partager le masque de cette image.
                let lower = rows.partition_point(|r| r.0 < z);
                let subtitle = rows[..lower].iter().rposition(|r| r.2);
                if subtitle.is_none() {
                    u[7][1] = 0.;
                }
                gpu.queue.write_buffer(buffer, 0, bytemuck::cast_slice(&u));
                let mask_key = (subtitle, u[7][2]);
                if u[7][1] > 0. && last_mask != Some(mask_key) {
                    last_mask = Some(mask_key);
                    let mut mask = pass(encoder, &stage.mask, Color::TRANSPARENT);
                    mask.set_pipeline(&stage.protect);
                    mask.set_bind_group(0, protect, &[]);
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
                let mut draw = pass(encoder, target, clear);
                draw.set_pipeline(&stage.pipeline);
                draw.set_bind_group(0, group, &[]);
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
            first = last;
            from = to;
        }
    }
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
