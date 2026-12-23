import { AssetType, TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { removeTransition, setTransition } from '$lib/editor/timeline/timelineTransitions';
import type { TrackTransition } from '$lib/core/transitions';
import {
	editionState,
	restoreEdition,
	addEdition,
	refreshEditions,
	type EditionState
} from './batchEditions';
import type { Edition } from '$lib/classes/translations/Edition';

import type { Project } from '$lib/classes/project/Project';
import { AssetClip, CustomClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { getImageClips, exportImageClips, importImageClips } from '../styles/imageClips';
import {
	exportCustomStyleClips,
	importCustomStyleClips
} from '../styles/ProjectStyleContentService';
import {
	getOverlayLayerOrder,
	applyLayerOrder,
	layerFlags,
	isClipLocked
} from '../styles/OverlayLayerService';
import { ProjectService } from '../project/ProjectService';
import { BatchService } from './BatchService';
import { join } from '@tauri-apps/api/path';
import { durationBetweenMs } from '$lib/core/time';
import { copyFile, exists, mkdir } from '@tauri-apps/plugin-fs';
import { globalState } from '$lib/runes/globalState.svelte';
import { readText, saveText } from '$lib/classes/styles/styleDocument';
import {
	importingPreset,
	applyStylePresetToProject
} from '../styles/StylePresetApplicationService';
import type { History } from '$lib/core/History';

type Values = Record<string, unknown>;
type Change = { key: string; before: unknown; after: unknown };
type Job = { applied: Map<number, Change[]>; batchId: number; retryOf?: Job };
const settings = [
	'videoCodec',
	'fps',
	'encoder',
	'bitrate',
	'keyframes',
	'audioKbps',
	'crf',
	'preset',
	'outputSize'
];
const editionLabels = new Set([
	'add translations',
	'add translation languages',
	'add translation language',
	'remove translation'
]);
const styles = new Set([
	'edit screen',
	'move layer',
	'set style',
	'set style value',
	'adjust style slider',
	'reset style',
	'apply text animation',
	'apply style effect',
	'toggle style keyframe',
	'resize subtitle',
	'drag style position',
	'style words',
	'toggle layer hidden'
]);
const media = new Set([
	'set clip start',
	'set clip end',
	'set transition',
	'remove transition',
	'remove timeline clips',
	'remove timeline track',
	'paste timeline clips',
	'append media',
	'add asset at cursor',
	'add asset clip',
	'add custom clip',
	'edit custom text',
	'set custom clip style',
	'set custom text style',
	'edit timeline',
	'drag style position',
	'resize subtitle',
	'drag shared image',
	'adjust visual clip',
	'image zoom',
	'toggle clip keyframe',
	'reset clip settings',
	'apply text animation',
	'set style value',
	'adjust style slider',
	'toggle text keyframe',
	'reset text settings'
]);
const undo: Job[] = [],
	redo: Job[] = [];
let pending = Promise.resolve();
let bound: History | undefined;
let command: Job | undefined;
export const collective = $state({ busy: false, report: [] as string[] });
/** @returns {Promise<void>} Fin des écritures avant navigation. */
export function flushEdits(): Promise<void> {
	return pending;
}
/** @returns {void} Termine le contexte sans conserver les documents ouverts. */
export function clearEdits(): void {
	if (bound) bound.command = undefined;
	bound = undefined;
	command = undefined;
	undo.length = redo.length = 0;
	collective.report = [];
}
/** @param {Project} p Projet de départ. @returns {number[]} Portée figée au début du geste. */
export function recipients(p: Project): number[] {
	const s = globalState.shared.batchReview;
	if (
		!s.active ||
		s.batchId !== p.detail.batchId ||
		s.currentProjectId !== p.detail.id ||
		p !== globalState.currentProject ||
		s.isNavigating
	)
		return [];
	const ids =
		s.writeScope === 'entireScope'
			? s.members
			: s.writeScope === 'selectedScope'
				? s.selection
				: undefined;
	return ids?.includes(p.detail.id) ? [...new Set(ids)] : [];
}
/** @param {unknown} a Premier état. @param {unknown} b Second état. @returns {boolean} Égalité des valeurs persistables. */
function same(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}
/** @param {Project} p Session propriétaire. @param {string} label Commande explicite. @returns {Values} Champs partageables, sans les surcharges de passages. */
function capture(p: Project, label: string): Values {
	const out: Values = {};
	const { content } = p;
	const preset = label === 'import styles';
	if (label === 'edit screen' || label === 'toggle layer hidden' || preset) {
		const order = getOverlayLayerOrder(content);
		for (const [id, effect] of Object.entries(content.screenEffects))
			out[JSON.stringify(['screen', id])] = {
				effect,
				hidden: !!content.layerFlags[id]?.hidden,
				position: order.indexOf(id)
			};
	}
	if (label === 'move layer' || preset)
		out[JSON.stringify(['order'])] = getOverlayLayerOrder(content);
	if (editionLabels.has(label))
		for (const e of content.projectTranslation.addedTranslationEditions)
			out[JSON.stringify(['edition', e.name])] =
				label === 'remove translation' ? editionState(p, e.name) : { edition: e };
	if (label === 'batch export settings')
		for (const key of settings)
			out[JSON.stringify(['export', key])] = Reflect.get(p.projectEditorState.export, key);
	if ((styles.has(label) && label !== 'edit screen') || preset) {
		for (const target of content.videoStyle.styles) {
			for (const category of target.categories)
				for (const property of category.styles) {
					if (
						property.valueType === 'composite' ||
						['riwayah', 'reciter-name'].includes(property.id) ||
						(!preset && (property.id === 'video-dimension' || property.id.endsWith('-time-ranges')))
					)
						continue;
					for (const field of ['value', 'keyframes', 'quickPreset'] as const)
						out[JSON.stringify(['style', target.target, category.id, property.id, field])] =
							property[field];
				}
		}
		if (label === 'toggle layer hidden')
			for (const e of content.projectTranslation.addedTranslationEditions)
				out[JSON.stringify(['visible', e.name])] = !!layerFlags(content, e.name).hidden;
	}
	if (preset || media.has(label) || label.startsWith('clip ')) {
		const ids = new Set(getImageClips(content).map((c) => c.id));
		const images = new Map(exportImageClips(content, ids).map((r) => [r.id, r]));
		const texts = new Map(
			exportCustomStyleClips(
				content,
				new Set(
					content.timeline.tracks
						.filter((t) => !Reflect.get(t, 'footnoteEdition') && !Reflect.get(t, 'freeSubtitle'))
						.flatMap((t) =>
							t.clips.filter((c) => c instanceof CustomClip && c.category).map((c) => c.id)
						)
				)
			).map((r) => [r.id, r])
		);
		if (label === 'set transition' || label === 'remove transition')
			for (const t of content.timeline.tracks)
				if (t.type === TrackType.Video)
					for (const cut of t.transitions)
						out[JSON.stringify(['transition', cut.outgoingId, cut.incomingId])] = cut;
		for (const track of content.timeline.tracks)
			for (const clip of track.clips) {
				if (clip instanceof AssetClip && track.type === TrackType.Video) {
					const asset = content.getAssetById(clip.assetId);
					if (asset.metadata.batchPrimaryMedia) continue;
					if (asset.type === AssetType.Video) {
						out[JSON.stringify(['video', clip.id])] = {
							filePath: asset.filePath,
							startTime: clip.startTime,
							endTime: clip.endTime,
							sourceStartTime: clip.sourceStartTime,
							adjustments: clip.adjustments,
							curves: clip.curves,
							trackId: track.id
						};
						continue;
					}
					if (clip.linkId != null || !ids.has(clip.id)) continue;
					const row = images.get(clip.id);
					out[JSON.stringify(['image', clip.id])] = row && {
						...row,
						presetOrigin: clip.presetOrigin
					};
				} else if (
					clip instanceof CustomClip &&
					clip.category &&
					!Reflect.get(track, 'footnoteEdition') &&
					!Reflect.get(track, 'freeSubtitle')
				) {
					const row = texts.get(clip.id);
					out[JSON.stringify(['text', clip.id])] = row && {
						...row,
						presetOrigin: clip.presetOrigin
					};
				}
			}
	}
	return JSON.parse(JSON.stringify(out));
}
/** @param {Values} before Valeurs initiales. @param {Values} after Valeurs finales. @returns {Change[]} Seuls les champs modifiés. */
export function differences(before: Values, after: Values): Change[] {
	const changes: Change[] = [];
	for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
		const a = before[key],
			z = after[key];
		if (same(a, z)) continue;
		const [kind, id] = JSON.parse(key);
		if (kind === 'edition' && a && z) continue;
		if ((kind === 'image' || kind === 'text' || kind === 'video') && a && z) {
			// Une plage est atomique pour éviter une durée négative lors d’un déplacement.
			/** @param {Values} row Clip sérialisé. @returns {unknown[]} Bornes du clip. */
			const range = (row: Values) => [row.startTime, row.endTime];
			if (!same(range(a as Values), range(z as Values)))
				changes.push({
					key: JSON.stringify([kind, id, 'range']),
					before: range(a as Values),
					after: range(z as Values)
				});
			for (const field of [
				'adjustments',
				'curves',
				'animateImageZoom',
				'imageZoomEnd',
				'category'
			]) {
				const left = (a as Values)[field],
					right = (z as Values)[field];
				if (same(left, right)) continue;
				if (field === 'category') {
					/** @param {Values} x Valeurs initiales. @param {Values} y Valeurs finales. @param {string[]} path Chemin de la propriété. @returns {void} */
					const visit = (x: Values, y: Values, path: string[]): void => {
						for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
							const prev = x[k],
								next = y[k];
							if (same(prev, next)) continue;
							if (
								prev &&
								next &&
								typeof prev === 'object' &&
								typeof next === 'object' &&
								!Array.isArray(prev) &&
								!Array.isArray(next)
							)
								visit(prev as Values, next as Values, [...path, k]);
							else
								changes.push({
									key: JSON.stringify([kind, id, field, [...path, k]]),
									before: prev,
									after: next
								});
						}
					};
					visit(left as Values, right as Values, []);
				} else if (field === 'adjustments' || field === 'curves') {
					for (const name of new Set([
						...Object.keys((left as Values) ?? {}),
						...Object.keys((right as Values) ?? {})
					])) {
						const x = (left as Values)?.[name],
							y = (right as Values)?.[name];
						if (!same(x, y))
							changes.push({ key: JSON.stringify([kind, id, field, name]), before: x, after: y });
					}
				} else changes.push({ key: JSON.stringify([kind, id, field]), before: left, after: right });
			}
		} else changes.push({ key, before: a, after: z });
	}
	return changes;
}
/** @param {Project} target Projet concerné. @param {Change} change Propriété visée. @param {boolean} reverse Annulation.
 * @param {boolean} replay Vérifier la valeur connue. @returns {Change} Valeurs réellement remplacées. */
