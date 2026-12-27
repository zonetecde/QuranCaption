//! Emprises logiques de la dernière passe d'aperçu. Tous les rectangles sont en x, y, largeur, hauteur.
use super::{Color, FontSizeLimit, Instance, Point};
use serde::Serialize;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub(in crate::render) struct FrameGeometry {
    width: f32,
    height: f32,
    layers: Vec<Layer>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) words: Vec<WordHit>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) collisions: Vec<String>,
}

/// Clé, boîte locale, matrice affine et éventuelle perspective du mot présenté.
/// La cible du mouvement de caméra reste locale au compositeur.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub(super) struct WordHit(
    pub String,
    pub Color,
    pub [f32; 6],
    #[serde(skip_serializing_if = "Option::is_none")] pub Option<Point>,
    #[serde(skip)] pub String,
);

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Layer {
    id: String,
    /// Matrice affine locale vers le projet, dans l'ordre CSS matrix(a,b,c,d,e,f).
    transform: [f32; 6],
    frame: [f32; 4],
    ink: [f32; 4],
    #[serde(skip_serializing_if = "Option::is_none")]
    mask: Option<[u32; 32]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    aperture: Option<[f32; 4]>,
    background: Option<[f32; 4]>,
    collision_y: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    fitted_font_size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    font_size_limit: Option<FontSizeLimit>,
    opacity: f32,
}

/// Exclut les marges transparentes de l'image déjà décodée, une seule fois par entrée de l'atlas.
pub(super) fn alpha_bounds(width: u32, rgba: &[u8]) -> [f32; 4] {
    let w = width as usize;
    let h = rgba.len() / (w * 4);
    let (mut left, mut top, mut right, mut bottom) = (w, h, 0, 0);
    for (y, row) in rgba.chunks_exact(w * 4).enumerate() {
        let mut pixels = row.chunks_exact(4);
        if let Some(first) = pixels.position(|p| p[3] > 0) {
            left = left.min(first);
            right = right.max(
                pixels
                    .rev()
                    .position(|p| p[3] > 0)
                    .map_or(first + 1, |n| w - n),
            );
            top = top.min(y);
            bottom = y + 1;
        }
    }
    if bottom == 0 {
        return [0.; 4];
    }
    [
        left as f32 / w as f32,
        top as f32 / h as f32,
        (right - left) as f32 / w as f32,
        (bottom - top) as f32 / h as f32,
    ]
}

/// Enveloppe des primitives réellement émises, y compris les ombres et halos, avant rotation.
/// Le shader étend le flou sur trois sigmas. Les deux pixels de garde du masque ne sont pas de l'encre.
fn bounds(quads: &[Instance], opacity: &mut f32) -> Option<[f32; 4]> {
    let mut lo = [f32::MAX; 2];
    let mut hi = [f32::MIN; 2];
    for &[rect, _, _, color, style, ..] in quads {
        if color[3] <= 0. {
            continue;
        }
        let guard = if style[0] > 0. { 2. / style[2] } else { 0. };
        let spread = 3. * style[1] - guard;
        for i in 0..2 {
            lo[i] = lo[i].min(rect[i] - spread);
            hi[i] = hi[i].max(rect[i] + rect[i + 2] + spread);
        }
        *opacity = opacity.max(color[3]);
    }
    (hi[0] > lo[0] && hi[1] > lo[1]).then(|| [lo[0], lo[1], hi[0] - lo[0], hi[1] - lo[1]])
}

