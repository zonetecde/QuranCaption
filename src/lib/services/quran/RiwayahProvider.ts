import { SvelteMap } from 'svelte/reactivity';
import { packJson, packBytes } from '../translations/translationCatalog.svelte';
import { getVerseCount, getVerseWordCount, validInclusiveRange } from '$lib/core/quran';
import { corpusRevision } from '$lib/classes/quran/Quran';

export const RIWAYAH_OPTIONS = [
	'Hafs',
	'Warsh',
	'Qaloon',
	'Shouba',
	'Doori',
	'Soosi',
	'Bazzi',
	'Qumbul'
] as const;

export type Riwayah = (typeof RIWAYAH_OPTIONS)[number];
export type NonHafsRiwayah = Exclude<Riwayah, 'Hafs'>;

const RIWAYAH_CONFIG: Record<NonHafsRiwayah, { slug: string; fontFamily: string }> = {
	Warsh: { slug: 'warsh', fontFamily: 'warsh10' },
	Qaloon: { slug: 'qaloon', fontFamily: 'qaloon10' },
	Shouba: { slug: 'shouba', fontFamily: 'shouba8' },
	Doori: { slug: 'doori', fontFamily: 'doori9' },
	Soosi: { slug: 'soosi', fontFamily: 'soosi9' },
	Bazzi: { slug: 'bazzi', fontFamily: 'bazzi7' },
	Qumbul: { slug: 'qumbul', fontFamily: 'qumbul7' }
};

type RiwayahWord = {
	text: string;
	owner: number;
	source: number[];
	verseEnd?: number;
};

type RiwayahPayload = {
	verses: Record<string, { words: RiwayahWord[] }>;
};

type RiwayahAyahMapping = {
	hafs_to_riwayah: Record<string, Record<string, { targets: number[]; relation: string }>>;
	riwayah_to_hafs: Record<string, Record<string, { targets: number[]; relation: string }>>;
};

type RiwayahData = {
	verses: RiwayahPayload['verses'];
	mapping: RiwayahAyahMapping;
	wordMappings: Map<number, Map<string, RiwayahWordMapping>>;
};

type RiwayahWordMapping = { locations: string[]; text: string };

export type RiwayahRenderSlice = {
	text: string;
	words: string[];
	sourceWordIndexes: number[][];
	verseEnds?: (number | undefined)[];
	suffix: string;
	targetAyahs: number[];
	relation: string;
};

/**
 * Lorsque chaque position d'un groupe commun a son propre mot, conserver ces timings distincts.
 * @param {RiwayahWord[]} words Mots du verset dans la lecture choisie.
 * @param {RiwayahWord} word Mot à projeter sur les références Hafs.
 * @returns {number[]} Positions canoniques couvertes par son minutage.
 */
function timingIndexes(words: RiwayahWord[], word: RiwayahWord): number[] {
	const { source, owner } = word;
	if (!source.length) return [owner];
	if (source.length === 1) return source;
	const group = words.filter(
		(w) => w.source.length === source.length && w.source.every((index, i) => index === source[i])
	);
	return group.length === source.length && group.every((w, i) => w.owner === source[i])
		? [owner]
		: source;
}

const dataCache = new SvelteMap<NonHafsRiwayah, RiwayahData>();
const loadingPromises = new Map<NonHafsRiwayah, Promise<void>>();
if (typeof window !== 'undefined')
	window.addEventListener('qc-resource', (event) => {
		if ((event as CustomEvent<string>).detail !== 'riwayat') return;
		dataCache.clear();
		document.fonts.forEach((face) => {
			if (getRiwayahForFontFamily(face.family)) document.fonts.delete(face);
		});
		corpusRevision.update((value) => value + 1);
	});

/**
 * Convertit un numéro d'āyah vers les chiffres arabes utilisés par les muṣḥafs KFGQPC.
 * @param {number} value Numéro occidental.
 * @returns {string} Numéro en chiffres arabes.
 */
