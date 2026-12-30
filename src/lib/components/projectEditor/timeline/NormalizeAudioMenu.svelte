<script lang="ts">
	import type { Snippet } from 'svelte';
	import { TrackType } from '$lib/classes/enums';
	import type { Track } from '$lib/classes/timeline/tracks';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { handleNormalizeAudio } from './timelineActions';

	let {
		track,
		trigger,
		onselect
	}: {
		track?: Track;
		trigger?: Snippet<[(event: MouseEvent) => void]>;
		onselect?: () => void;
	} = $props();
	let menu = $state<ReturnType<typeof ContextMenu>>();
	const tracks = $derived(
		globalState.currentProject?.content.timeline.tracks.filter((t) => t.type === TrackType.Audio) ??
			[]
	);

	/** @param {number} [id] Piste à normaliser, ou toutes les pistes audibles. @returns {void} */
	function normalize(id?: number): void {
		onselect?.();
		void handleNormalizeAudio(id);
	}
</script>

{#snippet choices()}
	{#if track}
		<Item disabled={track.locked || !track.clips.length} onclick={() => normalize(track.id)}>
			{Reflect.get($LL.tools, 'normalizeThisTrack')()}
		</Item>
	{:else}
		{#each tracks as audio, i (audio.id)}
			<Item disabled={audio.locked || !audio.clips.length} onclick={() => normalize(audio.id)}>
				{audio.name || 'A' + (i + 1)}
			</Item>
		{/each}
	{/if}
	<Item onclick={() => normalize()}>
		{Reflect.get($LL.tools, 'normalizeAllTracks')()}
	</Item>
{/snippet}

{#if trigger}
	{@render trigger((event) => menu?.show(event))}
	<ContextMenu bind:this={menu}>{@render choices()}</ContextMenu>
{:else}
	<Item submenuLabel={$LL.tools.normalizeAudio()} submenu={choices}>
		<div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">equalizer</span>
			{$LL.tools.normalizeAudio()}
		</div>
	</Item>
{/if}
