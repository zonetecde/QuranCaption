import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page } from '@vitest/browser/context';
import {
	Asset,
	AssetClip,
	AssetType,
	Duration,
	Project,
	ProjectContent,
	ProjectDetail,
	Timeline,
	TrackType
} from '$lib/classes';
import { AssetTrack, SubtitleTrack, CustomTextTrack } from '$lib/classes/Track.svelte';
import Foreground from '$lib/components/projectEditor/videoPreview/Foreground.svelte';
import { getProjectSession } from '$lib/editor/projectSession';
import TimelineClip from '$lib/components/projectEditor/timeline/track/Clip.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/main.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	convertFileSrc: (path: string) => path,
	invoke: vi.fn(async () => undefined)
}));

import Settings from '$lib/classes/Settings.svelte';
import TimelineView from '$lib/components/projectEditor/timeline/Timeline.svelte';
import { timelineAssetSelection } from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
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
	timelineAssetSelection.current = null;
	globalState.currentProject = originalProject;
	ProjectHistoryManager.resetForCurrentProject();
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
		globalState.getVideoTrack.clips = [
			new AssetClip(0, 499, asset.id),
			video,
			new AssetClip(2801, 3400, asset.id)
		];
		globalState.getAudioTrack.clips = [audio];
		ProjectHistoryManager.resetForCurrentProject();

		const isVideo = trackType === TrackType.Video;
		const track = isVideo ? globalState.getVideoTrack : globalState.getAudioTrack;
		const component = render(TimelineClip, {
			track,
			clip: isVideo ? video : audio,
			clipIndex: isVideo ? 1 : 0,
			thumbnailRangeStartMs: 0,
			thumbnailRangeEndMs: 0
		});
		const [left, right] = Array.from(component.container.querySelectorAll('.asset-trim-handle'));
		left.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 500 }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 300 }));
		expect(video.startTime).toBe(500);
		expect(audio.startTime).toBe(500);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 800 }));
		document.dispatchEvent(new PointerEvent('pointerup'));
		expect(video).toMatchObject({ startTime: 800, duration: 1700, sourceStartTime: 500 });
		expect(audio).toMatchObject({ startTime: 800, duration: 1700, sourceStartTime: 500 });

		right.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 2500 }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 3100 }));
		document.dispatchEvent(new PointerEvent('pointerup'));
		expect(video).toMatchObject({ endTime: 2800, duration: 2000, sourceStartTime: 500 });
		expect(audio).toMatchObject({ endTime: 2800, duration: 2000, sourceStartTime: 500 });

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
		const action = page.getByRole('button', { name: 'Move as far left as possible' });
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
	const { container } = render(TimelineClip, {
		clip,
		track,
		clipIndex: 0,
		thumbnailRangeStartMs: 0,
		thumbnailRangeEndMs: 0
	});
	const element = container.querySelector('[data-timeline-selectable-clip]')!;
	const touch = { pointerType: 'touch', pointerId: 6, isPrimary: true, bubbles: true };
	element.dispatchEvent(new PointerEvent('click', touch));
	await vi.waitFor(() => expect(element.hasAttribute('data-active-item')).toBe(true));
	element.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: 100 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 105 }));
	document.dispatchEvent(
		new PointerEvent('pointermove', { ...touch, pointerId: 99, clientX: 450 })
	);
	expect(clip.startTime).toBe(1000);
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 160 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 250 }));
	document.dispatchEvent(new PointerEvent('pointercancel', touch));
	expect(clip.startTime).toBe(1150);
	expect(globalState.getTimelineState.showCursor).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getVideoTrack.clips[0].startTime).toBe(1000);
	expect(ProjectHistoryManager.undo()).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(globalState.getVideoTrack.clips[0].startTime).toBe(1150);

	element.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientX: 100 }));
	document.dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 180 }));
	expect(clip.startTime).toBe(1230);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	expect(clip.startTime).toBe(1150);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(clip.startTime).toBe(1000);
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
	await vi.waitFor(() => expect(header.offsetWidth).toBe(76));
	const item = container.querySelector('[data-timeline-selectable-clip]')!;
	item.dispatchEvent(
		new PointerEvent('click', {
			bubbles: true,
			pointerType: 'touch',
			clientX: 196 + tracks.getBoundingClientRect().left
		})
	);
	await vi.waitFor(() => expect(timelineAssetSelection.current?.clipId).toBe(clip.id));
	const cursor = state.cursorPosition;
	const mid = tracks.getBoundingClientRect().left + 196;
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
		await vi.waitFor(() => expect(header.offsetWidth).toBe(width >= 1024 ? 180 : 76));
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

it.each([TrackType.Video, TrackType.Audio])(
	'groups %s slider changes by gesture and supports shortcuts without blur',
	async (type) => {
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
		const { container } = render(TimelineClip, {
			track,
			clip,
			clipIndex: 0,
			thumbnailRangeStartMs: 0,
			thumbnailRangeEndMs: 0
		});
		container.querySelector('[data-timeline-selectable-clip]')!.dispatchEvent(
			new MouseEvent('contextmenu', {
				bubbles: true,
				cancelable: true,
				button: 2,
				clientX: 100,
				clientY: 100
			})
		);
		const slider = await vi.waitFor(() => {
			const control = document.querySelector<HTMLInputElement>(
				'#context-menu-portal .show input[type=range]'
			);
			expect(control).not.toBeNull();
			return control!;
		});
		const key = image ? 'imageZoomEnd' : 'volumePercent';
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
			new KeyboardEvent('keydown', { bubbles: true, metaKey: true, shiftKey: true, key: 'z' })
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

it('groups foreground color changes and restores the foreground when undoing media removal', async () => {
	const asset = new Asset();
	asset.type = AssetType.Image;
	const project = globalState.currentProject!;
	const { content } = project;
	content.assets.push(asset);
	content.foreground = {
		assetId: asset.id,
		enabled: true,
		color: '#00ff00',
		values: [0.28, 0.12, 0.6, 1, 1, 0, 0]
	};
	ProjectHistoryManager.resetForCurrentProject();
	const { container, unmount } = render(Foreground);
	const color = container.querySelector<HTMLInputElement>('input[type=color]')!;
	adjust(color, '#111111', '#222222');
	color.dispatchEvent(new Event('change', { bubbles: true }));
	expect(content.foreground?.color).toBe('#222222');
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(content.foreground?.color).toBe('#00ff00');
	expect(ProjectHistoryManager.undo()).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	adjust(color, '#333333');
	await unmount();
	expect(getProjectSession(project).history.inTransaction).toBe(false);
	content.removeAsset(asset);
	expect(content.foreground).toBeUndefined();
	expect(content.assets).toHaveLength(0);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(content.assets[0]).toBe(asset);
	expect(content.foreground).toMatchObject({ assetId: asset.id, color: '#333333' });
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(content.foreground).toBeUndefined();
});
