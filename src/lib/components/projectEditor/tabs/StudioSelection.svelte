<script lang="ts">
	import type { Snippet } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import { layerCopy } from '../videoPreview/layers';
	import { studioLabels as copy } from './styleEditor/studioLabels';
	import StudioHeading from './StudioHeading.svelte';
	import { toggleAnimationFavorite } from './animations/animationUi.svelte';
	import SceneDiagram from './animations/SceneDiagram.svelte';
	let {
		title,
		name,
		id,
		src,
		scene,
		strip = false,
		layer,
		multiple = false,
		muted = false,
		locked = false,
		open,
		toggle,
		next,
		count = 1,
		index = 0,
		children,
		actions
	}: {
		title: string;
		name: string;
		id?: string;
		src?: string;
		scene?: number;
		strip?: boolean;
		layer?: string;
		multiple?: boolean;
		muted?: boolean;
		locked?: boolean;
		open: () => void;
		toggle?: () => void;
		next?: () => void;
		count?: number;
		index?: number;
		children?: Snippet;
		actions?: Snippet;
	} = $props();
	let menu = $state<ReturnType<typeof ContextMenu>>();
</script>

<StudioHeading {title} {layer} {multiple} {open} />
<div class="selection" class:muted data-studio-selection>
	<div class="picture effect-card">
		{#if scene !== undefined}<SceneDiagram variant={scene} />
		{:else if src}<img alt="" {src} class:strip />
		{:else}<span class="material-icons-outlined"
				>{id === 'motion:freeCamera' ? 'control_camera' : 'tune'}</span
			>{/if}
		{#if id}<FavoriteButton
				floating
				label={$transitionLabels.favorites()}
				active={globalState.settings!.animationFavorites.includes(id)}
				onclick={() => toggleAnimationFavorite(id!)}
			/>{/if}
	</div>
	<div class="flex-1 min-w-0">
		<strong class="block truncate" title={name}>{name}</strong>
		<small
			>{muted ? $copy.hidden() : $copy.applied()}{#if count > 1}
				<bdi>{index + 1} / {count}</bdi>{/if}</small
		>
	</div>
	{#if next && count > 1}<button
			type="button"
			class="icon-button material-icons-outlined"
			data-next
			title={$copy.selectNext()}
			aria-label={$copy.selectNext()}
			onclick={next}>swap_vert</button
		>{/if}
	{#if toggle}<button
			type="button"
			disabled={locked}
			class="icon-button material-icons-outlined"
			title={muted ? $layerCopy.layerShow() : $layerCopy.layerHide()}
			aria-label={muted ? $layerCopy.layerShow() : $layerCopy.layerHide()}
			onclick={toggle}>{muted ? 'visibility_off' : 'visibility'}</button
		>{/if}
	{@render children?.()}
	{#if actions}
		<button
			type="button"
			class="icon-button material-icons-outlined"
			title={$LL.common.actions()}
			aria-label={$LL.common.actions()}
			aria-haspopup="menu"
			onclick={(event) => menu?.show(event)}>more_horiz</button
		>
		<ContextMenu bind:this={menu}>{@render actions()}</ContextMenu>
	{/if}
</div>

<style>
	.selection > :global([data-style]:has([data-keyframe-controls])) {
		order: 1;
	}

	.selection {
		display: flex;
		align-items: center;
	}
	small {
		font-size: 12px;
		color: var(--text-secondary);
		line-height: 17px;
		margin-top: 3px;
	}

	.selection {
		border: 1px solid var(--border-color);
		border-radius: 9px;
		background: color-mix(in srgb, var(--text-primary) 4%, var(--bg-secondary));
		padding: 8px;
		margin-bottom: 16px;
		gap: 4px;
	}
	.picture {
		position: relative;
		display: grid;
		place-items: center;
		width: clamp(42px, 18cqw, 72px);
		aspect-ratio: 5/3;
		overflow: hidden;
		border-radius: 5px;
		margin-inline-end: 6px;
		background: var(--bg-primary);
	}
	.picture img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.picture .strip {
		height: auto;
		transform: translateY(-35%);
	}
	strong {
		font-size: 14px;
		line-height: 19px;
	}
	.selection small {
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
		font-size: 11.5px;
	}
	.selection small::before {
		content: '';
		border-radius: 50%;
		width: 6px;
		height: 6px;
		background: #72d9c7;
	}
	.muted small::before {
		background: var(--text-secondary);
	}
	.muted .picture {
		opacity: 0.6;
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	.selection button {
		width: 30px;
		min-height: 30px;
		flex: none;
		color: var(--text-secondary);
	}
	@media (width < 64rem), (any-pointer: coarse) {
		.selection {
			margin-bottom: 10px;
			padding: 6px;
		}
		.selection button {
			min-height: 38px;
			min-width: 34px;
		}
	}
	@container (width<330px) {
		.selection {
			gap: 1px;
			padding: 4px;
		}
		.picture {
			margin-inline-end: 3px;
		}
		.selection:has([data-next]) .picture {
			display: none;
		}
		strong {
			font-size: 13px;
		}
	}
</style>
