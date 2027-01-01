import { screenDefaults } from '$lib/core/screenEffects';
import LibraryHeader from '$lib/components/projectEditor/tabs/styleEditor/LibraryHeader.svelte';
import { toggleComposition } from '$lib/components/projectEditor/tabs/styleEditor/StyleTarget.svelte';
import RecitersManager from '$lib/classes/quran/Reciter';
import { ProjectService } from '$lib/services/project/ProjectService';
import { placeLayer } from '$lib/services/styles/OverlayLayerService';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { effectPreview } from '$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte';
import StyleElements from '$lib/components/projectEditor/tabs/styleEditor/StyleElements.svelte';
import StyleLibrary from '$lib/components/projectEditor/tabs/styleEditor/StyleLibrary.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { Category, Style, StylesData } from '$lib/classes/styles';
import VerseRangeCropModal from '$lib/components/modals/tools/VerseRangeCropModal.svelte';
import {
	inspector as styleInspector,
	textSelection
} from '$lib/editor/selection/textSelection.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { page, userEvent } from 'vitest/browser';
import { Asset } from '$lib/classes/media/Asset.svelte';
import {
	AssetClip,
	CustomTextClip,
	PredefinedSubtitleClip,
	SubtitleClip,
	markClipAsVerified
} from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { AssetType, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { Duration } from '$lib/classes/timeline/Duration';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { addFreeText } from '$lib/components/projectEditor/timeline/timelineLanes';
import { PredefinedSubtitleTranslation } from '$lib/classes/translations/Translation.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import ModalManager from '$lib/components/modals/ModalManager';
import { AssetTrack, SubtitleTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import ClipInspector from '$lib/components/projectEditor/tabs/videoEditor/ClipInspector.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import TimelineClip from '$lib/components/projectEditor/timeline/track/Clip.svelte';
import WbwSubtitleClipEditor from '$lib/components/projectEditor/timeline/track/WbwSubtitleClipEditor.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { enterManualWordByWordEdit } from '$lib/services/translations/WbwHelper';

vi.mock('@tauri-apps/api/webview', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/webview')>()),
	getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() })
}));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	convertFileSrc: (path: string) => path,
	invoke: vi.fn(async () => [])
}));

import Settings from '$lib/classes/settings/Settings.svelte';
import TimelineView from '$lib/components/projectEditor/timeline/Timeline.svelte';
import {
	selectTimelineClip,
	timelineAssetSelection
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import '../../../../../../../src/app.css';

const originalSettings = globalState.settings;
const originalProject = globalState.currentProject;

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	const timeline = new Timeline([
		new AssetTrack(TrackType.Video),
		new AssetTrack(TrackType.Audio),
		new SubtitleTrack(),
		new CustomTextTrack()
	]);
	globalState.currentProject = new Project(
		new ProjectDetail('Trim test', ''),
		new ProjectContent(timeline)
	);
	globalState.getTimelineState.zoom = 1000;
});

afterEach(() => {
	cleanup();
	globalState.settings = originalSettings;
	styleInspector.effectKey = undefined;

	timelineAssetSelection.current = null;
	globalState.currentProject = originalProject;
	ProjectHistoryManager.resetForCurrentProject();
});

it.each([
	[false, 'ai-low-confidence', 'review-band-low-confidence'],
	[true, 'ai-coverage-gap', 'review-band-coverage']
] as const)(
	'prioritizes coverage over confidence until an explicit review (gap: %s)',
	async (gap, full, band) => {
		globalState.settings = new Settings();
		const clip = new SubtitleClip(100, 1600, 1, 1, 0, 1, 'Verse', [], true, false);
		clip.needsReview = true;
		clip.needsCoverageReview = gap;
		globalState.getRecitationTrack.clips = [clip];
		const { container } = render(TimelineView);
		container.style.height = '600px';
		await tick();
		try {
			globalState.shared.guidedReviewId = clip.id;
			globalState.getTimelineState.cursorPosition = 100;
			await tick();
			globalState.shared.guidedReviewId = null;
			await tick();
			expect(clip.hasBeenVerified).toBe(false);
			expect(container.querySelector('.' + full)).toBeTruthy();
			if (gap) expect(container.querySelector('.ai-low-confidence')).toBeNull();
			globalState.getTimelineState.cursorPosition = 400;
			await tick();
			expect(clip.hasBeenVerified).toBe(false);
			markClipAsVerified(clip);
			await tick();
			expect(clip.hasBeenVerified).toBe(true);
			expect(container.querySelector('.' + band)).toBeTruthy();
			clip.markAsManualEdit();
			clip.needsWbwTimestampReview = true;
			await tick();
			expect(container.querySelector('.ai-low-confidence')).toBeNull();
			expect(container.querySelector('.review-band')).toBeNull();
		} finally {
			globalState.shared.guidedReviewId = null;
		}
	}
);

it('toggles Tracks on the first repeated click and handles keyboard and outside dismissal', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const { container, unmount } = render(TimelineView);
	container.style.height = '600px';
	const trigger = container.querySelector<HTMLButtonElement>(
		'.timeline-toolbar button[aria-haspopup=menu]'
	)!;
	const button = page.elementLocator(trigger);
	await button.click();
	expect(trigger.getAttribute('aria-expanded')).toBe('true');
	await button.click();
	expect(document.querySelector('[role=menu]')).toBeNull();

	trigger.focus();
	await userEvent.keyboard('{Enter}');
	const items = document.querySelectorAll<HTMLElement>('[role=menuitem]');
	expect(items.length).toBe(3);
	expect(document.activeElement).toBe(items[0]);
	expect(items[0].offsetHeight).toBeLessThan(36);
	await userEvent.keyboard('{ArrowUp}');
	expect(document.activeElement).toBe(items[2]);
	await userEvent.keyboard('{Home}{ArrowDown}');
	expect(document.activeElement).toBe(items[1]);
	await userEvent.keyboard('{Escape}');
	expect(document.activeElement).toBe(trigger);
	expect(document.querySelector('[role=menu]')).toBeNull();

	const count = globalState.currentProject!.content.timeline.tracks.length;
	await userEvent.keyboard('{Enter}{ArrowDown}{Enter}');
	expect(globalState.currentProject!.content.timeline.tracks).toHaveLength(count + 1);
	expect(document.querySelector('[role=menu]')).toBeNull();

	await button.click();
	container.addEventListener('pointerdown', (event) => event.stopPropagation(), { once: true });
	container.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
	await tick();
	expect(document.querySelector('[role=menu]')).toBeNull();
	await button.click();
	window.dispatchEvent(new Event('blur'));
	await tick();
	expect(document.querySelector('[role=menu]')).toBeNull();
	await button.click();
	expect(document.querySelectorAll('[role=menu]')).toHaveLength(1);
	await unmount();
	expect(document.querySelector('[role=menu]')).toBeNull();
});

it('applies remapped timeline keys immediately and prioritizes focused track commands', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const { container } = render(TimelineView);
	const snap = container.querySelector<HTMLButtonElement>('.timeline-toolbar [aria-pressed]')!;
	const initial = snap.ariaPressed;
	const track = container.querySelector<HTMLButtonElement>('.track-left-part .title')!;
	const keys = globalState.settings.shortcuts.MONTAGE;
	keys.HIDE_TRACK.keys = ['shift+j'];
	keys.SNAP.keys = ['shift+j'];
	await tick();
	expect(snap.title).toContain('J');
	await userEvent.keyboard('s');
	expect(snap.ariaPressed).toBe(initial);
	track.focus();
	await userEvent.keyboard('{Shift>}j{/Shift}');
	expect(snap.ariaPressed).toBe(initial);
	snap.focus();
	await userEvent.keyboard('{Shift>}j{/Shift}');
	expect(snap.ariaPressed).not.toBe(initial);
});

it('deletes extra custom tracks and confirms only when they contain clips', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const timeline = project.content.timeline;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('show-surah-name', true);
	styles.setStyle('surah-name-always-show', false);
	const filled = new CustomTextTrack();
	const clip = filled.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
	const empty = new CustomTextTrack();
	timeline.tracks.push(filled, empty);
	const confirm = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
	try {
		const { container } = render(TimelineView, { showTextTrack: true });
		container.style.height = '600px';
		const menus = container.querySelectorAll<HTMLButtonElement>(
			'[data-kind=CustomClip] .track-left-part [aria-haspopup=menu]'
		);
		/** @param {number} index Piste à supprimer. @returns {Promise<void>} */
		async function remove(index: number): Promise<void> {
			menus[index].click();
			await tick();
			const items = document.querySelectorAll<HTMLElement>('[role=menuitem]');
			const action = Array.from(items).find((item) => item.textContent?.includes('Delete track'));
			expect(action).toBeDefined();
			action!.click();
			await tick();
		}
		await remove(2);
		expect(timeline.tracks).not.toContain(empty);
		expect(confirm).not.toHaveBeenCalled();
		await remove(1);
		expect(confirm).toHaveBeenCalledOnce();
		expect(timeline.tracks).not.toContain(filled);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(timeline.tracks).toContain(filled);
		expect(filled.clips).toEqual([clip]);
		await tick();
		await remove(0);
		expect(confirm).toHaveBeenCalledTimes(2);
		expect(styles.findStyle('show-surah-name')?.value).toBe(false);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(styles.findStyle('show-surah-name')?.value).toBe(true);
	} finally {
		confirm.mockRestore();
	}
});

it('moves a selected track both ways after the header loses DOM focus', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const tracks = project.content.timeline.tracks;
	tracks.push(new AssetTrack(TrackType.Audio));
	const before = tracks.map((track) => track.id);
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const header = container.querySelector<HTMLButtonElement>('[data-kind="Audio"] .title')!;
	header.click();
	await tick();
	expect(header.ariaPressed).toBe('true');
	await userEvent.keyboard('{ArrowDown}');
	expect(tracks[1].id).toBe(before.at(-1));
	await userEvent.keyboard('{ArrowUp}');
	expect(tracks.map((track) => track.id)).toEqual(before);
});

it('uses only the configured wheel modifiers for zoom', () => {
	globalState.settings = new Settings();
	const view = globalState.getTimelineState;
	view.zoom = 80;
	const { container } = render(TimelineView);
	const timeline = container.querySelector('.timeline-container')!;
	globalState.settings.shortcuts.TIMELINE.ZOOM.keys = ['shift+wheel'];
	timeline.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1, ctrlKey: true }));
	expect(view.zoom).toBe(80);
	timeline.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1, shiftKey: true }));
	expect(view.zoom).toBeLessThan(80);
});

it('shows translation-specific styles and keyframes at the bottom right of the source clip', async () => {
	globalState.settings = new Settings();
	const { projectTranslation, videoStyle } = globalState.currentProject!.content;
	const clip = new SubtitleClip(0, 2000, 67, 3, 0, 1, 'test', [], false, false);
	globalState.getSubtitleTrack.clips = [clip];
	globalState.getTimelineState.zoom = 100;
	projectTranslation.addedTranslationEditions.push(
		new Edition('fr', 'fr', 'Rachid Maach', 'French', 'ltr', '', '', '', '')
	);
	const layer = await VideoStyleFactory.createTranslationStyles('fr', false);
	layer.overrides[clip.id] = {
		'text-color': '#c56d6d',
		'animation-0': '{"variant":0,"duration":250}'
	};
	layer.overrideKeyframes[clip.id] = { opacity: [{ time: 100, value: 50 }] };
	videoStyle.styles.push(layer);
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const source = container.querySelector<HTMLElement>('[data-subtitle-id="' + clip.id + '"]')!;
	const badge = source.querySelector('button[aria-label*="Rachid Maach"]')!;
	const bounds = source.getBoundingClientRect();
	const icon = badge.getBoundingClientRect();
	expect(icon.left).toBeGreaterThan(bounds.left + bounds.width / 2);
	expect(icon.top).toBeGreaterThan(bounds.top + bounds.height / 2);
	badge.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	const hint = source.querySelector('[role="tooltip"]:popover-open')!;
	expect(hint.textContent).toContain('Selected Clips');
	expect(hint.textContent).toContain('Text Color · #c56d6d');
	expect(hint.textContent).toContain('Typography');
	expect(hint.textContent).toContain('In · Fade');
	expect(hint.textContent).toContain('Opacity ◆');
	badge.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
	expect(hint.matches(':popover-open')).toBe(false);
	delete layer.overrides[clip.id];
	delete layer.overrideKeyframes[clip.id];
	await expect.poll(() => source.querySelector('.clip-badges')).toBeNull();
});

