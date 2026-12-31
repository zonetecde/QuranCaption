//! Apparence propre à chaque animation. Les dimensions suivent la taille composée du texte.
use super::{alpha, color, mix, timing::Sample, unit, Color, Instance, Line, Run, State, Word};
use serde::Deserialize;
use std::{collections::HashMap, f32::consts::TAU, sync::LazyLock};

/// Décode les encres une seule fois à l’ouverture de la scène.
fn ink<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Color, D::Error> {
    Ok(color(&String::deserialize(d)?))
}

#[derive(Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Design {
    #[serde(deserialize_with = "ink")]
    color: Color,
    #[serde(deserialize_with = "ink")]
    accent: Color,
    #[serde(deserialize_with = "ink")]
    secondary: Color,
    #[serde(deserialize_with = "ink")]
    border_color: Color,
    opacity: f32,
    weight: f32,
    reach: f32,
    radius: f32,
    offset: f32,
    softness: f32,
    pad_x: f32,
    pad_y: f32,
    stretch: f32,
    border_enabled: bool,
    border_width: f32,
    border_opacity: f32,
    travel: f64,
    count: f32,
}

pub(super) struct Effect<'a> {
    pub id: usize,
    pub a: Sample,
    d: std::borrow::Cow<'a, Design>,
}

/// Les appels sans réglages utilisent le même catalogue que l’inspecteur.
pub(super) fn preset(family: usize, variant: usize) -> Option<&'static Design> {
    static DESIGNS: LazyLock<HashMap<usize, Design>> = LazyLock::new(|| {
        let raw: HashMap<String, Design> = serde_json::from_str(include_str!(
            "../../../../src/lib/classes/styles/definitions/animationDesigns.json"
        ))
        .expect("animationDesigns");
        raw.into_iter()
            .map(|(key, value)| {
                let (f, v) = key.split_once('-').unwrap();
                (
                    f.parse::<usize>().unwrap() * 100 + v.parse::<usize>().unwrap(),
                    value,
                )
            })
            .collect()
    });
    if !(3..=11).contains(&family) || variant < if family == 11 { 14 } else { 8 } || variant >= 100
    {
        return None;
    }
    DESIGNS.get(&(family * 100 + variant))
}

impl<'a> Effect<'a> {
    /// Associe la variante à ses paramètres, sans réinterpréter les anciennes animations.
    pub fn new(family: usize, a: Sample, design: Option<&'a Design>) -> Option<Self> {
        let defaults = preset(family, a.variant)?;
        Some(Self {
            id: family * 100 + a.variant,
            a,
            d: std::borrow::Cow::Borrowed(design.unwrap_or(defaults)),
        })
    }

    /// Ne copie le modèle que pour les réglages animés.
    pub fn sampled(mut self, parameters: &super::super::media::Parameters, ms: f64) -> Self {
        for (key, curve) in &parameters.0 {
            let field = match key.as_str() {
                "weight" => &mut self.d.to_mut().weight,
                "opacity" => &mut self.d.to_mut().opacity,
                "offset" => &mut self.d.to_mut().offset,
                "reach" => &mut self.d.to_mut().reach,
                "radius" => &mut self.d.to_mut().radius,
                "softness" => &mut self.d.to_mut().softness,
                "padX" => &mut self.d.to_mut().pad_x,
                "padY" => &mut self.d.to_mut().pad_y,
                "stretch" => &mut self.d.to_mut().stretch,
                "borderWidth" => &mut self.d.to_mut().border_width,
                "borderOpacity" => &mut self.d.to_mut().border_opacity,
                _ => continue,
            };
            *field = curve.at(ms);
        }
        self
    }

    /// Envoie les paramètres du motif dans les emplacements réservés aux effets de la boîte.
    pub fn panel(&self, q: &mut Instance, em: f32, rtl: bool) {
        let d = &*self.d;
        q[3] = alpha(d.color, q[3][3] * d.opacity * 0.01);
        q[4][2] = d.radius * em;
        q[5] = [0.; 4];
        q[8] = [
            -(self.id as f32),
            self.a.progress,
            d.weight * em,
            d.reach * em,
        ];
        q[9] = d.accent;
        q[10] = d.secondary;
        q[11] = [if rtl { -1. } else { 1. }, d.count, em, 0.];
    }

