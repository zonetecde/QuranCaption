//! Les mouvements s'appliquent aux instances déjà composées, sans invalider l'atlas.
use super::{
    alpha, mix, timing::Sample, unit, Color, Instance, Line, Point, Run, State, Transform,
};
use std::f32::consts::{PI, TAU};

/// Position cyclique avec une tangente nulle à chaque extrémité.
fn breath(t: f32) -> f32 {
    0.5 - 0.5 * (TAU * t).cos()
}

/// Deux impulsions lumineuses de longueurs distinctes.
fn beat(t: f32) -> f32 {
    breath(t).powi(6) + 0.6 * breath(t - 0.25).powi(12)
}

/// Teinte cyclique pastel, avec conservation du canal alpha du style.
fn hue(c: Color, t: f32, amount: f32) -> Color {
    let channel = |i: f32| 0.72 - 0.24 * (TAU * (t - i / 3.)).cos();
    mix(
        c,
        [channel(0.), channel(1.), channel(2.), c[3]],
        amount.min(1.),
    )
}

/// Couleur de la primitive, épaisseur de contour et balayage sont évalués séparément du texte.
impl Sample {
    /// Facteur d'agrandissement commun à la pose et au calcul de la place disponible.
    pub(super) fn word_scale(self, look: &super::WordAppearance, level: f32) -> f32 {
        let amount = level * level * (3. - 2. * level) * self.intensity;
        1. + (look.size.unwrap_or(112.) * 0.01 - 1.) * amount
    }

    /// Encode le mode du fragment et l'abscisse de balayage dans le repère du texte.
    pub(super) fn shader(self, family: usize, width: f32) -> Color {
        [
            (family * 10 + self.variant) as f32,
            self.progress,
            self.intensity,
            (if self.reverse && matches!((family, self.variant), (3, 5) | (5, 2) | (7, 0)) {
                -1.
            } else {
                1.
            }) / width.max(1.),
        ]
    }
    /// Inverse les pics et les creux des pulsations symétriques, identiques à rebours.
    fn pulse(self, t: f32) -> f32 {
        let w = breath(t);
        if self.reverse && !self.timed {
            1. - w
        } else {
            w
        }
    }

    /// Impulsion déphasée d'un mot à l'autre.
    fn wave(self, at: f32) -> f32 {
        breath(self.progress - 0.72 * at)
    }
}

#[derive(Clone, Copy)]
pub(super) struct Pose {
    pub matrix: Transform,
    pub(super) opacity: f32,
    blur: f32,
    light: f32,
    mask: Point,
    bounds: Color,
}

impl Pose {
    /// Compose les échelles et rotations du style avant les mouvements locaux.
    pub fn new([x, y, a, b]: Color) -> Self {
        Self {
            matrix: Transform::from_row(a, b, -b, a, x, y),
            opacity: 1.,
            blur: 0.,
            light: 0.,
            mask: [0.; 2],
            bounds: [0.; 4],
        }
    }

    /// Applique une transformation autour d'une ancre du groupe sans déplacer son parent.
    fn transform(
        &mut self,
        [x, y]: Point,
        dx: f32,
        dy: f32,
        sx: f32,
        sy: f32,
        angle: f32,
        shear: f32,
    ) {
        let (s, c) = angle.sin_cos();
        self.matrix = self
            .matrix
            .pre_translate(x + dx, y + dy)
            .pre_concat(Transform::from_row(
                c * sx,
                s * sx + shear,
                -s * sy,
                c * sy,
                0.,
                0.,
            ))
            .pre_translate(-x, -y);
    }

