export default {
	speechToText: {
		aiTools: 'Outils IA',
		tashkeelTitle: 'Ajouter les voyelles (tashkīl)',
		tashkeelHint: 'Vocaliser les sous-titres et les citations en arabe',
		tashkeelDescription:
			'L’IA ajoute les signes de vocalisation au texte arabe original et aux citations. Les versets du Coran et les traductions restent inchangés. Vérifiez le résultat.',
		tashkeelEmpty: 'Aucun texte ni aucune citation en arabe en dehors des versets du Coran.',
		tashkeelKey:
			'Ajoutez votre clé API dans les paramètres de l’IA textuelle pour utiliser cette option.',
		tashkeelInvalid:
			'La réponse doit conserver chaque passage dans l’ordre et ajouter uniquement des signes de vocalisation arabes.',
		title: 'Transcription automatique',
		description: 'Transcrivez un clip audio de la timeline avec votre compte Groq ou ElevenLabs.',
		provider: 'Fournisseur',
		model: 'Modèle',
		maxDuration: 'Durée maximale (secondes)',
		transcribeInBatches: 'Envoyer l’audio par lots',
		batchDuration: 'Durée des lots audio (secondes)',
		batchesHint: 'Utile pour les vidéos longues.',
		invalidBatchDuration:
			'Choisissez un nombre entier de secondes entre 30 et 600 pour chaque lot audio.',
		waiting: 'Limite atteinte. Attente avant une nouvelle tentative…',
		audioTooLarge:
			'L’audio dépasse la taille de fichier autorisée par le fournisseur. Activez les lots ou réduisez leur durée.',
		paddingBefore: 'Marge avant (ms)',
		paddingAfter: 'Marge après (ms)',
		paddingHint:
			'Les marges utilisent uniquement les silences disponibles. Les sous-titres consécutifs gardent leur limite commune.',
		invalidPadding:
			'Choisissez un nombre entier de millisecondes positif ou nul pour chaque marge.',
		preferences: 'Préférences des sous-titres',
		rearrangeTitle: 'Réorganiser les sous-titres selon le sens',
		rearrangeDescription:
			'Choisissez vos préférences, puis vérifiez les limites de sous-titres proposées avant de les appliquer.',
		rearrangePreviewDescription:
			'Comparez les sous-titres concernés avant et après la réorganisation proposée.',
		rearrangeApplyAll: 'Appliquer toutes les modifications proposées',
		rearrangeNoChanges: 'Aucune modification de sous-titre proposée.',
		rearrangeAction: 'Réorganiser les sous-titres',
		rearranging: 'Réorganisation des sous-titres selon le sens',
		rearrangeSkipped:
			'Certains clips restent inchangés lorsque leurs mots sont mal calés ou dépourvus de timings, ou lorsqu’ils contiennent des styles personnalisés ou des fusions visuelles.',
		rearrangeNoTimings: 'Aucun sous-titre modifiable avec des temps de mots fiables trouvé.',
		rearrangeSourceChanged:
			'Les sous-titres ou le projet ont changé pendant le traitement. Aucune réorganisation appliquée.',
		rearrangeOverlap: 'Corrigez les temps invalides ou les chevauchements avant la réorganisation.',
		rearrangeProviderError:
			'Échec de la requête d’IA textuelle. Vérifiez la clé API, le point d’accès, le modèle et le quota.',
		rearrangeNotice:
			'Les intervalles vides sont conservés. Les pauses mesurées d’au moins une seconde imposent une coupure. Vérifiez les traductions après la réorganisation.',
		rearrangeKeyRequired:
			'Ajoutez une clé API dans les paramètres d’IA textuelle pour réorganiser les sous-titres.',
		additionalPreferences: 'Préférences supplémentaires',
		additionalPreferencesHint:
			'Par exemple : garder les vers poétiques ensemble ou préférer les phrases courtes.',
		keyHelp: 'Comment obtenir une clé API ?',
		groqKeyStep1:
			'Groq propose une transcription gratuite. Ouvrez Groq Console et connectez-vous ou créez un compte.',
		groqKeyStep2: 'Dans API Keys, choisissez Create API Key et nommez votre clé.',
		groqKeyStep3: 'Créez la clé et copiez la valeur affichée.',
		elevenLabsKeyStep1:
			'ElevenLabs est payant, mais propose une transcription plus précise que Groq. Ouvrez ElevenLabs et connectez-vous ou créez un compte.',
		elevenLabsKeyStep2: 'Allez dans Developers, puis API Keys, et créez une clé.',
		elevenLabsKeyStep3:
			'Nommez la clé, activez l’autorisation Speech to Text, puis créez-la et copiez-la.',
		keyPasteStep: 'Collez la clé dans le champ Clé API. Elle est enregistrée automatiquement.',
		transcriptKeySettings: 'Paramètres des clés de transcription',
		keyRequired:
			'Ajoutez une clé API pour le fournisseur choisi dans Paramètres > Clés de transcription.',
		overwriteConfirm:
			'La timeline contient déjà des sous-titres. Les remplacer tous par une nouvelle transcription ? Ils seront conservés si la transcription échoue. Vous pouvez annuler le remplacement.',
		openKeysPage: 'Ouvrir la page des clés API',
		containsArabicTerms: 'L’audio peut aussi contenir des termes arabes',
		languageHint:
			'Laissez vide pour la détection automatique ou saisissez un code de langue, comme ar, fr ou en.',
		textAiSettings: 'Paramètres d’IA textuelle',
		start: 'Transcrire et ajouter les sous-titres',
		transcribing: 'Transcription de l’audio',
		segmenting: 'Segmentation des sous-titres',
		complete: 'Sous-titres ajoutés au projet.',
		noSpeech: 'Aucune parole détectée dans ce clip audio.',
		invalidTimings: 'Le fournisseur n’a pas renvoyé de temps de mots exploitables.',
		invalidBoundaries: 'L’IA a renvoyé des limites de sous-titres invalides.',
		invalidLimits: 'Choisissez de 1 à 50 mots et une durée de 1 à 30 secondes.',
		invalidKey: 'Saisissez une clé API valide pour le fournisseur de transcription choisi.',
		rateLimit:
			'Le quota ou la limite de requêtes du fournisseur a été atteint. Réessayez plus tard ou vérifiez votre forfait.',
		audioError:
			'Impossible d’extraire l’audio. Vérifiez le fichier source et l’installation de FFmpeg.',
		providerError:
			'Échec de la requête de transcription. Vérifiez votre connexion et votre compte.',
		sourceChanged:
			'Le projet, le clip audio ou les sous-titres ont changé pendant le traitement. Aucune transcription appliquée.',
		overlap:
			'Cette plage audio contient déjà des sous-titres. Choisissez un clip sans chevauchement.',
		noAudio: 'Ajoutez d’abord un clip audio à la timeline.',
		selectAudio: 'Clip audio de la timeline',
		saved: 'Paramètres enregistrés.',
		cancelHint:
			'L’annulation empêche l’ajout des sous-titres et arrête les requêtes suivantes. Une requête déjà envoyée peut se terminer et être facturée.',
		saveError: 'Impossible d’enregistrer les paramètres de transcription.'
	}
} as const;
