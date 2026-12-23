export default {
	allEligibleProjectsExported: 'Tous les projets éligibles ont été exportés.',
	someProjectsCouldNotBeExported: 'Certains projets n’ont pas pu être exportés.',
	anotherBatchOperationActive: 'Une autre opération Batch modifie les projets.',
	exportCurrentlyRunning: 'Un export est actuellement en cours.',
	usingEachProjectSavedSettings: 'Utilisation des réglages d’export sauvegardés de chaque projet.',
	inspectingExportProjects: 'Inspection des projets avant export…',
	readyToExport: 'Prêts à exporter : {count}',
	notReadyToExport: 'Non prêts à exporter : {count}',
	selectOutputFolder: 'Sélectionner le dossier de sortie',
	exportReadyProjects: 'Exporter {{count:le projet prêt|les projets prêts}} ({count})',
	exportFiles: 'Exporter {count} {{count:fichier|fichiers}}',
	exportSelectedProjects: 'Exporter {count} {{count:projet|projets}}',
	exportNonReadyProjects: 'Inclure les projets non prêts',
	exportNonReadyWarning:
		'Ils seront tout de même mis en file d’attente et pourront échouer. Les projets introuvables ou déjà en cours d’export restent exclus.',
	exportReasonPROJECT_MISSING: 'Projet introuvable',
	exportReasonMEDIA_NOT_READY: 'Média absent',
	exportReasonAUDIO_TRACK_EMPTY: 'La piste audio est vide',
	exportReasonINVALID_DURATION: 'La durée du média est invalide',
	exportReasonSUBTITLES_MISSING: 'Les sous-titres sont absents',
	exportReasonEXPORT_ACTIVE: 'Un export est déjà actif',
	exportReasonASSET_MISSING: 'Un fichier média est introuvable',
	exportReasonEXPORT_SETTINGS_INVALID: 'La configuration d’export sauvegardée est invalide',
	exportingProjectsProgress:
		'Export des projets : {completed} / {total} terminés\n{failed} en échec',
	currentExportProject: 'Projet actuel : {project}'
} as const;
