import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { invoke } from '@tauri-apps/api/core';
import type { AdvancedTrimReasoningEffort } from '../ai/AIReasoning';
import type { Provider } from './request';

export type AiInput<Batch> = {
	apiKey: string;
	endpoint: string;
	model: string;
	reasoningEffort: AdvancedTrimReasoningEffort;
	batchId: string;
	customPromptNote?: string;
	batch: Batch;
};

const commands = {
	bold: 'run_advanced_ai_bold_batch_streaming',
	review: 'run_ai_translation_review_batch_streaming',
	trim: 'run_advanced_ai_trim_batch_streaming',
	split: 'run_advanced_ai_subtitle_split_batch_streaming',
	wbw: 'run_advanced_ai_wbw_translation_batch_streaming'
};

/**
 * Relie une opération IA à son adaptateur de streaming natif.
 * @param {keyof typeof commands} operation Fonctionnalité demandée.
 * @returns {Provider<AiInput<Batch>, Result>} Fournisseur du lot.
 */
export function nativeAi<Batch, Result>(
	operation: keyof typeof commands
): Provider<AiInput<Batch>, Result> {
	return (input, options) =>
		invoke<Result>(commands[operation], { request: input }).catch((error) => {
			if (!options.signal?.aborted && options.isCurrent?.() !== false)
				AnalyticsService.diagnose(
					operation === 'split' ? 'subtitle_split' : 'translation_' + operation,
					'request',
					error,
					{ mode: 'personal' }
				);
			throw error;
		});
}
