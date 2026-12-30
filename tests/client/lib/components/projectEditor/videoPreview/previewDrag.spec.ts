import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import type { StyleName } from '$lib/classes/styles';
import { panelContext } from '$lib/components/projectEditor/panelContext.svelte';
import { cameraDefaults } from '$lib/core/cameraMotion';
import { ProjectEditorTabs } from '$lib/classes/enums';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import Settings from '$lib/classes/settings/Settings.svelte';
import {
	textSelection,
	textStyle,
	timelineAssetSelection
} from '$lib/editor/selection/textSelection.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { Edition } from '$lib/classes/translations/Edition';
import { globalState } from '$lib/runes/globalState.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import PreviewInteractions from '$lib/components/projectEditor/videoPreview/PreviewInteractions.svelte';
import {
	projectGeometry,
	previewGeometryKey
} from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';

const settings = globalState.settings;
afterEach(() => {
	globalState.settings = settings;
	timelineAssetSelection.current = null;
	vi.useRealTimers();
	cleanup();
	globalState.currentProject = null;
	vi.restoreAllMocks();
});

/** Monte les interactions sans aucun support HTML de texte.
 * @param {string} [id] Calque de la trame.
 * @param {boolean} [fit] Activer l’ajustement du texte.
 * @returns {Promise<object>} Éditeur, commandes et pointeur.
 */
async function setup(id = 'arabic', fit = true) {
	globalState.settings = new Settings();
	const content = await ProjectContent.getDefaultProjectContent('recitation');
	const clips = [0, 1, 2].map(
		(i) => new PredefinedSubtitleClip(i * 1000, (i + 1) * 1000, 'Other', 'سلام')
	);
	content.timeline.getSubtitleTrack().clips = clips;
	if (id.endsWith('.srt')) {
		content.projectTranslation.addedTranslationEditions.push(
			new Edition(id, id, '', 'fr', 'ltr', '', '', '', '')
		);
		content.videoStyle.styles.push(await VideoStyleFactory.createTranslationStyles(id));
	}
	if (id === 'custom') {
		const category = VideoStyleFactory.createCustomCategory();
		category.getStyle('max-height')!.value = 100;
		category.getStyle('fit-text-to-box')!.value = fit;
		const track = content.timeline.getCustomClipTrack()!;
		track.addCustomClip(category);
		id = 'custom:' + track.clips[0].id;
	}
	const styles = content.videoStyle.getStylesOfTarget(id);
	if (fit) {
		styles.setStyle('max-height', 100);
		styles.setStyle('fit-text-to-box', true);
	}
	const project = new Project(new ProjectDetail('Gesture', ''), content);
	globalState.currentProject = project;
	project.projectEditorState.timeline.cursorPosition = 1700;
	const pauseAt = vi.fn(),
		setPreviewDrag = vi.fn();
	const frame = {
		sampleUs: 525125,
		pauseAt,
		setPreviewDrag,
		...projectGeometry(
			{
				width: 1000,
				height: 1000,
				layers: [
					{
						id,
						transform: [0, 0.5, -0.5, 0, 500, 500],
						frame: [-400, -50, 800, 100],
						ink: [-120, -20, 240, 40],
						collisionY: 0,
						opacity: 1,
						background: null
					}
				]
			},
			{ rect: [0, 0, 1000, 1000], clip: [0, 0, 1000, 1000], size: [1000, 1000] },
			2
		)
	};
	const presenting = fromStore(writable(true));
	const component = render(PreviewInteractions, {
		target: document.body.appendChild(document.createElement('div')),
		context: new Map([[previewGeometryKey, () => (presenting.current ? frame : undefined)]])
	});
	const root = component.container.querySelector<HTMLElement>('#overlay')!;
	/** @param {string} type Événement. @param {number} [dx] Delta X écran. @param {number} [dy] Delta Y écran.
	 * @param {Element} [target] Destinataire. @param {string} [pointerType] Périphérique.
	 * @param {number} [pointerId] Contact. @param {boolean} [altKey] Touche Alt. @returns {void} */
	function pointer(
		type: string,
		dx = 0,
		dy = 0,
		target: Element = root,
		pointerType = 'mouse',
		pointerId = 1,
		altKey = false
	): void {
		target.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				pointerType,
				altKey,
				pointerId,
				isPrimary: pointerId === 1,
				clientX: 250 + dx,
				clientY: 250 + dy
			})
		);
	}
	pointer('pointermove');
	await tick();
	const handle = root.querySelector<HTMLElement>('.subtitle-resize-bottom-right')!;
	return {
		root,
		presenting,
		project,
		clips,
		frame,
		styles,
		handle,
		pointer,
		pauseAt,
		setPreviewDrag,
		history: getProjectSession(project).history
	};
}

