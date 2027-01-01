import { chooseOption, openOptions } from '../../../select';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { quranPart } from '$lib/core/speechParts';
import {
	translationCatalog,
	type Resource
} from '$lib/services/translations/translationCatalog.svelte';
import { page } from 'vitest/browser';
import { cache } from '$lib/services/ai/trimCache';
import TranslationsEditor from '$lib/components/projectEditor/tabs/translationsEditor/TranslationsEditor.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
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
		if (command === 'resource_verses' || command === 'resource_preview')
			return {
				version: '1',
				verses: [
					{
						sura: 1,
						aya: 4,
						translation: 'Maître[12] du Jour de la rétribution.',
						footnotes: '[12] Explication.'
					},
					{
						sura: 1,
						aya: 5,
						translation:
							'C’est Toi seul que nous adorons, et c’est Toi seul dont nous implorons secours.',
						footnotes: ''
					},
					{ sura: 20, aya: 3, translation: 'ولهذا قال', footnotes: '' }
				]
			};
		if (command === 'resource_list') {
			const item: Resource = {
				id: 'qc-arabic',
				version: '1',
				language: 'ar',
				direction: 'rtl',
				title: 'Arabic Tafsir - Al-Saadi',
				author: 'Tafsir Al-Saadi',
				source: 'https://quranenc.com/en/browse/arabic_saadi',
				description: '',
				size: 1,
				fonts: 0,
				sha256: '',
				file: ''
			};
			return { [item.id]: { bytes: item.size, item } };
		}
		if (command === 'resource_catalog') return { items: [], synced: 1 };
	})
}));

vi.mock('$lib/services/ai/trimCache', async (original) => ({
	...(await original<typeof import('$lib/services/ai/trimCache')>()),
	cache: vi.fn()
}));

const originalSettings = globalState.settings;
beforeEach(() => {
	globalState.settings = new Settings();
});
const originalTranslations = translationCatalog.availableTranslations;

afterEach(() => {
	cleanup();
	globalState.settings = originalSettings;
	globalState.currentProject = null;
	translationCatalog.availableTranslations = originalTranslations;
	ProjectHistoryManager.resetForCurrentProject();
});

