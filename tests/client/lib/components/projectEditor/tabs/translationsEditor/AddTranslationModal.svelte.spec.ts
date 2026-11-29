import { page } from '@vitest/browser/context';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import '../../../../../../../src/app.css';
import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import {
	Edition,
	Project,
	ProjectContent,
	ProjectDetail,
	SubtitleClip,
	Timeline
} from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { SubtitleTrack } from '$lib/classes/Track.svelte';
import AddTranslationModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AddTranslationModal.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/main.svelte';
import { QdcTranslationService } from '$lib/services/QdcTranslationService';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

vi.mock('@tauri-apps/plugin-dialog', { spy: true });
vi.mock('@tauri-apps/plugin-fs', { spy: true });
vi.mock('$lib/services/QdcTranslationService', { spy: true });

const originalTranslations = globalState.availableTranslations;
const fileUri = 'content://downloads/translation.txt';

/**
 * Opens a project with the specified subtitle verses.
 * @param {[number, number][]} verses Surah and verse pairs in timeline order.
 * @returns {Project} Project opened in the editor.
 */
function openProject(verses: [number, number][]): Project {
	const track = new SubtitleTrack();
	track.clips = verses.map(
		([surah, verse], index) =>
			new SubtitleClip(index * 1000, (index + 1) * 1000, surah, verse, 0, 0, 'آية', [], true, true)
	);
	const project = new Project(
		new ProjectDetail('TXT import', 'Speaker'),
		new ProjectContent(new Timeline([track]))
	);
	globalState.currentProject = project;
	vi.spyOn(project.content.videoStyle, 'addStylesForEdition').mockResolvedValue(undefined);
	ProjectHistoryManager.resetForCurrentProject();
	return project;
}

beforeEach(async () => {
	vi.resetAllMocks();
	await page.viewport(390, 844);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	globalState.availableTranslations = {
		English: {
			flag: '',
			basmala: '',
			istiadhah: '',
			amin: '',
			takbir: '',
			tahmeed: '',
			tasleem: '',
			sadaqa: '',
			translations: [new Edition('en', 'en', 'Author', 'English', 'ltr', '', '', '', '')]
		}
	};
	vi.mocked(QdcTranslationService.getAvailableTranslations).mockResolvedValue({});
	vi.mocked(open).mockResolvedValue(fileUri);
});

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.availableTranslations = originalTranslations;
	ProjectHistoryManager.resetForCurrentProject();
});

test('uses the catalogue RTL direction when adding a translation and restores it on redo', async () => {
	const project = openProject([[20, 3]]);
	vi.mocked(project.content.videoStyle.addStylesForEdition).mockRestore();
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

test('imports by line number, keeps verse prefixes, and tracks the new edition for undo', async () => {
	const project = openProject([
		[2, 3],
		[2, 1],
		[2, 3]
	]);
	vi.mocked(readTextFile).mockResolvedValue('\uFEFF  2|1|First verse  \r\n\r\n Third verse \r\n');
	const close = vi.fn();
	const modal = render(AddTranslationModal, { close });

	await modal.getByRole('button', { name: /Browse and import TXT/ }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(readTextFile).toHaveBeenCalledWith(fileUri);
	const translation = project.content.projectTranslation;
	const [edition] = translation.addedTranslationEditions;
	expect(edition.name).toMatch(/^txt-manual-/);
	expect(translation.versesTranslations[edition.name]).toEqual({
		'2:1': '2|1|First verse',
		'2:3': 'Third verse'
	});
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getProjectTranslation.addedTranslationEditions).toHaveLength(0);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(globalState.getProjectTranslation.versesTranslations[edition.name]).toEqual({
		'2:1': '2|1|First verse',
		'2:3': 'Third verse'
	});
});

test('shows the missing verse numbers and leaves the project unchanged', async () => {
	const project = openProject([
		[2, 1],
		[2, 3]
	]);
	vi.mocked(readTextFile).mockResolvedValue('First verse\n');
	const close = vi.fn();
	const modal = render(AddTranslationModal, { close });

	await modal.getByRole('button', { name: /Browse and import TXT/ }).click();
	await expect.element(modal.getByText('Missing lines for verses: 3')).toBeVisible();
	expect(project.content.projectTranslation.addedTranslationEditions).toHaveLength(0);
	expect(close).not.toHaveBeenCalled();
});

test('rejects a project with subtitles from multiple surahs before reading the file', async () => {
	const project = openProject([
		[1, 1],
		[2, 1]
	]);
	const modal = render(AddTranslationModal, { close: vi.fn() });

	await modal.getByRole('button', { name: /Browse and import TXT/ }).click();
	await expect.element(modal.getByText(/TXT import supports only one surah/)).toBeVisible();
	expect(readTextFile).not.toHaveBeenCalled();
	expect(project.content.projectTranslation.addedTranslationEditions).toHaveLength(0);
});