test.each(['mouse', 'touch'])(
	'moves and resizes the rotated audio visualizer with %s',
	async (device) => {
		const { project, root, pointer, history, handle } = await setup('audio-visualizer', false);
		const styles = project.content.videoStyle.getStylesOfTarget('global');
		styles.setStyle('audio-visualizer-enable', true);
		styles.setStyle('audio-visualizer-rotation', 90);
		pointer('pointerdown', 0, 0, root, device);
		pointer('pointermove', 25, 10, root, device);
		pointer('pointerup', 25, 10, root, device);
		expect(textSelection(project).layer).toBe('audio-visualizer');
		expect(styles.getEffectiveValue('audio-visualizer-x')).toBe(60);
		expect(styles.getEffectiveValue('audio-visualizer-y')).toBe(82);
		expect(handle).toBeTruthy();
		pointer('pointerdown', 0, 0, handle, device);
		pointer('pointermove', -5, 10, root, device);
		pointer('pointerup', -5, 10, root, device);
		expect(styles.getEffectiveValue('audio-visualizer-width')).toBe(43);
		expect(styles.getEffectiveValue('audio-visualizer-height')).toBe(13);
		expect(history.undo()).toBe(true);
		expect(styles.getEffectiveValue('audio-visualizer-width')).toBe(35);
		expect(styles.getEffectiveValue('audio-visualizer-height')).toBe(9);
	}
);

test('resizes one-sided bars around their center and keeps the audio visualizer ring proportional', async () => {
	const { project, pointer, handle } = await setup('audio-visualizer', false);
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('audio-visualizer-enable', true);
	styles.setStyle('audio-visualizer-rotation', 90);
	styles.setStyle('audio-visualizer-mirror', false);
	pointer('pointerdown', 0, 0, handle);
	pointer('pointermove', -5, 0);
	pointer('pointerup');
	expect(styles.getEffectiveValue('audio-visualizer-height')).toBe(13);
	expect(styles.getEffectiveValue('audio-visualizer-x')).toBe(48);
	styles.setStyle('audio-visualizer-circle', true);
	pointer('pointerdown', 0, 0, handle);
	pointer('pointermove', -50, 50);
	pointer('pointerup');
	expect(styles.getEffectiveValue('audio-visualizer-width')).toBe(52.5);
	expect(styles.getEffectiveValue('audio-visualizer-height')).toBe(19.5);
	expect(styles.getEffectiveValue('audio-visualizer-x')).toBe(48);
});

test.each(['mouse', 'touch'])('moves only the free camera over text with %s', async (device) => {
	const { project, root, pointer, history, setPreviewDrag } = await setup();
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	project.projectEditorState.stylesEditor.animationTab = 'cameraMotion';
	project.content.cameraMotion.push({
		...cameraDefaults('freeCamera'),
		curves: { x: [{ time: 0, value: 0 }], y: [{ time: 0, value: 5 }] }
	});
	const motion = project.content.cameraMotion[0];
	panelContext(project, 'camera-inspector').dragCamera = motion;
	await tick();
	expect(root.querySelector('.subtitle-resize-handle')).toBeNull();
	pointer('pointerdown', 0, 0, root, device);
	pointer('pointermove', 50, 0, root, device);
	pointer('pointerup', 50, 0, root, device);
	expect(motion.curves?.x?.[1]).toEqual({ time: 1700, value: 10 });
	expect(motion.curves?.y).toHaveLength(1);
	expect(setPreviewDrag).not.toHaveBeenCalled();
	expect(history.undo()).toBe(true);
	expect(project.content.cameraMotion[0].curves?.x).toHaveLength(1);
});

