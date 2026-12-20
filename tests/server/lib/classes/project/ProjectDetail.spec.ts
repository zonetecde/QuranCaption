import { afterEach, describe, expect, it, vi } from 'vitest';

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

	it('formats the default export file name with the configured placeholders', () => {
		globalState.settings = new Settings();
		globalState.settings.defaultValuesSettings.exportFileNameFormat =
			'{project_name} - {surah} ({surah_number}) - {reciter} - {verse_range}';
		vi.spyOn(globalState, 'getExportState', 'get').mockReturnValue({
			customFileName: '',
			videoStartTime: 0,
			videoEndTime: 1_000
		} as never);
		vi.spyOn(VerseRange, 'getVerseRangeFromClips').mockReturnValue(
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
