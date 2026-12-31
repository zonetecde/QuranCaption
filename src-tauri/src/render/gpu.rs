pub(super) mod diagnostics;
pub(super) mod screen;
use super::{media, motion, text, View};
use std::sync::Arc;

use wgpu::*;

/// Choix du périphérique de composition, indépendant du codec FFmpeg.
#[derive(Clone, Copy, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Renderer {
    #[default]
    Auto,
    Gpu,
    Integrated,
    Cpu,
    #[cfg(any(test, target_os = "android"))]
    #[serde(skip)]
    Gles,
    #[cfg(any(test, target_os = "android"))]
    #[serde(skip)]
    PreferGles,
}

/// En reprise automatique, essayer GLES puis Vulkan logiciel avant de retenter Vulkan matériel.
#[cfg(any(test, target_os = "android"))]
fn android_candidates(
    renderer: Renderer,
    profile: super::Compatibility,
    preview_gl: bool,
    warming: bool,
) -> impl Iterator<Item = (Backends, bool)> {
    let vulkan = (Backends::VULKAN, false);
    let gles = (Backends::GL, false);
    let cpu = (Backends::VULKAN, true);
    let order = if renderer == Renderer::PreferGles {
        [gles, cpu, vulkan]
    } else {
        [vulkan, gles, cpu]
    };
    order.into_iter().filter(move |&(backend, software)| {
        if backend == Backends::GL {
            // Un choix CPU antérieur à l’interdiction de Vulkan doit encore pouvoir ouvrir GLES.
            profile.allow_gles
                && !profile.basic
                && !warming
                && (renderer != Renderer::Cpu || !profile.allow_vulkan)
        } else if software {
            profile.allow_vulkan
                && matches!(
                    renderer,
                    Renderer::Auto | Renderer::PreferGles | Renderer::Cpu
                )
        } else {
            profile.allow_vulkan
                && !preview_gl
                && !matches!(renderer, Renderer::Cpu | Renderer::Gles)
        }
    })
}

/// Le seul calcul Android, la conversion YUV, utilise des groupes de 8 × 16 × 1.
#[cfg(any(test, target_os = "android"))]
fn android_workgroups(limits: &mut Limits) {
    limits.max_compute_workgroup_size_x = 8;
    limits.max_compute_workgroup_size_y = 16;
    limits.max_compute_workgroup_size_z = 1;
    limits.max_compute_invocations_per_workgroup = 128;
}

/// Metal ne renseigne ni le fabricant ni le modèle PCI dans wgpu 26.
#[cfg(any(test, target_os = "macos"))]
fn intel_gpu(info: &AdapterInfo) -> bool {
    info.device_type == DeviceType::IntegratedGpu && info.name.starts_with("Intel")
}

/// Évite la Radeon Pro 560 dès le préchauffage, avant la création des pipelines.
#[cfg(any(test, all(target_os = "macos", target_arch = "x86_64")))]
fn prefer_intel(renderer: Renderer, devices: &[AdapterInfo]) -> bool {
    renderer == Renderer::Integrated
        || devices.iter().any(|info| {
            let name = info.name.strip_prefix("AMD ").unwrap_or(&info.name);
            name == "Radeon Pro 560" || name.starts_with("Radeon Pro 560 ")
        })
}

/// Ne confie pas la première image à la Radeon si l’écran refuse la puce intégrée.
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
fn metal_adapter(
    instance: &Instance,
    surface: Option<&Surface<'_>>,
    renderer: Renderer,
) -> Result<Option<Adapter>, String> {
    let adapters = instance.enumerate_adapters(Backends::METAL);
    let devices: Vec<_> = adapters.iter().map(Adapter::get_info).collect();
    for info in &devices {
        log::info!("Metal candidate: {} ({:?}), mode={renderer:?}", info.name, info.device_type);
    }
    if !prefer_intel(renderer, &devices) {
        return Ok(None);
    }
    if let Some(index) = devices.iter().position(intel_gpu) {
        let adapter = &adapters[index];
        if surface.is_none_or(|s| adapter.is_surface_supported(s)) {
            log::info!("Metal selected Intel: {}, mode={renderer:?}", devices[index].name);
            return Ok(Some(adapter.clone()));
        }
    } else if renderer != Renderer::Integrated {
        // Les Mac de bureau dépourvus de seconde puce conservent leur sélection normale.
        let model = std::process::Command::new("/usr/sbin/sysctl")
            .args(["-n", "hw.model"])
            .output();
        if model.is_ok_and(|m| m.status.success() && !m.stdout.starts_with(b"MacBookPro")) {
            return Ok(None);
        }
    }
    log::error!("Metal: Intel GPU unavailable for this surface, mode={renderer:?}");
    Err("Metal: Intel GPU unavailable".into())
}

/// Renvoie le nom réel du GPU intégré que l’utilisateur peut sélectionner sur ce Mac.
#[cfg(target_os = "macos")]
pub(super) fn intel_name() -> Option<String> {
    if !cfg!(target_arch = "x86_64") {
        return None;
    }
    instance(Backends::METAL)
        .enumerate_adapters(Backends::METAL)
        .iter()
        .map(Adapter::get_info)
        .find(intel_gpu)
        .map(|info| info.name)
}

/// Ne proposer le mode logiciel que si le système fournit un adaptateur compatible.
pub(super) fn cpu_available() -> bool {
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        software_backends().iter().any(|&backends| {
            instance(backends)
                .enumerate_adapters(backends)
                .iter()
                .any(|a| a.get_info().device_type == DeviceType::Cpu)
        })
    })
}

/// Charge le WARP redistribuable avant Direct3D. Sur les anciens Windows, le pilote
/// intégré peut perdre le périphérique dès la première passe de texte.
fn instance(backends: Backends) -> Instance {
    #[cfg(all(windows, target_arch = "x86_64"))]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
        static WARP: std::sync::Once = std::sync::Once::new();
        WARP.call_once(|| {
            // Tauri réécrit les ressources de target/debug à chaque compilation. Une DLL
            // chargée y bloquerait les tests parallèles tant que l’éditeur reste ouvert.
            #[cfg(debug_assertions)]
            let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
            #[cfg(not(debug_assertions))]
            let Ok(exe) = std::env::current_exe() else { return };
            #[cfg(not(debug_assertions))]
            let Some(root) = exe.parent() else { return };
            let dll = root.join("resources/warp/d3d10warp.dll");
            let wide: Vec<_> = dll.as_os_str().encode_wide().chain([0]).collect();
            // Chemin absolu terminé par zéro. Garder le module chargé tant que wgpu vit.
            // Si Windows le refuse, Direct3D essaiera son propre pilote.
            unsafe {
                let module = LoadLibraryExW(
                    wide.as_ptr(),
                    std::ptr::null_mut(),
                    LOAD_LIBRARY_SEARCH_SYSTEM32,
                );
                diagnostics::WARP_LOADED.store(!module.is_null(), std::sync::atomic::Ordering::Release);
            }
        });
    }
    Instance::new(&InstanceDescriptor {
        backends,
        ..Default::default()
    })
}

/// WARP sous Windows, ou le pilote Vulkan logiciel installé par le système.
fn software_backends() -> &'static [Backends] {
    #[cfg(target_os = "android")]
    if !super::compatibility().allow_vulkan {
        return &[];
    }
    &[
        #[cfg(windows)]
        Backends::DX12,
        #[cfg(not(target_os = "macos"))]
        Backends::VULKAN,
    ]
}

pub(super) const UNSUPPORTED_EFFECTS: &str = "GPU_EFFECTS_UNSUPPORTED";

/// Réserver la seconde tentative aux erreurs du moteur graphique.
pub(super) fn recoverable(error: &str) -> bool {
    matches!(error.lines().next(), Some("GPU_DEVICE_LOST" | "GPU_SURFACE_ERROR" | "GPU_SUBMISSION_TIMEOUT"))
        || error.starts_with("Render panic: rust_panic at wgpu/")
        || error.starts_with("Render panic: rust_panic at gpu")
}

