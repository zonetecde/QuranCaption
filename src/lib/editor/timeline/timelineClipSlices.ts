import {
	AssetClip,
	ClipWithTranslation,
	CustomClip,
	PredefinedSubtitleClip,
	SubtitleClip,
	type Clip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { AssetType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { SubtitleSplitService } from '$lib/classes/timeline/tracks/subtitles/SubtitleSplitService';
import { SubtitleContentFactory } from '$lib/classes/timeline/tracks/subtitles/SubtitleContentFactory';
import { WordTiming } from '$lib/core/WordTiming';
import { durationBetweenMs, normalizeTimeMs, timelineMsToSeconds } from '$lib/core/time';
import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
import {
	duplicateSpeechContent,
	splitSpeechContent,
	splitTranscriptTextAtWordBoundary
} from '$lib/services/subtitles/transcript';

/**
 * Change la position absolue sans modifier le contenu calé relativement au clip.
 * @param {Clip} clip Occurrence à repositionner.
 * @param {number} startTime Début en millisecondes.
 * @param {number} endTime Fin en millisecondes.
 * @returns {void}
 */
export function moveClipTo(clip: Clip, startTime: number, endTime: number): void {
	const delta = startTime - clip.startTime;
	if (delta === 0 && clip.endTime === endTime) return;

	if (clip instanceof CustomClip && clip.category?.getStyle('time-ranges')) {
		clip.setStyle(
			'time-ranges',
			clip.getTimedOverlayRanges().map((range) => ({
				startTime: normalizeTimeMs(range.startTime + delta),
				endTime: normalizeTimeMs(range.endTime + delta)
			}))
		);
		const composite = clip.category.getCompositeStyle();
		const styles = [
			...clip.category.styles,
			...(Array.isArray(composite?.value)
				? composite.value.filter(
						(style) => typeof style === 'object' && style && 'keyframes' in style
					)
				: [])
		];
		for (const style of styles) {
			if (!style.keyframes.length) continue;
			style.keyframes = style.keyframes.map((frame) => ({
				...frame,
				time: Math.max(0, normalizeTimeMs(frame.time + delta))
			}));
		}
	}
	clip.startTime = startTime;
	clip.endTime = endTime;
	clip.duration = durationBetweenMs(startTime, endTime);
	if (
		(clip instanceof SpeechClip ||
			clip instanceof SubtitleClip ||
			clip instanceof PredefinedSubtitleClip) &&
		clip.alignmentMetadata
	) {
		const alignment = clip.alignmentMetadata;
		clip.alignmentMetadata = {
			...alignment,
			timeFrom: alignment.timeFrom + timelineMsToSeconds(delta),
			timeTo: alignment.timeTo + timelineMsToSeconds(delta)
		};
	}
}

/**
 * Attribue une nouvelle identité à une copie et à ses portions de discours.
 * @param {Clip} clip Copie détachée.
 * @param {number} id Identifiant destiné au nouveau clip.
 * @returns {void}
 */
export function identifyClipCopy(clip: Clip, id: number): void {
	if (clip.id === id) return;
	clip.id = id;
	if (clip instanceof SpeechClip) Object.assign(clip, duplicateSpeechContent(clip));
	if (clip instanceof CustomClip && clip.category) {
		const prefix = clip.type === 'Custom Text' ? 'custom-text-' : 'custom-image-';
		clip.category.id = prefix + id;
		const composite = clip.category.getCompositeStyle();
		if (composite && clip.type === 'Custom Text')
			composite.id = `custom-text-composite-${id}` as typeof composite.id;
	}
	if (clip instanceof SubtitleClip || clip instanceof SpeechClip) clip.clearVisualMerge();
}

/**
 * Recadre les temps WBW quand le contenu ne peut pas être partagé de façon fiable.
 * @param {Clip} clip Occurrence détachée à recaler.
 * @param {number} startTime Début à conserver en millisecondes.
 * @param {number} endTime Fin à conserver en millisecondes.
 * @param {boolean} needsReview Signaler un contenu qui a dû être gardé en entier.
 * @returns {void}
 */
function retimeClip(clip: Clip, startTime: number, endTime: number, needsReview: boolean): void {
	if (clip instanceof SpeechClip || clip instanceof SubtitleClip) {
		if (clip.startTime !== startTime) clip.setStartTimeSilently(startTime);
		if (clip.endTime !== endTime) clip.setEndTimeSilently(endTime);
		clip.clearVisualMerge();
		if (needsReview && clip.alignmentMetadata) clip.needsWbwTimestampReview = true;
	} else if (clip instanceof CustomClip && clip.category?.getStyle('time-ranges')) {
		clip.setStyle('time-ranges', [
			{ startTime, endTime },
			...clip.getTimedOverlayRanges().slice(1)
		]);
	} else {
		clip.startTime = startTime;
		clip.endTime = endTime;
		clip.duration = durationBetweenMs(startTime, endTime);
		if (clip instanceof PredefinedSubtitleClip && clip.alignmentMetadata) {
			const alignment = clip.alignmentMetadata;
			const timeFrom = timelineMsToSeconds(startTime);
			const timeTo = timelineMsToSeconds(endTime);
			const offset = timeFrom - alignment.timeFrom;
			const length = timeTo - timeFrom;
			clip.alignmentMetadata = {
				...alignment,
				timeFrom,
				timeTo,
				words: alignment.words
					.filter((word) => word.start - offset < length && word.end > offset)
					.map((word) => ({
						...word,
						start: Math.max(0, word.start - offset),
						end: Math.min(length, word.end - offset)
					}))
			};
		}
	}

	if (needsReview && clip instanceof ClipWithTranslation) {
		clip.needsReview = true;
		clip.hasBeenVerified = false;
		for (const translation of Object.values(clip.translations)) {
			if (translation.status !== 'to translate') translation.status = 'to review';
		}
	}
}

/**
 * Prépare la moitié d'un segment Minbar en réutilisant ses portions et ses traductions.
 * @param {SpeechClip} clip Segment d'origine.
 * @param {number} at Borne de coupe en millisecondes.
 * @param {0|1} side Fragment gauche ou droit.
 * @returns {Promise<SpeechClip|null>} Fragment à conserver lorsque les mots sont identifiables.
 */
async function sliceSpeechAt(
	clip: SpeechClip,
	at: number,
	side: 0 | 1
): Promise<SpeechClip | null> {
	const metadata = clip.alignmentMetadata;
	if (!metadata) return null;
	const offset = timelineMsToSeconds(at) - metadata.timeFrom;
	const boundary = metadata.words.findIndex((word) => (word.start + word.end) / 2 > offset);
	if (boundary <= 0) return null;
	const halves = await splitTranscriptTextAtWordBoundary(
		clip.parts,
		boundary,
		metadata.words.length
	);
	if (!halves) return null;

	const result = clip.cloneWithTimes(side ? at : clip.startTime, side ? clip.endTime : at);
	Object.assign(result, splitSpeechContent(clip, halves)[side]);
	const words = side ? metadata.words.slice(boundary) : metadata.words.slice(0, boundary);
	result.alignmentMetadata = {
		...metadata,
		timeFrom: timelineMsToSeconds(result.startTime),
		timeTo: timelineMsToSeconds(result.endTime),
		matchedText: result.text,
		words: normalizeTranscriptWordTimings(
			words.map((word) => ({
				...word,
				start: word.start - (side ? offset : 0),
				end: word.end - (side ? offset : 0)
			})),
			timelineMsToSeconds(result.duration)
		)
	};
	result.clearVisualMerge();
	return result;
}

/**
 * Prépare une coupe de sous-titre à la borne exacte d'un fragment audio.
 * @param {Project} project Projet qui fournit les traductions coraniques.
 * @param {Clip} clip Sous-titre détaché.
 * @param {number} at Borne de coupe en millisecondes.
 * @param {0|1} side Fragment gauche ou droit.
 * @returns {Promise<Clip>} Fragment calé et, si nécessaire, marqué à relire.
 */
async function sliceSubtitleAt(
	project: Project,
	clip: Clip,
	at: number,
	side: 0 | 1
): Promise<Clip> {
	if (clip instanceof SubtitleClip) {
		const boundary = WordTiming.getExactCursorSplitWordIndex(clip, at);
		if (boundary !== null && boundary < clip.endWordIndex) {
			const properties = project.content.projectTranslation.prepareClipTranslations();
			const halves = await SubtitleSplitService.prepareWordBoundary({
				clip,
				splitTimeMs: at,
				leftEndWordIndex: boundary,
				resolveProperties: (verse, first, last, surah) =>
					SubtitleContentFactory.getProperties(verse, first, last, surah, properties)
			});
			if (halves) {
				const result = side ? halves.right : halves.left;
				for (const [edition, translation] of Object.entries(clip.translations)) {
					if (
						translation.status === 'to translate' ||
						result.translations[edition]?.status === 'to review'
					)
						continue;
					result.translations[edition] = translation.clone();
					result.translations[edition].status = 'to review';
				}
				const offset = result.startWordIndex - clip.startWordIndex;
				const last = result.endWordIndex - clip.startWordIndex;
				for (const translation of Object.values(result.translations)) {
					if (!(translation instanceof VerseTranslation)) continue;
					translation.wbwRanges = translation.wbwRanges
						.filter((range) => range.arabicWordIndex >= offset && range.arabicWordIndex <= last)
						.map((range) => ({ ...range, arabicWordIndex: range.arabicWordIndex - offset }));
				}
				result.arabicInlineStyleRuns = clip.arabicInlineStyleRuns
					.filter((run) => run.startWordIndex <= last && run.endWordIndex >= offset)
					.map((run) => ({
						...run,
						startWordIndex: Math.max(0, run.startWordIndex - offset),
						endWordIndex: Math.min(last, run.endWordIndex) - offset
					}));
				return result;
			}
		}
	} else if (clip instanceof SpeechClip) {
		const result = await sliceSpeechAt(clip, at, side);
		if (result) return result;
	}
	retimeClip(clip, side ? at : clip.startTime, side ? clip.endTime : at, true);
	return clip;
}

/**
 * Construit un fragment détaché à partir de la plage de montage retenue.
 * @param {Project} project Projet propriétaire.
 * @param {Clip} original Clip source.
 * @param {number} id Identifiant du fragment.
 * @param {number} startTime Début du fragment en millisecondes.
 * @param {number} endTime Fin du fragment en millisecondes.
 * @returns {Promise<Clip>} Fragment à présenter à l'historique.
 */
export async function sliceTimelineClip(
	project: Project,
	original: Clip,
	id: number,
	startTime: number,
	endTime: number
): Promise<Clip> {
	let result = original.clone();
	if (result instanceof AssetClip) {
		result.retimeKeys(startTime - original.startTime);
		const asset = project.content.getAssetById(result.assetId);
		if (asset?.type !== AssetType.Image) {
			result.sourceStartTime = normalizeTimeMs(
				result.sourceStartTime + startTime - original.startTime
			);
		}
		result.loopUntilAudioEnd = false;
	} else if (result instanceof ClipWithTranslation) {
		if (startTime > result.startTime) result = await sliceSubtitleAt(project, result, startTime, 1);
		if (endTime < result.endTime) result = await sliceSubtitleAt(project, result, endTime, 0);
	}
	// Les deux moitiés préparées peuvent partager des propriétés d'édition mais pas leur identité.
	result.id = original.id;
	identifyClipCopy(result, id);
	retimeClip(result, startTime, endTime, false);
	if (
		result instanceof CustomClip &&
		id !== original.id &&
		result.category?.getStyle('time-ranges')
	)
		result.setStyle('time-ranges', [{ startTime, endTime }]);
	return result;
}
