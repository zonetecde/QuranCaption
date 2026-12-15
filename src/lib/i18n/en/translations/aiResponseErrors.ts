export default {
	aiResponseErrors: {
		array: '{field} must be an array.',
		integers: '{field} must contain integers only.',
		bounds: '{field} contains out-of-bounds index {index}.',
		invalidRange: 'Invalid entry in ranges.',
		invalidUnits: 'Invalid unit range {start}–{end}.',
		missingWord: 'Missing Arabic word index {index}.',
		missingArray: 'The AI response lacks the {field} array.',
		invalidSegment: 'Invalid segment in AI response.',
		invalidIndex: 'Invalid segment index in field {field}.',
		duplicateSegment: 'Segment {index} appears twice in the AI response.',
		unexpectedSegment: 'Unexpected segment {index} in AI response.',
		segmentError: 'Segment {index}: {message}',
		missingSegment: 'Segment {index} is missing from the AI response.',
		missingTranslation: 'Translation not found for segment {index}.',
		invalidVerse: 'Invalid verse in AI response.',
		invalidVerseKey: 'Invalid verseKey in AI response.',
		duplicateVerse: 'Duplicate verse {verse} in AI response.',
		noSegments: 'Verse {verse} has no segments array.',
		unexpectedVerse: 'Unexpected verse {verse} in AI response.',
		missingVerse: 'Verse {verse} is missing from the AI response.',
		invalidSegments: 'Invalid segments for verse {verse}.',
		segmentCount: 'Verse {verse} segment count: expected {expected}, received {actual}.',
		unexpectedIndex: 'Verse {verse}: unexpected segment index {index}.',
		duplicateIndex: 'Verse {verse}: duplicate segment index {index}.',
		emptyText: 'Verse {verse}, segment {index}: empty text.',
		missingSegments: 'Some segments of verse {verse} are missing from the AI response.',
		review: 'Marked as “{label}” for review.',
		extraWords:
			'Verse {verse}, segment {index}: words absent from the source translation ({words}).{notice}',
		disconnected:
			'Verse {verse}, segment {index}: no contiguous match in the source translation.{notice}',
		overlap:
			'Verse {verse}: Arabic segments {left} and {right} overlap, but their translations do not.',
		incomplete:
			'Verse {verse}, segment {index}: some words of the original translation are missing from the combined segments.{notice}',
		notObject: 'AI response is not a JSON object.',
		missingItems: 'AI response is missing the items array.',
		invalidItem: 'AI response contains an invalid item.',
		unexpectedId: 'AI response contains an unexpected or duplicate subtitle id {id}.',
		invalidFreeTexts: 'Subtitle {id}: invalid free text slots.',
		invalidCitation: 'Subtitle {id}: invalid citation payload.',
		citationMismatch: 'Subtitle {id}: citation anchors do not match the source.',
		invalidQuranRange: 'Subtitle {id}: invalid Quran range payload.',
		quranRangeMismatch: 'Subtitle {id}: Quran ranges do not match the editable partial passages.',
		missingSubtitle: 'Subtitle {id}: missing from AI response.'
	}
} as const;
