import { describe, expect, it, test } from 'vitest';

import { Edition } from '$lib/classes/Edition';
import { ProjectTranslation } from '$lib/classes/ProjectTranslation.svelte';
import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import { VerseTranslation } from '$lib/classes/Translation.svelte';
import {
	textPart,
	citationPart,
	quranPart,
	referenceKey,
	withTextSlots,
	speechText,
	isCompleteQuranOnlySubtitle
} from '$lib/core/speechParts';
import { getTranscriptReferenceLogicalParts } from '$lib/services/TranscriptReferenceService';

describe('Speech part identity', () => {
	const ref = { surah: 2, verse: 255, startWord: null, endWord: null };
	const passage = quranPart(ref);
	const id = passage.id;
	it.each([
		'10:30',
		'2:255:1-3',
		'{{not markup}}',
		'{',
		'}}',
		'<>&',
		'حدّثنا',
		'A\nB',
		'{{2:255}}',
		'“quote”'
	])('does not interpret literals %s', (text) => {
		const parts = [
			textPart(text),
			citationPart(text),
			quranPart({ ...ref, startWord: 2, endWord: 4 })
		];
		const clip = new SpeechClip(0, 1000, parts);
		const copy = SpeechClip.fromJSON<SpeechClip>(clip.toJSON());
		expect(copy.parts).toEqual(clip.parts);
		expect(getTranscriptReferenceLogicalParts(copy.parts).map((p) => p.referenceType)).toEqual([
			null,
			'citation',
			'quran'
		]);
		expect(getTranscriptReferenceLogicalParts(copy.parts).at(-1)?.wordCount).toBe(3);
		expect(new SpeechClip(0, 1000, text).parts).toEqual([
			expect.objectContaining({ type: 'text', text })
		]);
	});
	test('keeps stable free slots between neighboring occurrences', () => {
		const first = citationPart('10:30'),
			second = citationPart('10:30');
		const parts = withTextSlots([first, second]);
		expect(parts.map((p) => p.type)).toEqual(['text', 'citation', 'text', 'citation', 'text']);
		expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
		expect(withTextSlots(parts)).toEqual(parts);
		expect(() => withTextSlots([first, first])).toThrow();
		for (const id of ['__className', '__proto__', 'constructor', 'prototype', ''])
			expect(() => withTextSlots([{ ...first, id }])).toThrow();
		expect(speechText(parts)).toBe('10:30 10:30');
	});
	test('associates an optional translated phrase with its own stable text occurrence', () => {
		const clip = new SpeechClip(0, 1000, [passage, citationPart('quote')]);
		const catalog = new ProjectTranslation();
		const tr = catalog.createTranslationForText(clip.parts);
		clip.translations.en = tr;
		const text = clip.parts[2];
		tr.partTexts[text.id] = 'between';
		clip.setParts([citationPart('another'), ...clip.parts]);
		expect(tr.partTexts[text.id]).toBe('between');
		expect(tr.quranSegments).toEqual({});
	});
	test('only a whole Quran passage is complete by default', () => {
		const catalog = new ProjectTranslation();
		expect(isCompleteQuranOnlySubtitle(withTextSlots([passage]))).toBe(true);
		expect(catalog.createTranslationForText([passage]).status).toBe('completed by default');
		expect(catalog.createTranslationForText([citationPart(referenceKey(ref))]).status).toBe(
			'to translate'
		);
		expect(
			catalog.createTranslationForText([quranPart({ ...ref, startWord: 1, endWord: 1 })]).status
		).toBe('to translate');
		expect(catalog.createTranslationForText([textPart('intro'), passage]).status).toBe(
			'to translate'
		);
		expect(getTranscriptReferenceLogicalParts([passage])[0].wordCount).toBeNull();
	});
	test('reads Quran occurrence defaults without mutating translation state', () => {
		const translation = new VerseTranslation('', 'to review');

		const settings = translation.getQuranSegment(id, 4);

		expect(settings).toEqual({
			startUnitIndex: 0,
			endUnitIndex: 4,
			isBruteForce: false,
			manualText: ''
		});
		expect(translation.quranSegments).toEqual({});
	});

	test('persists Quran occurrence settings only when explicitly initialized', () => {
		const translation = new VerseTranslation('', 'to review');

		const settings = translation.getOrCreateQuranSegment(id, 4);

		expect(translation.quranSegments[id]).toBe(settings);
		expect(translation.quranSegments[id].endUnitIndex).toBe(4);
	});

	test('persists Quran occurrence settings through serialization', () => {
		const translation = new VerseTranslation('', 'to review');
		translation.isStructuredTranslation = true;
		translation.quranSegments[id] = {
			startUnitIndex: 2,
			endUnitIndex: 5,
			isBruteForce: true,
			manualText: 'Manual Quran translation'
		};

		const restored = VerseTranslation.fromJSON(
			translation.toJSON() as Record<string, unknown>
		) as VerseTranslation;

		expect(restored.isStructuredTranslation).toBe(true);
		expect(restored.quranSegments[id]).toEqual(translation.quranSegments[id]);
	});

	test('resolves edition ranges and manual Quran overrides without changing other portions', () => {
		const projectTranslation = new ProjectTranslation();
		const quranEdition = new Edition(
			'quran-en',
			'quran-en',
			'Test edition',
			'English',
			'ltr',
			'test',
			'',
			'',
			''
		);
		const language = new Edition(
			'language-english',
			'language-english',
			'English',
			'English',
			'ltr',
			'project-language',
			'',
			'',
			'',
			true,
			quranEdition
		);
		projectTranslation.addedTranslationEditions = [language];
		projectTranslation.versesTranslations[language.name] = {
			'2:255': 'God, there is no deity except Him, the Ever-Living.'
		};

		const parts = [
			textPart('قال'),
			{ ...passage, reference: { ...ref, startWord: 1, endWord: 2 } },
			textPart('ثم'),
			citationPart('حديث')
		];
		const subtitle = new SpeechClip(0, 1000, parts);
		const translation = projectTranslation.createTranslationForText(parts);
		translation.partTexts = {
			[parts[0].id]: 'He said',
			[parts[2].id]: 'then',
			[parts[3].id]: 'a narration'
		};
		translation.quranSegments[id] = {
			startUnitIndex: 1,
			endUnitIndex: 4,
			isBruteForce: false,
			manualText: ''
		};

		expect(
			projectTranslation.resolveStructuredTranslationText(language, subtitle, translation)
		).toBe('He said there is no deity then a narration');
		expect(translation.partTexts[parts[3].id]).toBe('a narration');

		translation.quranSegments[id].isBruteForce = true;
		translation.quranSegments[id].manualText = 'God alone';
		expect(
			projectTranslation.resolveStructuredTranslationText(language, subtitle, translation)
		).toBe('He said God alone then a narration');
	});
});
