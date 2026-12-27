import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type Exportation from '$lib/classes/export/Exportation.svelte';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';

const mocks = vi.hoisted(() => ({
	createNote: vi.fn(),
	publishNote: vi.fn(),
	track: vi.fn(),
	diagnose: vi.fn()
}));

vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: { track: mocks.track, diagnose: mocks.diagnose }
}));
vi.mock('$lib/services/quran/QuranAuthService.svelte', () => ({
	quranAuthService: {
		status: 'connected',
		grantedScopes: ['note.create', 'note.publish'],
		getAccessToken: vi.fn().mockResolvedValue('token')
	}
}));
vi.mock('$lib/services/quran/QuranReflectionService', async (original) => ({
	...(await original<typeof import('$lib/services/quran/QuranReflectionService')>()),
	createPrivateReflectionNote: mocks.createNote,
	publishReflectionNote: mocks.publishNote,
	getCuratedReflections: vi.fn().mockResolvedValue([])
}));
vi.mock('$lib/classes/quran/Quran', async (original) => ({
	...(await original<typeof import('$lib/classes/quran/Quran')>()),
	Quran: { surahs: [{ id: 1, name: 'Al-Fatiha' }], getVerseCount: () => 7 }
}));
vi.mock('$lib/classes/settings/Settings.svelte', () => ({ default: { save: vi.fn() } }));
vi.mock('$lib/components/export/monitor', () => ({ labels: { subscribe: vi.fn() } }));
vi.mock('$lib/runes/globalState.svelte', () => ({
	globalState: { exportations: [], settings: { persistentUiState: {} }, uiState: {} }
}));

import QuranReflectionPrompt from '$lib/components/reflection/QuranReflectionPrompt.svelte';

beforeEach(() => {
	vi.clearAllMocks();
	localStorage.removeItem('v4/reflection/42');
	loadLocale('en');
	setLocale('en');
	mocks.createNote.mockResolvedValue({ data: { id: 'note-1' } });
	mocks.publishNote.mockResolvedValue({ data: { postId: 9 } });
});

afterEach(async () => {
	await cleanup();
	vi.restoreAllMocks();
	localStorage.removeItem('v4/reflection/42');
});

test.each(['private', 'public'] as const)(
	'stops automatic retries after a failed %s submission and preserves manual retry',
	async (mode) => {
		const failingRequest = mode === 'private' ? mocks.createNote : mocks.publishNote;
		failingRequest.mockRejectedValueOnce(new Error('HTTP 503'));
		const context = {
			surahs: [
				{ surah: 1, firstAyah: 1, lastAyah: 1, ranges: [{ from: 1, to: 1 }], wholeSurah: false }
			],
			multiSurah: false
		};
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
		const { container, getByText } = render(QuranReflectionPrompt, {
			job: { exportId: 42, reflectionContext: context } as Exportation,
			writing: true,
			write: vi.fn(),
			close: vi.fn(),
			seen: vi.fn()
		});
		await tick();
		const area = container.querySelector('textarea')!;
		area.value = 'Preserved reflection';
		area.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(mocks.createNote).not.toHaveBeenCalled();
		expect(mocks.publishNote).not.toHaveBeenCalled();
		const text =
			mode === 'private' ? get(LL).export.reflectionPrivate() : get(LL).export.reflectionPublic();
		const submit = Array.from(container.querySelectorAll('button')).find((button) =>
			button.textContent?.includes(text)
		)!;
		submit.click();
		await vi.waitFor(() => expect(container.querySelector('.text-red-400')).not.toBeNull());
		await tick();
		expect(failingRequest).toHaveBeenCalledTimes(1);
		expect(mocks.track).toHaveBeenCalledWith('reflection_finished', { outcome: 'failed' });
		expect(mocks.diagnose).toHaveBeenCalledWith('reflection', 'publish', expect.any(Error));
		expect(JSON.parse(localStorage.getItem('v4/reflection/42')!)).toMatchObject({
			draft: 'Preserved reflection',
			action: null,
			noteId: mode === 'public' ? 'note-1' : null
		});
		expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(
			'Preserved reflection'
		);

		if (mode === 'public') {
			confirm.mockReturnValueOnce(false);
			submit.click();
			await tick();
			expect(confirm).toHaveBeenCalledTimes(2);
			expect(mocks.createNote).toHaveBeenCalledTimes(1);
			expect(mocks.publishNote).toHaveBeenCalledTimes(1);
		}
		submit.click();
		const success =
			mode === 'private'
				? get(LL).export.reflectionPrivateSuccess()
				: get(LL).export.reflectionPublicSuccess();
		await expect.element(getByText(success)).toBeVisible();
		expect(failingRequest).toHaveBeenCalledTimes(2);
		expect(mocks.createNote).toHaveBeenCalledTimes(mode === 'private' ? 2 : 1);
		expect(mocks.publishNote).toHaveBeenCalledTimes(mode === 'private' ? 0 : 2);
		expect(localStorage.getItem('v4/reflection/42')).toBeNull();
	}
);
