export default {
	connected: 'Connecté',
	connecting: 'Connexion en cours',
	connectionError: 'Erreur de connexion',
	notConnected: 'Non connecté',
	signedInAs: 'Connecté en tant que {name}',
	finishLoginBrowser:
		'Terminez la connexion Quran.com dans votre navigateur pour terminer la connexion.',
	notConnectedMessage: 'Vous utilisez actuellement Quran Caption sans compte Quran.com.',
	disconnect: 'Déconnecter',
	waitingForLogin: 'En attente de connexion...',
	huggingFaceAccount: 'Compte Hugging Face',
	huggingFaceQuotaDescription:
		'Fournissez un token de votre compte Hugging Face gratuit pour augmenter votre quota GPU quotidien.',
	huggingFaceTokenPlaceholder: 'hf_...',
	huggingFaceConfigured: 'Token configuré',
	huggingFaceNotConfigured: 'Token non configuré',
	huggingFaceConnectedBadge: 'HF connecté',
	huggingFaceConfigureBadge: 'Ajouter un token HF',
	huggingFaceInvalidToken: 'Ce token est invalide ou a été révoqué.',
	huggingFaceInvalidTokenFallback:
		'Votre token Hugging Face est invalide ou r?voqu?. R?g?n?rez-le et mettez-le ? jour dans les param?tres. La segmentation continuera sans ce token.',
	huggingFaceConnect: 'Ajouter un token',
	huggingFaceDisconnect: 'Déconnecter',
	huggingFaceCreateToken: 'Créer un token gratuit',
	huggingFaceTokenGuide: 'Comment créer un token',
	huggingFaceValidationFailed: 'Impossible de vérifier le compte Hugging Face.',
	stockMedia: 'Banque de médias',
	quranFoundationIntegration: 'Intégration Quran Foundation',
	quranFoundationIntegrationDescription:
		'Connectez votre compte Quran Foundation pour ajouter des versets aux favoris Quran.com depuis la timeline, enregistrer des réflexions en notes privées et les publier sur QuranReflect.',
	hideReflectionPromptAfterExport: 'Ne plus afficher le prompt de réflexion après l’export',
	hideReflectionPromptAfterExportDescription:
		'Masquer le prompt de réflexion qui apparaît après un export vidéo réussi.',
	connectWithQuranCom: 'Se connecter avec Quran.com',
	accountLabel: 'Compte',
	subjectLabel: 'Sujet : {id}',
	accessTokenExpires: "Jeton d'accès expire : {date}",
	usingQuranCaption: 'Utilise Quran Caption',
	atHomeMenu: "Au menu d'accueil",
	idle: 'Inactif',
	creatingQuranVideo: "Création d'une vidéo coranique",
	workingOnProject: 'Travail sur {name} ({reciter})',
	captioningStatus: 'Sous-titrage',
	unableToStartSignIn: 'Impossible de démarrer la connexion Quran.com.',
	authDataIncomplete: "Les données d'authentification sont incomplètes.",
	missingVerifier: 'Vérificateur manquant pour la liaison OAuth.',
	unableToCompleteSignIn: 'Impossible de terminer la connexion Quran.com.',
	sessionExpired: "Votre session Quran.com a expiré et n'a pas pu être renouvelée.",
	bridgeResponseEmpty: 'La réponse du pont était vide.',
	connectAccountFirst: "Connectez d'abord votre compte Quran.com.",
	accessTokenUnavailable: "Le jeton d'accès Quran.com est indisponible. Veuillez vous reconnecter.",
	clientIdMissing:
		"L'identifiant client Quran Foundation est manquant dans la session actuelle. Veuillez vous reconnecter.",
	collectionNameEmpty: 'Le nom de la collection ne peut pas être vide.',
	apiResponseEmpty: "La réponse de l'API Quran Foundation était vide.",
	stockMediaDescription:
		'Configurez vos clés API Pexels et Pixabay pour rechercher et importer des médias libres de droits.',
	pexelsApiKey: 'Clé API Pexels',
	pixabayApiKey: 'Clé API Pixabay',
	pexelsApiKeyHint:
		'Obtenez votre clé API gratuite sur pexels.com/api. Stockée en clair dans settings.json.',
	pixabayApiKeyHint:
		'Obtenez votre clé API gratuite sur pixabay.com/api/docs. Stockée en clair dans settings.json.',
	transcriptKey: 'Clés de transcription',
	transcriptKeyDescription:
		'Une seule clé API Groq ou ElevenLabs suffit pour transformer automatiquement l’audio en sous-titres. Choisissez un fournisseur et suivez les étapes ci-dessous. Les modifications sont enregistrées automatiquement.',
	groqApiKey: 'Clé API Groq',
	elevenLabsApiKey: 'Clé API ElevenLabs',
	manualWorkflowHint:
		'Vous n’avez pas besoin de clé API si vous souhaitez ajouter les sous-titres à votre vidéo à la main. La transcription automatique est toutefois plus rapide.',
	optionalTextAiTitle: 'Ensuite : une IA textuelle (facultatif)',
	optionalTextAiDescription:
		'Une clé d’IA textuelle permet de corriger la transcription, réarranger les sous-titres, détecter les références et traduire automatiquement. Elle est distincte de la transcription audio et reste facultative.',
	configureTextAi: 'Configurer l’IA textuelle',
	connectedToQuranCom: 'Connecté à Quran.com.'
} as const;
