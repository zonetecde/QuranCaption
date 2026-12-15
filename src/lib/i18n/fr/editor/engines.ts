export default {
	prepareMethod: 'Préparer cette méthode',
	prepareMethodCloudDesc: 'Aucune installation locale requise.',
	prepareMethodLocalV2Desc:
		'Installez les paquets locaux requis et configurez votre token Hugging Face.',
	prepareMethodLegacyDesc: 'Installez les dépendances locales héritées.',
	cloudMethodDescription:
		'Cette méthode s’exécute à distance et ne nécessite pas de paquets Python locaux.',
	huggingFaceTokenLabel: 'Token de téléchargement des modèles locaux',
	hfTokenRequiredHint: 'Requis pour les modèles privés locaux Quranic Universal Aligner.',
	updateToken: 'Mettre à jour le token',
	setToken: 'Définir le token',
	clearToken: 'Effacer le token',
	requiredLocalPackages: 'Paquets locaux requis',
	checkingLocalEngines: 'Vérification des moteurs locaux en arrière-plan...',
	chooseMethodLabel: 'Choisir une méthode',
	chooseMethodDesc:
		'Choisissez la méthode la plus simple pour votre situation. Vous pourrez modifier les options avancées plus tard.',
	quranicUniversalAlignerLabel: 'Quranic Universal Aligner',
	bestOverallQuality: 'Meilleure qualité globale et installation la plus simple',
	usesOfficialRemote:
		'Utilise l’aligneur universel coranique officiel à distance. Recommandé pour la plupart des utilisateurs.',
	privateLocalQuranicAlignerLabel: 'Quranic Universal Aligner local privé',
	bestLocalAccuracy: 'Meilleure précision locale',
	privateLocalQuranicAlignerDetail:
		'S’exécute sur votre machine avec la pile privée locale Quranic Universal Aligner. Nécessite une installation Python et un token Hugging Face.',
	quranwordtimingLabel: 'Alignement mot à mot Quran Karim',
	quranwordtimingDesc: 'Aligneur d’Ayahs - Aucune connexion internet requise',
	quranwordtimingDetail: 'Reconnaissance vocale coranique hors ligne et alignement mot par mot.',
	quranwordtimingDownloadSizeHint:
		'Téléchargement unique : ~150 Mo (~75 Mo de paquets + ~74 Mo de modèles). Fonctionne ensuite entièrement hors ligne.',
	offlineLabel: 'Hors ligne',
	advancedLabel: 'Avancé',
	importHuggingFaceJson: 'Importer un JSON Hugging Face',
	importMultiAlignerJson: 'Importer un JSON Multi-Aligner',
	importMultiAlignerJsonDesc:
		'Collez ou déposez un export JSON généré en dehors de l’application, puis appliquez-le directement à votre timeline.',
	quranMultiAlignerExport: 'Export Quran Multi-Aligner',
	openHuggingFaceSpace: 'Ouvrir l’espace Hugging Face',
	dragAndDropJsonFile: 'Glissez-déposez votre fichier `.json` dans la fenêtre de l’application',
	browseJsonFile: 'Parcourir un fichier JSON',
	loadedFileLabel: 'Fichier chargé',
	rawJsonContentLabel: 'Contenu JSON brut',
	pasteJsonContentPlaceholder: 'Collez le contenu de l’export JSON ici',
	tokenRequiredHint:
		'Cette méthode nécessite un token Hugging Face valide avant de pouvoir s’exécuter.',
	legacyV1ReviewHint:
		'Legacy V1 est un ancien pipeline de secours avec une qualité d’alignement inférieure.',
	noAudioDetectedWarning: 'Aucun clip audio détecté dans la timeline actuelle.'
} as const;
