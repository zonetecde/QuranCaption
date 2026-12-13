use super::*;
use platform::Pipe;
use std::{io::Read, ops::Range};

#[derive(Clone, Debug, Deserialize)]
pub struct Clip {
    #[serde(default)]
    id: i64,
    pub path: String,
    pub start: f64,
    pub end: f64,
    pub offset: f64,
    image: bool,
    repeat: bool,
    pub volume: f32,
    #[serde(default)]
    track: u32,
    #[serde(flatten)]
    appearance: ClipAppearance,
}

#[derive(Clone, Debug, Deserialize)]
struct ClipAppearance {
    zoom: f32,
    #[serde(default)]
    settings: Settings,
    #[serde(default)]
    transforms: Vec<Transform>,
}

#[derive(Deserialize)]
pub(super) struct Composition {
    clips: HashMap<i64, ClipAppearance>,
    fade: Fade,
}
const DEFAULT_TRANSFORM: [[f32; 4]; 2] = [[1., 0., 0.5, 0.5], [1., 0., 0., 0.]];

#[derive(Clone, Debug, Deserialize)]
struct Transform {
    start: f64,
    values: [[f32; 4]; 2],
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
    pub duration: f64,
    pub playback_duration: Option<f64>,
    transition: String,
    transition_ms: f64,
    pub fade: Fade,
    #[serde(skip)]
    video_index: ClipIndex,
    #[serde(skip)]
    audio_index: ClipIndex,
}
#[derive(Default)]
struct ClipIndex {
    tracks: Vec<Range<usize>>,
    ends: Vec<f64>,
}

impl ClipIndex {
    /// Trie par piste et début. Les maxima permettent d'ignorer les longues plages vides.
    fn prepare(clips: &mut [Clip]) -> Self {
        clips.sort_by(|a, b| {
            a.track
                .cmp(&b.track)
                .then_with(|| a.start.total_cmp(&b.start))
        });
        let mut tracks = Vec::new();
        let mut ends = Vec::with_capacity(clips.len());
        let mut start = 0;
        for group in clips.chunk_by(|a, b| a.track == b.track) {
            tracks.push(start..start + group.len());
            start += group.len();
            let mut end: f64 = 0.;
            for clip in group {
                end = end.max(clip.end);
                ends.push(end);
            }
        }
        Self { tracks, ends }
    }

