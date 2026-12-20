import type { Verse } from './translationCatalog.svelte';

const digits = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** @param {string} number Numéro de la note. @returns {string} Appel lisible aussi par le moteur natif. */
function superscript(number: string) {
	return number.replace(/\d/g, (d) => digits[Number(d)]);
}

/** @param {Verse} row Verset du fournisseur. @param {boolean} include Afficher les notes.
 * @returns {object} Texte de la vidéo et annotations avec leur position relative. */
export function annotatedVerse(row: Verse, include: boolean) {
	const notes: { text: string; position: number }[] = [];
	const source = row.footnotes?.trim();
	if (!source) return { text: row.translation, notes };
	const markers = [...source.matchAll(/\[(\d+)\]/g)];
	const labels = new Set(markers.map((m) => m[1]));
	const text = row.translation.replace(/[ \t]*\[(\d+)\]/g, (raw, n) =>
		labels.has(n) ? (include ? superscript(n) : '') : raw
	);
	if (include) {
		if (!markers.length) notes.push({ text: source, position: 1 });
		for (const [i, m] of markers.entries()) {
			const at = row.translation.indexOf(m[0]);
			const body = source.slice(m.index! + m[0].length, markers[i + 1]?.index).trim();
			if (body)
				notes.push({
					text: superscript(m[1]) + ' ' + body,
					position: at < 0 ? 1 : at / Math.max(1, row.translation.length)
				});
		}
	}
	return { text, notes };
}
export type EditionNotes = Record<string, ReturnType<typeof annotatedVerse>['notes']>;