test('uses the catalogue RTL direction when adding a translation and restores it on redo', async () => {
	await page.viewport(1350, 840);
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
	await modal.getByRole('button', { name: /Project preview · Tafsir/ }).click();
	await modal.getByRole('button', { name: 'Edition details' }).first().hover();
	await expect.element(modal.getByText(edition.source, { exact: true })).toBeVisible();
	await expect.element(card).toHaveAttribute('aria-pressed', 'false');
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

test.each([390, 1440])(
	'opens the remaining translation after community splits at %i px',
	async (width) => {
		await page.viewport(width, 850);
		loadLocale('en');
		setLocale('en');
		initializeClassRegistry();
		const { Quran } = await import('$lib/classes/quran/Quran');
		await Quran.load();
		const track = new SubtitleTrack();
		const clips = [
			new SubtitleClip(0, 1000, 1, 4, 0, 2, 'آية', [], true, true),
			new SubtitleClip(1000, 2000, 1, 5, 0, 1, 'إِيَّاكَ نَعْبُدُ', [], false, false),
			new SubtitleClip(2000, 3000, 1, 5, 2, 3, 'وَإِيَّاكَ نَسْتَعِينُ', [], false, true)
		];
		track.clips = clips;
		const project = new Project(
			new ProjectDetail('Community', ''),
			new ProjectContent(new Timeline([track]))
		);
		globalState.currentProject = project;
		const { localLibrary } = await import('$lib/services/translations/translationCatalog.svelte');
		await localLibrary();
		const edition = translationCatalog.getEdition('qc-arabic')!;
		translationCatalog.availableTranslations = {
			Arabic: { ...translationCatalog.getTranslationMetadata('Arabic'), translations: [edition] }
		};
		vi.mocked(cache).mockResolvedValueOnce([[{ range: [0, 1] }, null]]);
		const { container } = render(TranslationsEditor);
		container.style.height = '100dvh';
		container
			.querySelector<HTMLButtonElement>('#translations-workspace button.btn-accent')!
			.click();
		await expect.poll(() => container.querySelector('.pick')).toBeTruthy();
		container.querySelector<HTMLButtonElement>('.pick')!.click();
		await expect
			.poll(() => container.querySelector<HTMLButtonElement>('footer .primary')?.disabled)
			.toBe(false);
		container.querySelector<HTMLButtonElement>('footer .primary')!.click();

		const cards = '[data-translation-clip-id]';
		await expect.poll(() => clips[1].translations[edition.name]?.status).toBe('community');
		await expect.poll(() => container.querySelectorAll(cards).length).toBe(1);
		expect(container.querySelector<HTMLElement>(cards)?.dataset.translationClipId).toBe(
			String(clips[2].id)
		);
		expect(project.projectEditorState.translationsEditor.lastReadClipId).toBe(clips[2].id);
		await page.getByRole('button', { name: 'Show all subtitles' }).click();
		await expect.poll(() => container.querySelectorAll(cards).length).toBe(3);
	}
);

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
		await editor.getByRole('button', { name: 'Tools', exact: true }).click();
		await editor
			.getByRole('group', { name: 'Arabic' })
			.getByRole('button', { name: 'Zoom in' })
			.click();
		expect(getComputedStyle(workspace).getPropertyValue('--translation-scale').trim()).toBe(
			'0.875'
		);
		await editor
			.getByRole('group', { name: 'Translation', exact: true })
			.getByRole('button', { name: 'Zoom in' })
			.click();
		expect(getComputedStyle(workspace).getPropertyValue('--translation-scale').trim()).toBe('1');
		await editor
			.getByRole('group', { name: 'Translation', exact: true })
			.getByRole('button', { name: 'Zoom out' })
			.click();
		expect(getComputedStyle(workspace).getPropertyValue('--reading-scale').trim()).toBe('1');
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
			.toBe('1');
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

test('lists the three latest available editions above the device language only in All', async () => {
	await page.viewport(1350, 840);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	globalState.currentProject = new Project(
		new ProjectDetail('Recent', ''),
		new ProjectContent(new Timeline([new SubtitleTrack()]))
	);
	const translations = ['A', 'B', 'C', 'D'].map(
		(key) => new Edition(key, key, key, 'English', 'ltr', '', '', '', '')
	);
	translationCatalog.availableTranslations = {
		English: { ...translationCatalog.getTranslationMetadata('English'), translations }
	};
	const key = 'qc-v4-recent-editions';
	const previous = localStorage.getItem(key);
	try {
		localStorage.setItem(key, JSON.stringify(['D', 'missing', 'B', 'D', 'A', 'C']));
		const { container } = render(AddTranslationModal, { close: vi.fn() });
		const groups = container.querySelectorAll('.rows .group');
		expect(groups).toHaveLength(2);
		expect(groups[0].querySelector('.lang')?.textContent).toContain('Recent');
		expect([...groups[0].querySelectorAll('strong')].map((e) => e.textContent)).toEqual([
			'D',
			'B',
			'A'
		]);
		expect(groups[1].querySelector('.lang')?.textContent).toContain('English');
		expect(container.textContent).not.toContain('Device language');
		container.querySelectorAll<HTMLButtonElement>('.rail button')[1].click();
		await expect.poll(() => container.querySelectorAll('.rows .group').length).toBe(1);
		expect(container.querySelectorAll('.pick')).toHaveLength(4);
	} finally {
		if (previous === null) localStorage.removeItem(key);
		else localStorage.setItem(key, previous);
	}
});

test('keeps selection and restores the list on mobile', async () => {
	await page.viewport(1870, 900);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	const { Quran } = await import('$lib/classes/quran/Quran');
	await Quran.load();
	const track = new SubtitleTrack();
	track.clips = [4, 5].map(
		(v, i) => new SubtitleClip(i * 1200, (i + 1) * 1200, 1, v, 0, 2, 'آية', [], true, true)
	);
	const project = new Project(
		new ProjectDetail('Al-Fatihah', ''),
		new ProjectContent(new Timeline([track]))
	);
	globalState.currentProject = project;
	const { library } = await import('$lib/services/translations/translationCatalog.svelte');
	const catalog: typeof translationCatalog.availableTranslations = {};
	for (const [name, code, ...authors] of [
		['French', 'fr', 'Muhammad Hamidullah', 'Rachid Maach', 'Noor International Center'],
		[
			'English',
			'en',
			'Mustafa Khattab',
			'Saheeh International',
			'Marmaduke Pickthall',
			'Abdullah Yusuf Ali'
		],
		['Albanian', 'sq', 'Hasan Nahi'],
		['Azerbaijani', 'az', 'Alikhan Musayev'],
		['Bengali', 'bn', 'Bengali'],
		['Bosnian', 'bs', 'Bosnian'],
		['Chinese', 'zh', 'Chinese'],
		['Dutch', 'nl', 'Dutch'],
		['German', 'de', 'German'],
		['Indonesian', 'id', 'Indonesian'],
		['Italian', 'it', 'Italian']
	]) {
		const translations = authors.map((a, i) => {
			const key = code + '-' + i;
			const e = new Edition(key, key, a, name, 'ltr', '', '', '', '');
			e.provider = i === 0 ? 'Quran Caption' : 'QuranEnc.com';
			e.languageCode = code;
			if (i < 2) library.installed[key] = { bytes: 1, item: { version: '1' } as never };
			return e;
		});
		catalog[name] = { ...translationCatalog.getTranslationMetadata(name), translations };
	}
	translationCatalog.availableTranslations = catalog;
	const lang = vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CA');
	const { container } = render(AddTranslationModal, { close: vi.fn() });
	const root = container.querySelector<HTMLElement>('.edition-page')!;
	await expect.poll(() => root.querySelector('.verse p')?.textContent).toContain('Maître');
	container.style.height = '100dvh';
	const { invoke } = await import('@tauri-apps/api/core');
	const rail = root.querySelectorAll<HTMLButtonElement>('.rail button');
	for (const i of [1, 3]) {
		rail[i].click();
		await expect
			.poll(() => root.querySelector('.nothing')?.textContent)
			.toContain(i === 1 ? 'No recent' : 'No personal');
		expect(root.querySelectorAll('.nothing button')).toHaveLength(i === 1 ? 0 : 1);
	}
	rail[0].click();
	await expect.poll(() => root.querySelectorAll('.pick').length).toBeGreaterThan(2);
	const choices = root.querySelectorAll<HTMLButtonElement>('.pick');
	const rows = root.querySelector<HTMLElement>('.rows')!;
	const before = rows.getBoundingClientRect();
	choices[0].click();
	choices[2].click();
	await expect.poll(() => root.querySelector('.verse')?.querySelectorAll('p').length).toBe(2);
	expect(invoke).toHaveBeenCalledWith('resource_preview', { id: 'fr-2' });
	expect(rows.getBoundingClientRect().width).toBe(before.width);
	expect(rows.getBoundingClientRect().x).toBe(before.x);
	expect(invoke).not.toHaveBeenCalledWith('resource_install', expect.anything());
	const checkbox = root.querySelector<HTMLInputElement>('.note-option input')!;
	expect(checkbox.checked).toBe(false);
	expect(checkbox.parentElement?.textContent).toContain(
		'Include translation footnotes in the video'
	);
	const summaries = root.querySelectorAll<HTMLElement>('.edition-options > section');
	expect(summaries[1].offsetLeft).toBeGreaterThan(summaries[0].offsetLeft);
	expect(summaries[1].offsetTop).toBe(summaries[0].offsetTop);
	expect(root.querySelector('.verse')?.textContent).not.toContain('[12]');
	checkbox.click();
	await expect.poll(() => root.querySelector('.verse p')?.textContent).toContain('¹²');
	await document.fonts.ready;
	choices[2].click();
	choices[0].click();
	await document.fonts.ready;
	await page.viewport(390, 844);
	await expect.poll(() => root.classList.contains('mobile')).toBe(true);
	root.querySelector<HTMLButtonElement>('.pick')!.click();
	root.querySelector<HTMLButtonElement>('.eye')!.click();
	await expect.poll(() => root.querySelector('.catalog')?.hasAttribute('hidden')).toBe(true);
	root.querySelector<HTMLButtonElement>('header button')!.click();
	await expect.poll(() => root.querySelector('.pick')?.getAttribute('aria-pressed')).toBe('true');
	await expect.poll(() => document.activeElement).toBe(root.querySelector('.eye'));
	lang.mockRestore();
	const picks = root.querySelectorAll<HTMLButtonElement>('.pick');
	picks[1].click();
	await expect.poll(() => root.querySelectorAll('.pick[aria-pressed=true]').length).toBe(2);
	root.querySelectorAll<HTMLButtonElement>('.tools button')[1].click();
	await expect.poll(() => root.querySelector('.drop')).toBeTruthy();
	const transfer = new DataTransfer();
	transfer.items.add(
		new File([JSON.stringify([{ surah: 1, verse: 4, text: 'Only four' }])], 'partial.json')
	);
	root.querySelector('.drop')!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }));
	await expect.poll(() => root.querySelector('.accept')).toBeTruthy();
	const submit = root.querySelector<HTMLButtonElement>('footer .primary')!;
	expect(submit.disabled).toBe(true);
	root.querySelector<HTMLInputElement>('.accept input')!.click();
	await expect.poll(() => submit.disabled).toBe(false);
	submit.click();
	await expect
		.poll(() => project.content.projectTranslation.addedTranslationEditions.length)
		.toBe(1);
	const [entry] = project.content.projectTranslation.addedTranslationEditions;
	expect(entry.personal).toBe('project');
	expect((track.clips[1] as SubtitleClip).translations[entry.name]).toMatchObject({
		text: '',
		isBruteForce: true
	});
});

