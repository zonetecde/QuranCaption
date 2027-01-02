import type { ClipFades, Adjustments, ClipKey, ClipParameter } from '$lib/core/clipParameters';
import { editDocument, projectOf } from '$lib/editor/session/projectSession';
import {
	durationBetweenMs,
	durationMs,
	normalizeTimeMs,
	relativeTo,
	relativeSeconds,
	timelineMs,
	timelineMsToSeconds,
	toSeconds
} from '$lib/core/time';
import { WordTiming } from '$lib/core/WordTiming';
import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
import type { Edition } from '../../translations/Edition';
import type { SubtitleExportSettings } from '../../settings/Settings.svelte';
import {
	Translation,
	type SpeechTranslation,
	buildTranslationInlineTextSegments,
	getInlineStyleFlagsForWordIndex,
	getTranslationWordCount,
	type TranslationInlineStyleFlags,
	type TranslationInlineStyleRun,
	type TranslationInlineTextSegment,
	toggleTranslationInlineStyleRuns
} from '../../translations/Translation.svelte';
import { SerializableBase } from '../../serialization/SerializableBase';
import { Utilities } from '$lib/core/Utilities';
import type { Category, Style, StyleName, StylesData } from '../../styles';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import IndopakQuranProvider from '$lib/services/quran/IndopakQuranProvider';
import RiwayahProvider, {
	getRiwayahFontFamily,
	isNonHafsRiwayah,
	RIWAYAH_OPTIONS
} from '$lib/services/quran/RiwayahProvider';
import { sharesWordTiming } from '$lib/services/segmentation/quality';
import type {
	SegmentationWordTimestamp,
	SubtitleAlignmentMetadata
} from '$lib/services/segmentation/types';
import type { ProjectTranslation } from '../../translations/ProjectTranslation.svelte';

type ClipType = 'Silence' | 'Pre-defined Subtitle' | 'Subtitle' | 'Custom Text' | 'Asset';

type ArabicStyles = Pick<StylesData, 'getEffectiveValue' | 'findStyle'>;
type ArabicTextFormat = SubtitleExportSettings['arabicTextFormat'];

/**
 * Le fichier et son aperçu doivent utiliser la même table, même avec une police locale ou animée.
 * @param {string} fontFamily Police effective du projet.
 * @param {ArabicTextFormat} [format] Format demandé pour les sous-titres.
 * @returns {'1' | '2' | null} Version QPC ou aucune pour le texte ordinaire.
 */
function textQpcVersion(fontFamily: string, format?: ArabicTextFormat): '1' | '2' | null {
	if (format === 'Plain') return null;
	if (format === 'V1') return '1';
	if (format === 'V2') return '2';
	return fontFamily === 'QPC1' ? '1' : fontFamily === 'QPC2' ? '2' : null;
}

type ArabicRenderParts = {
	text: string;
	words?: string[];
	sourceWordIndexes?: number[][];
	verseEnds?: (number | undefined)[];
	suffix: string;
	suffixFontFamily: string | null;
};

export class Clip extends SerializableBase {
	presetOrigin?: string;
	id: number;
	startTime: number = $state(0);
	endTime: number = $state(0);
	duration: number = $state(0);

	type: ClipType;
	showWaveform: boolean = $state(false);
	linkId: number | null = $state(null);
	audioClipId: number | null = $state(null);

	constructor(startTime: number, endTime: number, type: ClipType) {
		super();

		this.id = Utilities.randomId();
		// Le registre peut construire le clip vide avant d'hydrater ses champs.
		this.startTime = normalizeTimeMs(startTime ?? 0);
		this.endTime = normalizeTimeMs(endTime ?? 0);
		this.duration = durationBetweenMs(this.startTime, this.endTime);
		this.type = type;
	}

	/** @param {number} timelineZoom Pixels par seconde. @returns {number} Largeur affichée du clip. */
	getWidth(timelineZoom: number): number {
		if (this.duration === 0) {
			// C'est dans le cas où l'asset est une image. C'est alors l'image de fond de la vidéo.
			// Elle prend la taille de la timeline.
			const longestTrackDuration =
				projectOf(this)?.content.timeline.getLongestTrackDuration().toSeconds() ?? 0;
			return longestTrackDuration * timelineZoom;
		}

		return timeToPixels(this.duration, timelineZoom);
	}

	/**
	 * Met à jour l'heure de début du clip et recalcule la durée.
	 * @param newStartTime La nouvelle heure de début.
	 */
	setStartTime(newStartTime: number) {
		return editDocument(this, 'set clip start', () => {
			// Prévention pour pas que le clip est une durée négative
			if (this.endTime < newStartTime) {
				return;
			}

			this.startTime = normalizeTimeMs(newStartTime);
			this.duration = durationBetweenMs(this.startTime, this.endTime);
		});
	}

	/**
	 * Met à jour l'heure de fin du clip et recalcule la durée.
	 * @param newEndTime La nouvelle heure de fin.
	 */
	setEndTime(newEndTime: number) {
		return editDocument(this, 'set clip end', () => {
			// Prévention pour pas que le clip est une durée négative
			if (newEndTime < this.startTime) {
				return;
			}

			this.endTime = normalizeTimeMs(newEndTime);
			this.duration = durationBetweenMs(this.startTime, this.endTime);
		});
	}
}

