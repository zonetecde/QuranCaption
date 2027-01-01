import { wordIndexInVerse } from '$lib/core/quran';
import { wordTimeMs, timelineMsToSeconds, durationMs, toSeconds } from '$lib/core/time';
import { editDocument, getProjectSession, projectOf } from '$lib/editor/session/projectSession';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import { TrackType } from '../../enums.js';
import {
	PredefinedSubtitleClip,
	SubtitleClip,
	type PredefinedSubtitleType
} from '../clips/Clip.svelte.js';
import { SubtitleContentFactory } from './subtitles/SubtitleContentFactory.js';
import { SubtitleSplitTrack } from './SubtitleSplitTrack.svelte.js';
import { Quran } from '../../quran/Quran.js';
import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import {
	cancelWbwRealign,
	preserveShiftedWordTimings
} from '$lib/services/segmentation/auto-realign.svelte';

export class SubtitleTrack extends SubtitleSplitTrack {
	/** Initialise la piste dédiée aux sous-titres. */
	constructor() {
		super(TrackType.Subtitle);
	}

	/**
	 * Prépare un transfert de mots entre deux segments consécutifs du même verset.
	 * @param {number} clipId Sous-titre dont le bord est déplacé.
	 * @param {'start' | 'end'} edge Bord manipulé.
	 * @returns {((timeMs: number | null) => Promise<boolean>) | null} Redimensionnement annulable ; null annule les mises à jour en attente.
	 */
	createWordBoundaryResize(
		clipId: number,
		edge: 'start' | 'end'
	): ((timeMs: number | null) => Promise<boolean>) | null {
		const index = this.clips.findIndex((clip) => clip.id === clipId);
		if (this.isLocked() || index === -1) return null;
		const leftIndex = edge === 'start' ? index - 1 : index;
		const left = this.clips[leftIndex];
		const right = this.clips[leftIndex + 1];
		if (
			!(left instanceof SubtitleClip) ||
			!(right instanceof SubtitleClip) ||
			right.startTime - left.endTime > 1 ||
			left.surah !== right.surah ||
			left.verse !== right.verse ||
			left.endWordIndex + 1 !== right.startWordIndex ||
			!right.alignmentMetadata?.words.length
		)
			return null;

		const project = projectOf(this);
		if (project?.kind !== 'recitation' || project.content.timeline.getRecitationTrack() !== this)
			return null;
		const dragging = getProjectSession(project).history.inTransaction;
		// Les instantanés permettent de revenir en arrière sans dégrader les timestamps.
		const originals = [left, right].map((clip) =>
			clip.cloneWithTimes(clip.startTime, clip.endTime)
		);
		const candidates = [{ time: left.endTime, offset: 0 }];
		for (const [side, original] of originals.entries()) {
			const metadata = original.alignmentMetadata;
			if (!metadata) continue;
			if (
				metadata.words.length !== original.endWordIndex - original.startWordIndex + 1 ||
				metadata.words.some(
					(word, i) =>
						word.location !==
							`${original.surah}:${original.verse}:${original.startWordIndex + i + 1}` ||
						!Number.isFinite(word.start) ||
						!Number.isFinite(word.end) ||
						word.end <= word.start ||
						word.start < 0 ||
						word.start < (metadata.words[i - 1]?.end ?? 0)
				)
			)
				return null;
			for (let i = 0; i < metadata.words.length - 1; i++) {
				const time = Math.round(wordTimeMs(metadata.timeFrom, metadata.words[i].end)) - 1;
				if (time - left.startTime < 100 || right.endTime - time - 1 < 100) continue;
				candidates.push({ time, offset: side === 0 ? i + 1 - metadata.words.length : i + 1 });
			}
		}
		let revision = 0;
		let appliedOffset = 0;
		cancelWbwRealign([left, right]);

		/**
		 * Déplace la frontière au mot le plus proche et actualise le contenu Quran et son alignement.
		 * @param {number | null} timeMs Position demandée, ou null pour annuler les mises à jour en attente.
		 * @returns {Promise<boolean>} Vrai si la répartition a changé.
		 */
		return async (timeMs: number | null): Promise<boolean> => {
			const currentRevision = ++revision;
			if (timeMs === null || !Number.isFinite(timeMs)) return false;
			const target = timeMs - (edge === 'start' ? 1 : 0);
			const candidate = candidates.reduce((best, item) =>
				Math.abs(item.time - target) < Math.abs(best.time - target) ? item : best
			);
			if (candidate.offset === appliedOffset) return false;
			const lastLeftWord = originals[0].endWordIndex + candidate.offset;
			const ranges = [
				[originals[0].startWordIndex, lastLeftWord],
				[lastLeftWord + 1, originals[1].endWordIndex]
			];
			const edit = this.prepareEdit('resize subtitle with words', project, true);
			if (!edit.isCurrent()) return false;
			const verse = await Quran.getVerse(left.surah, left.verse).catch(() => null);
			if (!verse || !edit.isCurrent() || currentRevision !== revision) return false;
			const properties =
				candidate.offset === 0
					? originals
					: await Promise.all(
							ranges.map(([start, end]) => edit.resolveProperties(verse, start, end, left.surah))
						).catch(() => null);
			if (
				!properties ||
				currentRevision !== revision ||
				this.clips[leftIndex] !== left ||
				this.clips[leftIndex + 1] !== right
			)
				return false;

			const absoluteWords = originals.flatMap((original) =>
				(original.alignmentMetadata?.words ?? []).map((word) => ({
					...word,
					start: word.start + original.alignmentMetadata!.timeFrom,
					end: word.end + original.alignmentMetadata!.timeFrom
				}))
			);
			return edit.apply(() => {
				left.setEndTime(candidate.time);
				right.setStartTime(candidate.offset === 0 ? originals[1].startTime : candidate.time + 1);
				for (const [side, clip] of [left, right].entries()) {
					if (!dragging) retimeSubtitleStyles(clip);
					const [start, end] = ranges[side];
					clip.startWordIndex = start;
					clip.endWordIndex = end;
					clip.text =
						candidate.offset === 0
							? originals[side].text
							: verse.getArabicTextBetweenTwoIndexes(start, end);
					clip.wbwTranslation =
						candidate.offset === 0
							? originals[side].wbwTranslation
							: verse.getWordByWordTranslationBetweenTwoIndexes(start, end);
					clip.isFullVerse = properties[side].isFullVerse;
					clip.isLastWordsOfVerse = properties[side].isLastWordsOfVerse;
					clip.translations = properties[side].translations;
					if (candidate.offset === 0) {
						clip.arabicInlineStyleRuns = originals[side].arabicInlineStyleRuns;
						clip.wordLinks = originals[side].wordLinks;
						clip.madd = originals[side].madd;
						clip.alignmentMetadata = originals[side].alignmentMetadata;
						clip.wbwTimestampsManuallyEdited = originals[side].wbwTimestampsManuallyEdited;
						continue;
					}
					SubtitleContentFactory.retainWords(clip, originals[side], originals[1 - side]);
					const words = absoluteWords.filter((word) => {
						const index = wordIndexInVerse(word.location, clip.surah, clip.verse);
						return index !== null && index >= start && index <= end;
					});
					const metadata = originals[side].alignmentMetadata;
					if (!metadata) clip.wordLinks = undefined;
					const donor = originals[candidate.offset > 0 ? 1 : 0];
					clip.wbwTimestampsManuallyEdited =
						originals[side].wbwTimestampsManuallyEdited ||
						(!!metadata && donor.wbwTimestampsManuallyEdited);
					clip.alignmentMetadata = metadata
						? {
								...metadata,
								refFrom: `${clip.surah}:${clip.verse}:${start + 1}`,
								refTo: `${clip.surah}:${clip.verse}:${end + 1}`,
								matchedText: clip.text,
								timeFrom: timelineMsToSeconds(clip.startTime),
								timeTo: timelineMsToSeconds(clip.endTime),
								words: words.map((word, i) => ({
									...word,
									start:
										i === 0 && !clip.wbwTimestampsManuallyEdited
											? 0
											: Math.max(0, word.start - timelineMsToSeconds(clip.startTime)),
									end:
										i === words.length - 1 && !clip.wbwTimestampsManuallyEdited
											? toSeconds(durationMs(clip.duration))
											: Math.min(
													toSeconds(durationMs(clip.duration)),
													word.end - timelineMsToSeconds(clip.startTime)
												)
								}))
							}
						: null;
				}
				appliedOffset = candidate.offset;
				preserveShiftedWordTimings(
					project,
					[left, right].filter((c) => c.alignmentMetadata?.words.length)
				);
				refreshSegmentationContextFromTrack(true, project);
				project.detail.updateVideoDetailAttributes(project.content.timeline);
			});
		};
	}