it('keeps the subtitle menu on screen and reflects configured and cleared shortcuts', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const shortcut = globalState.settings.shortcuts.SUBTITLES_EDITOR.REMOVE_SUBTITLE_AT_CURSOR;
	shortcut.keys = ['q', 'arrowleft'];
	globalState.getTimelineState.zoom = 60;
	const subtitle = new PredefinedSubtitleClip(0, 1600, 'Sadaqa', '', false, null, null);
	globalState.getSubtitleTrack.clips = [subtitle];
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const element = container.querySelector('[data-edit-clip="' + subtitle.id + '"]')!;
	element.dispatchEvent(
		new MouseEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
			button: 2,
			clientX: 1119,
			clientY: 799
		})
	);
	await tick();
	const menu = document.querySelector<HTMLElement>('[role=menu]')!;
	expect(menu.getBoundingClientRect().right).toBeLessThan(window.innerWidth);
	expect(menu.getBoundingClientRect().bottom).toBeLessThan(window.innerHeight);
	expect(menu.textContent).toContain('Q / ←');
	element.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, pointerType: 'touch' }));
	await tick();
	expect(menu.isConnected).toBe(true);
	const next = globalState.settings.clone();
	next.shortcuts.SUBTITLES_EDITOR.REMOVE_SUBTITLE_AT_CURSOR.keys = [];
	globalState.settings = next;
	await tick();
	expect(menu.textContent).not.toContain('Q / ←');
});

/**
 * Mount a visible media clip with the same inspector and session as the timeline.
 * @param {TrackType} type Media lane.
 * @param {number} [duration] Clip length in milliseconds.
 * @returns {Promise<object>} Editable clip and rendered controls.
 */
async function mountEnvelope(type: TrackType, duration = 4000) {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	globalState.settings.persistentUiState.showWaveforms = false;
	globalState.getTimelineState.zoom = 100;
	const asset = new Asset();
	asset.type = type === TrackType.Video ? AssetType.Video : AssetType.Audio;
	asset.duration = new Duration(duration);
	globalState.currentProject!.content.assets.push(asset);
	const track = type === TrackType.Video ? globalState.getVideoTrack : globalState.getAudioTrack;
	const clip = new AssetClip(0, duration, asset.id);
	track.clips = [clip];
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const inspector = render(ClipInspector, { selected: { track, clip } }).container;
	await tick();
	const panel = container.querySelector<HTMLElement>('.envelope')!;
	return { clip, track, panel, inspector };
}

it('fades link icons for hovered media, individual subtitles and selected audio', async () => {
	const { clip, track, panel } = await mountEnvelope(TrackType.Audio);
	const other = new AssetClip(4000, 5000, clip.assetId);
	track.clips.push(other);
	const first = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'First', [], false, false);
	const second = new PredefinedSubtitleClip(1000, 2000, 'Amin', '', false, null, null);
	const third = new SubtitleClip(4000, 5000, 1, 2, 0, 1, 'Third', [], false, false);
	first.audioClipId = second.audioClipId = clip.id;
	third.audioClipId = other.id;
	const video = new AssetClip(0, 4000, clip.assetId);
	clip.linkId = video.linkId = 42;
	globalState.getVideoTrack.clips = [video];
	globalState.getSubtitleTrack.clips = [first, second, third];
	await tick();
	const captions = Array.from(document.querySelectorAll('[data-subtitle-id]'));
	expect(captions).toHaveLength(3);
	const audio = panel.closest('[data-edit-clip]')!;
	const picture = document.querySelector(`[data-edit-clip="${video.id}"]`)!;
	/** Vérifie les chaînes après les fondus d'entrée et de sortie.
	 * @param {Element[]} visible Clips dont la chaîne doit apparaître.
	 * @returns {Promise<void>} Fin des animations.
	 */
	async function expectLinks(...visible: Element[]) {
		await vi.waitFor(() => {
			for (const item of [audio, picture, ...captions]) {
				const icon = Array.from(item.querySelectorAll('span')).find(
					(s) => s.textContent?.trim() === 'link'
				);
				if (visible.includes(item)) expect(icon && getComputedStyle(icon).opacity).toBe('0.5');
				else expect(icon).toBeUndefined();
			}
		});
	}

	await expectLinks();
	audio.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expectLinks(audio, picture, captions[0], captions[1]);
	audio.dispatchEvent(new PointerEvent('pointerleave'));
	await expectLinks();
	picture.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expectLinks(audio, picture);
	picture.dispatchEvent(new PointerEvent('pointerleave'));
	selectTimelineClip(track, clip.id);
	await expectLinks(captions[0], captions[1]);
	captions[0].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expectLinks(audio, captions[0]);
	captions[0].dispatchEvent(new PointerEvent('pointerleave'));
	await expectLinks(captions[0], captions[1]);
	selectTimelineClip(track, other.id);
	await expectLinks(captions[2]);
	selectTimelineClip(globalState.getSubtitleTrack, first.id);
	await expectLinks();
	clip.linkId = video.linkId = null;
	captions[1].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expectLinks(audio, captions[1]);
});

it('syncs both animation handles with the selected screen effect', async () => {
	await page.viewport(1120, 800);
	globalState.getTimelineState.zoom = 100;
	globalState.settings = new Settings();
	const { screenEffects } = globalState.currentProject!.content;
	screenEffects.fireflies = { ...screenDefaults('fireflies'), end: 4000 };
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	await tick();
	const panel = container.querySelector<HTMLElement>('[data-animation-clip]')!;
	const editor = globalState.currentProject!.projectEditorState;
	editor.currentTab = ProjectEditorTabs.Animations;
	editor.stylesEditor.screenMode = false;
	styleInspector.open = false;
	panel.click();
	await tick();
	expect(editor.stylesEditor).toMatchObject({
		animationTab: 'animation',
		screenMode: true,
		screenId: 'fireflies'
	});
	expect(styleInspector.open).toBe(true);
	screenEffects.fireflies.fadeIn = 500;
	await tick();
	expect(panel.querySelector<HTMLElement>('.shade')?.style.width).toBe('12.5%');
	expect(panel.querySelector('[data-curve]')).toBeNull();
	for (const [edge, dx] of [
		['fadeIn', 50],
		['fadeOut', -50]
	] as const) {
		const handle = panel.querySelector<HTMLElement>('[data-fade=' + edge + ']')!;
		const rect = handle.getBoundingClientRect();
		const down = { bubbles: true, clientX: rect.left + 7, clientY: rect.top + 7 };
		expect(document.elementFromPoint(down.clientX, down.clientY)).toBe(handle);
		handle.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientX: down.clientX + dx })
		);
		document.dispatchEvent(new PointerEvent('pointerup', down));
		await tick();
	}
	expect(screenEffects.fireflies).toMatchObject({
		fadeIn: 1000,
		fadeOut: 500,
		start: 0,
		end: 4000
	});
	expect(globalState.getStylesState.screenId).toBe('fireflies');
	panel
		.querySelector('[data-fade=fadeIn]')!
		.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	expect(screenEffects.fireflies.fadeIn).toBe(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(screenEffects.fireflies.fadeIn).toBe(1000);
});

it('edits free text fades with the shared timeline handles', async () => {
	await page.viewport(1120, 800);
	globalState.getTimelineState.zoom = 100;
	globalState.settings = new Settings();
	const clip = new CustomTextClip(VideoStyleFactory.createCustomCategory(), 0, 4000);
	globalState.getCustomClipTrack.clips = [clip];
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	await tick();
	const panel = container.querySelector('[data-edit-clip="' + clip.id + '"]')!;
	const flags = globalState.currentProject!.content.layerFlags;
	flags['custom:' + clip.id] = { locked: true };
	await tick();
	expect(panel.querySelector('[data-fade=fadeIn]')?.closest('[inert]')).toBeTruthy();
	delete flags['custom:' + clip.id];
	await tick();
	expect(panel.querySelector<HTMLElement>('.shade:not(.out)')?.style.width).toBe('12.5%');
	expect(panel.querySelector<HTMLElement>('.shade.out')?.style.width).toBe('12.5%');
	for (const [selector, dx, dy] of [
		['[data-fade=fadeIn]', 50, 0],
		['[data-fade=fadeOut]', -50, 0],
		['[data-curve=fadeInCurve]', 0, -12]
	] as const) {
		const handle = panel.querySelector<HTMLElement>(selector)!;
		const rect = handle.getBoundingClientRect();
		const down = { bubbles: true, clientX: rect.left + 7, clientY: rect.top + 7 };
		expect(document.elementFromPoint(down.clientX, down.clientY) === handle).toBe(true);
		handle.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', {
				...down,
				clientX: down.clientX + dx,
				clientY: down.clientY + dy
			})
		);
		document.dispatchEvent(new PointerEvent('pointerup', down));
		await tick();
	}
	expect(clip.adjustments.fadeIn).toBe(1000);
	expect(clip.adjustments.fadeOut).toBe(1000);
	expect(clip.adjustments.fadeInCurve).toBeGreaterThan(0);
	expect(clip.startTime).toBe(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.adjustments.fadeInCurve).toBeUndefined();
	expect(ProjectHistoryManager.redo()).toBe(true);
	panel
		.querySelector('[data-fade=fadeIn]')!
		.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	await tick();
	expect(panel.querySelector('.shade:not(.out)')).toBeNull();
	expect(panel.querySelector<HTMLElement>('.shade.out')?.style.width).toBe('25%');
});

it('limits both text fade controls to a short trim and restores the original envelope', async () => {
	globalState.settings = new Settings();
	const clip = globalState.getCustomClipTrack.addCustomClip(
		VideoStyleFactory.createCustomCategory(),
		0,
		200
	);
	const { container } = render(TimelineView);
	const inspector = render(ClipInspector, { textLayer: 'custom:' + clip.id }).container;
	await tick();
	const fade = inspector.querySelector<HTMLInputElement>(
		'[data-property=fadeIn] input[type=number]'
	)!;
	expect(fade.max).toBe('200');
	expect(fade.valueAsNumber).toBe(200);
	expect(clip.adjustments.fadeIn).toBe(500);
	expect(clip.category?.styles.some((style) => style.id === 'fade-in')).toBe(false);
	expect(inspector.querySelector('[data-property=fadeIn] .keys')).toBeNull();
	expect(inspector.querySelector('[data-property=opacity] .keys')).toBeTruthy();
	const ramps = container.querySelectorAll<SVGElement>('.shade svg');
	expect(ramps).toHaveLength(2);
	for (const ramp of ramps) expect(ramp.style.clipPath).toContain('50%');
	const handles = container.querySelectorAll<HTMLElement>('.shade .bend');
	expect(handles[0].getBoundingClientRect().right).toBeLessThan(
		handles[1].getBoundingClientRect().left
	);
	clip.setEndTime(2000);
	await tick();
	expect(fade.valueAsNumber).toBe(500);
	expect(ramps[0].style.clipPath).toBe('');
	clip.adjustments.fadeInCurve = 100;
	inspector
		.querySelector<HTMLElement>('[data-property=fadeIn] .caption')!
		.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
	await tick();
	expect(clip.adjustments.fadeInCurve).toBeUndefined();
	expect(fade.valueAsNumber).toBe(0);
});

it('keeps long fades independently accessible and preserves balance markers', async () => {
	const { clip, panel, inspector } = await mountEnvelope(TrackType.Audio, 12000);
	clip.adjustments = { fadeIn: 6000, fadeOut: 6000 };
	clip.curves.balance = [{ time: 500, value: 30 }];
	clip.curves.volumePercent = [{ time: 1500, value: 85 }];
	panel.querySelector('button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
	document.dispatchEvent(new PointerEvent('pointerup'));
	await tick();
	const [left, right] = Array.from(panel.querySelectorAll('[data-fade]'), (el) =>
		el.getBoundingClientRect()
	);
	expect(left.bottom).toBeLessThanOrEqual(right.top);
	expect(
		inspector.querySelector<HTMLInputElement>('[data-property=fadeIn] input[type=range]')!
			.valueAsNumber
	).toBe(6000);
	expect(panel.parentElement!.querySelectorAll('[data-keyframe-marker]')).toHaveLength(1);
	expect(panel.querySelectorAll('[data-volume-key]')).toHaveLength(1);
});

it.each([TrackType.Video, TrackType.Audio])(
	'edits %s fades in place and rolls back a cancelled gesture',
	async (type) => {
		const { clip, track, panel, inspector } = await mountEnvelope(type);
		const handle = panel.querySelector<HTMLElement>('[data-fade=fadeIn]')!;
		const rect = handle.getBoundingClientRect();
		const down = { bubbles: true, clientX: rect.left + 7, clientY: rect.top + 7 };
		expect(document.elementFromPoint(down.clientX, down.clientY) === handle).toBe(true);
		handle.dispatchEvent(new PointerEvent('pointerdown', down));
		for (const dx of [35, 100])
			document.dispatchEvent(
				new PointerEvent('pointermove', { ...down, clientX: down.clientX + dx })
			);
		await tick();
		expect(clip.adjustments.fadeIn).toBe(1000);
		expect(getComputedStyle(panel).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		expect(document.querySelector('.gain-hint')?.textContent).toContain(' s');
		expect(
			inspector.querySelector<HTMLInputElement>('[data-property=fadeIn] input[type=number]')!
				.valueAsNumber
		).toBe(clip.adjustments.fadeIn);
		document.dispatchEvent(new PointerEvent('pointerup', down));
		expect(clip.startTime).toBe(0);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(clip.adjustments.fadeIn).toBeUndefined();
		expect(ProjectHistoryManager.redo()).toBe(true);
		await tick();
		const bend = panel.querySelector<HTMLElement>('[data-curve=fadeInCurve]')!;
		const center = bend.getBoundingClientRect();
		expect(document.elementFromPoint(center.left + 7, center.top + 7) === bend).toBe(true);
		bend.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientY: down.clientY - 12 })
		);
		expect(clip.adjustments.fadeInCurve).toBeGreaterThan(0);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(clip.adjustments.fadeInCurve).toBeUndefined();
		handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		expect(clip.adjustments.fadeIn).toBeUndefined();
		const end = panel.querySelector<HTMLElement>('[data-fade=fadeOut]')!;
		end.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientX: down.clientX - 100 })
		);
		document.dispatchEvent(new PointerEvent('pointerup', down));
		expect(clip.adjustments.fadeOut).toBe(1000);
		await tick();
		const slider = inspector.querySelector<HTMLInputElement>(
			'[data-property=fadeOutCurve] input[type=range]'
		)!;
		adjust(slider, '-75');
		slider.dispatchEvent(new Event('change'));
		await tick();
		expect(panel.querySelector<HTMLElement>('[data-curve=fadeOutCurve]')!.style.top).toBe('68.75%');
		track.locked = true;
		await tick();
		expect(panel.inert).toBe(true);
	}
);

