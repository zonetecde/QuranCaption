import {
	applyTimelineEdit,
	planTimelineMove,
	planTimelineTrim,
	type TimelineEditPlan
} from '$lib/editor/timeline/timelineEdits';
import type { Project } from '$lib/classes/project/Project';
import type { StyleName } from '$lib/classes/styles/types';
import {
	admissible,
	exportSettings,
	bounded,
	excluded,
	motion,
	record,
	scalar,
	screenPatch,
	visualTypes,
	type Change
} from './aiContract';
import {
	clipParameters,
	clipValue,
	setClipValue,
	type ClipParameter
} from '$lib/core/clipParameters';
import type { ExportState } from '$lib/classes/project/ProjectEditorState.svelte';
import { projectOf } from '$lib/editor/session/projectSession';
import { videoEncoding } from '$lib/services/export/videoEncoding';
import { retainedRanges } from '$lib/services/export/exportRanges';
import { isAndroid } from '$lib/platform/capabilities';
import { CustomTextClip, AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { customTextClip } from '$lib/editor/styles/textTrackStyles';
import { defaultAnimation } from '$lib/editor/styles/animations';
import {
	screenKinds,
	screenDefaults,
	screenCatalogue,
	validScreen,
	type ScreenKind
} from '$lib/core/screenEffects';
import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
import type { StyleOverrideValue } from '$lib/classes/styles/types';
import {
	parseAnimation,
	animationList,
	animationStack,
	animationVariantCounts,
	validAnimation
} from '$lib/classes/styles/definitions/animations';
import {
	layerFlags,
	isClipLocked,
	toggleLayer,
	placeLayer,
	getOverlayLayerOrder
} from '$lib/services/styles/OverlayLayerService';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import type { ProjectFile } from '$lib/core/document';
import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';

export type Proposal = {
	summary: string;
	changes: Change[];
	selection?: number[];
};
export type Reply = {
	message: string;
	links: { label: string; target: string }[];
	proposal?: Proposal | null;
	candidate?: ProjectFile;
};
/** @param {Project} project Projet affiché. @returns {string[]} Cibles modifiables sans lever de verrou. */
export function targets(project: Project) {
	const { content, kind } = project;
	const names = new Set([
		'arabic',
		...content.projectTranslation.addedTranslationEditions.map((e) => e.name)
	]);
	return [
		'project',
		...(content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms > 0 ? ['export'] : []),
		...content.timeline.tracks.flatMap((track) =>
			track.locked
				? []
				: track.clips.flatMap((clip) =>
						clip instanceof CustomTextClip &&
						!clip.translationNote &&
						!content.layerFlags['custom:' + clip.id]?.locked
							? ['custom:' + clip.id]
							: []
					)
		),
		...content.videoStyle.styles
			.map((s) => s.target)
			.filter((t) => {
				const base = kind === 'speech' && !names.has(t) ? t.replace(/-(citation|quran)$/, '') : t;
				return (
					(t === 'global' || names.has(base)) &&
					!layerFlags(content, base).locked &&
					!layerFlags(content, t).locked
				);
			})
	];
}
/** @param {unknown} value Nom proposé, y compris depuis l’historique local.
 * @returns {boolean} Vérifie le nom avant toute modification du projet. */
function validName(value: unknown): value is string {
	return (
		typeof value === 'string' &&
		value.length <= 160 &&
		!!value.trim() &&
		!/[\\/:*?"<>|]/.test(value) &&
		!Array.from(value).some((c) => c.charCodeAt(0) < 32)
	);
}

/** @param {Reply} reply Réponse non fiable. @param {ProjectFile} [source] Document transmis.
 * @returns {void} Refuse tout écart du candidat complet hors du renommage autorisé. */
export function validateReply(reply: Reply, source?: ProjectFile) {
	const invalid = new Error(get(LL).editor.manualAi.invalid());
	if (
		!reply ||
		typeof reply.message !== 'string' ||
		!reply.message.trim() ||
		reply.message.length > 12000 ||
		/^\s*[{[]/.test(reply.message) ||
		!Array.isArray(reply.links) ||
		reply.links.some((l) => typeof l?.label !== 'string' || typeof l.target !== 'string')
	)
		throw invalid;
	const proposal = reply.proposal;
	if (!proposal) {
		if (reply.candidate) throw invalid;
		return;
	}
	const { changes, summary } = proposal;
	if (
		!source ||
		typeof summary !== 'string' ||
		!summary.trim() ||
		!Array.isArray(changes) ||
		!admissible(changes, proposal.selection?.length ?? 0)
	)
		throw invalid;
	const rename = changes.find((c) => c.target === 'project');
	if (rename) {
		const { key, value } = rename;
		if (key !== 'name' || !validName(value) || value === source.detail.name) throw invalid;
		const expected = { ...source, detail: { ...source.detail, name: value } };
		if (!same(JSON.parse(JSON.stringify(expected)), reply.candidate)) throw invalid;
	} else if (reply.candidate) throw invalid;
}

/** @param {Project} project Projet de la requête.
 * @param {Proposal} proposal Changements proposés.
 * @param {ExportState} [output] Réglages d’export de cette session.
 * @returns {object} Différences validées et transaction synchrone.
 */
export function prepare(project: Project, proposal: Proposal, output?: ExportState) {
	const { content } = project;
	const { videoStyle, timeline } = content;
	const copy = get(LL).editor.manualAi;
	const invalid = new Error(copy.invalid());
	const selected = proposal.selection ?? [];
	const available = new Set(targets(project));
	if (!admissible(proposal.changes, selected.length) || new Set(selected).size !== selected.length)
		throw invalid;
	const clips = new Map(
		timeline.tracks.flatMap((track) =>
			track.clips.map((clip) => [clip.id, { clip, track }] as const)
		)
	);
	if (selected.some((id) => clips.get(id)?.clip.type !== 'Subtitle')) throw invalid;
	const diffs: { target: string; key: string; before: unknown; after: unknown; clip?: number }[] =
		[];
	const edits: (() => void)[] = [];
	let montage: TimelineEditPlan | null = null;
	for (const { target, key, value, scope, time } of proposal.changes) {
		const local = scope !== undefined && scope !== 'project';
		const specific = scope?.startsWith('clip:') ? Number(scope.slice(5)) : undefined;
		if (specific !== undefined && clips.get(specific)?.clip.type !== 'Subtitle') throw invalid;
		if (target.startsWith('clip:')) {
			const item = clips.get(Number(target.slice(5)));
			if (local || !item || isClipLocked(content, item.track, item.clip.id)) throw invalid;
			const { clip } = item;
			if (['move', 'trimStart', 'trimEnd'].includes(key)) {
				if (
					proposal.changes.length !== 1 ||
					time !== undefined ||
					!bounded(value, 0, 86400000) ||
					!Number.isInteger(value) ||
					(!(clip instanceof AssetClip) && clip.type !== 'Subtitle')
				)
					throw invalid;
				if (
					(key === 'trimStart' && value <= clip.startTime) ||
					(key === 'trimEnd' && value >= clip.endTime)
				)
					throw invalid;
				montage =
					key === 'move'
						? planTimelineMove(project, clip.id, [clip.id], value)
						: planTimelineTrim(
								project,
								clip.id,
								[clip.id],
								key === 'trimStart' ? 'start' : 'end',
								value
							);
				if (!montage) throw invalid;
				// Un déplacement ne doit pas écraser un autre clip ni déplacer une piste à son insu.
				for (const [track, placements] of montage.clips) {
					if (placements.length !== track.clips.length) throw invalid;
					for (const placement of placements) {
						const source = clips.get(placement.id);
						if (!source || source.track !== track || placement.clip.id !== placement.id)
							throw invalid;
						const { startTime, endTime } = source.clip;
						if (startTime === placement.startTime && endTime === placement.endTime) continue;
						if (placement.id !== clip.id && !montage.movingIds.includes(placement.id))
							throw invalid;
						if (
							placement.id === clip.id &&
							value !== (key === 'trimEnd' ? placement.endTime : placement.startTime)
						)
							throw invalid;
						diffs.push({
							target: 'clip:' + placement.id,
							key,
							before: startTime + ' – ' + endTime + ' ms',
							after: placement.startTime + ' – ' + placement.endTime + ' ms'
						});
					}
				}
				if (!diffs.some((d) => d.target === target)) throw invalid;
				continue;
			}
			if (
				project.kind === 'speech' &&
				clip instanceof SpeechClip &&
				key.startsWith('part:') &&
				time === undefined
			) {
				const part = clip.parts.find((p) => p.id === key.slice(5));
				if (
					!part ||
					part.type === 'quran' ||
					typeof value !== 'string' ||
					value.length > 5000 ||
					part.inlineStyleRuns?.length
				)
					throw invalid;
				diffs.push({ target, key, before: part.text, after: value });
				edits.push(() =>
					clip.setParts(clip.parts.map((p) => (p.id === part.id ? { ...part, text: value } : p)))
				);
				continue;
			}
			if (!(clip instanceof AssetClip)) throw invalid;
			if (key === 'fadeIn' || key === 'fadeOut') {
				if (time !== undefined || !bounded(value, 0, clip.endTime - clip.startTime)) throw invalid;
				diffs.push({ target, key, before: clip.adjustments[key] ?? 0, after: value });
				edits.push(() => {
					clip.adjustments[key] = value;
				});
				continue;
			}
			if (!Object.hasOwn(clipParameters, key)) throw invalid;
			const param = key as ClipParameter;
			const [, min, max] = clipParameters[param];
			if (
				!bounded(value, min, max) ||
				(time !== undefined && !bounded(time, 0, clip.endTime - clip.startTime)) ||
				(clip.curves[param]?.length && time === undefined)
			)
				throw invalid;
			diffs.push({ target, key, before: clipValue(clip, param, time ?? 0), after: value });
			edits.push(() =>
				setClipValue(
					clip,
					param,
					time ?? 0,
					value,
					time !== undefined && !clip.curves[param]?.length ? 'toggle' : 'edit'
				)
			);
			continue;
		}
		if (!available.has(target)) throw new Error(copy.locked() + ' — ' + target);
		if (target === 'export') {
			const duration = timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
			const state = output;
			if (!state || projectOf(state) !== project) throw invalid;
			if (
				local ||
				time !== undefined ||
				key !== 'settings' ||
				!record(value) ||
				!exportSettings(value, project.kind === 'speech', duration) ||
				(isAndroid && value.selectedChoice === 'images')
			)
				throw invalid;
			const patch = {
				...value,
				...('videoStartTime' in value || 'skipRanges' in value
					? { rangeInitialized: true, exportRangeMode: 'time' }
					: {})
			};
			const candidate = { ...state, ...patch } as typeof state;
			if (
				videoEncoding(candidate, candidate.videoCodec).invalid ||
				(candidate.exportWithoutBackground && ('videoCodec' in value || 'bitrate' in value))
			)
				throw invalid;
			for (const [k, v] of Object.entries(patch)) {
				const before = state[k as keyof typeof state];
				if (k !== 'rangeInitialized' && !same(before, v))
					diffs.push({ target, key: k, before, after: v });
			}
			edits.push(() => {
				Object.assign(state, patch);
				if (!retainedRanges(project, state.videoStartTime, state.videoEndTime || duration).length)
					throw invalid;
			});
			continue;
		}
		if (target === 'project') {
			if (key !== 'name' || !validName(value) || local || time !== undefined) throw invalid;
			if (value !== project.detail.name) {
				diffs.push({ target, key, before: project.detail.name, after: value });
				edits.push(() => {
					project.detail.name = value;
				});
			}
			continue;
		}
		if (target === 'global' && local) throw invalid;
		if (target === 'global' && key.startsWith('screen:')) {
			if (time !== undefined || layerFlags(content, key).locked) throw invalid;
			const existing = content.screenEffects[key];
			const kind = existing?.kind ?? (key.slice(7) as ScreenKind);
			if (!screenKinds.includes(kind)) throw invalid;
			if (value === null && existing) {
				diffs.push({ target, key, before: existing.kind, after: null });
				edits.push(() => editScreen(content, key));
				continue;
			}
			if (!record(value) || !screenPatch(value, screenCatalogue[kind].controls)) throw invalid;
			const { behind, controls, ...patch } = value;
			const base = existing ?? screenDefaults(kind);
			const effect = {
				...base,
				...patch,
				controls: { ...base.controls, ...(record(controls) ? controls : {}) }
			};
			if (!validScreen(effect)) throw invalid;
			diffs.push({ target, key, before: existing?.kind, after: value });
			edits.push(() => {
				const id = existing ? key : addScreens(content, [effect]);
				if (existing) editScreen(content, id, effect);
				if (behind) {
					const order = getOverlayLayerOrder(content);
					const first = order.find(
						(k) =>
							k === 'arabic' ||
							k.startsWith('custom:') ||
							content.projectTranslation.addedTranslationEditions.some((e) => e.name === k)
					);
					if (first) placeLayer(content, id, first, false);
				}
			});
			continue;
		}
		if (target === 'global' && Object.values(content.layerFlags).some((f) => f.locked))
			throw invalid;
		if (key === 'above' || key === 'below') {
			if (
				local ||
				time !== undefined ||
				typeof value !== 'string' ||
				value === target ||
				![target, value].every(
					(id) =>
						available.has(id) &&
						(id === 'arabic' ||
							content.projectTranslation.addedTranslationEditions.some((e) => e.name === id))
				)
			)
				throw invalid;
			const order = getOverlayLayerOrder(content);
			diffs.push({ target, key, before: order.indexOf(target) + 1, after: value });
			edits.push(() => placeLayer(content, target, value, key === 'above'));
			continue;
		}
		if (key === 'hidden') {
			if (
				local ||
				time !== undefined ||
				typeof value !== 'boolean' ||
				(target !== 'arabic' &&
					!content.projectTranslation.addedTranslationEditions.some((e) => e.name === target))
			)
				throw invalid;
			const before = !!layerFlags(content, target).hidden;
			if (before !== value) {
				diffs.push({ target, key, before, after: value });
				edits.push(() => toggleLayer(content, target, 'hidden'));
			}
			continue;
		}
		const id = (key === 'fade' ? 'animation-0' : key) as StyleName;
		const group = videoStyle.styles.find((t) => t.target === target);
		const custom = customTextClip(project, target);
		const children = custom?.category?.getCompositeStyle()?.value;
		const style = custom
			? (custom.category?.getStyle(id) ??
				(Array.isArray(children) ? children.find((s) => 'id' in s && s.id === id) : undefined))
			: group?.findStyle(id);
		if (
			(!group && !custom) ||
			(custom && (local || time !== undefined || custom.translationNote)) ||
			!style ||
			!('valueType' in style) ||
			(style.valueType === 'time-ranges' && (local || time !== undefined)) ||
			style.quickPreset ||
			excluded.includes(id) ||
			!visualTypes.includes(style.valueType)
		)
			throw invalid;
		for (const clip of specific !== undefined ? [specific] : local ? selected : [undefined]) {
			const clipIds = clip === undefined ? [] : [clip];
			if ((group?.getEffectiveKeyframes(id, clip) ?? style.keyframes).length && time === undefined)
				throw invalid;
			if (
				time !== undefined &&
				(!bounded(time, 0, timeline.getLongestTrackDuration().ms) ||
					style.valueType === 'dimension')
			)
				throw invalid;
			const old = group ? group.getEffectiveValue(id, clip, time) : style.value;
			let next: unknown = value;
			let before: unknown = old;
			let after: unknown = value;
			if (style.valueType === 'animation') {
				const family = Number(id.slice(10));
				const previous = parseAnimation(old);
				if (key === 'fade') {
					if (target === 'global' || !bounded(value, 1, 3600000)) throw invalid;
					const changed = previous?.variant === 0 ? previous : defaultAnimation(0, 0);
					const sync = changed.sync && changed.sync !== 'fixed';
					next = JSON.stringify({
						...changed,
						duration: value,
						...(sync ? { sync: 'fixed' } : {})
					});
					before =
						previous?.variant === 0 && !sync
							? (previous.duration ?? 1000) + ' ms'
							: (previous ?? '—');
					after =
						sync || (previous && previous.variant !== 0) ? JSON.parse(String(next)) : value + ' ms';
				} else {
					if (!motion(value, animationVariantCounts[family])) throw invalid;
					if (value === null) next = '';
					else {
						if (!record(value)) throw invalid;
						const variant =
							typeof value.variant === 'number' ? value.variant : (previous?.variant ?? 0);
						const items = animationList(previous);
						const index = items.findIndex((v) => v.variant === variant);
						const item = { ...(items[index] ?? defaultAnimation(family, variant)), ...value };
						if (index >= 0) items[index] = item;
						else if (family < 2) items.splice(0, items.length, item);
						else items.push(item);
						next = JSON.stringify(animationStack(items));
					}
					before = previous ?? '—';
					after = next ? JSON.parse(String(next)) : null;
				}
				if (typeof next !== 'string' || !validAnimation(id, next)) throw invalid;
			} else if (!scalar(value, style)) throw invalid;
			if (same(old, next) && time === undefined) continue;
			diffs.push({ target, key, clip, before, after });
			edits.push(() => {
				if (custom) {
					// Figer l’héritage pour que l’inspecteur ne propage pas une retouche locale à la piste.
					if (id !== 'text' && !custom.inheritedStyles.some((s) => s.id === id))
						custom.inheritedStyles = [...custom.inheritedStyles, style.clone()];
					style.value = next as typeof style.value;
				} else if (time !== undefined)
					group!.setKeyframe(id, time, next as StyleOverrideValue, clipIds);
				else
					applyStyleMutation({
						videoStyle,
						target,
						style,
						value: next,
						clipIds,
						applyBaseValue: (v) => {
							style.value = v;
						}
					});
			});
		}
	}
	return {
		diffs,
		/** @returns {void|Promise<void>} Écrit toutes les différences dans le même historique. */
		apply() {
			if (montage)
				return applyTimelineEdit(project, montage).then((ok) => {
					if (!ok) throw invalid;
				});
			getProjectSession(project).history.track('community AI', () => {
				for (const edit of edits) edit();
			});
			projectChanged(project, 'style');
		}
	};
}

/** @param {unknown} a Document attendu. @param {unknown} b Candidat reçu.
 * @returns {boolean} Compare aussi les clés sans dépendre de leur ordre après validation serveur. */
function same(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (
		!a ||
		!b ||
		typeof a !== 'object' ||
		typeof b !== 'object' ||
		Array.isArray(a) !== Array.isArray(b)
	)
		return false;
	return (
		Object.keys(a).length === Object.keys(b).length &&
		Object.keys(a).every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
	);
}
