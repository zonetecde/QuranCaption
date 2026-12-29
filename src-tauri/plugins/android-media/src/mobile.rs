use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::{
    models::{
        BackgroundReadyResponse, CancelFfmpegResponse, ExecuteFfprobeRequest,
        ExecuteFfprobeResponse, ExportCancellationResponse, ExportServiceRequest,
        FfmpegSessionRequest, FfmpegSessionSnapshot, ImportUriRequest, ImportUriResponse,
        KeepScreenOnRequest, KeepScreenOnResponse, OpenUriRequest, OpenUriResponse,
        PickBackgroundFolderResponse, PublishFileRequest, PublishFileResponse,
        SaveDownloadFileRequest, SaveDownloadFileResponse, SecureKeyRequest,
        SecureOperationResponse, SecureValueRequest, SecureValueResponse,
        StartExportServiceRequest, StartExportServiceResponse, StartFfmpegRequest,
        StartFfmpegResponse, StopExportServiceResponse, UpdateExportServiceRequest,
        UpdateExportServiceResponse,
    },
    Result,
};

const PLUGIN_IDENTIFIER: &str = "com.qurancaption.androidmedia";

/// Enregistre l'implémentation Kotlin du plugin Android.
pub(crate) fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<AndroidMedia<R>> {
    let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "AndroidMediaPlugin")?;
    Ok(AndroidMedia(handle))
}

/// Donne accès à FFmpegKit et aux URI de documents Android.
pub struct AndroidMedia<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> AndroidMedia<R> {
    /// Vérifie ou installe le module natif distribué par Google Play.
    pub fn prepare_recitation(&self, check_only: bool) -> Result<String> {
        #[derive(serde::Deserialize)]
        struct Availability {
            state: String,
        }
        #[derive(serde::Serialize)]
        #[serde(rename_all = "camelCase")]
        struct InstallMode {
            check_only: bool,
        }
        self.0
            .run_mobile_plugin::<Availability>("prepareRecitation", InstallMode { check_only })
            .map(|result| result.state)
            .map_err(Into::into)
    }

    /// Aligne le mixage sans exposer de commande réseau au module.
    pub fn align_recitation(&self, root: &str, audio: &str, letters: bool, madd: bool) -> Result<String> {
        #[derive(serde::Serialize)]
        struct Input<'a> { root: &'a str, audio: &'a str, letters: bool, madd: bool }
        #[derive(serde::Deserialize)]
        struct Output { #[serde(rename="segmentsJson")] segments: String }
        self.0.run_mobile_plugin::<Output>("alignRecitation", Input{root,audio,letters,madd})
            .map(|r| r.segments).map_err(Into::into)
    }

    /// Vérifie la présence de l'ABI ciblée dans le module Android installé.
    pub fn word_alignment_available(&self) -> Result<bool> {
        #[derive(serde::Deserialize)]
        struct Output { available: bool }
        self.0.run_mobile_plugin::<Output>("wordAlignmentAvailable", ())
            .map(|r| r.available).map_err(Into::into)
    }

    /// Aligne le passage sur les références fournies dans le JSON.
    pub fn align_words(&self, root: &str, audio: &str, words: &str) -> Result<String> {
        #[derive(serde::Serialize)]
        struct Input<'a> { root: &'a str, audio: &'a str, words: &'a str }
        #[derive(serde::Deserialize)]
        struct Output { json: String }
        self.0.run_mobile_plugin::<Output>("alignWords", Input { root, audio, words })
            .map(|r| r.json).map_err(Into::into)
    }

    /// Applique le rectangle visible de la surface en pixels physiques.
    pub fn position_preview(&self, x:i32,y:i32,width:i32,height:i32) -> Result<()> {
        #[derive(serde::Serialize)]
        struct Rect { x:i32,y:i32,width:i32,height:i32 }
        self.0.run_mobile_plugin("positionPreview", Rect{x,y,width,height}).map_err(Into::into)
    }

    /// Copie la surface de prévisualisation du projet.
    ///
    /// @returns Image encodée par le plugin Android.
    pub fn capture_preview(&self) -> Result<String> {
        #[derive(serde::Deserialize)]
        struct Capture {
            image: String,
        }
        self.0
            .run_mobile_plugin::<Capture>("capturePreview", ())
            .map(|capture| capture.image)
            .map_err(Into::into)
    }

    /// Retourne le cache privé des deux vidéos embarquées.
    pub fn preview_pipe(&self) -> Result<String> {
        self.0.run_mobile_plugin::<ImportUriResponse>("previewPipe", ())
            .map(|r| r.path).map_err(Into::into)
    }

