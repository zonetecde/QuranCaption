import toast from 'svelte-5-french-toast';
import { translationLock } from '$lib/editor/translations/translationEdits';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
import { selectTimelineClip, inspector } from './timelineAssetClipboard.svelte';
import { TrackType } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import { type Track, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import ModalManager from '$lib/components/modals/ModalManager';
import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import type { TimelineLabels } from '$lib/i18n/touchTimeline';
import type { Edition } from '$lib/classes/translations/Edition';

export type TextTemplate = {
	kind: 'basic' | 'title' | 'subtitle' | 'verse' | 'surah';
	name: string;
	icon: string;
};

export type Lane = {
	track: Track;
	key: string;
	label: string;
	edition?: Edition;
	flags: {
		locked?: boolean;
		hidden?: boolean;
		collapsed?: boolean;
		height?: number;
		name?: string;
	};
};

/** @param {Lane} lane Ligne de montage. @returns {string} Nom personnalisé ou numéro de piste. */
export function laneName(lane: Lane): string {
	return lane.flags.name || lane.label;
}

/**
 * @param {Project} project Document ouvert.
 * @param {string} id Calque ou édition.
 * @param {TimelineLabels} labels Libellés de la timeline.
 * @returns {string} Piste à déverrouiller, ou chaîne vide sans dépendance.
 */
export function inheritedLockLabel(project: Project, id: string, labels: TimelineLabels): string {
	const { timeline } = project.content;
	let reason: string;
	if (id.startsWith('custom:') || ['surah-name', 'reciter-name', 'ayah-container'].includes(id)) {
		const parent = id.startsWith('custom:')
			? timeline.tracks.find(
					(track) => track.type === TrackType.CustomClip && track.getClipById(Number(id.slice(7)))
				)
			: timeline.getCustomClipTrack();
		const lane = timelineLanes(project, timeline.tracks, true, labels).find(
			(row) => row.track === parent
		);
		if (!lane) return '';
		reason = labels.unlock() + ' · ' + laneName(lane);
	} else reason = translationLock(project, id === 'arabic' ? undefined : [id]);
	return reason ? labels.inheritedLock() + ' · ' + reason : '';
}

/** @param {string} message Consigne localisée. @returns {void} Affiche une seule notification. */
export function explainInheritedLock(message: string): void {
	toast.error(message, { id: 'subtitle-track-lock' });
}

/** Crée un texte libre avec les mêmes styles et la même édition que les calques personnalisés.
 * @param {Project} project Document propriétaire. @param {Track} track Destination.
 * @param {number} time Curseur. @returns {Promise<void>} Fin de la saisie.
 */
export async function addFreeText(project: Project, track: Track, time: number): Promise<void> {
	if (!track.freeSubtitle || track.locked || !(track instanceof CustomTextTrack)) return;
	const current = projectTask(project);
	const value = await ModalManager.inputModal(
		get(LL).editor.customText(),
		'',
		undefined,
		undefined,
		'custom-text'
	);
	if (!value?.trim() || !current()) return;
	insertText(project, track, time, { kind: 'basic', name: value, icon: 'title' });
}

export type TextLaneDraft = { track: CustomTextTrack; index: number };

/** @param {Project} project Projet actif. @param {Track} track Destination du dépôt.
 * @param {number} time Temps en millisecondes. @param {TextTemplate} template Contenu initial.
 * @param {TextLaneDraft} [draft] Piste prévisualisée au bord de la destination.
 * @returns {void} Insère le texte et sélectionne sa piste dans la session courante. */
export function insertText(
	project: Project,
	track: Track,
	time: number,
	template: TextTemplate,
	draft?: TextLaneDraft
): void {
	if (
		!(track instanceof CustomTextTrack) ||
		(!draft && track.locked) ||
		!project.content.timeline.tracks.includes(track)
	)
		return;
	const category = VideoStyleFactory.createCustomCategory();
	const { kind, name } = template;
	category.getStyle('text')!.value =
		kind === 'verse' ? '<surah>:<verse>' : kind === 'surah' ? '<transliteration>' : name;
	const text = category.getCompositeStyle()!;
	text.setCompositeStyleValue('font-size', kind === 'title' ? 96 : kind === 'subtitle' ? 46 : 60);
	if (kind === 'title') text.setCompositeStyleValue('font-weight', 'bold');
	category.getStyle('vertical-position')!.value =
		kind === 'subtitle' ? 360 : kind === 'verse' ? 420 : 0;
	const start = Math.max(0, time);
	const clips = (draft?.track ?? track).clips;
	const end = Math.min(
		start + 3000,
		...clips.filter((c) => c.startTime > start).map((c) => c.startTime)
	);
	const occupied =
		end - start < 100 || clips.some((c) => c.startTime <= start && c.endTime > start);
	const { timeline } = project.content;
	getProjectSession(project).history.track(
		track.freeSubtitle ? 'add free subtitle' : 'add custom clip',
		() => {
			const lane = draft?.track ?? (occupied ? new CustomTextTrack() : track);
			if (lane !== track) {
				lane.freeSubtitle = track.freeSubtitle;
				timeline.tracks.splice(draft?.index ?? timeline.tracks.indexOf(track), 0, lane);
			}
			const clip = lane.addCustomClip(category, start, occupied ? start + 3000 : end);
			if (lane.freeSubtitle) timeline.bindNewSubtitles([clip]);
			selectTimelineClip(lane, clip.id);
			inspector.open = true;
		}
	);
	projectChanged(project, 'clips');
}

/** Construit les lignes dans l'ordre visuel sans modifier les pistes du document.
 * @param {Project} project Document affiché. @param {readonly Track[]} tracks Pistes, projection comprise.
 * @param {boolean} overlays Présence de calques globaux.
 * @param {TimelineLabels} labels Libellés localisés.
 * @param {Track} [animations] Piste virtuelle des animations temporisées.
 * @returns {Lane[]} Lignes de haut en bas.
 */
export function timelineLanes(
	project: Project,
	tracks: readonly Track[],
	overlays: boolean,
	labels: TimelineLabels,
	animations?: Track
): Lane[] {
	const { timeline, projectTranslation } = project.content;
	const lanes: Lane[] = [];
	/** @param {Track} track Piste persistée. @param {string} label Libellé. @returns {void} */
	function append(track: Track, label: string): void {
		lanes.push({ track, label, key: String(track.id), flags: track });
	}
	const source = tracks.find((t) => t.type === TrackType.Subtitle)!;
	append(source, source instanceof SpeechTrack ? labels.source() : labels.quran());
	const editions = projectTranslation.addedTranslationEditions;
	const ordered = getOverlayLayerOrder(project.content).reverse();
	for (const name of ordered) {
		const edition = editions.find((e) => e.name === name);
		if (edition)
			lanes.push({
				track: source,
				edition,
				key: 'translation:' + name,
				label: edition.quranEdition?.author || edition.author || edition.title || name,
				flags: timeline.translations[name] ?? {}
			});
	}
	for (const track of tracks)
		if (track.footnoteEdition && track.clips.length)
			append(track, get(LL).settings.resources.notes());
	let number = 0;
	for (const track of tracks.filter((t) => t.type === TrackType.CustomClip)) {
		if (track.footnoteEdition) continue;
		if (track.freeSubtitle) append(track, labels.freeText() + ' ' + ++number);
		else if (overlays || track.clips.length) append(track, track.getName());
	}
	if (animations)
		lanes.push({
			track: animations,
			key: 'animations',
			label: get(LL).style.animationControls.title(),
			flags: animations
		});
	const videos = tracks.filter((t) => t.type === TrackType.Video);
	videos.forEach((track, i) => append(track, 'V' + (videos.length - i)));
	tracks
		.filter((t) => t.type === TrackType.Audio)
		.forEach((track, i) => append(track, 'A' + (i + 1)));
	return lanes;
}
