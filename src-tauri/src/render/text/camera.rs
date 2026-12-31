//! Caméra de lecture. Les masques restent dans leur repère typographique.
use super::{Color, FrameGeometry, Instance, Layout, Point, Row, State};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Default, Deserialize)]
#[serde(default)]
pub(super) struct Camera {
    parameters: super::super::media::Parameters,
    variant: usize,
    enabled: Option<bool>,
    camera: HashMap<String, f32>,
    #[serde(skip)]
    pub(super) groups: Vec<usize>,
    #[serde(skip)]
    times: Vec<[f64; 2]>,
    /// Plans de la phrase qui reviennent au premier plan à plusieurs instants.
    #[serde(skip)]
    shared: Vec<Vec<usize>>,
}

/// Un lien relie le mot d’indice i à son prédécesseur. Une chaîne manuelle reste indivisible.
fn group_words(row: &Row, count: usize) -> (Vec<usize>, Vec<[f64; 2]>) {
    let mut ids = Vec::with_capacity(row.times.len());
    let mut times = Vec::new();
    let mut i = 0;
    while i < row.times.len() {
        let start = i;
        i += 1;
        if row.links.contains(&i) {
            while i < row.times.len() && row.links.contains(&i) {
                i += 1;
            }
        } else {
            while i < row.times.len() && i - start < count && !row.links.contains(&(i + 1)) {
                i += 1;
            }
        }
        ids.resize(i, times.len());
        times.push([row.times[start][0], row.times[i - 1][1]]);
    }
    (ids, times)
}

/// Reconstruit les plans d'une traduction non linéaire sur la seule copie de rendu.
/// Un mot partagé apparaît une fois par plan, dans l'ordre de la phrase sur ce plan.
fn translation_groups(row: &mut Row, ids: &[usize], ensemble: bool) -> Option<Vec<usize>> {
    let mut order = Vec::new();
    let mut covered = vec![false; ids.len()];
    for (i, run) in row.runs.iter().enumerate() {
        if run.verse {
            let group = run
                .words
                .last()
                .and_then(|&w| ids.get(w))
                .copied()
                .unwrap_or(0);
            order.push((group, i));
        } else if !run.text.trim().is_empty() {
            if run.words.is_empty() {
                return None;
            }
            for &w in &run.words {
                order.push((*ids.get(w)?, i));
                covered[w] = true;
            }
        }
    }
    if covered.contains(&false) {
        return None;
    }
    // Quand la phrase reste visible, chaque fragment garde son emplacement et toutes
    // ses dates de lecture. Seul le premier lien détermine son plan de départ.
    if ensemble {
        let mut group = 0;
        return Some(
            row.runs
                .iter()
                .map(|run| {
                    if let Some(&i) = run.words.first() {
                        group = ids.get(i).copied().unwrap_or(group);
                    }
                    group
                })
                .collect(),
        );
    }
    order.sort_unstable();
    order.dedup();
    let mut groups = Vec::new();
    let mut runs = Vec::new();
    for (group, i) in order {
        if !runs.is_empty() && i > 0 && row.runs[i - 1].text.trim().is_empty() {
            runs.push(row.runs[i - 1].clone());
            groups.push(group);
        }
        let mut run = row.runs[i].clone();
        run.words.retain(|&w| ids.get(w) == Some(&group));
        runs.push(run);
        groups.push(group);
    }
    row.runs = runs;
    Some(groups)
}

// Les deux poids séparent le flou des voisins de la distance au plan de lecture.
type Plane = (Point, Point, [f32; 3], [f32; 3], f32, [f32; 2], f32);

/// Plans projetés avant application des matrices aux glyphes.
pub(super) struct Projection {
    pub(super) frame: Option<Point>,
    collision_y: f32,
    planes: Vec<Option<Plane>>,
    active: usize,
    cursor: f32,
    tr: Color,
}

impl Projection {
    /// Écarte les glyphes hors champ avant le tri stable des ombres, contours et encres visibles.
    fn order(quads: &mut [Instance], depths: &[f32]) -> usize {
        if depths.len() == 1 {
            return quads.len();
        }
        let depth = |q: &Instance| depths[q[14][0] as usize];
        let mut previous = f32::INFINITY;
        let mut ordered = true;
        let mut count = 0;
        for i in 0..quads.len() {
            let z = depth(&quads[i]);
            // Conserver la géométrie des fonds de ligne, même à la première image d'une entrée.
            if z == 0. && quads[i][4][0] != 0. {
                continue;
            }
            ordered &= z <= previous;
            previous = z;
            if i != count {
                quads[count] = quads[i];
            }
            count += 1;
        }
        if !ordered {
            quads[..count].sort_by(|a, b| depth(b).total_cmp(&depth(a)));
        }
        count
    }

    /// Mesure l’écart manquant entre deux mots, dans le sens du trajet.
    fn overlap(a: &Plane, b: &Plane, dir: f32, width: f32) -> f32 {
        let (_, left, _, _, _, _, wa) = a;
        let (_, right, _, _, _, _, wb) = b;
        (*wa + *wb + width * 0.012 - dir * (right[0] - left[0])).max(0.)
    }

    /// Répartit le chevauchement entre les deux sous-titres selon la progression du trajet.
    pub(super) fn separate(&mut self, next: &mut Self, camera: &Camera, width: f32) {
        if camera.variant >= 15 || camera.get("transition", 0.) == 1. {
            return;
        }
        let (Some(Some(a)), Some(Some(b))) = (self.planes.last(), next.planes.first()) else {
            return;
        };
        let dir = if camera.get("reverse", 0.) > 0. {
            -1.
        } else {
            1.
        };
        let overlap = Self::overlap(a, b, dir, width);
        let share = (self.cursor - (self.planes.len() - 1) as f32).clamp(0., 1.);
        for (row, shift) in [(self, -share), (next, 1. - share)] {
            for (_, center, ..) in row.planes.iter_mut().flatten() {
                center[0] += dir * overlap * shift;
            }
        }
    }
}

impl Row {
    /// Seule la copie de rendu partage les repères de surbrillance. Les repères du projet restent intacts.
    pub(super) fn group_highlights(&mut self) {
        if let Some(camera) = &self.camera {
            if camera.get("groupHighlight", 0.) == 0. || !camera.by_word() {
                return;
            }
        }
        if self.camera.is_some() || !self.links.is_empty() {
            // Conserver les silences de lecture et les liens multiples des phrases assemblées.
            let count = self.camera.as_ref().map_or(1, Camera::group_size);
            let (ids, times) = group_words(self, count);
            self.times = times;
            for run in &mut self.runs {
                for index in &mut run.words {
                    if let Some(&group) = ids.get(*index) {
                        *index = group;
                    }
                }
                run.words.dedup();
            }
        }
    }
}

impl<'a> State<'a> {
    /// Prolonge seulement les scènes contiguës compatibles, dans la plage autorisée.
    pub(super) fn camera_neighbor(&mut self, atlas: &'a super::Atlas, side: usize) -> Option<Self> {
        let camera = self.r.camera.as_ref()?;
        let edge = self.r.ranges.first()?[side];
        let start = side == 0;
        let last = camera.times.len() - 1;
        let own = camera.window(if start { 0 } else { last }, start);
        if (self.time - edge).abs() > own as f64
            || self.r.styles.contains_key("preview-motion")
            || self.r.styles.contains_key(if start {
                "camera-no-prev"
            } else {
                "camera-no-next"
            })
        {
            return None;
        }
        let other = atlas
            .at(edge + if start { -1.01 } else { 1.01 })?
            .rows
            .iter()
            .find(|r| {
                r.id == self.r.id
                    && r.z == self.r.z
                    && r.sequence != self.r.sequence
                    && r.ranges
                        .first()
                        .is_some_and(|p| (p[1 - side] - edge).abs() <= 1.)
                    && r.styles.get("animation-13") == self.r.styles.get("animation-13")
            })?;
        let next = other.camera.as_ref()?;
        if camera.by_word() != next.by_word()
            || (camera.times[if start { 0 } else { last }][side] - edge).abs() > 1.
            || (next.times[if start { next.times.len() - 1 } else { 0 }][1 - side] - edge).abs()
                > 1.
        {
            return None;
        }
        let mut state = State::new(other, self.time, self.fade);
        if state.num("show-subtitles", 1.) <= 0. {
            return None;
        }
        self.edges[side] = next.window(if start { next.times.len() - 1 } else { 0 }, !start);
        state.edges[1 - side] = own;
        state.neighbor = true;
        Some(state)
    }
}
impl Camera {
    /// Échantillonne le réglage sans modifier les valeurs partagées entre images.
    fn at(&self, key: &str, default: f32, ms: f64) -> f32 {
        self.parameters.value(key, ms, self.get(key, default))
    }

