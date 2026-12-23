import { describe, expect, it, test } from 'vitest';

import { Edition } from '$lib/classes/translations/Edition';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import {
	textPart,
	citationPart,
	quranPart,
	referenceKey,
	withTextSlots,
	speechText,
	isCompleteQuranOnlySubtitle
} from '$lib/core/speechParts';
import { getTranscriptReferenceLogicalParts } from '$lib/services/speech/TranscriptReferenceService';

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
		tr.textPart(text.id).text = 'between';
		clip.setParts([citationPart('another'), ...clip.parts]);
		expect(tr.textPart(text.id).text).toBe('between');
		expect(tr.quranPart(id).selection).toBeUndefined();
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
	test('shares Quran selection bounds without serializing unrelated translation fields', () => {
		const quote = citationPart('2:255');
		const text = textPart('Introduction');
		const speech = new SpeechTranslation([text, quote, passage]);
		const verse = new VerseTranslation('one two three', 'reviewed');
		verse.startWordIndex = 1;
		const selection = speech.getOrCreateQuranSegment(id, 2);
		selection.startUnitIndex = 1;
		expect(selection).toMatchObject({
			startUnitIndex: verse.startWordIndex,
			endUnitIndex: verse.endWordIndex,
			isBruteForce: verse.isBruteForce
		});
		expect(speech.toJSON().parts).toEqual({
			[text.id]: { type: 'text', text: '' },
			[quote.id]: { type: 'citation', text: '' },
			[id]: { type: 'quran', selection }
		});
		expect(speech.toJSON()).not.toHaveProperty('text');
		expect(speech.toJSON()).not.toHaveProperty('startWordIndex');
		expect(verse.toJSON()).not.toHaveProperty('parts');
		expect(verse.clone()).toMatchObject({
			startWordIndex: 1,
			endWordIndex: 2,
			isBruteForce: false
		});
		expect(() => speech.textPart(id)).toThrow(TypeError);
		expect(() => speech.getOrCreateQuranSegment(quote.id, 2)).toThrow(TypeError);
	});

	test('reads Quran occurrence defaults without mutating translation state', () => {
		const translation = new SpeechTranslation([passage], 'to review');

		const settings = translation.getQuranSegment(id, 4);

		expect(settings).toEqual({
			startUnitIndex: 0,
			endUnitIndex: 4,
			isBruteForce: false,
			manualText: ''
		});
		expect(translation.quranPart(id).selection).toBeUndefined();
	});

	test('persists Quran occurrence settings only when explicitly initialized', () => {
		const translation = new SpeechTranslation([passage], 'to review');

		const settings = translation.getOrCreateQuranSegment(id, 4);

		expect(translation.quranPart(id).selection).toBe(settings);
		expect(translation.quranPart(id).selection!.endUnitIndex).toBe(4);
	});

	test('persists Quran occurrence settings through serialization', () => {
		const translation = new SpeechTranslation([passage], 'to review');
		translation.quranPart(id).selection = {
			startUnitIndex: 2,
			endUnitIndex: 5,
			isBruteForce: true,
			manualText: 'Manual Quran translation'
		};

		const restored = SpeechTranslation.fromJSON(
			translation.toJSON() as Record<string, unknown>
		) as SpeechTranslation;

		expect(restored.type).toBe('speech');
		expect(restored.quranPart(id).selection).toEqual(translation.quranPart(id).selection);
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
		const translation = projectTranslation.createTranslationForText(subtitle.parts);
		translation.textPart(parts[0].id).text = 'He said';
		translation.textPart(parts[2].id).text = 'then';
		translation.textPart(parts[3].id).text = 'a narration';
		translation.quranPart(id).selection = {
			startUnitIndex: 1,
			endUnitIndex: 4,
			isBruteForce: false,
			manualText: ''
		};

		expect(
			projectTranslation.resolveStructuredTranslationText(language, subtitle, translation)
		).toBe('He said there is no deity then a narration');
		expect(translation.textPart(parts[3].id).text).toBe('a narration');

		translation.quranPart(id).selection!.isBruteForce = true;
		translation.quranPart(id).selection!.manualText = 'God alone';
		expect(
			projectTranslation.resolveStructuredTranslationText(language, subtitle, translation)
		).toBe('He said God alone then a narration');
	});
});
