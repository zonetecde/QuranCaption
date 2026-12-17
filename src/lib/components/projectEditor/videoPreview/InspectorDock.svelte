<script lang="ts">
	import type { Snippet } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { actionLabel, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { layerCopy, runLayerAction, selectedLayer } from './layers';
	import LayersPanel from './LayersPanel.svelte';

	let { children }: { children: Snippet } = $props();
	const project = $derived(globalState.currentProject!);
	const selected = $derived(selectedLayer(project));
	const flags = $derived(selected ? layerFlags(project.content, selected) : undefined);
	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
</script>

{#if display.compact}
	{@render children()}
{:else}
	<div class="dock">
		<nav>
			<button
				type="button"
				aria-pressed={!inspector.layers}
				onclick={() => (inspector.layers = false)}
				><span class="material-icons-outlined">tune</span>{$touchTimeline.inspector()}</button
			>
			<button
				type="button"
				aria-pressed={!!inspector.layers}
				title={shortcutTitle(actionLabel('TOGGLE_LAYERS'), keys?.TOGGLE_LAYERS.keys)}
				onclick={() => (inspector.layers = true)}
				><span class="material-icons-outlined">layers</span>{actionLabel('TOGGLE_LAYERS')}</button
			>
		</nav>
		{#if inspector.layers}<LayersPanel />
		{:else}
			{#if flags?.locked && !flags.inheritedLock}<button
					type="button"
					class="unlock"
					onclick={() => runLayerAction(project, selected!, 'LAYER_LOCK')}
					><span class="material-icons-outlined">lock</span>{$layerCopy.layerUnlock()}</button
				>{/if}
			<div class="grow min-h-0" inert={!!flags?.locked}>{@render children()}</div>
		{/if}
	</div>
{/if}

<style>
	.dock {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		gap: 4px;
	}
	nav {
		display: flex;
		gap: 4px;
		background: var(--bg-secondary);
		padding: 3px;
		border-radius: var(--radius-l);
		border: 1px solid var(--border-color);
	}
	button {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 28px;
		border-radius: 6px;
		color: var(--text-secondary);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	button:hover,
	.unlock {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, transparent);
	}
	button span {
		font-size: 17px;
	}
	.unlock {
		flex: none;
	}
	[inert] {
		opacity: 0.64;
	}
</style>
