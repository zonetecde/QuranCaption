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
import { AssetTrack, SubtitleTrack } from '$lib/classes/Track.svelte';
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

const originalProject = globalState.currentProject;

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	const timeline = new Timeline([
		new AssetTrack(TrackType.Video),
		new AssetTrack(TrackType.Audio),
		new SubtitleTrack()
	]);
	globalState.currentProject = new Project(
		new ProjectDetail('Trim test', ''),
		new ProjectContent(timeline)
	);
	globalState.getTimelineState.zoom = 1000;
});

afterEach(() => {
	cleanup();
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
		left.dispatchEvent(
			new PointerEvent('pointerdown', {
				isPrimary: true,
				pointerType: 'touch',
				bubbles: true,
				clientX: 500
			})
		);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 300 }));
		expect(video.startTime).toBe(500);
		expect(audio.startTime).toBe(500);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 800 }));
		document.dispatchEvent(new PointerEvent('pointerup'));
		expect(video).toMatchObject({ startTime: 800, duration: 1700, sourceStartTime: 500 });
		expect(audio).toMatchObject({ startTime: 800, duration: 1700, sourceStartTime: 500 });

		right.dispatchEvent(
			new PointerEvent('pointerdown', {
				isPrimary: true,
				pointerType: 'touch',
				bubbles: true,
				clientX: 2500
			})
		);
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

it('keeps the last audio menu action reachable above the Android navigation bar', async () => {
	await page.viewport(390, 300);
	const asset = new Asset();
	asset.type = AssetType.Audio;
	globalState.currentProject!.content.assets.push(asset);
	const track = globalState.getAudioTrack;
	const clip = new AssetClip(0, 1000, asset.id);
	track.clips = [clip];
	const component = render(TimelineClip, {
		track,
		clip,
		clipIndex: 0,
		thumbnailRangeStartMs: 0,
		thumbnailRangeEndMs: 0
	});
	component.container
		.querySelector('[data-timeline-selectable-clip]')!
		.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 270 })
		);

	const removeClip = page.getByRole('button', { name: /Remove clip/ });
	await expect.element(removeClip).toBeVisible();
	const menu = document.querySelector<HTMLElement>('#context-menu-portal .context-menu.show');
	if (!menu) throw new Error('Expected the audio clip context menu to be open');
	await expect.poll(() => menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(252);
	expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
	menu.scrollTop = menu.scrollHeight;
	await removeClip.click();
	expect(track.clips).toHaveLength(0);
});

it('opens on repeated stationary Android holds that end with pointercancel', async () => {
	const asset = new Asset();
	asset.type = AssetType.Audio;
	globalState.currentProject!.content.assets.push(asset);
	const track = globalState.getAudioTrack;
	const clip = new AssetClip(0, 1000, asset.id);
	track.clips = [clip];
	const component = render(TimelineClip, {
		track,
		clip,
		clipIndex: 0,
		thumbnailRangeStartMs: 0,
		thumbnailRangeEndMs: 0
	});
	const element = component.container.querySelector('[data-timeline-selectable-clip]')!;
	const removeClip = page.getByRole('button', { name: /Remove clip/ });

	for (const pointerId of [1, 2, 3]) {
		const pointer = { bubbles: true, pointerId, pointerType: 'touch', isPrimary: true };
		element.dispatchEvent(new PointerEvent('pointerdown', pointer));
		await expect.poll(() => globalState.getTimelineState.showCursor).toBe(false);
		if (pointerId < 3) {
			element.dispatchEvent(new PointerEvent('contextmenu', { ...pointer, cancelable: true }));
		} else {
			await expect.element(removeClip).toBeVisible();
		}
		element.dispatchEvent(new PointerEvent('pointercancel', pointer));
		element.dispatchEvent(new MouseEvent('click', { bubbles: true }));

		await expect.element(removeClip).toBeVisible();
		document.body.click();
		await expect.element(removeClip).not.toBeInTheDocument();
	}
});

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
