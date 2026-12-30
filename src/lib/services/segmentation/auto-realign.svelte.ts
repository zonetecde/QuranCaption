import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Interval } from '$lib/core/tracks';
import { TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
import { getProjectSession, projectOf, editorSignal } from '$lib/editor/session/projectSession';
import { SvelteMap } from 'svelte/reactivity';

import {
	applyManualWordTimings,
	computeWbwTimestampsForClips,
	hasCloudTimingSession,
	wordTimingKey
} from './review';

import { supportsLocalWordTiming } from './local-word-timing';
import { type LocalModel, AUTO_REALIGN_DEBOUNCE_MS, AUTO_REALIGN_TIMEOUT_MS } from './types';

export type AutoRealignStatus = 'idle' | 'computing';
export type AutoRealignReason = 'drag' | 'text' | 'shortcut' | 'history';

/** Un identifiant de clip peut être réutilisé après réouverture d'un projet. */
const generations = new SvelteMap<SubtitleClip, symbol>();
const restores = new SvelteMap<
	SubtitleClip,
	{
		key: string;
		result: SubtitleClip['alignmentMetadata'];
		words: NonNullable<SubtitleClip['alignmentMetadata']>['words'];
	}
>();

/**
 * Vérifie que le résultat proposé n'a pas été modifié depuis le recalage.
 * @param {SubtitleClip} clip Sous-titre déplacé.
 * @returns {boolean} Restauration encore disponible.
 */
export function canRestoreWordTimings(clip: SubtitleClip): boolean {
	const entry = restores.get(clip);
	return !!entry && entry.result === clip.alignmentMetadata && entry.key === wordTimingKey(clip);
}

/**
 * Rétablit les repères relatifs sans annuler le déplacement du sous-titre.
 * @param {SubtitleClip} clip Sous-titre déplacé.
 * @returns {void}
 */
export function restoreWordTimings(clip: SubtitleClip): void {
	const project = projectOf(clip);
	if (
		!project ||
		project.content.timeline.getRecitationTrack().isLocked() ||
		!canRestoreWordTimings(clip)
	)
		return;
	if (applyManualWordTimings(project, clip, restores.get(clip)!.words)) restores.delete(clip);
}

type PendingGroup = {
	started?: boolean;
	controller: AbortController;
	project: Project;
	timer: ReturnType<typeof setTimeout>;
	clips: Set<SubtitleClip>;
	keys: Map<SubtitleClip, string>;
	manual: Map<SubtitleClip, SubtitleClip['alignmentMetadata']>;
	localModel?: LocalModel;
	allowLocal: () => boolean;
	generation: symbol;
	isCurrent: () => boolean;
};
const pendingGroups = new Set<PendingGroup>();
/** @param {SubtitleClip} clip Segment observé. @returns {string} Référence indépendante du lien audio. */
function contentKey(clip: SubtitleClip): string {
	return [clip.getVerseKey(), clip.startWordIndex, clip.endWordIndex].join(':');
}

const beforeEdit = new WeakMap<Project, Map<SubtitleClip, Interval & { key: string }>>();

const localPreferences = new WeakMap<Project, boolean>();

/**
 * Actualise le réglage pour les tâches automatiques encore en attente.
 * @param {Project} project Projet d'origine.
 * @param {boolean} enabled État de la préférence.
 * @returns {void} Utilisé avant d'écrire les timings dans la piste.
 */
export function setLocalWordTimingPreference(project: Project, enabled: boolean): void {
	localPreferences.set(project, enabled);
}

/**
 * Suit les changements de temps et de mots à la sortie des commandes de l'éditeur.
 * @param {Project} project Document de la commande.
 * @param {'begin'|'commit'|'restore'} event Phase de la commande.
 * @param {boolean} autoTimeLocally Préférence de recalage automatique hors ligne.
 * @param {LocalModel} [localModel] Moteur de recalage des mots.
 * @returns {void} Programme uniquement les sous-titres effectivement modifiés.
 */
export function handleWordTimingHistory(
	project: Project,
	event: 'begin' | 'commit' | 'restore',
	autoTimeLocally = false,
	localModel?: LocalModel
): void {
	if (project.kind !== 'recitation') return;
	setLocalWordTimingPreference(project, autoTimeLocally);
	if (event === 'restore') {
		beforeEdit.delete(project);
		for (const group of pendingGroups) {
			if (group.project !== project) continue;
			cancelWbwRealign([...group.clips]);
		}
		return;
	}

	const { source, audioId, mix } = project.content.segmentationContext;
	if (!(source === 'api' && audioId && mix) && !autoTimeLocally) return;
	const track = project.content.timeline.tracks.find((track) => track.type === TrackType.Subtitle);
	if (!track) return;
	if (event === 'begin') {
		beforeEdit.set(
			project,
			new Map(
				track.clips
					.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
					.map((clip) => [
						clip,
						{ startTime: clip.startTime, endTime: clip.endTime, key: contentKey(clip) }
					])
			)
		);
		return;
	}
	const before = beforeEdit.get(project);
	beforeEdit.delete(project);
	if (!before || track.isLocked()) return;
	const changed = track.clips.filter((clip): clip is SubtitleClip => {
		if (!(clip instanceof SubtitleClip)) return false;
		const prior = before.get(clip);
		// Seul un déplacement à durée constante autorise le remplacement des repères manuels.
		if (clip.wbwTimestampsManuallyEdited)
			return (
				!!prior &&
				!!clip.alignmentMetadata?.words.length &&
				prior.startTime !== clip.startTime &&
				Math.abs(clip.startTime - prior.startTime - (clip.endTime - prior.endTime)) < 0.001
			);
		if (
			prior === undefined &&
			(clip.comeFromIA || (clip.alignmentMetadata?.words.length && !clip.needsWbwTimestampReview))
		)
			return false;
		return (
			prior?.startTime !== clip.startTime ||
			prior.endTime !== clip.endTime ||
			prior.key !== contentKey(clip)
		);
	});
	if (changed.length) scheduleWbwRealign(changed, { reason: 'history', localModel });
}

/**
 * Actualise la référence lorsque les mots sont déjà recalés par une commande de montage.
 * @param {Project} project Projet en cours de modification.
 * @param {SubtitleClip[]} clips Sous-titres dont les repères correspondent déjà au montage.
 * @returns {void} Conserve les repères relatifs sans relancer le calcul.
 */
export function preserveShiftedWordTimings(project: Project, clips: SubtitleClip[]): void {
	cancelWbwRealign(clips);
	const before = beforeEdit.get(project);
	if (!before) return;
	for (const clip of clips) {
		if (before.has(clip))
			before.set(clip, { startTime: clip.startTime, endTime: clip.endTime, key: contentKey(clip) });
	}
}

/**
 * Retourne le statut de re-alignement courant d'un clip.
 *
 * @param {SubtitleClip} clip Instance du clip.
 * @returns {AutoRealignStatus} `'computing'` si un re-MFA est planifié/en cours, sinon `'idle'`.
 */
export function getAutoRealignStatus(clip: SubtitleClip): AutoRealignStatus {
	return generations.has(clip) ? 'computing' : 'idle';
}

/**
 * Annule les anciens réalignements pour préserver les mots transférés manuellement.
 * @param {SubtitleClip[]} clips Sous-titres dont les timestamps doivent être conservés.
 * @returns {void}
 */
export function cancelWbwRealign(clips: SubtitleClip[]): void {
	for (const clip of clips) {
		if (!generations.has(clip)) continue;
		generations.delete(clip);
		for (const pending of pendingGroups) {
			pending.clips.delete(clip);
			if (pending.clips.size === 0) {
				pending.controller.abort();
				clearTimeout(pending.timer);
				pendingGroups.delete(pending);
			}
		}
	}
}

/**
 * Vérifie les instances d'origine et leur éligibilité dans l'ordre de la piste.
 * @param {Project} project Document source.
 * @param {Set<SubtitleClip>} candidates Clips à contrôler.
 * @returns {SubtitleClip[]} Clips encore présents et autorisés pour un envoi.
 */
function resolveLiveClips(project: Project, candidates: Set<SubtitleClip>): SubtitleClip[] {
	return project.content.timeline
		.getRecitationTrack()
		.clips.filter(
			(clip): clip is SubtitleClip => clip instanceof SubtitleClip && candidates.has(clip)
		);
}

/**
 * Préserve le statut si un passage plus récent est déjà programmé.
 * @param {PendingGroup} group Passage terminé ou annulé.
 * @returns {void}
 */
function clearStatusIfUnchanged(group: PendingGroup): void {
	pendingGroups.delete(group);
	for (const clip of group.clips) {
		if (generations.get(clip) === group.generation) generations.delete(clip);
	}
}

/**
 * Programme un re-alignement WBW en arrière-plan pour les clips donnés.
 *
 * Ignore les clips manuels hors déplacement, sans audio, ou absents de la piste. Coalesce les groupes
 * qui se chevauchent et applique un debounce ; le spinner apparaît dès la planification. Seul le
 * dernier passage écrit/efface, par clip (« dernier gagne »).
 *
 * @param {SubtitleClip[]} clips Clips touchés par l'édition (ex. clip redimensionné + voisin).
 * @param {{ reason: AutoRealignReason, localModel?: LocalModel }} opts Origine du déclenchement.
 */
export function scheduleWbwRealign(
	clips: SubtitleClip[],
	opts: { reason: AutoRealignReason; localModel?: LocalModel }
): void {
	const project = clips.length ? projectOf(clips[0]) : undefined;
	if (project?.kind !== 'recitation') return;

	const allowLocal = opts.reason === 'shortcut' || localPreferences.get(project) === true;
	const eligible = new Set(
		resolveLiveClips(project, new Set(clips)).filter(
			(clip) =>
				(!clip.wbwTimestampsManuallyEdited || opts.reason === 'history') &&
				(hasCloudTimingSession(project, clip) ||
					(allowLocal && supportsLocalWordTiming(project, clip)))
		)
	);
	if (!eligible.size) return;
	const manual = new Map(
		[...eligible]
			.filter((clip) => clip.wbwTimestampsManuallyEdited)
			.map((clip) => [clip, clip.alignmentMetadata])
	);
	// Un groupe périmé ne doit pas transmettre ses voisins à une nouvelle demande.
	for (const pending of pendingGroups) {
		const valid = pending.isCurrent();
		if (
			valid &&
			(pending.project !== project || ![...pending.clips].some((clip) => eligible.has(clip)))
		)
			continue;
		if (valid && pending.started) {
			for (const clip of eligible) pending.clips.delete(clip);
			if (pending.clips.size) continue;
		}
		pending.controller.abort();
		clearTimeout(pending.timer);
		pendingGroups.delete(pending);
		clearStatusIfUnchanged(pending);
		if (valid)
			for (const clip of pending.clips) {
				if (pending.keys.get(clip) !== wordTimingKey(clip) || eligible.has(clip)) continue;
				eligible.add(clip);
				if (pending.manual.has(clip)) manual.set(clip, pending.manual.get(clip)!);
			}
	}

	// La commande appelante est parfois encore ouverte. Son commit conserve le compteur
	// de mutations, alors qu'une restauration ou une réouverture l'incrémente.
	const { history } = getProjectSession(project);
	const { mutation } = history;
	const generation = Symbol();
	for (const clip of eligible) generations.set(clip, generation);
	const signal = editorSignal(project);
	const group: PendingGroup = {
		controller: new AbortController(),
		project,
		clips: eligible,
		manual,
		generation,
		keys: new Map([...eligible].map((clip) => [clip, wordTimingKey(clip)])),
		localModel: opts.localModel,
		/** @returns {boolean} Préférence actuelle du recalage local. */
		allowLocal: () => opts.reason === 'shortcut' || localPreferences.get(project) === true,
		/** @returns {boolean} Session et document inchangés depuis la planification. */
		isCurrent: () =>
			!signal?.aborted && (opts.reason === 'history' || history.mutation === mutation),
		timer: setTimeout(async () => {
			const wait = signal
				? AbortSignal.any([signal, group.controller.signal])
				: group.controller.signal;
			while (history.inTransaction && !wait.aborted) await history.whenIdle(wait);
			if (wait.aborted || !group.isCurrent()) {
				clearStatusIfUnchanged(group);
				return;
			}
			group.started = true;
			void runRealign(group);
		}, AUTO_REALIGN_DEBOUNCE_MS)
	};
	pendingGroups.add(group);
}

/**
 * Exécute le re-alignement d'un groupe : réutilise la session Cloud, écrit les mots (par clip).
 *
 * @param {PendingGroup} group Groupe de clips programmé.
 * @returns {Promise<void>}
 */
async function runRealign(group: PendingGroup): Promise<void> {
	const clips = resolveLiveClips(group.project, group.clips).filter(
		(clip) =>
			group.keys.get(clip) === wordTimingKey(clip) &&
			(!clip.wbwTimestampsManuallyEdited || group.manual.get(clip) === clip.alignmentMetadata)
	);
	if (clips.length === 0) {
		clearStatusIfUnchanged(group);
		return;
	}

	const { controller } = group;
	const session = editorSignal(group.project);
	/** @returns {void} Arrête la requête si le projet est fermé. */
	const cancel = () => controller.abort();
	session?.addEventListener('abort', cancel, { once: true });
	let running = true;
	let watchdog: ReturnType<typeof setTimeout> | undefined;
	try {
		// Garde-fou : si l'appel MFA ne se résout jamais (serveur bloqué), on abandonne le passage
		// pour garantir que le `finally` s'exécute et que le spinner finisse par s'effacer.
		const timeout = new Promise<never>((_, reject) => {
			watchdog = setTimeout(
				() => reject(new Error('auto re-MFA timed out')),
				AUTO_REALIGN_TIMEOUT_MS
			);
		});
		await Promise.race([
			computeWbwTimestampsForClips(clips, {
				signal: controller.signal,
				localModel: group.localModel,
				allowLocal: group.allowLocal,
				replaceManual: group.manual.size > 0,
				onApplied: (clip) => {
					const previous = group.manual.get(clip);
					if (!previous) return;
					const entry = {
						key: wordTimingKey(clip),
						result: clip.alignmentMetadata,
						words: previous.words
					};
					restores.set(clip, entry);
					setTimeout(() => {
						if (restores.get(clip) === entry) restores.delete(clip);
					}, 5000);
				},
				// « Dernier gagne » par clip : on n'écrit pas un clip réédité depuis le début du passage.
				shouldCommit: (clip) =>
					running && clip instanceof SubtitleClip && generations.get(clip) === group.generation
			}),
			timeout
		]);
	} catch (error) {
		// Repli silencieux : pas de toast, le clip garde son état post-édition.
		if (!controller.signal.aborted)
			console.warn('[AutoRealign] re-MFA failed (silent fallback):', error);
	} finally {
		running = false;
		session?.removeEventListener('abort', cancel);
		controller.abort();
		if (watchdog !== undefined) clearTimeout(watchdog);
		clearStatusIfUnchanged(group);
	}
}
