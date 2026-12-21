import { getVerseCount } from '$lib/core/quran';
export type Verses = Record<string, string>;
export type ImportIssue = 'format' | 'entry' | 'reference' | 'duplicate' | 'empty';
/** @returns {string[]} Références du corpus de l’éditeur. */
export function allRefs() {
	return Array.from({ length: 114 }, (_, i) =>
		Array.from({ length: getVerseCount(i + 1) }, (_, j) => i + 1 + ':' + (j + 1))
	).flat();
}
/** @param {string[]} refs Références. @returns {string} Modèle public UTF-8. */
export function template(refs: string[]) {
	return JSON.stringify(
		refs.map((ref) => {
			const [surah, verse] = ref.split(':').map(Number);
			return { surah, verse, text: '' };
		}),
		null,
		2
	);
}
/** @param {string} raw Document complet. @returns {Verses} Traductions validées ou erreur avec position. */
export function parseEdition(raw: string): Verses {
	let rows: unknown;
	try {
		rows = JSON.parse(raw);
	} catch {
		throw new Error('format');
	}
	if (!Array.isArray(rows)) throw new Error('format');
	const result: Verses = {};
	for (const [index, row] of rows.entries()) {
		const at = ' ' + (index + 1);
		if (
			!row ||
			typeof row !== 'object' ||
			Array.isArray(row) ||
			Object.keys(row).sort().join() !== 'surah,text,verse'
		)
			throw new Error('entry' + at);
		const { surah, verse, text } = row;
		if (!Number.isInteger(verse) || verse < 1 || verse > getVerseCount(surah))
			throw new Error('reference' + at);
		const key = surah + ':' + verse;
		if (key in result) throw new Error('duplicate' + at + ' · ' + key);
		if (typeof text !== 'string' || !text.trim()) throw new Error('empty' + at + ' · ' + key);
		result[key] = text;
	}
	return result;
}
/** @param {string[]} refs Cibles. @param {Verses} values Document validé. @returns {object} Bilan sans références étrangères. */
export function coverage(refs: string[], values: Verses) {
	const missing = refs.filter((k) => !values[k]);
	const matched = refs.length - missing.length;
	return { missing, matched, extra: Object.keys(values).length - matched };
}
/** @param {string[]} names Langues disponibles. @param {string} system Locale système. @param {string} locale Interface.
 * @param {Record<string,string>} codes Codes du catalogue. @returns {object} Ordre et langue prioritaire disponible. */
export function languageOrder(
	names: string[],
	system: string,
	locale: string,
	codes: Record<string, string>
) {
	/** @param {string} value Locale système ou d'interface. @returns {Intl.Locale|undefined} Locale BCP 47 valide. */
	function parseLocale(value: string) {
		try {
			return new Intl.Locale(value.trim().split(/[.@]/)[0].replaceAll('_', '-'));
		} catch {
			return undefined;
		}
	}
	names = [...new Set(names)];
	locale = parseLocale(locale)?.baseName ?? 'en';
	const base = parseLocale(system) ?? new Intl.Locale('und');
	const systemName =
		base.language && new Intl.DisplayNames(['en'], { type: 'language' }).of(base.language);
	const device = !base.language
		? undefined
		: (names.find((n) => codes[n]?.toLowerCase() === base.baseName.toLowerCase()) ??
			names.find(
				(n) =>
					codes[n]?.toLowerCase() === base.language + '-' + base.maximize().script?.toLowerCase()
			) ??
			names.find((n) => n === systemName || codes[n]?.split('-')[0] === base.language));
	const labels = new Intl.DisplayNames([locale], { type: 'language' });
	const display: Record<string, string> = Object.create(null);
	for (const n of names) {
		display[n] = n;
		try {
			const label = codes[n] && labels.of(codes[n]);
			if (label && label !== codes[n]) display[n] = label;
		} catch {
			/* Libellé fourni par le catalogue. */
		}
	}
	const english = names.includes('English')
		? 'English'
		: names.find((n) => codes[n]?.split('-')[0] === 'en');
	const priority = new Set([device, english].filter((n): n is string => !!n && names.includes(n)));
	return {
		device,
		display,
		priority,
		ordered: [
			...priority,
			...names
				.filter((n) => !priority.has(n))
				.sort((a, b) => display[a].localeCompare(display[b], locale))
		]
	};
}