test('keeps form data after failure and omits the hidden link on retry', async () => {
	loadLocale('en');
	setLocale('en');
	const { default: Request } = await import(
		'$lib/components/projectEditor/tabs/translationsEditor/modal/Request.svelte'
	);
	const post = vi
		.spyOn(window, 'fetch')
		.mockRejectedValueOnce(Error('offline'))
		.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
	try {
		const { container } = render(Request, {
			initial: 'Author',
			language: 'French',
			close: vi.fn()
		});
		const link = container.querySelector<HTMLInputElement>('input[type=url]')!;
		link.value = 'https://example.com/hidden';
		link.dispatchEvent(new Event('input', { bubbles: true }));
		const send = container.querySelector<HTMLButtonElement>('footer .primary')!;
		send.click();
		await expect.poll(() => container.querySelector('[role=alert]')).toBeTruthy();
		expect(link.value).toBe('https://example.com/hidden');
		container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
		await expect.poll(() => container.querySelector('input[type=url]')).toBeNull();
		send.click();
		send.click();
		await expect.poll(() => container.querySelector('form')).toBeNull();
		expect(post).toHaveBeenCalledTimes(2);
		expect(JSON.parse(String(post.mock.calls[1][1]?.body))).toEqual({
			title: 'Author',
			language: 'French',
			source: { type: 'none', acknowledged: true }
		});
	} finally {
		post.mockRestore();
	}
});

