import { enrichSegmentationResponseWithWordTimestamps } from './enrichment';
import { invoke } from '@tauri-apps/api/core';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { checkRequest, type RequestOptions } from '../providers/request';

import type { SegmentationInput, SegmentationProviders, SegmentationResponse } from './types';

/**
 * Interroge le moteur de bureau choisi sans transmission audio au cloud.
 * @param {SegmentationInput} input Audio et modèle.
 * @returns {Promise<SegmentationResponse>} Segments locaux, y compris les résultats partiels exploitables.
 */
async function local(input: SegmentationInput): Promise<SegmentationResponse> {
	return invoke('segment_quran_audio_local', { plan: input.plan });
}

/**
 * Vérifie le compte puis soumet un seul envoi distant, individuel ou par lot.
 * @param {SegmentationInput} input Audio et modèle.
 * @param {RequestOptions} options Contexte de la tâche.
 * @returns {Promise<SegmentationResponse>} Segments du service distant.
 */
async function cloud(
	input: SegmentationInput,
	options: RequestOptions
): Promise<SegmentationResponse> {
	const { plan, modelName, device, riwayah, padLeftMs, padRightMs, cloudBatch } = input;
	try {
		const status = await invoke<{ configured: boolean; valid: boolean }>(
			'hugging_face_account_status'
		);
		if (status.configured && !status.valid) {
			checkRequest(options);
			options.onWarning?.(get(LL).settings.huggingFaceInvalidTokenFallback());
		}
	} catch {
		// Une panne réseau ne signifie pas que le token est invalide.
	}
	checkRequest(options);
	const response = cloudBatch
		? await invoke<SegmentationResponse>('segment_quran_audio_batch', { plan, ...cloudBatch })
		: await invoke<SegmentationResponse>('segment_quran_audio', {
				plan,
				maxWords: input.maxWords,
				requireStopSign: input.requireStopSign,
				modelName,
				device,
				riwayah,
				padLeftMs,
				padRightMs
			});
	checkRequest(options);
	// Réutilise la session sans deuxième envoi.
	return enrichSegmentationResponseWithWordTimestamps(response);
}

export const segmentationProviders: SegmentationProviders = { local, api: cloud };
