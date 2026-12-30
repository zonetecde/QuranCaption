import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { getProjectSubtitleClips } from '$lib/editor/translations/translationEdits';
import { durationBetween, timelineMs, timelineMsToSeconds, toSeconds } from '$lib/core/time';
import { validQuranAlignment } from '$lib/core/quran';

import type { Project } from '$lib/classes/project/Project';
import { projectReading, segmentationReading } from './riwayah';
import { invalidTimings } from './quality';
import { detectCoverageGapIndices } from './verse-ref';
import { projectTask } from '$lib/services/providers/projectTask';
import { isNonHafsRiwayah } from '../quran/RiwayahProvider';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { LocalModel, SegmentationSegment, SegmentationWordTimestamp } from './types';
import { enrichSegmentationResponseWithWordTimestamps } from './enrichment';
import {
	mixDigest,
	buildSubtitleAlignmentMetadata,
	closeWordGaps,
	refreshSegmentationContextFromTrack
} from './context';
import {
	alignLocalWords,
	localWordTimingReady,
	supportsLocalWordTiming
} from './local-word-timing';
import {
	getProjectSession,
	projectOf,
	editorSignal,
	projectChanged
} from '$lib/editor/session/projectSession';

export type WbwTimestampClip = SubtitleClip | PredefinedSubtitleClip;
/** Vérifie le contexte QUD avant le contrôle asynchrone du mixage.
 * @param {Project} project Document source.
 * @param {WbwTimestampClip} clip Passage ciblé.
 * @returns {boolean} Session utilisable pour cette lecture, sous réserve du mixage.
 */
export function hasCloudTimingSession(project: Project, clip: WbwTimestampClip): boolean {
	const { source, audioId, mix, riwayah } = project.content.segmentationContext;
	if (source !== 'api' || !audioId || !mix || clip.alignmentMetadata?.source === 'local')
		return false;
	const reading = segmentationReading(project, clip);
	return !!reading && (!riwayah || riwayah === reading);
}

type TimingRun = {
	localModel?: LocalModel;
	localOnly?: boolean;
	prepareLocal?: () => Promise<boolean>;
	signal?: AbortSignal;
	shouldCommit?: (clip: WbwTimestampClip) => boolean;
	allowLocal?: () => boolean;
	replaceManual?: boolean;
	onApplied?: (clip: SubtitleClip) => void;
};

/**
 * Capture les champs dont dépend un calcul de timings.
 * @param {WbwTimestampClip} clip Segment cible.
 * @returns {string} Identité de l'extrait et des mots attendus.
 */
export function wordTimingKey(clip: WbwTimestampClip): string {
	const words =
		clip instanceof SubtitleClip
			? [clip.surah, clip.verse, clip.startWordIndex, clip.endWordIndex]
			: [clip.predefinedSubtitleType];
	return [clip.startTime, clip.endTime, clip.audioClipId, ...words].join(':');
}

/** Écarte la bande d'un contrôle terminé avant de signaler un nouveau motif.
 * @param {WbwTimestampClip} clip Passage dont les alertes actives doivent rester intactes.
 * @returns {void} Réinitialise seulement une vérification terminée.
 */
function reopenReview(clip: WbwTimestampClip): void {
	if (!clip.hasBeenVerified) return;
	clip.needsReview = false;
	clip.needsCoverageReview = false;
	clip.needsLongReview = false;
	clip.hasBeenVerified = false;
}

/**
 * Indique si un clip peut recevoir des timestamps mot à mot.
 *
 * @param {unknown} clip Clip à inspecter.
 * @returns {boolean} `true` pour un sous-titre Quran ou une Basmala/Isti'adha prédéfinie.
 */
export function isWbwTimestampClip(clip: unknown): clip is WbwTimestampClip {
	return (
		clip instanceof SubtitleClip ||
		(clip instanceof PredefinedSubtitleClip &&
			(clip.predefinedSubtitleType === 'Basmala' || clip.predefinedSubtitleType === "Isti'adha"))
	);
}

