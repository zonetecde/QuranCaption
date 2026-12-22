import type { Project } from '$lib/classes/project/Project';
import type { StyleName } from '$lib/classes/styles/types';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import { validAnimation } from '$lib/classes/styles/definitions/animations';
import { layerFlags } from '$lib/services/styles/OverlayLayerService';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { presetGroup } from '$lib/services/styles/StylePresetApplicationService';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import type { ProjectFile } from '$lib/core/document';
import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';

export type Proposal = {
	summary: string;
	changes: { target: string; key: string; value: string | number | boolean }[];
};
export type Reply = {
	message: string;
	links: { label: string; target: string }[];
	followUp?: string;
	proposal?: Proposal | null;
	candidate?: ProjectFile;
};
/** @param {Project} project Projet affiché. @returns {string[]} Cibles modifiables sans lever de verrou. */
export function targets(project: Project) {
	const { content } = project;
	return [
		'project',
		...content.videoStyle.styles
			.map((s) => s.target)
			.filter(
				(t) =>
					(t === 'arabic' ||
						content.projectTranslation.addedTranslationEditions.some(
							(e) => e.name === t && !content.timeline.translations[t]?.locked
						)) &&
					!layerFlags(content, t).locked
			)
	];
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
		reply.links.some((l) => typeof l?.label !== 'string' || typeof l.target !== 'string') ||
		(reply.followUp != null && typeof reply.followUp !== 'string')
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
		!changes.length ||
		changes.length > 32 ||
		new Set(changes.map((c) => c.key)).size !== changes.length ||
		changes.some((c) => c.target !== changes[0].target)
	)
		throw invalid;
	const { key, target, value } = changes[0];
	if (target === 'project') {
		if (
			changes.length !== 1 ||
			key !== 'name' ||
			typeof value !== 'string' ||
			value.length > 160 ||
			!value.trim() ||
			value === source.detail.name ||
			/[\\/:*?"<>|]/.test(value) ||
			Array.from(value).some((c) => c.charCodeAt(0) < 32)
		)
			throw invalid;
		const expected = { ...source, detail: { ...source.detail, name: value } };
		if (!same(JSON.parse(JSON.stringify(expected)), reply.candidate)) throw invalid;
	} else if (reply.candidate) throw invalid;
}

/** @param {Project} project Projet de la requête.
 * @param {Proposal} proposal Changements proposés.
 * @returns {object} Différences validées et transaction synchrone.
 */
export function prepare(project: Project, proposal: Proposal) {
	const { content } = project;
	const videoStyle = content.videoStyle;
	const target = proposal.changes[0].target;
	const copy = get(LL).editor.manualAi;
	if (!targets(project).includes(target)) throw new Error(copy.locked() + ' — ' + target);
	const invalid = new Error(copy.invalid());
	const diffs: { key: string; before: unknown; after: unknown }[] = [];
	const edits: (() => void)[] = [];
	for (const change of proposal.changes) {
		if (change.target !== target) throw invalid;
		const { key, value } = change;
		if (target === 'project') {
			if (typeof value !== 'string' || key !== 'name') throw invalid;
			diffs.push({ key, before: project.detail.name, after: value });
			edits.push(() => {
				project.detail.name = value;
			});
			continue;
		}
		const id = key === 'fade' ? 'animation-0' : (key as StyleName);
		const group = videoStyle.styles.find((t) => t.target === target);
		const style = group?.findStyle(id);
		if (!style || style.keyframes.length || style.quickPreset) throw invalid;
		let next = value;
		if (
			key === 'fade' &&
			typeof value === 'number' &&
			Number.isInteger(value) &&
			value >= 100 &&
			value <= 2000
		) {
			next = JSON.stringify({ variant: 0, duration: value });
			if (!validAnimation(id, next)) throw invalid;
		} else if (
			!(
				(key === 'shadow-enable' && typeof value === 'boolean') ||
				(['text-color', 'text-shadow-color'].includes(key) &&
					typeof value === 'string' &&
					/^#[a-f0-9]{6}$/i.test(value)) ||
				(['font-size', 'text-shadow'].includes(key) &&
					typeof value === 'number' &&
					Number.isInteger(value) &&
					value >= (style.valueMin ?? 0) &&
					value <= (style.valueMax ?? 0))
			)
		)
			throw invalid;
		if (style.value === next) continue;
		diffs.push({ key, before: key === 'fade' ? Boolean(style.value) : style.value, after: value });
		edits.push(() =>
			applyStyleMutation({
				videoStyle,
				target,
				style,
				value: next,
				clipIds: [],
				applyBaseValue: (v) => {
					style.value = v;
				}
			})
		);
	}
	if (!edits.length) throw invalid;
	return {
		target,
		diffs,
		/** @returns {void} Écrit toutes les différences dans le même historique. */
		apply() {
			getProjectSession(project).history.track('community AI', () => {
				for (const edit of edits) edit();
			});
			projectChanged(project, 'style');
		}
	};
}

/** @param {Project} scene Copie modifiée. @param {Proposal} proposal Sélection acceptée.
 * @returns {import('$lib/classes/styles/types').VideoStyleFileData} Preset local limité aux propriétés demandées.
 */
export function assistantPreset(scene: Project, proposal: Proposal) {
	const target = proposal.changes[0].target;
	const preset = VideoStylePresetSerializer.serialize(
		scene.content.videoStyle,
		new Set(),
		scene.content
	);
	const keys = proposal.changes.map((c) => (c.key === 'fade' ? 'animation-0' : c.key));
	const rows = preset.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	preset.videoStyle.styles = rows
		.filter((r) => r.target === target || r.target === 'global')
		.map((r) => ({
			target: r.target,
			values: Object.fromEntries(
				Object.entries(r.values).filter(([id]) =>
					r.target === 'global' ? id === 'video-dimension' : keys.includes(id)
				)
			)
		}));
	preset.groups = [
		...new Set(keys.map((k) => presetGroup(target, k.includes('shadow') ? 'shadow' : 'text', k)))
	];
	preset.translations = preset.translations.filter((t) => t.name === target);
	delete preset.screenEffects;
	delete preset.textVisibility;
	preset.overlayLayerOrder = [];
	return preset;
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
