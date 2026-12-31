//! Données des légendes, état des styles et cache partagé par l'aperçu et le rendu final.
mod camera;
mod design;
mod geometry;
mod glyphs;
mod layout;
mod motion;
mod paint;
mod timing;

use super::{fonts, Deserialize};
pub(super) use geometry::FrameGeometry;
use serde_json::Value;
use std::collections::{hash_map::DefaultHasher, HashMap};
use std::hash::{Hash, Hasher};
use std::sync::Arc;
use tiny_skia::{Pixmap, Transform};
use unicode_bidi::{get_base_direction_full, Direction, Level};

type Color = [f32; 4];
type Point = [f32; 2];
type Styles = HashMap<String, Value>;
pub type Instance = [Color; 15];

/// Les vecteurs 8 à 13 portent les effets, le dernier porte la profondeur du plan.
fn instance(base: [Color; 8]) -> Instance {
    let mut q = [[0.; 4]; 15];
    q[..8].copy_from_slice(&base);
    q
}
// Quatre vecteurs de paramètres et 32 échantillons par zone, comme dans scene.wgsl.
const ZONE_STRIDE: usize = 12;
const MAX_ZONES: usize = 15;
pub type Uniforms = [Color; ZONE_STRIDE * MAX_ZONES];
const EMPTY_OVERLAY: Uniforms = [[0.; 4]; ZONE_STRIDE * MAX_ZONES];
pub const SIDE: u32 = 2048;

/// Intervalles disjoints, en millisecondes absolues. La résolution logique est celle du plan de travail.
#[derive(Deserialize)]
pub struct Caption {
    #[serde(flatten)]
    rate: super::FrameRate,
    start: f64,
    end: f64,
    size: Point,
    pub(super) output: [u32; 2],
    rows: Vec<Row>,
    #[serde(default)]
    camera_motion: Vec<super::motion::Motion>,
    #[serde(default)]
    environment: Option<Environment>,
    #[serde(default)]
    camera_path: Option<Vec<Row>>,
    camera_path_id: Option<u64>,
}

#[derive(Clone, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct WordAppearance {
    size: Option<f32>,
    opacity: Option<f32>,
    outline_width: Option<f32>,
    outline_opacity: Option<f32>,
    background_opacity: Option<f32>,
    padding_x: Option<f32>,
    padding_y: Option<f32>,
    radius: Option<f32>,
    glow_radius: Option<f32>,
    glow_intensity: Option<f32>,
    shadow_blur: Option<f32>,
    shadow_x: Option<f32>,
    shadow_y: Option<f32>,
    shadow_opacity: Option<f32>,
    thickness: Option<f32>,
    offset: Option<f32>,
    lift: Option<f32>,
    outline_color: Option<String>,
    background_color: Option<String>,
    underline_color: Option<String>,
    shadow_color: Option<String>,
    color: Option<String>,
    keep: Option<bool>,
    tint: Option<bool>,
    instant: bool,
    verse: bool,
    apply_to_verse_number: bool,
    tail: bool,
    css: Option<String>,
}

#[derive(Clone, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Run {
    guides: Option<[String; 2]>,
    edit: Option<String>,
    appearance: WordAppearance,
    part: String,
    text: String,
    font: Option<String>,
    words: Vec<usize>,
    madds: Vec<(usize, f64, f64)>,
    #[serde(skip)]
    verse_reveal: Option<[f64; 2]>,
    verse: bool,
    bold: bool,
    italic: bool,
    underline: bool,
    line_break: bool,
    color: Option<String>,
    glow: Option<String>,
}

/// Le troisième champ facultatif conserve les anciennes paires [temps, valeur].
#[derive(Deserialize)]
struct StyleKey(f64, Value, #[serde(default)] super::media::Interpolation);

#[derive(Deserialize, Default)]
#[serde(default)]
struct Row {
    id: String,
    zones: Vec<Row>,
    z: i32,
    subtitle: bool,
    styles: Styles,
    runs: Vec<Run>,
    ranges: Vec<[f64; 2]>,
    fades: Option<super::media::ClipFades>,
    background: Option<Vec<[f64; 2]>>,
    times: Vec<[f64; 2]>,
    links: Vec<usize>,
    curves: HashMap<String, Vec<StyleKey>>,
    #[serde(skip)]
    animated_layout: Vec<String>,
    geometry: u64,
    ayah: Option<[f64; 2]>,
    span: Option<[f64; 2]>,
    #[serde(skip)]
    motion: timing::Motion,
    #[serde(skip)]
    camera: Option<camera::Camera>,
    sequence: usize,
}

#[derive(Clone, Deserialize)]
pub(super) struct Environment {
    #[serde(default)]
    pub parameters: Arc<super::media::Parameters>,
    pub kind: u32,
    pub pilot: String,
    #[serde(default)]
    pub preview: bool,
    pub mode: u32,
    pub blend: u32,
    pub opacity: f32,
    pub parallax: f32,
    pub pan_x: f32,
    pub pan_y: f32,
    pub zoom: f32,
    pub edge: u32,
    pub edge_blur: f32,
    pub blur: f32,
    pub brightness: f32,
    pub tint: [f32; 3],
    pub follow: f32,
    #[serde(default)]
    pub ambient: u32,
    #[serde(default)]
    pub ambient_strength: f32,
    #[serde(default)]
    pub ambient_speed: f32,
    pub depth: f32,
    pub light: f32,
    pub floor: f32,
    pub fog: f32,
    pub dust: f32,
    pub reflection: f32,
    pub seed: f32,
    pub start: f64,
    pub end: f64,
}

impl Environment {
    /// Convertit les pourcentages de l’inspecteur dans les unités du décor.
    pub(super) fn sampled(&self, ms: f64) -> std::borrow::Cow<'_, Self> {
        let mut result = std::borrow::Cow::Borrowed(self);
        for (key, curve) in &self.parameters.0 {
            let e = result.to_mut();
            let v = curve.at(ms);
            match key.as_str() {
                "opacity" => e.opacity = v / 100.,
                "parallax" => e.parallax = v / 100.,
                "zoom" => e.zoom = v / 100.,
                "brightness" => e.brightness = v / 100.,
                "blur" => e.blur = v / 100.,
                "edgeBlur" => e.edge_blur = v / 100.,
                "ambientStrength" => e.ambient_strength = v / 100.,
                "follow" => e.follow = v / 100.,
                "depth" => e.depth = v / 100.,
                "light" => e.light = v / 100.,
                "fog" => e.fog = v / 100.,
                "dust" => e.dust = v / 100.,
                "reflection" => e.reflection = v / 100.,

                "panX" => e.pan_x = (v - 50.) / 100.,
                "panY" => e.pan_y = (v - 50.) / 100.,
                "floor" => e.floor = (v - 50.) / 70.,
                _ => (),
            }
        }
        result
    }
}

