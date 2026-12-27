<script lang="ts">
	import { inheritedLockLabel } from '../timeline/timelineLanes';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { display } from '$lib/runes/display.svelte';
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
	const mobile = $derived(display.compact);
	const project = $derived(globalState.currentProject!);
	const preview = $derived(project.projectEditorState.videoPreview);
	const style = $derived(project.projectEditorState.currentTab === ProjectEditorTabs.Style);
	const selected = $derived(selectedLayer(project));
	const composition = $derived(style && selected === 'global');
	const motion = $derived(project.projectEditorState.stylesEditor);
	const independent = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.Animations &&
			(motion.animationTab === 'cameraMotion' ||
				(motion.animationTab === 'camera' && motion.environmentTab))
	);
	const flags = $derived(
		selected && !independent ? layerFlags(project.content, selected) : undefined
	);
	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
</script>

<div class="dock" class:mobile>
	{#if !external}<div class="inspector-tabs flex items-center bg-secondary">
			<nav class="panel-tabs" class:style use:choiceKeys>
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
		</div>{/if}
	{#if preview.showLayers}
		<LayersPanel onClose={() => (preview.showLayers = false)} />
	{:else}
		{#if flags?.inheritedLock && selected}<p class="text-secondary text-xs px-2 py-1" role="status">
				{inheritedLockLabel(project, selected, $touchTimeline)}
			</p>{:else if flags?.locked}<button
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
	/* Le gap de 4 px du dock complète la marge supérieure du sélecteur. */
	.dock:not(.mobile) .inspector-tabs + .grow :global(.inspector > header:has(> .targets)) {
		padding-block: 3px 7px;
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
	.mobile .inspector-tabs {
		flex-shrink: 0;
		border: 0;
		padding: 6px 8px 0;
	}
	.mobile nav {
		gap: 4px;
		padding: 4px;
		border-radius: 6px;
		background: var(--bg-primary);
	}
	.mobile nav button {
		flex: 1;
		min-width: 0;
		min-height: 38px;
		padding: 5px;
		overflow-wrap: anywhere;
		border: 0;
		border-radius: 4px;
		color: var(--text-primary);
	}
	.mobile nav button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.mobile nav span {
		display: none;
	}
	.unlock {
		flex: none;
	}
	[inert] {
		opacity: 0.64;
	}
</style>