pub type Target =
    std::sync::Arc<std::sync::Mutex<Option<(Surface<'static>, SurfaceConfiguration)>>>;
struct Text {
    back: (RenderPipeline, Buffer, BindGroup),
    pipeline: RenderPipeline,
    group: BindGroup,
    mask: Texture,
    view: Buffer,
    vertices: Buffer,
    cache: std::cell::RefCell<text::Cache>,
}
// Un seul jeu de programmes en attente. Aucun média, atlas, tampon ou fenêtre du projet.
struct Programs {
    instance: Instance,
    adapter: Adapter,
    device: Device,
    queue: Queue,
    lost: Arc<std::sync::atomic::AtomicBool>,
    format: TextureFormat,
    pipeline: RenderPipeline,
    text: (RenderPipeline, RenderPipeline),
    media: Option<(RenderPipeline, BindGroupLayout)>,
    overlay: Option<(RenderPipeline, BindGroupLayout)>,
}

type Idle = Option<(std::time::Instant, Renderer, Programs)>;
static IDLE: std::sync::Mutex<Idle> = std::sync::Mutex::new(None);

pub struct Gpu {
    instance: Instance,
    adapter: Adapter,
    #[cfg(target_os = "linux")]
    pub frame: Vec<u8>,
    pub software: bool,
    pub(super) lost: Arc<std::sync::atomic::AtomicBool>,
    #[cfg(target_os = "linux")]
    pub readback: Option<(Texture, Buffer)>,
    pub device: Device,
    pub queue: Queue,
    pub target: Target,
    pipeline: RenderPipeline,
    blur: Option<RenderPipeline>,
    blur_group: Option<BindGroup>,
    params: Buffer,
    picture: TextureView,
    format: TextureFormat,
    effects: screen::Passes,
    filter: Sampler,
    media_pipeline: Option<(RenderPipeline, BindGroupLayout)>,
    overlay_pipeline: Option<(RenderPipeline, BindGroupLayout)>,
    media_params: Buffer,
    group: BindGroup,
    text: Text,
    pub atlas: Arc<text::Atlas>,
    srgb: bool,
    pub name: String,
    pub alpha: bool,
    pub preview: bool,
    pub(super) basic_preview: bool,
    pub(super) diagnostics: Option<super::diagnostics::Capture>,
    #[cfg(any(test, target_os = "android"))]
    limited_driver: bool,
    pub(super) profile: Option<super::Compatibility>,
    pub preview_scale: f32,
    pub backdrop: f32,
}

impl Gpu {
    /// Le mode de compatibilité concerne uniquement l'aperçu, jamais l'encodeur.
    #[cfg(target_os = "android")]
    pub(super) fn compatible_preview(renderer: Renderer) -> bool {
        let profile = super::compatibility();
        profile.allow_gles
            && !super::limited_driver()
            && (!profile.allow_vulkan
                || renderer != Renderer::Cpu
                    && matches!(super::android_preview_mode(None, None), Ok(1 | 2)))
    }

    /// Les tests de composition sans préférence utilisent la sélection automatique.
    #[cfg(test)]
    pub fn new(window: Option<super::Window>, view: &View) -> Result<Self, String> {
        Self::with_renderer(window, view, Renderer::Auto)
    }

    /// Expire le périphérique inutilisé, y compris après une ouverture annulée.
    fn keep(slot: &mut Idle, renderer: Renderer, programs: Programs) {
        let since = std::time::Instant::now();
        *slot = Some((since, renderer, programs));
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(45)).await;
            let expired = IDLE.lock().unwrap().take_if(|p| p.0 == since);
            drop(expired);
        });
    }

    /// Compile sans fenêtre pendant la lecture du projet. Une erreur laisse la voie normale disponible.
    pub(super) fn warm(renderer: Renderer) {
        #[cfg(target_os = "android")]
        if Self::compatible_preview(renderer) {
            // EGL choisit sa configuration à partir de la fenêtre Android réelle.
            return;
        }
        let mut idle = IDLE.lock().unwrap();
        if idle.as_ref().is_some_and(|p| p.1 == renderer) {
            return;
        }
        if let Ok((programs, _, _)) = super::catch_render(|| {
            diagnostics::begin(renderer);
            Self::compile(None, [1, 1], renderer, true)
        }) {
            Self::keep(&mut idle, renderer, programs);
        }
    }

    /// Ne réutilise que les programmes d'un lecteur arrêté sans erreur.
    pub(super) fn recycle(self, renderer: Renderer) {
        if self.check_device().is_err() {
            return;
        }
        let programs = Programs {
            instance: self.instance,
            adapter: self.adapter,
            device: self.device,
            queue: self.queue,
            lost: self.lost,
            format: self.format,
            pipeline: self.pipeline,
            text: (self.text.pipeline, self.text.back.0),
            media: self.media_pipeline,
            overlay: self.overlay_pipeline,
        };
        Self::keep(&mut IDLE.lock().unwrap(), renderer, programs);
    }

    /// Chaque fenêtre garde sa surface et ses ressources de dessin propres.
    pub(super) fn with_renderer(
        window: Option<super::Window>,
        view: &View,
        renderer: Renderer,
    ) -> Result<Self, String> {
        diagnostics::begin(renderer);
        if let Some(_window) = window.as_ref() {
            let cached = IDLE.lock().unwrap().take();
            #[cfg(target_os = "android")]
            let cached = cached.filter(|(_, _, programs)| {
                (programs.adapter.get_info().backend == Backend::Gl)
                    == Self::compatible_preview(renderer)
            });
            if let Some((_, mode, programs)) = cached {
                if mode == renderer && !programs.lost.load(std::sync::atomic::Ordering::Acquire) {
                    diagnostics::selected(&programs.device, &programs.adapter.get_info());
                    let gpu = Self::assemble(programs, Target::default(), None, true);
                    #[cfg(not(target_os = "linux"))]
                    if gpu.reattach(_window.clone(), view.size).is_ok() {
                        return Ok(gpu);
                    }
                    #[cfg(target_os = "linux")]
                    return Ok(gpu);
                }
            }
        }
        let preview = window.is_some();
        let (programs, target, blur) = Self::compile(window, view.size, renderer, preview)?;
        Ok(Self::assemble(programs, target, blur, preview))
    }

    /// Choisit un adaptateur compatible et compile les passes communes une seule fois.
    fn compile(
        window: Option<super::Window>,
        size: [u32; 2],
        renderer: Renderer,
        preview: bool,
    ) -> Result<(Programs, Target, Option<RenderPipeline>), String> {
        let mut errors = Vec::new();
        #[cfg(target_os = "android")]
        let candidates = android_candidates(
            renderer,
            super::compatibility(),
            preview && Self::compatible_preview(renderer),
            preview && window.is_none(),
        );
        #[cfg(not(target_os = "android"))]
        let candidates = [
            #[cfg(windows)]
            Backends::DX12,
            #[cfg(target_os = "macos")]
            Backends::METAL,
            #[cfg(not(target_os = "macos"))]
            Backends::VULKAN,
        ]
        .into_iter()
        .map(|b| (b, false))
        .chain(software_backends().iter().map(|&b| (b, true)))
        .filter(|&(_, cpu)| renderer == Renderer::Auto || cpu == (renderer == Renderer::Cpu));
        for (backend, force_fallback_adapter) in candidates {
            let instance = instance(backend);
            #[cfg(target_os = "linux")]
            let surface: Option<Surface<'static>> = None;
            #[cfg(not(target_os = "linux"))]
            let surface = match window
                .as_ref()
                .map(|w| super::surface(&instance, w))
                .transpose()
            {
                Ok(surface) => surface,
                Err(e) => {
                    errors.push(e);
                    continue;
                }
            };
            #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
            let preferred = metal_adapter(&instance, surface.as_ref(), renderer)?;
            #[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
            let preferred: Option<Adapter> = None;
            let adapter = if let Some(adapter) = preferred {
                adapter
            } else {
                match pollster::block_on(instance.request_adapter(&RequestAdapterOptions {
                    power_preference: PowerPreference::HighPerformance,
                    compatible_surface: surface.as_ref(),
                    force_fallback_adapter,
                })) {
                    Ok(a) => a,
                    Err(e) => {
                        errors.push(e.to_string());
                        continue;
                    }
                }
            };
            let info = adapter.get_info();
            if (info.device_type == DeviceType::Cpu) != force_fallback_adapter {
                errors.push(format!("Incompatible adapter: {:?}", info.device_type));
                continue;
            }
            let mut required_limits = Limits::downlevel_defaults().using_resolution(adapter.limits());
            #[cfg(target_os = "android")]
            android_workgroups(&mut required_limits);
            #[cfg(target_os = "android")]
            if info.backend == Backend::Gl {
                // L'aperçu n'utilise pas les tampons de stockage de l'export YUV.
                // Le shader de texte transmet 49 composantes, au-delà du profil WebGL2.
                required_limits.max_storage_textures_per_shader_stage = 0;
                required_limits.max_storage_buffers_per_shader_stage = 0;
                required_limits.max_inter_stage_shader_components = 49;
                required_limits = required_limits.using_alignment(adapter.limits());
            }
            if force_fallback_adapter {
                // WARP récent annonce un niveau de liaison que wgpu 26 traite comme minimal.
                // Aucune texture de stockage, un seul tampon pour la conversion YUV.
                required_limits.max_storage_textures_per_shader_stage = 0;
                required_limits.max_storage_buffers_per_shader_stage = 1;
            }
            let (device, queue) =
                match pollster::block_on(adapter.request_device(&DeviceDescriptor {
                    required_limits,
                    // Vulkan réserve sinon des blocs initiaux de 128 Mio par type de mémoire.
                    #[cfg(target_os = "android")]
                    memory_hints: MemoryHints::MemoryUsage,
                    ..Default::default()
                })) {
                    Ok(v) => v,
                    Err(e) => {
                        errors.push(e.to_string());
                        continue;
                    }
                };
            let lost = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let signal = lost.clone();
            device.set_device_lost_callback(move |reason, message| {
                if reason == DeviceLostReason::Destroyed {
                    return;
                }
                log::warn!("Graphics device lost: {message}");
                signal.store(true, std::sync::atomic::Ordering::Release);
            });
            diagnostics::selected(&device, &info);
            let name = format!("{} · {:?}", info.name, info.backend);
            #[cfg(desktop)]
            eprintln!("wgpu: {name}, type={:?}", info.device_type);
            if preview && info.device_type == DeviceType::Cpu {
                log::warn!(target: "native_preview", "Software rendering: {name}");
            }
            log::info!(
                "GPU {name}, type={:?}, driver={}, output={:?}, preview={}",
                info.device_type,
                info.driver_info,
                size,
                preview
            );
            // Sans surface, anticiper le format courant et le vérifier au rattachement.
            let mut format = if preview && cfg!(any(windows, target_os = "macos")) {
                TextureFormat::Bgra8Unorm
            } else {
                TextureFormat::Rgba8Unorm
            };
            let target = if let Some(s) = surface {
                let Some(mut config) = s.get_default_config(&adapter, size[0], size[1])
                else {
                    errors.push("Surface".to_string());
                    continue;
                };
                format = s
                    .get_capabilities(&adapter)
                    .formats
                    .into_iter()
                    .find(|f| !f.is_srgb())
                    .unwrap_or(config.format);
                config.format = format;
                #[cfg(target_os = "android")]
                {
                    config.desired_maximum_frame_latency = 1;
                }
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
            let module = device.create_shader_module(include_wgsl!("shaders/scene.wgsl"));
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
            let blur = (cfg!(target_os = "android") && !preview).then(|| {
                scene.fragment.as_mut().unwrap().entry_point = Some("blur_single");
                device.create_render_pipeline(&scene)
            });
            let programs = Programs {
                instance,
                adapter,
                text: Self::text_pipelines(&device, format),
                device,
                queue,
                lost,
                format,
                pipeline,
                media: None,
                overlay: None,
            };
            #[cfg(target_os = "android")]
            if !force_fallback_adapter {
                crate::render::record_adapter(&info);
            }
            return Ok((programs, Arc::new(std::sync::Mutex::new(target)), blur));
        }
        Err(format!("Renderer {renderer:?}: {}", errors.join(" / ")))
    }

    /// Crée les tampons et textures indépendants des programmes réutilisables.
    fn assemble(
        programs: Programs,
        target: Target,
        blur: Option<RenderPipeline>,
        preview: bool,
    ) -> Self {
        let Programs {
            instance, adapter, device, queue, lost, format, pipeline, text, media, overlay,
        } = programs;
        let info = adapter.get_info();
        let name = format!("{} · {:?}", info.name, info.backend);
        let params = device.create_buffer(&BufferDescriptor {
            label: None,
            size: 48 + 25 * 16 + std::mem::size_of::<text::Uniforms>() as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let text = Self::text(&device, text);
        let picture = Self::render_texture(&device, [1, 1]);
        let filter = device.create_sampler(&SamplerDescriptor {
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            mipmap_filter: FilterMode::Linear,
            ..Default::default()
        });
        let media_params = Self::media_params(&device, 256);
        let (group, blur_group) = Self::bindings(
            &device,
            &pipeline,
            blur.as_ref(),
            &params,
            &picture,
            &filter,
        );
        let atlas = Arc::new(text::Atlas::default());
        Self {
            #[cfg(target_os = "linux")]
            frame: Vec::new(),
            software: info.device_type == DeviceType::Cpu,
            lost,
            #[cfg(target_os = "linux")]
            readback: None,
            atlas,
            text,
            device,
            queue,
            target,
            pipeline,
            blur,
            blur_group,
            params,
            picture,
            instance,
            adapter,
            format,
            effects: Default::default(),
            filter,
            media_pipeline: media,
            overlay_pipeline: overlay,
            media_params,
            group,
            srgb: format.is_srgb(),
            alpha: false,
            preview,
            profile: preview.then(super::compatibility),
            #[cfg(any(test, target_os = "android"))]
            limited_driver: super::compatibility().basic,
            #[cfg(target_os = "android")]
            basic_preview: preview && super::basic_preview(),
            #[cfg(not(target_os = "android"))]
            basic_preview: false,
            diagnostics: None,
            preview_scale: 1.,
            backdrop: 0.,
            name,
        }
    }

    /// Rend au pilote les textures et pipelines inutilisés en cas de pression mémoire.
    #[cfg(target_os = "android")]
    pub(super) fn release_effects(&mut self) {
        self.effects = Default::default();
    }

    /// Une perte asynchrone peut précéder la présentation ou la lecture d’une trame.
    pub(super) fn check_device(&self) -> Result<(), String> {
        if self.lost.load(std::sync::atomic::Ordering::Acquire) {
            return Err("GPU_DEVICE_LOST".into());
        }
        Ok(())
    }

    /// Partage les programmes de texte lorsque les formats coïncident.
    fn text_pipelines(d: &Device, format: TextureFormat) -> (RenderPipeline, RenderPipeline) {
        let shader = d.create_shader_module(include_wgsl!("shaders/text.wgsl"));
        let text_pipeline = |format| {
            d.create_render_pipeline(&RenderPipelineDescriptor{
            label:Some("Caption text"),layout:None,vertex:VertexState{
                module:&shader,entry_point:Some("vertex"),compilation_options:Default::default(),
                buffers:&[VertexBufferLayout{array_stride:std::mem::size_of::<text::Instance>()as u64,step_mode:VertexStepMode::Instance,attributes:&vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4,3=>Float32x4,4=>Float32x4,5=>Float32x4,6=>Float32x4,7=>Float32x4,8=>Float32x4,9=>Float32x4,10=>Float32x4,11=>Float32x4,12=>Float32x4,13=>Float32x4,14=>Float32x4]}],
            },
            fragment:Some(FragmentState{module:&shader,entry_point:Some("fragment"),compilation_options:Default::default(),
            targets:&[Some(ColorTargetState{format,blend:Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING),write_mask:ColorWrites::ALL})]}),
            primitive:PrimitiveState{topology:PrimitiveTopology::TriangleStrip,..Default::default()},
            depth_stencil:None,multisample:Default::default(),multiview:None,cache:None
        })
        };
        let pipeline = text_pipeline(format);
        let back = if format == TextureFormat::Rgba8Unorm {
            pipeline.clone()
        } else {
            text_pipeline(TextureFormat::Rgba8Unorm)
        };
        (pipeline, back)
    }

    /// Un atlas par lecteur et un tampon réutilisé pour tous les rectangles visibles.
    fn text(d: &Device, (pipeline, back): (RenderPipeline, RenderPipeline)) -> Text {
        let mask = d.create_texture(&TextureDescriptor {
            label: Some("Caption glyphs"),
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
        let vertices = d.create_buffer(&BufferDescriptor {
            label: None,
            size: 1024 * 1536,
            usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bindings = |pipeline: RenderPipeline| {
            let view = d.create_buffer(&BufferDescriptor {
                label: None,
                size: 48,
                usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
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
                        resource: BindingResource::TextureView(
                            &mask.create_view(&Default::default()),
                        ),
                    },
                    BindGroupEntry {
                        binding: 2,
                        resource: BindingResource::Sampler(&sampler),
                    },
                ],
            });
            (pipeline, view, group)
        };
        let (pipeline, view, group) = bindings(pipeline);
        Text {
            back: bindings(back),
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

    /// Lie la composition vidéo aux passes de finition.
    fn bindings(
        d: &Device,
        p: &RenderPipeline,
        blur: Option<&RenderPipeline>,
        u: &Buffer,
        picture: &TextureView,
        filter: &Sampler,
    ) -> (BindGroup, Option<BindGroup>) {
        let entries = [
            BindGroupEntry {
                binding: 0,
                resource: u.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: BindingResource::TextureView(picture),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::Sampler(filter),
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
                entries: &entries,
            })
        });
        (group, blur_group)
    }

    /// Prépare la composition et ses liaisons au premier média visible de cet étage.
    fn media_pipeline(
        d: &Device,
        format: TextureFormat,
        entry: &str,
    ) -> (RenderPipeline, BindGroupLayout) {
        let shader = d.create_shader_module(include_wgsl!("shaders/media.wgsl"));
        let pipeline = d.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("video tracks"),
            layout: None,
            vertex: VertexState {
                module: &shader,
                entry_point: Some("vs"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(FragmentState {
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                targets: &[Some(ColorTargetState {
                    format,
                    blend: Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    write_mask: ColorWrites::ALL,
                })],
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });
        let layout = pipeline.get_bind_group_layout(0);
        (pipeline, layout)
    }

    /// Réserve un tampon réutilisable aligné pour les paramètres des pistes.
    fn media_params(d: &Device, size: u64) -> Buffer {
        d.create_buffer(&BufferDescriptor {
            label: Some("video track parameters"),
            size,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        })
    }

    /// Réserve la surface intermédiaire dans le repère du projet.
    fn render_texture(d: &Device, [width, height]: [u32; 2]) -> TextureView {
        d.create_texture(&TextureDescriptor {
            label: Some("video composition"),
            size: Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        })
        .create_view(&Default::default())
    }

    /// Crée une texture pour le décodeur actif. Une source trop grande produit une erreur lisible.
    pub fn source(&self, [width, height]: [u32; 2]) -> Result<Texture, String> {
        let limit = self.device.limits().max_texture_dimension_2d;
        if width > limit || height > limit {
            log::error!("Video compositor: {width}x{height} exceeds {limit} pixels");
            return Err("MULTITRACK_RESOURCE_LIMIT".into());
        }
        Ok(self.device.create_texture(&TextureDescriptor {
            label: Some("video source"),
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
        }))
    }

    /// Envoie les octets RGBA natifs à la file GPU.
    pub fn upload(&self, tex: &Texture, bytes: &[u8]) {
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

    /// Intercale les médias entre les plages contiguës de glyphes, de part et d’autre du filtre.
    fn paint_layers(
        &self,
        pass: &mut RenderPass<'_>,
        media: &[(i32, BindGroup)],
        offsets: &[(i32, u32, bool)],
        range: std::ops::Range<u32>,
        back: bool,
    ) {
        let (text, group, video) = if back {
            (&self.text.back.0, &self.text.back.2, &self.media_pipeline)
        } else {
            (
                &self.text.pipeline,
                &self.text.group,
                &self.overlay_pipeline,
            )
        };
        let mut start = range.start;
        let mut rows = offsets.iter().peekable();
        for (z, image) in media
            .iter()
            .map(|(z, g)| (*z, Some(g)))
            .chain([(i32::MAX, None)])
        {
            while rows.peek().is_some_and(|(depth, _, _)| *depth <= z) {
                rows.next();
            }
            let end = rows
                .peek()
                .map_or(range.end, |(_, offset, _)| (*offset).min(range.end));
            if end > start {
                pass.set_pipeline(text);
                pass.set_bind_group(0, group, &[]);
                pass.set_vertex_buffer(0, self.text.vertices.slice(..));
                pass.draw(0..4, start..end);
                start = end;
            }
            if let (Some(image), Some((pipeline, _))) = (image, video) {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, image, &[]);
                pass.draw(0..3, 0..1);
            }
        }
    }

    /// Assemble le fond et réserve les médias à intercaler entre les calques de texte.
    fn compose(
        &mut self,
        view: &View,
        layers: &media::Layers,
        logical: [f32; 2],
        split: u32,
        environment: bool,
        foreground: motion::Pose,
        mut geometry: Option<&mut text::FrameGeometry>,
    ) -> Result<(Vec<(i32, BindGroup)>, Vec<(i32, BindGroup)>), String> {
        let [width, height] = [view.rect[2], view.rect[3]].map(|size| size.ceil().max(1.));
        let limits = self.device.limits();
        let limit = limits.max_texture_dimension_2d as f32;
        // Ne jamais sous-échantillonner le texte ou les décorations placés sous le filtre.
        let mut scale = (limit / width.max(height)).min(1.);
        if self.preview && (environment || cfg!(target_os = "android")) && split == 0 {
            scale = scale.min(self.preview_scale);
        }
        let size = [
            (width * scale).ceil() as u32,
            (height * scale).ceil() as u32,
        ];
        let picture = self.picture.texture();
        if [picture.width(), picture.height()] != size {
            self.effects.invalidate_picture();
            self.picture = Self::render_texture(&self.device, size);
            (self.group, self.blur_group) = Self::bindings(
                &self.device,
                &self.pipeline,
                self.blur.as_ref(),
                &self.params,
                &self.picture,
                &self.filter,
            );
        }
        const BYTES: usize = 21 * 16;
        let stride = BYTES.next_multiple_of(limits.min_uniform_buffer_offset_alignment as usize);
        let count = layers.picture.len();
        let total = stride * count;
        if total as u64 > limits.max_buffer_size {
            log::error!("Video compositor: GPU parameter buffer limit");
            return Err("MULTITRACK_RESOURCE_LIMIT".into());
        }
        if total as u64 > self.media_params.size() {
            self.media_params = Self::media_params(&self.device, total as u64);
        }

        let mut overlays = Vec::new();
        let mut groups = Vec::with_capacity(count);
        let mut params = vec![0; total];
        for (i, layer) in layers.picture.iter().take(count).enumerate() {
            let (a, main) = layers.texture_view(layer.main.id);
            let next_clip = layer.incoming.as_ref().unwrap_or(&layer.main);
            let (b, next) = layers.texture_view(next_clip.id);
            let mut values = [[0.; 4]; 21];
            values[0] = [view.rect[2], view.rect[3], layer.weight, layer.effect];
            values[1] = layer.settings;
            values[2] = layer.color;
            for (base, clip, size) in [(3, &layer.main, main), (11, next_clip, next)] {
                let [w, h] = size.map(|v| v as f32);
                values[base..base + 8].copy_from_slice(&clip.values);
                values[base + 3][0] = w / h;
                if clip.natural_size {
                    // Au zoom neutre, ne pas agrandir les petits logos jusqu'au bord du cadre.
                    let scale = (w / logical[0]).max(h / logical[1]).min(1.);
                    values[base + 4][0] *= scale;
                    values[base + 4][1] *= scale;
                }
            }
            if let Some(frame) = geometry.as_deref_mut() {
                frame.media(layer.main.track_id, &values[3..9], layers.mask(&layer.main));
                if layer.incoming.is_some() && layer.weight > 0. {
                    frame.media(next_clip.track_id, &values[11..17], layers.mask(next_clip));
                }
            }
            let z = layer.main.z;
            // Même résolution de référence que le flou de l'overlay.
            let ratio = view.rect[2] / view.rect[3];
            values[20][2] = (1080. * ratio).min(1920.);
            values[20][3] = (1920. / ratio).min(1080.);
            let (_, layout) = if z > 0 {
                let [scale, _, x, y] = foreground.0;
                values[20][0] = view.rect[0] + x * view.rect[2] / logical[0];
                values[20][1] = view.rect[1] + y * view.rect[3] / logical[1];
                values[0][0] *= scale;
                values[0][1] *= scale;
                values[19] = view.clip;
                self.overlay_pipeline.get_or_insert_with(|| {
                    Self::media_pipeline(&self.device, self.format, "overlay")
                })
            } else {
                self.media_pipeline.get_or_insert_with(|| {
                    Self::media_pipeline(&self.device, TextureFormat::Rgba8Unorm, "fs")
                })
            };
            let offset = i * stride;
            params[offset..offset + BYTES].copy_from_slice(bytemuck::cast_slice(&values));
            let group = self.device.create_bind_group(&BindGroupDescriptor {
                label: None,
                layout,
                entries: &[
                    BindGroupEntry {
                        binding: 0,
                        resource: BindingResource::Buffer(BufferBinding {
                            buffer: &self.media_params,
                            offset: offset as u64,
                            size: BufferSize::new(BYTES as u64),
                        }),
                    },
                    BindGroupEntry {
                        binding: 1,
                        resource: BindingResource::TextureView(a),
                    },
                    BindGroupEntry {
                        binding: 2,
                        resource: BindingResource::TextureView(b),
                    },
                    BindGroupEntry {
                        binding: 3,
                        resource: BindingResource::Sampler(&self.filter),
                    },
                ],
            });
            if z > 0 {
                overlays.push((z, group));
            } else {
                groups.push((z, group));
            }
        }
        if !params.is_empty() {
            self.queue.write_buffer(&self.media_params, 0, &params);
        }
        if split > 0 {
            let [w, h] = size.map(|v| v as f32);
            let params = [
                [0., 0., w, h],
                [0., 0., w, h],
                [logical[0], logical[1], w, h],
            ];
            self.queue
                .write_buffer(&self.text.back.1, 0, bytemuck::cast_slice(&params));
        }
        groups.sort_by_key(|(z, _)| *z);
        overlays.sort_by_key(|(z, _)| *z);
        Ok((groups, overlays))
    }

    /// Rattache le nouveau holder aux pipelines et textures du lecteur existant.
    #[cfg(not(target_os = "linux"))]
    pub(super) fn reattach(&self, window: super::Window, [w, h]: [u32; 2]) -> Result<(), String> {
        self.check_device()?;
        let surface = super::surface(&self.instance, &window)?;
        let mut config = surface
            .get_default_config(&self.adapter, w, h)
            .ok_or("GPU_SURFACE_ERROR")?;
        if !surface
            .get_capabilities(&self.adapter)
            .formats
            .contains(&self.format)
        {
            return Err("GPU_SURFACE_ERROR".into());
        }
        config.format = self.format;
        #[cfg(target_os = "android")]
        {
            config.desired_maximum_frame_latency = 1;
        }
        surface.configure(&self.device, &config);
        *self.target.lock().unwrap() = Some((surface, config));
        Ok(())
    }

    /// Adapte la swapchain sans recréer les textures des vidéos.
    pub fn resize(&mut self, [width, height]: [u32; 2]) -> Result<(), String> {
        if let Some((s, c)) = self.target.lock().unwrap().as_mut() {
            #[cfg(target_os = "android")]
            {
                if width == 0 || height == 0 || (width == c.width && height == c.height) {
                    return Ok(());
                }
                self.check_device()?;
                self.device.poll(PollType::Wait).map_err(super::err)?;
            }
            c.width = width;
            c.height = height;
            s.configure(&self.device, c);
        }
        Ok(())
    }

    /// Enregistre exactement la même passe WGSL pour la fenêtre et pour le MP4.
    pub fn draw(
        &mut self,
        out: &TextureView,
        view: &View,
        layers: &media::Layers,
        time_ms: f64,
        card: f32,
    ) -> Result<CommandEncoder, String> {
        self.encode(out, view, layers, time_ms, card, None)
    }

    /// L'export ignore la géométrie. L'aperçu la prélève sur les primitives de cette même passe.
    pub(super) fn encode(
        &mut self,
        out: &TextureView,
        view: &View,
        layers: &media::Layers,
        time_ms: f64,
        card: f32,
        mut geometry: Option<&mut text::FrameGeometry>,
    ) -> Result<CommandEncoder, String> {
        self.check_device()?;
        let uniforms = [
            view.rect,
            view.clip,
            [0., self.srgb as u8 as f32, self.alpha as u8 as f32, 0.],
        ];
        self.queue
            .write_buffer(&self.params, 0, bytemuck::cast_slice(&uniforms));
        let atlas = self.atlas.clone();
        let sampled = atlas.environment(time_ms).map(|e| e.sampled(time_ms));
        // Le compilateur PowerVR concerné plante avant de rendre la première passe de screen.wgsl.
        let motion = !self.basic_preview && self.profile.is_none_or(|p| p.motion);
        let effects = !self.basic_preview && self.profile.is_none_or(|p| p.effects);
        let environment = !self.basic_preview && self.profile.is_none_or(|p| p.environment);
        let env = sampled.as_deref()
            .filter(|e| environment && !self.alpha && card < 1. && (e.mode != 1 || e.opacity > 0.));
        // Sans média, le plan vidéo seul renverrait du noir opaque, y compris aux bords.
        let empty_plate = !layers.has_background && env.is_some_and(|e| e.kind == 0);
        let env = env.filter(|_| !empty_plate);
        if let Some(e) = env {
            self.effects.prepare_nature(e.kind);
        }
        let (mut overlay, size, mut quads, offsets, scene_ms) = {
            self.text.cache.borrow_mut().frame(
                &self.atlas,
                time_ms,
                card,
                geometry.as_deref_mut(),
                text::Upload {
                    motion,
                    waveform: &layers.waveform,
                    viewport_width: view.rect[2],
                    queue: &self.queue,
                    texture: &self.text.mask,
                },
            )?
        };
        // Sans média, un aplat uniforme est le fond de la scène. Les dégradés et le flou
        // restent des filtres, tout comme la teinte des projets comportant une vidéo.
        let mut clear = if empty_plate {
            Color::BLACK
        } else {
            Color::TRANSPARENT
        };
        if env.is_some_and(|e| e.kind > 0)
            && overlay[2][3] <= 1.
            && overlay[1][0] == 0.
            && !layers.has_background
        {
            let [r, g, b, a] = overlay[0];
            clear = Color {
                r: (r * a) as f64,
                g: (g * a) as f64,
                b: (b * a) as f64,
                a: 1.,
            };
            overlay[0][3] = 0.;
        }
        self.queue
            .write_buffer(&self.params, 48, bytemuck::cast_slice(&overlay));
        if let Some(frame) = geometry.as_deref_mut() {
            if overlay[2][3] > 0. || overlay[1][1] > 0. {
                frame.overlay();
            }
        }
        let ratio = view.rect[2] / view.rect[3];
        let fast_blur = self.blur.is_some()
            && !self.alpha
            && overlay[2][3] == 1.
            && overlay[1][0] == 1.
            && overlay[1][1] > 0.;
        if fast_blur {
            let mut taps = [[0f32; 4]; 25];
            let weights = [0.05449, 0.24420, 0.40262, 0.24420, 0.05449];
            let sigma = overlay[1][1];
            for (i, tap) in taps.iter_mut().enumerate() {
                let x = (i % 5) as f32 - 2.;
                let y = (i / 5) as f32 - 2.;
                *tap = [
                    (0.8 * x - 0.6 * y) * sigma / (1080. * ratio).min(1920.),
                    (0.6 * x + 0.8 * y) * sigma / (1920. / ratio).min(1080.),
                    weights[i % 5] * weights[i / 5],
                    0.,
                ];
            }
            self.queue.write_buffer(
                &self.params,
                48 + std::mem::size_of::<text::Uniforms>() as u64,
                bytemuck::cast_slice(&taps),
            );
        }
        // La profondeur zéro est celle du filtre global dans la projection commune.
        let split = if self.alpha {
            0
        } else {
            offsets
                .iter()
                .find(|(z, _, _)| *z >= 0)
                .map_or(quads.len() as u32, |(_, n, _)| *n)
        };
        // Le texte et ses cibles tactiles doivent suivre exactement la même caméra.
        let stack = if motion { atlas.motions() } else { &[] };
        let composition = motion::View3d::sample(stack, "composition", "", time_ms);
        let room = env.is_some_and(|e| e.kind > 0);
        // Dans une salle, projeter les calques plats séparément pour ne pas zoomer le décor deux fois.
        let foreground = if room {
            composition.plane(size)
        } else {
            motion::Pose::STILL
        };
        if foreground != motion::Pose::STILL {
            for q in &mut quads[split as usize..] {
                foreground.glyph(q);
            }
        }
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
        let (groups, overlays) = self.compose(
            view,
            layers,
            size,
            split,
            env.is_some(),
            foreground,
            geometry.as_deref_mut(),
        )?;
        let blur = fast_blur
            .then(|| self.blur.as_ref().zip(self.blur_group.as_ref()))
            .flatten();
        let scene = blur.unwrap_or((&self.pipeline, &self.group));
        let mut active = self.effects.prepare(
            &layers.screen,
            time_ms,
            !effects || self.alpha || card >= 1.,
            self.preview,
        );
        let mut replace = false;
        let mut dust = None;
        if (!stack.is_empty() || env.is_some()) && card < 1. {
            let mut budget = 1.32;
            let background = motion::View3d::sample(stack, "background", "", time_ms);
            let mut all =
                motion::pose_with_crop(stack, "composition", "", time_ms, size, &mut budget);
            let mut bg =
                motion::pose_with_crop(stack, "background", "", time_ms, size, &mut budget);
            if !room {
                all = composition.plane(size).then(all);
                bg = background.plane(size).then(bg);
            }
            let mut plate = motion::Pose::STILL;
            let mut p = screen::Params::default();
            if let Some(e) = env {
                let mut eye = atlas.environment_eye(scene_ms, e);
                replace = e.kind > 0 && e.mode == 0;
                if e.mode == 2 {
                    let k = e.parallax * 0.075 / e.depth;
                    let shift = [e.pan_x + k * eye[0].sin(), e.pan_y + k * 0.4 * eye[1].sin()];
                    let margin = shift[0].abs().max(shift[1].abs());
                    let zoom = if e.edge == 0 {
                        e.zoom.max((1. + margin * 2.).min(budget))
                    } else {
                        e.zoom
                    };
                    plate = motion::Pose([
                        zoom,
                        0.,
                        size[0] * (shift[0] + (1. - zoom) * 0.5),
                        size[1] * (shift[1] + (1. - zoom) * 0.5),
                    ]);
                    p[9] = [e.edge as f32, e.edge_blur, e.blur, e.brightness];
                }
                if room {
                    let camera = composition.plus(background);
                    eye[1] += camera.z;
                    eye[3] *= camera.focal();
                    p[12] = camera.angles();
                    plate = plate.then(camera.plane(size));
                }
                p[10] = plate.0;
                p[3] = [
                    e.mode as f32,
                    atlas.environment_time(scene_ms, e) as f32 * 0.001,
                    e.kind as f32,
                    e.seed,
                ];
                p[4] = [e.tint[0], e.tint[1], e.tint[2], e.light];
                p[5] = eye;
                p[6] = [e.floor, e.fog, e.dust, e.reflection];
                p[7][0] = cfg!(target_os = "android") as u8 as f32;
                p[7][2] = if e.mode == 1 { e.opacity } else { 1. };
                p[11] = [1., e.blend as f32, 0., 0.];
                // Dessiner les poussières après les effets du projet et avant la caméra globale.
                if e.kind > 0 && e.dust > 0. {
                    dust = Some((active.len() - active.partition_point(|(z, _)| *z < 0), p));
                }
            }
            if let Some(frame) = geometry {
                let tracks = layers
                    .picture
                    .iter()
                    .filter(|l| l.main.z <= 0)
                    .map(|l| l.main.track_id)
                    .collect::<Vec<_>>();
                frame.camera(stack, time_ms, plate.then(bg), foreground, all, &tracks);
            }
            if (bg != motion::Pose::STILL && layers.has_background || env.is_some()) && !self.alpha
            {
                p[8] = bg.0;
                p[11][2..].copy_from_slice(&motion::Motion::edge(stack, "background", time_ms));
                active.insert(0, (i32::MIN, p));
            }
            if all != motion::Pose::STILL {
                let mut params = screen::Params::default();
                params[8] = all.0;
                params[11][1] = 1.;
                params[11][2..].copy_from_slice(&motion::Motion::edge(
                    stack,
                    "composition",
                    time_ms,
                ));
                // Ne jamais prolonger un texte volontairement placé sous le filtre.
                if split > 0 || self.alpha {
                    params[11][2] = 5.;
                }
                active.push((i32::MAX, params));
            }
        }

        // Deux passes après tous les calques, sans modifier la scène ni les exports.
        if self.preview && effects && self.backdrop > 0. {
            for axis in [0, 1] {
                let mut params = screen::Params::default();
                params[3][0] = -1.;
                params[5][axis] = self.backdrop;
                active.push((i32::MAX, params));
            }
        }
        if let Some(capture) = self.diagnostics.as_mut() {
            let passes = active.iter().map(|(_, p)| screen::fragment(p));
            capture.frame(view.size, layers, passes);
        }
        // Un export ne peut ni supprimer ces passes ni compiler screen.wgsl sur ce pilote.
        #[cfg(any(test, target_os = "android"))]
        if self.limited_driver && !self.preview && !self.software
            && (!active.is_empty() || dust.is_some())
        {
            return Err(UNSUPPORTED_EFFECTS.into());
        }
        let boundary = active.partition_point(|(z, _)| *z < 0);
        let mut effects = std::mem::take(&mut self.effects);
        effects.render(
            self,
            &mut encoder,
            &self.picture,
            clear,
            None,
            if replace { &[] } else { &groups },
            &offsets,
            0..split,
            &active[..boundary],
            None,
            view,
            size,
        );
        effects.render(
            self,
            &mut encoder,
            out,
            Color::TRANSPARENT,
            Some(scene),
            &overlays,
            &offsets,
            split..quads.len() as u32,
            &active[boundary..],
            dust,
            view,
            size,
        );
        self.effects = effects;
        Ok(encoder)
    }

    /// Présente une image ou reconfigure après une perte de surface.
    #[cfg(not(target_os = "linux"))]
    pub fn present(
        &mut self,
        view: &View,
        layers: &media::Layers,
        time_ms: f64,
        #[cfg(target_os = "macos")] trace: bool,
    ) -> Result<Option<text::FrameGeometry>, String> {
        let target = self.target.clone();
        self.check_device()?;
        let target = target.lock().unwrap();
        #[cfg(target_os = "android")]
        if target.is_none() {
            return Ok(None);
        }
        let surface = target.as_ref().ok_or("surfaceDestroyed")?;
        #[cfg(target_os = "macos")]
        if trace {
            log::info!("Metal first frame: acquire {}x{} at {time_ms:.0}ms, effects={}",
                surface.1.width, surface.1.height, layers.screen.len());
        }
        let frame = surface.0.get_current_texture();
        #[cfg(target_os = "macos")]
        if trace {
            if let Err(e) = &frame {
                log::warn!("Metal first frame: acquisition failed: {e:?}");
            }
        }
        let frame = match frame {
            Ok(frame) => frame,
            Err(SurfaceError::Lost | SurfaceError::Outdated) => {
                #[cfg(target_os = "android")]
                self.device.poll(PollType::Wait).map_err(super::err)?;
                surface.0.configure(&self.device, &surface.1);
                return Ok(None);
            }
            Err(SurfaceError::Timeout) => return Ok(None),
            Err(SurfaceError::Other) => return Err("GPU_SURFACE_ERROR".into()),
            Err(e) => return Err(e.to_string()),
        };
        #[cfg(target_os = "macos")]
        if trace {
            log::info!("Metal first frame: encode");
        }
        let mut geometry = text::FrameGeometry::default();
        let encoder = self.encode(
            &frame.texture.create_view(&Default::default()),
            view,
            layers,
            time_ms,
            0.,
            Some(&mut geometry),
        )?;
        let commands = encoder.finish();
        #[cfg(target_os = "macos")]
        if trace {
            log::info!("Metal first frame: submit");
        }
        self.queue.submit([commands]);
        #[cfg(target_os = "macos")]
        if trace {
            log::info!("Metal first frame: present");
        }
        frame.present();
        #[cfg(target_os = "android")]
        self.device.poll(PollType::Poll).map_err(super::err)?;
        Ok(Some(geometry))
    }
}

/// Vérifie les replis hors écran sans forcer Vulkan ni contourner les règles de l'aperçu.
#[cfg(test)]
#[test]
fn android_renderer_order() {
    let mut profile = super::Compatibility::default();
    let vulkan = (Backends::VULKAN, false);
    let gles = (Backends::GL, false);
    let cpu = (Backends::VULKAN, true);
    let candidates = |renderer, profile| android_candidates(renderer, profile, false, false);
    assert!(candidates(Renderer::Auto, profile).eq([vulkan, gles, cpu]));
    assert!(candidates(Renderer::PreferGles, profile).eq([gles, cpu, vulkan]));
    assert!(candidates(Renderer::Gles, profile).eq([gles]));
    assert!(candidates(Renderer::Gpu, profile).eq([vulkan, gles]));
    assert!(candidates(Renderer::Cpu, profile).eq([cpu]));
    assert!(android_candidates(Renderer::Auto, profile, true, false).eq([gles, cpu]));
    assert!(android_candidates(Renderer::Auto, profile, false, true).eq([vulkan, cpu]));
    profile.allow_vulkan = false;
    assert!(candidates(Renderer::PreferGles, profile).eq([gles]));
    assert!(candidates(Renderer::Cpu, profile).eq([gles]));
    profile.allow_vulkan = true;
    profile.allow_gles = false;
    assert!(candidates(Renderer::PreferGles, profile).eq([cpu, vulkan]));
    profile.allow_gles = true;
    profile.basic = true;
    assert!(candidates(Renderer::PreferGles, profile).eq([cpu, vulkan]));
    assert!(candidates(Renderer::Gles, profile).next().is_none());
}

/// Accepte les GPU limités à 128 sans empêcher la conversion YUV des exports.
#[cfg(test)]
#[test]
fn android_workgroup_limits() {
    let adapter = Limits {
        max_compute_workgroup_size_x: 128,
        max_compute_workgroup_size_y: 128,
        max_compute_invocations_per_workgroup: 128,
        ..Limits::downlevel_defaults()
    };
    let mut required = Limits::downlevel_defaults();
    assert!(!required.check_limits(&adapter));
    android_workgroups(&mut required);
    assert!(required.check_limits(&adapter));
    assert!(required.max_compute_workgroup_size_x >= 8);
    assert!(required.max_compute_workgroup_size_y >= 16);
    assert!(required.max_compute_invocations_per_workgroup >= 128);
}

/// Reproduit les noms Metal sans identifiants PCI, y compris les modèles voisins.
#[cfg(test)]
#[test]
fn metal_intel_selection() {
    let mut device = AdapterInfo {
        name: "Intel(R) HD Graphics 630".into(),
        vendor: 0,
        device: 0,
        device_type: DeviceType::IntegratedGpu,
        driver: String::new(),
        driver_info: String::new(),
        backend: Backend::Metal,
    };
    assert!(intel_gpu(&device));
    let intel = device.clone();
    device.device_type = DeviceType::DiscreteGpu;
    device.name = "AMD Radeon Pro 560".into();
    assert!(!intel_gpu(&device));
    assert!(prefer_intel(Renderer::Auto, &[device.clone(), intel.clone()]));
    assert!(prefer_intel(Renderer::Gpu, &[intel.clone(), device.clone()]));
    device.name = "Radeon Pro 560X".into();
    assert!(!prefer_intel(Renderer::Auto, &[device.clone(), intel.clone()]));
    assert!(prefer_intel(Renderer::Integrated, &[device, intel]));
}

/// N’engage pas une seconde composition pour une erreur de texte, de fichier ou d’encodage.
#[cfg(test)]
#[test]
fn renderer_retry_scope() {
    assert!(recoverable("GPU_SUBMISSION_TIMEOUT"));
    assert!(!recoverable("FFmpegKit FIFO write timeout"));
    assert!(recoverable("GPU_DEVICE_LOST"));
    assert!(recoverable("GPU_SURFACE_ERROR"));
    assert!(recoverable("Render panic: rust_panic at wgpu/device.rs:23:4"));
    assert!(!recoverable("Render panic: index_out_of_bounds at text/camera.rs:12:3"));
    assert!(!recoverable("ffmpeg exit 1"));
    assert!(!recoverable("os error 5"));
}

#[cfg(test)]
#[test]
/// Vérifie les deux passes de composition sans demander de surface graphique.
fn validate_compositor_shaders() {
    use wgpu::naga;
    for source in [
        include_str!("shaders/screen.wgsl"),
        include_str!("shaders/media.wgsl"),
        include_str!("shaders/scene.wgsl"),
    ] {
        let module = naga::front::wgsl::parse_str(source).unwrap();
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .unwrap();
    }
}

/// Vérifie sur le vrai cache wgpu que l'aperçu décrit les mêmes primitives que l'export.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite un adaptateur wgpu"]
fn preview_geometry_matches_export() {
    use serde_json::json;
    let gpu = Gpu::new(
        None,
        &View {
            size: [320, 180],
            rect: [0., 0., 320., 180.],
            clip: [0., 0., 320., 180.],
        },
    )
    .unwrap();
    let mut input = json!({
        "start": 0, "end": 300, "fps": 10,
        "size": [608, 1080], "output": [1080, 1920],
        "rows": [
            {"id":"global", "styles":{"anti-collision":true, "spacing":20}},
            {"id":"arabic", "subtitle":true,
                "styles":{"text-color":"#ffffff","max-height":100,"animation-11":r#"{"variant":13,"sync":"word","fadeIn":0,"fadeOut":0}"#},
                "ranges":[[0,300]],"times":[[0,99],[100,299]],
                "runs":[{"font":"Hafs","text":"ا","words":[0]}, {"font":"Hafs","text":"الْحَمْدُ","words":[1]}]},
            {"id":"en","subtitle":true, "background":[],
                "styles":{"text-color":"#ffffff","max-height":100,"background-enable":true,
                    "background-color":"#444444","speech":true},
                "runs":[{"font":"Hafs","text":"الحمد 123"}]},
            {"id":"custom:5","styles":{"font-size":40,"text-color":"#ffffff"},
                "runs":[{"font":"Hafs","text":"ا"}],
                "curves":{"font-size":[[10,40],[210,80]],"vertical-position":[[10,0],[210,-80]]}},
            {"id":"verse-number","styles":{"text-color":"#ffffff"},
                "curves":{"rotation":[[10,0],[110,90],[210,0]],"scale":[[10,100],[110,50],[210,100]]},
                "runs":[{"font":"Hafs","text":"١"}]},
            {"id":"overlay-svg","z":-1,"styles":{"stretch":true,"bitmap":"<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><rect width='8' height='8'/></svg>"}}
        ]
    });
    let caption = serde_json::from_value(input.clone()).unwrap();
    let atlas = text::Atlas::default().prepare(vec![caption]).unwrap();
    let mut preview = text::Cache::default();
    let mut export = text::Cache::default();
    let mut geometry = text::FrameGeometry::default();
    let upload = || text::Upload {
        motion: true,
        waveform: &[],
        viewport_width: 320.,
        queue: &gpu.queue,
        texture: &gpu.text.mask,
    };
    let mut frames = vec![];
    for t in [10., 110., 210., 310.] {
        let visible = preview
            .frame(&atlas, t, 0., Some(&mut geometry), upload())
            .unwrap();
        let exported = export.frame(&atlas, t, 0., None, upload()).unwrap();
        assert_eq!(visible, exported);
        frames.push(serde_json::to_value(&geometry).unwrap()["layers"].clone());
    }
    let ids = frames[0]
        .as_array()
        .unwrap()
        .iter()
        .map(|layer| layer["id"].as_str().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(
        ids,
        ["overlay-svg", "arabic", "en", "custom:5", "verse-number"]
    );
    assert_eq!(frames[0][2]["collisionY"], 120.);
    // Sans caméra, les glyphes et les poignées coïncident avec la scène immobile.
    let mut moving = input.clone();
    moving["camera_motion"] = json!([{
        "kind":"freeCamera","target":"text","layer":"arabic","intensity":100,"speed":100,
        "seed":123,"start":0,"end":300,"x":20,"y":0,"rotation":0,"zoom":100,
        "edge":0,"edge_blur":0,"pivot_x":50,"pivot_y":50,"damping":55,"hold":32,"direction":0
    }]);
    let moving = atlas
        .prepare(vec![serde_json::from_value(moving).unwrap()])
        .unwrap();
    let still = preview
        .frame(&atlas, 110., 0., Some(&mut geometry), upload())
        .unwrap();
    let hits = geometry.clone();
    let reduced = preview
        .frame(
            &moving,
            110.,
            0.,
            Some(&mut geometry),
            text::Upload { motion: false, ..upload() },
        )
        .unwrap();
    assert_eq!(still, reduced);
    assert!(geometry == hits);
    assert_ne!(still, preview.frame(&moving, 110., 0., None, upload()).unwrap());
    // Sans anticollision, traverser le bord de la traduction ne doit pas bloquer le mot 3D.
    let mut drag = input.clone();
    drag["rows"].as_array_mut().unwrap().truncate(3);
    drag["rows"][0]["styles"]["anti-collision"] = json!(false);
    drag["rows"][1]["styles"]["animation-13"] =
        json!(r#"{"variant":0,"camera":{"rhythm":2,"drift":0}}"#);
    drag["rows"][2]["styles"]["vertical-position"] = json!(150);
    let mut previous: Option<f64> = None;
    for y in [70, 80, 90, 100, 110] {
        drag["rows"][1]["styles"]["vertical-position"] = json!(y);
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(drag.clone()).unwrap()])
            .unwrap();
        let visible = preview
            .frame(&atlas, 210., 0., Some(&mut geometry), upload())
            .unwrap();
        assert_eq!(
            visible,
            export.frame(&atlas, 210., 0., None, upload()).unwrap()
        );
        let layers = serde_json::to_value(&geometry).unwrap();
        let center = layers["layers"][0]["transform"][5].as_f64().unwrap();
        if let Some(last) = previous {
            assert!((center - last - 10.).abs() < 0.01, "{last} -> {center}");
        }
        previous = Some(center);
    }
    // Le cadrage 3D reste solidaire du pointeur, même au franchissement de la traduction.
    drag["rows"][0]["styles"]["anti-collision"] = json!(true);
    drag["rows"][1]["styles"]["vertical-position"] = json!(20);
    let initial = text::Atlas::default()
        .prepare(vec![serde_json::from_value(drag.clone()).unwrap()])
        .unwrap();
    preview
        .frame(&initial, 210., 0., Some(&mut geometry), upload())
        .unwrap();
    let start = serde_json::to_value(&geometry).unwrap();
    let top = start["layers"][0]["transform"][5].as_f64().unwrap();
    drag["rows"][0]["styles"]["preview-drag"] = json!({"target":"arabic","originY":20});
    for y in [21, 60, 90, 110] {
        drag["rows"][1]["styles"]["vertical-position"] = json!(y);
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(drag.clone()).unwrap()])
            .unwrap();
        preview
            .frame(&atlas, 210., 0., Some(&mut geometry), upload())
            .unwrap();
        let data = serde_json::to_value(&geometry).unwrap();
        let moved = data["layers"][0]["transform"][5].as_f64().unwrap() - top;
        assert!((moved - f64::from(y - 20)).abs() < 0.01, "{y}: {moved}");
        assert_eq!(data["layers"][1]["transform"], start["layers"][1]["transform"]);
        if y >= 60 {
            assert_eq!(data["collisions"], json!(["arabic", "en"]));
        }
    }
    drag["rows"][0]["styles"]["preview-drag"] = json!(null);
    let released = text::Atlas::default()
        .prepare(vec![serde_json::from_value(drag).unwrap()])
        .unwrap();
    let visible = preview
        .frame(&released, 210., 0., Some(&mut geometry), upload())
        .unwrap();
    assert_eq!(visible, export.frame(&released, 210., 0., None, upload()).unwrap());
    assert_eq!(serde_json::to_value(&geometry).unwrap()["layers"][1]["collisionY"], 80.);
    assert_eq!(frames[0][2]["transform"][5], 660.);
    assert_eq!(frames[0][2]["background"], json!([-304., -50., 608., 100.]));
    assert_eq!(frames[0][3]["fittedFontSize"], 40.);
    assert_eq!(frames[1][3]["fittedFontSize"], 60.);
    assert_eq!(frames[2][3]["fittedFontSize"], 80.);
    assert_ne!(frames[0][1]["ink"], frames[1][1]["ink"]);
    assert_eq!(frames[1][4]["id"], "verse-number");
    assert_eq!(frames[1][4]["transform"][1], 0.5);
    assert_eq!(frames[2][3]["transform"][5], 460.);
    assert_eq!(frames[3], json!([]));

    // Focus anticipe un sous-titre de deux mots pendant la lecture du quatrième mot.
    let captions = [
        (
            12,
            vec![50410., 51950., 53150., 54130., 55764.811],
            "يَأۡتِيكُم بِلَيۡلٖ تَسۡكُنُونَ فِيهِۚ",
        ),
        (13, vec![55765.064, 56570., 57940.], "أَفَلَا تُبۡصِرُونَ"),
    ]
    .map(|(sequence, times, words)| {
        let start = times[0];
        let end = times.last().unwrap();
        let runs: Vec<_> = words
            .split_whitespace()
            .enumerate()
            .map(|(i, word)| json!({"font":"Hafs","text":word,"words":[i]}))
            .collect();
        serde_json::from_value(json!({
            "start":start,"end":end,"size":[608,1080],"output":[1080,1920],
            "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"sequence":sequence,
                "ranges":[[start,end]],"times":times.windows(2).collect::<Vec<_>>(),"runs":runs,
                "styles":{"text-color":"#ffffff","animation-13":r#"{"variant":14}"#}}]
        }))
        .unwrap()
    });
    let transition = text::Atlas::default().prepare(captions.into()).unwrap();
    for t in [55440., 55448., 55764., 55766., 55900., 55448.] {
        let frame = preview
            .frame(&transition, t, 0., Some(&mut geometry), upload())
            .unwrap();
        assert_eq!(
            frame,
            export.frame(&transition, t, 0., None, upload()).unwrap()
        );
        assert_eq!(
            serde_json::to_value(&geometry).unwrap()["layers"][0]["id"],
            "arabic"
        );
    }

    // Le numéro peut dépasser la boîte sans ajustement, mais jamais le bord de la vidéo.
    for (keep, fit, offset, suffix, lines, shrink) in [
        (true, false, 0, " ١", 1., false),
        (true, false, -277, " ١", 2., false),
        (true, false, 277, " ١", 2., false),
        (true, true, 0, " ١", 1., true),
        (false, true, 0, " ١", 2., false),
        (true, true, 0, "\n١", 2., false),
    ] {
        let scene = json!({
            "start":0,"end":300,"size":[608,1080],"output":[1080,1920],
            "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,300]],
                "styles":{"font-size":60,"line-height":1.2,"width":9,"fit-text-to-box":fit,
                          "horizontal-position":offset,
                          "verse-number-keep-with-word":keep,"text-color":"#ffffff"},
                "runs":[{"font":"Hafs","text":"ا"},{"font":"Hafs","text":suffix,"verse":true}]}]
        });
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(scene).unwrap()])
            .unwrap();
        let frame = preview
            .frame(&atlas, 10., 0., Some(&mut geometry), upload())
            .unwrap();
        assert_eq!(
            frame,
            export.frame(&atlas, 10., 0., None, upload()).unwrap()
        );
        let layer = &serde_json::to_value(&geometry).unwrap()["layers"][0];
        let size = layer["fittedFontSize"].as_f64().unwrap();
        assert_eq!(size < 60., shrink);
        assert!((layer["frame"][3].as_f64().unwrap() - size * 1.2 * lines).abs() < 0.01);
    }

    // Un même dernier mot et son médaillon gardent leur cadrage même après un long verset.
    for fit in [false, true] {
        let mut reference = None;
        for count in [1, 3, 9] {
            let mut runs = (0..count)
                .map(|i| json!({"font":"Hafs","text":" الْحَمْدُ","words":[i]}))
                .collect::<Vec<_>>();
            runs.push(json!({"font":"Hafs","text":" ٦","words":[count-1],"verse":true}));
            let times = (0..count)
                .map(|i| [i * 1000, (i + 1) * 1000])
                .collect::<Vec<_>>();
            let offset = if count == 1 { 0 } else { -420 };
            let scene = json!({
                "start":0,"end":count*1000,"size":[1080,608],"output":[1280,720],
                "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,count*1000]],
                    "styles":{"font-size":200,"line-height":1.6,"max-height":311,"fit-text-to-box":fit,
                              "verse-number-keep-with-word":true,"horizontal-position":offset,"text-color":"#ffffff",
                              "animation-13":r#"{"variant":2,"camera":{"rhythm":2,"drift":0}}"#},
                    "times":times,"runs":runs}]
            });
            let atlas = text::Atlas::default()
                .prepare(vec![serde_json::from_value(scene).unwrap()])
                .unwrap();
            let t = (count * 1000 - 500) as f64;
            let frame = preview
                .frame(&atlas, t, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(frame, export.frame(&atlas, t, 0., None, upload()).unwrap());
            let layer = &serde_json::to_value(&geometry).unwrap()["layers"][0];
            let height = layer["ink"][3].as_f64().unwrap();
            let expected = *reference.get_or_insert(height);
            assert!(
                (height - expected).abs() < 0.1,
                "{fit} {count}: {height} vs {expected}"
            );
        }
    }

    // Une transformation autour du coin supérieur gauche conserve la césure et déplace la collision.
    let mut transformed = input.clone();
    transformed["rows"][2] = json!({
        "id":"en","subtitle":true,"ranges":[[0,300]],"background":[],
        "styles":{"text-color":"#ffffff","width":50,"max-height":50,"font-size":100,
                  "background-enable":true,"background-color":"#444444","background-opacity":0.2,
                  "anchor-x":0,"anchor-y":0,"animation-0":r#"{"variant":0,"duration":20,"easing":"linear"}"#,
                  "animation-1":r#"{"variant":0,"duration":180,"easing":"linear"}"#},
        "curves":{"rotation":[[10,0],[110,90],[210,0]],"scale":[[10,100],[110,200],[210,100]]},
        "runs":[{"font":"Hafs","text":"الحمد لله الحمد لله"}]
    });
    let mut ink = None;
    for fit in [false, true] {
        transformed["rows"][2]["styles"]["fit-text-to-box"] = json!(fit);
        let scene = text::Atlas::default()
            .prepare(vec![serde_json::from_value(transformed.clone()).unwrap()])
            .unwrap();
        for t in [10., 110., 210.] {
            let visible = preview
                .frame(&scene, t, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                visible,
                export.frame(&scene, t, 0., None, upload()).unwrap()
            );
            let layer = &serde_json::to_value(&geometry).unwrap()["layers"][2];
            assert_eq!(layer["frame"], layer["background"]);
            assert_eq!(layer["opacity"], if t == 110. { 1. } else { 0.5 });
            if t == 110. {
                // Les glyphes agrandis doivent être rastérisés au-delà de leur taille logique.
                assert!(visible.2.iter().any(|q| q[4][0] == 1. && q[4][2] >= 2.));
            }
            if fit {
                assert_eq!(layer["frame"], json!([-152., -25., 304., 50.]));
                assert!(layer["fittedFontSize"].as_f64().unwrap() < 50.);
                assert_eq!(layer["fontSizeLimit"], "box");
            } else {
                assert!(layer["frame"][3].as_f64().unwrap() > 50.);
                assert_eq!(layer["fittedFontSize"], 100.);
                assert!(layer.get("fontSizeLimit").is_none());
                assert_eq!(
                    &layer["ink"],
                    ink.get_or_insert_with(|| layer["ink"].clone())
                );
            }
            if fit && t == 110. {
                assert!((layer["transform"][4].as_f64().unwrap() - 102.).abs() < 0.001);
                assert!((layer["transform"][5].as_f64().unwrap() - 914.).abs() < 0.001);
                assert!((layer["collisionY"].as_f64().unwrap() - 95.).abs() < 0.001);
            }
        }
    }

    // With ample height, only the line count constrains the same text.
    transformed["rows"][2]["styles"]["max-height"] = json!(500);
    transformed["rows"][2]["styles"]["max-line"] = json!("1");
    let single_line = text::Atlas::default()
        .prepare(vec![serde_json::from_value(transformed).unwrap()])
        .unwrap();
    let visible = preview
        .frame(&single_line, 110., 0., Some(&mut geometry), upload())
        .unwrap();
    assert_eq!(
        visible,
        export
            .frame(&single_line, 110., 0., None, upload())
            .unwrap()
    );
    assert_eq!(
        serde_json::to_value(&geometry).unwrap()["layers"][2]["fontSizeLimit"],
        json!({"lines":1})
    );

    // Le centrage de la colonne tient compte des lignes du libellé et de son espacement.
    let names = text::Atlas::default()
        .prepare(vec![serde_json::from_value(json!({
            "start":0, "end":300, "fps":10, "size":[1920,1080], "output":[960,540],
            "rows":[
                {"id":"global"},
                {"id":"surah-name:arabic","runs":[{"font":"Hafs","text":"ا"}],
                 "styles":{"font-size":60,"label-gap":-10,"text-color":"#ffffff"}},
                {"id":"surah-name","runs":[{"font":"Hafs","text":"ا\nا"}],
                 "styles":{"font-size":30,"line-height":1.5,"label-gap":-10,
                           "calligraphy-size":60,"text-color":"#ffffff"}},
                {"id":"arabic","subtitle":true,
                 "runs":[{"font":"Hafs","text":"الحمد لله الحمد لله الحمد لله"}],
                 "styles":{"font-size":200,"max-height":90,"width":25,"max-line":1,
                           "text-color":"#ffffff","outline-enable":true,"text-outline":2}},
                {"id":"reciter-name","runs":[{"font":"Hafs","text":"ا"}],
                 "styles":{"font-size":60,"text-color":"#ffffff"}},
                {"id":"reciter-name:arabic","runs":[{"font":"Hafs","text":"ا"}],
                 "styles":{"font-size":60,"text-color":"#ffffff","show-microphone":true}}
            ]
        }))
        .unwrap()])
        .unwrap();
    let visible = preview
        .frame(&names, 10., 0., Some(&mut geometry), upload())
        .unwrap();
    assert_eq!(
        visible,
        export.frame(&names, 10., 0., None, upload()).unwrap()
    );
    let data = serde_json::to_value(&geometry).unwrap();
    let layers = &data["layers"];
    assert_eq!(layers[0]["transform"][5], 500.);
    assert_eq!(layers[1]["transform"][5], 580.);
    assert!((layers[1]["frame"][2].as_f64().unwrap() - 700.).abs() < 0.001);
    // Le micro élargit l'encre du nom à gauche, y compris si le texte est en cache.
    assert!(layers[4]["ink"][0].as_f64().unwrap() < layers[3]["ink"][0].as_f64().unwrap());
    assert!(layers[4]["ink"][2].as_f64().unwrap() > layers[3]["ink"][2].as_f64().unwrap());
    let ink = &layers[2]["ink"];
    assert!((1.0..=490.).contains(&ink[2].as_f64().unwrap()));
    assert!((1.0..=100.).contains(&ink[3].as_f64().unwrap()));

    input["rows"][0]["styles"]["preview-drag"] = json!({"target":"en","offsets":{"arabic":12}});
    let drag = text::Atlas::default()
        .prepare(vec![serde_json::from_value(input).unwrap()])
        .unwrap();
    preview
        .frame(&drag, 10., 0., Some(&mut geometry), upload())
        .unwrap();
    let data = serde_json::to_value(&geometry).unwrap();
    assert_eq!(data["collisions"], json!(["arabic", "en"]));
    assert_eq!(data["layers"][1]["collisionY"], 12.);
    assert_eq!(data["layers"][2]["transform"][5], 540.);
    assert_eq!(
        export.frame(&drag, 10., 0., None, upload()).unwrap(),
        export.frame(&atlas, 10., 0., None, upload()).unwrap()
    );
    preview
        .frame(&atlas, 10., 0., Some(&mut geometry), upload())
        .unwrap();
    assert!(serde_json::to_value(&geometry)
        .unwrap()
        .get("collisions")
        .is_none());

    // Une seconde de silence de chaque côté et une pause entre les lignes.
    for (id, styles, counts) in [
        (
            "fr",
            json!({"animation-11":r#"{"variant":6,"sync":"word"}"#}),
            [0, 1, 1, 2, 3],
        ),
        // Révéler les styles conserve les trois lignes et leurs trois fonds, même en silence.
        (
            "fr",
            json!({"animation-11":r#"{"variant":11,"sync":"word","appearance":{"keep":false}}"#,
                "line-background-enable":true,"line-background-color":"#ff0","line-background-height":16}),
            [6; 5],
        ),
        (
            "arabic",
            json!({"wbw-enable":true,"animation-11":json!({"variant":12,"sync":"word","appearance":{"css":"background:#ffd700"}}).to_string()}),
            [3, 4, 3, 4, 3],
        ),
        (
            "arabic",
            json!({"wbw-enable":true,"wbw-color":"#ff0","animation-11":json!({"variant":0,"sync":"word","additional":[{"variant":8,"sync":"word"},{"variant":2,"sync":"word"},{"variant":9,"sync":"word"},{"variant":7,"sync":"word","fadeOut":0}]}).to_string()}),
            [3, 9, 3, 9, 3],
        ),
        (
            "arabic",
            json!({"animation-11":r#"{"variant":13,"sync":"word"}"#,"line-background-enable":true,
            "line-background-color":"#ff0","line-background-height":16}),
            [0, 2, 0, 2, 0],
        ),
    ] {
        let mut row = json!({"id":id,"subtitle":true,"ranges":[[0,5000]],
            "times":[[1000,1500],[2200,2700],[3100,4000]],"styles":styles,
            "runs":[{"font":"Hafs","text":"ا","edit":"first","words":[0],"lineBreak":true},
                {"font":"Hafs","text":"ب","words":[1],"lineBreak":true},
                {"font":"Hafs","text":"ت","words":[2]}]});
        row["styles"]["text-color"] = json!("#ffffff");
        row["styles"]["opacity"] = json!(0.6);
        let scene = text::Atlas::default()
            .prepare(vec![serde_json::from_value(json!({
            "start":0,"end":5000,"size":[640,360],"output":[320,180],"rows":[{"id":"global"},row]
        })).unwrap()])
            .unwrap();
        for (t, count) in [500., 1250., 2100., 2500., 4800.].into_iter().zip(counts) {
            let frame = preview
                .frame(&scene, t, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(frame, export.frame(&scene, t, 0., None, upload()).unwrap());
            assert_eq!(frame.2.len(), count, "{styles} à {t}");
            if t == 1250. {
                assert_eq!(
                    serde_json::to_value(&geometry).unwrap()["words"][0][0],
                    "first"
                );
            }
            assert!(frame.2.iter().all(|q| q[3][3] <= 0.6), "{styles} à {t}");
        }
    }

    // Le mot reste sélectionnable sans repères. Chaque décoration conserve son propre canal.
    let styled=text::Atlas::default().prepare(vec![serde_json::from_value(json!({
 "start":0,"end":5000,"size":[640,360],"output":[320,180],
 "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,5000]],
 "styles":{"text-color":"#ffffff","font-size":38,"max-height":240},
 "runs":[{"font":"Hafs","text":"ا","edit":"styled","color":"#ff0000","underline":true,"glow":"#00ff00",
 "appearance":{"size":120,"opacity":50,"backgroundColor":"#0000ff","backgroundOpacity":40,"outlineColor":"#ff0000","outlineWidth":2,"shadowColor":"#000000","shadowOpacity":50,"thickness":4,"glowRadius":14}}]}]
})).unwrap()]).unwrap();
    let frame = preview
        .frame(&styled, 1000., 0., Some(&mut geometry), upload())
        .unwrap();
    assert_eq!(
        frame,
        export.frame(&styled, 1000., 0., None, upload()).unwrap()
    );
    assert_eq!(frame.2.len(), 8);
    assert_eq!(frame.2[0][3], [0., 0., 1., 0.2]);
    assert_eq!(frame.2[1][0][3], 4.);
    assert_eq!(frame.2[2][3][3], 0.25);
    assert_eq!(frame.2[3][4][1], 14.);
    assert_eq!(frame.2[6][4][0], 2.);
    assert_eq!(frame.2[7][3], [1., 0., 0., 0.5]);
    assert_eq!(
        serde_json::to_value(&geometry).unwrap()["words"][0][0],
        "styled"
    );

    // La capsule traverse les deux sauts de ligne sans saut de position ni perte d'opacité.
    let capsule = text::Atlas::default()
        .prepare(vec![serde_json::from_value(json!({
            "start":0,"end":5000,"size":[640,360],"output":[320,180],
            "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,5000]],
                "styles":{"text-color":"#ffffff","font-size":38,"max-height":240,"wbw-enable":true,
                "wbw-color":"#ff0","animation-11":r#"{"variant":3,"sync":"word","fadeIn":200,"fadeOut":400,"moveDuration":200}"#},
                "times":[[1000,2000],[2000,3000],[3000,4000]],
                "runs":[{"font":"Hafs","text":"ا","words":[0],"lineBreak":true},
                    {"font":"Hafs","text":"العالمين","words":[1],"lineBreak":true},
                    {"font":"Hafs","text":"ب","words":[2]}]}]
        })).unwrap()])
        .unwrap();
    let mut positions = Vec::new();
    for t in [
        1100., 1800., 2000., 2100., 2200., 3000., 3100., 3200., 3800.,
    ] {
        let frame = preview
            .frame(&capsule, t, 0., Some(&mut geometry), upload())
            .unwrap();
        assert_eq!(
            frame,
            export.frame(&capsule, t, 0., None, upload()).unwrap()
        );
        let marker = &frame.2[0];
        assert_eq!(
            marker[3][3],
            if t == 1100. || t == 3800. { 0.25 } else { 0.5 }
        );
        positions.push(marker[0]);
    }
    for i in [2, 5] {
        assert_eq!(positions[i - 1], positions[i]);
        assert!(positions[i][1] < positions[i + 2][1]);
        for axis in 0..3 {
            let middle = (positions[i][axis] + positions[i + 2][axis]) * 0.5;
            assert!((positions[i + 1][axis] - middle).abs() < 0.001);
        }
    }

    // La sélection et les sauts ne doivent pas influencer les masques ou les animations.
    let mut scene = json!({
        "start":0,"end":1000,"size":[608,1080],"output":[1080,1920],
        "rows":[{"id":"global"},{"id":"arabic","subtitle":true,"ranges":[[0,1000]],"background":[],
            "styles":{"text-color":"#eedebb","font-size":56,"width":65,"max-height":240,
                "animation-0":r#"{"variant":17,"duration":250}"#,
                "animation-1":r#"{"variant":28,"unit":"word","duration":250}"#,
                "animation-2":r#"{"variant":8,"unit":"line","repeat":2}"#,
                "animation-3":r#"{"variant":0,"easing":"linear","duration":1000}"#,
                "line-background-enable":true,"line-background-color":"#227799","line-background-height":40,
                "animation-5":r#"{"variant":0}"#,"background-enable":true,"background-color":"#234578",
                "animation-6":r#"{"variant":2}"#,"border-enable":true,"border-width":4,"border-color":"#ead988",
                "animation-11":r#"{"variant":4,"sync":"word","additional":[{"variant":1,"sync":"word"},{"variant":7,"sync":"word"}]}"#,
                "wbw-enable":true,"wbw-color":"#ff0"},
            "curves":{"rotation":[[0,15],[1000,-15]],"scale":[[0,110],[1000,90]]},
            "times":[[0,300],[300,750],[750,1000]],
            "runs":[{"font":"Hafs","text":"الْحَمْدُ ","words":[0]},
                {"font":"Hafs","text":"لِلَّهِ ","words":[1],"lineBreak":true},
                {"font":"Hafs","text":"رَبِّ","words":[2]}]
        }]
    });
    let moving = text::Atlas::default()
        .prepare(vec![serde_json::from_value(scene.clone()).unwrap()])
        .unwrap();
    let mut reference = None;
    for t in [125., 920., 385., 125.] {
        let visible = preview
            .frame(&moving, t, 0., Some(&mut geometry), upload())
            .unwrap();
        assert_eq!(
            visible,
            export.frame(&moving, t, 0., None, upload()).unwrap()
        );
        assert!(!visible.2.is_empty());
        let bars: Vec<_> = visible.2.iter().filter(|q| q[8][0] == 30.).collect();
        assert_eq!(bars.len(), 2);
        if t == 125. {
            assert!(bars[0][8][1] > 0. && bars[0][8][1] < 1.);
            assert_eq!(bars[1][8][1], 0.);
        } else if t == 920. {
            assert_eq!(bars[0][8][1], 1.);
            assert!(bars[1][8][1] > 0. && bars[1][8][1] < 1.);
        }
        if t == 125. {
            if let Some(first) = reference {
                assert_eq!(visible, first);
            }
            reference = Some(visible);
        }
    }
    // La 3D garde les deux mots liés. Le mot isolé reprend la main dès qu'elle est désactivée.
    for (variant, rhythm, enabled) in [(0, 0, false), (0, 0, true), (0, 2, true), (20, 0, true)] {
        let mut isolated = scene.clone();
        let row = &mut isolated["rows"][1];
        row["curves"] = json!({});
        row["links"] = json!([1]);
        row["times"] = json!([[0, 200], [200, 1000]]);
        row["styles"] = json!({
            "text-color":"#ffffff","font-size":52,"verse-number-color":"#ff0000",
            "animation-13":json!({"variant":variant,"enabled":enabled,"camera":{"rhythm":rhythm,"groupHighlight":1,"drift":0}}).to_string(),
            "animation-11":r#"{"variant":20,"sync":"word","maddMin":100,"additional":[{"variant":13,"sync":"word","fadeIn":0,"fadeOut":0}]}"#
        });
        if variant == 20 {
            row["styles"]["animation-13"] = json!(
                r#"{"variant":20,"camera":{"rhythm":0,"exitDepth":46,"entryDepth":55,"spacingZ":76,"depthFade":78,"focusBlur":1.8,"distance":-30}}"#
            );
        }
        row["runs"] = json!([
            {"font":"Hafs","text":"وَلَا ","words":[0],"color":"#00ff00","edit":"first"},
            {"font":"Hafs","text":"ٱلضَّآلِّينَ","words":[1],"edit":"second","madds":[[3,220,500],[6,570,750]]},
            {"font":"Hafs","text":" ٧","words":[1],"verse":true}
        ]);
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(isolated).unwrap()])
            .unwrap();
        let mut anchor = None;
        for time in [100., 410., 550., 619., 620., 630., 750., 920., 880., 620.] {
            let frame = preview
                .frame(&atlas, time, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                frame,
                export.frame(&atlas, time, 0., None, upload()).unwrap()
            );
            let glyphs: Vec<_> = frame
                .2
                .iter()
                .filter(|q| q[4][0] == 1. && q[3][3] > 0.)
                .collect();
            assert!(!glyphs.is_empty());
            assert_eq!(
                glyphs.iter().any(|q| q[3][0] == 0.),
                enabled || time == 100.
            );
            // Le fondu de 300 ms doit finir 80 ms avant la coupe à 1 000 ms.
            assert_eq!(glyphs.iter().any(|q| q[3][1] == 0.), time > 620.);
            let layers = serde_json::to_value(&geometry).unwrap();
            assert_eq!(layers["layers"][0]["frame"][2], 608.);
            let words = layers["words"].as_array().unwrap();
            assert_eq!(words.len(), if enabled { 2 } else { 1 });
            assert_eq!(
                words.iter().any(|w| w[0] == "first"),
                enabled || time == 100.
            );
            assert_eq!(
                words.iter().any(|w| w[0] == "second"),
                enabled || time > 100.
            );
            if time == 550. {
                assert!(glyphs
                    .iter()
                    .any(|q| q[13][0] == 130. && q[13][1] > 0. && q[13][1] < 1.));
            }
            if variant == 0 && time > 200. {
                // Sans dérive de caméra, ni la première lettre ni le pivot 3D ne bougent.
                let first = glyphs
                    .iter()
                    .filter(|q| q[3][0] != 0. && q[3][1] != 0.)
                    .max_by(|a, b| a[0][0].total_cmp(&b[0][0]))
                    .unwrap();
                let position = [first[0][0], first[14][0], first[14][1]];
                let initial = anchor.get_or_insert(position);
                for i in 0..3 {
                    assert!(
                        (initial[i] - position[i]).abs() < 0.001,
                        "{time} {initial:?} {position:?}"
                    );
                }
            }
        }
    }
    // Les décors suivent le bord du madd visible, même sur le deuxième plan 3D.
    for orbit in [false, true] {
        let mut sample = scene.clone();
        let row = &mut sample["rows"][1];
        row["curves"] = json!({});
        row["times"] = json!([[0, 100], [100, 1000]]);
        row["styles"] = json!({
            "text-color":"#ffffff","font-size":52,"wbw-color":"#00ffff","wbw-enable":true,
            "line-background-enable":true,"line-background-color":"#ff0000",
            "line-background-padding":0,"line-background-height":6,
            "animation-3":r#"{"variant":0,"additional":[{"variant":8,"sync":"word"}]}"#,
            "animation-11":r#"{"variant":9,"sync":"word","appearance":{"paddingX":0},"additional":[{"variant":20,"sync":"word","maddMin":100},{"variant":13,"sync":"word"},{"variant":5,"sync":"word","appearance":{"size":119}},{"variant":3,"sync":"word","appearance":{"paddingX":0}}]}"#
        });
        if orbit {
            row["styles"]["animation-13"] =
                json!(r#"{"variant":0,"camera":{"rhythm":2,"drift":0}}"#);
        }
        row["runs"] = json!([
            {"font":"Hafs","text":"وَلَا ","words":[0]},
            {"font":"Hafs","text":"ٱلضَّآلِّينَ","words":[1],"madds":[[3,140,670],[6,740,880]]}
        ]);
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(sample).unwrap()])
            .unwrap();
        let mut anchor = None;
        for time in [365., 560., 365.] {
            let frame = preview
                .frame(&atlas, time, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                frame,
                export.frame(&atlas, time, 0., None, upload()).unwrap()
            );
            let bridge = frame
                .2
                .iter()
                .find(|q| q[4][0] == 1. && q[1][2] == 1.)
                .unwrap();
            let mut bars: Vec<_> = frame
                .2
                .iter()
                .filter(|q| q[4][0] == 0. && q[3][3] > 0.)
                .collect();
            if orbit {
                // La 3D montre aussi les deux décors du plan précédent.
                assert_eq!(bars.len(), 7);
                bars.retain(|q| q[14] == bridge[14]);
            }
            // Draw RTL, capsule et Reading Bar couvrent le même mot. Quill suit sa lecture.
            assert_eq!(bars.len(), 5);
            let right = bridge[0][0] + bridge[0][2];
            let pivot = anchor.get_or_insert([right, bridge[14][0]]);
            assert!((right - pivot[0]).abs() < 0.001 && (bridge[14][0] - pivot[1]).abs() < 0.001);
            for bar in [bars[0], bars[1], bars[4]] {
                assert!((bar[0][0] - bridge[0][0]).abs() < 0.001);
                assert_eq!(bar[14], bridge[14]);
                assert!((bar[0][2] - bars[0][0][2]).abs() < 0.001);
            }
            assert!((bars[2][0][0] + bars[2][0][2] - bars[0][0][0] - bars[0][0][2]).abs() < 0.001);
        }
    }
    // Même pose après recherche inverse, avec ou sans la géométrie de sélection.
    for i in 0..3 {
        scene["rows"][1]["runs"][i]["edit"] = json!(i.to_string());
    }
    for variant in 0..27 {
        for rhythm in [1, 2, 3] {
            scene["rows"][1]["styles"]["animation-13"] =
                json!(json!({"variant":variant,"camera":{"rhythm":rhythm}}).to_string());
            let atlas = text::Atlas::default()
                .prepare(vec![serde_json::from_value(scene.clone()).unwrap()])
                .unwrap();
            let first = export.frame(&atlas, 290., 0., None, upload()).unwrap();
            for time in [299., 300., 301., 880., 290.] {
                let rendered = preview
                    .frame(&atlas, time, 0., Some(&mut geometry), upload())
                    .unwrap();
                assert_eq!(
                    rendered,
                    export.frame(&atlas, time, 0., None, upload()).unwrap()
                );
                let visible = rendered.2.iter().any(|q| q[4][0] == 1. && q[3][3] > 0.);
                // Un plan derrière la caméra ne doit pas intercepter le pinceau.
                let hits = serde_json::to_value(&geometry).unwrap();
                assert_eq!(
                    hits["words"]
                        .as_array()
                        .is_some_and(|words| !words.is_empty()),
                    visible,
                    "{variant} {rhythm} {time}"
                );
                assert!(variant >= 15 || visible);
                assert!(rendered.2.iter().flatten().flatten().all(|v| v.is_finite()));
                if time == 290. {
                    assert_eq!(first, rendered)
                }
            }
        }
    }
    // À tête de lecture fixe, seul le survol de la piste pilote fait avancer la salle.
    let mut hover = scene.clone();
    hover["rows"][1]["styles"]["animation-13"] = json!(r#"{"variant":4}"#);
    hover["rows"][1]["styles"]["preview-motion"] = json!(13);
    hover["environment"] = json!({
        "kind":2,"pilot":"arabic","mode":0,"blend":0,"opacity":1,"parallax":0.6,
        "pan_x":0,"pan_y":0,"zoom":1,"edge":0,"edge_blur":0,"blur":0,"brightness":1,
        "tint":[1,0.6,0.2],"follow":1,"depth":1,"light":1,"floor":0,"fog":0.4,
        "dust":0.1,"reflection":0.5,"seed":123,"start":0,"end":1000
    });
    let hovered = text::Atlas::default()
        .prepare(vec![serde_json::from_value(hover.clone()).unwrap()])
        .unwrap();
    let first = preview.frame(&hovered, 825., 0., None, upload()).unwrap();
    assert_eq!(first.4, 0.);
    hovered
        .hover
        .as_ref()
        .unwrap()
        .set(std::time::Instant::now() - std::time::Duration::from_millis(500))
        .unwrap();
    let later = preview.frame(&hovered, 825., 0., None, upload()).unwrap();
    assert_ne!(hovered.eye(first.4), hovered.eye(later.4));
    hover["environment"]["pilot"] = json!("en");
    let other = text::Atlas::default()
        .prepare(vec![serde_json::from_value(hover).unwrap()])
        .unwrap();
    assert_eq!(
        preview.frame(&other, 825., 0., None, upload()).unwrap().4,
        825.
    );

    // La hauteur ne modifie ni la largeur ni la position horizontale de la barre.
    for camera in [false, true] {
        let mut bars = scene.clone();
        let row = &mut bars["rows"][1];
        row["runs"][1]["lineBreak"] = json!(false);
        row["styles"] = json!({"font-size":42,"text-color":"#ffffff","line-background-enable":true,
            "line-background-color":"#046158","line-background-height":20,"line-background-padding":0});
        if camera {
            row["styles"]["animation-13"] = json!(r#"{"variant":0,"camera":{"rhythm":2}}"#);
        }
        row["curves"] = json!({"line-background-height":[[0,20],[50,80]],
            "line-background-padding":[[50,0],[100,12]]});
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(bars).unwrap()])
            .unwrap();
        let mut widths = Vec::new();
        for time in [0., 50., 100.] {
            let frame = preview
                .frame(&atlas, time, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                frame,
                export.frame(&atlas, time, 0., None, upload()).unwrap()
            );
            // Le tri en profondeur change au cours du mouvement de caméra.
            let mut areas: Vec<_> = frame
                .2
                .iter()
                .filter(|q| q[4][0] == 0. && q[5][3] == 1.)
                .map(|q| q[0])
                .collect();
            areas.sort_by(|a, b| a[0].total_cmp(&b[0]));
            assert_eq!(areas.len(), if camera { 3 } else { 1 });
            assert!(areas
                .iter()
                .all(|a| a[3] == if time == 0. { 20. } else { 80. }));
            widths.push(areas);
        }
        for i in 0..widths[0].len() {
            let [x, _, w, _] = widths[0][i];
            assert_eq!(widths[1][i][0], x);
            assert_eq!(widths[1][i][2], w);
            assert!((widths[2][i][0] - x + 12.).abs() < 0.001);
            assert!((widths[2][i][2] - w - 24.).abs() < 0.001);
        }
    }
    // Une seule bande pour les deux mots liés, sans changement de plan au milieu du groupe.
    for active_only in [false, true] {
        let mut linked = scene.clone();
        let row = &mut linked["rows"][1];
        row["curves"] = json!({});
        row["links"] = json!([1]);
        row["runs"][1]["lineBreak"] = json!(false);
        row["styles"] = json!({
            "text-color":"#ffffff","font-size":42,"line-background-enable":true,
            "line-background-color":"#046158","line-background-height":56,
            "animation-13":r#"{"variant":0,"camera":{"rhythm":2,"travel":200}}"#
        });
        if active_only {
            row["styles"]["line-background-3d"] = json!("active-word");
        }
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(linked).unwrap()])
            .unwrap();
        for time in [299., 301., 749., 750., 751., 875.] {
            let frame = preview
                .frame(&atlas, time, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                frame,
                export.frame(&atlas, time, 0., None, upload()).unwrap()
            );
            let bars: Vec<_> = frame
                .2
                .iter()
                .filter(|q| q[4][0] == 0. && q[5][3] == 1.)
                .collect();
            assert_eq!(bars.len(), 2);
            let mut visible = 0;
            for bar in bars {
                if bar[3][3] > 0. {
                    visible += 1;
                    assert!(frame
                        .2
                        .iter()
                        .any(|q| q[4][0] == 1. && q[14] == bar[14] && q[2] == bar[2]));
                }
            }
            assert_eq!(
                visible,
                if active_only && !(749.0..=751.0).contains(&time) {
                    1
                } else {
                    2
                }
            );
        }
    }
    // Le fond et le contour du passage de témoin ont des opacités indépendantes.
    for (enabled, width) in [(true, 4), (false, 4), (true, 0)] {
        let mut linked = scene.clone();
        let row = &mut linked["rows"][1];
        row["curves"] = json!({});
        row["links"] = json!([1]);
        row["runs"][1]["lineBreak"] = json!(false);
        row["styles"] = json!({"font-size":42,"text-color":"#ffffff","wbw-enable":true,
            "animation-11":json!({"variant":14,"sync":"word","design":{"color":"#11aa66","opacity":60,
                "borderEnabled":enabled,"borderWidth":width,"borderOpacity":35,"borderColor":"#ffaa33",
                "radius":28,"padX":12,"padY":10,"travel":300}}).to_string()});
        let atlas = text::Atlas::default()
            .prepare(vec![serde_json::from_value(linked).unwrap()])
            .unwrap();
        for time in [299., 301., 750., 799., 880.] {
            let frame = preview
                .frame(&atlas, time, 0., Some(&mut geometry), upload())
                .unwrap();
            assert_eq!(
                frame,
                export.frame(&atlas, time, 0., None, upload()).unwrap()
            );
            let boxes: Vec<_> = frame.2.iter().filter(|q| q[4][0] == 0.).collect();
            assert_eq!(boxes.len(), 1 + usize::from(enabled && width > 0));
            assert!((boxes[0][3][3] - 0.6).abs() < 0.001);
            if let Some(border) = boxes.get(1) {
                assert!((border[3][3] - 0.35).abs() < 0.001);
            }
        }
    }
    scene["rows"][1]["runs"] = json!([]);
    scene["rows"][1]["ranges"] = json!([]);
    let gap = text::Atlas::default()
        .prepare(vec![serde_json::from_value(scene).unwrap()])
        .unwrap();
    assert!(preview
        .frame(&gap, 100., 0., Some(&mut geometry), upload())
        .unwrap()
        .2
        .is_empty());
}

