import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readProjectFile } from '$lib/core/document';
import { getVerseCount, getVerseWordCount, parseVerseRef } from '$lib/core/quran';
import { validReference } from '$lib/core/speechParts';
import { fixture } from './talk';

it('matches every verse and word count in the offline Quran', () => {
	const surahs = JSON.parse(readFileSync('static/quran/surahs.json', 'utf8'));
	const smart = JSON.parse(readFileSync('src/lib/services/quran/hafsSmart.json', 'utf8'));
	expect(surahs).toHaveLength(114);
	for (const { id, totalAyah } of surahs) {
		const verses = JSON.parse(readFileSync(`static/quran/chapters/${id}.json`, 'utf8'));
		expect(getVerseCount(id)).toBe(totalAyah);
		for (const verse of Object.keys(verses)) {
			const key = id + ':' + verse;
			expect(smart[key].split(' '), key).toHaveLength(verses[verse].w.length);
		}
		expect(Array.from({ length: totalAyah }, (_, i) => getVerseWordCount(id, i + 1))).toEqual(
			Array.from({ length: totalAyah }, (_, i) => verses[i + 1].w.length)
		);
	}
});

it('accepts whole verses or inclusive one-based ranges within the verse', () => {
	const ref = { surah: 114, verse: 6, startWord: null, endWord: null };
	expect(validReference(ref)).toBe(true);
	expect(validReference({ ...ref, startWord: 3, endWord: 3 })).toBe(true);
	expect(validReference({ ...ref, surah: 2, verse: 286 })).toBe(true);
	for (const invalid of [
		{ surah: 1, verse: 200 },
		{ verse: 286 },
		{ surah: 0 },
		{ surah: 115 },
		{ verse: 0 },
		{ verse: 1.5 },
		{ startWord: 1 },
		{ endWord: 2 },
		{ startWord: 0, endWord: 1 },
		{ startWord: 3, endWord: 2 },
		{ startWord: 1, endWord: 4 },
		{ startWord: 1.5, endWord: 2 }
	])
		expect(validReference({ ...ref, ...invalid })).toBe(false);
	for (const key of ['1:200:1', '114:286:1', '1:1:0', '1:1:5', '2:1:2', '1:0:1'])
		expect(parseVerseRef(key)).toBeNull();
});

it('rejects invalid Quran references in V4 speech and recitation before hydration', () => {
	const file = fixture();
	const tracks = file.content.timeline.tracks;
	tracks[4].clips = [];
	const subtitles = tracks[5];
	subtitles.type = 'Subtitle';
	const clip = subtitles.clips[0];
	clip.translations = {};
	file.content.projectTranslation.addedTranslationEditions = [];
	file.kind = 'recitation';
	expect(readProjectFile(file, file.kind)).toBe(file);
	file.detail.verseRange = { parts: [{ surah: 1, verseStart: 1, verseEnd: 8 }] };
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid verse range');
	delete file.detail.verseRange;
	file.content.projectTranslation.versesTranslations.fr = { '1:8': '' };
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid translated verse');
	delete file.content.projectTranslation.versesTranslations.fr;
	const alignment = {
		timeFrom: 0,
		timeTo: 2,
		refFrom: '1:1:1',
		refTo: '1:1:4',
		words: [{ location: '1:1:1', start: 0, end: 1 }]
	};
	clip.alignmentMetadata = alignment;
	expect(readProjectFile(file, file.kind)).toBe(file);
	alignment.words[0].location = '1:1:5';
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid verse');
	delete clip.alignmentMetadata;
	clip.endWordIndex = 4;
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid verse');
	clip.endWordIndex = 3;
	clip.verse = 200;
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid verse');
	file.kind = 'speech';
	subtitles.clips = [
		{ id: 6, type: 'speech-segment', startTime: 0, endTime: 2000, duration: 2000, translations: {} }
	];
	const reference = { surah: 114, verse: 6, startWord: 1, endWord: 3 };
	subtitles.clips[0].parts = [{ type: 'quran', id: 'a', reference }];
	expect(readProjectFile(file, file.kind)).toBe(file);
	reference.verse = 286;
	expect(() => readProjectFile(file, file.kind)).toThrow('Invalid speech part');
});
