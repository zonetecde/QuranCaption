export default {
	textTags: {
		verse: {
			label: 'N° de verset',
			help: 'Numéro du verset en cours. Pendant une pause, reprend le précédent ou le premier si la récitation n’a pas commencé.'
		},
		surah: { label: 'N° de sourate', help: 'Numéro de la sourate, de 1 à 114.' },
		'min-range': {
			label: 'Premier verset',
			help: 'Numéro du premier verset de cette sourate inclus dans la plage d’export actuelle.'
		},
		'max-range': {
			label: 'Dernier verset',
			help: 'Numéro du dernier verset de cette sourate inclus dans la plage d’export actuelle.'
		},
		transliteration: {
			label: 'Nom de sourate',
			help: 'Nom de la sourate en alphabet latin, par exemple Al-Fatihah.'
		},
		translation: {
			label: 'Traduction auto',
			help: 'Nom de sourate traduit selon les traductions du projet. Par défaut, la langue est l’anglais.'
		},
		arabic: {
			label: 'Récitateur en arabe',
			help: 'Nom du récitateur du projet en écriture arabe.'
		},
		reciter: { label: 'Nom du récitateur', help: 'Nom du récitateur du projet en alphabet latin.' },
		speaker: { label: 'Nom de l’intervenant', help: 'Nom de l’intervenant en alphabet latin.' },
		speakerArabic: {
			label: 'Intervenant en arabe',
			help: 'Nom de l’intervenant en écriture arabe.'
		},
		id: {
			label: 'N° du catalogue',
			help: 'Numéro attribué à cette personne dans le catalogue de l’application.'
		},
		number: { label: 'N° de verset', help: 'Numéro du verset associé à ce sous-titre.' },
		br: { label: 'Saut de ligne', help: 'Fait passer la suite du texte affiché à la ligne.' },
		language: {
			label: 'Autres langues',
			help: 'Traduit le nom de la sourate dans cette langue, quelles que soient les traductions du projet.'
		}
	},
	saveStylesTooltip: 'Enregistrer les styles et explorer les presets communautaires',
	presetsLabel: 'Presets',
	chooseTarget: 'Choisir une cible',
	subtitlesSelected:
		'{count} {{count:sous-titre sélectionné|sous-titres sélectionnés}}. Les styles s’appliquent uniquement à la sélection.',
	clearSelection: 'Effacer la sélection',
	visualMerge: 'Fusion visuelle',
	visualMergeDescription: 'Fusionne uniquement le rendu à l’écran.',
	arabic: 'Arabe',
	translation: 'Traduction',
	both: 'Les deux',
	unmergeGroup: 'Dissocier le groupe',
	videoClipsSelected:
		'{count} {{count:clip sélectionné|clips sélectionnés}}. Les styles de superposition et de cadre vidéo s’appliquent uniquement à la sélection.',
	cannotEditGlobalWithSelection:
		'Vous ne pouvez pas modifier les styles globaux lorsque des clips de sous-titres sont sélectionnés. Effacez la sélection pour modifier les styles globaux.',
	customText: 'Texte personnalisé',
	customImage: 'Image personnalisée',
	resetOverrideSelection: 'Réinitialiser le remplacement pour la sélection',
	loadingFonts: 'Chargement des polices...',
	errorLoadingFonts: 'Erreur de chargement des polices : {error}',
	searchFonts: 'Rechercher une police...',
	noFontsFound: 'Aucune police trouvée',
	importFontFromFile: 'Importer depuis un fichier',
	fontFiles: 'Fichiers de police',
	fontImportError: 'Ce fichier de police n’a pas pu être importé.',
	usePreviewCursorTime: 'Utiliser le temps du curseur d’aperçu',
	arabicCalligraphyUnavailable: 'Texte arabe sans calligraphie',
	presetNameLabel: 'Nom',
	presetNamePlaceholder: 'Style coranique épuré',
	authorLabel: 'Auteur',
	authorPlaceholder: 'Votre nom',
	tagsPlaceholder: 'épuré, sous-titre, gras',
	descriptionPlaceholder: 'Décrivez brièvement où ce style fonctionne le mieux.',
	styleOverlaysToInclude: 'Superpositions de style à inclure',
	likePreset: 'Aimer le preset',
	downloadAndApply: 'Télécharger et appliquer',
	minimalQuran: 'Coran minimal'
} as const;