impl FrameGeometry {
    /// Reprend la projection de text.wgsl autour du pivot du plan. Le tri stable
    /// laisse les fragments du même mot (notamment le madd) côte à côte.
    pub(super) fn project_word(&mut self, key: &str, layer: &str, q: &Instance) {
        let [px, py, u, v] = q[14];
        let [x, y, w, h] = q[0];
        // Le front du madd découvre la lettre de droite à gauche.
        let hidden = if q[13][0] == 130. {
            w * (1. - q[13][1])
        } else {
            0.
        };
        let left = x - px + hidden;
        let w = w - hidden;
        let top = y - py;
        if let Some(WordHit(last, rect, _, _, _)) = self.words.last_mut() {
            if last == key {
                let right = (rect[0] + rect[2]).max(left + w);
                let bottom = (rect[1] + rect[3]).max(top + h);
                rect[0] = rect[0].min(left);
                rect[1] = rect[1].min(top);
                rect[2] = right - rect[0];
                rect[3] = bottom - rect[1];
                return;
            }
        }
        let [tx, ty, a, b] = q[2];
        let c = q[6][0] - b;
        let d = q[6][1] + a;
        let e = tx + a * px + c * py;
        let f = ty + b * px + d * py;
        // La translation affine intervient après la division par 1 + u*x + v*y.
        self.words.push(WordHit(
            key.to_owned(),
            [left, top, w, h],
            [a - e * u, b - f * u, c - e * v, d - f * v, e, f],
            (u != 0. || v != 0.).then_some([u, v]),
            layer.to_owned(),
        ));
    }

    /// Reproduit les passes du compositeur pour les poignées de l'éditeur.
    pub(in crate::render) fn camera(
        &mut self,
        stack: &[super::super::motion::Motion],
        ms: f64,
        background: super::super::motion::Pose,
        foreground: super::super::motion::Pose,
        all: super::super::motion::Pose,
        tracks: &[i64],
    ) {
        let size = [self.width, self.height];
        use super::super::motion::View3d;
        let visibility = View3d::sample(stack, "composition", "", ms).visibility();
        let visible = |id: &str| {
            id.starts_with("track:")
                || (visibility > 0. && View3d::sample(stack, "text", id, ms).visibility() > 0.)
        };
        self.layers.retain(|layer| visible(&layer.id));
        self.words.retain(|word| visible(&word.4));
        let text = |id: &str| {
            super::super::motion::pose(stack, "text", id, ms, size)
                .then(foreground)
                .then(all)
        };
        for layer in &mut self.layers {
            let pose = if layer
                .id
                .strip_prefix("track:")
                .and_then(|v| v.parse().ok())
                .is_some_and(|id| tracks.contains(&id))
            {
                background.then(all)
            } else {
                text(&layer.id)
            };
            pose.geometry(&mut layer.transform);
        }
        for WordHit(_, _, tr, _, id) in &mut self.words {
            text(id).geometry(tr);
        }
    }

    /// Réinitialise également les trames vides, sans conserver les cibles de la scène précédente.
    pub(in crate::render) fn begin(&mut self, [width, height]: Point, count: usize) {
        self.width = width;
        self.height = height;
        self.layers.clear();
        self.words.clear();
        self.collisions.clear();
        self.layers.reserve(count);
    }

    /// Convertit la matrice du vertex shader text.wgsl sans arrondir les coordonnées logiques.
    pub(super) fn push(
        &mut self,
        id: &str,
        transform: [f32; 6],
        frame: Color,
        ink: Color,
        background: Option<Color>,
        collision_y: f32,
        fitted_font_size: Option<f32>,
        font_size_limit: Option<FontSizeLimit>,
        opacity: f32,
    ) {
        if opacity <= 0.
            || transform[..4].iter().all(|v| *v == 0.)
            || (background.is_none() && (ink[2] <= 0. || ink[3] <= 0.))
        {
            return;
        }
        self.layers.push(Layer {
            id: id.into(),
            mask: None,
            aperture: None,
            transform,
            frame,
            ink,
            background,
            collision_y,
            fitted_font_size,
            font_size_limit,
            opacity: opacity.min(1.),
        });
    }

    /// Le filtre visible couvre le cadre de composition.
    pub(in crate::render) fn overlay(&mut self) {
        let area = [0., 0., self.width, self.height];
        self.push(
            "overlay",
            [1., 0., 0., 1., 0., 0.],
            area,
            area,
            None,
            0.,
            None,
            None,
            1.,
        );
    }

