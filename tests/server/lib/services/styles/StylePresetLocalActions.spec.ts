import { readStyles } from '$lib/classes/styles/styleDocument';
import {
	importStyles,
	resetStyles
} from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/importActions';
import { importStylePreset } from '$lib/services/styles/StylePresetApplicationService';
import { highlightCategory } from '$lib/editor/styles/styleNavigation';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { VideoStyleSchemaService } from '$lib/classes/styles/VideoStyleSchemaService';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import { importImageClips } from '$lib/services/styles/imageClips';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import Settings, { type SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import {
	applyPreset,
	savePreset,
	updatePreset
} from '$lib/components/projectEditor/tabs/styleEditor/presets/actions/localActions';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { trackStylePresetSaved: vi.fn(), trackStylePresetApplied: vi.fn() }
}));
vi.mock('svelte-5-french-toast', () => ({ default: { success: vi.fn() } }));

/**
 * Construit un projet minimal avec une résolution, un style arabe et une piste personnalisée.
 * @returns {Project} Projet utilisable sans chargement de fichiers de styles.
 */
function createProject(): Project {
	const videoStyle = new VideoStyle();
	videoStyle.styles = [
		new StylesData('global', [
			new Category({
				id: 'general',
				styles: [new Style({ id: 'video-dimension', value: { width: 1920, height: 1080 } })]
			})
		]),
		new StylesData('arabic', [
			new Category({ id: 'text', styles: [new Style({ id: 'font-size', value: 90 })] })
		])
	];
	vi.spyOn(VideoStyleSchemaService, 'load').mockResolvedValue({
		globalDefaults: [],
		subtitleDefaults: [],
		compositeDefaults: []
	});
	return new Project(
		new ProjectDetail('Preset test', 'reciter'),
		new ProjectContent(new Timeline([new CustomTextTrack()]), [], undefined, videoStyle)
	);
}