pub(super) type HoverClock = Arc<std::sync::OnceLock<std::time::Instant>>;

#[derive(Default)]
pub struct Atlas {
    captions: Vec<Caption>,
    path: Arc<camera::Path>,
    pub(super) hover: Option<HoverClock>,
}

impl Atlas {
    /// Le décor est temporaire et ne remplace jamais les pistes du document.
    pub(super) fn environment(&self, ms: f64) -> Option<&Environment> {
        self.captions
            .first()?
            .environment
            .as_ref()
            .filter(|e| ms >= e.start && ms < e.end && (e.kind > 0 || e.mode == 2))
    }

    /// Le montage commun est transmis une seule fois par lot de plans.
    pub(super) fn motions(&self) -> &[super::motion::Motion] {
        self.captions.first().map_or(&[], |c| &c.camera_motion)
    }

    /// Valide le projet, puis prépare une signature indépendante des couleurs et du temps de lecture.
    pub fn prepare(&self, mut captions: Vec<Caption>) -> Result<Self, String> {
        let mut hover: Option<HoverClock> = captions
            .first()
            .and_then(|c| c.environment.as_ref())
            .filter(|env| env.preview)
            .map(|_| Default::default());
        let mut definitions = HashMap::new();
        for c in &mut captions {
            if !c.rate.valid()
                || c.output.iter().any(|&v| !(2..=8192).contains(&v))
                || c.size.iter().any(|&v| !(1.0..=1920.).contains(&v))
                || c.output[0] * c.output[1] > 16_777_216
            {
                return Err("video-dimension".into());
            }
            for m in &mut c.camera_motion {
                if m.preview {
                    m.hover = Some(hover.get_or_insert_with(Default::default).clone());
                }
            }
            c.rows.sort_by_key(|r| r.z);
            for r in &mut c.rows {
                r.prepare_motion(&mut hover, &mut definitions)?;
                // Les balises sont déjà résolues. Une direction CSS explicite reste prioritaire.
                if let Some(mode) = r.styles.get("custom-text-direction").and_then(Value::as_str) {
                    let rtl = match mode {
                        "rtl" => true,
                        "ltr" => false,
                        _ => r
                            .runs
                            .iter()
                            .map(|run| get_base_direction_full(run.text.as_str()))
                            .find(|dir| *dir != Direction::Mixed)
                            == Some(Direction::Rtl),
                    };
                    r.styles.entry("text-direction".into()).or_insert(Value::Bool(rtl));
                }
                // Les libellés ont une largeur fixe de 700 unités logiques, sauf surcharge explicite.
                if !r.subtitle
                    && matches!(
                        r.id.as_str(),
                        "surah-name" | "reciter-name" | "verse-number"
                    )
                {
                    r.styles
                        .entry("width".into())
                        .or_insert_with(|| Value::from(70000. / c.size[0]));
                }
                let mut h = DefaultHasher::new();
                c.size.map(f32::to_bits).hash(&mut h);
                r.subtitle.hash(&mut h);
                // La césure des traductions dépend des groupes de lecture, y compris les liens manuels.
                if let Some(camera) = r.camera.as_ref().filter(|c| c.by_word()) {
                    camera.groups.hash(&mut h);
                }
                for run in &r.runs {
                    run.guides.hash(&mut h);
                    for m in &run.madds {
                        m.0.hash(&mut h);
                    }
                    (
                        &run.text,
                        &run.part,
                        &run.font,
                        run.bold,
                        run.italic,
                        run.line_break,
                        run.appearance.size.map(f32::to_bits),
                        run.appearance.outline_color.is_some(),
                        run.appearance.outline_width.map(f32::to_bits),
                        run.verse,
                        &run.words,
                    )
                        .hash(&mut h);
                }
                for k in [
                    "speech",
                    "font-family",
                    "font-size",
                    "font-weight",
                    "enable-italic",
                    "letter-spacing",
                    "word-spacing",
                    "line-height",
                    "text-transform",
                    "text-direction",
                    "custom-text-direction",
                    "width",
                    "max-line",
                    "max-height",
                    "fit-text-to-box",
                    "vertical-text-alignment",
                    "horizontal-text-alignment",
                    "outline-enable",
                    "text-outline",
                    "background-enable",
                    "background-horizontal-padding",
                    "mushaf-style",
                    "word-phonetics-size",
                    "word-phonetics-gap",
                    "word-translation-size",
                    "word-translation-gap",
                    "line-background-enable",
                    "line-background-padding",
                    "show-decorative-brackets",
                    "show-microphone",
                ] {
                    r.styles.get(k).hash(&mut h);
                    if r.curves.contains_key(k) {
                        r.animated_layout.push(k.to_owned());
                    }
                }
                // Les couleurs des citations changent sans invalider la géométrie des glyphes.
                let mut parts = r
                    .runs
                    .iter()
                    .map(|run| &run.part)
                    .filter(|p| !p.is_empty())
                    .collect::<Vec<_>>();
                parts.sort_unstable();
                parts.dedup();
                for part in parts {
                    for k in INLINE_GEOMETRY {
                        let name = format!("{part}{k}");
                        r.styles.get(&name).hash(&mut h);
                        if r.curves.contains_key(&name) {
                            r.animated_layout.push(name);
                        }
                    }
                }
                r.styles
                    .get("custom-css")
                    .and_then(Value::as_str)
                    .is_some_and(|css| css.contains("padding"))
                    .hash(&mut h);
                r.geometry = h.finish();
            }
        }
        let path = if let Some(mut rows) = captions.first_mut().and_then(|c| c.camera_path.take()) {
            for r in &mut rows {
                r.camera = camera::Camera::prepare(r);
            }
            Self::path(rows.iter())
        } else if let Some(id) = captions.first().and_then(|c| c.camera_path_id) {
            // Une page ne peut se référer qu'à la trajectoire déjà reçue par ce lecteur.
            if self.captions.first().and_then(|c| c.camera_path_id) != Some(id) {
                return Err("camera-path".into());
            }
            self.path.clone()
        } else if let Some(e) = captions
            .first()
            .and_then(|c| c.environment.as_ref())
            .filter(|e| {
                (e.follow > 0. || e.parameters.0.contains_key("follow"))
                    && (e.kind != 0 || e.parallax > 0. || e.parameters.0.contains_key("parallax"))
            })
        {
            Self::path(captions.iter().filter_map(|c| {
                c.rows
                    .iter()
                    .find(|r| r.id == e.pilot && r.camera.is_some())
            }))
        } else {
            Default::default()
        };
        Ok(Self {
            captions,
            hover,
            path,
        })
    }
    /// Résolution vidéo réelle, distincte de la surface affichée et alignée pour le 4:2:0.
    pub fn output(&self, default: [u32; 2]) -> [u32; 2] {
        self.captions
            .first()
            .map_or(default, |c| c.output.map(|v| v.next_multiple_of(2)))
    }
    /// Retrouve la composition lors d'une lecture linéaire ou d'un saut.
    pub(super) fn at(&self, t: f64) -> Option<&Caption> {
        self.captions
            .get(self.captions.partition_point(|c| c.end <= t))
            .filter(|c| t >= c.start)
    }
}

