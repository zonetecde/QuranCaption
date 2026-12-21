export default {
	backupWarning:
		'L’historique des exports est enregistré, mais sa copie de secours n’a pas pu être mise à jour.',
	mediaInUse:
		'Un export en attente ou en cours utilise ce média. Attendez la fin de l’export avant de supprimer le fichier.',
	indexError:
		'Impossible de lire ou d’enregistrer l’historique des exports. Vérifiez l’accès au dossier des données et l’espace disque disponible.',
	indexRecovered:
		'L’historique des exports a été récupéré à partir d’une copie valide. Les éventuelles données endommagées ont été conservées.',
	downloadsHint: 'Tous les exports sont enregistrés dans Téléchargements.',
	exportNotificationChannel: 'Exports vidéo',
	exportKeepOpenCapturing: 'Gardez Quran Caption ouvert pendant la capture des frames.',
	exportCanRunInBackground: 'Vous pouvez maintenant quitter Quran Caption ; l’export continuera.',
	exportCompletedTapToView: 'Export terminé. Appuyez pour le consulter.',
	exportCancelling: 'Annulation de l’export',
	openFile: 'Ouvrir le fichier',
	shareFile: 'Partager le fichier',
	statePending: 'En attente',
	stateRecording: 'Enregistrement',
	stateAddingAudio: 'Ajout de l’audio',
	stateProcessingBackground: 'Préparation du fond',
	stateRendering: 'Rendu de la vidéo',
	stateMerging: 'Fusion des fichiers',
	stateCapturing: 'Capture des frames',
	stateInitializing: 'Initialisation',
	stateExported: 'Exporté',
	stateError: 'Échec',
	stateCanceled: 'Annulé',
	openExportLogs: 'Ouvrir le fichier de logs d’export',
	failedToOpenExportLogs:
		'Impossible d’ouvrir le fichier de logs d’export. Il n’existe peut-être pas encore.',
	capturedFrames: 'Images capturées',
	pauseVideo: 'Suspendre',
	resumeVideo: 'Reprendre',
	paused: 'En pause',
	waitingForPrevious: 'En attente de l’export précédent',
	parallelVideoExports: 'Exporter en parallèle',
	exportsMonitor: 'Moniteur d’exports',
	closeExportMonitor: 'Fermer le moniteur d’exports',
	exportFolderSizeLabel: 'Cache des exports :',
	openExportFolder: 'Ouvrir le dossier du cache des exports',
	failedToOpenExportFolder: 'Impossible d’ouvrir le dossier des exports',
	clearExportCache: 'Vider le cache',
	exportCacheCleared: '{size} Mo de fichiers temporaires d’export supprimés.',
	exportCacheClearIncomplete:
		'{size} Mo de fichiers temporaires d’export supprimés. Certains fichiers n’ont pas pu être supprimés.',
	cancelExport: 'Annuler l’export',
	cancelExportConfirm:
		'Êtes-vous sûr de vouloir annuler cet export ? Votre progression sera perdue.',
	fileNotFound: 'Fichier introuvable',
	exportedFileNotFound:
		'Le fichier exporté est introuvable. Il a peut-être été déplacé ou supprimé.',
	errorCopiedToClipboard: 'Erreur copiée dans le presse-papier',
	failedToCopyError: 'Échec de copie de l’erreur',
	ffmpegUpdateHelp:
		'Votre version de FFmpeg est trop ancienne. Exécutez ces commandes, puis redémarrez complètement Quran Caption :',
	memoryHelp:
		'Mémoire insuffisante pour l’export. Réduisez la résolution, retirez la vidéo d’arrière-plan ou fermez d’autres applications.'
} as const;
