import { expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { Quran } from '$lib/classes/quran/Quran';
import QPCFontProvider from '$lib/services/styles/FontProvider';

test('resize notifications stay non-blocking and a burst of exceptions needs only one click', async () => {
	vi.spyOn(Quran, 'load').mockResolvedValue();
	vi.spyOn(QPCFontProvider, 'loadImportedFonts').mockResolvedValue([]);
	const listen = vi.spyOn(window, 'addEventListener');
	await import('../../src/routes/+layout');
	setLocale('en');
	const handler = listen.mock.calls.findLast(([type]) => type === 'error')![1] as EventListener;
	listen.mockRestore();
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const dialogs = '.modal-wrapper [role=dialog]';
	try {
		for (const message of [
			'ResizeObserver loop completed with undelivered notifications.',
			'ResizeObserver loop limit exceeded'
		])
			handler(new ErrorEvent('error', { message }));
		expect(document.querySelector(dialogs)).toBeNull();
		for (let i = 0; i < 10; i++)
			handler(new ErrorEvent('error', { error: new Error('test ' + i) }));
		await tick();
		expect(log).toHaveBeenCalledTimes(10);
		expect(document.querySelectorAll(dialogs)).toHaveLength(1);
		document.querySelector<HTMLButtonElement>(dialogs + ' .btn-accent')!.click();
		await tick();
		expect(document.querySelector(dialogs)).toBeNull();
		handler(new ErrorEvent('error', { message: 'Another exception' }));
		await tick();
		expect(document.querySelector(dialogs)?.textContent).toContain('Another exception');
		document.querySelector<HTMLButtonElement>(dialogs + ' .btn-accent')!.click();
	} finally {
		window.removeEventListener('error', handler);
		vi.restoreAllMocks();
	}
});