test('keeps provider notes out of Speech and explains unavailable languages on mobile', async () => {
	await page.viewport(390, 844);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	const project = new Project(
		new ProjectDetail('Speech', '', undefined, undefined, null, null, 'speech'),
		await ProjectContent.getDefaultProjectContent('speech')
	);
	globalState.currentProject = project;
	const q = quranPart({ surah: 1, verse: 4, startWord: null, endWord: null });
	project.content.timeline.getSubtitleTrack().clips.push(new SpeechClip(0, 2000, [q]));
	const edition = new Edition('qc-arabic', 'qc-arabic', 'Author', 'Arabic', 'rtl', '', '', '', '1');
	edition.provider = 'Quran Caption';
	edition.includeNotes = true;
	const { localLibrary } = await import('$lib/services/translations/translationCatalog.svelte');
	await localLibrary();
	translationCatalog.availableTranslations = {
		Arabic: {
			...translationCatalog.getTranslationMetadata('Arabic'),
			translations: [edition, { ...edition, key: 'qc-other', name: 'qc-other', author: 'Other' }]
		}
	};
	const lang = vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US@posix');
	try {
		const close = vi.fn();
		const { container } = render(AddTranslationModal, { close });
		container.style.height = '100dvh';
		const root = container.querySelector<HTMLElement>('.edition-page')!;
		await expect.poll(() => root.classList.contains('mobile')).toBe(true);
		const picks = root.querySelectorAll<HTMLButtonElement>('.pick');
		picks[0].click();
		const other = Array.from(picks).find((p) => p.textContent?.includes('Other'))!;
		await expect.poll(() => other.disabled).toBe(true);
		expect(other.textContent).toContain('Only one track');
		expect(root.querySelector<HTMLButtonElement>('.install')?.disabled).toBe(false);
		root.querySelector<HTMLButtonElement>('.eye')!.click();
		await expect
			.poll(() => root.querySelector('.verse p')?.textContent)
			.toContain('Maître du Jour');
		expect(root.querySelector('.note-option')).toBeNull();
		root.querySelector<HTMLButtonElement>('header button')!.click();
		await expect.poll(() => root.querySelector('.catalog')?.hasAttribute('hidden')).toBe(false);
		root.querySelector<HTMLButtonElement>('footer .primary')!.click();
		await expect.poll(() => close.mock.calls.length).toBe(1);
		expect(
			project.content.projectTranslation.versesTranslations['language-arabic']['1:4']
		).toContain('Maître du Jour');
		expect(project.content.timeline.tracks.some((t) => t.footnoteEdition)).toBe(false);
		root.querySelector<HTMLButtonElement>('.tools button')!.click();
		await expect.poll(() => root.querySelector('.personal .panel-select')).toBeTruthy();
		const select = root.querySelector('.personal .panel-select')!;
		const options = await openOptions(select);
		expect(options.find((option) => option.querySelector('[data-value="Arabic"]'))?.disabled).toBe(
			true
		);
		await chooseOption(select, '');
		await expect.poll(() => root.querySelector('input[maxlength="80"]')).toBeTruthy();
		const field = root.querySelector<HTMLInputElement>('input[maxlength="80"]')!;
		field.value = 'ARABIC';
		field.dispatchEvent(new Event('input'));
		await expect.poll(() => root.querySelector('.notice')?.textContent).toContain('Only one track');
		field.value = 'New language';
		field.dispatchEvent(new Event('input'));
		await expect.poll(() => root.querySelectorAll('.personal .panel-select')).toHaveLength(2);
		await chooseOption(root.querySelectorAll('.personal .panel-select')[1], 'rtl');
		await expect
			.poll(() => root.querySelector<HTMLButtonElement>('footer .primary')?.disabled)
			.toBe(false);
		root.querySelector<HTMLButtonElement>('footer .primary')!.click();
		await expect
			.poll(() => project.content.projectTranslation.addedTranslationEditions.at(-1)?.language)
			.toBe('New language');
		expect(project.content.projectTranslation.addedTranslationEditions.at(-1)?.direction).toBe(
			'rtl'
		);
	} finally {
		lang.mockRestore();
	}
});
