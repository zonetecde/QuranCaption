import { translationCatalog } from '$lib/services/translationCatalog.svelte';
import { page } from '@vitest/browser/context';
import TranslationsEditor from '$lib/components/projectEditor/tabs/translationsEditor/TranslationsEditor.svelte';
import Settings from '$lib/classes/Settings.svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../../../../../../../src/app.css';
import { Project, ProjectContent, ProjectDetail, SubtitleClip, Timeline } from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { SubtitleTrack } from '$lib/classes/Track.svelte';
import AddTranslationModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AddTranslationModal.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/main.svelte';
import { QdcTranslationService } from '$lib/services/QdcTranslationService';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

vi.mock('$lib/services/QdcTranslationService', { spy: true });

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
	vi.mocked(QdcTranslationService.getAvailableTranslations).mockResolvedValue({});
	const { Arabic } = (await (
		await fetch('/translations/editions.json')
	).json()) as typeof originalTranslations;
	const edition = Arabic.translations.find((item) => item.name === 'ara-tafsir-al-saadi')!;
	translationCatalog.availableTranslations = {
		Arabic: { ...Arabic, flag: '', translations: [edition] }
	};
	const close = vi.fn();
	const modal = render(AddTranslationModal, { close });

	await modal.getByRole('button', { name: /Tafsir Al-Saadi/ }).click();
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
		await editor.getByRole('button', { name: 'Zoom in' }).click();
		expect(getComputedStyle(workspace).getPropertyValue('--reading-scale').trim()).toBe('1.125');
		await editor.getByRole('button', { name: 'Word Styles', exact: true }).click();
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
		expect(editor.container.scrollWidth).toBeLessThanOrEqual(390);
	} finally {
		cleanup();
		globalState.settings = settings;
		await page.viewport(...initial);
	}
});
