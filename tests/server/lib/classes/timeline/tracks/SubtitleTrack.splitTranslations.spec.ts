import { afterEach, describe, expect, it, vi } from 'vitest';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import {
	COMPLETE_TRANSLATION_STATUSES,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { splitSubtitleClipLocally } from '$lib/services/segmentation/split';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { StylesData } from '$lib/classes/styles/StylesData.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';

describe('translations inherited when splitting subtitles', () => {
	afterEach(() => {
		globalState.currentProject = null;
		vi.restoreAllMocks();
	});

	it.each(['word boundary', 'exact cursor', 'automatic'])(
		'preserves styles and rebases translation links after %s',
		async (mode) => {
			const verse = new Verse(1, [
				new Word('a', 'a', 'one'),
				new Word('b', 'b', 'two'),
				new Word('c', 'c', 'three'),
				new Word('d', 'd', 'four')
			]);
			const t = new VerseTranslation('one two three four', 'to review');
			t.setWbwRange(0, 0, 0);
			t.setWbwRange(2, 2, 2);
			const translations = { en: t };
			const clip = new SubtitleClip(0, 4000, 1, 1, 0, 3, 'a b c d', [], true, true, translations);

			clip.arabicInlineStyleRuns = [
				{
					startWordIndex: 0,
					endWordIndex: 0,
					bold: true,
					italic: false,
					underline: false,
					color: '#123456'
				},
				{
					startWordIndex: 3,
					endWordIndex: 3,
					bold: true,
					italic: false,
					underline: false,
					color: '#abcdef'
				}
			];

			clip.alignmentMetadata = {
				source: 'local',
				segment: 0,
				refFrom: '1:1:1',
				refTo: '1:1:4',
				matchedText: clip.text,
				timeFrom: 0,
				timeTo: 4,
				words: verse.words.map((_, index) => ({
					location: `1:1:${index + 1}`,
					start: index,
					end: index + 1
				}))
			};
			const track = new SubtitleTrack();
			track.clips = [clip];
			vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
			const project = new Project(
				new ProjectDetail('Split', 'test'),
				new ProjectContent(new Timeline([track]))
			);
			globalState.currentProject = project;
			project.projectEditorState.timeline.cursorPosition = 2000;
			vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
			vi.spyOn(track, 'getSubtitlesProperties').mockImplementation(async () => ({
				isFullVerse: false,
				isLastWordsOfVerse: false,
				translations: Object.fromEntries(
					Object.keys(translations).map((key) => [
						key,
						new VerseTranslation('zero one two three four five', 'to review')
					])
				)
			}));

			if (mode === 'automatic') {
				expect(await splitSubtitleClipLocally(clip, 1, project)).not.toBeNull();
			} else {
				expect(
					await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition, {
						forceExactCursor: mode === 'exact cursor'
					})
				).toBe(true);
			}

			expect(getProjectSession(project).history.canUndo).toBe(true);
			expect(track.clips).toHaveLength(2);
			const right = track.clips[1] as SubtitleClip;

			const rightEn = right.translations.en as VerseTranslation;
			expect(rightEn.getNormalizedWbwRanges(2)).toEqual([
				{ arabicWordIndex: 0, startUnitIndex: 2, endUnitIndex: 2 }
			]);
			expect
				.soft(clip.arabicInlineStyleRuns)
				.toMatchObject([{ startWordIndex: 0, endWordIndex: 0, color: '#123456' }]);
			expect(right.arabicInlineStyleRuns).toMatchObject([
				{ startWordIndex: 1, endWordIndex: 1, color: '#abcdef' }
			]);
		}
	);

	it.each(['word boundary', 'exact cursor', 'unaligned', 'automatic'])(
		'preserves each parent range and requests review on both sides: %s',
		async (mode) => {
			const verse = new Verse(1, [
				new Word('a', 'a', 'one'),
				new Word('b', 'b', 'two'),
				new Word('c', 'c', 'three'),
				new Word('d', 'd', 'four')
			]);
			const translations = Object.fromEntries(
				[...COMPLETE_TRANSLATION_STATUSES, 'to review' as const].map((status, index) => {
					const translation = new VerseTranslation('zero one two three four five', status);
					translation.startWordIndex = (index % 2) + 1;
					translation.endWordIndex = 3;
					return [status, translation];
				})
			);
			const clip = new SubtitleClip(0, 4000, 1, 1, 0, 3, 'a b c d', [], true, true, translations);
			const parentTranslations = Object.entries(translations);
			if (mode !== 'unaligned') {
				clip.alignmentMetadata = {
					source: 'local',
					segment: 0,
					refFrom: '1:1:1',
					refTo: '1:1:4',
					matchedText: clip.text,
					timeFrom: 0,
					timeTo: 4,
					words: verse.words.map((_, index) => ({
						location: `1:1:${index + 1}`,
						start: index,
						end: index + 1
					}))
				};
			}
			const track = new SubtitleTrack();
			track.clips = [clip];
			vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
			const project = new Project(
				new ProjectDetail('Split', 'test'),
				new ProjectContent(new Timeline([track]))
			);
			const styles = new StylesData('arabic');
			styles.overrideKeyframes[clip.id] = {
				opacity: [
					{ time: 0, value: 0 },
					{ time: 4000, value: 100 }
				]
			};
			project.content.videoStyle.styles.push(styles);
			globalState.currentProject = project;
			project.projectEditorState.timeline.cursorPosition = 2000;
			vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
			vi.spyOn(track, 'getSubtitlesProperties').mockImplementation(async () => ({
				isFullVerse: false,
				isLastWordsOfVerse: false,
				translations: Object.fromEntries(
					Object.keys(translations).map((key) => [
						key,
						new VerseTranslation('zero one two three four five', 'to review')
					])
				)
			}));

			if (mode === 'automatic') {
				expect(await splitSubtitleClipLocally(clip, 1, project)).not.toBeNull();
			} else {
				expect(
					await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition, {
						forceExactCursor: mode === 'exact cursor'
					})
				).toBe(true);
			}

			expect(getProjectSession(project).history.canUndo).toBe(true);
			expect(track.clips).toHaveLength(2);
			const right = track.clips[1] as SubtitleClip;
			const boundary = { time: right.startTime, value: right.startTime / 40 };
			expect(styles.overrideKeyframes[clip.id].opacity?.at(-1)).toEqual(boundary);
			expect(styles.overrideKeyframes[right.id].opacity?.[0]).toEqual(boundary);
			for (const [edition, parent] of parentTranslations) {
				for (const child of [clip, right]) {
					expect(child.translations[edition]).toMatchObject({
						text: parent.text,
						startWordIndex: parent.startWordIndex,
						endWordIndex: parent.endWordIndex,
						status: 'to review'
					});
					expect(child.translations[edition]).not.toBe(parent);
				}
				expect(clip.translations[edition]).not.toBe(right.translations[edition]);
			}
		}
	);
});