/**
 * Compte le nombre de mots Quran couverts par un sous-titre.
 *
 * @param {SubtitleClip} clip Sous-titre Quran à mesurer.
 * @returns {number} Nombre de mots dans la plage du clip.
 */
export function getSubtitleClipWordCount(clip: SubtitleClip): number {
	return Math.max(0, clip.endWordIndex - clip.startWordIndex + 1);
}

/**
 * Retourne les segments Quran considérés comme longs pour un seuil donné.
 *
 * @param {number} minWords Seuil minimal de mots.
 * @returns {SubtitleClip[]} Liste triée des sous-titres trop longs.
 * @param {Project} project Projet de récitation cible.
 */
export function getLongSubtitleClips(
	project: Project,
	minWords: number,
	maxWords: number
): SubtitleClip[] {
	const lowerBound = Math.max(1, Math.min(minWords, maxWords));
	const upperBound = Math.max(lowerBound, Math.max(minWords, maxWords));

	return getProjectSubtitleClips(project)
		.filter((clip) => {
			const wordCount = getSubtitleClipWordCount(clip);
			return wordCount >= lowerBound && wordCount <= upperBound;
		})
		.sort((left, right) => left.startTime - right.startTime);
}

/**
 * Marque les passages qui encadrent des mots ou versets manquants, comme après la segmentation.
 * @param {Project} project Projet de récitation à vérifier.
 * @returns {Promise<number | null>} Nombre de passages concernés, ou null si le projet a changé.
 */
export async function markCoverageGapsForReview(project: Project): Promise<number | null> {
	const track = project.content.timeline.getSubtitleTrack();
	if (track.isLocked()) return null;
	const valid = projectTask(project);
	const clips = getProjectSubtitleClips(project).sort((a, b) => a.startTime - b.startTime);
	const gaps = await detectCoverageGapIndices(
		clips.map((clip) => ({
			ref_from: [clip.surah, clip.verse, clip.startWordIndex + 1].join(':'),
			ref_to: [clip.surah, clip.verse, clip.endWordIndex + 1].join(':')
		}))
	);
	if (!valid() || track.isLocked()) return null;
	if (!gaps.size) return 0;
	return getProjectSession(project).history.track('review subtitles', () => {
		for (const index of gaps) {
			reopenReview(clips[index]);
			clips[index].needsCoverageReview = true;
		}
		return gaps.size;
	});
}

/**
 * Marque ou démarque les segments trop longs selon le seuil courant.
 *
 * @param {number} minWords Seuil minimal de mots.
 * @returns {number} Nombre de segments marqués.
 * @param {Project} project Projet de récitation cible.
 */
export function markLongSegmentsForReview(
	project: Project,
	minWords: number,
	maxWords: number
): number {
	if (project.content.timeline.getSubtitleTrack().isLocked()) return 0;
	return getProjectSession(project).history.track('review subtitles', () => {
		const lowerBound = Math.max(1, Math.min(minWords, maxWords));
		const upperBound = Math.max(lowerBound, Math.max(minWords, maxWords));
		let markedCount = 0;

		for (const clip of getProjectSubtitleClips(project)) {
			const wordCount = getSubtitleClipWordCount(clip);
			const isLong = wordCount >= lowerBound && wordCount <= upperBound;

			if (!isLong) {
				clip.needsLongReview = false;
				continue;
			}

			reopenReview(clip);
			clip.needsLongReview = true;
			markedCount += 1;
		}

		return markedCount;
	});
}

/**
 * Efface tous les marquages "too long" (rose).
 * @param {Project} project Projet de récitation cible.
 */
export function clearLongSegmentsReview(project: Project): void {
	if (project.content.timeline.getSubtitleTrack().isLocked()) return;
	return getProjectSession(project).history.track('review subtitles', () => {
		for (const clip of getProjectSubtitleClips(project)) {
			clip.needsLongReview = false;
		}
	});
}

/**
 * Évalue le chevauchement avec la lecture active sans réécrire les alertes du projet.
 * @param {Project} project Projet affiché.
 * @param {WbwTimestampClip | SpeechClip} clip Sous-titre affiché.
 * @returns {boolean} Repères absents ou alerte non expliquée par la correspondance des mots.
 */