function apply(target: Project, change: Change, reverse: boolean, replay: boolean): Change {
	const { content } = target;
	const [kind, id, field, name, part] = JSON.parse(change.key);
	const next = reverse ? change.before : change.after,
		expected = reverse ? change.after : change.before;
	let owner: object, key: string;
	if (kind === 'screen') {
		if (content.layerFlags[id]?.locked) throw Error('LOCKED');
		const order = getOverlayLayerOrder(content);
		const effect = content.screenEffects[id];
		const before = effect
			? JSON.parse(
					JSON.stringify({
						effect,
						hidden: !!content.layerFlags[id]?.hidden,
						position: order.indexOf(id)
					})
				)
			: undefined;
		if (replay && !same(before, expected)) throw Error('CONFLICT');
		if (!replay && !before && expected) throw Error('LOCAL_ELEMENT');
		const value = next as typeof before;
		if (value) {
			content.screenEffects[id] = structuredClone(value.effect);
			content.layerFlags[id] = { hidden: value.hidden };
			if (!before) {
				order.splice(replay ? value.position : order.length, 0, id);
				content.overlayLayerOrder = order;
			}
		} else {
			delete content.screenEffects[id];
			delete content.layerFlags[id];
			content.overlayLayerOrder = order.filter((k) => k !== id);
		}
		return {
			...change,
			before,
			after: value ? { ...value, position: order.indexOf(id) } : undefined
		};
	}
	if (kind === 'order') {
		const before = getOverlayLayerOrder(content);
		if (replay && !same(before, expected)) throw Error('CONFLICT');
		const requested = next as string[];
		const common = requested.filter(
			(name) => before.includes(name) && !layerFlags(content, name).locked
		);
		const slots = new Set(common);
		const order = before.map((name) => (slots.has(name) ? common.shift()! : name));
		if (!replay && same(before, order)) throw Error('LOCAL_ELEMENT');
		applyLayerOrder(content, order);
		return { ...change, before, after: order };
	}
	if (kind === 'transition') {
		const track = content.timeline.tracks.find(
			(t) =>
				t.type === TrackType.Video &&
				t.clips.some((c) => c.id === id) &&
				t.clips.some((c) => c.id === field)
		);
		if (!track || [id, field].some((n) => isClipLocked(content, track, n)))
			throw Error('MISSING_OR_LOCKED');
		const prior = track.transitions.find((t) => t.outgoingId === id && t.incomingId === field);
		if (replay && !same(prior, expected)) throw Error('CONFLICT');
		if (
			next
				? !setTransition(target, track, next as TrackTransition)
				: !prior || !removeTransition(target, track, prior)
		)
			throw Error('INVALID_TRANSITION');
		return {
			...change,
			before: prior,
			after: track.transitions.find((t) => t.outgoingId === id && t.incomingId === field)
		};
	}
	if (kind === 'edition') {
		const state = editionState(target, id);
		if (replay && !same(state, expected)) throw Error('CONFLICT');
		restoreEdition(target, id, next as EditionState | undefined);
		return { ...change, before: state };
	}
	if (kind === 'style') {
		if (layerFlags(content, id === 'global' ? field : id.replace(/-(quran|citation)$/, '')).locked)
			throw Error('LOCKED');
		const style = content.videoStyle.styles
			.find((t) => t.target === id)
			?.categories.find((c) => c.id === field)
			?.styles.find((s) => s.id === name);
		if (!style) throw Error('MISSING_STYLE ' + id);
		owner = style;
		key = part;
	} else if (kind === 'visible') {
		if (
			!content.projectTranslation.addedTranslationEditions.some((e) => e.name === id) ||
			layerFlags(content, id).locked
		)
			throw Error('EDITION_UNAVAILABLE');
		const prior = !!layerFlags(content, id).hidden;
		if (replay && prior !== expected) throw Error('CONFLICT');
		content.timeline.translations[id] = {
			...content.timeline.translations[id],
			hidden: next === true
		};
		return { ...change, before: prior };
	} else if (kind === 'export') {
		owner = target.projectEditorState.export;
		key = id;
	} else {
		const track = content.timeline.tracks.find((t) => t.clips.some((c) => c.id === id));
		const clip = track?.clips.find((c) => c.id === id);
		if (!track || !clip || isClipLocked(content, track, id) || clip.linkId != null)
			throw Error('MISSING_OR_LOCKED');
		if (!field) {
			if (next !== undefined || track.transitions.length) throw Error('CONFLICT');
			const current = capture(target, 'edit timeline')[change.key];
			if (!current || (replay && !same(current, expected))) throw Error('CONFLICT');
			track.clips = track.clips.filter((c) => c !== clip);
			if (
				kind !== 'text' &&
				replay &&
				reverse &&
				!track.clips.length &&
				content.timeline.tracks.some((t) => t !== track && t.type === track.type)
			)
				content.timeline.tracks = content.timeline.tracks.filter((t) => t !== track);
			return { ...change, before: current };
		}
		if (field === 'range') {
			const before = [clip.startTime, clip.endTime];
			if (replay && !same(before, expected)) throw Error('CONFLICT');
			const [start, end] = next as number[];
			const limit = content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
			if (
				start < 0 ||
				end < start ||
				(limit && end > limit && !replay) ||
				track.transitions.length ||
				track.clips.some((c) => c !== clip && c.startTime < end && c.endTime > start)
			)
				throw Error('INVALID_DURATION');
			clip.startTime = start;
			clip.endTime = end;
			clip.duration = durationBetweenMs(start, end);
			return { ...change, before };
		}
		if (field === 'category' && clip instanceof CustomClip && clip.category) {
			const raw = saveText(clip.category);
			let cursor: Values = raw;
			for (const step of name.slice(0, -1)) cursor = (cursor[step] ??= {}) as Values;
			const last = name.at(-1),
				before = cursor[last];
			if (replay && !same(before, expected)) throw Error('CONFLICT');
			if (next === undefined) delete cursor[last];
			else cursor[last] = next;
			clip.category = readText(raw);
			return { ...change, before };
		}
		owner = name ? Reflect.get(clip, field) : clip;
		key = name ?? field;
	}
	const before = Reflect.get(owner, key);
	if (replay && !same(before, expected)) throw Error('CONFLICT');
	if (next === undefined && kind !== 'export' && kind !== 'style')
		Reflect.deleteProperty(owner, key);
	else Reflect.set(owner, key, structuredClone(next));
	return {
		...change,
		before: before === undefined ? undefined : JSON.parse(JSON.stringify(before))
	};
}
/** @param {Project} p Projet de destination. @param {string} kind Nature. @param {Values} row Clip adapté. @param {number} [id] Identité à restaurer.
 * @returns {Change} Identité et contenu enregistrés. */
