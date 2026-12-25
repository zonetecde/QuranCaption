//! WebKitGTK compose la vidéo dans le même canevas sous X11 et Wayland.
use super::{export::offscreen, gpu::Gpu, media, text, View, ACTIVE};
use wgpu::{
    BufferDescriptor, BufferUsages, Extent3d, TextureDescriptor, TextureDimension, TextureFormat,
    TextureUsages,
};

/// Transfère uniquement la dernière image de cette fenêtre, sans file de trames en retard.
#[tauri::command]
pub fn preview_frame(window: tauri::WebviewWindow) -> tauri::ipc::Response {
    let workers = ACTIVE.lock().unwrap();
    let bytes = workers
        .get(window.label())
        .map(|w| std::mem::take(&mut w.status.lock().unwrap().frame))
        .unwrap_or_default();
    tauri::ipc::Response::new(bytes)
}

/// Exécute les scénarios IPC uniquement dans le paquet de test du runner Linux.
#[cfg(feature = "linux-ci")]
pub(crate) fn check_bundle(view: &tauri::Webview) {
    use tauri::{Listener, Manager};
    let Ok(dir) = std::env::var("QC_V4_SMOKE") else {
        return;
    };
    let app = view.app_handle().clone();
    app.clone().once("qc-macos-result", move |event| {
        let report = event.payload();
        println!("QC_LINUX_RESULT {report}");
        let result = serde_json::from_str::<serde_json::Value>(report).unwrap_or_default();
        app.exit(if result["error"] == "" { 0 } else { 1 });
    });
    let args = serde_json::json!({
        "dir": dir,
        "metal": false,
        "audio": true,
        "linux": true,
        "reopen": std::env::var_os("QC_REOPEN").is_some(),
    });
    let script = include_str!("../../../tests/macos/preview.js")
        .trim()
        .trim_end_matches(';');
    view.eval(format!("({script})({args});"))
        .expect("WebKitGTK");
}

impl Gpu {
    /// Rend la zone vidéo seule. Le navigateur applique le rognage et les transformations CSS.
    pub fn present(
        &mut self,
        view: &View,
        layers: &media::Layers,
        time_ms: f64,
        reduced: bool,
    ) -> Result<Option<text::FrameGeometry>, String> {
        let [_, _, w, h] = view.rect;
        let limit = if !reduced {
            1920.0
        } else if self.software {
            960.0
        } else {
            (w.max(h) * (2.0 / 3.0)).clamp(960.0, 1280.0)
        };
        let scale = (limit / w.max(h)).min(1.0);
        let width = (w * scale).round().max(1.) as u32;
        let height = (h * scale).round().max(1.) as u32;
        let rect = [0., 0., width as f32, height as f32];
        let local = View {
            size: [width, height],
            rect,
            clip: rect,
        };
        let stride = (width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let (image, buffer) = self
            .readback
            .take()
            .filter(|(t, _)| t.width() == width && t.height() == height)
            .unwrap_or_else(|| {
                let image = self.device.create_texture(&TextureDescriptor {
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
                    usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
                    view_formats: &[],
                });
                let buffer = self.device.create_buffer(&BufferDescriptor {
                    label: None,
                    size: u64::from(stride) * u64::from(height),
                    usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
                (image, buffer)
            });
        let mut geometry = text::FrameGeometry::default();
        let mut commands = self.encode(
            &image.create_view(&Default::default()),
            &local,
            layers,
            time_ms,
            0.,
            Some(&mut geometry),
        )?;
        offscreen::copy_rgba(&mut commands, &image, &buffer, stride);
        let (submitted, rx) = offscreen::submit(self, commands, &buffer);
        offscreen::wait(&self.device, submitted, rx)?;
        // Largeur en tête, puis lignes RGBA contiguës, sans le remplissage de wgpu.
        // Réutiliser la trame non consommée sans copier chaque ligne si elle est déjà alignée.
        self.frame.clear();
        self.frame.reserve((4 + width * height * 4) as usize);
        self.frame.extend_from_slice(&width.to_le_bytes());
        {
            let bytes = buffer.slice(..).get_mapped_range();
            if stride == width * 4 {
                self.frame.extend_from_slice(&bytes);
            } else {
                for line in bytes.chunks_exact(stride as usize) {
                    self.frame.extend_from_slice(&line[..width as usize * 4]);
                }
            }
        }
        buffer.unmap();
        self.readback = Some((image, buffer));
        Ok(Some(geometry))
    }
}