export function needsWordTiming(project: Project, clip: WbwTimestampClip | SpeechClip): boolean {
	if (!clip.alignmentMetadata?.words.length) return true;
	if (!clip.needsWbwTimestampReview) return false;
	if (!(clip instanceof SubtitleClip)) return true;
	const reading = projectReading(project, clip);
	if (!isNonHafsRiwayah(reading)) return true;
	const { timeFrom, timeTo, words } = clip.alignmentMetadata;
	const segment = {
		time_from: timeFrom,
		time_to: timeTo,
		words,
		ref_from: [clip.surah, clip.verse, clip.startWordIndex + 1].join(':'),
		ref_to: [clip.surah, clip.verse, clip.endWordIndex + 1].join(':')
	};
	// Une alerte sans chevauchement (redécoupage, recalage échoué…) reste à vérifier.
	return !invalidTimings(segment) || invalidTimings({ ...segment, mappedReading: reading });
}

/**
 * Retourne les segments Quran qui n'ont pas encore de timestamps WBW.
 *
 * @returns {WbwTimestampClip[]} Liste triée des sous-titres sans timestamps WBW.
 * @param {Project} project Projet de récitation cible.
 */
export function getSubtitleClipsWithoutWbwTimestamps(project: Project): WbwTimestampClip[] {
	return project.content.timeline
		.getRecitationTrack()
		.clips.filter(isWbwTimestampClip)
		.filter(
			(clip) =>
				!(clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited) &&
				needsWordTiming(project, clip)
		)
		.sort((left, right) => left.startTime - right.startTime);
}

/** Marge (s) tolérée entre les bornes d'alignement stockées et celles du clip. */
const ALIGNMENT_BOUNDS_TOLERANCE_S = 1;

/**
 * Bornes audio (s) à retimer pour un clip : celles de l'alignement d'origine si elles
 * tiennent encore dans le clip, sinon celles du clip (audio remplacé, clip déplacé ou
 * raccourci depuis l'alignement).
 *
 * @param {WbwTimestampClip} clip Clip à retimer.
 * @returns {{ from: number; to: number }} Début et fin en secondes sur la timeline.
 */
function getClipTimingBoundsS(clip: WbwTimestampClip): { from: number; to: number } {
	const clipFrom = timelineMsToSeconds(clip.startTime);
	const clipTo = timelineMsToSeconds(clip.endTime);
	const meta = clip.alignmentMetadata;
	if (
		meta &&
		meta.timeFrom >= clipFrom - ALIGNMENT_BOUNDS_TOLERANCE_S &&
		meta.timeTo <= clipTo + ALIGNMENT_BOUNDS_TOLERANCE_S &&
		meta.timeFrom < meta.timeTo
	) {
		return { from: meta.timeFrom, to: meta.timeTo };
	}
	return { from: clipFrom, to: clipTo };
}

/**
 * Recalcule les mots en réutilisant la session distante du montage.
 * @param {LocalModel} [localModel] Moteur des extraits restants.
 * @param {Project} project Projet de récitation cible.
 * @returns {Promise<{ enriched: number; total: number }>} Nombre de clips enrichis et total ciblé.
 */
export async function computeMissingWbwTimestamps(
	project: Project,
	localModel?: LocalModel
): Promise<{ enriched: number; total: number }> {
	return computeWbwTimestampsForClips(getSubtitleClipsWithoutWbwTimestamps(project), {
		localModel
	});
}

/**
 * Réutilise une session QUD correspondant au mix, puis calcule hors ligne les clips restants.
 * @param {WbwTimestampClip[]} clips Passages demandés.
 * @param {TimingRun} opts Annulation, préférences et garde de l'éditeur.
 * @returns {Promise<{ enriched: number; total: number }>} Nombre de clips enrichis.
 */
