// KFGQPC Hafs Smart v8, police et aya_text associés (sans le numéro final).
// https://github.com/thetruetruth/quran-data-kfgqpc/tree/main/hafs-smart
// Les espaces suivent les indices de Quran Caption. « بعد ما » reste dans une case
// en 2:181 et 13:37, et les mots accolés sont séparés en 12:11, 15:7, 41:47 et 41:51.
let verses: Record<string, string> | undefined;

/** Charge les glyphes privés seulement si la police correspondante est disponible.
 * @returns {Promise<void>} Police prête pour l'interface Linux.
 */
export async function loadHafsSmart(): Promise<void> {
	if (import.meta.env.TAURI_ENV_PLATFORM !== 'linux' || verses) return;
	const [font, data] = await Promise.all([
		import('./hafsSmart.woff2?url'),
		import('./hafsSmart.json?raw')
	]);
	const face = new FontFace('HafsSmart', `url("${font.default}")`, { unicodeRange: 'U+E000-EAB4' });
	document.fonts.add(await face.load());
	// Rétablir les marques de direction du corpus avant chaque glyphe privé.
	verses = JSON.parse(data.default.replace(/[\uE000-\uEAB4]/g, '\u200f$&'));
}

/** Réserve les glyphes à l'affichage, sans modifier le texte ni les repères du projet.
 * @param {unknown} reading Lecture active.
 * @param {{surah: number, verse: number, startWordIndex?: number, endWordIndex?: number}} range Passage canonique.
 * @returns {string[] | undefined} Glyphes du passage, ou texte habituel en l'absence de correspondance.
 */
export function hafsSmartWords(
	reading: unknown,
	range: { surah: number; verse: number; startWordIndex?: number; endWordIndex?: number }
): string[] | undefined {
	if (!verses || (reading && reading !== 'Hafs')) return;
	const { surah, verse, startWordIndex = 0, endWordIndex } = range;
	const words = verses[`${surah}:${verse}`]?.split(' ');
	if (!words || startWordIndex < 0 || (endWordIndex !== undefined && endWordIndex >= words.length))
		return;
	return words.slice(startWordIndex, endWordIndex === undefined ? undefined : endWordIndex + 1);
}
