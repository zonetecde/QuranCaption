import { importStyles } from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/importActions';
import { selectSubtitle, selectVideo } from '$lib/editor/selection/selection';
import { addToEditorTimeline } from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/insertMedia';
import { VideoStyleSchemaService } from '$lib/classes/styles/VideoStyleSchemaService';
import {
	handleRemoveSelectedSubtitles,
	handleRemoveSubtitleAtCursor,
	handleSplitSubtitle
} from '$lib/components/projectEditor/timeline/timelineActions';
import {
	enterManualWordByWordEdit,
	exitManualWordByWordEdit
} from '$lib/services/translations/WbwHelper';
import {
	addSubtitlePreset,
	applySubtitlePreset,
	markSubtitleStart,
	removeSubtitles,
	setSubtitleBoundary
} from '$lib/services/subtitles/SubtitleActions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import {
	canPasteTimelineAsset,
	editTimelineAsset,
	pasteTimelineAsset,
	selectTimelineClip,
	selectedClipIds,
	timelineAssetSelection
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Asset } from '$lib/classes/media/Asset.svelte';
import {
	AssetClip,
	SubtitleClip,
	CustomImageClip,
	CustomTextClip,
	PredefinedSubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { Duration } from '$lib/classes/timeline/Duration';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import * as segmentationAudio from '$lib/services/segmentation/audio';
import * as segmentationReview from '$lib/services/segmentation/review';
import {
	getAutoRealignStatus,
	scheduleWbwRealign
} from '$lib/services/segmentation/auto-realign.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { invoke } from '@tauri-apps/api/core';
import ModalManager from '$lib/components/modals/ModalManager';
import { loadAllLocales } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import {
	getOverlayLayerOrder,
	ensureOverlayLayerOrder,
	getOverlayLayerZIndex,
	moveOverlayLayer,
	setOverlayLayerPosition
} from '$lib/services/styles/OverlayLayerService';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));

/**
 * Crée un projet minimal pour tester l'historique sans charger les JSON de styles.
 *
 * @returns {Project} Projet prêt à être modifié.
 */
function createHistoryTestProject(): Project {
	const videoStyle = new VideoStyle();
	videoStyle.styles = [
		new StylesData('arabic', [
			new Category({
				id: 'text',
				styles: [new Style({ id: 'font-size', value: 90, valueType: 'number' })]
			})
		])
	];

	const content = new ProjectContent(
		new Timeline([new SubtitleTrack()]),
		[],
		undefined,
		videoStyle
	);
	return new Project(new ProjectDetail('Undo test', 'reciter'), content);
}

/**
 * Creates a minimal project containing an asset track for split history tests.
 *
 * @param {AssetTrack} assetTrack Track containing the asset clip.
 * @returns {Project} Project ready for asset clip mutations.
 */
function createAssetSplitTestProject(assetTrack: AssetTrack): Project {
	const videoStyle = new VideoStyle();
	videoStyle.styles = [
		new StylesData('arabic', [
			new Category({
				id: 'text',
				styles: [new Style({ id: 'font-size', value: 90, valueType: 'number' })]
			})
		])
	];

	return new Project(
		new ProjectDetail('Asset split test', 'reciter'),
		new ProjectContent(new Timeline([assetTrack, new SubtitleTrack()]), [], undefined, videoStyle)
	);
}

