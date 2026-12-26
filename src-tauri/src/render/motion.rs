//! Cadrage en coordonnées logiques, indépendant de la cadence et de l'ordre des recherches.
use super::{media, text};
use serde::Deserialize;

#[derive(Deserialize)]
pub(super) struct Motion {
    #[serde(default)]
    pub preview: bool,
    #[serde(skip)]
    pub hover: Option<text::HoverClock>,
    kind: String,
    target: String,
    layer: String,
    start: f64,
    end: f64,
    intensity: media::Curve,
    speed: f32,
    seed: f32,
    x: f32,
    y: f32,
    rotation: f32,
    edge: u32,
    edge_blur: f32,
    peak: f32,
    pivot_x: f32,
    pivot_y: f32,
    damping: f32,
    hold: f32,
    direction: f32,
    #[serde(flatten)]
    fades: media::ClipFades,
}

/// Similitude exprimée sous forme complexe autour du coin supérieur gauche.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Pose(pub [f32; 4]);

impl Pose {
    pub const STILL: Self = Self([1., 0., 0., 0.]);

    /// Applique une rotation et une mise à l'échelle à un vecteur.
    fn vector(self, x: f32, y: f32) -> [f32; 2] {
        let [a, b, ..] = self.0;
        [a * x - b * y, b * x + a * y]
    }

    /// Compose deux cadrages dans l'ordre choisi par l'utilisateur.
    pub fn then(self, next: Self) -> Self {
        let [a, b, x, y] = self.0;
        let [c, d] = next.vector(a, b);
        let [u, v] = next.vector(x, y);
        Self([c, d, u + next.0[2], v + next.0[3]])
    }

    /// Transporte les poignées et les zones de sélection avec leur calque.
    pub fn geometry(self, tr: &mut [f32; 6]) {
        let [a, b, c, d, x, y] = *tr;
        let [u, v, tx, ty] = Self([a, b, x, y]).then(self).0;
        let [s, t] = self.vector(c, d);
        *tr = [u, v, s, t, tx, ty];
    }

    /// Applique la translation avant division homogène, même aux glyphes en perspective.
    pub fn glyph(self, q: &mut text::Instance) {
        let [x, y, a, b] = q[2];
        let [px, py, u, v] = q[14];
        let mut tr = [a, b, q[6][0] - b, q[6][1] + a, x, y];
        self.geometry(&mut tr);
        for i in 0..2 {
            let t = self.0[i + 2];
            tr[i] += t * u;
            tr[i + 2] += t * v;
            tr[i + 4] -= t * (px * u + py * v);
        }
        let [a, b, c, d, x, y] = tr;
        q[2] = [x, y, a, b];
        q[6][0] = c + b;
        q[6][1] = d - a;
    }
}

impl Motion {
    /// Évite de parcourir les glyphes sans cible de texte.
    pub fn is_text(&self) -> bool {
        self.target == "text"
    }

    /// L'aperçu démarre à la première image présentée et laisse une pause entre les impulsions.
    fn local(&self, ms: f64) -> f64 {
        let Some(clock) = &self.hover else {
            return ms - self.start;
        };
        let duration = self.end - self.start;
        let elapsed = clock
            .get()
            .map_or(0., |start| start.elapsed().as_secs_f64() * 1000.);
        elapsed % duration.max(1600.)
    }

    /// Le dernier mouvement actif choisit le prolongement de sa cible.
    pub fn edge(stack: &[Self], target: &str, ms: f64) -> [f32; 2] {
        stack
            .iter()
            .rev()
            .find(|m| {
                let local = m.local(ms);
                m.target == target
                    && (0.0..m.end - m.start).contains(&local)
                    && m.intensity.at(local) > 0.
            })
            .map_or([0., 0.], |m| [m.edge as f32, m.edge_blur])
    }