    /// Évalue le bloc, puis la ligne, puis le mot, chacun dans son propre repère.
    pub fn group(
        mut self,
        slots: &[Option<Sample>],
        unit: &str,
        index: usize,
        count: usize,
        bounds: Color,
        size: Point,
        rtl: bool,
        word_progress: Option<f32>,
        ink_span: Option<Point>,
    ) -> Self {
        let [x, y, w, h] = bounds;
        let order = index as f32 / (count.saturating_sub(1).max(1) as f32);
        for (family, a) in slots.iter().enumerate() {
            let Some(a) = a.filter(|a| a.unit == unit) else {
                continue;
            };
            let pivot = [x + w * a.origin[0], y + h * a.origin[1]];
            let k = a.intensity.clamp(0., 10.);
            let mut dx = 0.;
            let mut dy = 0.;
            let mut sx = 1.;
            let mut sy = 1.;
            let mut angle = 0.;
            let mut shear = 0.;
            let mut center = pivot;
            if family < 2 {
                let t = if a.timed && unit == "word" {
                    let Some(t) = word_progress else {
                        continue;
                    };
                    if family == 1 {
                        1. - t
                    } else {
                        t
                    }
                } else if a.continuous_ink() {
                    a.ink_progress(ink_span.unwrap_or([0., 1.]))
                } else if a.variant == 30 && count > 1 {
                    // Les deux mots centraux d’un groupe pair partagent le rang zéro.
                    a.at(index.abs_diff(count - 1 - index) / 2, count.div_ceil(2))
                } else {
                    a.at(index, count)
                };
                if t >= 1. {
                    continue;
                }
                if t <= 0. && (unit != "block" || a.variant != 0) {
                    self.opacity = 0.;
                }
                let u = 1. - t;
                let horizontal = size[0] * u * k;
                let vertical = size[1] * u * k;
                let sign = if a.reverse { -1. } else { 1. };
                match a.variant {
                    0 if unit != "block" => self.opacity *= t,
                    1 => dx = sign * horizontal,
                    2 => dx = -sign * horizontal,
                    3 => dy = sign * vertical,
                    4 => dy = -sign * vertical,
                    5 => {
                        dx = sign * horizontal;
                        dy = vertical;
                    }
                    6 => {
                        dx = sign * horizontal;
                        dy = -size[1] * 0.25 * k * (PI * t).sin();
                    }
                    7 => dy = sign * vertical * (1. - 0.45 * (3. * PI * t).sin().abs()),
                    8 => sx = (1. - 0.7 * k * u).max(0.01),
                    9 => sx = 1. + 1.4 * k * u,
                    10 => sx = t + 0.33 * k * (PI * t).sin(),
                    11 => angle = -sign * 0.87 * k * u,
                    12 => {
                        angle = sign * 0.22 * k * u;
                        dy = -0.45 * vertical;
                    }
                    13 => sx = (t + 0.27 * k * (4. * PI * t).sin() * u).max(0.01),
                    14 => sy = t,
                    15 => sx = t,
                    16..=23 | 31 => {
                        let code = if a.variant == 31 {
                            if rtl {
                                16.
                            } else {
                                17.
                            }
                        } else {
                            a.variant as f32
                        };
                        self.mask = [sign * code, t];
                        self.bounds = [x, y, 1. / w.max(1.), 1. / h.max(1.)];
                    }
                    24 => self.blur += 16. * u * k,
                    25 => self.light = 32. * u * k,
                    27 => dy = sign * 55. * u * k,
                    28 => {
                        dy = -sign * 55. * u * k;
                        angle = sign * 0.17 * u * k;
                    }
                    29 => dy = -sign * 28. * k * (PI * t).sin(),
                    30 => {
                        dx = -(x + w * 0.5) * u * 0.6 * k;
                        // Le centre d'un bloc ou d'une ligne centrée est déjà à l'origine.
                        if unit != "word" {
                            sx = (1. - 0.6 * u * k).max(0.01);
                        }
                    }
                    _ => {}
                }
                if matches!(a.variant, 8..=10 | 13) {
                    sy = sx;
                }
                if matches!(a.variant, 8..=13 | 24..=30) {
                    self.opacity *= t;
                }
                // Un déplacement raccourci conserve une extrémité entièrement transparente.
                if matches!(a.variant, 1..=7) {
                    self.opacity *= (t * 5.).min(1.);
                }
            } else {
                let t = a.progress - order * a.stagger;
                let (s, c) = (TAU * t).sin_cos();
                let wave = a.pulse(t);
                match a.variant {
                    0 => sx += 0.045 * k * wave,
                    1 => dy = -15. * k * s,
                    2 => dx = 28. * k * s,
                    3 => {
                        dx = 17. * k * c;
                        dy = 14. * k * s;
                    }
                    4 => shear = 0.052 * k * s,
                    5 => angle = 0.055 * k * s,
                    6 => dx = (t - 0.5) * 95. * k,
                    7 => sx += 0.08 * k * t,
                    8 => dy = -17. * wave * k,
                    // La pulsation d'un mot long ne doit pas recouvrir ses voisins.
                    9 => sx += 0.12 * wave * k * (h / w.max(1.)).min(1.),
                    10 => continue, // Le reflet est évalué par fragment.
                    11 => {
                        center[1] -= 150.;
                        angle = 0.12 * k * s;
                    }
                    12 => sx += 0.07 * k * beat(t),
                    13 => {
                        dy = 18. * k * s;
                        sx += 0.04 * k * c;
                    }
                    14 => angle = 0.1 * k * s,
                    15 => {
                        sx += 0.028 * k * s;
                        sy -= 0.045 * k * s;
                    }
                    _ => {}
                }
                if a.variant != 15 {
                    sy = sx;
                }
            }
            self.transform(center, dx, dy, sx, sy, angle, shear);
        }
        self
    }

