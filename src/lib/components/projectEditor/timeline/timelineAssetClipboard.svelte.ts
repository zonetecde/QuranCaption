import {
	Clip,
	TrackType,
	Utilities,
	type AssetClip,
	type Track,
	type StylesData,
	type SubtitleClip,
	type PredefinedSubtitleClip
} from '$lib/classes';
import type { CustomClip } from '$lib/classes/Clip.svelte';
import type { SubtitleTrack } from '$lib/classes/Track.svelte';
import { DEFAULT_IMAGE_CLIP_DURATION_MS } from '$lib/classes/tracks/AssetTrack.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/main.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { syncTimedOverlayLegacyRange } from '$lib/services/TimedOverlayRanges';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';

type AssetSelection = { projectId: number; trackType: TrackType; clipId: number };
type ClipboardEntry = {
	projectId: number;
	trackType: TrackType;
	clip: ReturnType<Clip['toJSON']>;
	startTime: number;
	duration: number;
	loop: boolean;
	styles: {
		target: string;
		overrides?: StylesData['overrides'][number];
		keyframes?: StylesData['overrideKeyframes'][number];
	}[];
};

export const timelineAssetSelection = $state<{ current: AssetSelection | null }>({ current: null });
let clipboard = $state.raw<ClipboardEntry | null>(null);

/**
 * Sélectionne un clip dans le projet courant pour les raccourcis de la timeline.
 * @param {Track} track Piste contenant le clip.
 * @param {number | null} clipId Identifiant du clip ou `null` pour désélectionner.
 * @returns {void}
 */
export function selectTimelineClip(track: Track, clipId: number | null): void {
	const project = globalState.currentProject;
	timelineAssetSelection.current =
		project && clipId !== null
			? { projectId: project.detail.id, trackType: track.type, clipId }
			: null;
}

/**
 * Vérifie si un clip est la cible des raccourcis de la timeline.
 * @param {Track} track Piste du clip.
 * @param {number | null} clipId Identifiant du clip.
 * @returns {boolean} Vrai si le clip est sélectionné.
 */
export function isTimelineClipSelected(track: Track, clipId: number | null): boolean {
	const selection = timelineAssetSelection.current;
	return (
		!!selection &&
		selection.projectId === globalState.currentProject?.detail.id &&
		selection.trackType === track.type &&
		selection.clipId === clipId
	);
}

/**
 * Vérifie si le presse-papiers contient un clip du projet et de la piste demandée.
 * @param {TrackType} [trackType] Type de piste destinataire.
 * @returns {boolean} Vrai si un clip est disponible.
 */
export function canPasteTimelineAsset(trackType?: TrackType): boolean {
	return (
		!!clipboard &&
		clipboard.projectId === globalState.currentProject?.detail.id &&
		(trackType === undefined || trackType === clipboard.trackType)
	);
}

/**
 * Rend les positions visibles explicites avant de modifier une séquence avec fondu implicite.
 * @param {Track} track Piste à modifier.
 * @returns {void}
 */
function preserveVisualTiming(track: Track): void {
	if (
		track.type !== TrackType.Video ||
		track.hasExplicitVideoClipTiming() ||
		!track.shouldUseVideoCrossfadeVisualTiming()
	)
		return;
	const starts = track.clips.map((_, index) => track.getVisualClipStartTime(index));
	track.clips.forEach((clip, index) => {
		clip.startTime = starts[index];
		clip.endTime = starts[index] + clip.duration;
	});
}

/**
 * Copie, coupe ou supprime le clip ciblé ou sélectionné.
 * @param {'copy' | 'cut' | 'delete'} action Action à exécuter.
 * @param {Track} [targetTrack] Piste du menu contextuel.
 * @param {number} [targetClipId] Clip du menu contextuel.
 * @returns {boolean} Vrai si l'action a été exécutée sur un clip.
 */
export function editTimelineAsset(
	action: 'copy' | 'cut' | 'delete',
	targetTrack?: Track,
	targetClipId?: number
): boolean {
	const project = globalState.currentProject;
	if (!project) return false;
	const selection = timelineAssetSelection.current;
	const track =
		targetTrack ??
		(selection?.projectId === project.detail.id
			? project.content.timeline.tracks.find((track) => track.type === selection.trackType)
			: undefined);
	if (!track) return false;
	const index = track.clips.findIndex((clip) => clip.id === (targetClipId ?? selection?.clipId));
	const clip = track.clips[index];
	if (!clip) return false;
	const styles = project.content.videoStyle.styles.filter(
		(style) => style.overrides[clip.id] || style.overrideKeyframes[clip.id]
	);

	if (action !== 'delete') {
		clipboard = {
			projectId: project.detail.id,
			trackType: track.type,
			clip: clip.toJSON(),
			startTime:
				track.type === TrackType.Video ? track.getVisualClipStartTime(index) : clip.startTime,
			duration: clip.duration || DEFAULT_IMAGE_CLIP_DURATION_MS,
			loop: clip.type === 'Asset' && (clip as AssetClip).loopUntilAudioEnd,
			styles: styles.map((style) => ({
				target: style.target,
				overrides: $state.snapshot(style.overrides[clip.id]),
				keyframes: $state.snapshot(
					style.overrideKeyframes[clip.id]
				) as ClipboardEntry['styles'][number]['keyframes']
			}))
		};
	}
	if (action !== 'copy') {
		ProjectHistoryManager.track(action === 'cut' ? 'cut asset clip' : 'remove asset clip', () => {
			preserveVisualTiming(track);
			if (track.type === TrackType.Subtitle) {
				const mergeId = (clip as SubtitleClip).visualMergeGroupId;
				if (mergeId) (track as SubtitleTrack).unmergeVisualGroup(mergeId, false);
				const editor = project.projectEditorState.subtitlesEditor;
				if (editor.editSubtitle?.id === clip.id) {
					editor.editSubtitle = null;
					editor.pendingSplitEditNextId = null;
				}
				project.projectEditorState.stylesEditor.removeSelection(clip.id);
			}
			track.clips.splice(index, 1);
			for (const style of styles) {
				delete style.overrides[clip.id];
				delete style.overrideKeyframes[clip.id];
			}
			if (track.type === TrackType.Video) {
				project.projectEditorState.stylesEditor.removeVideoSelection(clip.id);
			}
			if (track.type === TrackType.Subtitle) project.detail.updateVideoDetailAttributes();
		});
		if (selection?.clipId === clip.id) timelineAssetSelection.current = null;
		globalState.updateVideoPreviewUI();
	}
	return true;
}

