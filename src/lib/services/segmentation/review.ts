import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { getProjectSubtitleClips } from '$lib/editor/translations/translationEdits';
import {
	durationBetween,
	timelineMs,
	timelineMsToSeconds,
	timelineSecondsToMs,
	toSeconds
} from '$lib/core/time';
import { validQuranAlignment } from '$lib/core/quran';
import { projectTask } from '../providers/projectTask';
import type { Project } from '$lib/classes/project/Project';
import { TrackType } from '$lib/classes/enums';
import {
	AssetClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import type { RealignWindow, SegmentationSegment, SegmentationWordTimestamp } from './types';
import { enrichSegmentationResponseWithWordTimestamps } from './enrichment';
import { buildSubtitleAlignmentMetadata, refreshSegmentationContextFromTrack } from './context';
import { getProjectSession, projectOf } from '$lib/editor/session/projectSession';

type WbwTimestampClip = SubtitleClip | PredefinedSubtitleClip;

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
	return getProjectSession(project).history.track('review subtitles', () => {
		const lowerBound = Math.max(1, Math.min(minWords, maxWords));
		const upperBound = Math.max(lowerBound, Math.max(minWords, maxWords));
		let markedCount = 0;

		for (const clip of getProjectSubtitleClips(project)) {
			const wordCount = getSubtitleClipWordCount(clip);
			const isLong = wordCount >= lowerBound && wordCount <= upperBound;
			const hasOtherActiveReview = clip.needsReview || clip.needsCoverageReview;

			if (!isLong) {
				clip.needsLongReview = false;
				continue;
			}

			if (clip.hasBeenVerified !== true && hasOtherActiveReview) {
				continue;
			}

			// Si le clip a déjà été vérifié, et que c'était auparavant un segment low confidence ou missing words
			if (clip.hasBeenVerified === true) {
				// On convertit un segment déjà vérifié en segment long, sans garder l'ancien motif.
				clip.needsReview = false;
				clip.needsCoverageReview = false;
				clip.hasBeenVerified = false;
			}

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
	return getProjectSession(project).history.track('review subtitles', () => {
		for (const clip of getProjectSubtitleClips(project)) {
			clip.needsLongReview = false;
		}
	});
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
		.filter((clip) => (clip.alignmentMetadata?.words.length ?? 0) === 0)
		.sort((left, right) => left.startTime - right.startTime);
}

/**
 * Marque ou démarque les segments dépourvus de timestamps WBW.
 *
 * @returns {number} Nombre de segments marqués.
 * @param {Project} project Projet de récitation cible.
 */
export function markSubtitlesWithoutWbwTimestampsForReview(project: Project): number {
	return getProjectSession(project).history.track('review subtitles', () => {
		let markedCount = 0;

		for (const clip of project.content.timeline
			.getRecitationTrack()
			.clips.filter(isWbwTimestampClip)) {
			const hasWbwTimestamps = (clip.alignmentMetadata?.words.length ?? 0) > 0;
			if (hasWbwTimestamps) {
				clip.needsWbwTimestampReview = false;
				continue;
			}

			clip.needsWbwTimestampReview = true;
			clip.hasBeenVerified = false;
			markedCount += 1;
		}

		return markedCount;
	});
}

/**
 * Efface tous les marquages bleus de segments sans timestamps WBW.
 * @param {Project} project Projet de récitation cible.
 */
export function clearWbwTimestampReview(project: Project): void {
	return getProjectSession(project).history.track('review subtitles', () => {
		for (const clip of getProjectSubtitleClips(project)) {
			clip.needsWbwTimestampReview = false;
		}
	});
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
 * Calcule la fenêtre audio (ms, coordonnées timeline) couvrant un ensemble de clips.
 *
 * @param {WbwTimestampClip[]} clips Clips concernés.
 * @returns {RealignWindow} Fenêtre `[startMs, endMs]` à trancher/téléverser.
 */
export function computeRealignWindow(clips: WbwTimestampClip[]): RealignWindow {
	const starts = clips.map((clip) =>
		Math.round(timelineSecondsToMs(getClipTimingBoundsS(clip).from))
	);
	const ends = clips.map((clip) => Math.round(timelineSecondsToMs(getClipTimingBoundsS(clip).to)));
	return { startMs: Math.min(...starts), endMs: Math.max(...ends) };
}

/**
 * Calcule les timestamps WBW manquants via l'API du Universal Aligner (`/timestamps_direct`).
 *
 * Indépendant de la segmentation : construit un segment par sous-titre dépourvu de timestamps
 * (quelle que soit la façon dont le projet a été créé), demande l'alignement mot à mot à partir de
 * l'audio courant, puis réinjecte les mots dans chaque clip. Réutilise les métadonnées
 * d'alignement existantes quand elles sont présentes, sinon les dérive des références du clip.
 *
 * @returns {Promise<{ enriched: number; total: number }>} Nombre de clips enrichis et total ciblé.
 * @param {Project} project Projet de récitation cible.
 */
export async function computeMissingWbwTimestamps(
	project: Project
): Promise<{ enriched: number; total: number }> {
	return computeWbwTimestampsForClips(getSubtitleClipsWithoutWbwTimestamps(project));
}

/**
 * Calcule les timestamps WBW pour une liste de sous-titres donnée via `/timestamps_direct`.
 *
 * Variante ciblée de {@link computeMissingWbwTimestamps} : permet de (re)calculer les
 * timestamps d'un seul clip (menu contextuel) ou d'un sous-ensemble, sans toucher aux autres.
 * Téléverse uniquement la fenêtre audio qui couvre les clips ciblés.
 *
 * @param {WbwTimestampClip[]} clips Sous-titres dont les timestamps doivent être calculés.
 * @returns {Promise<{ enriched: number; total: number }>} Nombre de clips enrichis et total ciblé.
 */
export async function computeWbwTimestampsForClips(
	clips: WbwTimestampClip[]
): Promise<{ enriched: number; total: number }> {
	if (clips.length === 0) return { enriched: 0, total: 0 };
	return computeWbwTimestampsForClipsSliced(clips, {
		window: computeRealignWindow(clips)
	});
}

/**
 * Cœur du calcul WBW, avec tranche audio optionnelle et garde « dernier gagne ».
 *
 * Quand une fenêtre est fournie, seul l'audio `[startMs, endMs]` est téléversé et les temps des
 * segments envoyés au service sont recalés sur l'origine de la fenêtre ; les temps ABSOLUS (timeline)
 * restent écrits dans `alignmentMetadata`. Les mots renvoyés sont relatifs au segment, donc le
 * recalage sur la durée du clip est inchangé.
 *
 * @param {WbwTimestampClip[]} clips Sous-titres à (re)calculer.
 * @param {{ window?: RealignWindow; shouldCommit?: (clip: WbwTimestampClip) => boolean }} opts Options
 *   de tranche et garde « dernier gagne » par clip.
 * @returns {Promise<{ enriched: number; total: number }>} Nombre de clips enrichis et total ciblé.
 */
export async function computeWbwTimestampsForClipsSliced(
	clips: WbwTimestampClip[],
	opts: { window?: RealignWindow; shouldCommit?: (clip: WbwTimestampClip) => boolean }
): Promise<{ enriched: number; total: number }> {
	if (clips.length === 0) return { enriched: 0, total: 0 };

	const project = projectOf(clips[0]);
	if (!project || project.kind !== 'recitation') return { enriched: 0, total: clips.length };
	const { timeline } = project.content;
	const track = timeline.getRecitationTrack();
	if (track.locked || clips.some((clip) => !track.clips.includes(clip)))
		return { enriched: 0, total: clips.length };
	const isCurrent = projectTask(project);
	const window = opts.window && opts.window.endMs > opts.window.startMs ? opts.window : undefined;
	const baseS = window ? timelineMsToSeconds(window.startMs) : 0;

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

	// Pour un appel tranché, on recale les temps des segments sur l'origine de la fenêtre uploadée.
	// Bornées à la fenêtre envoyée : jamais négatives ni au-delà de sa fin.
	const windowLengthS = window
		? toSeconds(durationBetween(timelineMs(window.startMs), timelineMs(window.endMs)))
		: Infinity;
	const requestSegments: SegmentationSegment[] = window
		? segments.map((segment) => ({
				...segment,
				time_from: Math.min(windowLengthS, Math.max(0, (segment.time_from ?? 0) - baseS)),
				time_to: Math.min(windowLengthS, Math.max(0, (segment.time_to ?? 0) - baseS))
			}))
		: segments;

	const groups = new Map<number | null, number[]>();
	for (const [index, clip] of clips.entries()) {
		const id = clip.audioClipId ?? null;
		const indices = groups.get(id) ?? [];
		indices.push(index);
		groups.set(id, indices);
	}
	const enrichedSegments: (SegmentationSegment | undefined)[] = new Array(clips.length);
	await Promise.all(
		[...groups].map(async ([id, indices]) => {
			let source:
				| Project
				| {
						audioPath: string;
						audioClips: { path: string; startMs: number; endMs: number; sourceStartMs: number }[];
				  } = project;
			if (id != null) {
				const audioTrack = timeline.tracks.find(
					(item) => item.type === TrackType.Audio && item.clips.some((clip) => clip.id === id)
				);
				const clip = audioTrack?.clips.find((item) => item.id === id);
				if (!(clip instanceof AssetClip)) return;
				const path = project.content.getAssetById(clip.assetId)?.filePath;
				if (!path) return;
				source = {
					audioPath: path,
					audioClips: [
						{
							path,
							startMs: clip.startTime,
							endMs: clip.endTime,
							sourceStartMs: clip.sourceStartTime
						}
					]
				};
			}
			const response = await enrichSegmentationResponseWithWordTimestamps(
				{ segments: indices.map((index) => requestSegments[index]) },
				window,
				0,
				project.content.segmentationContext.riwayah ?? undefined,
				source,
				isCurrent
			);
			for (const [index, target] of indices.entries())
				enrichedSegments[target] = response.segments?.[index];
		})
	);
	if (!isCurrent()) return { enriched: 0, total: clips.length };

	let enriched = 0;
	getProjectSession(project).history.track('compute wbw timestamps', () => {
		clips.forEach((clip, index) => {
			const words = enrichedSegments[index]?.words ?? [];
			if (words.length === 0) return;
			if (
				clip instanceof SubtitleClip &&
				!validQuranAlignment(segments[index].ref_from, segments[index].ref_to, words)
			)
				return;
			// « Dernier gagne » par clip : on n'écrase pas un clip réédité depuis le début de l'appel.
			if (opts.shouldCommit && !opts.shouldCommit(clip)) return;

			// Recale les mots sur la durée du clip, comme lors de l'application d'une segmentation.
			const clipDurationS = toSeconds(
				durationBetween(timelineMs(clip.startTime), timelineMs(clip.endTime))
			);
			const clampedWords = words.map((word, position, arr) => ({
				...word,
				start: position === 0 ? 0 : Math.max(0, Math.min(clipDurationS, word.start)),
				end:
					position === arr.length - 1
						? clipDurationS
						: Math.max(0, Math.min(clipDurationS, word.end))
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
				clip.needsWbwTimestampReview = false;
				enriched += 1;
			}
		});
		if (enriched > 0) refreshSegmentationContextFromTrack(true, project);
	});
	return { enriched, total: clips.length };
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
		!project.content.timeline.getSubtitleTrack().clips.includes(clip)
	)
		return false;
	const timing = {
		timeFrom: timelineMsToSeconds(clip.startTime),
		timeTo: timelineMsToSeconds(clip.endTime),
		matchedText: clip.text,
		words: words.map((word) => ({ ...word }))
	};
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
		(range && !validQuranAlignment(range.refFrom, range.refTo, words))
	)
		return false;
	getProjectSession(project).history.track('edit wbw timestamps', () => {
		clip.comeFromIA = false;
		clip.confidence = null;
		clip.needsReview = false;
		clip.needsCoverageReview = false;
		clip.needsLongReview = false;
		clip.hasBeenVerified = false;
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
			if (finish) refreshSegmentationContextFromTrack(false, project);
		} else {
			clip.alignmentMetadata = { ...clip.alignmentMetadata, source: 'manual', ...timing };
		}
		project.detail.updateVideoDetailAttributes(project.content.timeline);
	});
	return true;
}