test('resizes a rotated SRT frame at the presented keyframe for only the initial selection', async () => {
	const { project, clips, styles, handle, pointer, pauseAt, history, frame, root } = await setup(
		'Traduction française.srt'
	);
	expect(root.querySelector('.subtitle')).toBeNull();
	expect(root.querySelectorAll('.subtitle-resize-handle')).toHaveLength(8);
	expect(root.querySelectorAll('.subtitle-resize-edge')).toHaveLength(4);
	expect(root.querySelector('.subtitle-move-handle')).toBeTruthy();
	expect(handle.style.cursor).toBe('nesw-resize');
	const ids = clips.slice(0, 2).map((c) => c.id);
	styles.setKeyframe('width', 0, 80, ids);
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.stylesEditor.selectedSubtitles = clips.slice(0, 2);
	pointer('pointerdown', 0, 0, handle);
	project.projectEditorState.stylesEditor.selectedSubtitles = [clips[2]];
	pointer('pointermove', -3, 6);
	pointer('pointermove', -5, 12.5);
	pointer('pointerup');
	expect(pauseAt).toHaveBeenCalledExactlyOnceWith(frame.sampleUs);
	for (const id of ids) {
		expect(styles.getEffectiveValue('width', id, 525.125)).toBe(90);
		expect(styles.getKeyframeTimes('width', [id])).toEqual([0, 525.125]);
		expect(styles.getEffectiveValue('max-height', id)).toBe(140);
	}
	expect(styles.getEffectiveValue('max-height', clips[2].id)).toBe(100);
	expect(styles.getEffectiveValue('width', clips[2].id)).toBe(80);
	expect(history.undo()).toBe(true);
	expect(styles.getKeyframeTimes('width', ids)).toEqual([0]);
	expect(styles.getEffectiveValue('max-height', ids[0])).toBe(100);
	expect(history.redo()).toBe(true);
	expect(styles.getEffectiveValue('max-height', ids[1])).toBe(140);
});
test('ignores a pixel of horizontal jitter near the center during a vertical drag', async () => {
	const { styles, pointer } = await setup();
	styles.setStyle('horizontal-position', 17);
	const y = Number(styles.getEffectiveValue('vertical-position'));
	pointer('pointerdown');
	pointer('pointermove', 1, 20);
	pointer('pointerup', 1, 20);
	expect(styles.getEffectiveValue('horizontal-position')).toBe(17);
	expect(styles.getEffectiveValue('vertical-position')).toBe(y + 40);
});

test('does not bake in collision offsets when snapping cancels the entire gesture', async () => {
	const { styles, pointer, frame, history, pauseAt, setPreviewDrag } = await setup();
	styles.setStyle('horizontal-position', 0);
	styles.setStyle('vertical-position', 46);
	frame.layers[0].native.collisionY = 62.5;
	const begin = vi.spyOn(history, 'begin');
	pointer('pointerdown');
	pointer('pointermove', 3, 0);
	pointer('pointerup', 3, 0);
	expect(styles.getEffectiveValue('vertical-position')).toBe(46);
	expect(pauseAt).not.toHaveBeenCalled();
	expect(setPreviewDrag).not.toHaveBeenCalled();
	expect(begin).not.toHaveBeenCalled();
});