it('edits gain, inserts, moves and deletes volume keys without moving the audio clip', async () => {
	const { clip, panel, inspector } = await mountEnvelope(TrackType.Audio);
	const line = panel.querySelector<SVGElement>('.hit')!;
	const rect = panel.querySelector('.level')!.getBoundingClientRect();
	const down = { bubbles: true, clientX: rect.left + 100, clientY: rect.top + rect.height / 2 };
	expect(document.elementFromPoint(down.clientX, down.clientY) === line).toBe(true);
	line.dispatchEvent(new PointerEvent('pointerdown', down));
	document.dispatchEvent(new PointerEvent('pointermove', { ...down, clientY: down.clientY + 10 }));
	await tick();
	expect(document.querySelector('.gain-hint')?.textContent).toMatch(/^-[\d.]+ dB$/);
	expect(clip.volumePercent).toBeLessThan(100);
	expect(getComputedStyle(panel).backgroundColor).toBe('rgba(0, 0, 0, 0)');
	document.dispatchEvent(new PointerEvent('pointerup', down));
	const slider = inspector.querySelector<HTMLInputElement>(
		'[data-property=volumePercent] input[type=range]'
	)!;
	expect(slider.valueAsNumber).toBeCloseTo(clip.volumePercent, 0);
	line.dispatchEvent(new MouseEvent('dblclick', down));
	expect(clip.volumePercent).toBe(100);
	for (const x of [100, 300])
		line.dispatchEvent(new MouseEvent('click', { ...down, altKey: true, clientX: rect.left + x }));
	await tick();
	const keys = clip.curves.volumePercent!;
	expect(keys).toHaveLength(2);
	const point = panel.querySelector<HTMLButtonElement>('[data-volume-key]')!;
	point.dispatchEvent(new PointerEvent('pointerdown', down));
	document.dispatchEvent(
		new PointerEvent('pointermove', {
			...down,
			clientX: down.clientX + 45,
			clientY: down.clientY + 5,
			shiftKey: true
		})
	);
	document.dispatchEvent(new PointerEvent('pointerup', down));
	expect(keys[0].time).toBe(1450);
	expect(keys[0].value).toBe(100);
	line.dispatchEvent(new PointerEvent('pointerdown', { ...down, clientX: rect.left + 200 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...down, clientY: down.clientY - 6 }));
	document.dispatchEvent(new PointerEvent('pointerup', down));
	expect(keys[0].value).toBeGreaterThan(100);
	expect(keys[1].value).toBe(keys[0].value);
	point.focus();
	await tick();
	point.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' }));
	expect(clip.curves.volumePercent).toHaveLength(1);
	expect(clip.startTime).toBe(0);
	expect(globalState.getAudioTrack.clips).toHaveLength(1);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.curves.volumePercent).toHaveLength(2);
	line.dispatchEvent(new PointerEvent('pointerdown', { ...down, altKey: true }));
	document.dispatchEvent(
		new PointerEvent('pointermove', { ...down, clientY: down.clientY + 6, altKey: true })
	);
	expect(clip.curves.volumePercent).toHaveLength(3);
	expect(clip.curves.volumePercent![0].value).toBeLessThan(keys[0].value);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(clip.curves.volumePercent).toHaveLength(2);
});

it('loops a video between both dragged edges without extending to the project end', async () => {
	await page.viewport(1440, 900);
	const asset = new Asset();
	asset.id = 42;
	asset.type = AssetType.Video;
	asset.duration = new Duration(1000);
	globalState.currentProject!.content.assets.push(asset);
	globalState.settings = new Settings();
	const track = globalState.getVideoTrack;
	const clip = new AssetClip(500, 1500, asset.id);
	track.clips = [clip, new AssetClip(3000, 4000, asset.id)];
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const selector = '[data-edit-clip="' + clip.id + '"]';
	await vi.waitFor(() => expect(container.querySelector(selector)).toBeTruthy());
	/** @returns {Promise<void>} Bascule la boucle depuis le menu du clip. */
	async function toggleLoop(): Promise<void> {
		container.querySelector(selector)!.dispatchEvent(
			new MouseEvent('contextmenu', {
				bubbles: true,
				cancelable: true,
				button: 2,
				clientX: 100,
				clientY: 100
			})
		);
		await tick();
		const items = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
		const action = Array.from(items).find((item) =>
			item.textContent?.includes('Loop to end of clip')
		);
		expect(action).toBeTruthy();
		action!.click();
		await tick();
	}
	await toggleLoop();
	expect(clip).toMatchObject({ loopToClipEnd: true, startTime: 500, endTime: 1500 });
	for (const [edge, clientX] of [
		['end', 800],
		['start', 300]
	] as const) {
		const grip = container.querySelector(selector + ' [data-trim="' + edge + '"]')!;
		grip.dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, clientX: 500 })
		);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX }));
		document.dispatchEvent(new PointerEvent('pointerup', { clientX }));
		await vi.waitFor(() => expect(track.clips[0].duration).toBe(edge === 'end' ? 1300 : 1500));
	}
	expect(track.clips[0]).toMatchObject({ startTime: 300, endTime: 1800, sourceStartTime: 800 });
	await toggleLoop();
	expect(track.clips[0]).toMatchObject({ loopToClipEnd: false, startTime: 300, endTime: 500 });
});

it.each([TrackType.Video, TrackType.Audio])(
	'keeps both source ranges aligned when trimming a clip on the %s track',
	async (trackType) => {
		const asset = new Asset();
		asset.id = 42;
		asset.type = AssetType.Video;
		asset.duration = new Duration(5000);
		globalState.currentProject!.content.assets.push(asset);

		const video = new AssetClip(500, 2500, asset.id);
		const audio = new AssetClip(500, 2500, asset.id);
		audio.sourceStartTime = video.sourceStartTime = 200;
		audio.linkId = video.linkId = 42;
		globalState.settings = new Settings();
		globalState.getVideoTrack.clips = [
			new AssetClip(0, 499, asset.id),
			video,
			new AssetClip(2801, 3400, asset.id)
		];
		globalState.getAudioTrack.clips = [audio];
		ProjectHistoryManager.resetForCurrentProject();

		const isVideo = trackType === TrackType.Video;
		const track = isVideo ? globalState.getVideoTrack : globalState.getAudioTrack;
		const component = render(TimelineView);
		/** @param {string} edge Côté du rognage. @returns {Element} Poignée du fragment actif. */
		const handle = (edge: string) =>
			component.container.querySelector(
				'[data-lane="' +
					track.id +
					'"] [data-edit-clip="' +
					(isVideo ? video : audio).id +
					'"] [data-trim="' +
					edge +
					'"]'
			)!;
		await vi.waitFor(() => expect(handle('start')).toBeTruthy());
		const pointer = { bubbles: true, isPrimary: true, clientX: 500 };
		handle('start').dispatchEvent(new PointerEvent('pointerdown', pointer));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 300 }));
		expect(video.startTime).toBe(500);
		expect(audio.startTime).toBe(500);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 800 }));
		document.dispatchEvent(new PointerEvent('pointerup', { clientX: 800 }));
		await vi.waitFor(() =>
			expect(globalState.getVideoTrack.clips.find((c) => c.id === video.id)).toMatchObject({
				startTime: 800,
				duration: 1700,
				sourceStartTime: 500
			})
		);
		expect(globalState.getAudioTrack.clips.find((c) => c.id === audio.id)).toMatchObject({
			startTime: 800,
			duration: 1700,
			sourceStartTime: 500
		});

		handle('end').dispatchEvent(new PointerEvent('pointerdown', pointer));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 700 }));
		document.dispatchEvent(new PointerEvent('pointerup', { clientX: 700 }));
		await vi.waitFor(() =>
			expect(globalState.getVideoTrack.clips.find((c) => c.id === video.id)).toMatchObject({
				endTime: 2700,
				duration: 1900,
				sourceStartTime: 500
			})
		);
		expect(globalState.getAudioTrack.clips.find((c) => c.id === audio.id)).toMatchObject({
			endTime: 2700,
			duration: 1900,
			sourceStartTime: 500
		});

		await component.unmount();
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getVideoTrack.clips[1].endTime).toBe(2500);
		expect(globalState.getAudioTrack.clips[0].endTime).toBe(2500);
	}
);

it.each([TrackType.Video, TrackType.Audio])(
	'moves a clip left from the %s context menu and disables the action at the start',
	async (trackType) => {
		const asset = new Asset();
		asset.type = trackType === TrackType.Video ? AssetType.Image : AssetType.Audio;
		globalState.currentProject!.content.assets.push(asset);
		const track =
			trackType === TrackType.Video ? globalState.getVideoTrack : globalState.getAudioTrack;
		const clip = new AssetClip(500, 1000, asset.id);
		track.clips = [clip];
		const component = render(TimelineClip, {
			track,
			clip,
			clipIndex: 0,
			thumbnailRangeStartMs: 0,
			thumbnailRangeEndMs: 0
		});
		const element = component.container.querySelector('[data-timeline-selectable-clip]')!;
		const action = page.getByRole('menuitem', { name: 'Move as far left as possible' });
		const contextMenu = { bubbles: true, cancelable: true, button: 2, clientX: 100, clientY: 100 };

		element.dispatchEvent(new MouseEvent('contextmenu', contextMenu));
		await action.click();
		expect(clip).toMatchObject({ startTime: 0, endTime: 500, duration: 500 });

		element.dispatchEvent(new MouseEvent('contextmenu', contextMenu));
		await expect.element(action).toBeDisabled();
		document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		await expect.element(action).not.toBeInTheDocument();
	}
);

it.each([TrackType.Audio, TrackType.Video, TrackType.Subtitle, TrackType.CustomClip])(
	'opens the %s clip menu only after two nearby touch taps on the same clip',
	async (type) => {
		globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		const { panel } = await mountEnvelope(type === TrackType.Audio ? type : TrackType.Video);
		globalState.getSubtitleTrack.clips = [
			new PredefinedSubtitleClip(0, 1600, 'Amin', '', false, null, null)
		];
		globalState.getCustomClipTrack.clips = [
			new CustomTextClip(VideoStyleFactory.createCustomCategory(), 0, 1600)
		];
		await tick();
		const clip = document.querySelector(`[data-kind="${type}"] [data-edit-clip]`)!;
		const other =
			type === TrackType.Subtitle
				? panel.closest('[data-edit-clip]')!
				: document.querySelector('[data-subtitle-id]')!;
		const touch = {
			bubbles: true,
			cancelable: true,
			pointerType: 'touch',
			isPrimary: true,
			clientX: 120
		};
		other.dispatchEvent(new PointerEvent('click', touch));
		clip.dispatchEvent(new PointerEvent('click', touch));
		await tick();
		expect(document.querySelector('[role=menu]')).toBeNull();
		for (const clientX of [200, 206]) {
			clip.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX }));
			clip.dispatchEvent(new PointerEvent('pointerup', { ...touch, clientX }));
			clip.dispatchEvent(new PointerEvent('click', { ...touch, clientX }));
			await tick();
			expect(!!document.querySelector('[role=menu]')).toBe(clientX === 206);
		}
	}
);

