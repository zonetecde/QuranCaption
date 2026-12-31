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
    #[serde(default, rename = "keepZoom")]
    keep_zoom: bool,
    #[serde(default)]
    zoom_ranges: Vec<[f64; 2]>,
    intensity: media::Curve,
    speed: media::Curve,
    seed: f32,
    x: media::Curve,
    y: media::Curve,
    rotation: media::Curve,
    zoom: Option<media::Curve>,
    z: Option<media::Curve>,
    pitch: Option<media::Curve>,
    yaw: Option<media::Curve>,
    fov: Option<media::Curve>,
    edge: u32,
    edge_blur: media::Curve,
    #[serde(skip)]
    spin: std::sync::OnceLock<Vec<[f64; 2]>>,
    pivot_x: media::Curve,
    pivot_y: media::Curve,
    damping: media::Curve,
    hold: media::Curve,
    direction: media::Curve,
    #[serde(flatten)]
    fades: media::ClipFades,
}

/// Déplacement relatif à la caméra de lecture, angles en radians et écart de champ en degrés.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub(super) struct View3d {
    pub z: f32,
    pitch: f32,
    yaw: f32,
    fov_delta: f32,
}

impl View3d {
    /// Échantillonne les pistes au temps local, sans intégrer le mouvement entre deux images.
    pub fn sample(stack: &[Motion], target: &str, layer: &str, ms: f64) -> Self {
        let mut view = Self::default();
        for m in stack {
            if m.kind != "freeCamera"
                || m.target != target
                || (target == "text" && m.layer != layer)
            {
                continue;
            }
            let t = m.local(ms);
            let duration = m.end - m.start;
            if !(0.0..duration).contains(&t) {
                continue;
            }
            let k = m.intensity.at(t) * 0.01 * m.fades.camera(t, duration);
            let value = |curve: &Option<media::Curve>| curve.as_ref().map_or(0., |c| c.at(t));
            view.z += value(&m.z) * 0.08 * k;
            view.pitch += value(&m.pitch).to_radians() * k;
            view.yaw += value(&m.yaw).to_radians() * k;
            view.fov_delta += (m.fov.as_ref().map_or(64., |c| c.at(t)) - 64.) * k;
        }
        view
    }

    /// Superpose les axes du fond et de la composition avant la projection.
    pub fn plus(self, other: Self) -> Self {
        Self {
            z: self.z + other.z,
            pitch: self.pitch + other.pitch,
            yaw: self.yaw + other.yaw,
            fov_delta: self.fov_delta + other.fov_delta,
        }
    }

    /// Le champ neutre de 64° préserve la focale animée par le texte.
    pub fn focal(self) -> f32 {
        let half = (64. + self.fov_delta).clamp(20., 120.) * 0.5;
        32_f32.to_radians().tan() / half.to_radians().tan()
    }

    /// Calcule une seule fois les rotations de la salle pour tous les pixels.
    pub fn angles(self) -> [f32; 4] {
        let limit = 60_f32.to_radians();
        let (sx, cx) = self.pitch.clamp(-limit, limit).sin_cos();
        let (sy, cy) = self.yaw.clamp(-limit, limit).sin_cos();
        [sx, cx, sy, cy]
    }

    /// Le plan du texte est à 16 unités (Z = 200 %). Ne jamais refléter les glyphes derrière l'œil.
    pub fn visibility(self) -> f32 {
        let t = ((16. - self.z) / 3.)
            .min((128. + self.z) / 48.)
            .clamp(0., 1.);
        t * t * (3. - 2. * t)
    }

