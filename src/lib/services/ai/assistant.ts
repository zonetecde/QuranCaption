import {
	applyTimelineEdit,
	duplicateTimelineClips,
	splitTimelineClips,
	planTimelineMove,
	planTimelineTrim,
	type TimelineEditPlan
} from '$lib/editor/timeline/timelineEdits';
import { editionInfo, presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import { readStyles } from '$lib/classes/styles/styleDocument';
import { presetGroup } from '$lib/services/styles/StylePresetApplicationService';
import {
	library,
	translationCatalog,
	previewEdition
} from '$lib/services/translations/translationCatalog.svelte';
import { annotatedVerse } from '$lib/services/translations/footnotes';
import { validTrackTransition, type TrackTransition } from '$lib/core/transitions';
import { planTransition } from '$lib/editor/timeline/transitionPlan';
import { setTransition, removeTransition } from '$lib/editor/timeline/timelineTransitions';
import { projectTask } from '$lib/services/providers/projectTask';
import { writable } from '$lib/editor/session/taskLocks';
import { recipients } from '$lib/services/batch/collective.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { StyleName, StyleOverrideValue } from '$lib/classes/styles/types';
import {
	admissible,
	exportSettings,
	bounded,
	excluded,
	motion,
	record,
	scalar,
	screenPatch,
	scenePatch,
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
import { videoEncoding } from '$lib/services/export/videoEncoding';
import { retainedRanges } from '$lib/services/export/exportRanges';
import { isAndroid } from '$lib/platform/capabilities';
import { CustomTextClip, AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { canSplit } from '$lib/core/tracks';
import { SpeechClip, isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { customTextClip } from '$lib/editor/styles/textTrackStyles';
import {
	cameraDefaults,
	movements,
	environments,
	readEnvironment,
	environmentDefaults,
	type EnvironmentKind
} from '$lib/core/cameraMotion';
import {
	cameraScene,
	cameraCombinations,
	applyCombination,
	combinationTargets,
	defaultAnimation
} from '$lib/editor/styles/animations';
import {
	screenKinds,
	screenDefaults,
	screenCatalogue,
	validScreen,
	type ScreenKind
} from '$lib/core/screenEffects';
import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
import {
	parseAnimation,
	animationList,
	animationStack,
	animationVariantCounts,
	cameraControls,
	type CameraSettings,
	validAnimation
} from '$lib/classes/styles/definitions/animations';
import {
	layerFlags,
	cameraConflicts,
	isClipLocked,
	toggleLayer,
	placeLayer,
	getOverlayLayerOrder
} from '$lib/services/styles/OverlayLayerService';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { getProjectSession, projectChanged, projectOf } from '$lib/editor/session/projectSession';
import type { ProjectFile } from '$lib/core/document';
import { prepareDocument, type Difference } from './documentEdits';
import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';

export type Proposal = {
	batch?: 'selectedScope' | 'entireScope';
	members?: number[];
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
		...(kind === 'recitation' && !content.timeline.getSubtitleTrack().locked
			? ['translations']
			: []),
		...(content.timeline.getLongestTrackDuration().ms > 0 ? ['export'] : []),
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

/**
 * @param {Project} project Projet ouvert.
 * @param {SavedVideoStylePreset[]} presets Presets de l’appareil.
 * @returns {object|undefined} Identifiants et libellés, sans fichiers, textes de versets ni images.
 */
export function translationResources(project: Project, presets: SavedVideoStylePreset[]) {
	const { projectTranslation: pt, videoStyle, timeline } = project.content;
	if (project.kind !== 'recitation' || timeline.getSubtitleTrack().locked) return;
	const installed = pt.projectRefs(project).length
		? Object.values(translationCatalog.availableTranslations)
				.flatMap((group) => group.translations)
				.filter(
					(e) =>
						!e.personal &&
						e.name === e.key &&
						library.installed[e.key]?.item?.id === e.key &&
						!videoStyle.doesTargetStyleExist(e.name) &&
						!pt.addedTranslationEditions.some((t) => t.name === e.name) &&
						!layerFlags(project.content, e.name).locked
				)
				.map(editionInfo)
		: [];
	return {
		installed,
		presets: presets
			.filter((p) => p.data.product === presetProduct(project.kind) && p.data.translations.length)
			.map(({ id, name, data }) => ({
				id,
				name,
				translations: data.translations.map(({ name, label, language }) => ({
					name,
					label,
					language
				}))
			}))
	};
}

/**
 * @param {Project} project Projet courant ou copie de comparaison.
 * @param {Proposal} proposal Proposition reçue.
 * @param {SavedVideoStylePreset[]} presets Ressources disponibles au moment de la décision.
 * @param {ExportState} [output] Réglages de la session.
 * @returns {Promise<ReturnType<typeof prepare>>} Plan vérifié sans téléchargement ni installation.
 */
export async function prepareEditor(
	project: Project,
	proposal: Proposal,
	presets: SavedVideoStylePreset[],
	output?: ExportState
): Promise<ReturnType<typeof prepare>> {
	const change = proposal.changes[0];
	if (change?.target !== 'translations') {
		const plan = prepare(project, proposal, output);
		if (
			change &&
			(change.key === 'split' || change.key === 'splitKeep') &&
			plan.diffs[0]?.clip !== undefined
		) {
			// Le découpage natif peut conserver le texte des deux côtés faute d’alignement.
			const copy = project.clone();
			getProjectSession(copy);
			await prepare(copy, proposal).apply();
			const clips = copy.content.timeline.getSubtitleTrack().clips;
			const index = clips.findIndex((c) => c.id === plan.diffs[0].clip);
			const left = clips[index],
				right = clips[index + 1];
			if (
				!isTimedSubtitle(left) ||
				!isTimedSubtitle(right) ||
				(change.key === 'split' && (!left.alignmentMetadata || !right.alignmentMetadata))
			)
				throw new Error(get(LL).editor.manualAi.invalid());
			plan.diffs[0].after = [left, right].map(
				(c) => c.startTime + '–' + c.endTime + ' ms · ' + c.text
			);
		}
		return plan;
	}
	const { key, value, scope, time } = change;
	const labels = get(LL);
	const invalid = new Error(labels.editor.manualAi.invalid());
	const available = translationResources(project, presets);
	if (
		!available ||
		proposal.changes.length !== 1 ||
		time !== undefined ||
		(scope !== undefined && scope !== 'project') ||
		!['add', 'preset', 'remove'].includes(key) ||
		!record(value) ||
		Object.keys(value).some((k) => !['edition', 'preset', 'source'].includes(k)) ||
		typeof value.edition !== 'string'
	)
		throw invalid;
	const { edition: name, preset, source } = value;
	const { projectTranslation: pt, videoStyle } = project.content;
	const adding = key === 'add';
	const edition = adding
		? translationCatalog.getEdition(name)
		: pt.addedTranslationEditions.find((e) => e.name === name);
	if (
		!edition ||
		layerFlags(project.content, name).locked ||
		(adding && !available.installed.some((e) => e.name === name))
	)
		throw invalid;
	const current = projectTask(project);
	if (key === 'remove') {
		if (
			preset !== undefined ||
			source !== undefined ||
			proposal.batch ||
			proposal.selection?.length ||
			recipients(project).length > 1 ||
			!writable(project, name, false, true)
		)
			throw invalid;
		return {
			diffs: [{ target: name, key, before: edition.language, after: null }],
			/** @returns {void} Utilise la suppression native et son historique pour cette seule édition. */
			apply(): undefined {
				if (
					!current() ||
					recipients(project).length > 1 ||
					layerFlags(project.content, name).locked ||
					!writable(project, name, false, true) ||
					!pt.addedTranslationEditions.includes(edition)
				)
					throw invalid;
				pt.removeTranslation(project, edition);
				if (pt.addedTranslationEditions.includes(edition)) throw invalid;
				projectChanged(project, 'clips');
			}
		};
	}
	const styles = adding
		? await videoStyle.prepareStylesForEdition(edition)
		: videoStyle.styles.find((t) => t.target === name);
	if (!styles || !current()) throw invalid;
	const diffs: ReturnType<typeof prepare>['diffs'] = [];
	const changes: Change[] = [];
	const label = edition.author || edition.title || edition.language;
	if (adding) diffs.push({ target: label, key: 'add', before: null, after: edition.language });
	if (preset !== undefined) {
		const saved = presets.find((p) => p.id === preset);
		const origin = available.presets
			.find((p) => p.id === preset)
			?.translations.find((t) => t.name === source);
		if (!saved || !origin) throw invalid;
		const row = readStyles(saved.data.videoStyle, true).find((r) => r.target === source);
		if (!row) throw invalid;
		diffs.push({ target: label, key: 'preset', before: origin.label, after: saved.name });
		for (const category of row.categories)
			for (const style of category.styles) {
				const id = style.id as StyleName;
				if (
					excluded.includes(id) ||
					id === 'text-direction' ||
					id.endsWith('font-family') ||
					!['number', 'select', 'boolean', 'color'].includes(style.valueType) ||
					!saved.data.groups.includes(presetGroup(name, category.id, id))
				)
					continue;
				const dest = styles.findStyle(id);
				if (!dest || same(dest.value, style.value)) continue;
				if (
					!scalar(style.value, dest) ||
					style.keyframes.length ||
					dest.keyframes.length ||
					dest.quickPreset ||
					style.quickPreset
				)
					throw invalid;
				if (adding) {
					diffs.push({ target: label, key: id, before: dest.value, after: style.value });
					dest.value = style.value;
				} else changes.push({ target: name, key: id, value: style.value });
			}
	} else if (!adding || source !== undefined) throw invalid;
	if (!adding) {
		if (!changes.length) throw invalid;
		const plan = prepare(project, { summary: proposal.summary, changes });
		return { ...plan, diffs: [...diffs, ...plan.diffs] };
	}
	const refs = new Set(pt.projectRefs(project));
	const text: Record<string, string> = {};
	if (!library.installed[name]?.item) throw invalid;
	const resource = await previewEdition(edition);
	for (const row of resource.verses) {
		const ref = row.sura + ':' + row.aya;
		if (refs.has(ref)) text[ref] = annotatedVerse(row, false).text;
	}
	if (!current() || !refs.size || [...refs].some((ref) => !text[ref]?.trim())) throw invalid;
	return {
		diffs,
		/** @returns {Promise<void>} Insère le texte installé et son style dans la même commande native. */
		async apply() {
			if (!current() || !library.installed[name]?.item || layerFlags(project.content, name).locked)
				throw invalid;
			const added = await pt.addEditions(
				project,
				[{ ...edition, includeNotes: false }],
				{ [name]: text },
				false,
				false,
				undefined,
				undefined,
				styles
			);
			if (!added.length) throw invalid;
			projectChanged(project, 'style');
		}
	};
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
	if (proposal.changes.some((c) => c.key === 'patch' || c.key === 'regroup')) {
		if (proposal.batch || selected.length) throw invalid;
		return prepareDocument(project, proposal.changes);
	}
	const clips = new Map(
		timeline.tracks.flatMap((track) =>
			track.clips.map((clip) => [clip.id, { clip, track }] as const)
		)
	);
	if (selected.some((id) => clips.get(id)?.clip.type !== 'Subtitle')) throw invalid;
	const diffs: Difference[] = [];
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
			if (key === 'transition') {
				if (
					proposal.changes.length !== 1 ||
					time !== undefined ||
					!record(value) ||
					!(clip instanceof AssetClip) ||
					typeof value.next !== 'number'
				)
					throw invalid;
				const { track } = item;
				const next = clips.get(value.next);
				if (
					next?.track !== track ||
					!(next.clip instanceof AssetClip) ||
					next.clip.startTime !== clip.endTime ||
					isClipLocked(content, track, next.clip.id)
				)
					throw invalid;
				const before = track.transitions.find(
					(t) => t.outgoingId === clip.id && t.incomingId === next.clip.id
				);
				let after: TrackTransition | undefined;
				if (value.remove === true) {
					if (!before || Object.keys(value).length !== 2) throw invalid;
				} else {
					const candidate = {
						outgoingId: clip.id,
						incomingId: next.clip.id,
						alignment: value.alignment,
						effect: value.effect,
						duration: value.duration,
						curve: before?.curve ?? [1 / 3, 2 / 3],
						settings: before && before.effect === value.effect ? before.settings : {}
					};
					if (
						Object.keys(value).length !== 4 ||
						!validTrackTransition(candidate) ||
						!Number.isInteger(candidate.duration) ||
						candidate.duration > 86400000 ||
						planTransition(
							project,
							track,
							candidate,
							candidate,
							candidate.duration,
							candidate.alignment,
							false,
							before
						)?.transition.duration !== candidate.duration
					)
						throw invalid;
					after = candidate;
				}
				const labels = get(LL).editor.transitions;
				/** @param {TrackTransition} [t] Transition à cette coupe. @returns {string} Résumé localisé. */
				const describe = (t?: TrackTransition) =>
					t
						? [labels.effects[t.effect](), t.duration + ' ms', labels[t.alignment]()].join(' · ')
						: '—';
				if (
					before &&
					after &&
					before.effect === after.effect &&
					before.duration === after.duration &&
					before.alignment === after.alignment
				)
					continue;
				diffs.push({
					target: clip.endTime + ' ms',
					key: labels.title(),
					before: describe(before),
					after: describe(after)
				});
				edits.push(() => {
					if (
						!(after
							? setTransition(project, track, after)
							: removeTransition(project, track, before!))
					)
						throw invalid;
				});
				continue;
			}
			if (['split', 'splitKeep', 'duplicate', 'mergeVisual', 'unmergeVisual'].includes(key)) {
				if (proposal.changes.length !== 1 || time !== undefined) throw invalid;
				const current = projectTask(project);
				const track = timeline.getSubtitleTrack();
				const interval = clip.startTime + '–' + clip.endTime + ' ms';
				if (key === 'mergeVisual' || key === 'unmergeVisual') {
					if (!record(value) || Object.keys(value).length !== 2 || typeof value.track !== 'string')
						throw invalid;
					const layer = value.track;
					const index = track.clips.findIndex((c) => c.id === clip.id);
					const next = track.clips[index + 1];
					if (
						!isTimedSubtitle(clip) ||
						!isTimedSubtitle(next) ||
						next.id !== value.next ||
						!available.has(layer) ||
						(layer !== 'arabic' &&
							(!clip.translations[layer] ||
								!next.translations[layer] ||
								!content.projectTranslation.addedTranslationEditions.some(
									(e) => e.name === layer
								))) ||
						!track.getVisualMergeSelection([clip, next]) ||
						!track.canUseArabicVisualMerge([clip, next]) ||
						track.linked(index, layer) !== (key === 'unmergeVisual')
					)
						throw invalid;
					diffs.push({
						target: layer,
						key,
						clip: clip.id,
						before: clip.text + ' | ' + next.text,
						after: key === 'mergeVisual'
					});
					edits.push(() => {
						if (
							!(key === 'mergeVisual'
								? track.applyVisualMerge([clip, next], layer)
								: track.splitVisualMergeBetween(clip, next, layer))
						)
							throw invalid;
					});
					continue;
				}
				if (
					!bounded(value, 0, 86400000) ||
					!Number.isInteger(value) ||
					(key !== 'duplicate' && !canSplit(clip, value))
				)
					throw invalid;
				const subtitle = isTimedSubtitle(clip);
				if (clip instanceof AssetClip) {
					if (
						key === 'splitKeep' ||
						clip.loopToClipEnd ||
						clip.linkId != null ||
						clip.streamPair ||
						!content.assets.some((asset) => asset.id === clip.assetId) ||
						item.track.transitions.some(
							(t) => t.outgoingId === clip.id || t.incomingId === clip.id
						) ||
						track.clips.some((c) => c.audioClipId === clip.id)
					)
						throw invalid;
					if (
						key === 'duplicate' &&
						item.track.clips.some(
							(c) => c.endTime > value && c.startTime < value + clip.endTime - clip.startTime
						)
					)
						throw invalid;
				} else if (
					!subtitle ||
					key === 'duplicate' ||
					Object.keys(clip.visualMerges).length ||
					(key === 'split' && !clip.alignmentMetadata?.words.length)
				)
					throw invalid;
				diffs.push({
					target: subtitle ? 'arabic' : item.track.name || item.track.type,
					key,
					clip: subtitle ? clip.id : undefined,
					before: interval,
					after: value + ' ms'
				});
				return {
					diffs,
					/** @returns {Promise<void>} Délègue la coupe ou la copie à la commande native du projet. */
					async apply() {
						if (!current() || isClipLocked(content, item.track, clip.id)) throw invalid;
						const ok = subtitle
							? await track.splitSubtitle(clip.id, value, {
									forceExactCursor: true,
									duplicateText: key === 'splitKeep'
								})
							: key === 'duplicate'
								? duplicateTimelineClips(project, [clip.id], value, item.track)?.length === 1
								: await splitTimelineClips(project, [clip.id], value);
						if (!ok) throw invalid;
						projectChanged(project, 'clips');
					}
				};
			}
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
			const duration = timeline.getLongestTrackDuration().ms;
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
		if (key === 'preset3d') {
			if (
				local ||
				time !== undefined ||
				proposal.changes.length !== 1 ||
				typeof value !== 'string' ||
				!Object.hasOwn(cameraCombinations, value) ||
				(target !== 'arabic' &&
					!content.projectTranslation.addedTranslationEditions.some((e) => e.name === target)) ||
				timeline.getSubtitleTrack().locked ||
				Object.values(content.layerFlags).some((f) => f.locked)
			)
				throw invalid;
			const combo = cameraCombinations[value as keyof typeof cameraCombinations];
			const presetScope = {
				project,
				layer: target,
				styles: videoStyle.getStylesOfTarget(target),
				clips: []
			};
			if (combinationTargets(presetScope, combo).some((t) => !available.has(t.scope.layer)))
				throw invalid;
			diffs.push({ target, key, before: undefined, after: value });
			edits.push(() => applyCombination(presetScope, combo, true));
			continue;
		}
		if (target === 'global' && (key === 'environment' || key.startsWith('camera:'))) {
			if (time !== undefined) throw invalid;
			const tracks = [
				'arabic',
				...content.projectTranslation.addedTranslationEditions.map((e) => e.name)
			];
			if (key === 'environment') {
				if (!scenePatch(value, 'environment', environments, tracks)) throw invalid;
				const base =
					value.kind && value.kind !== content.environment.kind
						? environmentDefaults(value.kind as EnvironmentKind)
						: content.environment;
				const next = readEnvironment({ ...base, ...value });
				if (
					cameraConflicts(content, { environment: next }).length ||
					(next.end !== null && next.end <= next.start) ||
					(typeof value.end === 'number' && next.end !== value.end)
				)
					throw invalid;
				if (same(next, content.environment)) continue;
				diffs.push({ target, key, before: content.environment.kind, after: value });
				edits.push(() => {
					content.environment = next;
				});
				continue;
			}
			const match = /^camera:([a-zA-Z]+)(?::(\d+))?$/.exec(key);
			const kind = match?.[1] as (typeof movements)[number];
			if (!movements.includes(kind)) throw invalid;
			const index = match?.[2] === undefined ? -1 : Number(match[2]);
			const old = content.cameraMotion[index];
			if (
				index !== -1 &&
				(!old ||
					old.kind !== kind ||
					old.locked ||
					cameraConflicts(content, { cameraMotion: [old] }).length)
			)
				throw invalid;
			if (value === null && old) {
				diffs.push({ target, key, before: kind, after: null });
				edits.push(() => {
					content.cameraMotion.splice(content.cameraMotion.indexOf(old), 1);
				});
				continue;
			}
			if (!scenePatch(value, 'camera', environments, tracks)) throw invalid;
			const base = old ?? cameraDefaults(kind, typeof value.start === 'number' ? value.start : 0);
			const next = { ...base, ...value };
			if (
				(next.end !== null && next.end <= next.start) ||
				cameraConflicts(content, { cameraMotion: [next] }).length
			)
				throw invalid;
			if (old && same(next, old)) continue;
			diffs.push({
				target,
				key,
				before: old?.kind,
				after: Object.keys(value).length ? value : kind
			});
			edits.push(() => {
				if (old) Object.assign(old, next);
				else content.cameraMotion.push(next);
			});
			continue;
		}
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
			const before: Record<string, unknown> = {};
			const after: Record<string, unknown> = {};
			// Un nouvel effet reprend les valeurs du catalogue sans les lister dans la proposition.
			for (const [k, v] of [
				...Object.entries(patch),
				...Object.entries(record(controls) ? controls : {})
			]) {
				const old = Reflect.get(Object.hasOwn(base.controls, k) ? base.controls : base, k);
				if (!same(old, v)) {
					if (existing) before[k] = old;
					after[k] = v;
				}
			}
			if (behind) after.behind = true;
			if (!Object.keys(after).length && existing) continue;
			diffs.push({
				target,
				key,
				before: Object.keys(before).length ? before : undefined,
				after: Object.keys(after).length ? after : true
			});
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
					if (
						!motion(
							value,
							animationVariantCounts[family],
							family === 13 ? cameraControls : undefined
						)
					)
						throw invalid;
					if (value === null) next = '';
					else if (family === 13 && record(value)) {
						const variant =
							typeof value.variant === 'number' ? value.variant : (previous?.variant ?? 0);
						const current =
							previous?.variant === variant ? previous : cameraScene(previous, variant);
						next = JSON.stringify({
							...current,
							...value,
							camera: { ...current.camera, ...(value.camera as CameraSettings) }
						});
					} else {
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