function formatArabicNumber(value: number): string {
	return value.toString().replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

/**
 * Charge le texte, les alignements de mots et le mapping d'une riwāyah locale.
 * @param {NonHafsRiwayah} riwayah Riwāyah à charger.
 * @returns {Promise<void>} Promesse résolue lorsque les données sont disponibles.
 */
async function loadRiwayahData(riwayah: NonHafsRiwayah): Promise<void> {
	if (dataCache.has(riwayah)) return;
	const currentPromise = loadingPromises.get(riwayah);
	if (currentPromise) return currentPromise;

	const { slug, fontFamily } = RIWAYAH_CONFIG[riwayah];
	const loadingPromise = Promise.all([
		packJson<RiwayahPayload>('riwayat', slug + '/verses.json'),
		packJson<RiwayahAyahMapping>('riwayat', slug + '/ayah-map.json'),
		packBytes('riwayat', slug + '/font.ttf')
	])
		.then(async ([payload, mapping, bytes]) => {
			if (typeof document !== 'undefined' && 'fonts' in document)
				document.fonts.add(await new FontFace(fontFamily, bytes).load());
			dataCache.set(riwayah, { verses: payload.verses, mapping, wordMappings: new Map() });
			corpusRevision.update((value) => value + 1);
		})
		.finally(() => loadingPromises.delete(riwayah));

	loadingPromises.set(riwayah, loadingPromise);
	return loadingPromise;
}

/**
 * Vérifie qu'une valeur correspond à une riwāyah prise en charge.
 * @param {unknown} value Valeur à vérifier.
 * @returns {value is Riwayah} `true` pour une option connue.
 */
export function isRiwayah(value: unknown): value is Riwayah {
	return typeof value === 'string' && RIWAYAH_OPTIONS.includes(value as Riwayah);
}

/**
 * Vérifie qu'une valeur correspond à une riwāyah distincte de Hafs.
 * @param {unknown} value Valeur à vérifier.
 * @returns {value is NonHafsRiwayah} `true` si des données dédiées doivent être chargées.
 */
export function isNonHafsRiwayah(value: unknown): value is NonHafsRiwayah {
	return isRiwayah(value) && value !== 'Hafs';
}

/**
 * Retourne la police KFGQPC imposée par une riwāyah.
 * @param {NonHafsRiwayah} riwayah Riwāyah sélectionnée.
 * @returns {string} Famille CSS embarquée.
 */
export function getRiwayahFontFamily(riwayah: NonHafsRiwayah): string {
	return RIWAYAH_CONFIG[riwayah].fontFamily;
}

/**
 * Retrouve la riwāyah associée à une famille de police KFGQPC.
 * @param {unknown} fontFamily Famille CSS à identifier.
 * @returns {NonHafsRiwayah | null} Riwāyah correspondante, ou `null`.
 */
export function getRiwayahForFontFamily(fontFamily: unknown): NonHafsRiwayah | null {
	if (typeof fontFamily !== 'string') return null;
	return (
		(Object.entries(RIWAYAH_CONFIG).find(([, config]) => config.fontFamily === fontFamily)?.[0] as
			| NonHafsRiwayah
			| undefined) ?? null
	);
}

export class RiwayahProvider {
	/**
	 * Précharge les données d'une riwāyah avant un rendu ou un export synchrone.
	 * @param {NonHafsRiwayah} riwayah Riwāyah à charger.
	 * @returns {Promise<void>} Promesse résolue après le chargement.
	 */
	static async prefetch(riwayah: NonHafsRiwayah): Promise<void> {
		await loadRiwayahData(riwayah);
	}

	/**
	 * Indique si le texte et le mapping d'une riwāyah sont disponibles en mémoire.
	 * @param {NonHafsRiwayah} riwayah Riwāyah à vérifier.
	 * @returns {boolean} `true` lorsque le provider est prêt.
	 */
	static isReady(riwayah: NonHafsRiwayah): boolean {
		return dataCache.has(riwayah);
	}

	/**
	 * Retrouve les références Hafs couvertes par un mot du découpage natif d'une riwāyah.
	 * @param {NonHafsRiwayah} riwayah Riwāyah préchargée.
	 * @param {number} surah Numéro de sourate.
	 * @param {number} verse Numéro d'āyah dans la riwāyah, ou zéro pour la basmala non numérotée.
	 * @param {number} word Position du mot dans l'āyah, à partir de un.
	 * @returns {RiwayahWordMapping | undefined} Références internes et texte du mot, si disponibles.
	 */
	static getHafsWordMapping(
		riwayah: NonHafsRiwayah,
		surah: number,
		verse: number,
		word: number
	): RiwayahWordMapping | undefined {
		if (
			!getVerseCount(surah) ||
			!Number.isSafeInteger(verse) ||
			verse < 0 ||
			!Number.isSafeInteger(word) ||
			word < 1
		)
			return undefined;
		const data = dataCache.get(riwayah);
		if (!data) return undefined;
		let mappings = data.wordMappings.get(surah);
		if (!mappings) {
			mappings = new Map();
			const wordCounts = new Map<number, number>();
			for (const [hafsVerse, mapping] of Object.entries(
				data.mapping.hafs_to_riwayah[surah] ?? {}
			)) {
				let riwayahVerse = mapping.targets[0] ?? 0;
				const words = data.verses[`${surah}:${hafsVerse}`]?.words ?? [];
				for (const entry of words) {
					const wordNumber = (wordCounts.get(riwayahVerse) ?? 0) + 1;
					wordCounts.set(riwayahVerse, wordNumber);
					mappings.set(`${surah}:${riwayahVerse}:${wordNumber}`, {
						locations: timingIndexes(words, entry).map(
							(index) => `${surah}:${hafsVerse}:${index + 1}`
						),
						text: entry.text
					});
					if (entry.verseEnd) riwayahVerse = entry.verseEnd + 1;
				}
			}
			data.wordMappings.set(surah, mappings);
		}
		return mappings.get(`${surah}:${verse}:${word}`);
	}

	/**
	 * Retourne le numéro de riwāyah à afficher autour d'une traduction indexée selon Hafs.
	 * @param {NonHafsRiwayah} riwayah Riwāyah sélectionnée.
	 * @param {number} surah Numéro de sourate.
	 * @param {number} verse Numéro d'āyah selon le comptage Hafs/Kufi du projet.
	 * @param {'before' | 'after'} position Position configurée du numéro de verset.
	 * @returns {string | null | undefined} Numéro ou plage, `null` s'il est porté par une āyah adjacente, ou `undefined` pendant le chargement.
	 */
	static getTranslationVerseNumber(
		riwayah: NonHafsRiwayah,
		surah: number,
		verse: number,
		position: 'before' | 'after'
	): string | null | undefined {
		const data = dataCache.get(riwayah);
		if (!data) {
			void loadRiwayahData(riwayah).catch(console.warn);
			return undefined;
		}

		const surahMapping = data.mapping.hafs_to_riwayah[String(surah)];
		const targets = surahMapping?.[String(verse)]?.targets ?? [];
		if (targets.length === 0) return null;

		const adjacentVerse = position === 'before' ? verse - 1 : verse + 1;
		const adjacentTargets = surahMapping?.[String(adjacentVerse)]?.targets ?? [];
		const visibleTargets = targets.filter((target) => !adjacentTargets.includes(target));
		return visibleTargets.length > 0 ? visibleTargets.join('-') : null;
	}

	/**
	 * Retourne le segment d'une riwāyah correspondant à une plage de mots Hafs.
	 * @param {NonHafsRiwayah} riwayah Riwāyah sélectionnée.
	 * @param {number} surah Numéro de sourate.
	 * @param {number} verse Numéro d'āyah selon le comptage Hafs/Kufi du projet.
	 * @param {number} startWordIndex Premier index Hafs inclus.
	 * @param {number} endWordIndex Dernier index Hafs inclus.
	 * @param {boolean} showVerseNumbers Indique si les numéros de la riwāyah doivent être ajoutés.
	 * @returns {RiwayahRenderSlice | null} Segment aligné, ou `null` pendant le chargement.
	 */
	static getVerseSlice(
		riwayah: NonHafsRiwayah,
		surah: number,
		verse: number,
		startWordIndex: number,
		endWordIndex: number,
		showVerseNumbers: boolean
	): RiwayahRenderSlice | null {
		if (!validInclusiveRange(startWordIndex, endWordIndex, getVerseWordCount(surah, verse), 0))
			return null;
		const data = dataCache.get(riwayah);
		if (!data) {
			void loadRiwayahData(riwayah).catch(console.warn);
			return null;
		}

		const key = `${surah}:${verse}`;
		const verseData = data.verses[key];
		const mapping = data.mapping.hafs_to_riwayah[String(surah)]?.[String(verse)];
		if (!verseData || !mapping) return null;

		const selectedWords = verseData.words.filter(
			(word) => word.owner >= startWordIndex && word.owner <= endWordIndex
		);
		const words = selectedWords.map((word) => word.text);
		let suffix = '';
		if (showVerseNumbers) {
			for (let index = 0; index < selectedWords.length; index++) {
				const verseEnd = selectedWords[index].verseEnd;
				if (!verseEnd) continue;
				const number = formatArabicNumber(verseEnd);
				if (index === selectedWords.length - 1) suffix = ` ${number}`;
				else words[index] += `\u00A0${number}`;
			}
		}

		return {
			text: words.join(' '),
			words,
			verseEnds: showVerseNumbers
				? selectedWords.map((word) => word.verseEnd ?? undefined)
				: undefined,
			sourceWordIndexes: selectedWords.map((word) => timingIndexes(verseData.words, word)),
			suffix,
			targetAyahs: mapping.targets,
			relation: mapping.relation
		};
	}
}

export default RiwayahProvider;
