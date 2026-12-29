import { get } from 'svelte/store';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { i18nObject } from '$lib/i18n/i18n-util';
import { catalogue } from '$lib/components/shell/search/catalogue';
import { indexWords, rank } from '$lib/components/shell/search/rank';
import { cleanup, render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { afterEach, describe, expect, test } from 'vitest';

import '../../../../src/app.css';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import TitleBar from '$lib/components/shell/TitleBar.svelte';

describe('TitleBar direction', () => {
	afterEach(() => {
		cleanup();
		globalState.userProjectsDetails = [];
	});

	test('focuses home search with Ctrl+K without a second outline', async () => {
		await page.viewport(1440, 900);
		globalState.userProjectsDetails = [new ProjectDetail('Test', 'Reciter')];
		const { container } = render(TitleBar);
		const input = container.querySelector<HTMLInputElement>('.home-search input')!;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
		await expect.poll(() => document.activeElement === input).toBe(true);
		expect(getComputedStyle(input).outlineStyle).toBe('none');
		expect(getComputedStyle(input.parentElement!).borderTopWidth).toBe('1px');
	});

	test.each(['ltr', 'rtl'])('keeps window controls in LTR order in a %s layout', async (dir) => {
		await page.viewport(1440, 900);
		const { container } = render(TitleBar);
		container.dir = dir;

		expect(getComputedStyle(container.querySelector('header')!).direction).toBe(dir);
		const buttons = container.querySelectorAll('.window button');
		expect(buttons).toHaveLength(3);
		const [minimize, maximize, close] = Array.from(
			buttons,
			(button) => button.getBoundingClientRect().left
		);
		expect(minimize).toBeLessThan(maximize);
		expect(maximize).toBeLessThan(close);
	});
});

const featureQueries = {
	en: {
		'export one video per verse': 'export.oneVideoPerVerse',
		'export one video per subtitle': 'export.oneVideoPerSubtitle',
		'remove green screen': 'editor.nativePreview.key',
		'make text bigger': 'style:font-size',
		'use translation text color': 'style:verse-number-use-translation-color',
		'old projects': 'home.migration.entry',
		'split verses automatically': 'editor.autoSegment',
		'rain effect': 'screen:rain'
	},
	fr: {
		'faire trembler la vidéo': 'motion:shake',
		'grossir le texte': 'style:font-size',
		'enlever le fond vert': 'editor.nativePreview.key',
		'faire tomber de la pluie': 'screen:rain',
		'découper automatiquement les versets': 'editor.autoSegment',
		'changer la qualité de ma vidéo': 'export.desk.resolution',
		'remettre mes anciens projets': 'home.migration.entry',
		'taille du txete': 'style:font-size',
		'découpage des traductions par IA': 'editor.translationDesk.trim'
	},
	ar: {
		'تَكْبِيرُ الْخَطّ': 'style:font-size',
		'إزالة الخلفية الخضراء': 'editor.nativePreview.key',
		'اهتزاز الكاميرا': 'motion:shake',
		'تقسيم الآيات تلقائياً': 'editor.autoSegment',
		'جودة الفيديو': 'export.desk.resolution'
	},
	id: {
		'ukuran teks': 'style:font-size',
		'hapus layar hijau': 'editor.nativePreview.key',
		'kamera goyang': 'motion:shake',
		'proyek lama': 'home.migration.entry',
		'kualitas video': 'export.desk.resolution'
	}
};
test.each(['en', 'fr', 'ar', 'id'] as const)('finds local and English features in %s', (lang) => {
	loadLocale('en');
	loadLocale(lang);
	setLocale(lang);
	const entries = catalogue(get(LL), false, false);
	setLocale('en');
	const english = catalogue(i18nObject('en'), false, false);
	const index = indexWords(entries, english);
	const labels = entries.map((entry) => [...entry.path, entry.caption ?? entry.title].join('/'));
	expect(new Set(labels).size).toBe(entries.length);
	expect(entries.filter((entry) => entry.group?.endsWith('Controls') && !entry.caption)).toEqual(
		[]
	);
	expect(entries.map((x) => x.id)).toEqual(english.map((x) => x.id));
	expect(entries.filter((x) => !x.title || x.path.some((p) => !p))).toEqual([]);
	expect(
		entries.filter((x, i) => entries.findIndex((y) => y.id === x.id) !== i).map((x) => x.id)
	).toEqual([]);
	for (const [q, id] of Object.entries({
		...featureQueries[lang],
		segmantation: 'editor.autoSegment',
		'camera shake': 'motion:shake',
		'madd stretch': 'animation:11-20',
		'stretch per second': 'style.animationControls.maddRate',
		'trim translation': 'editor.translationDesk.trim',
		wbw: 'editor.captionDesk.wbw',
		'chroma kye': 'editor.nativePreview.key',
		'font size': 'style:font-size'
	})) {
		const top = rank(q, entries, index);
		expect.soft(top[0]?.id, q + ' ' + top.slice(0, 3).map((x) => x.id)).toBe(id);
	}
	expect(rank('zzzzxyzzy', entries, index)).toEqual([]);
});
