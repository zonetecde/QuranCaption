import { calligraphyFonts } from '$lib/classes/quran/calligraphy';
import type { Layer } from './nativeCaptions';

type Span = { start: number; end: number };

/**
 * Retire les titres de galerie hors plage avant le façonnage et détecte les polices nécessaires.
 * @param {readonly (Span & { rows: Layer[] })[]} captions Plans triés par début.
 * @param {readonly Span[]} [ranges] Plages triées conservées par le rendu.
 * @returns {boolean} Un calque composé utilise une police du pack.
 */
export function prepareCalligraphy(
	captions: readonly (Span & { rows: Layer[] })[],
	ranges: readonly Span[] = [{ start: -Infinity, end: Infinity }]
): boolean {
	let range = 0;
	for (const { start, end, rows } of captions) {
		while (range < ranges.length && ranges[range].end <= start) range++;
		const retained = range < ranges.length && ranges[range].start < end;
		for (let i = rows.length - 1; i >= 0; i--) {
			const { id, styles, runs, curves, subtitle, ranges: spans } = rows[i];
			// Une transition 3D peut façonner le sous-titre voisin au-delà de la coupe (même en PNG).
			if (!retained && !(subtitle && styles['animation-13'])) continue;
			if (!runs.length || (styles['show-subtitles'] === 0 && !curves?.['show-subtitles'])) continue;
			const pack = runs.some((run) => {
				const font = run.font ?? styles['font-family'];
				return typeof font === 'string' && calligraphyFonts.includes(font) && !!run.text.trim();
			});
			if (!pack) continue;
			if (!spans?.length || (id !== 'reciter-name:arabic' && id !== 'surah-name:arabic'))
				return true;
			// Comme text::fade, laisser finir les 500 ms d'entrée des décors très courts.
			for (let j = range; j < ranges.length && ranges[j].start < end; j++) {
				const from = Math.max(start, ranges[j].start);
				const to = Math.min(end, ranges[j].end);
				if (spans.some(([a, b]) => a < to && Math.max(b, a + 500) > from)) return true;
			}
			rows.splice(i, 1);
		}
	}
	return false;
}