it('groups touch movement into one undo and ignores unrelated pointers and taps', async () => {
	const asset = new Asset();
	asset.id = 77;
	asset.type = AssetType.Video;
	asset.duration = new Duration(20000);
	globalState.currentProject!.content.assets.push(asset);
	const track = globalState.getVideoTrack;
	const clip = new AssetClip(1000, 5000, asset.id);
	track.clips = [clip];
	ProjectHistoryManager.resetForCurrentProject();
	globalState.settings = new Settings();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const selector = '[data-edit-clip="' + clip.id + '"]';
	await vi.waitFor(() => expect(container.querySelector(selector)).toBeTruthy());
	const element = container.querySelector(selector)!;
	const touch = {
		pointerType: 'touch',
		pointerId: 6,
		isPrimary: true,
		bubbles: true,
		clientY: element.getBoundingClientRect().top + 20
	};
	element.dispatchEvent(new PointerEvent('click', touch));
	await vi.waitFor(() => expect(element.hasAttribute('data-active-item')).toBe(true));
	element.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: 220 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 225 }));
	document.dispatchEvent(
		new PointerEvent('pointermove', { ...touch, pointerId: 99, clientX: 450 })
	);
	expect(container.querySelector('.projected')).toBeNull();
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 260 }));
	document.dispatchEvent(new PointerEvent('pointercancel', touch));
	expect(clip.startTime).toBe(1000);
	expect(ProjectHistoryManager.undo()).toBe(false);
	element.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: 220 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 370 }));
	expect(clip.startTime).toBe(1000);
	document.dispatchEvent(new PointerEvent('pointerup', { ...touch, clientX: 370 }));
	await vi.waitFor(() => expect(clip.startTime).toBe(1150));
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.startTime).toBe(1000);
	expect(ProjectHistoryManager.undo()).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(clip.startTime).toBe(1150);

	container
		.querySelector(selector)!
		.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: 220 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 300 }));
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(clip.startTime).toBe(1150);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.startTime).toBe(1000);
});

it.each([
	{ release: 'pointerup', aligned: true },
	{ release: 'pointercancel', aligned: true },
	{ release: 'pointerup', aligned: false }
])(
	'finishes a word timing drag on $release (existing alignment: $aligned)',
	async ({ release, aligned }) => {
		const clip = new SpeechClip(
			0,
			2000,
			aligned ? 'one two three' : 'one one',
			{},
			false,
			null,
			aligned
				? {
						source: 'manual',
						timeFrom: 0,
						timeTo: 2,
						words: [
							{ location: 'one', word: 'one', start: 0, end: 1 },
							{ location: 'two', word: 'two', start: 1, end: 1.75 },
							{ location: 'three', word: 'three', start: 1.75, end: 2 }
						]
					}
				: null
		);
		const track = new SpeechTrack();
		track.clips = [clip];
		const project = new Project(
			new ProjectDetail('Word timings', '', undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([track, new AssetTrack(TrackType.Audio)]))
		);
		globalState.currentProject = project;
		const { history } = getProjectSession(project);
		const initial = clip.alignmentMetadata;
		expect(await enterManualWordByWordEdit(clip)).toBe(true);
		const draft = globalState.shared.wbwEdit.draftWords;
		const { container } = render(WbwSubtitleClipEditor, { clip, track });
		expect(container.querySelectorAll('.wbw-edit-word')).toHaveLength(aligned ? 3 : 2);
		const bounds = container.querySelector('.wbw-edit-clip')!.getBoundingClientRect();
		const touch = { pointerType: 'touch', pointerId: 6, isPrimary: true, bubbles: true };
		/** @param {number} index Position de la borne. @param {number[]} positions Déplacements relatifs.
		 * @param {string} finish Événement de fin. @returns {number | undefined} Position avant la fin du geste. */
		function dragBoundary(index: number, positions: number[], finish: string): number | undefined {
			const handle = container.querySelectorAll<HTMLButtonElement>('.wbw-edit-boundary')[index];
			handle.dispatchEvent(
				new PointerEvent('pointerdown', {
					...touch,
					clientX: bounds.left + (bounds.width * parseFloat(handle.style.left)) / 100
				})
			);
			for (const position of positions) {
				document.dispatchEvent(
					new PointerEvent('pointermove', {
						...touch,
						clientX: bounds.left + bounds.width * position
					})
				);
			}
			const time = clip.alignmentMetadata?.words[index].end;
			document.dispatchEvent(new PointerEvent(finish, touch));
			return time;
		}
		expect(dragBoundary(0, [0.6, 0.75], release)).toBeCloseTo(1.5);
		if (release === 'pointercancel') {
			expect(clip.alignmentMetadata).toEqual(initial);
			expect(globalState.shared.wbwEdit.draftWords).toEqual(draft);
		} else {
			expect(clip.alignmentMetadata?.words[0].end).toBeCloseTo(1.5);
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(clip.alignmentMetadata).toEqual(initial);
		}
		expect(history.undo()).toBe(false);
		if (release === 'pointerup' && aligned) {
			expect(ProjectHistoryManager.redo()).toBe(true);
			expect(globalState.shared.wbwEdit.draftWords[0].end).toBeCloseTo(1.5);
			expect(ProjectHistoryManager.undo()).toBe(true);
			await tick();
			dragBoundary(1, [0.95], 'pointerup');
			expect(clip.alignmentMetadata?.words[0].end).toBe(1);
			expect(clip.alignmentMetadata?.words[1].end).toBeCloseTo(1.9);
		} else expect(globalState.shared.wbwEdit.draftWords).toEqual(draft);
	}
);

it('previews the next subtitle start without creating an explicit marker', async () => {
	globalState.settings = new Settings();
	const state = globalState.currentProject!.projectEditorState;
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	state.timeline.cursorPosition = 0;
	state.timeline.zoom = 100;
	const track = globalState.getSubtitleTrack;
	const { container } = render(TimelineView);
	await tick();
	const flag = container.querySelector<HTMLButtonElement>('.subtitle-start')!;
	const header = container.querySelector<HTMLElement>('.ruler-header-spacer')!;
	// offsetWidth arrondit la largeur fractionnaire du repère de la règle.
	expect(Math.abs(parseFloat(flag.style.left) - header.offsetWidth)).toBeLessThanOrEqual(0.5);
	track.clips = [
		new SubtitleClip(0, 1000, 1, 1, 0, 1, 'First', [], false, false),
		new SubtitleClip(3000, 4000, 1, 2, 0, 1, 'Next', [], false, false)
	];
	for (const [time, start, overwrite] of [
		[500, 0, true],
		[2000, 1000, false],
		[3500, 1000, true],
		[4000, 4000, false],
		[5000, 4000, false]
	] as const) {
		state.timeline.cursorPosition = time;
		await tick();
		expect(flag.classList.contains('overwrite')).toBe(overwrite);
		flag.click();
		expect(state.timeline.cursorPosition).toBe(start);
		expect(state.subtitlesEditor.markedSubtitleStart).toBeNull();
	}
	state.subtitlesEditor.markedSubtitleStart = 0;
	await tick();
	flag.click();
	expect(state.timeline.cursorPosition).toBe(0);
	state.currentTab = ProjectEditorTabs.VideoEditor;
	await tick();
	expect(container.querySelector('.subtitle-start')).toBeNull();
});

it('keeps the automatic flag and cursor visible when reopening a narrow timeline', async () => {
	await page.viewport(390, 844);
	globalState.settings = new Settings();
	const state = globalState.currentProject!.projectEditorState;
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	state.timeline.cursorPosition = 3000;
	state.timeline.scrollX = 270;
	state.timeline.zoom = 100;
	globalState.getSubtitleTrack.clips = [
		new SubtitleClip(0, 2000, 1, 1, 0, 1, 'First', [], true, false),
		new SubtitleClip(2000, 3600, 1, 2, 0, 1, 'Next', [], true, false)
	];
	const { container } = render(TimelineView);
	const ruler = container.querySelector('.timeline-ruler')!;
	const flag = container.querySelector('.subtitle-start')!;
	const cursor = container.querySelector('.playhead-ruler')!;
	await vi.waitFor(() => {
		expect(flag.getBoundingClientRect().left).toBeGreaterThanOrEqual(
			container.querySelector('.ruler-header-spacer')!.getBoundingClientRect().right
		);
		expect(flag.getBoundingClientRect().right).toBeLessThanOrEqual(
			ruler.getBoundingClientRect().right
		);
		expect(cursor.getBoundingClientRect().left).toBeGreaterThan(
			container.querySelector('.ruler-header-spacer')!.getBoundingClientRect().right
		);
	});
	expect(state.timeline.cursorPosition).toBe(3000);
});

it('keeps the mounted timeline, the zoom anchor, playhead and selection across layouts', async () => {
	await page.viewport(390, 844);
	globalState.settings = new Settings();
	const asset = new Asset();
	asset.id = 88;
	asset.type = AssetType.Image;
	asset.duration = new Duration(20_000);
	globalState.currentProject!.content.assets.push(asset);
	const clip = new AssetClip(0, 20000, asset.id);
	globalState.getVideoTrack.clips = [clip];
	const state = globalState.getTimelineState;
	state.zoom = 20;
	state.cursorPosition = 6000;
	const { container } = render(TimelineView);
	const tracks = container.querySelector<HTMLElement>('#timeline')!;
	const header = container.querySelector<HTMLElement>('.ruler-header-spacer')!;
	const ruler = container.querySelector<HTMLElement>('.ruler-content')!;
	await vi.waitFor(() => expect(header.offsetWidth).toBe(55));
	const item = container.querySelector('[data-timeline-selectable-clip]')!;
	item.dispatchEvent(
		new PointerEvent('click', {
			bubbles: true,
			pointerType: 'touch',
			clientX: header.offsetWidth + 120 + tracks.getBoundingClientRect().left
		})
	);
	await vi.waitFor(() => expect(timelineAssetSelection.current?.clipId).toBe(clip.id));
	const cursor = state.cursorPosition;
	const mid = tracks.getBoundingClientRect().left + header.offsetWidth + 120;
	for (const [name, distance] of [
		['touchstart', 50],
		['touchmove', 100],
		['touchend', 0]
	] as const) {
		const touches = distance
			? [-1, 1].map(
					(side) =>
						new Touch({
							identifier: side + 1,
							target: ruler,
							clientX: mid + side * distance,
							clientY: 20
						})
				)
			: [];
		ruler.dispatchEvent(new TouchEvent(name, { bubbles: true, cancelable: true, touches }));
	}
	await vi.waitFor(() => expect(state.zoom).toBe(40));
	await vi.waitFor(() => expect(tracks.scrollLeft).toBeCloseTo(120, 0));
	for (const [width, height] of [
		[844, 390],
		[1280, 800],
		[390, 844]
	]) {
		await page.viewport(width, height);
		await vi.waitFor(() => expect(header.offsetWidth).toBe(width >= 1024 ? 175 : 55));
		expect(container.querySelector('#timeline')).toBe(tracks);
		expect(state.cursorPosition).toBe(cursor);
		expect(state.zoom).toBe(40);
		expect(timelineAssetSelection.current?.clipId).toBe(clip.id);
	}
});

/**
 * Simule les valeurs intermédiaires produites par un contrôle natif.
 * @param {HTMLInputElement} control Champ de réglage.
 * @param {string[]} values Valeurs d'un geste.
 * @returns {void}
 */
function adjust(control: HTMLInputElement, ...values: string[]): void {
	for (const value of values) {
		control.value = value;
		control.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

it.each([AssetType.Video, AssetType.Image])(
	'resets %s color without clearing blur or fades',
	async (type) => {
		globalState.settings = new Settings();
		const asset = new Asset();
		asset.type = type;
		globalState.currentProject!.content.assets.push(asset);
		const track = globalState.getVideoTrack;
		const clip = new AssetClip(0, 1000, asset.id);
		clip.adjustments = { fadeIn: 100 };
		track.clips = [clip];
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(ClipInspector, { selected: { track, clip } });
		const grading = container.querySelector<HTMLDetailsElement>('details.grading')!;
		grading.open = true;
		expect(grading.querySelectorAll('input[type=range]')).toHaveLength(8);
		for (const [id, value] of [
			['blur', '12'],
			['saturation', '-50'],
			['hue', '90']
		]) {
			const slider = container.querySelector<HTMLInputElement>(
				`[data-property="${id}"] input[type=range]`
			)!;
			adjust(slider, value);
			slider.dispatchEvent(new Event('change', { bubbles: true }));
		}
		await tick();
		expect(clip.adjustments).toMatchObject({ blur: 12, saturation: -50, hue: 90 });
		grading.querySelector<HTMLButtonElement>('summary .reset')!.click();
		expect(clip.adjustments).toEqual({ blur: 12, fadeIn: 100 });
	}
);

it.each([TrackType.Video, TrackType.Audio])(
	'groups %s slider changes by gesture and supports shortcuts without blur',
	async (type) => {
		globalState.settings = new Settings();
		const image = type === TrackType.Video;
		const asset = new Asset();
		asset.type = image ? AssetType.Image : AssetType.Audio;
		const project = globalState.currentProject!;
		project.content.assets.push(asset);
		const track = image ? globalState.getVideoTrack : globalState.getAudioTrack;
		const clip = new AssetClip(0, 1000, asset.id);
		clip.animateImageZoom = image;
		track.clips = [clip];
		ProjectHistoryManager.resetForCurrentProject();
		const { history } = getProjectSession(project);
		const { container } = render(ClipInspector, { selected: { track, clip } });
		const key = image ? 'imageZoomEnd' : 'volumePercent';
		const slider = container.querySelector<HTMLInputElement>(
			'[data-property="' + key + '"] input[type=range]'
		)!;
		const initial = clip[key];
		slider.focus();
		expect(history.inTransaction).toBe(false);
		slider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		adjust(slider, '2', '3');
		slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		expect(clip[key]).toBe(3);
		expect(history.inTransaction).toBe(false);
		slider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		adjust(slider, '2', '1');
		slider.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
		expect(clip[key]).toBe(1);
		slider.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'z' }));
		expect(clip[key]).toBe(3);
		slider.dispatchEvent(
			new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, shiftKey: true, key: 'z' })
		);
		expect(clip[key]).toBe(1);
		adjust(slider, '2');
		slider.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
		expect(clip[key]).toBe(1);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(clip[key]).toBe(3);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(clip[key]).toBe(initial);
		expect(ProjectHistoryManager.undo()).toBe(false);
		slider.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'y' }));
		expect(clip[key]).toBe(3);
	}
);

