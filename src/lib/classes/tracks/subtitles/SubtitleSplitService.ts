import { WordTiming } from '$lib/core/WordTiming';
import { splitClip } from '$lib/core/tracks';
import {
	type Clip,
	type ClipWithTranslation,
	PredefinedSubtitleClip,
	SilenceClip,
	SubtitleClip
} from '../../Clip.svelte.js';
import { Quran } from '../../Quran.js';
import { Translation } from '../../Translation.svelte.js';
import {
	SubtitleContentFactory,
	type SubtitlePropertiesResolver
} from './SubtitleContentFactory.js';

type WordBoundarySplitRequest = {
	clips: Clip[];
	clipIndex: number;
	clip: SubtitleClip;
	splitTimeMs: number;
	leftEndWordIndex: number;
	resolveProperties: SubtitlePropertiesResolver;
	apply: (commit: () => void) => boolean;
};

/** Regroupe les règles métier propres au découpage des sous-titres. */
export class SubtitleSplitService {
	/**
	 * Conserve les traductions du parent sur chaque moitié en demandant leur vérification.
	 * @param {ClipWithTranslation['translations']} translations Traductions avant la coupe.
	 * @param {ClipWithTranslation[]} clips Sous-titres issus de la coupe.
	 * @returns {void}
	 */
	static inheritTranslations(
		translations: ClipWithTranslation['translations'],
		clips: ClipWithTranslation[]
	): void {
		for (const [edition, translation] of Object.entries(translations)) {
			if (!translation.isStatusComplete() && translation.status !== 'to review') continue;
			for (const clip of clips) {
				const inherited = translation.clone();
				inherited.status = 'to review';
				clip.translations[edition] = inherited;
			}
		}
	}

	/**
	 * Coupe un clip Quran en conservant ses plages de mots et timestamps WBW.
	 * @param {WordBoundarySplitRequest} request Données nécessaires à la coupe.
	 * @returns {Promise<boolean>} `true` lorsque la coupe a été appliquée.
	 */
	static async splitAtWordBoundary(request: WordBoundarySplitRequest): Promise<boolean> {
		const { clip, splitTimeMs, leftEndWordIndex } = request;
		const metadata = clip.alignmentMetadata;
		if (!metadata) return false;
		if (leftEndWordIndex < clip.startWordIndex || leftEndWordIndex >= clip.endWordIndex) {
			return false;
		}

		const verse = await Quran.getVerse(clip.surah, clip.verse);
		if (!verse) return false;
		const originalEndTime = clip.endTime;
		const originalStartTime = clip.startTime;
		const originalStartWordIndex = clip.startWordIndex;
		const originalEndWordIndex = clip.endWordIndex;
		const rightStartWordIndex = leftEndWordIndex + 1;
		const originalTranslations = clip.translations;
		const rightClip = clip.cloneWithTimes(splitTimeMs, originalEndTime);

		const left = clip.cloneWithTimes(originalStartTime, splitTimeMs);
		await SubtitleContentFactory.hydrateClip(
			left,
			verse,
			originalStartWordIndex,
			leftEndWordIndex,
			request.resolveProperties
		);
		await SubtitleContentFactory.hydrateClip(
			rightClip,
			verse,
			rightStartWordIndex,
			originalEndWordIndex,
			request.resolveProperties
		);
		this.inheritTranslations(originalTranslations, [left, rightClip]);

		left.alignmentMetadata = WordTiming.buildAlignmentMetadata(
			metadata,
			verse,
			clip.surah,
			clip.verse,
			originalStartWordIndex,
			leftEndWordIndex,
			0,
			originalStartTime / 1000,
			splitTimeMs / 1000
		);
		rightClip.alignmentMetadata = WordTiming.buildAlignmentMetadata(
			metadata,
			verse,
			rightClip.surah,
			rightClip.verse,
			rightStartWordIndex,
			originalEndWordIndex,
			splitTimeMs / 1000 - metadata.timeFrom,
			splitTimeMs / 1000,
			originalEndTime / 1000
		);
		return request.apply(() => {
			splitClip(request.clips, request.clipIndex, rightClip);
			clip.endWordIndex = left.endWordIndex;
			clip.text = left.text;
			clip.wbwTranslation = left.wbwTranslation;
			clip.isFullVerse = left.isFullVerse;
			clip.isLastWordsOfVerse = left.isLastWordsOfVerse;
			clip.translations = left.translations;
			clip.clearArabicInlineStyles();
			clip.alignmentMetadata = left.alignmentMetadata;
			rightClip.visualMergeGroupId = null;
			rightClip.visualMergeMode = null;
			this.markAsManualEdit(clip);
			this.markAsManualEdit(rightClip);
		});
	}

	/**
	 * Clone un clip non aligné pour la partie droite d'une coupe simple.
	 * @param {SubtitleClip | PredefinedSubtitleClip | SilenceClip} clip Clip source.
	 * @param {number} splitTime Début du nouveau clip.
	 * @param {number} originalEndTime Fin du clip source avant la coupe.
	 * @returns {SubtitleClip | PredefinedSubtitleClip | SilenceClip} Partie droite clonée.
	 */
	static cloneRightClip(
		clip: SubtitleClip | PredefinedSubtitleClip | SilenceClip,
		splitTime: number,
		originalEndTime: number
	): SubtitleClip | PredefinedSubtitleClip | SilenceClip {
		if (clip instanceof SubtitleClip) return clip.cloneWithTimes(splitTime, originalEndTime);
		if (clip instanceof SilenceClip) return new SilenceClip(splitTime, originalEndTime);

		const clone = new PredefinedSubtitleClip(
			splitTime,
			originalEndTime,
			clip.predefinedSubtitleType,
			clip.text,
			clip.comeFromIA,
			clip.confidence
		);
		const translations: Record<string, Translation> = {};
		for (const [key, translation] of Object.entries(clip.translations || {})) {
			translations[key] = translation.clone();
		}
		clone.translations = translations;
		clone.associatedImagePath = clip.associatedImagePath;
		return clone;
	}

	/**
	 * Applique les indicateurs d'édition manuelle sans supprimer les timestamps WBW.
	 * @param {SubtitleClip | PredefinedSubtitleClip} clip Clip à marquer.
	 * @returns {void}
	 */
	static markAsManualEdit(clip: SubtitleClip | PredefinedSubtitleClip): void {
		clip.comeFromIA = false;
		clip.confidence = null;
		clip.needsReview = false;
		clip.needsCoverageReview = false;
		clip.needsLongReview = false;
		clip.hasBeenVerified = false;
	}
}