test('keeps playing when sliding along a rotated edge without resizing', async () => {
	const { root, pointer, pauseAt, history } = await setup();
	const edge = root.querySelector('.subtitle-resize-edge-right')!;
	const begin = vi.spyOn(history, 'begin');
	pointer('pointerdown', 0, 0, edge);
	pointer('pointermove', 12, 0);
	pointer('pointerup', 12, 0);
	expect(pauseAt).not.toHaveBeenCalled();
	expect(begin).not.toHaveBeenCalled();
});
test.each(['pointercancel', 'lostpointercapture', 'blur', 'destroy', 'session'])(
	'rolls back native resize on %s',
	async (end) => {
		const { styles, handle, pointer, pauseAt, history } = await setup();
		const width = styles.findStyle('width')!;
		const initial = width.value;
		const commit = vi.spyOn(history, 'commit');
		pointer('pointerdown', 0, 0, handle);
		pointer('pointerup');
		expect(pauseAt).not.toHaveBeenCalled();
		expect(commit).not.toHaveBeenCalled();
		pointer('pointerdown', 0, 0, handle);
		pointer('pointermove', -5, 12.5);
		expect(width.value).toBe(90);
		if (end === 'destroy') cleanup();
		else if (end === 'session') globalState.currentProject = null;
		else if (end === 'blur') window.dispatchEvent(new Event('blur'));
		else pointer(end);
		document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
		expect(width.value).toBe(initial);
		expect(history.undo()).toBe(false);
	}
);
test('distinguishes touch taps, hold, secondary contacts and cancelled drags', async () => {
	const { root, styles, pointer, pauseAt, history, setPreviewDrag } = await setup();
	const initial = Number(styles.getEffectiveValue('vertical-position'));
	/** @param {string} type Phase tactile. @param {number} [y] Delta Y. @param {number} [id] Contact. @returns {void} */
	function touch(type: string, y = 0, id = 1): void {
		pointer(type, 0, y, root, 'touch', id);
	}
	touch('pointerdown');
	touch('pointermove', 2);
	touch('pointerup', 2);
	await tick();
	expect(root.querySelector('.subtitle-resize-frame.touch')).toBeTruthy();
	touch('pointerdown');
	touch('pointerup');
	vi.useFakeTimers();
	touch('pointerdown');
	vi.advanceTimersByTime(550);
	await tick();
	expect(document.querySelector('[role=menu]')).toBeTruthy();
	touch('pointerup');
	vi.useRealTimers();
	expect(pauseAt).not.toHaveBeenCalled();
	touch('pointerdown');
	touch('pointermove', 15, 2);
	expect(pauseAt).not.toHaveBeenCalled();
	touch('pointermove', 15);
	expect(styles.getEffectiveValue('vertical-position')).toBe(initial + 30);
	touch('pointercancel');
	expect(styles.getEffectiveValue('vertical-position')).toBe(initial);
	expect(setPreviewDrag).toHaveBeenLastCalledWith();
	expect(history.undo()).toBe(false);
});
test.each(['surah-name', 'reciter-name', 'verse-number', 'ayah-container'])(
	'keys %s at the captured sample without snapping the untouched axis',
	async (id) => {
		const { pointer, project, history, setPreviewDrag } = await setup(id);
		const styles = project.content.videoStyle.getStylesOfTarget('global');

		const x = styles.findStyle(`${id}-horizontal-position` as StyleName)!;
		const y = styles.findStyle(`${id}-vertical-position` as StyleName)!;
		x.value = 17;
		y.setKeyframe(0, 10);
		pointer('pointerdown');
		pointer('pointermove', 0, 10);
		expect(setPreviewDrag).toHaveBeenCalledExactlyOnceWith({
			target: id,
			timeMs: 525.125,
			offsets: undefined
		});
		pointer('pointerup');
		expect(setPreviewDrag).toHaveBeenLastCalledWith();
		expect(x.value).toBe(17);
		expect(y.keyframes.at(-1)).toMatchObject({ time: 525.125, value: 30 });
		expect(history.undo()).toBe(true);
		expect(y.keyframes).toHaveLength(1);
	}
);

