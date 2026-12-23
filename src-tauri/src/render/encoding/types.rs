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