    /// Matrice logique de la sélection dans la prévisualisation.
    pub fn affine(&self) -> [f32; 6] {
        let m = self.matrix;
        [m.sx, m.ky, m.kx, m.sy, m.tx, m.ty]
    }

    /// Écrit la seconde colonne affine comme écart à la rotation uniforme des primitives statiques.
    pub fn apply(&self, quads: &mut [Instance]) {
        let m = self.matrix;
        for q in quads {
            q[2] = [m.tx, m.ty, m.sx, m.ky];
            q[3][3] *= self.opacity;
            if q[4][0] > 0. {
                q[4][1] += self.blur;
            }
            q[6] = [m.kx + m.ky, m.sy - m.sx, self.mask[0], self.mask[1]];
            q[7] = self.bounds;
        }
    }

    /// Halo d'apparition ou d'accentuation sans modifier l'effet de style.
    pub fn light(&self) -> f32 {
        self.light
    }
}

/// Mot ou segment de traduction réellement aligné au son.
#[derive(Clone, Copy, Default)]
pub(super) struct Reading {
    pub active: bool,
    pub progress: f32,
    pub first: Option<f32>,
}

impl Run {
    /// Le médaillon et les marges qui le séparent des effets apparaissent ensemble.
    pub(super) fn verse_opacity(&self, time: f64) -> f32 {
        self.verse_reveal.map_or(1., |[end, duration]| {
            let t = unit((time - end) / duration);
            t * t * (3. - 2. * t)
        })
    }

    /// Le numéro partage le repère du mot placé à son extrémité du verset.
    pub(super) fn joins_number(&self, other: &Run) -> bool {
        self.verse != other.verse && self.words.iter().any(|i| other.words.contains(i))
    }
}