    /// Taille du groupe automatique, sans couper les chaînes manuelles.
    fn group_size(&self) -> usize {
        if self.get("rhythm", 0.) as usize == 3 {
            self.get("count", 2.).clamp(2., 12.) as usize
        } else {
            1
        }
    }

    /// Lit les réglages de la scène, sans modifier la définition partagée.
    fn get(&self, key: &str, default: f32) -> f32 {
        self.camera.get(key).copied().unwrap_or(default)
    }

    /// Une correspondance manquante invalide le découpage de ce seul sous-titre.
    pub(super) fn prepare(row: &mut Row) -> Option<Self> {
        let mut scene: Self =
            serde_json::from_str(row.styles.get("animation-13")?.as_str()?).ok()?;
        if scene.enabled == Some(false) || scene.variant >= 27 || row.runs.is_empty() {
            return None;
        }
        let &[start, end] = row.ranges.first()?;
        // En mode automatique, les mots entrent du côté opposé au début de la ligne.
        if !scene.camera.contains_key("reverse") && State::new(row, start, 0.).rtl() {
            scene.camera.insert("reverse".into(), 1.);
        }
        scene.times.push([start, end]);
        let mode = scene.get("rhythm", 0.) as usize;
        if mode == 1
            || row.styles.contains_key("camera-block")
            || row.times.is_empty()
            || row
                .times
                .iter()
                .any(|&[a, b]| a >= b || a >= end || b <= start)
            || row.times.windows(2).any(|p| p[0][1] > p[1][0])
        {
            return Some(scene);
        }
        let (ids, mut times) = group_words(row, scene.group_size());
        // La caméra couvre le clip, même si les repères de récitation s'arrêtent un peu avant.
        // La mise en surbrillance, elle, garde les bornes audio d'origine.
        times[0][0] = start;
        times.last_mut().unwrap()[1] = end;
        let mut last = 0;
        let mut started = false;
        let mut groups = Vec::with_capacity(row.runs.len());
        for r in &row.runs {
            if r.verse {
                groups.push(
                    r.words
                        .last()
                        .and_then(|&i| ids.get(i))
                        .copied()
                        .unwrap_or(ids[last]),
                );
                continue;
            }
            if r.text.trim().is_empty()
                || r.font.as_deref() == Some("QPC2BSML") && r.words.is_empty()
            {
                groups.push(ids[last]);
                continue;
            }
            let Some(&first) = r.words.first() else {
                return Some(scene);
            };
            if (!started && first > 0)
                || first < last
                || first > last + 1
                || first >= ids.len()
                || r.words.iter().any(|&i| ids.get(i) != Some(&ids[first]))
            {
                break;
            }
            started = true;
            last = *r.words.last().unwrap();
            groups.push(ids[first]);
        }
        if groups.len() != row.runs.len() || !started || last + 1 != row.times.len() {
            if row.id == "arabic" || row.id.is_empty() {
                return Some(scene);
            }
            let ensemble = scene.ensemble();
            let Some(mut reordered) = translation_groups(row, &ids, ensemble) else {
                return Some(scene);
            };
            if ensemble {
                for (run, plane) in row.runs.iter().zip(&mut reordered) {
                    if run.words.len() < 2 {
                        continue;
                    }
                    let mut links: Vec<_> = run
                        .words
                        .iter()
                        .filter_map(|&w| ids.get(w).copied())
                        .collect();
                    links.sort_unstable();
                    links.dedup();
                    if links.len() > 1 {
                        let offset = scene
                            .shared
                            .iter()
                            .position(|v| *v == links)
                            .unwrap_or_else(|| {
                                scene.shared.push(links);
                                scene.shared.len() - 1
                            });
                        *plane = times.len() + offset;
                    }
                }
            }
            groups = reordered;
        }
        scene.groups = groups;
        scene.times = times;
        Some(scene)
    }

    /// Les fonds continus ne peuvent pas relier des mots placés sur des plans distincts.
    pub(super) fn by_word(&self) -> bool {
        !self.groups.is_empty()
    }

    /// Ces trajets assemblent les plans à leur emplacement dans la phrase complète.
    pub(super) fn ensemble(&self) -> bool {
        matches!(self.variant, 21..=23) && self.get("transition", 0.) != 1.
    }

    /// Index du panneau associé au fragment déjà façonné.
    pub(super) fn group(&self, index: usize) -> usize {
        self.groups.get(index).copied().unwrap_or(0)
    }

    /// Un mot partagé conserve son point d'assemblage et remonte à chaque lecture.
    fn plane_position(&self, index: usize, cursor: f32) -> (usize, f32) {
        if index < self.times.len() {
            return (index, index as f32 - cursor);
        }
        let links = &self.shared[index - self.times.len()];
        let distance = links
            .iter()
            .map(|&i| (i as f32 - cursor).abs())
            .fold(f32::MAX, f32::min);
        (links[0], distance)
    }

    /// La part de trajet dans une unité respecte sa durée et son palier de lecture.
    fn window(&self, index: usize, arrival: bool) -> f32 {
        let [a, b] = self.times[index];
        let duration = (b - a).max(1.) as f32;
        let travel = if self.get("relative", 0.) > 0. {
            duration * self.get("ratio", 25.) * 0.01
        } else {
            self.get("travel", 640.)
        };
        let portion = self.get(if arrival { "persist" } else { "anticipate" }, 50.) * 0.01;
        (travel * portion).min(duration * (1. - self.get("hold", 10.) / 100.) * 0.5)
    }

    /// Une frontière utilise la même courbe des deux côtés, même après une recherche directe.
    fn position(&self, time: f64, edges: Point) -> (usize, f32) {
        let i = self
            .times
            .partition_point(|p| p[0] <= time)
            .saturating_sub(1);
        let phase = |at: f64, before: f32, after: f32| {
            let span = before + after;
            if span <= 0. {
                return if time < at { 0. } else { 1. };
            }
            let x = (((time - at) as f32 + before) / span).clamp(0., 1.);
            // Sur les mots brefs, limiter le pic de vitesse au milieu du trajet.
            let ease = self.at("ease", 90., time) * 0.01 * (span / 240.).min(1.);
            x + (x * x * (3. - 2. * x) - x) * ease
        };
        let [a, b] = self.times[i];
        let before = if i == 0 {
            edges[0]
        } else {
            self.window(i - 1, false)
        };
        let enter = phase(a, before, self.window(i, true));
        let leave = match self.times.get(i + 1) {
            Some(next) => phase(next[0], self.window(i, false), self.window(i + 1, true)),
            None => phase(b, self.window(i, false), edges[1]),
        };
        (i, i as f32 + (enter - 1.) + leave)
    }

