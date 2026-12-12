use super::{text, Settings, View};
use std::sync::Arc;

use wgpu::*;

pub type Target =
    std::sync::Arc<std::sync::Mutex<Option<(Surface<'static>, SurfaceConfiguration)>>>;
struct Text {
    pipeline: RenderPipeline,
    group: BindGroup,
    mask: Texture,
    view: Buffer,
    vertices: Buffer,
    cache: std::cell::RefCell<text::Cache>,
}
pub struct Gpu {
    pub device: Device,
    pub queue: Queue,
    pub target: Target,
    pipeline: RenderPipeline,
    blur: Option<RenderPipeline>,
    blur_group: Option<BindGroup>,
    params: Buffer,
    inputs: [Texture; 3],
    group: BindGroup,
    text: Text,
    pub atlas: Arc<text::Atlas>,
    srgb: bool,
    pub name: String,
    pub alpha: bool,
    pub single_background: bool,
}

impl Gpu {
    /// Choisit un adaptateur capable de présenter sur la vraie surface, ou de rendre hors écran.
    pub fn new(window: Option<super::Window>, view: &View) -> Result<Self, String> {
        let mut errors = Vec::new();
        for backend in [
            #[cfg(windows)]
            Backends::DX12,
            #[cfg(target_os = "macos")]
            Backends::METAL,
            #[cfg(not(target_os = "macos"))]
            Backends::VULKAN,
        ] {
            let instance = Instance::new(&InstanceDescriptor {
                backends: backend,
                ..Default::default()
            });
            let surface = window
                .as_ref()
                .map(|w| super::surface(&instance, w))
                .transpose()?;
            let adapter =
                match pollster::block_on(instance.request_adapter(&RequestAdapterOptions {
                    power_preference: PowerPreference::HighPerformance,
                    compatible_surface: surface.as_ref(),
                    force_fallback_adapter: false,
                })) {
                    Ok(a) => a,
                    Err(e) => {
                        errors.push(e.to_string());
                        continue;
                    }
                };
            let (device, queue) =
                match pollster::block_on(adapter.request_device(&DeviceDescriptor {
                    required_limits:
                        Limits::downlevel_defaults().using_resolution(adapter.limits()),
                    ..Default::default()
                })) {
                    Ok(v) => v,
                    Err(e) => {
                        errors.push(e.to_string());
                        continue;
                    }
                };
            let info = adapter.get_info();
            let name = format!("{} · {:?}", info.name, info.backend);
            #[cfg(windows)]
            eprintln!("wgpu: {name}");
            log::info!(
                "GPU {name}, type={:?}, driver={}, output={:?}, preview={}",
                info.device_type,
                info.driver_info,
                view.size,
                surface.is_some()
            );
            let mut format = TextureFormat::Rgba8Unorm;
            let target = if let Some(s) = surface {
                let mut config = s
                    .get_default_config(&adapter, view.size[0], view.size[1])
                    .ok_or("Surface")?;
                format = s
                    .get_capabilities(&adapter)
                    .formats
                    .into_iter()
                    .find(|f| !f.is_srgb())
                    .unwrap_or(config.format);
                config.format = format;
                log::info!(
                    "surface {format:?}, mode={:?}, alpha={:?}",
                    config.present_mode,
                    config.alpha_mode
                );
                s.configure(&device, &config);
                Some((s, config))
            } else {
                None
            };
            let module = device.create_shader_module(include_wgsl!("scene.wgsl"));
            let mut scene = RenderPipelineDescriptor {
                label: None,
                layout: None,
                vertex: VertexState {
                    module: &module,
                    entry_point: Some("vs"),
                    compilation_options: Default::default(),
                    buffers: &[],
                },
                fragment: Some(FragmentState {
                    module: &module,
                    entry_point: Some("fs"),
                    compilation_options: Default::default(),
                    targets: &[Some(format.into())],
                }),
                primitive: Default::default(),
                depth_stencil: None,
                multisample: Default::default(),
                multiview: None,
                cache: None,
            };
            let pipeline = device.create_render_pipeline(&scene);
            let blur = (cfg!(target_os = "android") && window.is_none()).then(|| {
                scene.fragment.as_mut().unwrap().entry_point = Some("blur_single");
                device.create_render_pipeline(&scene)
            });
            let params = device.create_buffer(&BufferDescriptor {
                label: None,
                size: 112 + 48 * 16 + std::mem::size_of::<text::Uniforms>() as u64,
                usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let text = Self::text(&device, format);
            let (inputs, group, blur_group) = Self::bindings(
                &device,
                &pipeline,
                blur.as_ref(),
                &params,
                &text.mask,
                [[1, 1]; 3],
            );
            let atlas = Arc::new(text::Atlas::default());
            return Ok(Self {
                atlas,
                text,
                device,
                queue,
                target: std::sync::Arc::new(std::sync::Mutex::new(target)),
                pipeline,
                blur,
                blur_group,
                params,
                inputs,
                group,
                srgb: format.is_srgb(),
                alpha: false,
                single_background: false,
                name,
            });
        }
        Err(errors.join(" / "))
    }

    /// Un seul atlas par périphérique et un tampon réutilisé pour tous les rectangles visibles.
    fn text(d: &Device, format: TextureFormat) -> Text {
        let shader = d.create_shader_module(include_wgsl!("text.wgsl"));
        let pipeline=d.create_render_pipeline(&RenderPipelineDescriptor{
            label:Some("V3 text"),layout:None,vertex:VertexState{
                module:&shader,entry_point:Some("vertex"),compilation_options:Default::default(),
                buffers:&[VertexBufferLayout{array_stride:std::mem::size_of::<text::Instance>()as u64,step_mode:VertexStepMode::Instance,attributes:&vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4,3=>Float32x4,4=>Float32x4,5=>Float32x4]}],
            },
            fragment:Some(FragmentState{module:&shader,entry_point:Some("fragment"),compilation_options:Default::default(),
            targets:&[Some(ColorTargetState{format,blend:Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING),write_mask:ColorWrites::ALL})]}),
            primitive:PrimitiveState{topology:PrimitiveTopology::TriangleStrip,..Default::default()},
            depth_stencil:None,multisample:Default::default(),multiview:None,cache:None
        });
        let mask = d.create_texture(&TextureDescriptor {
            label: Some("V3 glyphs"),
            size: Extent3d {
                width: text::SIDE,
                height: text::SIDE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let sampler = d.create_sampler(&SamplerDescriptor {
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            ..Default::default()
        });
        let view = d.create_buffer(&BufferDescriptor {
            label: None,
            size: 48,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let vertices = d.create_buffer(&BufferDescriptor {
            label: None,
            size: 1024 * 1024,
            usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = d.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: view.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(&mask.create_view(&Default::default())),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::Sampler(&sampler),
                },
            ],
        });
        Text {
            pipeline,
            group,
            mask,
            view,
            vertices,
            cache: Default::default(),
        }
    }

    /// L'instantané est immuable durant l'export. Le cache reste indépendant du projet.
    pub fn captions(&mut self, atlas: Arc<text::Atlas>) {
        self.atlas = atlas;
    }

    /// Alloue une paire de textures persistantes aux dimensions des deux sources.
    fn bindings(
        d: &Device,
        p: &RenderPipeline,
        blur: Option<&RenderPipeline>,
        u: &Buffer,
        mask: &Texture,
        sizes: [[u32; 2]; 3],
    ) -> ([Texture; 3], BindGroup, Option<BindGroup>) {
        let inputs = sizes.map(|[width, height]| {
            d.create_texture(&TextureDescriptor {
                label: None,
                size: Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: TextureDimension::D2,
                format: TextureFormat::Rgba8Unorm,
                usage: TextureUsages::COPY_DST | TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
        });
        let views = inputs
            .each_ref()
            .map(|tex| tex.create_view(&Default::default()));
        let filter = d.create_sampler(&SamplerDescriptor {
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            ..Default::default()
        });
        let mask_view = mask.create_view(&Default::default());
        let entries = [
            BindGroupEntry {
                binding: 0,
                resource: u.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: BindingResource::TextureView(&views[0]),
            },
            BindGroupEntry {
                binding: 3,
                resource: BindingResource::Sampler(&filter),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::TextureView(&views[1]),
            },
            BindGroupEntry {
                binding: 4,
                resource: BindingResource::TextureView(&views[2]),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::TextureView(&mask_view),
            },
        ];
        let group = d.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &p.get_bind_group_layout(0),
            entries: &entries,
        });
        let blur_group = blur.map(|pipeline| {
            d.create_bind_group(&BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &entries[..3],
            })
        });
        (inputs, group, blur_group)
    }

    /// Change les textures seulement si les dimensions des nouvelles sources diffèrent.
    pub fn sources(&mut self, sizes: [[u32; 2]; 3]) {
        if self.inputs.each_ref().map(|t| [t.width(), t.height()]) != sizes {
            (self.inputs, self.group, self.blur_group) = Self::bindings(
                &self.device,
                &self.pipeline,
                self.blur.as_ref(),
                &self.params,
                &self.text.mask,
                sizes,
            );
        }
    }

    /// Envoie les octets RGBA natifs à la file GPU.
    pub fn upload(&self, i: usize, bytes: &[u8]) {
        let tex = &self.inputs[i];
        self.queue.write_texture(
            tex.as_image_copy(),
            bytes,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(tex.width() * 4),
                rows_per_image: None,
            },
            tex.size(),
        );
    }

    /// Adapte la swapchain sans recréer les textures des vidéos.
    pub fn resize(&mut self, [width, height]: [u32; 2]) {
        if let Some((s, c)) = self.target.lock().unwrap().as_mut() {
            c.width = width;
            c.height = height;
            s.configure(&self.device, c);
        }
    }

    /// Enregistre exactement la même passe WGSL pour la fenêtre et pour le MP4.
    pub fn draw(
        &self,
        out: &TextureView,
        view: &View,
        settings: &Settings,
        blend: [f32; 4],
        time_ms: f64,
        card: f32,
        fade: f32,
    ) -> Result<CommandEncoder, String> {
        let mut values = settings.values;
        let ratios = self
            .inputs
            .each_ref()
            .map(|t| t.width() as f32 / t.height() as f32);
        values[2][2] = ratios[0];
        values[2][3] = ratios[1];
        let uniforms = [
            view.rect,
            view.clip,
            values[0],
            values[1],
            values[2],
            [
                ratios[2],
                settings.enabled as u8 as f32,
                self.srgb as u8 as f32,
                self.alpha as u8 as f32,
            ],
            blend,
        ];
        self.queue
            .write_buffer(&self.params, 0, bytemuck::cast_slice(&uniforms));
        let (overlay, size, mut quads) = {
            self.text.cache.borrow_mut().frame(
                &self.atlas,
                time_ms,
                card,
                fade,
                self.alpha,
                text::Upload {
                    queue: &self.queue,
                    texture: &self.text.mask,
                },
            )?
        };
        self.queue
            .write_buffer(&self.params, 112, bytemuck::cast_slice(&overlay));
        // Les images sous la teinte doivent aussi participer au flou de la vidéo.
        let mut below = [[0f32; 4]; 48];
        let mut count = 0;
        for q in &mut quads {
            if q[4][0] != -3. {
                continue;
            }
            if self.alpha {
                q[4][0] = -1.;
                continue;
            }
            if count == below.len() {
                return Err("16 images maximum sous le filtre vidéo".into());
            }
            below[count] = [
                (q[0][0] + q[2][0]) / size[0],
                (q[0][1] + q[2][1]) / size[1],
                q[0][2] / size[0],
                q[0][3] / size[1],
            ];
            below[count + 1] = q[1];
            below[count + 2] = q[3];
            count += 3;
        }
        let ratio = view.rect[2] / view.rect[3];
        // La variante hors écran remplace les calques absents par les 25 positions du flou.
        // Conserver la passe générale dès que le cadrage, le masque ou le mélange diffèrent.
        let blur = self
            .blur
            .as_ref()
            .zip(self.blur_group.as_ref())
            .filter(|_| {
                !self.alpha
                    && self.single_background
                    && blend == [0., 1., 1., 1.]
                    && count == 0
                    && overlay[4][0] == 1.
                    && overlay[5][2] == 0.
                    && ratio == ratios[0]
                    && overlay[1][0] == 1.
                    && overlay[1][1] > 0.
            });
        if blur.is_some() {
            let weights = [0.05449, 0.24420, 0.40262, 0.24420, 0.05449];
            let sigma = overlay[1][1];
            for (i, tap) in below[..25].iter_mut().enumerate() {
                let x = (i % 5) as f32 - 2.;
                let y = (i / 5) as f32 - 2.;
                *tap = [
                    (0.8 * x - 0.6 * y) * sigma / (1080. * ratio).min(1920.),
                    (0.6 * x + 0.8 * y) * sigma / (1920. / ratio).min(1080.),
                    weights[i % 5] * weights[i / 5],
                    0.,
                ];
            }
        }
        quads.retain(|q| q[4][0] != -3.);
        self.queue
            .write_buffer(&self.params, 224, bytemuck::cast_slice(&below));
        if !quads.is_empty() {
            let params = [
                view.rect,
                view.clip,
                [size[0], size[1], view.size[0] as f32, view.size[1] as f32],
            ];
            let data = bytemuck::cast_slice(&quads);
            if data.len() as u64 > self.text.vertices.size() {
                return Err("glyph instances".into());
            }
            self.queue
                .write_buffer(&self.text.view, 0, bytemuck::cast_slice(&params));
            self.queue.write_buffer(&self.text.vertices, 0, data);
        }

        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: out,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            if let Some((pipeline, group)) = blur {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, group, &[]);
            } else {
                pass.set_pipeline(&self.pipeline);
                pass.set_bind_group(0, &self.group, &[]);
            }
            pass.draw(0..3, 0..1);
            if !quads.is_empty() {
                pass.set_pipeline(&self.text.pipeline);
                pass.set_bind_group(0, &self.text.group, &[]);
                pass.set_vertex_buffer(0, self.text.vertices.slice(..));
                pass.draw(0..4, 0..quads.len() as u32);
            }
        }
        Ok(encoder)
    }

    /// Présente une image ou reconfigure après une perte de surface.
    pub fn present(
        &mut self,
        view: &View,
        settings: &Settings,
        blend: [f32; 4],
        time_ms: f64,
        fade: f32,
    ) -> Result<bool, String> {
        let target = self.target.lock().unwrap();
        let surface = target.as_ref().ok_or("surfaceDestroyed")?;
        let frame = match surface.0.get_current_texture() {
            Ok(frame) => frame,
            Err(SurfaceError::Lost | SurfaceError::Outdated) => {
                surface.0.configure(&self.device, &surface.1);
                return Ok(false);
            }
            Err(SurfaceError::Timeout) => return Ok(false),
            Err(e) => return Err(e.to_string()),
        };
        let encoder = self.draw(
            &frame.texture.create_view(&Default::default()),
            view,
            settings,
            blend,
            time_ms,
            0.,
            fade,
        )?;
        self.queue.submit([encoder.finish()]);
        frame.present();
        Ok(true)
    }
}