export class AssetClip extends Clip {
	assetId: number = $state(0);
	animateImageZoom: boolean = $state(false);
	imageZoomEnd: number = $state(1.5);
	loopToClipEnd: boolean = $state(false);
	sourceStartTime: number = $state(0);
	volumePercent: number = $state(100);
	adjustments = $state<Adjustments>({});
	curves = $state<Partial<Record<ClipParameter, ClipKey[]>>>({});
	streamPair = $state(false);

	constructor(startTime: number, endTime: number, assetId: number) {
		super(startTime, endTime, 'Asset');
		this.assetId = assetId;
	}

	/**
	 * Maintient les clés sur le contenu source après coupe ou changement de vitesse.
	 * @param {number} delta Décalage de l'origine en millisecondes.
	 * @param {number} [rate] Vitesse appliquée au média.
	 * @returns {void}
	 */
	retimeKeys(delta: number, rate = 1): void {
		if (!delta && rate === 1) return;
		for (const keys of Object.values(this.curves)) {
			const easing = keys[0]?.easing;
			for (let i = keys.length - 1; i >= 0; i--) {
				keys[i].time = normalizeTimeMs((keys[i].time - delta) / rate);
				// Deux clés peuvent coïncider à la microseconde après accélération.
				if (keys[i].time === keys[i + 1]?.time) keys.splice(i, 1);
			}
			if (easing && keys[0].easing !== easing) keys[0].easing = easing;
		}
	}

	/**
	 * Calcule le zoom progressif de l'image sur sa durée visible.
	 * @param {number} timeMs Position courante sur la timeline.
	 * @param {number} startMs Début visible du clip.
	 * @param {number} durationMs Durée visible, y compris pour une image de fond sans durée.
	 * @returns {number} Facteur de zoom entre 1 et la valeur finale choisie.
	 */
	getImageZoomScale(timeMs: number, startMs: number, durationMs: number): number {
		if (!this.animateImageZoom || durationMs <= 0) return 1;
		return (
			1 +
			(Math.min(3, Math.max(1, this.imageZoomEnd)) - 1) *
				Math.min(1, Math.max(0, (timeMs - startMs) / durationMs))
		);
	}
}

export class ClipWithTranslation<
	T extends Translation | SpeechTranslation = Translation | SpeechTranslation
> extends Clip {
	bookmarked = $state(false);
	// Indices des mots liés au précédent, sans toucher aux données d’alignement.
	wordLinks = $state<number[]>();
	hasBeenVerified: boolean = $state(false);
	translations: Record<string, T> = $state({});
	#text = $state('');
	/** @returns {string} Texte du clip ou projection des portions pour la parole. */
	get text(): string {
		return this.#text;
	}
	/** @param {string} value Texte d'un clip simple. */
	set text(value: string) {
		this.#text = value;
	}
	// Les numéros ne font pas partie des mots alignés. Une occurrence par calque et portion.
	verseNumberStyles = $state<Record<string, Record<string, TranslationInlineStyleRun>>>({});
	arabicInlineStyleRuns: TranslationInlineStyleRun[] = $state([]);
	needsLongReview: boolean = $state(false); // Vrai si le segment a été marqué comme trop long.
	needsWbwTimestampReview: boolean = $state(false); // Vrai si le segment n'a pas de timestamps WBW.
	comeFromIA: boolean = $state(false);
	confidence: number | null = $state(null); // Entre 0 et 1
	needsReview: boolean = $state(false); // Vrai si c'est un segment à low-confidence et qu'il n'a pas encore été reviewé
	needsCoverageReview: boolean = $state(false); // Vrai si des lacunes de couverture sont détectées

	constructor(
		text: string,
		startTime: number,
		endTime: number,
		type: ClipType,
		translations: Record<string, T> = {},
		comeFromIA: boolean = false,
		confidence: number | null = null
	) {
		super(startTime, endTime, type);
		this.translations = translations;
		this.#text = text;
		this.comeFromIA = comeFromIA;
		this.confidence = comeFromIA ? confidence : null;
		// Le segment est marqué comme besoin de review si c'est un segment IA et qu'il a une confiance inférieure à 75%
		this.needsReview = comeFromIA && confidence !== null && confidence <= 0.75;
	}

	markAsManualEdit() {
		this.comeFromIA = false;
		this.confidence = null;
		this.needsReview = false; // Le segment n'a plus besoin de review de confiance
		this.needsCoverageReview = false; // Le segment n'a plus besoin de review de couverture
		this.needsLongReview = false;
		this.hasBeenVerified = false;
	}

	/**
	 * Retourne la traduction associée à l'édition spécifiée.
	 * @param edition L'édition pour laquelle obtenir la traduction.
	 * @return La traduction associée à l'édition.
	 */
	getTranslation(edition: Edition | string): T {
		return this.translations[typeof edition === 'string' ? edition : edition.name];
	}

	getText(): string {
		return this.text;
	}

	/**
	 * Retourne les parties du texte arabe à afficher.
	 * Par défaut, les clips texte simples utilisent toujours `this.text`.
	 * `SubtitleClip` override cette méthode pour gérer les rendus Quran/QPC/IndoPak.
	 */
	getArabicRenderParts(_mode: 'editor' | 'preview' = 'editor'): ArabicRenderParts {
		return {
			text: this.text,
			suffix: '',
			suffixFontFamily: null
		};
	}

	clearArabicInlineStyles(): void {
		this.arabicInlineStyleRuns = [];
	}

	/**
	 * Toggle les styles inline sur une plage de mots du texte arabe.
	 * Les indexes sont toujours basés sur le texte source stocké dans `this.text`.
	 */
	toggleArabicInlineStyles(
		startWordIndex: number,
		endWordIndex: number,
		flags: TranslationInlineStyleFlags
	): void {
		this.arabicInlineStyleRuns = toggleTranslationInlineStyleRuns(
			this.arabicInlineStyleRuns ?? [],
			getTranslationWordCount(this.text),
			startWordIndex,
			endWordIndex,
			flags
		);
	}

	/**
	 * Construit les segments stylés du texte arabe, sans inclure d'éventuel suffixe
	 * comme un numéro de verset.
	 */
	getArabicInlineStyledSegments(
		mode: 'editor' | 'preview' = 'editor'
	): TranslationInlineTextSegment[] {
		const parts = this.getArabicRenderParts(mode);
		if (parts.words && parts.sourceWordIndexes) {
			return parts.words.map((word, index) => {
				const flags = parts
					.sourceWordIndexes![index].map(
						(sourceWordIndex) =>
							sourceWordIndex - (this instanceof SubtitleClip ? this.startWordIndex : 0)
					)
					.filter((sourceWordIndex) => sourceWordIndex >= 0)
					.reduce(
						(merged, sourceWordIndex) => {
							const sourceFlags = getInlineStyleFlagsForWordIndex(
								this.arabicInlineStyleRuns ?? [],
								sourceWordIndex
							);
							return {
								bold: merged.bold || sourceFlags.bold,
								italic: merged.italic || sourceFlags.italic,
								underline: merged.underline || sourceFlags.underline,
								lineBreak: merged.lineBreak || sourceFlags.lineBreak,
								color: sourceFlags.color ?? merged.color,
								glow: sourceFlags.glow ?? merged.glow
							};
						},
						{
							bold: false,
							italic: false,
							underline: false,
							lineBreak: false,
							color: null,
							glow: null
						} as TranslationInlineStyleFlags
					);
				return { text: `${index > 0 ? ' ' : ''}${word}`, ...flags };
			});
		}
		return buildTranslationInlineTextSegments(parts.text, this.arabicInlineStyleRuns ?? []);
	}
}

