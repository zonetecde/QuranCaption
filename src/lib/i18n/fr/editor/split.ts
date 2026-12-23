export default {
	aiSemanticSplit: 'Découpe IA',
	aiSemanticSplitAssistant: 'Assistant IA de découpage selon le sens',
	aiSemanticSplitDescription:
		'Laissez votre fournisseur IA choisir des limites naturelles en arabe dans la limite de mots.',
	aiSemanticSplitExplanation:
		'Seuls les sous-titres dépassant la limite choisie sont envoyés. L’IA renvoie des limites indexées sans réécrire le texte coranique.',
	resultingChunks: 'Chunks obtenus',
	aiSemanticSplitRunDescription:
		'L’IA reçoit chaque mot arabe indexé et renvoie les meilleures fins de chunks valides selon le sens.',
	runAiSemanticSplit: 'Lancer la découpe IA',
	runningAiSemanticSplit: 'Découpe IA en cours...',
	aiSemanticSplitInProgress: 'Découpe IA en cours',
	latestAiSemanticSplitRun: 'Dernière découpe IA',
	aiSemanticSplitStarting:
		'Démarrage de la découpe IA de {segments} {{segments:segment|segments}} en {batches} {{batches:lot|lots}}.',
	aiSemanticSplitBatchQueued:
		'{label} : {segments} {{segments:segment|segments}}, {words} {{words:mot|mots}}.',
	aiSemanticSplitAppliedSegments:
		'Découpes selon le sens appliquées à {applied}/{total} {{total:segment|segments}}.',
	aiSemanticSplitRunSummary:
		'{successful}/{total} {{total:segment traité|segments traités}}, {splits} {{splits:découpe appliquée|découpes appliquées}}, {failed} {{failed:segment|segments}} en erreur.',
	aiSemanticSplitCompletedWithIssues:
		'Découpe IA terminée avec des problèmes. Consultez le journal d’activité.',
	aiSemanticSplitApplied:
		'{count} {{count:découpe sémantique appliquée|découpes sémantiques appliquées}}.',
	aiSemanticSplitMissingWbw:
		'Faute de minutage mot à mot, {count} {{count:sous-titre ne sera pas découpé|sous-titres ne seront pas découpés}}.',
	splitWbwRequired:
		'Cela ne fonctionnera qu’avec les sous-titres ayant des horodatages mot par mot.',
	waqfDescription:
		'Les segments sans marque de waqf restent tels quels, même s’ils dépassent les limites de mots/durée.'
} as const;