    /// Produit un repère de lecture continu pour les traductions, les groupes et les silences.
    pub fn phase(&self, s: &State, r: &Run) -> Phase {
        let d = &*self.d;
        let mut phase = Phase::default();
        if r.verse {
            return phase;
        }
        for &i in &r.words {
            let Some(&[start, end]) = s.r.times.get(i) else {
                continue;
            };
            let len = (end - start).max(0.001);
            let t = s.time;
            let window = d.travel.min(len * 0.48);
            let step = |delta: f64| {
                if window <= 0. {
                    if delta >= 0. {
                        1.
                    } else {
                        0.
                    }
                } else {
                    smooth(unit(delta / window + 0.5))
                }
            };
            let enter = if i == 0 || s.r.times[i - 1][1] < start {
                unit((t - start) / window.max(0.001))
            } else {
                step(t - start)
            };
            let exit = if s.r.times.get(i + 1).is_none_or(|next| next[0] > end) {
                unit((end - t) / window.max(0.001))
            } else {
                step(end - t)
            };
            phase.level = phase.level.max(enter.min(exit));
            phase.read = phase.read.max(unit((t - start) / len));
            phase.tail = phase
                .tail
                .max(enter * (1. - unit((t - end) / d.travel.max(0.001))));
        }
        phase
    }

