export default {
	translateVideoWithAi: 'Traduire la vidéo avec l’IA',
	aiTranslationTitle: 'Traduction vidéo par IA',
	aiTranslationScope: 'Sous-titres à traduire',
	aiTranslationScopeMissing: 'Traductions manquantes, en échec ou signalées à revoir',
	aiTranslationScopeAi: 'Traductions manquantes, en échec, signalées à revoir et par IA',
	aiTranslationScopeAll: 'Toutes les traductions, y compris manuelles',
	aiTranslationPreferences: 'Préférences supplémentaires',
	aiTranslationSalawatSymbol: 'Écrire les prières sur le Prophète avec ﷺ',
	aiTranslationSalawatSymbolHint:
		'Si désactivé, l’IA écrit les prières en entier dans la langue cible.',
	aiTranslationPreferencesHint:
		'Par exemple : utiliser un français simple ou écrire Yusuf sous la forme Yousouf.',
	aiTranslationAdvanced: 'Options avancées',
	aiTranslationStop: 'Arrêter après les requêtes en cours',
	aiTranslationStopping: 'Arrêt après les requêtes en cours…',
	aiTranslationStopped: 'Traduction arrêtée. Les traductions terminées ont été conservées.',
	aiTranslationStopHint:
		'Les requêtes déjà envoyées peuvent se terminer et être facturées. Aucun nouveau lot ne sera lancé.',
	aiTranslationPreview: 'Aperçu de la traduction',
	aiTranslationWaiting: 'Traduction… Le texte apparaîtra après validation de ce lot.',
	aiTranslationSourceChanged:
		'Le projet ou les sous-titres ont changé pendant la traduction. Relancez-la.',
	aiTranslationOpenSettings: 'Ouvrir les paramètres d’IA textuelle',
	aiTranslationSubtitle: 'Traduire les sous-titres structurés en {language}.',
	aiTranslatedStatus: 'Traduit par IA',
	manuallyTranslatedStatus: 'Traduit manuellement',
	percentageTranslated: 'Pourcentage traduit :',
	aiTranslationEligibleCount: '{count} {{count:sous-titre|sous-titres}} à traduire',
	aiTranslationIslamicTerms: 'Terminologie islamique arabe',
	aiTranslationIslamicTermsDescription:
		'Choisissez comment afficher les termes techniques arabes dans toute la traduction.',
	aiTranslationTermsTranslated: 'Terme traduit uniquement — jurisprudence',
	aiTranslationTermsBoth: 'Terme traduit + terme arabe — jurisprudence (fiqh)',
	aiTranslationTermsTransliterated: 'Terme arabe uniquement — fiqh',
	aiTranslationNoEligible: 'Aucun sous-titre ne correspond actuellement aux options sélectionnées.',
	aiTranslationOverwriteManualQuran: 'Remplacer les traductions coraniques manuelles',
	aiTranslationStart: 'Traduire la vidéo',
	aiTranslationPreparing: 'Préparation des lots structurés…',
	aiTranslationBatchProgress: 'Traduction du lot {current} sur {total}…',
	aiTranslationCompleted: '{count} {{count:sous-titre traduit|sous-titres traduits}}.',
	aiTranslationFailed: 'Impossible de traduire {count} {{count:sous-titre|sous-titres}}.',
	aiTranslationProviderMissing:
		'Configurez d’abord le point d’accès d’IA textuelle, le modèle et la clé API dans les paramètres.',
	aiTranslationNeedsReview:
		'Certains passages doivent être vérifiés. L’éditeur affiche désormais uniquement les traductions à revoir.',
	aiTranslationUnclearOutput:
		'L’IA a renvoyé une note d’incertitude au lieu d’une traduction utilisable. Vérifiez le texte source, puis retraduisez ce passage.'
} as const;
