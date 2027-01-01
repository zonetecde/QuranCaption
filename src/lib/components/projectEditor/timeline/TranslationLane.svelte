<script lang="ts">
	import { isAndroid } from '$lib/platform/capabilities';
	import { getContext as readContext } from 'svelte';
	const view = readContext<() => number>('timeline-zoom');
	const timelineZoom = $derived(view?.() ?? globalState.getTimelineState.zoom);
	import {
		selectedTextClipIds,
		usesTimelineSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { timelineTools } from './timelineDrag';
	import { isStyleWorkspace } from '$lib/classes/enums';
	const tools = timelineTools();
	import TrackView from './track/Track.svelte';
	import SubtitleClipView from './track/SubtitleClip.svelte';
	import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { isTimelineClipSelected, selectTimelineClip } from './timelineAssetClipboard.svelte';
	import type { TimelinePlacement } from '$lib/editor/timeline/timelineEdits';
	import { translationTracks, type TranslationSource } from '$lib/core/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SpeechTranslation, Translation } from '$lib/classes/translations/Translation.svelte';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { type SubtitleTrack, type Track } from '$lib/classes/timeline/tracks';
	import type { Edition } from '$lib/classes/translations/Edition';
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';

	let {
		track,
		edition,
		previousEdition,
		nextEdition,
		joinedNotes,
		visible,
		replaced,
		projected,
		selected,
		open
	}: {
		track: Track;
		edition: Edition;
		previousEdition?: string;
		nextEdition?: string;
		joinedNotes: ReadonlySet<number>;
		visible: ReturnType<SubtitleTrack['getClipsInRange']>;
		replaced?: ReadonlySet<number>;
		projected?: readonly TimelinePlacement[];
		selected: boolean;
		open: (id: number) => void;
	} = $props();
	const zoom = $derived(timelineZoom);
	const catalog = $derived(globalState.currentProject!.content.projectTranslation);
	type Source = TranslationSource<SpeechTranslation | Translation>;
	const indices = $derived(new Map(visible.map(({ clip, clipIndex }) => [clip.id, clipIndex])));
	const clips = $derived(
		translationTracks(
			visible.filter(({ clip }) => !replaced?.has(clip.id)).map(({ clip }) => clip) as Source[],
			[edition.name]
		)[0].clips
	);
	let active = $state<number>();
	const project = $derived(globalState.currentProject!);
	const video = $derived(
		usesTimelineSelection(project) || isStyleWorkspace(project.projectEditorState.currentTab)
	);
	const highlighted = $derived(new Set(video ? selectedTextClipIds(project, edition.name) : []));
	/** @param {Source} source Segment source. @param {SpeechTranslation|Translation} translation Texte ou portions.
	 * @returns {string} Contenu résolu dans cette édition. */
	function caption(source: Source, translation: SpeechTranslation | Translation): string {
		if (source instanceof SpeechClip && translation instanceof SpeechTranslation)
			return catalog.resolveStructuredTranslationText(edition, source, translation);
		return translation instanceof Translation
			? translation.getText(edition.name, source instanceof SubtitleClip ? source : undefined)
			: '';
	}
</script>

<TrackView {track} edition={edition.name}>
	{#each clips as { source, translation } (source.id)}
		{@const clip = source as SubtitleClip | SpeechClip | PredefinedSubtitleClip}
		{@const text = caption(source, translation)}
		<SubtitleClipView
			{track}
			{clip}
			clipIndex={indices.get(source.id)}
			edition={edition.name}
			openTranslation={open}
		>
			{#snippet translation(grips, context, joinedLeft, joinedRight)}
				<button
					dir="auto"
					data-timeline-menu
					oncontextmenu={context}
					class="caption"
					class:joined-top={previousEdition
						? !!source.translations?.[previousEdition]
						: !(
								globalState.shared.wbwEdit.active && globalState.shared.wbwEdit.clipId === source.id
							)}
					class:joined-bottom={nextEdition
						? !!source.translations?.[nextEdition]
						: joinedNotes.has(source.id)}
					class:joined-left={joinedLeft}
					class:joined-right={joinedRight}
					class:active={(clip.audioClipId != null &&
						isTimelineClipSelected(track, clip.audioClipId)) ||
						(video
							? highlighted.has(source.id)
							: tools?.multiple
								? isTimelineClipSelected(track, source.id)
								: selected && source.id === active)}
					title={text + ' · ' + $labels.timingSource()}
					data-timeline-selectable-clip
					data-edit-clip={source.id}
					data-edition={edition.name}
					style:left={timeToPixels(source.startTime, zoom) + 'px'}
					style:width={timeToPixels(source.endTime - source.startTime, zoom) + 'px'}
					ondblclick={(event) => {
						if (event.target instanceof Element && event.target.closest('.timeline-grip')) return;
						if (video && source instanceof PredefinedSubtitleClip) open(source.id);
					}}
					onclick={(event) => {
						if (event.target instanceof Element && event.target.closest('.timeline-grip')) return;
						if (
							(event instanceof PointerEvent && event.pointerType === 'touch' && tools?.multiple) ||
							(video &&
								(isAndroid ||
									isStyleWorkspace(project.projectEditorState.currentTab) ||
									!(source instanceof PredefinedSubtitleClip) ||
									!(event instanceof PointerEvent && event.pointerType === 'touch')))
						) {
							selectTimelineClip(
								track,
								source.id,
								event.ctrlKey ||
									event.metaKey ||
									(event instanceof PointerEvent &&
										event.pointerType === 'touch' &&
										!!tools?.multiple),
								false,
								edition.name
							);
							return;
						}
						active = source.id;
						open(source.id);
					}}>{text || '…'}{@render grips()}</button
				>
			{/snippet}
		</SubtitleClipView>
	{/each}
	{#each projected ?? [] as placement (placement.id)}
		{@const source = placement.clip as Source}
		{@const translation = source.translations?.[edition.name]}
		{#if translation}
			<div
				class="caption projected-translation"
				class:joined-top={!previousEdition || !!source.translations?.[previousEdition]}
				class:joined-bottom={nextEdition
					? !!source.translations?.[nextEdition]
					: joinedNotes.has(source.id)}
				inert
				dir="auto"
				style:left={timeToPixels(placement.startTime, zoom) + 'px'}
				style:width={timeToPixels(placement.endTime - placement.startTime, zoom) + 'px'}
			>
				{caption(source, translation) || '…'}
			</div>
		{/if}
	{/each}
</TrackView>

<style>
	.projected-translation {
		align-content: center;
		pointer-events: none;
		z-index: 11;
	}
	.caption {
		position: absolute;
		inset-block: 2px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
		padding-inline: 5px;
		text-align: start;
		font-size: 12px;
	}
</style>
