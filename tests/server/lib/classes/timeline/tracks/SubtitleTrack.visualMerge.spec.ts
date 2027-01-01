import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { getMergedClipsWithoutWordOverlap } from '$lib/render/visualMergeOverlayUtils';
import { globalState } from '$lib/runes/globalState.svelte';

describe('subtitle visual merge helpers', () => {
	beforeEach(() => {
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	/**
	 * Cree un clip Quran minimal pour les tests de merge.
	 * @param {number} startTime Debut du clip.
	 * @param {number} endTime Fin du clip.
	 * @param {number} verse Numero de verset.
	 * @returns {SubtitleClip} Clip Quran cree.
	 */
	function createSubtitle(startTime: number, endTime: number, verse: number): SubtitleClip {
		return new SubtitleClip(startTime, endTime, 1, verse, 0, 0, `Verse ${verse}`, [], true, true);
	}

	it('accepts a consecutive Quran-only selection', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const track = new SubtitleTrack();
		track.clips = [first, second];

		expect(track.getVisualMergeSelection([second, first])).toEqual({
			clips: [first, second],
			startIndex: 0,
			endIndex: 1
		});
	});

	it('splits the middle junction of a large selection without disturbing its other edition', () => {
		const track = new SubtitleTrack();
		const clips = Array.from(
			{ length: 5000 },
			(_, i) => new SubtitleClip(i * 100, i * 100 + 99, 1, 1, i, i, 'A', [], false, false)
		);
		track.clips = clips;
		track.applyVisualMergeToAll('arabic', false);
		expect(track.applyVisualMerge([...clips].reverse(), 'fr')).toBe(true);
		expect(track.splitVisualMergeBetween(clips[2499], clips[2500], 'fr')).toBe(true);
		expect(track.getVisualMergeGroupForClipId(clips[2499].id, 'fr')?.clips).toHaveLength(2500);
		expect(track.getVisualMergeGroupForClipId(clips[2500].id, 'arabic')?.clips).toHaveLength(5000);
	});

	it('rejects a selection containing predefined subtitles', () => {
		const first = createSubtitle(0, 999, 1);
		const predefined = new PredefinedSubtitleClip(1000, 1999, 'Basmala');
		const track = new SubtitleTrack();
		track.clips = [first, predefined];

		expect(track.getVisualMergeSelection([first, predefined])).toBeNull();
	});

	it('rejects an otherwise consecutive selection separated by an empty interval', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1500, 2499, 2);
		const track = new SubtitleTrack();
		track.clips = [first, second];

		expect(track.getVisualMergeSelection([first, second])).toBeNull();
	});

	it('applies the visual merge only to the selected edition', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const track = new SubtitleTrack();
		track.clips = [first, second];

		expect(track.applyVisualMerge([first, second], 'fr')).toBe(true);
		expect(first.visualMerges['fr']).toBeTruthy();
		expect(second.visualMerges['fr']).toBe(first.visualMerges['fr']);
	});

	it.each(['fr', 'arabic'] as const)(
		'applies %s to each same-verse run and can extend it across verse boundaries',
		(mode) => {
			const first = createSubtitle(0, 999, 1);
			const second = createSubtitle(1000, 1999, 1);
			const third = createSubtitle(2000, 2999, 2);
			const fourth = createSubtitle(3000, 3999, 2);
			const fifth = createSubtitle(4000, 4999, 3);
			const track = new SubtitleTrack();
			second.startWordIndex = second.endWordIndex = 1;
			fourth.startWordIndex = fourth.endWordIndex = 1;
			const clips = [first, second, third, fourth, fifth];
			track.clips = clips;

			track.applyVisualMergeToAll(mode, true);
			expect(first.visualMerges[mode]).toBeTruthy();
			expect(clips.map((clip) => clip.visualMerges[mode])).toEqual(
				Array(5).fill(first.visualMerges[mode])
			);

			track.applyVisualMergeToAll(mode, false);
			expect(first.visualMerges[mode]).toBe(second.visualMerges[mode]);
			expect(third.visualMerges[mode]).toBe(fourth.visualMerges[mode]);
			expect(third.visualMerges[mode]).not.toBe(first.visualMerges[mode]);
			expect(fifth.visualMerges[mode]).toBeUndefined();
		}
	);

	it('only merges across boundaries eligible for quick merge', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 1);
		const third = createSubtitle(2000, 2999, 1);
		const fourth = createSubtitle(4000, 4999, 2);
		const fifth = createSubtitle(6000, 6999, 3);
		second.startWordIndex = second.endWordIndex = 1;
		third.startWordIndex = 3;
		third.endWordIndex = 3;
		const predefined = new PredefinedSubtitleClip(5000, 5999, 'Basmala');
		const track = new SubtitleTrack();
		track.clips = [first, second, third, fourth, predefined, fifth];

		track.applyVisualMergeToAll('fr', true);

		expect(first.visualMerges['fr']).toBeTruthy();
		expect(second.visualMerges['fr']).toBe(first.visualMerges['fr']);
		expect([third, fourth, fifth].map((clip) => clip.visualMerges['fr'])).toEqual([
			undefined,
			undefined,
			undefined
		]);
	});

	it('keeps overlapping source and edition groups independent', () => {
		const a = createSubtitle(0, 999, 1),
			b = createSubtitle(1000, 1999, 2),
			c = createSubtitle(2000, 2999, 3);
		const track = new SubtitleTrack();
		track.clips = [a, b, c];
		expect(track.applyVisualMerge([a, b], 'arabic')).toBe(true);
		expect(track.applyVisualMerge([b, c], 'fr')).toBe(true);
		expect(track.getVisualMergeGroupForClipId(b.id, 'arabic')?.clips).toEqual([a, b]);
		expect(track.getVisualMergeGroupForClipId(b.id, 'fr')?.clips).toEqual([b, c]);
		expect(track.getVisualMergeGroupForClipId(b.id, 'en')).toBeNull();
		track.applyVisualMerge([a, b], 'fr');
		expect(track.splitVisualMergeBetween(a, b, 'fr')).toBe(true);
		expect(track.linked(0, 'arabic')).toBe(true);
		expect(track.linked(1, 'fr')).toBe(true);
		b.endTime = 1890;
		expect(track.linked(1, 'fr')).toBe(false);
		expect(track.linked(0, 'arabic')).toBe(true);
	});

	it('unmerges every clip from a visual merge group', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const track = new SubtitleTrack();
		track.clips = [first, second];

		track.applyVisualMerge([first, second], '*');
		track.unmergeVisualGroup(first.visualMerges['arabic']!);

		expect(first.visualMerges['arabic']).toBeUndefined();
		expect(second.visualMerges['arabic']).toBeUndefined();
	});

	it('splits a four-clip visual merge into two groups at the selected boundary', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const third = createSubtitle(2000, 2999, 3);
		const fourth = createSubtitle(3000, 3999, 4);
		const track = new SubtitleTrack();
		track.clips = [first, second, third, fourth];

		track.applyVisualMerge([first, second, third, fourth], '*');

		expect(track.splitVisualMergeBetween(second, third)).toBe(true);
		expect(first.visualMerges['arabic']).toBe(second.visualMerges['arabic']);
		expect(third.visualMerges['arabic']).toBe(fourth.visualMerges['arabic']);
		expect(second.visualMerges['arabic']).not.toBe(third.visualMerges['arabic']);
	});

	it('keeps only the remaining side merged when splitting at a group edge', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const third = createSubtitle(2000, 2999, 3);
		const track = new SubtitleTrack();
		track.clips = [first, second, third];

		track.applyVisualMerge([first, second, third], 'arabic');

		expect(track.splitVisualMergeBetween(first, second)).toBe(true);
		expect(first.visualMerges['arabic']).toBeUndefined();
		expect(second.visualMerges['arabic']).toBe(third.visualMerges['arabic']);
	});

	it('does not split when the subtitles are not an adjacent boundary of the same group', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const third = createSubtitle(2000, 2999, 3);
		const track = new SubtitleTrack();
		track.clips = [first, second, third];

		track.applyVisualMerge([first, second, third], 'fr');
		const groupId = first.visualMerges['fr'];

		expect(track.splitVisualMergeBetween(first, third, 'fr')).toBe(false);
		expect(first.visualMerges['fr']).toBe(groupId);
		expect(second.visualMerges['fr']).toBe(groupId);
		expect(third.visualMerges['fr']).toBe(groupId);
	});

	it('rejects arabic continuity when a word gap exists inside the same verse', () => {
		const first = createSubtitle(0, 999, 255);
		const second = createSubtitle(1000, 1999, 255);
		first.startWordIndex = 0;
		first.endWordIndex = 4;
		second.startWordIndex = 6;
		second.endWordIndex = 9;
		const track = new SubtitleTrack();
		track.clips = [first, second];

		const selection = track.getVisualMergeSelection([first, second]);
		expect(selection).not.toBeNull();
		expect(track.canUseArabicVisualMerge(selection!.clips)).toBe(false);
		expect(track.applyVisualMerge([first, second], 'arabic')).toBe(false);
		expect(track.applyVisualMerge([first, second], '*')).toBe(false);
		expect(track.applyVisualMerge([first, second], 'fr')).toBe(false);
	});

	it.each([
		['one two three', 'three'],
		['甲乙丙', '丙']
	])('keeps the surviving text and links after a translated overlap in %s', (source, tail) => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 1);
		second.startWordIndex = second.endWordIndex = 1;
		const left = new VerseTranslation(source, 'reviewed');
		const right = new VerseTranslation(source, 'reviewed');
		left.selectRange(source, 0, 1);
		right.selectRange(source, 1, 2);
		right.setWbwRange(0, 1, 1);
		first.translations.edition = left;
		second.translations.edition = right;

		const rendered = getMergedClipsWithoutWordOverlap([first, second]);
		expect(rendered[1].translations.edition).toMatchObject({
			text: tail,
			wbwRanges: [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }]
		});
		expect(right.wbwRanges[0].startUnitIndex).toBe(1);
	});

	it.each([false, true])(
		'does not mutate a source translation with an empty range (free text %s)',
		(free) => {
			const first = createSubtitle(0, 999, 1);
			const second = createSubtitle(1000, 1999, 1);
			second.startWordIndex = 1;
			second.endWordIndex = 1;
			first.translations.english = new VerseTranslation('comes', 'reviewed');
			const emptyRange = new VerseTranslation('grateful.', 'to review');
			emptyRange.isBruteForce = free;
			emptyRange.startWordIndex = 1;
			emptyRange.endWordIndex = 0;
			second.translations.english = emptyRange;

			const rendered = getMergedClipsWithoutWordOverlap([first, second]);

			expect(emptyRange.text).toBe('grateful.');
			if (!free) expect(rendered[1]).not.toBe(second);
			expect(rendered[1].translations.english.text).toBe(free ? 'grateful.' : '');
		}
	);

	it('unmerges the whole group when editing one merged subtitle', async () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const track = new SubtitleTrack();
		track.clips = [first, second];
		track.applyVisualMerge([first, second], 'arabic');

		vi.spyOn(track, 'getSubtitlesProperties').mockResolvedValue({
			isFullVerse: false,
			isLastWordsOfVerse: false,
			translations: {}
		});

		const verseMock = {
			id: 1,
			getArabicTextBetweenTwoIndexes: () => 'A',
			getWordByWordTranslationBetweenTwoIndexes: () => []
		} as unknown as Parameters<SubtitleTrack['editSubtitle']>[1];

		const project = new Project(
			new ProjectDetail('Merge', 'test'),
			new ProjectContent(new Timeline([track, new AssetTrack(TrackType.Audio)]))
		);
		globalState.currentProject = project;
		try {
			expect(await track.editSubtitle(first, verseMock, 0, 0, 1)).toBe(true);
			expect(first.visualMerges.arabic).toBeTruthy();
			expect(first.visualMerges.arabic).toBe(second.visualMerges.arabic);
			expect(await track.editSubtitle(first, verseMock, 0, 1, 1)).toBe(true);
		} finally {
			globalState.currentProject = null;
		}

		expect(first.visualMerges['arabic']).toBeUndefined();
		expect(second.visualMerges['arabic']).toBeUndefined();
	});
});
