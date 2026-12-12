import { capabilities } from '$lib/platform/capabilities';
import { request } from '../providers/request';
import { projectTask } from '../providers/projectTask';
import { segmentationProviders } from './providers';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { globalState } from '$lib/runes/main.svelte';
import type {
	AutoSegmentationAudioClip,
	AutoSegmentationExecutionOptions,
	AutoSegmentationOptions,
	AutoSegmentationResult,
	LocalAsrMode,
	SegmentationDevice,
	SegmentationMode,
	SubtitleApplicationMode
} from './types';
import {
	getAutoSegmentationAudioInfo,
	getAutoSegmentationAudioClips,
	getPreferredSegmentationMode
} from './audio';
import { applySegmentationResponseToProject } from './apply-segmentation';
import { normalizeRiwayahSegmentationResponse } from './riwayah';
import {
	beginAudioNormalizationIfNeeded,
	normalizeAudioForProject
} from './audio-normalize.svelte';
import type { Project } from '$lib/classes/Project';
import { TrackType } from '$lib/classes/enums';
import type { SubtitleTrack } from '$lib/classes/Track.svelte';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/AutoSegmentationExecutionCoordinator';

/**
 * Détermine si les timestamps mot à mot sont requis pour cette exécution.
 * @param {boolean} requested Choix WBW enregistré.
 * @param {SubtitleApplicationMode} subtitleApplicationMode Mode d'application des sous-titres.
 * @returns {boolean} `true` si l'exécution doit demander les timestamps WBW.
 */
export function resolveIncludeWbwTimestamps(
	requested: boolean,
	subtitleApplicationMode: SubtitleApplicationMode
): boolean {
	return subtitleApplicationMode === 'align' || requested;
}

/**
 * Construit la charge utile de base pour une invocation de segmentation.
 *
 * @param {AutoSegmentationAudioInfo} audioInfo Infos audio.
 * @param {AutoSegmentationAudioClip[]} audioClips Clips audio.
 * @param {AutoSegmentationOptions} options Options de segmentation.
 * @returns {object} Charge utile de base.
 */
function buildBasePayload(
	audioInfo: { filePath: string; fileName: string; clipCount: number },
	audioClips: AutoSegmentationAudioClip[],
	options: AutoSegmentationOptions
) {
	return {
		audioPath: audioInfo.filePath,
		audioClips: audioClips.map((clip) => ({
			path: clip.filePath,
			startMs: clip.startMs,
			endMs: clip.endMs,
			sourceStartMs: clip.sourceStartMs
		})),
		minSilenceMs: options.minSilenceMs ?? 200,
		minSpeechMs: options.minSpeechMs ?? 1000,
		padMs: options.padMs ?? 100
	};
}

/**
 * Détermine le nom du modèle à stocker dans le contexte, selon le mode effectif.
 *
 * @param {SegmentationMode} effectiveMode Mode effectif.
 * @param {LocalAsrMode} localAsrMode Mode ASR local.
 * @param {string} cloudModel Nom du modèle cloud.
 * @param {string} multiAlignerModel Nom du modèle multi aligner.
 * @param {string} legacyWhisperModel Nom du modèle legacy whisper.
 * @returns {string} Nom du modèle contextuel.
 */