    /// Pose relative de chaque panneau dans le repère de la caméra (x, y, z, lacet).
    fn pose(&self, i: f32, eye: f32, t: f32) -> Color {
        let d = i - eye;
        let p = |k, v| self.at(k, v, t as f64 * 1000.) / 100.;
        let radius = p("radius", 100.);
        let angle = self.at("angle", 26., t as f64 * 1000.).to_radians();
        let gap = p("gap", 42.);
        let rise = p("rise", 8.);
        let depth = p("depth", 38.);
        let bend = p("bend", 35.);
        let wave = |v: f32| (v * 1.35).sin();
        let seed = self.get("seed", 17.);
        let random = |v: f32, n: f32| {
            let hash = |j: f32| {
                ((j * 31.73 + seed * 3.17 + n * 17.21).sin() * 4375.71)
                    .fract()
                    .abs()
                    - 0.5
            };
            let f = v - v.floor();
            hash(v.floor()) + (hash(v.ceil()) - hash(v.floor())) * f * f * (3. - 2. * f)
        };
        match self.variant {
            0 => {
                let a = d
                    * (angle + std::f32::consts::TAU / self.get("positions", 14.)
                        - 26_f32.to_radians());
                [
                    radius * a.sin(),
                    rise * (i.sin() - eye.sin()),
                    radius * a.cos(),
                    -a,
                ]
            }
            1 => [
                p("offset", 24.) * (wave(i) - wave(eye)) + d * p("vanish", 12.),
                rise * d,
                1. + d * depth,
                0.,
            ],
            2 => {
                let a = d * (angle + 0.38);
                let mut x = radius * a.sin() * 0.55;
                let mut y = -d * rise;
                if self.get("axis", 0.) > 0. {
                    std::mem::swap(&mut x, &mut y);
                }
                [x, y, 1. + radius * (1. - a.cos()), -a * 0.52]
            }
            3 => {
                let jitter = |n| random(i, n) - random(eye, n);
                [
                    gap * d * 0.72 + jitter(1.) * p("spread", 25.),
                    rise * jitter(2.) + p("float", 4.) * (t * 1.3 + i).sin(),
                    1. + depth * jitter(3.) + 0.14 * d.abs(),
                    0.28 * jitter(4.),
                ]
            }
            4 => {
                let cols = self.get("columns", 3.);
                let grid = |v: f32| {
                    let row = (v / cols).floor();
                    let col = v.rem_euclid(cols);
                    if row.rem_euclid(2.) < 1. {
                        col
                    } else {
                        cols - 1. - col
                    }
                };
                let k = eye.floor();
                let dx = grid(i) - grid(k) - (eye - k) * (grid(k + 1.) - grid(k));
                let dy = (i / cols).floor()
                    - (k / cols).floor()
                    - (eye - k) * (((k + 1.) / cols).floor() - (k / cols).floor());
                [
                    gap * dx,
                    rise * dy * 2.6 * gap / 0.42,
                    1. + bend * dx * dx * 0.25,
                    -bend * dx,
                ]
            }
            5 => [
                gap * d * angle.cos(),
                -rise * d * 2.,
                1. + depth * d * 0.72,
                angle * 0.6,
            ],
            6 => {
                let step = |n| (random(i, n) - random(eye, n)) * p("spread", 25.);
                let dx = gap * d + step(1.);
                let dy = step(2.);
                let dz = depth * (random(i, 3.) - random(eye, 3.));
                let k = (p("limit", 60.) / (dx * dx + dy * dy + dz * dz).sqrt().max(0.01)).min(1.);
                [dx * k, dy * k, 1. + dz * k, step(4.)]
            }
            7 => {
                let arc = |v: f32| (v * std::f32::consts::TAU / self.get("points", 6.)).sin();
                let dx = arc(i) - arc(eye);
                [
                    gap * d + bend * dx * 0.5,
                    rise * dx,
                    1. + bend * (arc(i + 1.) - arc(eye + 1.)),
                    -bend * dx,
                ]
            }
            8 => [
                d * gap,
                0.,
                1. + depth * (1. - (d * 1.57).cos()),
                -angle * (i * std::f32::consts::PI).cos() - d * 0.25,
            ],
            9 => {
                let page = |v: f32| (v * std::f32::consts::PI).cos();
                [
                    gap * (page(i) - page(eye)) * 0.5,
                    0.,
                    1. + 0.5 * d.abs(),
                    angle * page(i),
                ]
            }
            10 => {
                let a = d * (angle + 0.33);
                [
                    radius * a.sin() * 0.65,
                    0.,
                    1. + radius * (1. - a.cos()) * 0.65,
                    a,
                ]
            }
            11 => [
                gap * d,
                rise * 1.9 * (wave(i) - wave(eye)),
                1. + depth * 0.5 * (i.cos() - eye.cos()),
                bend * wave(i),
            ],
            12 => [
                gap * d * 0.69 + 0.05 * (t * 0.7).sin(),
                rise * (wave(i) - wave(eye)),
                1. + depth * (1. - (d * 2.).cos()),
                0.,
            ],
            13 => {
                let a = d * angle;
                [
                    radius * a.sin(),
                    rise * a.sin(),
                    1. + radius * bend * (1. - a.cos()),
                    -a * 0.7,
                ]
            }
            _ => [gap * d * 0.74, 0., 1. + depth * d.abs() * 1.8, 0.],
        }
    }

    /// Déplacement signé par rapport au plan de lecture. À -1 le mot franchit l'objectif.
    fn flight(&self, index: usize, delta: f32, time: f32, range: [f64; 2], dir: f32) -> Color {
        let p = |key, value| self.at(key, value, time as f64 * 1000.) * 0.01;
        let reverse = self.get("backwards", 0.) > 0.;
        let mut d = if reverse { -delta } else { delta };
        let i = index as f32;
        let seed = i * 2.39996 + self.get("seed", 17.);
        let gap = p("gap", 42.);
        let rise = p("rise", 8.);
        let angle = self.at("angle", 26., time as f64 * 1000.).to_radians();
        // La ligne complète se forme ou se disperse en cascade, même sans minutage par mot.
        if matches!(self.variant, 22 | 23) {
            let duration = (range[1] - range[0]).max(1.) as f32;
            let enter = (self.variant == 22) != reverse;
            let elapsed = if enter {
                time * 1000. - range[0] as f32
            } else {
                range[1] as f32 - time * 1000.
            };
            let travel = if self.get("relative", 0.) > 0. {
                duration * p("ratio", 25.)
            } else {
                self.get("travel", 640.)
            };
            let window = travel.min(duration * (1. - p("hold", 10.))).max(1.);
            let offset = 0.42 * i / self.times.len() as f32;
            let t = (1. - (elapsed / window - offset) / (1. - offset)).clamp(0., 1.);
            d = t * (1. + p("ease", 90.) * (t * (3. - 2. * t) - 1.));
        }
        let incoming = d >= 0.;
        let side = d.signum() * dir;
        let n = d.abs().min(1.);
        let t = n * n;
        let mut path = match self.variant {
            15 => [0., rise * n, if incoming { 8. * t } else { 0.6 * t }, 0.],
            16 => [
                0.,
                0.,
                if incoming { -1.35 * n } else { 1.4 * t },
                angle * n * dir,
            ],
            17 => [
                gap * d * 0.18,
                0.,
                if incoming {
                    3.8 * t * d.max(1.)
                } else {
                    -1.4 * n
                },
                0.,
            ],
            18 => [0., -rise * n, if incoming { 0.45 * t } else { 9. * t }, 0.],
            19 => [
                gap * side * n,
                0.,
                if incoming { 2.6 * t } else { -1.3 * n },
                angle * side * n,
            ],
            20 => {
                let arc = seed + angle * 5. * n;
                let radius = p("radius", 100.) * t;
                [
                    radius * arc.cos(),
                    if incoming {
                        radius * arc.sin()
                    } else {
                        -radius * 0.8
                    },
                    if incoming {
                        11. * t * d.max(1.)
                    } else {
                        -1.6 * n
                    },
                    0.,
                ]
            }
            21 => {
                let wave = (d * 1.65).sin();
                [
                    0.,
                    rise * wave,
                    p("bend", 35.) * (1. - (d * 1.65).cos()),
                    0.12 * wave,
                ]
            }
            22 | 23 => {
                let spread = p("spread", 25.) * n;
                let z = if self.variant == 23 && seed.cos() < 0. {
                    -1.45
                } else {
                    3. + 2. * seed.sin()
                };
                [
                    spread * seed.cos() * dir,
                    spread * seed.sin(),
                    z * n,
                    seed.sin() * n,
                ]
            }
            24 => [
                gap * d * 0.65,
                0.,
                if incoming { 3. * t } else { -1.15 * t },
                angle * side * n * 1.6,
            ],
            25 => [
                gap * d * 0.5,
                -rise * d * 2.,
                if incoming { 2. * d } else { -1.2 * n },
                0.,
            ],
            26 => [0., 0., 0.48 * t, 0.],
            _ => {
                let z = match self.variant {
                    1 if !incoming => -1.55 * n,
                    2 => d * 0.7,
                    3 | 6 => n * (0.75 + 0.45 * seed.sin() + 0.08 * (time + seed).sin()),
                    7 => n * (0.65 + 0.4 * (i + time).sin()),
                    11 => 0.52 * (d * 1.55).sin(),
                    _ => n * 0.95,
                };
                [0., 0., z * p("zTravel", 0.), 0.]
            }
        };
        let weight = p("strength", 80.) / 0.8;
        let entry = match self.variant {
            22 | 23 => (self.variant == 22) != reverse,
            _ => delta >= 0.,
        };
        let extent = p(if entry { "entryDepth" } else { "exitDepth" }, 100.);
        path[2] *= extent;
        if self.variant == 26 {
            let breath = p("float", 4.) * (1.65 * time).sin();
            path[2] += if reverse { -breath } else { breath };
        }
        path[2] *= p("spacingZ", 100.);
        path = path.map(|x| x * weight);
        if self.get("crossing", 1.) == 0. {
            path[2] = path[2].max(-0.65);
        }
        path
    }