impl State<'_> {
    /// Limite la liaison aux voisins visuels pour ne pas englober un préfixe éloigné.
    pub(super) fn verse_neighbor(&self, line: &Line, j: usize) -> Option<usize> {
        let run = &self.r.runs[line.words[j].index];
        [j.wrapping_sub(1), j + 1].into_iter().find(|&i| {
            line.words
                .get(i)
                .is_some_and(|word| run.joins_number(&self.r.runs[word.index]))
        })
    }

    /// Un mot traduit peut suivre plusieurs intervalles ou n'en avoir aucun.
    pub(super) fn reading(&self, run: &Run) -> Reading {
        let mut r = Reading::default();
        if run.verse
            && !self
                .animations(11)
                .any(|a| a.variant == 2 && self.word_look(a).apply_to_verse_number)
        {
            return r;
        }
        for &i in &run.words {
            let Some(&[a, b]) = self.r.times.get(i) else {
                continue;
            };
            // Une traduction alignée sur plusieurs mots ne se révèle qu'à la première occurrence.
            let progress = unit((self.time - a) / (b - a).max(0.001));
            r.first = Some(r.first.unwrap_or(0.).max(progress));
            if a <= self.time && self.time < b {
                r.active = true;
                r.progress = progress;
            }
        }
        r
    }

    /// Répartit un seul trait sur les fragments liés, sans traverser un mot étranger
    /// ni recommencer à zéro au changement de ligne.
    pub(super) fn underline_span(
        &self,
        lines: &[Line],
        row: usize,
        word: usize,
        number: bool,
        progress: f32,
    ) -> Option<Point> {
        let run = &self.r.runs[lines[row].words[word].index];
        let current = run.words.contains(&self.active);
        let matches = |w: &super::Word| {
            let other = &self.r.runs[w.index];
            (number || !other.verse)
                && if current {
                    other.words.contains(&self.active)
                } else {
                    other.words == run.words
                }
        };
        let mut total = 0.;
        let mut selected = None;
        for (i, line) in lines.iter().enumerate() {
            let mut first = 0;
            while first < line.words.len() {
                if !matches(&line.words[first]) {
                    first += 1;
                    continue;
                }
                let mut end = first + 1;
                let mut left = line.words[first].x;
                let mut right = left + line.words[first].width;
                while let Some(w) = line.words.get(end).filter(|w| matches(w)) {
                    left = left.min(w.x);
                    right = right.max(w.x + w.width);
                    end += 1;
                }
                if i == row && (first..end).contains(&word) {
                    let owner = (first..end)
                        .find(|&j| !self.r.runs[line.words[j].index].verse)
                        .unwrap_or(first);
                    if word != owner {
                        return None;
                    }
                    selected = Some((left, right, total));
                }
                total += right - left;
                first = end;
            }
        }
        let (left, right, before) = selected?;
        let width = (total * progress - before).clamp(0., right - left);
        Some([if self.rtl() { right - width } else { left }, width])
    }

    /// Le numéro partage le fond de son groupe 3D, sans participer au suivi de lecture.
    pub(super) fn line_span(
        &self,
        words: &[super::Word],
        pad: f32,
        reading: bool,
    ) -> Option<Point> {
        let rtl = self.rtl();
        let include_number = !reading && self.r.camera.as_ref().is_some_and(|c| c.by_word());
        let (mut left, mut right) = (f32::MAX, f32::MIN);
        for word in words {
            let run = &self.r.runs[word.index];
            if run.verse && !include_number {
                continue;
            }
            let progress = if reading {
                self.reading(run).first.unwrap_or(0.)
            } else {
                1.
            };
            if progress <= 0. {
                continue;
            }
            let width = word.width + 2. * pad;
            let rest = width * (1. - progress);
            left = left.min(word.x - pad + if rtl { rest } else { 0. });
            right = right.max(word.x + word.width + pad - if rtl { 0. } else { rest });
        }
        if include_number {
            (right > left).then(|| [left, right - left])
        } else {
            self.clip_bar(words, left, right)
        }
    }

    /// Retire les marges qui touchent un numéro placé avant ou après le texte.
    fn clip_bar(&self, words: &[super::Word], mut left: f32, mut right: f32) -> Option<Point> {
        if right <= left {
            return None;
        }
        let center = (left + right) * 0.5;
        for word in words {
            let run = &self.r.runs[word.index];
            if run.verse {
                let fade = run.verse_opacity(self.time);
                if word.x + word.width * 0.5 < center {
                    left += (word.x + word.width - left).max(0.) * fade;
                } else {
                    right -= (right - word.x).max(0.) * fade;
                }
            }
        }
        (right > left).then(|| [left, right - left])
    }

    /// Détecte un mot étranger entre deux fragments du même repère de lecture.
    pub(super) fn split_reading(&self, line: &Line, cumulative: bool) -> bool {
        let mut seen = false;
        let mut gap = false;
        for w in &line.words {
            let run = &self.r.runs[w.index];
            if run.verse {
                continue;
            }
            if self.marked(run, cumulative) {
                if gap {
                    return true;
                }
                seen = true;
            } else if seen {
                gap = true;
            }
        }
        false
    }

    /// Distingue la portion déjà lue du seul mot actif.
    pub(super) fn marked(&self, run: &Run, cumulative: bool) -> bool {
        if cumulative {
            self.reading(run).first.is_some_and(|p| p > 0.)
        } else {
            run.words.contains(&self.active)
        }
    }

    /// Conserve le marqueur unique sans allocation, sauf pour les groupes discontinus.
    pub(super) fn markers(
        &self,
        line: &Line,
        pad: f32,
        capsule: Option<(&[Line], f64, bool)>,
    ) -> impl Iterator<Item = [f32; 3]> {
        let mut fragments = Vec::new();
        let single = if self.current_word().is_some() && self.split_reading(line, false) {
            let selected = |w: &super::Word| {
                let run = &self.r.runs[w.index];
                (!run.verse || capsule.is_some_and(|(_, _, link)| link)) && self.marked(run, false)
            };
            for chunk in line.words.chunk_by(|x, y| selected(x) == selected(y)) {
                if !selected(&chunk[0]) {
                    continue;
                }
                let x = chunk.iter().map(|w| w.x).fold(f32::MAX, f32::min);
                let end = chunk.iter().map(|w| w.x + w.width).fold(f32::MIN, f32::max);
                fragments.push([x - pad, line.y, end - x + 2. * pad]);
            }
            None
        } else {
            self.marker(line, pad, capsule)
        };
        single.into_iter().chain(fragments)
    }

    /// Suit le mot précédent en largeur et en hauteur, y compris au changement de ligne.
    pub(super) fn marker(
        &self,
        line: &Line,
        pad: f32,
        capsule: Option<(&[Line], f64, bool)>,
    ) -> Option<[f32; 3]> {
        let [a, b] = self.r.times[self.current_word()?];
        let span = |line: &Line, i: usize| {
            let mut left = f32::MAX;
            let mut right = f32::MIN;
            let mut joined = false;
            let mut gap = false;
            for (j, word) in line.words.iter().enumerate() {
                let run = &self.r.runs[word.index];
                if !run.words.contains(&i) {
                    gap |= left < right && !run.verse;
                    continue;
                }
                // Ne pas repartir d'un rectangle englobant des mots étrangers.
                if gap && !run.verse {
                    return None;
                }
                let linked = run.verse
                    && capsule.is_some_and(|(_, _, link)| link)
                    && self.verse_neighbor(line, j).is_some();
                if !run.verse || linked {
                    joined |= linked;
                    left = left.min(word.x - pad);
                    right = right.max(word.x + word.width + pad);
                }
            }
            if joined {
                Some([left, line.y, right - left])
            } else {
                self.clip_bar(&line.words, left, right)
                    .map(|[x, w]| [x, line.y, w])
            }
        };
        let next = span(line, self.active)?;
        let previous = self.active.saturating_sub(1);
        let t = if let Some((_, duration, _)) = capsule {
            if duration <= 0. || self.r.times[previous][1] < a {
                return Some(next);
            }
            let t = unit((self.time - a) / duration.min(b - a));
            t * t * (3. - 2. * t)
        } else {
            1. - (1. - unit((self.time - a) * 3.2 / (b - a).max(0.001))).powi(3)
        };
        if t >= 1. {
            return Some(next);
        }
        let last = span(line, previous)
            .or_else(|| capsule?.0.iter().find_map(|other| span(other, previous)))
            .unwrap_or(next);
        Some(std::array::from_fn(|i| last[i] + (next[i] - last[i]) * t))
    }
}

