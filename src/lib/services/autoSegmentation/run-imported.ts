import { projectTask } from '../providers/projectTask';
import { parseImportedSegmentationJson } from './parsing';
import { enrichSegmentationResponseWithWordTimestamps } from './enrichment';
import { applySegmentationResponseToProject } from './apply-segmentation';
import { getAutoSegmentationAudioInfo, getAutoSegmentationAudioClips } from './audio';
import { normalizeAudioForProject } from './audio-normalize.svelte';
import type { AutoSegmentationOptions, AutoSegmentationResult } from './types';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/AutoSegmentationExecutionCoordinator';
import type { Project } from '$lib/classes/Project';
import { normalizeRiwayahSegmentationResponse } from './riwayah';

/**
 * Applique les sous-titres à partir d'un JSON exporté par Hugging Face Multi-Aligner.
 *
 * @param {string | unknown} importedPayload Charge JSON brute (chaîne ou objet).
 * @param {Pick<AutoSegmentationOptions, 'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs' | 'subtitleApplicationMode'>} options Options d'application et de post-processing.
 * @param {Project | null} project Projet de destination.
 * @param {boolean} headless Désactive les interactions UI pour un traitement en arrière-plan.
 * @returns {Promise<AutoSegmentationResult | null>} Résumé du résultat ou null en cas d'erreur.
 */
async function runAutoSegmentationFromImportedJsonCore(
	importedPayload: string | unknown,
	options: Pick<
		AutoSegmentationOptions,
		| 'audioLaneIndex'
		| 'audioTrackId'
		| 'fillBySilence'
		| 'extendBeforeSilence'
		| 'extendBeforeSilenceMs'
		| 'subtitleApplicationMode'
	> = {},
	project: Project | null,
	headless: boolean = false
): Promise<AutoSegmentationResult | null> {
	if (!project) return { status: 'cancelled' };
	const isCurrent = projectTask(project, headless);
	const fillBySilence: boolean = options.fillBySilence ?? true;
	const extendBeforeSilence: boolean = options.extendBeforeSilence ?? false;
	const extendBeforeSilenceMs: number = options.extendBeforeSilenceMs ?? 0;
	const audioLaneIndex = options.audioLaneIndex ?? 0;
	const audioTrackId = options.audioTrackId;
	if (project.content.timeline.getRecitationTrack().locked) return { status: 'cancelled' };

	const audioInfo = getAutoSegmentationAudioInfo(project, audioLaneIndex, audioTrackId);
	const riwayah = audioInfo?.riwayah;
	const audioClips = getAutoSegmentationAudioClips(project, audioLaneIndex, audioTrackId);
	if ((!audioInfo || audioClips.length === 0) && !headless) {
		return { status: 'failed', message: 'No audio clip found in the project.' };
	}

	// Re-timing audio en parallèle (point d'attente : apply).
	const audioNormalizationPromise = headless
		? undefined
		: normalizeAudioForProject(project, audioTrackId);

	try {
		const parsed = parseImportedSegmentationJson(importedPayload);
		const enrichedResponse =
			!headless && audioClips.length > 0
				? await enrichSegmentationResponseWithWordTimestamps(
						parsed.response,
						undefined,
						audioLaneIndex,
						riwayah,
						{
							audioPath: audioInfo?.filePath ?? '',
							audioClips: audioClips.map((clip) => ({
								path: clip.filePath,
								startMs: clip.startMs,
								endMs: clip.endMs,
								sourceStartMs: clip.sourceStartMs
							}))
						},
						isCurrent
					)
				: parsed.response;
		const response = await normalizeRiwayahSegmentationResponse(enrichedResponse, riwayah);
		return await applySegmentationResponseToProject({
			response,
			fillBySilence,
			extendBeforeSilence,
			extendBeforeSilenceMs,
			cloudGpuFallbackToCpu: false,
			requestedMode: 'api',
			effectiveMode: 'api',
			segmentationSource: 'import',
			includeWbwTimestamps: (response.segments ?? []).some(
				(segment) => (segment.words?.length ?? 0) > 0
			),
			subtitleApplicationMode: options.subtitleApplicationMode ?? 'replace',
			modelName: null,
			device: null,
			riwayah: riwayah ?? null,
			isCurrent,
			project,
			headless,
			audioNormalizationPromise,
			audioClipIds: audioClips.flatMap(({ clipId }) => (clipId === undefined ? [] : [clipId])),
			audioTrackId
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { status: 'failed', message };
	}
}

/**
 * Applique un JSON Hugging Face à un projet explicite, sans interaction UI ni audio requis.
 * @param {Project} project Projet Batch nouvellement créé.
 * @param {string | unknown} importedPayload Charge JSON brute.
 * @param {Pick<AutoSegmentationOptions, 'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs' | 'subtitleApplicationMode'>} options Options d'application et de post-traitement.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de l'application des sous-titres.
 */
export async function runAutoSegmentationFromImportedJsonForProject(
	project: Project,
	importedPayload: string | unknown,
	options: Pick<
		AutoSegmentationOptions,
		| 'audioLaneIndex'
		| 'audioTrackId'
		| 'fillBySilence'
		| 'extendBeforeSilence'
		| 'extendBeforeSilenceMs'
		| 'subtitleApplicationMode'
	> = {}
): Promise<AutoSegmentationResult | null> {
	return runAutoSegmentationFromImportedJsonCore(importedPayload, options, project, true);
}

/**
 * Applique un JSON importé au projet ouvert sous le verrou global de segmentation.
 * @param {string | unknown} importedPayload Charge JSON brute.
 * @param {Pick<AutoSegmentationOptions, 'fillBySilence' | 'extendBeforeSilence' | 'extendBeforeSilenceMs' | 'subtitleApplicationMode'>} options Options d'application et de post-traitement.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de l'application.
 * @param {Project} project Document à segmenter.
 */
export async function runAutoSegmentationFromImportedJson(
	project: Project,
	importedPayload: string | unknown,
	options: Pick<
		AutoSegmentationOptions,
		| 'audioLaneIndex'
		| 'audioTrackId'
		| 'fillBySilence'
		| 'extendBeforeSilence'
		| 'extendBeforeSilenceMs'
		| 'subtitleApplicationMode'
	> = {}
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) {
		return { status: 'failed', message: getAutoSegmentationBusyMessage() };
	}
	try {
		return await runAutoSegmentationFromImportedJsonCore(importedPayload, options, project);
	} finally {
		release();
	}
}