const issueFlags = {
	coverage: 'needsCoverageReview',
	'low-confidence': 'needsReview',
	long: 'needsLongReview'
} as const;
export type ReviewIssueCategory = keyof typeof issueFlags;
const categories = Object.keys(issueFlags) as ReviewIssueCategory[];

/**
 * Retourne `true` si le clip porte au moins un indicateur de revue actif.
 *
 * @param {ClipWithTranslation | null | undefined} clip Clip a inspecter.
 * @returns {boolean} `true` si le clip doit etre considere comme reviewable.
 */
export function hasClipReviewIssue(clip: ClipWithTranslation | null | undefined): boolean {
	return getClipPrimaryReviewIssueCategory(clip) !== null;
}

/**
 * Énumère les motifs dans l'ordre de la vérification guidée.
 * @param {ClipWithTranslation} clip Passage à examiner.
 * @returns {ReviewIssueCategory[]} Motifs indépendants du passage.
 */
export function reviewIssues(clip: ClipWithTranslation): ReviewIssueCategory[] {
	return categories.filter((issue) => clip[issueFlags[issue]]);
}

/**
 * Accepte seulement le motif affiché. Le dernier reste visible dans la bande des clips vérifiés.
 * @param {ClipWithTranslation} clip Passage en cours.
 * @param {ReviewIssueCategory} issue Motif choisi.
 * @returns {void} Met à jour les indicateurs sérialisés.
 */
export function acceptReviewIssue(clip: ClipWithTranslation, issue: ReviewIssueCategory): void {
	const issues = reviewIssues(clip);
	if (!isClipPendingVerification(clip) || !issues.includes(issue)) return;
	if (issues.length === 1) {
		markClipAsVerified(clip);
		return;
	}
	clip[issueFlags[issue]] = false;
}

/**
 * Retourne la categorie principale de review d'un clip.
 *
 * @param {ClipWithTranslation | null | undefined} clip Clip a inspecter.
 * @returns {ReviewIssueCategory | null} Categorie principale ou `null`.
 */
export function getClipPrimaryReviewIssueCategory(
	clip: ClipWithTranslation | null | undefined
): ReviewIssueCategory | null {
	return clip ? (categories.find((issue) => clip[issueFlags[issue]]) ?? null) : null;
}

/**
 * Retourne `true` si le clip a encore besoin d'une verification explicite.
 *
 * @param {ClipWithTranslation | null | undefined} clip Clip a inspecter.
 * @returns {boolean} `true` si le clip est signale et non encore verifie.
 */
export function isClipPendingVerification(clip: ClipWithTranslation | null | undefined): boolean {
	return !!clip && hasClipReviewIssue(clip) && clip.hasBeenVerified !== true;
}

/**
 * Marque un clip comme verifie s'il porte encore au moins un signal de revue.
 *
 * @param {ClipWithTranslation | null | undefined} clip Clip a mettre a jour.
 * @returns {void}
 */
export function markClipAsVerified(clip: ClipWithTranslation | null | undefined): void {
	if (!clip || !hasClipReviewIssue(clip)) return;
	clip.hasBeenVerified = true;
}

/** Prolongation sur l'horloge du clip (ms), mot du verset et nombre de lettres à droite du trait. */
export type Madd = { word: number; letter: number; start: number; end: number; manual?: boolean };

