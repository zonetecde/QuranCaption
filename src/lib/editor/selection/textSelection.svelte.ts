import { display } from '$lib/runes/display.svelte';
import { ProjectEditorTabs, isStyleWorkspace, TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import type { Style, StyleName } from '$lib/classes/styles';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { isVisualMergeTargetMerged } from '$lib/render/visualMergeOverlayUtils';
import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';

type Selection = {
	project: Project;
	trackType: TrackType;
	clipId: number;
	ids?: number[];
};
export const timelineAssetSelection = $state<{ current: Selection | null }>({ current: null });
export const inspector = $state<{
	open?: boolean;
	layers?: boolean;
	libraryOpen: boolean;
	category: string;
	effectKey?: StyleName;
	effectSearch: string;
}>({
	libraryOpen: true,
	effectSearch: '',
	category: ''
});

type TransitionSelection = {
	project: Project;
	trackId: number;
	outgoingId: number;
	incomingId: number;
};
export const transitionSelection = $state<{ current?: TransitionSelection }>({});

/** @param {Project} project Active document. @returns {boolean} Whether the timeline owns text selection. */
export function usesTimelineSelection(project: Project): boolean {
	const tab = project.projectEditorState.currentTab;
	return tab === ProjectEditorTabs.VideoEditor || (isStyleWorkspace(tab) && !display.compact);
}

export type FontSizeLimit = 'box' | { lines: number };
type TextSelection = {
	compositionId?: string;
	presented?: string[];
	reveal?: string;
	layer?: string;
	beforeComposition?: { layer?: string; clips: Selection | null };
	local: boolean;
	fittedFontSize?: number;
	fontSizeLimit?: FontSizeLimit;
};
const selections = new WeakMap<Project, TextSelection>();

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

/** @param {Project} project Projet affiché. @param {string} id Calque natif.
 * @returns {number[]} Occurrences actives, y compris les membres des fusions propres à cette cible.
 */
export function selectedTextClipIds(project: Project, id: string): number[] {
	if (!isSubtitleLayer(project, id)) return [];
	const state = project.projectEditorState;
	if (!usesTimelineSelection(project))
		return state.stylesEditor.selectedSubtitles.map((clip) => clip.id);
	const selection = timelineAssetSelection.current;
	if (selection?.project !== project || textSelection(project).layer !== id) return [];
	const track = project.content.timeline.getSubtitleTrack();
	const ids = new Set<number>();
	for (const clipId of selection.ids ?? [selection.clipId]) {
		const clip = track.getClipById(clipId);
		if (!clip) continue;
		const group = track.getVisualMergeGroupForClipId(clipId);
		if (group && isVisualMergeTargetMerged(group, id))
			for (const member of group.clips) ids.add(member.id);
		else ids.add(clipId);
	}
	return [...ids];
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
		const ids =
			previous?.project === project && previous.ids?.includes(clipId) ? previous.ids : undefined;
		timelineAssetSelection.current = {
			project,
			clipId,
			ids,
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
		const clip = getCustomStyleClips(project.content).find(
			(clip) => clip.id === Number(id.slice(7))
		);
		if (!(clip instanceof CustomTextClip)) return;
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