/// Variables communes aux couches d'un mot. Les masques CPAL conservent leurs couleurs.
pub(super) struct WordEffects {
    pub reading: Reading,
    pub order: f32,
    pub width: f32,
    pub filter_sweep: Option<Color>,
    pub neon_sweeps: [Color; 2],
    pub extra: Option<(Color, f32)>,
}
impl WordEffects {
    /// Évalue les filtres visuels indépendamment des tracés de contour et des ombres.
    pub fn filter(&mut self, a: Sample, pose: &mut Pose, fill: &mut Color, filter: &mut Color) {
        let t = a.progress;
        let k = a.intensity;
        match a.variant {
            0 => pose.blur += 10. * k * (1. - t),
            1 => filter[0] *= 1. + k * (t - 0.65),
            2 if !self.reading.active => pose.blur += 3.8 * k,
            3 => self.filter_sweep = Some(a.shader(10, self.width)),
            4 => pose.blur += 4. * a.pulse(t) * k,
            5 => {
                let pulse = a.pulse(t);
                pose.light += 28. * pulse * k;
                pose.opacity *= 0.61 + 0.39 * pulse;
            }
            6 => *fill = hue(*fill, t, k),
            7 => {
                let grey = fill[0] * 0.2126 + fill[1] * 0.7152 + fill[2] * 0.0722;
                *fill = mix(*fill, [grey, grey, grey, fill[3]], (t * k).min(1.));
            }
            _ => {}
        }
    }

    /// Anime les unités alignées sans recréer de synchronisation pour les mots non associés.
    pub fn recite(
        &mut self,
        a: Sample,
        pose: &mut Pose,
        fill: &mut Color,
        accent: Color,
        look: &super::WordAppearance,
        center: Point,
        level: f32,
    ) {
        let amount = level * level * (3. - 2. * level) * a.intensity;
        match a.variant {
            0 | 1 | 7 => {
                if a.variant != 7 || look.tint.unwrap_or(false) {
                    *fill = mix(*fill, accent, level * look.opacity.unwrap_or(100.) / 100.);
                }
                if a.variant == 7 && level > 0. {
                    self.extra = Some((
                        alpha(accent, level * look.glow_intensity.unwrap_or(100.) / 100.),
                        look.glow_radius.unwrap_or(22.) * level * a.intensity,
                    ));
                }
            }
            4 => {
                pose.matrix = pose
                    .matrix
                    .pre_translate(0., -look.lift.unwrap_or(15.) * amount)
            }
            5 => {
                let scale = a.word_scale(look, level);
                pose.transform(center, 0., 0., scale, scale, 0., 0.);
            }
            _ => {}
        }
    }

