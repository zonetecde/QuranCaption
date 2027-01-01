import { cameraDefaults } from '$lib/core/cameraMotion';
import {
	prepareCameraGesture,
	prepareGesture
} from '$lib/components/projectEditor/videoPreview/helpers/previewGesture';
import type { PreviewFrame } from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';
import { importStyles } from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/importActions';
import { selectSubtitle, selectVideo } from '$lib/editor/selection/selection';
import {
	addToEditorTimeline,
	applyRecitationSubtitles
} from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/insertMedia';
import {
	handleRemoveSelectedSubtitles,
	handleRemoveSubtitleAtCursor,
	handleSplitSubtitle,
	movePlayhead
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
	setSubtitleBoundary,
	subtitleOverwriteCount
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
import { Edition } from '$lib/classes/translations/Edition';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { previewRecitationSubtitles } from '$lib/services/segmentation/run-preload';
import {
	applyTimelineEdit,
	planTimelineDrop,
	deleteTimelineClips,
	duplicateTimelineClips,
	planTimelineMove,
	projectedRecitation,
	splitTimelineClips
} from '$lib/editor/timeline/timelineEdits';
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
	getOverlayLayerZIndex,
	moveOverlayLayer,
	placeLayer,
	toggleLayer,
	layerFlags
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

it('projects all audible tracks or one complete track without flattening trims and overlaps', () => {
	initializeClassRegistry();
	const first = new AssetTrack(TrackType.Audio);
	const second = new AssetTrack(TrackType.Audio);
	const project = createAssetSplitTestProject(first);
	project.content.timeline.tracks.push(second);
	const id = project.content.addAssetHeadless('recitation.wav')!.id;
	first.clips = [new AssetClip(1200, 3800, id), new AssetClip(5200, 6000, id)];
	second.clips = [new AssetClip(2100, 4500, id)];
	const firstClip = first.clips[0] as AssetClip;
	firstClip.sourceStartTime = 350;
	expect(
		segmentationAudio.recitationPlan(project).audios.map((c) => [c.start, c.end, c.offset])
	).toEqual([
		[1.2, 3.8, 0.35],
		[2.1, 4.5, 0],
		[5.2, 6, 0]
	]);
	expect(segmentationAudio.recitationPlan(project, first.id).audios.map((c) => c.id)).toEqual(
		first.clips.map((c) => c.id)
	);
	first.hidden = true;
	expect(segmentationAudio.recitationPlan(project).audios.map((c) => c.id)).toEqual([
		second.clips[0].id
	]);
});

describe('Quran subtitle word boundary resizing', () => {
	it('[QC review] same translation', async () => {
		const { VerseTranslation } = await import('$lib/classes/translations/Translation.svelte');
		const tr = globalState.currentProject!.content.projectTranslation;
		tr.addedTranslationEditions.push({ name: 'en' } as never);
		tr.versesTranslations.en = { '1:7': 'one two three four five' };
		const original = new VerseTranslation('one two three four five', 'to review');
		original.endWordIndex = 1;
		original.setWbwRange(0, 0, 0);
		left.translations.en = original;
		const v = await Quran.getVerse(1, 7);
		expect(await track.editSubtitle(left, v!, 0, 1, 1)).toBe(true);

		const saved = left.translations.en;
		if (!(saved instanceof VerseTranslation)) throw new Error('Missing verse translation');
		expect.soft(saved.endWordIndex).toBe(1);
		expect(saved.wbwRanges).toHaveLength(1);
	});
	it.each([0, 1])('[QC review] content edit %i', async (last) => {
		const { getAutoRealignStatus, handleWordTimingHistory } = await import(
			'$lib/services/segmentation/auto-realign.svelte'
		);
		const { getProjectSession } = await import('$lib/editor/session/projectSession');
		const p = globalState.currentProject!;
		const { history } = getProjectSession(p);
		history.onChange = (event) => {
			if (event) handleWordTimingHistory(p, event, true);
		};
		left.wbwTimestampsManuallyEdited = last === 1;
		left.arabicInlineStyleRuns = [
			{
				startWordIndex: 0,
				endWordIndex: 0,
				bold: true,
				italic: false,
				underline: false,
				color: '#123456'
			}
		];
		const v = await Quran.getVerse(1, 7);
		expect(await track.editSubtitle(left, v!, 0, last, 1)).toBe(true);

		if (last === 1) {
			expect.soft(left.alignmentMetadata?.words.length).toBe(2);
			expect.soft(left.wbwTimestampsManuallyEdited).toBe(true);
			expect(left.arabicInlineStyleRuns).toHaveLength(1);
		} else expect(getAutoRealignStatus(left)).toBe('computing');
	});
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
		Object.assign(globalState.currentProject!.content.segmentationContext, {
			source: 'api',
			audioId: 'session',
			mix: { digest: 'test' }
		});
		left.alignmentMetadata!.source = 'api';
		right.alignmentMetadata!.source = 'api';
	}

	it.each(['undo', 'redo', 'reset'] as const)(
		'discards a scheduled realignment after %s before the timer fires',
		async (action) => {
			prepareCloudRealignment();
			const compute = vi
				.spyOn(segmentationReview, 'computeWbwTimestampsForClips')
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
			.spyOn(segmentationReview, 'computeWbwTimestampsForClips')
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
			.spyOn(segmentationReview, 'computeWbwTimestampsForClips')
			.mockResolvedValue({ enriched: 0, total: 1 });
		scheduleWbwRealign([left, right], { reason: 'drag' });
		globalState.currentProject = createHistoryTestProject();
		Object.assign(globalState.currentProject.content.segmentationContext, {
			source: 'api',
			audioId: 'other-session',
			mix: { digest: 'other' }
		});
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
				.spyOn(segmentationReview, 'computeWbwTimestampsForClips')
				.mockReturnValue(calculation);
			scheduleWbwRealign([left, right], { reason: 'drag' });
			expect(getAutoRealignStatus(left)).toBe('computing');
			if (running) await vi.advanceTimersByTimeAsync(300);
			expect(track.createWordBoundaryResize(left.id, 'end')).not.toBeNull();
			expect(getAutoRealignStatus(left)).toBe('idle');
			expect(getAutoRealignStatus(right)).toBe('idle');
			if (running) {
				expect(compute.mock.calls[0][1]!.signal?.aborted).toBe(true);
				expect(compute.mock.calls[0][1]!.shouldCommit!(left)).toBe(false);
				expect(compute.mock.calls[0][1]!.shouldCommit!(right)).toBe(false);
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

	it.each([
		[0.6, 1650, 1600, 2000],
		[0.8, 1980, 1800, 2000],
		[0.801, 1980, 2000, 2000],
		[0.6, 1550, 1600, 1600]
	])(
		'leaves only significant pauses under the playhead empty (%s, %s)',
		async (end, cursor, a, b) => {
			left.alignmentMetadata!.words[0].end = end;
			globalState.getTimelineState.cursorPosition = cursor;
			await handleSplitSubtitle('words');
			const next = track.clips[1] as SubtitleClip;
			expect([left.endTime, next.startTime]).toEqual([a, b]);
			expect([left.duration, next.duration]).toEqual([a - 1000, 2999 - b]);
			expect(left.alignmentMetadata?.timeTo).toBe(a / 1000);
			expect(next.alignmentMetadata?.timeFrom).toBe(b / 1000);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(left.endTime).toBe(2999);
		}
	);

	it.each(['words', 'cursor', 'keep'] as const)(
		'splits at the requested time and queues the right clip (%s)',
		async (mode) => {
			globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
			left.translations.en = new VerseTranslation('original translation', 'reviewed');
			selectSubtitle(globalState.currentProject!, left);
			globalState.getTimelineState.cursorPosition = 2150;
			if (mode === 'keep') prepareCloudRealignment();
			await handleSplitSubtitle(mode);
			const cut = mode === 'words' ? 2000 : 2150;
			const parts = track.clips.slice(0, 2) as SubtitleClip[];
			expect(parts.map((part) => part.text)).toEqual(
				mode === 'keep' ? ['one two', 'one two'] : ['one', 'two']
			);
			if (mode === 'keep') {
				for (const part of parts) {
					expect(part).toMatchObject({
						startWordIndex: 0,
						endWordIndex: 1,
						alignmentMetadata: null
					});
					expect(getAutoRealignStatus(part)).toBe('computing');
				}
				expect(getAutoRealignStatus(right)).toBe('idle');
			}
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

	it.each([
		[
			1500,
			2000,
			[
				[1000, 1500],
				[1500, 2000],
				[2000, 2999],
				[3000, 5999]
			]
		],
		[
			1500,
			4000,
			[
				[1000, 1500],
				[1500, 4000],
				[4000, 5999]
			]
		],
		[0, 6000, [[0, 6000]]]
	] as const)(
		'replaces only the marked interval %i–%i in one undo step',
		(start, end, expected) => {
			expect(markSubtitleStart(start)).toBe(true);
			ProjectHistoryManager.resetForCurrentProject();
			globalState.getTimelineState.cursorPosition = end;
			expect(addSubtitlePreset('Basmala')).toBe(true);
			expect(track.clips.map((c) => [c.startTime, c.endTime])).toEqual(expected);
			expect(track.getCurrentClip(start)).toMatchObject({ predefinedSubtitleType: 'Basmala' });
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(start);
			expect(globalState.getSubtitleTrack.clips.map((c) => [c.startTime, c.endTime])).toEqual([
				[1000, 2999],
				[3000, 5999]
			]);
			expect(ProjectHistoryManager.undo()).toBe(false);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(end);
			expect(globalState.getSubtitleTrack.clips.map((c) => [c.startTime, c.endTime])).toEqual(
				expected
			);
		}
	);

	it.each(['preset', 'edit', 'add'])(
		'keeps the saved verse range in sync after %s and undo',
		async (action) => {
			const project = globalState.currentProject!;
			project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
			project.detail.updateVideoDetailAttributes(project.content.timeline);
			const verse = new Verse(6, [new Word('a', 'a', 'one')]);
			const original = [{ surah: 1, verseStart: 7, verseEnd: 7 }];
			const updated = action === 'preset' ? [] : [{ surah: 1, verseStart: 6, verseEnd: 7 }];
			if (action === 'preset') {
				expect(markSubtitleStart(0)).toBe(true);
				globalState.getTimelineState.cursorPosition = 6000;
				expect(addSubtitlePreset('Basmala')).toBe(true);
			} else if (action === 'add')
				expect(await track.addSubtitle(verse, 0, 0, 1, 7000, 6000)).toBe(true);
			else expect(await track.editSubtitle(left, verse, 0, 0, 1)).toBe(true);
			expect(project.detail.verseRange.parts).toEqual(updated);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(project.detail.verseRange.parts).toEqual(original);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(decodeProject(encodeProject(project)).detail.verseRange.parts).toEqual(updated);
		}
	);

	it('drops overwritten subtitles from a multiple selection and rebinds a converted preset', async () => {
		const project = globalState.currentProject!;
		const styles = project.projectEditorState.stylesEditor;
		selectSubtitle(project, left);
		selectSubtitle(project, right, true);
		expect(styles.selectedSubtitles).toEqual([left, right]);
		expect(markSubtitleStart(1000)).toBe(true);
		globalState.getTimelineState.cursorPosition = 2999;
		expect(addSubtitlePreset('Basmala')).toBe(true);
		expect(styles.selectedSubtitles).toEqual([right]);
		const preset = track.clips[0] as PredefinedSubtitleClip;
		selectSubtitle(project, preset);
		expect(styles.selectedSubtitles).toEqual([preset]);
		const verse = new Verse(6, [new Word('a', 'a', 'one')]);
		expect(await track.editSubtitle(preset, verse, 0, 0, 1)).toBe(true);
		expect(styles.selectedSubtitles[0]).toBe(track.clips[0]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(styles.selectedSubtitles[0]).toBe(preset);
	});

	it('warns and replaces only the part before the cursor without a manual start', () => {
		globalState.getTimelineState.cursorPosition = 4000;
		expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBeNull();
		expect(subtitleOverwriteCount()).toBe(1);
		expect(addSubtitlePreset('Basmala')).toBe(true);
		expect(track.clips.map((clip) => [clip.startTime, clip.endTime])).toEqual([
			[1000, 2999],
			[2999, 4000],
			[4000, 5999]
		]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBeNull();
		expect(right.startTime).toBe(3000);
	});

	it('restores previous subtitle markers and ignores repeated marks at the same time', () => {
		const editor = globalState.getSubtitlesEditorState;
		expect(markSubtitleStart(0)).toBe(true);
		expect(markSubtitleStart(1500)).toBe(true);
		expect(markSubtitleStart(1500)).toBe(true);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(editor.markedSubtitleStart).toBe(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(editor.markedSubtitleStart).toBeNull();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(editor.markedSubtitleStart).toBe(0);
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
		expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(4000);
		expect(track.getCurrentClip(3100)).toBeNull();
		globalState.getTimelineState.cursorPosition = 3600;
		handleRemoveSubtitleAtCursor();
		expect(right.startTime).toBe(4500);
		expect(track.getCurrentClip(3600)).toBeNull();
	});

	it('restores a manually marked gap on Delete, undo and redo', () => {
		const editor = globalState.getSubtitlesEditorState;
		globalState.getTimelineState.cursorPosition = 6500;
		expect(markSubtitleStart()).toBe(true);
		globalState.getTimelineState.cursorPosition = 7500;
		expect(addSubtitlePreset('Basmala')).toBe(true);
		globalState.getTimelineState.cursorPosition = 7000;
		handleRemoveSubtitleAtCursor();
		expect(editor.markedSubtitleStart).toBe(6500);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(editor.markedSubtitleStart).toBe(7500);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(editor.markedSubtitleStart).toBe(6500);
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
				editor.markedSubtitleStart!,
				() => markSubtitleStart(right.startTime)
			)
		).toBe(true);
		expect(track.clips[1]).toMatchObject({ startTime: left.endTime, endTime: right.startTime });
		expect(track.getCurrentClip(left.endTime)).toBe(track.clips[1]);
		expect(track.getCurrentClip(right.startTime)).toBe(right);
		expect(track.getCurrentClip(right.endTime)).toBeNull();
		expect(editor.markedSubtitleStart).toBe(right.startTime);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(track.clips).toHaveLength(2);
		expect(editor.markedSubtitleStart).toBe(left.endTime);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(editor.markedSubtitleStart).toBe(right.startTime);
	});

	it.each(['start', 'end'] as const)(
		'opens a gap at the %s grip without moving the other subtitle',
		(edge) => {
			const start = edge === 'start';
			const clip = start ? right : left;
			const neighbor = start ? left : right;
			const timing = JSON.stringify(neighbor.alignmentMetadata);
			expect(track.applyVisualMerge([left, right], 'arabic')).toBe(true);
			const time = track.gapTime(clip, edge)!;
			expect(time).toBe(start ? 3199 : 2800);
			expect(track.resizeBoundary(clip, edge, time, 'gap')).toBe(true);
			expect([left.endTime, right.startTime]).toEqual(start ? [2999, 3199] : [2800, 3000]);
			expect(JSON.stringify(neighbor.alignmentMetadata)).toBe(timing);
			expect(track.gapTime(clip, edge)).toBeUndefined();
			expect(track.linked(0, 'arabic')).toBe(false);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect([left.endTime, right.startTime]).toEqual([2999, 3000]);
			expect(track.linked(0, 'arabic')).toBe(true);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(track.resizeBoundary(clip, edge, time + (start ? 50 : -50), 'drag')).toBe(true);
			expect(right.startTime - left.endTime).toBe(250);
		}
	);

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

	it('restores edited madd and imported pauses when a drag returns to its starting word', async () => {
		const project = globalState.currentProject!;
		project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
		right.madd = {
			key: 'saved',
			intervals: [{ word: 2, letter: 1, start: 250, end: 750, manual: true }]
		};
		right.alignmentMetadata!.source = 'import';
		right.alignmentMetadata!.words[0].start = 0.125;
		right.alignmentMetadata!.words[2].end = 2.75;
		const saved = JSON.parse(JSON.stringify(right.toJSON()));
		ProjectHistoryManager.begin('resize subtitle');
		const resize = track.createWordBoundaryResize(right.id, 'start')!;
		expect(await resize(4000)).toBe(true);
		expect(left.madd?.intervals).toMatchObject([{ word: 2, start: 2250, end: 2750 }]);
		expect(await resize(3000)).toBe(true);
		ProjectHistoryManager.commit();
		const reopened = decodeProject(encodeProject(project)).content.timeline.getRecitationTrack();
		expect(reopened.clips[1]).toMatchObject({
			madd: saved.madd,
			alignmentMetadata: saved.alignmentMetadata
		});
	});

	it('keeps an unmatched SRT cue empty when it receives a word from a translated neighbor', async () => {
		const edition = new Edition('srt-test', 'SRT', '', 'English', 'ltr', 'srt-import', '', '', '');
		globalState.getProjectTranslation.addedTranslationEditions.push(edition);
		right.translations.SRT = new VerseTranslation('Only on the right', 'fetched');
		track.toggleWordLink(right, 2);
		expect(await track.createWordBoundaryResize(left.id, 'end')!(4000)).toBe(true);
		expect(left.translations.SRT).toMatchObject({ text: '', status: 'to translate' });
		expect(right.translations.SRT.text).toBe('Only on the right');
		expect(right.wordLinks).toEqual([1]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(left.translations.SRT).toBeUndefined();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(left.translations.SRT.text).toBe('');
	});

	it.each([
		['edit', 50],
		['split', 33],
		['transfer', 0],
		['add', 66],
		['delete', 0],
		['duplicate', 66]
	] as const)(
		'updates SRT completion in the same history entry as %s',
		async (action, expected) => {
			const project = globalState.currentProject!;
			project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
			const catalog = project.content.projectTranslation;
			const edition = new Edition(
				'srt-test',
				'SRT',
				'',
				'English',
				'ltr',
				'srt-import',
				'',
				'',
				''
			);
			catalog.addedTranslationEditions.push(edition);
			left.translations.SRT = new VerseTranslation('First cue', 'fetched');
			const partial = action === 'delete' || action === 'duplicate';
			right.translations.SRT = new VerseTranslation('Next cue', partial ? 'to review' : 'fetched');
			catalog.updateProjectPercentage(project, edition);
			expect(project.detail.translations.SRT.percentage).toBe(partial ? 50 : 100);
			const verse = new Verse(6, [new Word('a', 'a', 'one')]);
			if (action === 'edit') expect(await track.editSubtitle(left, verse, 0, 0, 1)).toBe(true);
			if (action === 'split') expect(await track.splitSubtitle(left.id, 2000)).toBe(true);
			if (action === 'transfer')
				expect(await track.createWordBoundaryResize(left.id, 'end')!(4000)).toBe(true);
			if (action === 'add') expect(await track.addSubtitle(verse, 0, 0, 1, 7000, 6000)).toBe(true);
			if (action === 'delete') expect(deleteTimelineClips(project, [left.id])).toBe(true);
			if (action === 'duplicate')
				expect(duplicateTimelineClips(project, [left.id], 6000)).toHaveLength(1);
			expect(project.detail.translations.SRT.percentage).toBe(expected);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(project.detail.translations.SRT.percentage).toBe(partial ? 50 : 100);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(decodeProject(encodeProject(project)).detail.translations.SRT.percentage).toBe(
				expected
			);
		}
	);

	it('keeps the timed SRT text but drops old word links when correcting a verse reference', async () => {
		const edition = new Edition('srt-test', 'SRT', '', 'English', 'ltr', 'srt-import', '', '', '');
		globalState.getProjectTranslation.addedTranslationEditions.push(edition);
		const cue = new VerseTranslation('From the recording', 'fetched');
		cue.setWbwRange(1, 0, 2);
		left.translations.SRT = cue;
		const verse = new Verse(6, [new Word('a', 'a', 'one')]);
		expect(await track.editSubtitle(left, verse, 0, 0, 1)).toBe(true);
		expect(left.translations.SRT).toMatchObject({
			text: cue.text,
			status: 'to review',
			wbwRanges: []
		});
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(left.translations.SRT).toBe(cue);
		expect(cue.wbwRanges).toHaveLength(1);
	});

	it.each(['extend', 'duplicate', 'transfer'])(
		'removes word links only where %s invalidates the alignment',
		async (mode) => {
			const source = mode === 'transfer' ? right : left;
			if (mode === 'transfer') left.alignmentMetadata = null;
			track.toggleWordLink(source, 1);
			expect(source.wordLinks).toEqual([1]);
			if (mode === 'extend') {
				const verse = await Quran.getVerse(1, 7);
				expect(await track.editSubtitle(left, verse!, 0, 2, 1)).toBe(true);
			} else if (mode === 'duplicate') {
				expect(await track.splitSubtitle(left.id, 2000, { duplicateText: true })).toBe(true);
				expect((track.clips[1] as SubtitleClip).wordLinks).toBeUndefined();
			} else expect(await track.createWordBoundaryResize(left.id, 'end')!(5000)).toBe(true);
			expect(left.alignmentMetadata).toBeNull();
			expect(left.wordLinks).toBeUndefined();
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(source.wordLinks).toEqual([1]);
			expect(source.alignmentMetadata!.words.length).toBeGreaterThan(1);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(left.wordLinks).toBeUndefined();
		}
	);

	it('retains the corrected madd of surviving words when a range edit invalidates alignment', async () => {
		const kept = { word: 1, letter: 1, start: 1300, end: 1750, manual: true };
		left.madd = { key: 'saved', intervals: [{ ...kept, word: 0, start: 250, end: 700 }, kept] };
		const verse = await Quran.getVerse(1, 7);
		expect(await track.editSubtitle(left, verse!, 1, 2, 1)).toBe(true);
		expect(left.alignmentMetadata).toBeNull();
		expect(left.madd?.intervals).toEqual([kept]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(left.madd?.intervals).toHaveLength(2);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(left.madd?.intervals).toEqual([kept]);
	});

	it.each([0, 1])('preserves manual pauses when moving words from side %i', async (side) => {
		const donor = [left, right][side];
		const target = [right, left][side];
		donor.wbwTimestampsManuallyEdited = true;
		for (const word of donor.alignmentMetadata!.words) word.start += 0.25;
		donor.alignmentMetadata!.words.at(-1)!.end = donor.duration / 1000 - 0.25;
		const resize = track.createWordBoundaryResize(left.id, 'end')!;
		expect(await resize(side ? 4000 : 2000)).toBe(true);
		expect(target.alignmentMetadata!.words[side ? 2 : 0].start).toBe(side ? 2.25 : 0.25);
		expect(donor.alignmentMetadata!.words[0].start).toBe(0.25);
		expect(target.wbwTimestampsManuallyEdited).toBe(true);
		expect(await resize(3000)).toBe(true);
		expect(target.wbwTimestampsManuallyEdited).toBe(false);
		expect(donor.alignmentMetadata!.words.at(-1)!.end).toBeCloseTo(donor.duration / 1000 - 0.25);
	});

	it('retains a manually timed subset and updates the saved alignment', async () => {
		left.wbwTimestampsManuallyEdited = true;
		const verse = await Quran.getVerse(1, 7);
		expect(await track.editSubtitle(left, verse!, 1, 1, 1)).toBe(true);
		expect(left.wbwTimestampsManuallyEdited).toBe(true);
		expect(left.alignmentMetadata?.words).toMatchObject([{ location: '1:7:2', start: 1 }]);
		expect(
			globalState.currentProject!.content.segmentationContext.alignedSegments.find(
				(s) => s.clipId === left.id
			)?.words
		).toEqual(left.alignmentMetadata?.words);
	});

	it('does not move a word link onto another occurrence of the same translation excerpt', async () => {
		const source = 'echo echo';
		for (const [index, clip] of [left, right].entries()) {
			const translation = new VerseTranslation(source, 'reviewed');
			translation.selectRange(source, index, index);
			translation.setWbwRange(1 - index, 0, 0);
			clip.translations.en = translation;
		}
		expect(await track.createWordBoundaryResize(left.id, 'end')!(4000)).toBe(true);
		expect((left.translations.en as VerseTranslation).wbwRanges).toEqual([
			{ arabicWordIndex: 1, startUnitIndex: 0, endUnitIndex: 0 }
		]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(right.translations.en).toMatchObject({
			startWordIndex: 1,
			wbwRanges: [{ arabicWordIndex: 0 }]
		});
	});

	it.each([2000, 4000])(
		'moves crossing styles and matching edition links at %i through undo and redo',
		async (time) => {
			for (const clip of [left, right]) {
				const en = new VerseTranslation('one two three four five', 'reviewed');
				const fr = new VerseTranslation(clip === left ? 'gauche' : 'droite', 'reviewed');
				for (let i = 0; i <= clip.endWordIndex - clip.startWordIndex; i++) {
					en.setWbwRange(i, i + clip.startWordIndex, i + clip.startWordIndex);
					fr.setWbwRange(i, 0, 0);
				}
				clip.translations = { en, fr };
				clip.arabicInlineStyleRuns = [
					{
						startWordIndex: 0,
						endWordIndex: clip.endWordIndex - clip.startWordIndex,
						bold: true,
						italic: false,
						underline: false,
						color: clip === left ? '#123456' : '#abcdef'
					}
				];
			}
			expect(await track.createWordBoundaryResize(right.id, 'start')!(time)).toBe(true);
			const receiver = time === 2000 ? right : left;
			const index = time === 2000 ? 0 : 2;
			expect(receiver.arabicInlineStyleRuns).toHaveLength(2);
			expect(
				(receiver.translations.en as VerseTranslation).wbwRanges.find(
					(r) => r.arabicWordIndex === index
				)?.startUnitIndex
			).toBe(time === 2000 ? 1 : 2);
			expect(
				(receiver.translations.fr as VerseTranslation).wbwRanges.some(
					(r) => r.arabicWordIndex === index
				)
			).toBe(false);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(receiver.arabicInlineStyleRuns).toHaveLength(1);
			expect(ProjectHistoryManager.redo()).toBe(true);
			const restored = SubtitleClip.fromJSON<SubtitleClip>(receiver.toJSON());
			expect(restored.arabicInlineStyleRuns).toHaveLength(2);
			expect((restored.translations.en as VerseTranslation).wbwRanges).toHaveLength(
				restored.endWordIndex - restored.startWordIndex + 1
			);
		}
	);

	it('[QC review] moves word paint', async () => {
		left.arabicInlineStyleRuns = [
			{
				startWordIndex: 0,
				endWordIndex: 0,
				bold: true,
				italic: false,
				underline: false,
				color: '#123456'
			}
		];
		right.arabicInlineStyleRuns = [
			{
				startWordIndex: 1,
				endWordIndex: 1,
				bold: false,
				italic: false,
				underline: false,
				color: '#abcdef'
			}
		];
		expect(await track.createWordBoundaryResize(left.id, 'end')!(2000)).toBe(true);

		expect.soft(left.arabicInlineStyleRuns.length).toBe(1);
		expect(right.arabicInlineStyleRuns).toMatchObject([
			{ startWordIndex: 2, endWordIndex: 2, color: '#abcdef' }
		]);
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

	it('preserves the manual translation during transfer and on returning to the original boundary', async () => {
		left.translations.english = new VerseTranslation('manually trimmed', 'to review');
		const draft = globalState.getProjectTranslation.prepareClipTranslations();
		vi.spyOn(globalState.getProjectTranslation, 'prepareClipTranslations').mockReturnValue(draft);
		vi.spyOn(draft, 'getTranslations').mockResolvedValue({
			english: new VerseTranslation('full verse', 'to review')
		});
		const resize = track.createWordBoundaryResize(left.id, 'end')!;
		expect(await resize(4000)).toBe(true);
		expect(left.translations.english.text).toBe('manually trimmed');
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

	it.each([
		[undefined, 50, 25, { x: 10, y: 10 }],
		[{ x: 1, y: 1 }, -250, -125, { zoomX: 50, zoomY: 50, x: -25, y: -25 }],
		[{ x: -1, y: 0 }, 250, 0, { zoomX: 50, x: 25, unlinked: true }],
		[{ x: -1, y: 0, crop: true }, 125, 0, { left: 25 }],
		[{ x: 0, y: 0, rotate: { x: 500, y: 0 } }, 125, 125, { rotation: 90 }]
	] as const)(
		'transforms a preview clip with %o in one undo step',
		(direction, dx, dy, expected) => {
			const track = globalState.getVideoTrack;
			const clip = new AssetClip(0, 2000, asset.id);
			track.clips = [clip];
			const id = 'track:' + track.id;
			const native = { transform: [1000, 0, 0, 500, 0, 0], frame: [0, 0, 1, 1] };
			const frame = {
				layers: [{ id, native }],
				sampleUs: 500000,
				pauseAt: vi.fn(),
				sx: 0.5,
				sy: 0.5,
				width: 1000,
				height: 500
			} as unknown as PreviewFrame;
			const gesture = prepareGesture(globalState.currentProject!, frame, id, false, direction)!;
			gesture.update(dx / 2, dy / 2, 2, false);
			gesture.update(dx, dy, 2, false);
			gesture.finish(false);
			expect(clip.adjustments).toMatchObject(expected);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect((globalState.getVideoTrack.clips[0] as AssetClip).adjustments).toEqual({});
		}
	);

	it('drags the free camera in local frame coordinates with undo, cancellation and locks', () => {
		const project = globalState.currentProject!;
		globalState.getVideoTrack.clips = [new AssetClip(0, 2000, asset.id)];
		globalState.getTimelineState.cursorPosition = 600;
		project.content.cameraMotion.push({
			...cameraDefaults('freeCamera'),
			start: 100,
			end: 1000,
			curves: {
				x: [
					{ time: 0, value: -5 },
					{ time: 1000, value: 5 }
				]
			}
		});
		const frame = { width: 1000, height: 500, sx: 0.5, sy: 0.5 } as PreviewFrame;
		for (const cancel of [true, false]) {
			const motion = project.content.cameraMotion[0];
			const gesture = prepareCameraGesture(project, frame, motion)!;
			gesture.update(-25, 10);
			gesture.update(-50, 25);
			expect(motion.curves?.x?.[1]).toEqual({ time: 500, value: -10 });
			expect(motion.y).toBe(10);
			expect(motion.curves?.y).toBeUndefined();
			gesture.finish(cancel);
			if (!cancel) expect(ProjectHistoryManager.undo()).toBe(true);
			expect(project.content.cameraMotion[0].curves?.x).toHaveLength(2);
			expect(project.content.cameraMotion[0].y).toBe(0);
		}
		const motion = project.content.cameraMotion[0];
		motion.locked = true;
		expect(prepareCameraGesture(project, frame, motion)).toBeUndefined();
		motion.locked = false;
		globalState.getTimelineState.cursorPosition = 1200;
		expect(prepareCameraGesture(project, frame, motion)).toBeUndefined();
	});

	it('starts and seeks to exactly zero when placing media at the playhead', () => {
		const timeline = globalState.getTimelineState;
		expect(timeline.cursorPosition).toBe(0);
		timeline.cursorPosition = 500;
		movePlayhead();
		expect(timeline.cursorPosition).toBe(0);
		movePlayhead(-2000);
		expect(timeline.movePreviewTo).toBe(0);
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

	it('keeps subtitles before, between and after dropped verses without changing the project', () => {
		const project = globalState.currentProject!;
		const track = project.content.timeline.getRecitationTrack();
		asset.type = AssetType.Audio;
		const before = new PredefinedSubtitleClip(0, 5100, 'Basmala');
		const overlap = new PredefinedSubtitleClip(5100, 5600, 'Basmala');
		const gap = new PredefinedSubtitleClip(5700, 6000, 'Basmala');
		const after = new PredefinedSubtitleClip(6800, 8000, 'Basmala');
		track.clips = [before, overlap, gap, after];
		const first = new PredefinedSubtitleClip(100, 700, 'Basmala');
		const second = new PredefinedSubtitleClip(1000, 1800, 'Basmala');
		const plan = planTimelineDrop(project, asset, 5000)!;
		const preview = projectedRecitation(plan, [first, second])!;
		expect(preview.map((item) => item.clip)).toEqual([before, first, gap, second, after]);
		expect(track.clips).toEqual([before, overlap, gap, after]);
	});

	it('keeps the surviving part of a subtitle cut by a linked audio drop', () => {
		const project = globalState.currentProject!;
		asset.type = AssetType.Audio;
		const audio = new AssetClip(4000, 6000, asset.id);
		globalState.getAudioTrack.clips = [audio];
		const original = new PredefinedSubtitleClip(4500, 5800, 'Basmala');
		original.audioClipId = audio.id;
		project.content.timeline.getRecitationTrack().clips = [original];
		const plan = planTimelineDrop(project, asset, 5000, globalState.getAudioTrack)!;
		expect(
			projectedRecitation(plan, [new PredefinedSubtitleClip(100, 900, 'Basmala')])
		).toMatchObject([
			{ startTime: 4500, endTime: 5000 },
			{ startTime: 5100, endTime: 5900 }
		]);
		expect(original.endTime).toBe(5800);
	});

	it('previews timed recitation words without committing a cancelled drag', async () => {
		const project = globalState.currentProject!;
		vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(new Verse(1, [new Word('حم', '', '')]));
		asset.type = AssetType.Audio;
		asset.metadata.recitationSubtitles = {
			segments: [
				{
					segment: 1,
					time_from: 0.4,
					time_to: 1.8,
					ref_from: '40:1:1',
					ref_to: '40:1:1',
					words: [{ location: '40:1:1', start: 0, end: 1.4 }]
				}
			]
		};
		const drag = new AbortController();
		const clips = await previewRecitationSubtitles(project, asset, 2000, drag.signal);
		const plan = planTimelineDrop(project, asset, 5000)!;
		expect(projectedRecitation(plan, clips)).toMatchObject([
			{
				startTime: 5400,
				endTime: 6800,
				clip: { text: 'حم', alignmentMetadata: { words: [{ location: '40:1:1' }] } }
			}
		]);
		const pending = previewRecitationSubtitles(project, asset, 2000, drag.signal);
		drag.abort();
		expect(await pending).toEqual([]);
		expect(project.content.timeline.getRecitationTrack().clips).toHaveLength(0);
		expect(globalState.getAudioTrack.clips).toHaveLength(0);
	});

	it.each(['append', 'cursor', 'drop'])(
		'binds preloaded subtitles to the inserted audio on %s',
		async (mode) => {
			const project = globalState.currentProject!;
			const timeline = project.content.timeline;
			vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
			asset.type = AssetType.Audio;
			asset.filePath = 'recitation.mp3';
			asset.metadata.timelineStreams = [{ type: 'audio', startMs: 80, durationMs: 1920 }];
			const offset = mode === 'append' ? 0 : 30;
			asset.metadata.recitationSubtitles = {
				segments: [{ special_type: 'Basmala', time_from: 0.1, time_to: 1.88 }],
				padLeftMs: 20,
				padRightMs: 40,
				timeOffsetMs: offset
			};
			globalState.getAudioTrack.clips = [new AssetClip(3000, 4000, asset.id)];
			if (mode === 'drop') {
				const plan = planTimelineDrop(project, asset, 3500)!;
				const preview = await previewRecitationSubtitles(
					project,
					asset,
					1920,
					new AbortController().signal
				);
				const projection = projectedRecitation(plan, preview);
				expect(projection).toMatchObject([{ startTime: 3690, endTime: 5500 }]);
				expect(projectedRecitation(planTimelineDrop(project, asset, 5000)!, preview)).toMatchObject(
					[{ startTime: 5190, endTime: 7000 }]
				);
				expect(timeline.getRecitationTrack().clips).toHaveLength(0);
				expect(globalState.getAudioTrack.clips).toHaveLength(1);
				expect(asset.metadata.recitationSubtitles).toMatchObject({
					segments: [{ time_from: 0.1, time_to: 1.88 }]
				});
				expect(await applyTimelineEdit(project, plan)).toBe(true);
				await applyRecitationSubtitles(project, asset, plan.movingIds[0], plan.targetTrack!.id);
			} else {
				await addToEditorTimeline(
					project,
					[{ asset, asAudio: true, asVideo: false }],
					mode === 'append' ? undefined : 3500
				);
			}
			const lane = timeline.tracks.filter((t) => t.type === TrackType.Audio).at(-1)!;
			const clip = lane.clips.at(-1)!;
			expect(clip.startTime).toBe((mode === 'append' ? 4001 : 3500) + 80);
			const expected = {
				audioClipId: clip.id,
				startTime: clip.startTime + 80 + offset,
				endTime: clip.endTime
			};
			expect(timeline.getRecitationTrack().clips[0]).toMatchObject(expected);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(timeline.getRecitationTrack().clips).toHaveLength(0);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getAudioTrack.clips).toHaveLength(1);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(project.content.timeline.getRecitationTrack().clips[0]).toMatchObject(expected);
		}
	);

	it.each([1000, 4000])('keeps linked streams on adjacent lanes at %i', async (time) => {
		const project = globalState.currentProject!;
		const tracks = [globalState.getAudioTrack, globalState.getVideoTrack];
		for (const track of tracks) track.clips = [new AssetClip(3000, 4000, 1)];
		await addToEditorTimeline(project, [{ asset, asVideo: true, asAudio: true }], time);
		expect(project.content.timeline.tracks).toHaveLength(3);
		const pair = tracks.map((track) => track.clips.find((c) => c.startTime === time)!);
		expect(pair[0].linkId).not.toBeNull();
		expect(pair[0].linkId).toBe(pair[1].linkId);
	});

	it('fits an image exactly between two video clips', async () => {
		asset.type = AssetType.Image;
		const track = globalState.getVideoTrack;
		track.clips = [new AssetClip(0, 1000, 1), new AssetClip(11000, 12000, 2)];
		await addToEditorTimeline(
			globalState.currentProject!,
			[{ asset, asVideo: true, asAudio: false }],
			1000
		);
		expect(track.clips[1]).toMatchObject({ startTime: 1000, endTime: 11000, assetId: 42 });
	});

	it('keeps linked streams in exact gaps with separate stream offsets', async () => {
		asset.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 2000 },
			{ type: 'audio', startMs: 80, durationMs: 1920 }
		];
		const project = globalState.currentProject!;
		const audio = globalState.getAudioTrack;
		const video = globalState.getVideoTrack;
		audio.clips = [new AssetClip(0, 1080, 1), new AssetClip(3000, 4000, 2)];
		video.clips = [new AssetClip(0, 1000, 1), new AssetClip(3000, 4000, 2)];
		await addToEditorTimeline(project, [{ asset, asVideo: true, asAudio: true }], 1000);
		expect(project.content.timeline.tracks).toHaveLength(3);
		expect(audio.clips[1]).toMatchObject({
			startTime: 1080,
			endTime: 3000,
			linkId: video.clips[1].linkId
		});
		expect(video.clips[1]).toMatchObject({ startTime: 1000, endTime: 3000 });
	});

	it.each([1001, 2000, 3500, 3999])(
		'creates only the occupied audio lane at %i and undoes both streams together',
		async (startTime) => {
			globalState.getAudioTrack.clips = [new AssetClip(3000, 4000, 1)];
			await addToEditorTimeline(
				globalState.currentProject!,
				[{ asset, asVideo: true, asAudio: true }],
				startTime
			);
			const audio = globalState.currentProject!.content.timeline.tracks.filter(
				(t) => t.type === TrackType.Audio
			);
			expect(audio).toHaveLength(2);
			expect(audio[0].clips[0]).toMatchObject({ startTime: 3000, endTime: 4000 });
			expect(audio[1].clips[0]).toMatchObject({ startTime, assetId: 42 });
			expect(globalState.getVideoTrack.clips[0]).toMatchObject({ startTime, assetId: 42 });
			expect(ModalManager.errorModal).not.toHaveBeenCalled();
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(globalState.getVideoTrack.clips).toHaveLength(0);
			expect(
				globalState.currentProject!.content.timeline.tracks.filter(
					(t) => t.type === TrackType.Audio
				)
			).toHaveLength(1);
		}
	);

	it('reuses the video lane after the end of a looped clip', async () => {
		const clip = new AssetClip(0, 1000, 1);
		clip.loopToClipEnd = true;
		globalState.getVideoTrack.clips = [clip];
		await addToEditorTimeline(
			globalState.currentProject!,
			[{ asset, asVideo: true, asAudio: false }],
			4000
		);
		const videos = globalState.currentProject!.content.timeline.tracks.filter(
			(t) => t.type === TrackType.Video
		);
		expect(videos).toHaveLength(1);
		expect(videos[0].clips[0]).toBe(clip);
		expect(videos[0].clips[1]).toMatchObject({ startTime: 4000, assetId: 42 });
		expect(ModalManager.errorModal).not.toHaveBeenCalled();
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

		track.applyVisualMergeToAll('fr', false);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMerges.fr)).toEqual(
			Array(4).fill(expect.any(String))
		);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMerges.fr)).toEqual(
			Array(4).fill(undefined)
		);
		expect(ProjectHistoryManager.undo()).toBe(false);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleClips.map((clip) => clip.visualMerges.fr)).toEqual(
			Array(4).fill(expect.any(String))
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
			valueType: 'number'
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
		expect(rotation.value).toBe(-45);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(
			globalState.getStyle('global', 'surah-latin-text-style').getCompositeStyle('rotation')?.value
		).toBe(0);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(
			globalState.getStyle('global', 'surah-latin-text-style').getCompositeStyle('rotation')?.value
		).toBe(-45);
	});

	it('places Surah names behind Arabic and translations', () => {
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
		expect(getOverlayLayerOrder(content).filter((id) => id !== 'arabic')).toEqual(
			original.filter((id) => id !== 'arabic')
		);
		content.overlayLayerOrder = ['deleted', 'arabic', 'arabic'];
		expect(getOverlayLayerOrder(content)).toEqual(original);
	});

	it('undoes and redoes the default Z initialization when importing a preset', async () => {
		const videoStyle = globalState.getVideoStyle;
		globalState.currentProject!.content.overlayLayerOrder = ['arabic', 'surah-name'];
		await importStyles(globalState.currentProject!, {
			...videoStyle.exportStylesData(new Set()),
			overlayLayerOrder: ['surah-name', 'arabic']
		});
		expect(globalState.overlayOrder.indexOf('surah-name')).toBeLessThan(
			globalState.overlayOrder.indexOf('arabic')
		);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual(['arabic', 'surah-name']);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.overlayOrder.indexOf('surah-name')).toBeLessThan(
			globalState.overlayOrder.indexOf('arabic')
		);
	});

	it('moves a whole media track through captions without retiming images, including undo and redo', () => {
		const project = globalState.currentProject!;
		const { content } = project;
		const track = new AssetTrack(TrackType.Video);
		const other = new AssetTrack(TrackType.Video);
		const image = new AssetClip(100, 1200, content.addAssetHeadless('logo.png')!.id);
		track.clips.push(image);
		content.timeline.tracks.push(other, track);
		ProjectHistoryManager.resetForCurrentProject();
		const id = 'track:' + track.id;
		const initial = getOverlayLayerOrder(content);
		expect(initial.indexOf(id)).toBeLessThan(initial.indexOf('overlay'));
		placeLayer(content, id, 'arabic', true);
		expect(content.overlayLayerOrder.indexOf(id)).toBe(
			content.overlayLayerOrder.indexOf('arabic') + 1
		);
		expect(content.timeline.tracks.indexOf(track)).toBeLessThan(
			content.timeline.tracks.indexOf(other)
		);
		expect([image.startTime, image.endTime]).toEqual([100, 1200]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.overlayOrder).toEqual(initial);
		expect(ProjectHistoryManager.redo()).toBe(true);
		const current = globalState.currentProject!.content;
		toggleLayer(current, id, 'hidden');
		toggleLayer(current, 'ayah-container', 'locked');
		const saved = getOverlayLayerOrder(current);
		placeLayer(current, 'ayah-container', 'video-frame', true);
		expect(getOverlayLayerOrder(current)).toEqual(saved);
		const restored = (Project.fromJSON(globalState.currentProject!.toJSON()) as Project).content;
		expect(layerFlags(restored, id).hidden).toBe(true);
		expect(layerFlags(restored, 'ayah-container').locked).toBe(true);
		expect(getOverlayLayerOrder(restored)).toEqual(saved);
	});
	it('uses the same insertion point for new layers before and after explicit ordering', () => {
		const { content } = globalState.currentProject!;
		const original = getOverlayLayerOrder(content);
		content.timeline.tracks.unshift(new AssetTrack(TrackType.Video));
		content.projectTranslation.addedTranslationEditions.push({ name: 'new' } as never);
		const natural = getOverlayLayerOrder(content);
		expect(getOverlayLayerOrder(content, original)).toEqual(natural);
		moveOverlayLayer(content, 'surah-name', Infinity);
		expect(getOverlayLayerOrder(content).at(-1)).toBe('surah-name');
		moveOverlayLayer(content, 'surah-name', -Infinity);
		expect(getOverlayLayerOrder(content)[0]).toBe('surah-name');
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

	it('drops the selected duplicate on undo without selecting it again on redo', () => {
		const project = globalState.currentProject!;
		const track = globalState.getSubtitleTrack;
		const cue = new PredefinedSubtitleClip(0, 1000, 'Basmala');
		track.clips.push(cue);
		selectTimelineClip(track, cue.id);
		expect(pasteTimelineAsset(2000, track, true)).toBe(true);
		const copy = track.clips[1] as PredefinedSubtitleClip;
		selectSubtitle(project, copy);
		globalState.getSubtitlesEditorState.editSubtitle = copy;
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getStylesState.selectedSubtitles).toHaveLength(0);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
		expect(selectedClipIds()).toEqual([]);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(track.clips[1]).toBe(copy);
		expect(selectedClipIds()).toEqual([]);
	});

	it('rebinds the selected subtitle and open editor to the live half across undo and redo', async () => {
		const project = globalState.currentProject!;
		const track = globalState.getSubtitleTrack;
		const cue = new PredefinedSubtitleClip(0, 2000, 'Basmala');
		track.clips.push(cue);
		expect(await splitTimelineClips(project, [cue.id], 1000)).toBe(true);
		const left = track.clips[0] as PredefinedSubtitleClip;
		selectSubtitle(project, left);
		const editor = globalState.getSubtitlesEditorState;
		editor.editSubtitle = left;
		editor.pendingSplitEditNextId = track.clips[1].id;
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getStylesState.selectedSubtitles[0]).toBe(cue);
		expect(editor.editSubtitle).toBe(cue);
		expect(editor.pendingSplitEditNextId).toBeNull();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getStylesState.selectedSubtitles[0]).toBe(left);
		expect(editor.editSubtitle).toBe(left);
	});

	it('rejects a stale clip menu after moving its video to another track', async () => {
		const source = new AssetTrack(TrackType.Video);
		const target = new AssetTrack(TrackType.Video);
		const project = createAssetSplitTestProject(source);
		project.content.timeline.tracks.push(target);
		const clip = new AssetClip(0, 1000, 42);
		source.clips.push(clip);
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		selectTimelineClip(source, clip.id);
		expect(
			await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], 0, target))
		).toBe(true);
		expect(editTimelineAsset('delete', source, clip.id)).toBe(false);
		expect(target.clips).toEqual([clip]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(source.clips).toEqual([clip]);
	});

	it('pastes a linked pair from its audio menu after selecting the video', () => {
		const video = new AssetTrack(TrackType.Video);
		const audio = new AssetTrack(TrackType.Audio);
		const project = createAssetSplitTestProject(video);
		project.content.timeline.tracks.push(audio);
		const asset = new Asset();
		project.content.assets.push(asset);
		const picture = new AssetClip(0, 1000, asset.id);
		const sound = new AssetClip(0, 1000, asset.id);
		picture.linkId = sound.linkId = 123;
		video.clips.push(picture);
		audio.clips.push(sound);
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		selectTimelineClip(video, picture.id);
		selectTimelineClip(audio, sound.id, false, true);
		expect(editTimelineAsset('copy', audio, sound.id)).toBe(true);
		expect(canPasteTimelineAsset(audio.type)).toBe(true);
		expect(pasteTimelineAsset(2000, audio)).toBe(true);
		expect(video.clips[1].linkId).toBe(audio.clips[1].linkId);
		expect(video.clips[1].linkId).not.toBe(picture.linkId);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(audio.clips).toEqual([sound]);
		expect(video.clips).toEqual([picture]);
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

	it('copies and cuts timed text with independent styles', () => {
		const track = new CustomTextTrack();
		globalState.currentProject!.content.timeline.tracks.push(track);
		const source = new CustomTextClip(
			new Category({
				id: 'custom-text-10',
				styles: [new Style({ id: 'text', value: 'content' })]
			}),
			1000,
			2000
		);
		track.clips = [source];
		selectTimelineClip(track, source.id);
		expect(editTimelineAsset('copy')).toBe(true);
		expect(pasteTimelineAsset(5000)).toBe(true);
		const pasted = track.clips[1] as CustomTextClip;
		expect(pasted).toBeInstanceOf(CustomTextClip);
		expect(pasted.category?.id).not.toBe(source.category?.id);
		expect(pasted.getText()).toBe('content');
		expect(pasted).toMatchObject({ startTime: 5000, endTime: 6000, duration: 1000 });
		expect(editTimelineAsset('cut')).toBe(true);
		expect(track.clips).toEqual([source]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getCustomClipTrack.clips).toHaveLength(2);
	});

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