    /// Évalue le trajet au temps absolu et compose la perspective avec chaque matrice locale.
    pub(super) fn project(
        &self,
        s: &State,
        layout: &Layout,
        size: Point,
        band: Point,
        collision_y: f32,
        tr: Color,
        out: &mut Vec<Instance>,
        start: usize,
    ) -> Projection {
        let quads = &mut out[start..];
        let [w, h] = size;
        let room = (band[1] - band[0]).max(1.);
        let [cx, cy, _, _] = tr;
        let get = |k, d| self.at(k, d, s.time);
        let (active, cursor) = self.position(s.time, s.edges);
        let mode = get("transition", 0.) as u8;
        let time = s.time as f32 * 0.001;
        let base = s.r.sequence as f32;
        let dir = if get("reverse", 0.) > 0. { -1. } else { 1. };
        let drift = get("drift", 3.) * 0.01 * (time * 1.7).sin();
        let outside = (-cursor)
            .max(cursor - (self.times.len() - 1) as f32)
            .max(0.);
        let extra = |past: bool| {
            if get("opacity", 35.) == 0. {
                return 0.;
            }
            // Le fondu seul superpose les mots au centre, sans déplacement entre les plans.
            let count = get("neighbors", if mode == 1 { 0. } else { 2. });
            let legacy = get(if past { "past" } else { "future" }, 1.) * count;
            get(if past { "previous" } else { "following" }, legacy)
        };
        let mut boxes =
            vec![[f32::MAX, f32::MAX, f32::MIN, f32::MIN]; self.times.len() + self.shared.len()];
        // Seuls les glyphes déterminent le pivot et le zoom. Les décors, les halos
        // et les ombres peuvent changer à chaque image sans déplacer le texte.
        let pinned = s.madd().is_some_and(|a| a.madd_fixed != Some(false));
        for line in &layout.lines {
            for word in &line.words {
                let bounds = &mut boxes[self.group(word.index)];
                for tile in &word.tiles {
                    if tile.width <= 0. {
                        continue;
                    }
                    // En mode fixe, cadrer le mot achevé, même avant sa révélation.
                    let x = word.x + tile.origin[0] - if pinned { tile.remaining } else { 0. };
                    let y = line.y + tile.origin[1];
                    bounds[0] = bounds[0].min(x);
                    bounds[1] = bounds[1].min(y);
                    bounds[2] = bounds[2].max(x + tile.width);
                    bounds[3] = bounds[3].max(y + tile.area[3] / tile.mask_scale);
                }
            }
        }
        let focal = 0.5 / (get("fov", 64.).to_radians() * 0.5).tan();
        let previous = extra(true);
        let following = extra(false);
        let strength = get("strength", 80.) * 0.01;
        let margin = get("margin", 7.) * 0.01;
        let safe = get("fit", 1.) != 0.;
        let scale_limit = s.scale().abs().max(0.01);
        let (pitch_sin, pitch_cos) = get("tilt", 0.).to_radians().sin_cos();
        let (sn, cs) = get("roll", 0.).to_radians().sin_cos();
        let yaw_offset = get("yaw", 0.).to_radians();
        let mut planes = vec![None; boxes.len()];
        let mut depths = vec![0.; boxes.len()];
        let spatial = self.variant >= 15 && mode != 1;
        let ensemble = self.ensemble();
        // Cadrer la phrase assemblée une seule fois. Une contrainte par mot déforme
        // l'espacement et laisse sortir les deux extrémités lors d'un zoom.
        let frame = (ensemble && safe).then(|| {
            boxes
                .iter()
                .fold([f32::MAX, f32::MAX, f32::MIN, f32::MIN], |b, p| {
                    [
                        b[0].min(p[0]),
                        b[1].min(p[1]),
                        b[2].max(p[2]),
                        b[3].max(p[3]),
                    ]
                })
        });
        let flight = spatial || (mode != 1 && get("zTravel", 0.) > 0.);
        for (index, [l, top, r, bottom]) in boxes.into_iter().enumerate() {
            let (origin, delta) = self.plane_position(index, cursor);
            let n = delta.abs();
            let neighbors = if delta < 0. { previous } else { following };
            let mut background = (neighbors + 1. - n).clamp(0., 1.) * (1. - outside);
            if neighbors == 0. {
                background = 0.;
            }
            if self.variant == 0 {
                background *= (get("positions", 14.) * 0.5 - n).clamp(0., 1.);
            }
            if l >= r || (!ensemble && n >= 1. && background <= 0.) {
                continue;
            }
            let amount = n.min(1.);
            let [a, b] = self.times[origin];
            let comfort = ((b - a) as f32 / 380.).clamp(0., 1.);
            let travel = if mode == 1 { 0.12 } else { 0.4 + 0.6 * comfort };
            let target = dir * (base + origin as f32);
            let eye = target - dir * (delta * travel + drift) * strength;
            let [dx_world, dy_world, dz, turn] = if flight {
                self.flight(origin, delta, time, s.r.ranges[0], dir)
            } else {
                [0.; 4]
            };
            let distance = 1. + dz;
            if distance <= 0. {
                continue;
            }
            let [x, y, z, yaw] = if spatial {
                [drift * strength * 0.18, 0., 1., turn]
            } else {
                self.pose(target, eye, time)
            };
            let z = z + get("distance", 0.) * 0.01;
            background *= ((z - 0.24) * 3.).clamp(0., 1.) * (yaw.cos() * 4.).clamp(0., 1.);
            let z = z.max(0.52);
            let yaw = yaw.clamp(-1.1, 1.1);
            let px = (l + r) * 0.5;
            let py = (top + bottom) * 0.5;
            let [l, top, r, bottom] = frame.unwrap_or([l, top, r, bottom]);
            let zoom = if ensemble {
                1.25
            } else if self.groups.is_empty() {
                1.15
            } else {
                1.8
            };
            let k = focal / z;
            let mut scale = k * zoom * get("size", 100.) * 0.01;
            let depth = if ensemble { 0. } else { amount * background };
            scale *= 1. + (get("small", 65.) * 0.01 - 1.) * depth;
            // Dans le tunnel, le plan suivant émerge du point de fuite.
            let tunnel = self.variant == 1 && delta > 0. && mode != 1;
            if tunnel {
                scale *= 1. - amount * amount * (1. - background);
            }
            if safe {
                scale = scale.min(
                    (1. - 2. * margin) * (w / (r - l)).min(h * 0.68 / (bottom - top)) / scale_limit,
                );
            }
            let (yaw_sin, yaw_cos) = (yaw + yaw_offset).clamp(-1.15, 1.15).sin_cos();
            let mut u = [yaw_cos, 0., -yaw_sin];
            let mut v = [yaw_sin * pitch_sin, pitch_cos, yaw_cos * pitch_sin];
            for vec in [&mut u, &mut v] {
                let [x, y, z] = *vec;
                *vec = [
                    scale * (cs * x - sn * y),
                    scale * (sn * x + cs * y),
                    scale * z / (w * focal),
                ];
            }
            let mut sx = cx + w * ((x - get("cameraX", 0.) / 100.) * k + get("x", 0.) / 100.);
            let mut sy = cy + w * (y - get("cameraY", 0.) / 100.) * k + h * get("y", 0.) / 100.;
            let span = |j: usize| {
                (u[j] * tr[2] + v[j] * tr[3]).abs() * (r - l)
                    + (v[j] * tr[2] - u[j] * tr[3]).abs() * (bottom - top)
            };
            let fit = if safe {
                ((1. - 2. * margin) / ((span(0) / w).max(span(1) / room) + 0.5 * span(2)).max(0.01))
                    .min(1.)
            } else {
                1.
            };
            let near = (1. - 0.5 * span(2) * fit).max(0.01);
            let half = span(0) * 0.5 * fit / near;
            let dx = (half + w * margin).min(w * 0.5);
            let dy = (span(1) * 0.5 * fit / near + room * margin).min(room * 0.5);
            for j in 0..3 {
                u[j] *= fit;
                v[j] *= fit;
            }
            if safe {
                let framed = sx.clamp(dx, (w - dx).max(dx));
                sx = framed + (sx - framed) * depth;
                sy = sy.clamp(band[0] + dy, (band[1] - dy).max(band[0] + dy));
            }
            // Les voisins restent dans leur scène. Seuls les plans isolés sortent par le bord.
            if !spatial && mode != 1 && neighbors == 0. {
                let side = (dir * delta).signum();
                let clearance = (half + w * 0.025) * (2. * amount).min(1.);
                let offset = ((sx - cx) * side).max(clearance);
                sx += (cx + side * offset - sx) * (amount * 4.).min(1.);
                if !tunnel {
                    let end = if side > 0. { w + half + 2. } else { -half - 2. };
                    sx += (end - sx) * amount * amount;
                }
            }
            let distant = get("opacity", 35.) * 0.01 / n.max(1.).powf(get("falloff", 100.) * 0.01);
            let fade = if mode == 0 {
                0.
            } else {
                let x =
                    (0.5 + (amount - 0.5) * 100. / get("fadeDuration", 100.).max(1.)).clamp(0., 1.);
                (x * x * (3. - 2. * x)).powf(100. / get("fadeIntensity", 100.).max(1.))
            };
            let dim = if mode == 0 { amount } else { fade };
            let alpha = if neighbors > 0. {
                1. - dim + background * dim * distant
            } else {
                1. - fade
            };
            let mut alpha = alpha;
            let mut defocus = 0.;
            if flight {
                // Ajuster la taille de lecture avant le trajet pour laisser un mot franchir le cadre.
                let magnify = 1. / distance.max(0.13);
                let near = (distance / 0.48).min(1.);
                let far = dz.max(0.) / (1. + dz.max(0.));
                let opacity =
                    near * near * (3. - 2. * near) * (1. - far * get("depthFade", 65.) * 0.01);
                defocus = far.max(1. - near);
                if ensemble {
                    // Conserver les emplacements du texte façonné, notamment l'ordre des mots arabes.
                    let (x, y) = if frame.is_some() {
                        (px - (l + r) * 0.5, py - (top + bottom) * 0.5)
                    } else {
                        (px, py)
                    };
                    let dx = x * tr[2] - y * tr[3];
                    let dy = y * tr[2] + x * tr[3];
                    sx += dx * u[0] + dy * v[0];
                    sy += dx * u[1] + dy * v[1];
                    alpha = (1. - outside).clamp(0., 1.);
                    if self.variant == 21 {
                        // Atténuer les plans voisins qui croisent la ligne de lecture.
                        alpha *= 1. - amount * amount * (3. - 2. * amount) * (1. - distant.min(1.));
                    }
                } else if spatial {
                    let fade = (amount * amount * (3. - 2. * amount)).max(fade);
                    alpha = 1. - fade;
                    if matches!(self.variant, 17 | 20 | 25) {
                        alpha += fade * background * distant;
                    }
                }
                alpha *= opacity;
                sx = cx + (sx - cx + w * k * dx_world) * magnify;
                sy = cy + (sy - cy + w * k * dy_world) * magnify;
                for axis in [&mut u, &mut v] {
                    axis[0] *= magnify;
                    axis[1] *= magnify;
                }
            }
            depths[index] = if flight { z * distance } else { z + n };
            planes[index] = Some(([px, py], [sx, sy], u, v, alpha, [depth, defocus], half));
        }
        // Écarter uniquement les plans qui se chevauchent, depuis le point de lecture vers les bords.
        // Le mur, le livre et la spirale verticale ne suivent pas un ordre horizontal.
        if !spatial
            && mode != 1
            && !matches!(self.variant, 4 | 9)
            && !(self.variant == 2 && get("axis", 0.) > 0.)
            && (previous > 0. || following > 0.)
        {
            let center = (cursor.floor() as usize).min(planes.len() - 1);
            for i in (center..planes.len() - 1).chain((0..center).rev()) {
                let (left, right) = planes.split_at_mut(i + 1);
                let (Some(a), Some(b)) = (&mut left[i], &mut right[0]) else {
                    continue;
                };
                let overlap = Projection::overlap(a, b, dir, w);
                let (_, a, ..) = a;
                let (_, b, ..) = b;
                let share = (cursor - i as f32).clamp(0., 1.);
                a[0] -= dir * overlap * share;
                b[0] += dir * overlap * (1. - share);
            }
        }
        let visible = Projection::order(quads, &depths);
        out.truncate(start + visible);
        Projection {
            frame: None,
            collision_y,
            planes,
            active,
            cursor,
            tr,
        }
    }