    /// Déplace les sources lumineuses dans le repère du texte.
    pub fn shadow(
        &self,
        a: Sample,
        mut ink: Color,
        mut offset: Point,
        mut sigma: f32,
    ) -> (Color, Point, f32) {
        let t = a.progress;
        let k = a.intensity;
        let (s, c) = (t * TAU).sin_cos();
        let w = a.pulse(t);
        match a.variant {
            0 => {
                offset[0] += 10. * k * c;
                offset[1] += 10. * k * s;
            }
            1 => {
                offset = offset.map(|v| v + 14. * k * w);
            }
            2 => sigma += w * 12. * k,
            3 => offset[0] += 14. * k * s,
            4 => {
                offset[0] += 12. * k * s;
                ink = mix(ink, [0.3, 0.8, 1., ink[3]], 0.8);
            }
            5 => {
                offset[1] -= 24. * k * w;
                ink[3] *= 1. - w;
            }
            6 => ink = hue(ink, t, k),
            7 => {
                if self.reading.active {
                    offset = offset.map(|v| v + 8. * k);
                } else {
                    ink[3] = 0.;
                }
            }
            _ => {}
        }
        (ink, offset, sigma)
    }

    /// Module le rayon de la lueur en fonction du mot et de sa position finale.
    pub fn glow(&self, a: Sample, mut ink: Color, radius: f32, x: f32) -> (Color, f32) {
        let t = a.progress;
        let k = a.intensity;
        let w = a.pulse(t);
        let gain = match a.variant {
            0 => 0.4 + 1.6 * w,
            1 => 0.3 + 2.7 * w * w,
            2 => 0.4 + 2. * beat(t),
            3 => 3. * (-((x / self.width.max(1.) + 0.7 - t * 1.4) * 5.).powi(2)).exp(),
            4 => 0.3 + 2. * a.wave(self.order),
            5 => 0.3 + 3. * (1. - t),
            6 => {
                ink = hue(ink, t, k);
                1.
            }
            7 => {
                if self.reading.active {
                    2.
                } else {
                    0.
                }
            }
            _ => 1.,
        };
        (alpha(ink, gain.min(1.)), (radius * gain * k).min(90.))
    }

    /// Anime la puissance des tubes séparément du cœur du texte.
    pub fn neon(
        &mut self,
        a: Sample,
        mut ink: Color,
        radius: f32,
        fill: &mut Color,
        pose: &mut Pose,
    ) -> (Color, f32) {
        let t = a.progress;
        let k = a.intensity;
        let gain = match a.variant {
            0 => t,
            1 => 0.38 + 0.62 * a.pulse(t),
            2 => {
                ink = hue(ink, t - self.order * 0.25, k);
                *fill = mix(*fill, ink, 0.7);
                1.
            }
            3 => {
                if a.timed {
                    if self.reading.active {
                        1.
                    } else {
                        0.08
                    }
                } else {
                    0.08 + 0.92 * a.wave(self.order)
                }
            }
            4 | 6 => {
                self.neon_sweeps[usize::from(self.neon_sweeps[0][0] != 0.)] =
                    a.shader(9, self.width);
                1.
            }
            5 => 0.3 + 0.7 * beat(t),
            7 => 1. - t,
            _ => 1.,
        };
        if matches!(a.variant, 0 | 7) {
            pose.opacity *= 0.42 + 0.58 * gain;
        }
        (alpha(ink, gain.min(1.)), (radius * k * gain).min(60.))
    }

    /// Anime la couche de contour avec le masque en cache et une légère dilatation GPU.
    pub fn outline(&self, a: Sample, mut ink: Color) -> (Color, f32, Color) {
        let t = a.progress;
        let k = a.intensity;
        let mut spread = 0.;
        let mut shader = [0.; 4];
        match a.variant {
            0 | 2 => shader = a.shader(7, self.width),
            1 => ink[3] *= 0.12 + 0.88 * a.pulse(t),
            3 => spread = 3. * k * a.pulse(t),
            4 => ink = hue(ink, t, k),
            5 => ink[3] *= 1. - t,
            6 => spread = 2.5 * k * a.wave(self.order),
            7 if !self.reading.active => ink[3] = 0.,
            _ => {}
        }
        (ink, spread.min(6.), shader)
    }
}

/// Conserve les masques déjà appliqués au même rectangle ou glyphe.
pub(super) fn add_shader(q: &mut Instance, shader: Color) {
    if let Some(slot) = q[8..14].iter_mut().find(|v| v[0] == 0.) {
        *slot = shader;
    }
}