    /// Place les accents qui suivent les mots. En 3D chaque repère appartient au plan de son texte.
    pub fn decorations(
        &self,
        s: &State,
        line: &Line,
        words: &[Word],
        layout: &super::Layout,
        planes: bool,
        mut draw: impl FnMut(Color, Color, f32, f32),
    ) {
        let d = &*self.d;
        let em = layout.size * 0.01;
        let Some([l, w]) = s.line_span(words, 0., false) else {
            return;
        };
        let y = line.y + d.offset * em;
        let tint = alpha(d.color, d.opacity * 0.01);
        let accent = alpha(d.accent, d.opacity * 0.01);
        let h = d.weight * em;
        let reach = d.reach * em;
        let t = self.a.progress;
        let dir = if s.rtl() { -1. } else { 1. };
        let at = |q: f32| l + w * (if dir < 0. { 1. - q } else { q });
        let mut dot =
            |x: f32, y: f32, r: f32, c: Color| draw([x - r, y - r, 2. * r, 2. * r], c, r, 0.);
        match self.id {
            309 => {
                let p = smooth(t * 2.);
                // Ne pas empiler toute l'onde sur un seul pixel au début du ruban.
                let length = w * p;
                if length <= 0. {
                    return;
                }
                let n = 36;
                let step = length / n as f32;
                let amplitude = reach.min(length * 0.25) * (1. - p);
                for i in 0..n {
                    let q = i as f32 / n as f32;
                    let x = at(q * p);
                    let wave = (8. * q - TAU * t).sin() * amplitude;
                    draw(
                        [
                            x - if dir < 0. { step } else { 0. },
                            y + wave - h / 2.,
                            step + em.min(step),
                            h,
                        ],
                        mix(tint, accent, q),
                        em,
                        0.,
                    );
                }
            }
            312 => {
                let mid = l + w / 2.;
                let length = (w * 0.5 - reach).max(0.) * smooth(t * 2.7);
                for side in [-1., 1.] {
                    draw(
                        [
                            mid + side * reach + if side < 0. { -length } else { 0. },
                            y - h * 0.5,
                            length,
                            h,
                        ],
                        tint,
                        h * 0.5,
                        0.,
                    );
                    draw(
                        [mid + side * (reach + length) - h, y - h, 2. * h, 2. * h],
                        accent,
                        h,
                        0.,
                    );
                }
                draw(
                    [mid - reach * 0.7, y - reach * 0.7, reach * 1.4, reach * 1.4],
                    tint,
                    reach * 0.7,
                    h,
                );
            }
            410 => {
                for i in 0..12 {
                    let q = i as f32 / 11.;
                    let f = (unit((2.6 * t - q) as f64) * TAU * 0.5).sin();
                    let z = line.y - d.offset * em + (q * 41.).cos() * em * 8.;
                    dot(at(q), z, h * f, tint)
                }
            }
            311 | 911 | 1114 | 1115 | 1118 => {
                let mut paint_marker = |x: f32, cy: f32, width: f32, level: f32, moving: f32| {
                    let center = x + width / 2.;
                    let y = cy + d.offset * em;
                    let ink = alpha(tint, level);
                    match self.id {
                        311 => {
                            draw([x, y - h * 0.5, width, h], ink, h * 0.5, 0.);
                            let tip = center + dir * width * 0.5;
                            draw(
                                [tip - reach, y - reach, 2. * reach, 2. * reach],
                                alpha(accent, level),
                                reach,
                                0.,
                            );
                        }
                        911 => {
                            draw([l, y - h * 0.5, w, h], alpha(tint, 0.34), h * 0.5, 0.);
                            let start = at(0.);
                            draw(
                                [start.min(center), y - h * 0.5, (center - start).abs(), h],
                                ink,
                                h * 0.5,
                                0.,
                            );
                            draw(
                                [center - h * 2., y - h * 2., h * 4., h * 4.],
                                alpha(accent, level),
                                h * 2.,
                                0.,
                            );
                        }
                        1115 => {
                            let z = y - reach * moving;
                            draw([center - h, z - h, 2. * h, 2. * h], ink, h, 0.);
                        }
                        _ => {
                            let pad = em * (d.pad_x + d.stretch * moving * 0.5);
                            let height = em * ((if s.rtl() { 144. } else { 104. }) + 2. * d.pad_y);
                            let area = [x - pad, y - height * 0.5, width + 2. * pad, height];
                            if self.id == 1114 {
                                draw(area, ink, d.radius * em, 0.);
                                if d.border_enabled && d.border_width > 0. {
                                    draw(
                                        area,
                                        alpha(d.border_color, level * d.border_opacity * 0.01),
                                        d.radius * em,
                                        d.border_width * em,
                                    );
                                }
                            } else {
                                for side in [0., 1.] {
                                    let x = area[0] + side * (area[2] - h);
                                    draw([x, area[1], h, height], ink, h * 0.5, 0.);
                                    for z in [area[1], area[1] + height - h] {
                                        draw(
                                            [x + side * (h - reach), z, reach, h],
                                            ink,
                                            h * 0.5,
                                            0.,
                                        );
                                    }
                                }
                            }
                        }
                    }
                };
                // Garder un palier lisible après le déplacement, même sur les mots brefs.
                let travel =
                    s.r.times
                        .get(s.active)
                        .map_or(0., |[start, end]| d.travel.min((end - start) * 0.68));
                if planes || s.split_reading(line, false) {
                    for group in
                        words.chunk_by(|x, y| s.r.runs[x.index].words == s.r.runs[y.index].words)
                    {
                        let Some(word) = group.iter().find(|w| !s.r.runs[w.index].verse) else {
                            continue;
                        };
                        let level = self.phase(s, &s.r.runs[word.index]).level;
                        if level > 0. {
                            if let Some([x, width]) = s.line_span(group, 0., false) {
                                paint_marker(x, line.y, width, level, 0.)
                            }
                        }
                    }
                } else if let Some([mut x, cy, mut width]) =
                    s.marker(line, 0., Some((&layout.lines, travel, false)))
                {
                    let [start, _] = s.r.times[s.active];
                    let p = unit((s.time - start) / travel.max(0.001));
                    let wave = if s.active > 0 && s.r.times[s.active - 1][1] >= start {
                        (TAU * 0.5 * p).sin()
                    } else {
                        0.
                    };
                    if self.id == 311 {
                        let extra = wave * width * 0.7;
                        x -= extra * 0.5;
                        width += extra;
                    }
                    paint_marker(x, cy, width, 1., wave)
                }
                if self.id == 1115 || self.id == 911 {
                    for word in words {
                        let phase = self.phase(s, &s.r.runs[word.index]);
                        let r = h * 0.48;
                        draw(
                            [word.x + word.width * 0.5 - r, y - r, 2. * r, 2. * r],
                            mix(accent, tint, phase.read),
                            r,
                            0.,
                        );
                    }
                }
            }
            308 | 310 | 313 => {
                for group in
                    words.chunk_by(|x, y| s.r.runs[x.index].words == s.r.runs[y.index].words)
                {
                    let Some([x, width]) = s.line_span(group, 0., false) else {
                        continue;
                    };
                    let Some(word) = group.iter().find(|w| !s.r.runs[w.index].verse) else {
                        continue;
                    };
                    let phase = self.phase(s, &s.r.runs[word.index]);
                    let p = phase.read;
                    let active = (p * TAU * 0.5).sin().max(0.);
                    let mid = x + width * 0.5;
                    match self.id {
                        308 => {
                            let pen = mid + dir * width * (p - 0.5);
                            let start = mid - dir * width * 0.5;
                            draw(
                                [pen.min(start), y - h * 0.5, width * p, h],
                                tint,
                                h * 0.5,
                                0.,
                            );
                            let r = reach * active;
                            draw([pen - r, y - r, 2. * r, 2. * r], tint, r, 0.);
                        }
                        310 => {
                            let height = reach + h * active;
                            draw([x, y - height, width, height], tint, reach * 0.5, 0.);
                        }
                        _ => {
                            for side in [-1., 1.] {
                                let r = reach * active;
                                draw(
                                    [
                                        mid + side * r * 0.6 - r * 0.52,
                                        y - r * 0.56,
                                        r * 1.04,
                                        r * 0.6,
                                    ],
                                    tint,
                                    r * 0.3,
                                    0.,
                                );
                            }
                            draw([mid - h, y - h, 2. * h, 2. * h], alpha(accent, p), h, 0.);
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

#[derive(Default, Clone, Copy)]
pub(super) struct Phase {
    level: f32,
    read: f32,
    tail: f32,
}

/// Accélération et freinage à vitesse nulle aux extrémités.
fn smooth(x: f32) -> f32 {
    let p = x.clamp(0., 1.);
    p * p * (3. - 2. * p)
}

/// Utilise la même encre et le même masque que le mot composé.
impl Effect<'_> {
    /// Compose les accents derrière le remplissage sans changer le placement du glyphe.
    pub fn glyph(
        &self,
        q: &mut Instance,
        under: &mut Vec<Instance>,
        em: f32,
        order: f32,
        phase: Phase,
        rtl: bool,
        line_y: f32,
    ) {
        let d = &*self.d;
        let t = self.a.progress;
        let f = smooth(t * 3.4 - order * 1.14);
        let peak = (t * TAU * 0.5).sin().max(0.);
        let wave = (t * TAU).sin();
        let reach = d.reach * em;
        let soft = d.softness * em;
        let h = d.weight * em;
        let a = d.opacity / 100.;
        let glow = phase.level;
        let dir = if rtl { -1. } else { 1. };
        let base = *q;
        let mut layer = |ink: Color,
                         alpha_factor: f32,
                         x: f32,
                         y: f32,
                         blur: f32,
                         stroke: f32,
                         shader: Option<Color>| {
            let strength = alpha_factor.clamp(0., 1.) * base[3][3] * a;
            if strength <= 0. {
                return;
            }
            let mut v = base;
            v[0][0] += x;
            v[0][1] += y;
            v[3] = alpha(ink, strength);
            v[4][1] += blur.max(0.);
            v[4][0] = if stroke > 0. { 4. } else { 1. };
            v[4][3] = stroke;
            v[5][2..].fill(0.);
            v[8..14].fill([0.; 4]);
            if let Some(params) = shader {
                v[8] = params
            }
            under.push(v);
        };
        let tint = |v: &mut Instance, c: Color, k: f32| {
            let original = v[3][3];
            v[3] = mix(v[3], c, (k * a).clamp(0., 1.));
            v[3][3] = original;
        };
        let c = d.color;
        let b = d.accent;
        let bell = |x: f32| (-x * x).exp();
        let mut shift = 0.;
        match self.id {
            408 => layer(c, peak, 0., reach * (1. - 2. * t), soft, 0., None),
            409 => layer(c, glow, 0., 0., soft, 0., None),
            410 => layer(
                c,
                bell((t - 0.18 - order * 0.46) * 6.),
                0.,
                0.,
                soft,
                0.,
                None,
            ),
            411 => {
                let k = bell((order - t) * 2.);
                layer(c, k, -reach * (1. - t), 0., soft, 0., None);
                layer(b, 1. - k, reach * t, 0., soft, 0., None);
            }
            412 => layer(c, phase.tail, 0., 0., soft, 0., None),
            413 => {
                let pos = (2. * order - 1.).abs();
                layer(
                    c,
                    bell((pos - t) * 3.),
                    reach * (2. * order - 1.) * t,
                    0.,
                    soft,
                    0.,
                    None,
                );
            }
            708..=713 if h > 0. => match self.id {
                708 => {
                    layer(b, 1., 0., em * 2., 0., h, None);
                    layer(
                        c,
                        1.,
                        0.,
                        0.,
                        0.,
                        h,
                        Some([-708., (t * 1.6 - order * 0.6).clamp(0., 1.), dir, 0.]),
                    );
                }
                709 => {
                    for n in [2., 1.] {
                        let x = n * reach * (1. - 0.86 * smooth(t * 2.7));
                        layer(
                            if n == 1. { c } else { b },
                            1.,
                            -dir * x,
                            x * 0.65,
                            0.,
                            h,
                            None,
                        )
                    }
                }
                710 => {
                    let k = (f * TAU * 0.5).sin().max(0.);
                    layer(c, f, 0., 0., soft * k, h * (1. + k), None)
                }
                711 => layer(c, glow, 0., 0., 0., h + reach * (1. - glow), None),
                712 => layer(
                    c,
                    1.,
                    0.,
                    0.,
                    0.,
                    h,
                    Some([-712., smooth(t * 2.7), reach.max(0.5), 0.]),
                ),
                _ => {
                    for sign in [-1., 1.] {
                        layer(
                            if sign < 0. { b } else { c },
                            1.,
                            sign * reach * (TAU * t).cos(),
                            sign * reach * wave,
                            0.,
                            h,
                            None,
                        )
                    }
                }
            },
            808 => {
                let count = d.count.clamp(1., 20.) as i32;
                for i in 1..=count {
                    let z = i as f32 / count as f32;
                    layer(
                        c,
                        (1. - (1. - a).powf(1. / count as f32)) / a.max(0.001),
                        reach * (1. - 2. * t) * z,
                        d.offset * em * z,
                        0.,
                        0.,
                        None,
                    )
                }
            }
            809 => {
                for i in (1..=6).rev() {
                    let z = i as f32 / 6.;
                    layer(
                        if i > 4 { b } else { c },
                        1.,
                        -dir * reach * z * f,
                        d.offset * em * z * f,
                        0.,
                        0.,
                        None,
                    )
                }
                shift = -em * 4. * f;
            }
            810 => {
                let x = (order - t) * reach * dir;
                layer(b, 1., x, d.offset * em, soft, 0., None);
                layer(c, 0.86, x, d.offset * em, soft * 0.25, 0., None);
            }
            811 => {
                let y = line_y + d.offset * em;
                let top = base[0][1] - line_y;
                let bottom = top + base[0][3];
                let mut v = base;
                v[3] = alpha(c, a * base[3][3]);
                v[4][3] = 0.;
                v[5][2..].fill(0.);
                v[0][1] = y - bottom * 0.38;
                v[0][3] *= 0.38;
                v[8] = [-811., t, reach, d.count];
                under.push(v);
            }
            812 => {
                layer(
                    c,
                    1.,
                    0.,
                    em * d.offset + glow * reach,
                    soft * (0.4 + glow),
                    0.,
                    None,
                );
                shift = -reach * glow;
            }
            813 => {
                let k = 1. - smooth(t * 2.7);
                layer(
                    c,
                    1.,
                    0.,
                    em * d.offset * (0.15 + 0.85 * k),
                    soft * (0.24 + 0.76 * k),
                    0.,
                    None,
                );
            }
            908..=913 => {
                let mut tube = c;
                let mut gain = 1.;
                let mut radius = soft;
                match self.id {
                    908 => gain = f,
                    909 => {
                        for side in [-1., 1.] {
                            layer(
                                c,
                                1.,
                                side * reach * (1. - smooth(2.6 * t)),
                                0.,
                                0.,
                                h,
                                None,
                            )
                        }
                    }
                    910 => {
                        tube = mix(
                            c,
                            b,
                            0.5 + 0.5 * (TAU * t - order * reach / em.max(0.001) * 0.12).sin(),
                        );
                        tint(q, tube, 0.7);
                    }
                    911 => {
                        gain = 0.12 + 0.88 * glow;
                        tint(q, b, glow);
                    }
                    912 => {
                        radius *= 0.45 + 0.55 * peak;
                        gain = 0.35 + 0.65 * smooth(3. * t);
                    }
                    _ => {
                        gain = 0.18 + 0.82 * glow;
                        tint(q, b, phase.read * (1. - glow));
                    }
                }
                if radius > 0. {
                    layer(tube, gain, 0., 0., radius, 0., None);
                    layer(tube, gain * 0.85, 0., 0., radius * 0.42, 0., None);
                }
                if h > 0. {
                    layer(
                        tube,
                        gain,
                        0.,
                        0.,
                        0.,
                        h * if self.id == 912 { 1. + peak } else { 1. },
                        None,
                    )
                }
            }
            1008 => {
                let k = smooth(t * 3. - order * d.reach * 0.03);
                q[4][1] += soft * (1. - k) * a;
                tint(q, c, (1. - k) * 0.5)
            }
            1009 => {
                tint(q, mix(c, b, t), peak);
                layer(c, peak, 0., 0., soft, 0., None)
            }
            1010 => {
                let k = 1. - smooth(t * 2.8);
                for sign in [-1., 1.] {
                    layer(
                        if sign < 0. { b } else { c },
                        k,
                        reach * sign * k,
                        0.,
                        0.,
                        0.,
                        None,
                    )
                }
            }
            1011 => {
                let k = bell((t - order) * 100. / d.reach.max(1.));
                layer(c, k, 0., 0., soft, 0., None);
                q[4][1] += k * soft * 0.09 * a;
            }
            1012 => tint(q, mix(b, c, smooth(t * 2. - order * d.reach * 0.02)), 1.),
            1013 => {
                q[4][1] += soft * a * (1. - glow);
                tint(q, c, 0.55 * (1. - glow));
            }
            1116 => {
                if a <= 0. {
                    return;
                }
                tint(q, b, 0.48);
                let mut mask = base;
                mask[3] = alpha(c, a * base[3][3]);
                mask[4][3] = 0.;
                mask[5][2..].fill(0.);
                mask[8] = [-1116., phase.read, dir, 0.];
                mask[9] = [d.reach, em, 0., 0.];
                mask[10] = [0.; 4];
                under.push(*q);
                *q = mask;
            }
            1117 => {
                shift = -reach * glow;
                layer(c, glow, 0., shift, soft, 0., None);
            }
            1119 => tint(
                q,
                mix(if phase.read > 0. { b } else { d.secondary }, c, glow),
                1.,
            ),
            _ => {}
        }
        q[0][1] += shift * a;
    }
}