    /// Utilise les positions finales pour le dessin et la sélection dans l’aperçu.
    pub(super) fn apply(
        &self,
        s: &State,
        projection: Projection,
        quads: &mut [Instance],
        mut frame: Option<&mut FrameGeometry>,
    ) {
        let Projection {
            planes,
            active,
            tr,
            frame: layout,
            collision_y,
            cursor,
        } = projection;
        let [cx, cy, _, _] = tr;
        let blur = self.at("blur", 1.3, s.time);
        let focus = self.at("focusBlur", 1.5, s.time);
        let light = self.at("light", 100., s.time) * 0.01;
        let warmth = self.at("warmth", 0., s.time) * 0.01;
        let lighting = [1. + warmth, 1., 1. - warmth].map(|bias| light * bias - 1.);
        let mut hit = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for q in quads {
            let index = q[14][0] as usize;
            let edit = q[14][1];
            if q[14][2] != 0. {
                // Fond du mot actif, y compris pendant le passage au groupe suivant.
                let t = (1. - self.plane_position(index, cursor).1.abs()).max(0.);
                q[3][3] *= t * t * (3. - 2. * t);
            }
            q[14] = [0.; 4];
            let Some(([px, py], [sx, sy], u, v, alpha, [depth, defocus], _)) = planes[index] else {
                q[3][3] = 0.;
                continue;
            };
            let [tx, ty, aa, bb] = q[2];
            let cc = q[6][0] - bb;
            let dd = q[6][1] + aa;
            let map = |x: f32, y: f32| {
                let dz = u[2] * x + v[2] * y;
                [
                    u[0] * x + v[0] * y + sx * dz,
                    u[1] * x + v[1] * y + sy * dz,
                    dz,
                ]
            };
            let [ax, ay, az] = map(aa, bb);
            let [bx, by, bz] = map(cc, dd);
            let [ox, oy, oz] = map(
                tx - cx - tr[2] * px + tr[3] * py,
                ty - cy - tr[3] * px - tr[2] * py,
            );
            // Normalisation autour du mot, même si sa position initiale est loin du centre.
            let f = 1. / (1. + oz + az * px + bz * py).max(0.01);
            q[2] = [(sx + ox) * f, (sy + oy) * f, ax * f, ay * f];
            q[6][0] = (bx + ay) * f;
            q[6][1] = (by - ax) * f;
            q[14] = [px, py, az * f, bz * f];
            q[3][3] *= alpha;
            if q[4][0] > 0. {
                q[4][1] += (blur * depth).max(focus * defocus);
            }
            for (channel, delta) in q[3][..3].iter_mut().zip(lighting) {
                *channel *= 1. + delta * (1. - depth.max(defocus));
            }
            if edit < 0. && q[3][3] > 0. {
                if let (Some(frame), Some(key)) =
                    (frame.as_deref_mut(), &s.r.runs[(-edit) as usize - 1].edit)
                {
                    frame.project_word(key, &s.r.id, q);
                }
            }
            if !s.neighbor
                && (layout.is_none() || q[3][3] > 0.)
                && (index == active
                    || index >= self.times.len()
                        && self
                            .shared
                            .get(index - self.times.len())
                            .is_some_and(|links| links.contains(&active)))
            {
                if frame.is_some() {
                    for x in [q[0][0], q[0][0] + q[0][2]] {
                        for y in [q[0][1], q[0][1] + q[0][3]] {
                            let denom = (1. + oz + az * x + bz * y).max(0.01);
                            let p = [
                                (sx + ox + ax * x + bx * y) / denom,
                                (sy + oy + ay * x + by * y) / denom,
                            ];
                            for j in 0..2 {
                                hit[j] = hit[j].min(p[j]);
                                hit[j + 2] = hit[j + 2].max(p[j]);
                            }
                        }
                    }
                }
            }
        }
        if let Some(frame) = frame {
            if hit[0] < hit[2] {
                // Les poignées suivent la boîte du sous-titre, le clic suit l'encre visible.
                let rect = [0., 0., hit[2] - hit[0], hit[3] - hit[1]];
                let bounds = layout.map_or(rect, |[w, h]| {
                    [cx - hit[0] - w * 0.5, cy - hit[1] - h * 0.5, w, h]
                });
                frame.push(
                    &s.r.id,
                    [1., 0., 0., 1., hit[0], hit[1]],
                    bounds,
                    rect,
                    None,
                    collision_y,
                    None,
                    None,
                    1.,
                );
            }
        }
    }
}

