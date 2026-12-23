<script lang="ts">
	import { isClipPendingVerification } from '$lib/classes/timeline/clips/Clip.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { desk } from '../subtitlesEditor/desk';
	import SegmentsToReview from './SegmentsToReview.svelte';

	let { onPick }: { onPick: () => void } = $props();
	let tools = $state(false);
	const editor = $derived(globalState.getSubtitlesEditorState);
	const hasSpeech = $derived(globalState.getSpeechClips.length > 0);
	const completed = $derived(globalState.getSpeechTrack.completedAiSteps);
	const steps = $derived([
		{
			title: $LL.editor.speechToText.title(),
			done: hasSpeech,
			open: () => ModalManager.speechToTextModal()
		},
		{
			title: $LL.editor.subtitleCorrection.title(),
			done: completed.correction,
			open: () => ModalManager.correctTranscriptionModal()
		},
		{
			title: $LL.editor.speechToText.rearrangeTitle(),
			done: completed.rearrangement,
			open: () => ModalManager.rearrangeSubtitlesModal()
		},
		{
			title: $LL.editor.referenceDetection.title(),
			done: completed.references,
			open: () => ModalManager.detectReferencesModal()
		}
	]);
	const next = $derived(steps.findIndex((step) => !step.done));
</script>

<nav class="flex h-12 shrink-0 border-b border-color text-sm font-semibold text-secondary">
	<button class:chosen={!tools} onclick={() => (tools = false)}
		><Icon name="SlidersHorizontal" />{$desk.inspector()}</button
	>
	<button class:chosen={tools} onclick={() => (tools = true)}
		><Icon name="Settings2" />{$desk.tools()}</button
	>
	{#if display.compact}<button class="max-w-11" aria-label={$LL.common.close()} onclick={onPick}
			><Icon name="X" /></button
		>{/if}
</nav>
<div class="min-h-0 overflow-y-auto text-sm text-primary">
	{#if tools}
		<section class="space-y-3 border-b border-color p-4">
			<h3 class="font-semibold">{$LL.editor.playbackSpeed()}</h3>
			<div class="flex flex-wrap gap-1">
				{#each [0.75, 1, 1.25, 1.5, 1.75, 2] as speed}
					<button
						class="min-h-9 flex-1 cursor-pointer rounded-md bg-accent px-2 text-xs aria-pressed:bg-accent-primary aria-pressed:text-black"
						aria-pressed={editor.playbackSpeed === speed}
						onclick={() => (editor.playbackSpeed = speed)}>{speed}×</button
					>
				{/each}
			</div>
		</section>
		<section class="p-4">
			<h3 class="mb-3 font-semibold">{$desk.check()}</h3>
			{#if globalState.getSpeechClips.some(isClipPendingVerification)}
				<SegmentsToReview {onPick} />
			{:else}
				<p class="text-secondary">{$desk.noAlerts()}</p>
			{/if}
		</section>
	{:else}
		<header class="border-b border-color p-4">
			<h3 class="mb-2 font-semibold">{$LL.editor.transcription()}</h3>
			<p class="text-[13px] leading-5 text-secondary">{$LL.editor.transcriptionWorkflowHint()}</p>
		</header>
		{#each steps as step, i}
			<button
				class="flex min-h-16 w-full cursor-pointer items-center gap-3 border-b border-color px-4 py-3 text-start font-semibold hover:bg-accent disabled:cursor-default disabled:opacity-50"
				aria-current={i === next ? 'step' : undefined}
				disabled={i > 0 && !hasSpeech}
				onclick={() => {
					onPick();
					step.open();
				}}
			>
				<span
					class="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs text-secondary"
					class:current={i === next}
				>
					{#if step.done}<span class="text-accent"><Icon name="Check" size={16} /></span>{:else}{i +
							1}{/if}
				</span>
				<span class="flex-1">{step.title}</span>
				<span class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={16} /></span>
			</button>
		{/each}
	{/if}
</div>

<style>
	nav button {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 7px;
		border-bottom: 2px solid transparent;
		cursor: pointer;
	}
	.chosen {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	.current {
		background: var(--accent-primary);
		color: black;
	}
</style>