    /// Renvoie les clips actifs dans une piste, du plus récent au plus ancien.
    fn active<'a>(
        &'a self,
        clips: &'a [Clip],
        track: &Range<usize>,
        t: f64,
    ) -> impl Iterator<Item = (usize, &'a Clip)> {
        let start = track.start + self.ends[track.clone()].partition_point(|end| *end <= t);
        let end = track.start + clips[track.clone()].partition_point(|clip| clip.start <= t);
        (start..end)
            .rev()
            .filter_map(move |i| clips[i].active(t).then_some((i, &clips[i])))
    }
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
    /// Met à jour les réglages visuels sans refaire la résolution des fichiers ou des pistes.
    pub(super) fn set_composition(&mut self, mut composition: Composition) {
        self.fade = composition.fade;
        for clip in &mut self.videos {
            if let Some(appearance) = composition.clips.remove(&clip.id) {
                clip.appearance = appearance;
            }
        }
    }

    /// Résout une seule fois les URI de la médiathèque, y compris les médias réutilisés.
    pub fn resolve(&mut self, preview: bool) -> Result<(), String> {
        if !self.rate.valid() {
            return Err("fps".into());
        }
        let mut files = std::collections::HashMap::new();
        for clip in self.videos.iter_mut().chain(&mut self.audios) {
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
        self.video_index = ClipIndex::prepare(&mut self.videos);
        self.audio_index = ClipIndex::prepare(&mut self.audios);
        Ok(())
    }

    /// Parcourt toutes les sources sonores qui couvrent la position, même sur des pistes distinctes.
    pub fn active_audio(&self, t: f64) -> impl Iterator<Item = (usize, &Clip)> {
        self.audio_index
            .tracks
            .iter()
            .flat_map(move |track| self.audio_index.active(&self.audios, track, t))
    }

    /// Calcule le mélange de chaque piste vidéo dans l'ordre de composition.
    fn picture(&self, time: f64) -> Vec<Layer> {
        let mut layers = Vec::new();
        for track in &self.video_index.tracks {
            let mut active = self.video_index.active(&self.videos, track, time);
            let Some((id, clip)) = active.next() else {
                continue;
            };
            let current = LayerClip::at(id, clip, time);
            if let Some((prev_id, prev)) = active.next().filter(|_| self.transition == "crossfade")
            {
                layers.push(Layer {
                    main: LayerClip::at(prev_id, prev, time),
                    incoming: Some(current),
                    weight: ((time - clip.start) / (prev.end - clip.start)).clamp(0., 1.) as f32,
                    light: 1.,
                });
                continue;
            }
            let mut light: f64 = 1.;
            if self.transition == "fade-through-black" && self.transition_ms > 0. {
                let half = (self.transition_ms / 2000.).min((clip.end - clip.start) / 2.);
                if id > track.start {
                    light = light.min((time - clip.start) / half);
                }
                if id + 1 < track.end {
                    light = light.min((clip.end - time) / half);
                }
            }
            layers.push(Layer {
                main: current,
                incoming: None,
                weight: 0.,
                light: light as f32,
            });
        }
        layers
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
    texture: Option<wgpu::Texture>,
    size: [u32; 2],
    still: bool,
    uploaded: bool,
    bytes: usize,
}

impl Decoder {
    /// File bornée à trois images. Le recyclage évite de réallouer 8 Mo à chaque trame.
    fn new(
        clip: &Clip,
        source: Source,
        time: f64,
        frame: u64,
        fps: FrameRate,
    ) -> Result<Self, String> {
        let (recycle, pool) = mpsc::channel();
        let mut decoder = Self {
            pipe: None,
            frames: None,
            recycle,
            worker: None,
            next: frame,
            texture: None,
            size: source.size,
            still: clip.image,
            uploaded: false,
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
        let (tx, rx) = mpsc::sync_channel(if clip.image { 1 } else { 3 });

        let length = decoder.bytes;

        let still = clip.image;
        let worker = thread::spawn(move || loop {
            let mut bytes = pool.try_recv().unwrap_or_else(|_| vec![0; length]);

            if input.read_exact(&mut bytes).is_err() {
                break;
            }

            if tx.send(bytes).is_err() || still {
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

pub(super) struct LayerClip {
    pub id: usize,
    pub settings: Settings,
    pub transform: [[f32; 4]; 2],
    pub zoom: f32,
}
impl LayerClip {
    /// Échantillonne le cadrage et le zoom du clip à l'instant de composition.
    fn at(id: usize, clip: &Clip, time: f64) -> Self {
        let progress = ((time - clip.start) / (clip.end - clip.start)) as f32;
        let appearance = &clip.appearance;
        let at = appearance
            .transforms
            .partition_point(|frame| frame.start <= time);
        let transform = at.checked_sub(1).map_or(DEFAULT_TRANSFORM, |index| {
            appearance.transforms[index].values
        });
        Self {
            id,
            settings: appearance.settings,
            transform,
            zoom: 1. + (appearance.zoom.clamp(1., 3.) - 1.) * progress,
        }
    }
}

pub(super) struct Layer {
    pub main: LayerClip,
    pub incoming: Option<LayerClip>,
    pub weight: f32,
    pub light: f32,
}

/// Ne maintient de décodeurs et textures que pour les clips vidéo actifs.
#[derive(Default)]
pub struct Layers {
    current: HashMap<usize, Decoder>,
    pub(super) picture: Vec<Layer>,
}
impl Layers {
    /// Recompose l'image déjà décodée sans demander de trame aux lecteurs.
    pub(super) fn restyle(&mut self, media: &ProjectMedia, time: f64) {
        for layer in &mut self.picture {
            let id = layer.main.id;
            layer.main = LayerClip::at(id, &media.videos[id], time);
            if let Some(incoming) = &mut layer.incoming {
                let id = incoming.id;
                *incoming = LayerClip::at(id, &media.videos[id], time);
            }
        }
    }

    /// Renvoie la texture RGBA native du clip déjà échantillonné.
    pub(super) fn texture(&self, id: usize) -> &wgpu::Texture {
        self.current[&id].texture.as_ref().unwrap()
    }

    /// Échantillonne les mêmes clips, transitions et boucles en lecture et en export.
    pub fn upload(
        &mut self,
        gpu: &gpu::Gpu,
        media: &ProjectMedia,
        time: f64,
        frame: u64,
        fps: FrameRate,
    ) -> Result<(), String> {
        self.picture = media.picture(time);
        let choices = self.picture.iter().flat_map(|layer| {
            std::iter::once(layer.main.id).chain(layer.incoming.as_ref().map(|clip| clip.id))
        });
        let active: std::collections::HashSet<_> = choices.clone().collect();
        self.current.retain(|id, _| active.contains(id));

        // Chaque décodeur vidéo conserve trois images en file et une image en cours de lecture.
        // La texture GPU et le tampon consommé s'ajoutent à cette estimation.
        let budget = if cfg!(target_os = "android") {
            384
        } else {
            1024
        } * 1024
            * 1024;
        let mut bytes: usize = self
            .current
            .values()
            .map(|decoder| decoder.bytes * if decoder.still { 2 } else { 6 })
            .sum();
        for id in choices {
            if let std::collections::hash_map::Entry::Vacant(slot) = self.current.entry(id) {
                let clip = &media.videos[id];
                let source = Source::open(clip)?;
                let [width, height] = source.size;
                bytes += width as usize * height as usize * 4 * if clip.image { 2 } else { 6 };
                if bytes > budget {
                    log::error!("Video compositor: {bytes} bytes required (limit {budget})");
                    return Err("MULTITRACK_RESOURCE_LIMIT".into());
                }
                let texture = gpu.source(source.size)?;
                let mut decoder = Decoder::new(clip, source, time, frame, fps)?;
                decoder.texture = Some(texture);
                slot.insert(decoder);
            }
            let decoder = self.current.get_mut(&id).unwrap();
            if decoder.still && decoder.uploaded {
                continue;
            }
            let bytes = decoder.at(frame)?;
            gpu.upload(decoder.texture.as_ref().unwrap(), &bytes);
            if decoder.still {
                decoder.uploaded = true;
            } else {
                let _ = decoder.recycle.send(bytes);
            }
        }
        Ok(())
    }
}

/// Vérifie qu'une piste supérieure ne participe jamais au fondu d'une autre piste.
#[cfg(test)]
#[test]
fn picture_keeps_track_depth_and_transition_pairs() {
    let source = |path, track, start, end| {
        serde_json::json!({
            "path": path, "track": track, "start": start, "end": end, "offset": 0.,
            "image": false, "repeat": false, "volume": 1., "zoom": 1.
        })
    };
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 9.,
        "videos": [source("V2", 5, 2., 4.), source("V1b", 0, 1., 3.), source("V1a", 0, 0., 2.)],
        "audios": [source("A2", 3, 0.5, 3.), source("A1", 0, 0., 2.)],
        "transition": "crossfade", "transitionMs": 1000., "fade": {}
    }))
    .unwrap();
    media.video_index = ClipIndex::prepare(&mut media.videos);
    media.audio_index = ClipIndex::prepare(&mut media.audios);

    let picture = media.picture(1.5);
    assert_eq!(picture.len(), 1);
    assert_eq!(media.videos[picture[0].main.id].path, "V1a");
    assert_eq!(
        media.videos[picture[0].incoming.as_ref().unwrap().id].path,
        "V1b"
    );
    assert_eq!(picture[0].weight, 0.5);
    let sound: Vec<_> = media
        .active_audio(1.5)
        .map(|(_, clip)| clip.path.as_str())
        .collect();
    assert_eq!(sound, ["A1", "A2"]);

    let picture = media.picture(2.);
    assert_eq!(picture.len(), 2);
    assert_eq!(media.videos[picture[0].main.id].path, "V1b");
    assert_eq!(media.videos[picture[1].main.id].path, "V2");
    assert!(picture.iter().all(|layer| layer.incoming.is_none()));
    assert!(media.picture(4.).is_empty());
}

/// Le plan entrant et le plan sortant conservent leurs cadrages au même instant du fondu.
#[cfg(test)]
#[test]
fn picture_keeps_both_keyframed_transforms_in_a_crossfade() {
    let source = |id, path, track, start, end, transforms| {
        serde_json::json!({
            "id": id, "path": path, "track": track, "start": start, "end": end, "offset": 0.,
            "image": false, "repeat": false, "volume": 1., "zoom": 1., "transforms": transforms
        })
    };
    let base =
        serde_json::json!([{"start": 0., "values": [[1.50, 0., 0.5, 0.5], [1., 0., 0., 0.]]}]);
    let first = serde_json::json!([
        {"start": 0.2, "values": [[2.0, 1., 0.5, 0.5], [0., 1., 1., 0.]]},
        {"start": 0.5, "values": [[2.5, 1., 0.5, 0.5], [0., 1., 1., 0.]]}
    ]);
    let second = serde_json::json!([
        {"start": 0.6, "values": [[1.5, 0., 0.25, 0.5], [-1., 0., 1., 0.]]},
        {"start": 0.65, "values": [[1.5, 0., 0.25, 0.75], [-1., 0., 1., 0.]]}
    ]);
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 1.25, "audios": [],
        "videos": [
            source(10, "V1", 0, 0., 1., base),
            source(20, "V2a", 1, 0.2, 0.8, first),
            source(30, "V2b", 1, 0.6, 1.25, second)
        ],
        "transition": "crossfade", "transitionMs": 200., "fade": {}
    }))
    .unwrap();
    media.video_index = ClipIndex::prepare(&mut media.videos);
    let at = media.picture(0.65);
    assert_eq!(at[0].main.transform[0], [1.5, 0., 0.5, 0.5]);
    assert_eq!(
        at[1].main.transform,
        [[2.5, 1., 0.5, 0.5], [0., 1., 1., 0.]]
    );
    assert_eq!(
        at[1].incoming.as_ref().unwrap().transform,
        [[1.5, 0., 0.25, 0.75], [-1., 0., 1., 0.]]
    );

    let mut layers = Layers {
        picture: at,
        ..Layers::default()
    };
    let weight = layers.picture[1].weight;
    let composition = serde_json::from_value(serde_json::json!({
        "clips": {"30": {
            "zoom": 1.0,
            "settings": {"enabled": true, "values": [[0., 1., 0., 0.5], [0., 0., 1., 1.], [0., 0., 0., 0.]]},
            "transforms": [{"start": 0.6, "values": [[2., 1., 0.25, 0.75], [1., 0., 0., 0.]]}]
        }},
        "fade": {}
    })).unwrap();
    media.set_composition(composition);
    layers.restyle(&media, 0.65);
    let crossfade = &layers.picture[1];
    let incoming = crossfade.incoming.as_ref().unwrap();
    assert_eq!(crossfade.weight, weight);
    assert_eq!(crossfade.main.transform[0], [2.5, 1., 0.5, 0.5]);
    assert_eq!(incoming.transform[0], [2., 1., 0.25, 0.75]);
    assert!(incoming.settings.enabled);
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
        id: 0,
        track: 0,
        appearance: ClipAppearance {
            zoom: 1.,
            settings: Settings::default(),
            transforms: Vec::new(),
        },
    };
    let rate = serde_json::from_str(r#"{"fps":30000,"fpsDenominator":1001}"#).unwrap();
    let mut decoder =
        Decoder::new(&clip, Source::open(&clip).unwrap(), 5.033417, 150, rate).unwrap();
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
            id: 0,
            track: 0,
            appearance: ClipAppearance {
                zoom: 1.,
                settings: Settings::default(),
                transforms: Vec::new(),
            },
        };
        let mut decoder = Decoder::new(
            &clip,
            Source::open(&clip).unwrap(),
            0.25,
            0,
            serde_json::from_str(r#"{"fps":24}"#).unwrap(),
        )
        .unwrap();
        let rgba = decoder.at(0).unwrap();
        assert_eq!(rgba.len(), 640 * 360 * 4);
        assert!(rgba[channel] > 170);
        if channel == 2 && std::env::var("QC_AUDIO").as_deref() == Ok("1") {
            let mut mixer = platform::AudioMixer::default();
            let sound = platform::Audio::new(&mut mixer, &clip.path, 0.25).unwrap();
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
