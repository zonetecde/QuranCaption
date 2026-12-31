use super::Renderer;
use serde_json::json;
#[cfg(any(windows, test))]
use serde_json::Value;

#[cfg(all(windows, target_arch = "x86_64"))]
pub(super) static WARP_LOADED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[derive(Default)]
pub(crate) struct Context {
    renderer: Option<Renderer>,
    adapter: Option<wgpu::AdapterInfo>,
    #[cfg(windows)]
    removed_reason: Option<Box<dyn Fn() -> Option<i32>>>,
}

/// Mémorise le mode même si la création du périphérique échoue.
pub(super) fn begin(renderer: Renderer) {
    if super::super::ADAPTER.take().is_some() {
        super::super::ADAPTER.set(Some(Context {
            renderer: Some(renderer),
            ..Default::default()
        }));
    }
}

/// Conserve le périphérique wgpu et ses bibliothèques DirectX jusqu'au dernier diagnostic.
pub(super) fn selected(_device: &wgpu::Device, info: &wgpu::AdapterInfo) {
    let Some(mut context) = super::super::ADAPTER.take() else {
        return;
    };
    context.adapter = Some(info.clone());
    #[cfg(desktop)]
    crate::app::crashes::desktop::graphics(info, context.renderer.map(|r| format!("{r:?}")));
    #[cfg(windows)]
    if info.backend == wgpu::Backend::Dx12 {
        let device = _device.clone();
        context.removed_reason = Some(Box::new(move || {
            // Une référence COM seule peut survivre au déchargement de d3d12.dll.
            let hal = unsafe { device.as_hal::<wgpu::hal::api::Dx12>() }?;
            unsafe { hal.raw_device().GetDeviceRemovedReason() }
                .err()
                .map(|e| e.code().0)
        }));
    }
    super::super::ADAPTER.set(Some(context));
}

/// Réduit les erreurs internes à des catégories stables, sans les libellés des ressources.
fn classify(message: &str) -> (&'static str, &'static str) {
    if message == "GPU_SUBMISSION_TIMEOUT" {
        return ("submit", "submission_timeout");
    }
    let op = if message.contains("Surface::present") {
        "present"
    } else if message.contains("Surface::get_current_texture") {
        "acquire"
    } else if message.contains("Surface::configure") {
        "configure"
    } else if message.contains("create_render_pipeline") {
        "pipeline"
    } else if message.contains("Texture::create_view") {
        "texture_view"
    } else if message.contains("Queue::submit") {
        "submit"
    } else if message.starts_with("Renderer ") {
        "initialize"
    } else {
        "unknown"
    };
    let reason = if message.contains("device is lost") || message == "GPU_DEVICE_LOST" {
        "device_lost"
    } else if message.contains("Not enough memory") || message.contains("Out of Memory") {
        "out_of_memory"
    } else if message.contains("not configured for presentation") {
        "not_configured"
    } else if message.contains("Surface image is already acquired") {
        "already_acquired"
    } else if message.contains("Texture has been destroyed") {
        "texture_destroyed"
    } else if message.contains("Surface is invalid") || message == "GPU_SURFACE_ERROR" {
        "surface"
    } else if message.contains("Validation Error") {
        "validation"
    } else {
        "unknown"
    };
    (op, reason)
}

impl Context {
    /// N'interroge Windows et le pilote que lors d'une erreur graphique.
    pub(crate) fn append(&self, error: &mut String, message: &str) {
        if let Some(info) = &self.adapter {
            error.push_str(&format!(
                "\nGPU {:?} {}:{} {}",
                info.backend, info.vendor, info.device, info.name
            ));
        }
        let Some(renderer) = self.renderer else {
            return;
        };
        let (op, reason) = classify(message);
        let mut fields = json!({
            "renderer_mode": format!("{renderer:?}"),
            "gpu_operation": op,
            "gpu_reason": reason,
        });
        if let Some(info) = &self.adapter {
            fields["gpu_type"] = json!(format!("{:?}", info.device_type));
        }
        #[cfg(windows)]
        {
            if let Some(code) = self.removed_reason.as_ref().and_then(|query| query()) {
                fields["dxgi_removed_reason"] = json!(format!("0x{code:08X}"));
            }
            #[cfg(target_arch = "x86_64")]
            if self.adapter.as_ref().is_some_and(|a| {
                a.backend == wgpu::Backend::Dx12 && a.device_type == wgpu::DeviceType::Cpu
            }) {
                fields["warp_loaded"] =
                    json!(WARP_LOADED.load(std::sync::atomic::Ordering::Acquire));
            }
            display(&mut fields);
        }
        error.push_str(&format!("\nGraphics {fields}"));
    }
}