export class SubtitleClip extends ClipWithTranslation<Translation> {
	surah: number;
	verse: number;
	startWordIndex: number;
	endWordIndex: number;
	alignmentMetadata: SubtitleAlignmentMetadata | null = $state(null);
	madd = $state<{ key: string; intervals: Madd[] }>();
	// Vrai si l'utilisateur a édité manuellement les timings WBW (protège du re-MFA automatique).
	wbwTimestampsManuallyEdited: boolean = $state(false);
	visualMerges: Record<string, string> = $state({});
	wbwTranslation: string[]; // Traduction mot à mot
	isFullVerse: boolean; // Indique si ce clip contient l'intégralité du verset
	isLastWordsOfVerse: boolean; // Indique si ce clip contient les derniers mots du verset

	constructor(
		startTime: number,
		endTime: number,
		surah: number,
		verse: number,
		startWordIndex: number,
		endWordIndex: number,
		text: string,
		wbwTranslation: string[],
		isFullVerse: boolean,
		isLastWordsOfVerse: boolean,
		translations: { [key: string]: Translation } = {},
		comeFromIA: boolean = false,
		confidence: number | null = null
	) {
		super(text, startTime, endTime, 'Subtitle', translations, comeFromIA, confidence);
		this.surah = $state(surah);
		this.verse = $state(verse);
		this.startWordIndex = $state(startWordIndex);
		this.endWordIndex = $state(endWordIndex);
		this.translations = translations;
		this.wbwTranslation = $state(wbwTranslation);
		this.isFullVerse = $state(isFullVerse);
		this.isLastWordsOfVerse = $state(isLastWordsOfVerse);
	}

	/**
	 * Invalide les métadonnées d'alignement quand le clip devient manuel.
	 */
	override markAsManualEdit() {
		super.markAsManualEdit();
		// Un changement de contenu (texte/plage de mots) invalide une éventuelle édition manuelle WBW.
		this.wbwTimestampsManuallyEdited = false;
		this.wordLinks = undefined;
		this.madd = undefined;
		if (!this.alignmentMetadata) return;

		this.alignmentMetadata = null;
		const project = projectOf(this);
		if (!project) return;
		const currentContext = project.content.segmentationContext;
		project.content.segmentationContext = {
			...currentContext,
			alignedSegments: currentContext.alignedSegments.filter((s) => s.clipId !== this.id)
		};
	}

	/**
	 * Associe ce clip a un groupe de merge visuel.
	 * @param {string} groupId Identifiant du groupe.
	 * @param {string} target Calque.
	 * @returns {void}
	 */
	setVisualMerge(groupId: string, target: string): void {
		this.visualMerges[target] = groupId;
	}

	/**
	 * Retire le merge visuel de ce clip.
	 * @returns {void}
	 */
	clearVisualMerge(): void {
		this.visualMerges = {};
	}

	/**
	 * Indique si le clip appartient a un groupe de merge visuel.
	 * @returns {boolean} `true` si le clip est merge visuellement.
	 */
	isVisuallyMerged(): boolean {
		return Object.keys(this.visualMerges).length > 0;
	}

	/**
	 * Retourne la clé du verset au format "Surah:Verse".
	 * @returns La clé du verset.
	 */
	getVerseKey(): string {
		return `${this.surah}:${this.verse}`;
	}

	/**
	 * Retourne la valeur effective d'un style arabe pour ce sous-titre.
	 * @param {StyleName} styleId Identifiant du style à résoudre.
	 * @returns {string | number | boolean} Valeur locale ou globale du style.
	 */
	private getEffectiveArabicStyleValue(
		styleId: StyleName,
		time?: number
	): string | number | boolean {
		return (projectOf(this)
			?.content.videoStyle.getStylesOfTarget('arabic')
			.getEffectiveValue(styleId, this.id, time) ?? '') as string | number | boolean;
	}

	/**
	 * Retourne le numéro de verset adapté au mushaf actif pour la traduction.
	 * @param {'before' | 'after'} position Position configurée du numéro.
	 * @returns {number | string | null | undefined} Numéro ou plage à afficher, ou aucune valeur quand il doit être masqué ou chargé.
	 */
	getTranslationVerseNumber(
		position: 'before' | 'after',
		time?: number,
		riwayah = this.getEffectiveArabicStyleValue('riwayah', time)
	): number | string | null | undefined {
		return isNonHafsRiwayah(riwayah)
			? RiwayahProvider.getTranslationVerseNumber(riwayah, this.surah, this.verse, position)
			: this.verse;
	}

	getTextWithVerseNumber(
		text: string = this.text,
		mushafStyle = projectOf(this)
			?.content.videoStyle.getStylesOfTarget('arabic')
			?.findStyle('mushaf-style')?.value
	): string {
		if (this.isLastWordsOfVerse) {
			// Indopak may lack the ornamental verse-number glyph,
			// so the number is rendered with Hafs in a nested span.
			if (mushafStyle === 'Indopak')
				return `<span style="direction: rtl; unicode-bidi: isolate;">${text} <span style="font-family:Hafs;">${this.latinToArabicNumbers(this.verse)}</span></span>`;
			else return text + ` ${this.latinToArabicNumbers(this.verse)}`;
		}
		return text;
	}

	private latinToArabicNumbers(n: number): string {
		return n.toString().replace(/\d/g, (digit) => {
			const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
			return arabicDigits[parseInt(digit, 10)];
		});
	}

