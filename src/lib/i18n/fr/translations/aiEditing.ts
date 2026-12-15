export default {
	aiBoldStarting:
		'Début de la mise en gras par IA pour {segments} {{segments:segment|segments}} en {batches} {{batches:lot|lots}}.',
	aiBoldSegments: 'Mise en gras par IA appliquée à {applied}/{total} {{total:segment|segments}}.',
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
	trimStarting:
		'Début du découpage avancé pour {verses} {{verses:verset|versets}} en {batches} {{batches:lot|lots}}.',
	trimBatchQueued: '{label} : {verses} {{verses:verset|versets}}, {words} {{words:mot|mots}}.',
	trimAligned:
		'Alignement appliqué à {applied}/{total} {{total:verset complet|versets complets}}, soit {segments} {{segments:segment aligné|segments alignés}}.',
	trimBatchRejected: 'Aucun verset de ce lot n’a passé la validation.',
	trimRemappingFailed:
		'Échec du réalignement des mots. {count} {{count:segment conservé et marqué|segments conservés et marqués}} « Erreur IA ».',
	trimSummary:
		'Lots réussis : {successful}/{total}. Segments définis par l’IA : {segments}. Segments marqués « Erreur IA » à vérifier : {errors}. Versets concernés par une erreur : {failed}.',
	noEligibleVersesTitle: 'Aucun verset admissible',
	trimAlreadyComplete: 'Le découpage avancé de l’édition sélectionnée semble déjà terminé.',
	latestRunRecap: 'Résumé de la dernière exécution',
	fullySuccessfulBatches: 'Lots entièrement réussis',
	aiSetSegments: 'Segments définis par l’IA',
	aiErrorSegments: 'Segments avec erreur IA à vérifier',
	rejectedVerses: 'Versets rejetés à la validation',
	cleanVersesHint: '{count} {{count:verset découpé|versets découpés}} avec succès par l’IA.',
	problemVersesHint:
		'Échec de la validation ou du réalignement pour {count} {{count:verset|versets}}. Consultez le journal d’activité pour en connaître la cause.',
	running: 'En cours...',
	runAdvancedAiTrimming: 'Lancer le découpage avancé par IA',
	promptEstimate: 'Estimation basée uniquement sur la taille de la requête et de la réponse.',
	unknownModelCost: 'Le coût est indisponible pour certains modèles personnalisés.',
	reasoningCost: 'L’effort de raisonnement peut augmenter le coût réel.'
} as const;