    /// Les translations sont des fractions du cadre, la rotation est exprimée en radians.
    fn at(&self, ms: f64, [w, h]: [f32; 2]) -> Pose {
        let local = self.local(ms);
        if local < 0. || local >= self.end - self.start {
            return Pose::STILL;
        }
        let duration = self.end - self.start;
        let fade = self.fades.at(local, duration);
        let k = self.intensity.at(local) * 0.01 * fade;
        if k <= 0. {
            return Pose::STILL;
        }
        let t = local as f32 * 0.001 * self.speed * 0.01;
        let s = self.seed * 0.017;
        let wave = |x: f32| (x + s).sin() * 0.72 + (x * 2.37 - s).sin() * 0.28;
        let p = (local / duration) as f32;
        let ease = |v: f32| v * v * (3. - 2. * v);
        let u = ease(p.powf(2_f32.powf((self.speed - 100.) / -100.)));
        let f = self.direction * std::f32::consts::TAU / 100.;
        let damp = (1. - p).powf(1. + self.damping * 0.055);
        let mut zoom = 0.;
        let (x, y, angle, dx, dy, da) = match self.kind.as_str() {
            "handheld" => (
                wave(t * 2.1) * 0.022,
                wave(t * 2.7 + 3.) * 0.018,
                wave(t * 1.6) * 0.016,
                0.022,
                0.018,
                0.016,
            ),
            "shake" => (
                wave(t * 45.) * 0.081,
                wave(t * 61. + 4.) * 0.07,
                wave(t * 32.) * 0.052,
                0.081,
                0.07,
                0.052,
            ),
            "earthquake" => (
                wave(t * 13.) * 0.054,
                0.097 * (t * 17.).sin() + 0.023 * wave(t * 72.),
                wave(t * 8.) * 0.058,
                0.054,
                0.12,
                0.058,
            ),
            "impact" | "bounce" | "whipPan" => {
                let v = match self.kind.as_str() {
                    "impact" => 0.14 * damp * (t * 43.).cos(),
                    "bounce" => 0.21 * damp * (t * 15.).sin().abs(),
                    _ => {
                        0.22 * (p * std::f32::consts::PI).sin().powi(4)
                            * (1. - 0.2 * (t * 24.).sin() * damp)
                    }
                };
                let bound = match self.kind.as_str() {
                    "impact" => 0.14,
                    "bounce" => 0.21,
                    _ => 0.265,
                };
                (
                    v * f.cos(),
                    v * f.sin(),
                    v * 0.34,
                    bound * f.cos().abs(),
                    bound * f.sin().abs(),
                    bound * 0.34,
                )
            }
            "breathing" | "zoomIn" | "zoomOut" | "punch" => {
                zoom = match self.kind.as_str() {
                    "breathing" => 0.065 * (1. - (t * 1.55).cos()),
                    "zoomIn" => 0.38 * u,
                    "zoomOut" => 0.38 * (1. - u),
                    _ => {
                        0.54 * ease((p * (5.6 + self.speed.powi(2) * 0.00004)).min(1.))
                            * (1.
                                - ease(
                                    ((p - 0.18 - self.hold * 0.005) / (0.82 - self.hold * 0.005))
                                        .clamp(0., 1.),
                                ))
                    }
                };
                (0., 0., 0., 0., 0., 0.)
            }
            "drift" => (
                wave(t * 0.74) * 0.11,
                wave(t * 0.58 + 2.) * 0.086,
                wave(t * 0.6) * 0.02,
                0.11,
                0.086,
                0.02,
            ),
            "pan" => {
                let v = (u - 0.5) * 0.32;
                (
                    v * f.cos(),
                    v * f.sin(),
                    0.,
                    0.16 * f.cos().abs(),
                    0.16 * f.sin().abs(),
                    0.,
                )
            }
            "swing" => (
                0.12 * (t * 2.6).sin(),
                0.,
                0.13 * (t * 2.6 + 0.4).sin(),
                0.12,
                0.,
                0.13,
            ),
            "pendulum" => (0., 0., 0.36 * (t * 2.).sin(), 0., 0., 0.36),
            "roll" => (0., 0., (u * 2. - 1.) * 0.55, 0., 0., 0.55),
            "wobble" => (0., 0., wave(t * 4.3) * 0.09, 0., 0., 0.09),
            "spin" => {
                let turns =
                    (self.rotation * 0.05).ceil() * if self.direction >= 50. { -1. } else { 1. };
                (
                    0.,
                    0.,
                    std::f32::consts::TAU * u * turns,
                    0.,
                    0.,
                    std::f32::consts::PI,
                )
            }
            _ => return Pose::STILL,
        };
        let ax = self.x * 0.02;
        let ay = self.y * 0.02;
        let ar = if self.kind == "spin" {
            1.
        } else {
            self.rotation * 0.02
        };
        let turn = angle * ar * k;
        let (sin, cos) = turn.sin_cos();
        let px = self.pivot_x * 0.01 * w;
        let py = self.pivot_y * 0.01 * h;
        let scale = 1. + zoom * k;
        let (a, b) = (cos * scale, sin * scale);
        let pose = Pose([
            a,
            b,
            x * ax * k * w + (1. - a) * px + b * py,
            y * ay * k * h + (1. - a) * py - b * px,
        ]);
        if self.target == "text" || self.edge != 0 {
            return pose;
        }
        // Enveloppe indépendante de la phase. Les quatre coins sont bornés dans le repère inverse.
        let peak = self.peak * 0.01 * fade;
        let max_turn = (da * ar * peak).min(std::f32::consts::PI);
        let sx = dx * ax * peak * w;
        let sy = dy * ay * peak * h;
        let reach = |l: f32, r: f32| {
            let v = max_turn.min(r.atan2(l));
            l * v.cos() + r * v.sin()
        };
        let radius_x = w * 0.5 + sx;
        let radius_y = h * 0.5 + sy;
        let pivot = 2. * (max_turn * 0.5).sin() * (px - w * 0.5).hypot(py - h * 0.5);
        let reserve = ((reach(radius_x, radius_y) + pivot) * 2. / w)
            .max((reach(radius_y, radius_x) + pivot) * 2. / h);
        let crop = reserve.clamp(1., 1.32);
        Pose([crop, 0., (1. - crop) * w * 0.5, (1. - crop) * h * 0.5]).then(pose)
    }
}

