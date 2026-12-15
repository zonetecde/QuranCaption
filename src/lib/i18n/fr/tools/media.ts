export default {
	mediaSpeed: 'Changer la vitesse du média',
	mediaSpeedDescription:
		'Ralentir ou accélérer un média audio ou vidéo, ou un clip de la timeline.',
	mediaSpeedScale: '−3 : 3× plus lent · 0 : normal · +3 : 3× plus rapide',
	mediaSpeedHint:
		'Un nouveau fichier est ajouté aux médias. Le clip sélectionné dans la timeline l’utilise et sa durée est ajustée.',
	mediaSpeedAdaptSubtitles: 'Adapter les sous-titres à la nouvelle durée de l’audio',
	mediaSpeedSuccess: 'Le média à la nouvelle vitesse a été ajouté au projet.',
	mediaSpeedFailed: 'Impossible de changer la vitesse du média : {error}',
	assetTrimmer: 'Rogner un élément',
	trimmerDescription: 'Rogner des éléments audio ou vidéo sans affecter l’original',
	selectAsset: 'SÉLECTIONNER UN ÉLÉMENT',
	chooseAudioOrVideo: 'Choisissez un fichier audio ou vidéo...',
	startTime: 'DÉBUT',
	endTime: 'FIN',
	totalDurationToTrim: 'Durée totale à rogner :',
	trimAsset: 'Rogner l’élément',
	pleaseSelectAsset: 'Veuillez sélectionner un élément',
	startTimeMustBeLess: 'L’heure de début doit être inférieure à l’heure de fin',
	endTimeExceedsDuration: 'L’heure de fin dépasse la durée de l’élément',
	assetTrimmedSuccess: 'Élément rogné avec succès ! La version rognée a été ajoutée au projet.',
	failedToTrim: 'Échec du rognage de l’élément : {error}'
} as const;
