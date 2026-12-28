import { inspectScreen } from '../tabs/animations/animationUi.svelte';
import type { StyleName, StylesData } from '$lib/classes/styles';
import {
	AssetClip,
	ClipWithTranslation,
	SubtitleClip,
	CustomTextClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { videoSchedule } from '$lib/render/nativeProject';
import { decorationRanges } from '$lib/render/nativeDecorations';
import { applyNativeCss } from '$lib/render/nativeCss';
import { normalizeTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
import type { Project } from '$lib/classes/project/Project';
import { ProjectEditorTabs, TrackType, isStyleWorkspace } from '$lib/classes/enums';
import { display } from '$lib/runes/display.svelte';
import {
	inspector,
	selectPreviewLayer,
	textSelection
} from '$lib/editor/selection/textSelection.svelte';
import { projectChanged } from '$lib/editor/session/projectSession';
import {
	getOverlayLayerOrder,
	layerFlags,
	moveOverlayLayer,
	toggleLayer
} from '$lib/services/styles/OverlayLayerService';
import { inspectedMedia, selectTimelineClip } from '../timeline/timelineAssetClipboard.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { derived, get } from 'svelte/store';
import { touchTimeline } from '$lib/i18n/touchTimeline';
import { inheritedLockLabel, explainInheritedLock } from '../timeline/timelineLanes';

export const layerCopy = derived(LL, (t) => t.editor as unknown as Record<string, () => string>);
export const layerActions = {
	LAYER_FRONT: 'flip_to_front',
	LAYER_FORWARD: 'arrow_upward',
	LAYER_BACKWARD: 'arrow_downward',
	LAYER_BACK: 'flip_to_back',
	LAYER_LOCK: 'lock',
	LAYER_HIDE: 'visibility_off',
	LAYER_REVEAL: 'layers'
} as const;
export type LayerAction = keyof typeof layerActions;
export const commands = Object.keys(layerActions) as LayerAction[];

/** @param {Project} project Document ouvert. @returns {boolean} Panneau disponible dans cet espace de travail. */
export function hasLayers(project: Project): boolean {
	const tab = project.projectEditorState.currentTab;
	return !display.compact && (tab === ProjectEditorTabs.VideoEditor || isStyleWorkspace(tab));
}

/** @param {Project} project Document ouvert. @returns {string|undefined} Identifiant dans la composition. */
export function selectedLayer(project: Project): string | undefined {
	const editor = project.projectEditorState;
	const styles = editor.stylesEditor;
	if (
		editor.currentTab === ProjectEditorTabs.Animations &&
		styles.animationTab === 'animation' &&
		styles.screenMode
	)
		return project.content.screenEffects[styles.screenId]
			? styles.screenId
			: getOverlayLayerOrder(project.content).findLast((k) => project.content.screenEffects[k]);
	const state = textSelection(project);
	if (state.compositionId && (state.layer === 'overlay' || !state.layer))
		return state.compositionId;
	if (state.layer) return state.layer;
	const media = inspectedMedia();
	return media?.track.type === TrackType.Video ? 'track:' + media.track.id : undefined;
}

/** @param {Project} project Document. @param {string} id Calque. @param {number} time Temps présenté.
 * @returns {void} Sélectionne sans déplacer la tête de lecture. */
export function chooseLayer(project: Project, id: string, time: number): void {
	if (project.content.screenEffects[id]) return inspectScreen(project, id);
	project.projectEditorState.stylesEditor.screenMode = false;
	const selection = textSelection(project);
	const timeline = project.content.timeline;
	if (id.startsWith('track:')) {
		const track = timeline.tracks.find((t) => t.id === Number(id.slice(6)));
		if (!track) return;
		const clip = track.getCurrentClip(time) ?? track.clips[0];
		selectTimelineClip(track, clip?.id ?? null);
		if (!clip) selection.compositionId = id;
	} else {
		const overlay = id === 'overlay-svg';
		selectPreviewLayer(project, overlay ? 'overlay' : id, time);
		if (overlay) selection.compositionId = id;
	}
}

/** @param {Project} project Document. @param {string} id Cible. @param {LayerAction} action Commande commune.
 * @param {string[]} [visible] Calques du filtre. @returns {void} */
export function runLayerAction(
	project: Project,
	id: string,
	action: LayerAction,
	visible?: string[]
): void {
	const content = project.content;
	if (action === 'LAYER_REVEAL') {
		chooseLayer(project, id, project.projectEditorState.timeline.cursorPosition);
		inspector.open = project.projectEditorState.videoPreview.showLayers = true;
		textSelection(project).reveal = id;
		return;
	}
	if (action === 'LAYER_LOCK' && layerFlags(content, id).inheritedLock) {
		explainInheritedLock(inheritedLockLabel(project, id, get(touchTimeline)));
		return;
	}
	if (action === 'LAYER_LOCK' || action === 'LAYER_HIDE')
		toggleLayer(content, id, action === 'LAYER_LOCK' ? 'locked' : 'hidden');
	else {
		const delta = {
			LAYER_FRONT: Infinity,
			LAYER_FORWARD: 1,
			LAYER_BACKWARD: -1,
			LAYER_BACK: -Infinity
		}[action];
		if (layerFlags(content, id).locked) return;
		moveOverlayLayer(content, id, delta, Math.abs(delta) === 1 ? visible : undefined);
	}
	projectChanged(project, 'clips');
}

/** @param {StylesData} styles Cible. @param {StyleName} name Interrupteur.
 * @param {number} start Début inclus. @param {number} end Fin exclue. @param {number} [clip] Surcharge locale.
 * @returns {boolean} Activation pendant au moins une partie de la plage. */
function enabled(
	styles: StylesData,
	name: StyleName,
	start: number,
	end: number,
	clip?: number
): boolean {
	return (
		start < end &&
		(!!styles.getEffectiveValue(name, clip, start) ||
			styles
				.getEffectiveKeyframes(name, clip)
				.some((k) => k.time > start && k.time < end && !!k.value))
	);
}

/** @param {Project} project Projet ouvert.
 * @returns {Set<string>} Calques utilisés sur la durée du montage, avant masquage dans la pile. */
export function usedLayers(project: Project): Set<string> {
	const { timeline, videoStyle, projectTranslation } = project.content;
	const global = videoStyle.getStylesOfTarget('global');
	const end = timeline.getLongestTrackDuration().ms;
	const used = new Set(Object.keys(project.content.screenEffects));
	const subs = timeline.getSubtitleTrack().clips.filter((c) => c instanceof ClipWithTranslation);
	for (const id of ['arabic', ...projectTranslation.addedTranslationEditions.map((e) => e.name)]) {
		if (!videoStyle.doesTargetStyleExist(id)) continue;
		const styles = videoStyle.getStylesOfTarget(id);
		if (
			subs.some(
				(c) =>
					(id === 'arabic' || !!c.translations[id]) &&
					enabled(styles, 'show-subtitles', c.startTime, c.endTime, c.id)
			)
		)
			used.add(id);
		else {
			const timing = styles.getEffectiveValue('background-timing', undefined, 0);
			if (timing === 'follow-subtitles') continue;
			const ranges =
				timing === 'always-visible'
					? [{ startTime: 0, endTime: end }]
					: normalizeTimedOverlayRanges(styles.getEffectiveValue('time-ranges', undefined, 0));
			if (
				ranges.some(
					(r) =>
						enabled(styles, 'background-enable', r.startTime, Math.min(end, r.endTime)) ||
						enabled(styles, 'border-enable', r.startTime, Math.min(end, r.endTime))
				)
			)
				used.add(id);
		}
	}
	if (enabled(global, 'audio-visualizer-enable', 0, end)) used.add('audio-visualizer');
	const speech = project.kind === 'speech';
	const verses = subs.filter((c): c is SubtitleClip => c instanceof SubtitleClip && c.surah > 0);
	if (
		!speech &&
		verses.some((c) => c.verse > 0 && enabled(global, 'show-verse-number', c.startTime, c.endTime))
	)
		used.add('verse-number');
	for (const id of ['ayah-container', 'surah-name', 'reciter-name'] as const) {
		if (speech && id !== 'reciter-name') continue;
		if (id === 'ayah-container' && !global.getEffectiveValue('ayah-container-image', undefined, 0))
			continue;
		if (id === 'surah-name' && !verses.length) continue;
		if (id === 'reciter-name') {
			const name = speech ? project.detail.speaker : project.detail.reciter;
			if (!name || name === 'not set' || name === 'Unknown speaker') continue;
		}
		const ranges = decorationRanges(project, id, 0) ?? [[0, end]];
		if (ranges.some(([a, b]) => enabled(global, `show-${id}`, a, Math.min(b, end)))) used.add(id);
	}
	// Les réglages du filtre et du cadre peuvent être surchargés par le plan sous le filtre.
	for (const track of timeline.tracks) {
		if (track.type === TrackType.Video) {
			if (track.clips.some((c) => c instanceof AssetClip)) used.add('track:' + track.id);
		} else if (track.type === TrackType.CustomClip) {
			for (const clip of track.clips)
				if (clip instanceof CustomTextClip && clip.endTime > clip.startTime)
					used.add('custom:' + clip.id);
		}
	}
	const order = getOverlayLayerOrder(project.content);
	const below = new Set(order.slice(0, order.indexOf('overlay')));
	const media = videoSchedule(project).filter(
		({ trackId, clip }) => below.has('track:' + trackId) && !clip.adjustments.naturalSize
	);
	const local = media.some(
		({ clip }) => global.overrides[clip.id] || global.overrideKeyframes[clip.id]
	);
	const cuts = local
		? [...new Set([0, end, ...media.flatMap((c) => [c.start, c.end])])].sort((a, b) => a - b)
		: [0, end];
	for (let i = 1; i < cuts.length; i++) {
		const a = cuts[i - 1],
			b = cuts[i];
		const clip = local
			? media.findLast((c) => c.start <= a && (c.end > a || !c.end))?.clip.id
			: undefined;
		if (enabled(global, 'video-frame-enable', a, b, clip)) used.add('video-frame');
		if (!enabled(global, 'overlay-enable', a, b, clip)) continue;
		used.add('overlay');
		const css = global.getEffectiveValue('overlay-custom-css', clip, a);
		if (css && !used.has('overlay-svg')) {
			const styles: Record<string, unknown> = { 'overlay-custom-css': css };
			applyNativeCss({ id: 'global', z: 0, runs: [], styles }, [1, 1]);
			if (styles['overlay-svg']) used.add('overlay-svg');
		}
	}
	return used;
}
