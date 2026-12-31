//! Dernier état technique des rendus en cours. Aucun accès disque ni appel Java sur le rendu.
use super::{media, FrameRate};
#[cfg(desktop)]
use crate::app::crashes::desktop::record_renders;
use serde::Serialize;
use std::{
    sync::{mpsc, Arc, OnceLock, Weak},
    time::{Duration, Instant},
};

#[derive(Clone, Default, Serialize)]
struct Snapshot {
    kind: &'static str,
    stage: &'static str,
    width: u32,
    height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    fps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    codec: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    encoder: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    progress_permille: Option<u32>,
    video_tracks: u16,
    effects: Vec<String>,
    retries: u16,
}

type Update = (Weak<()>, Option<Snapshot>);
static SENDER: OnceLock<Option<mpsc::SyncSender<Update>>> = OnceLock::new();

pub(super) struct Capture {
    token: Arc<()>,
    sender: mpsc::SyncSender<Update>,
    sample: Snapshot,
    last: Option<Instant>,
}

impl Capture {
    /// Le rendu continue sans collecte si le moniteur ou le thread auxiliaire est indisponible.
    pub(super) fn start(
        kind: &'static str,
        [width, height]: [u32; 2],
        retries: u16,
    ) -> Option<Self> {
        #[cfg(desktop)]
        if !crate::app::crashes::desktop::monitoring() {
            return None;
        }
        #[cfg(target_os = "android")]
        if !super::service::worker() || !super::compatibility().crash_diagnostics {
            return None;
        }
        let sender = SENDER
            .get_or_init(|| {
                let (tx, rx) = mpsc::sync_channel(12);
                std::thread::Builder::new()
                    .name("render-diagnostics".into())
                    .spawn(move || collect(rx, record_renders))
                    .ok()?;
                Some(tx)
            })
            .as_ref()?;
        let capture = Self {
            token: Arc::new(()),
            sender: sender.clone(),
            last: None,
            sample: Snapshot {
                kind,
                stage: "prepare",
                width: width.min(65536),
                height: height.min(65536),
                fps: None,
                codec: None,
                encoder: None,
                progress_permille: None,
                video_tracks: 0,
                effects: Vec::new(),
                retries,
            },
        };
        capture.send();
        Some(capture)
    }

    /// Ne copie ni la ligne de commande ni les noms de médias dans la file.
    pub(super) fn encoder(&mut self, args: &[String]) {
        if let Some(name) = args.windows(2).find(|a| a[0] == "-c:v") {
            (self.sample.codec, self.sample.encoder) = encoder(&name[1]);
        }
        self.stage("encode");
    }

    /// Publie aussi les phases longues qui ne produisent pas d'images.
    pub(super) fn stage(&mut self, stage: &'static str) {
        self.sample.stage = stage;
        self.send();
    }

    /// Suit la cadence cible, y compris les cadences fractionnaires et le plafond adaptatif.
    pub(super) fn timing(&mut self, rate: FrameRate, progress: u32) {
        self.sample.fps = Some(rate.diagnostics_fps());
        self.sample.progress_permille = Some(progress.min(1000));
    }

    /// Échantillonne les passes déjà préparées par le moteur, au plus une fois toutes les deux secondes.
    pub(super) fn frame(
        &mut self,
        size: [u32; 2],
        layers: &media::Layers,
        effects: impl Iterator<Item = &'static str>,
    ) {
        if self
            .last
            .is_some_and(|t| t.elapsed() < Duration::from_secs(2))
        {
            return;
        }
        self.last = Some(Instant::now());
        self.sample.stage = "render";
        self.sample.width = size[0].min(65536);
        self.sample.height = size[1].min(65536);
        self.sample.video_tracks = layers.picture.len().min(u16::MAX as usize) as u16;
        self.sample.effects.clear();
        let transition = layers.picture.iter().any(|layer| layer.incoming.is_some());
        for effect in transition
            .then_some("transition")
            .into_iter()
            .chain((!layers.waveform.is_empty()).then_some("waveform"))
            .chain(effects)
            .take(32)
        {
            let label = effect.to_ascii_lowercase();
            if !self.sample.effects.contains(&label) {
                self.sample.effects.push(label);
            }
        }
        self.send();
    }

    /// Abandonne un relevé si le stockage est lent, sans attendre de place dans la file.
    fn send(&self) {
        let _ = self
            .sender
            .try_send((Arc::downgrade(&self.token), Some(self.sample.clone())));
    }
}

impl Drop for Capture {
    /// Réveille le collecteur pour retirer ce rendu du prochain rapport.
    fn drop(&mut self) {
        let _ = self.sender.try_send((Arc::downgrade(&self.token), None));
    }
}

