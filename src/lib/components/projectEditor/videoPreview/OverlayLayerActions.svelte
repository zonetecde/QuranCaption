<script lang="ts">
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { actionLabel } from '$lib/i18n/shortcutKey';
	import { commands, layerActions, runLayerAction, layerCopy, hasLayers } from './layers';
	let { layerId, visible }: { layerId: string; visible?: string[] } = $props();
	const project = $derived(globalState.currentProject!);
	const flags = $derived(layerFlags(project.content, layerId));
	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
</script>

{#each commands as action (action)}
	{#if action !== 'LAYER_REVEAL' || hasLayers(project)}
		{@const lock = action === 'LAYER_LOCK'}
		{@const hide = action === 'LAYER_HIDE'}
		<Item
			disabled={flags.locked && !lock && !hide && action !== 'LAYER_REVEAL'}
			shortcut={keys?.[action]?.keys}
			onclick={() =>
				runLayerAction(project, layerId, action, visible ?? textSelection(project).presented)}
		>
			<span class="material-icons-outlined"
				>{lock && flags.locked && !flags.inheritedLock
					? 'lock_open'
					: hide && flags.hidden
						? 'visibility'
						: layerActions[action]}</span
			>
			{lock && flags.inheritedLock
				? $touchTimeline.inheritedLock()
				: lock
					? flags.locked
						? $layerCopy.layerUnlock()
						: $layerCopy.layerLock()
					: hide
						? flags.hidden
							? $layerCopy.layerShow()
							: $layerCopy.layerHide()
						: actionLabel(action)}
		</Item>
	{/if}
{/each}
