import { getVerseWordCount, validInclusiveRange } from '$lib/core/quran';
import type { ProjectTranslation } from '../../../translations/ProjectTranslation.svelte.js';
import type { Verse } from '../../../quran/Quran.js';
import { SubtitleClip } from '../../clips/Clip.svelte.js';
import { sliceWordRuns, sliceWordLinks } from '$lib/core/speechParts';
import { VerseTranslation } from '../../../translations/Translation.svelte.js';

export type SubtitleContentProperties = {
	isFullVerse: boolean;
	isLastWordsOfVerse: boolean;
	translations: Record<string, VerseTranslation>;
};

export type SubtitlePropertiesResolver = (
	verse: Verse,
	firstWordIndex: number,
	lastWordIndex: number,
	surah: number
) => Promise<SubtitleContentProperties>;

export type SubtitleClipCreation = {
	startTime: number;
	endTime: number;
	surah: number;
	verse: Verse;
	firstWordIndex: number;
	lastWordIndex: number;
};

/** Construit et hydrate le contenu textuel des clips Quran. */
export class SubtitleContentFactory {
	/**
	 * Calcule les propriétés dérivées et les traductions d'une plage de verset.
	 * @param {Verse} verse Verset source.
	 * @param {number} firstWordIndex Premier mot inclus.
	 * @param {number} lastWordIndex Dernier mot inclus.
	 * @param {number} surah Numéro de la sourate.
	 * @param {ProjectTranslation | null} projectTranslation Traductions disponibles dans le projet.
	 * @returns {Promise<SubtitleContentProperties>} Propriétés dérivées de la plage.
	 */
	static async getProperties(
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number,
		projectTranslation: ProjectTranslation | null
	): Promise<SubtitleContentProperties> {
		if (!validInclusiveRange(firstWordIndex, lastWordIndex, getVerseWordCount(surah, verse.id), 0))
			throw new RangeError('Invalid Quran reference');
		const isFullVerse = verse.words.length === lastWordIndex - firstWordIndex + 1;
		const isLastWordsOfVerse = verse.words.length - lastWordIndex - 1 === 0;
		const translations = projectTranslation
			? await projectTranslation.getTranslations(surah, verse.id, isFullVerse)
			: {};

		return { isFullVerse, isLastWordsOfVerse, translations };
	}

	/**
	 * Reprojette les plages locales à partir des positions absolues dans le verset.
	 * @param {SubtitleClip} target Nouvelle plage déjà hydratée.
	 * @param {SubtitleClip} source Segment d’origine, prioritaire pour le texte traduit.
	 * @param {SubtitleClip} [neighbor] Second segment lors d’un déplacement de frontière.
	 * @returns {void} Conserve les indices traduits uniquement dans le même texte.
	 */
	static retainWords(target: SubtitleClip, source: SubtitleClip, neighbor?: SubtitleClip): void {
		const sources = (neighbor ? [source, neighbor] : [source]).filter(
			(c) =>
				c.surah === target.surah &&
				c.verse === target.verse &&
				c.startWordIndex <= target.endWordIndex &&
				c.endWordIndex >= target.startWordIndex
		);
		target.arabicInlineStyleRuns = [];
		const links = sources
			.flatMap((clip) =>
				(clip.wordLinks ?? []).map((i) => i + clip.startWordIndex - target.startWordIndex)
			)
			.filter((i) => i > 0 && i <= target.endWordIndex - target.startWordIndex);
		target.wordLinks = links.length ? links : undefined;
		target.retimeMadd(sources);
		const retained = new Map<string, VerseTranslation>();
		for (const clip of sources) {
			const offset = target.startWordIndex - clip.startWordIndex;
			const end = Math.min(target.endWordIndex, clip.endWordIndex) - clip.startWordIndex + 1;
			target.arabicInlineStyleRuns.push(...sliceWordRuns(clip.arabicInlineStyleRuns, offset, end));
			if (clip === source)
				target.verseNumberStyles = JSON.parse(JSON.stringify(clip.verseNumberStyles));
			for (const [edition, translation] of Object.entries(clip.translations)) {
				if (!(translation instanceof VerseTranslation) || translation.status === 'to translate')
					continue;
				let copy = retained.get(edition);
				if (!copy) {
					// Le voisin peut compléter les liens d'un même texte, pas remplir une plage SRT vide.
					if (clip !== source) continue;
					copy = translation.clone() as VerseTranslation;
					copy.status = 'to review';
					copy.wbwRanges = [];
					retained.set(edition, copy);
					target.translations[edition] = copy;
				}
				// Deux extraits identiques peuvent viser des occurrences distinctes du verset.
				if (
					copy.text !== translation.text ||
					copy.startWordIndex !== translation.startWordIndex ||
					copy.endWordIndex !== translation.endWordIndex
				)
					continue;
				copy.wbwRanges.push(...sliceWordLinks(translation.wbwRanges, offset, end));
			}
		}
		target.arabicInlineStyleRuns.sort((a, b) => a.startWordIndex - b.startWordIndex);
		for (const copy of retained.values())
			copy.wbwRanges.sort((a, b) => a.arabicWordIndex - b.arabicWordIndex);
	}

