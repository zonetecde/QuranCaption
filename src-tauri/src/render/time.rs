use serde::Deserialize;

/// Même fraction et même arrondi à la microseconde que dans core/time.ts.
#[derive(Clone, Copy, Deserialize, PartialEq)]
#[cfg_attr(target_os = "android", derive(serde::Serialize))]
#[serde(default, rename_all = "camelCase")]
pub struct FrameRate {
    fps: u32,
    fps_denominator: u32,
}

impl Default for FrameRate {
    /// Conserve la cadence des requêtes de prévisualisation sans réglage.
    fn default() -> Self {
        Self {
            fps: 30,
            fps_denominator: 1,
        }
    }
}

impl std::fmt::Display for FrameRate {
    /// Fraction comprise par les entrées et les filtres de FFmpeg.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}/{}", self.fps, self.fps_denominator)
    }
}

impl FrameRate {
    /// Vérifie la cadence avant toute division ou ouverture de décodeur.
    pub fn valid(self) -> bool {
        (1..=1_000_000).contains(&self.fps_denominator)
            && (self.fps_denominator..=120 * self.fps_denominator).contains(&self.fps)
    }

    /// Plafonne la lecture mobile sans arrondir les cadences fractionnaires déjà compatibles.
    #[cfg(any(target_os = "android", test))]
    pub fn capped(self, limit: u32) -> Self {
        if limit == 0 || self.fps <= limit.saturating_mul(self.fps_denominator) {
            self
        } else {
            Self {
                fps: limit,
                fps_denominator: 1,
            }
        }
    }

    /// Conserve la cadence cible fractionnaire sans modifier la chronologie du rendu.
    pub(super) fn diagnostics_fps(self) -> f64 {
        f64::from(self.fps) / f64::from(self.fps_denominator.max(1))
    }

    /// Valeur entière réservée au dimensionnement du débit et des groupes d'images.
    pub fn rounded(self) -> u32 {
        (self.fps + self.fps_denominator / 2) / self.fps_denominator
    }

    /// Calcule la position depuis l'origine sans cumuler la durée arrondie des images.
    pub fn time_us(self, index: u64) -> u64 {
        ((index as u128 * 1_000_000 * self.fps_denominator as u128 + self.fps as u128 / 2)
            / self.fps as u128) as u64
    }

    /// Dernière image dont la position arrondie ne dépasse pas le curseur.
    pub fn frame(self, us: u64) -> u64 {
        let index =
            (us as u128 * self.fps as u128 / (1_000_000 * self.fps_denominator as u128)) as u64;
        index + u64::from(self.time_us(index + 1) <= us)
    }

    /// Première image atteignant la borne exclusive, également le nombre d'images avant celle-ci.
    pub fn first_at_or_after(self, us: u64) -> u64 {
        let index = self.frame(us);
        index + u64::from(self.time_us(index) < us)
    }
}

/// Position ou durée en microsecondes à la frontière du document V4.
pub fn from_ms(ms: f64) -> u64 {
    (ms * 1000.).round() as u64
}

/// Convertit une position audio ou une durée de lecture en microsecondes.
pub fn from_seconds(seconds: f64) -> u64 {
    (seconds * 1_000_000.).round() as u64
}

/// Position en secondes attendue par les décodeurs natifs.
pub fn seconds(us: u64) -> f64 {
    us as f64 / 1_000_000.
}

#[test]
/// Vérifie les mêmes bornes que le cœur de l'éditeur après plusieurs heures.
fn fractional_frames() {
    let rate = FrameRate {
        fps: 30000,
        fps_denominator: 1001,
    };
    assert!(rate.capped(0) == rate && rate.capped(30) == rate);
    assert_eq!(rate.capped(20).time_us(20), 1_000_000);
    assert_eq!(rate.time_us(3_000_000), 100_100_000_000);
    // Deux plages non contiguës, avec une dernière image visible pendant 8,091 ms.
    let end = (2_785_750 - 768_125) + (6_833_208 - 4_805_375);
    assert_eq!(rate.first_at_or_after(end), 122);
    assert!(rate.time_us(121) < end && end < rate.time_us(122));
    for n in [1, 2, 3_000_001, 3_000_002] {
        let us = rate.time_us(n);
        assert_eq!(rate.frame(us - 1), n - 1);
        assert_eq!(rate.frame(us), n);
        assert_eq!(rate.first_at_or_after(us), n);
        assert_eq!(rate.first_at_or_after(us + 1), n + 1);
    }
}
