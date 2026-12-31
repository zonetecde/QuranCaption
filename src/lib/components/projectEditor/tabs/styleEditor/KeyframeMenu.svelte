<script lang="ts">
	import { keyframeModes, type Keyframe, type KeyframeMode } from '$lib/core/keyframes';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import MenuItem from '$lib/components/shared/MenuItem.svelte';
	import EasingIcon from '../animations/EasingIcon.svelte';
	import { animationLabels as labels } from '../animations/animationLabels';

	let { onEasing }: { onEasing?: (mode: KeyframeMode) => void } = $props();
	let menu: ReturnType<typeof ContextMenu>;
	let selected = $state.raw<Keyframe<unknown>[]>([]);

	/** Ouvre le choix de courbe pour les propriétés animées du losange.
	 * @param {MouseEvent} event Clic droit sur le losange.
	 * @param {Keyframe<unknown>[][]} curves Courbes de la sélection.
	 * @returns {void}
	 */
	export function show(event: MouseEvent, curves: Keyframe<unknown>[][]): void {
		event.preventDefault();
		event.stopPropagation();
		selected = curves.filter((keys) => keys.length).map((keys) => keys[0]);
		if (selected.length) menu.show(event);
	}

	/** @param {KeyframeMode} mode Interpolation commune à tous les segments.
	 * @returns {void}
	 */
	function choose(mode: KeyframeMode): void {
		if (onEasing) onEasing(mode);
		else
			ProjectHistoryManager.track('change keyframe interpolation', () => {
				for (const first of selected) {
					if (mode === 'linear') delete first.easing;
					else first.easing = mode;
				}
			});
		globalState.updateVideoPreviewUI();
	}
</script>

<ContextMenu bind:this={menu}>
	<li class="px-3 py-1 text-xs font-semibold text-secondary">{$labels.easing()}</li>
	{#each keyframeModes as mode}
		{@const active = selected.every((key) => (key.easing ?? 'linear') === mode)}
		<MenuItem onclick={() => choose(mode)}>
			<span class:text-accent={active}><EasingIcon {mode} /></span>
			<span class="flex-1" class:text-accent={active}>{$labels[mode]()}</span>
			{#if active}<span class="material-icons-outlined text-accent">check</span>{/if}
		</MenuItem>
	{/each}
</ContextMenu>
