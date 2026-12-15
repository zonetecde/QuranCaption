/// Packs coraniques et éditions de traduction.
pub mod resources;
/// Commandes IA de trimming/traduction.
pub mod ai_translation;
/// Transcription et analyses des discours.
pub mod speech_to_text;
/// Commandes d'authentification sécurisée Quran.com.
pub mod auth;
/// Commandes de diagnostic des binaires.
pub mod diagnostics;
/// Commandes Discord RPC.
#[cfg(desktop)]
pub mod discord;
/// Commandes de téléchargement externes.
#[cfg(desktop)]
pub mod downloads;
/// Cache des rendus et des captures.
pub mod export_cache;
/// Réservations des médias en cours d'export.
pub mod export_media;
/// Commandes de persistance du moniteur d'exports.
pub mod export_persistence;
/// Commandes de gestion de fichiers.
pub mod files;
/// Validation, emballage et extraction des projets.
pub mod project_archive;
/// Familles de polices et résolution des fichiers par plateforme.
pub mod system_fonts;
/// Extraction et cache des vignettes de la timeline.
pub mod timeline_thumbnails;
/// Commandes multimédia et utilitaires ffmpeg/ffprobe.
pub mod media;
/// Commandes de capture d'écran.
#[cfg(desktop)]
pub mod screenshot;
/// Détection des modèles de miniatures et cache de leurs aperçus.
pub mod thumbnail_templates;
/// Commandes de segmentation cloud/local.
pub mod segmentation;
/// Commandes de recherche de medias stock (Pexels / Pixabay).
pub mod stock_media;
/// Commandes de mise à jour de l'application desktop.
#[cfg(desktop)]
pub mod updater;
/// Commandes d'analyse de forme d'onde.
pub mod waveform;
/// Commandes de connexion et publication YouTube.
#[cfg(desktop)]
pub mod youtube;
#[cfg(target_os = "android")]
pub mod android_export;
#[cfg(target_os = "android")]
pub mod android_media;
#[cfg(any(target_os = "android", test))]
pub mod android_stream;
