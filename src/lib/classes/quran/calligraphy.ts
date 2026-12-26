import type { StylesData } from '$lib/classes/styles/StylesData.svelte';

// Chaque série occupe 114 caractères consécutifs dans la fonte du pack.
const series: Record<string, string> = {
	'qc-surah-s1': 'Diwani V2',
	'qc-surah-s3': 'Circle',
	'qc-surah-s4': 'Naskh Elgharib',
	'qc-surah-s5': 'Diwani',
	'qc-surah-s6': 'Madina',
	'qc-surah-s7': 'Elgharib + سورة',
	'qc-surah-s8': 'Elgharib',
	'qc-surah-s9': 'Khalaf',
	'qc-surah-s10': 'QCF4 Hafs',
	'qc-surah-s11': 'QCF4 Warsh'
};

export const surahStyles: Record<string, string> = {
	'Calligraphy 1': 'Elgharib V4',
	'Calligraphy 2': 'Ejazah',
	'qc-surah-v1': 'Surah Name V1',
	'qc-surah-v2': 'Surah Name V2',
	'qc-surah-v4': 'Surah Name V4',
	'qc-surah-color': 'Name Color V4',
	'qc-surah-thuluth': 'Thuluth',
	'qc-surah-warsh': 'Warsh',
	'qc-surah-naskh': 'Naskh',
	'qc-surah-ejazah': 'Ejazah 2',
	'qc-surah-header': 'Surah Header',
	...series
};

const endings = ['Misbah', 'Digital Khatt', 'Tharwat Omara', 'Mushaf 2005', 'Nûn'];
const frames = [
	'Alkalami',
	'Amiri',
	'Estedad',
	'Jomhuria',
	'Katibeh',
	'Kufam',
	'Mirza',
	'Noto Naskh Arabic',
	'Noto Nastaliq Urdu',
	'Scheherazade New'
];

export const markerStyles = [...frames, ...endings];

// Une seule fonte Elgharib regroupe ces quatre séries de 114 dessins.
const elgharib: Record<string, number> = {
	'qc-surah-thuluth': 0xf100,
	'qc-surah-warsh': 0xf172,
	'qc-surah-naskh': 0xf1e4,
	'qc-surah-ejazah': 0xf256
};

export const calligraphyFonts = [
	...Object.keys(surahStyles).filter(
		(key) => key.startsWith('qc-') && !elgharib[key] && !series[key]
	),
	'qc-surah-elgharib',
	'qc-elgharib',
	'qc-markers'
];

// Les deux fontes QCF encodent les titres dans les formes de présentation arabes.
const titles = [
	64581, 64582, 64583, 64586, 64587, 64590, 64591, 64593, 64594, 64595, 64597, 64598, 64600, 64602,
	64603, 64604, 64605, 64606, 64609, 64610, 64612, 64337, 64338, 64340, 64341, 64343, 64344, 64346,
	64347, 64349, 64350, 64352, 64353, 64355, 64356, 64358, 64359, 64361, 64362, 64364, 64365, 64367,
	64368, 64370, 64371, 64373, 64374, 64376, 64377, 64379, 64380, 64382, 64383, 64385, 64386, 64388,
	64389, 64391, 64392, 64394, 64395, 64397, 64398, 64400, 64401, 64403, 64404, 64406, 64407, 64409,
	64410, 64412, 64413, 64415, 64416, 64418, 64419, 64421, 64422, 64424, 64425, 64427, 64428, 64430,
	64431, 64433, 64434, 64436, 64437, 64439, 64440, 64442, 64443, 64445, 64446, 64448, 64449, 64467,
	64468, 64470, 64471, 64473, 64474, 64476, 64477, 64479, 64480, 64482, 64483, 64485, 64486, 64488,
	64489, 64491
];

/** @param {unknown} style Choix enregistré. @param {number} surah Sourate de 1 à 114.
 * @returns {{font:string, text:string}} Titre commun au sélecteur et au moteur de rendu. */
export function surahCalligraphy(style: unknown, surah: number) {
	if (typeof style !== 'string' || !style.startsWith('qc-surah-') || !surahStyles[style])
		return {
			font: style === 'Calligraphy 2' ? 'Surahs2' : 'Surahs',
			text: String(surah).padStart(3, '0')
		};
	if (!Number.isInteger(surah) || surah < 1 || surah > 114) return { font: style, text: '' };
	if (series[style]) {
		const index = Number(style.slice('qc-surah-s'.length)) - 1;
		return { font: 'qc-elgharib', text: String.fromCharCode(0xe000 + 114 * index + surah - 1) };
	}
	if (elgharib[style])
		return { font: 'qc-surah-elgharib', text: String.fromCharCode(elgharib[style] + surah - 1) };
	const code =
		style === 'qc-surah-color' || style === 'qc-surah-header'
			? titles[surah - 1]
			: style === 'qc-surah-v2' && surah === 102
				? 0xe102
				: 0xe000 + surah;
	return { font: style, text: String.fromCharCode(code) };
}

/** @param {unknown} style Cadre choisi. @returns {string} Fonte contenant les numéros. */
export function verseMarkerFont(style: unknown): string {
	return endings.includes(String(style)) ? 'qc-elgharib' : 'qc-markers';
}

/** @param {unknown} style Cadre choisi. @param {number} verse Numéro selon la lecture.
 * @param {boolean} [mono] Utiliser la couleur personnalisée.
 * @returns {string|undefined} Glyphe composé, ou rien pour conserver celui du texte. */
export function verseMarker(style: unknown, verse: number, mono = false): string | undefined {
	const index = markerStyles.indexOf(String(style));
	if (index < 0 || !Number.isInteger(verse) || verse < 1 || verse > 286) return;
	const offset =
		index < frames.length
			? (index + (mono ? frames.length : 0)) * 286
			: 2000 + (index - frames.length) * 286;
	return String.fromCharCode(0xe000 + offset + verse - 1);
}

/** @param {Array} rows Cibles d'un projet ou d'un preset sérialisé.
 * @param {number | null} [reciterChoice] Dessin du récitateur enregistré dans le projet.
 * @returns {boolean} Une variante, même locale ou animée, dépend du pack. */
export function needsCalligraphy(
	rows: (
		| StylesData
		| {
				values: Record<string, unknown>;
				curves?: Record<string, { value: unknown }[]>;
		  }
	)[],
	reciterChoice?: number | null
): boolean {
	if ((reciterChoice ?? 0) >= 1000) return true;
	return rows.some((row) => {
		for (const id of ['surah-calligraphy-style', 'verse-number-style'] as const) {
			/** @param {unknown} value Valeur enregistrée. @returns {boolean} Choix du pack. */
			const matches = (value: unknown) =>
				id === 'verse-number-style'
					? markerStyles.includes(String(value))
					: typeof value === 'string' && value.startsWith('qc-surah-') && !!surahStyles[value];
			if ('values' in row) {
				if (matches(row.values[id]) || row.curves?.[id]?.some((k) => matches(k.value))) return true;
			} else {
				const style = row.findStyle(id);
				if (!style) continue;
				if (
					matches(style.value) ||
					style.keyframes?.some((k) => matches(k.value)) ||
					Object.values(row.overrides).some((o) => matches(o[id])) ||
					Object.values(row.overrideKeyframes).some((o) => o[id]?.some((k) => matches(k.value)))
				)
					return true;
			}
		}
		return false;
	});
}
