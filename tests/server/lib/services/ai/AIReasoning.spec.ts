import { expect, it } from 'vitest';
import {
	TEXT_AI_PRESETS,
	detectTextAIProvider,
	getSupportedAIReasoningModes,
	resolveAIReasoning
} from '$lib/services/ai/AIReasoning';

it('uses the Meta chat endpoint and never sends unsupported reasoning off to Muse Spark', () => {
	const { endpoint, model } = TEXT_AI_PRESETS.find((preset) => preset.id === 'meta')!;
	expect(endpoint).toBe('https://api.meta.ai/v1/chat/completions');
	expect(model).toBe('muse-spark-1.3');
	expect(detectTextAIProvider(endpoint)).toBe('meta');
	expect(detectTextAIProvider('https://api.meta.ai.example/v1/chat/completions')).toBe('custom');
	expect(getSupportedAIReasoningModes(endpoint, model)).not.toContain('off');
	for (const [mode, effort] of [
		['auto', 'high'],
		['off', 'minimal'],
		['minimal', 'minimal'],
		['maximum', 'max']
	] as const) {
		expect(resolveAIReasoning(endpoint, model, mode)).toEqual({ effort, thinkingEnabled: null });
	}
});
