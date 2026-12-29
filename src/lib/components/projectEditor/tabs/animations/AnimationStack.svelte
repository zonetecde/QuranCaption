<script lang="ts">
	import AnimationTimeline from './AnimationTimeline.svelte';
	import { studioLabels } from '../styleEditor/studioLabels';
	import { tick } from 'svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { TrackType } from '$lib/classes/enums';
	import { timelineAssetSelection } from '$lib/editor/selection/textSelection.svelte';
	import {
		availableEffects,
		disableStyleEffect,
		effectDisabled,
		effectScope
	} from '$lib/editor/styles/styleEffects';
	import { animationScope, updateAnimation } from '$lib/editor/styles/animations';
	import { deselectScreen } from '$lib/editor/styles/screenEffects';
	import { editDocument } from '$lib/editor/session/projectSession';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import {
		animationUi as ui,
		preferredAnimation,
		studioSlots,
		browseAnimation,
		focusLibraryItem,
		focusEffect,
		inspectScreen,
		screenLabels,
		studioFamily
	} from './animationUi.svelte';

	let { layer, animations }: { layer: string; animations: boolean } = $props();
	const project = $derived(globalState.currentProject!);
	const scope = $derived(animations ? animationScope(project, layer) : effectScope(project, layer));
	const effects = $derived(
		animations
			? []
			: availableEffects(scope).filter(
					(group) => group.category !== 'word-by-word-highlight' && !effectDisabled(scope, group)
				)
	);
	const editor = $derived(project.projectEditorState.stylesEditor);
	const content = $derived(project.content);
	const current = $derived(animations ? studioFamily(project) : editor.effectCategory);
	const video = $derived.by(() => {
		if (!animations) return false;
		const clip = timelineAssetSelection.current;
		if (clip?.project === project && !clip.studioPanel && clip.ids?.length !== 0) {
			if (clip.trackType === TrackType.Subtitle || clip.trackType === TrackType.CustomClip)
				return false;
			if (clip.trackType === TrackType.Video || clip.animation) return true;
		}
		return studioFamily(project) < -1;
	});
	const stack = $derived(video ? content.cameraMotion : []);
	let expanded = $state(false);
	const slots = $derived(!animations || video ? [] : studioSlots(scope, $LL));
	const selected = $derived(preferredAnimation(slots.filter((s) => s.family === current)));
	const screens = $derived(
		video ? globalState.overlayOrder.filter((id) => content.screenEffects[id]) : []
	);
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
{#if effects.length || slots.some((s) => s.animation && !s.cut) || stack.length || screens.length}
	<div class="applied">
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
			{#if !isAndroid && slots.some((s) => s.animation && !s.cut)}
				<button
					type="button"
					class="duration"
					aria-expanded={expanded}
					onclick={() => (expanded = !expanded)}
				>
					<span class="material-icons-outlined" aria-hidden="true">view_timeline</span>
					{expanded ? $studioLabels.hideTiming() : $studioLabels.showTiming()}
				</button>
			{/if}
			{#each effects as group (group.category)}
				{@render chip(
					group.category === 'effects'
						? $studioLabels.filters()
						: $studioLabels[group.category as keyof typeof $studioLabels](),
					group.icon,
					editor.libraryTab === 'effects' &&
						editor.currentPanel === 'effect' &&
						current === group.category,
					false,
					!!layerFlags(content, layer).locked,
					() => focusEffect(project, group),
					() => disableStyleEffect(scope, group)
				)}
			{/each}
			{#each slots as { family, animation, paused, cut, name } (family + ':' + animation?.variant)}
				{#if animation && !cut}
					{@const variant = animation.variant}
					{@render chip(
						(family < 2 ? $familyNames[family] + '  ' : '') + name,
						family === 11 ? 'graphic_eq' : 'animation',
						selected?.family === family && selected.animation?.variant === variant,
						paused || animation.enabled === false,
						!!layerFlags(content, layer).locked,
						() => {
							browseAnimation(family);
							ui.variant = variant;
							focusLibraryItem(project);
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
						focusLibraryItem(project);
					},
					() => removeCamera(i)
				)}
			{/each}
			{#each screens as id (id)}
				{@render chip(
					$screenLabels[content.screenEffects[id].kind](),
					'auto_awesome',
					current === -4 &&
						(content.screenEffects[editor.screenId] ? editor.screenId : screens.at(-1)) === id,
					!!content.layerFlags[id]?.hidden,
					!!content.layerFlags[id]?.locked,
					() => inspectScreen(project, id),
					() => deselectScreen(content, id)
				)}
			{/each}
		</div>
		{#if expanded && slots.length}<AnimationTimeline
				{scope}
				{slots}
				selected={selected?.id ?? ''}
			/>{/if}
	</div>{/if}

<style>
	.applied {
		grid-area: stack;
		min-width: 0;
		max-height: min(30vh, 220px);
		overflow-y: auto;
		background: var(--bg-secondary);
		font-size: 12px;
	}
	.duration {
		position: sticky;
		inset-inline-start: 0;
		align-self: stretch;
		padding-inline: 12px;
		border-radius: 0;
		border-inline-end: 1px solid var(--border-color);
		flex: none;
		white-space: nowrap;
		color: var(--text-primary);
		background: var(--bg-secondary);
	}

	.stack {
		grid-area: stack;
		display: flex;
		align-items: center;
		gap: 6px;
		overflow-x: auto;
		min-width: 0;
		flex: none;
		border-top: 1px solid var(--border-color);
		padding-inline-end: 9px;
		scrollbar-width: thin;
		background: var(--bg-primary);
	}
	@media (width >= 64rem) {
		@supports selector(::-webkit-scrollbar) {
			.applied .stack {
				scrollbar-width: auto;
				scrollbar-color: auto;
			}
		}
		.stack::-webkit-scrollbar-track {
			background: transparent;
		}
		.stack::-webkit-scrollbar-thumb {
			background: color-mix(in srgb, var(--text-secondary) 22%, transparent) padding-box;
			border-block: 3px solid transparent;
			border-radius: 6px;
		}
		.stack::-webkit-scrollbar-thumb:hover {
			background-color: color-mix(in srgb, var(--text-secondary) 55%, transparent);
			border-block-width: 1px;
		}
	}
	.chip:first-child {
		margin-inline-start: 9px;
	}
	.chip {
		display: flex;
		margin-block: 5px;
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
	}
	.chip button:enabled:hover,
	.duration[aria-expanded='true'] {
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
