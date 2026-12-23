import { parseAnimation } from '$lib/classes/styles/definitions/animations';
import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
import { isTimedSubtitle, SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	type Clip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';

export type SubtitleNavigationDirection = 'previous' | 'next';

/** @param {Project} project Document cible.
 * @param {Clip} clip Sous-titre cible. @returns {number} Instant après l’entrée, au plus tard au milieu du clip. */
export function getSubtitlePreviewStart(project: Project, clip: Clip): number {
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const entry = parseAnimation(styles.getEffectiveValue('animation-0', clip.id));
	if (!entry || entry.enabled === false) return clip.startTime;
	const midpoint = (clip.startTime + clip.endTime) / 2;
	if (entry.sync && entry.sync !== 'fixed') return midpoint;
	return Math.min(clip.startTime + (entry.delay ?? 0) + (entry.duration ?? 1000), midpoint);
}

/**
 * Déplace le curseur et la preview vers un sous-titre donné.
 * @param {Project} project Document cible.
 * @param {TimedSubtitle | PredefinedSubtitleClip} clip Sous-titre cible.
 * @returns {void}
 */
export function goToSubtitleClip(
	project: Project,
	clip: TimedSubtitle | PredefinedSubtitleClip
): void {
	if (!project.content.timeline.getSubtitleTrack().clips.some((item) => item === clip)) return;
	const previewStart = getSubtitlePreviewStart(project, clip);
	project.projectEditorState.timeline.cursorPosition = previewStart;
	project.projectEditorState.timeline.movePreviewTo = previewStart;
	project.projectEditorState.videoPreview.scrollTimelineToCursor();
}

/**
 * Trouve le premier sous-titre Quran correspondant à une clé `sourate:verset`.
 * @param {Project} project Document cible.
 * @param {string} verseKey Clé de verset au format `sourate:verset`.
 * @returns {SubtitleClip | null} Premier sous-titre correspondant, ou `null`.
 */
export function findFirstSubtitleByVerseKey(
	project: Project,
	verseKey: string
): SubtitleClip | null {
	if (project.kind === 'speech') return null;
	const [surahRaw, verseRaw] = verseKey.split(':').map((part) => part.trim());
	const surah = Number(surahRaw);
	const verse = Number(verseRaw);
	if (!Number.isInteger(surah) || !Number.isInteger(verse)) return null;

	return (
		project.content.timeline
			.getSubtitleTrack()
			.clips.find(
				(clip): clip is SubtitleClip =>
					clip instanceof SubtitleClip && clip.surah === surah && clip.verse === verse
			) ?? null
	);
}

/**
 * Retourne la clé lisible d'un sous-titre Quran.
 * @param {TimedSubtitle} clip Sous-titre à identifier.
 * @returns {string} Texte du discours ou clé au format `sourate:verset`.
 */
export function getSubtitleVerseKeyLabel(clip: TimedSubtitle): string {
	if (clip instanceof SpeechClip) return clip.text;
	return clip.getVerseKey();
}

/**
 * Déplace le curseur vers le sous-titre précédent/suivant
 * @param {Project} project Document cible.
 * @param {SubtitleNavigationDirection} direction Sens de navigation.
 * @returns {void}
 */
export function goToAdjacentSubtitleFromCursor(
	project: Project,
	direction: SubtitleNavigationDirection
): void {
	const target = adjacentSubtitle(project, direction);
	if (target) goToSubtitleClip(project, target);
}

/**
 * Cherche la destination du bouton sans déplacer le curseur.
 * @param {Project} project Document cible.
 * @param {SubtitleNavigationDirection} direction Sens de navigation.
 * @returns {TimedSubtitle | PredefinedSubtitleClip | null} Segment accessible.
 */
export function adjacentSubtitle(project: Project, direction: SubtitleNavigationDirection) {
	const subtitleTrack = project.content.timeline.getSubtitleTrack();
	const cursorPosition = project.projectEditorState.timeline.cursorPosition;
	if (!subtitleTrack || subtitleTrack.clips.length === 0) return null;

	const clipUnderCursor = subtitleTrack.getCurrentClip(cursorPosition);
	let targetClip: TimedSubtitle | PredefinedSubtitleClip | null = null;

	if (clipUnderCursor) {
		const currentIndex = subtitleTrack.clips.indexOf(clipUnderCursor);
		targetClip =
			direction === 'previous'
				? subtitleTrack.getSubtitleBefore(currentIndex, true)
				: subtitleTrack.getSubtitleAfter(currentIndex, true);
	} else {
		const subtitles = subtitleTrack.clips.filter(
			(clip) => isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip
		) as (TimedSubtitle | PredefinedSubtitleClip)[];
		const isPrevious = direction === 'previous';
		const targetList = subtitles
			.filter((clip) =>
				isPrevious ? clip.startTime < cursorPosition : clip.startTime > cursorPosition
			)
			.sort((a, b) => (isPrevious ? b.startTime - a.startTime : a.startTime - b.startTime));
		targetClip = targetList[0] ?? null;
	}

	return targetClip;
}