/// Interprète les couleurs de l'éditeur et les formes simples du CSS personnalisé.
fn color(value: &str) -> Color {
    let v = value.trim();
    if let Some(hex) = v.strip_prefix('#') {
        let mut rgba = [1.; 4];
        let step = if hex.len() <= 4 { 1 } else { 2 };
        for (i, b) in hex.as_bytes().chunks(step).take(4).enumerate() {
            if let Ok(n) = u8::from_str_radix(std::str::from_utf8(b).unwrap_or(""), 16) {
                rgba[i] = n as f32 / if step == 1 { 15. } else { 255. };
            }
        }
        return rgba;
    }
    if v.starts_with("rgb") {
        let mut out = [1.; 4];
        for (i, p) in v
            .trim_start_matches(|c: char| c.is_alphabetic() || c == '(')
            .trim_end_matches(')')
            .split([',', ' ', '/'])
            .filter(|p| !p.is_empty())
            .take(4)
            .enumerate()
        {
            out[i] = p.trim_end_matches('%').parse::<f32>().unwrap_or_default()
                / if p.ends_with('%') {
                    100.
                } else if i == 3 {
                    1.
                } else {
                    255.
                };
        }
        return out;
    }
    match v {
        "white" => [1.; 4],
        "red" => [1., 0., 0., 1.],
        "yellow" => [1., 1., 0., 1.],
        "blue" => [0., 0., 1., 1.],
        "green" => [0., 0.502, 0., 1.],
        "transparent" | "" => [0.; 4],
        _ => [0., 0., 0., 1.],
    }
}
/// Multiplie uniquement le canal alpha.
fn alpha(mut c: Color, a: f32) -> Color {
    c[3] *= a;
    c
}
/// Interpole les couleurs dans l'espace sRGB.
fn mix(a: Color, b: Color, t: f32) -> Color {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}
/// Borne une progression unitaire.
fn unit(t: f64) -> f32 {
    t.clamp(0., 1.) as f32
}
/// Les fonds ont un fondu entier et les sous-titres un demi-fondu, prioritaire en sortie.
fn fade(ranges: &[[f64; 2]], time: f64, duration: f64, subtitle: bool) -> f32 {
    if ranges.is_empty() {
        return 1.;
    }
    let d = if subtitle { duration * 0.5 } else { duration };
    ranges
        .iter()
        .map(|&[a, b]| {
            // On termine l'entrée d'un décor même si sa plage est plus courte que le fondu.
            if time < a || (time > b && (subtitle || time >= a + d)) {
                0.
            } else if d <= 0. {
                1.
            } else if subtitle && b - time <= d {
                unit((b - time) / d)
            } else if time - a < d {
                unit((time - a) / d)
            } else {
                unit((b - time) / d)
            }
        })
        .fold(0., f32::max)
}

/// Vérifie la direction de base du texte résolu et la priorité du CSS.
#[test]
fn custom_text_direction() {
    for (mode, content, css, expected) in [
        ("auto", "محمد عبد الحليم", None, true),
        ("auto", "123 … שלום World", None, true),
        ("auto", "123 … English محمد", None, false),
        ("auto", "123", None, false),
        ("ltr", "محمد عبد الحليم", None, false),
        ("rtl", "English", None, true),
        ("rtl", "محمد", Some(false), false),
    ] {
        let mut styles = serde_json::json!({"custom-text-direction": mode});
        if let Some(css) = css {
            styles["text-direction"] = Value::Bool(css);
        }
        let caption = serde_json::from_value(serde_json::json!({
            "start":0, "end":1000, "size":[640,360], "output":[320,180], "fps":10,
            "rows":[{"id":"custom:1","runs":[{"text":content}],"styles":styles}]
        }))
        .unwrap();
        let atlas = Atlas::default().prepare(vec![caption]).unwrap();
        let row = &atlas.captions[0].rows[0];
        assert_eq!(State::new(row, 0., 0.).rtl(), expected, "{mode} {content}");
    }
}

/// Vérifie la priorité du fondu d'entrée sur une plage courte et les bornes sans fondu.
#[test]
fn short_overlay_range() {
    let ranges = [[100., 200.]];
    assert_eq!(fade(&ranges, 400., 500., false), 0.6);
    assert_eq!(fade(&ranges, 600., 500., false), 0.);
    assert_eq!(fade(&ranges, 400., 500., true), 0.);
    assert_eq!(fade(&ranges, 200., 0., false), 1.);
    assert_eq!(fade(&ranges, 201., 0., false), 0.);
    assert_eq!(fade(&[[100., 200.], [250., 800.]], 400., 500., false), 0.6);
}

const INLINE_GEOMETRY: [&str; 7] = [
    "font-size",
    "font-family",
    "font-weight",
    "enable-italic",
    "letter-spacing",
    "word-spacing",
    "text-transform",
];

