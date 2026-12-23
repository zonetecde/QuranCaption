import type { Project } from '$lib/classes/project/Project';
import {
	type BatchProjectItem,
	createDefaultBatchTranslationState
} from '$lib/classes/project/Batch';

import type { Edition } from '$lib/classes/translations/Edition';
import { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
import { saveStyles, readStyles } from '$lib/classes/styles/styleDocument';
import { layerFlags } from '../styles/OverlayLayerService';
import { getProjectTranslationReviewCounts } from '../translations/TranslationFetchService';

/** @param {Project} project Document relu. @param {BatchProjectItem} item Résumé de ce projet.
 * @returns {boolean} Changement des éditions réellement présentes. */
export function refreshEditions(project: Project, item: BatchProjectItem): boolean {
	const before = JSON.stringify(item.translations);
	const editions = project.content.projectTranslation.addedTranslationEditions;
	for (const [id, state] of Object.entries(item.translations)) {
		if (
			!editions.some((e) => e.name === id) &&
			!['failed', 'not_added', 'processing'].includes(state.status)
		)
			delete item.translations[id];
	}
	for (const e of editions) {
		const state = (item.translations[e.name] ??= createDefaultBatchTranslationState({
			editionName: e.name,
			editionAuthor: e.author,
			editionLanguage: e.language
		}));
		state.review = getProjectTranslationReviewCounts(project, e.name);
		if (!state.review.pending)
			state.status = state.status === 'manually_verified' ? 'manually_verified' : 'auto_verified';
		else if (state.status !== 'ready_to_fetch') state.status = 'needs_review';
	}
	return before !== JSON.stringify(item.translations);
}
/** @param {Project} project Document propriétaire. @param {string} id Édition précise.
 * @returns {object|undefined} Sauvegarde ciblée pour annuler sur le même projet uniquement. */
export function editionState(project: Project, id: string) {
	const { content, detail } = project;
	const pt = content.projectTranslation;
	const index = pt.addedTranslationEditions.findIndex((e) => e.name === id);
	if (index < 0) return;
	const targets = [id, id + '-citation', id + '-quran'];
	const clips = content.timeline
		.getSubtitleTrack()
		.clips.filter((c) => c instanceof ClipWithTranslation);
	return {
		edition: pt.addedTranslationEditions[index],
		index,
		order: content.overlayLayerOrder.indexOf(id),
		flags: content.timeline.translations[id],
		progress: detail.translations[id],
		texts: pt.versesTranslations[id],
		notes: pt.verseNotes[id],
		dismissed: pt.dismissedNotes[id],
		styles: saveStyles(content.videoStyle.styles.filter((t) => targets.includes(t.target))),
		clips: clips.map((c) => ({
			id: c.id,
			value: c.translations[id]?.toJSON(),
			merge: Reflect.get(c, 'visualMerges')?.[id]
		}))
	};
}
export type EditionState = NonNullable<ReturnType<typeof editionState>>;
/** @param {Project} p Cible. @param {Edition} e Identité à ajouter. @returns {Promise<void>} Données propres aux passages de la cible. */
export async function addEdition(p: Project, e: Edition): Promise<void> {
	const pt = p.content.projectTranslation;
	if (
		layerFlags(p.content, e.name).locked ||
		pt.addedTranslationEditions.some((v) => v.name === e.name)
	)
		throw Error('EDITION_UNAVAILABLE');
	if (p.kind === 'speech') {
		if (!(await pt.addLanguage(p, e.language, e.quranEdition ?? e)))
			throw Error('EDITION_UNAVAILABLE');
	} else {
		const notes = {};
		const texts = e.personal
			? {}
			: await pt.getAllProjectSubtitlesTranslationsForProject(p, e, undefined, {}, notes);
		if (
			!(
				await pt.addEditions(p, [e], { [e.name]: texts }, false, true, undefined, {
					[e.name]: notes
				})
			).length
		)
			throw Error('EDITION_UNAVAILABLE');
	}
}
/** @param {Project} p Document propriétaire. @param {string} id Identité locale. @param {EditionState} [state] Valeurs du même projet.
 * @returns {void} Restaure ou retire une seule édition. */
export function restoreEdition(p: Project, id: string, state?: EditionState): void {
	const { content, detail } = p;
	const pt = content.projectTranslation;
	const track = content.timeline.getSubtitleTrack();
	if (track.locked || layerFlags(content, id).locked) throw Error('LOCKED');
	const existing = pt.addedTranslationEditions.find((e) => e.name === id);
	if (!state && existing) {
		pt.removeTranslation(p, existing);
		return;
	}
	if (!state || existing) throw Error('CONFLICT');
	const clips = track.clips.filter((c) => c instanceof ClipWithTranslation);
	if (clips.length !== state.clips.length || clips.some((c, i) => c.id !== state.clips[i].id))
		throw Error('CONFLICT');
	pt.addedTranslationEditions.splice(state.index, 0, state.edition);
	if (state.order >= 0) content.overlayLayerOrder.splice(state.order, 0, id);
	if (state.flags) content.timeline.translations[id] = state.flags;
	if (state.progress !== undefined) detail.translations[id] = state.progress;
	if (state.notes) pt.verseNotes[id] = state.notes;
	if (state.dismissed) pt.dismissedNotes[id] = state.dismissed;
	if (state.texts) pt.versesTranslations[id] = state.texts;
	for (const style of readStyles(state.styles))
		if (!content.videoStyle.styles.some((t) => t.target === style.target))
			content.videoStyle.styles.push(style);
	for (const [i, c] of clips.entries()) {
		const { value, merge } = state.clips[i];
		if (value)
			c.translations[id] = SerializableBase.deserialize(value) as (typeof c.translations)[string];
		if (merge) Reflect.get(c, 'visualMerges')[id] = merge;
	}
}
