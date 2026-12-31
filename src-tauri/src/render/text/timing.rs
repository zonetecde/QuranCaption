//! Horloge locale des animations. Le temps du montage reste la référence pour les clés manuelles.
use super::super::media::Interpolation as Curve;
use super::{unit, Deserialize, HoverClock, Row, State};
use std::{collections::HashMap, sync::Arc, time::Instant};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Sync {
    Fixed,
    Clip,
    Ayah,
    Word,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Unit {
    Block,
    Line,
    Word,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(untagged)]
pub(super) enum Easing {
    Named(Curve),
    Bezier([f32; 4]),
}

impl Easing {
    /// Inverse l'abscisse de la Bézier monotone avant de lire l'ordonnée.
    pub(super) fn apply(self, t: f32) -> f32 {
        if t <= 0. || t >= 1. {
            return t;
        }
        match self {
            Self::Named(curve) => curve.apply(t),
            Self::Bezier([x1, y1, x2, y2]) => {
                let cubic =
                    |x: f32, a: f32, b: f32| x * (3. * (1. - x) * ((1. - x) * a + x * b) + x * x);
                let (mut lo, mut hi) = (0., 1.);
                for _ in 0..15 {
                    let x = (lo + hi) * 0.5;
                    if cubic(x, x1, x2) < t {
                        lo = x
                    } else {
                        hi = x
                    }
                }
                cubic((lo + hi) * 0.5, y1, y2).clamp(0., 1.)
            }
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum MaddEnd {
    #[default]
    Keep,
    Shrink,
    Next,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Animation {
    #[serde(default)]
    parameters: super::super::media::Parameters,
    #[serde(default)]
    additional: Vec<Animation>,
    #[serde(default)]
    appearance: super::WordAppearance,
    design: Option<Box<super::design::Design>>,
    variant: usize,
    enabled: Option<bool>,
    sync: Option<Sync>,
    duration: Option<f64>,
    delay: Option<f64>,
    fade_in: Option<f64>,
    fade_out: Option<f64>,
    move_duration: Option<f64>,
    madd_min: Option<f64>,
    madd_max: Option<f32>,
    pub(super) madd_fixed: Option<bool>,
    madd_visible: Option<bool>,
    madd_reveal: Option<f64>,
    #[serde(default)]
    madd_end: MaddEnd,
    madd_return: Option<f64>,
    repeat: Option<u32>,
    ping_pong: Option<bool>,
    reverse: Option<bool>,
    intensity: Option<f32>,
    origin: Option<[f32; 2]>,
    stagger: Option<f32>,
    unit: Option<Unit>,
    easing: Option<Easing>,
    whole_ayah: Option<bool>,
}

#[derive(Clone, Copy)]
pub(super) struct Sample {
    pub variant: usize,
    pub progress: f32,
    pub intensity: f32,
    pub origin: [f32; 2],
    pub stagger: f32,
    pub unit: &'static str,
    pub reverse: bool,
    pub timed: bool,
    pub move_duration: f64,
    fade_in: Option<f64>,
    fade_out: Option<f64>,
    raw: f32,
    easing: Easing,
}
impl Sample {
    /// L’encre suit une seule horloge, sauf si la récitation pilote chaque mot.
    pub(super) fn continuous_ink(&self) -> bool {
        self.variant == 31 && self.unit == "word" && !self.timed
    }

    /// Découpe la progression globale selon les limites du mot dans l’ordre de lecture.
    pub(super) fn ink_progress(self, [start, end]: [f32; 2]) -> f32 {
        let width = end - start;
        let start = if self.reverse { 1. - end } else { start };
        ((self.progress - start) / width.max(f32::EPSILON)).clamp(0., 1.)
    }

    /// Décale le reflet dans l'ordre de lecture, indépendamment du sens de balayage.
    pub fn shimmer(self, index: usize, count: usize) -> f32 {
        if count <= 1 || self.stagger == 0. {
            return self.progress;
        }
        let phase = self.staggered(index as f32 / (count - 1) as f32);
        if self.reverse {
            1. - phase
        } else {
            phase
        }
    }

    /// Décale les groupes déjà composés sans recalculer la typographie.
    pub fn at(self, index: usize, count: usize) -> f32 {
        if count <= 1 || self.stagger == 0. {
            return self.progress;
        }
        let order = index as f32 / (count - 1) as f32;
        self.staggered(if self.reverse { 1. - order } else { order })
    }

    /// Réserve la même durée à chaque groupe et applique la courbe après le décalage.
    fn staggered(self, offset: f32) -> f32 {
        self.easing
            .apply(((self.raw - self.stagger * offset) / (1. - self.stagger)).clamp(0., 1.))
    }
}

#[derive(Default)]
pub(super) struct Motion {
    slots: Vec<Option<Arc<Animation>>>,
    madd_starts: Vec<f64>,
    hover: Option<HoverClock>,
}

impl Row {
    /// Décode chaque définition une fois à la réception de la scène.
    pub(super) fn prepare_motion(
        &mut self,
        hover: &mut Option<HoverClock>,
        definitions: &mut HashMap<String, Arc<Animation>>,
    ) -> Result<(), String> {
        for (key, value) in self
            .styles
            .iter_mut()
            .filter(|(k, _)| k.starts_with("animation-"))
        {
            let Ok(i) = key[10..].parse::<usize>() else {
                continue;
            };
            if i >= 12 {
                continue;
            }
            let serde_json::Value::String(json) = value.take() else {
                continue;
            };
            if json.is_empty() {
                continue;
            }
            let anim = if let Some(shared) = definitions.get(&json) {
                shared.clone()
            } else {
                let definition: Animation =
                    serde_json::from_str(&json).map_err(|e| format!("{key}: {e}"))?;
                let shared = Arc::new(definition);
                definitions.insert(json, shared.clone());
                shared
            };
            if i == 11 {
                let stretch = anim
                    .items()
                    .find(|a| a.variant == 20 && a.enabled != Some(false));
                let mut previous = None;
                for run in &mut self.runs {
                    run.madds.retain(|&(_, start, end)| {
                        stretch.is_some_and(|a| end - start >= a.madd_min.unwrap_or(500.).max(1.))
                    });
                    // Le médaillon arabe suit immédiatement son mot, même sans minutage mot à mot.
                    if run.verse && (self.id == "arabic" || self.id.starts_with("arabic-echo-")) {
                        run.verse_reveal = previous
                            .zip(stretch)
                            .map(|(end, a)| a.madd_window(end, &self.ranges));
                    }
                    previous = run.madds.iter().map(|m| m.2).reduce(f64::max);
                }
                if stretch.is_some_and(|a| a.madd_end == MaddEnd::Next) {
                    // Les jonctions suivent l’ordre des lettres, pas forcément l’ordre temporel.
                    let starts = &mut self.motion.madd_starts;
                    starts.extend(self.runs.iter().flat_map(|r| r.madds.iter().map(|m| m.1)));
                    starts.sort_unstable_by(f64::total_cmp);
                }
            }
            if !anim
                .items()
                .any(|a| a.active(!self.times.is_empty()) || (i == 11 && a.variant == 20))
            {
                continue;
            }
            if self.motion.slots.len() <= i {
                self.motion.slots.resize_with(i + 1, || None)
            }
            self.motion.slots[i] = Some(anim);
        }
        if self.subtitle {
            self.camera = super::camera::Camera::prepare(self);
            // Le mot isolé ne prend la main sur les liens qu'en dehors de la 3D.
            if self.camera.is_some()
                || !self.motion.slot(11).is_some_and(|slot| {
                    slot.items()
                        .any(|a| a.variant == 13 && a.active(!self.times.is_empty()))
                })
            {
                self.group_highlights();
            }
            if self.camera.is_some() {
                for slot in self.motion.slots.iter_mut().take(3) {
                    *slot = None;
                }
            }
        }
        if self.styles.contains_key("preview-motion")
            && (!self.motion.slots.is_empty() || self.camera.is_some())
        {
            self.motion.hover = Some(hover.get_or_insert_with(Default::default).clone());
        }
        Ok(())
    }
    /// Partage avec le survol la réduction des durées lorsque les deux bords se chevauchent.
    fn motion_interval(
        &self,
        i: usize,
        anim: &Animation,
        clip: [f64; 2],
    ) -> Option<([f64; 2], f64, f64, f64)> {
        let range = |a: &Animation| {
            if a.ayah() {
                self.ayah.unwrap_or(clip)
            } else {
                clip
            }
        };
        let [a, b] = range(anim);
        let length = b - a;
        if length <= 0. {
            return None;
        }
        let edge = i < 2;
        let (delay, duration) = anim.interval(edge, length);
        let other = if edge && !matches!(anim.sync, Some(Sync::Word)) {
            self.motion
                .slot(1 - i)
                .filter(|o| !matches!(o.sync, Some(Sync::Word)) && range(o) == [a, b])
                .map_or(0., |o| {
                    let (d, t) = o.interval(true, length);
                    d + t
                })
        } else {
            0.
        };
        let scale = if edge {
            (length / (delay + duration + other)).min(1.)
        } else {
            1.
        };
        Some(([a, b], delay, duration, scale))
    }
    /// Isole l'aperçu du pointeur des autres calques, de l'audio et de la tête de lecture.
    pub(super) fn preview_time(&self, t: f64) -> f64 {
        let Some(start) = &self.motion.hover else {
            return t;
        };
        let Some([a, b]) = self.motion.range(self, t) else {
            return t;
        };
        let elapsed = start
            .get()
            .map(Instant::elapsed)
            .unwrap_or_default()
            .as_secs_f64()
            * 1000.;
        let edge = self.styles["preview-motion"].as_u64();
        if edge == Some(1) {
            if let Some(([_, end], delay, duration, scale)) = self
                .motion
                .slot(1)
                .and_then(|exit| self.motion_interval(1, exit, [a, b]))
            {
                let window = duration * scale;
                if window > 0. {
                    // La dernière image reste affichée une seconde avant la reprise.
                    let phase = elapsed % (window + 1000.);
                    return end - delay * scale - (window - phase).max(0.);
                }
            }
            return t;
        }
        let window = if edge == Some(0) {
            (b - a).min(1600.)
        } else {
            b - a
        };
        a + (elapsed / window.clamp(900., 4000.)).fract() * window
    }
}
impl Motion {
    /// Sélectionne la plage visible du texte ou du décor permanent.
    fn range(&self, row: &Row, t: f64) -> Option<[f64; 2]> {
        row.ranges
            .iter()
            .copied()
            .find(|&[a, b]| a <= t && t <= b)
            .or(row.span)
    }
    /// Un fondu de style par segment ne doit pas masquer une entrée à l'échelle du verset.
    pub(super) fn spans_ayah(&self, i: usize) -> bool {
        self.slot(i).is_some_and(Animation::ayah)
    }
    /// Renvoie la définition active de la famille demandée.
    fn slot(&self, i: usize) -> Option<&Animation> {
        self.slots.get(i)?.as_deref()
    }
}
impl Animation {
    /// Durée commune de révélation des dernières lettres et du numéro.
    fn madd_fade(&self) -> f64 {
        self.madd_reveal.unwrap_or(300.).clamp(20., 600.)
    }

    /// Avance le tracé en fin de sous-titre pour laisser le mot et le médaillon lisibles.
    fn madd_window(&self, end: f64, ranges: &[[f64; 2]]) -> [f64; 2] {
        let fade = self.madd_fade();
        let Some(&[start, stop]) = ranges.iter().find(|&&[a, b]| a < end && end <= b) else {
            return [end, fade];
        };
        let margin = 80_f64.min((stop - start) / 2.);
        [end.min(stop - margin - fade), fade]
    }

    /// Parcourt les variantes dans leur ordre d’application.
    fn items(&self) -> impl Iterator<Item = &Animation> {
        std::iter::once(self).chain(&self.additional)
    }

    /// Une variante masquée ou sans repères ne doit pas désactiver les autres.
    fn active(&self, has_words: bool) -> bool {
        self.enabled != Some(false) && (!matches!(self.sync, Some(Sync::Word)) || has_words)
    }

    /// Durée et délai demandés avant réduction sur les clips courts.
    fn interval(&self, edge: bool, length: f64) -> (f64, f64) {
        if matches!(self.sync, Some(Sync::Word)) {
            return (0., length);
        }
        let delay = self.delay.unwrap_or(0.).max(0.);
        let fixed = matches!(self.sync, Some(Sync::Fixed))
            || self.sync.is_none() && edge
            || !edge && self.repeat == Some(0);
        let duration = if fixed {
            self.duration.unwrap_or(if edge { 1000. } else { 500. })
        } else {
            length - delay
        };
        // Un fondu instantané neutralise le fondu du style sans raccourcir l'autre bord.
        if edge && fixed && self.variant == 0 && duration == 0. {
            return (0., 0.);
        }
        (delay, duration.max(0.001))
    }
    /// Le choix « verset entier » conserve la durée fixe aux seules extrémités.
    fn ayah(&self) -> bool {
        matches!(self.sync, Some(Sync::Ayah))
            || self.whole_ayah == Some(true) && !matches!(self.sync, Some(Sync::Word))
    }
}

impl State<'_> {
    /// Chaque variante conserve sa propre apparence dans une composition.
    pub(super) fn word_look(&self, a: Sample) -> &super::WordAppearance {
        &self
            .r
            .motion
            .slot(11)
            .unwrap()
            .items()
            .find(|item| item.variant == a.variant)
            .unwrap()
            .appearance
    }
    /// Une unité traduite alignée plusieurs fois conserve la plus forte activation.
    pub(super) fn level(&self, run: &super::Run, a: Sample) -> f32 {
        if run.verse && !self.word_look(a).apply_to_verse_number {
            return 0.;
        }
        run.words
            .iter()
            .map(|&i| self.word_level(i, a))
            .fold(0., f32::max)
    }
    /// Dose l’effet mot à mot sans décaler les repères ni le fondu du sous-titre.
    pub(super) fn word_level(&self, i: usize, anim: Sample) -> f32 {
        let times = &self.r.times;
        let Some(&[mut start, mut end]) = times.get(i) else {
            return 0.;
        };
        let t = self.time;
        if end <= start || t < start {
            return 0.;
        }
        let look = self.word_look(anim);
        let mut enter = anim.fade_in.unwrap_or(250.);
        let exit = anim.fade_out.unwrap_or(match anim.variant {
            1 | 6 | 11 => 0.,
            7 => 650.,
            _ => 250.,
        });
        match anim.variant {
            // Les mots déjà révélés restent visibles jusqu'au fondu final du sous-titre.
            _ if matches!(anim.variant, 1 | 6) || look.keep.unwrap_or(anim.variant == 11) => {
                enter = enter.min(end - start);
                if let Some(range) = self.r.motion.range(self.r, t) {
                    end = range[1];
                }
            }
            3 => {
                // Une seule apparition par suite de mots contigus, même sur plusieurs lignes.
                for &[a, b] in times[..i].iter().rev() {
                    if b < start {
                        break;
                    }
                    start = a;
                }
                for &[a, b] in &times[i + 1..] {
                    if a > end {
                        break;
                    }
                    end = b;
                }
            }
            _ if anim.variant == 7 || look.tail => {
                enter = enter.min(end - start);
                end += exit;
            }
            _ => {}
        }
        if t >= end {
            return 0.;
        }
        // Réduit proportionnellement les deux fondus sur les mots brefs.
        let scale = ((end - start) / (enter + exit)).min(1.);
        let up = if enter > 0. {
            unit((t - start) / (enter * scale))
        } else {
            1.
        };
        let down = if exit > 0. {
            unit((end - t) / (exit * scale))
        } else {
            1.
        };
        up.min(down)
    }

    /// Échantillon déterministe, y compris après un saut arrière ou une coupe.
    pub(super) fn animation(&self, i: usize) -> Option<Sample> {
        self.animations(i).next()
    }

    /// Conserve les deux bords puis compose toutes les boucles dans le même repère.
    pub(super) fn text_slots(&self) -> Vec<Option<Sample>> {
        let mut slots = vec![self.animation(0), self.animation(1)];
        slots.extend(self.animations(2).map(Some));
        slots
    }

    /// Évalue chaque variante avec ses propres paramètres sur la même horloge.
    pub(super) fn animations(&self, i: usize) -> impl Iterator<Item = Sample> + '_ {
        self.r
            .motion
            .slot(i)
            .into_iter()
            .flat_map(Animation::items)
            .filter(move |a| super::design::preset(i, a.variant).is_none())
            .filter(move |a| {
                i != 11
                    || self.r.camera.is_none()
                    || (a.variant != 13 && (a.variant != 6 || self.madd().is_some()))
            })
            .filter(move |a| a.active(!self.r.times.is_empty()))
            .filter_map(move |a| self.sample(i, a))
    }

    /// Réglages du madd actif, même sans minutage mot à mot.
    pub(super) fn madd(&self) -> Option<&Animation> {
        self.r
            .motion
            .slot(11)?
            .items()
            .find(|a| a.variant == 20 && a.enabled != Some(false))
    }

    /// Longueur, progression du tracé des lettres suivantes et espace à réserver.
    pub(super) fn stretch(&self, start: f64, end: f64, room: f32) -> (f32, f32, f32) {
        let Some(a) = self.madd() else {
            return (0., 1., 0.);
        };
        let duration = end - start;
        let progress = unit((self.time - start) / duration);
        let curve = a
            .easing
            .unwrap_or(Easing::Named(Curve::Linear))
            .apply(progress);
        let length = (duration as f32
            * 0.001
            * a.parameters
                .value("intensity", self.time, a.intensity.unwrap_or(1.))
                .clamp(0., 5.))
        .min(
            a.parameters
                .value("maddMax", self.time, a.madd_max.unwrap_or(3.))
                .clamp(0., 10.),
        )
        .min(room);
        let [reveal_at, fade] = a.madd_window(end, &self.r.ranges);
        let reveal = if a.madd_visible == Some(true) {
            1.
        } else {
            unit((self.time - reveal_at) / fade)
        };
        let release_at = match a.madd_end {
            MaddEnd::Keep => f64::INFINITY,
            MaddEnd::Shrink => end + fade,
            MaddEnd::Next => {
                let starts = &self.r.motion.madd_starts;
                let next = starts.partition_point(|&t| t < end);
                starts.get(next).copied().unwrap_or(f64::INFINITY)
            }
        };
        let release =
            unit((self.time - release_at) / a.madd_return.unwrap_or(420.).clamp(20., 3000.));
        let width = length * curve * (1. - release * release * (3. - 2. * release));
        // Réserver la largeur finale dès le début pour ne pas comprimer les traits déjà tracés.
        let reserved = if a.madd_fixed != Some(false) || a.madd_end == MaddEnd::Keep {
            length
        } else {
            width
        };
        (width, reveal, reserved)
    }

    /// Les variantes à apparence indépendante partagent l'horloge des effets historiques.
    pub(super) fn designs(&self, i: usize) -> impl Iterator<Item = super::design::Effect<'_>> + '_ {
        self.r
            .motion
            .slot(i)
            .into_iter()
            .flat_map(Animation::items)
            .filter(move |a| {
                a.active(!self.r.times.is_empty()) && super::design::preset(i, a.variant).is_some()
            })
            .filter_map(move |a| {
                super::design::Effect::new(i, self.sample(i, a)?, a.design.as_deref())
                    .map(|effect| effect.sampled(&a.parameters, self.time))
            })
    }

    /// Calcule la progression locale d’une variante active.
    fn sample(&self, i: usize, anim: &Animation) -> Option<Sample> {
        // La caméra montre le voisin avant ou après sa plage. Garder ses propres
        // effets sans décaler l'horloge de lecture ni celle de la caméra.
        let clip = if self.neighbor {
            *self.r.ranges.first()?
        } else {
            self.r.motion.range(self.r, self.time)?
        };
        let ([a, b], delay, duration, scale) = self.r.motion_interval(i, anim, clip)?;
        let edge = i < 2;
        let time = if self.neighbor {
            self.time.clamp(a, b)
        } else {
            self.time
        };
        let elapsed = if i == 1 { b - time } else { time - a };
        let sweep = matches!(
            (i, anim.variant),
            (2, 10) | (4, 3) | (5, 4 | 5) | (7, 2) | (9, 4 | 6) | (10, 3)
        );
        let mirror = matches!((i, anim.variant), (3, 5) | (5, 2) | (7, 0));
        let timed = matches!(anim.sync, Some(Sync::Word));
        // Le sens du balayage reste réglable, contrairement à l'inversion temporelle.
        let reverse = if sweep || mirror {
            anim.reverse.unwrap_or_else(|| self.rtl())
        } else {
            !timed && anim.reverse == Some(true)
        };
        let mut raw = if duration == 0. {
            1.
        } else {
            unit((elapsed / scale - delay) / duration)
        };
        if timed {
            let n = self.r.times.len();
            let index = self.active.min(n);
            let part = self
                .r
                .times
                .get(index)
                .map_or(0., |&[s, e]| unit((self.time - s) / (e - s).max(0.001)));
            raw = (index as f32 + part) / n.max(1) as f32;
            if i == 1 {
                raw = 1. - raw
            }
        } else if !edge {
            let repeat = anim.repeat.unwrap_or(1);
            let ping = anim.ping_pong == Some(true);
            let cycles = if repeat == 0 {
                ((elapsed - delay).max(0.) / duration).fract() as f32
            } else {
                raw * repeat as f32
            };
            // Une boucle qui finit pile à la coupe ne doit pas repartir sur le plan sortant.
            let last_cycle = self.neighbor && time == b && elapsed > delay && cycles == 0.;
            raw = if (repeat != 0 && raw >= 1.) || (repeat == 0 && last_cycle) {
                1.
            } else {
                cycles.fract()
            };
            if ping {
                raw = 1. - (2. * raw - 1.).abs()
            }
            if reverse && !sweep && !mirror {
                raw = 1. - raw
            }
        }
        let easing = if timed {
            Easing::Named(Curve::Linear)
        } else {
            anim.easing.unwrap_or(Easing::Named(
                if edge && !(anim.variant == 31 && matches!(anim.unit, None | Some(Unit::Word))) {
                    Curve::EaseOut
                } else {
                    Curve::Linear
                },
            ))
        };
        let word = edge && anim.variant >= 26 || i == 2 && matches!(anim.variant, 8..=10 | 14);
        let progress = easing.apply(raw);
        Some(Sample {
            variant: anim.variant,
            progress: if sweep && reverse {
                1. - progress
            } else {
                progress
            },
            raw,
            easing,
            intensity: anim
                .parameters
                .value("intensity", self.time, anim.intensity.unwrap_or(1.)),
            origin: anim.origin.unwrap_or(if edge && anim.variant == 11 {
                [0., 0.5]
            } else {
                [0.5; 2]
            }),
            stagger: anim
                .parameters
                .value("stagger", self.time, anim.stagger.unwrap_or(0.6))
                .clamp(0., 0.99),
            unit: match anim
                .unit
                .unwrap_or(if word { Unit::Word } else { Unit::Block })
            {
                Unit::Block => "block",
                Unit::Line => "line",
                Unit::Word => "word",
            },
            reverse,
            timed,
            move_duration: anim.move_duration.unwrap_or(160.),
            fade_in: anim.fade_in,
            fade_out: anim.fade_out,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    /// Construit une ligne comme à la réception de la scène.
    fn row(data: Value) -> Row {
        let mut row: Row = serde_json::from_value(data).unwrap();
        row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
        row
    }

    /// La caméra garde le décor du clip voisin sans avancer la lecture de ses mots.
    #[test]
    fn neighbor_keeps_style_clocks() {
        let r = row(json!({
            "subtitle":true,"ranges":[[100,800]],"ayah":[0,1000],"times":[[100,800]],
            "runs":[{"text":"رب","words":[0]}],
            "styles":{
                "animation-3":r#"{"variant":9,"sync":"clip","additional":[{"variant":0,"sync":"ayah"}]}"#,
                "animation-4":r#"{"variant":0,"repeat":0,"duration":350}"#,
                "animation-8":r#"{"variant":0,"repeat":0,"duration":400}"#,
                "animation-11":r#"{"variant":2,"sync":"word"}"#,
                "animation-13":r#"{"variant":10}"#
            }
        }));
        for (t, clip, ayah, cycle) in [(50., 0., 0.05, 0.), (900., 1., 0.9, 0.75)] {
            let mut s = State::new(&r, t, 0.);
            assert!(s.designs(3).next().is_none());
            s.neighbor = true;
            assert_eq!(s.designs(3).next().unwrap().a.raw, clip);
            assert_eq!(s.animation(3).unwrap().raw, ayah);
            assert_eq!(s.animation(4).unwrap().raw, clip);
            assert_eq!(s.animation(8).unwrap().raw, cycle);
            assert_eq!(s.word_level(0, s.animation(11).unwrap()), 0.);
        }
    }

    /// La 3D prime sur le mot isolé sans masquer les autres effets ni modifier leurs réglages.
    #[test]
    fn camera_overrides_current_word_only() {
        for id in ["arabic", "en"] {
            for enabled in [true, false] {
                let r = row(json!({
                    "id":id,"subtitle":true,"ranges":[[0,800]],"times":[[0,400],[400,800]],
                    "runs":[{"text":"a","words":[0]},{"text":"b","words":[1]}],
                    "styles":{
                        "animation-11":r#"{"variant":9,"sync":"word","additional":[{"variant":13,"sync":"word"}]}"#,
                        "animation-13":json!({"variant":2,"enabled":enabled}).to_string()
                    }
                }));
                let s = State::new(&r, 200., 0.);
                assert!(s.animations(11).any(|a| a.variant == 9));
                assert_eq!(s.animations(11).any(|a| a.variant == 13), !enabled);
            }
        }
    }

    /// Une coupe sur le dernier madd doit laisser apparaître la fin du mot et le numéro.
    #[test]
    fn madd_at_subtitle_end() {
        let r = row(json!({"id":"arabic","ranges":[[0,1200],[1200,3000]],
            "styles":{"animation-11":r#"{"variant":20,"sync":"word"}"#},
            "runs":[{"text":"ٱلضَّآلِّينَ","madds":[[6,400,1200]]},{"verse":true}]}));
        for (time, expected) in [(600., 0.), (1150., 1.)] {
            assert_eq!(
                State::new(&r, time, 0.).stretch(400., 1200., 3.).1,
                expected
            );
            assert_eq!(r.runs[1].verse_opacity(time), expected);
        }
        assert_eq!(State::new(&r, 2200., 0.).stretch(1400., 2200., 3.).1, 0.);
    }

    /// Deux madds du même mot, avec un intervalle sous le seuil et un saut direct dans la lecture.
    #[test]
    fn madd_end_modes() {
        for (mode, at_1300, at_2100, at_3900) in [
            ("keep", 1., 1., 1.),
            ("shrink", 0.5, 0., 0.),
            ("next", 1., 0.5, 1.),
        ] {
            let a = json!({"variant":20,"sync":"word","maddEnd":mode,"maddReturn":200,"maddReveal":100});
            let r = row(
                json!({"ranges":[[0,4000]],"styles":{"animation-11":a.to_string()},
                "runs":[{"text":"ٱلضَّآلِّينَ","madds":[[3,100,1100],[4,1300,1400],[6,2000,3000]]}]}),
            );
            let (width, opacity, reserved) = State::new(&r, 2100., 0.).stretch(100., 1100., 3.);
            assert_eq!(width, at_2100);
            assert_eq!(opacity, 1.);
            assert_eq!(
                State::new(&r, 1300., 0.).stretch(100., 1100., 3.).0,
                at_1300
            );
            assert_eq!(
                State::new(&r, 3900., 0.).stretch(2000., 3000., 3.).0,
                at_3900
            );
            if mode == "keep" {
                assert_eq!(State::new(&r, 0., 0.).stretch(100., 1100., 3.).2, reserved);
            }
        }
    }

    /// Le halo décroît après le mot, la capsule reste continue et les durées nulles coupent net.
    #[test]
    fn word_effect_fades() {
        let r = row(json!({"ranges":[[0,1000]],"times":[[0,1000]],
            "styles":{"animation-11":r#"{"variant":0,"sync":"word"}"#}}));
        for time in [125., 875.] {
            let s = State::new(&r, time, 0.);
            assert_eq!(s.word_level(0, s.animation(11).unwrap()), 0.5);
        }
        for (variant, enter, exit, expected) in [
            (3, 100, 100, [0., 0.5, 1., 1., 0.5, 0., 0.]),
            (7, 100, 200, [0., 0.5, 1., 0.5, 0., 0., 0.]),
            (7, 0, 0, [0., 1., 0., 0., 0., 0., 0.]),
            (0, 500, 500, [0., 1., 0., 0., 0., 0., 0.]),
            (1, 0, 100, [0., 1., 1., 1., 1., 1., 0.5]),
            (6, 0, 100, [0., 1., 1., 1., 1., 1., 0.5]),
        ] {
            let a = json!({"variant":variant,"sync":"word","fadeIn":enter,"fadeOut":exit});
            let r = row(
                json!({"ranges":[[0,2000]],"times":[[1000,1100],[1100,1500],[1700,1800]],
                "styles":{"animation-11":a.to_string()}}),
            );
            for (time, value) in [900., 1050., 1100., 1200., 1450., 1500., 1950.]
                .into_iter()
                .zip(expected)
            {
                let s = State::new(&r, time, 0.);
                assert_eq!(
                    s.word_level(
                        if variant == 3 { s.active } else { 0 },
                        s.animation(11).unwrap()
                    ),
                    value,
                    "{a} à {time}"
                );
            }
        }
    }

    /// Les mêmes cas vérifient les poignées de l’inspecteur et les bornes du moteur.
    #[test]
    fn inspector_edge_intervals() {
        let cases: Vec<Value> = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/animation-timing.json"
        ))
        .unwrap();
        for case in cases {
            let r = row(
                json!({"ranges":[[1000,2000]],"ayah":[0,3000],"times":[[1000,2000]],"styles":{
                    "animation-0":case["in"].to_string(),"animation-1":case["out"].to_string()
                }}),
            );
            for i in 0..2 {
                let ([a, b], delay, duration, scale) = r
                    .motion_interval(i, r.motion.slot(i).unwrap(), [1000., 2000.])
                    .unwrap();
                let start = if i == 0 {
                    a + delay * scale
                } else {
                    b - (delay + duration) * scale
                };
                for (j, time) in [start, start + duration * scale].into_iter().enumerate() {
                    assert!(
                        (time - 1000. - case["expected"][2 * i + j].as_f64().unwrap()).abs()
                            < 0.001,
                        "{case}"
                    );
                }
            }
        }
    }

    /// Les options masquées ne changent ni la progression par mot ni le bord opposé.
    #[test]
    fn word_clock_ignores_hidden_settings() {
        for family in 0..12 {
            let r = row(
                json!({"ranges":[[0,1000]],"ayah":[0,2000],"times":[[0,1000]],
                "styles":{(format!("animation-{family}")):r#"{"variant":1,"sync":"word","reverse":true,"delay":900,"duration":2,"wholeAyah":true,"easing":"easeIn","repeat":0,"pingPong":true}"#}}),
            );
            let sample = State::new(&r, 250., 0.).animation(family).unwrap();
            assert_eq!(sample.progress, if family == 1 { 0.75 } else { 0.25 });
            assert!(!sample.reverse);
        }
    }

    /// Le reflet suit le texte sauf choix explicite, y compris au rythme des mots.
    #[test]
    fn sweep_direction() {
        for (id, rtl, override_rtl, expected) in [
            ("arabic", false, None, 0.75),
            ("fr", false, None, 0.25),
            ("ur", true, None, 0.75),
            ("arabic", false, Some(false), 0.25),
            ("fr", false, Some(true), 0.75),
        ] {
            for sync in ["clip", "word"] {
                for (family, variant) in [(2, 10), (4, 3), (5, 5), (7, 2), (9, 6), (10, 3)] {
                    let animation = json!({"variant":variant,"sync":sync,"reverse":override_rtl});
                    let r = row(json!({"id":id,"ranges":[[0,1000]],"times":[[0,1000]],
                    "styles":{"text-direction":rtl,(format!("animation-{family}")):animation.to_string()}}));
                    assert_eq!(
                        State::new(&r, 250., 0.).animation(family).unwrap().progress,
                        expected
                    );
                }
            }
        }
    }

    /// Les trois mots occupent 20, 50 et 30 % du trajet, sans pause ni chevauchement.
    #[test]
    fn continuous_ink_uses_one_clock() {
        for edge in 0..=1 {
            for reverse in [false, true] {
                for sync in ["fixed", "clip", "ayah", "word"] {
                    for stagger in [0., 0.11, 0.99] {
                        for easing in [
                            json!("linear"),
                            json!("easeIn"),
                            json!("easeOut"),
                            json!("easeInOut"),
                            json!([0.3, 0.2, 0.8, 0.9]),
                        ] {
                            let a = json!({"variant":31,"sync":sync,"reverse":reverse,"stagger":stagger,"easing":easing});
                            let r = row(
                                json!({"ranges":[[0,1000]],"ayah":[0,1000],"times":[[0,200],[300,700],[750,1000]],"styles":{format!("animation-{edge}"):a.to_string()}}),
                            );
                            for step in 0..=100 {
                                let ms = if edge == 0 {
                                    step * 10
                                } else {
                                    1000 - step * 10
                                };
                                let frame = State::new(&r, ms as f64, 0.).animation(edge).unwrap();
                                assert_eq!(frame.continuous_ink(), sync != "word");
                                if sync == "word" {
                                    continue;
                                }
                                let parts = [[0., 0.2], [0.2, 0.7], [0.7, 1.]]
                                    .map(|bounds| frame.ink_progress(bounds));
                                let shown = parts[0] * 0.2 + parts[1] * 0.5 + parts[2] * 0.3;
                                assert!((shown - frame.progress).abs() < 0.00001);
                                assert!(
                                    parts
                                        .iter()
                                        .filter(|&&v| v > 0.00001 && v < 0.99999)
                                        .count()
                                        <= 1
                                );
                                if easing == "linear" && step == 10 {
                                    assert!(
                                        (parts[if reverse { 2 } else { 0 }]
                                            - if reverse { 1. / 3. } else { 0.5 })
                                        .abs()
                                            < 0.00001
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    /// Les clés utilisent le temps du projet, y compris après un retour en arrière.
    #[test]
    fn animation_parameters() {
        let a = json!({"variant":10,"parameters":{"intensity":[{"time":1000,"value":0.},{"time":2000,"value":2.}],"stagger":[{"time":1200,"value":0.4}]}});
        let r = row(json!({"ranges":[[1000,2000]],"styles":{"animation-2":a.to_string()}}));
        for (ms, expected) in [(1750., 1.5), (1250., 0.5)] {
            let frame = State::new(&r, ms, 0.).animation(2).unwrap();
            assert_eq!(frame.intensity, expected);
            assert_eq!(frame.stagger, 0.4);
        }
    }

    /// Chaque groupe garde la même durée et l'ordre des groupes ne dépend pas du sens du reflet.
    #[test]
    fn shimmer_stagger() {
        for reverse in [false, true] {
            let a = json!({"variant":10,"unit":"line","reverse":reverse,"stagger":0.5,"easing":"easeIn"});
            let r = row(json!({"ranges":[[0,1000]],"styles":{"animation-2":a.to_string()}}));
            let start = State::new(&r, 250., 0.).animation(2).unwrap();
            let end = State::new(&r, 750., 0.).animation(2).unwrap();
            assert_eq!(start.shimmer(0, 1), start.progress);
            assert_eq!(start.shimmer(0, 2), if reverse { 0.875 } else { 0.125 });
            assert_eq!(start.shimmer(0, 2), end.shimmer(1, 2));
            assert_eq!(start.shimmer(1, 2), if reverse { 1. } else { 0. });
        }
    }

    /// Un saut vers le milieu d'un sous-titre garde l'entrée intacte jusqu'à la présentation.
    #[test]
    fn preset_hover_waits_for_first_frame() {
        let caption = serde_json::from_value(json!({
            "start":4000, "end":6000, "fps":30, "size":[1080,1920], "output":[1080,1920],
            "rows":(["arabic", "translation"].map(|id| json!({
                "id":id, "subtitle":true, "ranges":[[4000,6000]],
                "styles":{"preview-motion":-1, "animation-0":r#"{"variant":0,"duration":200}"#}
            })))
        }))
        .unwrap();
        let atlas = super::super::Atlas::default()
            .prepare(vec![caption])
            .unwrap();
        let rows = &atlas.at(5000.).unwrap().rows;
        let clock = atlas.hover.as_ref().unwrap();
        for r in rows {
            assert_eq!(r.preview_time(5000.), 4000.);
            assert!(Arc::ptr_eq(clock, r.motion.hover.as_ref().unwrap()));
        }
        assert!(clock.get().is_none());
        clock
            .set(Instant::now() - std::time::Duration::from_millis(100))
            .unwrap();
        for r in rows {
            assert!(r.preview_time(5000.) >= 4100.);
        }
    }

    /// Le survol commence dans la sortie, même si l'entrée comprime sa durée.
    #[test]
    fn exit_preview_starts_in_motion() {
        for (end, start) in [(6000., 5000.), (400., 200.)] {
            let mut r = row(json!({"ranges":[[0,end]],"styles":{"preview-motion":1,
                "animation-0":r#"{"variant":1}"#,"animation-1":r#"{"variant":2}"#}}));
            assert!((start..end).contains(&r.preview_time(100.)));
            let elapsed = std::time::Duration::from_millis((end - start) as u64);
            let now = Instant::now();
            r.motion.hover = Some(Arc::new(
                (now - elapsed - std::time::Duration::from_millis(500)).into(),
            ));
            assert_eq!(r.preview_time(100.), end);
            r.motion.hover = Some(Arc::new(
                (now - elapsed - std::time::Duration::from_secs(1)).into(),
            ));
            assert!((start..end).contains(&r.preview_time(100.)));
        }
        let cut = row(json!({"ranges":[[0,6000]],"styles":{"preview-motion":1,
            "animation-1":r#"{"variant":0,"duration":0}"#}}));
        assert_eq!(cut.preview_time(100.), 100.);
    }

    /// Une coupe très courte contracte les deux côtés, sans doubler le fondu existant.
    #[test]
    fn short_clip_edges_and_fades() {
        let r = row(
            json!({"ranges":[[100,200]],"fades":{"fadeIn":500,"fadeOut":500},
            "styles":{"animation-0":r#"{"variant":0,"easing":"linear","delay":100,"duration":400}"#,
            "animation-1":r#"{"variant":0,"easing":"linear","duration":500}"#}}),
        );
        for (t, v) in [(100., 0.), (110., 0.), (130., 0.5), (150., 1.), (175., 0.5)] {
            assert_eq!(State::new(&r, t, 500.).text_fade(), v);
        }
    }

    /// Un délai couvrant tout le clip ne transforme pas le fondu en coupe instantanée.
    #[test]
    fn delayed_clip_fade() {
        for family in [0, 1] {
            let r = row(json!({"ranges":[[0,1000]],"subtitle":true,
                "styles":{(format!("animation-{family}")):r#"{"variant":0,"sync":"clip","delay":1000}"#}}));
            assert_eq!(State::new(&r, 500., 0.).text_fade(), 0.);
        }
    }

    /// Chaque coupe neutralise uniquement le fondu de son bord, y compris au premier instant.
    #[test]
    fn instant_edges() {
        for (enter, exit) in [(true, false), (false, true), (true, true)] {
            let mut data = json!({"ranges":[[0,1000]],"subtitle":true,
                "fades":{"fadeIn":200,"fadeOut":200},"styles":{}});
            for (i, cut) in [enter, exit].into_iter().enumerate() {
                if cut {
                    data["styles"][format!("animation-{i}")] =
                        json!(r#"{"variant":0,"duration":0}"#);
                }
            }
            let r = row(data);
            for (t, cut) in [(0., enter), (999., exit)] {
                let opacity = State::new(&r, t, 500.).text_fade();
                assert_eq!(opacity == 1., cut);
            }
        }
    }

    /// Un changement de plan interne ne redémarre ni les extrémités ni la boucle.
    #[test]
    fn split_ayah_and_curves() {
        let r = row(
            json!({"ranges":[[500,1000]],"ayah":[0,2000],"subtitle":true,
            "styles":{"animation-0":r#"{"variant":1,"wholeAyah":true,"duration":500}"#,
            "animation-1":r#"{"variant":2,"wholeAyah":true,"duration":500}"#,
            "animation-2":r#"{"variant":1,"sync":"ayah","repeat":2,"pingPong":true,"easing":[0.25,0.25,0.75,0.75]}"#}}),
        );
        for t in [750., 500., 1000., 750.] {
            let s = State::new(&r, t, 500.);
            assert_eq!(s.text_fade(), 1.);
            assert_eq!(s.animation(0).unwrap().progress, 1.);
            assert_eq!(s.animation(1).unwrap().progress, 1.);
            assert!((s.animation(2).unwrap().progress - (1000. - t) as f32 / 500.).abs() < 0.0001);
        }
    }

    /// Les pauses figent la lecture. Aucun mot n'est inventé en l'absence de repères.
    #[test]
    fn genuine_alignment() {
        let data = json!({"ranges":[[0,2000]], "styles":{"animation-3":r#"{"variant":4,"sync":"word"}"#,
            "animation-2":r#"{"variant":1,"enabled":false}"#}});
        assert!(State::new(&row(data.clone()), 200., 0.)
            .animation(3)
            .is_none());
        let mut timed = data;
        timed["times"] = json!([[100, 300], [700, 1100]]);
        let r = row(timed);
        for (t, v) in [
            (0., 0.),
            (200., 0.25),
            (400., 0.5),
            (600., 0.5),
            (900., 0.75),
            (1500., 1.),
        ] {
            let s = State::new(&r, t, 0.);
            assert!(s.animation(2).is_none());
            assert_eq!(s.animation(3).unwrap().progress, v);
        }
    }
}