	/**
	 * Retourne les parties du texte arabe à afficher.
	 * - `editor`: toujours le texte Uthmani brut du segment
	 * - `preview`: respecte la police arabe active (QPC, Indopak, etc.)
	 *
	 * Le numéro de verset est renvoyé à part pour éviter de lui appliquer les styles inline.
	 */
	getArabicRenderParts(
		mode: 'editor' | 'preview' = 'editor',
		time?: number,
		styles: ArabicStyles | undefined = projectOf(this)?.content.videoStyle.getStylesOfTarget(
			'arabic'
		)
	): ArabicRenderParts {
		const verseNumbersEnabled = Boolean(
			time === undefined
				? styles?.findStyle('show-verse-number')?.value
				: styles?.getEffectiveValue('show-verse-number', this.id, time)
		);
		const showVerseNumber = this.isLastWordsOfVerse && verseNumbersEnabled;

		if (mode === 'editor') {
			return {
				text: this.text,
				suffix: showVerseNumber ? ` ${this.latinToArabicNumbers(this.verse)}` : '',
				suffixFontFamily: null
			};
		}

		const fontFamily = String(styles?.getEffectiveValue('font-family', this.id, time) ?? '');
		const mushafStyle = String(
			styles?.getEffectiveValue('mushaf-style', this.id, time) ?? 'Uthmani'
		);
		const riwayah = styles?.getEffectiveValue('riwayah', this.id, time);
		if (isNonHafsRiwayah(riwayah)) {
			const riwayahSlice = RiwayahProvider.getVerseSlice(
				riwayah,
				this.surah,
				this.verse,
				this.startWordIndex,
				this.endWordIndex,
				verseNumbersEnabled
			);
			if (riwayahSlice) {
				return {
					text: riwayahSlice.text,
					words: riwayahSlice.words,
					sourceWordIndexes: riwayahSlice.sourceWordIndexes,
					verseEnds: riwayahSlice.verseEnds,
					suffix: riwayahSlice.suffix,
					suffixFontFamily: riwayahSlice.suffix ? getRiwayahFontFamily(riwayah) : null
				};
			}
		}

		if (mushafStyle === 'Minimal Quran') {
			const words =
				MinimalQuranProvider.getVerseWordsSlice(
					this.surah,
					this.verse,
					this.startWordIndex,
					this.endWordIndex
				) ?? undefined;
			return {
				text: words?.join(' ') ?? this.text,
				words,
				suffix: showVerseNumber ? ` ${this.latinToArabicNumbers(this.verse)}` : '',
				suffixFontFamily: null
			};
		}

		const shouldUseQpcGlyphs =
			(mushafStyle === 'Tajweed' || fontFamily === 'QPC1' || fontFamily === 'QPC2') &&
			QPCFontProvider.ready(mushafStyle !== 'Tajweed' && fontFamily === 'QPC1' ? '1' : '2');

		if (!shouldUseQpcGlyphs) {
			const indopakWords =
				mushafStyle === 'Indopak'
					? (IndopakQuranProvider.getVerseWordsSlice(
							this.surah,
							this.verse,
							this.startWordIndex,
							this.endWordIndex
						) ?? undefined)
					: undefined;

			return {
				text: indopakWords?.join(' ') ?? this.text,
				words: indopakWords,
				suffix: showVerseNumber ? ` ${this.latinToArabicNumbers(this.verse)}` : '',
				// En mode IndoPak, le numéro de verset reste rendu avec Hafs comme avant.
				suffixFontFamily: showVerseNumber && mushafStyle === 'Indopak' ? 'Hafs' : null
			};
		}

		const qpcVersion: '1' | '2' =
			mushafStyle === 'Tajweed' ? '2' : fontFamily === 'QPC1' ? '1' : '2';

		const words = QPCFontProvider.getQuranVerseGlyphWords(
			this.surah,
			this.verse,
			this.startWordIndex,
			this.endWordIndex,
			qpcVersion
		);

		return {
			text: words.join(' '),
			words,
			suffix: showVerseNumber
				? ` ${QPCFontProvider.getQuranVerseGlyph(
						this.surah,
						this.verse,
						this.endWordIndex + 1,
						this.endWordIndex,
						true,
						qpcVersion
					)}`.trimEnd()
				: '',
			suffixFontFamily: null
		};
	}

	override getText(
		time?: number,
		styles = projectOf(this)?.content.videoStyle.getStylesOfTarget('arabic'),
		exportFormat?: ArabicTextFormat
	): string {
		const fontFamily = String(styles?.getEffectiveValue('font-family', this.id, time));
		const mushafStyle = String(
			styles?.getEffectiveValue('mushaf-style', this.id, time) ?? 'Uthmani'
		);
		const riwayah = styles?.getEffectiveValue('riwayah', this.id, time);
		if (isNonHafsRiwayah(riwayah)) {
			const showVerseNumbers = Boolean(styles?.findStyle('show-verse-number')?.value);
			const riwayahSlice = RiwayahProvider.getVerseSlice(
				riwayah,
				this.surah,
				this.verse,
				this.startWordIndex,
				this.endWordIndex,
				showVerseNumbers
			);
			if (riwayahSlice) return riwayahSlice.text + riwayahSlice.suffix;
			return showVerseNumbers ? this.getTextWithVerseNumber(this.text, mushafStyle) : this.text;
		}

		if (mushafStyle === 'Minimal Quran') {
			const minimalText =
				MinimalQuranProvider.getVerseSlice(
					this.surah,
					this.verse,
					this.startWordIndex,
					this.endWordIndex
				) ?? this.text;
			return styles?.findStyle('show-verse-number')?.value
				? this.getTextWithVerseNumber(minimalText, mushafStyle)
				: minimalText;
		}

		const qpcVersion = textQpcVersion(
			mushafStyle === 'Tajweed' ? 'QPC2' : fontFamily,
			exportFormat
		);
		if (!qpcVersion || !QPCFontProvider.ready(qpcVersion)) {
			const baseText =
				mushafStyle === 'Indopak'
					? (IndopakQuranProvider.getVerseSlice(
							this.surah,
							this.verse,
							this.startWordIndex,
							this.endWordIndex
						) ?? this.text)
					: this.text;

			if (styles?.findStyle('show-verse-number')?.value)
				return this.getTextWithVerseNumber(baseText, mushafStyle);
			else return baseText;
		}

		return QPCFontProvider.getQuranVerseGlyph(
			this.surah,
			this.verse,
			this.startWordIndex,
			this.endWordIndex,
			this.isLastWordsOfVerse && Boolean(styles?.findStyle('show-verse-number')?.value),
			qpcVersion
		);
	}

