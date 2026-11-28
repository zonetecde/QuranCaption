import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import {
	editTimelineAsset,
	pasteTimelineAsset,
	selectTimelineClip,
	timelineAssetSelection
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import {
	Asset,
	AssetClip,
	AssetType,
	Category,
	Project,
	ProjectContent,
	ProjectDetail,
	ProjectEditorTabs,
	Style,
	StylesData,
	SubtitleClip,
	Timeline,
	TrackType,
	VideoStyle
} from '$lib/classes';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/Track.svelte';
import { CustomImageClip, CustomTextClip } from '$lib/classes/Clip.svelte';
import { globalState } from '$lib/runes/main.svelte';
import { applyStyleMutation } from '$lib/services/StyleMutationService';
import {
	getOverlayLayerOrder,
	ensureOverlayLayerOrder,
	getOverlayLayerZIndex,
	moveOverlayLayer,
	setOverlayLayerPosition
} from '$lib/services/OverlayLayerService';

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
		expect(getOverlayLayerZIndex('surah-name')).toBeLessThan(getOverlayLayerZIndex('arabic'));
		expect(getOverlayLayerZIndex('arabic')).toBeGreaterThan(getOverlayLayerZIndex('surah-name'));
		expect(getOverlayLayerZIndex('video-frame')).toBeGreaterThan(
			getOverlayLayerZIndex('verse-number')
		);
		expect(getOverlayLayerZIndex('surah-name')).toBeLessThan(getOverlayLayerZIndex('english'));
		const legacy = globalState.currentProject!.toJSON();
		delete (legacy.content as Record<string, unknown>).overlayLayerOrder;
		globalState.currentProject = Project.fromJSON(legacy) as Project;
		expect(globalState.currentProject.content.overlayLayerOrder).toEqual([]);
		expect(ensureOverlayLayerOrder(globalState.currentProject.content)).toBe(true);
		expect(globalState.currentProject.content.overlayLayerOrder).toContain('surah-name');
		expect(getOverlayLayerZIndex('surah-name')).toBeLessThan(getOverlayLayerZIndex('arabic'));
		expect(getOverlayLayerZIndex('arabic')).toBeGreaterThan(getOverlayLayerZIndex('surah-name'));
	});

	it('preserves explicit layer changes and restores the default order with undo and redo', () => {
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer('surah-name', -1, ['surah-name', 'arabic']);
		}
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual([]);
		expect(ProjectHistoryManager.undo()).toBe(false);
		moveOverlayLayer('surah-name', 1, ['surah-name', 'arabic']);
		expect(getOverlayLayerZIndex('surah-name')).toBeGreaterThan(getOverlayLayerZIndex('arabic'));
		expect(
			(Project.fromJSON(globalState.currentProject!.toJSON()) as Project).content.overlayLayerOrder
		).toEqual(globalState.currentProject!.content.overlayLayerOrder);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject!.content.overlayLayerOrder).toEqual([]);
		expect(getOverlayLayerZIndex('surah-name')).toBeLessThan(getOverlayLayerZIndex('arabic'));
		expect(getOverlayLayerZIndex('arabic')).toBeGreaterThan(getOverlayLayerZIndex('surah-name'));
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(getOverlayLayerZIndex('surah-name')).toBeGreaterThan(getOverlayLayerZIndex('arabic'));
	});

	it('moves past hidden layers, ignores bounds, and adds new layers without retaining deleted IDs', () => {
		const content = globalState.currentProject!.content;
		const original = getOverlayLayerOrder(content);
		moveOverlayLayer('arabic', -1, ['arabic', 'verse-number']);
		expect(content.overlayLayerOrder).toEqual([]);
		moveOverlayLayer('arabic', 1, ['arabic', 'verse-number']);
		expect(getOverlayLayerZIndex('arabic')).toBeGreaterThan(getOverlayLayerZIndex('verse-number'));
		content.overlayLayerOrder = ['deleted', 'arabic', 'arabic'];
		expect(getOverlayLayerOrder(content)).toEqual([
			'arabic',
			...original.filter((id) => id !== 'arabic')
		]);
	});

	it('undoes and redoes the default Z initialization when importing a legacy preset', async () => {
		const videoStyle = globalState.getVideoStyle;
		globalState.currentProject!.content.overlayLayerOrder = ['arabic', 'surah-name'];
		const schema = vi.spyOn(videoStyle, 'ensureStylesSchemaUpToDate').mockResolvedValue(false);
		try {
			await videoStyle.importStyles({ videoStyle: videoStyle.toJSON(), customClips: [] });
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
		moveOverlayLayer('surah-name', 1, ['surah-name', 'arabic']);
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
		moveOverlayLayer(imageId, -1, [imageId, 'arabic']);
		expect(image.category!.getStyle('above-overlay')!.value).toBe(false);
		moveOverlayLayer(imageId, 1, [imageId, 'arabic']);
		expect(image.category!.getStyle('above-overlay')!.value).toBe(true);
		expect(getOverlayLayerZIndex(imageId)).toBeGreaterThan(getOverlayLayerZIndex('arabic'));
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(getOverlayLayerOrder(globalState.currentProject!.content)[0]).toBe(imageId);
	});

	it('sets a bounded layer position and undoes a multi-layer slider change in one step', () => {
		setOverlayLayerPosition('surah-name', 999);
		const content = globalState.currentProject!.content;
		expect(getOverlayLayerOrder(content).at(-1)).toBe('surah-name');
		const savedOrder = [...content.overlayLayerOrder];
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer('surah-name', 1, ['reciter-name', 'surah-name']);
			setOverlayLayerPosition('surah-name', 999);
		}
		expect(content.overlayLayerOrder).toEqual(savedOrder);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(getOverlayLayerOrder(globalState.currentProject!.content)[0]).toBe('surah-name');
		expect(ProjectHistoryManager.undo()).toBe(false);
		for (let attempt = 0; attempt < 5; attempt++) {
			moveOverlayLayer('surah-name', -1, ['reciter-name', 'surah-name']);
			setOverlayLayerPosition('surah-name', -999);
		}
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('undoes and redoes a subtitle insertion and removal', () => {
		const subtitleTrack = globalState.getSubtitleTrack;
		subtitleTrack.clips.push(new SubtitleClip(0, 1000, 1, 1, 0, 0, 'text', [], true, true, {}));
		const subtitleId = subtitleTrack.clips[0].id;
		globalState.getSubtitlesEditorState.editSubtitle = subtitleTrack.clips[0] as SubtitleClip;
		globalState.getSubtitlesEditorState.pendingSplitEditNextId = 42;

		ProjectHistoryManager.track('remove test subtitle', () => {
			subtitleTrack.removeClip(subtitleTrack.clips[0].id, true);
		});
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
		expect(globalState.getSubtitlesEditorState.pendingSplitEditNextId).toBeNull();

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		expect(globalState.getSubtitleTrack.clips[0]).toBeInstanceOf(SubtitleClip);
		expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(subtitleId);
		expect(globalState.getSubtitlesEditorState.pendingSplitEditNextId).toBe(42);

		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);
		expect(globalState.getSubtitlesEditorState.editSubtitle).toBeNull();
		expect(globalState.getSubtitlesEditorState.pendingSplitEditNextId).toBeNull();
	});

	it('keeps subtitle editing active when removing another subtitle', () => {
		const subtitleTrack = globalState.getSubtitleTrack;
		const editedSubtitle = new SubtitleClip(0, 999, 1, 1, 0, 0, 'first', [], true, true, {});
		const otherSubtitle = new SubtitleClip(1000, 1999, 1, 2, 0, 0, 'second', [], true, true, {});
		subtitleTrack.clips = [editedSubtitle, otherSubtitle];
		globalState.getSubtitlesEditorState.editSubtitle = editedSubtitle;
		globalState.getSubtitlesEditorState.pendingSplitEditNextId = 42;

		subtitleTrack.removeClip(otherSubtitle.id, true);

		expect(subtitleTrack.clips).toHaveLength(1);
		expect(globalState.getSubtitlesEditorState.editSubtitle?.id).toBe(editedSubtitle.id);
		expect(globalState.getSubtitlesEditorState.pendingSplitEditNextId).toBe(42);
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

		expect(assetTrack.splitAssetClip(originalClip.id)).toBe(true);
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

		expect(assetTrack.splitAssetClip(clip.id)).toBe(true);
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

	it('copies the selected audio clip over an existing clip at the playhead', () => {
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
			projectId: project.detail.id,
			trackType: track.type,
			clipId: clip.id
		};
		globalState.getTimelineState.cursorPosition = 1500;

		expect(editTimelineAsset('copy')).toBe(true);
		expect(pasteTimelineAsset()).toBe(true);
		expect(track.clips).toHaveLength(2);
		expect(track.clips[1]).toMatchObject({
			assetId: asset.id,
			startTime: 1500,
			endTime: 3500,
			sourceStartTime: 1000,
			volumePercent: 160
		});
		expect(track.clips[1].id).not.toBe(clip.id);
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
		styles.overrides[clip.id] = { 'media-scale': 125 };
		styles.overrideKeyframes[clip.id] = { 'media-scale': [{ time: 350, value: 130 }] };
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
		expect(styles.overrides[pastedId]).toEqual({ 'media-scale': 125 });
		expect(styles.overrideKeyframes[pastedId]).toEqual({
			'media-scale': [{ time: 3350, value: 130 }]
		});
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
		styles.selectOnlyVideo(second);
		timelineAssetSelection.current = {
			projectId: project.detail.id,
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

	it('pastes subtitles into an empty span with their relative word timings', () => {
		const track = globalState.getSubtitleTrack;
		globalState.currentProject!.content.timeline.tracks.push(new AssetTrack(TrackType.Audio));
		const source = new SubtitleClip(1000, 2000, 1, 1, 0, 0, 'word', [], false, false);
		source.alignmentMetadata = {
			source: 'api',
			segment: 1,
			refFrom: '1:1:1',
			refTo: '1:1:1',
			matchedText: 'word',
			timeFrom: 1,
			timeTo: 2,
			words: [{ word: 'word', location: '1:1:1', start: 0, end: 1 }]
		};
		track.clips = [source];
		selectTimelineClip(track, source.id);
		expect(editTimelineAsset('copy')).toBe(true);
		expect(pasteTimelineAsset(1500)).toBe(true);
		expect(track.clips).toHaveLength(1);
		expect(pasteTimelineAsset(3000)).toBe(true);
		expect(track.clips[1]).toMatchObject({
			startTime: 3000,
			endTime: 4000,
			alignmentMetadata: { timeFrom: 3, timeTo: 4, words: source.alignmentMetadata?.words }
		});
	});

	it('restores serialized classes after undo', () => {
		const subtitleTrack = globalState.getSubtitleTrack;

		ProjectHistoryManager.track('add test subtitle', () => {
			subtitleTrack.clips.push(new SubtitleClip(0, 1000, 1, 1, 0, 0, 'text', [], true, true, {}));
		});

		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.currentProject).toBeInstanceOf(Project);
		expect(globalState.currentProject?.content.videoStyle).toBeInstanceOf(VideoStyle);
		expect(
			globalState.currentProject?.content.timeline.getFirstTrack(TrackType.Subtitle)
		).toBeInstanceOf(SubtitleTrack);
	});
});
