import { page } from 'vitest/browser';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../../../../../src/app.css';
import CreateProjectModal from '$lib/components/home/modals/CreateProjectModal.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';

afterEach(cleanup);

test('preserves the project name and video format across rotation and layout changes', async () => {
	loadLocale('fr');
	setLocale('fr');
	await page.viewport(1280, 800);
	const close = vi.fn();
	const { container } = render(CreateProjectModal, { close });
	container.classList.add('modal-wrapper');
	const panel = container.querySelector<HTMLElement>(':scope > div')!;
	const name = panel.querySelector<HTMLInputElement>('input[name="name"]')!;
	name.value = 'Al-Jumua';
	name.dispatchEvent(new Event('input', { bubbles: true }));
	const portrait = [...panel.querySelectorAll('button')].find((button) =>
		button.textContent?.includes('9:16')
	)!;
	portrait.click();
	await vi.waitFor(() => expect(portrait.classList.contains('border-accent-primary')).toBe(true));
	const selection = portrait.className;
	for (const [width, height] of [
		[390, 844],
		[844, 390],
		[1280, 800]
	]) {
		await page.viewport(width, height);
		await vi.waitFor(() =>
			expect(panel.classList.contains('compact-sheet-panel')).toBe(width < 1024)
		);
		expect(!!panel.querySelector('.compact-sheet-grip')).toBe(width < 1024);
		expect(panel.querySelector('input[name="name"]')).toBe(name);
		expect(name.value).toBe('Al-Jumua');
		expect(portrait.className).toBe(selection);
		expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(width + 1);
		expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
		expect(close).not.toHaveBeenCalled();
	}
});

test.each(['.compact-sheet-grip', '[data-sheet-tabs] .choice'])(
	'dismisses the mobile sheet from %s and ignores cancelled drags',
	async (selector) => {
		loadLocale('fr');
		setLocale('fr');
		await page.viewport(390, 844);
		const close = vi.fn();
		const { container } = render(CreateProjectModal, { close });
		const target = container.querySelector<HTMLElement>(selector)!;
		const panel = target.closest<HTMLElement>('.compact-sheet-panel')!;
		const tabs = target.closest<HTMLElement>('[data-sheet-tabs]');
		expect(getComputedStyle(tabs ?? target).touchAction).toBe(tabs ? 'pan-x' : 'none');
		vi.spyOn(panel, 'setPointerCapture').mockImplementation(() => {});
		const start = target.getBoundingClientRect().top + 8;
		for (const type of ['pointercancel', 'pointerup']) {
			const init = {
				bubbles: true,
				isPrimary: true,
				buttons: 1,
				pointerType: 'touch',
				clientY: start
			};
			target.dispatchEvent(new PointerEvent('pointerdown', init));
			target.dispatchEvent(new PointerEvent('pointermove', { ...init, clientY: start + 50 }));
			expect(panel.style.transform).toBe('translateY(50px)');
			target.dispatchEvent(new PointerEvent(type, { ...init, clientY: start + 50 }));
			expect(panel.style.transform).toBe('');
			expect(close).toHaveBeenCalledTimes(type === 'pointerup' ? 1 : 0);
		}
	}
);