it('crops text and animation keys to the selected verses in the same undo step', async () => {
	const project = globalState.currentProject!;
	const { timeline, videoStyle } = project.content;
	const verse = new SubtitleClip(1000, 3000, 1, 1, 0, 0, 'a', [], true, true);
	timeline.getRecitationTrack().clips = [verse];
	const lane = timeline.getCustomClipTrack()!;
	const size = new Style({
		id: 'font-size',
		valueType: 'number',
		keyframes: [
			{ time: 0, value: 10 },
			{ time: 4000, value: 50 }
		]
	});
	const title = lane.addCustomClip(new Category({ styles: [size] }), 0, 4000);
	const outside = lane.addCustomClip(new Category(), 4000, 6000);
	const target = new StylesData('arabic');
	target.overrideKeyframes[verse.id] = { opacity: [{ time: 1500, value: 50 }] };
	videoStyle.styles.push(target);
	const confirm = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
	try {
		const close = vi.fn();
		render(VerseRangeCropModal, { close });
		await page.getByRole('button', { name: /Crop to Ayah Range/ }).click();
		expect(close).toHaveBeenCalledOnce();
		expect(lane.clips).toEqual([title]);
		expect(title).toMatchObject({ startTime: 0, endTime: 2000, duration: 2000 });
		expect(size.keyframes).toEqual([
			{ time: 0, value: 20 },
			{ time: 2000, value: 40 }
		]);
		expect(target.getKeyframeTimes('opacity', [verse.id])).toEqual([500]);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(lane.clips).toEqual([title, outside]);
		expect(size.keyframes[1]).toEqual({ time: 4000, value: 50 });
		expect(target.getKeyframeTimes('opacity', [verse.id])).toEqual([1500]);
	} finally {
		confirm.mockRestore();
	}
});

it('adds overlapping free subtitles on independent lanes and undoes the extra lane', async () => {
	const project = globalState.currentProject!;
	const { timeline } = project.content;
	const lane = new CustomTextTrack();
	lane.freeSubtitle = true;
	timeline.tracks.push(lane);
	const input = vi
		.spyOn(ModalManager, 'inputModal')
		.mockResolvedValueOnce('First line')
		.mockResolvedValueOnce('Second line');
	try {
		await addFreeText(project, lane, 500);
		expect((lane.clips[0] as CustomTextClip).getText()).toBe('First line');
		expect(lane.clips[0]).toMatchObject({ startTime: 500, endTime: 3500 });
		await addFreeText(project, lane, 1500);
		const free = timeline.tracks.filter((t) => t.freeSubtitle);
		expect(free).toHaveLength(2);
		expect((free[0].clips[0] as CustomTextClip).getText()).toBe('Second line');
		expect(timeline.getSubtitleTrack().clips).toHaveLength(0);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(timeline.tracks.filter((t) => t.freeSubtitle)).toEqual([lane]);
		expect(lane.clips).toHaveLength(1);
	} finally {
		input.mockRestore();
	}
});

it('positions a watermark at original size and reverses its layer change', async () => {
	const asset = globalState.currentProject!.content.addAssetHeadless('logo.png')!;
	const track = globalState.getVideoTrack;
	const clip = new AssetClip(0, 1000, asset.id);
	track.clips = [clip];
	clip.adjustments.fill = true;
	ProjectHistoryManager.resetForCurrentProject();
	render(ClipInspector, { selected: { track, clip } });
	await page.getByRole('checkbox', { name: 'Limit to original size' }).click();
	expect(clip.adjustments).toEqual({ naturalSize: true });
	const id = 'track:' + track.id;
	placeLayer(globalState.currentProject!.content, id, 'arabic', true);
	expect(globalState.overlayOrder.indexOf(id)).toBeGreaterThan(
		globalState.overlayOrder.indexOf('arabic')
	);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.overlayOrder.indexOf(id)).toBeLessThan(
		globalState.overlayOrder.indexOf('overlay')
	);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.adjustments).toEqual({ fill: true });
});

it('groups chroma key changes and restores clip settings when undoing media removal', async () => {
	const asset = new Asset();
	asset.type = AssetType.Image;
	const project = globalState.currentProject!;
	const { content } = project;
	content.assets.push(asset);
	const track = globalState.getVideoTrack;
	const clip = new AssetClip(0, 2000, asset.id);
	track.clips = [clip];
	clip.adjustments = { chroma: true, color: '#00ff00' };
	ProjectHistoryManager.resetForCurrentProject();
	const { container, unmount } = render(ClipInspector, { selected: { track, clip } });
	const color = container.querySelector<HTMLInputElement>('input[type=color]')!;
	adjust(color, '#111111', '#222222');
	color.dispatchEvent(new Event('change', { bubbles: true }));
	expect(clip.adjustments.color).toBe('#222222');
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.adjustments.color).toBe('#00ff00');
	expect(ProjectHistoryManager.undo()).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	adjust(color, '#333333');
	await unmount();
	expect(getProjectSession(project).history.inTransaction).toBe(false);
	content.removeAsset(asset);
	expect(track.clips).toHaveLength(0);
	expect(content.assets).toHaveLength(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(content.assets[0]).toBe(asset);
	expect(track.clips[0]).toMatchObject({ assetId: asset.id, adjustments: { color: '#333333' } });
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(track.clips).toHaveLength(0);
});

it('keeps media and subtitle labels and untouched clip elements during an overwrite preview', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	globalState.settings.persistentUiState.showWaveforms = false;
	globalState.getTimelineState.zoom = 60;
	const project = globalState.currentProject!;
	for (const [id, fileName] of [
		[11, 'Moving.mp4'],
		[12, 'Interview.mp4'],
		[13, 'Untouched.mp4']
	] as const) {
		const asset = new Asset();
		asset.id = id;
		asset.fileName = fileName;
		asset.type = AssetType.Video;
		asset.duration = new Duration(12000);
		project.content.assets.push(asset);
	}
	const track = globalState.getVideoTrack;
	const moving = new AssetClip(1000, 3000, 11);
	const interview = new AssetClip(4000, 9000, 12);
	const untouched = new AssetClip(10000, 12000, 13);
	const sound = new AssetClip(1000, 3000, 11);
	moving.linkId = sound.linkId = 41;
	globalState.getAudioTrack.clips = [sound];
	const subtitle = new PredefinedSubtitleClip(1200, 2800, 'Sadaqa', '', false, null, null);
	subtitle.audioClipId = sound.id;
	subtitle.translations.en = new PredefinedSubtitleTranslation('Translation kept on screen');
	const later = new PredefinedSubtitleClip(8200, 9000, 'Amin', '', false, null, null);
	globalState.getSubtitleTrack.clips = [subtitle, later];
	track.clips = [moving, interview, untouched];
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const source = container.querySelector(`[data-edit-clip="${moving.id}"]`)!;
	const original = container.querySelector(`[data-edit-clip="${untouched.id}"]`)!;
	expect(original).not.toBeNull();
	const box = source.getBoundingClientRect();
	const down = {
		bubbles: true,
		isPrimary: true,
		pointerType: 'mouse',
		pointerId: 5,
		clientX: box.left + 20,
		clientY: box.top + 10
	};
	source.dispatchEvent(new PointerEvent('pointerdown', down));
	document.dispatchEvent(new PointerEvent('pointermove', { ...down, clientX: down.clientX + 300 }));
	await vi.waitFor(() => {
		const previews = Array.from(container.querySelectorAll('[data-kind=Video] .projected'));
		const names = ['Interview.mp4', 'Moving.mp4', 'Interview.mp4'];
		const labels = previews.map((el) => el.querySelector<HTMLElement>('.clip-name')!);
		expect(labels.map((label) => label.title)).toEqual(names);
		expect(
			labels.map((label) => Array.from(label.children, (part) => part.textContent).join(''))
		).toEqual(names);
		const caption = container.querySelector(`.projected [data-subtitle-id="${subtitle.id}"]`);
		expect(caption?.querySelector('p.arabic')?.textContent?.trim()).toBe(subtitle.text);
		expect(caption?.textContent).not.toContain('Translation kept on screen');
		expect(container.querySelectorAll('.projected [data-subtitle-id]')).toHaveLength(1);
		expect(
			container.querySelector(`[data-subtitle-id="${later.id}"]`)?.closest('.projected')
		).toBeNull();
	});
	expect(container.querySelector(`[data-edit-clip="${untouched.id}"]`)).toBe(original);
	expect(moving.startTime).toBe(1000);
	expect(interview.endTime).toBe(9000);
	expect(subtitle.startTime).toBe(1200);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	await vi.waitFor(() => expect(container.querySelector('.projected')).toBeNull());
	expect(track.clips).toEqual([moving, interview, untouched]);
	const freshSource = container.querySelector(`[data-edit-clip="${moving.id}"]`)!;
	const destination = { ...down, clientX: down.clientX + 300 };
	freshSource.dispatchEvent(new PointerEvent('pointerdown', down));
	document.dispatchEvent(new PointerEvent('pointermove', destination));
	const overHeader = {
		...down,
		clientX: container.querySelector('.track-left-part')!.getBoundingClientRect().left + 40
	};
	document.dispatchEvent(new PointerEvent('pointermove', overHeader));
	document.dispatchEvent(
		new PointerEvent('pointerup', { ...overHeader, clientX: overHeader.clientX + 10 })
	);
	await vi.waitFor(() => expect(moving.startTime).toBe(6000));
	expect(sound.startTime).toBe(6000);
	expect(subtitle.startTime).toBe(6200);
	expect(subtitle.audioClipId).toBe(sound.id);
	expect(later.startTime).toBe(8200);
	expect(globalState.getSubtitleTrack.getCurrentClip(6100)).toBeNull();
	expect(globalState.getSubtitleTrack.getCurrentClip(8000)).toBeNull();
});

