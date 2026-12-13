use super::*;
use platform::Pipe;
use std::io::Read;

#[derive(Clone, Debug, Deserialize)]
pub struct Clip {
    pub path: String,
    pub start: f64,
    pub end: f64,
    pub offset: f64,
    image: bool,
    repeat: bool,
    pub volume: f32,
    zoom: f32,
}
impl Clip {
    /// Les clips sont représentés par des intervalles semi-ouverts.
    pub fn active(&self, t: f64) -> bool {
        self.start <= t && t < self.end
    }
}
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Fade {
    pub fade_duration_ms: f64,
    pub video_fade_in_enabled: bool,
    pub video_fade_out_enabled: bool,
    pub audio_fade_in_enabled: bool,
    pub audio_fade_out_enabled: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMedia {
    #[serde(flatten)]
    pub rate: FrameRate,
    pub videos: Vec<Clip>,
    pub audios: Vec<Clip>,
    pub(super) front: Option<Clip>,
    pub duration: f64,
    pub playback_duration: Option<f64>,
    transition: String,
    transition_ms: f64,
    pub fade: Fade,
}
impl Fade {
    /// Calcule la même enveloppe pour la lecture et pour les plages exportées.
    pub fn level(&self, t: f64, total: f64, audio: bool) -> f32 {
        let d = (self.fade_duration_ms / 1000.).min(total);
        if d <= 0. {
            return 1.;
        }
        let (start, end) = if audio {
            (self.audio_fade_in_enabled, self.audio_fade_out_enabled)
        } else {
            (self.video_fade_in_enabled, self.video_fade_out_enabled)
        };
        let mut level = 1f64;
        if start {
            level = level.min(t / d)
        }
        if end {
            level = level.min((total - t) / d)
        }
        level.max(0.) as f32
    }
}
impl ProjectMedia {
    /// Résout une seule fois les URI de la médiathèque, y compris les médias réutilisés.
    pub fn resolve(&mut self, preview: bool) -> Result<(), String> {
        if !self.rate.valid() {
            return Err("fps".into());
        }
        let mut files = std::collections::HashMap::new();
        for clip in self
            .videos
            .iter_mut()
            .chain(&mut self.audios)
            .chain(&mut self.front)
        {
            if !files.contains_key(&clip.path) {
                let file = match platform::local(clip.path.clone()) {
                    Ok(path) => path,
                    Err(e) if preview => {
                        log::warn!("Média indisponible : {e}");
                        String::new()
                    }
                    Err(e) => return Err(e),
                };
                files.insert(clip.path.clone(), file);
            }
            clip.path = files[&clip.path].clone();
        }
        self.videos.retain(|c| !c.path.is_empty());
        self.audios.retain(|c| !c.path.is_empty());
        self.front = self.front.take().filter(|c| !c.path.is_empty());
        Ok(())
    }
}
struct Source {
    size: [u32; 2],
    duration: f64,
}
impl Source {
    /// Détermine le format réel après rotation automatique de la vidéo par FFmpeg.
    fn open(clip: &Clip) -> Result<Self, String> {
        let data: serde_json::Value = serde_json::from_str(&platform::probe(
            [
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height,duration:stream_side_data=rotation:format=duration",
                "-of",
                "json",
                &clip.path,
            ]
            .map(String::from)
            .to_vec(),
        )?)
        .map_err(err)?;
        let stream = &data["streams"][0];
        let mut size = ["width", "height"].map(|k| stream[k].as_u64().unwrap_or_default() as u32);
        if stream["side_data_list"][0]["rotation"]
            .as_i64()
            .unwrap_or(0)
            % 180
            != 0
        {
            size.swap(0, 1)
        }
        if size.iter().any(|v| *v == 0 || *v > 8192) || size[0] * size[1] > 33554432 {
            return Err(format!("{} {size:?}", clip.path));
        }
        let duration = stream["duration"]
            .as_str()
            .or(data["format"]["duration"].as_str())
            .and_then(|v| v.parse().ok())
            .unwrap_or_default();
        Ok(Self { size, duration })
    }
}
pub struct Decoder {
    pipe: Option<Pipe>,
    frames: Option<mpsc::Receiver<Vec<u8>>>,
    recycle: mpsc::Sender<Vec<u8>>,
    worker: Option<thread::JoinHandle<()>>,
    next: u64,
    index: usize,
    size: [u32; 2],
    still: bool,
    last: Option<Vec<u8>>,
    bytes: usize,
}

impl Decoder {
    /// File bornée à trois images. Le recyclage évite de réallouer 8 Mo à chaque trame.
    fn new(
        clip: &Clip,
        index: usize,
        time: f64,
        frame: u64,
        fps: FrameRate,
    ) -> Result<Self, String> {
        let source = Source::open(clip)?;
        let (recycle, pool) = mpsc::channel();
        let mut decoder = Self {
            pipe: None,
            frames: None,
            recycle,
            worker: None,
            next: frame,
            index,
            size: source.size,
            still: clip.image,
            last: None,
            bytes: (source.size[0] * source.size[1] * 4) as usize,
        };
        let mut args = ["-v", "error", "-nostdin", "-threads", "3"]
            .map(String::from)
            .to_vec();
        // Garder l'image dont la durée couvre la coupe. Le filtre élimine le préroulage
        // au temps zéro, sans avancer à l'image suivante entre deux PTS.
        let filter =
            format!("fps={fps}:start_time=0:round=up,tpad=stop_mode=clone:stop_duration=0.25");
        if !clip.image {
            let mut time = clip.offset + (time - clip.start).max(0.);
            if clip.repeat {
                if source.duration > 0. {
                    time %= source.duration;
                }
                args.extend(["-stream_loop", "-1"].map(String::from));
            }
            args.extend([
                "-noaccurate_seek".into(),
                "-ss".into(),
                format!("{time:.8}"),
            ]);
        }
        args.extend(
            [
                "-i",
                &clip.path,
                "-map",
                "0:v:0",
                "-an",
                "-filter_threads",
                "2",
                "-vf",
                if clip.image { "null" } else { &filter },
                "-pix_fmt",
                "rgba",
                "-threads",
                "1",
                "-f",
                "rawvideo",
                "pipe:1",
            ]
            .map(String::from),
        );
        let (pipe, mut input) = Pipe::reader(args)?;
        let (tx, rx) = mpsc::sync_channel(3);

        let length = decoder.bytes;

        let worker = thread::spawn(move || loop {
            let mut bytes = pool.try_recv().unwrap_or_else(|_| vec![0; length]);

            if input.read_exact(&mut bytes).is_err() {
                break;
            }

            if tx.send(bytes).is_err() {
                break;
            }
        });
        decoder.pipe = Some(pipe);
        decoder.frames = Some(rx);
        decoder.worker = Some(worker);
        Ok(decoder)
    }

    /// Consomme les PTS obsolètes en lecture. En export la cible avance exactement d'une trame.
    fn at(&mut self, frame: u64) -> Result<Vec<u8>, String> {
        loop {
            let bytes = match self
                .frames
                .as_ref()
                .unwrap()
                .recv_timeout(Duration::from_secs(8))
            {
                Ok(v) => v,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    self.pipe.as_mut().unwrap().finish()?;
                    return Err(format!("EOF @ {}", self.next));
                }
                Err(e) => return Err(e.to_string()),
            };
            self.next += 1;
            if self.next > frame {
                return Ok(bytes);
            }
            let _ = self.recycle.send(bytes);
        }
    }
}
impl Drop for Decoder {
    /// Invalide la file et ferme le pipe avant de joindre le lecteur, même en pause.
    fn drop(&mut self) {
        drop(self.frames.take());
        drop(self.pipe.take());
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

/// N'ouvre que les sources actuellement visibles. Le troisième décodeur sert au fondu.
#[derive(Default)]
pub struct Layers {
    current: [Option<Decoder>; 3],
    pub mix: [f32; 4],
}
impl Layers {
    /// Partage les mêmes transitions, coupes, boucles et zooms entre lecture et export.
    pub fn upload(
        &mut self,
        gpu: &mut gpu::Gpu,
        media: &ProjectMedia,
        time: f64,
        frame: u64,
        fps: FrameRate,
    ) -> Result<(), String> {
        let mut active = media
            .videos
            .iter()
            .enumerate()
            .rev()
            .filter(|(_, c)| c.active(time));
        let newest = active.next();
        let previous = active.next().filter(|_| media.transition == "crossfade");
        let choices = [
            previous.or(newest),
            media
                .front
                .as_ref()
                .filter(|c| c.active(time))
                .map(|c| (usize::MAX, c)),
            previous.and(newest),
        ];
        self.mix = [0., 1., 1., 1.];
        if let Some((i, clip)) = newest {
            let progress = ((time - clip.start) / (clip.end - clip.start)) as f32;
            self.mix[2] = 1. + (clip.zoom.clamp(1., 3.) - 1.) * progress;
            if let Some((_, outgoing)) = previous {
                self.mix[0] =
                    ((time - clip.start) / (outgoing.end - clip.start)).clamp(0., 1.) as f32;
            } else if media.transition == "fade-through-black" && media.transition_ms > 0. {
                let half = (media.transition_ms / 2000.).min((clip.end - clip.start) / 2.);
                let mut opacity = 1_f64;
                if i > 0 {
                    opacity = opacity.min((time - clip.start) / half);
                }
                if i + 1 < media.videos.len() {
                    opacity = opacity.min((clip.end - time) / half);
                }
                self.mix[1] = opacity as f32;
            }
        }
        let mut sizes = [[1, 1]; 3];
        let mut changed = false;
        for (i, c) in choices.into_iter().enumerate() {
            if self.current[i].as_ref().map(|d| d.index) != c.map(|(idx, _)| idx) {
                self.current[i] = None;
                self.current[i] = c
                    .map(|(id, clip)| Decoder::new(clip, id, time, frame, fps))
                    .transpose()?;
                changed = true;
            }
            if let Some(d) = &self.current[i] {
                sizes[i] = d.size
            }
        }
        if changed || frame == 0 || self.current.iter().all(Option::is_none) {
            gpu.sources(sizes);
        }
        for (i, d) in self.current.iter_mut().enumerate() {
            if let Some(d) = d {
                if d.still && d.last.is_some() {
                    if changed {
                        gpu.upload(i, d.last.as_ref().unwrap());
                    }
                    continue;
                }
                let bytes = d.at(frame)?;
                gpu.upload(i, &bytes);
                if d.still {
                    d.last = Some(bytes)
                } else {
                    let _ = d.recycle.send(bytes);
                }
            } else if changed || frame == 0 || sizes == [[1, 1]; 3] {
                gpu.upload(i, &[0; 4]);
            }
        }
        Ok(())
    }
}

/// Une coupe au milieu de l'unique image blanche doit la garder avant l'image noire suivante.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg et FFprobe locaux"]
fn seek_between_fractional_frames() {
    use crate::utils::temp_file::{unique_temp_path, TempFileGuard};
    let file = TempFileGuard(unique_temp_path("qc-seek", "mp4").unwrap());
    let path = file.0.to_str().unwrap();
    let (mut encoder, _) = Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=black:s=32x32:r=30000/1001:d=0.3,drawbox=c=white:t=fill:enable='eq(n,2)'",
            "-c:v",
            "mpeg4",
            path,
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    encoder.finish().unwrap();
    let clip = Clip {
        path: path.into(),
        start: 5.,
        end: 5.2,
        offset: 0.05,
        image: false,
        repeat: false,
        volume: 1.,
        zoom: 1.,
    };
    let rate = serde_json::from_str(r#"{"fps":30000,"fpsDenominator":1001}"#).unwrap();
    let mut decoder = Decoder::new(&clip, 0, 5.033417, 150, rate).unwrap();
    assert!(decoder.at(150).unwrap()[0] > 230);
    assert!(decoder.at(151).unwrap()[0] < 20);
}

/// Contrôle le décodage V4 des deux sources même sans périphérique Metal.
#[cfg(all(test, target_os = "macos"))]
#[test]
#[ignore = "Sources créées par tests/macos/smoke.py"]
fn macos_media() {
    let dir = std::path::PathBuf::from(std::env::var_os("QC_V4_SMOKE").unwrap());
    for (name, channel) in [("fond.mp4", 2), ("incrustation.mp4", 1)] {
        let clip = Clip {
            path: dir.join(name).to_str().unwrap().to_owned(),
            start: 0.,
            end: 3.,
            offset: 0.,
            image: false,
            repeat: false,
            volume: 1.,
            zoom: 1.,
        };
        let mut decoder = Decoder::new(
            &clip,
            0,
            0.25,
            0,
            serde_json::from_str(r#"{"fps":24}"#).unwrap(),
        )
        .unwrap();
        let rgba = decoder.at(0).unwrap();
        assert_eq!(rgba.len(), 640 * 360 * 4);
        assert!(rgba[channel] > 170);
        if channel == 2 && std::env::var("QC_AUDIO").as_deref() == Ok("1") {
            let sound = platform::Audio::new(&clip.path, 0.25).unwrap();
            sound.play(true).unwrap();
            for _ in 0..50 {
                if sound.time().unwrap() > 0.35 {
                    break;
                }
                thread::sleep(Duration::from_millis(40));
            }
            sound.play(false).unwrap();
            assert!(sound.time().unwrap() > 0.35);
        }
    }
}