/// Anime la boîte et sa bordure séparément, sans influer sur les limites d'anticollision.
pub(super) fn panel(q: &mut Instance, a: Sample, border: bool) {
    let t = a.progress;
    let k = a.intensity;
    let w = a.pulse(t);
    if border {
        match a.variant {
            3 => q[5][0] = 0.,
            4 => {
                q[4][3] *= 0.5 + 1.5 * k * w;
                q[3][3] *= 0.4 + 0.6 * w;
            }
            5 => q[3] = hue(q[3], t, k),
            _ => {}
        }
    } else {
        match a.variant {
            3 => q[3][3] *= (1. - 0.72 * k * (1. - w)).max(0.),
            6 => q[4][2] += 45. * w * k,
            7 => {
                let z = (0.14 * k * (1. - w)).min(0.9);
                for i in 0..2 {
                    q[0][i] += q[0][i + 2] * z * 0.5;
                    q[0][i + 2] *= 1. - z;
                }
            }
            _ => {}
        }
    }
    if matches!(
        (border, a.variant),
        (true, 0..=3 | 6 | 7) | (false, 0..=2 | 4 | 5)
    ) {
        add_shader(q, a.shader(if border { 6 } else { 5 }, q[0][2]));
    }
}

/// Le centre démarre sans temps mort, y compris pour un nombre pair de mots.
#[test]
fn center_out_pairs() {
    for edge in 0..=1 {
        for reverse in [false, true] {
            let mut row: super::Row = serde_json::from_value(serde_json::json!({
                "ranges":[[0,1000]],
                "styles":{format!("animation-{edge}"): serde_json::json!({
                    "variant":30,"unit":"word","duration":1000,"stagger":0.6,"reverse":reverse
                }).to_string()}
            }))
            .unwrap();
            row.prepare_motion(&mut None, &mut Default::default())
                .unwrap();
            let state = State::new(&row, if edge == 0 { 100. } else { 900. }, 0.);
            let slots = state.text_slots();
            let pose = Pose::new([50., 75., 0., 1.]);
            for count in 1..=6 {
                for i in 0..count {
                    let actual = pose.group(
                        &slots,
                        "word",
                        i,
                        count,
                        [-25., -10., 50., 20.],
                        [640., 360.],
                        false,
                        None,
                        None,
                    );
                    let visible = if reverse {
                        i == 0 || i == count - 1
                    } else {
                        i >= (count - 1) / 2 && i <= count / 2
                    };
                    assert_eq!(actual.opacity > 0., visible, "{edge} {reverse} {count} {i}");
                }
            }
        }
    }
}

