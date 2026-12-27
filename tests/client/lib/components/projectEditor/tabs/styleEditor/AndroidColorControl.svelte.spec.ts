import { tick } from 'svelte';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';

import ColorControl from '$lib/components/projectEditor/tabs/styleEditor/controls/ColorControl.svelte';

const history = vi.hoisted(() => ({ begin: vi.fn(), commit: vi.fn(), cancel: vi.fn() }));
vi.mock('$lib/platform/capabilities', () => ({ isWindows: false, isAndroid: true }));
vi.mock('$lib/services/project/ProjectHistoryManager', () => ({ ProjectHistoryManager: history }));

afterEach(cleanup);

test('previews Android wheel and brightness changes live, cancels and commits once', async () => {
	const onChange = vi.fn();
	const { container } = render(ColorControl, { value: '#000000', onChange });
	const input = container.querySelector<HTMLInputElement>('input[type=color]')!;
	input.click();
	await vi.waitFor(() => expect(document.querySelector('dialog[open] .wheel')).toBeTruthy());
	const wheel = document.querySelector<HTMLButtonElement>('dialog[open] .wheel')!;
	await userEvent.click(wheel);
	const hex = document.querySelector<HTMLInputElement>('dialog[open] input[type=text]')!;
	expect(hex.value).toBe('ffffff');
	const light = document.querySelector<HTMLInputElement>('dialog[open] input[type=range]')!;
	light.value = '128';
	light.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(hex.value).toBe('808080');
	await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith('#808080'));
	expect(input.value).toBe('#808080');
	expect(history.commit).not.toHaveBeenCalled();
	document.querySelector<HTMLButtonElement>('dialog[open] .btn')!.click();
	await tick();
	expect(input.value).toBe('#000000');
	expect(history.cancel).toHaveBeenCalledOnce();
	expect(history.commit).not.toHaveBeenCalled();
	vi.clearAllMocks();
	input.click();
	await tick();
	const code = document.querySelector<HTMLInputElement>('dialog[open] input[type=text]')!;
	const apply = document.querySelector<HTMLButtonElement>('dialog[open] .btn-accent')!;
	for (const text of ['ff', '#A13CF2']) {
		code.value = text;
		code.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(apply.disabled).toBe(text === 'ff');
	}
	apply.click();
	await tick();
	expect(onChange).toHaveBeenCalledExactlyOnceWith('#a13cf2');
	expect(history.begin).toHaveBeenCalledOnce();
	expect(history.commit).toHaveBeenCalledOnce();
	expect(document.querySelector('dialog[open]')).toBeNull();
});
