export default {
	allEligibleProjectsExported: 'Tous les projets éligibles ont été exportés.',
	someProjectsCouldNotBeExported: 'Certains projets n’ont pas pu être exportés.',
	exportAll: 'Tout exporter',
	exportAllProjects: 'Exporter tous les projets',
	anotherBatchOperationActive: 'Une autre opération Batch modifie les projets.',
	exportCurrentlyRunning: 'Un export est actuellement en cours.',
	usingEachProjectSavedSettings: 'Utilisation des réglages d’export sauvegardés de chaque projet.',
	inspectingExportProjects: 'Inspection des projets avant export…',
	readyToExport: 'Prêts à exporter : {count}',
	notReadyToExport: 'Non prêts à exporter : {count}',
	selectOutputFolder: 'Sélectionner le dossier de sortie',
	exportReadyProjects: 'Exporter les {count} projet(s) prêts',
	exportSelectedProjects: 'Exporter {count} projet(s)',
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
		'Export des projets : {completed} / {total} terminés · {failed} en échec',
	currentExportProject: 'Projet actuel : {project}'
} as const;
