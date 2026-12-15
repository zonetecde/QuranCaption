export default {
	referenceDetection: {
		title: 'Détecter les citations et les versets coraniques',
		description:
			'Vérifiez les suggestions de l’IA avant d’ajouter des citations et des passages coraniques.',
		quran: 'Citations coraniques',
		citations: 'Autres citations',
		start: 'Rechercher les citations',
		analyzing: 'Analyse des citations et du contexte',
		apply: 'Appliquer les annotations sélectionnées',
		applyAll: 'Appliquer toutes les annotations détectées',
		before: 'Avant',
		after: 'Après',
		confirmed: 'Confirmé',
		uncertain: 'À vérifier',
		rejected: 'Rejeté',
		noResults: 'Aucune citation trouvée.',
		preview: 'Aperçu du sous-titre',
		proposals: 'Suggestions',
		selectProposal: 'Sélectionner la suggestion',
		complete: 'Annotations appliquées. Vous pouvez annuler cette modification.',
		notice:
			'L’IA évalue le contexte, peut rejeter les correspondances coraniques locales et en trouver d’autres. Les expressions religieuses courantes ne sont pas automatiquement considérées comme des citations coraniques. Détecter des propos rapportés n’authentifie pas leur attribution.',
		preserved:
			'Les temps, les intervalles vides et les annotations sont conservés. Vérifiez la traduction des textes découpés par une nouvelle annotation.',
		skipped: 'Les portions avec un style personnalisé ou un alignement mot à mot sont protégées.',
		keyRequired:
			'Ajoutez une clé API dans les paramètres d’IA textuelle pour détecter les citations.',
		chooseCategory: 'Sélectionnez au moins une catégorie de citations.',
		noText: 'Aucun texte de sous-titre modifiable trouvé.',
		corpusError:
			'Impossible de charger le corpus coranique. Réessayez ou désactivez la détection du Coran.',
		requestError:
			'Échec de la requête d’IA textuelle. Vérifiez la clé, le point d’accès, le modèle et le quota du compte.',
		invalidResponse:
			'L’IA a renvoyé des plages de citation invalides ou omis de statuer sur une proposition. Aucune modification appliquée.',
		sourceChanged:
			'Le projet ou les sous-titres ont changé. Relancez la détection avant d’appliquer les annotations.',
		unverifiedQuran:
			'Cette référence coranique ne correspond pas aux mots transcrits. Elle ne peut pas être appliquée automatiquement.',
		overlappingProposal:
			'Cette plage chevauche une autre suggestion confirmée. Vérifiez-la manuellement.',
		invalidSelection:
			'Seules les suggestions confirmées sans chevauchement peuvent être appliquées.'
	}
} as const;
