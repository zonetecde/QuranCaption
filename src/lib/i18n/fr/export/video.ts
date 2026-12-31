export default {
	customDimensions: 'Dimensions personnalisées',
	videoQualityOrientation: 'Qualité et orientation vidéo',
	setResolutionOrientation:
		'Définissez la résolution et l’orientation de la vidéo exportée. La résolution est verrouillée sur les dimensions actuelles du projet.',
	quranCaptionPromotion: 'Promouvoir Quran Caption',
	addQuranCaptionPromotion: 'Ajouter une carte promotionnelle Quran Caption',
	quranCaptionPromotionDescription:
		'Ajoute une carte de 3 secondes avec le logo et le site de Quran Caption avant ou après la vidéo.',
	quranCaptionPromotionPosition: 'Position de la promotion',
	quranCaptionPromotionAtStart: 'Au début',
	quranCaptionPromotionAtEnd: 'À la fin',
	performanceSettings: 'Paramètres de performance',
	setFpsDescription:
		'Définissez les images par seconde de la vidéo exportée. Des valeurs élevées offrent une lecture plus fluide mais des fichiers plus volumineux.',
	videoFileName: 'Nom du fichier et emplacement d’export',
	enterFileName:
		'Saisissez un nom pour votre fichier vidéo. Ce nom sera utilisé comme nom de fichier pour la vidéo exportée.',
	extensionAddedAutomatically: 'L’extension (.mp4/.webm/.mov) sera ajoutée automatiquement.',
	exportFileName: 'Nom du fichier',
	enterExportFileName:
		'Saisissez un nom de fichier pour cet export. Laissez vide pour utiliser le nom par défaut.',
	fileExtensionAddedAutomatically: 'L’extension du fichier sera ajoutée automatiquement.',
	chooseExportLocation: 'Choisissez où vos vidéos exportées seront enregistrées.',
	exportButton: 'Exporter la vidéo',
	startExportDescription:
		'Lancer le processus d’export vidéo avec la plage temporelle sélectionnée',
	exportLowConfidenceReviewWarning: '{count} {{count:sous-titre|sous-titres}} à faible confiance',
	exportMissingWordsReviewWarning:
		'{count} {{count:sous-titre|sous-titres}} avec des mots manquants',
	exportTranslationReviewWarning: '{count} {{count:traduction|traductions}} à vérifier',
	exportReviewAcknowledgement: 'Exporter quand même sans vérifier',
	advancedSettings: 'Paramètres avancés',
	controlExportPerformance:
		'Configurez le filtrage de la récitation, l’arrière-plan, le codec et les performances.',
	shareTranslationSplits: 'Partager mes découpages de traduction',
	shareTranslationSplitsHelp:
		'Après l’export réussi d’une vidéo de récitation, Quran Caption reçoit les extraits arabes, les textes des éditions publiques, vos sélections de mots et leurs minutages avec un identifiant d’installation. Aucun média ni texte libre n’est envoyé.',
	exportOnlyRecitation: 'Exporter uniquement la récitation',
	exportOnlyRecitationDescription:
		'Exporte la récitation en conservant la basmala, l’istiʿādha et « Amîn », tout en ignorant les takbirs, le taslim, les autres passages non coraniques et les longs silences.',
	recitationContent: 'Contenu de la récitation',
	recitationCutMargin: 'Marge de coupe (ms)',
	recitationCutMarginDescription:
		'Conserve cette durée audio avant et après chaque coupure de récitation.',
	recitationMinimumSilence: 'Silence minimum pour une coupe (ms)',
	recitationMinimumSilenceDescription: 'Les pauses naturelles plus courtes sont conservées.',
	noRecitationInExportRange:
		'Aucune récitation du Coran n’a été trouvée dans la plage d’export sélectionnée.',
	noContentAfterSkips: 'Les zones ignorées couvrent tout l’export. Conservez au moins une section.',
	background: 'Arrière-plan',
	addRandomBackground: 'Ajouter un arrière-plan aléatoire à la vidéo',
	addRandomBackgroundDescription:
		'Remplace toutes les pistes vidéo pour cet export uniquement par une image fixe ou une vidéo en boucle choisie au hasard dans le dossier.',
	selectRandomBackgroundFolder: 'Sélectionner le dossier de la pool d’arrière-plans',
	randomBackgroundFolderDescription:
		'Les images et vidéos placées directement dans ce dossier peuvent être choisies aléatoirement pour chaque export.',
	oneVideoPerVerse: 'Exporter une vidéo par verset',
	oneVideoPerSubtitle: 'Exporter une vidéo par sous-titre',
	exportWithoutBackground: 'Exporter sans arrière-plan',
	rendersOnlyOverlay: 'Rend uniquement la superposition avec transparence (alpha).',
	transparentExportFormat: 'Format d’export transparent',
	movQtrleRecommended: 'MOV (ProRes 4444 alpha) — Recommandé',
	webmVp9: 'WEBM (VP9 alpha)',
	movQtrleCompatibility:
		'MOV (ProRes 4444 alpha) améliore la compatibilité avec les outils de montage.'
} as const;
