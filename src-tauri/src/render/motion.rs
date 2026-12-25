//! Cadrage en coordonnées logiques, indépendant de la cadence et de l'ordre des recherches.
use super::{media, text};
use serde::Deserialize;

#[derive(Deserialize)]
pub(super) struct Motion {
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
    crop: bool,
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

    /// Évalue le mouvement et sa réserve de cadre, sans zoom asservi aux vibrations.
    fn at(&self, ms: f64, [w, h]: [f32; 2]) -> Pose {
        let local = ms - self.start;
        if local < 0. || ms >= self.end {
            return Pose::STILL;
        }
        let k = self.intensity.at(local) * 0.01 * self.fades.at(local, self.end - self.start);
        if k <= 0. {
            return Pose::STILL;
        }
        let t = local as f32 * 0.001 * self.speed * 0.01;
        let s = self.seed * 0.017;
        let wave = |x: f32| (x + s).sin() * 0.72 + (x * 2.37 - s).sin() * 0.28;
        let (x, y, angle, bound) = match self.kind.as_str() {
            "handheld" => (
                wave(t * 2.1) * 0.022,
                wave(t * 2.7 + 3.) * 0.018,
                wave(t * 1.6) * 0.016,
                0.022,
            ),
            _ => return Pose::STILL,
        };
        let dx = x * self.x * 0.02 * k * w;
        let dy = y * self.y * 0.02 * k * h;
        let turn = angle * self.rotation * 0.02 * k;
        let ratio = (w / h).max(h / w);
        let reserve = bound * k * (self.x.max(self.y) * 0.04 + self.rotation * 0.02 * ratio);
        let zoom = if self.crop && self.target != "text" {
            1. + reserve * 1.1
        } else {
            1.
        };
        let (a, b) = (zoom * turn.cos(), zoom * turn.sin());
        Pose([
            a,
            b,
            dx + ((1. - a) * w + b * h) * 0.5,
            dy + ((1. - a) * h - b * w) * 0.5,
        ])
    }
}

/// Réunit les mouvements d'une même cible en une seule passe.
pub(super) fn pose(stack: &[Motion], target: &str, layer: &str, ms: f64, size: [f32; 2]) -> Pose {
    stack
        .iter()
        .filter(|m| m.target == target && (target != "text" || m.layer == layer))
        .fold(Pose::STILL, |p, m| p.then(m.at(ms, size)))
}