	/** Conserve les repères absolus des mots restants après une coupe.
	 * @param {SubtitleClip[]} sources Sous-titres du même verset avant modification.
	 * @param {number} [previousStart] Ancien début en cas de rognage sur place.
	 * @returns {void}
	 */
	retimeMadd(sources: SubtitleClip[], previousStart?: number): void {
		const intervals: Madd[] = [];
		for (const source of sources) {
			const offset = (previousStart ?? source.startTime) - this.startTime;
			for (const m of source.madd?.intervals ?? []) {
				if (m.word < this.startWordIndex || m.word > this.endWordIndex) continue;
				const start = Math.max(0, m.start + offset);
				const end = Math.min(this.duration, m.end + offset);
				if (end > start) intervals.push({ ...m, start, end });
			}
		}
		this.madd = intervals.length
			? { key: '', intervals: intervals.sort((a, b) => a.start - b.start) }
			: undefined;
	}

	/**
	 * @param {SegmentationWordTimestamp} left Premier repère.
	 * @param {SegmentationWordTimestamp} right Repère suivant.
	 * @returns {boolean} La lecture associe les deux références à une seule forme prononcée.
	 */
	sharesWordTiming(left: SegmentationWordTimestamp, right: SegmentationWordTimestamp): boolean {
		const reading = this.getEffectiveArabicStyleValue('riwayah', this.startTime);
		if (reading) return sharesWordTiming(reading, left, right);
		// Les fragments de subdivision détachés de la piste n'ont plus accès au style du projet.
		return RIWAYAH_OPTIONS.some(
			(r) => isNonHafsRiwayah(r) && RiwayahProvider.isReady(r) && sharesWordTiming(r, left, right)
		);
	}

	/**
	 * Recale les timings WBW après un changement de début du sous-titre.
	 * @param {number} previousStartTime Ancien début du clip en millisecondes.
	 * @returns {void}
	 */
	private retimeAlignmentMetadataAfterStartChange(previousStartTime: number): void {
		this.retimeMadd([this], previousStartTime);
		if (!this.alignmentMetadata) return;

		const clipDurationS = toSeconds(durationMs(this.duration));
		const offset = relativeTo(timelineMs(previousStartTime), timelineMs(this.startTime));

		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: timelineMsToSeconds(this.startTime),
			timeTo: timelineMsToSeconds(this.endTime),
			words: WordTiming.retime(
				this.alignmentMetadata.words,
				clipDurationS,
				offset,
				!this.wbwTimestampsManuallyEdited,
				false,
				this
			)
		};
	}

	/**
	 * Recale les timings WBW après un changement de fin du sous-titre.
	 * @returns {void}
	 */
	private retimeAlignmentMetadataAfterEndChange(): void {
		this.retimeMadd([this]);
		if (!this.alignmentMetadata) return;

		const clipDurationS = toSeconds(durationMs(this.duration));
		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: timelineMsToSeconds(this.startTime),
			timeTo: timelineMsToSeconds(this.endTime),
			words: WordTiming.retime(
				this.alignmentMetadata.words,
				clipDurationS,
				relativeSeconds(0),
				false,
				!this.wbwTimestampsManuallyEdited,
				this
			)
		};
	}

	override setEndTime(newEndTime: number) {
		return editDocument(this, 'set subtitle end', () => {
			super.setEndTime(newEndTime);
			// Si la modification a bien été prise en compte (pas d'erreur dans le super)
			if (this.endTime === normalizeTimeMs(newEndTime)) {
				this.retimeAlignmentMetadataAfterEndChange();
				super.markAsManualEdit();
			}
		});
	}

	override setStartTime(newStartTime: number) {
		return editDocument(this, 'set subtitle start', () => {
			const previousStartTime = this.startTime;
			super.setStartTime(newStartTime);
			// Si la modification a bien été prise en compte (pas d'erreur dans le super)
			if (this.startTime === normalizeTimeMs(newStartTime)) {
				this.retimeAlignmentMetadataAfterStartChange(previousStartTime);
				super.markAsManualEdit();
			}
		});
	}

	// Utilise pour les ajustements automatiques qui ne doivent pas annuler l'origine IA.
	setStartTimeSilently(newStartTime: number) {
		return editDocument(this, 'set subtitle start', () => {
			const previousStartTime = this.startTime;
			super.setStartTime(newStartTime);
			if (this.startTime === normalizeTimeMs(newStartTime)) {
				this.retimeAlignmentMetadataAfterStartChange(previousStartTime);
			}
		});
	}

	// Utilise pour les ajustements automatiques qui ne doivent pas annuler l'origine IA.
	setEndTimeSilently(newEndTime: number) {
		return editDocument(this, 'set subtitle end', () => {
			super.setEndTime(newEndTime);
			if (this.endTime === normalizeTimeMs(newEndTime)) {
				this.retimeAlignmentMetadataAfterEndChange();
			}
		});
	}

	/**
	 * Crée un clone du clip avec de nouveaux timestamps.
	 * @param newStartTime Le nouveau temps de début.
	 * @param newEndTime Le nouveau temps de fin.
	 * @returns Un nouveau SubtitleClip avec les mêmes propriétés mais des timestamps différents.
	 */
	cloneWithTimes(newStartTime: number, newEndTime: number): SubtitleClip {
		const clonedClip = new SubtitleClip(
			newStartTime,
			newEndTime,
			this.surah,
			this.verse,
			this.startWordIndex,
			this.endWordIndex,
			this.text,
			JSON.parse(JSON.stringify(this.wbwTranslation)),
			this.isFullVerse,
			this.isLastWordsOfVerse,
			Object.fromEntries(
				Object.entries(this.translations).map(([key, t]) => [
					key,
					typeof t.clone === 'function' ? t.clone() : JSON.parse(JSON.stringify(t))
				])
			)
		);

		clonedClip.verseNumberStyles = $state.snapshot(this.verseNumberStyles);
		clonedClip.arabicInlineStyleRuns = JSON.parse(JSON.stringify(this.arabicInlineStyleRuns ?? []));
		clonedClip.needsLongReview = this.needsLongReview;
		clonedClip.needsWbwTimestampReview = this.needsWbwTimestampReview;
		clonedClip.needsReview = this.needsReview;
		clonedClip.needsCoverageReview = this.needsCoverageReview;
		clonedClip.bookmarked = this.bookmarked;
		clonedClip.wordLinks = this.wordLinks?.slice();
		clonedClip.hasBeenVerified = this.hasBeenVerified;
		clonedClip.comeFromIA = this.comeFromIA;
		clonedClip.confidence = this.confidence;
		clonedClip.alignmentMetadata = this.alignmentMetadata
			? JSON.parse(JSON.stringify(this.alignmentMetadata))
			: null;
		if (this.madd) clonedClip.madd = $state.snapshot(this.madd);
		clonedClip.wbwTimestampsManuallyEdited = this.wbwTimestampsManuallyEdited;
		clonedClip.visualMerges = { ...this.visualMerges };
		return clonedClip;
	}
}

