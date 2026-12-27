import type { AdvancedTrimReasoningEffort } from './AIReasoning';

const MODEL_PRICING: Record<
	string,
	{
		inputPerMillionUsd: number;
		outputPerMillionUsd: number;
	}
> = {
	'gpt-5.4': {
		inputPerMillionUsd: 2.5,
		outputPerMillionUsd: 15
	},
	'gpt-5.4-mini': {
		inputPerMillionUsd: 0.75,
		outputPerMillionUsd: 4.5
	},
	'gpt-5.4-nano': {
		inputPerMillionUsd: 0.2,
		outputPerMillionUsd: 1.25
	}
};

/**
 * Estime le coût d'un lot à partir des budgets propres à chaque outil.
 * @param {string} model Modèle sélectionné.
 * @param {AdvancedTrimReasoningEffort} reasoningEffort Niveau de raisonnement.
 * @param {number} inputChars Taille estimée du prompt avec ses données.
 * @param {number} outputChars Taille estimée de la réponse.
 * @returns {{estimatedInputTokens: number, estimatedOutputTokens: number, estimatedCostUsd: number}} Estimation du lot.
 */
export function estimateTokenCost(
	model: string,
	reasoningEffort: AdvancedTrimReasoningEffort,
	inputChars: number,
	outputChars: number
) {
	const estimatedInputTokens = Math.max(1, Math.ceil(inputChars / 4));
	const estimatedOutputTokens = Math.max(1, Math.ceil(outputChars / 4));
	const pricing = MODEL_PRICING[model];
	const reasoningMultiplier =
		reasoningEffort === 'high'
			? 1.5
			: reasoningEffort === 'medium'
				? 1.25
				: reasoningEffort === 'low'
					? 1.1
					: 1;
	const estimatedCostUsd = pricing
		? ((estimatedInputTokens / 1_000_000) * pricing.inputPerMillionUsd +
				(estimatedOutputTokens / 1_000_000) * pricing.outputPerMillionUsd) *
			reasoningMultiplier
		: 0;

	return {
		estimatedInputTokens,
		estimatedOutputTokens,
		estimatedCostUsd
	};
}
