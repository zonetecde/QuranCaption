<script lang="ts">
	import { panelContext } from '../../../../panelContext.svelte';
	import { cardPreview } from '../../../cardPreview';

	import { convertFileSrc } from '@tauri-apps/api/core';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { studioPresets as copy } from '$lib/i18n/studioPresets';
	import LL from '$lib/i18n/i18n-svelte';
	import { likePreset, bookmark } from '../actions/communityActions';
	import type { Card } from '../types';
	let {
		item,
		choose,
		leave,
		manage
	}: {
		item: Card;
		choose: (item: Card, hold: boolean) => void;
		leave: (item: Card) => void;
		manage: (item: Card, event: MouseEvent) => void;
	} = $props();
	const ui = globalState.presetLibrary;
	const preview = panelContext(globalState.currentProject!, 'library-preview');

	let holding = $state(false);

	const image = $derived(
		'data' in item ? item.thumbnail && convertFileSrc(item.thumbnail) : item.previewUrl
	);
	const saved = $derived(
		globalState.settings?.savedVideoStylePresets.some(
			(s) => 'product' in item && s.communityPresetId === item.id && s.data.product === item.product
		)
	);
	const ratio = $derived.by(() => {
		let { width: w, height: h } = item.resolution;
		while (h) [w, h] = [h, w % h];
		return item.resolution.width / w + ':' + item.resolution.height / w;
	});
	/** @returns {void} Arrête la projection temporaire. */
	function stop(): void {
		if (holding) {
			holding = false;
			leave(item);
		}
	}
</script>

<article
	oncontextmenu={(event) => {
		event.preventDefault();
		if ('data' in item || saved) {
			stop();
			manage(item, event);
		}
	}}
>
	<button
		class="cover"
		class:compact={display.compact}
		class:holding
		aria-label={item.name}
		use:cardPreview={{
			hover: preview.hover,
			disabled: !preview.hover || ui.publishMode,
			show: () => {
				holding = true;
				choose(item, true);
			},
			clear: stop
		}}
		onclick={() => choose(item, false)}
	>
		{#if image}<img src={image} alt="" draggable="false" loading="lazy" />{:else}<span
				class="material-icons-outlined">palette</span
			>{/if}
		<small dir="ltr">{ratio}</small>
	</button>
	<div class="info">
		<button
			class="title"
			onpointerenter={({ currentTarget }) => {
				currentTarget.title =
					currentTarget.scrollWidth > currentTarget.clientWidth ? item.name : '';
			}}
			onpointerleave={({ currentTarget }) => currentTarget.removeAttribute('title')}
			onclick={() => choose(item, false)}>{item.name}</button
		>
		{#if 'data' in item}
			{#if !item.communityPresetId}<span
					class="material-icons-outlined"
					role="img"
					aria-label={$copy.private()}
					title={$copy.private()}>lock</span
				>{/if}
			<button onclick={(event) => manage(item, event)} aria-label={$LL.common.edit()}
				><span class="material-icons-outlined">more_horiz</span></button
			>
		{:else}
			<button
				aria-label={$LL.common.save()}
				title={$LL.common.save()}
				class:marked={saved}
				disabled={ui.downloadingPresetId === item.id}
				onclick={(event) => (saved ? manage(item, event) : bookmark(item))}
				><span class="material-icons-outlined">{saved ? 'bookmark' : 'bookmark_border'}</span
				></button
			>
		{/if}
	</div>
	<div class="info">
		<span class="by text-secondary">{item.authorName || $copy.private()}</span>
		{#if 'product' in item}
			<button
				class:marked={ui.likedPresetIds.has(item.id)}
				aria-label={$copy.like()}
				onclick={() => likePreset(item)}
				><span class="material-icons-outlined"
					>{ui.likedPresetIds.has(item.id) ? 'favorite' : 'favorite_border'}</span
				>
				{item.likeCount}</button
			>
		{/if}
	</div>
</article>

<style>
	article {
		min-width: 0;
		font-size: 12px;
	}
	.cover {
		position: relative;
		display: grid;
		place-items: center;
		overflow: hidden;
		border-radius: 8px;
		aspect-ratio: 1.55;
		width: 100%;
		background: #0b111a;
		touch-action: pan-y;
		user-select: none;
		-webkit-touch-callout: none;
	}
	.cover.compact {
		aspect-ratio: 1.82;
	}
	.cover:hover,
	.cover:focus-visible {
		outline: 2px solid var(--accent-primary, #58aaff);
		outline-offset: -1px;
	}
	img {
		width: 100%;
		height: 100%;
		position: absolute;
		object-fit: contain;
		pointer-events: none;
	}
	small {
		position: absolute;
		bottom: 5px;
		inset-inline-end: 5px;
		padding: 1px 5px;
		background: #060c17ca;
		color: white;
		border-radius: 4px;
		font-size: 10px;
		font-weight: 600;
	}
	.holding:after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		height: 3px;
		transform-origin: left;
		background: var(--accent-primary, #58aaff);
		animation: progress 0.35s linear;
	}
	@keyframes progress {
		from {
			transform: scaleX(0);
		}
	}
	.info {
		display: flex;
		align-items: center;
		gap: 4px;
		line-height: 1.25;
		margin-top: 3px;
	}
	.title,
	.by {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		text-align: start;
	}
	.title {
		font-weight: 600;
		font-size: 13px;
	}
	.info button:not(.title) {
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 20px;
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	.marked,
	button:hover {
		color: var(--accent-primary, #58aaff);
	}
	@media (pointer: coarse) {
		.info button:not(.title) {
			min-height: 26px;
			min-width: 28px;
			justify-content: center;
		}
	}
</style>