/// Le tri conserve les couches de même profondeur et la géométrie des fonds hors champ.
#[test]
fn camera_visible_order() {
    let mut quads = [1., 2., 0., 3., 2., 1., 0.].map(|group| {
        let mut q = [[0.; 4]; 15];
        q[14][0] = group;
        q[4][0] = 1.;
        q
    });
    quads[6][4][0] = 0.;
    for (i, q) in quads.iter_mut().enumerate() {
        q[0][0] = i as f32;
    }
    let depths = [0., 1., 2., 1.];
    let count = Projection::order(&mut quads, &depths);
    assert_eq!(count, 6);
    assert_eq!(Projection::order(&mut quads[..count], &depths), count);
    let indices: Vec<_> = quads[..count].iter().map(|q| q[0][0]).collect();
    assert_eq!(indices, [1., 4., 0., 3., 5., 6.]);
}

/// Deux mots de largeurs différentes peuvent se croiser sans se superposer à la coupe.
#[test]
fn camera_caption_spacing() {
    let mut camera = Camera::default();
    for dir in [1., -1.] {
        camera
            .camera
            .insert("reverse".into(), if dir < 0. { 1. } else { 0. });
        let mut left = Projection {
            frame: None,
            collision_y: 0.,
            planes: vec![Some((
                [0.; 2],
                [500., 0.],
                [0.; 3],
                [0.; 3],
                1.,
                [0.; 2],
                160.,
            ))],
            active: 0,
            cursor: 0.25,
            tr: [0.; 4],
        };
        let mut right = Projection {
            planes: vec![Some((
                [0.; 2],
                [500., 0.],
                [0.; 3],
                [0.; 3],
                1.,
                [0.; 2],
                80.,
            ))],
            ..left
        };
        left.separate(&mut right, &camera, 1000.);
        assert_eq!(left.planes[0].unwrap().1[0], 500. - dir * 63.);
        assert_eq!(right.planes[0].unwrap().1[0], 500. + dir * 189.);
    }
}

/// Le sens automatique suit le paragraphe, sauf si la scène impose un trajet.
#[test]
fn camera_direction() {
    use serde_json::json;
    for (id, speech, rtl, expected) in [
        ("arabic", false, false, 1.),
        ("arabic", true, false, 0.),
        ("translation", false, true, 1.),
        ("translation", false, false, 0.),
    ] {
        let mut row: Row = serde_json::from_value(json!({
            "id": id, "ranges": [[0, 800]], "runs": [{"text": "1"}],
            "styles": {"speech": speech, "text-direction": rtl}
        }))
        .unwrap();
        for variant in 0..27 {
            for reverse in [None, Some(0.), Some(1.)] {
                let mut scene = json!({"variant": variant});
                if let Some(value) = reverse {
                    scene["camera"]["reverse"] = json!(value);
                }
                row.styles
                    .insert("animation-13".into(), json!(scene.to_string()));
                let camera = Camera::prepare(&mut row).unwrap();
                assert_eq!(camera.get("reverse", 0.), reverse.unwrap_or(expected));
            }
        }
    }
}

