mod video;

use super::*;
use std::ops::Range;
pub(super) use video::Layers;

#[derive(Clone, Debug, Deserialize)]
pub struct Clip {
    #[serde(default)]
    id: i64,
    pub path: String,
    #[serde(default)]
    reload: u64,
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

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Interpolation {
    #[default]
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
    Instant,
}

impl Interpolation {
    /// Les clés sont déjà départagées par leur temps exact avant cet échantillonnage.
    pub(super) fn apply(self, t: f32) -> f32 {
        match self {
            Self::Linear => t,
            Self::EaseIn => t * t * t,
            Self::EaseOut => 1. - (1. - t).powi(3),
            Self::EaseInOut => t * t * (3. - 2. * t),
            Self::Instant => 0.,
        }
    }
}

/// Courbes des réglages d’animation, dans le temps du projet.
#[derive(Default, Deserialize)]
#[serde(transparent)]
pub(super) struct Parameters(pub std::collections::HashMap<String, Curve>);
impl Parameters {
    /// Conserve le réglage de base en l’absence de clés.
    pub(super) fn value(&self, key: &str, ms: f64, base: f32) -> f32 {
        self.0.get(key).map_or(base, |curve| curve.at(ms))
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub(super) enum Curve {
    Constant(f32),
    Keys(Vec<Key>),
}

impl Default for Curve {
    /// Valeur neutre des corrections absentes des anciens plans.
    fn default() -> Self {
        Self::Constant(0.)
    }
}
#[derive(Clone, Debug, Deserialize)]
pub(super) struct Key {
    pub(super) time: f64,
    value: f32,
    #[serde(default)]
    easing: Interpolation,
}
impl Curve {
    /// Intègre la vitesse depuis le début du plan, indépendamment de l'ordre des recherches.
    pub(super) fn integral(&self, ms: f64) -> f64 {
        let Self::Keys(keys) = self else {
            return ms * self.at(ms) as f64;
        };
        let Some(first) = keys.first() else {
            return 0.;
        };
        let mut sum = ms.min(first.time) * first.value as f64;
        for pair in keys.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            if ms <= a.time {
                break;
            }
            let width = b.time - a.time;
            let t = ((ms - a.time) / width).min(1.);
            // Primitives des interpolations de la courbe, sur l'intervalle normalisé.
            let area = match first.easing {
                Interpolation::Linear => t * t / 2.,
                Interpolation::EaseIn => t.powi(4) / 4.,
                Interpolation::EaseOut => t + ((1. - t).powi(4) - 1.) / 4.,
                Interpolation::EaseInOut => t.powi(3) * (1. - t / 2.),
                Interpolation::Instant => 0.,
            };
            sum += width * (a.value as f64 * t + (b.value as f64 - a.value as f64) * area);
        }
        let last = keys.last().unwrap();
        sum + (ms - last.time).max(0.) * last.value as f64
    }

    /// Interpole au temps local en millisecondes et prolonge les valeurs aux extrémités.
    pub(super) fn at(&self, ms: f64) -> f32 {
        match self {
            Self::Constant(value) => *value,
            Self::Keys(keys) => {
                let i = keys.partition_point(|k| k.time <= ms);
                match (i.checked_sub(1).map(|j| &keys[j]), keys.get(i)) {
                    (Some(a), Some(b)) => {
                        let t = ((ms - a.time) / (b.time - a.time)) as f32;
                        a.value + (b.value - a.value) * keys[0].easing.apply(t)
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
    #[serde(default)]
    blur: Curve,
    #[serde(default)]
    exposure: Curve,
    #[serde(default)]
    contrast: Curve,
    #[serde(default)]
    shadows: Curve,
    #[serde(default)]
    highlights: Curve,
    #[serde(default)]
    saturation: Curve,
    #[serde(default)]
    temperature: Curve,
    #[serde(default)]
    tint: Curve,
    #[serde(default)]
    hue: Curve,
    left: Curve,
    right: Curve,
    top: Curve,
    bottom: Curve,
    fill: bool,
    #[serde(default)]
    natural_size: bool,
    #[serde(default)]
    z: i32,
    #[serde(default)]
    track_id: i64,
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
    #[serde(flatten)]
    fades: ClipFades,
    settings: Option<Box<Visual>>,
}

#[derive(Deserialize)]
pub(super) struct Composition {
    #[serde(default)]
    screen: Vec<gpu::screen::Effect>,
    clips: HashMap<i64, ClipAppearance>,
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct ClipFades {
    fade_in: f64,
    fade_out: f64,
    fade_in_curve: f64,
    fade_out_curve: f64,
}

impl ClipFades {
    /// Réduit proportionnellement les deux fondus de caméra si la plage est trop courte.
    pub(super) fn camera(&self, ms: f64, duration: f64) -> f32 {
        let scale = ((self.fade_in + self.fade_out) / duration).max(1.);
        self.at(ms * scale, duration * scale)
    }

    /// Intègre les rampes linéaires de vitesse du zoom en normalisant la distance à parcourir.
    pub(super) fn zoom_progress(&self, ms: f64, duration: f64) -> f32 {
        let scale = ((self.fade_in + self.fade_out) / duration).max(1.);
        let a = self.fade_in / scale;
        let b = self.fade_out / scale;
        let distance = duration - (a + b) * 0.5;
        let left = duration - ms;
        let p = if ms < a {
            ms * ms / (2. * a * distance)
        } else if left < b {
            1. - left * left / (2. * b * distance)
        } else {
            (ms - a * 0.5) / distance
        };
        p as f32
    }

    /// Evaluate the quieter of the two quadratic ramps within the edited clip, in ms.
    pub(super) fn at(&self, ms: f64, duration: f64) -> f32 {
        let [a, b] = self.ramps(ms, duration);
        a.min(b)
    }
    /// Expose chaque côté aux fondus indépendants des calques de texte.
    pub(super) fn ramps(&self, ms: f64, duration: f64) -> [f32; 2] {
        let ramp = |elapsed: f64, length: f64, curve: f64| {
            let length = length.min(duration);
            if length <= 0. || elapsed >= length {
                return 1.;
            }
            let t = elapsed.max(0.) / length;
            t + curve.clamp(-100., 100.) * 0.01 * t * (1. - t)
        };
        [
            ramp(ms, self.fade_in, self.fade_in_curve) as f32,
            ramp(duration - ms, self.fade_out, self.fade_out_curve) as f32,
        ]
    }
}

impl Clip {
    /// Conserve les images de premier plan dans les exports sans arrière-plan.
    pub(super) fn foreground(&self) -> bool {
        self.appearance.settings.as_ref().is_some_and(|p| p.z > 0)
    }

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
        self.appearance.fades.at(ms, self.edit_duration() * 1000.)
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
    visualizer: Option<Visualizer>,
    pub duration: f64,
    pub playback_duration: Option<f64>,
    #[serde(default)]
    transitions: Vec<VideoTransition>,
    #[serde(default)]
    pub(super) screen: Vec<gpu::screen::Effect>,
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
/// Les clips restent accessibles même si le lecteur est muet ou produit une image fixe.
#[derive(Deserialize)]
struct Visualizer {
    clips: Vec<Clip>,
    #[serde(deserialize_with = "decode_peaks")]
    peaks: HashMap<String, Vec<u8>>,
    #[serde(skip)]
    index: ClipIndex,
}

/// Décode une seule enveloppe par fichier à l’ouverture de la scène.
fn decode_peaks<'de, D: serde::Deserializer<'de>>(
    input: D,
) -> Result<HashMap<String, Vec<u8>>, D::Error> {
    use base64::Engine;
    HashMap::<String, String>::deserialize(input)?
        .into_iter()
        .map(|(path, data)| {
            base64::engine::general_purpose::STANDARD
                .decode(data)
                .map(|bytes| (path, bytes))
                .map_err(serde::de::Error::custom)
        })
        .collect()
}

impl Visualizer {
    /// Échantillonne à 100 Hz autour du temps absolu, avec 100 ms de marge pour le lissage.
    fn sample(&self, time: f64, levels: &mut Vec<f32>) {
        levels.resize(421, 0.);
        levels.fill(0.);
        let begin = time - 2.1;
        for track in &self.index.tracks {
            let first =
                track.start + self.index.ends[track.clone()].partition_point(|end| *end <= begin);
            for clip in &self.clips[first..track.end] {
                if clip.start > time + 2.1 {
                    break;
                }
                let Some(peaks) = self.peaks.get(&clip.path).filter(|p| !p.is_empty()) else {
                    continue;
                };
                for (i, level) in levels.iter_mut().enumerate() {
                    let t = time + (i as f64 - 210.) / 100.;
                    if !clip.active(t) {
                        continue;
                    }
                    let local = t - clip.start;
                    let pos = (local + clip.offset) * 100.;
                    let at = |i: usize| {
                        let j = if clip.repeat { i % peaks.len() } else { i };
                        peaks.get(j).copied().unwrap_or(0) as f32 / 255.
                    };
                    let j = pos as usize;
                    let value = at(j) + (at(j + 1) - at(j)) * pos.fract() as f32;
                    let [left, right] = clip.gains(local);
                    *level += value * left.max(right);
                }
            }
        }
    }
}

impl ProjectMedia {
    /// Met à jour les réglages des clips sans refaire la résolution des fichiers ou des pistes.
    pub(super) fn set_composition(&mut self, mut composition: Composition) {
        self.screen = composition.screen;
        if let Some(wave) = &mut self.visualizer {
            for clip in &mut wave.clips {
                if let Some(appearance) = composition.clips.get(&clip.id) {
                    clip.appearance.clone_from(appearance);
                }
            }
        }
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
        if let Some(wave) = &mut self.visualizer {
            wave.index = ClipIndex::prepare(&mut wave.clips);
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
pub(super) struct LayerClip {
    pub id: usize,
    pub z: i32,
    pub track_id: i64,
    pub natural_size: bool,
    pub values: [[f32; 4]; 8],
}
impl LayerClip {
    /// Prépare les six vecteurs du shader. Le rapport de la texture est renseigné par le GPU.
    fn at(id: usize, clip: &Clip, time: f64) -> Self {
        let Some(p) = &clip.appearance.settings else {
            return Self {
                id,
                z: 0,
                track_id: 0,
                natural_size: false,
                values: [[0.; 4]; 8],
            };
        };
        let duration = clip.edit_duration() * 1000.;
        let ms = ((time - clip.edit_start.unwrap_or(clip.start)) * 1000.).clamp(0., duration);
        let progress = (ms / duration) as f32;
        let zoom = (1. + (p.zoom.clamp(1., 3.) - 1.) * progress) * 0.01;
        let (sin, cos) = p.rotation.at(ms).to_radians().sin_cos();
        Self {
            id,
            z: p.z,
            track_id: p.track_id,
            natural_size: p.natural_size,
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
                    p.blur.at(ms).clamp(0., 30.),
                    0.,
                ],
                [
                    p.left.at(ms) * 0.01,
                    p.top.at(ms) * 0.01,
                    1. - p.right.at(ms) * 0.01,
                    1. - p.bottom.at(ms) * 0.01,
                ],
                [
                    p.exposure.at(ms),
                    p.contrast.at(ms) * 0.01,
                    p.shadows.at(ms) * 0.01,
                    p.highlights.at(ms) * 0.01,
                ],
                [
                    p.saturation.at(ms) * 0.01,
                    p.temperature.at(ms) * 0.01,
                    p.tint.at(ms) * 0.01,
                    p.hue.at(ms).to_radians(),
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

/// Le décalage source, le volume, les silences et les recherches restent déterministes.
#[cfg(test)]
#[test]
fn visualizer_respects_source_and_mix() {
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps":30, "duration":4., "videos":[], "audios":[],
        "visualizer":{"clips":[{"id":1, "path":"a", "start":2., "end":2.02, "offset":0.01,
            "image":false, "repeat":false, "appearance":{"volume":50,"balance":0}}],
            "peaks":{"a":"AP///w=="}}
    }))
    .unwrap();
    media.resolve(true).unwrap();
    let mut levels = Vec::new();
    let wave = media.visualizer.as_ref().unwrap();
    wave.sample(2., &mut levels);
    assert_eq!(&levels[209..213], &[0., 0.5, 0.5, 0.]);
    let first = levels.clone();
    wave.sample(3., &mut levels);
    assert_eq!(levels[210], 0.);
    wave.sample(2., &mut levels);
    assert_eq!(first, levels);
    media.set_composition(
        serde_json::from_value(serde_json::json!({
            "clips":{"1":{"volume":0,"balance":0}}
        }))
        .unwrap(),
    );
    media.visualizer.unwrap().sample(2., &mut levels);
    assert!(levels.iter().all(|v| *v == 0.));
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