test('keeps rapid nudges while waiting for Rust but drops the cached frame on seek', async () => {
	const { project, styles, root, pointer, presenting, frame } = await setup('arabic', false);
	project.projectEditorState.timeline.cursorPosition = frame.sampleUs / 1000;
	pointer('pointerdown');
	pointer('pointerup');
	await tick();
	const x = Number(styles.getEffectiveValue('horizontal-position'));
	root.dispatchEvent(
		new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', shiftKey: true })
	);
	presenting.current = false;
	await tick();
	for (let i = 0; i < 8; i++)
		root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 18);
	project.projectEditorState.timeline.cursorPosition = 1700;
	await tick();
	root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 18);
});

test.each(['arabic', 'fr.srt'])(
	'enables fitting only on vertical resize from the visible height of %s',
	async (id) => {
		const { root, styles, pointer, history } = await setup(id, false);
		const height = styles.getEffectiveValue('max-height');
		const top = root.querySelector('.subtitle-resize-top')!;
		const bottom = root.querySelector('.subtitle-resize-bottom')!;
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(false);
		expect(root.querySelector('.subtitle-resize-bottom-right')).toBeNull();
		pointer('pointerdown', 0, 0, top);
		pointer('pointerup');
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(false);
		pointer('pointerdown', 0, 0, top);
		pointer('pointermove', 5, 0);
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(true);
		pointer('pointercancel');
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(false);
		pointer('pointerdown', 0, 0, bottom);
		pointer('pointermove', -5, 0);
		pointer('pointerup');
		expect(styles.getEffectiveValue('max-height')).toBe(140);
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(true);
		expect(history.undo()).toBe(true);
		expect(styles.getEffectiveValue('fit-text-to-box')).toBe(false);
		expect(styles.getEffectiveValue('max-height')).toBe(height);
	}
);

test.each([
	['surah-name', 'show-surah-name'],
	['reciter-name', 'show-reciter-name'],
	['audio-visualizer', 'audio-visualizer-enable'],
	['verse-number', 'show-verse-number'],
	['ayah-container', 'show-ayah-container'],
	['video-frame', 'video-frame-enable']
] as const)(
	'Delete disables %s instead of deleting the subtitle under the playhead',
	async (id, toggle) => {
		const { project, root, pointer, history } = await setup(id, false);
		const styles = project.content.videoStyle.getStylesOfTarget('global');
		styles.setStyle(toggle, true);
		const removeSubtitle = vi.fn();
		const unregister = ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.SUBTITLES_EDITOR.REMOVE_SUBTITLE_AT_CURSOR,
			onKeyDown: removeSubtitle
		});
		try {
			pointer('pointerdown');
			pointer('pointerup');
			await tick();
			expect(textSelection(project).layer).toBe(id);
			expect(document.activeElement).toBe(root);
			project.content.layerFlags[id] = { locked: true };
			root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' }));
			expect(removeSubtitle).not.toHaveBeenCalled();
			expect(styles.getEffectiveValue(toggle)).toBe(true);
			project.content.layerFlags[id].locked = false;
			root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' }));
			expect(removeSubtitle).not.toHaveBeenCalled();
			expect(styles.getEffectiveValue(toggle)).toBe(false);
			expect(textSelection(project).dismissedLayer).toBe(id);
			expect(history.undo()).toBe(true);
			expect(styles.getEffectiveValue(toggle)).toBe(true);
			root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' }));
			expect(removeSubtitle).toHaveBeenCalledOnce();
		} finally {
			unregister();
		}
	}
);

