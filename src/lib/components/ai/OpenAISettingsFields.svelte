<script lang="ts">
	import AIReasoningControls from './AIReasoningControls.svelte';
	import {
		TEXT_AI_PRESETS as speechPresets,
		type TextAIPreset
	} from '$lib/services/ai/AIReasoning';

	import { globalState } from '$lib/runes/globalState.svelte';
	import { maskApiKey } from '$lib/services/ai/AdvancedAITrimming';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		showAdvancedTrimToggle = false,
		onSettingsChanged = () => {},
		onBatchSettingsChanged = () => {},
		onCandidatesChanged = () => {}
	}: {
		showAdvancedTrimToggle?: boolean;
		onSettingsChanged?: () => void;
		onBatchSettingsChanged?: () => void;
		onCandidatesChanged?: () => void;
	} = $props();

	const TEXT_AI_PRESETS: TextAIPreset[] = [
		{
			id: 'openai',
			label: 'OpenAI',
			endpoint: 'https://api.openai.com/v1/responses',
			model: 'gpt-5.4'
		},
		...speechPresets.map((preset) => ({
			...preset,
			label: preset.id === 'openai' ? 'OpenAI Chat' : preset.label
		})),
		{
			id: 'openrouter',
			label: 'OpenRouter',
			endpoint: 'https://openrouter.ai/api/v1/chat/completions',
			model: 'z-ai/glm-4.5-air:free'
		},
		{
			id: 'groq',
			label: 'Groq',
			endpoint: 'https://api.groq.com/openai/v1/chat/completions',
			model: 'llama-3.3-70b-versatile'
		}
	];
	/**
	 * Applique un preset rapide sans modifier la cle API.
	 * @param {TextAIPreset} preset Preset a copier dans les champs endpoint et model.
	 * @returns {void}
	 */
	function applyTextAiPreset(preset: TextAIPreset): void {
		globalState.settings!.aiTranslationSettings.textAiApiEndpoint = preset.endpoint;
		globalState.settings!.aiTranslationSettings.advancedTrimModel = preset.model;
		onSettingsChanged();
		onBatchSettingsChanged();
	}
	const provider = $derived(
		TEXT_AI_PRESETS.find(
			(p) => p.endpoint === globalState.settings!.aiTranslationSettings.textAiApiEndpoint
		)?.id
	);
	const models = $derived(TEXT_AI_PRESETS.filter((p) => p.id === provider));
</script>

