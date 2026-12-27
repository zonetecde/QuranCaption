import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { invoke } from '@tauri-apps/api/core';
import { request, type RequestOptions } from './request';
import type { AIReasoningEffort } from '../ai/AIReasoning';

type AudioInput = {
	sourcePath: string;
	startSeconds: number;
	durationSeconds: number;
	provider: 'groq' | 'elevenlabs';
	apiKey: string;
	language: string;
	model: string;
};
type TextInput = {
	apiKey: string;
	endpoint: string;
	model: string;
	reasoningEffort: AIReasoningEffort;
	thinkingEnabled: boolean | null;
	batch: unknown;
};
type SpeechCommands = {
	transcribe_audio_chunk: AudioInput;
	detect_subtitle_references: TextInput;
	detect_subtitle_corrections: TextInput;
	add_speech_tashkeel: TextInput;
	rearrange_subtitle_words: TextInput;
	suggest_meaning_export_ranges: TextInput;
	run_ai_project_translation_batch_streaming: TextInput & {
		batchId: string;
		additionalPreferences: string;
		useSalawatSymbol: boolean;
		targetLanguage: string;
		islamicTermMode: string;
	};
};

/**
 * Exécute une requête native de transcription ou d'analyse sur une révision du discours.
 * @param {K} command Commande Tauri.
 * @param {{request:SpeechCommands[K]}} payload Charge utile de cette commande.
 * @param {RequestOptions} options Annulation et validité du projet.
 * @returns {Promise<unknown>} Réponse à valider selon le traitement.
 */
export function requestSpeech<K extends keyof SpeechCommands>(
	command: K,
	payload: { request: SpeechCommands[K] },
	options: RequestOptions
): Promise<unknown> {
	return request((input) => invoke(command, input), payload, options).catch((error) => {
		if (!options.signal?.aborted && options.isCurrent?.() !== false)
			AnalyticsService.diagnose(
				command === 'run_ai_project_translation_batch_streaming' ? 'project_translation' : command,
				'request',
				error,
				{
					mode: 'personal',
					provider: 'provider' in payload.request ? payload.request.provider : undefined
				}
			);
		throw error;
	});
}