export type PredefinedSubtitleType =
	| 'Basmala'
	| "Isti'adha"
	| 'Amin'
	| 'Takbir'
	| 'Tahmeed'
	| 'Tasleem'
	| 'Sadaqa'
	| 'Other';

const PREDEFINED_ARABIC_TEXT: Record<PredefinedSubtitleType, string> = {
	Basmala: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيم',
	"Isti'adha": 'أَعُوذُ بِٱللَّهِ مِنَ الشَّيْطَانِ الرَّجِيم',
	Amin: 'آمِين',
	Takbir: 'اللَّهُ أَكْبَر',
	Tahmeed: 'سَمِعَ اللَّهُ لِمَنْ حَمِدَه',
	Tasleem: 'ٱلسَّلَامُ عَلَيْكُمْ وَرَحْمَةُ ٱللَّه',
	Sadaqa: 'صَدَقَ ٱللَّهُ ٱلْعَظِيم',
	Other: ''
};

export function canonicalizePredefinedSubtitleType(
	type?: string
): PredefinedSubtitleType | 'Other' {
	switch (type) {
		case 'Basmala':
			return 'Basmala';
		case "Isti'adha":
		case 'Istiadhah':
			return "Isti'adha";
		case 'Amin':
			return 'Amin';
		case 'Takbir':
			return 'Takbir';
		case 'Tahmeed':
			return 'Tahmeed';
		case 'Tasleem':
			return 'Tasleem';
		case 'Sadaqa':
		case 'Sadaqallahul Azim':
			return 'Sadaqa';
		default:
			return 'Other';
	}
}

export function getPredefinedArabicText(type: PredefinedSubtitleType | 'Other'): string {
	return PREDEFINED_ARABIC_TEXT[type] ?? '';
}

/**
 * Force certaines polices pour les sous-titres prédéfinis
 *
 * Règle:
 * - Si on a QPC1 ou QPC2 alors on force Hafs pour les sous-titres prédéfinis non-supporté par ces polices
 * - Si la police supporte un texte pré-défini comme le sadaqa, alors on force la police correspondante
 * - Si la police est une police personnalisée, alors on ne force aucune police
 *
 * @param type Le type de sous-titre prédéfini
 * @returns La police à utiliser ou null si aucune police n'est forcée
 */
export function getForcedFontForPredefinedSubtitle(
	type?: string,
	currentArabicFontFamily?: string
): string | null {
	const canonicalType = canonicalizePredefinedSubtitleType(type);

	const activeFontFamily = currentArabicFontFamily ?? '';

	const isQpcFont = activeFontFamily === 'QPC1' || activeFontFamily === 'QPC2';

	// Sadaqa a un glyph spécifique en QPC2
	if (canonicalType === 'Sadaqa') return isQpcFont ? 'QPC2BSML' : null;

	// Toutes les autres polices ont Hafs si on est en QPC1 ou QPC2
	const shouldForceHafs = isQpcFont;

	if (
		shouldForceHafs &&
		(canonicalType === 'Amin' ||
			canonicalType === 'Takbir' ||
			canonicalType === 'Tahmeed' ||
			canonicalType === 'Tasleem')
	) {
		return 'Hafs';
	}
	return null;
}

