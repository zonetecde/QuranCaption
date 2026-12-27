import { wordEditor, readWord } from '$lib/editor/styles/wordStyles.svelte';
import WordTools from '$lib/components/projectEditor/tabs/styleEditor/WordTools.svelte';
import { userEvent } from '@vitest/browser/context';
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
import { selectPreviewLayer, textSelection } from '$lib/editor/selection/textSelection.svelte';
import PreviewInteractions from '$lib/components/projectEditor/videoPreview/PreviewInteractions.svelte';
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
		const detail = new ProjectDetail('Geometry', '', undefined, undefined, null, null, kind);
		const clips =
			kind === 'speech'
				? [new SpeechClip(0, 1000, 'Hello'), new SpeechClip(1000, 2000, 'Next')]
				: [
						new PredefinedSubtitleClip(0, 1000, 'Other', 'سلام'),
						new PredefinedSubtitleClip(1000, 2000, 'Other', 'آمين')
					];
		content.timeline.getSubtitleTrack().clips = clips;
		const textCategory = VideoStyleFactory.createCustomCategory();
		const track = content.timeline.getCustomClipTrack()!;
		track.addCustomClip(textCategory);
		const id = 'custom:' + track.clips[0].id;
		content.overlayLayerOrder = [id, 'arabic'];
		const project = new Project(detail, content);
		globalState.currentProject = project;
		project.projectEditorState.timeline.cursorPosition = 1500;
		const frame = {
			sampleUs: 500000,
			pauseAt: vi.fn(),
			setPreviewDrag: vi.fn(),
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
		const component = render(PreviewInteractions, {
			target: document.body.appendChild(document.createElement('div')),
			context: new Map([[previewGeometryKey, () => (ready.current ? frame : undefined)]])
		});
		await tick();
		const overlay = component.container.querySelector<HTMLElement>('#overlay')!;
		expect(overlay.querySelector('[data-overlay-layer]')).toBeNull();
		const click = { bubbles: true, cancelable: true, clientX: 110, clientY: 140 };
		const hits = vi.spyOn(frame, 'hits');
		const backgrounds: [string, string[]][] = [
			['arabic', []],
			['arabic', ['overlay']],
			['overlay', ['overlay']]
		];
		for (const [layer, targets] of backgrounds) {
			selectPreviewLayer(project, layer, 500);
			await tick();
			if (layer === 'arabic') expect(overlay.querySelector('.subtitle-resize-frame')).toBeTruthy();
			hits.mockReturnValueOnce(targets);
			overlay.dispatchEvent(new PointerEvent('pointerdown', click));
			await tick();
			expect(textSelection(project).layer).toBe(layer);
			expect(overlay.querySelector('.subtitle-resize-frame')).toBeNull();
		}
		hits.mockRestore();
		selectPreviewLayer(project, undefined, 500);

		overlay.dispatchEvent(new PointerEvent('pointermove', click));
		await tick();
		const resize = overlay.querySelector<HTMLElement>('.subtitle-resize-frame')!;
		expect(resize.style.width).toBe('20px');
		project.projectEditorState.videoPreview.isPlaying = true;
		await tick();
		expect(overlay.querySelector('.subtitle-resize-frame')).toBeNull();
		project.projectEditorState.videoPreview.isPlaying = false;
		const tab = project.projectEditorState.currentTab;
		ready.current = false;
		overlay.dispatchEvent(new MouseEvent('dblclick', click));
		overlay.dispatchEvent(new PointerEvent('pointerdown', click));
		ready.current = true;
		overlay.dispatchEvent(new MouseEvent('dblclick', click));
		expect(project.projectEditorState.currentTab).toBe(tab);
		overlay.dispatchEvent(new MouseEvent('contextmenu', click));
		await tick();
		expect(document.querySelector('[role=menu] button[aria-expanded]')).toBeTruthy();
		document.dispatchEvent(new PointerEvent('pointerdown', click));
		await tick();
		const position = textCategory.getStyle('vertical-position')!;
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

test('paints the transformed word from the presented frame without seeking or dragging its layer', async () => {
	const content = await ProjectContent.getDefaultProjectContent('recitation');
	const clip = new PredefinedSubtitleClip(0, 1000, 'Other', 'سلام عليكم');
	content.timeline.getSubtitleTrack().clips = [clip];
	const project = new Project(new ProjectDetail('Words', ''), content);
	globalState.currentProject = project;
	const key = JSON.stringify([clip.id, 'arabic', '', 1]);
	const near = JSON.stringify([clip.id, 'arabic', '', 0]);
	const frame = {
		sampleUs: 250000,
		pauseAt: vi.fn(),
		setPreviewDrag: vi.fn(),
		...projectGeometry(
			{
				width: 500,
				height: 500,
				layers: [],
				words: [
					[key, [10, 20, 60, 30], [0, 1, -1, 0, 180, 90]],
					[near, [-10, -5, 80, 40], [1, 0, 0, 1, 166, 115], [0.005, 0]]
				]
			},
			{ rect: [0, 0, 500, 500], clip: [0, 0, 500, 500], size: [500, 500] },
			1
		)
	};
	render(WordTools);
	const editor = wordEditor(project);
	expect(editor.tool).toBe('brush');
	editor.tool = 'select';
	const view = render(PreviewInteractions, {
		target: document.body.appendChild(document.createElement('div')),
		context: new Map([[previewGeometryKey, () => frame]])
	});
	await tick();
	const button = view.container.querySelector<HTMLButtonElement>('.native-word')!;
	expect(button.style.transform).toBe('matrix(0, 1, -1, 0, 160, 100)');
	await userEvent.click(button);
	expect(button.getAttribute('aria-pressed')).toBe('true');
	await userEvent.click(button);
	expect(button.getAttribute('aria-pressed')).toBe('false');
	editor.tool = 'brush';
	await userEvent.click(button);
	await tick();
	expect(readWord(project, key)?.color).toBe('#ff5252');
	expect(frame.pauseAt).not.toHaveBeenCalled();
	expect(frame.setPreviewDrag).not.toHaveBeenCalled();
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(readWord(project, key)?.color).toBeNull();

	// Le mot au premier plan recouvre le bord droit du précédent.
	const projected = view.container.querySelectorAll<HTMLButtonElement>('.native-word')[1];
	const bounds = projected.getBoundingClientRect();
	expect(bounds.left).toBeCloseTo(166 - 10 / 0.95);
	expect(bounds.right).toBeCloseTo(166 + 70 / 1.35);
	expect(document.elementFromPoint(158, 125)).toBe(projected);
	editor.tool = 'select';
	await userEvent.click(projected);
	expect(editor.selected).toEqual([near]);
	editor.tool = 'brush';
	await userEvent.click(projected);
	expect(readWord(project, near)?.color).toBe('#ff5252');
	expect(readWord(project, key)?.color).toBeNull();
	editor.tool = 'eraser';
	await userEvent.click(projected);
	expect(readWord(project, near)?.color).toBeNull();
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(readWord(project, near)?.color).toBe('#ff5252');
});