/// Réunit les mouvements d'une même cible en une seule passe.
pub(super) fn pose(stack: &[Motion], target: &str, layer: &str, ms: f64, size: [f32; 2]) -> Pose {
    stack
        .iter()
        .filter(|m| m.target == target && (target != "text" || m.layer == layer))
        .fold(Pose::STILL, |p, m| p.then(m.at(ms, size)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Génère un mouvement isolé pour contrôler la sélection temporelle et spatiale.
    fn example(kind: &str) -> Motion {
        serde_json::from_value(serde_json::json!({
            "kind":kind,"target":"background","layer":"arabic","intensity":45,"speed":100,
            "seed":123,"start":5000,"end":5740,"x":50,"y":50,"rotation":30,"edge":0,
            "edge_blur":0.6,"peak":45,"pivot_x":50,"pivot_y":50,"damping":55,"hold":32,"direction":0
        }))
        .unwrap()
    }

    /// Le survol doit réveiller le lecteur en pause même sans texte, sans rejouer la pile.
    #[test]
    fn camera_hover_without_text() {
        let caption = serde_json::from_value(serde_json::json!({
            "start":0,"end":60000,"size":[960,540],"output":[960,540],"rows":[{"id":"global"}],
            "camera_motion":[{
                "kind":"zoomIn","target":"background","layer":"arabic","intensity":70,"speed":100,
                "seed":123,"start":0,"end":4000,"x":50,"y":50,"rotation":30,"edge":1,
                "edge_blur":0.6,"peak":70,"pivot_x":50,"pivot_y":50,"damping":55,"hold":32,
                "direction":0,"preview":true
            }]
        }))
        .unwrap();
        let atlas = text::Atlas::default().prepare(vec![caption]).unwrap();
        let clock = atlas.hover.as_ref().unwrap();
        let stack = atlas.motions();
        let size = [960., 540.];
        assert_eq!(pose(stack, "background", "", 42500., size), Pose::STILL);
        clock
            .set(std::time::Instant::now() - std::time::Duration::from_secs(2))
            .unwrap();
        assert!(pose(stack, "background", "", 42500., size).0[0] > 1.1);
        assert_eq!(Motion::edge(stack, "background", 42500.)[0], 1.);
        assert_eq!(pose(stack, "composition", "", 42500., size), Pose::STILL);
    }

    /// Une impulsion finie ne modifie ni la trajectoire de base ni les autres cibles.
    #[test]
    fn bounded_impact() {
        let mut base = example("handheld");
        base.start = 0.;
        base.end = 10000.;
        let stack = [base, example("impact")];
        let size = [960., 540.];
        for t in [4999., 5740., 6000.] {
            assert_eq!(
                pose(&stack, "background", "", t, size),
                stack[0].at(t, size)
            );
        }
        assert_ne!(
            pose(&stack, "background", "", 5000., size),
            stack[0].at(5000., size)
        );
        assert_eq!(pose(&stack, "text", "arabic", 5000., size), Pose::STILL);
        assert_eq!(pose(&stack, "composition", "", 5000., size), Pose::STILL);
    }

    /// Vérifie la marge constante et les quatre coins après la transformation inverse.
    #[test]
    fn stable_handheld() {
        let mut m = example("handheld");
        for [w, h] in [[960., 540.], [540., 960.], [640., 640.]] {
            let at = |t| m.at(t, [w, h]);
            let first = at(5300.);
            let [a, b, ..] = first.0;
            let zoom = a.hypot(b);
            for t in (5000..5740).step_by(7) {
                let [a, b, x, y] = at(t as f64).0;
                assert!((a.hypot(b) - zoom).abs() < 0.00001);
                for (u, v) in [(0., 0.), (w, 0.), (0., h), (w, h)] {
                    let px = ((u - x) * a + (v - y) * b) / (a * a + b * b);
                    let py = ((v - y) * a - (u - x) * b) / (a * a + b * b);
                    assert!((0.0..=w).contains(&px) && (0.0..=h).contains(&py));
                }
            }
            assert_eq!(first, at(5300.));
        }
        m.intensity = media::Curve::Constant(0.);
        assert_eq!(m.at(5300., [960., 540.]), Pose::STILL);
    }
}
