export default {
	aiResponseErrors: {
		array: '{field} doit être un tableau.',
		integers: '{field} doit contenir uniquement des entiers.',
		bounds: 'L’indice {index} de {field} est hors limites.',
		invalidRange: 'Entrée invalide dans ranges.',
		invalidUnits: 'Plage d’unités invalide de {start} à {end}.',
		missingWord: 'Indice du mot arabe manquant ({index}).',
		missingArray: 'Le tableau {field} manque dans la réponse de l’IA.',
		invalidSegment: 'Segment invalide dans la réponse de l’IA.',
		invalidIndex: 'Indice de segment invalide dans le champ {field}.',
		duplicateSegment: 'Le segment {index} apparaît deux fois dans la réponse de l’IA.',
		unexpectedSegment: 'Segment inattendu dans la réponse de l’IA ({index}).',
		segmentError: 'Segment {index} : {message}',
		missingSegment: 'Le segment {index} manque dans la réponse de l’IA.',
		missingTranslation: 'Traduction introuvable pour le segment {index}.',
		invalidVerse: 'Verset invalide dans la réponse de l’IA.',
		invalidVerseKey: 'Champ verseKey invalide dans la réponse de l’IA.',
		duplicateVerse: 'Verset {verse} en double dans la réponse de l’IA.',
		noSegments: 'Le tableau segments manque pour le verset {verse}.',
		unexpectedVerse: 'Verset inattendu dans la réponse de l’IA ({verse}).',
		missingVerse: 'Le verset {verse} manque dans la réponse de l’IA.',
		invalidSegments: 'Segments invalides pour le verset {verse}.',
		segmentCount: 'Nombre de segments du verset {verse} : {expected} attendus, {actual} reçus.',
		unexpectedIndex: 'Verset {verse} : indice de segment inattendu ({index}).',
		duplicateIndex: 'Verset {verse} : indice de segment en double ({index}).',
		emptyText: 'Verset {verse}, segment {index} : texte vide.',
		missingSegments: 'Des segments du verset {verse} manquent dans la réponse de l’IA.',
		review: 'Segment marqué « {label} » pour révision.',
		extraWords:
			'Verset {verse}, segment {index} : mots absents de la traduction originale ({words}).{notice}',
		disconnected:
			'Verset {verse}, segment {index} : aucun passage continu correspondant dans la traduction originale.{notice}',
		overlap:
			'Verset {verse} : les segments arabes {left} et {right} se chevauchent, contrairement à leurs traductions.',
		incomplete:
			'Verset {verse}, segment {index} : il manque des mots de la traduction originale après assemblage des segments.{notice}',
		notObject: 'La réponse de l’IA n’est pas un objet JSON.',
		missingItems: 'Le tableau items est absent de la réponse de l’IA.',
		invalidItem: 'La réponse de l’IA contient un élément invalide.',
		unexpectedId:
			'La réponse de l’IA contient l’identifiant de sous-titre inattendu ou dupliqué {id}.',
		invalidFreeTexts: 'Sous-titre {id} : zones de texte libre invalides.',
		invalidCitation: 'Sous-titre {id} : contenu de citation invalide.',
		citationMismatch:
			'Sous-titre {id} : les ancrages de citation ne correspondent pas à la source.',
		invalidQuranRange: 'Sous-titre {id} : plage coranique invalide.',
		quranRangeMismatch:
			'Sous-titre {id} : les plages coraniques ne correspondent pas aux passages partiels modifiables.',
		missingSubtitle: 'Sous-titre {id} : absent de la réponse de l’IA.'
	}
} as const;