describe('local style preset updates', () => {
	let original: SavedVideoStylePreset;

	beforeEach(() => {
		initializeClassRegistry();
		loadLocale('en');
		setLocale('en');
		globalState.currentProject = createProject();
		globalState.settings = new Settings();
		ProjectHistoryManager.resetForCurrentProject();
		vi.spyOn(Settings, 'save').mockResolvedValue();
		vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
		original = {
			id: 1,
			name: 'Mihrab',
			createdAt: '2026-01-01T00:00:00.000Z',
			updatedAt: '2026-01-01T00:00:00.000Z',
			resolution: { width: 1920, height: 1080 },
			data: globalState.getVideoStyle.exportStylesData(new Set())
		};
		globalState.settings.savedVideoStylePresets = [original, { ...original, id: 2, name: 'Azur' }];
	});

	afterEach(() => {
		vi.restoreAllMocks();
		ProjectHistoryManager.clear();
		globalState.currentProject = null;
		globalState.settings = undefined;
	});

	it('updates only the selected preset and preserves its identity and custom content', async () => {
		globalState.getStylesState.activeLocalPresetId = original.id;
		globalState.getVideoStyle.getStylesOfTarget('arabic').findStyle('font-size')!.value = 120;
		const clip = new CustomTextClip(new Category({ id: 'custom-text-test', styles: [] }));
		globalState.getCustomClipTrack.clips.push(clip);
		const another = new CustomTextTrack();
		another.clips.push(new CustomTextClip(new Category({ id: 'custom-text-test-2', styles: [] })));
		const content = globalState.currentProject!.content;
		content.timeline.tracks.push(another);
		importImageClips(
			content,
			[{ type: 'Asset', filePath: 'logo.png', id: 15, startTime: 0, endTime: 500 }],
			0
		);
		await updatePreset();

		const presets = globalState.settings!.savedVideoStylePresets;
		expect(presets).toHaveLength(2);
		expect(presets[0]).toMatchObject({
			id: original.id,
			name: original.name,
			createdAt: original.createdAt
		});
		expect(presets[0].updatedAt).not.toBe(original.updatedAt);
		expect(presets[0].data.customClips[0].id).toBe(clip.id);
		expect(presets[0].data.customClips[1].id).toBe(another.clips[0].id);
		expect(presets[0].data.imageClips?.[0].filePath).toBe('logo.png');
		const savedStyle = readStyles(presets[0].data.videoStyle);
		expect(
			savedStyle.styles.find((t) => t.target === 'arabic')!.findStyle('font-size')?.value
		).toBe(120);
		expect(presets[1]).toEqual({ ...original, id: 2, name: 'Azur' });
		expect(Settings.save).toHaveBeenCalledOnce();
	});

	it('does not update a preset when another project has no selection', async () => {
		globalState.getStylesState.activeLocalPresetId = original.id;
		globalState.currentProject = createProject();
		await updatePreset();
		expect(Settings.save).not.toHaveBeenCalled();
	});

	it('does not publish a preset over a newer edit, even after undo', async () => {
		const project = globalState.currentProject!;
		const { history } = getProjectSession(project);
		const video = project.content.videoStyle;
		const styles = video.getStylesOfTarget('arabic');
		const pending = importStyles(project, original.data, original.id);
		expect(history.inTransaction).toBe(false);
		expect(video.getStylesOfTarget('arabic')).toBe(styles);
		styles.setStyle('font-size', 120);
		expect(history.undo()).toBe(true);
		expect(await pending).toBe(false);
		expect(history.redo()).toBe(true);
		expect(styles.findStyle('font-size')!.value).toBe(120);
		expect(globalState.getStylesState.activeLocalPresetId).toBeNull();
	});

	it('targets the original style panel only while its editor is attached', () => {
		const project = globalState.currentProject!;
		highlightCategory(project, 'translation', 'en');
		const styles = project.projectEditorState.stylesEditor;
		expect(styles.currentSelection).toBe('translation');
		expect(styles.currentSelectionTranslation).toBe('en');
		expect(styles.scrollAndHighlight).toBe('en');
		globalState.currentProject = createProject();
		highlightCategory(project, 'global', 'verse-number');
		expect(styles.scrollAndHighlight).toBe('en');
		expect(globalState.getStylesState.scrollAndHighlight).toBeNull();
	});

	it('rejects a project switch and leaves the newer editor panel untouched', async () => {
		const project = globalState.currentProject!;
		const pending = importStyles(project, original.data);
		project.projectEditorState.stylesEditor.currentPanel = 'new-panel';
		globalState.currentProject = createProject();
		expect(await pending).toBe(false);
		expect(project.projectEditorState.stylesEditor.currentPanel).toBe('new-panel');
		expect(getProjectSession(project).history.canUndo).toBe(false);
		expect(getProjectSession(globalState.currentProject).history.canUndo).toBe(false);
	});

	it('applies a batch preset exclusively to its project while another editor is open', async () => {
		const other = createProject();
		const styles = other.content.videoStyle;
		const previous = styles.styles[0];
		const active = getProjectSession(globalState.currentProject!).history;
		const changed = getProjectSession(other).history;
		expect(await importStylePreset(other, original.data)).toBe(true);
		expect(active.canUndo).toBe(false);
		expect(styles.styles[0]).not.toBe(previous);
		expect(changed.undo()).toBe(true);
		expect(styles.styles[0]).toBe(previous);
		expect(changed.undo()).toBe(false);
	});

	it('does not borrow the cursor, fade or custom overlays of the active editor', () => {
		const other = createProject();
		globalState.getTimelineState.cursorPosition = 2000;
		globalState.getVideoStyle
			.getStylesOfTarget('global')
			.categories[0].styles.push(new Style({ id: 'fade-duration', value: 1000 }));
		const detached = other.content.videoStyle.getStylesOfTarget('arabic');
		const opacity = new Style({ id: 'opacity', value: 0, valueType: 'number' });
		opacity.setKeyframe(1000, 0);
		opacity.setKeyframe(2000, 1);
		detached.categories[0].styles.push(opacity);
		expect(detached.getEffectiveValue('opacity')).toBe(0);
		expect(detached.getEffectiveValue('opacity', undefined, 1500)).toBe(0.5);
		expect(opacity.getValueAt(1500)).toBe(0.5);
		expect(detached.getEffectiveValue('opacity', undefined, 1500)).toBe(0.5);
		const custom = new CustomTextClip(new Category({ id: 'custom-text-test', styles: [] }));
		globalState.getCustomClipTrack.clips.push(custom);
		expect(other.content.videoStyle.exportStylesData(new Set([custom.id])).customClips).toEqual([]);
	});

	it('rejects a reset that raced with a style edit during confirmation', async () => {
		const video = globalState.getVideoStyle;
		const pending = resetStyles(globalState.currentProject!);
		video.getStylesOfTarget('arabic').setStyle('font-size', 77);
		await pending;
		expect(globalState.getVideoStyle).toBe(video);
		expect(video.getStylesOfTarget('arabic').findStyle('font-size')?.value).toBe(77);
	});

	it('rolls back all preset styles when a text interval is invalid', async () => {
		const project = globalState.currentProject!;
		const { history } = getProjectSession(project);
		project.content.timeline.tracks.push(new CustomTextTrack());
		const video = project.content.videoStyle;
		const previous = video.styles[0];
		const preset = {
			...original.data,
			customClips: [{ ...new CustomTextClip().toJSON(), endTime: -1 }]
		};
		await expect(importStyles(project, preset)).rejects.toThrow('Invalid text interval');
		expect(video.styles[0]).toBe(previous);
		expect(history.canUndo).toBe(false);
		expect(history.inTransaction).toBe(false);
	});

	it('leaves the document intact when the catalogue cannot be loaded', async () => {
		const video = globalState.getVideoStyle;
		const previous = video.styles[0];
		vi.mocked(VideoStyleSchemaService.load).mockRejectedValueOnce(new Error('offline'));
		await expect(importStyles(globalState.currentProject!, original.data)).rejects.toThrow(
			'offline'
		);
		expect(video.styles[0]).toBe(previous);
		expect(ProjectHistoryManager.undo()).toBe(false);
	});

	it('groups preset application and selection in the same undo step', async () => {
		await applyPreset(original);
		expect(globalState.getStylesState.activeLocalPresetId).toBe(original.id);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getStylesState.activeLocalPresetId).toBeNull();
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(globalState.getStylesState.activeLocalPresetId).toBe(original.id);
	});

	it('selects the stored identity when New replaces a preset with the same name', async () => {
		await savePreset(original.name, new Set());
		expect(globalState.getStylesState.activeLocalPresetId).toBe(original.id);
		expect(globalState.settings!.savedVideoStylePresets).toHaveLength(2);
	});
});
