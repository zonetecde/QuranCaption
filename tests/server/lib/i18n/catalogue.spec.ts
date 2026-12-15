import { expect, it } from 'vitest';
import { translationPaths, reportUsage, styleGroupKeys } from './usage';
import { experimentalParseMessage } from 'typesafe-i18n/parser';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { i18nObject, locales } from '$lib/i18n/i18n-util';
import { readFileSync } from 'node:fs';

const languages = ['ar', 'en', 'fr', 'id'];
const modules = import.meta.glob<Record<string, unknown>>('/src/lib/i18n/*/**/*.ts', {
	eager: true,
	import: 'default'
});

/**
 * Collect leaf paths without losing nested dynamic keys.
 * @param {Record<string, unknown>} tree Dictionary or domain.
 * @param {string} prefix Parent key.
 * @returns {Record<string, string>} Messages by full path.
 */
function messages(tree: Record<string, unknown>, prefix = ''): Record<string, string> {
	const result: Record<string, string> = {};
	for (const [key, value] of Object.entries(tree)) {
		const path = prefix + key;
		if (typeof value === 'string') result[path] = value;
		else Object.assign(result, messages(value as Record<string, unknown>, path + '.'));
	}
	return result;
}

/**
 * Languages can repeat a parameter or express plurals without suffixes.
 * @param {string} message Localized format string.
 * @returns {string} Unique parameter names, independent of word order.
 */
function parameters(message: string): string {
	const keys = new Set<string>();
	for (const part of experimentalParseMessage(message)) {
		if (part.kind !== 'text') keys.add(part.key);
	}
	return [...keys].sort().join(',');
}