test.each(['mouse', 'touch'])(
	'dismisses the translation frame on a %s press in the preview margin',
	async (device) => {
		const { project, root, pointer } = await setup('fr.srt', false);
		const margin = root.parentElement!;
		margin.id = 'video-preview-section';
		pointer('pointerdown');
		pointer('pointerup');
		await tick();
		expect(root.querySelector('.subtitle-resize-frame')).toBeTruthy();
		pointer('pointerdown', 0, 0, margin.appendChild(document.createElement('button')), device);
		margin.dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true, button: 2, isPrimary: true })
		);
		await tick();
		expect(root.querySelector('.subtitle-resize-frame')).toBeTruthy();
		pointer('pointerdown', 0, 0, margin, device);
		await tick();
		expect(textSelection(project).dismissedLayer).toBe('fr.srt');
		expect(root.querySelector('.subtitle-resize-frame')).toBeNull();
	}
);

test('preserves selection through hover and only nudges with preview focus', async () => {
	const { project, styles, root, pointer, history } = await setup('arabic', false);
	expect(root.querySelectorAll('.subtitle-resize-handle')).toHaveLength(4);
	const selected = textSelection(project);
	pointer('pointerdown');
	pointer('pointerup');
	pointer('pointermove', 200, 200);
	pointer('pointerleave');
	await tick();
	expect(selected.layer).toBe('arabic');
	expect(root.querySelector('.subtitle-resize-frame')).toBeTruthy();
	const x = Number(styles.getEffectiveValue('horizontal-position'));
	const y = Number(styles.getEffectiveValue('vertical-position'));
	root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
	root.dispatchEvent(
		new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp', shiftKey: true })
	);
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 1);
	expect(styles.getEffectiveValue('vertical-position')).toBe(y - 10);
	expect(history.undo()).toBe(true);
	expect(styles.getEffectiveValue('vertical-position')).toBe(y);
	const input = root.parentElement!.appendChild(document.createElement('input'));
	input.focus();
	input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 1);
	root.focus();
	globalState.settings!.shortcuts.VIDEO_PREVIEW.NUDGE_LEFT.keys = ['h'];
	root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'h' }));
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x);
	root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
	await tick();
	expect(selected.layer).toBe('arabic');
	expect(selected.dismissedLayer).toBe('arabic');
	expect(root.querySelector('.subtitle-resize-frame')).toBeNull();
	root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x);
	pointer('pointerdown');
	pointer('pointerup');
	await tick();
	expect(selected.dismissedLayer).toBeUndefined();
	expect(root.querySelector('.subtitle-resize-frame')).toBeTruthy();
	pointer('pointerdown', 200, 200);
	await tick();
	expect(selected.dismissedLayer).toBe('arabic');
	expect(root.querySelector('.subtitle-resize-frame')).toBeNull();
});

test('applies one delta to distinct local positions and preserves per-clip keyframes', async () => {
	const { project, clips, styles, pointer, history } = await setup();
	const [first, second, third] = clips.map((c) => c.id);
	styles.setKeyframe('vertical-position', 0, 10, [first]);
	styles.setStyleForClips([second], 'vertical-position', 20);
	textSelection(project).local = true;
	pointer('pointerdown');
	pointer('pointerup');
	timelineAssetSelection.current!.ids = [first, second];
	pointer('pointerdown');
	pointer('pointermove', 0, 10);
	pointer('pointerup');
	expect(styles.getEffectiveValue('vertical-position', first, 525.125)).toBe(30);
	expect(styles.getEffectiveValue('vertical-position', second, 525.125)).toBe(40);
	expect(styles.getKeyframeTimes('vertical-position', [second])).toEqual([]);
	expect(styles.getKeyframeTimes('vertical-position', [first])).toEqual([0, 525.125]);
	expect(styles.getEffectiveValue('vertical-position', third)).toBe(
		styles.getEffectiveValue('vertical-position')
	);
	expect(history.undo()).toBe(true);
	expect(styles.getEffectiveValue('vertical-position', second)).toBe(20);
	expect(styles.getKeyframeTimes('vertical-position', [first])).toEqual([0]);
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
	expect(styles.getEffectiveValue('vertical-position', first, 525.125)).toBe(11);
	expect(styles.getEffectiveValue('vertical-position', second, 525.125)).toBe(21);
	expect(history.undo()).toBe(true);
	textSelection(project).local = false;
	const base = Number(styles.getEffectiveValue('vertical-position'));
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
	expect(styles.getEffectiveValue('vertical-position')).toBe(base + 1);
	expect(styles.getEffectiveValue('vertical-position', second)).toBe(20);
});

