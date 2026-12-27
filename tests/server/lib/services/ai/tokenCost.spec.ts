import { expect, it } from 'vitest';
import { estimateTokenCost } from '$lib/services/ai/tokenCost';

it.each([
	['gpt-5.4', 2.5, 15],
	['gpt-5.4-mini', 0.75, 4.5],
	['gpt-5.4-nano', 0.2, 1.25],
	['unknown', 0, 0]
] as const)('estimates input and output separately for %s', (model, input, output) => {
	for (const [effort, factor] of [
		['none', 1],
		['low', 1.1],
		['medium', 1.25],
		['high', 1.5]
	] as const) {
		const estimate = estimateTokenCost(model, effort, 4_000_000, 8_000_000);
		expect(estimate.estimatedCostUsd).toBeCloseTo((input + 2 * output) * factor, 10);
	}
});

it('rounds each token budget up with a minimum of one', () => {
	expect(estimateTokenCost('unknown', 'none', 0, 5)).toEqual({
		estimatedInputTokens: 1,
		estimatedOutputTokens: 2,
		estimatedCostUsd: 0
	});
});
