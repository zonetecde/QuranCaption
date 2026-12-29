import { afterEach, describe, expect, it, vi } from 'vitest';

import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import { globalState } from '$lib/runes/globalState.svelte';

describe('ProjectDetail', () => {
	const originalSettings = globalState.settings;

	afterEach(() => {
		globalState.settings = originalSettings;
		vi.restoreAllMocks();
	});

	it('allows project names up to 150 characters', () => {
		expect(ProjectDetail.NAME_MAX_LENGTH).toBe(150);
	});

	it('preserves favorites without changing the last edit time', () => {
		const detail = new ProjectDetail('Night 27', 'Muhammad Al Luhaidan');
		expect(detail.starred).toBe(false);
		detail.starred = true;
		const restored = detail.clone();
		expect(restored.starred).toBe(true);
		expect(restored.updatedAt).toEqual(detail.updatedAt);
	});

	it('loads old serialized projects without batch metadata', () => {
		const detail = new ProjectDetail('Night 27', 'Muhammad Al Luhaidan');
		const serialized = detail.toJSON() as Record<string, unknown>;
		delete serialized.batchId;
		delete serialized.batchOrder;

		const restored = ProjectDetail.fromJSON(serialized) as ProjectDetail;

		expect(restored.batchId).toBeNull();
		expect(restored.batchOrder).toBeNull();
	});

	it('uses the surah covering the most verses as the prominent surah', () => {
		const detail = new ProjectDetail('Mixed surahs', 'Reciter');
		detail.verseRange = new VerseRange([
			{ surah: 1, verseStart: 1, verseEnd: 7 },
			{ surah: 41, verseStart: 19, verseEnd: 24 }
		]);

		expect(detail.getProminentSurah()).toBe(1);
	});

	it('uses the lowest surah number when prominence is tied', () => {
		const detail = new ProjectDetail('Mixed surahs', 'Reciter');
		detail.verseRange = new VerseRange([
			{ surah: 41, verseStart: 19, verseEnd: 24 },
			{ surah: 1, verseStart: 2, verseEnd: 7 }
		]);

		expect(detail.getProminentSurah()).toBe(1);
	});

	it('keeps disjoint verses in the monitor and video name when resuming inside a skipped subtitle', () => {
		const clips = [
			[4, 50520, 57820],
			[5, 57960, 66460],
			[5, 66760, 71693],
			[6, 76280, 85100],
			[7, 85180, 94820],
			[8, 95860, 114440],
			[9, 114540, 136460],
			[10, 136560, 151300],
			[11, 151480, 159380],
			[12, 160280, 174280],
			[13, 174420, 178740],
			[13, 178800, 184680],
			[14, 184920, 190040],
			[15, 190160, 206460],
			[16, 206540, 214840],
			[17, 215060, 229660],
			[18, 230000, 235200],
			[19, 235580, 262600],
			[20, 262820, 281920],
			[21, 282300, 288700]
		].map(([v, start, end]) => new SubtitleClip(start, end, 67, v, 0, 0, 'test', [], true, true));
		const state = {
			customFileName: '',
			videoStartTime: 57960,
			videoEndTime: 281920,
			exportRangeMode: 'time' as const,
			skipRanges: [{ startTime: 160280, endTime: 181614 }]
		};
		vi.spyOn(Quran, 'getSurahsNames').mockReturnValue(
			Array(67).fill({ id: 67, transliteration: 'Al-Mulk' })
		);
		const detail = new ProjectDetail('Al Mulk', 'Reciter');
		expect(VerseRange.forVideo(clips, state).toString()).toBe('Surah Al-Mulk: 5-11, 14-20');
		expect(detail.generateExportFileName(state, clips, '{surah_number} - {verse_range}')).toBe(
			'67 - Al-Mulk 5-11, 14-20'
		);
		expect(VerseRange.forVideo(clips, { ...state, exportRangeMode: 'verse' }).toString()).toBe(
			'Surah Al-Mulk: 5-20'
		);
	});

	it('formats the default export file name with the configured placeholders', () => {
		globalState.settings = new Settings();
		globalState.settings.defaultValuesSettings.exportFileNameFormat =
			'{project_name} - {surah} ({surah_number}) - {reciter} - {verse_range}';
		vi.spyOn(globalState, 'getExportState', 'get').mockReturnValue({
			customFileName: '',
			videoStartTime: 0,
			videoEndTime: 1_000
		} as never);
		vi.spyOn(VerseRange, 'forVideo').mockReturnValue(
			new VerseRange([
				{ surah: 1, verseStart: 1, verseEnd: 7 },
				{ surah: 2, verseStart: 1, verseEnd: 5 }
			])
		);
		vi.spyOn(Quran, 'getSurahsNames').mockReturnValue([
			{ id: 1, transliteration: 'Al-Fatiha' },
			{ id: 2, transliteration: 'Al-Baqarah' }
		]);

		const detail = new ProjectDetail('My Project', 'Mishary Alafasy');

		expect(
			detail.generateExportFileName(
				globalState.getExportState,
				[],
				globalState.settings.defaultValuesSettings.exportFileNameFormat
			)
		).toBe(
			'My Project - Al-Fatiha, Al-Baqarah (1, 2) - Mishary Alafasy - Al-Fatiha 1-7, Al-Baqarah 1-5'
		);
	});
});

it('uses the Speech format without empty parentheses and respects custom filenames', () => {
	const detail = new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech');
	const state = { videoStartTime: 0, videoEndTime: 1000, customFileName: '' };
	expect(detail.generateExportFileName(state, [])).toBe('Lesson (Speaker)');
	expect(detail.generateExportFileName(state, [], 'MY:{project_name}-{speaker}.mp4.mp4')).toBe(
		'MY_Lesson-Speaker'
	);
	detail.speaker = 'Unknown speaker';
	expect(detail.generateExportFileName(state, [])).toBe('Lesson');
	expect(
		detail.generateExportFileName({ ...state, customFileName: 'Other.mov.mp4' }, [], 'Ignored')
	).toBe('Other');
});

it('names each selected Speech excerpt by title unless a filename was entered', () => {
	const detail = new ProjectDetail('Talk', '', undefined, undefined, null, null, 'speech');
	const state = {
		exportRangeMode: 'meaning' as const,
		selectedMeaningRangeIds: ['0', '1'],
		meaningRanges: ['First', 'Second: part'].map((title, i) => ({
			id: String(i),
			title,
			context: '',
			startTime: i * 1000,
			endTime: (i + 1) * 1000,
			durationMs: 1000,
			exceedsMaxDuration: false
		})),
		videoStartTime: 0,
		videoEndTime: 1000,
		customFileName: ''
	};
	expect(detail.generateExportFileName(state, [])).toBe('First');
	state.videoStartTime = 1000;
	state.videoEndTime = 2000;
	expect(detail.generateExportFileName(state, [])).toBe('Second_ part');
	expect(detail.generateExportFileName({ ...state, exportRangeMode: 'time' }, [])).toBe('Talk');
	state.customFileName = 'My talk.mp4';
	expect(detail.generateExportFileName(state, [])).toBe('My talk');
});