	/**
	 * Retourne la sourate actuellement lue à la position du curseur (pour l'affiche du nom de la
	 * sourate sur la vidéo)
	 * @param {number} cursorPos Position à inspecter en millisecondes.
	 * @returns {number} Numéro de la sourate active.
	 */
	getCurrentSurah(cursorPos: number): number {
		return this.getContextSubtitle(cursorPos)?.surah ?? -1;
	}

	/**
	 * Conserve le dernier verset dans les silences et les formules, ou le premier avant la récitation.
	 * @param {number} cursorPos Position du curseur en millisecondes.
	 * @returns {SubtitleClip | undefined} Sous-titre de référence des superpositions.
	 */
	getContextSubtitle(cursorPos: number): SubtitleClip | undefined {
		let previous: SubtitleClip | undefined;
		for (const clip of this.clips) {
			if (clip.startTime > cursorPos && previous) break;
			if (!(clip instanceof SubtitleClip) || clip.endTime <= clip.startTime) continue;
			if (cursorPos < clip.endTime) return clip;
			previous = clip;
		}
		return previous;
	}

	/**
	 * Ajoute un sous-titre prédéfini jusqu'à la position courante du curseur.
	 * @param {PredefinedSubtitleType} type Type de sous-titre prédéfini à créer.
	 * @param {number} endTime Fin du segment en ms.
	 * @param {number} [requestedStart] Début explicitement marqué en millisecondes.
	 * @returns {boolean} `true` lorsque le clip a été ajouté.
	 */
	addPredefinedSubtitle(
		type: PredefinedSubtitleType,
		endTime: number,
		requestedStart?: number
	): boolean {
		const startTime = this.getSubtitleInsertionStart(endTime, requestedStart);
		if (startTime === null) return false;
		return editDocument(this, 'add predefined subtitle', () => {
			const project = projectOf(this);
			const clip = new PredefinedSubtitleClip(
				startTime,
				endTime,
				type,
				'',
				false,
				null,
				project?.content.projectTranslation
			);
			project?.content.timeline.bindNewSubtitles([clip]);
			this.insertSubtitleClip(clip);

			return true;
		});
	}
}

export type { VisualMergeGroup, VisualMergeSelection } from './SubtitleVisualMergeTrack.svelte.js';