function insert(p: Project, kind: string, row: Values, id?: number): Change {
	const { content } = p;
	const existing = new Set(content.timeline.tracks.flatMap((t) => t.clips.map((c) => c.id)));
	if (id && existing.has(id)) throw Error('CONFLICT');
	if (kind === 'video') {
		const asset = content.assets.find((a) => a.filePath === row.filePath);
		if (!asset || asset.type !== AssetType.Video) throw Error('MISSING_VIDEO');
		const clip = new AssetClip(Number(row.startTime), Number(row.endTime), asset.id);
		clip.sourceStartTime = Number(row.sourceStartTime);
		Object.assign(clip, {
			adjustments: structuredClone(row.adjustments),
			curves: structuredClone(row.curves)
		});
		const track = new AssetTrack(TrackType.Video);
		track.clips.push(clip);
		content.timeline.addTrack(track);
	} else if (kind === 'image') importImageClips(content, [row]);
	else importCustomStyleClips(content, [row]);
	const added = content.timeline.tracks.flatMap((t) => t.clips).find((c) => !existing.has(c.id));
	if (!added) throw Error('INVALID_ELEMENT');
	if (id) added.id = id;
	if (id && added instanceof CustomClip && row.category)
		added.category = readText(row.category as Values);
	if (
		id &&
		typeof row.trackId === 'number' &&
		!content.timeline.tracks.some((t) => t.id === row.trackId)
	) {
		const track = content.timeline.tracks.find((t) => t.clips.includes(added));
		if (track) track.id = row.trackId;
	}
	const key = JSON.stringify([kind, added.id]);
	return { key, before: undefined, after: capture(p, 'edit timeline')[key] };
}
/** @param {Project} p Projet cible. @param {Values} raw Élément ajouté. @param {number} duration Durée de la source.
 * @returns {Promise<Values>} Temps adaptés et fichier privé. */
