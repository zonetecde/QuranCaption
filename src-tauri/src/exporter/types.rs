use std::sync::Arc;
use std::sync::Mutex;

/// Contexte de progression pour un sous-processus FFmpeg.
///
/// Permet de translater le temps local d'une passe (pré-traitement, batch, etc.)
/// dans le temps global de l'export.
#[derive(Clone, Copy)]
pub struct FfmpegProgressContext {
    /// Décalage initial en secondes (temps déjà écoulé avant cette passe).
    pub base_time_s: f64,
    /// Durée totale de l'export en secondes (pour le calcul du pourcentage).
    pub total_time_s: f64,
    /// Durée locale de cette passe en secondes.
    pub local_duration_s: f64,
    /// Si vrai, n'emet pas `export-error` pour cette passe FFmpeg.
    pub suppress_error_event: bool,
    /// Taille du batch en cours, si cette passe rend un batch d'images.
    pub current_batch_size: Option<usize>,
}

/// Configuration du moniteur mémoire pour les batchs auto.
#[derive(Clone)]
pub struct MemoryMonitorConfig {
    /// Pourcentage maximum de RAM système avant de tuer FFmpeg.
    pub max_used_percent: f64,
    /// Indique si FFmpeg doit être tué quand la limite RAM est atteinte.
    pub kill_on_limit: bool,
    /// État partagé du moniteur (dépassement, pic).
    pub state: Option<Arc<Mutex<MemoryMonitorState>>>,
}

/// État courant du moniteur mémoire.
#[derive(Clone, Copy)]
pub struct MemoryMonitorState {
    /// Indique si la limite de RAM a été dépassée.
    pub exceeded: bool,
    /// Pic de consommation RAM atteint pendant la surveillance (en pourcentage).
    pub peak_percent: f64,
}

/// Erreur levée quand la RAM système dépasse la limite configurée.
#[derive(Debug)]
pub struct MemoryLimitExceededError {
    /// Pourcentage de RAM atteint au pic.
    pub peak_percent: f64,
    /// Pourcentage limite configuré.
    pub limit_percent: f64,
}

impl std::fmt::Display for MemoryLimitExceededError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "System RAM usage reached {:.1}% during ffmpeg export (limit {:.1}%).",
            self.peak_percent, self.limit_percent
        )
    }
}

impl std::error::Error for MemoryLimitExceededError {}

/// Mode de gestion de la taille des batchs du filtre complexe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FiltergraphBatchMode {
    /// Taille automatique ajustée selon la RAM.
    Auto,
    /// Taille fixe définie par l'utilisateur.
    Fixed,
}

/// Profil de performance pour l'export vidéo.
#[derive(serde::Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum ExportPerformanceProfile {
    /// Équilibre entre vitesse et consommation CPU.
    #[serde(alias = "fastest")]
    Balanced,
    /// Qualité maximale avec encodage logiciel uniquement.
    #[serde(alias = "low_cpu")]
    MaxQuality,
}

/// Codec vidéo final demandé par l'utilisateur.
#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportVideoCodec {
    /// H.264, meilleure compatibilité.
    H264,
    /// H.265/HEVC, fichiers souvent plus petits.
    H265,
}

/// Transition entre deux clips vidéo de fond consécutifs.
#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum VideoClipTransitionMode {
    /// Coupe directe entre les clips.
    #[serde(alias = "")]
    None,
    /// Fondu du clip sortant vers le noir, puis fondu du clip entrant depuis le noir.
    FadeThroughBlack,
    /// Fondu croisé direct entre les deux clips.
    Crossfade,
}

/// Contexte d'utilisation d'un codec vidéo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CodecUsage {
    /// Codec pour une passe intermédiaire (pré-traitement).
    Intermediate,
    /// Codec pour la passe finale de l'export.
    Final,
}

/// Entrée vidéo de fond pour l'export.
#[derive(serde::Deserialize, Debug, Clone)]
pub struct VideoInput {
    /// Chemin vers le fichier vidéo.
    pub path: String,
    /// Si vrai, la vidéo boucle jusqu'à la fin de l'audio.
    pub loop_until_audio_end: Option<bool>,
    /// Offset de début dans le média source, uniquement pour un clip trimé.
    pub source_start_ms: Option<i64>,
    /// Position du clip sur la timeline, uniquement pour un export avec trim.
    pub timeline_start_ms: Option<i64>,
    /// Durée visible du clip, uniquement pour un export avec trim.
    pub duration_ms: Option<i64>,
    /// Remplissage du cadre spécifique au clip.
    pub media_fill: Option<bool>,
    /// Zoom spécifique au clip, en pourcentage.
    pub media_scale: Option<f64>,
    /// Durée originale du zoom progressif de l'image, avant un éventuel export partiel.
    pub image_zoom_duration_ms: Option<i64>,
    /// Facteur final du zoom progressif de l'image (1,5 par défaut).
    pub image_zoom_end: Option<f64>,
    /// Position horizontale spécifique au clip.
    pub media_position_x: Option<f64>,
    /// Position verticale spécifique au clip.
    pub media_position_y: Option<f64>,
    /// Rotation spécifique au clip, en degrés.
    pub media_rotation: Option<f64>,
}

/// Entrée audio temporelle utilisée uniquement lorsqu'un clip est trimé.
#[derive(serde::Deserialize, Debug, Clone)]
pub struct AudioInput {
    /// Chemin vers le fichier audio.
    pub path: String,
    /// Offset de début dans le média source.
    pub source_start_ms: i64,
    /// Position du clip sur la timeline.
    pub timeline_start_ms: i64,
    /// Durée visible du clip.
    pub duration_ms: i64,
    /// Gain du clip en pourcentage, indépendant du volume général.
    pub volume_percent: Option<f64>,
}

/// Vidéo de fond prétraitée, prête pour l'overlay final.
#[derive(Debug, Clone)]
pub struct PreparedBackgroundVideo {
    /// Chemin vers le fichier vidéo (cache ou source directe).
    pub path: String,
    /// Vrai si la vidéo a déjà la bonne résolution, le bon FPS et le bon SAR.
    pub is_normalized: bool,
    /// Durée connue en secondes (évite un ffprobe redondant).
    pub duration_s: f64,
    /// Position relative au début de l'export pour le chemin conditionnel avec trim.
    pub timeline_offset_s: Option<f64>,
    /// Offset source à appliquer si le média n'a pas pu être prétraité.
    pub source_start_s: Option<f64>,
}
