export default {
	translationAdded:
		'La traduction {author} est déjà ajoutée. Voulez-vous la réinitialiser ? Vos traductions actuelles pour cet auteur seront effacées.',
	translationResetConfirm:
		'Êtes-vous sûr de vouloir réinitialiser la traduction de {author} ? Cela supprimera vos modifications manuelles et rechargera depuis la source d’origine.',
	translationRemoveConfirm:
		'Êtes-vous sûr de vouloir supprimer la traduction de {author} ? Toutes les modifications manuelles et les traductions IA pour cet auteur seront perdues.',
	translationNoStyles:
		'Votre traduction de projet « {name} » n’a pas encore de styles. Voulez-vous copier les styles d’une autre traduction ?',
	configureAiKeyFirst: 'Configurez d’abord votre clé API IA dans Paramètres > Clé IA.',
	configureTextAiFirst: 'Configurez d’abord votre endpoint IA de texte dans Paramètres > Clé IA.',
	noEligibleVerseBatch: 'Aucun lot de versets éligible trouvé pour la plage sélectionnée.',
	liveResponseCopied: 'Réponse en direct copiée.',
	checkedSegmentsNoErrors: '{count} segment(s) de traduction vérifié(s). Aucune erreur trouvée.',
	enterTranslationHere: 'Saisissez votre traduction ici... (utilisez \\n pour un saut de ligne)',
	streamingResponsePlaceholder: 'La réponse en streaming apparaîtra ici...',
	translationText: 'Texte de la traduction',
	searchTranslations: 'Rechercher des traductions...',
	resetTranslation: 'Réinitialiser la traduction',
	resetInlineStylesConfirm:
		'Êtes-vous sûr de vouloir réinitialiser tous les styles en ligne ? Cela supprimera toute la mise en forme personnalisée.',
	aiTrimmedSegments: '{count} segments de traduction rognés par l’IA.',
	translation: 'Traduction',
	resetAllStylesConfirm:
		'Êtes-vous sûr de vouloir réinitialiser tous les styles à leurs valeurs par défaut ?',
	txtImportSuccess: 'Traduction TXT importée avec succès ({count} versets de la sourate {surah}).',
	failedToAddTranslations: 'Échec de l’ajout des traductions au projet',
	failedToImportTxt: 'Échec de l’importation de la traduction depuis le fichier txt.',
	addTranslation: 'Ajouter une traduction',
	addTranslationHeading: 'Ajouter une traduction',
	searchLanguagesOrAuthors: 'Rechercher des langues ou des auteurs...',
	surahAndVerse: 'Sourate {surah}, Verset {verse}',
	pleaseSelectTranslations: 'Veuillez sélectionner une ou plusieurs traductions pour continuer',
	add: 'Ajouter',
	availableTranslations: 'Traductions disponibles',
	statusLabel: 'Statut :',
	searchVerse: 'Rechercher un verset...'
} as const;
