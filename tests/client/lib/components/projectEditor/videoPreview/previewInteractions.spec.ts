import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import VideoOverlay from '$lib/components/projectEditor/videoPreview/VideoOverlay.svelte';
import {
	previewGeometryKey,
	projectGeometry
} from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	convertFileSrc: (path: string) => path
}));

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	vi.restoreAllMocks();
});

test.each(['recitation', 'speech'] as const)(
	'uses the presented %s frame for targeting, order and snapping',
	async (kind) => {
		const content = await ProjectContent.getDefaultProjectContent(kind);
		const detail = new ProjectDetail(
			'Geometry',
			'',
			undefined,
			undefined,
			undefined,
			null,
			null,
			kind
		);
		const clips =
			kind === 'speech'
				? [new SpeechClip(0, 1000, 'Hello'), new SpeechClip(1000, 2000, 'Next')]
				: [
						new PredefinedSubtitleClip(0, 1000, 'Other', 'سلام'),
						new PredefinedSubtitleClip(1000, 2000, 'Other', 'آمين')
					];
		content.timeline.getSubtitleTrack().clips = clips;
		const image = await VideoStyleFactory.createCustomCategory('image');
		image.getStyle('always-show')!.value = true;
		const track = content.timeline.getCustomClipTrack()!;
		track.addCustomClip(image, 'image');
		const id = 'custom:' + track.clips[0].id;
		const project = new Project(detail, content);
		globalState.currentProject = project;
		project.projectEditorState.timeline.cursorPosition = 1500;
		const frame = {
			sampleUs: 500000,
			...projectGeometry(
				{
					width: 500,
					height: 500,
					layers: [id, 'arabic'].map((id, i) => ({
						id,
						transform: [1, 0, 0, 1, 100, 100 + i * 30],
						frame: [0, 0, 20, 20],
						ink: [0, 0, 20, 20],
						background: null,
						opacity: 1,
						collisionY: 0
					}))
				},
				{ rect: [0, 0, 500, 500], clip: [0, 0, 500, 500], size: [500, 500] },
				1
			)
		};
		const ready = fromStore(writable(true));
		const component = render(VideoOverlay, {
			target: document.body.appendChild(document.createElement('div')),
			context: new Map([[previewGeometryKey, () => (ready.current ? frame : undefined)]])
		});
		await tick();
		const overlay = component.container.querySelector<HTMLElement>('#overlay')!;
		const imageLayer = overlay.querySelector<HTMLElement>('[data-overlay-layer^="custom:"]')!;
		imageLayer.style.opacity = '0';
		expect(imageLayer.closest('[inert]')).toBeTruthy();
		const open = vi.spyOn(globalState, 'openQuickTimelineEditor').mockImplementation(() => {});
		const click = { bubbles: true, cancelable: true, clientX: 110, clientY: 140 };
		const subtitle = overlay.querySelector<HTMLElement>('[data-overlay-layer="arabic"]')!;

		overlay.dispatchEvent(new PointerEvent('pointermove', click));
		await tick();
		const resize = overlay.querySelector<HTMLElement>('.subtitle-resize-frame')!;
		expect(resize.style.width).toBe('20px');
		project.projectEditorState.videoPreview.isPlaying = true;
		await tick();
		expect(overlay.querySelector('.subtitle-resize-frame')).toBeNull();
		project.projectEditorState.videoPreview.isPlaying = false;
		ready.current = false;
		overlay.dispatchEvent(new MouseEvent('dblclick', click));
		overlay.dispatchEvent(new PointerEvent('pointerdown', click));
		expect(open).not.toHaveBeenCalled();
		ready.current = true;
		overlay.dispatchEvent(new MouseEvent('dblclick', click));
		expect(open).toHaveBeenCalledWith(clips[0].id, 'subtitle');
		subtitle.dispatchEvent(new MouseEvent('dblclick', click));
		expect(open).toHaveBeenCalledTimes(2);
		expect(open).toHaveBeenLastCalledWith(clips[0].id, 'subtitle');
		overlay.dispatchEvent(new MouseEvent('contextmenu', click));
		await tick();
		expect(document.querySelector('[role=menu] button[aria-expanded]')).toBeTruthy();
		document.dispatchEvent(new PointerEvent('pointerdown', click));
		await tick();
		const position = image.getStyle('vertical-position')!;
		const initial = Number(position.value);
		overlay.dispatchEvent(
			new PointerEvent('pointerdown', { ...click, clientY: 110, pointerId: 1 })
		);
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...click, clientY: 135, pointerId: 1 })
		);
		await tick();
		expect(overlay.querySelector<HTMLElement>('#preview-element-snap-y')?.style.top).toBe('140px');
		expect(overlay.querySelector('#preview-element-snap-x')).toBeNull();
		document.dispatchEvent(new PointerEvent('pointerup', { ...click, clientY: 135, pointerId: 1 }));
		expect(position.value).toBe(initial + 30);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(position.value).toBe(initial);
		overlay.dispatchEvent(new MouseEvent('contextmenu', { ...click, clientY: 110 }));
		await tick();
		const move = Array.from(document.querySelectorAll('button .material-icons-outlined')).find(
			(el) => el.textContent === 'flip_to_front'
		);
		move!.closest('button')!.click();
		await tick();
		expect(globalState.overlayOrder.indexOf(id)).toBeGreaterThan(
			globalState.overlayOrder.indexOf('arabic')
		);
		expect(history.undo()).toBe(true);
		expect(globalState.overlayOrder.indexOf(id)).toBeLessThan(
			globalState.overlayOrder.indexOf('arabic')
		);
	}
);
