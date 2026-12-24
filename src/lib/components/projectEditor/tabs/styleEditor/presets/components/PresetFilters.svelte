<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { studioPresets as copy } from '$lib/i18n/studioPresets';
	import { globalState } from '$lib/runes/globalState.svelte';
	let { showHint }: { showHint: boolean } = $props();
	const ui = globalState.presetLibrary;
	let expanded = $state(false);
	const filters = ['all', 'landscape', 'portrait', 'square'] as const;
</script>

<div class="filters">
	<div class="search">
		<span class="material-icons-outlined">search</span>
		{#if ui.mine}<input
				type="search"
				bind:value={ui.localSearchQuery}
				placeholder={$LL.style.searchSavedPresets()}
			/>
		{:else}<input
				type="search"
				bind:value={ui.communitySearchQuery}
				placeholder={$LL.style.searchCommunityPresets()}
			/>{/if}
		{#if !ui.mine}<button
				aria-label={$LL.style.allTags()}
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
				><span class="material-icons-outlined">sort</span></button
			>{/if}
	</div>
	{#if expanded && !ui.mine}
		<div class="row">
			<select aria-label={$LL.style.sortNewest()} bind:value={ui.selectedSort}
				><option value="newest">{$LL.style.sortNewest()}</option><option value="most_liked"
					>{$LL.style.sortMostLiked()}</option
				><option value="most_downloaded">{$LL.style.sortMostDownloaded()}</option></select
			>
			{#if !ui.mine}<select aria-label={$LL.style.allTags()} bind:value={ui.selectedTag}
					><option value="">{$LL.style.allTags()}</option>{#each ui.popularTags as tag}<option
							value={tag.name}>{tag.name} ({tag.count})</option
						>{/each}</select
				>{/if}
		</div>
	{/if}
	<div class="row">
		{#each filters as key, i}
			<button
				class:active={key === ui.selectedOrientation}
				onclick={() => (ui.selectedOrientation = key)}
				title={[
					$LL.style.allOrientations(),
					$LL.style.orientationLandscape(),
					$LL.style.orientationPortrait(),
					$LL.style.orientationSquare()
				][i]}
			>
				{#if i}<span class="material-icons-outlined"
						>{['', 'crop_landscape', 'crop_portrait', 'crop_square'][i]}</span
					>{/if}
				{[$copy.all(), '16:9', '9:16', '1:1'][i]}</button
			>
		{/each}
		{#if showHint}<small>{$copy.holdPreset()}</small>{/if}
	</div>
</div>

<style>
	.filters {
		padding: 14px 14px 0;
	}
	.search,
	.row,
	button {
		display: flex;
		align-items: center;
		gap: 5px;
	}
	.search {
		position: relative;
	}
	.search > span {
		position: absolute;
		inset-inline-start: 10px;
		opacity: 0.7;
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	input,
	select {
		min-width: 0;
		width: 100%;
		font-size: 12px;
		background: var(--background-primary, #0f151e);
		color: inherit;
		border: 1px solid #879cc333;
		border-radius: 7px;
		padding: 8px;
	}
	input {
		padding-inline-start: 32px;
	}
	.row {
		margin-top: 11px;
		flex-wrap: wrap;
	}
	small {
		flex: 1 1 100px;
		text-align: end;
		color: var(--text-secondary);
		font-size: 11px;
		line-height: 1.3;
	}
	select {
		flex: 1;
	}
	button {
		font-size: 11px;
		padding: 6px;
		border-radius: 6px;
	}
	.active,
	button:hover {
		background: #569ffb30;
		color: var(--accent-primary, #60aaff);
	}
</style>
