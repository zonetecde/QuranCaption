import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { StylesData } from '$lib/classes/styles';
import { AssetClip, ClipWithTranslation, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import type { TrackTransition } from '$lib/core/transitions';
import type { AITranscriptionSegment } from '$lib/services/speech/transcription';
import { Utilities } from '$lib/core/Utilities';
import { identifyClipCopy } from './timelineClipSlices';

export type ClipStyles = {
	target: string;
	effects?: StylesData['quickPresets'][number];
	overrides?: StylesData['overrides'][number];
	keyframes?: StylesData['overrideKeyframes'][number];
};

export type TimelineClipboard = {
	project: Project;
	editions: ReadonlyMap<string, string>;
	transitions?: TrackTransition[];
	segments?: AITranscriptionSegment[];
	clips: {
		track: Track;
		trackIndex: number;
		clip: Clip;
		startTime: number;
		endTime: number;
		hidden?: boolean;
		styles: ClipStyles[];
	}[];
};

/**
 * Capture les styles globaux attachés à un clip pour une copie ou un déplacement.
 * @param {Project} project Montage d'origine.
 * @param {number} id Identifiant du clip source.
 * @returns {ClipStyles[]} Surcharges indépendantes des objets réactifs.
 */
export function captureStyles(project: Project, id: number): ClipStyles[] {
	return project.content.videoStyle.styles
		.filter(
			(target) => target.quickPresets[id] || target.overrides[id] || target.overrideKeyframes[id]
		)
		.map(
			(style) =>
				JSON.parse(
					JSON.stringify({
						target: style.target,
						effects: style.quickPresets[id],
						overrides: style.overrides[id],
						keyframes: style.overrideKeyframes[id]
					})
				) as ClipStyles
		);
}

/**
 * Recrée les identifiants, les paires et leurs transitions à chaque collage.
 * @param {TimelineClipboard} clipboard Sélection figée de la session d'origine.
 * @returns {object|null} Occurrences indépendantes ou refus si un média a disparu.
 */
export function materializeClipboard(clipboard: TimelineClipboard) {
	const { project } = clipboard;
	const catalog = project.content.projectTranslation;
	// Deux imports SRT distincts peuvent avoir exactement le même nom de fichier.
	const shared = new Set(
		catalog.addedTranslationEditions
			.filter((e) => clipboard.editions.get(e.name) === e.key)
			.map((e) => e.name)
	);
	const clips = [];
	const ids = new Map(clipboard.clips.map(({ clip }) => [clip.id, Utilities.randomId()]));
	const links = new Map<number, number>();
	const groups = new Map<string, string>();
	for (const item of clipboard.clips) {
		const clip = item.clip.clone();
		if (clip instanceof AssetClip && !project.content.getAssetById(clip.assetId)) return null;
		const audio = clip.audioClipId;
		const link = clip.linkId;
		identifyClipCopy(clip, ids.get(clip.id)!);
		if (clip instanceof ClipWithTranslation) catalog.preparePastedTranslations(clip, shared);
		if (isTimedSubtitle(clip) && isTimedSubtitle(item.clip))
			for (const [target, key] of Object.entries(item.clip.visualMerges)) {
				if (target !== 'arabic' && !shared.has(target)) continue;
				if (!groups.has(key)) groups.set(key, crypto.randomUUID());
				clip.setVisualMerge(groups.get(key)!, target);
			}
		clip.audioClipId = audio == null ? null : (ids.get(audio) ?? null);
		if (link != null) {
			if (!links.has(link)) links.set(link, Utilities.randomId());
			clip.linkId = links.get(link)!;
		}
		clips.push({ item, clip });
	}
	const transitions = (clipboard.transitions ?? []).map((transition) => ({
		...transition,
		outgoingId: ids.get(transition.outgoingId)!,
		incomingId: ids.get(transition.incomingId)!
	}));
	return { clips, transitions, ids };
}
