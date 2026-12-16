<script lang="ts">
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { closeTimelineGap } from '$lib/editor/timeline/timelineEdits';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import { addFreeText } from '../timelineLanes';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
	import type { SubtitleVisualMergeTrack } from '$lib/classes/timeline/tracks/SubtitleVisualMergeTrack.svelte';

	import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import { TrackType } from '$lib/classes/enums';
	import {
		SubtitleClip as SubtitleClipModel,
		type VisualMergeMode
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { type Track } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ClipComponent from './Clip.svelte';
	import SubtitleClipComponent from './SubtitleClip.svelte';
	import WbwSubtitleClipEditor from './WbwSubtitleClipEditor.svelte';
	import CustomClipComponent from './CustomClip.svelte';
	import {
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
		compact = false,
		replacedClipIds,
		visibleRangeStartMs = 0,
		visibleRangeEndMs = Number.POSITIVE_INFINITY,
		thumbnailRangeStartMs = 0,
		thumbnailRangeEndMs = Number.POSITIVE_INFINITY
	}: {
		track: Track;
		compact?: boolean;
		replacedClipIds?: ReadonlySet<number>;
		visibleRangeStartMs: number;
		visibleRangeEndMs: number;
		thumbnailRangeStartMs: number;
		thumbnailRangeEndMs: number;
	} = $props();

	const visibleClips = $derived(
		track
			.getClipsInRange(visibleRangeStartMs, visibleRangeEndMs)
			.filter(({ clip }) => !replacedClipIds?.has(clip.id))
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

	type QuickMergeButtonCandidate = {
		key: string;
		leftPx: number;
		action: 'merge' | 'split';
		leftClip: TimedSubtitle;
		rightClip: TimedSubtitle;
		subtitlesToMerge: TimedSubtitle[];
	};

	let quickMergeContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let pasteMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let pasteTime = 0;
	let quickMergeContextTarget: QuickMergeButtonCandidate | null = $state(null);

	/**
	 * Liste des boutons de fusion rapide pour les clips de sous-titres.
	 * Calcul leur position et les clips à fusionner.
	 */
	const quickMergeButtons = $derived.by((): QuickMergeButtonCandidate[] => {
		if (track.type !== TrackType.Subtitle) {
			return [];
		}

		const subtitleTrack = track as SubtitleVisualMergeTrack<TimedSubtitle>;
		const pixelPerSecond = globalState.getTimelineState.zoom;
		const buttons: QuickMergeButtonCandidate[] = [];
		const candidateIndexes = new Set<number>();

		for (const { clipIndex } of visibleClips) {
			if (clipIndex > 0) candidateIndexes.add(clipIndex - 1);
			if (clipIndex < subtitleTrack.clips.length - 1) candidateIndexes.add(clipIndex);
		}

		for (const clipIndex of [...candidateIndexes].sort((a, b) => a - b)) {
			const leftClip = subtitleTrack.clips[clipIndex];
			const rightClip = subtitleTrack.clips[clipIndex + 1];

			if (!isTimedSubtitle(leftClip) || !isTimedSubtitle(rightClip)) {
				continue;
			}

			if (
				leftClip.visualMergeGroupId &&
				rightClip.visualMergeGroupId &&
				leftClip.visualMergeGroupId === rightClip.visualMergeGroupId
			) {
				buttons.push({
					key: `${leftClip.id}-${rightClip.id}`,
					leftPx: timeToPixels(leftClip.endTime, pixelPerSecond),
					action: 'split',
					leftClip,
					rightClip,
					subtitlesToMerge: []
				});
				continue;
			}

			// Les deux clips sont déjà consécutifs. Seuls les groupes nécessitent d'étendre la sélection.
			let subtitlesToMerge = [leftClip, rightClip];
			if (leftClip.isVisuallyMerged() || rightClip.isVisuallyMerged()) {
				const leftGroup = subtitleTrack.getVisualMergeGroupForClipId(leftClip.id);
				const rightGroup = subtitleTrack.getVisualMergeGroupForClipId(rightClip.id);
				const rawSelection = [
					...(leftGroup?.clips ?? [leftClip]),
					...(rightGroup?.clips ?? [rightClip])
				];
				const uniqueSelection = Array.from(
					new Map(rawSelection.map((subtitle) => [subtitle.id, subtitle])).values()
				);
				const mergeSelection = subtitleTrack.getVisualMergeSelection(uniqueSelection);

				if (!mergeSelection) continue;
				subtitlesToMerge = mergeSelection.clips;
			}
			if (!subtitleTrack.canUseArabicVisualMerge(subtitlesToMerge)) continue;

			buttons.push({
				key: `${leftClip.id}-${rightClip.id}`,
				leftPx: timeToPixels(leftClip.endTime, pixelPerSecond),
				action: 'merge',
				leftClip,
				rightClip,
				subtitlesToMerge
			});
		}

		return buttons;
	});

	/**
	 * Applique un merge rapide entre clips adjacents depuis la couche portal.
	 * @param {TimedSubtitle[]} subtitlesToMerge Clips a merger.
	 * @param {MouseEvent} event Evenement du bouton.
	 * @returns {void}
	 */
	function applyQuickMerge(subtitlesToMerge: TimedSubtitle[], event: MouseEvent): void {
		event.preventDefault();
		event.stopPropagation();
		(track as SubtitleVisualMergeTrack<TimedSubtitle>).applyVisualMerge(subtitlesToMerge, 'both');
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Coupe le merge visuel entre deux clips adjacents depuis la couche portal.
	 * @param {TimedSubtitle} leftClip Clip a gauche de la coupure.
	 * @param {TimedSubtitle} rightClip Clip a droite de la coupure.
	 * @param {MouseEvent} event Evenement du bouton.
	 * @returns {void}
	 */
	function splitQuickMerge(
		leftClip: TimedSubtitle,
		rightClip: TimedSubtitle,
		event: MouseEvent
	): void {
		event.preventDefault();
		event.stopPropagation();
		(track as SubtitleVisualMergeTrack<TimedSubtitle>).splitVisualMergeBetween(leftClip, rightClip);
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Ouvre le menu contextuel d'un bouton de quick merge.
	 * @param {MouseEvent} event Evenement de clic droit.
	 * @param {QuickMergeButtonCandidate} button Bouton cible.
	 * @returns {void}
	 */
	function openQuickMergeContextMenu(event: MouseEvent, button: QuickMergeButtonCandidate): void {
		event.preventDefault();
		event.stopPropagation();
		if (button.action === 'split') return;
		quickMergeContextTarget = button;
		quickMergeContextMenu?.show(event);
	}

	/**
	 * Applique un mode de merge depuis le menu contextuel du quick merge.
	 * @param {VisualMergeMode} mode Mode de merge choisi.
	 * @returns {void}
	 */
	function applyQuickMergeWithMode(mode: VisualMergeMode): void {
		if (!quickMergeContextTarget) return;
		(track as SubtitleVisualMergeTrack<TimedSubtitle>).applyVisualMerge(
			quickMergeContextTarget.subtitlesToMerge,
			mode
		);
		globalState.updateVideoPreviewUI();
		quickMergeContextTarget = null;
	}

	/** Réunit les segments contigus dans la piste de discours. @returns {void} */
	function applyPermanentQuickMerge(): void {
		if (!quickMergeContextTarget || !(track instanceof SpeechTrack)) return;
		const { leftClip, rightClip } = quickMergeContextTarget;
		if (leftClip instanceof SpeechClip && rightClip instanceof SpeechClip)
			track.mergeSubtitlesPermanently([leftClip, rightClip]);
		quickMergeContextTarget = null;
	}
</script>

<div class:compact class="absolute inset-0">
	<div
		data-timeline-menu
		class="absolute left-[var(--timeline-header)] top-0 bottom-0 right-0 z-[5]"
		oncontextmenu={(event) => {
			if (event.defaultPrevented || track.locked) return;
			event.preventDefault();
			pasteTime = pixelsToTime(
				event.clientX - event.currentTarget.getBoundingClientRect().left,
				globalState.getTimelineState.zoom
			);
			pasteMenu?.show(event);
		}}
	>
		{#if track.type === TrackType.CustomClip}
			{@const total = Math.max(customClipLayout.laneCount, 1)}
			<!-- Container relatif pour positionner chaque lane -->
			<div class="absolute inset-0">
				{#each visibleCustomClips as { clip, laneIndex } (clip.id)}
					<div
						class="absolute left-0 right-0"
						style="top: {((total - 1 - laneIndex) * 100) / total}%; height: {100 / total}%;"
					>
						<div class="relative h-full">
							<CustomClipComponent {clip} {track} />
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
						{@const next = track.clips[clipIndex + 1]}
						{@const previous = track.clips[clipIndex - 1]}
						{@const nextIsSameVerse =
							clip instanceof SubtitleClipModel &&
							next instanceof SubtitleClipModel &&
							next.surah === clip.surah &&
							next.verse === clip.verse &&
							next.startTime <= clip.endTime}
						{@const previousIsSameVerse =
							clip instanceof SubtitleClipModel &&
							previous instanceof SubtitleClipModel &&
							previous.surah === clip.surah &&
							previous.verse === clip.verse &&
							previous.endTime >= clip.startTime}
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
								{nextIsSameVerse}
								{previousIsSameVerse}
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

	{#if track.type === TrackType.Subtitle && !track.locked}
		<div
			class="absolute left-[var(--timeline-header)] top-0 bottom-0 right-0 z-10 pointer-events-none"
		>
			{#each quickMergeButtons as button (button.key)}
				{#if !replacedClipIds?.has(button.leftClip.id) && !replacedClipIds?.has(button.rightClip.id)}
					<button
						data-timeline-menu
						class="timeline-quick-merge-button"
						class:timeline-quick-split-button={button.action === 'split'}
						data-timeline-position-ms={button.leftClip.endTime}
						data-left-clip-id={button.leftClip.id}
						data-right-clip-id={button.rightClip.id}
						style="left: {button.leftPx}px;"
						title={shortcutTitle(
							button.action === 'split'
								? $LL.editor.splitVisualMergeHere()
								: $LL.editor.quickMergeTooltip(),
							globalState.settings?.shortcuts.TIMELINE.QUICK_MERGE_AT_CURSOR.keys
						)}
						aria-label={button.action === 'split'
							? $LL.editor.splitVisualMergeHere()
							: $LL.editor.quickMergeTooltip()}
						onclick={(event) =>
							button.action === 'split'
								? splitQuickMerge(button.leftClip, button.rightClip, event)
								: compact && track instanceof SpeechTrack && event.detail > 0
									? openQuickMergeContextMenu(event, button)
									: applyQuickMerge(button.subtitlesToMerge, event)}
						oncontextmenu={(event) => openQuickMergeContextMenu(event, button)}
					>
						<span class="material-icons-outlined text-[12px]! leading-none"
							>{button.action === 'split' ? 'call_split' : 'merge_type'}</span
						>
					</button>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<ContextMenu bind:this={quickMergeContextMenu}>
	<Item onclick={() => applyQuickMergeWithMode('arabic')}
		><div class="btn-icon">{$LL.editor.mergeArabic()}</div></Item
	>
	<Item onclick={() => applyQuickMergeWithMode('translation')}
		><div class="btn-icon">{$LL.editor.mergeTranslation()}</div></Item
	>
	<Item
		shortcut={globalState.settings?.shortcuts.TIMELINE.QUICK_MERGE_AT_CURSOR?.keys}
		onclick={() => applyQuickMergeWithMode('both')}
		><div class="btn-icon">{$LL.editor.mergeBoth()}</div></Item
	>
	{#if track instanceof SpeechTrack}
		<Item onclick={applyPermanentQuickMerge}
			><div class="btn-icon">{$LL.editor.mergePermanently()}</div></Item
		>
	{/if}
</ContextMenu>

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
			onclick={() => pasteTimelineAsset(pasteTime, track)}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_paste</span>{$LL.common.paste()}
			</div>
		</Item>{/if}
</ContextMenu>

<style>
	.compact .timeline-quick-merge-button {
		width: 28px;
		height: 24px;
	}
	.timeline-quick-merge-button {
		transform: translateX(-50%);
		position: absolute;
		bottom: 0px;
		pointer-events: auto;
		height: 18px;
		width: 22px;
		border-radius: 9999px 9999px 0 0;
		border: 1px solid var(--timeline-subtitle-clip-border);
		background: rgb(from var(--timeline-subtitle-clip-color) r g b / 100%);
		color: #000000;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		opacity: 1;
		box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
	}

	.timeline-quick-merge-button:hover {
		opacity: 1;
		background: rgb(from var(--timeline-subtitle-clip-color) r g b / 80%);
		filter: brightness(0.85);
	}

	.timeline-quick-split-button {
		background: #44296a;
		border-color: #4a3e30;
		color: #ffffff;
	}

	.timeline-quick-split-button:hover {
		background: #ea580c;
		filter: none;
	}
</style>
