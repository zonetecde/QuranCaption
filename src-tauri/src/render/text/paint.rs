//! Composition des instances de dessin et résolution des collisions pour une trame.
use super::{
    alpha, color, fade, mix, unit, Atlas, Cache, Color, FrameGeometry, Instance, Layout, Point,
    Row, State, Uniforms, Upload,
};
use super::{
    camera::{Camera, Projection},
    motion::{self, Pose, WordEffects},
    timing::Sample,
};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;

/// Dessine l’enveloppe temporelle avec les mêmes rectangles arrondis que les fonds de texte.
fn visualizer(
    s: &State,
    [w, h]: Point,
    levels: &[f32],
    out: &mut Vec<Instance>,
    geometry: Option<&mut FrameGeometry>,
) {
    if !s.on("audio-visualizer-enable") || levels.is_empty() {
        return;
    }
    let opacity = s.num("audio-visualizer-opacity", 85.) / 100.;
    if opacity <= 0. {
        return;
    }
    let start = alpha(s.ink("audio-visualizer-color"), opacity);
    let end = alpha(s.ink("audio-visualizer-end-color"), opacity);
    let x = w * s.num("audio-visualizer-x", 50.) / 100.;
    let y = h * s.num("audio-visualizer-y", 78.) / 100.;
    let width = w * s.num("audio-visualizer-width", 35.) / 100.;
    let height = h * s.num("audio-visualizer-height", 9.) / 100.;
    let angle = s.num("audio-visualizer-rotation", 0.).to_radians();
    let circle = s.on("audio-visualizer-circle");
    let mirror = s.on("audio-visualizer-mirror");
    // Le cadre reste stable quand le niveau sonore varie, y compris pendant les silences.
    if let Some(frame) = geometry {
        let area = if circle {
            let r = width * 0.5 + height * if mirror { 0.5 } else { 1. };
            [-r, -r, 2. * r, 2. * r]
        } else {
            [
                -width * 0.5,
                -height * if mirror { 0.5 } else { 1. },
                width,
                height,
            ]
        };
        let (sin, cos) = angle.sin_cos();
        frame.push(
            &s.r.id,
            [cos, sin, -sin, cos, x, y],
            area,
            area,
            None,
            0.,
            None,
            None,
            opacity,
        );
    }
    let reverse = s.on("audio-visualizer-reverse");
    let count = s.num("audio-visualizer-count", 64.).round().clamp(8., 180.) as usize;
    let step = width * if circle { std::f32::consts::PI } else { 1. } / count as f32;
    let bar = step * (1. - s.num("audio-visualizer-gap", 30.) / 100.);
    let radius = s.num("audio-visualizer-roundness", 100.) / 200.;
    let floor = s.num("audio-visualizer-floor", 5.).clamp(0., 100.) / 100.;
    let gain = s.num("audio-visualizer-gain", 170.) / 100.;
    let span = s.num("audio-visualizer-window", 1600.).clamp(200., 4000.) / 10.;
    let smooth = (s.num("audio-visualizer-smoothing", 40.).clamp(0., 200.) / 20.).round() as usize;
    let center = (levels.len() / 2) as f32;
    for i in 0..count {
        let t = i as f32 / (count - 1) as f32;
        let pos = center + (if reverse { 0.5 - t } else { t - 0.5 }) * span;
        // Interpoler entre pics pour conserver un défilement continu, même à faible densité.
        let mut sum = 0.;
        for j in 0..=2 * smooth {
            let at = (pos + j as f32 - smooth as f32).clamp(0., levels.len() as f32 - 1.);
            let a = levels[at as usize];
            let b = levels[at.ceil() as usize];
            sum += a + (b - a) * at.fract();
        }
        let length = height * (sum * gain / (2 * smooth + 1) as f32).clamp(floor, 1.);
        if length <= 0. {
            continue;
        }
        let (dx, dy, rotation) = if circle {
            (
                0.,
                -width * 0.5,
                angle + std::f32::consts::TAU * i as f32 / count as f32,
            )
        } else {
            ((i as f32 + 0.5) * step - width * 0.5, 0., angle)
        };
        let top = dy - if mirror { length * 0.5 } else { length };
        out.push(super::instance([
            [dx - bar * 0.5, top, bar, length],
            [1., 1., 0., 0.],
            [x, y, rotation.cos(), rotation.sin()],
            mix(start, end, t),
            [0., 0., radius * bar.min(length), 0.],
            [0.; 4],
            [0.; 4],
            [0.; 4],
        ]));
    }
}

/// Vérifie le sens de défilement, le centrage, la couleur et le mode circulaire sans GPU.
#[cfg(test)]
#[test]
fn visualizer_bars_follow_peaks() {
    let mut row: Row = serde_json::from_value(serde_json::json!({"id":"audio-visualizer","styles":{
        "audio-visualizer-enable":true, "audio-visualizer-count":8, "audio-visualizer-mirror":true,
        "audio-visualizer-color":"#ff0000", "audio-visualizer-end-color":"#0000ff",
        "audio-visualizer-floor":0., "audio-visualizer-smoothing":0.
    }}))
    .unwrap();
    let mut peaks = [0.; 421];
    peaks[130] = 1.;
    let mut out = Vec::new();
    let mut frame = FrameGeometry::default();
    visualizer(
        &State::new(&row, 0., 0.),
        [100., 100.],
        &peaks,
        &mut out,
        Some(&mut frame),
    );
    let layer = &serde_json::to_value(frame).unwrap()["layers"][0];
    assert_eq!(layer["id"], "audio-visualizer");
    assert_eq!(out.len(), 1);
    assert_eq!(layer["frame"], serde_json::json!([-17.5, -4.5, 35., 9.]));
    assert_eq!(out[0][0][1], -4.5);
    assert_eq!(out[0][3], [1., 0., 0., 0.85]);
    for key in ["audio-visualizer-reverse", "audio-visualizer-circle"] {
        row.styles.insert(key.into(), Value::Bool(true));
    }
    out.clear();
    let mut frame = FrameGeometry::default();
    visualizer(
        &State::new(&row, 0., 0.),
        [100., 100.],
        &peaks,
        &mut out,
        Some(&mut frame),
    );
    let layer = &serde_json::to_value(frame).unwrap()["layers"][0];
    assert_eq!(layer["id"], "audio-visualizer");
    assert_eq!(out.len(), 1);
    assert_eq!(out[0][3], [0., 0., 1., 0.85]);
    assert_eq!(layer["frame"], serde_json::json!([-22., -22., 44., 44.]));
    assert!(out[0][2][3] < 0.);
}

