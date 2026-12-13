import { relativeMs, toSeconds } from '$lib/core/time';
import { projectTask } from '../providers/projectTask';
import { normalizeRiwayahSegmentationResponse } from './riwayah';
import { parseImportedSegmentationJson } from './parsing';
import { applySegmentationResponseToProject } from './apply-segmentation';
import {
	getAutoSegmentationAudioInfo,
	getAutoSegmentationAudioClips,
	getAutoSegmentationAudioDurationS
} from './audio';
import { padSegmentBoundaries } from './padding';
import { normalizeAudioForProject } from './audio-normalize.svelte';
import type { Project } from '$lib/classes/Project';
import type { AutoSegmentationOptions, AutoSegmentationResult } from './types';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/AutoSegmentationExecutionCoordinator';

/**
 * Applique les sous-titres à partir d'un payload Preload ("Quranic Universal Audio").
 *
 * Identique au flux d'import JSON ({@link runAutoSegmentationFromImportedJson}) — même
 * parsing, même application/timeline, donc aucune logique de timing/clock réimplémentée —
 * MAIS on saute volontairement l'étape d'enrichissement MFA : le Preload embarque déjà
 * des timestamps mot à mot révisés à la main, et un appel MFA live serait lancé dès qu'un
 * segment n'a pas de mots (segments spéciaux). On consomme donc les timestamps tels quels.
 *
 * L'audio (mp3 du chapitre complet) doit déjà avoir été ajouté à la piste audio.
 *
 * @param {Project} project Document cible.
 * @param {string | unknown} payload Réponse `preload_segments` (objet ou JSON).
 * @param {Pick<AutoSegmentationOptions, 'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs'>} options Options de post-processing.
 * @returns {Promise<AutoSegmentationResult | null>} Résumé du résultat ou null.
 */
/** Options du flux Preload : options de segmentation + décalage temporel optionnel. */
export type ApplyPreloadOptions = Pick<
	AutoSegmentationOptions,
	'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs' | 'padLeftMs' | 'padRightMs'
> & {
	/**
	 * Décalage (ms) ajouté à TOUS les timestamps de segments/mots avant application.
	 * Les timestamps Preload sont relatifs au début de la fenêtre de clip demandée
	 * (0 = `start_ms`). Quand on télécharge une fenêtre audio qui commence plus tôt
	 * (ex. depuis 0 pour garder l'isti'adha/basmala quand le verset 1 est inclus),
	 * ce décalage (`start_ms − audioStart`) réaligne les sous-titres sur l'audio.
	 */
	timeOffsetMs?: number;
	confirmOverwrite?: () => Promise<boolean>;
};

/**
 * Décale (en place) les bornes de segment `time_from`/`time_to` de `offsetMs`.
 * No-op si 0. Les timestamps de MOTS ne sont PAS touchés : ils sont relatifs au
 * début de leur segment (voir apply-segmentation `segmentStartMsRaw + word.start`),
 * donc ils suivent automatiquement le segment décalé — les décaler aussi
 * doublerait l'offset et les pousserait hors de leur clip.
 */
function shiftSegmentTimestamps(response: { segments?: unknown[] }, offsetMs: number): void {
	if (!offsetMs) return;
	const offsetS = toSeconds(relativeMs(offsetMs));
	for (const segment of (response.segments ?? []) as Array<{
		time_from?: number;
		time_to?: number;
	}>) {
		if (typeof segment.time_from === 'number') segment.time_from += offsetS;
		if (typeof segment.time_to === 'number') segment.time_to += offsetS;
	}
}

async function applyPreloadSegmentsToProjectCore(
	project: Project,
	payload: string | unknown,
	options: ApplyPreloadOptions = {}
): Promise<AutoSegmentationResult | null> {
	const isCurrent = projectTask(project);
	const fillBySilence: boolean = options.fillBySilence ?? true;
	const extendBeforeSilence: boolean = options.extendBeforeSilence ?? false;
	const extendBeforeSilenceMs: number = options.extendBeforeSilenceMs ?? 0;
	const timeOffsetMs: number = options.timeOffsetMs ?? 0;

	const audioInfo = getAutoSegmentationAudioInfo(project);
	const audioClips = getAutoSegmentationAudioClips(project);
	if (!audioInfo || audioClips.length === 0) {
		return { status: 'failed', message: 'No audio clip found in the project.' };
	}

	// Re-timing audio en parallèle (point d'attente : apply).
	const audioNormalizationPromise = normalizeAudioForProject(project);

	const subtitleTrack = project.content.timeline.getRecitationTrack();
	if (subtitleTrack.clips.length > 0) {
		const confirmOverwrite = await options.confirmOverwrite?.();
		if (!confirmOverwrite || !isCurrent()) return { status: 'cancelled' };
	}

	try {
		const parsed = parseImportedSegmentationJson(payload);
		// Réaligne les timestamps sur la fenêtre audio réellement téléchargée.
		shiftSegmentTimestamps(parsed.response, timeOffsetMs);
		padSegmentBoundaries(
			parsed.response.segments ?? [],
			options.padLeftMs ?? 0,
			options.padRightMs ?? 0,
			getAutoSegmentationAudioDurationS(project) || undefined
		);
		return await applySegmentationResponseToProject({
			response: await normalizeRiwayahSegmentationResponse(parsed.response, audioInfo.riwayah),
			fillBySilence,
			extendBeforeSilence,
			extendBeforeSilenceMs,
			cloudGpuFallbackToCpu: false,
			requestedMode: 'api',
			effectiveMode: 'api',
			segmentationSource: 'import',
			includeWbwTimestamps: (parsed.response.segments ?? []).some(
				(segment) => (segment.words?.length ?? 0) > 0
			),
			modelName: null,
			device: null,
			riwayah: audioInfo.riwayah ?? null,
			applyReading: true,
			project,
			isCurrent,
			audioNormalizationPromise,
			audioClipIds: audioClips.flatMap(({ clipId }) => (clipId === undefined ? [] : [clipId]))
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { status: 'failed', message };
	}
}

/**
 * Applique un payload Preload au projet ouvert sous le verrou global de segmentation.
 * @param {Project} project Document cible.
 * @param {string | unknown} payload Réponse Preload brute.
 * @param {Pick<AutoSegmentationOptions, 'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs'>} options Options de post-traitement.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de l'application.
 */
export async function applyPreloadSegmentsToProject(
	project: Project,
	payload: string | unknown,
	options: ApplyPreloadOptions = {}
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) return { status: 'failed', message: getAutoSegmentationBusyMessage() };
	try {
		return await applyPreloadSegmentsToProjectCore(project, payload, options);
	} finally {
		release();
	}
}