/**
 * Replace les apparitions d'un contenu personnalisé au curseur et lui donne ses propres styles.
 * @param {CustomClip} clip Copie du clip personnalisé.
 * @param {number} startTime Début de la première apparition en millisecondes.
 * @returns {void}
 */
function positionCustomClip(clip: CustomClip, startTime: number): void {
	const category = clip.category;
	if (!category) return;
	category.id = `${clip.type === 'Custom Text' ? 'custom-text' : 'custom-image'}-${clip.id}`;
	const composite = category.getCompositeStyle();
	if (composite && clip.type === 'Custom Text')
		composite.id = `custom-text-composite-${clip.id}` as typeof composite.id;
	const ranges = clip.getTimedOverlayRanges();
	const offset = startTime - (ranges[0]?.startTime ?? startTime);
	const shiftedRanges =
		ranges.length > 0
			? ranges.map(({ startTime, endTime }) => ({
					startTime: startTime + offset,
					endTime: endTime + offset
				}))
			: [{ startTime, endTime: clip.endTime }];
	const alwaysShow = category.getStyle('always-show');
	if (alwaysShow) alwaysShow.value = false;
	const rangeStyle = category.getStyle('time-ranges');
	if (rangeStyle) rangeStyle.value = shiftedRanges;
	syncTimedOverlayLegacyRange(category.styles, shiftedRanges[0]);
	clip.endTime = shiftedRanges[0].endTime;
	clip.duration = clip.endTime - startTime;
}

/**
 * Colle sur la piste d'origine, au curseur ou au point visé par le menu contextuel.
 * @param {number} [time] Position de collage en millisecondes.
 * @returns {boolean} Vrai si le raccourci ou l'action de collage a été pris en charge.
 */
export function pasteTimelineAsset(
	time = globalState.currentProject?.projectEditorState.timeline.cursorPosition
): boolean {
	const project = globalState.currentProject;
	const entry = clipboard;
	if (!project || !entry || !canPasteTimelineAsset() || time === undefined) return false;
	const track = project.content.timeline.tracks.find((track) => track.type === entry.trackType);
	if (
		!track ||
		(entry.clip.type === 'Asset' && !project.content.getAssetById(Number(entry.clip.assetId)))
	)
		return false;
	const startTime = Math.max(0, Math.round(time));
	const endTime = startTime + entry.duration;
	if (
		(track.type === TrackType.Video || track.type === TrackType.Subtitle) &&
		(track.getClipsInRange(startTime, entry.loop ? Number.MAX_SAFE_INTEGER : endTime).length > 0 ||
			track.clips.some(
				(clip, index) =>
					(clip as AssetClip).loopUntilAudioEnd && track.getVisualClipStartTime(index) <= endTime
			))
	) {
		toast.error(get(LL).editor.cannotAddAssetAtCursor());
		return true;
	}

	const clip = Clip.fromJSON<Clip>({
		...structuredClone(entry.clip),
		id: Utilities.randomId(),
		startTime,
		endTime,
		duration: entry.duration
	});
	if (clip.type === 'Custom Text' || clip.type === 'Custom Image')
		positionCustomClip(clip as CustomClip, startTime);
	if (clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle') {
		const subtitle = clip as SubtitleClip | PredefinedSubtitleClip;
		if (subtitle.alignmentMetadata) {
			subtitle.alignmentMetadata.timeFrom = startTime / 1000;
			subtitle.alignmentMetadata.timeTo = endTime / 1000;
		}
		if (clip.type === 'Subtitle') {
			(clip as SubtitleClip).visualMergeGroupId = null;
			(clip as SubtitleClip).visualMergeMode = null;
		}
	}
	ProjectHistoryManager.track('paste asset clip', () => {
		preserveVisualTiming(track);
		track.clips.push(clip);
		if (track.type !== TrackType.CustomClip)
			track.clips.sort((left, right) => left.startTime - right.startTime);
		for (const { target, overrides, keyframes } of entry.styles) {
			const styles = project.content.videoStyle.styles.find((style) => style.target === target);
			if (!styles) continue;
			if (overrides) styles.overrides[clip.id] = structuredClone(overrides);
			if (keyframes) {
				styles.overrideKeyframes[clip.id] = Object.fromEntries(
					Object.entries(keyframes).map(([style, frames]) => [
						style,
						frames.map((frame) => ({
							...frame,
							time: Math.max(0, frame.time + startTime - entry.startTime)
						}))
					])
				);
			}
		}
		if (track.type === TrackType.Subtitle) project.detail.updateVideoDetailAttributes();
	});
	selectTimelineClip(track, clip.id);
	globalState.updateVideoPreviewUI();
	return true;
}
