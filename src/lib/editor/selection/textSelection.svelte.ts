import { customTextClip, selections } from '../styles/textTrackStyles';
import { display } from '$lib/runes/display.svelte';
import { ProjectEditorTabs, isStyleWorkspace, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import type { Style, StyleName } from '$lib/classes/styles';

type Selection = {
	project: Project;
	// Un nouveau clic sur le clip recrée la sélection et rend la main à son inspecteur.
	studioPanel?: boolean;
	// Un même clip source peut être sélectionné indépendamment sur plusieurs pistes.
	layers?: Record<string, number[]>;
} & (
	| { trackType: TrackType; clipId: number; ids?: number[]; animation?: never }
	| {
			trackType: 'Animations';
			clipId?: never;
			ids?: never;
			animation: { source: object; rangeIndex: number };
	  }
);
export const timelineAssetSelection = $state<{ current: Selection | null }>({ current: null });
export const inspector = $state<{
	keyframe?: { id: string; parent?: string };
	open?: boolean;
	libraryOpen: boolean;
	effectKey?: StyleName;
}>({
	libraryOpen: true
});

type TransitionSelection = {
	project: Project;
	trackId: number;
	outgoingId: number;
	incomingId: number;
};
export const transitionSelection = $state<{ current?: TransitionSelection }>({});

/** @returns {void} Affiche la rubrique demandée sans perdre les clips ciblés par les styles. */
export function showStudioPanel(): void {
	if (!display.compact) transitionSelection.current = undefined;
	const selected = timelineAssetSelection.current;
	if (!selected || selected.studioPanel) return;
	if (
		selected.project.projectEditorState.currentTab === ProjectEditorTabs.Animations ||
		(!display.compact &&
			(selected.trackType === TrackType.Video || selected.trackType === TrackType.Audio))
	)
		timelineAssetSelection.current = { ...selected, studioPanel: true };
}

/** @param {Project} project Active document. @returns {boolean} Whether the timeline owns text selection. */
export function usesTimelineSelection(project: Project): boolean {
	const tab = project.projectEditorState.currentTab;
	const selection = timelineAssetSelection.current;
	return (
		tab === ProjectEditorTabs.VideoEditor ||
		(isStyleWorkspace(tab) &&
			(!display.compact || (selection?.project === project && !!selection.layers)))
	);
}

export type FontSizeLimit = 'box' | { lines: number };
export type TextSelection = {
	localText?: boolean;
	compositionId?: string;
	presented?: string[];
	reveal?: string;
	layer?: string;
	dismissedLayer?: string;
	lastSubtitleLayer?: string;
	beforeComposition?: { layer?: string; clips: Selection | null };
	local: boolean;
	fittedFontSize?: number;
	fontSizeLimit?: FontSizeLimit;
};

/** @param {Project} project Document ouvert. @returns {TextSelection} Portée et calque hors historique. */
export function textSelection(project: Project): TextSelection {
	let selection = selections.get(project);
	if (!selection) {
		const state = $state<TextSelection>({ local: false });
		selections.set(project, state);
		selection = state;
	}
	return selection;
}

/** @param {Project} project Projet affiché. @param {string} id Calque natif.
 * @returns {boolean} Source ou traduction liée aux sous-titres.
 */
export function isSubtitleLayer(project: Project, id: string): boolean {
	return (
		id === 'arabic' ||
		project.content.projectTranslation.addedTranslationEditions.some((e) => e.name === id)
	);
}

/** @param {Project} project Projet affiché. @returns {string} Dernière cible texte encore disponible avant le passage en vidéo. */
export function lastSubtitleLayer(project: Project): string {
	const layer = textSelection(project).lastSubtitleLayer;
	return layer && isSubtitleLayer(project, layer) ? layer : 'arabic';
}

/** @param {Project} project Projet affiché. @param {string} id Calque natif.
 * @returns {number[]} Occurrences actives, y compris les membres des fusions propres à cette cible.
 */
export function selectedTextClipIds(project: Project, id: string): number[] {
	if (!isSubtitleLayer(project, id)) return [];
	const state = project.projectEditorState;
	if (!usesTimelineSelection(project))
		return state.stylesEditor.selectedSubtitles.map((clip) => clip.id);
	const selection = timelineAssetSelection.current;
	if (selection?.project !== project || selection.animation) return [];
	const layer = textSelection(project).layer;
	const selected =
		selection.layers && layer && selection.layers[layer]
			? (selection.layers[id] ?? [])
			: layer === id
				? (selection.ids ?? [selection.clipId])
				: [];
	const track = project.content.timeline.getSubtitleTrack();
	const ids = new Set<number>();
	for (const clipId of selected) {
		if (ids.has(clipId)) continue;
		const clip = track.getClipById(clipId);
		if (!clip) continue;
		const group = track.getVisualMergeGroupForClipId(clipId, id);
		if (group) for (const member of group.clips) ids.add(member.id);
		else ids.add(clipId);
	}
	return [...ids];
}

/** @param {Project} project Document ouvert. @param {string} id Calque de l’inspecteur.
 * @returns {string[]} Pistes explicitement sélectionnées, hors pistes supprimées. */
export function selectedTextLayers(project: Project, id: string): string[] {
	const selection = timelineAssetSelection.current;
	if (
		selection?.project !== project ||
		!selection.layers?.[id] ||
		textSelection(project).layer !== id
	)
		return [id];
	return [
		id,
		...Object.keys(selection.layers).filter(
			(layer) => layer !== id && isSubtitleLayer(project, layer)
		)
	];
}

/** @param {Project} project Document édité. @param {string} id Calque natif.
 * @returns {number[]} Cibles locales de la commande, tableau vide en mode global.
 */
export function textClipIds(project: Project, id: string): number[] {
	if (usesTimelineSelection(project) && !textSelection(project).local) return [];
	return selectedTextClipIds(project, id);
}

/** @param {Project} project Projet de la surface. @param {string|undefined} id Calque touché.
 * @param {number} timeMs Temps réellement présenté. @returns {void}
 */
export function selectPreviewLayer(project: Project, id: string | undefined, timeMs: number): void {
	const state = textSelection(project);
	state.compositionId = undefined;
	state.layer = id;
	state.dismissedLayer = undefined;
	if (!usesTimelineSelection(project)) return;
	if (id && !display.touchControls) inspector.open = true;
	transitionSelection.current = undefined;
	const subtitle = id && isSubtitleLayer(project, id);
	const clipId = subtitle
		? project.content.timeline.getSubtitleTrack().getCurrentSubtitleToDisplay(timeMs)?.id
		: id?.startsWith('custom:')
			? Number(id.slice(7))
			: undefined;
	const previous = timelineAssetSelection.current;
	if (clipId === undefined) timelineAssetSelection.current = null;
	else {
		if (previous?.project === project && id && previous.layers?.[id]?.includes(clipId)) return;
		const ids =
			previous?.project === project && !previous.layers && previous.ids?.includes(clipId)
				? previous.ids
				: undefined;
		timelineAssetSelection.current = {
			project,
			clipId,
			ids,
			// Garder la portée locale en passant de la timeline à un autre texte dans l’aperçu.
			layers:
				subtitle && id && display.compact && isStyleWorkspace(project.projectEditorState.currentTab)
					? { [id]: [clipId] }
					: undefined,
			trackType: subtitle ? TrackType.Subtitle : TrackType.CustomClip
		};
	}
}

/** @param {Project} project Document propriétaire. @param {string} id Calque natif.
 * @param {StyleName} name Propriété de composition. @returns {Style|undefined} Instance éditable si applicable.
 */
export function textStyle(project: Project, id: string, name: StyleName): Style | undefined {
	const video = project.content.videoStyle;
	if (isSubtitleLayer(project, id)) return video.getStylesOfTarget(id).findStyle(name);
	if (id.startsWith('custom:')) {
		const clip = customTextClip(project, id);
		if (!clip) return;
		if (!textSelection(project).localText) {
			const inherited = clip.inheritedStyles.find((s) => s.id === name);
			if (inherited) return inherited;
		}
		const children = clip.category?.getCompositeStyle()?.value;
		return (
			clip.category?.getStyle(name) ??
			(Array.isArray(children)
				? (children as Style[]).find((child) => child.id === name)
				: undefined)
		);
	}
	if (id === 'ayah-container' && name.startsWith('animation-'))
		return video.getStylesOfTarget('global').findStyle(name);
	if (!['surah-name', 'reciter-name', 'verse-number'].includes(id)) return;
	const global = video.getStylesOfTarget('global');
	if (name === 'horizontal-position' || name === 'vertical-position')
		return global.findStyle((id + '-' + name) as StyleName);
	const prefix = id === 'surah-name' ? 'surah' : 'reciter';
	if (name === 'opacity' && id !== 'verse-number') return global.findStyle(`${prefix}-opacity`);
	const composite = global.findStyle(
		id === 'verse-number' ? 'verse-number-text-style' : `${prefix}-latin-text-style`
	);
	return Array.isArray(composite?.value)
		? (composite.value as Style[]).find((child) => child.id === name)
		: undefined;
}
