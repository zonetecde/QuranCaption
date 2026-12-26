import '../../../../../../../src/app.css';
import Settings from '$lib/classes/settings/Settings.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import toast from 'svelte-5-french-toast';

import StyleComponent from '$lib/components/projectEditor/tabs/styleEditor/Style.svelte';
import NumberControl from '$lib/components/projectEditor/tabs/styleEditor/controls/NumberControl.svelte';
import { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { Style, VideoStyle } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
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

	test('keeps calligraphy ligatures enabled and opens only one formula menu at a time', async () => {
		const content = new ProjectContent();
		content.videoStyle = await VideoStyle.getDefaultVideoStyle();
		globalState.currentProject = { projectEditorState: new ProjectEditorState(), content } as never;
		const styles = content.videoStyle.getStylesOfTarget('arabic');
		const triggers = (['basmala-style', 'istiadha-style'] as const).map((id) => {
			const style = styles.findStyle(id)!;
			const { container } = render(StyleComponent, {
				style,
				disabled: false,
				showControl: true,
				applyValueSimple: (value: Style['value']) => {
					style.value = value;
				}
			});
			container.classList.add('editor-shell');
			return container.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!;
		});
		for (const trigger of triggers) {
			trigger.click();
			await tick();
			expect(document.querySelectorAll('[role="listbox"]')).toHaveLength(1);
			const option =
				trigger.parentElement!.querySelectorAll<HTMLButtonElement>('[role="option"]')[10];
			expect(getComputedStyle(option.children[1]).letterSpacing).toBe('normal');
		}
		triggers[0].click();
		await tick();
		expect(triggers[1].ariaExpanded).toBe('false');
		document.querySelectorAll<HTMLButtonElement>('[role="option"]')[122].click();
		await tick();
		expect(triggers[0].ariaExpanded).toBe('false');
		expect(getComputedStyle(triggers[0].children[1]).letterSpacing).toBe('normal');
		expect(styles.findStyle('basmala-style')?.value).toBe('122');
	});

	test.each(['%', 'ms', ''])('keeps focus on the whole slider field with unit "%s"', (unit) => {
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			content: new ProjectContent()
		} as never;
		const { container } = render(NumberControl, {
			style: { valueMin: 0, valueMax: 100, step: 1 },
			value: 5,
			unit,
			inspectorLabel: 'Distance',
			onChange: vi.fn()
		});
		container.classList.add('editor-shell');
		const input = container.querySelector<HTMLInputElement>('input[type=number]')!;
		input.style.transition = 'none';
		const field = input.closest('label')!;
		const border = getComputedStyle(field).borderColor;
		input.focus();
		expect(getComputedStyle(field).borderColor).not.toBe(border);
		expect(getComputedStyle(input).outlineStyle).toBe('none');
		expect(getComputedStyle(input).boxShadow).toBe('none');
		input.blur();
		expect(getComputedStyle(field).borderColor).toBe(border);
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