/// Une phrase traduite ne redémarre pas sa révélation au second mot récité.
#[test]
fn aligned_word_reveal() {
    let mut row: super::Row = serde_json::from_value(serde_json::json!({
        "times":[[0,100],[500,1000],[1300,1800]],"ranges":[[0,1800]],
        "styles":{"animation-0":r#"{"variant":26,"sync":"word"}"#},
        "runs":[{"words":[0,1]},{"words":[2]}]
    }))
    .unwrap();
    row.prepare_motion(&mut None, &mut Default::default())
        .unwrap();
    let pose = Pose::new([50., 75., 0., 1.]);
    for (time, expected) in [
        (50., [0.5, 0.]),
        (620., [1., 0.]),
        (1100., [1., 0.]),
        (1550., [1., 0.5]),
    ] {
        let state = State::new(&row, time, 0.);
        for (i, run) in row.runs.iter().enumerate() {
            let actual = pose.group(
                &[state.animation(0), None, None],
                "word",
                i,
                2,
                [-25., -10., 50., 20.],
                [640., 360.],
                false,
                state.reading(run).first,
                None,
            );
            assert_eq!(actual.opacity, expected[i]);
            assert_eq!(actual.matrix, pose.matrix);
        }
    }
}

/// Une frontière commune ne doit jamais allumer deux mots ou prolonger le dernier.
#[test]
fn active_word_boundaries() {
    let row: super::Row = serde_json::from_value(serde_json::json!({
        "times":[[1000,1100],[1100,1300],[1800,2000]],
        "runs":[{"words":[0]},{"words":[1]},{"words":[2]}]
    }))
    .unwrap();
    for (time, expected) in [
        (999., None),
        (1100., Some(1)),
        (1300., None),
        (1800., Some(2)),
        (2000., None),
    ] {
        let state = State::new(&row, time, 0.);
        for (i, run) in row.runs.iter().enumerate() {
            assert_eq!(
                state.reading(run).active,
                Some(i) == expected,
                "{time} / {i}"
            );
            assert_eq!(state.current_word(), expected);
        }
    }
}

/// Le filet reste continu et le numéro ne partage ni le filet ni le marqueur du dernier mot.
#[test]
fn reading_line_excludes_verse_number() {
    use super::{Level, Word};
    let word = |index, x| Word {
        index,
        x,
        width: 20.,
        tiles: vec![],
        group: index,
        group_bounds: [x, 20.],
        height: 20.,
        level: Level::rtl(),
        gap_level: Level::rtl(),
    };
    let row: super::Row = serde_json::from_value(serde_json::json!({
        "id":"arabic","times":[[0,100],[100,200]],"ranges":[[0,200]],
        "runs":[{"text":"هِيَ ","words":[0]},{"text":"تَمُورُ","words":[1]},
                {"text":" ١٦","words":[1],"verse":true}]
    }))
    .unwrap();
    let line = Line {
        words: vec![word(0, 60.), word(1, 22.), word(2, 0.)],
        ..Default::default()
    };
    let state = State::new(&row, 150., 0.);
    assert_eq!(state.line_span(&line.words, 4., true), Some([32., 52.]));
    assert_eq!(state.line_span(&line.words, 4., false), Some([20., 64.]));
    assert_eq!(state.marker(&line, 4., None), Some([20., 0., 26.]));
    assert_eq!(
        state.marker(&line, 4., Some((&[], 0., true))),
        Some([-4., 0., 50.])
    );
    assert_eq!(state.verse_neighbor(&line, 1), Some(2));
    assert!(!state.reading(&row.runs[2]).active);
    let prefix = Line {
        words: vec![word(2, 0.), word(0, 22.), word(1, 60.)],
        ..Default::default()
    };
    assert_eq!(state.verse_neighbor(&prefix, 0), None);
    assert_eq!(
        state.marker(&prefix, 4., Some((&[], 0., true))),
        Some([56., 0., 28.])
    );
    assert_eq!(state.line_span(&prefix.words, 4., false), Some([20., 64.]));

    let mut row = row;
    row.styles.insert(
        "animation-13".into(),
        serde_json::json!(r#"{"variant":0,"camera":{"rhythm":2}}"#),
    );
    row.camera = super::camera::Camera::prepare(&mut row);
    let state = State::new(&row, 150., 0.);
    let last = &line.words[1..];
    assert_eq!(state.line_span(last, 4., false), Some([-4., 50.]));
    assert_eq!(state.line_span(last, 4., true), Some([32., 14.]));
    assert_eq!(state.marker(&line, 4., None), Some([20., 0., 26.]));

    row.runs[2].verse_reveal = Some([150., 40.]);
    for (time, left) in [(150., 18.), (170., 19.), (190., 20.)] {
        let state = State::new(&row, time, 0.);
        assert_eq!(
            state.marker(&line, 4., Some((&[], 0., false))),
            Some([left, 0., 46. - left])
        );
    }

    // Deux mots liés en arabe lisent la même largeur depuis la droite, numéro facultatif.
    row.runs[0].words = vec![1];
    let state = State::new(&row, 150., 0.);
    let lines = std::slice::from_ref(&line);
    assert_eq!(
        state.underline_span(lines, 0, 0, false, 0.5),
        Some([51., 29.])
    );
    assert_eq!(state.underline_span(lines, 0, 1, false, 0.5), None);
    assert_eq!(
        state.underline_span(lines, 0, 0, true, 0.5),
        Some([40., 40.])
    );

    row.id = "en".into();
    row.runs[2].verse = false;
    row.runs[2].words = vec![0];
    let state = State::new(&row, 150., 0.);
    let split = Line {
        words: vec![word(0, 0.), word(2, 30.), word(1, 60.)],
        ..Default::default()
    };
    let lines = std::slice::from_ref(&split);
    assert_eq!(
        state.underline_span(lines, 0, 0, false, 0.75),
        Some([0., 20.])
    );
    assert_eq!(
        state.underline_span(lines, 0, 2, false, 0.75),
        Some([60., 10.])
    );
    assert_eq!(
        state.markers(&split, 0., None).collect::<Vec<_>>(),
        [[0., 0., 20.], [60., 0., 20.]]
    );
    let lines = [
        Line {
            words: vec![word(0, 0.)],
            ..Default::default()
        },
        Line {
            words: vec![word(1, 10.)],
            ..Default::default()
        },
    ];
    assert_eq!(
        state.underline_span(&lines, 1, 0, false, 0.75),
        Some([10., 10.])
    );
}
