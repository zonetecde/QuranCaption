import {
	textPart,
	citationPart,
	quranPart,
	speechText,
	type SpeechPart
} from '$lib/core/speechParts';
import { describe, expect, it } from 'vitest';

import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	buildTranscriptBandWords,
	createTranscriptBandSelection,
	getTranscriptBandClipRange,
	serializeTranscriptBandSelection
} from '$lib/services/speech/TranscriptBandService';

/**
 * Creates a subtitle clip with deterministic aligned words for service tests.
 *
 * @param {number} id Clip identifier.
 * @param {number} startTime Clip start in milliseconds.
 * @param {string|SpeechPart[]} text Stored subtitle text.
 * @param {Array<{word: string; start: number; end: number}>} words Relative timings.
 * @returns {SpeechClip} Test subtitle clip.
 */
function createClip(
	id: number,
	startTime: number,
	text: string | SpeechPart[],
	words: Array<{ word: string; start: number; end: number }>
): SpeechClip {
	const clip = new SpeechClip(startTime, startTime + 4000, text, {}, true, null, {
		source: 'local',
		timeFrom: startTime / 1000,
		timeTo: (startTime + 4000) / 1000,
		words
	});
	clip.id = id;
	return clip;
}

describe('TranscriptBandService', () => {
	it('shows selectable words from manual subtitles without word timestamps', async () => {
		const clip = createClip(5, 1000, [textPart('manual'), citationPart('quoted words')], []);
		clip.alignmentMetadata = null;
		const words = await buildTranscriptBandWords([clip]);

		expect(words.map((word) => word.text)).toEqual(['manual', 'quoted', 'words']);
		expect(words.map((word) => word.kind)).toEqual(['plain', 'citation', 'citation']);
		expect(getTranscriptBandClipRange(words, 5)).toEqual({ startIndex: 0, endIndex: 2 });
		expect(createTranscriptBandSelection(words, 0, 2)?.text).toBe('manual quoted words');
		expect(clip.alignmentMetadata).toBeNull();
		const copy = createTranscriptBandSelection(words, 0, 2);
		expect(copy.parts[1].type).toBe('citation');
		expect(copy.parts[1].id).not.toBe(clip.parts[1].id);
		expect(createTranscriptBandSelection(words, 0, 2, clip.id).parts[1].id).toBe(clip.parts[1].id);
	});

	it('flattens aligned words and preserves Quran and citation portions', async () => {
		const words = await buildTranscriptBandWords([
			createClip(
				10,
				1000,
				[
					textPart('before'),
					quranPart({ surah: 2, verse: 255, startWord: 1, endWord: 2 }),
					citationPart('a quote')
				],
				[
					{ word: 'before', start: 0, end: 0.4 },
					{ word: 'quran-1', start: 0.5, end: 0.9 },
					{ word: 'quran-2', start: 1, end: 1.4 },
					{ word: 'quote', start: 1.5, end: 1.9 }
				]
			),
			createClip(20, 6000, 'after', [{ word: 'after', start: 0, end: 0.4 }])
		]);

		expect(words.map((word) => word.kind)).toEqual([
			'plain',
			'quran',
			'quran',
			'citation',
			'plain'
		]);
		expect(words.map((word) => word.startMs)).toEqual([1000, 1500, 2000, 2500, 6000]);
		expect(getTranscriptBandClipRange(words, 10)).toEqual({ startIndex: 0, endIndex: 3 });
		expect(words[1].quranReference).toEqual({
			surah: 2,
			verse: 255,
			startWord: 1,
			endWord: 2
		});
	});

	it('serializes selected ranges without losing typed references', async () => {
		const words = await buildTranscriptBandWords([
			createClip(
				10,
				1000,
				[
					textPart('before'),
					quranPart({ surah: 2, verse: 255, startWord: 1, endWord: 2 }),
					citationPart('a quote')
				],
				[
					{ word: 'before', start: 0, end: 0.4 },
					{ word: 'quran-1', start: 0.5, end: 0.9 },
					{ word: 'quran-2', start: 1, end: 1.4 },
					{ word: 'quote', start: 1.5, end: 1.9 }
				]
			)
		]);

		expect(speechText(serializeTranscriptBandSelection(words, 0, 3))).toBe(
			'before 2:255:1-2 quote'
		);
		expect(speechText(serializeTranscriptBandSelection(words, 1, 1))).toBe('2:255:1-1');
		expect(createTranscriptBandSelection(words, 2, 3).text).toBe('2:255:2-2 quote');
	});

	it('merges contiguous Quran ranges that come from adjacent clips', async () => {
		const words = await buildTranscriptBandWords([
			createClip(
				10,
				1000,
				[quranPart({ surah: 2, verse: 255, startWord: 1, endWord: 2 })],
				[
					{ word: 'quran-1', start: 0, end: 0.4 },
					{ word: 'quran-2', start: 0.5, end: 0.9 }
				]
			),
			createClip(
				20,
				2000,
				[quranPart({ surah: 2, verse: 255, startWord: 3, endWord: 4 })],
				[
					{ word: 'quran-3', start: 0, end: 0.4 },
					{ word: 'quran-4', start: 0.5, end: 0.9 }
				]
			)
		]);

		expect(speechText(serializeTranscriptBandSelection(words, 0, 3))).toBe('2:255:1-4');
	});

	it('keeps raw words visible when they are absent from the current subtitles', async () => {
		const words = await buildTranscriptBandWords(
			[
				createClip(10, 1000, 'kept', [{ word: 'kept', start: 0, end: 0.4 }]),
				createClip(20, 3000, 'later', [{ word: 'later', start: 0, end: 0.4 }])
			],
			{
				language: 'ar',
				device: 'groq',
				model: 'whisper-large-v3',
				segments: [
					{
						start: 1,
						end: 4,
						text: 'kept missing later',
						words: [
							{ word: 'kept', start: 1, end: 1.4 },
							{ word: 'missing', start: 2, end: 2.4 },
							{ word: 'later', start: 3, end: 3.4 }
						]
					}
				],
				wordTimestampsAvailable: true
			}
		);

		expect(words.map((word) => word.text)).toEqual(['kept', 'missing', 'later']);
		expect(words.map((word) => word.clipId)).toEqual([10, null, 20]);
	});

	it('keeps long overlaps, stable ties and the inclusive 250 ms window across pauses', async () => {
		const words = await buildTranscriptBandWords(
			[
				createClip(1, 0, 'long', [{ word: 'long', start: 0, end: 4 }]),
				createClip(2, 500, 'brief', [{ word: 'brief', start: 0, end: 0.1 }]),
				createClip(3, 0, 'long', [{ word: 'long', start: 0, end: 4 }]),
				createClip(4, 20000, 'الله', [{ word: 'الله', start: 0, end: 0.1 }])
			],
			{
				language: 'ar',
				device: 'groq',
				model: 'whisper-large-v3',
				wordTimestampsAvailable: true,
				segments: [
					{
						start: 0,
						end: 24.251,
						text: 'long long الله الله',
						words: [
							{ word: 'long', start: 2, end: 2.5 },
							{ word: 'long', start: 3, end: 3.1 },
							{ word: 'الله', start: 19.75, end: 19.85 },
							{ word: 'الله', start: 24.151, end: 24.251 }
						]
					}
				]
			}
		);
		expect(words.map((w) => w.clipId)).toEqual([1, 1, 4, null]);
	});

	it('does not assign a removed raw word to a nearby different word', async () => {
		const words = await buildTranscriptBandWords(
			[createClip(10, 1400, 'kept', [{ word: 'kept', start: 0, end: 0.4 }])],
			{
				language: 'ar',
				device: 'groq',
				model: 'whisper-large-v3',
				segments: [
					{
						start: 1,
						end: 1.8,
						text: 'missing kept',
						words: [
							{ word: 'missing', start: 1, end: 1.4 },
							{ word: 'kept', start: 1.4, end: 1.8 }
						]
					}
				],
				wordTimestampsAvailable: true
			}
		);

		expect(words.map((word) => word.clipId)).toEqual([null, 10]);
	});
});