/// Lit les valeurs déjà résolues, sans recréer un second catalogue de styles.
#[derive(Clone, Copy)]
struct State<'a> {
    part: &'a str,
    r: &'a Row,
    time: f64,
    fade: f64,
    active: usize,
    edges: Point,
    neighbor: bool,
}
impl<'a> State<'a> {
    /// Index temporel du mot actif, y compris les intervalles non récités.
    fn new(r: &'a Row, time: f64, fade: f64) -> Self {
        let time = r.preview_time(time);
        // Pendant une pause, l'horloge pointe vers le prochain mot, sans l'activer.
        let active = r.times.partition_point(|p| time >= p[1]);
        Self {
            part: "",
            r,
            time,
            fade,
            active,
            edges: [0.; 2],
            neighbor: false,
        }
    }
    /// Distingue le mot récité du prochain repère pendant un silence.
    fn current_word(&self) -> Option<usize> {
        let &[start, end] = self.r.times.get(self.active)?;
        (start..end).contains(&self.time).then_some(self.active)
    }
    /// Les propriétés non redéfinies par la citation restent celles du paragraphe.
    fn inline(&self, run: &'a Run) -> Self {
        Self {
            part: &run.part,
            ..*self
        }
    }
    /// Conserve la portée du paragraphe pour les propriétés non redéfinies.
    fn property<'b>(&self, key: &'b str) -> std::borrow::Cow<'b, str> {
        if !self.part.is_empty() {
            let prefixed = format!("{}{key}", self.part);
            if self.r.styles.contains_key(&prefixed) {
                return prefixed.into();
            }
        }
        key.into()
    }
    /// Les propriétés discrètes restent constantes entre deux événements de scène.
    fn get(&self, key: &str) -> &Value {
        self.r
            .styles
            .get(self.property(key).as_ref())
            .unwrap_or(&Value::Null)
    }
    /// Recherche les images clés voisines au temps média, sans arrondir à la cadence de sortie.
    fn segment(&self, key: &str) -> Option<(&Value, &Value, f32)> {
        let keys = self.r.curves.get(key)?;
        let i = keys.partition_point(|key| key.0 <= self.time);
        let StyleKey(start, from, _) = keys.get(i.saturating_sub(1))?;
        let Some(StyleKey(end, to, _)) = keys.get(i).filter(|key| key.0 > *start) else {
            return Some((from, from, 0.));
        };
        let t = unit((self.time - start) / (end - start));
        Some((from, to, keys[0].2.apply(t)))
    }
    /// Valeur textuelle ou sélecteur.
    fn string(&self, k: &str) -> &str {
        self.get(k).as_str().unwrap_or("")
    }
    /// Nombre du projet ou valeur de repli quand le composite n'expose pas cette propriété.
    fn num(&self, k: &str, d: f32) -> f32 {
        let key = self.property(k);
        if let Some((a, b, t)) = self.segment(&key) {
            if let (Some(a), Some(b)) = (a.as_f64(), b.as_f64()) {
                return (a + (b - a) * t as f64) as f32;
            }
        }
        let Some(v) = self.r.styles.get(key.as_ref()) else {
            return d;
        };
        v.as_f64()
            .map(|n| n as f32)
            .or_else(|| v.as_str()?.parse().ok())
            .unwrap_or(d)
    }
    /// Conserve les deux courbes indépendantes du bloc et de la calligraphie.
    fn scale(&self) -> f32 {
        self.num("scale", 100.) / 100. * (self.num("symbol-scale", 100.) / 100.)
    }
    /// Sens de lecture du paragraphe, commun au placement et aux animations.
    fn rtl(&self) -> bool {
        self.r.id == "arabic" && !self.on("speech") || self.on("text-direction")
    }
    /// Interrupteur ou poids de visibilité.
    fn on(&self, k: &str) -> bool {
        self.get(k)
            .as_bool()
            .unwrap_or_else(|| self.num(k, 0.) > 0.)
    }
    /// Couleur non prémultipliée.
    fn ink(&self, k: &str) -> Color {
        let key = self.property(k);
        if let Some((a, b, t)) = self.segment(&key) {
            if let (Some(a), Some(b)) = (a.as_str(), b.as_str()) {
                return mix(color(a), color(b), t);
            }
        }
        color(
            self.r
                .styles
                .get(key.as_ref())
                .and_then(Value::as_str)
                .unwrap_or(""),
        )
    }
    /// Applique les durées du calque aux bornes de la plage fusionnée, indépendamment du WBW.
    fn text_fade(&self) -> f32 {
        if self.r.camera.is_some() {
            return 1.;
        }
        let edges = [0, 1].map(|i| self.animation(i).filter(|a| a.variant == 0));
        let ramp = |i: usize, base: f32| {
            let base = if self.r.ayah.is_some() && self.r.motion.spans_ayah(i) {
                1.
            } else {
                base
            };
            edges[i].map_or(base, |a| if a.unit == "block" { a.progress } else { 1. })
        };
        if self.r.ranges.is_empty() {
            return ramp(0, 1.).min(ramp(1, 1.));
        }
        if let Some(fades) = &self.r.fades {
            return match self.r.ranges.first() {
                Some(&[start, end]) if (start..end).contains(&self.time) => {
                    let [a, b] = fades.ramps(self.time - start, end - start);
                    ramp(0, a).min(ramp(1, b))
                }
                _ => 0.,
            };
        }
        let subtitle = self.r.subtitle || self.r.id == "verse-number";
        if !subtitle
            && edges.iter().all(Option::is_none)
            && !(0..2).any(|i| self.r.motion.spans_ayah(i))
        {
            return fade(&self.r.ranges, self.time, self.fade, false);
        }
        self.r
            .ranges
            .iter()
            .map(|&[a, b]| {
                if self.time < a || self.time > b {
                    return 0.;
                }
                if subtitle || self.fade <= 0. {
                    return ramp(0, 1.).min(ramp(1, 1.));
                }
                ramp(0, unit((self.time - a) / self.fade))
                    .min(ramp(1, unit((b - self.time) / self.fade)))
            })
            .fold(0., f32::max)
    }
    /// Le style manuel reste visible hors animation ou en l'absence de correspondance.
    fn reveal(&self, run: &Run) -> f32 {
        if run.words.is_empty() {
            return 1.;
        }
        self.animations(11)
            .find(|a| a.variant == 11 && (!run.verse || self.word_look(*a).apply_to_verse_number))
            .map_or(1., |a| self.level(run, a))
    }
}

/// Certains emoji Android ne possèdent qu’une image PNG, sans contour vectoriel.
#[derive(Clone)]
struct BitmapGlyph {
    image: Arc<image::RgbaImage>,
    origin: Point,
    ppem: f32,
}

