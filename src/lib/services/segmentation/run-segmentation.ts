import { writable } from '$lib/editor/session/taskLocks';
import { taskMessages } from '$lib/i18n/tasks';
import { translationLock } from '$lib/editor/translations/translationEdits';
import { request } from '../providers/request';
import { toolTask } from '../providers/projectTask';
import { segmentationProviders } from './providers';
import { segmentationDiagnostic } from './diagnostics';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import type {
	AutoSegmentationExecutionOptions,
	AutoSegmentationOptions,
	AutoSegmentationResult,
	SegmentationMode
} from './types';
import { mixDigest } from './context';
import { recitationPlan } from './audio';
import { applySegmentationResponseToProject } from './apply-segmentation';
import { supportsLocalSegmentation } from './local-word-timing';
import { segmentationReading, normalizeRiwayahSegmentationResponse } from './riwayah';

import type { Project } from '$lib/classes/project/Project';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/segmentation/AutoSegmentationExecutionCoordinator';

/**
 * Exécute la pipeline existante sur une instance de projet explicite.
 * @param {Project} project Projet cible, sans changement du projet global.
 * @param {AutoSegmentationOptions} options Options de segmentation.
 * @param {SegmentationMode} [mode] Mode de traitement ('api' ou 'local').
 * @param {AutoSegmentationExecutionOptions} executionOptions Effets UI et écrasement autorisés.
 * @returns {Promise<AutoSegmentationResult | null>} Résumé du résultat ou null en cas d'erreur.
 */
export async function runAutoSegmentationForProject(
	project: Project,
	options: AutoSegmentationOptions = {},
	mode?: SegmentationMode,
	executionOptions: AutoSegmentationExecutionOptions = {}
): Promise<AutoSegmentationResult | null> {
	const padLeftMs: number = options.padLeftMs ?? 100;
	const padRightMs: number = options.padRightMs ?? 200;
	const subtitleApplicationMode = options.subtitleApplicationMode ?? 'replace';
	const requestedMode = mode ?? 'api';
	const cloud = requestedMode === 'api';
	const device = cloud ? (options.device ?? 'GPU') : 'CPU';
	const riwayah = options.riwayah ?? segmentationReading(project);
	const modelName = cloud
		? (options.cloudModel ?? 'Base')
		: (options.localModel ?? 'QuranReciteToText');
	const signal = executionOptions.signal ?? options.signal;
	const audioTrackId = options.audioTrackId;

	if (executionOptions.headless && !writable(project))
		return { status: 'failed', message: taskMessages(get(LL).editor).taskLocked() };
	const valid = toolTask(project, executionOptions.headless);
	/** @returns {boolean} La session accepte encore cette réponse. */
	const isCurrent = () => !signal?.aborted && valid();
	const provider = (executionOptions.providers ?? segmentationProviders)[requestedMode];
	if (
		!provider ||
		!riwayah ||
		(requestedMode === 'local' &&
			(riwayah !== 'hafs' ||
				!supportsLocalSegmentation(project, subtitleApplicationMode === 'align')))
	) {
		return { status: 'failed', message: get(LL).editor.segmentationFailed() };
	}
	if (!isCurrent()) return { status: 'cancelled' };

	const plan = recitationPlan(project, audioTrackId);
	if (!plan.audios.length)
		return { status: 'failed', message: get(LL).editor.segmentationFailed() };
	const subtitleTrack = project.content.timeline.getRecitationTrack();
	const lock = translationLock(project);
	if (lock) return { status: 'failed', message: lock };
	if (subtitleTrack.clips.length > 0) {
		if (executionOptions.headless && executionOptions.overwriteExistingSubtitles !== true) {
			return { status: 'cancelled' };
		}
	}

	await options.onRunConfirmed?.();
	if (!isCurrent()) return { status: 'cancelled' };
	try {
		const rawResponse = await request(
			provider,
			{
				plan,
				maxWords: options.maxWords,
				requireStopSign: options.requireStopSign,
				modelName,
				device,
				riwayah,
				padLeftMs,
				padRightMs,
				cloudBatch: executionOptions.cloudBatch
			},
			{
				isCurrent,
				signal,
				onProgress: executionOptions.onProgress,
				onWarning: options.onWarning
			}
		);

		const response = cloud
			? await normalizeRiwayahSegmentationResponse(rawResponse, riwayah)
			: rawResponse;
		if (!isCurrent()) return { status: 'cancelled' };
		executionOptions.onApplying?.();
		return await applySegmentationResponseToProject({
			response,
			cloudGpuFallbackToCpu: cloud && device === 'GPU' && rawResponse.device === 'CPU',
			requestedMode,
			effectiveMode: requestedMode,
			segmentationSource: requestedMode,
			localOptions: cloud
				? undefined
				: {
						padLeftMs,
						padRightMs,
						durationS: plan.audios.reduce((end, clip) => Math.max(end, clip.end), 0),
						maxWords: options.maxWords,
						requireStopSign: options.requireStopSign
					},
			includeWbwTimestamps: true,
			subtitleApplicationMode,
			modelName,
			device: rawResponse.device ?? device,
			riwayah,
			isCurrent,
			project,
			headless: executionOptions.headless,
			confirmDraft: options.confirmDraft,
			fillSilenceGaps: options.fillSilenceGaps,
			mix:
				cloud && response.audio_id
					? { trackId: audioTrackId, digest: await mixDigest(plan.audios) }
					: undefined,
			audioClipIds: plan.audios.map((c) => c.id),
			audioTrackId
		});
	} catch (error) {
		if (!isCurrent() || (error instanceof Error && error.name === 'AbortError'))
			return { status: 'cancelled' };
		const errorMessage = error instanceof Error ? error.message : String(error);
		const message = segmentationDiagnostic(errorMessage);
		console.error('Segmentation request failed:', message);
		return { status: 'failed', message };
	}
}

/**
 * Lance la segmentation manuelle du projet actuellement ouvert avec un verrou partagé.
 * @param {AutoSegmentationOptions} options Options de segmentation.
 * @param {SegmentationMode} [mode] Mode de traitement.
 * @param {() => void} [onApplying] Signale le passage à la vérification des sous-titres.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de la segmentation.
 * @param {Project} project Document à segmenter.
 */
export async function runAutoSegmentation(
	project: Project,
	options: AutoSegmentationOptions = {},
	mode?: SegmentationMode,
	onApplying?: () => void
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) {
		return { status: 'failed', message: getAutoSegmentationBusyMessage() };
	}

	try {
		return await runAutoSegmentationForProject(project, options, mode, { onApplying });
	} finally {
		release();
	}
}