test('retains the inspected size after dismissing custom text handles and clears it on a new target', async () => {
	const { project, pointer, frame, handle, history, root } = await setup('custom');
	const layer = frame.layers[0];
	layer.native.fittedFontSize = 34.5;
	const height = textStyle(project, layer.id, 'max-height')!;
	pointer('pointerdown', 0, 0, handle);
	pointer('pointermove', -5, 0);
	pointer('pointerup');
	await tick();
	expect(textSelection(project).fittedFontSize).toBe(34.5);
	expect(height.value).toBe(140);
	expect(history.undo()).toBe(true);
	expect(height.value).toBe(100);
	textStyle(project, layer.id, 'fit-text-to-box')!.value = false;
	await tick();
	expect(root.querySelector('.subtitle-resize-bottom')).toBeNull();
	pointer('pointerdown', 200, 200);
	await tick();
	const state = textSelection(project);
	expect(root.querySelector('.subtitle-resize-frame')).toBeNull();
	expect(state.dismissedLayer).toBe(layer.id);
	expect(state.fittedFontSize).toBe(34.5);
	state.layer = 'arabic';
	await tick();
	expect(state.fittedFontSize).toBeUndefined();
});

test.each([true, false])(
	'uses projected composition edges with snapping set to %s',
	async (enabled) => {
		const { styles, pointer } = await setup();
		styles.setStyle('vertical-position', 0);
		globalState.settings!.persistentUiState.previewSnapping = enabled;
		pointer('pointerdown');
		pointer('pointermove', 242, -217);
		pointer('pointerup');
		expect(styles.getEffectiveValue('horizontal-position')).toBe(enabled ? 490 : 484);
		expect(styles.getEffectiveValue('vertical-position')).toBe(enabled ? -440 : -434);
	}
);

test('reserves Alt cycling for clicks and freely drags the selected layer with Alt held', async () => {
	const { project, styles, pointer, frame, root, history } = await setup();
	pointer('pointerdown');
	pointer('pointerup');
	await tick();
	vi.spyOn(frame, 'hits').mockReturnValue(['arabic', 'verse-number']);
	const x = Number(styles.getEffectiveValue('horizontal-position'));
	pointer('pointerdown', 0, 0, root, 'mouse', 1, true);
	pointer('pointermove', 3, 0, root, 'mouse', 1, true);
	pointer('pointerup', 3, 0, root, 'mouse', 1, true);
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 6);
	expect(textSelection(project).layer).toBe('arabic');
	expect(history.undo()).toBe(true);
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x);
	pointer('pointerdown', 0, 0, root, 'mouse', 1, true);
	pointer('pointermove', 1, 0, root, 'mouse', 1, true);
	pointer('pointerup', 1, 0, root, 'mouse', 1, true);
	expect(textSelection(project).layer).toBe('verse-number');
});

test('locks the dominant drag axis and bypasses center snapping temporarily with Alt', async () => {
	const { styles, pointer, root } = await setup();
	const x = Number(styles.getEffectiveValue('horizontal-position'));
	const y = Number(styles.getEffectiveValue('vertical-position'));
	pointer('pointerdown');
	root.dispatchEvent(
		new PointerEvent('pointermove', {
			bubbles: true,
			pointerId: 1,
			clientX: 254,
			clientY: 253,
			shiftKey: true,
			altKey: true
		})
	);
	pointer('pointerup');
	expect(styles.getEffectiveValue('horizontal-position')).toBe(x + 8);
	expect(styles.getEffectiveValue('vertical-position')).toBe(y);
	expect(globalState.settings!.persistentUiState.previewSnapping).toBe(true);
});
