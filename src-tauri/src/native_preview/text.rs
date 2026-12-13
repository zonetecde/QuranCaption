use super::{fonts, Deserialize};
use rustybuzz::{
    ttf_parser::{GlyphId, OutlineBuilder},
    UnicodeBuffer,
};
use serde_json::Value;
use std::collections::{hash_map::DefaultHasher, HashMap};
use std::hash::{Hash, Hasher};
use std::sync::Arc;
use tiny_skia::{BlendMode, FillRule, LineJoin, Paint, PathBuilder, Pixmap, Stroke, Transform};
use unicode_bidi::{BidiInfo, Level};

type Color = [f32; 4];
type Point = [f32; 2];
type Styles = HashMap<String, Value>;
pub type Instance = [Color; 6];
pub type Uniforms = [Color; 7];
pub const SIDE: u32 = 2048;

/// Intervalles disjoints, en millisecondes absolues. La résolution logique est celle du plan de travail V3.
#[derive(Deserialize)]
pub struct Caption {
    #[serde(flatten)]
    rate: super::FrameRate,
    start: f64,
    end: f64,
    size: Point,
    output: [u32; 2],
    rows: Vec<Row>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Run {
    part: String,
    text: String,
    font: Option<String>,
    words: Vec<usize>,
    verse: bool,
    bold: bool,
    italic: bool,
    underline: bool,
    line_break: bool,
    color: Option<String>,
    glow: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Row {
    id: String,
    subtitle: bool,
    styles: Styles,
    runs: Vec<Run>,
    ranges: Vec<[f64; 2]>,
    background: Option<Vec<[f64; 2]>>,
    times: Vec<[f64; 2]>,
    changes: HashMap<String, Vec<Value>>,
    geometry: u64,
}

#[derive(Default)]
pub struct Atlas {
    captions: Vec<Caption>,
}

impl Atlas {
    /// Valide le projet, puis prépare une signature indépendante des couleurs et du temps de lecture.
    pub fn prepare(&self, mut captions: Vec<Caption>) -> Result<Self, String> {
        for c in &mut captions {
            if !c.rate.valid()
                || c.output.iter().any(|&v| !(2..=8192).contains(&v))
                || c.size.iter().any(|&v| !(1.0..=1920.).contains(&v))
                || c.output[0] * c.output[1] > 16_777_216
            {
                return Err("video-dimension".into());
            }
            for r in &mut c.rows {
                let mut h = DefaultHasher::new();
                c.size.map(f32::to_bits).hash(&mut h);
                r.subtitle.hash(&mut h);
                for run in &r.runs {
                    (
                        &run.text,
                        &run.part,
                        &run.font,
                        run.bold,
                        run.italic,
                        run.line_break,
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
                    "width",
                    "max-line",
                    "max-height",
                    "vertical-text-alignment",
                    "horizontal-text-alignment",
                    "outline-enable",
                    "text-outline",
                    "background-enable",
                    "background-horizontal-padding",
                    "mushaf-style",
                    "line-background-enable",
                    "line-background-height",
                    "show-decorative-brackets",
                    "wbw-show-current-word-only",
                    "wbw-reveal-specific-word-style",
                ] {
                    r.styles.get(k).hash(&mut h);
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
                        r.styles.get(&format!("{part}{k}")).hash(&mut h);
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
        Ok(Self { captions })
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
/// Interpole les couleurs dans l'espace sRGB de la V3.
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
            // La V3 termine l'entrée d'un décor même si sa plage est plus courte que le fondu.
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
    n: usize,
    time: f64,
    fade: f64,
    active: usize,
}
impl<'a> State<'a> {
    /// Index temporel du mot actif, y compris les intervalles non récités.
    fn new(r: &'a Row, n: usize, time: f64, fade: f64) -> Self {
        let active = r
            .times
            .iter()
            .position(|&[a, b]| time + 0.5 >= a && time <= b + 0.5)
            .unwrap_or_else(|| r.times.partition_point(|p| time >= p[1] - 0.5));
        Self {
            part: "",
            r,
            n,
            time,
            fade,
            active,
        }
    }
    /// Les propriétés non redéfinies par la citation restent celles du paragraphe.
    fn inline(&self, run: &'a Run) -> Self {
        Self {
            part: &run.part,
            ..*self
        }
    }
    /// Réutilise les valeurs constantes en dehors des transitions échantillonnées.
    fn get(&self, key: &str) -> &Value {
        let prefixed;
        let key = if self.part.is_empty() {
            key
        } else {
            prefixed = format!("{}{key}", self.part);
            if self.r.styles.contains_key(&prefixed) {
                &prefixed
            } else {
                key
            }
        };
        self.r
            .changes
            .get(key)
            .and_then(|v| v.get(self.n))
            .filter(|v| !v.is_null())
            .or_else(|| self.r.styles.get(key))
            .unwrap_or(&Value::Null)
    }
    /// Valeur textuelle ou sélecteur.
    fn string(&self, k: &str) -> &str {
        self.get(k).as_str().unwrap_or("")
    }
    /// Nombre du projet ou valeur de repli quand le composite n'expose pas cette propriété.
    fn num(&self, k: &str, d: f32) -> f32 {
        let v = self.get(k);
        v.as_f64()
            .map(|n| n as f32)
            .or_else(|| v.as_str()?.parse().ok())
            .unwrap_or(d)
    }
    /// Interrupteur ou poids de visibilité.
    fn on(&self, k: &str) -> bool {
        self.get(k)
            .as_bool()
            .unwrap_or_else(|| self.num(k, 0.) > 0.)
    }
    /// Couleur non prémultipliée.
    fn ink(&self, k: &str) -> Color {
        color(self.string(k))
    }
    /// Renvoie la progression du surlignage du mot dans le temps média.
    fn progress(&self, i: usize) -> f32 {
        let Some(&[a, b]) = self.r.times.get(i) else {
            return 0.;
        };
        let t = self.time;
        let d = self.fade;
        let keep = self.on("wbw-persist-color") && !self.on("wbw-show-current-word-only");
        if keep && i < self.active {
            return 1.;
        }
        if d <= 0. {
            return (t >= a && (t <= b || keep && i == self.active)) as u8 as f32;
        }
        if keep && i == self.active {
            return unit((t - a) / d);
        }
        if t < a || t > b + d {
            return 0.;
        }
        if t <= a + d {
            return unit((t - a) / d);
        }
        unit(1. - (t - b) / d)
    }
    /// Prend le meilleur des alignements d'une unité traduite.
    fn highlight(&self, run: &Run) -> (usize, f32) {
        let mut best = (run.words.first().copied().unwrap_or(usize::MAX), 0.);
        for &i in &run.words {
            if self.r.id != "arabic"
                && (i > self.active || i + 1 < self.active && !self.on("wbw-persist-color"))
            {
                continue;
            }
            let p = self.progress(i);
            if best.1 == 0. || p > best.1 {
                best = (i, p);
            }
        }
        best
    }
    /// Module le style spécifique, séparément de la révélation du texte.
    fn reveal(&self, run: &Run, i: usize, p: f32) -> f32 {
        if i == usize::MAX
            || !self.on("wbw-reveal-specific-word-style")
            || self.on("wbw-show-current-word-only")
        {
            return 1.;
        }
        if self.on("wbw-keep-specific-word-style") {
            if run.words.iter().any(|&w| w < self.active) {
                1.
            } else if run.words.contains(&self.active) {
                p
            } else {
                0.
            }
        } else if run
            .words
            .iter()
            .any(|&w| w == self.active || w + 1 == self.active)
        {
            p
        } else {
            0.
        }
    }
    /// Opacité d'une unité, de son numéro ou du mot isolé.
    fn opacity(&self, run: &Run, i: usize, p: f32, base: f32) -> f32 {
        let Some(&[a, b]) = self.r.times.get(i) else {
            return base;
        };
        let only = self.on("wbw-show-current-word-only");
        let always = run.verse && self.on("wbw-always-show-verse-number") && !only;
        let start = if always { 1. } else { base };
        let value = if self.on("enable-wbw-current-word-opacity") {
            start + (self.num("wbw-current-word-opacity", 1.) - start) * p
        } else {
            start
        };
        let t = self.time;
        if only {
            let d = self.fade.min((b - a) * 0.5);
            return if t < a || t > b {
                0.
            } else if d > 0. {
                value * unit((t - a).min(b - t) / d)
            } else {
                value
            };
        }
        if !always && self.on("wbw-reveal-on-recitation") {
            if i < self.active {
                return base;
            }
            if i > self.active || t < a {
                return 0.;
            }
            if self.fade > 0. {
                return value * unit((t - a) / self.fade);
            }
        }
        value
    }
}
/// Conserve les contours en unités de la police jusqu'à la rastérisation.
#[derive(Default)]
struct Outline(PathBuilder);

impl OutlineBuilder for Outline {
    /// Ouvre un contour.
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to(x, y)
    }
    /// Ajoute un segment droit.
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to(x, y)
    }
    /// Ajoute une courbe quadratique TrueType.
    fn quad_to(&mut self, x: f32, y: f32, u: f32, v: f32) {
        self.0.quad_to(x, y, u, v)
    }
    /// Ajoute une courbe cubique.
    fn curve_to(&mut self, x: f32, y: f32, u: f32, v: f32, a: f32, b: f32) {
        self.0.cubic_to(x, y, u, v, a, b)
    }
    /// Ferme le contour en cours.
    fn close(&mut self) {
        self.0.close()
    }
}

/// Un mot garde ses glyphes liés et ses éventuelles couches CPAL dans le même repère.
/// Exerce le façonnage même sur les VM sans périphérique Metal.
#[cfg(all(test, target_os = "macos"))]
#[test]
fn macos_glyphs() {
    let mut cache = Cache::default();
    for (font, text, rtl) in [
        ("Hafs", "الْحَمْدُ", true),
        ("Helvetica Neue", "Français", false),
    ] {
        fonts::load(font, 400, false).unwrap();
        let (_, word) = cache.shape(text, font, 400, false, rtl, 0.).unwrap();
        assert!(word.advance > 0. && !word.paths.is_empty(), "{font}");
    }
}

struct Shaped {
    advance: f32,
    baseline: f32,
    space: f32,
    height: f32,
    paths: Vec<(tiny_skia::Path, Option<Color>)>,
    synthetic: bool,
}
#[derive(Clone)]
struct Tile {
    area: Color,
    origin: Point,
    color: Option<Color>,
}
struct Word {
    tiles: Vec<Tile>,
    index: usize,
    height: f32,
    x: f32,
    width: f32,
    level: Level,
    gap_level: Level,
}
#[derive(Default)]
struct Line {
    words: Vec<Word>,
    width: f32,
    y: f32,
}
impl Line {
    /// Réordonne les mots et les espaces après la césure. Les indices restent ceux des timings.
    fn reorder(&mut self, start: f32) {
        let mut levels = Vec::new();
        let mut widths = Vec::new();
        let mut previous = 0.;
        for (i, word) in self.words.iter().enumerate() {
            if i > 0 {
                levels.push(word.gap_level);
                widths.push(word.x - previous);
            }
            levels.push(word.level);
            widths.push(word.width);
            previous = word.x + word.width;
        }
        let mut x = start;
        for i in BidiInfo::reorder_visual(&levels) {
            if i % 2 == 0 {
                self.words[i / 2].x = x;
            }
            x += widths[i];
        }
        self.words.sort_by(|a, b| a.x.total_cmp(&b.x));
    }
}

/// Résout les niveaux sur le paragraphe entier. Les glyphes QPC privés ont la direction de l'arabe.
fn speech_levels(runs: &[Run], rtl: bool) -> (Vec<usize>, Vec<Level>) {
    let mut text = String::new();
    let mut offsets = Vec::new();
    let mut byte_map = Vec::new();
    for run in runs {
        offsets.push(byte_map.len());
        // Les codes ASCII QPC1 et les crochets ne sont pas du texte latin.
        // On préserve la longueur UTF-8 pour retrouver le niveau de chaque octet après résolution.
        let qpc = run
            .font
            .as_deref()
            .is_some_and(|name| name.starts_with("QPC"));
        for c in run.text.chars() {
            byte_map.extend(std::iter::repeat_n(text.len(), c.len_utf8()));
            if (qpc && !c.is_whitespace()) || matches!(c, '\u{e000}'..='\u{f8ff}') {
                text.push('ا');
            } else {
                text.push(c);
            }
        }
        if run.line_break {
            text.push('\n');
        }
    }
    let bidi = BidiInfo::new(&text, Some(if rtl { Level::rtl() } else { Level::ltr() }));
    (
        offsets,
        byte_map.into_iter().map(|i| bidi.levels[i]).collect(),
    )
}

struct Layout {
    mask_scale: f32,
    lines: Vec<Line>,
    size: f32,
    width: f32,
    height: f32,
}
/// Le cache est local au périphérique. Les deux sorties utilisent la même logique de composition.
#[derive(Default)]
pub struct Cache {
    paths: HashMap<u64, Arc<Shaped>>,
    images: HashMap<String, (Color, Point)>,
    masks: HashMap<(u64, u32, u32), Vec<Tile>>,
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
    /// Extrait les contours en unités em une fois par texte et par face, quelle que soit la taille.
    fn shape(
        &mut self,
        text: &str,
        name: &str,
        weight: u16,
        italic: bool,
        rtl: bool,
        spacing: f32,
    ) -> Result<(u64, Arc<Shaped>), String> {
        let id = key((text, name, weight, italic, rtl, spacing.to_bits()));
        if let Some(word) = self.paths.get(&id) {
            return Ok((id, word.clone()));
        }
        let font = fonts::load(name, weight, italic).or_else(|e| {
            if name.starts_with("QPC") || name.starts_with("p") && name.contains("-v4") {
                return Err(e);
            }
            log::warn!("font {name}: {e}");
            fonts::load("Zain", weight, italic)
        })?;
        let face = font.face();
        let em = 1. / face.units_per_em() as f32;
        let mut input = UnicodeBuffer::new();
        input.push_str(text);
        input.guess_segment_properties();
        // La ligature des trois chiffres de la sourate est dans la table latn.
        if matches!(name, "Surahs" | "Surahs2" | "Basmalah") {
            input.set_script(rustybuzz::script::LATIN);
        }
        if rtl && text.chars().any(|c| ('\u{e000}'..='\u{f8ff}').contains(&c)) {
            input.set_direction(rustybuzz::Direction::RightToLeft);
        }
        let glyphs = rustybuzz::shape(&face, &[], input);
        let mut advance = 0.;
        let mut paths = Vec::new();
        for (g, p) in glyphs.glyph_infos().iter().zip(glyphs.glyph_positions()) {
            if g.glyph_id == 0 {
                let missing = text
                    .get(g.cluster as usize..)
                    .and_then(|v| v.chars().next())
                    .unwrap_or_default();
                if missing.is_whitespace() {
                    advance += 0.25;
                    continue;
                }
                if !matches!(missing,'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                {
                    // Ne jamais remplacer un code de page coranique par un caractère d'une autre fonte.
                    // Refaçonne le mot complet pour conserver les liaisons et les signes coraniques.
                    if rtl
                        && !name.eq_ignore_ascii_case("Hafs")
                        && matches!(missing, '\u{0600}'..='\u{06ff}' | '\u{08a0}'..='\u{08ff}')
                        && !text.chars().any(|c| matches!(c, '\u{e000}'..='\u{f8ff}'))
                    {
                        let (_, word) = self.shape(text, "Hafs", weight, italic, rtl, spacing)?;
                        self.paths.insert(id, word.clone());
                        return Ok((id, word));
                    }
                    if !rtl && name != "sans-serif" && !matches!(missing, '\u{e000}'..='\u{f8ff}') {
                        // Garder les avances et les ligatures de la face d'origine de part et d'autre du signe absent.
                        let mut paths = Vec::new();
                        let mut advance = 0.;
                        let at = g.cluster as usize;
                        let mut end = at + missing.len_utf8();
                        for c in text[end..].chars() {
                            if face.glyph_index(c).is_some() {
                                break;
                            }
                            end += c.len_utf8();
                        }
                        for (part, family) in [
                            (&text[..at], name),
                            (&text[at..end], "sans-serif"),
                            (&text[end..], name),
                        ] {
                            if part.is_empty() {
                                continue;
                            }
                            let (_, w) = self.shape(part, family, weight, italic, rtl, spacing)?;
                            for (path, ink) in &w.paths {
                                paths.push((
                                    path.clone()
                                        .transform(Transform::from_translate(advance, 0.))
                                        .ok_or("glyph")?,
                                    *ink,
                                ));
                            }
                            advance += w.advance;
                        }
                        let fallback = Arc::new(Shaped {
                            advance,
                            height: face.height() as f32 * em,
                            space: face
                                .glyph_index(' ')
                                .and_then(|g| face.glyph_hor_advance(g))
                                .map_or(0.25, |v| v as f32 * em),
                            synthetic: font.synthetic_bold,
                            baseline: (face.ascender() as f32 + face.descender() as f32) * em * 0.5,
                            paths,
                        });
                        self.paths.insert(id, fallback.clone());
                        return Ok((id, fallback));
                    }
                    return Err(format!("{name} U+{:04X}", missing as u32));
                }
                continue;
            }
            for (glyph, ink) in fonts::layers(&face, GlyphId(g.glyph_id as u16)) {
                let mut outline = Outline::default();
                face.outline_glyph(glyph, &mut outline);
                if let Some(path) = outline.0.finish() {
                    let tr = Transform::from_row(
                        em,
                        0.,
                        if font.synthetic_italic { em * 0.25 } else { 0. },
                        -em,
                        advance + p.x_offset as f32 * em,
                        -(p.y_offset as f32) * em,
                    );
                    paths.push((
                        path.transform(tr).ok_or("glyph")?,
                        ink.map(|v| v.map(|b| b as f32 / 255.)),
                    ));
                }
            }
            if p.x_advance != 0 {
                advance += p.x_advance as f32 * em + spacing;
            }
        }
        let space = face
            .glyph_index(' ')
            .and_then(|g| face.glyph_hor_advance(g))
            .map_or(0.25, |v| v as f32 * em);
        // Les polices système Microsoft réservent l'interligne dans leurs métriques Windows.
        let mut baseline = (face.ascender() as f32 + face.descender() as f32) * em * 0.5;
        if face.line_gap() > 0
            && !rtl
            && !matches!(name, "Surahs" | "Surahs2" | "Reciters" | "Speakers")
        {
            if let Some(os2) = face.tables().os2 {
                baseline =
                    (os2.windows_ascender() as f32 + os2.windows_descender() as f32) * em * 0.5;
            }
        }
        let entry = Arc::new(Shaped {
            advance,
            space,
            height: face.height() as f32 * em,
            synthetic: font.synthetic_bold,
            baseline,
            paths,
        });
        if self.paths.len() >= 1024 {
            self.paths.clear();
        }
        self.paths.insert(id, entry.clone());
        Ok((id, entry))
    }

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

    /// Rasterise le décor vectoriel intégré, sans ouvrir de fichier ni charger de sous-image.
    fn overlay_svg(svg: &str, [w, h]: Point) -> Option<Pixmap> {
        if svg.len() > 256 * 1024 || svg.contains("<!DOCTYPE") {
            return None;
        }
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
        Some(pixels)
    }

    /// Convertit le cadre et les images de la V3 en rectangles dans le repère du projet.
    fn decoration(
        &mut self,
        gpu: &Upload<'_>,
        s: &State,
        size: Point,
    ) -> Result<Option<Instance>, String> {
        let [w, h] = size;
        let filter = [1., 1., 0., 0.];
        if s.r.id == "video-frame" {
            let x = w * (0.5 - s.num("video-frame-horizontal-size", 8.).clamp(0., 45.) / 100.);
            let y = h * (0.5 - s.num("video-frame-vertical-size", 8.).clamp(0., 45.) / 100.);
            let radius = x.min(y) * s.num("video-frame-radius", 4.).clamp(0., 50.) / 50.;
            let blur = w.min(h) * s.num("video-frame-softness", 0.).clamp(0., 5.) / 100.;
            return Ok(Some([
                [0., 0., w, h],
                [x, y, radius, blur],
                [0., 0., 1., 0.],
                alpha(s.ink("video-frame-color"), s.num("video-frame-enable", 0.)),
                [-2., 0., 0., 0.],
                filter,
            ]));
        }
        let opacity =
            s.num("opacity", 1.) * fade(&s.r.ranges, s.time, s.fade, s.r.id == "linked-image");
        if opacity <= 0. {
            return Ok(None);
        }
        let path = s.string("bitmap");
        let svg = s.r.id == "overlay-svg";
        let (area, [iw, ih]) = if let Some(v) = self.images.get(path) {
            *v
        } else if svg {
            let Some(buf) = Self::overlay_svg(path, size) else {
                return Ok(None);
            };
            let area = self.store_pixels(gpu, buf.width(), buf.height(), buf.data())?;
            self.images.insert(path.to_owned(), (area, size));
            (area, size)
        } else {
            let picture = if s.r.id == "qc-promotion" {
                let bytes: &[u8] = if w >= h {
                    include_bytes!("../../resources/quran_caption_intro.png")
                } else {
                    include_bytes!("../../resources/quran_caption_intro_phone.png")
                };
                image::load_from_memory(bytes)
            } else if s.r.id == "ayah" && !path.contains(['/', '\\']) && path != ".." {
                image::load_from_memory(&fonts::asset(&format!("ayah-container/{path}"))?)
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
            self.images.insert(path.to_owned(), (area, natural));
            (area, natural)
        };
        let mut width = w * s.num("box-width", 100.) / 100.;
        let mut height = h * s.num("box-height", 100.) / 100.;
        if !s.on("stretch") {
            let mut k = if s.r.id == "qc-promotion" {
                (width / iw).max(height / ih)
            } else {
                (width / iw).min(height / ih)
            };
            if s.r.id.starts_with("custom:") {
                k = k.min(1.) * s.num("image-scale", 1.);
            }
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
        Ok(Some([
            [-width * 0.5, -height * 0.5, width, height],
            area,
            tr,
            [1., 1., 1., opacity],
            [
                if s.on("under") { -3. } else { -1. },
                0.,
                u8::from(svg) as f32,
                0.,
            ],
            filter,
        ]))
    }

    /// Range le masque de remplissage et de contour dans une texture persistante à deux canaux.
    fn raster(
        &mut self,
        gpu: &Upload<'_>,
        id: u64,
        word: &Shaped,
        size: f32,
        stroke: f32,
    ) -> Result<Vec<Tile>, String> {
        let k = (id, size.to_bits(), stroke.to_bits());
        if let Some(v) = self.masks.get(&k) {
            return Ok(v.clone());
        }
        let mut tiles = Vec::new();
        let mut first = 0;
        while first < word.paths.len() {
            let ink = word.paths[first].1;
            let mut end = first + 1;
            while end < word.paths.len() && word.paths[end].1 == ink {
                end += 1;
            }
            let paths = &word.paths[first..end];
            let mut bounds = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
            for (path, _) in paths {
                let b = path.bounds();
                bounds[0] = bounds[0].min(b.left() * size);
                bounds[1] = bounds[1].min(b.top() * size);
                bounds[2] = bounds[2].max(b.right() * size);
                bounds[3] = bounds[3].max(b.bottom() * size);
            }
            let bold = if word.synthetic { size * 0.025 } else { 0. };
            let pad = (stroke + bold).ceil() + 2.;
            let left = bounds[0].floor() - pad;
            let top = bounds[1].floor() - pad;
            let width = (bounds[2].ceil() - left + pad) as u32;
            let height = (bounds[3].ceil() - top + pad) as u32;
            if width > SIDE || height > SIDE {
                return Err(format!("mask {width}x{height}"));
            }
            let mut mask = Pixmap::new(width, height).ok_or("pixmap")?;
            let mut paint = Paint {
                blend_mode: BlendMode::Plus,
                ..Default::default()
            };
            let tr = Transform::from_row(size, 0., 0., size, -left, -top);
            for (path, _) in paths {
                let path = path.clone().transform(tr).ok_or("glyph")?;
                for (w, red, green) in [(stroke * 2. + bold, 0, 255), (bold, 255, 0)] {
                    if w <= 0. || green == 255 && stroke == 0. {
                        continue;
                    }
                    paint.set_color_rgba8(red, green, 0, 255);
                    mask.stroke_path(
                        &path,
                        &paint,
                        &Stroke {
                            width: w,
                            line_join: LineJoin::Round,
                            ..Default::default()
                        },
                        Transform::identity(),
                        None,
                    );
                }
                paint.set_color_rgba8(255, 0, 0, 255);
                mask.fill_path(
                    &path,
                    &paint,
                    FillRule::Winding,
                    Transform::identity(),
                    None,
                );
            }
            tiles.push(Tile {
                area: self.store_pixels(gpu, width, height, mask.data())?,
                origin: [left, top + (word.baseline * size).round()],
                color: ink,
            });
            first = end;
        }
        self.masks.insert(k, tiles.clone());
        Ok(tiles)
    }

    /// La largeur d'une ligne dépend des avances typographiques, jamais du nombre de pixels peints.
    fn layout(
        &mut self,
        gpu: &Upload<'_>,
        s: &State<'_>,
        width: f32,
    ) -> Result<Arc<Layout>, String> {
        let only = !s.r.times.is_empty() && s.on("wbw-show-current-word-only");
        let varying = only || s.on("wbw-reveal-specific-word-style");
        let reveal = if varying {
            s.r.runs
                .iter()
                .filter(|r| r.bold || r.italic)
                .map(|r| {
                    let (i, p) = s.highlight(r);
                    s.reveal(r, i, p) > 0.
                })
                .collect::<Vec<_>>()
        } else {
            vec![]
        };
        // Les calligraphies réduites restent nettes en rastérisant directement à leur taille finale.
        let small = s.r.runs.len() == 1
            && matches!(
                s.r.runs[0].font.as_deref(),
                Some("Elgharib-istieadha" | "Basmalah")
            )
            && s.num("scale", 100.) < 100.;
        let factor = if small {
            (s.num("scale", 100.) / 100.).max(0.01)
        } else {
            1.
        };
        let speech = s.on("speech");
        let dynamic = speech
            && s.r
                .changes
                .keys()
                .any(|k| INLINE_GEOMETRY.iter().any(|name| k.ends_with(name)));
        let id = key((
            s.r.geometry,
            if dynamic {
                Some(INLINE_GEOMETRY.map(|k| {
                    s.r.runs
                        .iter()
                        .map(|r| s.inline(r).get(k).clone())
                        .collect::<Vec<_>>()
                }))
            } else {
                None
            },
            factor.to_bits(),
            reveal,
            if varying { s.active + 1 } else { 0 },
            s.r.id == "arabic",
        ));
        if let Some(prev) = self.layouts.get(&id) {
            return Ok(prev.clone());
        }
        let rtl = s.on("text-direction") || s.r.id == "arabic" && !speech;
        let levels = speech.then(|| speech_levels(&s.r.runs, rtl));
        let base_level = if rtl { Level::rtl() } else { Level::ltr() };
        let mut gap_level = base_level;
        let font_size = s.num("font-size", 60.).clamp(1., 1200.);
        let mut leading = s.num("line-height", 1.2).max(0.01);
        let mut parts = Vec::new();
        let mut space = false;
        let mut trailing = None;
        let mut hyphen = false;
        let mut newline = false;
        let mut has_break = false;
        for (i, r) in s.r.runs.iter().enumerate() {
            let ornament = s.on("show-decorative-brackets") && (i == 0 || i + 1 == s.r.runs.len());
            if only && !ornament && !r.words.contains(&s.active) {
                if r.text.chars().all(char::is_whitespace) {
                    space = true;
                }
                continue;
            }
            let (index, progress) = s.highlight(r);
            let show = s.reveal(r, index, progress) > 0.;
            let inline = s.inline(r);
            let run_size = inline.num("font-size", font_size).clamp(1., 1200.);
            let ratio = run_size / font_size;
            let extra = inline.num("letter-spacing", 0.);
            let gap = inline.num("word-spacing", 0.);
            let weight = match inline.string("font-weight") {
                "bold" | "bolder" => 700,
                "lighter" => 100,
                _ => inline.num("font-weight", 400.) as u16,
            };
            let weight = if r.bold && show { 700 } else { weight };
            let italic = inline.on("enable-italic") || r.italic && show;
            let name = r
                .font
                .as_deref()
                .unwrap_or_else(|| inline.string("font-family"));
            // Une adresse ou un nombre peut changer de direction au milieu d'un mot.
            let mut cursor = 0;
            while cursor < r.text.len() {
                let mut end = r.text.len();
                let mut level = base_level;
                if let Some((offsets, levels)) = &levels {
                    let bytes = &levels[offsets[i]..offsets[i] + end];
                    level = bytes[cursor];
                    if let Some(change) = bytes[cursor..].iter().position(|v| *v != level) {
                        end = cursor + change;
                    }
                }
                let slice = &r.text[cursor..end];
                cursor = end;
                let text = match inline.string("text-transform") {
                    "uppercase" => slice.to_uppercase(),
                    "lowercase" => slice.to_lowercase(),
                    "capitalize" => slice
                        .split_inclusive(|c: char| {
                            c.is_whitespace()
                                || matches!(c, '-' | '–' | '—' | '«' | '“' | '"' | '(' | '[' | '/')
                        })
                        .map(|w| {
                            let mut chars = w.chars();
                            chars
                                .next()
                                .map(|c| c.to_uppercase().collect::<String>() + chars.as_str())
                                .unwrap_or_default()
                        })
                        .collect(),
                    _ => slice.to_owned(),
                };
                for part in text.split_inclusive(|c| {
                    matches!(c, ' ' | '\n' | '\t') || (!level.is_rtl() && c == '-')
                }) {
                    let t = part.trim_end_matches([' ', '\n', '\t', '\r']);
                    if !t.is_empty() {
                        let (id, shaped) =
                            self.shape(t, name, weight, italic, level.is_rtl(), extra / run_size)?;
                        leading = leading.max(s.num("line-height", 1.2) * ratio);
                        has_break |= newline;
                        // Les crochets sont deux spans inline séparés du flux par une espace HTML.
                        let bracket =
                            s.on("show-decorative-brackets") && (i == 1 || i + 1 == s.r.runs.len());
                        parts.push((
                            i,
                            id,
                            shaped,
                            space || bracket,
                            newline,
                            trailing.take(),
                            hyphen,
                            ratio,
                            gap + extra,
                            level,
                            if space { gap_level } else { level },
                        ));
                        hyphen = t.ends_with('-');
                        space = false;
                        newline = false;
                    }
                    if part.ends_with('\n') {
                        newline = true;
                    }
                    if part.ends_with([' ', '\t']) {
                        if !t.is_empty() {
                            trailing = parts.last().map(|p| p.2.space);
                        }
                        space = true;
                        gap_level = level;
                    }
                }
            }
            newline |= r.line_break;
        }
        let w = width * s.num("width", 100.) / 100.;
        // En V3, la boîte de fond est indépendante du paragraphe. Seul le padding du CSS
        // explicite réduit la largeur du texte dans le paragraphe de prévisualisation.
        let pad = if s.on("background-enable")
            && (!s.r.subtitle || s.string("custom-css").contains("padding"))
        {
            s.num("background-horizontal-padding", 0.)
        } else {
            0.
        };
        let bar = if s.on("line-background-enable") {
            s.num("line-background-height", 0.)
        } else {
            0.
        };
        let max_width = (w - 2. * pad - bar).max(1.);
        let height = s.num("max-height", 0.);
        let max_lines = if has_break {
            0
        } else {
            s.num("max-line", 0.) as usize
        };
        // La recherche dichotomique utilise les mêmes huit étapes que reactiveFontSize.ts.
        // Hors limite de lignes, la V3 masque le fond de ligne pendant la mesure.
        let measure_width = if max_lines == 0 && height > 0. {
            (w - 2. * pad).max(1.)
        } else {
            max_width
        };
        let wrap = |size: f32, limit: f32| {
            let mut lines = vec![Line::default()];
            for (
                index,
                (_, _, v, sp, nl, trailing, after_hyphen, ratio, spacing, level, gap_level),
            ) in parts.iter().enumerate()
            {
                let mut line = lines.last_mut().unwrap();
                let size = size * ratio;
                let width = v.advance * size;
                let gap = if *sp {
                    {
                        let r = &s.r.runs[parts[index].0];
                        // Les espaces des crochets prennent la police du verset et non celle des ornements.
                        let em = if s.on("show-decorative-brackets")
                            && r.font.as_deref() == Some("QPC2BSML")
                        {
                            parts.get(1).map_or(v.space, |item| item.2.space)
                        } else if r.verse && s.string("mushaf-style") == "Indopak" {
                            // Le signe d'arrêt déborde du dernier mot devant le suffixe en Hafs.
                            let prev = index.checked_sub(1).and_then(|i| parts.get(i));
                            prev.map_or(v.space, |item| {
                                let stop = s.r.runs[item.0]
                                    .text
                                    .trim_end()
                                    .ends_with(|c| matches!(c, '\u{06d6}'..='\u{06dc}'));
                                item.2.space
                                    + if stop {
                                        0.5 * (item.2.space + v.space)
                                    } else {
                                        0.
                                    }
                            })
                        } else {
                            trailing.unwrap_or(v.space)
                        };
                        em * size + spacing
                    }
                } else {
                    0.
                };
                if !line.words.is_empty()
                    && (*nl || (*sp || *after_hyphen) && line.width + gap + width > limit + 0.01)
                {
                    lines.push(Line::default());
                    line = lines.last_mut().unwrap();
                }
                if !line.words.is_empty() {
                    line.width += gap;
                }
                line.words.push(Word {
                    tiles: vec![],
                    level: *level,
                    gap_level: *gap_level,
                    index,
                    height: (v.height * size).round(),
                    x: line.width,
                    width,
                });
                line.width += width;
            }
            lines
        };
        let fits = |lines: &[Line], size: f32| {
            let count = lines.len();
            if max_lines > 0 && count > max_lines {
                return false;
            }
            if height <= 0. {
                return true;
            }
            // La boîte de ligne centrée peut laisser dépasser les descendantes du dernier
            // rang. Chromium arrondit la demi-interligne avant de mesurer scrollHeight.
            let line = leading * size;
            let glyph = lines
                .last()
                .unwrap()
                .words
                .iter()
                .map(|w| w.height)
                .fold(0., f32::max);
            let extra = ((line - glyph) * 0.5).floor() + glyph - line;
            ((height + line * count as f32) * 0.5 + extra.max(0.)).round() <= height
        };
        let mut size = font_size;
        let mut lines = wrap(size, measure_width);
        if !fits(&lines, size) {
            let mut lo = 1.;
            let mut hi = size;
            for _ in 0..8 {
                let m = (lo + hi) * 0.5;
                if fits(&wrap(m, measure_width), m) {
                    lo = m;
                } else {
                    hi = m;
                }
            }
            size = lo;
        }
        if size != font_size || measure_width != max_width {
            lines = wrap(size, max_width);
        }
        let line_h = leading * size;
        let text_h = line_h * lines.len() as f32;
        let box_h = if height > 0. { height } else { text_h };
        // Le fond rétabli après la mesure peut ajouter une ligne. Le débordement
        // reste alors sous le paragraphe, sans remonter le premier rang.
        let aligned_h = text_h.min(box_h);
        let y = match s.string("vertical-text-alignment") {
            "top" => -box_h * 0.5,
            "bottom" => box_h * 0.5 - aligned_h,
            _ => -aligned_h * 0.5,
        };
        let stroke = if s.on("outline-enable") {
            s.num("text-outline", 0.).clamp(0., 60.)
        } else {
            0.
        };
        let count = lines.len();
        for (i, line) in lines.iter_mut().enumerate() {
            let align = s.string("horizontal-text-alignment");
            // Justifier les espaces, sans écarter les spans contigus d'un même mot.
            let gaps = if align == "justify"
                && i + 1 < count
                && !parts[line.words.last().unwrap().index + 1].4
            {
                line.words
                    .iter()
                    .skip(1)
                    .filter(|word| parts[word.index].3)
                    .count()
            } else {
                0
            };
            let space = if gaps > 0 {
                (max_width - line.width).max(0.) / gaps as f32
            } else {
                0.
            };
            if gaps > 0 {
                line.width = line.width.max(max_width);
            }
            let x = match align {
                "left" => -max_width * 0.5,
                "right" => max_width * 0.5 - line.width,
                "justify" if rtl => max_width * 0.5 - line.width,
                "justify" => -max_width * 0.5,
                _ => -line.width * 0.5,
            };
            // Chromium aligne la ligne de base sur la grille logique avant la mise à l'échelle.
            let mid = y + line_h * (i as f32 + 0.5);
            line.y = if has_break && !rtl {
                mid.floor()
            } else {
                (mid + 0.5).floor()
            };
            let mut offset = 0.;
            for (j, word) in line.words.iter_mut().enumerate() {
                let (run, k, shaped, separated, _, _, _, ratio, ..) = &parts[word.index];
                let size = size * ratio;
                if j > 0 && *separated {
                    offset += space;
                }
                word.tiles = self.raster(
                    gpu,
                    *k,
                    shaped,
                    (size * factor).ceil().min(size),
                    stroke * factor,
                )?;
                if small {
                    for tile in &mut word.tiles {
                        tile.origin = tile.origin.map(|v| v / factor);
                    }
                }
                if let Some(source) = s.r.runs[*run].font.as_deref() {
                    if source.starts_with("QPC1_p") || source == "qaloon10" {
                        // La ligne de ces familles s'aligne sur la métrique inférieure de la fonte.
                        let dy =
                            (shaped.baseline * size).floor() - (shaped.baseline * size).round();
                        for tile in &mut word.tiles {
                            tile.origin[1] += dy;
                        }
                    } else if source.starts_with("QPC2_p") {
                        // La substitution de U+0020 élargit la boîte de ligne en mode QPC V2.
                        let dy = (size / 32.).round();
                        for tile in &mut word.tiles {
                            tile.origin[1] += dy;
                        }
                    } else if s.r.runs[*run].verse && s.string("mushaf-style") == "Indopak" {
                        if let Some(main) = parts.first() {
                            for tile in &mut word.tiles {
                                tile.origin[1] = (tile.origin[1]
                                    - (shaped.baseline * size).round())
                                    + (main.2.baseline * size).round();
                            }
                        }
                    }
                }
                word.index = *run;
                word.x += offset;
                if !speech {
                    word.x = x + if rtl {
                        line.width - word.x - word.width
                    } else {
                        word.x
                    };
                }
            }
            if speech {
                line.reorder(x);
            }
        }
        let result = Arc::new(Layout {
            mask_scale: factor,
            lines,
            size,
            width: w,
            height: box_h,
        });
        if self.layouts.len() >= 256 {
            self.layouts.clear();
        }
        self.layouts.insert(id, result.clone());
        Ok(result)
    }
}
pub struct Upload<'a> {
    pub queue: &'a wgpu::Queue,
    pub texture: &'a wgpu::Texture,
}

/// Primitive instanciée, en coordonnées locales avant rotation du conteneur.
struct PaintRow<'a, 'b> {
    s: &'a State<'b>,
    layout: Arc<Layout>,
    transform: Color,
    opacity: f32,
    filter: Color,
}
impl PaintRow<'_, '_> {
    /// Rectangle rempli ou bordé, éventuellement arrondi et adouci.
    fn rect(&self, out: &mut Vec<Instance>, area: Color, ink: Color, radius: f32, width: f32) {
        if ink[3] <= 0. || area[2] <= 0. || area[3] <= 0. {
            return;
        }
        let style = match self.s.string("border-style") {
            "dashed" => 1.,
            "dotted" => 2.,
            "double" => 3.,
            _ => 0.,
        };
        out.push([
            area,
            self.filter,
            self.transform,
            ink,
            [0., 0., radius, width],
            [style, 0., 0., 0.],
        ]);
    }
    /// Les fonds de ligne ont des extrémités elliptiques ou droites aux jonctions de mots.
    fn bar(&self, out: &mut Vec<Instance>, area: Color, ink: Color, ends: Point) {
        if area[3] <= 0. || area[2] <= 0. || ink[3] <= 0. {
            return;
        }
        out.push([
            area,
            self.filter,
            self.transform,
            ink,
            [0.; 4],
            [0., ends[0], ends[1], 1.],
        ]);
    }
    /// L'ombre externe exclut la boîte d'origine, y compris si son décalage est négatif.
    fn box_shadow(&self, out: &mut Vec<Instance>, mut area: Color, radius: f32, opacity: f32) {
        let s = self.s;
        if !s.on("shadow-enable") || area[2] <= 0. || area[3] <= 0. {
            return;
        }
        let x = s.num("box-shadow-x", 0.);
        let y = s.num("box-shadow", 0.);
        let sigma = s.num("box-shadow-blur", y.abs()) * 0.5;
        let ink = alpha(s.ink("box-shadow-color"), opacity);
        if ink[3] <= 0. || (x == 0. && y == 0. && sigma == 0.) {
            return;
        }
        area[0] += x;
        area[1] += y;
        out.push([
            area,
            self.filter,
            self.transform,
            ink,
            [0., sigma, radius, 0.],
            [0., x, y, 2.],
        ]);
    }
    /// Place les fonds permanents sous l'ensemble des calques de texte.
    fn background(&self, out: &mut Vec<Instance>) {
        let s = self.s;
        let Some(ranges) = &s.r.background else {
            return;
        };
        let a = fade(ranges, s.time, s.fade, false) * s.num("show-subtitles", 1.);
        let border = if s.on("border-enable") && s.string("border-style") != "none" {
            s.num("border-width", 0.)
        } else {
            0.
        };
        // Le fond est une boîte border-box distincte du texte. Le padding impose sa largeur minimale.
        let pad = if s.on("background-enable") {
            s.num("background-horizontal-padding", 0.)
        } else {
            0.
        };
        let width = self.layout.width.max(2. * (pad + border));
        let h = if s.on("css-auto-background") {
            self.layout.height
        } else {
            s.num("max-height", 0.)
        }
        .max(2. * border);
        let area = [-width * 0.5, -h * 0.5, width, h];
        let radius = if s.on("background-enable") {
            s.num("border-radius", 0.)
        } else {
            0.
        };
        self.box_shadow(out, area, radius, a);
        if s.on("background-enable") {
            let mut ink = s.ink("background-color");
            if s.string("background-color").starts_with('#') {
                ink[3] = unit(s.num("background-opacity", 1.) as f64);
            }
            self.rect(out, area, alpha(ink, a), radius, 0.);
        }
        if border > 0. {
            self.rect(out, area, alpha(s.ink("border-color"), a), radius, border);
        }
    }
    /// Dépose ombre, halos, contour et remplissage sans modifier le masque du mot.
    fn draw(&self, out: &mut Vec<Instance>) {
        let s = self.s;
        let l = &self.layout;
        let base = self.opacity;
        if s.r.runs.is_empty() {
            return;
        }
        let alone = !s.r.times.is_empty() && s.on("wbw-show-current-word-only");
        // Une traduction peut citer les mots dans un ordre différent de celui de la récitation.
        let revealed = if !alone && s.r.id != "arabic" && s.on("wbw-reveal-on-recitation") {
            s.r.runs
                .iter()
                .rposition(|r| r.words.iter().any(|&w| w <= s.active))
        } else {
            None
        };
        if s.r.background.is_none() {
            self.box_shadow(
                out,
                [-l.width * 0.5, -l.height * 0.5, l.width, l.height],
                0.,
                base,
            );
        }
        let mut glyphs = Vec::new();
        let mut foreground = Vec::new();
        for line in &l.lines {
            if s.on("line-background-enable") {
                let h = s.num("line-background-height", 0.);
                let x = line.words.iter().map(|w| w.x).fold(f32::MAX, f32::min);
                self.bar(
                    out,
                    [
                        x - h * 0.5,
                        line.y + s.num("line-background-position", 0.) - h * 0.5,
                        line.width + h,
                        h,
                    ],
                    alpha(s.ink("line-background-color"), base),
                    [h * s.num("line-background-roundness", 100.) / 200.; 2],
                );
            }
            for (j, word) in line.words.iter().enumerate() {
                let r = &s.r.runs[word.index];
                let (i, progress) = s.highlight(r);
                let reveal = s.reveal(r, i, progress);
                let opacity = if !r.verse && revealed.is_some_and(|last| word.index <= last) {
                    1.
                } else {
                    s.opacity(r, i, progress, base)
                };
                if opacity <= 0. {
                    continue;
                }
                let p = if (r.verse && s.r.id != "arabic") || alone {
                    0.
                } else {
                    progress
                };
                let inline = s.inline(r);
                let blur = inline.num("blur", 0.).max(0.);
                let filter = if r.part.is_empty() {
                    self.filter
                } else {
                    [
                        inline.num("brightness", 100.) / 100.,
                        inline.num("contrast", 100.) / 100.,
                        0.,
                        0.,
                    ]
                };
                let normal = if inline.on("text-neon-enable") {
                    mix([1.; 4], inline.ink("text-neon-color"), 0.2)
                } else {
                    inline.ink("text-color")
                };
                let mut fill = if r.verse {
                    inline.ink("verse-number-color")
                } else {
                    normal
                };
                if p > 0. && s.on("enable-wbw-highlight") {
                    fill = mix(fill, s.ink("wbw-color"), p);
                }
                if let Some(c) = &r.color {
                    if reveal > 0. {
                        fill = mix(normal, color(c), reveal);
                    }
                }
                let mut word_alpha = opacity
                    * if r.part.is_empty() {
                        1.
                    } else {
                        inline.num("opacity", 1.)
                    };
                let mut underline = r.underline && reveal > 0. || inline.on("underline");
                let mut background = if p > 0. && s.on("enable-wbw-background") {
                    alpha(s.ink("wbw-bg-color"), p)
                } else {
                    [0.; 4]
                };
                if i == s.active && !r.verse {
                    for pair in s.string("wbw-current-word-custom-css").split(';') {
                        if let Some((name, value)) = pair.split_once(':') {
                            let value = value.trim_end_matches("!important").trim();
                            match name.trim() {
                                "color" => fill = color(value),
                                "background" | "background-color" => background = color(value),
                                "opacity" => word_alpha = value.parse().unwrap_or(word_alpha),
                                "text-decoration" => underline = value.contains("underline"),
                                _ => {}
                            }
                        }
                    }
                }
                if background[3] > 0. {
                    self.rect(
                        out,
                        [word.x, line.y - word.height * 0.5, word.width, word.height],
                        alpha(background, word_alpha),
                        0.,
                        0.,
                    );
                }
                if progress > 0. && s.on("enable-wbw-line-background") && !r.verse {
                    let (h, y) = if s.on("line-background-enable") {
                        (
                            s.num("line-background-height", 0.),
                            s.num("line-background-position", 0.),
                        )
                    } else {
                        (
                            s.num("wbw-line-background-height", 0.),
                            s.num("wbw-line-background-position", 0.),
                        )
                    };
                    let pad = s.num("wbw-line-background-padding", 0.);
                    let persist = s.on("wbw-persist-color") && !alone;
                    let adjacent = |j: usize| {
                        line.words.get(j).map_or(0., |w| {
                            let run = &s.r.runs[w.index];
                            let (other, progress) = s.highlight(run);
                            if run.verse || !persist && (s.r.id == "arabic" || i != other) {
                                0.
                            } else {
                                progress
                            }
                        })
                    };
                    let previous = j > 0 && adjacent(j - 1) > 0.;
                    let next = if persist {
                        adjacent(j + 1) >= 1.
                    } else {
                        adjacent(j + 1) > 0.
                    };
                    let (left, right) =
                        if !s.on("speech") && (s.r.id == "arabic" || s.on("text-direction")) {
                            (next, previous)
                        } else {
                            (previous, next)
                        };
                    let inset =
                        [left, right].map(|joined| if joined { l.size * 0.15 } else { pad });
                    self.bar(
                        out,
                        [
                            word.x - inset[0],
                            line.y + y - h * 0.5,
                            word.width + inset[0] + inset[1],
                            h,
                        ],
                        alpha(s.ink("wbw-line-background-color"), word_alpha * progress),
                        [left, right].map(|joined| if joined { 0. } else { h * 0.5 }),
                    );
                }
                if underline || p > 0. && s.on("enable-wbw-underline") {
                    let (ink, h, y) = if underline {
                        (fill, l.size * 0.08, 0.30)
                    } else {
                        (
                            alpha(s.ink("wbw-color"), p),
                            s.num("wbw-underline-thickness", 1.).max(1.),
                            0.46,
                        )
                    };
                    // Un seul segment inline reste souligné dans les espaces entre deux mots.
                    let mut left = word.x;
                    let mut right = left + word.width;
                    if underline {
                        if let Some(next) = line.words.get(j + 1).filter(|v| v.index == word.index)
                        {
                            if next.x > word.x {
                                right = next.x;
                            } else {
                                left = next.x + next.width;
                            }
                        }
                    }
                    self.rect(
                        out,
                        [left, line.y + l.size * y, right - left, h],
                        alpha(ink, word_alpha),
                        0.,
                        0.,
                    );
                }
                for tile in &word.tiles {
                    let area = [
                        word.x + tile.origin[0],
                        line.y + tile.origin[1],
                        tile.area[2] / l.mask_scale,
                        tile.area[3] / l.mask_scale,
                    ];
                    let paint = |to: &mut Vec<Instance>,
                                 ink: Color,
                                 offset: Point,
                                 sigma: f32,
                                 channel: f32| {
                        if ink[3] > 0. {
                            let mut rect = area;
                            rect[0] += offset[0];
                            rect[1] += offset[1];
                            to.push([
                                rect,
                                tile.area,
                                self.transform,
                                alpha(ink, word_alpha),
                                [channel, sigma, l.mask_scale, 0.],
                                filter,
                            ]);
                        }
                    };
                    if s.on("shadow-enable") {
                        let y = s.num("text-shadow", 0.);
                        paint(
                            &mut glyphs,
                            s.ink("text-shadow-color"),
                            [s.num("text-shadow-x", y), y],
                            s.num("text-shadow-blur", 8.) * 0.5 + blur,
                            1.,
                        );
                    }
                    if inline.on("text-neon-enable") {
                        for f in [1.5, 0.75, 0.375, 0.125] {
                            paint(
                                &mut glyphs,
                                inline.ink("text-neon-color"),
                                [0.; 2],
                                inline.num("text-intensity", 0.) * f + blur,
                                1.,
                            );
                        }
                    }
                    let mut halo = |ink: Color, radius: f32| {
                        for f in [1., 0.5, 0.25] {
                            paint(&mut glyphs, ink, [0.; 2], radius * f + blur, 1.);
                        }
                    };
                    if inline.on("text-glow-enable") {
                        halo(
                            inline.ink("text-glow-color"),
                            inline.num("text-glow-blur", 0.),
                        );
                    }
                    if let Some(glow) = &r.glow {
                        if reveal > 0. {
                            halo(color(glow), inline.num("text-glow-blur", 10.));
                        }
                    }
                    if p > 0. && s.on("enable-wbw-glow") {
                        halo(
                            alpha(s.ink("wbw-glow-color"), p),
                            s.num("wbw-glow-blur", 0.),
                        );
                    }
                    if s.on("outline-enable") {
                        paint(
                            &mut foreground,
                            s.ink("text-outline-color"),
                            [0.; 2],
                            blur,
                            2.,
                        );
                    }
                    paint(
                        &mut foreground,
                        tile.color.unwrap_or(fill),
                        [0.; 2],
                        blur,
                        1.,
                    );
                }
            }
        }
        out.append(&mut glyphs);
        out.append(&mut foreground);
    }
    /// Rectangle englobant une fois les transformations appliquées.
    fn bounds(&self) -> Color {
        let [x, y, a, b] = self.transform;
        let w = (self.layout.width * a.abs() + self.layout.height * b.abs()) * 0.5;
        let h = (self.layout.height * a.abs() + self.layout.width * b.abs()) * 0.5;
        [x - w, y - h, x + w, y + h]
    }
}

impl Cache {
    /// Résout le temps et la disposition une seule fois pour les deux types de sorties vidéo.
    pub fn frame(
        &mut self,
        atlas: &Atlas,
        time_ms: f64,
        card: f32,
        fade_level: f32,
        transparent: bool,
        gpu: Upload<'_>,
    ) -> Result<(Uniforms, Point, Vec<Instance>), String> {
        let Some(c) = atlas.at(time_ms) else {
            return Ok(([[0.; 4]; 7], [1920., 1080.], Vec::new()));
        };
        let t = time_ms;
        let index = c
            .rate
            .frame(super::time::from_ms(t))
            .saturating_sub(c.rate.first_at_or_after(super::time::from_ms(c.start)))
            as usize;
        let Some(g) = c.rows.iter().find(|r| r.id == "global") else {
            return Err("global".into());
        };
        let global = State::new(g, index, t, 0.);
        let fade_ms = global.num("fade-duration", 0.) as f64;
        let mut promotion = Row::default();
        if card > 0. {
            promotion.id = "qc-promotion".into();
            promotion
                .styles
                .insert("bitmap".into(), Value::from("qc-promotion"));
            promotion.styles.insert("opacity".into(), Value::from(card));
        }
        let states: Vec<_> = c
            .rows
            .iter()
            .filter(|r| r.id != "global" && card < 1.)
            .chain((card > 0.).then_some(&promotion))
            .map(|r| State::new(r, index, t, fade_ms))
            .collect();
        'attempt: for attempt in 0..2 {
            let mut images = HashMap::new();
            let mut items = Vec::new();
            for s in &states {
                if s.num("show-subtitles", 1.) <= 0. {
                    continue;
                }
                // Comme CustomTextTrack.getCurrentClips, retirer le clip hors de ses plages
                // avant de calculer le fondu, même pour une entrée plus longue que le clip.
                if s.r.id.starts_with("custom:")
                    && !s.r.ranges.is_empty()
                    && !s.r.ranges.iter().any(|&[a, b]| t >= a && t <= b)
                {
                    continue;
                }
                let result = if s.r.id == "video-frame" || !s.string("bitmap").is_empty() {
                    self.decoration(&gpu, s, c.size).map(|instance| {
                        if let Some(q) = instance {
                            images.insert(s.r.id.as_str(), q);
                        }
                        None
                    })
                } else {
                    self.layout(&gpu, s, c.size[0]).map(Some)
                };
                let layout = match result {
                    Ok(Some(l)) => l,
                    Ok(None) => continue,
                    Err(e) if e == "atlas" && attempt == 0 => {
                        self.masks.clear();
                        self.layouts.clear();
                        self.x = 0;
                        self.y = 0;
                        self.shelf = 0;
                        self.images.clear();
                        continue 'attempt;
                    }
                    Err(e) => return Err(e),
                };
                let a = s.num("rotation", 0.).to_radians();
                let k = s.num("scale", 100.) / 100.;
                let transform = [
                    c.size[0] * 0.5 + s.num("horizontal-position", 0.),
                    c.size[1] * 0.5 + s.num("vertical-position", 0.),
                    a.cos() * k,
                    a.sin() * k,
                ];
                let opacity = s.num("opacity", 1.)
                    * s.num("show-subtitles", 1.)
                    * fade(
                        &s.r.ranges,
                        t,
                        fade_ms,
                        s.r.subtitle || s.r.id == "verse-number",
                    );
                items.push(PaintRow {
                    s,
                    layout,
                    transform,
                    opacity,
                    filter: [
                        s.num("brightness", 100.) / 100.,
                        s.num("contrast", 100.) / 100.,
                        0.,
                        0.,
                    ],
                });
            }

            // Le libellé et sa calligraphie sont centrés en colonne. Les sauts explicites
            // sont inclus dans la position V3, ceux dus à la largeur sont connus ici.
            for j in 1..items.len() {
                let latin = &items[j];
                if items[j - 1].s.r.id.strip_suffix(":arabic") == Some(latin.s.r.id.as_str()) {
                    let explicit = latin
                        .s
                        .r
                        .runs
                        .first()
                        .map_or(1, |r| r.text.split('\n').count());
                    let extra = latin.layout.lines.len().saturating_sub(explicit);
                    let shift =
                        extra as f32 * latin.layout.size * latin.s.num("line-height", 1.5) * 0.5;
                    items[j - 1].transform[1] -= shift;
                }
            }
            if global.on("anti-collision") {
                let space = global.num("spacing", 0.);
                for _ in 0..4 {
                    let mut moved = false;
                    for i in 0..items.len() {
                        for j in (i + 1)..items.len() {
                            if !items[i].s.r.subtitle
                                || !items[j].s.r.subtitle
                                || items[i].s.r.runs.is_empty()
                                || items[j].s.r.runs.is_empty()
                            {
                                continue;
                            }
                            let a = items[i].bounds();
                            let b = items[j].bounds();
                            if a[2] + space <= b[0]
                                || b[2] + space <= a[0]
                                || a[3] + space <= b[1]
                                || b[3] + space <= a[1]
                            {
                                continue;
                            }
                            let (idx, offset) = if a[1] > b[1] {
                                (i, b[3] - a[1])
                            } else {
                                (j, a[3] - b[1])
                            };
                            items[idx].transform[1] += (offset + space).max(0.);
                            moved = true;
                        }
                    }
                    if !moved {
                        break;
                    }
                }
            }
            let mut out = Vec::new();
            for s in &states {
                if s.on("under")
                    || matches!(s.r.id.as_str(), "ayah" | "overlay-svg")
                    || (s.r.id == "video-frame" && s.on("video-frame-content-above"))
                {
                    if let Some(q) = images.remove(s.r.id.as_str()) {
                        out.push(q)
                    }
                }
            }
            for item in &items {
                item.background(&mut out);
            }
            let mut iter = items.iter().peekable();
            for s in &states {
                if let Some(q) = images.remove(s.r.id.as_str()) {
                    out.push(q)
                } else if iter.peek().is_some_and(|item| std::ptr::eq(item.s, s)) {
                    iter.next().unwrap().draw(&mut out);
                }
            }
            if fade_level < 1. {
                if transparent {
                    for q in &mut out {
                        q[3][3] *= fade_level;
                    }
                } else {
                    let at = out.len().saturating_sub((card > 0.) as usize);
                    out.insert(
                        at,
                        [
                            [0., 0., c.size[0], c.size[1]],
                            [1., 1., 0., 0.],
                            [0., 0., 1., 0.],
                            [0., 0., 0., 1. - fade_level],
                            [0.; 4],
                            [1., 1., 0., 0.],
                        ],
                    );
                }
            }
            return Ok((global.overlay(), c.size, out));
        }
        Err("atlas".into())
    }
}

impl State<'_> {
    /// Prépare les paramètres du cadrage et les cinq points de courbe de helpers/overlayCss.ts.
    fn overlay(&self) -> Uniforms {
        let visibility = self.num("overlay-enable", 0.).clamp(0., 1.);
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
        let blur = if visibility > 0. {
            self.num("overlay-blur", 0.).clamp(0., 30.)
        } else {
            0.
        };
        let angle = self
            .num("media-rotation", 0.)
            .clamp(-180., 180.)
            .to_radians();
        let (sin, cos) = angle.sin_cos();
        [
            color,
            [mode as f32, blur, named, other],
            [coverage, softness, inverted as u8 as f32, 0.],
            [
                self.num("background-overlay-fade-position-x", 0.5)
                    .clamp(0., 1.),
                self.num("background-overlay-fade-position-y", 0.5)
                    .clamp(0., 1.),
                self.num("background-overlay-fade-width", 1.).clamp(0.1, 2.),
                self.num("background-overlay-fade-height", 1.)
                    .clamp(0.1, 2.),
            ],
            [
                self.num("media-scale", 100.).clamp(100., 300.) / 100.,
                self.on("media-fill") as u8 as f32,
                self.num("media-position-x", 0.).clamp(-100., 100.) / 200. + 0.5,
                self.num("media-position-y", 0.).clamp(-100., 100.) / 200. + 0.5,
            ],
            [cos, sin, (angle != 0.) as u8 as f32, 0.],
            curve,
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
            let params = State::new(&row, 0, 0., 0.).overlay();
            assert_eq!(params[0], [1., 0., 0., 0.5], "{mode}");
            assert_eq!(params[1], [code, 5., 1., 0.25], "{mode}");
            assert_eq!(params[2][0], 0.625, "{mode}");

            row.styles.insert("overlay-enable".into(), json!(0));
            let off = State::new(&row, 0, 0., 0.).overlay();
            assert_eq!(off[0][3], 0.);
            assert_eq!(off[1][1], 0.);
        }
    }

    /// Les mots arabes et les glyphes QPC changent d’ordre au milieu d’une phrase latine.
    #[test]
    fn speech_bidi_levels_and_order() {
        let runs = ["Hello ", "ﺍ ", "\u{e00f}", " world"].map(|v| Run {
            text: v.into(),
            ..Run::default()
        });
        let (offsets, levels) = speech_levels(&runs, false);
        assert_eq!(
            BidiInfo::reorder_visual(&offsets.iter().map(|&i| levels[i]).collect::<Vec<_>>()),
            vec![0, 2, 1, 3]
        );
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
