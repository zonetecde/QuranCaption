<script lang="ts">
	import { clearSelection } from '$lib/editor/selection/selection';
	import { tick } from 'svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		detachableFootnotes,
		unbindTimelineFootnotes,
		canBindTimelineSubtitles,
		canUnbindTimelineSubtitles,
		bindTimelineSubtitles,
		unbindTimelineSubtitles
	} from '$lib/editor/timeline/timelineEdits';
	import {
		inspector,
		selectTimelineClip,
		selectedClipIds,
		linkAction,
		toggleMediaLink,
		pasteTimelineAsset,
		editTimelineAsset,
		splitSelection
	} from './timelineAssetClipboard.svelte';
	import { ProjectEditorTabs, TrackType } from '$lib/classes/enums';
	import { type Track } from '$lib/classes/timeline/tracks';

	let { track, id, edition }: { track: Track; id: number; edition?: string } = $props();
	const project = $derived(globalState.currentProject!);
	const videoEditor = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.VideoEditor
	);
	const action = $derived(linkAction());
	const bound = $derived(canUnbindTimelineSubtitles(project, id));
	const canBind = $derived(canBindTimelineSubtitles(project, selectedClipIds()));
	const montage = $derived(globalState.settings?.shortcuts.MONTAGE);
</script>

{#if track.type === TrackType.Video || track.type === TrackType.Audio}
	<Item
		onclick={async () => {
			const owner = project;
			if (!videoEditor) {
				clearSelection(owner);
				owner.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
				await tick();
				if (
					globalState.currentProject !== owner ||
					owner.projectEditorState.currentTab !== ProjectEditorTabs.VideoEditor
				)
					return;
			}
			selectTimelineClip(track, id);
			inspector.open = true;
		}}
	>
		<div class="btn-icon">
			<span class="material-icons-outlined">tune</span>{$labels.inspector()}
		</div>
	</Item>
{/if}
{#if action}<Item shortcut={videoEditor ? montage?.LINK.keys : undefined} onclick={toggleMediaLink}
		><div class="btn-icon">
			<span class="material-icons-outlined">{action === 'link' ? 'link' : 'link_off'}</span
			>{$labels[action]()}
		</div></Item
	>{/if}
{#if detachableFootnotes(project, id, edition).length}
	<Item onclick={() => unbindTimelineFootnotes(project, id, edition)}>
		<div class="btn-icon">
			<span class="material-icons-outlined">link_off</span>{$labels.unbindFootnotes()}
		</div>
	</Item>
{/if}
{#if canBind}<Item onclick={() => bindTimelineSubtitles(project, selectedClipIds())}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">link</span>{$labels.bindSubtitles()}
		</div></Item
	>
{:else if bound}<Item onclick={() => unbindTimelineSubtitles(project, id)}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">link_off</span
			>{$labels.unbindSubtitles()}
		</div></Item
	>{/if}
<Item
	shortcut={videoEditor ? montage?.DUPLICATE.keys : undefined}
	onclick={() => pasteTimelineAsset(undefined, undefined, true)}
	><div class="btn-icon">
		<span class="material-icons-outlined" aria-hidden="true">library_add</span>{$labels.duplicate()}
	</div></Item
>
{#if track.type === TrackType.Subtitle}
	<Item
		shortcut={videoEditor ? montage?.COPY.keys : undefined}
		onclick={() => editTimelineAsset('copy')}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">content_copy</span
			>{$LL.common.copy()}
		</div></Item
	>
	<Item
		shortcut={videoEditor ? montage?.CUT.keys : undefined}
		onclick={() => editTimelineAsset('cut')}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">content_cut</span>{$LL.common.cut()}
		</div></Item
	>
{/if}
{#if track.type === TrackType.CustomClip || selectedClipIds().length > 1}
	<Item
		shortcut={videoEditor ? montage?.SPLIT_SELECTION.keys : undefined}
		onclick={() => void splitSelection()}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">call_split</span
			>{$LL.editor.splitAtCursor()}
		</div></Item
	>
	<Item
		shortcut={videoEditor || track.type !== TrackType.Subtitle
			? montage?.DELETE_SELECTION.keys
			: undefined}
		onclick={() => editTimelineAsset('delete')}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">delete_outline</span
			>{$LL.common.delete()}
		</div></Item
	>
{/if}
