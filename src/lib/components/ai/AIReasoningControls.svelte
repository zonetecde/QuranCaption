<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		detectTextAIProvider,
		getSupportedAIReasoningModes,
		resolveAIReasoning,
		type AIReasoningMode
	} from '$lib/services/ai/AIReasoning';

	let {
		id,
		endpoint,
		model,
		mode = $bindable(),
		disabled = false,
		onchange = () => {}
	}: {
		id: string;
		endpoint: string;
		model: string;
		mode: AIReasoningMode;
		disabled?: boolean;
		onchange?: (mode: AIReasoningMode) => void;
	} = $props();

	const copy = $derived($LL.settings);
	const provider = $derived(detectTextAIProvider(endpoint));
	const supportedModes = $derived(getSupportedAIReasoningModes(endpoint, model));
	const resolved = $derived(resolveAIReasoning(endpoint, model, mode));
	const hasThinkingToggle = $derived(provider === 'deepseek' || provider === 'openrouter');
	const thinkingToggleDisabled = $derived(disabled || mode === 'auto');

	$effect(() => {
		if (supportedModes.includes(mode)) return;
		mode = 'auto';
		onchange(mode);
	});

	/**
	 * Met à jour le mode persistant depuis le sélecteur partagé.
	 * @param {AIReasoningMode} value Nouveau mode.
	 * @returns {void}
	 */
	function updateMode(value: AIReasoningMode): void {
		mode = value;
		onchange(mode);
	}

	/**
	 * Convertit l'interrupteur thinking en mode explicite supporté.
	 * @param {boolean} enabled État demandé.
	 * @returns {void}
	 */
	function updateThinking(enabled: boolean): void {
		mode = enabled ? 'high' : 'off';
		onchange(mode);
	}
</script>

<div class="space-y-2">
	<label class="block text-sm font-medium text-secondary" for={id}>{copy.reasoningMode()}</label>
	<Select
		{id}
		{disabled}
		class="w-full"
		value={mode}
		onChange={updateMode}
		options={supportedModes.map((value) => ({
			value,
			label: {
				auto: copy.reasoningAuto,
				off: copy.reasoningOff,
				minimal: copy.reasoningMinimal,
				low: copy.reasoningLow,
				medium: copy.reasoningMedium,
				high: copy.reasoningHigh,
				maximum: copy.reasoningMaximum
			}[value]()
		}))}
	/>
	{#if hasThinkingToggle}
		<label
			class="flex items-center gap-2 text-xs text-secondary"
			class:cursor-pointer={!thinkingToggleDisabled}
			class:cursor-not-allowed={thinkingToggleDisabled}
			class:opacity-50={thinkingToggleDisabled}
		>
			<input
				type="checkbox"
				class="h-4 w-4 rounded"
				checked={resolved.thinkingEnabled === true}
				disabled={thinkingToggleDisabled}
				onchange={(event) => updateThinking(event.currentTarget.checked)}
			/>
			<span>{copy.enableThinking()}</span>
		</label>
	{/if}
</div>
