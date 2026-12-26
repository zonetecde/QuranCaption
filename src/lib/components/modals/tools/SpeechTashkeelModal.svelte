<script lang="ts">
	import { untrack } from 'svelte';
	import { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import AiBatchSummary from '$lib/components/ai/AiBatchSummary.svelte';
	import ManualAiPromptModal from '$lib/components/ai/ManualAiPromptModal.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { addSpeechTashkeel, tashkeelFragments } from '$lib/services/subtitles/SpeechTashkeel';

	let { close }: { close: () => void } = $props();
	const project = untrack(() => globalState.currentProject!);
	const session = new ManualAiSession('community', 'add_speech_tashkeel');
	const copy = $derived($LL.editor.speechToText);
	const settings = $derived(globalState.settings!.aiTranslationSettings);
	const fragments = $derived(tashkeelFragments(project));
	const missingKey = $derived(session.method === 'personal' && !settings.openAiApiKey.trim());
</script>

<ManualAiPromptModal
	{project}
	{session}
	{close}
	title={copy.tashkeelTitle()}
	run={async (task) => {
		await addSpeechTashkeel(project, { ...settings }, session, task.signal);
		if (globalState.currentProject === project) globalState.updateVideoPreviewUI();
	}}
>
	{#snippet configure(start, dismiss)}
		<div class="space-y-4 p-5 text-sm text-secondary max-sm:p-4">
			<p>{copy.tashkeelDescription()}</p>
			{#if fragments.length}
				<AiBatchSummary subtitles={fragments} feature="correction" />
			{:else}
				<p role="status">{copy.tashkeelEmpty()}</p>
			{/if}
			{#if session.method === 'personal'}
				<button
					class="cursor-pointer text-accent underline"
					onclick={() => {
						globalState.uiState.openSettingsSectionDirectly = true;
						globalState.uiState.settingsTab = SettingsTab.AI_KEY;
						globalState.uiState.isSettingsOpen = true;
						dismiss();
					}}>{copy.textAiSettings()}</button
				>
				{#if missingKey}<p role="status">{copy.tashkeelKey()}</p>{/if}
			{/if}
			<div class="flex flex-wrap justify-end gap-2">
				<button class="btn px-4 py-2.5" onclick={dismiss}>{$LL.common.cancel()}</button>
				<button
					class="btn-accent px-5 py-2.5 font-semibold disabled:opacity-50"
					disabled={!fragments.length || missingKey || session.needsConsent}
					onclick={start}
					>{session.method === 'manual'
						? $LL.editor.manualAi.prepare()
						: copy.tashkeelTitle()}</button
				>
			</div>
		</div>
	{/snippet}
</ManualAiPromptModal>