    /// Projection directe de media_uv avec les paramètres de la texture réellement présentée.
    pub(in crate::render) fn media(&mut self, track: i64, p: &[[f32; 4]], mask: Option<[u32; 32]>) {
        let [w, h] = [self.width, self.height];
        let [ratio, fill, c, s] = p[3];
        let k = w / h / ratio;
        let extent = |v: f32| if fill > 0.5 { v.min(1.) } else { v.max(1.) };
        let (sw, sh) = (w / extent(k), h / extent(1. / k));
        let [x, y, ax, ay] = p[2];
        let (u, v) = (sw * p[4][0], sh * p[4][1]);
        let (a, b, cc, d) = (c * u, s * u, -s * v, c * v);
        let tx = (x + 0.5) * w + (ax - 0.5) * sw - a * ax - cc * ay;
        let ty = (y + 0.5) * h + (ay - 0.5) * sh - b * ax - d * ay;
        let [l, t, r, bottom] = p[5];
        let rect = [l, t, r - l, bottom - t];
        let n = self.layers.len();
        self.push(
            &format!("track:{track}"),
            [a, b, cc, d, tx, ty],
            rect,
            rect,
            None,
            0.,
            None,
            None,
            p[1][2],
        );
        if let Some(layer) = self.layers.get_mut(n) {
            layer.mask = mask;
        }
    }

    /// Utilise la taille ajustée au format de l'image et le même pivot que la texture.
    pub(super) fn image(&mut self, id: &str, quad: &Instance, [u, v, du, dv]: Color) {
        let [x, y, w, h] = quad[0];
        let n = self.layers.len();
        let ink = [x + w * u, y + h * v, w * du, h * dv];
        let [x, y, a, b] = quad[2];
        self.push(
            id,
            [a, b, -b + quad[6][0], a + quad[6][1], x, y],
            quad[0],
            ink,
            None,
            0.,
            None,
            None,
            quad[3][3],
        );
        if id == "video-frame" {
            if let Some(layer) = self.layers.get_mut(n) {
                layer.aperture = Some(quad[1]);
            }
        }
    }