it('previews and commits linked streams at a shared scroll offset in separately scrolled panes', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	const { timeline } = project.content;
	const asset = new Asset();
	asset.type = AssetType.Video;
	asset.duration = new Duration(4000);
	asset.metadata.timelineStreams = [
		{ type: 'video', startMs: 0, durationMs: 4000 },
		{ type: 'audio', startMs: 80, durationMs: 3920 }
	];
	project.content.assets.push(asset);
	for (let i = 0; i < 9; i++) {
		timeline.tracks.unshift(new AssetTrack(TrackType.Video));
		timeline.tracks.push(new AssetTrack(TrackType.Audio));
	}
	const state = globalState.getTimelineState;
	state.zoom = 100;
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const tracks = container.querySelector<HTMLElement>('#timeline')!;
	const picture = container.querySelector<HTMLElement>('[data-pane=picture]')!;
	const audio = container.querySelector<HTMLElement>('[data-pane=audio]')!;
	const bin = document.createElement('button');
	bin.dataset.binAsset = String(asset.id);
	container.append(bin);
	await vi.waitFor(() => expect(picture.clientHeight).toBeGreaterThan(50));
	picture.scrollTop = 102;
	audio.scrollTop = 44;
	tracks.scrollLeft = 230;
	await vi.waitFor(() => expect(audio.scrollLeft).toBe(230));
	expect(picture.scrollLeft).toBe(230);
	expect(picture.scrollTop).toBe(102);
	expect(audio.scrollTop).toBe(44);
	const x =
		picture.getBoundingClientRect().left +
		container.querySelector<HTMLElement>('.ruler-header-spacer')!.offsetWidth +
		130;
	const row = Array.from(picture.querySelectorAll<HTMLElement>('[data-kind=Video]')).find(
		(el) => el.getBoundingClientRect().top >= picture.getBoundingClientRect().top
	)!;
	const y = row.getBoundingClientRect().top + 20;
	const pointer = { bubbles: true, isPrimary: true, pointerType: 'mouse', pointerId: 5 };
	const ruler = container.querySelector<HTMLElement>('.ruler-content')!;
	ruler.focus({ preventScroll: true });
	expect(document.activeElement).toBe(ruler);
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	// Synthetic pointerdown does not transfer focus like a native mouse press.
	bin.focus({ preventScroll: true });
	const at = { ...pointer, clientX: x, clientY: y };
	document.dispatchEvent(new PointerEvent('pointermove', at));
	await vi.waitFor(() => expect(container.querySelectorAll('.projected.moving')).toHaveLength(2));
	expect(picture.querySelector('.target')?.getAttribute('data-lane')).toBe(row.dataset.lane);
	expect(picture.querySelector('.moving')!.getBoundingClientRect().left).toBeCloseTo(x, 0);
	expect(audio.querySelector('.moving')!.getBoundingClientRect().left).toBeCloseTo(x + 8, 0);
	document.dispatchEvent(new PointerEvent('pointerup', at));
	const track = timeline.tracks.find((t) => t.id === Number(row.dataset.lane))!;
	await vi.waitFor(() => expect(track.clips[0]?.startTime).toBe(3600));
	const sound = timeline.tracks.find((t) => t.type === TrackType.Audio && t.clips.length)!.clips[0];
	expect(sound.startTime).toBe(3680);
	expect(sound.linkId).toBe(track.clips[0].linkId);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(timeline.tracks.every((t) => !t.clips.length)).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(track.clips[0].startTime).toBe(3600);
	expect(ProjectHistoryManager.undo()).toBe(true);
	await tick();
	const header = row.querySelector('.track-left-part')!.getBoundingClientRect();
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	document.dispatchEvent(new PointerEvent('pointermove', { ...at, clientX: header.left + 40 }));
	document.dispatchEvent(new PointerEvent('pointerup', { ...at, clientX: header.right - 2 }));
	await vi.waitFor(() => expect(track.clips[0]?.startTime).toBe(0));
});

it('targets one edition of the same language from the source formula in portrait layout', async () => {
	await page.viewport(390, 844);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	const { timeline, projectTranslation } = project.content;
	const source = new PredefinedSubtitleClip(0, 1000, 'Sadaqa', '', false, null, null);
	for (const name of ['english-one', 'english-two']) {
		projectTranslation.addedTranslationEditions.push(
			new Edition('', name, 'Author', 'English', 'ltr', '', '', '', '')
		);
		source.translations[name] = new PredefinedSubtitleTranslation(name + ' translation');
	}
	globalState.getSubtitleTrack.clips = [source];
	const notes = new CustomTextTrack();
	notes.footnoteEdition = 'english-two';
	const note = notes.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
	note.translationNote = { edition: notes.footnoteEdition, source: source.id, original: '¹ Note' };
	timeline.tracks.push(notes);
	timeline.addTrack(new CustomTextTrack());
	project.content.overlayLayerOrder = ['english-one', 'english-two'];
	ProjectHistoryManager.resetForCurrentProject();
	const input = vi.spyOn(ModalManager, 'inputModal').mockResolvedValue('Revised');
	try {
		const { container } = render(TimelineView);
		container.style.height = '820px';
		const rows = container.querySelectorAll<HTMLElement>('[data-kind=translation]');
		expect(rows).toHaveLength(2);
		expect(rows[0].dataset.lane).toBe('translation:english-two');
		const noteLane = rows[1].nextElementSibling!;
		expect(noteLane.getAttribute('data-lane')).toBe(String(notes.id));
		expect(rows[1].querySelector('.joined-bottom')).toBeTruthy();
		expect(noteLane.querySelector('.joined-top')).toBeTruthy();
		note.translationNote = undefined;
		await tick();
		expect(rows[1].querySelector('.joined-bottom')).toBeNull();
		expect(noteLane.querySelector('.joined-top')).toBeNull();
		const button = rows[0].querySelector<HTMLButtonElement>('.lane-body button')!;
		expect(button.textContent).toBe('english-two translation');
		button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		button.click();
		expect(textSelection(project).layer).toBe('english-two');
		expect(timelineAssetSelection.current?.clipId).toBe(source.id);
		expect(input).not.toHaveBeenCalled();
		button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		expect(input).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => expect(source.translations['english-two'].text).toBe('Revised'));
		expect(source.translations['english-one'].text).toBe('english-one translation');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(source.translations['english-two'].text).toBe('english-two translation');
		timeline.translations['english-two'] = { locked: true };
		await vi.waitFor(() =>
			expect(rows[0].querySelector('button[title="Unlock track"]')).toBeTruthy()
		);
		const sourceLock = container.querySelector<HTMLButtonElement>(
			'[data-kind="Subtitle"] button.inherited'
		)!;
		expect(sourceLock.title).toContain('English (Author)');
		sourceLock.click();
		expect(globalState.getSubtitleTrack.locked).toBe(false);
		expect(rows[1].querySelector('button.inherited')).toBeNull();
		const sibling = rows[1].querySelector<HTMLButtonElement>('.lane-body button')!;
		input.mockImplementationOnce(async () => {
			globalState.getSubtitleTrack.locked = true;
			return 'Stale';
		});
		sibling.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await vi.waitFor(() => expect(rows[1].querySelector('button.inherited')).toBeTruthy());
		expect(source.translations['english-one'].text).toBe('english-one translation');
		expect(rows[0].querySelector('button[title="Unlock track"]')).toBeTruthy();
		globalState.getSubtitleTrack.locked = false;
		await vi.waitFor(() => expect(rows[1].querySelector('button.inherited')).toBeNull());
		const touch = { bubbles: true, cancelable: true, pointerType: 'touch' };
		button.dispatchEvent(new PointerEvent('click', touch));
		expect(input).toHaveBeenCalledTimes(2);
		sibling.dispatchEvent(new PointerEvent('click', touch));
		// Desktop touch opens the formula on the first tap. The second must not reopen it.
		expect(input).toHaveBeenCalledTimes(3);
		sibling.dispatchEvent(new PointerEvent('click', touch));
		sibling.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await tick();
		expect(document.querySelector('[role=menu]')).toBeTruthy();
		expect(input).toHaveBeenCalledTimes(3);
	} finally {
		input.mockRestore();
	}
});

it('resizes the panes on the first drag after clicking to seek the timeline', async () => {
	await page.viewport(1120, 800);
	globalState.settings = new Settings();
	const state = globalState.getTimelineState;
	state.cursorPosition = 1300;
	const { container } = render(TimelineView);
	container.style.height = '600px';
	const picture = container.querySelector<HTMLElement>('[data-pane=picture]')!;
	const audio = container.querySelector<HTMLElement>('[data-pane=audio]')!;
	const divider = container.querySelector<HTMLButtonElement>('.divider')!;
	await vi.waitFor(() => expect(picture.clientHeight).toBeGreaterThan(50));
	const initialHeight = audio.clientHeight;
	const bounds = divider.getBoundingClientRect();
	expect(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top - 2)).toBe(divider);

	await page.elementLocator(picture).click();
	const seekPosition = state.cursorPosition;
	expect(seekPosition).not.toBe(1300);
	expect(document.activeElement).toBe(picture.querySelector('.tracks-content'));

	await page.elementLocator(divider).dropTo(page.elementLocator(picture));

	await vi.waitFor(() => expect(audio.clientHeight).toBeGreaterThan(initialHeight));
	expect(state.cursorPosition).toBe(seekPosition);
});

it('keeps a provisional video track stable, cancels cleanly and snaps on release', async () => {
	await page.viewport(1180, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	const { timeline } = project.content;
	const asset = new Asset();
	asset.type = AssetType.Video;
	asset.metadata.timelineStreams = [
		{ type: 'video', startMs: 0, durationMs: 10000 },
		{ type: 'audio', startMs: 0, durationMs: 10000 }
	];
	asset.duration = new Duration(10000);
	project.content.assets.push(asset);
	const state = globalState.getTimelineState;
	state.zoom = 100;
	state.cursorPosition = 1300;
	const base = globalState.getVideoTrack;
	const original = timeline.tracks.length;
	const { container } = render(TimelineView);
	container.style.height = '800px';
	const bin = document.createElement('button');
	bin.dataset.binAsset = String(asset.id);
	bin.textContent = 'Overlay.mp4';
	container.append(bin);
	const row = container.querySelector<HTMLElement>('[data-kind=Video]')!;
	await vi.waitFor(() => expect(row.offsetHeight).toBeGreaterThan(32));
	const x =
		row.getBoundingClientRect().left +
		container.querySelector<HTMLElement>('.ruler-header-spacer')!.offsetWidth +
		126;
	const y = row.getBoundingClientRect().top + 4;
	const pointer = { bubbles: true, isPrimary: true, pointerType: 'mouse', pointerId: 18 };
	const move = { ...pointer, clientX: x, clientY: y };
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	document.dispatchEvent(new PointerEvent('pointermove', move));
	await tick();
	expect(container.querySelector('[data-provisional]')).toBeNull();
	expect(container.querySelector('.target')?.getAttribute('data-lane')).toBe(String(base.id));
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	base.clips = [new AssetClip(0, 1000, asset.id)];
	await tick();
	const audio = container.querySelector<HTMLElement>('[data-kind=Audio]')!;
	const audioMove = { ...move, clientY: audio.getBoundingClientRect().bottom - 4 };
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	document.dispatchEvent(new PointerEvent('pointermove', audioMove));
	await tick();
	expect(container.querySelector('[data-provisional]')).toBeNull();
	expect(container.querySelector('.target')?.getAttribute('data-lane')).toBe(audio.dataset.lane);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	globalState.getAudioTrack.clips = [new AssetClip(0, 1000, asset.id)];
	await tick();
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	document.dispatchEvent(new PointerEvent('pointermove', audioMove));
	await tick();
	expect(container.querySelector('[data-provisional][data-kind=Audio]')).toBeTruthy();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	await tick();
	ProjectHistoryManager.resetForCurrentProject();
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	expect(document.querySelector('.timeline-media-preview')).toBeNull();
	document.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 30, clientY: 10 }));
	const preview = document.querySelector<HTMLElement>('.timeline-media-preview')!;
	expect(preview.textContent).toBe('Overlay.mp4');
	expect(preview.getBoundingClientRect().left).toBe(42);
	expect(getComputedStyle(preview).pointerEvents).toBe('none');
	document.dispatchEvent(new PointerEvent('pointermove', move));
	await vi.waitFor(() => expect(container.querySelector('[data-provisional]')).toBeTruthy());
	expect(getComputedStyle(preview).display).toBe('none');
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(preview.isConnected).toBe(false);
	expect(timeline.tracks).toHaveLength(original);
	expect(ProjectHistoryManager.undo()).toBe(false);
	await vi.waitFor(() => expect(container.querySelector('[data-provisional]')).toBeNull());
	bin.dispatchEvent(new PointerEvent('pointerdown', pointer));
	document.dispatchEvent(new PointerEvent('pointermove', move));
	await vi.waitFor(() => expect(container.querySelector('[data-provisional]')).toBeTruthy());
	const provisional = container.querySelector<HTMLElement>('[data-provisional]')!.dataset.lane;
	const release = { ...move, clientX: x + 1 };
	document.dispatchEvent(new PointerEvent('pointermove', release));
	await vi.waitFor(() =>
		expect(container.querySelector('.target')?.getAttribute('data-lane')).toBe(provisional)
	);
	document.dispatchEvent(new PointerEvent('pointerup', release));
	expect(document.querySelector('.timeline-media-preview')).toBeNull();
	await vi.waitFor(() => expect(timeline.tracks).toHaveLength(original + 1));
	expect(
		timeline.tracks.find((track) => track.id === Number(provisional))?.clips[0]?.startTime
	).toBe(1300);
	expect(base.clips).toHaveLength(1);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(timeline.tracks).toHaveLength(original);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(
		timeline.tracks.find((track) => track.id === Number(provisional))?.clips[0]?.startTime
	).toBe(1300);
});