async function prepare(p: Project, raw: Values, duration: number): Promise<Values> {
	const row = structuredClone(raw);
	const end = p.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
	if (row.sourceStartTime === undefined && !row.startTime && row.endTime === duration && end)
		row.endTime = end;
	else if (row.endTime === duration && end && row.startTime) {
		row.startTime = end - (duration - Number(row.startTime));
		row.endTime = end;
	}
	if (Number(row.startTime) < 0 || (end && Number(row.endTime) > end))
		throw Error('INVALID_DURATION');
	if (typeof row.filePath === 'string') {
		const dir = await ProjectService.getAssetFolderForProject(p.detail.id);
		await mkdir(dir, { recursive: true });
		const dest = await join(dir, crypto.randomUUID() + '.' + row.filePath.split('.').at(-1));
		if (await exists(dest)) throw Error('CONFLICT');
		await copyFile(row.filePath, dest);
		row.filePath = dest;
		if (row.sourceStartTime !== undefined) {
			const asset = p.content.addAssetHeadless(dest);
			if (!asset || asset.type !== AssetType.Video) throw Error('MISSING_VIDEO');
			await asset.ensureDurationLoaded();
			if (asset.durationLoadState !== 'success') throw Error('MISSING_VIDEO');
		}
	}
	return row;
}
/** @param {() => Promise<void>} work Commande sérialisée. @returns {void} */
function enqueue(work: () => Promise<void>): void {
	collective.busy = true;
	pending = pending
		.then(async () => {
			collective.report = [];
			await work();
		})
		.catch((e) => {
			collective.report.push(String(e));
		});
	const current = pending;
	void current.then(() => {
		if (current === pending) {
			collective.busy = false;
			// Actualiser les boutons après une éventuelle remise en attente des projets en conflit.
			bound?.onChange?.();
		}
	});
}
/** @param {Job} job Commande. @param {number[]} ids Portée figée. @param {number} source Identifiant visible. @param {number} duration Durée initiale.
 * @param {Map<string,number>} origins Pistes d'habillage avec une identité unique.
 * @param {object} [preset] Preset avec ses ressources et correspondances.
 * @returns {Promise<void>} Seules les écritures réussies entrent dans le journal. */
