/// URL racine de production, remplaçable au lancement pour tester l'API dev.
pub const QURAN_MULTI_ALIGNER_API_V1_URL: &str =
    "https://qud-technologies-quranic-universal-aligner.hf.space/api/v1";

/// Clip audio transmis par le frontend pour une segmentation avec merge temporel.
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentationAudioClip {
    /// Chemin du fichier audio.
    pub path: String,
    /// Debut du clip en millisecondes.
    pub start_ms: i64,
    /// Fin du clip en millisecondes.
    pub end_ms: i64,
    /// Debut du clip dans le fichier source, en millisecondes.
    #[serde(default)]
    pub source_start_ms: i64,
}

/// Segment audio a dupliquer pour generer une piste Hifz.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifzAudioSegment {
    /// Debut du segment dans la timeline source, en millisecondes.
    pub start_ms: i64,
    /// Fin du segment dans la timeline source, en millisecondes.
    pub end_ms: i64,
    /// Nombre de repetitions a inserer pour ce segment.
    pub repeat_count: u32,
    /// Silence a inserer entre deux repetitions de ce segment, en millisecondes.
    pub silence_between_repetitions_ms: Option<i64>,
    /// Silence a inserer une fois apres le groupe complet, en millisecondes.
    #[serde(default)]
    pub silence_after_ms: Option<i64>,
}
