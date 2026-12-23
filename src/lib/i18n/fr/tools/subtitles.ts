export default {
	shiftAllSubtitles: 'Décaler tous les sous-titres',
	mergeAllSubtitles: 'Fusionner tous les sous-titres',
	mergeVerseScope: 'Portée de la fusion',
	mergeSameVerse: 'Même verset uniquement',
	mergeAcrossVerses: 'Entre versets',
	importSrtTranslation: 'Importer une traduction SRT',
	srtFileFilter: 'Fichiers de sous-titres SRT',
	srtImportSuccess:
		'« {fileName} » importé et associé à {count} {{count:sous-titre|sous-titres}} du projet.',
	srtImportError: 'Impossible d’importer la traduction SRT.',
	srtNoSubtitles: 'Ce projet ne contient aucun sous-titre coranique à traduire.',
	srtNoMatches: 'Aucun sous-titre SRT ne correspond à ce projet.',
	shiftDescription: 'Déplacer tous les sous-titres en avant ou en arrière dans le temps',
	shiftBody:
		'Déplacez tous les sous-titres en avant ou en arrière d’un montant spécifié. Utilisez des valeurs positives pour avancer, négatives pour reculer.',
	backward: 'Arrière (Gauche)',
	forward: 'Avant (Droite)',
	shiftAmount: 'Montant du décalage',
	applyFromTime: 'Appliquer à partir de (secondes)',
	usePlayhead: 'Utiliser la tête de lecture',
	subtitlesBeforeTimeStay:
		'Les sous-titres commençant avant ce temps restent en place. Seuls les sous-titres à partir de ce temps seront décalés.',
	readyToApply: 'Prêt à appliquer les modifications.',
	applyShift: 'Appliquer le décalage',
	enterValidShiftAmount: 'Veuillez saisir un montant de décalage valide.',
	subtitlesShifted: 'Sous-titres décalés de {amount} {unit} vers la {direction}{scope}.',
	selectAyahRange: 'Sélectionner une plage de versets',
	selectAyahRangeDescription: 'Ne conserver qu’une plage sélectionnée de versets du Coran',
	ayahsAvailable: ' versets',
	selectAyahRangeHint: 'Choisissez le premier et le dernier verset à conserver.',
	cropToAyahRange: 'Rogner à la plage de versets',
	cropToAyahRangeConfirm:
		'L’audio et la vidéo seront rognés à {range}. Les sous-titres et les éléments de la timeline hors de cette plage seront supprimés. Continuer ?',
	noQuranSubtitlesToCrop: 'Aucun sous-titre coranique n’est disponible pour le rognage.',
	noAyahRangeSelected: 'Sélectionnez au moins un verset à conserver.',
	ayahRangeCropSuccess: 'Le projet a été rogné à la plage de versets sélectionnée.',
	shiftPreview:
		'Sous-titres à décaler : {count} sur {total}. Vérifiez qu’aucun ne commencera avant 0:00.'
} as const;