/// Accepte seulement les encodeurs réellement utilisés par nos sorties FFmpeg.
fn encoder(name: &str) -> (Option<&'static str>, Option<&'static str>) {
    let labels = [
        ("h264", "libx264"),
        ("h264", "libopenh264"),
        ("h264", "h264_nvenc"),
        ("h264", "h264_qsv"),
        ("h264", "h264_amf"),
        ("h264", "h264_videotoolbox"),
        ("h264", "h264_mediacodec"),
        ("h265", "libx265"),
        ("h265", "libkvazaar"),
        ("h265", "hevc_nvenc"),
        ("h265", "hevc_qsv"),
        ("h265", "hevc_amf"),
        ("h265", "hevc_videotoolbox"),
        ("h265", "hevc_mediacodec"),
        ("prores", "prores_ks"),
    ];
    if name == "libvpx-vp9" {
        return (Some("vp9"), Some("libvpx_vp9"));
    }
    labels
        .into_iter()
        .find(|(_, value)| *value == name)
        .map_or((None, None), |(codec, value)| (Some(codec), Some(value)))
}

/// Un seul thread par processus, endormi tant qu'aucun aperçu ou export ne tourne.
fn collect(rx: mpsc::Receiver<Update>, record: impl Fn(&str)) {
    let mut active: Vec<(Weak<()>, Snapshot)> = Vec::new();
    loop {
        let next = if active.is_empty() {
            let Ok(update) = rx.recv() else { return };
            Some(update)
        } else {
            match rx.recv_timeout(Duration::from_secs(30)) {
                Ok(update) => Some(update),
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
                Err(mpsc::RecvTimeoutError::Timeout) => None,
            }
        };
        for (token, sample) in next.into_iter().chain(rx.try_iter()).take(12) {
            active.retain(|(old, _)| !old.ptr_eq(&token));
            if let Some(sample) = sample {
                active.push((token, sample));
            }
        }
        active.retain(|(token, _)| token.strong_count() > 0);
        let samples: Vec<_> = active.iter().rev().take(3).map(|(_, data)| data).collect();
        if let Ok(json) = serde_json::to_string(&samples) {
            record(&json);
        }
    }
}

/// Le service propriétaire du rendu ajoute les relevés Android et applique le partage local.
#[cfg(target_os = "android")]
fn record_renders(json: &str) {
    use jni::objects::JValue;
    let Ok(vm) = (unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) })
    else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    let _ = env.with_local_frame(4, |env| -> jni::errors::Result<()> {
        let value = env.new_string(json)?;
        let _ = crate::android::media::call_activity(
            env,
            "nativeRenderDiagnostics",
            "(Ljava/lang/String;)V",
            &[JValue::Object(&value)],
        );
        Ok(())
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Le collecteur dissocie les rendus concurrents et efface les données après fermeture.
    #[test]
    fn concurrent_renders_keep_separate_lifetimes() {
        let (sender, rx) = mpsc::sync_channel(12);
        let (out, snapshots) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            collect(rx, |json| {
                out.send(serde_json::from_str::<serde_json::Value>(json).unwrap())
                    .unwrap();
            })
        });
        let read = || snapshots.recv_timeout(Duration::from_secs(3)).unwrap();
        let capture = |kind| Capture {
            token: Arc::new(()),
            sender: sender.clone(),
            last: None,
            sample: Snapshot {
                kind,
                stage: "prepare",
                ..Snapshot::default()
            },
        };
        let mut preview = capture("preview");
        preview.timing(
            serde_json::from_str(r#"{"fps":30000,"fpsDenominator":1001}"#).unwrap(),
            721,
        );
        preview.frame(
            [1080, 1920],
            &media::Layers::default(),
            ["fxRain", "fxRain"].into_iter(),
        );
        let first = read();
        assert_eq!(first[0]["effects"], serde_json::json!(["fxrain"]));
        assert_eq!(first[0]["progress_permille"], 721);
        assert!((first[0]["fps"].as_f64().unwrap() - 29.97).abs() < 0.001);
        let mut export = capture("export");
        export.encoder(&[
            "-c:v".into(),
            "libx264".into(),
            "/private/project.mp4".into(),
        ]);
        let both = read();
        assert_eq!(both.as_array().unwrap().len(), 2);
        assert_eq!(both[0]["encoder"], "libx264");
        assert!(!both.to_string().contains("private"));
        drop(export);
        let single = read();
        assert_eq!(single.as_array().unwrap().len(), 1);
        assert_eq!(single[0]["kind"], "preview");
        drop(preview);
        assert_eq!(read(), serde_json::json!([]));
        drop(sender);
        worker.join().unwrap();
    }

    /// Aucun argument inconnu ni nom de projet ne peut devenir un identifiant d'encodeur.
    #[test]
    fn only_known_encoders_are_reported() {
        assert_eq!(
            encoder("hevc_mediacodec"),
            (Some("h265"), Some("hevc_mediacodec"))
        );
        assert_eq!(encoder("libx264"), (Some("h264"), Some("libx264")));
        assert_eq!(encoder("libvpx-vp9"), (Some("vp9"), Some("libvpx_vp9")));
        assert_eq!(encoder("private_project"), (None, None));
    }
}