async function distribute(
	job: Job,
	ids: number[],
	source: number,
	duration: number,
	origins: Map<string, number>,
	preset?: ReturnType<typeof importingPreset.get>
): Promise<void> {
	const batch = await BatchService.load(job.batchId);
	const changes = job.applied.get(source)!;
	const sourceClips = new Map<string, string>();
	if (preset)
		for (const change of changes) {
			const origin = (change.after as Values | undefined)?.presetOrigin;
			if (typeof origin === 'string') sourceClips.set(origin, change.key);
		}
	for (const id of ids) {
		if (id === source) continue;
		if (!batch.projects.some((item) => item.projectId === id)) {
			collective.report.push(id + ' · MEMBERSHIP_CHANGED');
			continue;
		}
		try {
			const p = await ProjectService.load(id);
			if (p.detail.batchId !== batch.id || p.kind !== batch.kind) throw Error('MEMBERSHIP_CHANGED');
			if (preset) {
				const before = capture(p, 'import styles');
				getProjectSession(p).history.track('import styles', () =>
					applyStylePresetToProject({ projectContent: p.content, ...preset })
				);
				const applied = differences(before, capture(p, 'import styles'));
				if (applied.length) {
					await ProjectService.saveAndIndex(p);
					job.applied.set(id, applied);
					for (const change of applied) {
						const origin = (change.after as Values | undefined)?.presetOrigin;
						if (!origin || change.before !== undefined) continue;
						const matching = typeof origin === 'string' && sourceClips.get(origin);
						if (!matching) continue;
						const [kind, local] = JSON.parse(matching);
						(batch.sharedElements[kind + ':' + source + ':' + local] ??= { [source]: local })[id] =
							JSON.parse(change.key)[1];
					}
				}
				collective.report.push('✓ ' + p.detail.name);
				continue;
			}
			const links = batch.sharedElements;
			const prepared: { change: Change; row?: Values; link?: string }[] = [];
			for (const change of changes) {
				const [kind, local, ...path] = JSON.parse(change.key);
				if (kind === 'order') {
					const mapped = (change.after as string[]).flatMap((name) => {
						if (!name.startsWith('custom:') && !name.startsWith('track:')) return [name];
						const clip = name.startsWith('custom:') ? Number(name.slice(7)) : origins.get(name);
						if (!clip) return [];
						const other = Object.values(links).find((l) => l[source] === clip)?.[id];
						const track = p.content.timeline.tracks.find((t) =>
							t.clips.some((c) => c.id === other)
						);
						if (!track || !other || track.locked) return [];
						if (name.startsWith('custom:')) return ['custom:' + other];
						return track.clips.length === 1 ? ['track:' + track.id] : [];
					});
					prepared.push({ change: { ...change, after: mapped } });
					continue;
				}
				if (kind === 'transition') {
					const a = Object.values(links).find((l) => l[source] === local)?.[id];
					const z = Object.values(links).find((l) => l[source] === path[0])?.[id];
					if (!a || !z) throw Error('LOCAL_ELEMENT');
					prepared.push({
						change: {
							...change,
							key: JSON.stringify(['transition', a, z]),
							after: change.after ? { ...change.after, outgoingId: a, incomingId: z } : undefined
						}
					});
					continue;
				}
				if (kind === 'edition') {
					if (change.after) {
						if (p.content.projectTranslation.addedTranslationEditions.some((e) => e.name === local))
							continue;
						const e = structuredClone(change.after as { edition: Edition }).edition;
						await addEdition(p, e);
						prepared.push({ change: { ...change, after: editionState(p, local) } });
					} else {
						const own = editionState(p, local);
						if (!own) throw Error('EDITION_UNAVAILABLE');
						prepared.push({ change: { ...change, before: own } });
					}
					continue;
				}
				if (kind !== 'image' && kind !== 'text' && kind !== 'video') {
					prepared.push({ change });
					continue;
				}
				if (!path.length && change.before === undefined) {
					prepared.push({
						change,
						row: await prepare(p, change.after as Values, duration),
						link: kind + ':' + source + ':' + local
					});
					continue;
				}
				const link = Object.values(links).find((l) => l[source] === local);
				if (!link?.[id]) throw Error('LOCAL_ELEMENT');
				let after = change.after;
				if (path[0] === 'range') {
					const [start, end] = after as number[];
					const limit = p.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
					if (end === duration && limit) after = [start ? limit - (end - start) : 0, limit];
				}
				prepared.push({
					change: { ...change, after, key: JSON.stringify([kind, link[id], ...path]) }
				});
			}
			if (!prepared.length) continue;
			const applied = getProjectSession(p).history.track('batch edit', () =>
				prepared.map(({ row, change }) =>
					JSON.parse(change.key)[0] === 'edition' && change.after
						? change
						: row
							? insert(p, JSON.parse(change.key)[0], row)
							: apply(p, change, false, false)
				)
			);
			await ProjectService.saveAndIndex(p);
			job.applied.set(id, JSON.parse(JSON.stringify(applied)));
			if (changes.some((c) => JSON.parse(c.key)[0] === 'edition'))
				refreshEditions(p, batch.projects.find((item) => item.projectId === id)!);
			for (const [i, { link, change }] of prepared.entries())
				if (link) {
					(links[link] ??= { [source]: JSON.parse(change.key)[1] })[id] = JSON.parse(
						applied[i].key
					)[1];
				}
			collective.report.push('✓ ' + p.detail.name);
		} catch (e) {
			collective.report.push(
				(batch.projects.find((item) => item.projectId === id)?.projectName ?? id) +
					' · ' +
					String(e)
			);
		}
	}
	if (
		changes.some(
			(c) =>
				JSON.parse(c.key)[0] === 'edition' ||
				(c.before === undefined && ['image', 'text', 'video'].includes(JSON.parse(c.key)[0]))
		)
	)
		await BatchService.save(batch);
}
/** @param {Job} job Commande à rejouer. @param {boolean} reverse Annulation. @param {number} [except] Projet déjà restauré.
 * @returns {void} */