export async function computeWbwTimestampsForClips(
	clips: WbwTimestampClip[],
	opts: TimingRun = {}
): Promise<{ enriched: number; total: number }> {
	const total = clips.length;
	const project = clips.length ? projectOf(clips[0]) : undefined;
	if (project?.kind !== 'recitation') return { enriched: 0, total };
	const session = editorSignal(project);
	const { history } = getProjectSession(project);
	const track = project.content.timeline.getRecitationTrack();
	const snapshots = new Map(
		clips
			.filter(
				(clip) =>
					opts.replaceManual || !(clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited)
			)
			.map(
				(clip) =>
					[
						clip,
						{
							key: wordTimingKey(clip),
							reading: projectReading(project!, clip),
							metadata: clip.alignmentMetadata,
							manual: clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited
						}
					] as const
			)
	);
	const signal = AbortSignal.any(
		[session, opts.signal].filter((value): value is AbortSignal => !!value)
	);
	/** @param {WbwTimestampClip} clip Passage candidat. @returns {boolean} Identité et repères sources toujours valides. */
	function current(clip: WbwTimestampClip): boolean {
		const snapshot = snapshots.get(clip);
		return (
			!!snapshot &&
			!signal.aborted &&
			!track.isLocked() &&
			project!.content.timeline.getRecitationTrack() === track &&
			track.clips.includes(clip) &&
			snapshot.key === wordTimingKey(clip) &&
			snapshot.reading === projectReading(project!, clip) &&
			snapshot.metadata === clip.alignmentMetadata &&
			snapshot.manual === (clip instanceof SubtitleClip && clip.wbwTimestampsManuallyEdited) &&
			(opts.shouldCommit?.(clip) ?? true)
		);
	}
	while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
	let cloud = 0;
	try {
		if (!opts.localOnly) {
			cloud = await computeCloudTimings(
				[...snapshots.keys()].filter(
					(clip) => hasCloudTimingSession(project, clip) && current(clip)
				),
				{
					signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
					onApplied: opts.onApplied,
					shouldCommit: (clip) => current(clip) && hasCloudTimingSession(project, clip)
				}
			);
		}
	} catch (error) {
		if (signal.aborted) return { enriched: 0, total };
		console.warn('Cloud word alignment', error);
	}
	while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
	const local = [...snapshots.keys()].filter(
		(clip): clip is SubtitleClip =>
			clip instanceof SubtitleClip && current(clip) && supportsLocalWordTiming(project, clip)
	);
	if (opts.allowLocal?.() === false || !local.length) return { enriched: cloud, total };
	if (!(await localWordTimingReady(opts.localModel))) {
		while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
		if (!local.some(current) || !(await opts.prepareLocal?.())) return { enriched: cloud, total };
	}

	const { recitationPlan } = await import('./audio');
	while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
	const originalMix = recitationPlan(project);
	/**
	 * @param {ReturnType<typeof recitationPlan>} plan Mixage exporté de la timeline.
	 * @param {SubtitleClip} clip Passage à calculer.
	 * @returns {ReturnType<typeof recitationPlan>} Sources audibles situées dans l'extrait.
	 */
	function passage(
		plan: ReturnType<typeof recitationPlan>,
		clip: SubtitleClip
	): ReturnType<typeof recitationPlan> {
		const bound = plan.audios.find(({ id }) => id === clip.audioClipId);
		return {
			...plan,
			audios: plan.audios.filter(
				(audio) =>
					(!bound || bound.track === audio.track) &&
					audio.start * 1000 < clip.endTime &&
					audio.end * 1000 > clip.startTime
			)
		};
	}

	const results = new Map<SubtitleClip, { segment: SegmentationSegment; mix: string }>();
	for (const clip of local) {
		while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
		if (!current(clip) || opts.allowLocal?.() === false || !supportsLocalWordTiming(project, clip))
			continue;
		const plan = passage(originalMix, clip);
		if (!plan.audios.length) continue;
		const locations = Array.from({ length: getSubtitleClipWordCount(clip) }, (_, index) =>
			[clip.surah, clip.verse, clip.startWordIndex + index + 1].join(':')
		);
		if (!locations.length) continue;
		const audio = JSON.stringify(plan.audios);
		const segment: SegmentationSegment = {
			segment: clip.alignmentMetadata?.segment ?? 0,
			ref_from: locations[0],
			ref_to: locations.at(-1),
			time_from: timelineMsToSeconds(clip.startTime),
			time_to: timelineMsToSeconds(clip.endTime),
			matched_text: clip.text
		};
		try {
			segment.words = await alignLocalWords(
				plan,
				locations,
				clip.startTime,
				clip.endTime,
				signal,
				() => current(clip) && supportsLocalWordTiming(project, clip),
				opts.localModel
			);
			if (
				!validQuranAlignment(segment.ref_from, segment.ref_to, segment.words) ||
				invalidTimings(segment)
			)
				segment.words = undefined;
		} catch (error) {
			if (!signal.aborted) console.warn('Local word alignment', error);
		}
		results.set(clip, { segment, mix: audio });
	}

	let enriched = cloud;
	while (history.inTransaction && !signal.aborted) await history.whenIdle(signal);
	if (signal.aborted || opts.allowLocal?.() === false || !results.size) return { enriched, total };
	const finalMix = recitationPlan(project);
	history.track('compute local word timings', () => {
		for (const [clip, result] of results) {
			if (
				!current(clip) ||
				!supportsLocalWordTiming(project, clip) ||
				result.mix !== JSON.stringify(passage(finalMix, clip).audios)
			)
				continue;
			const { segment } = result;
			const metadata =
				segment.words &&
				buildSubtitleAlignmentMetadata('local', segment, closeWordGaps(segment.words, 'local'));
			if (!metadata) {
				if (clip.wbwTimestampsManuallyEdited) continue;
				reopenReview(clip);
				clip.needsWbwTimestampReview = true;
				continue;
			}
			clip.alignmentMetadata = metadata;
			clip.wbwTimestampsManuallyEdited = false;
			clip.needsWbwTimestampReview = false;
			opts.onApplied?.(clip);
			enriched++;
		}
		if (enriched > cloud) refreshSegmentationContextFromTrack(true, project);
	});
	if (results.size) projectChanged(project, 'clips');
	return { enriched, total };
}