it('ships the same complete, independently translated modules in all UI languages', () => {
	expect([...locales].sort()).toEqual(languages);
	const paths = Object.keys(modules).sort();
	const reference = paths.filter((path) => path.startsWith('/src/lib/i18n/en/'));
	expect(paths).toEqual(
		languages.flatMap((lang) => reference.map((path) => path.replace('/en/', '/' + lang + '/')))
	);
	const dictionaries = Object.fromEntries(paths.map((path) => [path, messages(modules[path])]));
	const english = dictionaries['/src/lib/i18n/en/index.ts'];
	const errors: string[] = [];
	const leaves = new Set<string>();
	for (const path of paths) {
		const base = path.replace(/i18n\/[^/]+\//, 'i18n/en/');
		const actual = dictionaries[path];
		const expected = dictionaries[base];
		const source = readFileSync(path.slice(1), 'utf8');
		if (/^import\s+.*?from\s+['"](?!\.\/|\.\.\/i18n-types['"])/m.test(source))
			errors.push(path + ' imports outside its locale');
		for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
			if (!expected[key] || !actual[key]?.trim()) errors.push(path + ' missing or extra: ' + key);
			else if (path.endsWith('/index.ts') && parameters(actual[key]) !== parameters(expected[key]))
				errors.push(path + ' parameters: ' + key);
		}
		// Verify the assembled dictionary includes every leaf exactly once.
		const [, language, domain] = path.split('/').slice(3);
		if (!/^import\s/m.test(source)) {
			const root = dictionaries['/src/lib/i18n/' + language + '/index.ts'];
			for (const [key, value] of Object.entries(actual)) {
				const fullKey = domain.replace(/\.ts$/, '') + '.' + key;
				const id = language + '.' + fullKey;
				if (leaves.has(id) || root[fullKey] !== value)
					errors.push(path + ' duplicate or disconnected: ' + key);
				leaves.add(id);
			}
		}
		if (path.endsWith('/index.ts')) {
			const count = Object.keys(english).filter((key) => actual[key]?.trim()).length;
			console.info(
				path,
				count + '/' + Object.keys(english).length,
				((count * 100) / Object.keys(english).length).toFixed(2) + '%'
			);
		}
	}
	expect(errors).toEqual([]);
	expect(leaves.size).toBe(Object.keys(english).length * languages.length);
});

it.each(locales)('formats counts without leaking suffixes or interpolation in %s', (locale) => {
	loadLocale(locale);
	const t = i18nObject(locale);
	for (const count of [0, 1, 2, 3, 11, 100]) {
		const label = t.common.collectionsSelected({ count });
		expect(label).toContain(String(count));
		expect(label).not.toMatch(/[{}]/);
		if (locale === 'en')
			expect(label).toBe(count === 1 ? '1 collection selected' : count + ' collections selected');
		if (locale === 'fr')
			expect(label).toContain(count > 1 ? 'collections sélectionnées' : 'collection sélectionnée');
		if (locale === 'ar' || locale === 'id')
			expect(t.editor.splitApplied({ count })).not.toMatch(/\b(was|were|s)\b/);
	}
});

it('matches translated style groups to active JSON metadata', () => {
	const groups = new Set(['style.groupAdvanced']);
	for (const file of ['styles', 'globalStyles']) {
		for (const key of styleGroupKeys(readFileSync('static/styles/' + file + '.json', 'utf8')))
			groups.add(key);
	}
	const english = messages(modules['/src/lib/i18n/en/index.ts']);
	expect(
		Object.keys(english)
			.filter((key) => key.startsWith('style.group'))
			.sort()
	).toEqual([...groups].sort());
});

it('resolves full paths across aliases, helper returns and component expressions', () => {
	const paths = translationPaths(
		'Sample.svelte',
		`\uFEFF<script lang="ts">
 import LL from './i18n-svelte';
 import { touchTimeline as timeline } from './touchTimeline';
 const copy = $derived($LL.home);
 const { search: find } = get(LL).editor;
 function text(){return get(LL).common;}
 </script>
 <!-- {$LL.editor.title()} -->
 {@const group = $LL.settings}
 {group.search()} {copy.title()} {find()} {text().description()}
 {$timeline.snap()} {Reflect.get($LL.style,'title')()}
 {$LL.editor[\`\${source}Source\`]()}
 `
	);
	for (const path of [
		'home.title',
		'editor.search',
		'settings.search',
		'common.description',
		'editor.touchTimeline.snap',
		'style.title',
		'editor.*Source'
	])
		expect(paths.has(path), path).toBe(true);
	expect(paths.has('editor.title')).toBe(false);
	expect(paths.has('home.search')).toBe(false);
});

it.each(locales)('formats independent AI counts in %s', (locale) => {
	loadLocale(locale);
	const t = i18nObject(locale);
	for (const count of [0, 1, 2, 3, 11, 100]) {
		const notification = t.editor.segmentationApplied({ count });
		expect(notification).toContain(String(count));
		if (locale === 'fr') {
			expect(t.editor.detectedSingleAyah({ surah: 'Al-Fatiha', verse: 1 })).toBe(
				'Al-Fatiha, verset 1'
			);
			expect(t.editor.detectedAyahRange({ surah: 'Al-Fatiha', from: 1, to: 7 })).toBe(
				'Al-Fatiha, versets 1–7'
			);
		}
		const segments = t.translations.aiBoldStarting({ segments: count, batches: 1 });
		const verses = t.translations.trimBatchQueued({ label: 'A', verses: 1, words: count });
		for (const label of [
			segments,
			verses,
			t.translations.cleanVersesHint({ count }),
			t.editor.aiSemanticSplitApplied({ count })
		]) {
			expect(label).toContain(String(count));
			expect(label).not.toMatch(/[{}]|\(e?s\)|العفو الدولية/);
		}
		if (locale === 'en') {
			expect(segments).toContain(
				count === 1 ? '1 segment across 1 batch.' : count + ' segments across 1 batch.'
			);
			expect(verses).toContain(count === 1 ? '1 verse, 1 word.' : '1 verse, ' + count + ' words.');
		}
		if (locale === 'fr') {
			expect(segments).toContain(count + ' ' + (count > 1 ? 'segments' : 'segment') + ' en 1 lot.');
			expect(verses).toContain('1 verset, ' + count + ' ' + (count > 1 ? 'mots' : 'mot') + '.');
		}
	}
});

if (process.env.npm_lifecycle_event === 'i18n:audit') {
	it('reports possible unused messages for manual review', () => {
		reportUsage(Object.keys(messages(modules['/src/lib/i18n/en/index.ts'])));
	}, 60000);
}
