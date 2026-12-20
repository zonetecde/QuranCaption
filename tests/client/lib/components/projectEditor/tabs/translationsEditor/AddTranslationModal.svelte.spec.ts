import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
import { page } from '@vitest/browser/context';
import TranslationsEditor from '$lib/components/projectEditor/tabs/translationsEditor/TranslationsEditor.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../../../../../../../src/app.css';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import AddTranslationModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AddTranslationModal.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(async (command: string) => {
		if (command === 'resource_verses')
			return {
				version: '1',
				verses: [{ sura: 20, aya: 3, translation: 'ولهذا قال', footnotes: '' }]
			};
		if (command === 'resource_list') return { 'qc-arabic': { item: { version: '1' } } };
		if (command === 'resource_catalog') return { items: [], synced: 1 };
	})
}));

const originalTranslations = translationCatalog.availableTranslations;

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	translationCatalog.availableTranslations = originalTranslations;
	ProjectHistoryManager.resetForCurrentProject();
});

test('uses the catalogue RTL direction when adding a translation and restores it on redo', async () => {
	const track = new SubtitleTrack();
	track.clips = [new SubtitleClip(0, 1000, 20, 3, 0, 0, 'آية', [], true, true)];
	const project = new Project(
		new ProjectDetail('Catalogue translation', ''),
		new ProjectContent(new Timeline([track]))
	);
	globalState.currentProject = project;
	ProjectHistoryManager.resetForCurrentProject();
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	const edition = new Edition(
		'qc-arabic',
		'qc-arabic',
		'Tafsir Al-Saadi',
		'Arabic',
		'rtl',
		'https://quranenc.com/en/browse/arabic_saadi',
		'',
		'Arabic Tafsir - Al-Saadi',
		'1'
	);
	edition.provider = 'Quran Caption';
	edition.version = '1';
	const { localLibrary } = await import('$lib/services/translations/translationCatalog.svelte');
	await localLibrary();
	translationCatalog.availableTranslations = {
		Arabic: { ...translationCatalog.getTranslationMetadata('Arabic'), translations: [edition] }
	};
	const close = vi.fn();
	const modal = render(AddTranslationModal, { close });

	const card = modal.getByRole('button', { name: /^Tafsir Al-Saadi/ });
	const details = modal.getByRole('button', { name: /^Details · Tafsir Al-Saadi/ });
	expect(modal.container.textContent).not.toContain(edition.title);
	await expect.element(modal.getByText('Installed', { exact: true })).toBeVisible();
	const authorBounds = modal
		.getByText(edition.author, { exact: true })
		.element()
		.getBoundingClientRect();
	const detailsBounds = details.element().getBoundingClientRect();
	expect(detailsBounds.left).toBeGreaterThanOrEqual(authorBounds.right);
	expect(detailsBounds.top).toBeLessThan(authorBounds.bottom);
	await expect.element(details).toHaveAttribute('title', 'Quran Caption · Version 1');
	await details.click();
	await expect.element(modal.getByText(edition.source, { exact: true })).toBeVisible();
	await expect.element(card).toHaveAttribute('aria-pressed', 'false');
	await details.click();
	await card.click();
	await expect.element(modal.getByText(/ولهذا قال/)).toBeVisible();
	await modal.getByRole('button', { name: /Add Translation/i }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);

	expect(
		project.content.videoStyle.getStylesOfTarget(edition.name).findStyle('text-direction')?.value
	).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getVideoStyle.doesTargetStyleExist(edition.name)).toBe(false);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(
		globalState.getVideoStyle.getStylesOfTarget(edition.name).findStyle('text-direction')?.value
	).toBe(true);
});

test('keeps the translation workspace and zoom while switching panels and rotating', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	const settings = globalState.settings;
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.currentProject = new Project(
		new ProjectDetail('Mobile', ''),
		new ProjectContent(new Timeline([new SubtitleTrack()]))
	);
	try {
		await page.viewport(390, 844);
		const editor = render(TranslationsEditor);
		const workspace = editor.container.querySelector<HTMLElement>('#translations-workspace')!;
		await editor.getByRole('button', { name: 'Translations', exact: true }).click();
		await editor
			.getByRole('group', { name: 'Arabic' })
			.getByRole('button', { name: 'Zoom in' })
			.click();
		expect(getComputedStyle(workspace).getPropertyValue('--translation-scale').trim()).toBe('1');
		await editor
			.getByRole('group', { name: 'Translation', exact: true })
			.getByRole('button', { name: 'Zoom out' })
			.click();
		expect(getComputedStyle(workspace).getPropertyValue('--reading-scale').trim()).toBe('1.125');
		expect(editor.container.querySelector('[aria-label="Word Styles"]')).toBeNull();
		expect(editor.container.querySelectorAll('.drawer')).toHaveLength(1);
		await page.viewport(844, 390);
		await expect
			.poll(() => editor.container.querySelector('.drawer')?.clientWidth)
			.toBeGreaterThan(0);
		await page.viewport(1600, 900);
		await expect.poll(() => editor.container.querySelector('.drawer')).toBeNull();
		expect(editor.container.querySelector('#translations-workspace')).toBe(workspace);
		await page.viewport(390, 844);
		await expect
			.poll(() => getComputedStyle(workspace).getPropertyValue('--reading-scale').trim())
			.toBe('1.125');
		expect(getComputedStyle(workspace).getPropertyValue('--translation-scale').trim()).toBe(
			'0.875'
		);
		expect(editor.container.scrollWidth).toBeLessThanOrEqual(390);
	} finally {
		cleanup();
		globalState.settings = settings;
		await page.viewport(...initial);
	}
});
