import { invoke } from '@tauri-apps/api/core';
import type { Project } from '$lib/classes/project/Project';
import type { LocalSegmentationStatus, SegmentationWordTimestamp } from './types';
import { normalizeSegmentationRiwayah } from './riwayah';
import { invokeSegmentation } from './operation';
import type { recitationPlan } from './audio';

type Mix = ReturnType<typeof recitationPlan>;
let nextLocalCalculation = Promise.resolve();

/**
 * Détermine si la lecture du projet correspond au corpus du modèle local.
 * @param {Project} project Projet de récitation.
 * @returns {boolean} Compatibilité de la lecture Hafs.
 */
export function supportsLocalWordTiming(project: Project): boolean {
	const reading = project.content.videoStyle
		.getStylesOfTarget('arabic')
		.findStyle('riwayah')?.value;
	return (
		project.kind === 'recitation' && (normalizeSegmentationRiwayah(reading) ?? 'hafs') === 'hafs'
	);
}

/** Vérifie aussi le support de la commande ciblée dans le moteur installé.
 * @returns {Promise<boolean>} Disponibilité du modèle et du nouveau point d'entrée.
 */
export async function localWordTimingReady(): Promise<boolean> {
	try {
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
 * @returns {Promise<SegmentationWordTimestamp[]>} Repères relatifs à l'extrait.
 */
export function alignLocalWords(
	plan: Mix,
	words: string[],
	startMs: number,
	endMs: number,
	signal: AbortSignal,
	current: () => boolean
): Promise<SegmentationWordTimestamp[]> {
	const result = nextLocalCalculation.then(async () => {
		signal.throwIfAborted();
		if (!current()) return [];
		const result = await invokeSegmentation<{ words: SegmentationWordTimestamp[] }>(
			'align_quran_words_local',
			AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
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