function replay(job: Job, reverse: boolean, except?: number): void {
	const from = reverse ? undo : redo,
		to = reverse ? redo : undo;
	if (from.at(-1) !== job) return;
	from.pop();
	// Réunir les réussites des nouvelles tentatives pour un rétablissement unique.
	const completed = job.retryOf && job.retryOf === to.at(-1) ? job.retryOf : job;
	if (completed === job) to.push(job);
	enqueue(async () => {
		const failed: Job = { batchId: job.batchId, applied: new Map(), retryOf: completed };
		const batch = await BatchService.load(job.batchId).catch((error) => {
			if (to.at(-1) === job) to.pop();
			from.push(job);
			throw error;
		});
		let changed = false;
		for (const [id, changes] of job.applied) {
			if (id === except) continue;
			try {
				const visible = globalState.currentProject;
				const p = visible?.detail.id === id ? visible : await ProjectService.load(id);
				if (p.detail.batchId !== job.batchId) throw Error('MEMBERSHIP_CHANGED');
				const h = getProjectSession(p).history;
				const rollback = h.replayExternal(() => {
					// Un preset peut créer des calques. Valider leur ordre avant les insertions et suppressions.
					const order =
						changes.length > 1
							? changes.find((change) => change.key === JSON.stringify(['order']))
							: undefined;
					if (order && !same(getOverlayLayerOrder(p.content), reverse ? order.after : order.before))
						throw Error('CONFLICT');
					for (const change of reverse ? [...changes].reverse() : changes) {
						if (change === order) continue;
						const [kind, local, field] = JSON.parse(change.key);
						const value = reverse ? change.before : change.after;
						if ((kind === 'image' || kind === 'text' || kind === 'video') && !field && value)
							insert(p, kind, value as Values, local);
						else apply(p, change, reverse, true);
					}
					if (order) {
						const next = (reverse ? order.before : order.after) as string[];
						const current = getOverlayLayerOrder(p.content);
						if (current.some((name, i) => layerFlags(p.content, name).locked && next[i] !== name))
							throw Error('LOCKED');
						applyLayerOrder(p.content, [...next]);
					}
					p.detail.updateTimestamp();
				});
				try {
					await ProjectService.saveAndIndex(p, false);
				} catch (error) {
					rollback();
					throw error;
				}
				if (p === visible) projectChanged(p, 'style');
				completed.applied.set(id, changes);
				if (changes.some((c) => JSON.parse(c.key)[0] === 'edition'))
					changed =
						refreshEditions(p, batch.projects.find((item) => item.projectId === id)!) || changed;
				collective.report.push('✓ ' + p.detail.name);
			} catch (e) {
				failed.applied.set(id, changes);
				completed.applied.delete(id);
				collective.report.push(
					(batch.projects.find((item) => item.projectId === id)?.projectName ?? id) +
						' · ' +
						String(e)
				);
			}
		}
		if (!completed.applied.size && to.at(-1) === completed) to.pop();
		if (failed.applied.size) from.push(failed);
		if (changed) await BatchService.save(batch);
	});
}
/** @param {Project} p Projet affiché. @param {Function} confirm Confirmation avant partage vidéo ou suppression. @returns {void} Attache la portée à la session visible seulement. */
export function bindEdits(
	p: Project,
	confirm?: (key: string, count: number) => Promise<boolean>
): void {
	if (bound) bound.command = undefined;
	bound = getProjectSession(p).history;
	command = undefined;
	bound.command = (label) => {
		if (
			!importingPreset.has(p) &&
			!editionLabels.has(label) &&
			!styles.has(label) &&
			!media.has(label) &&
			!label.startsWith('clip ') &&
			label !== 'batch export settings'
		)
			return;
		const ids = recipients(p);
		if (ids.length < 2) return;
		let before: Values;
		try {
			before = capture(p, label);
		} catch (e) {
			collective.report = [String(e)];
			return;
		}
		const duration = p.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms;
		return () => {
			let changes: Change[];
			try {
				changes = differences(before, capture(p, label));
				for (const c of changes)
					if (JSON.parse(c.key)[0] === 'edition' && c.after)
						c.after = JSON.parse(JSON.stringify(editionState(p, JSON.parse(c.key)[1])));
			} catch (e) {
				collective.report = [String(e)];
				return;
			}
			const preset = importingPreset.get(p);
			if (!changes.length && !preset) return;
			const source = p.detail.id;
			const origins = new Map(
				p.content.timeline.tracks
					.filter((t) => t.clips.length === 1)
					.map((t) => ['track:' + t.id, t.clips[0].id])
			);
			const job: Job = { batchId: p.detail.batchId!, applied: new Map([[source, changes]]) };
			undo.push(job);
			if (undo.length > 100) undo.shift();
			redo.length = 0;
			command = job;
			enqueue(async () => {
				const confirmKey = preset
					? ''
					: changes.some(
								(c) =>
									JSON.parse(c.key)[0] === 'video' && JSON.parse(c.key).length === 2 && !c.before
						  )
						? 'visualOnly'
						: changes.some(
									(c) =>
										['image', 'video', 'text'].includes(JSON.parse(c.key)[0]) &&
										JSON.parse(c.key).length === 2 &&
										!c.after
							  )
							? 'removeShared'
							: '';
				if (confirmKey && !(await confirm?.(confirmKey, ids.length - 1))) return;
				await distribute(job, ids, source, duration, origins, preset);
			});
			return (reverse) => replay(job, reverse, source);
		};
	};
}
/** @param {boolean} reverse Annuler ou rétablir. @param {boolean} execute Exécuter si disponible.
 * @returns {boolean} Commande disponible après navigation. */
export function previousEdit(reverse: boolean, execute = false): boolean {
	const job = (reverse ? undo : redo).at(-1);
	if (
		!job ||
		!globalState.shared.batchReview.active ||
		job.batchId !== globalState.currentProject?.detail.batchId ||
		(job === command && bound === getProjectSession(globalState.currentProject!).history)
	)
		return false;
	if (execute) replay(job, reverse);
	return true;
}