/**
 * Transmet uniquement les références et bornes à la session QUD du montage initial.
 * @param {WbwTimestampClip[]} clips Sous-titres à recalculer.
 * @param {{signal?:AbortSignal,shouldCommit?: (clip: WbwTimestampClip) => boolean}} opts Garde contre les éditions concurrentes.
 * @returns {Promise<number>} Nombre de clips enrichis par QUD.
 */
async function computeCloudTimings(
	clips: WbwTimestampClip[],
	opts: {
		signal: AbortSignal;
		shouldCommit: (clip: WbwTimestampClip) => boolean;
		onApplied?: TimingRun['onApplied'];
	}
): Promise<number> {
	if (clips.length === 0) return 0;

	const project = projectOf(clips[0]);
	if (!project || project.kind !== 'recitation') return 0;
	const { timeline } = project.content;
	const track = timeline.getRecitationTrack();
	if (track.isLocked() || clips.some((clip) => !track.clips.includes(clip))) return 0;
	const { history } = getProjectSession(project);
	const { source, audioId, mix } = project.content.segmentationContext;
	if (
		source !== 'api' ||
		!audioId ||
		!mix ||
		clips.some((c) => c.alignmentMetadata?.source === 'local')
	)
		return 0;

	const { recitationPlan } = await import('./audio');
	while (history.inTransaction && !opts.signal.aborted) await history.whenIdle(opts.signal);
	const { trackId, digest } = mix;
	const audios = recitationPlan(project, trackId).audios;
	const original = JSON.stringify(audios);
	/** @returns {boolean} Session QUD et sources audio inchangées. */
	function validMix(): boolean {
		const context = project!.content.segmentationContext;
		return (
			!opts.signal.aborted &&
			context.source === 'api' &&
			context.audioId === audioId &&
			context.mix?.digest === digest &&
			context.mix?.trackId === trackId &&
			JSON.stringify(recitationPlan(project!, trackId).audios) === original
		);
	}
	if ((await mixDigest(audios)) !== digest) return 0;
	while (history.inTransaction && !opts.signal.aborted) await history.whenIdle(opts.signal);
	if (!validMix()) return 0;
	clips = clips.filter(opts.shouldCommit);
	if (!clips.length) return 0;

	// Un segment de requête par CLIP, dérivé du clip lui-même (jamais du segment
	// parent stocké dans ses métadonnées). Après un découpage multi-versets,
	// plusieurs clips frères héritent du MÊME numéro de segment ET de la MÊME réf
	// parent (voir apply-segmentation : `alignmentSegment = { ...template.segment }`
	// avec le même `segment` passé à chaque part). Or le service nomme le WAV et le
	// résultat de chaque segment `seg_{segment-1}` : des numéros dupliqués se
	// recouvrent → un seul frère est aligné (contre la plage du parent), les autres
	// ne reçoivent aucun mot. On reconstruit donc des segments UNIQUES et mono-verset.
	const segments: SegmentationSegment[] = clips.map((clip, index) => {
		const meta = clip.alignmentMetadata;
		const specialType =
			clip instanceof PredefinedSubtitleClip ? clip.predefinedSubtitleType : meta?.specialType;
		// Réf du clip (mono-verset après découpage), pas la plage parent des métadonnées.
		const refFrom =
			clip instanceof PredefinedSubtitleClip
				? (specialType ?? '')
				: `${clip.surah}:${clip.verse}:${clip.startWordIndex + 1}`;
		const refTo =
			clip instanceof PredefinedSubtitleClip
				? (specialType ?? '')
				: `${clip.surah}:${clip.verse}:${clip.endWordIndex + 1}`;
		return {
			// Numéro unique 1-based par clip : le service dérive `seg_{segment-1}`,
			// donc tout doublon collisionnerait ; l'ordre du tableau reste la clé de
			// remontée des résultats (mapping par index côté enrichment).
			segment: index + 1,
			ref_from: refFrom,
			ref_to: refTo,
			matched_text: meta?.matchedText || clip.text,
			special_type: specialType,
			time_from: getClipTimingBoundsS(clip).from,
			time_to: getClipTimingBoundsS(clip).to,
			words: []
		};
	});

	const response = await enrichSegmentationResponseWithWordTimestamps(
		{
			audio_id: audioId,
			segments
		},
		opts.signal
	);
	const enrichedSegments = response.segments ?? [];
	while (history.inTransaction && !opts.signal.aborted) await history.whenIdle(opts.signal);
	if (!validMix() || track.isLocked()) return 0;

	let enriched = 0;
	history.track('compute wbw timestamps', () => {
		clips.forEach((clip, index) => {
			const words = enrichedSegments[index]?.words ?? [];
			if (words.length === 0 || invalidTimings({ ...segments[index], words })) return;
			if (
				clip instanceof SubtitleClip &&
				!validQuranAlignment(segments[index].ref_from, segments[index].ref_to, words)
			)
				return;
			// « Dernier gagne » par clip : on n'écrase pas un clip réédité depuis le début de l'appel.
			if (opts.signal.aborted || !opts.shouldCommit(clip)) return;

			// Recale les mots sur la durée du clip, comme lors de l'application d'une segmentation.
			const clipDurationS = toSeconds(
				durationBetween(timelineMs(clip.startTime), timelineMs(clip.endTime))
			);
			const clampedWords = closeWordGaps(words, 'api').map((word) => ({
				...word,
				start: Math.max(0, Math.min(clipDurationS, word.start)),
				end: Math.max(0, Math.min(clipDurationS, word.end))
			}));

			// Préserve l'identité de métadonnée existante (segment/réf/temps d'origine) ;
			// seuls les mots sont (re)calculés. Le segment de requête `segments[index]`
			// utilise un numéro/réf reconstruits pour l'appel service et ne doit pas
			// écraser l'identité persistée. Sans métadonnée préalable, on repart du
			// segment dérivé (déjà mono-verset et unique).
			const existing = clip.alignmentMetadata;
			const persistSegment: SegmentationSegment = existing
				? {
						segment: existing.segment,
						ref_from: existing.refFrom,
						ref_to: existing.refTo,
						matched_text: existing.matchedText,
						special_type: existing.specialType,
						time_from: existing.timeFrom,
						time_to: existing.timeTo,
						words: []
					}
				: segments[index];
			const metadata = buildSubtitleAlignmentMetadata(
				existing?.source ?? 'api',
				persistSegment,
				clampedWords
			);
			if (metadata) {
				clip.alignmentMetadata = metadata;
				if (clip instanceof SubtitleClip) clip.wbwTimestampsManuallyEdited = false;
				clip.needsWbwTimestampReview = false;
				if (clip instanceof SubtitleClip) opts.onApplied?.(clip);
				enriched += 1;
			}
		});
		if (enriched > 0) refreshSegmentationContextFromTrack(true, project);
	});
	if (enriched) projectChanged(project, 'clips');
	return enriched;
}