    /// Projette les calques plats à distance fixe sans déformer les glyphes ni leurs poignées.
    pub fn plane(self, [w, h]: [f32; 2]) -> Pose {
        if self == Self::default() {
            return Pose::STILL;
        }
        let [sx, cx, sy, cy] = self.angles();
        let focal = self.focal();
        // À 100 % la caméra avance de huit unités, soit la moitié de la distance au plan.
        let scale = focal * 16. / (16. - self.z).max(1.6);
        let x = w * ((1. - scale) * 0.5 - 0.8 * focal * sy / cy);
        let y = h * (1. - scale) * 0.5 + w * 0.8 * focal * sx / cx;
        Pose([scale, 0., x, y])
    }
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
            if !self.zoom_ranges.is_empty() && ms >= self.start {
                return self
                    .zoom_ranges
                    .iter()
                    .map(|[a, b]| (ms.min(*b) - a).max(0.))
                    .sum();
            }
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
                    && (m.kind == "spin" && m.spin_progress(local, m.end - m.start) > 0.
                        || m.intensity.at(local) > 0.
                            && m.fades.camera(local, m.end - m.start) > 0.)
            })
            .map_or([0., 0.], |m| [m.edge as f32, m.edge_blur.at(m.local(ms))])
    }

    /// Intègre une vitesse positive sur des intervalles fixes, y compris les clés très rapprochées.
    /// La normalisation garantit un nombre entier de tours, quelle que soit la durée des fondus.
    fn spin_progress(&self, local: f64, duration: f64) -> f32 {
        let table = self.spin.get_or_init(|| {
            let mut times: Vec<_> = (0..=256).map(|i| duration * i as f64 / 256.).collect();
            if let media::Curve::Keys(keys) = &self.intensity {
                times.extend(
                    keys.iter()
                        .map(|k| k.time)
                        .filter(|&t| t > 0. && t < duration),
                );
                times.sort_by(f64::total_cmp);
                times.dedup();
            }
            let mut sum = 0.;
            let mut prev = 0.;
            times
                .into_iter()
                .map(|time| {
                    let t = (time + prev) * 0.5;
                    let velocity = self.fades.camera(t, duration) * self.intensity.at(t).max(0.);
                    sum += (time - prev) * velocity as f64;
                    prev = time;
                    [time, sum]
                })
                .collect()
        });
        let total = table.last().unwrap()[1];
        if total <= 0. {
            return 0.;
        }
        let i = table.partition_point(|p| p[0] <= local);
        let [a, u] = table[i - 1];
        let [b, v] = table[i];
        let p = ((u + (v - u) * (local - a) / (b - a)) / total) as f32;
        // À faible intensité, la vitesse se rapproche d'une rotation uniforme.
        let strength = (total / duration * 0.01).min(1.) as f32;
        let progress = p.powf(2_f32.powf((100. - self.speed.at(local)) / 150.));
        progress + strength * progress * (1. - progress) * (2. * progress - 1.)
    }

    /// Les translations sont des fractions du cadre, la rotation est exprimée en radians.
    fn at(&self, ms: f64, [w, h]: [f32; 2], budget: &mut f32) -> Pose {
        let duration = self.end - self.start;
        let one_way = self.keep_zoom && matches!(self.kind.as_str(), "zoomIn" | "zoomOut");
        let local = self.local(ms);
        if local < 0. || duration <= 0. || (local >= duration && !one_way) {
            return Pose::STILL;
        }
        // Figer la dernière clé et le cadrage, y compris après une recherche directe.
        let local = local.min(duration);
        let fade = if one_way {
            1.
        } else {
            self.fades.camera(local, duration)
        };
        let k = self.intensity.at(local) * 0.01 * fade;
        if k <= 0. && self.kind != "spin" {
            return Pose::STILL;
        }
        if self.kind == "freeCamera" {
            let turn = self.rotation.at(local).to_radians() * k;
            let scale = 1. + (self.zoom.as_ref().map_or(100., |z| z.at(local)) * 0.01 - 1.) * k;
            let (sin, cos) = turn.sin_cos();
            let (a, b) = (cos * scale, sin * scale);
            let px = self.pivot_x.at(local) * 0.01 * w;
            let py = self.pivot_y.at(local) * 0.01 * h;
            let tx = self.x.at(local) * 0.01 * k * w + (1. - a) * px + b * py;
            let ty = self.y.at(local) * 0.01 * k * h + (1. - a) * py - b * px;
            let pose = Pose([a, b, tx, ty]);
            if self.target == "text" || self.edge != 0 {
                return pose;
            }
            // Mesurer le déplacement du centre après rotation autour du pivot. Le zoom
            // choisi couvre déjà une partie des bords et reste libre sous 100 %.
            let dx = ((1. - a) * w + b * h) * 0.5 - tx;
            let dy = ((1. - a) * h - b * w) * 0.5 - ty;
            let rx = cos.abs() + (sin.abs() * h + 2. * (cos * dx + sin * dy).abs()) / w;
            let ry = cos.abs() + (sin.abs() * w + 2. * (cos * dy - sin * dx).abs()) / h;
            let crop = (rx.max(ry) / scale.max(1.)).clamp(1., *budget);
            *budget /= crop;
            return Pose([crop, 0., (1. - crop) * w * 0.5, (1. - crop) * h * 0.5]).then(pose);
        }
        let speed = self.speed.at(local);
        let t = match self.speed {
            media::Curve::Constant(_) => local as f32 * 0.001 * speed * 0.01,
            _ => (self.speed.integral(local) / 100_000.) as f32,
        };
        let s = self.seed * 0.017;
        let wave = |x: f32| (x + s).sin() * 0.72 + (x * 2.37 - s).sin() * 0.28;
        let p = if one_way {
            self.fades.zoom_progress(local, duration)
        } else {
            (local / duration) as f32
        };
        let ease = |v: f32| v * v * (3. - 2. * v);
        let u = ease(p.powf(2_f32.powf((speed - 100.) / -100.)));
        let f = self.direction.at(local) * std::f32::consts::TAU / 100.;
        let hold = self.hold.at(local);
        let damp = (1. - p).powf(1. + self.damping.at(local) * 0.055);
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
                        0.54 * ease((p * (5.6 + speed.powi(2) * 0.00004)).min(1.))
                            * (1.
                                - ease(
                                    ((p - 0.18 - hold * 0.005) / (0.82 - hold * 0.005))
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
                let turns = (self.rotation.at(local) * 0.05).ceil()
                    * if self.direction.at(local) >= 50. { -1. } else { 1. };
                (
                    0.,
                    0.,
                    std::f32::consts::TAU * self.spin_progress(local, duration) * turns,
                    0.,
                    0.,
                    std::f32::consts::PI,
                )
            }
            _ => return Pose::STILL,
        };
        let ax = self.x.at(local) * 0.02;
        let ay = self.y.at(local) * 0.02;
        let ar = if self.kind == "spin" {
            1.
        } else {
            self.rotation.at(local) * 0.02
        };
        let turn = if self.kind == "spin" {
            angle
        } else {
            angle * ar * k
        };
        let (sin, cos) = turn.sin_cos();
        let px = self.pivot_x.at(local) * 0.01 * w;
        let py = self.pivot_y.at(local) * 0.01 * h;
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
        let max_turn = if self.kind == "spin" {
            // Le cadrage reste stable entre deux tours et pendant les pauses de vitesse.
            let extent = std::f32::consts::TAU * (self.rotation.at(local) * 0.05).ceil();
            turn.abs().min(extent - turn.abs()).max(0.)
        } else {
            da * ar * k
        }
        .min(std::f32::consts::PI);
        let sx = dx * ax * k * w;
        let sy = dy * ay * k * h;
        let reach = |l: f32, r: f32| {
            let v = max_turn.min(r.atan2(l));
            l * v.cos() + r * v.sin()
        };
        let radius_x = w * 0.5 + sx;
        let radius_y = h * 0.5 + sy;
        let pivot = 2. * (max_turn * 0.5).sin() * (px - w * 0.5).hypot(py - h * 0.5);
        let reserve = ((reach(radius_x, radius_y) + pivot) * 2. / w)
            .max((reach(radius_y, radius_x) + pivot) * 2. / h);
        let crop = reserve.clamp(1., *budget);
        *budget /= crop;
        Pose([crop, 0., (1. - crop) * w * 0.5, (1. - crop) * h * 0.5]).then(pose)
    }
}

