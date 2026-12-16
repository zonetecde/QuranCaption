import Settings from '$lib/classes/settings/Settings.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import toast from 'svelte-5-french-toast';

import StyleComponent from '$lib/components/projectEditor/tabs/styleEditor/Style.svelte';
import { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { Style } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { moveOverlayLayer } from '$lib/services/styles/OverlayLayerService';
import OverlayLayerControl from '$lib/components/projectEditor/tabs/styleEditor/controls/OverlayLayerControl.svelte';
import { tick } from 'svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

vi.mock('svelte-5-french-toast', () => ({ default: vi.fn() }));
vi.mock('$lib/services/project/ProjectHistoryManager', () => ({
	ProjectHistoryManager: {
		track: (_label: string, action: () => unknown) => action()
	}
}));

describe('direct style controls', () => {
	const originalSettings = globalState.settings;
	afterEach(() => {
		cleanup();
		vi.mocked(toast).mockClear();
		vi.restoreAllMocks();
		globalState.currentProject = null;
		globalState.settings = originalSettings;
	});

	test('renders the shared rotation slider and records its changes in history', async () => {
		const { default: compositeDefinitions } = await import(
			'$lib/classes/styles/definitions/compositeStyles'
		);
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			content: new ProjectContent()
		} as never;
		const rotation = new Style(
			(compositeDefinitions as Partial<Style>[]).find((style) => style.id === 'rotation')
		);
		const history = vi.spyOn(ProjectHistoryManager, 'track');
		const component = render(StyleComponent, {
			style: rotation,
			disabled: false,
			showControl: true,
			applyValueSimple: (value: Style['value']) => {
				rotation.value = value;
			}
		});
		const slider = component.container.querySelector<HTMLInputElement>('input[type="range"]')!;
		expect(slider.min).toBe('-180');
		expect(slider.max).toBe('180');
		expect(slider.step).toBe('1');
		slider.value = '-45';
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(rotation.value).toBe(-45);
		expect(history).toHaveBeenCalledWith('set style value', expect.any(Function));
	});

	test.each([
		['font-size', 1, 50],
		['background-opacity', 0.01, 0.5]
	] as const)('scrubs %s in slider steps and respects its bounds', async (id, step, value) => {
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			content: new ProjectContent()
		} as never;
		const style = new Style({
			id,
			value,
			valueType: 'number',
			step,
			valueMin: 0,
			valueMax: value * 2
		});
		const { container } = render(StyleComponent, {
			style,
			disabled: false,
			showControl: true,
			applyValueSimple: (next: Style['value']) => {
				style.value = next;
			}
		});
		const field = container.querySelector<HTMLInputElement>('input[type=number]')!;
		const slider = container.querySelector<HTMLInputElement>('input[type=range]')!;
		globalState.settings = new Settings();
		const pointer = { pointerId: 1, isPrimary: true, clientX: 150 };
		field.dispatchEvent(new PointerEvent('pointerdown', pointer));
		for (const dx of [2, 10, -10, -100, 100]) {
			window.dispatchEvent(
				new PointerEvent('pointermove', { ...pointer, clientX: pointer.clientX + dx })
			);
			await tick();
			expect(slider.valueAsNumber).toBeCloseTo(
				value + step * (dx === 2 ? 0 : Math.max(-50, Math.min(50, dx)))
			);
			expect(field.valueAsNumber).toBe(slider.valueAsNumber);
		}
		field.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await tick();
		const cancelled = field.value;
		window.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 120 }));
		await tick();
		expect(field.value).toBe(cancelled);
		window.dispatchEvent(new PointerEvent('pointerup', pointer));
	});

	test('renders a boolean control as one flat row', () => {
		globalState.currentProject = { projectEditorState: new ProjectEditorState() } as never;
		const style = new Style({
			id: 'show-subtitles',
			icon: 'visibility',
			value: true,
			valueType: 'boolean'
		});

		const component = render(StyleComponent, {
			style,
			disabled: false,
			showControl: true,
			applyValueSimple: vi.fn()
		});
		const control = component.container.firstElementChild;

		expect(control).toHaveClass('style-control-direct');
		expect(control?.children).toHaveLength(1);
	});

	test('keeps the bounded Z slider synchronized with context menu layer moves', async () => {
		const content = new ProjectContent();
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			content
		} as never;
		const component = render(OverlayLayerControl, { layerId: 'arabic' });
		const slider = component.container.querySelector<HTMLInputElement>('input[type="range"]')!;
		expect(slider.min).toBe('1');
		expect(slider.value).toBe('2');
		slider.value = slider.max;
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(content.overlayLayerOrder.at(-1)).toBe('arabic');
		moveOverlayLayer(content, 'arabic', -1);
		await tick();
		expect(Number(slider.value)).toBe(Number(slider.max) - 1);
	});

	test('toggles keyframes without showing an interpolation notice', async () => {
		const projectEditorState = new ProjectEditorState();
		globalState.currentProject = { projectEditorState } as never;
		const style = new Style({
			id: 'font-size',
			value: 50,
			valueType: 'number'
		});
		const component = render(StyleComponent, {
			style,
			disabled: false,
			showControl: true,
			applyValueSimple: vi.fn()
		});
		const toggle = component.container.querySelector<HTMLButtonElement>('.keyframe-toggle')!;

		await toggle.click();
		expect(style.keyframes).toHaveLength(1);
		await toggle.click();
		expect(style.keyframes).toHaveLength(0);
		expect(toast).not.toHaveBeenCalled();
	});

	test.each([
		['video-dimension', 'dimension'],
		['fade-duration', 'number'],
		['overlay-blur', 'number'],
		['riwayah', 'select'],
		['mushaf-style', 'select'],
		['always-show', 'boolean'],
		['surah-name-always-show', 'boolean'],
		['reciter-name-always-show', 'boolean'],
		['time-ranges', 'time-ranges'],
		['filepath', 'file'],
		['ayah-container-image', 'ayah-image']
	] as const)('does not expose keyframes for %s', (id, valueType) => {
		globalState.currentProject = { projectEditorState: new ProjectEditorState() } as never;
		const component = render(StyleComponent, {
			style: new Style({ id, value: '', valueType }),
			disabled: false,
			showControl: true,
			applyValueSimple: vi.fn()
		});

		expect(component.container.querySelector('[data-keyframe-controls]')).toBeNull();
	});

	test('keeps frame-rendered visual styles animatable', () => {
		globalState.currentProject = { projectEditorState: new ProjectEditorState() } as never;
		const component = render(StyleComponent, {
			style: new Style({ id: 'font-size', value: 50, valueType: 'number' }),
			disabled: false,
			showControl: true,
			applyValueSimple: vi.fn()
		});

		expect(component.container.querySelector('[data-keyframe-controls]')).not.toBeNull();
	});
});