it('edits global text layout and local mixed keyframes without changing other clips', async () => {
	await page.viewport(1280, 800);
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const first = new PredefinedSubtitleClip(0, 1000, 'Sadaqa', '', false, null, null);
	const second = new PredefinedSubtitleClip(1000, 2000, 'Amin', '', false, null, null);
	globalState.getSubtitleTrack.clips = [first, second];
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.setStyleForClips([first.id], 'rotation', 17);
	textSelection(project).layer = 'arabic';
	timelineAssetSelection.current = {
		project,
		trackType: TrackType.Subtitle,
		clipId: first.id,
		ids: [first.id, second.id]
	};
	ProjectHistoryManager.resetForCurrentProject();
	const { container } = render(ClipInspector, { textLayer: 'arabic' });
	await tick();
	const scope = container.querySelectorAll<HTMLButtonElement>('.scope button');
	expect(scope[0].getAttribute('aria-pressed')).toBe('true');
	expect(scope[1].textContent).toContain('(2)');
	const anchors = container.querySelectorAll<HTMLButtonElement>('.anchor-grid button');
	expect(anchors).toHaveLength(9);
	anchors[2].click();
	await tick();
	expect(styles.findStyle('anchor-x')!.value).toBe(100);
	expect(styles.findStyle('anchor-y')!.value).toBe(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(styles.findStyle('anchor-x')!.value).toBe(50);
	expect(styles.findStyle('anchor-y')!.value).toBe(50);
	expect(container.querySelector('[data-property=max-height]')).toBeNull();
	container.querySelector<HTMLInputElement>('[data-property=fit-text-to-box] input')!.click();
	await tick();
	expect(styles.findStyle('max-height')!.value).toBeGreaterThan(0);
	expect(container.querySelector('[data-property=vertical-text-alignment]')).toBeTruthy();
	container.querySelector<HTMLButtonElement>('[data-property=max-height] .reset')!.click();
	await tick();
	expect(styles.findStyle('max-height')!.value).toBeGreaterThan(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	const row = container.querySelector('[data-property=rotation]')!;
	row.querySelector<HTMLButtonElement>('button.local')!.click();
	await tick();
	expect(scope[1].getAttribute('aria-pressed')).toBe('true');
	expect(row.querySelector('.mixed')).toBeTruthy();
	expect(row.querySelector('.local')).toBeTruthy();
	row.querySelector<HTMLButtonElement>('.keyframe-toggle')!.click();
	await tick();
	expect(styles.overrideKeyframes[first.id].rotation?.[0].value).toBe(17);
	expect(styles.overrideKeyframes[second.id].rotation?.[0].value).toBe(0);
	const input = row.querySelector<HTMLInputElement>('input[type=number]')!;
	input.value = '40';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(row.querySelector('.mixed')).toBeNull();
	expect(styles.overrideKeyframes[first.id].rotation?.[0].value).toBe(40);
	expect(styles.overrideKeyframes[second.id].rotation?.[0].value).toBe(40);
	expect(styles.findStyle('rotation')!.value).toBe(0);
	row.querySelector<HTMLButtonElement>('.reset')!.click();
	await tick();
	expect(row.querySelector('.local')).toBeNull();
	expect(styles.getKeyframeTimes('rotation', [first.id, second.id])).toEqual([]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(styles.overrideKeyframes[first.id].rotation?.[0].value).toBe(40);
	expect(styles.overrides[first.id].rotation).toBe(17);
	container.querySelector<HTMLButtonElement>('.edit-style')!.click();
	expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.Style);
	expect(globalState.selectedStyleSubtitles).toEqual([first, second]);
	expect(textSelection(project).local).toBe(true);
	expect(project.projectEditorState.stylesEditor.scrollAndHighlight).toBe('text');
});

it('keeps a local text position while editing the track and resets it to the latest shared value', async () => {
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const a = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	const b = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	globalState.getCustomClipTrack.clips = [a, b];
	ProjectHistoryManager.resetForCurrentProject();
	textSelection(project).layer = 'custom:' + a.id;
	const { container } = render(ClipInspector, { textLayer: 'custom:' + a.id });
	await tick();
	const scope = container.querySelectorAll<HTMLButtonElement>('.scope button');
	const row = container.querySelector<HTMLElement>('[data-property=horizontal-position]')!;
	const input = row.querySelector<HTMLInputElement>('input[type=number]')!;
	scope[1].click();
	await tick();
	input.value = '15';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	scope[0].click();
	await tick();
	expect(input.value).not.toBe('15');
	input.value = '61';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(a.category!.getStyle('horizontal-position')!.value).toBe(15);
	expect(b.category!.getStyle('horizontal-position')!.value).toBe(61);
	scope[1].click();
	await tick();
	expect(input.value).toBe('15');
	row.querySelector<HTMLButtonElement>('.reset')!.click();
	await tick();
	expect(input.value).toBe('61');
});

it('keeps independent fades on custom text and opens the correct item in Styles', async () => {
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const first = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	const second = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	// Project files omit editor-only metadata.
	second.category!.setUiMetadata(undefined);
	globalState.getCustomClipTrack.clips = [first, second];
	ProjectHistoryManager.resetForCurrentProject();
	const { container, unmount } = render(ClipInspector, { textLayer: 'custom:' + second.id });
	await tick();
	const scope = container.querySelectorAll<HTMLButtonElement>('.scope button');
	expect(scope[0].getAttribute('aria-pressed')).toBe('true');
	scope[1].click();
	await tick();
	expect(textSelection(project).localText).toBe(true);
	const fade = container.querySelector<HTMLInputElement>(
		'[data-property=fadeOut] input[type=number]'
	)!;
	fade.value = '810';
	fade.dispatchEvent(new Event('input', { bubbles: true }));
	fade.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(second.adjustments.fadeOut).toBe(810);
	expect(second.adjustments.fadeIn).toBe(500);
	expect(first.adjustments.fadeOut).toBe(500);
	container.querySelector<HTMLButtonElement>('[data-property=fadeOut] .reset')!.click();
	await tick();
	expect(second.adjustments.fadeOut).toBeUndefined();
	container.querySelector<HTMLButtonElement>('.edit-style')!.click();
	await unmount();
	const settings = render(ClipInspector, {
		studio: true,
		textLayer: textSelection(project).layer
	}).container;
	await tick();
	expect(project.projectEditorState.stylesEditor.currentPanel).toBe('essentials');
	expect(settings.querySelector('.style-category-block')?.getAttribute('data-category')).toBe(
		second.category?.id
	);
	expect(settings.querySelectorAll('.style-category-block')).toHaveLength(1);
});

it('restores the selected layer after leaving Composition without duplicating its desktop tab', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	project.content.projectTranslation.addedTranslationEditions.push(
		new Edition('', 'fr', 'Author', 'French', 'ltr', '', '', '', '')
	);
	styleInspector.open = true;
	textSelection(project).layer = 'fr';
	const { container, rerender } = render(ClipInspector, { studio: true, textLayer: 'fr' });
	expect(container.querySelector('.composition, [data-target="global"]')).toBeNull();
	toggleComposition();
	expect(textSelection(project).layer).toBe('global');
	await rerender({ studio: true, textLayer: 'global' });
	toggleComposition();
	expect(textSelection(project).layer).toBe('fr');
	textSelection(project).layer = 'ayah';
	await rerender({ studio: true, textLayer: 'ayah-container' });
	toggleComposition();
	await rerender({ studio: true, textLayer: 'global' });
	toggleComposition();
	expect(textSelection(project).layer).toBe('ayah');
	await rerender({ studio: true, textLayer: 'ayah-container' });
	toggleComposition();
	await rerender({ studio: true, textLayer: 'global' });
	const header = render(LibraryHeader, { layer: 'global' }).container;
	expect(header.querySelectorAll('[data-target="global"]')).toHaveLength(1);
	header.querySelector<HTMLButtonElement>('[data-target="arabic"]')!.click();
	await tick();
	expect(textSelection(project).layer).toBe('arabic');
});

it('selects an element only when its switch is turned on', async () => {
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const selection = textSelection(project);
	selection.layer = 'surah-name';
	const { container } = render(StyleElements, { layer: selection.layer });
	container.classList.add('editor-shell');
	const surah = container.querySelector('[data-category="surah-name"] .surahs-font')!;
	expect(surah.textContent).toBe('البقرة');
	expect(getComputedStyle(surah).letterSpacing).toBe('normal');
	const toggle = container.querySelector<HTMLInputElement>('[data-category="verse-number"] input')!;
	toggle.click();
	await tick();
	expect(selection.layer).toBe('verse-number');
	selection.layer = 'surah-name';
	toggle.click();
	await tick();
	expect(selection.layer).toBe('surah-name');
});

it('keeps element settings expanded and inert until enabled without flashing the inspector', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const state = project.projectEditorState.stylesEditor;
	state.currentSelection = 'global';
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	const { container, rerender } = render(ClipInspector, { studio: true, textLayer: 'overlay' });
	for (const [layer, key, field] of [
		['overlay', 'overlay-enable', 'overlay-color'],
		['video-frame', 'video-frame-enable', 'video-frame-color'],
		['ayah-container', 'show-ayah-container', 'ayah-container-image'],
		['verse-number', 'show-verse-number', 'verse-number-format'],
		['verse-number', 'show-verse-number', 'verse-number-numeral-system'],
		['surah-name', 'show-surah-name', 'surah-calligraphy-style'],
		['reciter-name', 'show-reciter-name', 'show-microphone']
	] as const) {
		styles.setStyle(key, false);
		textSelection(project).layer = layer;
		await rerender({ studio: true, textLayer: layer });
		state.scrollAndHighlight = layer;
		await tick();
		await tick();
		const panel = container.querySelector(`[data-category="${layer}"]`)!;
		expect(panel.classList.contains('highlight')).toBe(false);
		if (layer === 'overlay') {
			[...panel.querySelectorAll('details')].at(-1)!.open = true;
			await expect.poll(() => panel.querySelector(`[data-style="${field}"]`)).toBeTruthy();
		}
		const child = panel.querySelector<HTMLElement>(`[data-style="${field}"]`)!;
		expect(child.inert).toBe(true);
		if (layer === 'surah-name') {
			expect(
				panel.querySelector('[data-style="surah-show-arabic"] .reset')?.closest('[inert]')
			).toBeTruthy();
		}
		const toggle = panel.querySelector<HTMLInputElement>('.style-category-header-control input')!;
		expect(toggle.disabled).toBe(false);
		toggle.click();
		await tick();
		expect(child.inert).toBe(false);
	}
	const mic = container.querySelector<HTMLInputElement>('[data-style="show-microphone"] input')!;
	expect(mic.checked).toBe(false);
	mic.click();
	await tick();
	expect(styles.getEffectiveValue('show-microphone')).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(styles.getEffectiveValue('show-microphone')).toBe(false);
});

it('selects a calligraphic reciter or a custom name and restores the selection on undo', async () => {
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.stylesEditor.currentSelection = 'global';
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const people = RecitersManager.reciters;
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	const input = vi.spyOn(ModalManager, 'inputModal').mockResolvedValue('Custom reader');
	try {
		await RecitersManager.loadReciters();
		textSelection(project).layer = 'reciter-name';
		const { container } = render(ClipInspector, { studio: true, textLayer: 'reciter-name' });
		const picker = container.querySelector('[data-style="reciter-name"]')!;
		const field = picker.querySelector('input')!;
		field.focus();
		await tick();
		const entries = [...picker.querySelectorAll('button')].filter(
			(b) => b.textContent?.trim() === 'Fares Abbad'
		);
		expect(entries).toHaveLength(1);
		await userEvent.click(entries[0]);
		await tick();
		expect(project.detail.reciter).toBe('Fares Abbad');
		expect(
			picker
				.querySelector('.reciters-font, fieldset [dir="rtl"][style*="Reciters"]')
				?.textContent?.trim()
		).toBe('103');
		picker.querySelector<HTMLButtonElement>('.btn')!.click();
		await tick();
		await tick();
		expect(project.detail.reciter).toBe('Custom reader');
		expect(field.value).toBe('Custom reader');
		expect(container.querySelector('[data-style="reciter-size"]')).toBeNull();
		expect(save).toHaveBeenCalledTimes(2);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(project.detail.reciter).toBe('Fares Abbad');
	} finally {
		RecitersManager.reciters = people;
		save.mockRestore();
		input.mockRestore();
	}
});

it('offers independent word guides and a translation language in the Quran inspector', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	textSelection(project).layer = 'arabic';
	const state = project.projectEditorState.stylesEditor;
	state.currentSelection = 'arabic';
	const panel = render(ClipInspector, { studio: true, textLayer: 'arabic' }).container;
	await tick();
	state.currentPanel = 'quran';
	await tick();
	const phonetics = panel.querySelector<HTMLInputElement>('[data-style="word-phonetics"] input')!;
	const translation = panel.querySelector<HTMLInputElement>(
		'[data-style="word-translation"] input'
	)!;
	expect(phonetics.checked).toBe(false);
	expect(translation.checked).toBe(false);
	expect(panel.querySelectorAll('[data-style^="word-phonetics-"]')).toHaveLength(0);
	expect(panel.querySelectorAll('[data-style^="word-translation-"]')).toHaveLength(0);
	translation.click();
	await tick();
	expect(panel.querySelectorAll('[data-style^="word-translation-"]')).toHaveLength(4);
	expect(panel.querySelectorAll('[data-style^="word-phonetics-"]')).toHaveLength(0);
	expect(phonetics.checked).toBe(false);
	const language = panel.querySelector<HTMLButtonElement>(
		'[data-style="word-translation-language"] .panel-select'
	)!;
	await userEvent.click(language);
	const choices = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
	expect(choices).toHaveLength(7);
	await userEvent.keyboard('fr');
	expect(document.activeElement).toBe(choices[1]);
	expect(choices[1].matches(':focus-visible')).toBe(true);
	expect(language.value).toBe('English');
	await userEvent.keyboard('{Escape}');
	expect(language.value).toBe('English');
	phonetics.click();
	await tick();
	expect(panel.querySelectorAll('[data-style^="word-phonetics-"]')).toHaveLength(3);
	expect(panel.querySelectorAll('[data-style^="word-translation-"]')).toHaveLength(4);
});

