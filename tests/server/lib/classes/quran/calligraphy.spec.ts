import { describe, expect, it } from 'vitest';
import {
	markerStyles,
	needsCalligraphy,
	surahCalligraphy,
	surahStyles,
	verseMarker,
	verseMarkerFont
} from '$lib/classes/quran/calligraphy';
import { readStyles, saveStyles } from '$lib/classes/styles/styleDocument';
import { prepareCalligraphy } from '$lib/render/calligraphy';

describe('calligraphy', () => {
	it('only requests projected fonts in the exported intervals', () => {
		const pack = {
			id: 'reciter-name:arabic',
			z: 0,
			styles: {},
			runs: [{ text: String.fromCharCode(0xe001), font: 'qc-elgharib' }]
		};
		const captions = [
			{ start: 0, end: 100, rows: [] },
			{ start: 100, end: 200, rows: [pack] },
			{ start: 200, end: 300, rows: [{ ...pack, styles: { 'show-subtitles': 0 } }] }
		];
		const title = { ...pack, ranges: [[60000, 60100]] };
		const page = { start: 0, end: 90000, rows: [title] };
		expect(prepareCalligraphy([page], [{ start: 60300, end: 60400 }])).toBe(true);
		expect(prepareCalligraphy([page], [{ start: 0, end: 10000 }])).toBe(false);
		expect(page.rows).toHaveLength(0);
		const next = { ...pack, id: 'arabic', subtitle: true, styles: { 'animation-13': '{}' } };
		expect(
			prepareCalligraphy([{ start: 100, end: 200, rows: [next] }], [{ start: 99, end: 100 }])
		).toBe(true);
		expect(prepareCalligraphy(captions)).toBe(true);
		expect(prepareCalligraphy(captions, [{ start: 120, end: 150 }])).toBe(true);
		expect(
			prepareCalligraphy(captions, [
				{ start: 0, end: 100 },
				{ start: 200, end: 300 }
			])
		).toBe(false);
	});

	it('retains existing titles and uses a single distinct glyph for every new title', () => {
		expect(surahCalligraphy(undefined, 1)).toEqual({ font: 'Surahs', text: '001' });
		expect(surahCalligraphy('Calligraphy 2', 7)).toEqual({ font: 'Surahs2', text: '007' });
		for (const family of Object.keys(surahStyles).filter((key) => key.startsWith('qc-'))) {
			const glyphs = Array.from({ length: 114 }, (_, i) => surahCalligraphy(family, i + 1).text);
			expect(new Set(glyphs).size).toBe(114);
			expect(glyphs.every((g) => g.length === 1)).toBe(true);
		}
		expect(surahCalligraphy('qc-surah-v2', 102).text).toBe('\ue102');
		expect(surahCalligraphy('qc-surah-header', 22).text).toBe('\ufb51');
		expect(surahCalligraphy('qc-surah-s11', 114)).toEqual({ font: 'qc-elgharib', text: '\ue4e5' });
		expect(needsCalligraphy([], 3)).toBe(false);
		expect(needsCalligraphy([], 1042)).toBe(true);
	});

	it('provides separate color and monochrome glyphs without replacing unnumbered text', () => {
		const glyphs = new Set<string>();
		for (const style of markerStyles) {
			for (let n = 1; n <= 286; n++) {
				const font = verseMarkerFont(style);
				glyphs.add(font + verseMarker(style, n));
				glyphs.add(font + verseMarker(style, n, true));
			}
			expect(verseMarker(style, 0)).toBeUndefined();
			expect(verseMarker(style, 287)).toBeUndefined();
		}
		expect(glyphs.size).toBe(5720 + 5 * 286);
		expect(verseMarker('Alkalami', 1, true)).toBe(String.fromCharCode(0xe000 + 2860));
		expect(verseMarker('Nûn', 286)).toBe(String.fromCharCode(0xe000 + 2000 + 1430 - 1));
		expect(verseMarkerFont('Misbah')).toBe('qc-elgharib');
		expect(verseMarker('default', 7)).toBeUndefined();
		expect(verseMarker('unknown', 7)).toBeUndefined();
	});

	it.each(['arabic', 'arabic-quran'])(
		'detects saved presets and local variants on %s',
		(target) => {
			const rows = [
				{ target: 'global', values: {} },
				{ target, values: {} }
			];
			const styles = readStyles({ styles: rows });
			expect(needsCalligraphy(styles)).toBe(false);
			expect(styles[1].findStyle('verse-number-style')?.value).toBe('default');
			styles[1].overrides[9] = { 'verse-number-style': 'Kufam' };
			expect(needsCalligraphy(readStyles(saveStyles(styles)))).toBe(true);
			expect(needsCalligraphy(readStyles(saveStyles(styles, true), true))).toBe(false);
			styles[1].overrides = {};
			styles[1].overrideKeyframes[9] = { 'verse-number-style': [{ time: 100, value: 'Amiri' }] };
			expect(needsCalligraphy(styles)).toBe(true);
			styles[0].findStyle('surah-calligraphy-style')!.value = 'qc-surah-v4';
			expect(needsCalligraphy(readStyles(saveStyles(styles, true), true))).toBe(true);
			expect(
				needsCalligraphy([
					{
						values: {},
						curves: {
							'verse-number-style': [{ value: 'Jomhuria' }]
						}
					}
				])
			).toBe(true);
		}
	);
});
