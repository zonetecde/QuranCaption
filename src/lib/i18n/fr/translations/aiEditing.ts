export default {
	aiBoldStarting: 'Début de la mise en gras par IA pour {segments} segments en {batches} lots.',
	aiBoldSegments: 'Mise en gras par IA appliquée à {applied}/{total} segments.',
	aiBoldDescription:
		'La mise en gras par IA remplace le gras uniquement dans les segments traités. L’italique et le soulignement sont conservés.',
	aiBoldRunHint:
		'L’IA reçoit le texte arabe et les mots numérotés de la traduction. Elle doit renvoyer uniquement les indices des mots au format JSON.',
	runningAiBold: 'Mise en gras par IA en cours...',
	runAiBold: 'Lancer la mise en gras par IA',
	aiBoldInProgress: 'Mise en gras par IA en cours',
	latestAiBoldRun: 'Dernière mise en gras par IA',
	aiBoldSubtitle:
		'Choisissez une édition et une plage horaire. Votre fournisseur d’IA textuelle renverra uniquement les indices des mots à mettre en gras.',
	aiBoldNoteHint:
		'Cette note est enregistrée dans les paramètres généraux et ajoutée à la consigne fixe de l’IA. L’IA renvoie toujours uniquement les indices.',
	includeBoldSegments: 'Inclure les segments contenant déjà du gras',
	includeBoldSegmentsHint:
		'Si cette option est activée, l’IA peut remplacer le gras dans les segments qui en contiennent déjà.',
	trimStarting: 'Début du découpage avancé pour {verses} versets en {batches} lots.',
	trimBatchQueued: '{label} : {verses} versets, {words} mots.',
	trimAligned:
		'Alignement appliqué à {applied}/{total} versets complets, soit {segments} segments alignés.',
	trimBatchRejected: 'Aucun verset de ce lot n’a passé la validation.',
	trimRemappingFailed:
		'{count} segments conservés et marqués « Erreur IA » suite à l’échec de la réattribution des plages de mots.',
	trimSummary:
		'{successful}/{total} lots entièrement réussis. L’IA a défini {segments} segments. {errors} segments marqués « Erreur IA » sont à vérifier. Au total, {failed} versets ont rencontré des problèmes.',
	noEligibleVersesTitle: 'Aucun verset admissible',
	trimAlreadyComplete: 'Le découpage avancé de l’édition sélectionnée semble déjà terminé.',
	latestRunRecap: 'Résumé de la dernière exécution',
	fullySuccessfulBatches: 'Lots entièrement réussis',
	aiSetSegments: 'Segments définis par l’IA',
	aiErrorSegments: 'Segments avec erreur IA à vérifier',
	rejectedVerses: 'Versets rejetés à la validation',
	cleanVersesHint: 'versets découpés avec succès par l’IA.',
	problemVersesHint:
		'versets ont rencontré des problèmes de validation ou de réattribution. Consultez le journal d’activité ci-dessous pour en connaître la cause exacte.',
	running: 'En cours...',
	runAdvancedAiTrimming: 'Lancer le découpage avancé par IA',
	promptEstimate: 'Estimation basée uniquement sur la taille de la requête et de la réponse.',
	unknownModelCost: 'Le coût est indisponible pour certains modèles personnalisés.',
	reasoningCost: 'L’effort de raisonnement peut augmenter le coût réel.'
} as const;