/// L'écran principal peut utiliser une autre carte que le moteur logiciel de Direct3D.
#[cfg(windows)]
fn display(fields: &mut Value) {
    use windows_sys::Win32::{
        Graphics::Gdi::{EnumDisplayDevicesW, DISPLAY_DEVICEW, DISPLAY_DEVICE_PRIMARY_DEVICE},
        System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ},
        UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION},
    };
    fields["windows_build"] =
        json!(sysinfo::System::kernel_version().and_then(|s| s.parse::<u32>().ok()));
    fields["remote_session"] = json!(unsafe { GetSystemMetrics(SM_REMOTESESSION) } != 0);
    for index in 0..32 {
        let mut screen = DISPLAY_DEVICEW::default();
        screen.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        // Structure de sortie et tampon UTF-16 de taille fixe. Aucun chemin n'est transmis.
        if unsafe { EnumDisplayDevicesW(std::ptr::null(), index, &mut screen, 0) } == 0 {
            break;
        }
        if screen.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE == 0 {
            continue;
        }
        let id = String::from_utf16_lossy(&screen.DeviceID);
        for (marker, field) in [("VEN_", "display_vendor"), ("DEV_", "display_device")] {
            if let Some((_, value)) = id.split_once(marker) {
                if let Some(code) = value.get(..4).and_then(|s| u16::from_str_radix(s, 16).ok()) {
                    fields[field] = json!(code);
                }
            }
        }
        let key = String::from_utf16_lossy(&screen.DeviceKey);
        let prefix = r"\Registry\Machine\";
        if key
            .get(..prefix.len())
            .is_some_and(|s| s.eq_ignore_ascii_case(prefix))
        {
            let mut version = [0u16; 64];
            let mut bytes = std::mem::size_of_val(&version) as u32;
            let status = unsafe {
                RegGetValueW(
                    HKEY_LOCAL_MACHINE,
                    screen.DeviceKey[prefix.len()..].as_ptr(),
                    windows_sys::core::w!("DriverVersion"),
                    RRF_RT_REG_SZ,
                    std::ptr::null_mut(),
                    version.as_mut_ptr().cast(),
                    &mut bytes,
                )
            };
            if status == 0 {
                let v = String::from_utf16_lossy(&version);
                let v = v.trim_end_matches('\0');
                if !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
                    fields["display_driver"] = json!(v);
                }
            }
        }
        break;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vérifie la fermeture de projets successifs avec DirectX matériel ou logiciel.
    #[cfg(windows)]
    #[test]
    #[ignore = "Nécessite DirectX 12 et WARP"]
    fn dx12_diagnostic_lifetime() {
        use crate::render::{catch_render, gpu::Gpu, View};
        let view = View {
            size: [320, 180],
            rect: [0., 0., 320., 180.],
            clip: [0.; 4],
        };
        for renderer in [Renderer::Auto, Renderer::Cpu] {
            let signal = catch_render(|| {
                let gpu = Gpu::with_renderer(None, &view, renderer)?;
                // Après la fermeture, seul le rappel du périphérique détient encore ce signal.
                let signal = std::sync::Arc::downgrade(&gpu.lost);
                drop(gpu);
                assert!(signal.upgrade().is_some(), "{renderer:?}");
                Ok(signal)
            })
            .unwrap();
            assert!(signal.upgrade().is_none(), "{renderer:?}");
        }
    }

    /// Exerce le vrai périphérique WARP avec une erreur simulée, sans perdre le périphérique système.
    #[cfg(windows)]
    #[test]
    #[ignore = "Nécessite WARP"]
    fn warp_diagnostic() {
        use crate::render::{catch_render, gpu::Gpu, View};
        let error = catch_render::<()>(|| {
            let view = View {
                size: [320, 180],
                rect: [0., 0., 320., 180.],
                clip: [0.; 4],
            };
            let _gpu = Gpu::with_renderer(None, &view, Renderer::Cpu)?;
            Err("GPU_DEVICE_LOST".into())
        })
        .unwrap_err();
        assert!(super::super::recoverable(&error), "{error}");
        let fields: Value =
            serde_json::from_str(error.split_once("\nGraphics ").unwrap().1).unwrap();
        eprintln!("WARP diagnostics: {fields}");
        assert_eq!(fields["gpu_type"], "Cpu");
        assert_eq!(fields["renderer_mode"], "Cpu");
        assert_eq!(fields["gpu_reason"], "device_lost");
        assert!(fields["dxgi_removed_reason"].is_null());
        assert!(fields["windows_build"].is_number());
        assert!(fields["remote_session"].is_boolean());
    }

    /// Ne transmet ni texte brut de wgpu ni chemins.
    #[test]
    fn graphics_failure_details() {
        let mut error = String::new();
        let context = Context {
            renderer: Some(Renderer::Auto),
            #[cfg(windows)]
            removed_reason: Some(Box::new(|| Some(0x887A0006u32 as i32))),
            ..Default::default()
        };
        context.append(
            &mut error,
            "Error in Surface::present: Parent device is lost /Users/private/test",
        );
        let fields: Value =
            serde_json::from_str(error.trim().strip_prefix("Graphics ").unwrap()).unwrap();
        assert_eq!(fields["gpu_operation"], "present");
        assert_eq!(fields["gpu_reason"], "device_lost");
        #[cfg(windows)]
        assert_eq!(fields["dxgi_removed_reason"], "0x887A0006");
        assert!(!error.contains("private"));
        assert_eq!(classify("GPU_DEVICE_LOST").1, "device_lost");
        assert_eq!(classify("GPU_SUBMISSION_TIMEOUT"), ("submit", "submission_timeout"));
    }
}
