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

vi.mock('$lib/services/QdcTranslationService', { spy: true });

const originalTranslations = globalState.availableTranslations;

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.availableTranslations = originalTranslations;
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
	globalState.availableTranslations = { Arabic: { ...Arabic, flag: '', translations: [edition] } };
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
