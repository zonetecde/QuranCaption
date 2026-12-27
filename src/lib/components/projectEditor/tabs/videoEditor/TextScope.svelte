<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import {
		isSubtitleLayer,
		selectedTextLayers,
		selectedTextClipIds,
		textClipIds,
		textSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	let { layer, selectionOnly = false }: { layer: string; selectionOnly?: boolean } = $props();
	const project = $derived(globalState.currentProject!);
	const selection = $derived(textSelection(project));
	const subtitle = $derived(isSubtitleLayer(project, layer));
	const selected = $derived(
		selectedTextLayers(project, layer).flatMap((id) => selectedTextClipIds(project, id))
	);
	const clipIds = $derived(textClipIds(project, layer));
</script>

{#if layer.startsWith('custom:')}
	<div class="scope" use:choiceKeys>
		<button
			type="button"
			aria-pressed={!selection.localText}
			onclick={() => (selection.localText = false)}>{$copy.wholeTrack()}</button
		>
		<button
			type="button"
			aria-pressed={!!selection.localText}
			onclick={() => (selection.localText = true)}>{$copy.selectedTextClip()}</button
		>
	</div>
{:else if subtitle && (!selectionOnly || selected.length)}
	<div class="scope" use:choiceKeys>
		<button type="button" aria-pressed={!clipIds.length} onclick={() => (selection.local = false)}
			>{$copy.global()}</button
		>
		<button
			type="button"
			aria-pressed={!!clipIds.length}
			disabled={!selected.length}
			onclick={() => (selection.local = true)}
			>{$copy.selectedClips({ count: selected.length })}</button
		>
	</div>
{/if}

<style>
	.scope {
		display: flex;
		margin: 6px;
		gap: 4px;
		background: var(--bg-primary);
		border-radius: 6px;
		padding: 3px;
	}
	.scope button {
		flex-grow: 1;
		padding-inline: 6px;
		font-weight: 600;
	}
	.scope button[aria-pressed='true'] {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	.scope button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.scope button {
		min-height: 26px;
		justify-content: center;
		border-radius: 4px;
	}
</style>