/// Réunit les mouvements d'une même cible en une seule passe.
pub(super) fn pose(stack: &[Motion], target: &str, layer: &str, ms: f64, size: [f32; 2]) -> Pose {
    View3d::sample(stack, target, layer, ms)
        .plane(size)
        .then(pose_with_crop(stack, target, layer, ms, size, &mut 1.32))
}

/// Partage le plafond du recadrage automatique sans limiter les zooms artistiques.
pub(super) fn pose_with_crop(
    stack: &[Motion],
    target: &str,
    layer: &str,
    ms: f64,
    size: [f32; 2],
    budget: &mut f32,
) -> Pose {
    stack
        .iter()
        .filter(|m| m.target == target && (target != "text" || m.layer == layer))
        .fold(Pose::STILL, |p, m| p.then(m.at(ms, size, budget)))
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

    /// Chaque propriété suit sa propre courbe, même après un retour en arrière.
    #[test]
    fn free_camera_tracks_and_targets() {
        let mut m = example("freeCamera");
        m.start = 1000.;
        m.end = 4000.;
        m.fades = Default::default();
        m.intensity = media::Curve::Constant(100.);
        m.edge = 1;
        m.x = serde_json::from_str(
            r#"[{"time":0,"value":-10,"easing":"easeIn"},{"time":2000,"value":30}]"#,
        )
        .unwrap();
        m.y = media::Curve::Constant(10.);
        m.zoom = Some(
            serde_json::from_str(r#"[{"time":0,"value":100},{"time":2000,"value":300}]"#).unwrap(),
        );
        m.pivot_x = media::Curve::Constant(25.);
        m.pivot_y = media::Curve::Constant(75.);
        m.rotation = media::Curve::Constant(90.);
        let size = [1000., 400.];
        for target in ["background", "composition", "text"] {
            m.target = target.into();
            m.layer = "arabic".into();
            let stack = std::slice::from_ref(&m);
            let at = |t| pose(stack, target, "arabic", t, size);
            assert_eq!(at(999.), Pose::STILL);
            let sample = at(2000.);
            let [a, b, x, y] = sample.0;
            assert!(a.abs() < 0.0001 && (b - 2.).abs() < 0.0001);
            assert!((x - 800.).abs() < 0.001 && (y + 160.).abs() < 0.001);
            assert_ne!(at(3500.), sample);
            assert_eq!(at(2000.), sample);
            assert_eq!(at(4000.), Pose::STILL);
            assert_eq!(pose(stack, "text", "other", 2000., size), Pose::STILL);
        }
    }

    /// Les axes du décor se cumulent au temps local et reviennent au neutre hors plage.
    #[test]
    fn free_camera_spatial_keys() {
        let mut m = example("freeCamera");
        m.fades = Default::default();
        m.intensity = media::Curve::Constant(100.);
        m.z = Some(
            serde_json::from_str(
                r#"[{"time":0,"value":0,"easing":"easeIn"},{"time":600,"value":100}]"#,
            )
            .unwrap(),
        );
        m.fov = Some(media::Curve::Constant(90.));
        m.pitch = Some(media::Curve::Constant(-15.));
        m.yaw = Some(media::Curve::Constant(30.));
        let stack = &[m];
        let at = |t| View3d::sample(stack, "background", "", t);
        let middle = at(5300.);
        assert!(middle.z > 0. && middle.z < 4.);
        assert_eq!(at(5600.).z, 8.);
        assert_eq!(at(5740.), View3d::default());
        assert_eq!(at(5300.), middle);
        assert!(middle.focal() < 1.);
        assert!(middle.angles()[0] < 0. && middle.angles()[2] > 0.);
        assert_eq!(middle.plus(middle).z, 2. * middle.z);
        assert_eq!(
            View3d::sample(stack, "composition", "", 5300.),
            View3d::default()
        );
    }

    /// L'aller-retour traverse le texte sans inversion ni valeur infinie au plan de l'œil.
    #[test]
    fn free_camera_crossing() {
        let mut m = example("freeCamera");
        m.intensity = media::Curve::Constant(100.);
        m.z = Some(
            serde_json::from_str(
                r#"[{"time":0,"value":0},{"time":300,"value":240},{"time":600,"value":0}]"#,
            )
            .unwrap(),
        );
        let stack = &[m];
        let at = |t| View3d::sample(stack, "background", "", t);
        assert_eq!(at(5100.).visibility(), 1.);
        assert!((0.01..0.99).contains(&at(5230.).visibility()));
        assert_eq!(at(5250.).visibility(), 0.);
        assert_eq!(at(5300.).visibility(), 0.);
        assert_eq!(at(5500.), at(5100.));
        assert!(at(5250.).plane([320., 180.]).0[0].is_finite());
    }

    /// Le recadrage respecte le budget partagé et ne double pas le zoom demandé.
    #[test]
    fn free_camera_crop() {
        let mut m = example("freeCamera");
        m.intensity = media::Curve::Constant(100.);
        m.rotation = media::Curve::Constant(0.);
        m.x = media::Curve::Constant(-10.);
        m.y = media::Curve::Constant(0.);
        let mut budget = 1.32;
        let size = [1000., 500.];
        assert!((m.at(5300., size, &mut budget).0[0] - 1.2).abs() < 0.0001);
        assert!((budget - 1.1).abs() < 0.0001);
        m.zoom = Some(media::Curve::Constant(150.));
        assert_eq!(m.at(5300., size, &mut budget).0[0], 1.5);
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
                stack[0].at(t, size, &mut 1.32)
            );
        }
        assert_ne!(
            pose(&stack, "background", "", 5000., size),
            stack[0].at(5000., size, &mut 1.32)
        );
        assert_eq!(pose(&stack, "text", "arabic", 5000., size), Pose::STILL);
        assert_eq!(pose(&stack, "composition", "", 5000., size), Pose::STILL);
    }

    /// Vérifie la marge constante et les quatre coins après la transformation inverse.
    #[test]
    fn stable_handheld() {
        let mut m = example("handheld");
        for [w, h] in [[960., 540.], [540., 960.], [640., 640.]] {
            let at = |t| m.at(t, [w, h], &mut 1.32);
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
        assert_eq!(m.at(5300., [960., 540.], &mut 1.32), Pose::STILL);
    }

    /// Les fondus ralentissent le zoom sans le ramener à son point de départ.
    #[test]
    fn one_way_zoom() {
        for kind in ["zoomIn", "zoomOut"] {
            for duration in [10000., 120.] {
                let mut m = example(kind);
                m.keep_zoom = true;
                m.intensity = serde_json::from_value(serde_json::json!(70)).unwrap();
                m.end = m.start + duration;
                m.fades = serde_json::from_value(serde_json::json!({"fadeIn":500,"fadeOut":500}))
                    .unwrap();
                let scale = |t| m.at(m.start + t, [960., 540.], &mut 1.32).0[0];
                let sign = if kind == "zoomIn" { 1. } else { -1. };
                assert!(((scale(duration) - scale(0.)) * sign - 0.266).abs() < 0.00001);
                assert_eq!(scale(duration + 1000.), scale(duration));
                for i in 1..=1000 {
                    let t = duration * i as f64 / 1000.;
                    assert!((scale(t) - scale(t - duration / 1000.)) * sign >= -0.00001);
                }
                m.keep_zoom = false;
                assert_eq!(m.at(m.end, [960., 540.], &mut 1.32), Pose::STILL);
            }
        }
        let mut m = example("zoomIn");
        m.keep_zoom = true;
        m.zoom_ranges = vec![[5000., 5370.], [6000., 6370.]];
        let pose = |t| m.at(t, [960., 540.], &mut 1.32);
        assert_eq!(pose(5370.), pose(6000.));
        assert_eq!(pose(7000.), pose(6370.));
        assert!(pose(6200.).0[0] > pose(5750.).0[0]);
    }

    /// Contrôle le sens et le retour au cadrage initial, avec une pause et des rampes superposées.
    #[test]
    fn spin_never_reverses() {
        for duration in [10000., 120.] {
            let mut m = example("spin");
            m.rotation = media::Curve::Constant(20.);
            m.end = m.start + duration;
            m.fades =
                serde_json::from_value(serde_json::json!({"fadeIn":500,"fadeOut":500})).unwrap();
            m.intensity = serde_json::from_value(serde_json::json!([
                {"time":0,"value":100},{"time":duration*0.3,"value":0},
                {"time":duration*0.6,"value":0},{"time":duration,"value":100}
            ]))
            .unwrap();
            let mut previous = Pose::STILL;
            let mut total = 0.;
            for i in 0..=1000 {
                let next = m.at(
                    m.start + duration * i as f64 / 1000.,
                    [960., 540.],
                    &mut 1.32,
                );
                let [a, b, ..] = previous.0;
                let [c, d, ..] = next.0;
                let delta = (a * d - b * c).atan2(a * c + b * d);
                assert!(delta >= -0.00001);
                total += delta;
                previous = next;
            }
            assert!((total - std::f32::consts::TAU).abs() < 0.001);
        }
    }

    /// Un passage par zéro ne doit pas anticiper la valeur maximale des clés suivantes.
    #[test]
    fn keyed_crop_is_continuous_and_bounded() {
        let mut m = example("shake");
        m.intensity = serde_json::from_value(
            serde_json::json!([{"time":0,"value":0},{"time":500,"value":100}]),
        )
        .unwrap();
        let size = [960., 540.];
        assert!((m.at(5000.05, size, &mut 1.32).0[0] - 1.).abs() < 0.0001);
        let stack = [m, example("earthquake"), example("drift")];
        let [a, b, ..] = pose(&stack, "background", "", 5600., size).0;
        assert!(a.hypot(b) <= 1.32001);
    }
}
