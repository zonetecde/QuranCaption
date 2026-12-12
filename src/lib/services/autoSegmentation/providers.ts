import { enrichSegmentationResponseWithWordTimestamps } from './enrichment';
import { invoke } from '@tauri-apps/api/core';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { checkRequest, type RequestOptions } from '../providers/request';
import { parseSegmentationResponseFromThrownError } from './parsing';
import type { SegmentationInput, SegmentationProviders, SegmentationResponse } from './types';

/**
 * Interroge le moteur de bureau choisi sans transmission audio au cloud.
 * @param {SegmentationInput} input Audio et modèle.
 * @returns {Promise<SegmentationResponse>} Segments locaux, y compris les résultats partiels exploitables.
 */
async function local(input: SegmentationInput): Promise<SegmentationResponse> {
	const { audioPath, audioClips, minSilenceMs, minSpeechMs, padMs, modelName, device, hfToken } =
		input;
	const audio = { audioPath, audioClips, minSilenceMs, minSpeechMs, padMs };
	try {
		switch (input.localAsrMode) {
			case 'legacy_whisper':
				return await invoke('segment_quran_audio_local', { ...audio, whisperModel: modelName });
			case 'quran_word_timing':
				return await invoke('segment_quran_audio_local_word_timing', audio);
			case 'multi_aligner':
				return await invoke('segment_quran_audio_local_multi', {
					...audio,
					modelName,
					device,
					hfToken
				});
		}
	} catch (error) {
		const response = parseSegmentationResponseFromThrownError(error);
		if (response?.segments?.length) return response;
		throw error;
	}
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
	const {
		audioPath,
		audioClips,
		minSilenceMs,
		minSpeechMs,
		padMs,
		modelName,
		device,
		riwayah,
		padLeftMs,
		padRightMs,
		cloudBatch
	} = input;
	const audio = { audioPath, audioClips, minSilenceMs, minSpeechMs, padMs };
	try {
		const status = await invoke<{ configured: boolean; valid: boolean }>(
			'hugging_face_account_status'
		);
		if (status.configured && !status.valid) {
			const warning = Reflect.get(
				get(LL).settings,
				'huggingFaceInvalidTokenFallback'
			) as () => string;
			toast(warning(), { icon: '⚠️', duration: 10000 });
		}
	} catch {
		// Une panne réseau ne signifie pas que le token est invalide.
	}
	checkRequest(options);
	if (cloudBatch) return invoke('segment_quran_audio_batch', { ...audio, ...cloudBatch });
	const response = await invoke<SegmentationResponse>('segment_quran_audio', {
		...audio,
		modelName,
		device,
		riwayah,
		padLeftMs,
		padRightMs
	});
	checkRequest(options);
	// L'enrichissement peut téléverser de l'audio. Seul le moteur cloud l'appelle ici.
	return enrichSegmentationResponseWithWordTimestamps(
		response,
		undefined,
		0,
		riwayah,
		audio,
		options.isCurrent
	);
}

export const segmentationProviders: SegmentationProviders = { local, api: cloud };
