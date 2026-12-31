//! Les protections de la session restent identiques dans l'activité et les deux moteurs Android.
#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Compatibility {
    #[cfg(target_os = "android")]
    pub crash_diagnostics: bool,
    pub basic: bool,
    pub allow_vulkan: bool,
    pub allow_gles: bool,
    pub effects: bool,
    pub environment: bool,
    pub motion: bool,
    pub hardware_encode: bool,
    pub h265_hardware: bool,
    pub hardware_decode: bool,
    pub decoder_budget_mb: u32,
    pub preview_fps: u32,
    pub preview_percent: u32,
}

impl Default for Compatibility {
    /// Conserve les plafonds historiques sur les autres plateformes et en l'absence de règle.
    fn default() -> Self {
        Self {
            #[cfg(target_os = "android")]
            crash_diagnostics: false,
            basic: false,
            allow_vulkan: true,
            allow_gles: true,
            effects: true,
            environment: true,
            motion: true,
            hardware_encode: true,
            h265_hardware: true,
            hardware_decode: false,
            decoder_budget_mb: if cfg!(target_os = "android") {
                384
            } else {
                1024
            },
            preview_fps: 0,
            preview_percent: 100,
        }
    }
}

/// Ne lit le catalogue ni sur le réseau ni sur disque depuis le moteur de rendu.
pub(super) fn compatibility() -> Compatibility {
    #[cfg(target_os = "android")]
    {
        static CONFIG: std::sync::OnceLock<Compatibility> = std::sync::OnceLock::new();
        if let Some(value) = CONFIG.get() {
            return *value;
        }
        if let Ok(value) = android_json("renderSettings")
            .and_then(|v| serde_json::from_value(v).map_err(super::err))
        {
            return *CONFIG.get_or_init(|| value);
        }
    }
    Compatibility::default()
}

/// Lit une valeur native dans un cadre local, même sur le thread Java persistant du service.
#[cfg(target_os = "android")]
pub(super) fn android_json(method: &str) -> Result<serde_json::Value, String> {
    use super::err;
    let vm = unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }
        .map_err(err)?;
    let mut env = vm.attach_current_thread().map_err(err)?;
    env.with_local_frame(16, |env| -> Result<_, jni::errors::Error> {
        let response =
            crate::android::media::call_activity(env, method, "()Ljava/lang/String;", &[])
                .map_err(|_| jni::errors::Error::JavaException)?
                .l()?;
        let data: String = env
            .get_string(&jni::objects::JString::from(response))?
            .into();
        Ok(data)
    })
    .map_err(err)
    .and_then(|data| serde_json::from_str(&data).map_err(err))
}

/// La sonde réutilise l'adaptateur déjà choisi, sans initialiser de pilote pour le diagnostic.
#[cfg(target_os = "android")]
pub(super) fn record_adapter(info: &wgpu::AdapterInfo) {
    use jni::objects::JValue;
    let Ok(vm) = (unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) })
    else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    let _ = env.with_local_frame(16, |env| -> jni::errors::Result<()> {
        let name = env.new_string(&info.name)?;
        let driver = env.new_string(format!("{} {}", info.driver, info.driver_info))?;
        let backend = env.new_string(format!("{:?}", info.backend))?;
        let _ = crate::android::media::call_activity(
            env,
            "nativeAdapter",
            "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V",
            &[
                JValue::Object(&name),
                JValue::Object(&driver),
                JValue::Object(&backend),
            ],
        );
        Ok(())
    });
}

/// Échantillonne la pression mémoire et thermique au plus une fois par seconde par lecteur.
#[cfg(target_os = "android")]
pub(super) fn memory_pressure() -> u8 {
    use std::{
        cell::Cell,
        time::{Duration, Instant},
    };
    thread_local! {
        static LAST: Cell<Option<(Instant, u8)>> = const { Cell::new(None) };
    }
    if let Some((_, value)) = LAST
        .get()
        .filter(|(at, _)| at.elapsed() < Duration::from_secs(1))
    {
        return value;
    }
    let value = (|| {
        let vm =
            unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        crate::android::media::call_activity(&mut env, "nativeMemoryPressure", "()I", &[])
            .ok()?
            .i()
            .ok()
            .map(|n| n.clamp(0, 2) as u8)
    })()
    .unwrap_or(0);
    LAST.set(Some((Instant::now(), value)));
    value
}

/// Aucune chaîne arbitraire, donnée du projet ou référence d'installation ne franchit ce pont.
#[cfg(target_os = "android")]
#[repr(i32)]
pub(super) enum Stability {
    Opened = 1,
    Failed = 2,
    Exported = 3,
    ExportFailed = 4,
    Recovered = 5,
}

#[cfg(target_os = "android")]
impl Stability {
    /// Le code Kotlin ne transmet l’événement que si le partage est actif.
    pub(super) fn report(self) {
        let Ok(vm) = (unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) })
        else {
            return;
        };
        if let Ok(mut env) = vm.attach_current_thread() {
            let _ = crate::android::media::call_activity(
                &mut env,
                "nativeStability",
                "(I)V",
                &[jni::objects::JValue::Int(self as i32)],
            );
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Une action ne doit pas désactiver implicitement les autres protections ou changer l'export.
    #[test]
    fn compatibility_defaults_are_independent() {
        let c: Compatibility = serde_json::from_str(
            r#"{"allowGles":false,"h265Hardware":false,"motion":false,"previewPercent":70}"#,
        )
        .unwrap();
        assert!(!c.allow_gles && c.allow_vulkan && c.hardware_encode && !c.h265_hardware);
        assert!(c.effects && c.environment && !c.motion && !c.hardware_decode);
        assert_eq!((c.preview_percent, c.preview_fps), (70, 0));
    }
}
