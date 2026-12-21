import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { get } from 'svelte/store';

import ExportSettings from '$lib/components/projectEditor/tabs/export/ExportSettings.svelte';
import { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { openUrl } from '@tauri-apps/plugin-opener';
import { invoke } from '@tauri-apps/api/core';
import '../../../../../../../src/app.css';

vi.mock('@tauri-apps/api/core', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/api/core')>('@tauri-apps/api/core')),
	invoke: vi.fn()
}));

vi.mock('@tauri-apps/plugin-opener', async () => ({
	...(await vi.importActual<typeof import('@tauri-apps/plugin-opener')>(
		'@tauri-apps/plugin-opener'
	)),
	openUrl: vi.fn().mockResolvedValue(undefined)
}));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
	globalState.currentProject = null;
});

test('opens the external thumbnail editor with the selected template and project details', async () => {
	loadLocale('en');
	setLocale('en');
	const preview =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
	const blank =
		'data:image/svg+xml,' +
		encodeURIComponent(
			'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="72"><rect width="128" height="72" fill="green"/></svg>'
		);
	vi.mocked(invoke).mockResolvedValue([
		{ hash: '#quran-caption', name: 'Quran Caption style', preview: blank },
		{ hash: '#haramain', name: 'Haramain style', preview },
		{ hash: '#future-template', name: 'New style', preview }
	]);
	globalState.currentProject = {
		projectEditorState: new ProjectEditorState(),
		detail: { reciter: 'Yasser Al Dosari', getProminentSurah: () => 18 },
		content: { projectTranslation: { addedTranslationEditions: [{ language: 'French' }] } }
	} as never;
	const component = render(ExportSettings);
	await expect.element(component.getByText('Yasser Al Dosari')).toBeVisible();
	await expect.element(component.getByText('French')).toBeVisible();
	const copy = get(LL).export as unknown as { thumbnailOpen: () => string };
	await expect.element(component.getByRole('button', { name: copy.thumbnailOpen() })).toBeEnabled();
	await expect.element(component.getByRole('button', { name: 'New style' })).toBeVisible();
	const haramainPreview = component
		.getByRole('button', { name: 'Haramain style' })
		.element()
		.querySelector('img');
	expect(haramainPreview?.getAttribute('src')).toBe(preview);
	await vi.waitFor(() => expect(haramainPreview?.naturalWidth).toBeGreaterThan(0));
	const haramainChoice = component.getByRole('button', { name: 'Haramain style' });
	const futureChoice = component.getByRole('button', { name: 'New style' });
	await haramainChoice.click();
	await expect.element(haramainChoice).toHaveAttribute('aria-pressed', 'true');
	expect(haramainChoice.element().querySelector('.selected')).toBeTruthy();
	await component.getByRole('button', { name: copy.thumbnailOpen() }).click();
	expect(openUrl).toHaveBeenCalledOnce();
	const url = new URL(vi.mocked(openUrl).mock.calls[0][0]);
	expect(url.origin + url.pathname).toBe('https://quranthumbnails.com/editor');
	expect(url.searchParams.get('surah')).toBe('18');
	expect(url.searchParams.get('reciter')).toBe('Yasser Al Dosari');
	expect(url.searchParams.get('translationLanguage')).toBe('French');
	expect(url.hash).toBe('#haramain');
	await futureChoice.click();
	await expect.element(futureChoice).toHaveAttribute('aria-pressed', 'true');
	expect(futureChoice.element().querySelector('.selected')).toBeTruthy();
	await expect.element(haramainChoice).toHaveAttribute('aria-pressed', 'false');
	expect(haramainChoice.element().querySelector('.selected')).toBeNull();
	await component.getByRole('button', { name: copy.thumbnailOpen() }).click();
	expect(new URL(vi.mocked(openUrl).mock.calls[1][0]).hash).toBe('#future-template');
	expect(component.container.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
	expect(invoke).toHaveBeenCalledWith('get_thumbnail_templates');
});

test.each([null, []])(
	'lets the user retry when the template gallery cannot be loaded (%s)',
	async (templates) => {
		loadLocale('en');
		setLocale('en');
		if (templates === null) vi.mocked(invoke).mockRejectedValueOnce(new Error('Offline'));
		else vi.mocked(invoke).mockResolvedValueOnce(templates);
		vi.mocked(invoke).mockResolvedValueOnce([
			{ hash: '#haramain', name: 'Haramain style', preview: '' }
		]);
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			detail: { reciter: '', getProminentSurah: () => null },
			content: { projectTranslation: { addedTranslationEditions: [] } }
		} as never;
		const component = render(ExportSettings);

		const copy = get(LL).export as unknown as {
			thumbnailOpen: () => string;
			thumbnailTemplatesError: () => string;
		};
		await expect.element(component.getByText(copy.thumbnailTemplatesError())).toBeVisible();
		await expect
			.element(component.getByRole('button', { name: copy.thumbnailOpen() }))
			.toBeEnabled();
		await component.getByRole('button', { name: get(LL).common.retry() }).click();
		await component.getByRole('button', { name: 'Haramain style' }).click();
		await component.getByRole('button', { name: copy.thumbnailOpen() }).click();
		expect(new URL(vi.mocked(openUrl).mock.calls[0][0]).hash).toBe('#haramain');
	}
);