	/**
	 * Remplace le texte préparé en gardant les références, les temps et le style du clip.
	 * @param {SubtitleClip} clip Clip de la piste.
	 * @param {SubtitleClip} source Contenu calculé hors piste.
	 * @returns {void}
	 */
	static applyContent(clip: SubtitleClip, source: SubtitleClip): void {
		clip.verse = source.verse;
		clip.surah = source.surah;
		clip.startWordIndex = source.startWordIndex;
		clip.endWordIndex = source.endWordIndex;
		clip.text = source.text;
		clip.wbwTranslation = source.wbwTranslation;
		clip.isFullVerse = source.isFullVerse;
		clip.isLastWordsOfVerse = source.isLastWordsOfVerse;
		clip.translations = source.translations;
		clip.arabicInlineStyleRuns = source.arabicInlineStyleRuns;
		clip.verseNumberStyles = source.verseNumberStyles;
		clip.wordLinks = source.wordLinks;
		clip.madd = source.madd;
	}

	/**
	 * Met à jour le contenu d'un clip existant depuis une plage de verset.
	 * @param {SubtitleClip} clip Clip à hydrater.
	 * @param {Verse} verse Verset source.
	 * @param {number} firstWordIndex Premier mot inclus.
	 * @param {number} lastWordIndex Dernier mot inclus.
	 * @param {SubtitlePropertiesResolver} resolveProperties Résolveur des propriétés dérivées.
	 * @returns {Promise<void>} Promesse résolue lorsque le clip est hydraté.
	 */
	static async hydrateClip(
		clip: SubtitleClip,
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		resolveProperties: SubtitlePropertiesResolver
	): Promise<void> {
		const properties = await resolveProperties(verse, firstWordIndex, lastWordIndex, clip.surah);
		clip.startWordIndex = firstWordIndex;
		clip.endWordIndex = lastWordIndex;
		clip.text = verse.getArabicTextBetweenTwoIndexes(firstWordIndex, lastWordIndex);
		clip.wbwTranslation = verse.getWordByWordTranslationBetweenTwoIndexes(
			firstWordIndex,
			lastWordIndex
		);
		clip.isFullVerse = properties.isFullVerse;
		clip.isLastWordsOfVerse = properties.isLastWordsOfVerse;
		clip.translations = properties.translations;
	}

	/**
	 * Crée un clip Quran entièrement hydraté.
	 * @param {SubtitleClipCreation} creation Données temporelles et textuelles du clip.
	 * @param {SubtitlePropertiesResolver} resolveProperties Résolveur des propriétés dérivées.
	 * @returns {Promise<SubtitleClip>} Nouveau clip prêt à rejoindre une piste.
	 */
	static async createClip(
		creation: SubtitleClipCreation,
		resolveProperties: SubtitlePropertiesResolver
	): Promise<SubtitleClip> {
		const properties = await resolveProperties(
			creation.verse,
			creation.firstWordIndex,
			creation.lastWordIndex,
			creation.surah
		);
		const clip = new SubtitleClip(
			creation.startTime,
			creation.endTime,
			creation.surah,
			creation.verse.id,
			creation.firstWordIndex,
			creation.lastWordIndex,
			creation.verse.getArabicTextBetweenTwoIndexes(
				creation.firstWordIndex,
				creation.lastWordIndex
			),
			creation.verse.getWordByWordTranslationBetweenTwoIndexes(
				creation.firstWordIndex,
				creation.lastWordIndex
			),
			properties.isFullVerse,
			properties.isLastWordsOfVerse,
			properties.translations
		);
		return clip;
	}
}