<div class="grid gap-4">
	<label
		data-setting="provider"
		class="flex items-center justify-between gap-3 border-b border-color pb-4"
	>
		<span
			><b>{$LL.editor.speechToText.provider()}</b><small class="block text-thirdly mt-1"
				>{$LL.settings.loadsEndpointModel()}</small
			></span
		>
		<select
			class="bg-primary border border-color p-2 rounded-md"
			value={provider ?? ''}
			onchange={(event) => {
				const next = TEXT_AI_PRESETS.find((p) => p.id === event.currentTarget.value);
				if (next) applyTextAiPreset(next);
			}}
		>
			<option disabled value="">{$LL.common.custom()}</option>
			{#each [...new Set(TEXT_AI_PRESETS.map((p) => p.id))] as id}<option value={id}
					>{TEXT_AI_PRESETS.find((p) => p.id === id)!.label}</option
				>{/each}
		</select></label
	>
	{#if models.length > 1}<div class="flex flex-wrap gap-2">
			{#each models as preset}<button
					class="rounded-md bg-accent px-3 py-2 text-xs"
					class:text-accent-primary={globalState.settings!.aiTranslationSettings
						.textAiApiEndpoint === preset.endpoint &&
						globalState.settings!.aiTranslationSettings.advancedTrimModel === preset.model}
					onclick={() => applyTextAiPreset(preset)}
					>{preset.model}{#if provider === 'openai'}<span
							class="ms-2 rounded bg-secondary px-1.5 py-0.5 text-xs text-secondary"
							>{preset.endpoint.endsWith('/responses') ? 'Responses' : 'Chat'}</span
						>{/if}</button
				>{/each}
		</div>{/if}
	<label data-setting="api-key" class="space-y-2">
		<span class="text-sm font-medium text-secondary">{$LL.settings.aiApiKeyLabel()}</span>
		<input
			type="password"
			bind:value={globalState.settings!.aiTranslationSettings.openAiApiKey}
			onblur={onSettingsChanged}
			placeholder={$LL.settings.providerApiKeyPlaceholder()}
			class="w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary"
		/>
		<span class="text-xs text-thirdly">
			{$LL.settings.apiKeyStoredHint({
				value: maskApiKey(globalState.settings!.aiTranslationSettings.openAiApiKey)
			})}
		</span>
	</label>

	<label data-setting="endpoint" class="space-y-2">
		<span class="text-sm font-medium text-secondary">{$LL.settings.textAiEndpoint()}</span>
		<input
			type="url"
			bind:value={globalState.settings!.aiTranslationSettings.textAiApiEndpoint}
			onblur={onSettingsChanged}
			placeholder={$LL.settings.textAiEndpointPlaceholder()}
			class="w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary"
		/>
		<span class="text-xs text-thirdly">
			{$LL.settings.textAiEndpointDescription()}
		</span>
	</label>

	<label data-setting="model" class="space-y-2">
		<span class="text-sm font-medium text-secondary">{$LL.settings.modelLabelSpan()}</span>
		<input
			list="text-ai-model-suggestions"
			bind:value={globalState.settings!.aiTranslationSettings.advancedTrimModel}
			onblur={onBatchSettingsChanged}
			placeholder={$LL.settings.modelPlaceholder()}
			class="w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary"
		/>
		<datalist id="text-ai-model-suggestions">
			<option value="gpt-5.4"></option>
			<option value="z-ai/glm-4.7-flash"></option>
			<option value="openai/gpt-oss-120b"></option>
			<option value="gpt-5.4-mini"></option>
			<option value="gpt-5.4-nano"></option>
			<option value="gemini-3.1-flash-lite"></option>
			<option value="muse-spark-1.3"></option>
			<option value="gemini-2.5-flash"></option>
			<option value="z-ai/glm-4.5-air:free"></option>
			<option value="llama-3.3-70b-versatile"></option>
			<option value="deepseek-flash"></option>
		</datalist>
	</label>
</div>
<details class="mt-4 border-t border-color py-3" data-setting="advanced">
	<summary class="cursor-pointer font-semibold">{$LL.export.advancedSettings()}</summary>
	<div class="grid gap-4 mt-4">
		<label class="space-y-2">
			<span class="text-sm font-medium text-secondary">{$LL.settings.reasoningEffort()}</span>
			<select
				bind:value={globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort}
				onchange={onBatchSettingsChanged}
				class="w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary"
			>
				<option value="none"
					>{provider === 'meta' ? $LL.settings.reasoningAuto() : $LL.common.none()}</option
				>
				<option value="low">{$LL.settings.reasoningLow()}</option>
				<option value="medium">{$LL.settings.reasoningMedium()}</option>
				<option value="high">{$LL.settings.reasoningHigh()}</option>
			</select>
		</label>
		<div class="md:col-span-2">
			<p class="mb-2 text-xs text-thirdly">{$LL.settings.translationReasoning()}</p>
			<AIReasoningControls
				id="settings-translation-reasoning-mode"
				endpoint={globalState.settings!.aiTranslationSettings.textAiApiEndpoint}
				model={globalState.settings!.aiTranslationSettings.advancedTrimModel}
				bind:mode={globalState.settings!.aiTranslationSettings.projectTranslationReasoningMode}
				onchange={onBatchSettingsChanged}
			/>
		</div>
	</div>

	{#if showAdvancedTrimToggle}
		<label
			class="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--accent-primary)]/40 bg-primary px-3 py-3"
		>
			<input
				type="checkbox"
				bind:checked={globalState.settings!.aiTranslationSettings.advancedAlsoAskReviewed}
				onchange={onCandidatesChanged}
				class="h-4 w-4 rounded"
			/>
			<div>
				<div class="text-sm font-medium text-primary">{$LL.settings.alsoAskReviewed()}</div>
				<div class="text-xs text-thirdly">{$LL.settings.alsoAskReviewedDescription()}</div>
			</div>
		</label>
	{/if}
</details>
