import { expect, it } from 'vitest';
import { experimentalParseMessage } from 'typesafe-i18n/parser';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { i18nObject, locales } from '$lib/i18n/i18n-util';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

if (process.env.npm_lifecycle_event === 'i18n:audit') {
	it('reports possible unused messages for manual review', () => {
		const tokens = new Set<string>();
		for (const root of ['src', 'static/styles', 'src-tauri/src']) {
			for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
				const path = join(root, file).replaceAll('\\', '/');
				if (
					!(root === 'static/styles'
						? path.endsWith('.json')
						: /\.(svelte|ts|js|rs)$/.test(path)) ||
					/\/i18n\/(?:[^/]+\/|i18n-)/.test(path)
				)
					continue;
				for (const token of readFileSync(path, 'utf8').match(/[\w-]+/g) ?? []) tokens.add(token);
			}
		}
		const keys = Object.keys(messages(modules['/src/lib/i18n/en/index.ts']));
		const candidates = keys.filter((key) => !tokens.has(key.split('.').at(-1)!));
		console.info(
			'Review dynamic lookups before removal (' +
				candidates.length +
				' candidates):\n' +
				candidates.join('\n')
		);
	}, 30000);
}