/// Un mot garde ses glyphes liés et ses éventuelles couches CPAL dans le même repère.
struct Shaped {
    bitmaps: Vec<BitmapGlyph>,
    advance: f32,
    baseline: f32,
    space: f32,
    height: f32,
    paths: Vec<(tiny_skia::Path, Option<Color>)>,
    synthetic: bool,
    max_join_height: f32,
    // Frontières de clusters RTL : numéro de lettre, premier contour de droite, abscisse en em.
    joins: Vec<(usize, usize, f32)>,
}
#[derive(Clone)]
struct Tile {
    bitmap: bool,
    guide: Option<usize>,
    after: usize,
    bridge: Option<usize>,
    width: f32,
    reveal: f32,
    remaining: f32,
    area: Color,
    mask_scale: f32,
    origin: Point,
    color: Option<Color>,
}
#[derive(Clone)]
struct Word {
    tiles: Vec<Tile>,
    index: usize,
    group: usize,
    group_bounds: Point,
    height: f32,
    x: f32,
    width: f32,
    level: Level,
    gap_level: Level,
}
#[derive(Clone, Default)]
struct Line {
    words: Vec<Word>,
    width: f32,
    y: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
enum FontSizeLimit {
    Lines(usize),
    Box,
}

#[derive(Clone)]
struct Layout {
    font_size_limit: Option<FontSizeLimit>,
    groups: usize,
    lines: Vec<Line>,
    size: f32,
    width: f32,
    height: f32,
}
/// Le cache est local au périphérique. Les deux sorties utilisent la même logique de composition.
#[derive(Default)]
pub struct Cache {
    paths: HashMap<u64, Arc<Shaped>>,
    images: HashMap<String, (Color, Point, Color)>,
    masks: HashMap<(u64, u32, u32, u32), Vec<Tile>>,
    layouts: HashMap<u64, Arc<Layout>>,
    x: u32,
    y: u32,
    shelf: u32,
}
/// Hachage des paramètres immuables d'une séquence.
fn key(v: impl Hash) -> u64 {
    let mut h = DefaultHasher::new();
    v.hash(&mut h);
    h.finish()
}

impl Cache {
    /// Place les pixels d'une image ou d'un masque dans la texture partagée.
    fn store_pixels(
        &mut self,
        gpu: &Upload<'_>,
        width: u32,
        height: u32,
        bytes: &[u8],
    ) -> Result<Color, String> {
        if self.x + width > SIDE {
            self.x = 0;
            self.y += self.shelf;
            self.shelf = 0;
        }
        if self.y + height > SIDE {
            return Err("atlas".into());
        }
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                origin: wgpu::Origin3d {
                    x: self.x,
                    y: self.y,
                    z: 0,
                },
                ..gpu.texture.as_image_copy()
            },
            bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4 * width),
                rows_per_image: None,
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );

        let area = [self.x as f32, self.y as f32, width as f32, height as f32];
        self.x += width;
        self.shelf = self.shelf.max(height);
        Ok(area)
    }

    /// Étend le champ de la carte au ratio de sortie autour de sa zone utile 1200 × 800.
    fn promotion_svg([w, h]: Point) -> String {
        let scale = (1200.0 / w).max(800.0 / h);
        let (width, height) = (w * scale, h * scale);
        let (left, top) = (-width / 2.0, -height / 2.0);
        format!(
            include_str!("../../resources/qc-promotion.svg.in"),
            width = width,
            height = height,
            left = left,
            top = top
        )
    }

    /// Rasterise le décor vectoriel intégré, sans ouvrir de fichier ni charger de sous-image.
    fn overlay_svg(svg: &str, [w, h]: Point) -> Option<Pixmap> {
        if svg.len() > 256 * 1024 || svg.contains("<!DOCTYPE") {
            return None;
        }
        let layers = svg
            .strip_prefix("data:image/png;base64,")
            .and_then(|s| s.split_once('\n'));
        let svg = layers.map_or(svg, |(_, vector)| vector);
        let mut options = resvg::usvg::Options::default();
        options.image_href_resolver.resolve_string = Box::new(|_, _| None);
        options.image_href_resolver.resolve_data = Box::new(|_, _, _| None);
        let tree = resvg::usvg::Tree::from_str(svg, &options).ok()?;
        let scale = (1536. / w.max(h)).min(1.);
        let width = (w * scale).round() as u32;
        let height = (h * scale).round() as u32;
        let mut pixels = Pixmap::new(width, height)?;
        let transform = Transform::from_scale(
            width as f32 / tree.size().width(),
            height as f32 / tree.size().height(),
        );
        resvg::render(&tree, transform, &mut pixels.as_mut());
        // La première image CSS est au premier plan. Les références du SVG restent désactivées.
        if let Some((encoded, _)) = layers {
            use base64::Engine;
            use image::ImageDecoder;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .ok()?;
            let decoder = image::codecs::png::PngDecoder::new(std::io::Cursor::new(bytes)).ok()?;
            let (iw, ih) = decoder.dimensions();
            if iw.saturating_mul(ih) > 4096 * 4096 {
                return None;
            }
            let image = image::DynamicImage::from_decoder(decoder)
                .ok()?
                .into_rgba8();
            let mut layer = Pixmap::new(iw, ih)?;
            for (dest, src) in layer.pixels_mut().iter_mut().zip(image.pixels()) {
                let [r, g, b, a] = src.0;
                *dest = tiny_skia::ColorU8::from_rgba(r, g, b, a).premultiply();
            }
            pixels.draw_pixmap(
                0,
                0,
                layer.as_ref(),
                &tiny_skia::PixmapPaint::default(),
                Transform::from_scale(width as f32 / iw as f32, height as f32 / ih as f32),
                None,
            );
        }
        Some(pixels)
    }

    /// Convertit le cadre et les images en rectangles dans le repère du projet.
    fn decoration(
        &mut self,
        gpu: &Upload<'_>,
        s: &State,
        size: Point,
        preview: bool,
    ) -> Result<Option<(Instance, Color)>, String> {
        let [w, h] = size;
        let filter = [1., 1., 0., 0.];
        if s.r.id == "video-frame" {
            let x = w * (0.5 - s.num("video-frame-horizontal-size", 8.).clamp(0., 45.) / 100.);
            let y = h * (0.5 - s.num("video-frame-vertical-size", 8.).clamp(0., 45.) / 100.);
            let radius = x.min(y) * s.num("video-frame-radius", 4.).clamp(0., 50.) / 50.;
            let blur = w.min(h) * s.num("video-frame-softness", 0.).clamp(0., 5.) / 100.;
            return Ok(Some((
                instance([
                    [0., 0., w, h],
                    [x, y, radius, blur],
                    [0., 0., 1., 0.],
                    alpha(s.ink("video-frame-color"), s.num("video-frame-enable", 0.)),
                    [-2., 0., 0., 0.],
                    filter,
                    [0.; 4],
                    [0.; 4],
                ]),
                [0., 0., 1., 1.],
            )));
        }
        let opacity = s.num("opacity", 1.) * s.text_fade();
        if opacity <= 0. {
            return Ok(None);
        }
        let path = s.string("bitmap");
        let svg = s.r.id == "overlay-svg";
        // Les atlas d'export et d'aperçu vivent sur des périphériques distincts.
        let crop = |width, bytes: &[u8]| {
            if preview {
                geometry::alpha_bounds(width, bytes)
            } else {
                [0.; 4]
            }
        };
        let (area, [iw, ih], ink) = if let Some(v) = self.images.get(path) {
            *v
        } else if svg || s.r.id == "qc-promotion" {
            // Le décor de la carte remplit le cadre, son contenu reste centré et entier.
            let card;
            let source = if svg {
                path
            } else {
                card = Self::promotion_svg(size);
                &card
            };
            let Some(buf) = Self::overlay_svg(source, size) else {
                if !svg {
                    return Err("qc-promotion".into());
                }
                return Ok(None);
            };
            let area = self.store_pixels(gpu, buf.width(), buf.height(), buf.data())?;
            let entry = (area, size, crop(buf.width(), buf.data()));
            self.images.insert(path.to_owned(), entry);
            entry
        } else {
            let picture = if s.r.id == "ayah-container"
                && !path.contains(['/', '\\'])
                && path != ".."
            {
                image::load_from_memory(&fonts::asset(&format!("styles/ayah-container/{path}"))?)
            } else {
                image::open(super::platform::local(path.to_owned())?)
            }
            .map_err(|e| format!("{path} · {e}"))?;
            let natural = [picture.width() as f32, picture.height() as f32];
            let buf = if picture.width().max(picture.height()) > 1536 {
                picture.thumbnail(1536, 1536)
            } else {
                picture
            }
            .into_rgba8();
            let area = self.store_pixels(gpu, buf.width(), buf.height(), buf.as_raw())?;
            let entry = (area, natural, crop(buf.width(), buf.as_raw()));
            self.images.insert(path.to_owned(), entry);
            entry
        };
        let mut width = w * s.num("box-width", 100.) / 100.;
        let mut height = h * s.num("box-height", 100.) / 100.;
        if !s.on("stretch") {
            let k = (width / iw).min(height / ih);
            width = iw * k;
            height = ih * k;
        }
        if width <= 0. || height <= 0. {
            return Ok(None);
        }
        let tr = [
            w * 0.5 + s.num("horizontal-position", 0.),
            h * 0.5 + s.num("vertical-position", 0.),
            1.,
            0.,
        ];
        Ok(Some((
            instance([
                [-width * 0.5, -height * 0.5, width, height],
                area,
                tr,
                [1., 1., 1., opacity],
                [-1., 0., u8::from(svg) as f32, 0.],
                filter,
                [0.; 4],
                [0.; 4],
            ]),
            ink,
        )))
    }
}