describe('Quran subtitle word boundary resizing', () => {
	let left: SubtitleClip;
	let right: SubtitleClip;
	let track: SubtitleTrack;

	beforeEach(() => {
		initializeClassRegistry();
		globalState.currentProject = createHistoryTestProject();
		globalState.currentProject.content.timeline.tracks.push(new AssetTrack(TrackType.Audio));
		const verse = new Verse(
			7,
			['one', 'two', 'three', 'four', 'five'].map(
				(word) => new Word(word, word, `translation-${word}`)
			)
		);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
		left = new SubtitleClip(
			1000,
			2999,
			1,
			7,
			0,
			1,
			'one two',
			['translation-one', 'translation-two'],
			false,
			false
		);
		right = new SubtitleClip(
			3000,
			5999,
			1,
			7,
			2,
			4,
			'three four five',
			['translation-three', 'translation-four', 'translation-five'],
			false,
			true
		);
		for (const clip of [left, right]) {
			clip.alignmentMetadata = {
				source: 'local',
				segment: 1,
				refFrom: `1:7:${clip.startWordIndex + 1}`,
				refTo: `1:7:${clip.endWordIndex + 1}`,
				matchedText: clip.text,
				timeFrom: clip.startTime / 1000,
				timeTo: clip.endTime / 1000,
				words: clip.text.split(' ').map((word, index) => ({
					word,
					location: `1:7:${clip.startWordIndex + index + 1}`,
					start: index,
					end: index === clip.endWordIndex - clip.startWordIndex ? clip.duration / 1000 : index + 1
				}))
			};
		}
		track = globalState.getRecitationTrack;
		track.clips = [left, right];
		ProjectHistoryManager.resetForCurrentProject();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		ProjectHistoryManager.clear();
	});

	it('undoes export ranges separately from the last edit and keeps the editor zoom', () => {
		const settings = globalState.getExportState;
		ProjectHistoryManager.track('edit', () => (left.text = 'updated'));
		ProjectHistoryManager.track('range', () => {
			settings.skipRanges.push({ startTime: 50, endTime: 150 });
			settings.videoStartTime = 100;
		});
		globalState.getTimelineState.zoom = 120;
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(settings.skipRanges).toHaveLength(0);
		expect(settings.videoStartTime).toBe(0);
		expect(left.text).toBe('updated');
		expect(globalState.getTimelineState.zoom).toBe(120);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(settings.skipRanges[0].endTime).toBe(150);
	});

	it('does not send a local clip to cloud MFA after resizing', () => {
		const audio = vi.spyOn(segmentationAudio, 'getAutoSegmentationAudioClips');
		scheduleWbwRealign([left, right], { reason: 'drag' });
		expect(audio).not.toHaveBeenCalled();
		expect(getAutoRealignStatus(left)).toBe('idle');
	});

	/** Prépare deux clips éligibles sans lire d'audio sur disque. @returns {void} */
	function prepareCloudRealignment(): void {
		vi.useFakeTimers();
		vi.spyOn(segmentationAudio, 'getAutoSegmentationAudioClips').mockReturnValue([
			{
				filePath: 'test.wav',
				fileName: 'test.wav',
				startMs: 0,
				endMs: 6000,
				sourceStartMs: 0
			}
		]);
		left.alignmentMetadata!.source = 'api';
		right.alignmentMetadata!.source = 'api';
	}

	it.each(['undo', 'redo', 'reset'] as const)(
		'discards a scheduled realignment after %s before the timer fires',
		async (action) => {
			prepareCloudRealignment();
			const compute = vi
				.spyOn(segmentationReview, 'computeWbwTimestampsForClipsSliced')
				.mockResolvedValue({ enriched: 0, total: 0 });
			ProjectHistoryManager.track('edit', () => {
				left.text = 'changed';
				scheduleWbwRealign([left], { reason: 'text' });
			});
			expect(getAutoRealignStatus(left)).toBe('computing');
			if (action === 'reset') ProjectHistoryManager.resetForCurrentProject();
			else {
				expect(ProjectHistoryManager.undo()).toBe(true);
				if (action === 'redo') expect(ProjectHistoryManager.redo()).toBe(true);
			}
			await vi.advanceTimersByTimeAsync(300);
			expect(compute).not.toHaveBeenCalled();
			expect(getAutoRealignStatus(left)).toBe('idle');
			if (action === 'undo') expect(ProjectHistoryManager.redo()).toBe(true);
		}
	);

	it('merges current requests inside a gesture and excludes a manually edited clip', async () => {
		prepareCloudRealignment();
		const compute = vi
			.spyOn(segmentationReview, 'computeWbwTimestampsForClipsSliced')
			.mockResolvedValue({ enriched: 0, total: 1 });
		ProjectHistoryManager.track('edit', () => {
			left.text = 'changed';
			scheduleWbwRealign([left, right], { reason: 'drag' });
			scheduleWbwRealign([left], { reason: 'text' });
		});
		ProjectHistoryManager.ignore(() => (right.wbwTimestampsManuallyEdited = true));
		await vi.advanceTimersByTimeAsync(300);
		expect(compute).toHaveBeenCalledTimes(1);
		expect(compute.mock.calls[0][0]).toEqual([left]);
		expect(getAutoRealignStatus(right)).toBe('idle');
	});

	it('keeps pending clips from another project out of a request with reused ids', async () => {
		prepareCloudRealignment();
		const compute = vi
			.spyOn(segmentationReview, 'computeWbwTimestampsForClipsSliced')
			.mockResolvedValue({ enriched: 0, total: 1 });
		scheduleWbwRealign([left, right], { reason: 'drag' });
		globalState.currentProject = createHistoryTestProject();
		globalState.getSubtitleTrack.clips = [left, right].map((clip) =>
			SubtitleClip.fromJSON<SubtitleClip>(clip.toJSON())
		);
		ProjectHistoryManager.resetForCurrentProject();
		const current = globalState.getSubtitleTrack.clips[0] as SubtitleClip;
		expect(current.id).toBe(left.id);
		expect(getAutoRealignStatus(current)).toBe('idle');
		scheduleWbwRealign([current], { reason: 'shortcut' });
		await vi.advanceTimersByTimeAsync(300);
		expect(compute).toHaveBeenCalledTimes(1);
		expect(compute.mock.calls[0][0]).toEqual([current]);
		expect(getAutoRealignStatus(right)).toBe('idle');
	});

	it.each([false, true])(
		'cancels an older automatic realignment before word transfer (already running: %s)',
		async (running) => {
			prepareCloudRealignment();
			let resolve!: (value: { enriched: number; total: number }) => void;
			const calculation = new Promise<{ enriched: number; total: number }>((done) => {
				resolve = done;
			});
			const compute = vi
				.spyOn(segmentationReview, 'computeWbwTimestampsForClipsSliced')
				.mockReturnValue(calculation);
			scheduleWbwRealign([left, right], { reason: 'drag' });
			expect(getAutoRealignStatus(left)).toBe('computing');
			if (running) await vi.advanceTimersByTimeAsync(300);
			expect(track.createWordBoundaryResize(left.id, 'end')).not.toBeNull();
			expect(getAutoRealignStatus(left)).toBe('idle');
			expect(getAutoRealignStatus(right)).toBe('idle');
			if (running) {
				expect(compute.mock.calls[0][1].shouldCommit!(left)).toBe(false);
				expect(compute.mock.calls[0][1].shouldCommit!(right)).toBe(false);
			} else expect(vi.getTimerCount()).toBe(0);
			resolve({ enriched: 0, total: 2 });
			await vi.advanceTimersByTimeAsync(0);
		}
	);

	it.each(['start', 'end'] as const)(
		'transfers whole words from the %s edge and supports one-step undo/redo',
		async (edge) => {
			const resize = track.createWordBoundaryResize(edge === 'start' ? right.id : left.id, edge)!;
			ProjectHistoryManager.begin('resize subtitle');
			expect(await resize(3200)).toBe(false);
			expect(await resize(4000)).toBe(true);
			expect([left.text, right.text]).toEqual(['one two three', 'four five']);
			expect([left.endTime, right.startTime]).toEqual([3999, 4000]);
			expect([left.endWordIndex, right.startWordIndex]).toEqual([2, 3]);
			expect(left.wbwTranslation).toEqual([
				'translation-one',
				'translation-two',
				'translation-three'
			]);
			expect(right.alignmentMetadata?.words[0]).toMatchObject({
				location: '1:7:4',
				start: 0,
				end: 1
			});
			expect(right.alignmentMetadata!.timeFrom + right.alignmentMetadata!.words[1].start).toBe(5);
			expect([left.isFullVerse, left.isLastWordsOfVerse, right.isLastWordsOfVerse]).toEqual([
				false,
				false,
				true
			]);
			expect(await resize(2000)).toBe(true);
			expect([left.text, right.text]).toEqual(['one', 'two three four five']);
			expect([left.endTime, right.startTime]).toEqual([1999, 2000]);
			expect(await resize(3000)).toBe(true);
			expect([left.text, right.text]).toEqual(['one two', 'three four five']);
			expect([left.endTime, right.startTime]).toEqual([2999, 3000]);
			expect(await resize(100000)).toBe(true);
			expect([left.text, right.text]).toEqual(['one two three four', 'five']);
			expect(
				globalState.currentProject!.content.segmentationContext.alignedSegments[1]
			).toMatchObject({
				clipId: right.id,
				refFrom: '1:7:5',
				startMs: 5000
			});
			ProjectHistoryManager.commit();
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({
				text: 'one two',
				endWordIndex: 1,
				endTime: 2999
			});
			expect(ProjectHistoryManager.undo()).toBe(false);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips[1]).toMatchObject({
				text: 'five',
				startWordIndex: 4,
				startTime: 5000
			});
		}
	);

	it.each(['start', 'end'] as const)(
		'retimes both clips and restores translations at the %s edge',
		async (edge) => {
			left.translations.en = new VerseTranslation('original translation', 'reviewed');
			const end = edge === 'start' ? 3499 : 2499;
			globalState.getTimelineState.cursorPosition = edge === 'start' ? end + 1 : end;
			await setSubtitleBoundary(edge);
			expect(left.endTime).toBe(end);
			expect(right.startTime).toBe(end + 1);
			expect(left.alignmentMetadata?.timeTo).toBe(end / 1000);
			expect(left.alignmentMetadata?.words.at(-1)?.end).toBeCloseTo(left.duration / 1000);
			expect(right.alignmentMetadata?.timeFrom).toBe((end + 1) / 1000);
			expect(right.alignmentMetadata?.words[1].start).toBeCloseTo((4000 - end - 1) / 1000);
			expect(left.translations.en.text).toBe('original translation');
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({
				endTime: 2999,
				alignmentMetadata: { timeTo: 2.999 },
				translations: { en: { text: 'original translation' } }
			});
			expect(globalState.getSubtitleTrack.clips[1].startTime).toBe(3000);
			expect(ProjectHistoryManager.undo()).toBe(false);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips[1]).toMatchObject({
				startTime: end + 1,
				alignmentMetadata: { timeFrom: (end + 1) / 1000 }
			});
		}
	);

	it('extends only the corresponding outer edge and leaves internal gaps intact', async () => {
		right.setStartTimeSilently(3500);
		ProjectHistoryManager.resetForCurrentProject();
		globalState.getTimelineState.cursorPosition = 3200;
		await setSubtitleBoundary('start');
		await setSubtitleBoundary('end');
		globalState.getTimelineState.cursorPosition = 500;
		await setSubtitleBoundary('end');
		await setSubtitleBoundary('start', true);
		expect(ProjectHistoryManager.undo()).toBe(false);
		await setSubtitleBoundary('start');
		globalState.getTimelineState.cursorPosition = 6500;
		await setSubtitleBoundary('start');
		await setSubtitleBoundary('end');
		expect([left.startTime, left.endTime, right.startTime, right.endTime]).toEqual([
			500, 2999, 3500, 6500
		]);
	});

	it('keeps strict cursor and drag limits without partial edits', async () => {
		globalState.getTimelineState.cursorPosition = 1050;
		await setSubtitleBoundary('end');
		globalState.getTimelineState.cursorPosition = 5949;
		await setSubtitleBoundary('start');
		expect(track.resizeBoundary(right, 'start', 1100, 'drag')).toBe(false);
		expect(track.resizeBoundary(left, 'end', 1099, 'drag')).toBe(false);
		expect(track.resizeBoundary(left, 'end', 5899, 'drag')).toBe(false);
		expect(track.resizeBoundary(left, 'end', 2999, 'drag')).toBe(false);
		expect(ProjectHistoryManager.undo()).toBe(false);
		expect(track.resizeBoundary(right, 'start', 1101, 'drag')).toBe(true);
		expect(left.duration).toBe(100);
		expect(left.alignmentMetadata?.timeTo).toBe(1.1);
		expect(ProjectHistoryManager.undo()).toBe(true);
		globalState.getTimelineState.cursorPosition = 1051;
		await setSubtitleBoundary('end');
		expect(globalState.getSubtitleTrack.clips[0].duration).toBe(51);
	});

	it('edits only the word boundary during manual WBW editing', async () => {
		try {
			expect(await enterManualWordByWordEdit(left)).toBe(true);
			globalState.getTimelineState.cursorPosition = 1700;
			await setSubtitleBoundary('end', true);
			expect(globalState.shared.wbwEdit.draftWords[0].end).toBeCloseTo(0.7);
			expect(globalState.shared.wbwEdit.draftWords[1].start).toBeCloseTo(0.7);
			expect([left.endTime, right.startTime]).toEqual([2999, 3000]);
		} finally {
			exitManualWordByWordEdit(true);
		}
	});

	it('routes a transfer to the word boundary without a plain resize fallback', async () => {
		globalState.getTimelineState.cursorPosition = 2000;
		await setSubtitleBoundary('start', true);
		expect(ProjectHistoryManager.undo()).toBe(false);
		await setSubtitleBoundary('end', true);
		expect([left.text, right.text]).toEqual(['one', 'two three four five']);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it.each([false, true])(
		'splits at the requested time and queues the right clip (exact: %s)',
		async (exact) => {
			globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
			left.translations.en = new VerseTranslation('original translation', 'reviewed');
			selectSubtitle(globalState.currentProject!, left);
			globalState.getTimelineState.cursorPosition = 2150;
			await handleSplitSubtitle(exact);
			const cut = exact ? 2150 : 2000;
			expect(track.clips).toHaveLength(3);
			expect([left.endTime, track.clips[1].startTime]).toEqual([cut, cut]);
			expect(globalState.getStylesState.selectedSubtitles).toHaveLength(0);
			expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(left.id);
			expect(globalState.getSubtitlesEditorState.pendingSplitEditNextId).toBe(track.clips[1].id);
			for (const clip of track.clips.slice(0, 2)) {
				expect(clip).toMatchObject({
					translations: { en: { text: 'original translation', status: 'to review' } }
				});
			}
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips).toHaveLength(2);
			expect(ProjectHistoryManager.undo()).toBe(false);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.getSubtitleTrack.clips[1].startTime).toBe(cut);
		}
	);

	it('rejects a stale subtitle with the same id when deleting', () => {
		const copy = new PredefinedSubtitleClip(0, 1000, 'Basmala');
		copy.id = right.id;
		removeSubtitles(globalState.currentProject!, copy);
		expect(track.clips).toEqual([left, right]);
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('removes a selection in one transaction while leaving its space empty', () => {
		const following = new PredefinedSubtitleClip(6000, 6999, 'Basmala');
		track.clips.push(following);
		const selection = globalState.getStylesState;
		selection.selectedSubtitles = [left, right];
		handleRemoveSelectedSubtitles();
		expect(track.clips).toEqual([following]);
		expect(following.startTime).toBe(6000);
		expect(track.getCurrentClip(1500)).toBeNull();
		expect(globalState.getStylesState.selectedSubtitles).toHaveLength(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(3);
		expect(ProjectHistoryManager.undo()).toBe(false);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
	});

	it('removing the pending split part clears its reference without closing the other edit', () => {
		selectSubtitle(globalState.currentProject!, right);
		const editor = globalState.getSubtitlesEditorState;
		editor.editSubtitle = left;
		editor.pendingSplitEditNextId = right.id;
		removeSubtitles(globalState.currentProject!, right);
		expect(editor.editSubtitle?.id).toBe(left.id);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect(globalState.getStylesState.selectedSubtitles).toHaveLength(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips[1].id).toBe(right.id);
	});

	it('replaces a split half with one undoable preset and advances to the other half', () => {
		const editor = globalState.getSubtitlesEditorState;
		editor.editSubtitle = left;
		editor.pendingSplitEditNextId = right.id;
		applySubtitlePreset(left, 'Basmala');
		expect(track.clips[0]).toMatchObject({ predefinedSubtitleType: 'Basmala', id: left.id });
		expect(editor.editSubtitle?.id).toBe(right.id);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({
			id: left.id,
			text: left.text,
			alignmentMetadata: left.alignmentMetadata
		});
		expect(ProjectHistoryManager.undo()).toBe(false);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({
			predefinedSubtitleType: 'Basmala',
			id: left.id
		});
	});

	it('uses the marked start to add a preset inside a gap and removes it without shifting a neighbor', () => {
		right.setStartTimeSilently(4500);
		globalState.getTimelineState.cursorPosition = 3250;
		expect(markSubtitleStart()).toBe(true);
		expect(track.clips).toHaveLength(2);
		globalState.getTimelineState.cursorPosition = 4000;
		expect(addSubtitlePreset('Basmala')).toBe(true);
		expect(track.clips[1]).toMatchObject({
			predefinedSubtitleType: 'Basmala',
			startTime: 3250,
			endTime: 4000
		});
		expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBeNull();
		expect(track.getCurrentClip(3100)).toBeNull();
		globalState.getTimelineState.cursorPosition = 3600;
		handleRemoveSubtitleAtCursor();
		expect(right.startTime).toBe(4500);
		expect(track.getCurrentClip(3600)).toBeNull();
	});

	it('accepts a marked start at a previous subtitle’s exclusive end and adds a Quran verse up to the next subtitle', async () => {
		right.setStartTimeSilently(4500);
		const editor = globalState.getSubtitlesEditorState;
		globalState.getTimelineState.cursorPosition = left.endTime;
		expect(markSubtitleStart()).toBe(true);
		const verse = await Quran.getVerse(left.surah, left.verse);
		expect(verse).toBeTruthy();
		expect(
			await track.addSubtitle(
				verse!,
				0,
				0,
				left.surah,
				right.startTime,
				editor.markedSubtitleStart!
			)
		).toBe(true);
		expect(track.clips[1]).toMatchObject({ startTime: left.endTime, endTime: right.startTime });
		expect(track.getCurrentClip(left.endTime)).toBe(track.clips[1]);
		expect(track.getCurrentClip(right.startTime)).toBe(right);
		expect(track.getCurrentClip(right.endTime)).toBeNull();
	});

	it('lets one clip grow into an internal gap without moving the next subtitle', () => {
		right.setStartTimeSilently(3500);
		expect(track.resizeBoundary(left, 'end', 3200, 'drag')).toBe(true);
		expect(track.resizeBoundary(left, 'end', 3501, 'drag')).toBe(false);
		expect([left.endTime, right.startTime]).toEqual([3200, 3500]);
		expect(track.getCurrentClip(3350)).toBeNull();
		expect(track.resizeBoundary(left, 'end', 3500, 'drag')).toBe(true);
		expect(right.startTime).toBe(3500);
		expect(track.resizeBoundary(left, 'end', 3500, 'drag')).toBe(false);
	});

	it('tracks a single shortcut transfer without an outer drag transaction', async () => {
		expect(await track.createWordBoundaryResize(left.id, 'end')!(2000)).toBe(true);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips[0]).toMatchObject({
			text: 'one two',
			endWordIndex: 1
		});
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('requires consecutive ranges of the same verse, a right WBW alignment and direct neighbors', () => {
		expect(track.createWordBoundaryResize(left.id, 'start')).toBeNull();
		expect(track.createWordBoundaryResize(right.id, 'end')).toBeNull();
		right.verse = 2;
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
		right.verse = 7;
		right.startWordIndex = 3;
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
		right.startWordIndex = 2;
		const metadata = right.alignmentMetadata;
		right.alignmentMetadata = null;
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
		right.alignmentMetadata = metadata;
		right.setStartTimeSilently(3100);
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
	});

	it('rejects incomplete or non-finite word timestamps', () => {
		right.alignmentMetadata!.words[1].start = NaN;
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
		right.alignmentMetadata!.words.shift();
		expect(track.createWordBoundaryResize(left.id, 'end')).toBeNull();
	});

	it('can absorb timed words into an untimed left clip without inventing its alignment', async () => {
		left.alignmentMetadata = null;
		const resize = track.createWordBoundaryResize(left.id, 'end')!;
		expect(await resize(4000)).toBe(true);
		expect(left.text).toBe('one two three');
		expect(left.alignmentMetadata).toBeNull();
		expect(await resize(1000)).toBe(true);
		expect(left.text).toBe('one two');
	});

	it('refreshes translations and restores the original manual translation on returning to the original boundary', async () => {
		left.translations.english = new VerseTranslation('manually trimmed', 'to review');
		const draft = globalState.getProjectTranslation.prepareClipTranslations();
		vi.spyOn(globalState.getProjectTranslation, 'prepareClipTranslations').mockReturnValue(draft);
		vi.spyOn(draft, 'getTranslations').mockResolvedValue({
			english: new VerseTranslation('full verse', 'to review')
		});
		const resize = track.createWordBoundaryResize(left.id, 'end')!;
		expect(await resize(4000)).toBe(true);
		expect(left.translations.english.text).toBe('full verse');
		expect(await resize(3000)).toBe(true);
		expect(left.translations.english.text).toBe('manually trimmed');
	});

	it('cancels pending transfers and applies only the latest mouse position', async () => {
		const resize = track.createWordBoundaryResize(left.id, 'end')!;
		const pending = resize(4000);
		await resize(null);
		expect(await pending).toBe(false);
		expect(left.text).toBe('one two');
		const outdated = resize(4000);
		expect(await resize(5000)).toBe(true);
		expect(await outdated).toBe(false);
		expect([left.text, right.text]).toEqual(['one two three four', 'five']);
	});

	it('does not apply a pending transfer after switching projects', async () => {
		const pending = track.createWordBoundaryResize(left.id, 'end')!(4000);
		globalState.currentProject = createHistoryTestProject();
		expect(await pending).toBe(false);
		expect(left.text).toBe('one two');
	});
});

describe('asset insertion at the cursor', () => {
	let asset: Asset;
	const originalProject = globalState.currentProject;

	beforeEach(() => {
		initializeClassRegistry();
		loadAllLocales();
		setLocale('en');
		globalState.currentProject = createAssetSplitTestProject(new AssetTrack(TrackType.Video));
		globalState.currentProject.content.timeline.tracks.push(new AssetTrack(TrackType.Audio));
		asset = new Asset();
		asset.id = 42;
		asset.type = AssetType.Video;
		asset.duration = new Duration(2000);
		globalState.currentProject.content.assets.push(asset);
		ProjectHistoryManager.resetForCurrentProject();
		vi.mocked(invoke).mockResolvedValue({ width: 0, height: 0 });
		vi.spyOn(ModalManager, 'errorModal').mockResolvedValue(undefined);
	});

	afterEach(() => {
		ProjectHistoryManager.clear();
		globalState.currentProject = originalProject;
		vi.restoreAllMocks();
	});

	it.each([undefined, 0, 12000])(
		'adds video and audio at %s with a single undo/redo',
		async (at) => {
			await addToEditorTimeline(
				globalState.currentProject!,
				[{ asset, asVideo: true, asAudio: true }],
				at
			);
			const startTime = at ?? 0;
			for (const track of [globalState.getVideoTrack, globalState.getAudioTrack]) {
				expect(track.clips).toHaveLength(1);
				expect(track.clips[0]).toMatchObject({ startTime, endTime: startTime + 2000, assetId: 42 });
			}
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getVideoTrack.clips).toHaveLength(0);
			expect(globalState.getAudioTrack.clips).toHaveLength(0);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.getVideoTrack.clips[0].startTime).toBe(startTime);
			expect(globalState.getAudioTrack.clips[0].startTime).toBe(startTime);
		}
	);

	it('inserts into a gap without moving existing clips and keeps chronological order', async () => {
		globalState.getVideoTrack.clips = [new AssetClip(0, 1000, 1), new AssetClip(9000, 11000, 2)];
		await addToEditorTimeline(
			globalState.currentProject!,
			[{ asset, asVideo: true, asAudio: false }],
			4000
		);
		expect(globalState.getVideoTrack.clips.map((clip) => [clip.startTime, clip.endTime])).toEqual([
			[0, 1000],
			[4000, 6000],
			[9000, 11000]
		]);
	});

	it.each([1000, 2000, 3500, 4000])(
		'rejects an overlapping insertion at %i without adding either stream',
		async (startTime) => {
			globalState.getAudioTrack.clips = [new AssetClip(3000, 4000, 1)];
			await addToEditorTimeline(
				globalState.currentProject!,
				[{ asset, asVideo: true, asAudio: true }],
				startTime
			);
			expect(globalState.getVideoTrack.clips).toHaveLength(0);
			expect(globalState.getAudioTrack.clips).toHaveLength(1);
			expect(ModalManager.errorModal).toHaveBeenCalled();
		}
	);

	it('rejects insertion after a looped clip', async () => {
		const clip = new AssetClip(0, 1000, 1);
		clip.loopUntilAudioEnd = true;
		globalState.getVideoTrack.clips = [clip];
		await addToEditorTimeline(
			globalState.currentProject!,
			[{ asset, asVideo: true, asAudio: false }],
			4000
		);
		expect(globalState.getVideoTrack.clips).toHaveLength(1);
		expect(ModalManager.errorModal).toHaveBeenCalled();
	});

	it('does not insert a foreign asset or resume an old probe on reopening the same project', async () => {
		const project = globalState.currentProject!;
		const detached = new Asset();
		detached.id = asset.id;
		detached.type = AssetType.Video;
		detached.duration = asset.duration;
		await addToEditorTimeline(project, [{ asset: detached, asVideo: true, asAudio: false }]);
		expect(globalState.getVideoTrack.clips).toHaveLength(0);
		const pending = addToEditorTimeline(project, [{ asset, asVideo: true, asAudio: true }]);
		globalState.currentProject = null;
		globalState.currentProject = project;
		await pending;
		expect(globalState.getVideoTrack.clips).toHaveLength(0);
		expect(globalState.getAudioTrack.clips).toHaveLength(0);
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('does not overwrite a newer media probe when the old path resolves last', async () => {
		let finish!: (value: number) => void;
		vi.mocked(invoke)
			.mockReturnValueOnce(
				new Promise<number>((resolve) => {
					finish = resolve;
				})
			)
			.mockResolvedValueOnce(3200)
			.mockResolvedValueOnce(0);
		const audio = new Asset('first.mp3');
		const old = audio.ensureDurationLoaded();
		audio.updateFilePath('second.mp3');
		await audio.ensureDurationLoaded();
		finish(1000);
		await old;
		expect(audio.duration.ms).toBe(3200);
	});

	it('keeps manual edits while a selected video is being probed and appends the batch in one undo', async () => {
		const project = globalState.currentProject!;
		const selection = [
			{ asset, asAudio: true, asVideo: true },
			{ asset, asAudio: true, asVideo: false }
		];
		const pending = addToEditorTimeline(project, selection);
		ProjectHistoryManager.track('manual', () => {
			project.detail.name = 'Manual';
		});
		await pending;
		expect(globalState.getVideoTrack.clips).toHaveLength(0);
		expect(globalState.getAudioTrack.clips).toHaveLength(0);
		await addToEditorTimeline(project, selection);
		expect(globalState.getVideoTrack.clips).toHaveLength(1);
		expect(globalState.getAudioTrack.clips).toHaveLength(2);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getVideoTrack.clips).toHaveLength(0);
		expect(globalState.getAudioTrack.clips).toHaveLength(0);
		expect(project.detail.name).toBe('Manual');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(project.detail.name).toBe('Asset split test');
	});

	it('links only the newly added streams with their own offsets and skips silent audio', async () => {
		asset.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 2000 },
			{ type: 'audio', startMs: 80, durationMs: 1920 }
		];
		await addToEditorTimeline(globalState.currentProject!, [
			{ asset, asVideo: true, asAudio: true }
		]);
		const sound = globalState.getAudioTrack.clips[0];
		expect(sound).toMatchObject({
			startTime: 80,
			sourceStartTime: 80,
			endTime: 2000,
			streamPair: true
		});
		expect(sound.linkId).toBe(globalState.getVideoTrack.clips[0].linkId);
		asset.metadata.timelineStreams = [{ type: 'video', startMs: 0, durationMs: 2000 }];
		await addToEditorTimeline(globalState.currentProject!, [
			{ asset, asVideo: true, asAudio: true }
		]);
		expect(globalState.getAudioTrack.clips).toHaveLength(1);
		expect(globalState.getVideoTrack.clips[1].linkId).toBeNull();
	});

	it('keeps normal additions at the end of the track', async () => {
		globalState.getVideoTrack.clips = [new AssetClip(0, 1000, 1)];
		await addToEditorTimeline(globalState.currentProject!, [
			{ asset, asVideo: true, asAudio: false }
		]);
		expect(globalState.getVideoTrack.clips[1]).toMatchObject({ startTime: 1001, endTime: 3001 });
	});
});

