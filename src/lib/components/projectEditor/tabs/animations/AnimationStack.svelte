<script lang="ts">
	import { tick } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		animationSlots,
		animationScope,
		animationName,
		animationVariant,
		updateAnimation
	} from '$lib/editor/styles/animations';
	import { deselectScreen } from '$lib/editor/styles/screenEffects';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import {
		animationUi as ui,
		browseAnimation,
		focusLibraryItem,
		inspectScreen,
		screenLabels,
		studioFamily
	} from './animationUi.svelte';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const scope = $derived(animationScope(project, layer));
	const editor = $derived(project.projectEditorState.stylesEditor);
	const content = $derived(project.content);
	const current = $derived(studioFamily(project));
	const stack = $derived(content.cameraMotion);
	const slots = $derived(animationSlots(scope));
	const screens = $derived(globalState.overlayOrder.filter((id) => content.screenEffects[id]));
	let strip = $state<HTMLElement>();
	$effect(() => {
		void current;
		void ui.variant;
		void editor.cameraIndex;
		void editor.screenId;
		void tick().then(() =>
			strip?.querySelector('[aria-pressed=true]')?.scrollIntoView({
				block: 'nearest',
				inline: 'nearest',
				container: 'nearest'
			} as ScrollIntoViewOptions)
		);
	});
	/** @param {number} index Position du mouvement. @returns {void} Conserve le mouvement inspecté si un autre est supprimé. */
	function removeCamera(index: number): void {
		editDocument(content, 'edit camera', () => {
			stack.splice(index, 1);
		});
		editor.cameraIndex = Math.min(
			stack.length - 1,
			editor.cameraIndex > index ? editor.cameraIndex - 1 : editor.cameraIndex
		);
	}
</script>

{#snippet chip(
	name: string,
	icon: string,
	active: boolean,
	muted: boolean,
	locked: boolean,
	open: () => void,
	remove: () => void
)}
	<div class="chip" class:active class:muted>
		<button type="button" aria-pressed={active} onclick={open}
			><span class="material-icons-outlined" aria-hidden="true">{muted ? 'pause' : icon}</span
			>{name}</button
		>
		<button
			type="button"
			aria-label={$LL.common.remove() + ' ' + name}
			title={$LL.common.remove()}
			disabled={locked}
			onclick={remove}><span class="material-icons-outlined">close</span></button
		>
	</div>
{/snippet}
{#if slots.some((s) => s.animation) || stack.length || screens.length}
	<div
		class="stack"
		bind:this={strip}
		onwheel={(e) => {
			if (
				!e.deltaX &&
				!e.ctrlKey &&
				!e.shiftKey &&
				strip &&
				strip.scrollWidth > strip.clientWidth
			) {
				e.preventDefault();
				strip.scrollLeft += e.deltaY * (strip.matches(':dir(rtl)') ? -1 : 1);
			}
		}}
	>
		{#each slots as { family, animation, paused } (family + ':' + animation?.variant)}
			{#if animation}
				{@const variant = animation.variant}
				{@const label = animationName(family, animationVariant(family, animation))}
				{@render chip(
					(family < 2 ? $familyNames[family] + '  ' : '') + label,
					family === 11 ? 'graphic_eq' : 'animation',
					current === family && ui.variant === variant,
					paused || animation.enabled === false,
					!!layerFlags(content, layer).locked,
					() => {
						browseAnimation(family);
						ui.variant = variant;
						focusLibraryItem(project, true);
					},
					() => updateAnimation(scope, family, undefined, variant)
				)}
			{/if}
		{/each}
		{#each stack as item, i (item)}
			{@render chip(
				$labels[item.kind](),
				'videocam',
				current === -2 && Math.max(editor.cameraIndex, 0) === i,
				!item.enabled,
				!!item.locked || (item.target === 'text' && !!layerFlags(content, item.layer).locked),
				() => {
					browseAnimation(-2);
					editor.cameraIndex = i;
					focusLibraryItem(project, true);
				},
				() => removeCamera(i)
			)}
		{/each}
		{#each screens as id (id)}
			{@render chip(
				$screenLabels[content.screenEffects[id].kind](),
				'auto_awesome',
				current === -4 && editor.screenId === id,
				!!content.layerFlags[id]?.hidden,
				!!content.layerFlags[id]?.locked,
				() => inspectScreen(project, id),
				() => deselectScreen(content, id)
			)}
		{/each}
	</div>
{/if}

<style>
	.stack {
		grid-area: stack;
		display: flex;
		align-items: center;
		gap: 6px;
		overflow-x: auto;
		min-width: 0;
		flex: none;
		padding: 5px 9px;
		scrollbar-width: thin;
		background: var(--bg-primary);
	}
	.chip {
		display: flex;
		align-items: center;
		white-space: nowrap;
		flex: none;
		border: 1px solid var(--border-color);
		border-radius: 7px;
		background: var(--bg-secondary);
		font-size: 12px;
	}
	.chip.active {
		color: var(--accent-primary);
		border-color: currentColor;
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
	}
	.muted {
		border-style: dashed;
		color: var(--text-secondary);
	}
	button {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 4px 7px;
		cursor: pointer;
		border-radius: 6px;
		min-height: 28px;
	}
	button:enabled:hover {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	button:disabled {
		opacity: 0.3;
		cursor: default;
	}
	span {
		font-size: 16px;
	}
	@media (width < 64rem) {
		.stack {
			scrollbar-width: none;
		}
		.chip button {
			min-height: 34px;
			padding-inline: 9px;
		}
	}
</style>
