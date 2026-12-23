export default {
	alignmentStage: {
		checking: 'Vérification du compte Hugging Face',
		waitingServer: 'En attente de la réponse du serveur',
		preparing: 'Préparation de l’audio',
		uploading: 'Téléversement de l’audio',
		uploaded: 'Téléversement terminé',
		queued_gpu: 'En attente du GPU',
		queued_cpu: 'En attente du CPU',
		segmenting: 'Détection des limites de récitation',
		transcribing: 'Transcription de la récitation',
		matching: 'Correspondance avec les versets',
		timing_words: 'Synchronisation de chaque mot',
		building: 'Construction des résultats',
		splitting: 'Création d’un sous-titre par verset',
		processing: 'Traitement de l’audio'
	}
} as const;