/// Primitive instanciée, en coordonnées locales avant rotation du conteneur.
struct PaintRow<'a, 'b> {
    s: &'a State<'b>,
    slots: Vec<Option<Sample>>,
    pose: Pose,
    scene: Point,
    layout: Arc<Layout>,
    transform: Color,
    opacity: f32,
    filter: Color,
    collision_y: f32,
    band: Point,
    background_range: std::ops::Range<usize>,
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
        out.push(super::instance([
            area,
            self.filter,
            self.transform,
            ink,
            [0., 0., radius, width],
            [style, 0., 0., 0.],
            [0.; 4],
            [0.; 4],
        ]));
    }
    /// Les fonds de ligne ont des extrémités elliptiques ou droites aux jonctions de mots.
    fn bar(&self, out: &mut Vec<Instance>, area: Color, ink: Color, ends: Point) {
        if area[3] <= 0. || area[2] <= 0. || ink[3] <= 0. {
            return;
        }
        out.push(super::instance([
            area,
            self.filter,
            self.transform,
            ink,
            [0.; 4],
            [0., ends[0], ends[1], 1.],
            [0.; 4],
            [0.; 4],
        ]));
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
        out.push(super::instance([
            area,
            self.filter,
            self.transform,
            ink,
            [0., sigma, radius, 0.],
            [0., x, y, 2.],
            [0.; 4],
            [0.; 4],
        ]));
    }
    /// Le fond, la bordure et leur ombre partagent le même minutage.
    fn background(&self, out: &mut Vec<Instance>) {
        let s = self.s;
        let Some(ranges) = &s.r.background else {
            return;
        };
        let timing = s.string("background-timing");
        let a = if timing == "follow-subtitles" || (s.r.subtitle && timing.is_empty()) {
            if s.r.runs.is_empty() {
                return;
            }
            self.opacity * s.text_fade()
        } else {
            fade(ranges, s.time, s.fade, false) * s.num("show-subtitles", 1.)
        };
        let border = if s.on("border-enable") && s.string("border-style") != "none" {
            s.num("border-width", 0.)
        } else {
            0.
        };
        // The shader strokes inward, so expand only the outer rectangle.
        let outset = if s.on("border-outside") { border } else { 0. };
        let inset = border - outset;
        let pad = if s.on("background-enable") {
            s.num("background-horizontal-padding", 0.)
        } else {
            0.
        };
        let width = self.layout.width.max(2. * (pad + inset));
        let h = if s.on("css-auto-background") || s.get("fit-text-to-box").as_bool() == Some(false)
        {
            self.layout.height
        } else {
            s.num("max-height", 0.)
        }
        .max(2. * inset);
        let area = [-width * 0.5, -h * 0.5, width, h];
        let radius = if s.on("background-enable") {
            s.num("border-radius", 0.)
        } else {
            0.
        };
        let outer = [
            area[0] - outset,
            area[1] - outset,
            width + 2. * outset,
            h + 2. * outset,
        ];
        let outer_radius = if radius > 0. { radius + outset } else { 0. };
        self.box_shadow(out, outer, outer_radius, a);
        let em = self.layout.size * 0.01;
        for (family, box_area) in [(5, area), (6, outer)] {
            if !s.on(if family == 5 {
                "background-enable"
            } else {
                "border-enable"
            }) {
                continue;
            }
            for effect in s.designs(family) {
                if box_area[2] <= 0. || box_area[3] <= 0. || a <= 0. {
                    continue;
                }
                let mut q = super::instance([
                    box_area,
                    self.filter,
                    self.transform,
                    [1., 1., 1., a],
                    [0.; 4],
                    [0.; 4],
                    [0.; 4],
                    [0.; 4],
                ]);
                effect.panel(&mut q, em, s.rtl());
                out.push(q);
            }
        }
        if s.on("background-enable")
            && (s.designs(5).next().is_none() || s.animations(5).next().is_some())
        {
            let mut ink = s.ink("background-color");
            if s.string("background-color").starts_with('#') {
                ink[3] = unit(s.num("background-opacity", 1.) as f64);
            }
            let start = out.len();
            self.rect(out, area, alpha(ink, a), radius, 0.);
            if let Some(q) = out.get_mut(start) {
                for anim in s.animations(5) {
                    motion::panel(q, anim, false);
                }
            }
        }
        if border > 0. && (s.designs(6).next().is_none() || s.animations(6).next().is_some()) {
            let start = out.len();
            self.rect(
                out,
                outer,
                alpha(s.ink("border-color"), a),
                outer_radius,
                border,
            );
            if let Some(q) = out.get_mut(start) {
                for anim in s.animations(6) {
                    motion::panel(q, anim, true);
                }
            }
        }
    }
    /// Applique le madd à une copie de la mise en page. Les effets et les glyphes partagent
    /// les mêmes bornes visibles, sans modifier les masques ni la géométrie mise en cache.
    fn stretched_layout(&self) -> Option<Layout> {
        let s = self.s;
        let madd = s.madd();
        let fixed = madd.is_some_and(|a| a.madd_fixed != Some(false));
        let enlarge = s.animations(11).find(|a| a.variant == 5);
        if enlarge.is_none()
            && (madd.is_none() || !self.layout.lines.iter().any(|l| l.has_madd(&s.r.runs)))
        {
            return None;
        }
        let mut l = (*self.layout).clone();
        for (line, original) in l.lines.iter_mut().zip(&self.layout.lines) {
            let stretch = madd.is_some() && line.has_madd(&s.r.runs);
            if line.words.is_empty() || (!stretch && enlarge.is_none()) {
                continue;
            }
            let x = line.left();
            // Partager la place disponible entre toutes les prolongations de cette ligne.
            let [cx, cy, a, b] = self.transform;
            let spare = |side: f32| {
                let edge = if side < 0. { x } else { x + line.width };
                let mut room = (l.width * 0.5 - edge * side).max(0.);
                for (p, step, limit) in [
                    (cx + a * edge - b * line.y, a * side, self.scene[0]),
                    (cy + b * edge + a * line.y, b * side, self.scene[1]),
                ] {
                    if step.abs() > 0.0001 {
                        room = room.min((if step > 0. { limit - p } else { p }) / step.abs());
                    }
                }
                (room - l.size * 0.12).max(0.)
            };
            let (left, right) = (spare(-1.), spare(1.));
            // Agrandir avant le tracé pour ne pas pousser les lettres hors de leur capsule
            // ni recouvrir le numéro du verset en agrandissant aussi la barre finale.
            let mut extra = 0.;
            if let Some(a) = enlarge {
                for w in &mut line.words {
                    if w.width <= 0. {
                        continue;
                    }
                    let level = s.level(&s.r.runs[w.index], a);
                    let available = if !stretch && s.r.camera.as_ref().is_some_and(|c| c.by_word())
                    {
                        self.scene[0]
                    } else {
                        (left + right - extra).max(0.)
                    };
                    let factor = a
                        .word_scale(s.word_look(a), level)
                        .clamp(0.01, 1. + available / w.width);
                    extra += w.width * (factor - 1.);
                    w.width *= factor;
                    w.height *= factor;
                    for tile in &mut w.tiles {
                        tile.origin = tile.origin.map(|v| v * factor);
                        tile.width *= factor;
                        tile.mask_scale /= factor;
                    }
                }
            }
            if !stretch {
                // Décaler les mots selon leur position visuelle, y compris sur une ligne bilingue.
                let mut order: Vec<_> = (0..line.words.len()).collect();
                order
                    .sort_unstable_by(|&a, &b| original.words[a].x.total_cmp(&original.words[b].x));
                let mut shift = -(extra * 0.5).min(left).max(extra - right);
                for i in order {
                    line.words[i].x += shift;
                    shift += line.words[i].width - original.words[i].width;
                }
                line.width += extra;
                line.group_bounds();
                continue;
            }
            let room = (left + right - extra).max(0.);
            let mut stretches = Vec::new();
            let mut reserved = 0.;
            for (i, w) in line.words.iter().enumerate() {
                for &(letter, start, end) in &s.r.runs[w.index].madds {
                    if let Some(bridge) = w.tiles.iter().find(|t| t.bridge == Some(letter)) {
                        let (length, progress, space) = s.stretch(start, end, room / l.size);
                        reserved += space * l.size;
                        stretches.push((
                            i,
                            letter,
                            length * l.size,
                            progress,
                            space * l.size,
                            bridge.origin[0],
                        ));
                    }
                }
            }
            // Le bord droit reste à sa position finale pendant toute la lecture.
            let requested = if fixed {
                reserved
            } else {
                stretches.iter().map(|m| m.2).sum::<f32>()
            };
            let scale = if reserved > 0. {
                (room / reserved).min(1.)
            } else {
                1.
            };
            let total = requested * scale + extra;
            let mut shift = (total * 0.5).min(right).max(total - left);
            let mut remaining = 0.;
            let mut previous = None;
            let mut pending = stretches.as_slice();
            // Les mots arabes sont rangés dans l'ordre de lecture, de droite à gauche.
            for (i, word) in line.words.iter_mut().enumerate() {
                shift -= word.width - original.words[i].width;
                let mut hidden = 0.;
                for tile in &mut word.tiles {
                    tile.remaining = remaining;
                }
                // Partir de la dernière jonction pour limiter chaque révélation au fragment suivant.
                let count = pending.iter().take_while(|m| m.0 == i).count();
                let (current, rest) = pending.split_at(count);
                pending = rest;
                for &(_, letter, length, reveal, space, cut) in current.iter().rev() {
                    let growth = length * scale;
                    let rest = (space - length) * scale;
                    shift -= growth;
                    remaining += rest;
                    word.width += growth;
                    hidden += (cut - hidden) * (1. - reveal);
                    for tile in &mut word.tiles {
                        if tile.guide.is_some() {
                            tile.origin[0] += growth * 0.5;
                            tile.remaining += rest * 0.5;
                        } else if tile.bridge == Some(letter) {
                            tile.width = growth;
                            tile.remaining += rest;
                        } else if tile.after >= letter {
                            tile.reveal = tile.reveal.min(reveal);
                            tile.remaining += rest;
                        } else {
                            tile.origin[0] += growth;
                        }
                    }
                }
                word.x += shift;
                // Le numéro ne doit pas étendre le surlignage avant la fin du dernier madd.
                let run = &s.r.runs[word.index];
                if let (Some(_), Some(edge)) = (run.verse_reveal, previous) {
                    let fade = run.verse_opacity(s.time);
                    hidden = (edge - word.x) * (1. - fade);
                    word.width *= fade;
                } else {
                    word.width = (word.width - hidden).max(0.);
                }
                word.x += hidden;
                for tile in &mut word.tiles {
                    tile.origin[0] -= hidden;
                }
                previous = Some(word.x);
            }
            line.width = line
                .words
                .iter()
                .map(|w| w.x + w.width)
                .fold(f32::MIN, f32::max)
                - line.left();
            line.group_bounds();
        }
        Some(l)
    }

    /// Dépose ombre, halos, contour et remplissage sans modifier le masque du mot.
    fn draw(
        &self,
        stretched: Option<&Layout>,
        out: &mut Vec<Instance>,
        mut frame: Option<&mut FrameGeometry>,
    ) {
        let s = self.s;
        let guide_alpha = ["word-phonetics-opacity", "word-translation-opacity"]
            .map(|key| s.num(key, 100.).clamp(0., 100.) / 100.);
        let base = self.opacity;
        if s.r.runs.is_empty() {
            return;
        }
        let isolated = s.animations(11).find(|a| a.variant == 13);
        let alone = isolated.is_some();
        let current = s.current_word();
        if alone && current.is_none() {
            return;
        }
        let l = stretched.unwrap_or(&self.layout);
        if s.r.background.is_none() && !s.r.camera.as_ref().is_some_and(|camera| camera.by_word()) {
            let start = out.len();
            self.box_shadow(
                out,
                [-l.width * 0.5, -l.height * 0.5, l.width, l.height],
                0.,
                base,
            );
            self.pose.apply(&mut out[start..]);
        }
        // Un fond ajouté par un mot ultérieur ne doit pas recouvrir le trait du groupe.
        let mut underlines = Vec::new();
        let mut glyphs = Vec::new();
        let mut foreground = Vec::with_capacity(l.groups);
        let mut designs = Vec::new();
        let mut custom = [false; 12];
        for (family, key) in [
            (3, "line-background-enable"),
            (4, "text-glow-enable"),
            (7, "outline-enable"),
            (8, "shadow-enable"),
            (9, "text-neon-enable"),
            (10, "effects-enable"),
            (11, "wbw-enable"),
        ] {
            if !s.on(key) {
                continue;
            }
            let start = designs.len();
            designs.extend(s.designs(family));
            custom[family] = designs.len() != start && s.animations(family).next().is_none();
        }
        let em = l.size * 0.01;
        let line_bg: Vec<_> = s.animations(3).collect();
        let glow: Vec<_> = s.animations(4).collect();
        let outline: Vec<_> = s.animations(7).collect();
        let shadow: Vec<_> = s.animations(8).collect();
        let neon: Vec<_> = s.animations(9).collect();
        let filters: Vec<_> = s
            .animations(10)
            .filter(|_| s.on("effects-enable"))
            .collect();
        let mut wbw: Vec<_> = s.animations(11).collect();
        // La couleur du mot actif prime sur celle des mots déjà lus.
        wbw.sort_by_key(|a| match a.variant {
            1 => 0,
            0 => 2,
            _ => 1,
        });
        let opacity_effect = wbw.iter().find(|a| a.variant == 10);
        let reveal_text = wbw.iter().find(|a| a.variant == 6);
        let shadow_style = (s.on("shadow-enable") && !custom[8]).then(|| {
            let y = s.num("text-shadow", 0.);
            (
                s.ink("text-shadow-color"),
                [s.num("text-shadow-x", y), y],
                s.num("text-shadow-blur", 8.) * 0.5,
            )
        });
        let stroke = (s.on("outline-enable") && !custom[7]).then(|| s.ink("text-outline-color"));
        let shimmer = self.slots[2..].iter().flatten().find(|a| a.variant == 10);
        let per_word = self.slots.iter().flatten().any(|a| a.unit == "word");
        // Les groupes sont numérotés avant le réordonnancement bidi. Ne compter ni
        // les blancs ni les fragments d’un même mot plusieurs fois, même sur plusieurs lignes.
        let word_edges =
            [self.slots[0], self.slots[1]].map(|slot| slot.filter(|a| a.unit == "word"));
        let mut spans = Vec::new();
        if word_edges.iter().flatten().any(Sample::continuous_ink) {
            spans.resize(l.groups, [0., 0.]);
            for word in l.lines.iter().flat_map(|line| &line.words) {
                spans[word.group][1] = word.group_bounds[1];
            }
            let total = spans.iter().map(|span| span[1]).sum::<f32>().max(1.);
            let mut cursor = 0.;
            for span in &mut spans {
                let start = cursor;
                cursor += span[1];
                *span = [start / total, cursor / total];
            }
        }
        let reciting = [&line_bg, &glow, &outline, &shadow, &neon, &filters, &wbw]
            .into_iter()
            .flatten()
            .any(|a| a.timed)
            || self
                .slots
                .iter()
                .flatten()
                .any(|a| a.unit == "word" && a.timed);
        let animating = self.slots.iter().any(Option::is_some)
            || !wbw.is_empty()
            || !filters.is_empty()
            || !neon.is_empty();
        let rtl = s.rtl();
        let bar_height = s.num("line-background-height", 0.);
        let camera = s.r.camera.as_ref().filter(|c| c.by_word());
        let reading = line_bg.iter().any(|a| a.variant == 4);
        let marker = line_bg.iter().any(|a| a.variant == 7);
        let pad = s.num("line-background-padding", 25.).max(0.);
        // En 3D, chaque plan dispose de son propre trajet de révélation.
        let total_width = if camera.is_none() && !line_bg.is_empty() && l.lines.len() > 1 {
            l.lines
                .iter()
                .filter_map(|line| s.line_span(&line.words, pad, reading))
                .map(|p| p[1])
                .sum::<f32>()
        } else {
            0.
        };
        let mut traversed = 0.;
        for (line_no, line) in l.lines.iter().enumerate() {
            if line.words.is_empty() {
                continue;
            }
            let measured = stretched.is_some();
            let x = line.left();
            let line_pose = self.pose.group(
                &self.slots,
                "line",
                line_no,
                l.lines.len(),
                [x, line.y - l.size * 0.5, line.width, l.size],
                self.scene,
                rtl,
                None,
                None,
            );
            let line_start = out.len();
            if s.on("line-background-enable")
                && !custom[3]
                && (camera.is_some() || !(marker && line_bg.len() == 1))
            {
                let h = bar_height;
                let top = line.y + s.num("line-background-position", 0.) - h * 0.5;
                let ink = alpha(s.ink("line-background-color"), base);
                let ends = [h * s.num("line-background-roundness", 100.) / 200.; 2];
                if let Some(camera) = camera {
                    let active = marker || s.string("line-background-3d") == "active-word";
                    // Les fragments d’un mot et les mots chaînés partagent le même plan.
                    for words in line
                        .words
                        .chunk_by(|a, b| camera.group(a.index) == camera.group(b.index))
                    {
                        if let Some([left, width]) = s.line_span(words, pad, reading) {
                            let start = out.len();
                            self.bar(out, [left, top, width, h], ink, ends);
                            if let Some(q) = out.get_mut(start) {
                                // Avant projection, le plan porte le groupe, le type bande et le mode actif.
                                q[14] = [
                                    camera.group(words[0].index) as f32,
                                    1.,
                                    active as u8 as f32,
                                    0.,
                                ];
                            }
                        }
                    }
                } else if reading && s.split_reading(line, true) {
                    for words in line.words.chunk_by(|x, y| {
                        s.marked(&s.r.runs[x.index], true) == s.marked(&s.r.runs[y.index], true)
                    }) {
                        if let Some([left, width]) = s.line_span(words, pad, true) {
                            self.bar(out, [left, top, width, h], ink, ends);
                        }
                    }
                } else {
                    let bounds = if line_bg.is_empty() {
                        Some([x - pad, line.width + 2. * pad])
                    } else {
                        s.line_span(&line.words, pad, reading)
                    };
                    if let Some([left, width]) = bounds {
                        self.bar(out, [left, top, width, h], ink, ends);
                    }
                }
            }
            for q in &mut out[line_start..] {
                let width = q[0][2];
                for mut a in line_bg
                    .iter()
                    .copied()
                    .filter(|a| !matches!(a.variant, 4 | 7))
                {
                    if total_width > 0. {
                        a.progress = ((a.progress * total_width - traversed) / width).clamp(0., 1.);
                    }
                    if a.variant == 6 {
                        let trim = q[0][3] * 0.88 * (1. - a.progress);
                        q[0][1] += trim;
                        q[0][3] -= trim;
                    } else {
                        motion::add_shader(q, a.shader(3, l.width));
                    }
                }
                traversed += width;
            }
            if camera.is_none() && marker && s.on("line-background-enable") {
                let h = s.num("line-background-height", 0.);
                for [left, _, w] in s.markers(line, pad, None) {
                    self.bar(
                        out,
                        [
                            left,
                            line.y + s.num("line-background-position", 0.) - h * 0.5,
                            w,
                            h,
                        ],
                        alpha(s.ink("line-background-color"), base),
                        [h * 0.5; 2],
                    );
                }
            }
            if let Some(&a) = wbw.iter().find(|a| a.variant == 3) {
                let look = s.word_look(a);
                let h = l.size + 2. * look.padding_y.unwrap_or(l.size * 0.1);
                let pad = look.padding_x.unwrap_or(l.size * 0.12);
                // En 3D, la capsule voyage avec le plan du mot actif, pas celui du premier mot.
                let plane = camera.and_then(|cam| {
                    line.words
                        .iter()
                        .find(|w| {
                            let run = &s.r.runs[w.index];
                            !run.verse && run.words.contains(&s.active)
                        })
                        .map(|w| cam.group(w.index))
                });
                let travel = if plane.is_some() { 0. } else { a.move_duration };
                let marker = s.markers(
                    line,
                    pad,
                    Some((&l.lines, travel, look.apply_to_verse_number)),
                );
                // Un numéro isolé sur une autre ligne ou en préfixe garde sa propre capsule.
                let numbers = line.words.iter().enumerate().filter_map(|(j, word)| {
                    let run = &s.r.runs[word.index];
                    (look.apply_to_verse_number
                        && run.verse
                        && s.verse_neighbor(line, j).is_none()
                        && current.is_some_and(|i| run.words.contains(&i)))
                    .then_some([word.x - pad, line.y, word.width + 2. * pad])
                });
                let start = out.len();
                for [left, y, w] in marker.chain(numbers) {
                    self.rect(
                        out,
                        [left, y - h * 0.5 + look.offset.unwrap_or_default(), w, h],
                        alpha(
                            look.color
                                .as_deref()
                                .map(color)
                                .unwrap_or_else(|| s.ink("wbw-color")),
                            base * look.opacity.unwrap_or(50.) / 100. * s.word_level(s.active, a),
                        ),
                        look.radius.unwrap_or(l.size * 0.2),
                        0.,
                    );
                }
                if let Some(group) = plane {
                    for q in &mut out[start..] {
                        q[14][0] = group as f32;
                    }
                }
            }
            for effect in designs
                .iter()
                .filter(|e| matches!(e.id, 308..=313 | 410 | 911 | 1114 | 1115 | 1118))
            {
                for words in line.words.chunk_by(|x, y| {
                    camera.is_none_or(|cam| cam.group(x.index) == cam.group(y.index))
                }) {
                    effect.decorations(
                        s,
                        line,
                        words,
                        l,
                        camera.is_some(),
                        |area, ink, radius, stroke| {
                            if area[2] <= 0. || area[3] <= 0. || ink[3] <= 0. {
                                return;
                            }
                            let mut q = super::instance([
                                area,
                                self.filter,
                                self.transform,
                                alpha(ink, base),
                                [0., 0., radius, stroke],
                                [0.; 4],
                                [0.; 4],
                                [0.; 4],
                            ]);
                            if let Some(cam) = camera {
                                let active = effect.id / 100 == 3
                                    && s.string("line-background-3d") == "active-word";
                                q[14] = [
                                    cam.group(words[0].index) as f32,
                                    1.,
                                    active as u8 as f32,
                                    0.,
                                ];
                            }
                            out.push(q);
                        },
                    );
                }
            }
            if animating {
                line_pose.apply(&mut out[line_start..]);
            }
            let mut rtl_underline = None;
            for (j, word) in line.words.iter().enumerate() {
                let r = &s.r.runs[word.index];
                let reveal = s.reveal(r);
                let mut opacity = base;
                if let Some(&a) = opacity_effect {
                    let target = s.word_look(a).opacity.unwrap_or(35.) / 100.
                        * s.num("group-opacity", 1.)
                        * s.num("show-subtitles", 1.);
                    opacity += (target - base) * s.level(r, a);
                }
                if let Some(a) = isolated {
                    opacity *=
                        s.word_level(s.active, a) * s.word_look(a).opacity.unwrap_or(100.) / 100.;
                }
                opacity *= r.verse_opacity(s.time);
                if let Some(&a) = reveal_text {
                    if !s.r.times.is_empty() {
                        let level = if r.verse && !s.word_look(a).verse && !alone {
                            s.word_level(r.words.first().copied().unwrap_or(s.r.times.len() - 1), a)
                        } else if !r.verse && !r.words.is_empty() {
                            s.level(r, a)
                        } else {
                            1.
                        };
                        opacity *= level;
                    }
                }
                if opacity <= 0. {
                    continue;
                }
                let local = &r.appearance;
                let inline = s.inline(r);
                let blur = inline.num("blur", 0.).max(0.);
                let mut filter = if r.part.is_empty() {
                    self.filter
                } else {
                    [
                        inline.num("brightness", 100.) / 100.,
                        inline.num("contrast", 100.) / 100.,
                        0.,
                        0.,
                    ]
                };
                let neon_enabled = inline.on("text-neon-enable") && !custom[9];
                let normal = if neon_enabled {
                    [1.; 4]
                } else {
                    inline.ink("text-color")
                };
                let mut fill = if r.verse {
                    inline.ink("verse-number-color")
                } else {
                    normal
                };

                if let Some(c) = &r.color {
                    if reveal > 0. {
                        fill = mix(fill, color(c), reveal);
                    }
                }
                let mut word_alpha = opacity
                    * if r.part.is_empty() {
                        1.
                    } else {
                        inline.num("opacity", 1.)
                    };
                let mut underline = if inline.on("underline") {
                    1.
                } else if r.underline {
                    reveal
                } else {
                    0.
                };
                word_alpha *= 1. + (local.opacity.unwrap_or(100.) / 100. - 1.) * reveal;
                let mut background = local.background_color.as_deref().map_or([0.; 4], |c| {
                    alpha(
                        color(c),
                        reveal * local.background_opacity.unwrap_or(65.) / 100.,
                    )
                });
                let reading = if reciting {
                    s.reading(r)
                } else {
                    Default::default()
                };
                let [left, width] = word.group_bounds;
                let mut pose = if per_word && (!r.verse || word_edges.iter().any(Option::is_some)) {
                    // En mode récitation, le médaillon accompagne le dernier mot associé.
                    let progress = if r.verse && word_edges.iter().flatten().any(|a| a.timed) {
                        r.words
                            .last()
                            .and_then(|&i| s.r.times.get(i))
                            .or_else(|| s.r.times.last())
                            .map(|&[a, b]| unit((s.time - a) / (b - a).max(0.001)))
                    } else {
                        reading.first
                    };
                    line_pose.group(
                        if r.verse { &word_edges } else { &self.slots },
                        "word",
                        word.group,
                        l.groups,
                        [left, line.y - word.height * 0.5, width, word.height],
                        self.scene,
                        rtl,
                        progress,
                        spans.get(word.group).copied(),
                    )
                } else {
                    line_pose
                };
                let center = [left + width * 0.5, line.y];
                let mut fx = WordEffects {
                    reading: if r.verse { Default::default() } else { reading },
                    order: word.group as f32 / l.groups.saturating_sub(1).max(1) as f32,
                    width: l.width,
                    filter_sweep: None,
                    neon_sweeps: [[0.; 4]; 2],
                    extra: None,
                };
                let reflection = shimmer.map(|a| {
                    let (start, width, phase) = match a.unit {
                        "word" => (left, width, a.shimmer(word.group, l.groups)),
                        "line" => (x, line.width, a.shimmer(line_no, l.lines.len())),
                        _ => (-l.width * 0.5, l.width, a.progress),
                    };
                    (
                        start + width * (phase * 1.5 - 0.25),
                        width.max(1.),
                        a.intensity,
                    )
                });
                let begin = out.len();
                let underline_start = underlines.len();
                let bounds = [word.x, word.width, word.height];
                let mut background_bounds = bounds;
                let mut underline_bounds = bounds;
                // Les effets de couleur ne doivent pas masquer les règles du tajwid.
                let tajweed = r
                    .font
                    .as_deref()
                    .and_then(|f| f.split(',').next())
                    .is_some_and(|name| name.ends_with("-v4"));
                let mut tint = r.color.is_some() && reveal > 0.;
                for &a in wbw.iter().filter(|a| {
                    !matches!(a.variant, 3 | 6 | 10 | 11 | 13 | 20)
                        && !(measured && a.variant == 5)
                        && !r.words.is_empty()
                        && !s.r.times.is_empty()
                }) {
                    let look = s.word_look(a);
                    let accent = look
                        .color
                        .as_deref()
                        .map(color)
                        .unwrap_or_else(|| s.ink("wbw-color"));
                    let level = s.level(r, a);
                    if level <= 0. {
                        continue;
                    }
                    tint |= (a.variant < 2 || a.variant == 7 && look.tint.unwrap_or(false))
                        && look.opacity != Some(0.);
                    // Les effets empilés peuvent choisir séparément de lier le numéro.
                    let neighbor = look
                        .apply_to_verse_number
                        .then(|| s.verse_neighbor(line, j))
                        .flatten()
                        .filter(|&i| s.level(&s.r.runs[line.words[i].index], a) > 0.);
                    let [x, width, height] = neighbor.map_or(bounds, |i| {
                        let other = &line.words[i];
                        let x = word.x.min(other.x);
                        [
                            x,
                            (word.x + word.width).max(other.x + other.width) - x,
                            word.height.max(other.height),
                        ]
                    });
                    let pivot = if neighbor.is_some() {
                        [x + width * 0.5, line.y]
                    } else {
                        center
                    };
                    fx.recite(a, &mut pose, &mut fill, accent, look, pivot, level);
                    if r.verse && neighbor.is_some() && matches!(a.variant, 2 | 8 | 9) {
                        continue;
                    }
                    let ink = alpha(
                        accent,
                        word_alpha
                            * level
                            * look
                                .opacity
                                .unwrap_or(if a.variant == 8 { 55. } else { 100. })
                            / 100.,
                    );
                    match a.variant {
                        2 => {
                            let progress = if look.instant
                                || !reading.active
                                || r.words
                                    .iter()
                                    .any(|&i| i < s.active && look.keep == Some(true))
                            {
                                1.
                            } else {
                                reading.progress
                            };
                            let Some([start, w]) = s.underline_span(
                                &l.lines,
                                line_no,
                                j,
                                look.apply_to_verse_number,
                                progress,
                            ) else {
                                continue;
                            };
                            self.rect(
                                &mut underlines,
                                [
                                    start,
                                    line.y + look.offset.unwrap_or(l.size * 0.46),
                                    w,
                                    look.thickness.unwrap_or(3.),
                                ],
                                ink,
                                0.,
                                0.,
                            );
                        }
                        8 | 9 => {
                            let bar = a.variant == 9;
                            let padding = look.padding_x.unwrap_or(6.);
                            let h = if bar {
                                look.thickness.unwrap_or(if s.on("line-background-enable") {
                                    s.num("line-background-height", 12.)
                                } else {
                                    12.
                                })
                            } else {
                                height + 2. * look.padding_y.unwrap_or(2.)
                            };
                            let y = line.y
                                + look.offset.unwrap_or(if bar {
                                    if s.on("line-background-enable") {
                                        s.num("line-background-position", 15.)
                                    } else {
                                        15.
                                    }
                                } else {
                                    0.
                                })
                                - h * 0.5;
                            let adjacent = |index: usize| {
                                line.words.get(index).is_some_and(|other| {
                                    let run = &s.r.runs[other.index];
                                    s.level(run, a) > 0.
                                })
                            };
                            let first = j.min(neighbor.unwrap_or(j));
                            let last = j.max(neighbor.unwrap_or(j));
                            let joined = [first > 0 && adjacent(first - 1), adjacent(last + 1)];
                            let [left, right] = if rtl { [joined[1], joined[0]] } else { joined };
                            let pad = [left, right].map(|join| {
                                if bar && join {
                                    l.size * 0.15
                                } else {
                                    padding
                                }
                            });
                            self.bar(
                                out,
                                [x - pad[0], y, width + pad[0] + pad[1], h],
                                ink,
                                [left, right].map(|join| {
                                    if bar && join {
                                        0.
                                    } else {
                                        look.radius.unwrap_or(6.)
                                    }
                                }),
                            );
                        }
                        12 => {
                            for pair in look.css.as_deref().unwrap_or("color: #ffd17a").split(';') {
                                if let Some((name, value)) = pair.split_once(':') {
                                    let value = value.trim().trim_end_matches("!important").trim();
                                    match name.trim() {
                                        "color" => {
                                            tint = true;
                                            fill = mix(fill, color(value), level)
                                        }
                                        "background" | "background-color" => {
                                            if !r.verse || neighbor.is_none() {
                                                background_bounds = [x, width, height];
                                                background = mix(background, color(value), level);
                                            }
                                        }
                                        "opacity" => {
                                            word_alpha *= 1.
                                                + (value.parse::<f32>().unwrap_or(1.).clamp(0., 1.)
                                                    - 1.)
                                                    * level
                                        }
                                        "text-decoration" => {
                                            if !r.verse || neighbor.is_none() {
                                                underline_bounds = [x, width, height];
                                                underline += (if value.contains("underline") {
                                                    1.
                                                } else {
                                                    0.
                                                } - underline)
                                                    * level;
                                            }
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
                for &a in &filters {
                    fx.filter(a, &mut pose, &mut fill, &mut filter);
                }
                let tube = if neon_enabled {
                    let c = inline.ink("text-neon-color");
                    let radius = inline.num("text-intensity", 0.);
                    Some(neon.iter().fold((c, radius), |(ink, r), &a| {
                        fx.neon(a, ink, r, &mut fill, &mut pose)
                    }))
                } else {
                    None
                };
                if background[3] > 0. {
                    let [left, width, height] = background_bounds;
                    let x = local.padding_x.unwrap_or(4.);
                    let y = local.padding_y.unwrap_or(2.);
                    self.rect(
                        out,
                        [
                            left - x,
                            line.y - height * 0.5 - y,
                            width + 2. * x,
                            height + 2. * y,
                        ],
                        alpha(background, word_alpha),
                        local.radius.unwrap_or(5.),
                        0.,
                    );
                }
                if underline > 0. {
                    let ink = local.underline_color.as_deref().map(color).unwrap_or(fill);
                    let h = local.thickness.unwrap_or(l.size * 0.08);
                    let y = local.offset.unwrap_or_else(|| {
                        if !rtl {
                            return l.size * 0.30;
                        }
                        // Suivre les signes sous la ligne et l’agrandissement, sans les guides.
                        *rtl_underline.get_or_insert_with(|| {
                            line.words
                                .iter()
                                .flat_map(|w| &w.tiles)
                                .filter(|t| t.guide.is_none())
                                .map(|t| t.origin[1] + t.area[3] / t.mask_scale + l.size * 0.06)
                                .fold(l.size * 0.30, f32::max)
                        })
                    });
                    // Un seul segment inline reste souligné dans les espaces entre deux mots.
                    let [mut left, width, _] = underline_bounds;
                    let mut right = left + width;
                    if let Some(next) = line.words.get(j + 1).filter(|v| v.index == word.index) {
                        if next.x > word.x {
                            right = next.x;
                        } else {
                            left = next.x + next.width;
                        }
                    }
                    self.rect(
                        &mut underlines,
                        [left, line.y + y, right - left, h],
                        alpha(ink, word_alpha * underline),
                        0.,
                        0.,
                    );
                }
                if let (Some(frame), Some(key)) = (frame.as_deref_mut(), &r.edit) {
                    if s.r.camera.is_none()
                        && word_alpha > 0.
                        && pose.opacity > 0.
                        && s.text_fade() > 0.
                    {
                        frame.words.push(super::geometry::WordHit(
                            key.clone(),
                            [word.x, line.y - word.height * 0.5, word.width, word.height],
                            pose.affine(),
                            None,
                            s.r.id.clone(),
                        ));
                    }
                }
                let back = glyphs.len();
                let front = foreground.len();
                for tile in &word.tiles {
                    let mut word_alpha = word_alpha * tile.guide.map_or(1., |i| guide_alpha[i]);
                    let progress = tile.reveal;
                    let width = tile.width;
                    if progress == 0. {
                        word_alpha = 0.;
                    }
                    if width <= 0. || word_alpha <= 0. {
                        continue;
                    }
                    let layer_start = glyphs.len();
                    let fill_start = foreground.len();
                    let area = [
                        word.x + tile.origin[0],
                        line.y + tile.origin[1],
                        width,
                        tile.area[3] / tile.mask_scale,
                    ];
                    let paint = |to: &mut Vec<Instance>,
                                 ink: Color,
                                 offset: Point,
                                 sigma: f32,
                                 channel: f32| {
                        // Une image couleur utilise le canal image, jamais les masques de contour.
                        if ink[3] > 0. && !tile.bitmap {
                            let mut rect = area;
                            rect[0] += offset[0];
                            rect[1] += offset[1];
                            to.push(super::instance([
                                rect,
                                tile.area,
                                self.transform,
                                alpha(ink, word_alpha),
                                [channel, sigma, tile.mask_scale, 0.],
                                filter,
                                [0.; 4],
                                [0.; 4],
                            ]));
                        }
                    };
                    if let Some((c, offset, sigma)) = shadow_style {
                        let (ink, at, soft) = shadow
                            .iter()
                            .fold((c, offset, sigma), |(ink, at, soft), &a| {
                                fx.shadow(a, ink, at, soft)
                            });
                        paint(&mut glyphs, ink, at, soft + blur, 1.);
                        if shadow.iter().any(|a| a.variant == 4) {
                            paint(
                                &mut glyphs,
                                [1., 0.4, 0.5, c[3]],
                                [-at[0], at[1]],
                                soft + blur,
                                1.,
                            );
                        }
                    }
                    if let Some(c) = &local.shadow_color {
                        paint(
                            &mut glyphs,
                            alpha(
                                color(c),
                                reveal * local.shadow_opacity.unwrap_or(75.) / 100.,
                            ),
                            [local.shadow_x.unwrap_or(2.), local.shadow_y.unwrap_or(3.)],
                            local.shadow_blur.unwrap_or(4.) + blur,
                            1.,
                        );
                    }
                    if let Some((ink, radius)) = tube {
                        let start = glyphs.len();
                        // Le liseré du tube reste fin, même quand la diffusion augmente.
                        let strength = radius / (radius + 10.);
                        for f in [1.5, 0.7, 0.25] {
                            paint(&mut glyphs, ink, [0.; 2], radius * f + blur, 3.);
                        }
                        if radius > 0. {
                            paint(&mut glyphs, ink, [0.; 2], blur, 2.);
                        }
                        for q in &mut glyphs[start..] {
                            q[4][3] = if q[4][0] == 2. {
                                (l.size * 0.05 * strength).min(4.)
                            } else {
                                1. + 2. * strength
                            };
                            // Si le filtre occupe le remplissage, le reflet néon suit ses halos.
                            if fx.filter_sweep.is_some() {
                                q[8..10].copy_from_slice(&fx.neon_sweeps);
                            }
                        }
                    }
                    let mut halo = |ink: Color, radius: f32| {
                        for f in [1., 0.5, 0.25] {
                            paint(&mut glyphs, ink, [0.; 2], radius * f + blur, 1.);
                        }
                    };
                    if inline.on("text-glow-enable") && !custom[4] {
                        let c = inline.ink("text-glow-color");
                        let radius = inline.num("text-glow-blur", 0.);
                        let (ink, blur) = glow.iter().fold((c, radius), |(ink, radius), &a| {
                            fx.glow(a, ink, radius, center[0])
                        });
                        halo(ink, blur);
                    }
                    if let Some(glow) = &r.glow {
                        if reveal > 0. {
                            halo(
                                alpha(
                                    color(glow),
                                    reveal * local.glow_intensity.unwrap_or(100.) / 100.,
                                ),
                                local.glow_radius.unwrap_or(12.),
                            );
                        }
                    }

                    if let Some((ink, radius)) = fx.extra {
                        halo(ink, radius);
                    }
                    if pose.light() > 0. {
                        halo(fill, pose.light());
                    }
                    let mut fill_ink = if tint && !tajweed {
                        fill
                    } else {
                        tile.color.unwrap_or(fill)
                    };
                    if let Some(ink) = local
                        .outline_color
                        .as_deref()
                        .map(|c| {
                            alpha(
                                color(c),
                                reveal * local.outline_opacity.unwrap_or(100.) / 100.,
                            )
                        })
                        .or(stroke)
                    {
                        let mut ink = ink;
                        let mut spread = 0.;
                        let mut shaders = [[0.; 4]; 2];
                        for &a in &outline {
                            let (color, amount, shader) = fx.outline(a, ink);
                            ink = color;
                            spread += amount;
                            if shader[0] != 0. {
                                shaders[usize::from(shaders[0][0] != 0.)] = shader;
                            }
                        }
                        let start = foreground.len();
                        paint(&mut foreground, ink, [0.; 2], blur, 2.);
                        if let Some(q) = foreground.get_mut(start) {
                            q[4][3] = spread.min(6.);
                            q[8..10].copy_from_slice(&shaders);
                        }
                        if let Some(a) = outline.iter().find(|a| a.variant == 5) {
                            fill_ink[3] *= a.progress;
                        }
                    }
                    let start = foreground.len();
                    paint(&mut foreground, fill_ink, [0.; 2], blur, 1.);
                    if tile.bitmap {
                        foreground.push(super::instance([
                            area,
                            tile.area,
                            self.transform,
                            alpha(fill_ink, word_alpha),
                            [-1., 0., 0., 0.],
                            filter,
                            [0.; 4],
                            [0.; 4],
                        ]));
                    } else if let Some(q) = foreground.get_mut(start) {
                        if tile.color.is_none() {
                            if let Some(sweep) = fx.filter_sweep {
                                q[8] = sweep;
                            } else {
                                q[8..10].copy_from_slice(&fx.neon_sweeps);
                            }
                        }
                        // Le reflet reste indépendant des balayages néon et filtre.
                        if let Some((at, width, intensity)) = reflection {
                            q[5][2] = at - q[0][0];
                            q[5][3] = width;
                            q[4][3] = intensity;
                        }
                        if tile.guide.is_none() {
                            for effect in &designs {
                                if !matches!(effect.id, 308..=313 | 1114 | 1115 | 1118)
                                    && !(r.verse && effect.a.timed)
                                {
                                    effect.glyph(
                                        q,
                                        &mut glyphs,
                                        em,
                                        fx.order,
                                        effect.phase(s, r),
                                        rtl,
                                        line.y,
                                    );
                                }
                            }
                        }
                    }
                    if progress > 0. && progress < 1. {
                        for q in glyphs[layer_start..]
                            .iter_mut()
                            .chain(&mut foreground[fill_start..])
                        {
                            // Le tracé, son contour et son halo partagent le même front de lecture.
                            q[13] = [130., progress, area[0], width];
                        }
                    }
                }
                if !r.madds.is_empty() && word.tiles.len() > 1 {
                    // Les contours des fragments du madd doivent rester sous toute l’encre du mot.
                    foreground[front..].sort_by_key(|q| q[4][0] != 2.);
                }
                if animating {
                    pose.apply(&mut out[begin..]);
                    pose.apply(&mut underlines[underline_start..]);
                    pose.apply(&mut glyphs[back..]);
                    pose.apply(&mut foreground[front..]);
                }
                if let Some(camera) = &s.r.camera {
                    // L’indice négatif suit l’encre pendant le tri en profondeur, sans les halos.
                    if frame.is_some() && !s.neighbor && r.edit.is_some() {
                        for q in &mut foreground[front..] {
                            q[14][1] = -((word.index + 1) as f32);
                        }
                    }
                    for q in out[begin..]
                        .iter_mut()
                        .chain(&mut underlines[underline_start..])
                        .chain(&mut glyphs[back..])
                        .chain(&mut foreground[front..])
                    {
                        q[14][0] = camera.group(word.index) as f32;
                    }
                }
            }
        }
        out.append(&mut underlines);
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
        mut geometry: Option<&mut FrameGeometry>,
        gpu: Upload<'_>,
    ) -> Result<(Uniforms, Point, Vec<Instance>, Vec<(i32, u32, bool)>, f64), String> {
        let Some(c) = atlas.at(time_ms) else {
            let size = atlas.captions.first().map_or([1920., 1080.], |c| c.size);
            if let Some(frame) = geometry {
                frame.begin(size, 0);
            }
            return Ok((super::EMPTY_OVERLAY, size, Vec::new(), Vec::new(), time_ms));
        };
        let t = time_ms;
        let Some(g) = c.rows.iter().find(|r| r.id == "global") else {
            return Err("global".into());
        };
        let global = State::new(g, t, 0.);
        // Durée propre aux décors et au surlignage mot à mot.
        let fade_ms = 500.;
        let mut promotion = Row::default();
        if card > 0. {
            promotion.id = "qc-promotion".into();
            promotion.z = i32::MAX;
            promotion
                .styles
                .insert("bitmap".into(), Value::from("qc-promotion"));
            promotion.styles.insert("opacity".into(), Value::from(card));
        }
        let mut scene_ms = time_ms;
        let mut states = Vec::with_capacity(c.rows.len());
        for r in c
            .rows
            .iter()
            .filter(|r| r.id != "global" && card < 1.)
            .chain((card > 0.).then_some(&promotion))
        {
            let mut state = State::new(r, t, fade_ms);
            // Au survol, le décor suit exactement la même image que le texte pilote.
            if atlas.hover.is_some()
                && r.camera.is_some()
                && atlas.environment(t).is_some_and(|e| e.pilot == r.id)
            {
                scene_ms = state.time;
            }
            let next = state.camera_neighbor(atlas, 1);
            if let Some(previous) = state.camera_neighbor(atlas, 0) {
                states.push(previous);
            }
            states.push(state);
            states.extend(next);
        }
        let mut empty = self.x == 0 && self.y == 0;
        let mut limit = 4.;
        'attempt: loop {
            let mut peak = 1.;
            let mut images = HashMap::new();
            let mut items = Vec::new();
            for s in &states {
                if s.r.id == "audio-visualizer" || s.num("show-subtitles", 1.) <= 0. {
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
                    self.decoration(&gpu, s, c.size, geometry.is_some())
                        .map(|instance| {
                            if let Some((mut q, ink)) = instance {
                                if s.r.id != "video-frame" {
                                    let slots = s.text_slots();
                                    let pose = Pose::new(q[2]).group(
                                        &slots, "block", 0, 1, q[0], c.size, false, None, None,
                                    );
                                    pose.apply(std::slice::from_mut(&mut q));
                                }
                                images.insert(s.r.id.as_str(), (q, ink));
                            }
                            None
                        })
                } else {
                    self.layout(&gpu, s, c.size[0], limit, &mut peak).map(Some)
                };
                let layout = match result {
                    Ok(Some(l)) => l,
                    Ok(None) => continue,
                    Err(e) if e == "atlas" && (!empty || peak > 1.) => {
                        // Après un essai à vide, sauter les paliers qui recréeraient les mêmes masques.
                        if empty {
                            limit = peak * 0.5;
                        }
                        empty = true;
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
                let angle = s.num("rotation", 0.).to_radians();
                let k = s.scale();
                let (a, b) = (angle.cos() * k, angle.sin() * k);
                // Le pivot du cadre reste fixe après rotation et mise à l'échelle.
                let x = layout.width * (s.num("anchor-x", 50.) / 100. - 0.5);
                let y = layout.height * (s.num("anchor-y", 50.) / 100. - 0.5);
                let transform = [
                    c.size[0] * 0.5 + s.num("horizontal-position", 0.) + (1. - a) * x + b * y,
                    c.size[1] * 0.5 + s.num("vertical-position", 0.) + (1. - a) * y - b * x,
                    a,
                    b,
                ];
                let opacity =
                    s.num("opacity", 1.) * s.num("group-opacity", 1.) * s.num("show-subtitles", 1.);
                items.push(PaintRow {
                    s,
                    slots: s.text_slots(),
                    pose: Pose::new(transform),
                    scene: c.size,
                    layout,
                    transform,
                    opacity,
                    collision_y: 0.,
                    band: [0., c.size[1]],
                    background_range: 0..0,
                    filter: [
                        s.num("brightness", 100.) / 100.,
                        s.num("contrast", 100.) / 100.,
                        0.,
                        0.,
                    ],
                });
            }

            // Le libellé et sa calligraphie réservent leur place même à opacité nulle.
            for j in 0..items.len() {
                let s = &items[j].s;
                if s.r.subtitle {
                    continue;
                }
                let gap = s.num("label-gap", 0.);
                let dy = match s.r.id.as_str() {
                    "surah-name:arabic" | "reciter-name:arabic" => {
                        let label = items.get(j + 1).filter(|next| {
                            s.r.id.strip_suffix(":arabic") == Some(next.s.r.id.as_str())
                        });
                        let height = label.map_or(0., |latin| latin.layout.height);
                        -(height + gap) * 0.5
                    }
                    "surah-name" | "reciter-name" => {
                        let height = if s.on("plain-name") {
                            155.
                        } else {
                            1.5 * s.num("calligraphy-size", 0.)
                        };
                        (height + gap) * 0.5
                    }
                    _ => continue,
                };
                items[j].transform[1] += dy;
            }
            if let Some(frame) = geometry.as_deref_mut() {
                frame.begin(c.size, items.len() + images.len());
            }
            if global.on("anti-collision") {
                // Dans l'aperçu seul, conserver les décalages de départ et signaler les contacts
                // pendant la manipulation libre. La position saisie incorpore déjà son décalage.
                let drag = geometry
                    .as_ref()
                    .and_then(|_| global.get("preview-drag").as_object());
                let target = drag.and_then(|d| d.get("target")?.as_str());
                if let Some(offsets) = drag.and_then(|d| d.get("offsets")?.as_object()) {
                    for item in &mut items {
                        if let Some(dy) = offsets.get(&item.s.r.id).and_then(|v| v.as_f64()) {
                            item.collision_y = dy as f32;
                            item.transform[1] += item.collision_y;
                        }
                    }
                }
                let space = global.num("spacing", 0.);
                for _ in 0..4 {
                    let mut moved = false;
                    for i in 0..items.len() {
                        for j in (i + 1)..items.len() {
                            if items[i].s.neighbor
                                || items[j].s.neighbor
                                || !items[i].s.r.subtitle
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
                            if let (Some(id), Some(frame)) = (target, geometry.as_deref_mut()) {
                                let pair = [&items[i].s.r.id, &items[j].s.r.id];
                                if pair.iter().any(|name| name.as_str() == id) {
                                    for name in pair {
                                        if !frame.collisions.contains(name) {
                                            frame.collisions.push(name.clone());
                                        }
                                    }
                                }
                                continue;
                            }
                            let (idx, offset) = if a[1] > b[1] {
                                (i, b[3] - a[1])
                            } else {
                                (j, a[3] - b[1])
                            };
                            let dy = (offset + space).max(0.);
                            items[idx].transform[1] += dy;
                            if geometry.is_some() {
                                items[idx].collision_y += dy;
                            }
                            moved = true;
                        }
                    }
                    if !moved {
                        break;
                    }
                }
                // Garder le cadrage initial de chaque piste pendant le geste. Seule la bande
                // de la cible suit le pointeur, y compris pour ses mots voisins.
                let drag_y = drag
                    .and_then(|d| d.get("originY")?.as_f64())
                    .and_then(|origin| {
                        items
                            .iter()
                            .find(|row| !row.s.neighbor && Some(row.s.r.id.as_str()) == target)
                            .map(|row| row.s.num("vertical-position", 0.) - origin as f32)
                    })
                    .unwrap_or(0.);
                for i in 0..items.len() {
                    if items[i].s.r.camera.is_none() {
                        continue;
                    }
                    let mut band = [0., c.size[1]];
                    let dy = if Some(items[i].s.r.id.as_str()) == target {
                        drag_y
                    } else {
                        0.
                    };
                    let cy = items[i].transform[1] - dy;
                    for other in &items {
                        if other.s.neighbor
                            || other.s.r.id == items[i].s.r.id
                            || !other.s.r.subtitle
                            || other.s.r.runs.is_empty()
                            || other.opacity <= 0.
                        {
                            continue;
                        }
                        let [_, mut top, _, mut bottom] = other.bounds();
                        if Some(other.s.r.id.as_str()) == target {
                            top -= drag_y;
                            bottom -= drag_y;
                        }
                        if top > cy {
                            band[1] = band[1].min(top)
                        }
                        if bottom < cy {
                            band[0] = band[0].max(bottom)
                        }
                    }
                    items[i].band = band.map(|edge| edge + dy);
                }
            }
            let mut out = Vec::new();
            let mut iter = items.iter_mut().peekable();
            let mut offsets = Vec::new();
            let mut pending: Option<(&State, &Camera, std::ops::Range<usize>, Projection)> = None;
            for s in &states {
                offsets.push((s.r.z, out.len() as u32, s.r.subtitle));
                if s.r.id == "audio-visualizer" {
                    visualizer(s, c.size, gpu.waveform, &mut out, geometry.as_deref_mut());
                } else if let Some((q, ink)) = images.remove(s.r.id.as_str()) {
                    if let Some(frame) = geometry.as_deref_mut() {
                        frame.image(&s.r.id, &q, ink);
                    }
                    out.push(q)
                } else if iter.peek().is_some_and(|item| std::ptr::eq(item.s, s)) {
                    let item = iter.next().unwrap();
                    let start = out.len();
                    let (w, h) = (item.layout.width, item.layout.height);
                    item.pose = Pose::new(item.transform).group(
                        &item.slots,
                        "block",
                        0,
                        1,
                        [-w * 0.5, -h * 0.5, w, h],
                        item.scene,
                        item.s.rtl(),
                        None,
                        None,
                    );
                    if !s.neighbor {
                        item.background(&mut out);
                    }
                    // Un fond indépendant reste en place pendant les entrées et sorties du texte.
                    if !matches!(
                        s.string("background-timing"),
                        "always-visible" | "custom-timing"
                    ) {
                        item.pose.apply(&mut out[start..]);
                    }
                    if geometry.is_some() {
                        item.background_range = start..out.len();
                    }

                    let start = out.len();
                    let stretched = item.stretched_layout();
                    item.draw(stretched.as_ref(), &mut out, geometry.as_deref_mut());
                    // Le style d'un mot peut remplacer son opacité, mais pas le fondu du calque.
                    let opacity = s.text_fade();
                    if opacity < 1. {
                        for quad in &mut out[start..] {
                            quad[3][3] *= opacity;
                        }
                    }
                    if let Some(camera) = &s.r.camera {
                        let mut projection = camera.project(
                            s,
                            stretched.as_ref().unwrap_or(&item.layout),
                            c.size,
                            item.band,
                            item.collision_y,
                            item.transform,
                            &mut out,
                            start,
                        );
                        if s.madd().is_some() {
                            projection.frame = Some([w, h]);
                        }
                        // Chaque projection conserve les groupes de mots de sa propre caméra.
                        if let Some((previous, previous_camera, range, mut left)) = pending.take() {
                            left.separate(&mut projection, camera, c.size[0]);
                            previous_camera.apply(
                                previous,
                                left,
                                &mut out[range],
                                geometry.as_deref_mut(),
                            );
                        }
                        if iter.peek().is_some_and(|next| {
                            next.s.r.id == s.r.id
                                && next.s.r.camera.is_some()
                                && next.s.neighbor != s.neighbor
                        }) {
                            pending = Some((s, camera, start..out.len(), projection));
                        } else {
                            camera.apply(s, projection, &mut out[start..], geometry.as_deref_mut());
                        }
                    } else if let Some(frame) = geometry.as_deref_mut() {
                        frame.text(
                            &s.r.id,
                            item.pose.affine(),
                            [item.layout.width, item.layout.height, item.layout.size],
                            item.layout.font_size_limit,
                            item.collision_y,
                            &out[start..],
                            &out[item.background_range.clone()],
                        );
                    }
                }
            }
            let stack = if gpu.motion { atlas.motions() } else { &[] };
            use super::super::motion::{pose, View3d};
            let visibility = View3d::sample(stack, "composition", "", t).visibility();
            if visibility < 1. || stack.iter().any(|m| m.is_text()) {
                for (i, s) in states.iter().enumerate() {
                    let transform = pose(stack, "text", &s.r.id, t, c.size);
                    let alpha = visibility * View3d::sample(stack, "text", &s.r.id, t).visibility();
                    if transform == super::super::motion::Pose::STILL && alpha == 1. {
                        continue;
                    }
                    let end = offsets.get(i + 1).map_or(out.len(), |o| o.1 as usize);
                    for q in &mut out[offsets[i].1 as usize..end] {
                        transform.glyph(q);
                        q[3][3] *= alpha;
                    }
                }
            }
            return Ok((global.overlay(), c.size, out, offsets, scene_ms));
        }
    }
}