describe('ProjectHistoryManager', () => {
	beforeEach(() => {
		initializeClassRegistry();
		globalState.currentProject = createHistoryTestProject();
		ProjectHistoryManager.resetForCurrentProject();
	});

	it('undoes and redoes every group of a bulk subtitle merge in one step', () => {
		const track = globalState.getSubtitleTrack;
		track.clips = [
			new SubtitleClip(0, 999, 1, 1, 0, 0, 'one', [], false, false),
			new SubtitleClip(1000, 1999, 1, 1, 1, 1, 'two', [], false, true),
			new SubtitleClip(2000, 2999, 1, 2, 0, 0, 'three', [], false, false),
			new SubtitleClip(3000, 3999, 1, 2, 1, 1, 'four', [], false, true)
		];

		track.applyVisualMergeToAll('translation', false);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMergeMode)).toEqual(
			Array(4).fill('translation')
		);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMergeMode)).toEqual(
			Array(4).fill(null)
		);
		expect(ProjectHistoryManager.undo()).toBe(false);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMergeMode)).toEqual(
			Array(4).fill('translation')
		);
	});

	it('undoes and redoes a simple style change', () => {
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');

		styles.setStyle('font-size', 120);
		expect(styles.findStyle('font-size')?.value).toBe(120);

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value
		).toBe(90);

		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value
		).toBe(120);
	});

	it('undoes and redoes a composite text rotation through the shared style mutation', () => {
		const rotation = new Style({
			id: 'rotation',
			value: 0,
			valueType: 'number',
			css: 'rotate: {value}deg;'
		});
		const composite = new Style({
			id: 'surah-latin-text-style',
			valueType: 'composite',
			value: [rotation]
		});
		globalState.getVideoStyle.styles.push(
			new StylesData('global', [new Category({ id: 'surah-name', styles: [composite] })])
		);
		applyStyleMutation({
			videoStyle: globalState.getVideoStyle,
			style: rotation,
			target: composite.id,
			clipIds: [],
			value: -45,
			applyBaseValue: (value) => {
				rotation.value = value;
			}
		});
		expect(composite.generateCSSForComposite()).toContain('rotate: -45deg;');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(
			globalState.getStyle('global', 'surah-latin-text-style').generateCSSForComposite()
		).toContain('rotate: 0deg;');
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(
			globalState.getStyle('global', 'surah-latin-text-style').generateCSSForComposite()
		).toContain('rotate: -45deg;');
	});

	it('places Surah names behind Arabic and translations in both new and legacy projects', () => {
		const content = globalState.currentProject!.content;
		content.projectTranslation.addedTranslationEditions.push({ name: 'english' } as never);
		expect(content.overlayLayerOrder).toEqual([]);
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeLessThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
		expect(getOverlayLayerZIndex('arabic', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('surah-name', globalState.overlayOrder)
		);
		expect(getOverlayLayerZIndex('video-frame', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('verse-number', globalState.overlayOrder)
		);
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeLessThan(
			getOverlayLayerZIndex('english', globalState.overlayOrder)
		);
		const legacy = globalState.currentProject!.toJSON();
		delete (legacy.content as Record<string, unknown>).overlayLayerOrder;
		globalState.currentProject = Project.fromJSON(legacy) as Project;
		expect(globalState.currentProject.content.overlayLayerOrder).toEqual([]);
		expect(ensureOverlayLayerOrder(globalState.currentProject.content)).toBe(true);
		expect(globalState.currentProject.content.overlayLayerOrder).toContain('surah-name');
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeLessThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
		expect(getOverlayLayerZIndex('arabic', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('surah-name', globalState.overlayOrder)
		);
	});

	it('preserves explicit layer changes and restores the default order with undo and redo', () => {
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer(globalState.currentProject!.content, 'surah-name', -1, [
				'surah-name',
				'arabic'
			]);
		}
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual([]);
		expect(ProjectHistoryManager.undo()).toBe(false);
		moveOverlayLayer(globalState.currentProject!.content, 'surah-name', 1, [
			'surah-name',
			'arabic'
		]);
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
		expect(
			(Project.fromJSON(globalState.currentProject!.toJSON()) as Project).content.overlayLayerOrder
		).toEqual(globalState.currentProject!.content.overlayLayerOrder);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual([]);
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeLessThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
		expect(getOverlayLayerZIndex('arabic', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('surah-name', globalState.overlayOrder)
		);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(getOverlayLayerZIndex('surah-name', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
	});

	it('moves past hidden layers, ignores bounds, and adds new layers without retaining deleted IDs', () => {
		const content = globalState.currentProject!.content;
		const original = getOverlayLayerOrder(content);
		moveOverlayLayer(globalState.currentProject!.content, 'arabic', -1, ['arabic', 'verse-number']);
		expect(content.overlayLayerOrder).toEqual([]);
		moveOverlayLayer(globalState.currentProject!.content, 'arabic', 1, ['arabic', 'verse-number']);
		expect(getOverlayLayerZIndex('arabic', globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('verse-number', globalState.overlayOrder)
		);
		content.overlayLayerOrder = ['deleted', 'arabic', 'arabic'];
		expect(getOverlayLayerOrder(content)).toEqual([
			'arabic',
			...original.filter((id) => id !== 'arabic')
		]);
	});

	it('undoes and redoes the default Z initialization when importing a legacy preset', async () => {
		const videoStyle = globalState.getVideoStyle;
		globalState.currentProject!.content.overlayLayerOrder = ['arabic', 'surah-name'];
		const schema = vi
			.spyOn(VideoStyleSchemaService, 'load')
			.mockResolvedValue({ globalDefaults: [], subtitleDefaults: [], compositeDefaults: [] });
		try {
			await importStyles(globalState.currentProject!, {
				videoStyle: videoStyle.toJSON(),
				customClips: []
			});
		} finally {
			schema.mockRestore();
		}
		expect(globalState.currentProject!.content.overlayLayerOrder[0]).toBe('surah-name');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual(['arabic', 'surah-name']);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.currentProject!.content.overlayLayerOrder[0]).toBe('surah-name');
	});

	it('initializes missing project Z data above custom images without changing a saved order', () => {
		const content = globalState.currentProject!.content;
		const track = new CustomTextTrack();
		const image = new CustomImageClip(
			new Category({ id: 'image', styles: [new Style({ id: 'above-overlay', value: true })] })
		);
		track.clips.push(image);
		content.timeline.tracks.push(track);
		expect(ensureOverlayLayerOrder(content)).toBe(true);
		expect(content.overlayLayerOrder.indexOf(`custom:${image.id}`)).toBeLessThan(
			content.overlayLayerOrder.indexOf('surah-name')
		);
		expect(content.overlayLayerOrder.indexOf('surah-name')).toBeLessThan(
			content.overlayLayerOrder.indexOf('arabic')
		);
		moveOverlayLayer(globalState.currentProject!.content, 'surah-name', 1, [
			'surah-name',
			'arabic'
		]);
		const saved = [...content.overlayLayerOrder];
		expect(ensureOverlayLayerOrder(content)).toBe(false);
		expect(content.overlayLayerOrder).toEqual(saved);
	});

	it('keeps background images behind text until a layer move explicitly brings them above it', () => {
		const track = new CustomTextTrack();
		const image = new CustomImageClip(
			new Category({
				id: 'image',
				styles: [new Style({ id: 'above-overlay', value: false, valueType: 'boolean' })]
			})
		);
		track.clips.push(image);
		globalState.currentProject!.content.timeline.tracks.push(track);
		const imageId = `custom:${image.id}`;
		expect(getOverlayLayerOrder(globalState.currentProject!.content)[0]).toBe(imageId);
		moveOverlayLayer(globalState.currentProject!.content, imageId, -1, [imageId, 'arabic']);
		expect(image.category!.getStyle('above-overlay')!.value).toBe(false);
		moveOverlayLayer(globalState.currentProject!.content, imageId, 1, [imageId, 'arabic']);
		expect(image.category!.getStyle('above-overlay')!.value).toBe(true);
		expect(getOverlayLayerZIndex(imageId, globalState.overlayOrder)).toBeGreaterThan(
			getOverlayLayerZIndex('arabic', globalState.overlayOrder)
		);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(getOverlayLayerOrder(globalState.currentProject!.content)[0]).toBe(imageId);
	});

	it('sets a bounded layer position and undoes a multi-layer slider change in one step', () => {
		setOverlayLayerPosition(globalState.currentProject!.content, 'surah-name', 999);
		const content = globalState.currentProject!.content;
		expect(getOverlayLayerOrder(content).at(-1)).toBe('surah-name');
		const savedOrder = [...content.overlayLayerOrder];
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer(globalState.currentProject!.content, 'surah-name', 1, [
				'reciter-name',
				'surah-name'
			]);
			setOverlayLayerPosition(globalState.currentProject!.content, 'surah-name', 999);
		}
		expect(content.overlayLayerOrder).toEqual(savedOrder);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(getOverlayLayerOrder(globalState.currentProject!.content)[0]).toBe('surah-name');
		expect(ProjectHistoryManager.undo()).toBe(false);
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer(globalState.currentProject!.content, 'surah-name', -1, [
				'reciter-name',
				'surah-name'
			]);
			setOverlayLayerPosition(globalState.currentProject!.content, 'surah-name', -999);
		}
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('undoes and redoes a subtitle insertion and removal', () => {
		const subtitleTrack = globalState.getSubtitleTrack;
		subtitleTrack.clips.push(new SubtitleClip(0, 1000, 1, 1, 0, 0, 'text', [], true, true, {}));

		ProjectHistoryManager.track('remove test subtitle', () => {
			subtitleTrack.removeClip(subtitleTrack.clips[0].id);
		});
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		expect(globalState.getSubtitleTrack.clips[0]).toBeInstanceOf(SubtitleClip);

		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);
	});

	it('clears redo after a new action', () => {
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');

		styles.setStyle('font-size', 100);
		expect(ProjectHistoryManager.undo()).toBe(true);

		globalState.getVideoStyle.getStylesOfTarget('arabic').setStyle('font-size', 110);

		expect(ProjectHistoryManager.redo()).toBe(false);
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value
		).toBe(110);
	});

	it('groups several mutations in one transaction', () => {
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');

		ProjectHistoryManager.begin('batch style edit');
		styles.setStyle('font-size', 100);
		styles.setStyle('font-size', 130);
		ProjectHistoryManager.commit();

		expect(styles.findStyle('font-size')?.value).toBe(130);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(
			globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value
		).toBe(90);
	});

	it('splits asset clips with source offsets and supports undo/redo', () => {
		const assetTrack = new AssetTrack(TrackType.Audio);
		const originalClip = new AssetClip(500, 2500, 42);
		originalClip.sourceStartTime = 750;
		originalClip.showWaveform = true;
		assetTrack.clips = [originalClip];
		globalState.currentProject = createAssetSplitTestProject(assetTrack);
		ProjectHistoryManager.resetForCurrentProject();
		globalState.getTimelineState.cursorPosition = 1500;

		expect(
			assetTrack.splitAssetClip(originalClip.id, globalState.getTimelineState.cursorPosition)
		).toBe(true);
		expect(assetTrack.clips).toHaveLength(2);
		expect(assetTrack.clips[0]).toMatchObject({
			startTime: 500,
			endTime: 1500,
			duration: 1000
		});
		expect(assetTrack.clips[1]).toMatchObject({
			startTime: 1500,
			endTime: 2500,
			duration: 1000,
			sourceStartTime: 1750,
			showWaveform: true,
			assetId: 42
		});

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getAudioTrack.clips).toHaveLength(1);
		expect(globalState.getAudioTrack.clips[0]).toMatchObject({
			startTime: 500,
			endTime: 2500,
			sourceStartTime: 750
		});

		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getAudioTrack.clips).toHaveLength(2);
		expect(globalState.getAudioTrack.clips[1]).toMatchObject({
			startTime: 1500,
			sourceStartTime: 1750
		});
	});

	it('splits timed images at the cursor and keeps their zoom settings', () => {
		const assetTrack = new AssetTrack(TrackType.Video);
		const asset = new Asset();
		asset.type = AssetType.Image;
		const clip = new AssetClip(500, 2500, asset.id);
		clip.animateImageZoom = true;
		clip.imageZoomEnd = 2;
		assetTrack.clips = [clip];
		const project = createAssetSplitTestProject(assetTrack);
		project.content.assets.push(asset);
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		globalState.getTimelineState.cursorPosition = 1500;

		expect(assetTrack.splitAssetClip(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
			true
		);
		expect(assetTrack.clips).toMatchObject([
			{ startTime: 500, endTime: 1500, animateImageZoom: true, imageZoomEnd: 2 },
			{
				startTime: 1500,
				endTime: 2500,
				assetId: asset.id,
				sourceStartTime: 0,
				animateImageZoom: true,
				imageZoomEnd: 2
			}
		]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getVideoTrack.clips).toHaveLength(1);
	});

	it('moves an audio clip to the first gap that fits and restores its position on undo', () => {
		const track = new AssetTrack(TrackType.Audio);
		const clip = new AssetClip(4000, 4399, 42);
		clip.sourceStartTime = 750;
		clip.volumePercent = 160;
		const longClip = new AssetClip(0, 899, 1);
		const overlappingClip = new AssetClip(500, 700, 2);
		const middleClip = new AssetClip(1100, 1799, 3);
		const lastClip = new AssetClip(3000, 3999, 4);
		track.clips = [longClip, overlappingClip, middleClip, lastClip, clip];
		globalState.currentProject = createAssetSplitTestProject(track);
		ProjectHistoryManager.resetForCurrentProject();

		expect(track.moveAssetClipLeft(clip.id)).toBe(true);
		expect(track.clips.map(({ id, startTime }) => [id, startTime])).toEqual([
			[longClip.id, 0],
			[overlappingClip.id, 500],
			[middleClip.id, 1100],
			[clip.id, 1800],
			[lastClip.id, 3000]
		]);
		expect(clip).toMatchObject({
			endTime: 2199,
			duration: 399,
			sourceStartTime: 750,
			volumePercent: 160
		});
		expect(track.moveAssetClipLeft(clip.id)).toBe(false);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getAudioTrack.clips.at(-1)).toMatchObject({ id: clip.id, startTime: 4000 });
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getAudioTrack.clips[3]).toMatchObject({ id: clip.id, startTime: 1800 });
	});

	it('pastes on a free audio track when the original is occupied', () => {
		const track = new AssetTrack(TrackType.Audio);
		const asset = new Asset();
		const clip = new AssetClip(0, 2000, asset.id);
		clip.sourceStartTime = 1000;
		clip.volumePercent = 160;
		track.clips = [clip];
		const project = createAssetSplitTestProject(track);
		project.content.assets.push(asset);
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		timelineAssetSelection.current = {
			project,
			trackType: track.type,
			clipId: clip.id
		};
		globalState.getTimelineState.cursorPosition = 1500;

		expect(editTimelineAsset('copy')).toBe(true);
		expect(pasteTimelineAsset()).toBe(true);
		expect(track.clips).toEqual([clip]);
		const other = project.content.timeline.tracks.find(
			(t) => t !== track && t.type === TrackType.Audio
		)!;
		expect(other.clips[0]).toMatchObject({
			assetId: asset.id,
			startTime: 1500,
			endTime: 3500,
			sourceStartTime: 1000,
			volumePercent: 160
		});
		expect(other.clips[0].id).not.toBe(clip.id);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getAudioTrack.clips).toHaveLength(1);
	});

	it('cuts a video clip without moving its neighbor and only pastes into a large enough gap', () => {
		const track = new AssetTrack(TrackType.Video);
		const asset = new Asset();
		const clip = new AssetClip(0, 1000, asset.id);
		const next = new AssetClip(1500, 2500, asset.id);
		track.clips = [clip, next];
		const project = createAssetSplitTestProject(track);
		project.content.assets.push(asset);
		const styles = new StylesData('global');
		clip.curves.zoomX = [{ time: 350, value: 130 }];
		clip.adjustments.zoomY = 125;
		styles.overrides[clip.id] = { 'overlay-opacity': 0.5 };
		styles.overrideKeyframes[clip.id] = { 'overlay-opacity': [{ time: 350, value: 0.6 }] };
		project.content.videoStyle.styles.push(styles);
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();

		expect(editTimelineAsset('cut', track, clip.id)).toBe(true);
		expect(track.clips).toEqual([next]);
		expect(next.startTime).toBe(1500);
		expect(pasteTimelineAsset(1000)).toBe(true);
		expect(track.clips).toEqual([next]);
		expect(pasteTimelineAsset(3000)).toBe(true);
		expect(track.clips[1]).toMatchObject({ startTime: 3000, endTime: 4000 });
		const pastedId = track.clips[1].id;
		expect(track.clips[1]).toMatchObject({
			curves: { zoomX: [{ time: 350, value: 130 }] },
			adjustments: { zoomY: 125 }
		});
		expect(styles.overrides[pastedId]).toEqual({ 'overlay-opacity': 0.5 });
		expect(styles.overrideKeyframes[pastedId]).toEqual({
			'overlay-opacity': [{ time: 3350, value: 0.6 }]
		});
	});

	it('rejects selection, clipboard and deferred deletion from a different instance of the same file', () => {
		const original = new AssetTrack(TrackType.Video);
		const first = new AssetClip(0, 1000, 42);
		original.clips = [first];
		const a = createAssetSplitTestProject(original);
		const reopened = new AssetTrack(TrackType.Video);
		const second = new AssetClip(0, 1000, 42);
		second.id = first.id;
		reopened.clips = [second];
		const b = createAssetSplitTestProject(reopened);
		b.detail.id = a.detail.id;
		globalState.currentProject = a;
		selectTimelineClip(original, first.id);
		expect(selectedClipIds()).toEqual([first.id]);
		expect(editTimelineAsset('copy')).toBe(true);
		globalState.currentProject = b;
		expect(canPasteTimelineAsset()).toBe(false);
		expect(selectedClipIds()).toEqual([]);
		selectTimelineClip(original, first.id);
		expect(selectedClipIds()).toEqual([]);
		expect(editTimelineAsset('delete', original, first.id)).toBe(false);
		expect(reopened.clips).toEqual([second]);
	});

	it('deletes just the selected media clip in Style without replacing the clipboard', () => {
		const track = new AssetTrack(TrackType.Video);
		const asset = new Asset();
		const first = new AssetClip(0, 1000, asset.id);
		const second = new AssetClip(2000, 3500, asset.id);
		track.clips = [first, second];
		const project = createAssetSplitTestProject(track);
		project.content.assets.push(asset);
		project.projectEditorState.currentTab = ProjectEditorTabs.Style;
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		const styles = project.projectEditorState.stylesEditor;
		selectVideo(project, second);
		timelineAssetSelection.current = {
			project,
			trackType: track.type,
			clipId: second.id
		};
		expect(editTimelineAsset('copy', track, first.id)).toBe(true);

		expect(editTimelineAsset('delete')).toBe(true);
		expect(track.clips).toEqual([first]);
		expect(styles.selectedVideos).toHaveLength(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getVideoTrack.clips.map((clip) => clip.id)).toEqual([first.id, second.id]);
		expect(pasteTimelineAsset(5000)).toBe(true);
		expect(globalState.getVideoTrack.clips[2]).toMatchObject({ startTime: 5000, duration: 1000 });
	});

	it.each([CustomTextClip, CustomImageClip])(
		'copies and cuts %s with independent styles and relative ranges',
		(ClipClass) => {
			const track = new CustomTextTrack();
			globalState.currentProject!.content.timeline.tracks.push(track);
			const contentStyle = ClipClass === CustomTextClip ? 'text' : 'filepath';
			const source = new ClipClass(
				new Category({
					id: ClipClass === CustomTextClip ? 'custom-text-10' : 'custom-image-10',
					styles: [
						new Style({ id: contentStyle, value: 'content' }),
						new Style({ id: 'always-show', value: false }),
						new Style({
							id: 'time-ranges',
							value: [
								{ startTime: 1000, endTime: 2000 },
								{ startTime: 3000, endTime: 3500 }
							]
						})
					]
				})
			);
			track.clips = [source];
			selectTimelineClip(track, source.id);
			expect(editTimelineAsset('copy')).toBe(true);
			expect(pasteTimelineAsset(5000)).toBe(true);
			const pasted = track.clips[1] as CustomTextClip | CustomImageClip;
			expect(pasted).toBeInstanceOf(ClipClass);
			expect(pasted.category?.id).not.toBe(source.category?.id);
			expect(pasted.category?.getStyle(contentStyle)?.value).toBe('content');
			expect(pasted.getTimedOverlayRanges()).toEqual([
				{ startTime: 5000, endTime: 6000 },
				{ startTime: 7000, endTime: 7500 }
			]);
			expect(editTimelineAsset('cut')).toBe(true);
			expect(track.clips).toEqual([source]);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getCustomClipTrack.clips).toHaveLength(2);
		}
	);

	it('selects a subtitle independently before copying it to the playhead', () => {
		const project = globalState.currentProject!;
		const audioTrack = new AssetTrack(TrackType.Audio);
		const asset = new Asset();
		const audio = new AssetClip(0, 1000, asset.id);
		audioTrack.clips = [audio];
		project.content.timeline.tracks.push(audioTrack);
		project.content.assets.push(asset);
		selectTimelineClip(audioTrack, audio.id);
		expect(editTimelineAsset('copy')).toBe(true);

		const track = globalState.getSubtitleTrack;
		const source = new SubtitleClip(1000, 2000, 1, 1, 0, 0, 'word', [], false, false);
		track.clips = [source];
		selectTimelineClip(track, source.id);
		expect(timelineAssetSelection.current?.clipId).toBe(source.id);
		expect(canPasteTimelineAsset(TrackType.Audio)).toBe(true);
		expect(editTimelineAsset('copy')).toBe(true);
		expect(canPasteTimelineAsset(TrackType.Subtitle)).toBe(true);
		expect(pasteTimelineAsset(3000)).toBe(true);
		expect(track.clips[0]).toBe(source);
		expect(track.clips[1]).toMatchObject({ startTime: 3000, endTime: 4000 });
		expect(track.clips[1].id).not.toBe(source.id);
		expect(audioTrack.clips).toEqual([audio]);
	});

	it('restores serialized classes after undo', () => {
		const subtitleTrack = globalState.getSubtitleTrack;

		ProjectHistoryManager.track('add test subtitle', () => {
			subtitleTrack.clips.push(new SubtitleClip(0, 1000, 1, 1, 0, 0, 'text', [], true, true, {}));
		});

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject).toBeInstanceOf(Project);
		expect(globalState.currentProject?.content.videoStyle).toBeInstanceOf(VideoStyle);
		expect(globalState.currentProject?.content.timeline.getRecitationTrack()).toBeInstanceOf(
			SubtitleTrack
		);
	});
});
