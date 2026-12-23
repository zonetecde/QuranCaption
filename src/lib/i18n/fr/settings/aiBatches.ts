export default {
	aiBatches: {
		total: 'Requêtes pour cette opération',
		title: 'Requêtes IA',
		description:
			'Définissez la quantité de texte par requête pour tous les projets, avec ou sans clé API. La sauvegarde est automatique.',
		analysisTitle: 'Correction, références et réorganisation',
		analysisDescription:
			'Taille commune pour la correction, la détection des références et la réorganisation. Les étapes basées sur les mots utilisent une limite équivalente.',
		translationTitle: 'Traduction',
		translationDescription:
			'La traduction génère davantage de texte et dispose de sa propre limite.',
		fewer: 'Moins de requêtes',
		more: 'Plus de requêtes',
		subtitlesUnit: 'sous-titres par requête environ',
		wordsUnit: 'mots par requête',
		note: 'Des lots plus grands réduisent le nombre de requêtes. Réduisez la taille si les réponses sont incomplètes ou imprécises. Le réglage maximal vise une seule requête, sous réserve des limites de longueur et des passages protégés.',
		preview: 'Estimation des requêtes',
		estimate:
			'Le total dépend de la longueur, des pauses et des passages protégés. Ajustez la taille dans Paramètres → Requêtes IA.'
	}
} as const;
