<script lang="ts">
	import Item from '$lib/components/MenuItem.svelte';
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
	import { ProjectEditorTabs, TrackType, type Track } from '$lib/classes';

	let { track, id }: { track: Track; id: number } = $props();
	const project = $derived(globalState.currentProject!);
	const videoEditor = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.VideoEditor
	);
	const action = $derived(linkAction());
	const bound = $derived(canUnbindTimelineSubtitles(project, id));
	const canBind = $derived(canBindTimelineSubtitles(project, selectedClipIds()));
</script>

{#if track.type === TrackType.Video}
	<Item
		onclick={() => {
			document.getElementById('foreground-settings')?.showPopover();
		}}
		><div class="btn-icon">
			<span class="material-icons-outlined">layers</span>{$labels.composition()}
		</div></Item
	>
{/if}
{#if action}<Item shortcut={videoEditor ? 'U' : undefined} onclick={toggleMediaLink}
		><div class="btn-icon">
			<span class="material-icons-outlined">{action === 'link' ? 'link' : 'link_off'}</span
			>{$labels[action]()}
		</div></Item
	>{/if}
{#if canBind}<Item onclick={() => bindTimelineSubtitles(project, selectedClipIds())}
		><div class="btn-icon">{$labels.bindSubtitles()}</div></Item
	>
{:else if bound}<Item onclick={() => unbindTimelineSubtitles(project, id)}
		><div class="btn-icon">{$labels.unbindSubtitles()}</div></Item
	>{/if}
<Item
	shortcut={videoEditor ? 'Ctrl+D' : undefined}
	onclick={() => pasteTimelineAsset(undefined, undefined, true)}
	><div class="btn-icon">{$labels.duplicate()}</div></Item
>
{#if track.type === TrackType.Subtitle}
	<Item shortcut={videoEditor ? 'Ctrl+C' : undefined} onclick={() => editTimelineAsset('copy')}
		><div class="btn-icon">{$LL.common.copy()}</div></Item
	>
	<Item shortcut={videoEditor ? 'Ctrl+X' : undefined} onclick={() => editTimelineAsset('cut')}
		><div class="btn-icon">{$LL.common.cut()}</div></Item
	>
{/if}
{#if track.freeSubtitle || selectedClipIds().length > 1}
	<Item shortcut={videoEditor ? 'Ctrl+K' : undefined} onclick={() => void splitSelection()}
		><div class="btn-icon">{$LL.editor.splitAtCursor()}</div></Item
	>
	<Item
		shortcut={videoEditor || track.type !== TrackType.Subtitle
			? ['delete', 'backspace']
			: undefined}
		onclick={() => editTimelineAsset('delete')}
		><div class="btn-icon">{$LL.common.delete()}</div></Item
	>
{/if}
