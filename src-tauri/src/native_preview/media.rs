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
    #[serde(default)]
    track: u32,
    appearance: ClipAppearance,
    #[serde(rename = "editStart")]
    edit_start: Option<f64>,
    #[serde(rename = "editEnd")]
    edit_end: Option<f64>,
    #[serde(default, rename = "audioTransitions")]
    audio_transitions: Vec<AudioTransition>,
}

#[derive(Clone, Debug, Deserialize)]
enum AudioTransitionEffect {
    #[serde(rename = "cross-fade-0db")]
    Linear,
    #[serde(rename = "cross-fade-plus-3db")]
    ConstantPower,
    #[serde(rename = "cross-fade-minus-3db")]
    Attenuating,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AudioTransition {
    start_ms: f64,
    end_ms: f64,
    effect: AudioTransitionEffect,
    curve: [f32; 2],
    incoming: bool,
}

impl AudioTransition {
    /// Returns the share of the outgoing or incoming source at this timeline time.
    fn gain(&self, ms: f64) -> f32 {
        let progress = transition_progress(self.start_ms, self.end_ms, self.curve, ms);
        let level = if self.incoming {
            progress
        } else {
            1. - progress
        };
        match self.effect {
            AudioTransitionEffect::Linear => level,
            AudioTransitionEffect::ConstantPower => (level * std::f32::consts::FRAC_PI_2).sin(),
            AudioTransitionEffect::Attenuating => level * level.sqrt(),
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
enum Curve {
    Constant(f32),
    Keys(Vec<Key>),
}
#[derive(Clone, Debug, Deserialize)]
struct Key {
    time: f64,
    value: f32,
}
impl Curve {
    /// Interpole au temps local en millisecondes et prolonge les valeurs aux extrémités.
    fn at(&self, ms: f64) -> f32 {
        match self {
            Self::Constant(value) => *value,
            Self::Keys(keys) => {
                let i = keys.partition_point(|k| k.time <= ms);
                match (i.checked_sub(1).map(|j| &keys[j]), keys.get(i)) {
                    (Some(a), Some(b)) => {
                        a.value + (b.value - a.value) * ((ms - a.time) / (b.time - a.time)) as f32
                    }
                    (Some(k), _) | (_, Some(k)) => k.value,
                    _ => 0.,
                }
            }
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Visual {
    x: Curve,
    y: Curve,
    zoom_x: Curve,
    zoom_y: Curve,
    rotation: Curve,
    anchor_x: Curve,
    anchor_y: Curve,
    opacity: Curve,
    left: Curve,
    right: Curve,
    top: Curve,
    bottom: Curve,
    fill: bool,
    flip_x: bool,
    flip_y: bool,
    zoom: f32,
    chroma: bool,
    color: [f32; 3],
    tolerance: Curve,
    softness: Curve,
    spill: Curve,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClipAppearance {
    volume: Curve,
    balance: Curve,
    fade_in: f64,
    fade_out: f64,
    #[serde(default)]
    fade_in_curve: f64,
    #[serde(default)]
    fade_out_curve: f64,
    settings: Option<Box<Visual>>,
}

#[derive(Deserialize)]
pub(super) struct Composition {
    clips: HashMap<i64, ClipAppearance>,
}
impl Clip {
    /// Les clips sont représentés par des intervalles semi-ouverts.
    pub fn active(&self, t: f64) -> bool {
        self.start <= t && t < self.end
    }

    /// Returns the original edit duration in seconds, excluding source handles.
    fn edit_duration(&self) -> f64 {
        self.edit_end.unwrap_or(self.end) - self.edit_start.unwrap_or(self.start)
    }

    /// Enveloppe bornée par les deux bords du clip, même en export partiel.
    fn fade(&self, ms: f64) -> f32 {
        let duration = self.edit_duration() * 1000.;
        // Same quadratic Bézier as the timeline, with the control point at half duration.
        let ramp = |elapsed: f64, length: f64, curve: f64| {
            if length <= 0. || elapsed >= length.min(duration) {
                return 1.;
            }
            let t = elapsed.max(0.) / length.min(duration);
            t + curve.clamp(-100., 100.) * 0.01 * t * (1. - t)
        };
        let p = &self.appearance;
        ramp(ms, p.fade_in, p.fade_in_curve).min(ramp(duration - ms, p.fade_out, p.fade_out_curve))
            as f32
    }

    /// Gains gauche et droit avant mixage, communs à la lecture et à l'export.
    pub fn gains(&self, local_seconds: f64) -> [f32; 2] {
        let edit_offset = self.start - self.edit_start.unwrap_or(self.start);
        let ms = (local_seconds + edit_offset) * 1000.;
        let time_ms = (self.start + local_seconds) * 1000.;
        let transition: f32 = self
            .audio_transitions
            .iter()
            .map(|fade| fade.gain(time_ms))
            .product();
        let automation_ms = if self.edit_start.is_some() {
            ms.clamp(0., (self.edit_duration() * 1000.).max(0.))
        } else {
            ms
        };
        let volume = self.appearance.volume.at(automation_ms) * 0.01 * self.fade(ms) * transition;
        let pan = self.appearance.balance.at(automation_ms) * 0.01;
        [volume * (1. - pan.max(0.)), volume * (1. + pan.min(0.))]
    }

    /// Reports whether desktop preview must evaluate gains at each PCM frame.
    #[cfg(desktop)]
    pub fn has_audio_transition(&self) -> bool {
        !self.audio_transitions.is_empty()
    }

    /// Un zéro ponctuel d'une courbe ne doit pas supprimer le décodeur.
    pub fn silent(&self) -> bool {
        matches!(self.appearance.volume, Curve::Constant(0.))
    }
}
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
#[repr(u8)]
enum TransitionEffect {
    CrossDissolve = 1,
    AdditiveDissolve,
    NonAdditiveDissolve,
    BlurDissolve,
    DipToColor,
    Push,
    Slide,
    ZoomIn,
    ZoomOut,
    EdgeWipe,
    ClockWipe,
    BarnDoor,
    CircleIris,
    DiamondIris,
    RectangleIris,
}

#[derive(Default, Deserialize)]
struct TransitionSettings {
    angle: Option<f32>,
    softness: Option<f32>,
    strength: Option<f32>,
    color: Option<[f32; 3]>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VideoTransition {
    outgoing_id: i64,
    incoming_id: i64,
    start_ms: f64,
    end_ms: f64,
    effect: TransitionEffect,
    curve: [f32; 2],
    #[serde(default)]
    settings: TransitionSettings,
    #[serde(skip)]
    clips: [usize; 2],
}

/// Evaluates the transition's Bézier ordinates at the given timeline time.
pub(super) fn transition_progress(
    start_ms: f64,
    end_ms: f64,
    curve: [f32; 2],
    time_ms: f64,
) -> f32 {
    let t = ((time_ms - start_ms) / (end_ms - start_ms)).clamp(0., 1.) as f32;
    let s = 1. - t;
    (t * (3. * s * (s * curve[0] + t * curve[1]) + t * t)).clamp(0., 1.)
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
    #[serde(default)]
    transitions: Vec<VideoTransition>,
    #[serde(skip)]
    transition_tracks: HashMap<u32, Vec<usize>>,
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
impl ProjectMedia {
    /// Met à jour les réglages des clips sans refaire la résolution des fichiers ou des pistes.
    pub(super) fn set_composition(&mut self, mut composition: Composition) {
        for clip in self.videos.iter_mut().chain(&mut self.audios) {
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
        self.prepare_video();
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

    /// Resolves transition pairs once so frame sampling can look them up by track and time.
    fn prepare_video(&mut self) {
        self.video_index = ClipIndex::prepare(&mut self.videos);
        let positions: HashMap<_, _> = self
            .videos
            .iter()
            .enumerate()
            .map(|(i, c)| (c.id, i))
            .collect();
        self.transition_tracks.clear();
        self.transitions
            .sort_by(|a, b| a.start_ms.total_cmp(&b.start_ms));
        for (i, transition) in self.transitions.iter_mut().enumerate() {
            let (Some(&outgoing), Some(&incoming)) = (
                positions.get(&transition.outgoing_id),
                positions.get(&transition.incoming_id),
            ) else {
                continue;
            };
            let track = self.videos[outgoing].track;
            if outgoing != incoming
                && track == self.videos[incoming].track
                && transition.start_ms < transition.end_ms
            {
                transition.clips = [outgoing, incoming];
                self.transition_tracks.entry(track).or_default().push(i);
            }
        }
    }

    /// Selects the explicit pair on each transitioning track, including its out-of-trim handles.
    fn picture(&self, time: f64) -> Vec<Layer> {
        let ms = time * 1000.;
        let mut layers = Vec::new();
        for track in &self.video_index.tracks {
            if let Some(indices) = self.transition_tracks.get(&self.videos[track.start].track) {
                let i = indices.partition_point(|&i| self.transitions[i].start_ms <= ms);
                if let Some(t) = i
                    .checked_sub(1)
                    .map(|i| &self.transitions[indices[i]])
                    .filter(|t| ms < t.end_ms)
                {
                    let [outgoing, incoming] = t.clips;
                    let (sin, cos) = t.settings.angle.unwrap_or(0.).to_radians().sin_cos();
                    let [r, g, b] = t.settings.color.unwrap_or([0.; 3]).map(|v| v.clamp(0., 1.));
                    layers.push(Layer {
                        main: LayerClip::at(outgoing, &self.videos[outgoing], time),
                        incoming: Some(LayerClip::at(incoming, &self.videos[incoming], time)),
                        weight: transition_progress(t.start_ms, t.end_ms, t.curve, ms),
                        effect: t.effect as u8 as f32,
                        settings: [
                            cos,
                            sin,
                            t.settings.softness.unwrap_or(0.1).clamp(0., 1.),
                            t.settings.strength.unwrap_or(0.5).clamp(0., 1.),
                        ],
                        color: [r, g, b, 0.],
                    });
                    continue;
                }
            }
            if let Some((id, clip)) = self.video_index.active(&self.videos, track, time).next() {
                layers.push(Layer {
                    main: LayerClip::at(id, clip, time),
                    incoming: None,
                    weight: 0.,
                    effect: 0.,
                    settings: [0.; 4],
                    color: [0.; 4],
                });
            }
        }
        layers
    }
}
#[derive(Clone, Copy)]
struct Source {
    size: [u32; 2],
    start: f64,
    end: Option<f64>,
}
impl Source {
    /// Détermine le format réel après rotation automatique de la vidéo par FFmpeg.
    fn open(clip: &Clip) -> Result<Self, String> {
        let data: serde_json::Value = serde_json::from_str(&platform::probe(
            [
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,width,height,start_time,duration:stream_side_data=rotation:format=start_time,duration",
                "-of",
                "json",
                &clip.path,
            ]
            .map(String::from)
            .to_vec(),
        )?)
        .map_err(err)?;
        let streams = data["streams"].as_array().ok_or(&clip.path)?;
        let stream = streams
            .iter()
            .find(|stream| stream["codec_type"] == "video")
            .ok_or(&clip.path)?;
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
        let seconds = |value: &serde_json::Value| {
            value
                .as_str()
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite())
        };
        let origin = seconds(&data["format"]["start_time"]).unwrap_or_else(|| {
            streams
                .iter()
                .filter(|stream| stream["codec_type"] == "video" || stream["codec_type"] == "audio")
                .map(|stream| seconds(&stream["start_time"]).unwrap_or_default())
                .min_by(f64::total_cmp)
                .unwrap_or_default()
        });
        let start = (seconds(&stream["start_time"]).unwrap_or_default() - origin).max(0.);
        let end = seconds(&stream["duration"])
            .filter(|duration| *duration > 0.)
            .map(|duration| start + duration)
            .or_else(|| seconds(&data["format"]["duration"]).filter(|end| *end > start));
        Ok(Self { size, start, end })
    }

    /// Maps the timeline to a container-relative seek and an optional delayed-stream loop cycle.
    fn position(&self, clip: &Clip, time: f64) -> (f64, Option<f64>) {
        let offset = clip.offset + time - clip.start;
        if let Some(end) = self.end.filter(|_| clip.repeat) {
            let duration = end - self.start;
            let local = (offset - self.start).max(0.);
            let cycle = ((local + 1e-8) / duration).floor();
            let seek = self.start + (local - cycle * duration).max(0.);
            return (seek, (self.start > 0.).then_some(cycle));
        }
        (offset.max(0.), None)
    }
}
pub struct Decoder {
    pipe: Option<Pipe>,
    frames: Option<mpsc::Receiver<Vec<u8>>>,
    recycle: mpsc::Sender<Vec<u8>>,
    worker: Option<thread::JoinHandle<()>>,
    next: u64,
    texture: Option<wgpu::Texture>,
    source: Source,
    cycle: Option<f64>,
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
        let (position, cycle) = source.position(clip, time);
        let (recycle, pool) = mpsc::channel();
        let mut decoder = Self {
            pipe: None,
            frames: None,
            recycle,
            worker: None,
            next: frame,
            texture: None,
            source,
            cycle,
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
            if clip.repeat && cycle.is_none() {
                args.extend(["-stream_loop", "-1"].map(String::from));
            }
            args.extend([
                "-noaccurate_seek".into(),
                "-ss".into(),
                format!("{position:.8}"),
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
    pub values: [[f32; 4]; 6],
}
impl LayerClip {
    /// Prépare les six vecteurs du shader. Le rapport de la texture est renseigné par le GPU.
    fn at(id: usize, clip: &Clip, time: f64) -> Self {
        let Some(p) = &clip.appearance.settings else {
            return Self {
                id,
                values: [[0.; 4]; 6],
            };
        };
        let duration = clip.edit_duration() * 1000.;
        let ms = ((time - clip.edit_start.unwrap_or(clip.start)) * 1000.).clamp(0., duration);
        let progress = (ms / duration) as f32;
        let zoom = (1. + (p.zoom.clamp(1., 3.) - 1.) * progress) * 0.01;
        let (sin, cos) = p.rotation.at(ms).to_radians().sin_cos();
        Self {
            id,
            values: [
                [
                    p.color[0],
                    p.color[1],
                    p.color[2],
                    p.tolerance.at(ms) * 0.01,
                ],
                [
                    p.softness.at(ms) * 0.01,
                    p.spill.at(ms) * 0.01,
                    p.opacity.at(ms) * 0.01 * clip.fade(ms),
                    p.chroma as u8 as f32,
                ],
                [
                    p.x.at(ms) * 0.01,
                    p.y.at(ms) * 0.01,
                    p.anchor_x.at(ms) * 0.01,
                    p.anchor_y.at(ms) * 0.01,
                ],
                [0., p.fill as u8 as f32, cos, sin],
                [
                    p.zoom_x.at(ms) * zoom * if p.flip_x { -1. } else { 1. },
                    p.zoom_y.at(ms) * zoom * if p.flip_y { -1. } else { 1. },
                    0.,
                    0.,
                ],
                [
                    p.left.at(ms) * 0.01,
                    p.top.at(ms) * 0.01,
                    1. - p.right.at(ms) * 0.01,
                    1. - p.bottom.at(ms) * 0.01,
                ],
            ],
        }
    }
}

pub(super) struct Layer {
    pub main: LayerClip,
    pub incoming: Option<LayerClip>,
    pub weight: f32,
    pub effect: f32,
    pub settings: [f32; 4],
    pub color: [f32; 4],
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
            std::iter::once(layer.main.id)
                .chain(layer.incoming.as_ref().map(|clip| clip.id))
                .map(|id| (id, layer.incoming.is_some()))
        });
        let active: std::collections::HashSet<_> = choices.clone().map(|(id, _)| id).collect();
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
        for (id, transitioning) in choices {
            let clip = &media.videos[id];
            if let std::collections::hash_map::Entry::Vacant(slot) = self.current.entry(id) {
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
            let source_time = clip.offset + time - clip.start;
            // Decoder padding can represent the last real frame, but cannot supply a missing handle.
            if transitioning
                && !decoder.still
                && (source_time < decoder.source.start - 0.0005
                    || !clip.repeat && decoder.source.end.is_some_and(|end| source_time >= end))
            {
                log::error!(
                    "Missing video transition frame for clip {} at {time:.6}s",
                    clip.id
                );
                return Err("VIDEO_TRANSITION_HANDLE".into());
            }
            if decoder.still && decoder.uploaded {
                continue;
            }
            // FFmpeg loops the container, including the gap before a delayed stream.
            if decoder.cycle.is_some() && decoder.cycle != decoder.source.position(clip, time).1 {
                let mut wrapped = Decoder::new(clip, decoder.source, time, frame, fps)?;
                wrapped.texture = decoder.texture.take();
                *decoder = wrapped;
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
    let source = |id, path, track, start, end| {
        serde_json::json!({
            "id": id, "path": path, "track": track, "start": start, "end": end, "offset": 1.,
            "image": false, "repeat": false, "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0}
        })
    };
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 9.,
        "videos": [source(30, "V2", 5, 2., 4.), source(20, "V1b", 0, 1.5, 3.), source(10, "V1a", 0, 0., 1.5)],
        "audios": [source(40, "A2", 3, 0.5, 3.), source(50, "A1", 0, 0., 2.)],
        "transitions": [{"outgoingId":10,"incomingId":20,"startMs":1000.,"endMs":2000.,
            "effect":"cross-dissolve","curve":[1./3., 2./3.]}]
    }))
    .unwrap();
    media.prepare_video();
    media.audio_index = ClipIndex::prepare(&mut media.audios);

    for (time, weight) in [(1.25, 0.25), (1.75, 0.75)] {
        let picture = media.picture(time);
        assert_eq!(picture.len(), 1);
        assert_eq!(media.videos[picture[0].main.id].path, "V1a");
        assert_eq!(
            media.videos[picture[0].incoming.as_ref().unwrap().id].path,
            "V1b"
        );
        assert!((picture[0].weight - weight).abs() < 0.0001);
    }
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
    let visual = |zoom, rotation| {
        serde_json::json!({
            "x": 0, "y": 0, "zoomX": zoom, "zoomY": 100, "rotation": rotation,
            "anchorX": 50, "anchorY": 50, "opacity": 80, "left": 0, "right": 10, "top": 0, "bottom": 0,
            "fill": true, "flipX": false, "flipY": true, "zoom": 1,
            "chroma": true, "color": [0,1,0], "tolerance": 28, "softness": 12, "spill": 60
        })
    };
    let source = |id, track, start, end, settings| {
        serde_json::json!({
            "id": id, "path": "clip", "track": track, "start": start, "end": end, "offset": 0.,
            "image": false, "repeat": false, "appearance": {"volume":100,"balance":0,"fadeIn":100,"fadeOut":0,"settings":settings}
        })
    };
    let mut incoming = source(
        30,
        1,
        0.599,
        1.25,
        visual(
            125,
            serde_json::json!([{"time":0,"value":0},{"time":100,"value":180}]),
        ),
    );
    incoming["editStart"] = serde_json::json!(0.6);
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 1.25, "audios": [],
        "videos": [
            source(10, 0, 0., 1., visual(150, serde_json::json!(0))),
            source(20, 1, 0.2, 0.8, visual(250, serde_json::json!(90))),
            incoming
        ],
        "transitions": [{"outgoingId":20,"incomingId":30,"startMs":600.,"endMs":800.,
            "effect":"cross-dissolve","curve":[1./3., 2./3.]}]
    }))
    .unwrap();
    media.prepare_video();
    let at = media.picture(0.65);
    assert_eq!(at[0].main.values[4][0], 1.5);
    assert_eq!(at[1].main.values[4][0], 2.5);
    let incoming = at[1].incoming.as_ref().unwrap().values;
    assert_eq!(incoming[4], [1.25, -1., 0., 0.]);
    assert!((incoming[3][3] - 1.).abs() < 0.0001);
    assert!((incoming[1][2] - 0.4).abs() < 0.0001);
    assert_eq!(incoming[5][2], 0.9);
    let mut layers = Layers {
        picture: at,
        ..Layers::default()
    };
    let weight = layers.picture[1].weight;
    let composition = serde_json::from_value(serde_json::json!({
        "clips": {"30": {"volume":100,"balance":0,"fadeIn":0,"fadeOut":0,"settings":visual(200,serde_json::json!(0))}}
    })).unwrap();
    media.set_composition(composition);
    layers.restyle(&media, 0.65);
    let crossfade = &layers.picture[1];
    assert_eq!(crossfade.weight, weight);
    assert_eq!(crossfade.main.values[4][0], 2.5);
    assert_eq!(crossfade.incoming.as_ref().unwrap().values[4][0], 2.);
}

/// Le panoramique reste indépendant des fondus et du décalage source.
#[cfg(test)]
#[test]
fn stereo_envelopes_use_local_time() {
    let clip: Clip = serde_json::from_value(serde_json::json!({
        "path":"clip","start":4.,"end":6.,"offset":1.,"image":false,"repeat":false,
        "appearance":{"volume":[{"time":0,"value":0},{"time":1000,"value":200}],
            "balance":[{"time":0,"value":-100},{"time":2000,"value":100}],"fadeIn":1000,"fadeOut":1000}
    })).unwrap();
    assert!(!clip.silent());
    assert_eq!(clip.gains(0.), [0., 0.]);
    assert_eq!(clip.gains(0.5), [0.5, 0.25]);
    assert_eq!(clip.gains(1.), [2., 2.]);
    assert_eq!(clip.gains(1.5), [0.5, 1.]);
    assert_eq!(clip.gains(2.), [0., 0.]);
}

/// Tests independent fade shapes at the same positions as the timeline handles.
#[cfg(test)]
#[test]
fn shaped_clip_fades_match_control_points() {
    let clip: Clip = serde_json::from_value(serde_json::json!({
        "path":"clip","start":4.,"end":6.,"offset":1.,"image":false,"repeat":false,
        "appearance":{"volume":100,"balance":0,"fadeIn":1000,"fadeOut":1000,
            "fadeInCurve":100,"fadeOutCurve":-100}
    }))
    .unwrap();
    assert_eq!(clip.gains(0.), [0.; 2]);
    assert_eq!(clip.gains(0.5), [0.75; 2]);
    assert_eq!(clip.gains(1.), [1.; 2]);
    assert_eq!(clip.gains(1.5), [0.25; 2]);
    assert_eq!(clip.gains(2.), [0.; 2]);
}

/// Keeps audio automation anchored to the edit while weighting the real source handles.
#[cfg(test)]
#[test]
fn audio_crossfade_preserves_edit_time_and_gain_curves() {
    let source = |effect, curve, fade_in| {
        serde_json::from_value::<Clip>(serde_json::json!({
            "path": "clip", "start": 2., "end": 6., "offset": 1., "image": false, "repeat": false,
            "editStart": 3.5, "editEnd": 5.5,
            "audioTransitions": [
                {"startMs": 2500, "endMs": 4500, "effect": effect, "curve": curve, "incoming": true}
            ],
            "appearance": {"volume": [{"time": 0, "value": 50}, {"time": 1000, "value": 100}],
                "balance": -50, "fadeIn": fade_in, "fadeOut": 500}
        }))
        .unwrap()
    };
    let linear = [1. / 3., 2. / 3.];
    let clip = source("cross-fade-0db", linear, 0.);
    assert_eq!(clip.gains(0.25), [0., 0.]);
    assert_eq!(clip.gains(1.5), [0.25, 0.125]);
    assert_eq!(clip.gains(2.), [0.5625, 0.28125]);
    assert_eq!(clip.gains(3.25), [0.5, 0.25]);
    assert_eq!(clip.gains(3.75), [0., 0.]);

    let clip = source("cross-fade-0db", linear, 1000.);
    assert_eq!(clip.gains(1.25), [0., 0.]);
    assert_eq!(clip.gains(2.), [0.28125, 0.140625]);

    for (effect, expected) in [
        ("cross-fade-plus-3db", 0.35355338),
        ("cross-fade-minus-3db", 0.17677669),
    ] {
        let clip = source(effect, linear, 0.);
        assert!((clip.gains(1.5)[0] - expected).abs() < 0.00001);
    }
    let eased = source("cross-fade-0db", [0., 0.], 0.);
    assert_eq!(eased.gains(1.5), [0.0625, 0.03125]);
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
        start: 5.1,
        end: 5.2,
        offset: 0.15,
        image: false,
        repeat: false,
        id: 0,
        track: 0,
        edit_start: None,
        edit_end: None,
        audio_transitions: Vec::new(),
        appearance: ClipAppearance {
            volume: Curve::Constant(100.),
            balance: Curve::Constant(0.),
            fade_in: 0.,
            fade_out: 0.,
            fade_in_curve: 0.,
            fade_out_curve: 0.,
            settings: None,
        },
    };
    let rate = serde_json::from_str(r#"{"fps":30000,"fpsDenominator":1001}"#).unwrap();
    let mut decoder =
        Decoder::new(&clip, Source::open(&clip).unwrap(), 5.033417, 150, rate).unwrap();
    assert!(decoder.at(150).unwrap()[0] > 230);
    assert!(decoder.at(151).unwrap()[0] < 20);
}

/// Decodes a transition and a loop wrap from a stream starting inside its container.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Requires local FFmpeg, FFprobe, and wgpu"]
fn delayed_video_stream_decodes_handles_and_wraps_at_its_boundaries() {
    use serde_json::json;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("delayed.mp4");
    let (mut encoder, _) = Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo:d=6",
            "-itsoffset",
            "2",
            "-f",
            "lavfi",
            "-i",
            "color=red:s=64x64:r=10:d=4,drawbox=c=lime:t=fill:enable='gte(n,20)'",
            "-map",
            "1:v:0",
            "-map",
            "0:a:0",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            path.to_str().unwrap(),
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    encoder.finish().unwrap();

    let appearance = json!({"volume":100,"balance":0,"fadeIn":0,"fadeOut":0});
    let clip = |id, start, end, offset, repeat| {
        json!({"id":id,"path":path,"start":start,"end":end,"offset":offset,
            "image":false,"repeat":repeat,"appearance":appearance})
    };
    let mut media: ProjectMedia = serde_json::from_value(json!({
        "fps":10,"duration":4,"audios":[],
        "videos":[clip(1,0.,3.,2.,false),clip(2,3.,4.,3.,false)],
        "transitions":[{"outgoingId":1,"incomingId":2,"startMs":2800,"endMs":3200,
            "effect":"cross-dissolve","curve":[1./3., 2./3.]}]
    }))
    .unwrap();
    media.resolve(false).unwrap();
    let gpu = gpu::Gpu::new(
        None,
        &View {
            size: [64, 64],
            rect: [0., 0., 64., 64.],
            clip: [0., 0., 64., 64.],
        },
    )
    .unwrap();
    let mut layers = Layers::default();
    layers.upload(&gpu, &media, 3.1, 31, media.rate).unwrap();

    let repeating: Clip = serde_json::from_value(clip(1, 0., 8., 2., true)).unwrap();
    let mut seek = Decoder::new(
        &repeating,
        Source::open(&repeating).unwrap(),
        6.4,
        64,
        media.rate,
    )
    .unwrap();
    let frame = seek.at(64).unwrap();
    assert!(
        frame[1] > 230 && frame[0] < 20,
        "Expected the green part of the wrapped video, got {:?}",
        &frame[..4]
    );

    media.videos = vec![repeating];
    media.prepare_video();
    let mut layers = Layers::default();
    layers.upload(&gpu, &media, 3.9, 39, media.rate).unwrap();
    assert_eq!(layers.current[&0].cycle, Some(0.));
    layers.upload(&gpu, &media, 4., 40, media.rate).unwrap();
    assert_eq!(layers.current[&0].cycle, Some(1.));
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
            id: 0,
            track: 0,
            edit_start: None,
            edit_end: None,
            audio_transitions: Vec::new(),
            appearance: ClipAppearance {
                volume: Curve::Constant(100.),
                balance: Curve::Constant(0.),
                fade_in: 0.,
                fade_out: 0.,
                fade_in_curve: 0.,
                fade_out_curve: 0.,
                settings: None,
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
            let sound = platform::Audio::new(&mut mixer, &clip, 0.25).unwrap();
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
