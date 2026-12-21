<script lang="ts">
	import PanelExtension from '$lib/components/projectEditor/PanelExtension.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { toggleComposition } from '../tabs/styleEditor/StyleTarget.svelte';
	import { studioLabels } from '../tabs/styleEditor/studioLabels';
	import type { Snippet } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { actionLabel, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { layerCopy, runLayerAction, selectedLayer } from './layers';
	import LayersPanel from './LayersPanel.svelte';

	let { children, external = false }: { children: Snippet; external?: boolean } = $props();
	const project = $derived(globalState.currentProject!);
	const preview = $derived(project.projectEditorState.videoPreview);
	const style = $derived(project.projectEditorState.currentTab === ProjectEditorTabs.Style);
	const selected = $derived(selectedLayer(project));
	const composition = $derived(style && selected === 'global');
	const flags = $derived(selected ? layerFlags(project.content, selected) : undefined);
	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
</script>

<div class="dock">
	{#if !external}<div class="inspector-tabs flex items-center bg-secondary pe-1">
			<nav class:style>
				<button
					type="button"
					aria-pressed={!preview.showLayers && !composition}
					onclick={() => {
						preview.showLayers = false;
						if (composition) toggleComposition();
					}}><span class="material-icons-outlined">tune</span>{$touchTimeline.inspector()}</button
				>
				{#if style}
					<button
						type="button"
						aria-pressed={!preview.showLayers && composition}
						onclick={() => {
							preview.showLayers = false;
							if (!composition) toggleComposition();
						}}>{$studioLabels.composition()}</button
					>
				{/if}
				<button
					type="button"
					aria-pressed={preview.showLayers}
					title={shortcutTitle(actionLabel('TOGGLE_LAYERS'), keys?.TOGGLE_LAYERS.keys)}
					onclick={() => (preview.showLayers = true)}
					><span class="material-icons-outlined">layers</span>{actionLabel('TOGGLE_LAYERS')}</button
				>
			</nav>
			<PanelExtension end />
		</div>{/if}
	{#if preview.showLayers}<LayersPanel />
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

<style>
	.dock {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		gap: 4px;
	}
	.inspector-tabs {
		border-bottom: 1px solid var(--border-color);
	}
	nav {
		flex: 1;
		min-width: 0;
		display: flex;
		min-height: 43px;
	}
	button {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 28px;
		border-bottom: 2px solid transparent;
		color: var(--text-secondary);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	nav.style button {
		flex: 1 1 auto;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	nav.style span {
		display: none;
	}
	button:hover,
	.unlock {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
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