it('navigates from the studio search to inactive effect properties without changing styles', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	textSelection(project).layer = 'arabic';
	project.projectEditorState.stylesEditor.currentSelection = 'arabic';
	const library = render(LibraryHeader, { layer: 'arabic' }).container;
	const panel = render(ClipInspector, { studio: true, textLayer: 'arabic' }).container;
	await tick();
	const history = getProjectSession(project).history;
	const revision = history.mutation;
	for (const [q, key] of [
		['Border Width', 'border-width'],
		['Glow Blur', 'text-glow-blur'],
		['Bar Height', 'line-background-height']
	]) {
		const input = library.querySelector<HTMLInputElement>(
			'input[type=search],input[role=searchbox]'
		)!;
		input.value = q;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		library.querySelector<HTMLButtonElement>('[data-result="style:' + key + '"]')!.click();
		await tick();
		await expect
			.poll(() => panel.querySelector('[data-effect-property="' + key + '"].focused'))
			.toBeTruthy();
		expect(history.mutation).toBe(revision);
	}
});

it('previews and applies line presets at the size of each selected subtitle', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const clips = [0, 1000].map(
		(time) => new PredefinedSubtitleClip(time, time + 1000, 'Amin', '', false, null, null)
	);
	globalState.getSubtitleTrack.clips = clips;
	const ids = clips.map((clip) => clip.id);
	textSelection(project).layer = 'arabic';
	timelineAssetSelection.current = { project, trackType: TrackType.Subtitle, clipId: ids[0], ids };
	textSelection(project).local = true;
	styles.setStyleForClips([ids[0]], 'font-size', 80);
	styles.setStyleForClips([ids[1]], 'font-size', 40);
	const menu = render(LibraryHeader, { layer: 'arabic' }).container;
	const { container } = render(StyleLibrary, { layer: 'arabic' });
	menu.querySelector<HTMLButtonElement>('[data-family="line-background"]')!.click();
	await tick();
	const card = container.querySelector<HTMLButtonElement>('[title="Lagoon"]')!;
	const height = styles.findStyle('line-background-height')!;
	card.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => ids.map((id) => effectPreview.value?.(height, id))).toEqual([84, 42]);
	card.click();
	await tick();
	expect(ids.map((id) => styles.getEffectiveValue('line-background-height', id))).toEqual([84, 42]);
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Lagoon');
	expect(styles.getEffectiveValue('line-background-enable')).toBe(false);
	const padding = container.querySelector<HTMLInputElement>(
		'[data-effect-property="line-background-padding"] input[type="number"]'
	)!;
	expect(ids.map((id) => styles.getEffectiveValue('line-background-padding', id))).toEqual([
		60, 30
	]);
	padding.value = '0';
	padding.dispatchEvent(new Event('input', { bubbles: true }));
	padding.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(ids.map((id) => styles.getEffectiveValue('line-background-padding', id))).toEqual([0, 0]);
	expect(ids.map((id) => styles.getEffectiveValue('line-background-height', id))).toEqual([84, 42]);
	expect(styles.getEffectiveValue('line-background-padding')).toBe(25);
	expect(getProjectSession(project).history.undo()).toBe(true);
	await tick();
	expect(ids.map((id) => styles.getEffectiveValue('line-background-padding', id))).toEqual([
		60, 30
	]);
	const bars = container.querySelector<HTMLButtonElement>(
		'[data-effect-property="line-background-3d"] .panel-select'
	)!;
	expect(bars.value).toBe('visible-words');
	bars.click();
	await tick();
	document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]')[1].click();
	await tick();
	expect(ids.map((id) => styles.getEffectiveValue('line-background-3d', id))).toEqual([
		'active-word',
		'active-word'
	]);
	expect(styles.getEffectiveValue('line-background-3d')).toBe('visible-words');
	expect(container.querySelector('[data-studio-selection]')).toBeTruthy();
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(styles.getEffectiveValue('line-background-3d', ids[0])).toBe('visible-words');
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(ids.map((id) => styles.getEffectiveValue('line-background-enable', id))).toEqual([
		false,
		false
	]);
	styles.setStyleForClips(ids, 'font-size', 82);
	styles.setStyleForClips([ids[1]], 'line-height', 2);
	await tick();
	container.querySelector<HTMLButtonElement>('[title="Plum ribbon"]')!.click();
	await tick();
	expect(ids.map((id) => styles.getEffectiveValue('line-background-height', id))).toEqual([70, 70]);
});

it('previews and stacks independent effects, then edits selected clips without leaking into the global style', async () => {
	await page.viewport(1280, 800);
	globalState.settings = new Settings();
	const project = globalState.currentProject!;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	const first = new PredefinedSubtitleClip(0, 1000, 'Sadaqa', '', false, null, null);
	const second = new PredefinedSubtitleClip(1000, 2000, 'Amin', '', false, null, null);
	globalState.getSubtitleTrack.clips = [first, second];
	project.content.videoStyle.styles = await VideoStyleFactory.createDefaultCollections();
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const selection = textSelection(project);
	selection.layer = 'arabic';
	timelineAssetSelection.current = {
		project,
		trackType: TrackType.Subtitle,
		clipId: first.id,
		ids: [first.id, second.id]
	};
	styles.setStyleForClips([first.id], 'font-size', 44);
	styles.setStyleForClips([second.id], 'background-color', '#223344');
	ProjectHistoryManager.resetForCurrentProject();
	const menu = render(LibraryHeader, { layer: 'arabic' }).container;
	const { container } = render(StyleLibrary, { layer: 'arabic' });
	const history = getProjectSession(project).history;
	const revision = history.mutation;
	const clay = container.querySelector<HTMLButtonElement>('[title="Terracotta"]')!;
	clay.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await vi.waitFor(() => expect(effectPreview.value).toBeDefined());
	const preview = nativeCaptions(project, 30, undefined, undefined, effectPreview.value);
	expect(preview[0].rows.find((r) => r.id === 'arabic')?.styles['background-color']).toBe(
		'#9f4734'
	);
	expect(preview[1].rows.find((r) => r.id === 'arabic')?.styles['background-color']).toBe(
		'#223344'
	);
	expect(
		nativeCaptions(project)[0].rows.find((r) => r.id === 'arabic')?.styles['background-enable']
	).toBe(false);
	expect(history.mutation).toBe(revision);
	clay.dispatchEvent(new PointerEvent('pointerleave'));
	expect(effectPreview.value).toBeUndefined();
	clay.click();
	await tick();
	/** @param {string} selector Choix du panneau. @returns {Promise<void>} Attend le changement de vue. */
	async function choose(selector: string): Promise<void> {
		container.querySelector<HTMLButtonElement>(selector)!.click();
		await tick();
	}
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Terracotta');
	await choose('[data-gallery]');
	expect(container.querySelector('[title="Terracotta"]')?.ariaPressed).toBe('true');
	await choose('.cards .deselect');
	expect(container.querySelector('[title="Terracotta"]')?.ariaPressed).toBe('false');
	expect(styles.getEffectiveValue('background-enable')).toBe(false);
	expect(ProjectHistoryManager.undo()).toBe(true);
	await tick();
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Terracotta');
	await choose('[data-gallery]');
	styles.setStyle('background-opacity', 0.3);
	await tick();
	expect(container.querySelector('.card.custom')?.ariaPressed).toBe('true');
	await choose('header input[type=checkbox]');
	expect(container.querySelector('.card.custom')?.ariaPressed).toBe('false');
	expect(styles.findStyle('background-enable')?.value).toBe(false);
	expect(styles.findStyle('background-opacity')?.value).toBe(0.3);
	await choose('.card.custom');
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Custom');
	await choose('[data-gallery]');
	await choose('.cards .card');
	await choose('[data-gallery]');
	expect(container.querySelector('[title="Terracotta"]')?.ariaPressed).toBe('false');
	await choose('.card.custom');
	expect(styles.findStyle('background-opacity')?.value).toBe(0.3);
	await choose('[data-gallery]');
	await choose('.card.custom ~ .deselect');
	expect(container.querySelector('.card.custom')?.ariaPressed).toBe('false');
	await choose('.card.custom');
	styles.setStyle('background-opacity', 0.55);
	await tick();
	await choose('[data-studio-selection] input[type=checkbox]');
	await choose('.card.custom');
	expect(styles.findStyle('background-opacity')?.value).toBe(0.55);
	expect(styles.findStyle('background-enable')?.value).toBe(true);
	container
		.querySelector<HTMLButtonElement>('[title="Restore original preset Terracotta"]')!
		.click();
	await tick();
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Terracotta');
	expect(styles.findStyle('background-opacity')?.value).toBe(0.88);
	menu.querySelector<HTMLButtonElement>('[data-family=outline]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>('[title="Fine ink"]')!.click();
	menu.querySelector<HTMLButtonElement>('[data-family=shadow]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>('[title="Soft shadow"]')!.click();
	await tick();
	expect(menu.querySelectorAll('.categories .enabled')).toHaveLength(3);
	await choose('[data-gallery]');
	await choose('.cards .deselect');
	expect(container.querySelector('.cards .card[aria-pressed=true]')).toBeNull();
	expect(styles.getEffectiveValue('shadow-enable')).toBe(false);
	expect(styles.getEffectiveValue('outline-enable')).toBe(true);
	expect(styles.getEffectiveValue('background-enable')).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(true);
	await tick();
	expect(styles.findStyle('text-shadow')?.value).toBe(6);
	expect(styles.findStyle('text-outline')?.value).toBe(1.5);
	expect(styles.getEffectiveValue('background-color', second.id)).toBe('#223344');
	expect(styles.getEffectiveValue('font-size', first.id)).toBe(44);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(styles.findStyle('shadow-enable')?.value).toBe(false);
	expect(styles.findStyle('outline-enable')?.value).toBe(true);
	expect(ProjectHistoryManager.redo()).toBe(true);
	menu.querySelector<HTMLButtonElement>('[data-family=outline]')!.click();
	selection.local = true;
	styles.setKeyframe('text-outline', 0, 7, [first.id]);
	project.projectEditorState.timeline.cursorPosition = 300;
	await tick();
	if (container.querySelector('[data-gallery]')) await choose('[data-gallery]');
	container.querySelector<HTMLButtonElement>('[title="Indigo"]')!.click();
	expect(styles.overrideKeyframes[first.id]['text-outline']?.at(-1)).toEqual({
		time: 300,
		value: 4
	});
	expect(styles.getEffectiveValue('text-outline', second.id)).toBe(4);
	expect(styles.findStyle('text-outline')?.value).toBe(1.5);
	const restored = decodeProject(
		JSON.parse(JSON.stringify(encodeProject(project)))
	).content.videoStyle.getStylesOfTarget('arabic');
	expect(restored.quickPresets[first.id].outline?.id).toBe('blue');
	expect(restored.quickPresets[first.id].outline?.custom?.values['text-outline']).toBe(7);
	expect(restored.quickPresets[second.id].outline?.custom).toBeUndefined();
	expect(restored.findStyle('background-enable')?.quickPreset?.id).toBe('clay');
	expect(
		restored.findStyle('background-enable')?.quickPreset?.custom?.values['background-opacity']
	).toBe(0.3);
	expect(restored.getEffectiveValue('text-outline', first.id, 300)).toBe(4);
	expect(restored.getEffectiveValue('background-color', second.id)).toBe('#223344');
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(styles.getEffectiveValue('text-outline', first.id, 300)).toBe(7);
	expect(styles.getEffectiveValue('text-outline', second.id)).toBe(1.5);
	await tick();
	container
		.querySelector<HTMLButtonElement>('[data-effect-group="outline"] input[type=checkbox]')!
		.click();
	expect(styles.getEffectiveValue('outline-enable', first.id)).toBe(false);
	expect(styles.getEffectiveValue('outline-enable', second.id)).toBe(false);
	expect(styles.getEffectiveValue('outline-enable')).toBe(true);
	expect(styles.getEffectiveValue('text-outline', first.id, 300)).toBe(7);
	expect(styles.getEffectiveValue('shadow-enable', first.id)).toBe(true);
	expect(styles.getEffectiveValue('background-color', second.id)).toBe('#223344');
});
