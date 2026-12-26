<script lang="ts">
	import type { Snippet } from 'svelte';
	import { closeTimelineGap } from '$lib/editor/timeline/timelineEdits';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import { addFreeText } from '../timelineLanes';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';

	import { pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import { TrackType } from '$lib/classes/enums';
	import { type Track } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ClipComponent from './Clip.svelte';
	import SubtitleClipComponent from './SubtitleClip.svelte';
	import WbwSubtitleClipEditor from './WbwSubtitleClipEditor.svelte';
	import CustomClipComponent from './CustomClip.svelte';
	import {
		type TimelineCustomClipLayout,
		getTimelineCustomClipLayout,
		getTimelineCustomClips,
		GlobalTimedOverlayTimelineClip
	} from './timelineCustomClip';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { getTimelineClipLayout } from '../../../../core/timelineClipLayout';
	import { canPasteTimelineAsset, pasteTimelineAsset } from '../timelineAssetClipboard.svelte';

	let {
		track = $bindable(),
		animations,
		edition,
		nextEdition,
		noteJoins,
		children,
		showWords = true,
		visibleSubtitles,
		replacedClipIds,
		visibleRangeStartMs = 0,
		visibleRangeEndMs = Number.POSITIVE_INFINITY,
		thumbnailRangeStartMs = 0,
		thumbnailRangeEndMs = Number.POSITIVE_INFINITY
	}: {
		track: Track;
		animations?: TimelineCustomClipLayout;
		edition?: string;
		nextEdition?: string;
		noteJoins?: { top: Set<number>; bottom: Set<number> };
		children?: Snippet;
		showWords?: boolean;
		visibleSubtitles?: ReturnType<Track['getClipsInRange']>;
		replacedClipIds?: ReadonlySet<number>;
		visibleRangeStartMs?: number;
		visibleRangeEndMs?: number;
		thumbnailRangeStartMs?: number;
		thumbnailRangeEndMs?: number;
	} = $props();

	const visibleClips = $derived(
		(track.type === TrackType.Subtitle && visibleSubtitles
			? visibleSubtitles
			: track.getClipsInRange(visibleRangeStartMs, visibleRangeEndMs)
		).filter(({ clip }) => !replacedClipIds?.has(clip.id))
	);
	// Les sous-pistes ne dépendent pas du défilement. Indexer une fois par changement de clips.
	const audioClipLayout = $derived.by(() => {
		const clips = track.type === TrackType.Audio ? track.clips : [];
		const indices = new Map(clips.map((clip, index) => [clip, index]));
		const layout = getTimelineClipLayout(
			clips,
			(clip) => clip.startTime,
			(clip) => clip.endTime
		);
		return {
			laneCount: layout.laneCount,
			clips: layout.clips.map(({ clip, laneIndex }) => ({
				clip,
				laneIndex,
				clipIndex: indices.get(clip)!
			}))
		};
	});
	const visibleAudioClips = $derived(
		audioClipLayout.clips.filter(
			({ clip }) =>
				!replacedClipIds?.has(clip.id) &&
				clip.endTime >= visibleRangeStartMs &&
				clip.startTime <= visibleRangeEndMs
		)
	);
	const customClipLayout = $derived(
		animations ??
			getTimelineCustomClipLayout(
				track.type === TrackType.CustomClip ? getTimelineCustomClips(track) : []
			)
	);
	const visibleCustomClips = $derived(
		customClipLayout.clips.filter(({ clip }) => {
			const id = clip instanceof GlobalTimedOverlayTimelineClip ? null : clip.id;
			return (
				(id == null || !replacedClipIds?.has(id)) &&
				((clip instanceof GlobalTimedOverlayTimelineClip && clip.getAlwaysShow()) ||
					(clip.endTime >= visibleRangeStartMs && clip.startTime <= visibleRangeEndMs))
			);
		})
	);

	let pasteMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let pasteTime = 0;
</script>

<div class="absolute inset-0">
	<div
		data-timeline-menu
		class="absolute left-[var(--timeline-header)] top-0 bottom-0 right-0 z-[5]"
		oncontextmenu={(event) => {
			if (
				animations ||
				event.defaultPrevented ||
				track.locked ||
				(edition && globalState.currentProject!.content.timeline.translations[edition]?.locked)
			)
				return;
			event.preventDefault();
			pasteTime = pixelsToTime(
				event.clientX - event.currentTarget.getBoundingClientRect().left,
				globalState.getTimelineState.zoom
			);
			pasteMenu?.show(event);
		}}
	>
		{#if children}
			{@render children()}
		{:else if animations || track.type === TrackType.CustomClip}
			{@const total = Math.max(customClipLayout.laneCount, 1)}
			<!-- Container relatif pour positionner chaque lane -->
			<div class="absolute inset-0">
				{#each visibleCustomClips as { clip, laneIndex } (clip.id)}
					<div
						class="absolute left-0 right-0"
						style="top: {((total - 1 - laneIndex) * 100) / total}%; height: {100 / total}%;"
					>
						<div class="relative h-full">
							<CustomClipComponent {clip} {track} {noteJoins} />
						</div>
					</div>
				{/each}
			</div>
		{:else if track.type === TrackType.Audio}
			{@const total = Math.max(audioClipLayout.laneCount, 1)}
			<div class="absolute inset-0">
				{#each visibleAudioClips as { clip, laneIndex, clipIndex } (clip.id)}
					<div
						class="absolute left-0 right-0"
						style="top: {(laneIndex * 100) / total}%; height: {100 / total}%;"
					>
						<div class="relative h-full">
							<ClipComponent
								{clip}
								{track}
								{clipIndex}
								{thumbnailRangeStartMs}
								{thumbnailRangeEndMs}
							/>
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<div class="flex items-center h-full px-3 gap-2">
				{#each visibleClips as { clip, clipIndex } (clip.id)}
					{#if track.type === TrackType.Subtitle}
						{@const isManualWbwClip =
							globalState.shared.wbwEdit.active &&
							isTimedSubtitle(clip) &&
							globalState.shared.wbwEdit.clipId === clip.id}

						{#if isManualWbwClip}
							<WbwSubtitleClipEditor clip={track.clips[clipIndex] as TimedSubtitle} {track} />
						{:else}
							<SubtitleClipComponent
								bind:clip={track.clips[clipIndex] as TimedSubtitle}
								{track}
								{showWords}
								{nextEdition}
								{clipIndex}
							/>
						{/if}
					{:else}
						<ClipComponent
							{clip}
							{track}
							{clipIndex}
							{thumbnailRangeStartMs}
							{thumbnailRangeEndMs}
						/>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>

<ContextMenu bind:this={pasteMenu}>
	{#if track.freeSubtitle}<Item
			onclick={() => void addFreeText(globalState.currentProject!, track, pasteTime)}
			><div class="btn-icon">{$LL.editor.customText()}</div></Item
		>{/if}
	<Item onclick={() => void closeTimelineGap(globalState.currentProject!, track, pasteTime)}
		><div class="btn-icon">{$labels.closeGap()}</div></Item
	>
	{#if canPasteTimelineAsset(track.type)}<Item
			shortcut={globalState.settings?.shortcuts.MONTAGE.PASTE.keys}
			onclick={() => pasteTimelineAsset(pasteTime, track, false, edition)}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_paste</span>{$LL.common.paste()}
			</div>
		</Item>{/if}
</ContextMenu>
