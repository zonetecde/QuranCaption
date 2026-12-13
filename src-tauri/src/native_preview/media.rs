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

    /// Enveloppe bornée par les deux bords du clip, même en export partiel.
    fn fade(&self, ms: f64) -> f32 {
        let duration = (self.end - self.start) * 1000.;
        let mut gain = 1.0_f64;
        if self.appearance.fade_in > 0. {
            gain = gain.min(ms / self.appearance.fade_in.min(duration));
        }
        if self.appearance.fade_out > 0. {
            gain = gain.min((duration - ms) / self.appearance.fade_out.min(duration));
        }
        gain.max(0.) as f32
    }

    /// Gains gauche et droit avant mixage, communs à la lecture et à l'export.
    pub fn gains(&self, local_seconds: f64) -> [f32; 2] {
        let ms = local_seconds * 1000.;
        let volume = self.appearance.volume.at(ms) * 0.01 * self.fade(ms);
        let pan = self.appearance.balance.at(ms) * 0.01;
        [volume * (1. - pan.max(0.)), volume * (1. + pan.min(0.))]
    }

    /// Un zéro ponctuel d'une courbe ne doit pas supprimer le décodeur.
    pub fn silent(&self) -> bool {
        matches!(self.appearance.volume, Curve::Constant(0.))
    }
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
        let ms = (time - clip.start) * 1000.;
        let progress = ((time - clip.start) / (clip.end - clip.start)) as f32;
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
            "image": false, "repeat": false, "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0}
        })
    };
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 9.,
        "videos": [source("V2", 5, 2., 4.), source("V1b", 0, 1., 3.), source("V1a", 0, 0., 2.)],
        "audios": [source("A2", 3, 0.5, 3.), source("A1", 0, 0., 2.)],
        "transition": "crossfade", "transitionMs": 1000.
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
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 1.25, "audios": [],
        "videos": [
            source(10, 0, 0., 1., visual(150, serde_json::json!(0))),
            source(20, 1, 0.2, 0.8, visual(250, serde_json::json!(90))),
            source(30, 1, 0.6, 1.25, visual(125, serde_json::json!([{"time":0,"value":0},{"time":100,"value":180}])))
        ],
        "transition": "crossfade", "transitionMs": 200.
    })).unwrap();
    media.video_index = ClipIndex::prepare(&mut media.videos);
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
        id: 0,
        track: 0,
        appearance: ClipAppearance {
            volume: Curve::Constant(100.),
            balance: Curve::Constant(0.),
            fade_in: 0.,
            fade_out: 0.,
            settings: None,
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
            id: 0,
            track: 0,
            appearance: ClipAppearance {
                volume: Curve::Constant(100.),
                balance: Curve::Constant(0.),
                fade_in: 0.,
                fade_out: 0.,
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