pub struct Upload<'a> {
    pub motion: bool,
    pub waveform: &'a [f32],
    pub viewport_width: f32,
    pub queue: &'a wgpu::Queue,
    pub texture: &'a wgpu::Texture,
}

impl State<'_> {
    /// Conserve les images clés de la première zone et empile les autres dans l'ordre du panneau.
    fn overlay(&self) -> Uniforms {
        let visibility = self.num("overlay-enable", 0.).clamp(0., 1.);
        let mut params = EMPTY_OVERLAY;
        if visibility == 0. {
            return params;
        }
        let mut count = 0;
        for i in 0..self.r.zones.len().clamp(1, MAX_ZONES) {
            let zone = self.r.zones.get(i).map(|row| &row.styles);
            if zone.is_some_and(|z| z.get("hidden") == Some(&Value::Bool(true))) {
                continue;
            }
            let state = if i == 0 {
                *self
            } else {
                State::new(&self.r.zones[i], self.time, 0.)
            };
            let bezier = zone
                .and_then(|z| z.get("bezier"))
                .and_then(|v| serde_json::from_value::<Color>(v.clone()).ok());
            let start = count * ZONE_STRIDE;
            state.overlay_zone(visibility, bezier, &mut params[start..start + ZONE_STRIDE]);
            if params[start][3] > 0. {
                count += 1;
            }
        }
        params[1][1] = self.num("overlay-blur", 0.).clamp(0., 30.);
        params[2][3] = count as f32;
        params
    }

    /// Échantillonne la courbe une fois par image pour tous les pixels du masque.
    fn overlay_zone(&self, visibility: f32, bezier: Option<Color>, params: &mut [Color]) {
        let opacity = (visibility * self.num("overlay-opacity", 1.)).clamp(0., 1.);
        let mut color = self.ink("overlay-color");
        let mode = match &*self.string("background-overlay-mode") {
            "fade-up" => 1,
            "fade-down" => 2,
            "fade-center" => 3,
            "fade-left" => 4,
            "fade-right" => 5,
            "fade-left-right" => 6,
            "fade-top-bottom" => 7,
            "fade-four-corners" => 8,
            "fade-four-sides" => 9,
            "fade-vignette" => 10,
            "fade-top-left" => 11,
            "fade-top-right" => 12,
            "fade-bottom-left" => 13,
            "fade-bottom-right" => 14,
            _ => 0,
        };
        let curve = match &*self.string("background-overlay-fade-curve") {
            "ease-in" => [0.0625, 0.25, 0.5625, 1.],
            "ease-out" => [0.4375, 0.75, 0.9375, 1.],
            "smooth" => [0.15625, 0.5, 0.84375, 1.],
            _ => [0.25, 0.5, 0.75, 1.],
        };
        let inverted = self.on("background-overlay-fade-invert");
        let coverage = self
            .num("background-overlay-fade-coverage", 0.75)
            .clamp(0., 1.);
        let softness = self
            .num("background-overlay-fade-softness", 1.)
            .clamp(0., 1.);
        let weak = 1.
            - self
                .num("background-overlay-fade-intensity", 1.)
                .clamp(0., 1.);
        let (named, other) = if inverted { (weak, 1.) } else { (1., weak) };
        // Les trois dégradés historiques recréent un rgba à partir du seul triplet RVB.
        if (1..=3).contains(&mode) && !inverted && softness == 1. && curve[0] == 0.25 {
            color[3] = 1.;
        }
        color[3] *= opacity;
        params[0] = color;
        params[1] = [mode as f32, 0., named, other];
        params[2] = [coverage, softness, inverted as u8 as f32, 0.];
        params[3] = [
            self.num("background-overlay-fade-position-x", 0.5)
                .clamp(0., 1.),
            self.num("background-overlay-fade-position-y", 0.5)
                .clamp(0., 1.),
            self.num("background-overlay-fade-width", 1.).clamp(0.1, 2.),
            self.num("background-overlay-fade-height", 1.)
                .clamp(0.1, 2.),
        ];
        let sharp = self.string("background-overlay-fade-curve") == "sharp";
        for (i, sample) in params[4..].iter_mut().flatten().enumerate() {
            let t = (i + 1) as f32 / 32.;
            *sample = if let Some(points) = bezier {
                timing::Easing::Bezier(points).apply(t)
            } else if sharp {
                (t - 0.5).mul_add(8., 0.5).clamp(0., 1.)
            } else {
                let j = i / 8;
                let from = if j == 0 { 0. } else { curve[j - 1] };
                from + (curve[j] - from) * ((i % 8 + 1) as f32 / 8.)
            };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Vérifie que le PNG semi-transparent reste devant le dégradé du preset.
    #[test]
    fn overlay_png_over_svg() {
        use base64::Engine;
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::RgbaImage::from_pixel(1, 1, image::Rgba([0, 0, 0, 128]))
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        let png = base64::engine::general_purpose::STANDARD.encode(bytes.into_inner());
        let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'><rect width='1' height='1' fill='white'/></svg>";
        let layers = format!("data:image/png;base64,{png}\n{svg}");
        let pixels = Cache::overlay_svg(&layers, [1., 1.]).unwrap();
        assert_eq!(pixels.data(), &[127, 127, 127, 255]);
    }

    /// Vérifie un saut hors grille, les extrémités, le canal alpha et le cache de mise en page.
    #[test]
    fn sparse_style_curves() {
        let caption = serde_json::from_value(json!({
            "start":0, "end":70000, "fps":24, "size":[1920,1080], "output":[960,540],
            "rows":[{"id":"arabic","runs":[{"part":"5:quran:"}],
                "styles":{"opacity":1,"font-size":50,"5:quran:font-size":80},
                "curves":{
                    "opacity":[[1000,0],[61000,1],[62000,0]],
                    "rotation":[[1000,10,"instant"],[5000,500]],
                    "5:quran:font-size":[[1000,80],[61000,120]],
                    "text-color":[[1000,"#ff000000"],[61000,"#0000ff"]]
                }
            }]
        }))
        .unwrap();
        let atlas = Atlas::default().prepare(vec![caption]).unwrap();
        let row = &atlas.at(1000.).unwrap().rows[0];
        assert_eq!(row.animated_layout, ["5:quran:font-size"]);
        for (t, value) in [
            (0., 0.),
            (1000., 0.),
            (31000., 0.5),
            (61000., 1.),
            (61250., 0.75),
            (65000., 0.),
        ] {
            let s = State::new(row, t, 500.);
            assert_eq!(s.num("opacity", 1.), value);
        }
        let s = State::new(row, 31000., 500.);
        assert_eq!(State::new(row, 4999.999, 500.).num("rotation", 0.), 10.);
        assert_eq!(State::new(row, 5000., 500.).num("rotation", 0.), 500.);
        assert_eq!(s.ink("text-color"), [0.5, 0., 0.5, 0.5]);
        assert_eq!(s.inline(&row.runs[0]).num("font-size", 0.), 100.);
    }

    /// Les apparitions peuvent se chevaucher et les sous-titres utilisent deux demi-fondus.
    #[test]
    fn overlapping_decorations_and_subtitle_fades() {
        let ranges = [[0., 200.], [150., 400.]];
        assert_eq!(fade(&ranges, 160., 100., false), 0.4);
        assert_eq!(fade(&ranges, 190., 100., false), 0.4);
        assert_eq!(fade(&ranges, 450., 100., false), 0.);
        for (t, value) in [(25., 0.5), (100., 1.), (175., 0.5), (225., 0.)] {
            assert_eq!(fade(&ranges[..1], t, 100., true), value);
        }
    }

    /// Free text uses the same clipped envelope as a media clip, independent of subtitle timing.
    #[test]
    fn short_text_envelope() {
        let mut row: Row = serde_json::from_value(json!({
            "ranges": [[100, 300]], "fades": {"fadeIn": 500, "fadeOut": 500}
        }))
        .unwrap();
        for (t, value) in [
            (100., 0.),
            (150., 0.25),
            (200., 0.5),
            (250., 0.25),
            (300., 0.),
        ] {
            assert_eq!(State::new(&row, t, 0.).text_fade(), value);
        }
        row.fades = Some(
            serde_json::from_value(json!({
                "fadeIn": 500, "fadeOut": 500, "fadeInCurve": 100, "fadeOutCurve": -100
            }))
            .unwrap(),
        );
        assert_eq!(State::new(&row, 200., 0.).text_fade(), 0.25);
        assert_eq!(State::new(&row, 150., 0.).text_fade(), 0.4375);
    }

    /// Sans animation, le texte reste opaque même pendant le surlignage des mots.
    #[test]
    fn no_implicit_subtitle_fade() {
        let row: Row = serde_json::from_value(json!({
            "subtitle": true, "ranges": [[100, 1100]], "times": [[100, 600], [600, 1100]],
            "styles": {}
        }))
        .unwrap();
        for (t, value) in [(50., 0.), (100., 1.), (150., 1.), (1099., 1.), (1101., 0.)] {
            assert_eq!(State::new(&row, t, 500.).text_fade(), value);
        }
        assert!(State::new(&row, 150., 500.).animation(11).is_none());
    }

    /// Un mot bref atteint sa couleur avant le silence et ne continue pas à s'éclaircir.
    #[test]
    fn short_word_fades() {
        let mut row:Row=serde_json::from_value(json!({"ranges":[[0,3000]],"times":[[1000,1100],[1800,2000]],"styles":{"animation-11":r#"{"variant":0,"sync":"word","fadeIn":500,"fadeOut":500,"appearance":{"tail":true}}"#}})).unwrap();
        row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
        for (t, p) in [
            (0., 0.),
            (1050., 0.5),
            (1100., 1.),
            (1350., 0.5),
            (1600., 0.),
        ] {
            let state = State::new(&row, t, 500.);
            assert_eq!(state.word_level(0, state.animation(11).unwrap()), p);
        }
    }

    /// La persistance de la couleur ne prolonge pas un style individuel temporaire.
    #[test]
    fn independent_word_styles() {
        let mut row:Row=serde_json::from_value(json!({
"ranges":[[0,4000]],"times":[[1000,1500],[2500,3000]],"runs":[{"words":[0]}],
"styles":{"animation-11":r#"{"variant":1,"sync":"word","additional":[{"variant":11,"sync":"word","appearance":{"keep":false}}]}"#}
})).unwrap();
        row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
        for (t, visible, color) in [(500., 0., 0.), (1300., 1., 1.), (2300., 0., 1.)] {
            let s = State::new(&row, t, 100.);
            assert_eq!(s.reveal(&row.runs[0]), visible);
            assert_eq!(s.level(&row.runs[0], s.animation(11).unwrap()), color);
        }
    }

    /// Chaque effet décide séparément si le numéro suit le dernier mot.
    #[test]
    fn verse_effect_is_opt_in() {
        let mut row: Row = serde_json::from_value(json!({
            "ranges":[[0,3000]], "times":[[0,1000],[1000,2000]],
            "runs":[{"words":[1]},{"words":[1],"verse":true}],
            "styles":{"animation-11":r#"{"variant":0,"sync":"word","additional":[{"variant":4,"sync":"word","appearance":{"applyToVerseNumber":true}}]}"#}
        })).unwrap();
        row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
        for t in [500., 1500.] {
            let state = State::new(&row, t, 100.);
            let mut effects = state.animations(11);
            assert_eq!(state.level(&row.runs[1], effects.next().unwrap()), 0.);
            let lift = effects.next().unwrap();
            assert_eq!(
                state.level(&row.runs[1], lift),
                state.level(&row.runs[0], lift)
            );
            assert_eq!(state.level(&row.runs[1], lift) > 0., t > 1000.);
        }
    }

    /// Une unité traduite peut suivre plusieurs mots et disparaître dans les silences.
    #[test]
    fn translated_unit_tracks_multiple_words() {
        let mut row: Row = serde_json::from_value(json!({
            "id": "fr", "times": [[0, 100], [150, 250], [250, 350]],
            "ranges": [[0, 1000]],
            "styles": {"animation-11": r#"{"variant":13,"sync":"word","fadeIn":20,"fadeOut":20}"#},
            "runs": [{"text": "Au nom", "words": [0, 1]}]
        }))
        .unwrap();
        row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
        for (t, opacity) in [(50., 0.8), (120., 0.), (160., 0.4), (200., 0.8), (300., 0.)] {
            let state = State::new(&row, t, 20.);
            let run = &row.runs[0];
            assert_eq!(
                state.level(run, state.animation(11).unwrap()) * 0.8,
                opacity
            );
        }
    }

    /// Contrôle les paramètres réellement envoyés au shader de composition.
    #[test]
    fn overlay_uniforms() {
        for (mode, code) in [
            ("uniform", 0.),
            ("fade-up", 1.),
            ("fade-left", 4.),
            ("fade-four-corners", 8.),
            ("fade-four-sides", 9.),
            ("fade-vignette", 10.),
        ] {
            let mut row: Row = serde_json::from_value(json!({
                "id": "global",
                "styles": {
                    "overlay-enable": 1, "overlay-blur": 5,
                    "overlay-color": "#ff0000", "overlay-opacity": 0.5,
                    "background-overlay-mode": mode,
                    "background-overlay-fade-intensity": 0.75,
                    "background-overlay-fade-coverage": 0.625
                }
            }))
            .unwrap();
            let params = State::new(&row, 0., 0.).overlay();
            assert_eq!(params[0], [1., 0., 0., 0.5], "{mode}");
            assert_eq!(params[1], [code, 5., 1., 0.25], "{mode}");
            assert_eq!(params[2][0], 0.625, "{mode}");

            row.styles.insert("overlay-enable".into(), json!(0));
            let off = State::new(&row, 0., 0.).overlay();
            assert_eq!(off[0][3], 0.);
            assert_eq!(off[1][1], 0.);
        }
    }

    /// La visibilité, la couleur et la courbe de chaque bord sont indépendantes.
    #[test]
    fn overlay_zones() {
        let mut row: Row = serde_json::from_value(json!({
            "styles": {"overlay-enable": 1, "overlay-opacity": 0.3, "overlay-color":"#ff0000",
                "background-overlay-mode":"fade-down", "overlay-blur": 2},
            "zones": [{ "styles": {} }, { "styles": {
                "background-overlay-mode":"fade-up", "overlay-color":"#0000ff",
                "overlay-opacity":0.8, "bezier":[0.5, 0., 0.5, 0.]
            }}]
        }))
        .unwrap();
        let p = State::new(&row, 0., 0.).overlay();
        assert_eq!(p[2][3], 2.);
        assert_eq!(p[0], [1., 0., 0., 0.3]);
        assert_eq!(p[ZONE_STRIDE], [0., 0., 1., 0.8]);
        assert_eq!(p[7][3], 0.5);
        assert!((p[ZONE_STRIDE + 7][3] - 0.125).abs() < 0.001);
        row.zones[0].styles.insert("hidden".into(), json!(true));
        let p = State::new(&row, 0., 0.).overlay();
        assert_eq!(p[2][3], 1.);
        assert_eq!(p[1][1], 2.);
        assert_eq!(p[0], [0., 0., 1., 0.8]);
        row.styles.insert("overlay-enable".into(), json!(0));
        assert_eq!(State::new(&row, 0., 0.).overlay()[2][3], 0.);
    }

    /// Une coupe change la géométrie dès la première image du nouvel intervalle.
    #[test]
    fn caption_timing_and_geometry() {
        let captions = [(0, 150, 2), (150, 300, 1), (300, 450, 2)].map(|(start, end, lines)| {
            serde_json::from_value(json!({
                "start": start, "end": end, "fps": 60,
                "size": [1920, 1080], "output": [1280, 720],
                "rows": [{
                    "id": "arabic", "subtitle": true,
                    "styles": {"max-line": lines},
                    "runs": [{"text": "الْحَمْدُ", "font": "Hafs"}]
                }]
            }))
            .unwrap()
        });
        let atlas = Atlas::default().prepare(captions.into()).unwrap();
        let first = &atlas.at(100.).unwrap().rows[0];
        let second = &atlas.at(150.).unwrap().rows[0];
        assert_ne!(first.geometry, second.geometry);
        assert_eq!(first.geometry, atlas.at(300.).unwrap().rows[0].geometry);
        assert_eq!(first.geometry, atlas.at(149.99).unwrap().rows[0].geometry);
        assert!(atlas.at(450.).is_none());
        let run = &second.runs[0];
        let (_, word) = Cache::default()
            .shape(
                &run.text,
                run.font.as_deref().unwrap(),
                400,
                false,
                true,
                0.,
            )
            .unwrap();
        assert!(word.advance > 0. && word.height > 0. && !word.paths.is_empty());
    }
}

#[cfg(test)]
mod promotion_tests {
    use super::Cache;

    #[test]
    fn promotion_fills_all_output_ratios() {
        for [w, h] in [
            [320, 180],
            [180, 320],
            [224, 224],
            [168, 210],
            [420, 180],
            [100, 400],
        ] {
            let size = [w as f32, h as f32];
            let svg = Cache::promotion_svg(size);
            let pixels = Cache::overlay_svg(&svg, size).expect("promotion");
            assert_eq!((pixels.width(), pixels.height()), (w, h));
            assert!(pixels.data().chunks_exact(4).all(|p| p[3] == 255));
            assert!(pixels.data().chunks_exact(4).any(|p| p[0] > 220));
        }
    }
}
