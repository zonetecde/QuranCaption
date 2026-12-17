<script lang="ts">
	import {
		textSelection,
		selectedTextClipIds,
		usesTimelineSelection,
		timelineAssetSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { selectTimelineClip } from './timelineAssetClipboard.svelte';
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
		visible,
		selected,
		open
	}: {
		track: Track;
		edition: Edition;
		visible: ReturnType<SubtitleTrack['getClipsInRange']>;
		selected: boolean;
		open: (id: number) => void;
	} = $props();
	const zoom = $derived(globalState.getTimelineState.zoom);
	const catalog = $derived(globalState.currentProject!.content.projectTranslation);
	type Source = TranslationSource<SpeechTranslation | Translation>;
	const indices = $derived(new Map(visible.map(({ clip, clipIndex }) => [clip.id, clipIndex])));
	const clips = $derived(
		translationTracks(visible.map(({ clip }) => clip) as Source[], [edition.name])[0].clips
	);
	let active = $state<number>();
	const project = $derived(globalState.currentProject!);
	const video = $derived(usesTimelineSelection(project));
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

<div class="absolute inset-y-0 left-[var(--timeline-header)] right-0">
	{#each clips as { source, translation } (source.id)}
		{@const text = caption(source, translation)}
		<button
			dir="auto"
			class="caption"
			class:joined-left={(track as SubtitleTrack).linked(indices.get(source.id)! - 1, edition.name)}
			class:joined-right={(track as SubtitleTrack).linked(indices.get(source.id)!, edition.name)}
			class:active={video ? highlighted.has(source.id) : selected && source.id === active}
			title={text + ' · ' + $labels.timingSource()}
			data-timeline-selectable-clip
			style:left={timeToPixels(source.startTime, zoom) + 'px'}
			style:width={timeToPixels(source.endTime - source.startTime, zoom) + 'px'}
			ondblclick={() => {
				if (video) open(source.id);
			}}
			onclick={(event) => {
				if (video && !(event instanceof PointerEvent && event.pointerType === 'touch')) {
					selectTimelineClip(track, source.id, event.ctrlKey || event.metaKey);
					if (timelineAssetSelection.current?.trackType === track.type)
						textSelection(project).layer = edition.name;
					return;
				}
				active = source.id;
				open(source.id);
			}}>{text || '…'}</button
		>
	{/each}
</div>

<style>
	button {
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
