export default {
	subtitleCorrection: {
		convertArabicPhonetics: 'Transcrire l’arabe phonétique en alphabet arabe',
		convertArabicPhoneticsDescription:
			'Convertir uniquement les phrases et propositions arabes. Conserver la graphie initiale des mots isolés, noms et expressions dans une autre langue.',
		warningsTitle: 'Passages à vérifier',
		warningsDescription:
			'Chaque passage contient une suggestion de l’IA selon le contexte, même en cas de doute. Écoutez-le, corrigez-le si nécessaire et confirmez. Les sous-titres restent en jaune et à vérifier après application ou fermeture.',
		confirmCorrection: 'Confirmer la correction',
		warningText: 'Suggestion à vérifier selon le contexte',
		title: 'Corriger les erreurs de transcription',
		description: 'Repérez les erreurs évidentes, puis écoutez et choisissez les corrections.',
		start: 'Rechercher les erreurs probables',
		analyzing: 'Vérification de la transcription et du contexte',
		introTitle: 'Un second regard sur votre transcription',
		introDescription:
			'L’IA lit les sous-titres dans leur contexte, propose les corrections évidentes et fournit toujours une reconstruction des passages incohérents, signalée comme à vérifier.',
		conservative: 'Uniquement les erreurs évidentes',
		conservativeDescription:
			'En cas de doute, les formulations inhabituelles, dialectes, noms et choix de style sont conservés.',
		reviewTitle: 'Vérifier les corrections',
		reviewDescription: 'Comparez chaque suggestion et écoutez l’original avant de l’approuver.',
		listen: 'Écouter l’audio du sous-titre',
		pause: 'Mettre l’audio en pause',
		listenHint: 'La lecture s’arrête à la fin du sous-titre.',
		noAudio: 'Aucun audio de la timeline n’est disponible pour ce sous-titre.',
		original: 'Transcription originale',
		corrected: 'Correction proposée',
		select: 'Sélectionner la correction',
		selected: 'Corrections sélectionnées',
		apply: 'Appliquer les corrections sélectionnées',
		applyAll: 'Appliquer toutes les corrections',
		noResults: 'Aucune erreur de transcription évidente trouvée',
		noResultsDescription: 'Aucune modification proposée. Vos sous-titres sont inchangés.',
		complete: 'Corrections appliquées. Vous pouvez annuler cette modification.',
		notice:
			'L’IA se base uniquement sur le texte. Écoutez l’audio pour confirmer les mots réellement prononcés.',
		preserved:
			'Les temps des sous-titres et les traductions sont conservés. Les temps des mots sont conservés pour les corrections mot à mot ; sinon, leur alignement est réinitialisé.',
		skipped:
			'Les sous-titres composés de plusieurs portions ou contenant une citation, un passage coranique, un style personnalisé, un alignement mot à mot ou une fusion visuelle sont protégés.',
		keyRequired:
			'Ajoutez une clé API dans les paramètres d’IA textuelle pour rechercher les erreurs de transcription.',
		noText: 'Aucun texte de sous-titre modifiable trouvé.',
		requestError:
			'Échec de la requête d’IA textuelle. Vérifiez la clé, le point d’accès, le modèle et le quota du compte.',
		invalidResponse: 'L’IA a renvoyé des corrections invalides. Aucune modification appliquée.',
		sourceChanged:
			'Le projet ou les sous-titres ont changé. Relancez l’analyse avant d’appliquer les corrections.',
		invalidSelection: 'Sélectionnez des corrections valides dans l’analyse actuelle.'
	}
} as const;