/// Measures visible text projection separately from the hardware-dependent raster pass.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Requires a wgpu adapter"]
fn animation_projection_cost() {
    use serde_json::json;
    use std::{hint::black_box, time::Instant};
    let gpu = Gpu::new(
        None,
        &View {
            size: [320, 180],
            rect: [0., 0., 320., 180.],
            clip: [0., 0., 320., 180.],
        },
    )
    .unwrap();
    let upload = || text::Upload {
        motion: true,
        waveform: &[],
        viewport_width: 320.,
        queue: &gpu.queue,
        texture: &gpu.text.mask,
    };
    for (effects, animated) in [(false, false), (true, false), (true, true)] {
        let captions = (0..1000).map(|i|{
            let start=i*3000;
            let mut rows = vec![json!({"id":"global", "styles":{"anti-collision":true}})];
            for id in ["arabic","en","fr"] {
                let runs= (0..12).map(|word|json!({
                    "font":"Hafs","text":if id=="arabic"{"الْحَمْدُ"}else{"Lecture"},"words":[word]
                })).collect::<Vec<_>>();
                let times=(0..12).map(|word|[start+word*250,start+word*250+249]).collect::<Vec<_>>();
                let mut row=json!({"id":id,"subtitle":true,"runs":runs,"times":times,"ranges":[[start,start+3000]],
                    "styles":{"text-color":"#ffffff","max-height":200,"font-size":42,
                        "text-glow-enable":effects,"text-glow-color":"#9191ff","text-glow-blur":8,
                        "outline-enable":effects,"text-outline":2,"text-outline-color":"#444444",
                        "line-background-enable":effects,"line-background-color":"#303030","line-background-height":40}
                });
                if animated {
                    for (family,variant) in [(0,1),(1,2),(2,8),(3,0),(4,1),(7,3)] {
                        row["styles"][format!("animation-{family}")]=json!(json!({"variant":variant}).to_string());
                    }
                }
                rows.push(row);
            }
            serde_json::from_value(json!({"start":start,"end":start+3000,"fps":30,
                "size":[1920,1080],"output":[1920,1080],"rows":rows})).unwrap()
        }).collect();
        let atlas = text::Atlas::default().prepare(captions).unwrap();
        let mut cache = text::Cache::default();
        for round in 0..4 {
            let at = Instant::now();
            let mut quads = 0;
            for i in 0..1000 {
                let output = cache
                    .frame(
                        &atlas,
                        (i * 3000 + i * 37 % 3000) as f64,
                        0.,
                        None,
                        upload(),
                    )
                    .unwrap();
                quads += black_box(output.2.len());
            }
            println!(
                "effects={effects} animated={animated} round={round} {quads} quads, {:.2} us/frame",
                at.elapsed().as_secs_f64() * 1000.
            );
        }
    }
}
