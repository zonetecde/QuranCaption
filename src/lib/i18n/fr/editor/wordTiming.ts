export default {
	computeMissingTimings: 'Calculer les timings mot à mot manquants',
	localTimingFetch: 'Récupérer les timings',
	localTimingTitle: 'Timings mot à mot locaux',
	localTimingDetails:
		'Calcule les timings sur cet appareil. Le modèle fonctionne hors ligne une fois installé.',
	autoTimeSubtitles: 'Recaler automatiquement les sous-titres',
	localTimingReading:
		'Sur cet appareil, seule la lecture Hafs est prise en charge pour détecter les versets.',
	localWordReadings: 'Le minutage local utilise les repères de mots Hafs pour toutes les lectures.',
	localTimingUpdate: 'Le moteur installé doit être mis à jour pour aligner les mots.',
	localTimingData: 'Téléchargement de données restant : {size}',
	restoreWordTimings: 'Rétablir les anciens timings mot à mot',
	localTimingReplace: 'Remplacer les timings corrigés manuellement ?',
	wordTimingWorkspace: {
		setManually: 'Caler les mots manuellement',
		timeline: 'Timings mot à mot',
		mark: 'Marquer la fin du mot',
		save: 'Enregistrer les timings',
		undo: 'Annuler le repère',
		restart: 'Recommencer',
		playWord: 'Écouter le mot',
		wordProgress: 'Mot {index} sur {total}',
		marks: '{count} / {total} repères',
		seek: 'Toucher la forme d’onde pour se déplacer',
		adjust: 'Glisser les bornes pour les ajuster',
		startHint: '{key} fixe le début du premier mot',
		instruction:
			'Appuie sur {key} à la fin de chaque mot. Pour le dernier mot, marque sa fin ou laisse la lecture se terminer.',
		tapInstruction:
			'Touche Marquer la fin du mot après chaque mot. Pour le dernier mot, marque sa fin ou laisse la lecture se terminer.',
		review: 'Écoute et ajuste les bornes des mots avant d’enregistrer.',
		discard: 'Abandonner les timings mot à mot non enregistrés ?',
		manual: 'Manuel'
	},
	wbwTimestampsMissing:
		'Minutage mot à mot manquant pour {count} {{count:sous-titre|sous-titres}}.',
	computeTimestamps: 'Calculer les horodatages',
	wbwTimestampsComputed:
		'Minutage mot à mot calculé pour {enriched} sur {total} {{total:sous-titre|sous-titres}}.',
	noWbwTimestampsComputed: 'Aucun horodatage WBW n’a pu être calculé. Veuillez réessayer.',
	failedToComputeWbwTimestamps: 'Échec du calcul des horodatages WBW.',
	editingSubtitle: 'Édition du sous-titre',
	editingActive: 'Actif',
	editingHelpText:
		'Sélectionnez les mots pour ajuster la plage ou appliquez un préréglage ci-dessous.',
	wordByWordEdit: 'Édition mot par mot',
	wbwManualDescription:
		'Horodatez et ajustez manuellement un mot coranique à la fois sur la timeline.',
	exit: 'Quitter',
	editWbw: 'Modifier WBW',
	wbwShortcutNote:
		'Remarque : vous pouvez maintenir {shortcut} pour entrer directement dans ce mode.',
	wbwTutorialTitle: 'Tutoriel : comment ajouter des horodatages WBW',
	wbwTutorialIframeTitle: 'Tutoriel des horodatages WBW',
	wbwTutorialBoundaries: 'déplacer les limites du mot actuel',
	wbwPlaybackSpeed: 'Vitesse de lecture WBW',
	displayOptions: 'Options d’affichage',
	showWordTranslation: 'Afficher la traduction mot par mot',
	showWordTransliteration: 'Afficher la translittération mot par mot',
	computingWordTimings: 'Calcul du minutage mot à mot…',
	wordTimingsReady: 'Minutage mot à mot généré.'
} as const;