/// Les occurrences répétées et le groupe incomplet restent distincts. Un chevauchement force le bloc.
#[test]
fn camera_timing() {
    use serde_json::json;
    let mut row:Row=serde_json::from_value(json!({"ranges":[[0,800]],"styles":{"animation-13":r#"{"variant":0,"camera":{"rhythm":3,"count":2}}"#},
        "times":[[0,200],[200,205],[250,800]],"runs":[{"text":"رب","words":[0]},{"text":"رب","words":[1]},{"text":"رب","words":[2]},{"text":"٣","verse":true}]})).unwrap();
    let scene = Camera::prepare(&mut row).unwrap();
    assert_eq!(scene.groups, [0, 0, 1, 1]);
    assert_eq!(scene.times, [[0., 205.], [250., 800.]]);
    row.times[0][0] = 45.;
    row.times[2][1] = 770.;
    row.camera = Camera::prepare(&mut row);
    let scene = row.camera.as_mut().unwrap();
    assert_eq!(scene.times, [[0., 205.], [250., 800.]]);
    scene.camera.insert("groupHighlight".into(), 1.);
    row.times[1][0] = 100.;
    assert!(Camera::prepare(&mut row).unwrap().groups.is_empty());
    row.times[1][0] = 200.;
    row.runs[1].words.clear();
    assert!(Camera::prepare(&mut row).unwrap().groups.is_empty());
    row.runs[1].words.push(1);
    row.group_highlights();
    assert_eq!(row.times, [[45., 205.], [250., 770.]]);
}

/// Un même mot peut servir dans deux plans sans être répété à l'intérieur d'un groupe lié.
#[test]
fn translation_reading_groups() {
    use serde_json::json;
    let data = json!({
        "id":"en","subtitle":true,"ranges":[[0,900]],
        "times":[[0,300],[300,600],[600,900]],
        "runs":[{"text":"a","words":[0]},{"text":" "},{"text":"b","words":[1,2],"edit":"keep"},
                {"text":" "},{"text":"c","words":[0]}],
        "styles":{"animation-13":r#"{"variant":2,"camera":{"rhythm":2}}"#}
    });
    let mut row: Row = serde_json::from_value(data.clone()).unwrap();
    let camera = Camera::prepare(&mut row).unwrap();
    assert_eq!(camera.groups, [0, 0, 0, 1, 1, 2, 2]);
    assert_eq!(
        row.runs.iter().map(|r| r.text.as_str()).collect::<String>(),
        "a c b b"
    );
    assert_eq!(row.runs[4].words, [1]);
    assert_eq!(row.runs[6].words, [2]);
    assert_eq!(row.runs[6].edit, row.runs[4].edit);
    for variant in 21..=23 {
        let mut row: Row = serde_json::from_value(data.clone()).unwrap();
        let animation = json!({"variant":variant,"camera":{"rhythm":2,"groupHighlight":1}});
        row.styles
            .insert("animation-13".into(), json!(animation.to_string()));
        row.camera = Camera::prepare(&mut row);
        let camera = row.camera.as_ref().unwrap();
        assert!(camera.by_word());
        let shared = camera.group(2);
        assert_eq!(camera.plane_position(shared, 1.), (1, 0.));
        assert_eq!(camera.plane_position(shared, 2.), (1, 0.));
        assert_eq!(camera.plane_position(shared, 1.5), (1, 0.5));
        row.group_highlights();
        assert_eq!(
            row.runs.iter().map(|r| r.text.as_str()).collect::<String>(),
            "a b c"
        );
        assert_eq!(row.runs[2].words, [1, 2]);
    }
    let mut row: Row = serde_json::from_value(data.clone()).unwrap();
    row.links = vec![1, 2];
    assert_eq!(Camera::prepare(&mut row).unwrap().groups, [0; 5]);
    assert_eq!(row.runs.len(), 5);
    let mut row: Row = serde_json::from_value(data).unwrap();
    row.runs[2].words.clear();
    assert!(!Camera::prepare(&mut row).unwrap().by_word());
    assert_eq!(row.runs.len(), 5);
}

/// Les liens priment sur les groupes automatiques et restent indépendants de la surbrillance.
#[test]
fn camera_links_and_continuity() {
    use serde_json::json;
    let mut row: Row = serde_json::from_value(json!({
        "subtitle":true,"ranges":[[0,800]],"links":[1,3],
        "times":[[0,150],[150,205],[205,300],[300,780],[780,800]],
        "runs":(0..5).map(|i|json!({"text":"رب","words":[i]})).collect::<Vec<_>>(),
        "styles":{"animation-13":r#"{"variant":0,"camera":{"rhythm":3,"count":3}}"#}
    }))
    .unwrap();
    row.prepare_motion(&mut None, &mut HashMap::new()).unwrap();
    let scene = row.camera.as_mut().unwrap();
    assert_eq!(scene.groups, [0, 0, 1, 1, 2]);
    assert_eq!(scene.times, [[0., 205.], [205., 780.], [780., 800.]]);
    assert_eq!(row.times.len(), 5);
    for t in [205., 780.] {
        let (_, before) = scene.position(t - 0.001, [0.; 2]);
        let (_, after) = scene.position(t + 0.001, [0.; 2]);
        assert!((after - before).abs() < 0.001 && before.fract() > 0. && after.fract() > 0.);
    }
    scene.camera.insert("groupHighlight".into(), 1.);
    row.group_highlights();
    assert_eq!(row.times, [[0., 205.], [205., 780.], [780., 800.]]);
    assert_eq!(row.runs[1].words, [0]);
    assert_eq!(row.runs[2].words, [1]);
}

/// Chaque trajet respecte les mots liés, les recherches directes et la butée de l'objectif.
#[test]
fn camera_depth_motion() {
    use serde_json::json;
    let mut row: Row = serde_json::from_value(json!({
        "subtitle":true,"ranges":[[0,1200]],"links":[1],
        "times":[[0,300],[300,600],[600,1200]],
        "runs":(0..3).map(|i|json!({"text":"رب","words":[i]})).collect::<Vec<_>>(),
        "styles":{"animation-13":r#"{"variant":17,"camera":{"rhythm":2}}"#}
    }))
    .unwrap();
    let mut scene = Camera::prepare(&mut row).unwrap();
    assert_eq!(scene.groups, [0, 0, 1]);
    let sample = |scene: &Camera, t: f64| {
        let (_, cursor) = scene.position(t, [0.; 2]);
        scene.flight(0, -cursor, t as f32 * 0.001, [0., 1200.], 1.)
    };
    for variant in 15..27 {
        scene.variant = variant;
        let first = sample(&scene, 45.);
        let last = sample(&scene, 1120.);
        assert_ne!(first, last, "{variant}");
        assert_eq!(sample(&scene, 45.), first);
        assert!(first.into_iter().chain(last).all(f32::is_finite));
    }
    scene.variant = 17;
    assert!(sample(&scene, 1100.)[2] < -1.);
    scene.camera.insert("crossing".into(), 0.);
    assert!(sample(&scene, 1100.)[2] > -1.);
    scene.camera.insert("backwards".into(), 1.);
    assert!(sample(&scene, 1100.)[2] > 0.);
}

/// Une étape de la piste pilote, calculée avant toute correction de glyphes.
struct Step {
    start: f64,
    end: f64,
    from: Color,
    to: Color,
    ease: f32,
}

/// Seules les étapes et plages de lecture persistent entre deux pages du même lecteur.
#[derive(Default)]
pub(super) struct Path {
    steps: Vec<Step>,
    driven: Vec<[f64; 2]>,
}

impl super::Atlas {
    /// Fusionne les plans issus des coupes vidéo et conserve la position pendant les silences.
    pub(super) fn path<'a>(rows: impl Iterator<Item = &'a Row>) -> Arc<Path> {
        let mut path = Vec::new();
        let mut driven: Vec<[f64; 2]> = Vec::new();
        let mut previous = None;
        let mut last_end = -1.;
        let mut position = [0., 0., 0., 0.8];
        let mut exit = 0.;
        for r in rows {
            let (Some(cam), Some(&[start, end])) = (&r.camera, r.ranges.first()) else {
                continue;
            };
            if previous == Some(r.sequence)
                || State::new(r, start, 0.).num("show-subtitles", 1.) <= 0.
            {
                continue;
            }
            previous = Some(r.sequence);
            // Un fondu seul ne pilote ni la position ni la focale du décor.
            if cam.get("transition", 0.) == 1. {
                continue;
            }
            if let Some(span) = driven.last_mut().filter(|span| start <= span[1]) {
                span[1] = span[1].max(end);
            } else {
                driven.push([start, end]);
            }
            let dir = if cam.get("reverse", 0.) > 0. { -1. } else { 1. };
            for (i, &[a, b]) in cam.times.iter().enumerate() {
                let strength = cam.at("strength", 80., a) * 0.0125;
                let turn = cam.at("angle", 26., a).to_radians();
                let step = match cam.variant {
                    0 => {
                        (turn + std::f32::consts::TAU / cam.get("positions", 14.).max(1.)
                            - 26_f32.to_radians())
                            * 0.8
                    }
                    10 => (turn + 0.33) * 0.63,
                    1 => 0.,
                    _ => 0.26,
                };
                let focal = 0.5 / (cam.at("fov", 64., a).clamp(20., 140.).to_radians() * 0.5).tan();
                let ease = cam.at("ease", 90., a) * 0.01;
                let mut next = position;
                next[3] = focal;
                if !path.is_empty() {
                    next[0] += dir * step * strength;
                    let distance = match cam.variant {
                        1 => cam.at("depth", 38., a) * 0.046,
                        17 => 2.85,
                        20 => 4.2,
                        25 => 1.65,
                        15..=26 => 0.25,
                        _ => 0.45,
                    };
                    let sign = if cam.get("backwards", 0.) > 0. {
                        -1.
                    } else {
                        1.
                    };
                    next[1] += distance * strength * sign * (cam.at("spacingZ", 100., a) * 0.01);
                    next[2] += if cam.variant == 5 { 0.3 * dir } else { 0. };
                }
                let before = if (last_end - a).abs() < 1. { exit } else { 0. };
                let start = a - before as f64;
                let end = a + cam.window(i, true) as f64;
                path.push(Step {
                    start,
                    end,
                    from: position,
                    to: next,
                    ease: ease * ((end - start) as f32 / 240.).min(1.),
                });
                position = next;
                exit = cam.window(i, false);
                last_end = b;
            }
        }
        Arc::new(Path {
            steps: path,
            driven,
        })
    }

    /// Atténue les deux extrémités d'un silence, même lorsqu'il dure moins de deux rampes.
    fn ambient_weight(&self, ms: f64, follow: f32) -> f32 {
        if follow == 0. {
            return 1.;
        }
        let driven = &self.path.driven;
        let n = driven.partition_point(|span| span[1] <= ms);
        let ramp = |delta: f64| {
            let t = (delta / 850.).clamp(0., 1.) as f32;
            t * t * (3. - 2. * t)
        };
        let enter = driven.get(n).map_or(1., |span| ramp(span[0] - ms));
        if n == 0 {
            enter
        } else {
            enter * ramp(ms - driven[n - 1][1])
        }
    }

    /// En pause, une carte sans texte pilote anime le décor sans avancer la lecture.
    pub(in crate::render) fn environment_time(&self, ms: f64, e: &super::Environment) -> f64 {
        if e.preview && self.ambient_weight(ms, e.follow) > 0. {
            if let Some(clock) = self.hover.as_ref().and_then(|c| c.get()) {
                return ms + clock.elapsed().as_secs_f64() * 1000.;
            }
        }
        ms
    }

    /// Décalage relatif du décor uniquement, indépendant des images précédemment affichées.
    pub(in crate::render) fn environment_eye(&self, ms: f64, e: &super::Environment) -> Color {
        let mut eye = self.eye(ms);
        eye[0] *= e.follow;
        eye[1] *= e.follow * e.depth;
        eye[3] = 0.8 + (eye[3] - 0.8) * e.follow.min(1.);
        let weight = match e.ambient {
            1 => self.ambient_weight(ms, e.follow),
            2 => 1.,
            _ => 0.,
        } * e.ambient_strength;
        if weight > 0. && (e.ambient_speed > 0. || e.parameters.0.contains_key("ambientSpeed")) {
            let now = self.environment_time(ms, e);
            let t = e.parameters.0.get("ambientSpeed").map_or_else(
                || ((now - e.start) * 0.001) as f32 * e.ambient_speed,
                |speed| ((speed.integral(now) - speed.integral(e.start)) * 0.00001) as f32,
            );
            eye[0] += weight * (0.46 * t.sin() + 0.12 * (1.73 * t).sin());
            eye[1] += weight * 0.9 * (0.69 * t).sin() * e.depth;
        }
        eye
    }

    /// Une recherche et une lecture linéaire utilisent exactement les mêmes bornes.
    pub(in crate::render) fn eye(&self, ms: f64) -> Color {
        let n = self.path.steps.partition_point(|s| s.start <= ms);
        if n == 0 {
            return [0., 0., 0., 0.8];
        }
        let s = &self.path.steps[n - 1];
        let x = ((ms - s.start) / (s.end - s.start).max(1.)).clamp(0., 1.) as f32;
        let k = x + (x * x * (3. - 2. * x) - x) * s.ease;
        std::array::from_fn(|i| s.from[i] + (s.to[i] - s.from[i]) * k)
    }
}

/// La page suivante partage le tracé du lecteur, jamais celui d'une autre révision ou session.
#[test]
fn camera_path_revision() {
    use serde_json::json;
    let mut page = json!({
        "start":0,"end":1000,"size":[960,540],"output":[960,540],"rows":[],
        "camera_path_id":7,"camera_path":[{
            "id":"arabic","ranges":[[0,1000]],"styles":{"animation-13":"{\"variant\":0}"},
            "runs":[{"text":"a"}]
        }]
    });
    let empty = super::Atlas::default();
    let first = empty
        .prepare(vec![serde_json::from_value(page.clone()).unwrap()])
        .unwrap();
    page.as_object_mut().unwrap().remove("camera_path");
    page["start"] = json!(1000);
    page["end"] = json!(2000);
    let second = first
        .prepare(vec![serde_json::from_value(page.clone()).unwrap()])
        .unwrap();
    assert!(Arc::ptr_eq(&first.path, &second.path));
    assert_eq!(second.path.driven, [[0., 1000.]]);
    assert!(empty
        .prepare(vec![serde_json::from_value(page.clone()).unwrap()])
        .is_err());
    page["camera_path_id"] = json!(8);
    assert!(second
        .prepare(vec![serde_json::from_value(page.clone()).unwrap()])
        .is_err());
    page["camera_path"] = json!([]);
    let changed = second
        .prepare(vec![serde_json::from_value(page).unwrap()])
        .unwrap();
    assert!(changed.path.driven.is_empty());
}

/// Compare les raccords du décor à la trajectoire de lecture, sur une page et sur le montage entier.
#[test]
fn ambient_between_reading_spans() {
    use serde_json::json;
    let rows = [1000, 2450].map(|start| {
        json!({
            "id":"arabic","subtitle":true,"sequence":start,"ranges":[[start,start+1000]],
            "styles":{"animation-13":"{\"variant\":10}"},"runs":[{"text":"a"}]
        })
    });
    let mut scene = json!({
        "start":0,"end":5000,"size":[960,540],"output":[960,540],"rows":[],
        "camera_path":rows,
        "environment":{"kind":2,"pilot":"arabic","mode":2,"blend":0,"opacity":1,
            "parallax":0.6,"pan_x":0,"pan_y":0,"zoom":1,"edge":0,"edge_blur":0,
            "blur":0,"brightness":1,"tint":[1,1,1],"follow":1,"depth":1,"light":1,
            "floor":0,"fog":0,"dust":0,"reflection":0,"seed":0,"start":0,"end":5000,
            "ambient":1,"ambient_strength":0.5,"ambient_speed":0.5}
    });
    let atlas = super::Atlas::default()
        .prepare(vec![serde_json::from_value(scene.clone()).unwrap()])
        .unwrap();
    let env = atlas.environment(0.).unwrap();
    assert_eq!(atlas.path.driven, [[1000., 2000.], [2450., 3450.]]);
    for t in [1000., 1500., 2000., 2450., 3450.] {
        assert_eq!(atlas.environment_eye(t, env), atlas.eye(t));
        for dt in [-0.01, 0.01] {
            let at = atlas.environment_eye(t + dt, env);
            assert!(at
                .iter()
                .zip(atlas.eye(t))
                .all(|(a, b)| (a - b).abs() < 0.001));
        }
    }
    assert_ne!(atlas.environment_eye(2200., env), atlas.eye(2200.));
    let mut untracked = scene["environment"].clone();
    untracked["follow"] = json!(0);
    let zero = serde_json::from_value(untracked).unwrap();
    let drift = atlas.environment_eye(1500., &zero);
    assert!(drift[0].abs() > 0.01);
    scene["camera_path"][0]["styles"]["animation-13"] =
        json!(r#"{"variant":10,"camera":{"transition":1}}"#);
    let fade = super::Atlas::default()
        .prepare(vec![serde_json::from_value(scene.clone()).unwrap()])
        .unwrap();
    assert_eq!(fade.path.driven, [[2450., 3450.]]);
    assert_eq!(fade.environment_eye(1500., env), drift);
    scene.as_object_mut().unwrap().remove("camera_path");
    let full = super::Atlas::default()
        .prepare(
            rows.iter()
                .enumerate()
                .map(|(i, r)| {
                    scene["start"] = json!(i * 2450);
                    scene["end"] = json!((i + 1) * 2450);
                    scene["rows"] = json!([r]);
                    serde_json::from_value(scene.clone()).unwrap()
                })
                .collect(),
        )
        .unwrap();
    for t in [4700., 2220., 1200., 2453., 4700.] {
        assert_eq!(atlas.environment_eye(t, env), full.environment_eye(t, env));
    }
    for mode in [0, 2] {
        scene["environment"]["ambient"] = json!(mode);
        let other: super::Environment =
            serde_json::from_value(scene["environment"].clone()).unwrap();
        assert_eq!(
            atlas.environment_eye(1500., &other) == atlas.eye(1500.),
            mode == 0
        );
    }
}