    /// Les fonds permanents ont leur propre fondu et sont peints avant tous les textes.
    pub(super) fn text(
        &mut self,
        id: &str,
        transform: [f32; 6],
        [width, height, size]: [f32; 3],
        font_size_limit: Option<FontSizeLimit>,
        collision_y: f32,
        foreground: &[Instance],
        backgrounds: &[Instance],
    ) {
        let mut opacity = 0.;
        let ink = bounds(foreground, &mut opacity).unwrap_or_default();
        let background = bounds(backgrounds, &mut opacity);
        let frame = [-width * 0.5, -height * 0.5, width, height];
        self.push(
            id,
            transform,
            frame,
            ink,
            background,
            collision_y,
            Some(size),
            font_size_limit,
            opacity,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{hint::black_box, time::Instant};

    /// Simule une primitive rectangulaire du tampon wgpu dans le repère du calque.
    fn rect(area: Color, alpha: f32) -> Instance {
        super::super::instance([
            area,
            [0.; 4],
            [150., 250., 1., 0.],
            [1., 1., 1., alpha],
            [0.; 4],
            [0.; 4],
            [0.; 4],
            [0.; 4],
        ])
    }

    /// Le point sélectionné suit la même division homogène que le glyphe du shader.
    #[test]
    fn projected_word_follows_ink() {
        let mut frame = FrameGeometry::default();
        let mut q = rect([10., 20., 80., 30.], 1.);
        q[14] = [50., 30., 0.005, -0.002];
        q[13] = [130., 0.5, 10., 80.];
        frame.project_word("word", "arabic", &q);
        let WordHit(_, rect, [a, b, c, d, e, f], Some([u, v]), _) = frame.words[0] else {
            panic!("perspective");
        };
        assert_eq!(rect, [0., -10., 40., 30.]);
        for x in [0., 40.] {
            for y in [-10., 20.] {
                let w = 1. + u * x + v * y;
                assert!(((a * x + c * y) / w + e - (200. + x) / w).abs() < 0.001);
                assert!(((b * x + d * y) / w + f - (280. + y) / w).abs() < 0.001);
            }
        }
    }

    /// Les zones restent orientées et les primitives transparentes n'étendent pas la cible.
    #[test]
    fn oriented_frame_and_timed_background() {
        let mut frame = FrameGeometry::default();
        frame.begin([608., 1080.], 2);
        let mut glyph = rect([1., 2., 14., 20.], 0.7);
        glyph[4] = [1., 0., 1., 0.];
        let ink = [
            glyph,
            rect([-60., -20., 20., 20.], 0.),
            rect([-2., 4., 10., 5.], 0.3),
        ];
        let background = [rect([-80., -30., 160., 60.], 0.5)];
        let transform = [0., 1.5, -1.5, 0., 304., 640.];
        frame.text(
            "arabic",
            transform,
            [130., 40., 24.],
            None,
            15.,
            &ink,
            &background,
        );
        frame.text(
            "translation",
            transform,
            [100., 50., 30.],
            None,
            0.,
            &[],
            &background,
        );
        frame.text(
            "hidden",
            transform,
            [100., 50., 30.],
            None,
            0.,
            &ink[1..2],
            &[],
        );
        frame.text("zero-scale", [0.; 6], [130., 40., 24.], None, 0., &ink, &[]);
        assert_eq!(frame.layers.len(), 2);
        let first = &frame.layers[0];
        assert_eq!(first.frame, [-65., -20., 130., 40.]);
        assert_eq!(first.transform, [0., 1.5, -1.5, 0., 304., 640.]);
        assert_eq!(first.ink, [-2., 4., 15., 16.]);
        assert_eq!(first.background, Some(background[0][0]));
        assert_eq!(first.opacity, 0.7);
        assert_eq!(serde_json::to_value(first).unwrap()["fittedFontSize"], 24.);
        assert_eq!(serde_json::to_value(first).unwrap()["collisionY"], 15.);
        assert_eq!(frame.layers[1].ink, [0.; 4]);
        assert_eq!(frame.layers[1].opacity, 0.5);
        frame.begin([1920., 1080.], 0);
        assert!(frame.layers.is_empty());
    }

    /// Une texture totalement transparente ne crée aucune cible.
    #[test]
    fn transparent_bitmap_and_crop() {
        let mut bytes = [0; 8 * 4 * 4];
        let mut frame = FrameGeometry::default();
        frame.begin([1920., 1080.], 2);
        let q = rect([-80., -40., 160., 80.], 0.6);
        frame.image("custom:1", &q, alpha_bounds(8, &bytes));
        bytes[(8 + 2) * 4 + 3] = 127;
        bytes[(16 + 5) * 4 + 3] = 255;
        frame.image("custom:2", &q, alpha_bounds(8, &bytes));
        assert_eq!(frame.layers.len(), 1);
        assert_eq!(frame.layers[0].frame, q[0]);
        assert_eq!(frame.layers[0].ink, [-40., -20., 80., 40.]);
    }

    /// Mesure séparément le prélèvement des primitives et la sérialisation d'une mise à jour complète.
    #[test]
    #[ignore = "Mesure locale avec cargo test --release --lib geometry_cost -- --ignored --nocapture"]
    fn geometry_cost() {
        const N: usize = 20_000;
        for n in [2, 8, 24] {
            let ids: Vec<_> = (0..n).map(|k| format!("custom:{k}")).collect();
            let quads: Vec<_> = (0..40)
                .map(|i| rect([i as f32 * 15.375 - 310., -20.5, 19.5, 40.5], 0.85))
                .collect();
            let at = Instant::now();
            let mut last = FrameGeometry::default();
            for _ in 0..N {
                let mut frame = FrameGeometry::default();
                frame.begin([1920., 1080.], n);
                for (i, id) in ids.iter().enumerate() {
                    frame.text(
                        id,
                        [0.8660254, 0.5, -0.5, 0.8660254, 960., 540. + i as f32 * 10.],
                        [900., 80., 60.],
                        None,
                        1.5,
                        black_box(&quads),
                        &quads[..1],
                    );
                }
                black_box(frame == last);
                last = frame;
            }
            let collect = at.elapsed().as_secs_f64() * 1e6 / N as f64;
            let at = Instant::now();
            let mut bytes = 0;
            for _ in 0..N {
                bytes = black_box(serde_json::to_vec(black_box(&last)).unwrap()).len();
            }
            let serialize = at.elapsed().as_secs_f64() * 1e6 / N as f64;
            println!("{n} layers: {collect:.3} us collection + equality, {serialize:.3} us JSON, {bytes} bytes");
        }
    }
}
