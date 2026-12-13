<script lang="ts">
	import { Item } from 'svelte-contextmenu';
	import { currentMenu } from 'svelte-contextmenu/stores';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/main.svelte';
	import {
		canBindTimelineSubtitles,
		canUnbindTimelineSubtitles,
		bindTimelineSubtitles,
		unbindTimelineSubtitles
	} from '$lib/editor/timelineEdits';
	import {
		selectedClipIds,
		linkAction,
		toggleMediaLink,
		pasteTimelineAsset,
		editTimelineAsset,
		splitSelection
	} from './timelineAssetClipboard.svelte';
	import { TrackType, type Track } from '$lib/classes';

	let { track, id }: { track: Track; id: number } = $props();
	const project = $derived(globalState.currentProject!);
	const action = $derived(linkAction());
	const bound = $derived(canUnbindTimelineSubtitles(project, id));
	const canBind = $derived(canBindTimelineSubtitles(project, selectedClipIds()));
</script>

{#if track.type === TrackType.Video}
	<Item
		on:click={() => {
			currentMenu.set(null);
			document.getElementById('foreground-settings')?.showPopover();
		}}
		><div class="btn-icon">
			<span class="material-icons-outlined">layers</span>{$labels.composition()}
		</div></Item
	>
{/if}
{#if action}<Item on:click={toggleMediaLink}
		><div class="btn-icon">
			<span class="material-icons-outlined">{action === 'link' ? 'link' : 'link_off'}</span
			>{$labels[action]()} · U
		</div></Item
	>{/if}
{#if canBind}<Item on:click={() => bindTimelineSubtitles(project, selectedClipIds())}
		><div class="btn-icon">{$labels.bindSubtitles()}</div></Item
	>
{:else if bound}<Item on:click={() => unbindTimelineSubtitles(project, id)}
		><div class="btn-icon">{$labels.unbindSubtitles()}</div></Item
	>{/if}
<Item on:click={() => pasteTimelineAsset(undefined, undefined, true)}
	><div class="btn-icon">{$labels.duplicate()} · Ctrl+D</div></Item
>
{#if track.type === TrackType.Subtitle}
	<Item on:click={() => editTimelineAsset('copy')}
		><div class="btn-icon">{$LL.common.copy()}</div></Item
	>
	<Item on:click={() => editTimelineAsset('cut')}
		><div class="btn-icon">{$LL.common.cut()}</div></Item
	>
{/if}
{#if track.freeSubtitle || selectedClipIds().length > 1}
	<Item on:click={() => void splitSelection()}
		><div class="btn-icon">{$LL.editor.splitAtCursor()} · Ctrl+K</div></Item
	>
	<Item on:click={() => editTimelineAsset('delete')}
		><div class="btn-icon">{$LL.common.delete()}</div></Item
	>
{/if}