    /// Démarre une session FFmpegKit sans bloquer le thread appelant.
    pub fn start_ffmpeg(&self, arguments: Vec<String>, streaming: bool) -> Result<i64> {
        self.0
            .run_mobile_plugin::<StartFfmpegResponse>(
                "startFfmpeg",
                StartFfmpegRequest { arguments, streaming },
            )
            .map(|response| response.session_id)
            .map_err(Into::into)
    }

    /// Lit l'état courant, la progression et le résultat d'une session FFmpegKit.
    pub fn poll_ffmpeg(&self, session_id: i64) -> Result<FfmpegSessionSnapshot> {
        self.0
            .run_mobile_plugin("pollFfmpeg", FfmpegSessionRequest { session_id })
            .map_err(Into::into)
    }

    /// Demande l'annulation d'une session FFmpegKit.
    pub fn cancel_ffmpeg(&self, session_id: i64) -> Result<bool> {
        self.0
            .run_mobile_plugin::<CancelFfmpegResponse>(
                "cancelFfmpeg",
                FfmpegSessionRequest { session_id },
            )
            .map(|response| response.cancelled)
            .map_err(Into::into)
    }

    /// Exécute une sonde FFprobeKit et retourne sa sortie texte.
    pub fn execute_ffprobe(&self, arguments: Vec<String>) -> Result<(bool, String)> {
        self.0
            .run_mobile_plugin::<ExecuteFfprobeResponse>(
                "executeFfprobe",
                ExecuteFfprobeRequest { arguments },
            )
            .map(|response| (response.success, response.output))
            .map_err(Into::into)
    }

    /// Vérifie l’accès à la destination publique avant de démarrer l’encodeur.
    pub fn check_export_destination(&self, folder: Option<String>) -> Result<()> {
        #[derive(serde::Serialize)]
        struct Destination {
            folder: Option<String>,
        }
        self.0
            .run_mobile_plugin::<serde::de::IgnoredAny>("checkExportDestination", Destination { folder })
            .map(|_| ())
            .map_err(Into::into)
    }

    /// Publie un fichier local dans Download sous le nom de destination proposé.
    pub fn publish_file(&self, source_path: String, destination_uri: String,folder:Option<String>) -> Result<String> {
        self.0
            .run_mobile_plugin::<PublishFileResponse>(
                "publishFile",
                PublishFileRequest {
                    source_path,
                    destination_uri,folder,
                },
            )
            .map(|response| response.uri)
            .map_err(Into::into)
    }

    /// Écrit un fichier texte directement dans le dossier public Download Android.
    ///
    /// @param file_name Nom du fichier à créer.
    /// @param content Contenu UTF-8 du fichier.
    /// @returns URI du fichier créé.
    pub fn save_text_file_to_downloads(
        &self,
        file_name: String,
        content: String,folder:Option<String>,
    ) -> Result<String> {
        self.0
            .run_mobile_plugin::<SaveDownloadFileResponse>(
                "saveTextFileToDownloads",
                SaveDownloadFileRequest { file_name, content,folder },
            )
            .map(|response| response.uri)
            .map_err(Into::into)
    }

    /// Interroge le fournisseur après publication.
    pub fn export_display_name(&self, uri: String) -> Result<String> {
        #[derive(serde::Deserialize)]
        struct DisplayName { name: String }
        self.0.run_mobile_plugin::<DisplayName>(
            "exportDisplayName", OpenUriRequest { uri, mime_type: String::new() },
        ).map(|response| response.name).map_err(Into::into)
    }

    /// Ouvre une URI Android dans l'application capable de lire son type MIME.
    pub fn open_uri(&self, uri: String, mime_type: String) -> Result<bool> {
        self.0
            .run_mobile_plugin::<OpenUriResponse>("openUri", OpenUriRequest { uri, mime_type })
            .map(|response| response.opened)
            .map_err(Into::into)
    }

    /// Partage une URI Android avec une application choisie par l'utilisateur.
    pub fn share_uri(&self, uri: String, mime_type: String) -> Result<bool> {
        self.0
            .run_mobile_plugin::<OpenUriResponse>("shareUri", OpenUriRequest { uri, mime_type })
            .map(|response| response.opened)
            .map_err(Into::into)
    }

    /// Importe le contenu d'une URI Android dans un dossier local.
    pub fn import_uri(&self, uri: String, destination_dir: String) -> Result<String> {
        self.0
            .run_mobile_plugin::<ImportUriResponse>(
                "importUri",
                ImportUriRequest {
                    uri,
                    destination_dir,
                },
            )
            .map(|response| response.path)
            .map_err(Into::into)
    }

