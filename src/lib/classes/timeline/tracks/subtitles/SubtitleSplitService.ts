import { timelineMsToSeconds } from '$lib/core/time';
import { sliceWordRuns } from '$lib/core/speechParts';
import { projectOf } from '$lib/editor/session/projectSession';
import { preserveShiftedWordTimings } from '$lib/services/segmentation/auto-realign.svelte';
import { WordTiming } from '$lib/core/WordTiming';
import { splitClip } from '$lib/core/tracks';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import {
	type Clip,
	type ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from '../../clips/Clip.svelte.js';
import { Quran } from '../../../quran/Quran.js';
import { Translation } from '../../../translations/Translation.svelte.js';
import {
	SubtitleContentFactory,
	type SubtitlePropertiesResolver
} from './SubtitleContentFactory.js';

type WordBoundarySplitRequest = {
	clip: SubtitleClip;
	splitTimeMs: number;
	rightStartMs?: number;
	leftEndWordIndex: number;
	resolveProperties: SubtitlePropertiesResolver;
};

export type PreparedSplit = { left: SubtitleClip; right: SubtitleClip };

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
	 * Prépare les deux moitiés d’un clip Quran sans modifier la piste.
	 * @param {WordBoundarySplitRequest} request Données nécessaires à la coupe.
	 * @returns {Promise<PreparedSplit | null>} Moitiés détachées avec leurs timestamps WBW.
	 */
	static async prepareWordBoundary(
		request: WordBoundarySplitRequest
	): Promise<PreparedSplit | null> {
		const { clip, splitTimeMs, rightStartMs = splitTimeMs, leftEndWordIndex } = request;
		const metadata = clip.alignmentMetadata;
		if (!metadata) return null;
		if (leftEndWordIndex < clip.startWordIndex || leftEndWordIndex >= clip.endWordIndex) {
			return null;
		}
		if (WordTiming.shared(metadata.words, leftEndWordIndex - clip.startWordIndex, clip))
			return null;

		const verse = await Quran.getVerse(clip.surah, clip.verse);
		if (!verse) return null;
		const originalEndTime = clip.endTime;
		const originalStartTime = clip.startTime;
		const originalStartWordIndex = clip.startWordIndex;
		const originalEndWordIndex = clip.endWordIndex;
		const rightStartWordIndex = leftEndWordIndex + 1;
		const rightClip = clip.cloneWithTimes(rightStartMs, originalEndTime);

		const left = clip.cloneWithTimes(originalStartTime, splitTimeMs);
		// Les filtres de subdivision identifient la partie gauche par l'identifiant d'origine.
		left.id = clip.id;
		left.clearVisualMerge();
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
		SubtitleContentFactory.retainWords(left, clip);
		SubtitleContentFactory.retainWords(rightClip, clip);

		left.alignmentMetadata = WordTiming.buildAlignmentMetadata(
			metadata,
			verse,
			clip.surah,
			clip.verse,
			originalStartWordIndex,
			leftEndWordIndex,
			0,
			timelineMsToSeconds(originalStartTime),
			timelineMsToSeconds(splitTimeMs),
			clip.wbwTimestampsManuallyEdited,
			clip
		);
		rightClip.alignmentMetadata = WordTiming.buildAlignmentMetadata(
			metadata,
			verse,
			rightClip.surah,
			rightClip.verse,
			rightStartWordIndex,
			originalEndWordIndex,
			timelineMsToSeconds(rightStartMs) - metadata.timeFrom,
			timelineMsToSeconds(rightStartMs),
			timelineMsToSeconds(originalEndTime),
			clip.wbwTimestampsManuallyEdited,
			clip
		);
		rightClip.clearVisualMerge();
		return { left, right: rightClip };
	}

	/**
	 * Insère la partie droite tout en préservant l’instance d’origine à gauche.
	 * @param {Clip[]} clips Piste validée par l'appelant.
	 * @param {SubtitleClip} clip Source de la coupe.
	 * @param {PreparedSplit} split Moitiés préparées.
	 * @param {boolean} manual Indique une coupe manuelle.
	 * @returns {void}
	 */
	static applyWordBoundary(
		clips: Clip[],
		clip: SubtitleClip,
		split: PreparedSplit,
		manual = false
	): void {
		const { left, right } = split;
		right.audioClipId = clip.audioClipId;
		splitClip(clips, clips.indexOf(clip), right, left.endTime);
		retimeSubtitleStyles(clip, 0, right);
		SubtitleContentFactory.applyContent(clip, left);
		clip.alignmentMetadata = left.alignmentMetadata;
		const project = projectOf(clip);
		if (project && clip.alignmentMetadata?.words.length)
			preserveShiftedWordTimings(project, [clip]);
		if (manual) {
			this.markAsManualEdit(clip);
			this.markAsManualEdit(right);
		}
	}

	/**
	 * Clone un clip non aligné pour la partie droite d'une coupe simple.
	 * @param {SubtitleClip | PredefinedSubtitleClip} clip Clip source.
	 * @param {number} splitTime Début du nouveau clip.
	 * @param {number} originalEndTime Fin du clip source avant la coupe.
	 * @returns {SubtitleClip | PredefinedSubtitleClip} Partie droite clonée.
	 */
	static cloneRightClip(
		clip: SubtitleClip | PredefinedSubtitleClip,
		splitTime: number,
		originalEndTime: number
	): SubtitleClip | PredefinedSubtitleClip {
		if (clip instanceof SubtitleClip) return clip.cloneWithTimes(splitTime, originalEndTime);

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
		clone.arabicInlineStyleRuns = sliceWordRuns(clip.arabicInlineStyleRuns, 0, Infinity);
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