function resolveContextModelName(
	effectiveMode: SegmentationMode,
	localAsrMode: LocalAsrMode,
	cloudModel: string,
	multiAlignerModel: string,
	legacyWhisperModel: string
): string {
	if (effectiveMode === 'api') return cloudModel;
	if (localAsrMode === 'multi_aligner') return multiAlignerModel;
	if (localAsrMode === 'quran_word_timing') return localAsrMode;
	return legacyWhisperModel;
}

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
	const minSilenceMs: number = options.minSilenceMs ?? 200;
	const minSpeechMs: number = options.minSpeechMs ?? 1000;
	const padMs: number = options.padMs ?? 100;
	const padLeftMs: number = options.padLeftMs ?? 100;
	const padRightMs: number = options.padRightMs ?? 200;
	const subtitleApplicationMode: SubtitleApplicationMode =
		options.subtitleApplicationMode ?? 'replace';
	const includeWbwTimestamps = resolveIncludeWbwTimestamps(
		options.includeWbwTimestamps ?? false,
		subtitleApplicationMode
	);
	const localAsrMode: LocalAsrMode = options.localAsrMode ?? 'legacy_whisper';
	const legacyWhisperModel = options.legacyWhisperModel ?? 'base';
	const multiAlignerModel = options.multiAlignerModel ?? 'Base';
	const cloudModel = options.cloudModel ?? 'Base';

	const device: SegmentationDevice = options.device ?? 'GPU';
	const riwayah = options.riwayah ?? 'hafs';
	const hfToken: string = (options.hfToken ?? '').trim();
	const fillBySilence: boolean = options.fillBySilence ?? true;
	const extendBeforeSilence: boolean = options.extendBeforeSilence ?? false;
	const extendBeforeSilenceMs: number = options.extendBeforeSilenceMs ?? 0;
	const onRunConfirmed = options.onRunConfirmed ?? null;
	const audioLaneIndex = options.audioLaneIndex ?? 0;

	const valid = projectTask(project, executionOptions.headless);
	/** @returns {boolean} La session accepte encore cette réponse. */
	const isCurrent = () => !executionOptions.signal?.aborted && valid();
	const requestedMode = mode ?? (await getPreferredSegmentationMode());
	const provider = (executionOptions.providers ?? segmentationProviders)[requestedMode];
	if (!provider || (requestedMode === 'local' && !capabilities.localSegmentation)) {
		return { status: 'failed', message: get(LL).editor.segmentationFailed() };
	}
	if (!isCurrent()) return { status: 'cancelled' };

	const audioInfo = getAutoSegmentationAudioInfo(project, audioLaneIndex);
	const audioClips = getAutoSegmentationAudioClips(project, audioLaneIndex);
	if (!audioInfo || audioClips.length === 0) {
		return { status: 'failed', message: 'No audio clip found in the project.' };
	}

	const subtitleTrack = project.content.timeline.getFirstTrack(TrackType.Subtitle) as SubtitleTrack;
	if (subtitleTrack.clips.length > 0) {
		if (executionOptions.headless && executionOptions.overwriteExistingSubtitles !== true) {
			return { status: 'cancelled' };
		}
	}

	if (onRunConfirmed) {
		await onRunConfirmed();
	}

	if (!isCurrent()) return { status: 'cancelled' };
	// Re-timing audio en parallèle de la segmentation (point d'attente : apply).
	const audioNormalizationPromise = executionOptions.headless
		? normalizeAudioForProject(project)
		: undefined;
	if (!executionOptions.headless) beginAudioNormalizationIfNeeded();

	try {
		const basePayload = buildBasePayload(audioInfo, audioClips, {
			minSilenceMs,
			minSpeechMs,
			padMs
		});

		const modelName = resolveContextModelName(
			requestedMode,
			localAsrMode,
			cloudModel,
			multiAlignerModel,
			legacyWhisperModel
		);
		const rawResponse = await request(
			provider,
			{
				...basePayload,
				modelName,
				localAsrMode,
				device,
				riwayah,
				padLeftMs,
				padRightMs,
				hfToken: requestedMode === 'local' ? hfToken : '',
				cloudBatch: executionOptions.cloudBatch
			},
			{ isCurrent, signal: executionOptions.signal, onProgress: executionOptions.onProgress }
		);
		const cloud = requestedMode === 'api';
		const response = cloud
			? await normalizeRiwayahSegmentationResponse(rawResponse, riwayah)
			: rawResponse;
		if (!isCurrent()) return { status: 'cancelled' };
		executionOptions.onApplying?.();
		return await applySegmentationResponseToProject({
			response,
			fillBySilence,
			extendBeforeSilence,
			extendBeforeSilenceMs,
			cloudGpuFallbackToCpu: cloud && device === 'GPU' && rawResponse.device === 'CPU',
			requestedMode,
			effectiveMode: requestedMode,
			segmentationSource: requestedMode,
			includeWbwTimestamps: cloud || includeWbwTimestamps,
			subtitleApplicationMode,
			modelName,
			device: rawResponse.device ?? device,
			riwayah,
			isCurrent,
			project,
			headless: executionOptions.headless,
			audioNormalizationPromise
		});
	} catch (error) {
		if (!isCurrent() || (error instanceof Error && error.name === 'AbortError'))
			return { status: 'cancelled' };
		console.error('Segmentation request failed:', error);
		let errorMessage = error instanceof Error ? error.message : String(error);
		try {
			const diagnostic = JSON.parse(errorMessage);
			if (typeof diagnostic?.localSegmentationExitStatus === 'string') {
				errorMessage = `${get(LL).editor.segmentationFailed()} [${diagnostic.localSegmentationExitStatus}]`;
				if (typeof diagnostic.details === 'string' && diagnostic.details.trim()) {
					errorMessage += `\n${diagnostic.details}`;
				}
			}
		} catch {
			// Les autres erreurs conservent leur message d'origine.
		}
		return { status: 'failed', message: errorMessage };
	}
}

/**
 * Lance la segmentation manuelle du projet actuellement ouvert avec un verrou partagé.
 * @param {AutoSegmentationOptions} options Options de segmentation.
 * @param {SegmentationMode} [mode] Mode de traitement.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de la segmentation.
 */
export async function runAutoSegmentation(
	options: AutoSegmentationOptions = {},
	mode?: SegmentationMode
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) {
		return { status: 'failed', message: getAutoSegmentationBusyMessage() };
	}

	try {
		const project = globalState.currentProject;
		if (!project) return { status: 'failed', message: get(LL).home.anErrorOccurred() };
		return await runAutoSegmentationForProject(project, options, mode);
	} finally {
		release();
	}
}
