import { invoke } from '@tauri-apps/api/core';
import type { Project } from '$lib/classes/project/Project';
import type { LocalModel, LocalSegmentationStatus, SegmentationWordTimestamp } from './types';
import { projectReading, segmentationReading } from './riwayah';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { runTilawa } from './tilawa';
import { invokeSegmentation } from './operation';
import type { recitationPlan } from './audio';

type Mix = ReturnType<typeof recitationPlan>;
let nextLocalCalculation = Promise.resolve();

/**
 * Toutes les lectures utilisent les coordonnées Hafs attendues par le moteur local.
 * @param {Project} project Projet de récitation.
 * @param {SubtitleClip} [clip] Passage avec ses éventuelles surcharges.
 * @returns {boolean} Compatibilité du minutage des mots déjà identifiés.
 */
export function supportsLocalWordTiming(project: Project, clip?: SubtitleClip): boolean {
	return project.kind === 'recitation' && projectReading(project, clip) !== null;
}

/** @param {Project} project Projet à segmenter.
 * @param {boolean} align Conservation des passages existants.
 * @returns {boolean} Compatibilité de la piste et des éventuels sous-titres à recaler.
 */
export function supportsLocalSegmentation(project: Project, align: boolean): boolean {
	return (
		project.kind === 'recitation' &&
		segmentationReading(project) === 'hafs' &&
		(!align ||
			project.content.timeline
				.getRecitationTrack()
				.clips.every(
					(clip) => !(clip instanceof SubtitleClip) || segmentationReading(project, clip) === 'hafs'
				))
	);
}

/** Vérifie aussi le support de la commande ciblée dans le moteur installé.
 * @param {LocalModel} [model] Moteur de minutage choisi.
 * @returns {Promise<boolean>} Disponibilité du modèle et du nouveau point d'entrée.
 */
export async function localWordTimingReady(model?: LocalModel): Promise<boolean> {
	try {
		if (model === 'Tilawa')
			return (await invoke<LocalSegmentationStatus>('tilawa_status')).state === 'ready';
		const status = await invoke<LocalSegmentationStatus>('recitation_engine_status');
		return (
			status?.state === 'ready' &&
			(await invoke<boolean>('recitation_engine_word_alignment_available'))
		);
	} catch {
		return false;
	}
}

/**
 * Extrait le passage dans le mixage natif et force l'alignement des mots demandés.
 * Les inférences sont séquentielles, y compris si plusieurs outils demandent des timings.
 * @param {Mix} plan Sources audio du projet.
 * @param {string[]} words Références Hafs attendues dans l'ordre.
 * @param {number} startMs Première milliseconde de l'extrait.
 * @param {number} endMs Borne de fin en millisecondes.
 * @param {AbortSignal} signal Annulation de cette demande.
 * @param {() => boolean} current Garde vérifiée avant de lancer chaque passage.
 * @param {LocalModel} [model] Moteur de minutage choisi.
 * @returns {Promise<SegmentationWordTimestamp[]>} Repères relatifs à l'extrait.
 */
export function alignLocalWords(
	plan: Mix,
	words: string[],
	startMs: number,
	endMs: number,
	signal: AbortSignal,
	current: () => boolean,
	model?: LocalModel
): Promise<SegmentationWordTimestamp[]> {
	const result = nextLocalCalculation.then(async () => {
		signal.throwIfAborted();
		if (!current()) return [];
		const timeout = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
		if (model === 'Tilawa') {
			if (!words.length || words.length > 160 || endMs - startMs > 90_000 || endMs - startMs < 100)
				return [];
			return (await runTilawa(plan, timeout, { words, startMs, endMs })).words;
		}
		const result = await invokeSegmentation<{ words: SegmentationWordTimestamp[] }>(
			'align_quran_words_local',
			timeout,
			{ plan, words, startMs, endMs }
		);
		return result.words;
	});
	nextLocalCalculation = result.then(
		() => undefined,
		() => undefined
	);
	return result;
}