export class PredefinedSubtitleClip extends ClipWithTranslation<Translation> {
	predefinedSubtitleType: PredefinedSubtitleType = $state('Other');
	alignmentMetadata: SubtitleAlignmentMetadata | null = $state(null);

	constructor(
		startTime: number = 0,
		endTime: number = 0,
		type: PredefinedSubtitleType = 'Other',
		text: string = '',
		comeFromIA: boolean = false,
		confidence: number | null = null,
		projectTranslation: ProjectTranslation | null = null
	) {
		const isDeserializationCall = arguments.length === 0;
		const canonicalType = canonicalizePredefinedSubtitleType(type);
		const _text = canonicalType === 'Other' ? text : getPredefinedArabicText(canonicalType);

		// Ajoute les traductions du clip
		const translations: { [key: string]: Translation } = {};

		// Recupere les traductions ajoutees au projet
		if (!isDeserializationCall && projectTranslation)
			for (const edition of projectTranslation.addedTranslationEditions) {
				translations[edition.name] = projectTranslation.getPredefinedSubtitleTranslation(
					edition,
					canonicalType
				);
			}

		super(_text, startTime, endTime, 'Pre-defined Subtitle', translations, comeFromIA, confidence);

		this.predefinedSubtitleType = canonicalType;
	}

	private getCanonicalType(): PredefinedSubtitleType {
		const canonicalType = canonicalizePredefinedSubtitleType(this.predefinedSubtitleType);
		if (this.predefinedSubtitleType !== canonicalType) {
			this.predefinedSubtitleType = canonicalType;
		}
		return canonicalType;
	}

	/**
	 * @param {number} [time] Temps de résolution des styles.
	 * @param {ArabicStyles} [styles] Styles arabes du projet.
	 * @param {ArabicTextFormat} [exportFormat] Format demandé pour l'export SRT ou VTT.
	 * @returns {string} Texte de la formule.
	 */
	override getText(
		time?: number,
		styles: ArabicStyles | undefined = projectOf(this)?.content.videoStyle.getStylesOfTarget(
			'arabic'
		),
		exportFormat?: ArabicTextFormat
	): string {
		if (exportFormat === 'Plain') return super.getText();
		const canonicalType = this.getCanonicalType();
		const basmalaStyle = String(
			styles?.getEffectiveValue('basmala-style', this.id, time) ?? 'current-font'
		);
		if (canonicalType === 'Basmala' && basmalaStyle !== 'current-font') return basmalaStyle;

		const istiadhaStyle = String(
			styles?.getEffectiveValue('istiadha-style', this.id, time) ?? 'current-font'
		);
		if (canonicalType === "Isti'adha" && istiadhaStyle !== 'current-font') return istiadhaStyle;

		const fontFamily = String(styles?.getEffectiveValue('font-family', this.id, time) ?? '');
		const qpcVersion = textQpcVersion(fontFamily, exportFormat);

		if (canonicalType === 'Sadaqa') {
			return qpcVersion ? QPCFontProvider.getSadaqaGlyph() : super.getText();
		}

		// Si on a pas une police avec les caracteres speciaux
		if (!qpcVersion) {
			return super.getText();
		}

		if (canonicalType === 'Basmala') return QPCFontProvider.getBasmalaGlyph(qpcVersion);
		if (canonicalType === "Isti'adha") return QPCFontProvider.getIstiadhahGlyph(qpcVersion);

		// Dans ce cas, on retourne le texte par defaut
		return super.getText();
	}
}

export class CustomClip extends Clip {
	adjustments = $state<ClipFades>({ fadeIn: 500, fadeOut: 500 });
	category: Category | undefined = $state(undefined);

	/**
	 * @param {Category} [category] Apparence et contenu du texte.
	 * @param {number} [startTime] Début en millisecondes.
	 * @param {number} [endTime] Fin en millisecondes.
	 */
	constructor(category?: Category, startTime = 0, endTime = startTime + 3000) {
		super(startTime, endTime, 'Custom Text');
		this.category = category;
	}

	/**
	 * @param {StyleName} styleId Propriété du texte.
	 * @param {Style['value']} value Nouvelle valeur.
	 * @returns {void}
	 */
	setStyle(styleId: StyleName, value: Style['value']): void {
		editDocument(this, 'set custom clip style', () => {
			const style = this.category?.getStyle(styleId);
			if (style) style.value = value;
		});
	}
}

export class CustomTextClip extends CustomClip {
	// Valeurs de piste masquées par une personnalisation locale, une par propriété.
	inheritedStyles = $state<Style[]>([]);
	translationNote = $state.raw<{ edition: string; source: number; original: string }>();
	/** @param {number} time Position en millisecondes.
	 * @returns {'auto' | 'ltr' | 'rtl'} Sens de saisie du texte à cet instant. */
	getTextDirection(time: number): 'auto' | 'ltr' | 'rtl' {
		const direction = this.category
			?.getCompositeStyle()
			?.getCompositeStyle('custom-text-direction')
			?.getValueAt(time);
		return direction === 'ltr' || direction === 'rtl' ? direction : 'auto';
	}

	/** @returns {string} Contenu du texte personnalisé. */
	getText(): string {
		return String(this.category?.getStyle('text')?.value ?? '');
	}
}