    /// Ouvre le sélecteur Android et copie les médias du dossier choisi dans le stockage privé.
    pub fn pick_background_folder(&self) -> Result<String> {
        self.0
            .run_mobile_plugin::<PickBackgroundFolderResponse>("pickBackgroundFolder", ())
            .map(|response| response.path)
            .map_err(Into::into)
    }

    /// Ouvre le sélecteur SAF pour une destination accessible en écriture.
    pub fn pick_export_folder(&self) -> Result<String> {
        self.0.run_mobile_plugin::<PickBackgroundFolderResponse>("pickExportFolder", ())
            .map(|response| response.path).map_err(Into::into)
    }

    /// Active ou désactive le maintien de l'écran pendant un export.
    pub fn set_keep_screen_on(&self, enabled: bool) -> Result<bool> {
        self.0
            .run_mobile_plugin::<KeepScreenOnResponse>(
                "setKeepScreenOn",
                KeepScreenOnRequest { enabled },
            )
            .map(|response| response.enabled)
            .map_err(Into::into)
    }

    /// Transfère les comptes de la V3 dans le stockage privé de la V4.
    pub fn migrate_accounts(&self) -> Result<bool> {
        self.0
            .run_mobile_plugin::<SecureOperationResponse>("migrateAccounts", ())
            .map(|response| response.success)
            .map_err(Into::into)
    }

    /// Chiffre et stocke une valeur OAuth dans l'Android Keystore.
    pub fn secure_set(&self, key: String, value: String) -> Result<()> {
        self.0
            .run_mobile_plugin::<SecureOperationResponse>(
                "secureSet",
                SecureValueRequest { key, value },
            )
            .map(|response| response.success)
            .map(|_| ())
            .map_err(Into::into)
    }

    /// Déchiffre une valeur OAuth depuis l'Android Keystore.
    pub fn secure_get(&self, key: String) -> Result<Option<String>> {
        self.0
            .run_mobile_plugin::<SecureValueResponse>("secureGet", SecureKeyRequest { key })
            .map(|response| response.value)
            .map_err(Into::into)
    }

    /// Supprime une valeur OAuth du stockage chiffré Android.
    pub fn secure_delete(&self, key: String) -> Result<()> {
        self.0
            .run_mobile_plugin::<SecureOperationResponse>("secureDelete", SecureKeyRequest { key })
            .map(|response| response.success)
            .map(|_| ())
            .map_err(Into::into)
    }

    /// Démarre le service Android au premier plan dédié à l'export.
    #[allow(clippy::too_many_arguments)]
    pub fn start_export_service(
        &self,
        export_id: String,
        file_name: String,
        state: String,
        state_labels: String,
        capturing_hint: String,
        background_hint: String,
        completion_hint: String,
        cancel_label: String,
        cancelling_label: String,
        channel_name: String,
    ) -> Result<bool> {
        self.0
            .run_mobile_plugin::<StartExportServiceResponse>(
                "startExportService",
                StartExportServiceRequest {
                    export_id,
                    file_name,
                    state,
                    state_labels,
                    capturing_hint,
                    background_hint,
                    completion_hint,
                    cancel_label,
                    cancelling_label,
                    channel_name,
                },
            )
            .map(|response| response.started)
            .map_err(Into::into)
    }

    /// Met à jour la notification et retourne son marqueur d'annulation.
    pub fn update_export_service(
        &self,
        export_id: String,
        progress: i32,
        state: String,
    ) -> Result<bool> {
        self.0
            .run_mobile_plugin::<UpdateExportServiceResponse>(
                "updateExportService",
                UpdateExportServiceRequest {
                    export_id,
                    state,
                    progress,
                },
            )
            .map(|response| response.cancelled)
            .map_err(Into::into)
    }

    /// Indique au service que la phase dépendante de la WebView est terminée.
    pub fn mark_export_background_ready(&self, export_id: String) -> Result<bool> {
        self.0
            .run_mobile_plugin::<BackgroundReadyResponse>(
                "markExportBackgroundReady",
                ExportServiceRequest { export_id },
            )
            .map(|response| response.ready)
            .map_err(Into::into)
    }

    /// Arrête le service d'export et retire sa notification.
    pub fn stop_export_service(&self, export_id: String) -> Result<bool> {
        self.0
            .run_mobile_plugin::<StopExportServiceResponse>(
                "stopExportService",
                ExportServiceRequest { export_id },
            )
            .map(|response| response.stopped)
            .map_err(Into::into)
    }

    /// Lit l'annulation demandée depuis la notification système.
    pub fn is_export_cancellation_requested(&self, export_id: String) -> Result<bool> {
        self.0
            .run_mobile_plugin::<ExportCancellationResponse>(
                "isExportCancellationRequested",
                ExportServiceRequest { export_id },
            )
            .map(|response| response.cancelled)
            .map_err(Into::into)
    }
}
