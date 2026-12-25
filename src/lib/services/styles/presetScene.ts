import type { Project } from '$lib/classes/project/Project';
import { getRiwayahFontFamily, isNonHafsRiwayah } from '../quran/RiwayahProvider';
import { VideoStyle, type VideoStyleFileData } from '$lib/classes/styles';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { ClipWithTranslation, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { getMergedClipsWithoutWordOverlap } from '$lib/render/visualMergeOverlayUtils';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { citationPart, quranPart, textPart } from '$lib/core/speechParts';
import { getImageClips } from './imageClips';
import { getCustomStyleClips } from './ProjectStyleContentService';
import { applyStylePresetToProject } from './StylePresetApplicationService';
import { prepareRenderResources } from '$lib/services/export/prepareRender';
import { renderPresetPreview } from './renderPresetPreview';

export type Variant = 'text' | 'quran' | 'citation';

/** @param {Project} project Copie temporaire. @param {Variant} variant Variante à vérifier.
 * @param {number} time Curseur actuel. @param {string} sample Libellé de démonstration.
 * @returns {boolean} Utilise un échantillon si la piste ne contient pas cette variante. */
function showVariant(project: Project, variant: Variant, time: number, sample: string) {
	const track = project.content.timeline.getSubtitleTrack();
	if (!(track instanceof SpeechTrack)) return false;
	const clip = track.clips.find(
		(c) => c instanceof SpeechClip && c.parts.some((p) => p.type === variant)
	);
	if (clip) {
		const copy = clip.clone();
		copy.startTime = time;
		copy.endTime = time + 5000;
		copy.duration = 5000;
		track.clips = [copy];
		return false;
	}
	const part =
		variant === 'quran'
			? quranPart({ surah: 1, verse: 1, startWord: null, endWord: null })
			: variant === 'citation'
				? citationPart(sample)
				: textPart(sample);
	const translations: Record<string, SpeechTranslation> = {};
	for (const edition of project.content.projectTranslation.addedTranslationEditions) {
		const tr = new SpeechTranslation([part]);
		if (part.type !== 'quran') tr.textPart(part.id).text = edition.language + ' · ' + sample;
		translations[edition.name] = tr;
	}
	track.clips = [new SpeechClip(time, time + 5000, [part], translations)];
	return true;
}

/** @param {Project} source Projet inchangé. @param {VideoStyleFileData} data Sélection validée.
 * @param {Record<string,string>} assignments Correspondances de traductions.
 * @param {AbortSignal} signal Annulation. @param {boolean} isolated Exclure les éléments privés hors sélection.
 * @param {Variant} [variant] Variante Speech. @param {number} [time] Position. @param {string} [sample] Texte temporaire.
 * @returns {Promise<object>} Même composition que lors de l'application. */
export async function presetScene(
	source: Project,
	data: VideoStyleFileData,
	assignments: Record<string, string>,
	signal: AbortSignal,
	isolated = false,
	variant?: Variant,
	time = 0,
	sample = ''
) {
	signal.throwIfAborted();
	const project = source.clone();
	const content = project.content;
	if (isolated) {
		const personal = new Set(
			[...getCustomStyleClips(content), ...getImageClips(content)].map((c) => c.id)
		);
		for (const track of content.timeline.tracks) {
			track.clips = track.clips.filter((c) => !personal.has(c.id));
			track.locked = false;
		}
		content.layerFlags = {};
		const target = project.kind === 'speech' ? 'arabic-quran' : 'arabic';
		const reading = content.videoStyle.getStylesOfTarget(target).findStyle('riwayah')?.value;
		content.videoStyle = await VideoStyle.getDefaultVideoStyle(
			content.projectTranslation.addedTranslationEditions,
			project.kind
		);
		if (reading) content.videoStyle.getStylesOfTarget(target).setStyle('riwayah', reading);
		if (isNonHafsRiwayah(reading))
			content.videoStyle
				.getStylesOfTarget(target)
				.setStyle('font-family', getRiwayahFontFamily(reading));
	}
	signal.throwIfAborted();
	applyStylePresetToProject({
		projectContent: content,
		projectId: source.detail.id,
		data,
		translationAssignments: assignments
	});
	const temporary = variant && showVariant(project, variant, time, sample);
	await prepareRenderResources(project, signal);
	signal.throwIfAborted();
	return { project, temporary };
}

/** @param {Project} project Scène du preset. @param {number} cursor Position de lecture en ms.
 * @returns {number|undefined} Milieu du sous-titre le plus proche si le curseur est dans un silence. */
export function presetHoverTime(project: Project, cursor: number): number | undefined {
	const track = project.content.timeline.getSubtitleTrack();
	let nearest: ClipWithTranslation | undefined;
	let distance = Infinity;
	for (const clip of track.clips) {
		if (
			!(clip instanceof ClipWithTranslation) ||
			clip.endTime <= clip.startTime ||
			!clip.text.trim()
		)
			continue;
		if (clip.startTime <= cursor && cursor < clip.endTime) return undefined;
		const gap = Math.max(clip.startTime - cursor, cursor - clip.endTime);
		if (gap < distance) {
			nearest = clip;
			distance = gap;
		}
	}
	if (!nearest) return undefined;
	const range = track.getVisualMergeGroupForClipId(nearest.id) ?? nearest;
	return (range.startTime + range.endTime) / 2;
}

/**
 * @param {Project} project Montage à illustrer.
 * @returns {number[]} Milieux des sous-titres, classés par proximité de la longueur médiane et du milieu de la vidéo.
 */
export function presetCoverTimes(project: Project): number[] {
	const { timeline } = project.content;
	const track = timeline.getSubtitleTrack();
	const candidates: { time: number; length: number }[] = [];
	for (let i = 0; i < track.clips.length; i++) {
		const clip = track.clips[i];
		if (!(clip instanceof ClipWithTranslation) || clip.endTime <= clip.startTime) continue;
		const group = track.linked(i, 'arabic') ? track.getVisualMergeGroupForClipId(clip.id) : null;
		let text = clip.text;
		let time = (clip.startTime + (group ?? clip).endTime) / 2;
		if (group) {
			i += group.clips.length - 1;
			const parts = group.clips.every((c) => c instanceof SubtitleClip)
				? getMergedClipsWithoutWordOverlap(group.clips)
				: group.clips;
			text = parts.map((c) => c.text).join(' ');
			// Deux segments fusionnés peuvent avoir une milliseconde d'écart.
			const active = group.clips.find((c) => c.endTime > time);
			if (active) time = Math.max(time, active.startTime);
		}
		// Les signes de vocalisation ne doivent pas allonger artificiellement le texte arabe.
		const length = text
			.replace(/[\p{M}\p{Cf}]/gu, '')
			.trim()
			.replace(/\s+/g, ' ').length;
		if (length) candidates.push({ time, length });
	}
	if (!candidates.length) return [];
	const lengths = candidates.map((c) => c.length).sort((a, b) => a - b);
	const middle = (lengths.length - 1) / 2;
	const median = (lengths[Math.floor(middle)] + lengths[Math.ceil(middle)]) / 2;
	const duration = timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
	return candidates
		.map(({ time, length }) => ({
			time,
			score: Math.abs(length - median) / median + Math.abs(time - duration / 2) / duration
		}))
		.sort((a, b) => a.score - b.score)
		.map((c) => c.time);
}

/** @param {Project} scene Composition privée déjà filtrée. @param {number} time Position de couverture.
 * @param {AbortSignal} signal Annulation. @param {boolean} [landscape] Paysage de démonstration.
 * @returns {Promise<Blob>} Image de la sélection. */
export function coverImage(scene: Project, time: number, signal: AbortSignal, landscape = false) {
	const included = new Set(
		[...getCustomStyleClips(scene.content), ...getImageClips(scene.content)].map((c) => c.id)
	);
	return renderPresetPreview(scene, time, included, signal, landscape);
}
