import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import { getProjectSession, projectOf, editorSignal } from '$lib/editor/session/projectSession';
import { SvelteMap } from 'svelte/reactivity';

import { computeWbwTimestampsForClips } from './review';
import { AUTO_REALIGN_DEBOUNCE_MS, AUTO_REALIGN_TIMEOUT_MS } from './types';

/**
 * Re-alignement WBW automatique et « abstrait » déclenché par les éditions de sous-titres.
 *
 * Quand l'utilisateur redimensionne un clip (au-delà d'un seuil) ou change sa plage de mots,
 * les timestamps WBW deviennent approximatifs (ou sont effacés). On relance ici MFA en arrière-plan
 * sur les seuls segments touchés (références et bornes dans la session Cloud), avec un debounce, une coalescence
 * des groupes qui se chevauchent, et une sémantique « dernier gagne » par clip. Un statut réactif
 * par clip pilote l'animation de la barre de mots. En cas d'échec MFA : repli silencieux sur le
 * comportement actuel (aucun toast, le clip garde son état post-édition).
 */

export type AutoRealignStatus = 'idle' | 'computing';
export type AutoRealignReason = 'drag' | 'text' | 'shortcut';

/** Un identifiant de clip peut être réutilisé après réouverture d'un projet. */
const generations = new SvelteMap<SubtitleClip, symbol>();

type PendingGroup = {
	controller: AbortController;
	project: Project;
	timer: ReturnType<typeof setTimeout>;
	clips: Set<SubtitleClip>;
	generation: symbol;
	isCurrent: () => boolean;
};
const pendingGroups = new Set<PendingGroup>();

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
			(clip): clip is SubtitleClip =>
				clip instanceof SubtitleClip &&
				candidates.has(clip) &&
				!clip.wbwTimestampsManuallyEdited &&
				clip.alignmentMetadata?.source !== 'local'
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
 * Ignore les clips édités manuellement, sans audio, ou absents de la piste. Coalesce les groupes
 * qui se chevauchent et applique un debounce ; le spinner apparaît dès la planification. Seul le
 * dernier passage écrit/efface, par clip (« dernier gagne »).
 *
 * @param {SubtitleClip[]} clips Clips touchés par l'édition (ex. clip redimensionné + voisin).
 * @param {{ reason: AutoRealignReason }} opts Origine du déclenchement.
 */
export function scheduleWbwRealign(
	clips: SubtitleClip[],
	opts: { reason: AutoRealignReason }
): void {
	void opts.reason; // Conservé pour un éventuel réglage par origine ; même comportement aujourd'hui.

	const project = clips.length ? projectOf(clips[0]) : undefined;
	// Un ajustement de bord ne vaut pas consentement à un envoi après une segmentation locale.
	if (
		!project ||
		project.kind !== 'recitation' ||
		project.content.segmentationContext.source === 'local'
	)
		return;
	const eligible = new Set(resolveLiveClips(project, new Set(clips)));
	if (
		!eligible.size ||
		!project.content.segmentationContext.audioId ||
		project.content.segmentationContext.source !== 'api'
	)
		return;

	// Un groupe périmé ne doit pas transmettre ses voisins à une nouvelle demande.
	for (const pending of pendingGroups) {
		const valid = pending.isCurrent();
		if (valid && ![...pending.clips].some((clip) => eligible.has(clip))) continue;
		pending.controller.abort();
		clearTimeout(pending.timer);
		pendingGroups.delete(pending);
		clearStatusIfUnchanged(pending);
		if (valid) for (const clip of pending.clips) eligible.add(clip);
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
		generation,
		/** @returns {boolean} Session et document inchangés depuis la planification. */
		isCurrent: () => !signal?.aborted && history.mutation === mutation,
		timer: setTimeout(() => {
			if (
				!group.isCurrent() ||
				history.inTransaction ||
				project.content.segmentationContext.source === 'local'
			) {
				clearStatusIfUnchanged(group);
				return;
			}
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
	const clips = resolveLiveClips(group.project, group.clips);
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
