import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

import ColorControl from '$lib/components/projectEditor/tabs/styleEditor/controls/ColorControl.svelte';

const mocks = vi.hoisted(() => ({
	invoke: vi.fn(),
	toastLoading: vi.fn(),
	toastDismiss: vi.fn(),
	beginStyleMutation: vi.fn(),
	commitStyleMutation: vi.fn(),
	cancelStyleMutation: vi.fn()
}));

vi.mock('$lib/platform/capabilities', () => ({
	isWindows: true,
	isAndroid: false
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('svelte-5-french-toast', () => ({
	default: { loading: mocks.toastLoading, dismiss: mocks.toastDismiss }
}));
vi.mock('$lib/services/project/ProjectHistoryManager', () => ({
	ProjectHistoryManager: {
		begin: mocks.beginStyleMutation,
		commit: mocks.commitStyleMutation,
		cancel: mocks.cancelStyleMutation
	}
}));

describe('screen color picker', () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.clearAllMocks();
	});

	test('limits live color updates, flushes the last value and drops cancelled samples', async () => {
		const onChange = vi.fn();
		const { container } = render(ColorControl, { value: '#ffffff', onChange });
		const input = container.querySelector<HTMLInputElement>('input[type=color]')!;
		for (let i = 0; i < 120; i++) {
			input.value = '#' + (0x123400 + i).toString(16);
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
		expect(onChange).toHaveBeenCalledExactlyOnceWith('#123400');
		await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith('#123477'));
		expect(onChange).toHaveBeenCalledTimes(2);
		input.value = '#ff9922';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
		expect(onChange).toHaveBeenLastCalledWith('#ff9922');
		expect(mocks.commitStyleMutation).toHaveBeenCalledOnce();

		input.value = '#abcdef';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.value = '#000000';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('cancel'));
		await new Promise((resolve) => setTimeout(resolve, 130));
		expect(onChange).toHaveBeenLastCalledWith('#abcdef');
		expect(mocks.cancelStyleMutation).toHaveBeenCalledOnce();
	});

	test('picks a live Windows preview pixel without a capture and cancels with Escape', async () => {
		mocks.invoke.mockResolvedValue('#123456');
		const onChange = vi.fn();
		const component = render(ColorControl, { value: '#ffffff', onChange });
		const preview = document.createElement('div');
		preview.id = 'preview';
		preview.style.cssText = 'position:fixed;left:20px;top:10px;width:200px;height:100px';
		component.container.appendChild(preview);
		const button = component.container.querySelector<HTMLButtonElement>('.style-eyedropper')!;
		button.click();
		await vi.waitFor(() => expect(document.querySelector('dialog[open] button')).not.toBeNull());
		expect(mocks.invoke).not.toHaveBeenCalled();
		expect(mocks.toastLoading).not.toHaveBeenCalled();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
		expect(onChange).not.toHaveBeenCalled();

		button.click();
		await vi.waitFor(() => expect(document.querySelector('dialog[open] button')).not.toBeNull());
		const target = document.querySelector<HTMLButtonElement>('dialog[open] button')!;
		expect(target.getBoundingClientRect().toJSON()).toEqual(
			preview.getBoundingClientRect().toJSON()
		);
		expect(getComputedStyle(target).cursor).toBe('crosshair');
		target.click();
		expect(mocks.invoke).not.toHaveBeenCalled();
		expect(document.elementFromPoint(10, 5)).not.toBe(target);
		expect(document.elementFromPoint(80, 60)).toBe(target);
		target.dispatchEvent(
			new PointerEvent('pointermove', { bubbles: true, clientX: 80, clientY: 60 })
		);
		await vi.waitFor(() => {
			const swatch = document.querySelector<HTMLElement>('.preview-swatch')!;
			expect(swatch.style.backgroundColor).toBe('rgb(18, 52, 86)');
			expect(swatch.getBoundingClientRect().bottom).toBeLessThan(60);
		});
		expect(onChange).not.toHaveBeenCalled();
		target.dispatchEvent(new PointerEvent('pointerleave'));
		await vi.waitFor(() => expect(document.querySelector('.preview-swatch')).toBeNull());
		mocks.invoke.mockClear();
		target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 80, clientY: 60 }));
		await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('#123456'));
		expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('sample_preview_pixel', {
			x: Math.floor(80 * devicePixelRatio),
			y: Math.floor(60 * devicePixelRatio)
		});
		expect(mocks.beginStyleMutation).toHaveBeenCalledOnce();
		expect(mocks.commitStyleMutation).toHaveBeenCalledOnce();
		expect(document.querySelector('dialog[open]')).toBeNull();
	});

	test('shows a bottom-left toast while the native capture is loading', async () => {
		mocks.toastLoading.mockReturnValue('capture-toast');
		let resolveCapture: ((bytes: number[]) => void) | undefined;
		mocks.invoke.mockReturnValue(
			new Promise<number[]>((resolve) => {
				resolveCapture = resolve;
			})
		);
		const component = render(ColorControl, { value: '#ffffff', onChange: vi.fn() });
		const button = component.container.querySelector<HTMLButtonElement>('.style-eyedropper')!;

		button.click();

		await vi.waitFor(() => expect(button.disabled).toBe(true));
		expect(mocks.toastLoading).toHaveBeenCalledWith(expect.any(String), {
			position: 'bottom-left'
		});

		resolveCapture?.([255, 216, 255, 224]);
		await vi.waitFor(() => {
			expect(document.body.querySelector('.screen-color-picker')).not.toBeNull();
		});
		expect(mocks.toastDismiss).toHaveBeenCalledWith('capture-toast');
	});

	test.each(['mouse', 'touch'])('samples the captured pixel with %s', async (pointer) => {
		mocks.invoke.mockResolvedValue([255, 216, 255, 224]);
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:window-capture');
		vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
			drawImage: vi.fn(),
			getImageData: vi.fn().mockReturnValue({
				data: new Uint8ClampedArray([18, 52, 86, 255])
			})
		} as never);
		const onChange = vi.fn();
		const component = render(ColorControl, { value: '#ffffff', onChange });

		await component.container.querySelector<HTMLButtonElement>('.style-eyedropper')!.click();
		const picker = await vi.waitFor(() => {
			const overlay = document.body.querySelector<HTMLButtonElement>('.screen-color-picker');
			expect(overlay?.parentElement).toBe(document.body);
			return overlay!;
		});
		const image = picker.querySelector('img')!;
		Object.defineProperties(image, {
			naturalWidth: { value: 100 },
			naturalHeight: { value: 50 }
		});
		vi.spyOn(image, 'getBoundingClientRect').mockReturnValue({
			left: 10,
			top: 20,
			width: 200,
			height: 100,
			right: 210,
			bottom: 120,
			x: 10,
			y: 20,
			toJSON: () => ({})
		});
		const position = { bubbles: true, clientX: 110, clientY: 70, pointerType: pointer };
		picker.dispatchEvent(
			pointer === 'mouse'
				? new MouseEvent('mousemove', position)
				: new PointerEvent('pointermove', position)
		);

		const magnifier = await vi.waitFor(() => {
			const preview = document.body.querySelector<HTMLElement>('.screen-color-magnifier');
			expect(preview).not.toBeNull();
			return preview!;
		});
		expect(magnifier.textContent).toContain('#123456');
		expect(magnifier.style.backgroundSize).toBe('1600px 800px');

		picker.dispatchEvent(
			pointer === 'mouse'
				? new MouseEvent('click', position)
				: new PointerEvent('pointerup', position)
		);

		await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith('#123456'));
		expect(mocks.invoke).toHaveBeenCalledWith('capture_screen_for_color_picker');
		expect(mocks.beginStyleMutation).toHaveBeenCalledOnce();
		expect(mocks.commitStyleMutation).toHaveBeenCalledOnce();
		expect(document.body.querySelector('.screen-color-picker')).toBeNull();
	});
});