/**
 * @param {Project} project Projet du clip.
 * @param {SubtitleClip | SpeechClip} clip Segment à recaler.
 * @param {SegmentationWordTimestamp[]} words Temps locaux en secondes.
 * @param {boolean} finish Reconstruire aussi le contexte en fin de saisie.
 * @returns {boolean} Faux si le clip ou les mots n'appartiennent plus à ce montage.
 */
export function applyManualWordTimings(
	project: Project,
	clip: SubtitleClip | SpeechClip,
	words: SegmentationWordTimestamp[],
	finish = true
): boolean {
	if (
		projectOf(clip) !== project ||
		project.content.timeline.getSubtitleTrack().isLocked() ||
		!project.content.timeline.getSubtitleTrack().clips.includes(clip)
	)
		return false;
	const timing = {
		timeFrom: timelineMsToSeconds(clip.startTime),
		timeTo: timelineMsToSeconds(clip.endTime),
		matchedText: clip.text,
		words: words.map((word) => ({ ...word }))
	};
	const reading = clip instanceof SubtitleClip ? projectReading(project, clip) : null;
	const range =
		clip instanceof SubtitleClip
			? {
					refFrom: `${clip.surah}:${clip.verse}:${clip.startWordIndex + 1}`,
					refTo: `${clip.surah}:${clip.verse}:${clip.endWordIndex + 1}`
				}
			: null;
	if (
		!words.length ||
		words.some(
			(word) => !Number.isFinite(word.start) || !Number.isFinite(word.end) || word.end < word.start
		) ||
		(range &&
			(!validQuranAlignment(range.refFrom, range.refTo, words) ||
				invalidTimings({
					mappedReading: isNonHafsRiwayah(reading) ? reading : undefined,
					ref_from: range.refFrom,
					ref_to: range.refTo,
					time_from: timing.timeFrom,
					time_to: timing.timeTo,
					words
				})))
	)
		return false;
	getProjectSession(project).history.track('edit wbw timestamps', () => {
		if (!(clip instanceof SubtitleClip)) {
			clip.comeFromIA = false;
			clip.confidence = null;
			clip.needsReview = false;
			clip.needsCoverageReview = false;
			clip.needsLongReview = false;
			clip.hasBeenVerified = false;
		}
		// Marque les timings WBW comme édités à la main pour les protéger du re-MFA automatique.
		clip.wbwTimestampsManuallyEdited = true;
		clip.needsWbwTimestampReview = false;
		if (clip instanceof SubtitleClip) {
			clip.alignmentMetadata = {
				source: clip.alignmentMetadata?.source ?? 'local',
				segment: clip.alignmentMetadata?.segment ?? 0,
				...range!,
				...timing
			};
			if (finish) refreshSegmentationContextFromTrack(true, project);
		} else {
			clip.alignmentMetadata = { ...clip.alignmentMetadata, source: 'manual', ...timing };
		}
		project.detail.updateVideoDetailAttributes(project.content.timeline);
	});
	return true;
}
