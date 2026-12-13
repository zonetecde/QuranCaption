<script lang="ts">
	import type { TimedSubtitle } from '$lib/classes/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/SpeechClip.svelte';
	import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
	import type { SubtitleVisualMergeTrack } from '$lib/classes/tracks/SubtitleVisualMergeTrack.svelte';

	import { timeToPixels, pixelsToTime } from '$lib/editor/timelineGeometry';
	import {
		TrackType,
		PredefinedSubtitleClip,
		SubtitleClip as SubtitleClipModel,
		type Track
	} from '$lib/classes';
	import type { VisualMergeMode } from '$lib/classes/Clip.svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import ClipComponent from './Clip.svelte';
	import SubtitleClipComponent from './SubtitleClip.svelte';
	import WbwSubtitleClipEditor from './WbwSubtitleClipEditor.svelte';
	import CustomClipComponent from './CustomClip.svelte';
	import { SubtitleTrack } from '$lib/classes/Track.svelte';
	import { getTimelineCustomClipLayout, getTimelineCustomClips } from './timelineCustomClip';
	import ContextMenu, { Item } from 'svelte-contextmenu';
	import LL from '$lib/i18n/i18n-svelte';
	import { getTimelineClipLayout } from '../../../../core/timelineClipLayout';
	import { canPasteTimelineAsset, pasteTimelineAsset } from '../timelineAssetClipboard.svelte';

	let {
		track = $bindable(),
		compact = false,
		visibleRangeStartMs = 0,
		visibleRangeEndMs = Number.POSITIVE_INFINITY,
		thumbnailRangeStartMs = 0,
		thumbnailRangeEndMs = Number.POSITIVE_INFINITY,
		canMoveUp = false,
		canMoveDown = false,
		onMoveUp = () => {},
		onMoveDown = () => {}
	}: {
		track: Track;
		compact?: boolean;
		visibleRangeStartMs: number;
		visibleRangeEndMs: number;
		thumbnailRangeStartMs: number;
		thumbnailRangeEndMs: number;
		canMoveUp?: boolean;
		canMoveDown?: boolean;
		onMoveUp?: () => void;
		onMoveDown?: () => void;
	} = $props();

	const visibleClips = $derived(track.getClipsInRange(visibleRangeStartMs, visibleRangeEndMs));
	const showImageIconOnAllSubtitleClips = $derived(
		track.clips.some(
			(clip) =>
				(isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip) &&
				clip.hasAssociatedImage()
		)
	);
	let videoPreviewCopy = $derived(
		$LL.editor as unknown as {
			showVideoPreview: () => string;
			videoPreviewHelp: () => string;
		}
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
			({ clip }) => clip.endTime >= visibleRangeStartMs && clip.startTime <= visibleRangeEndMs
		)
	);
	const customClipLayout = $derived(getTimelineCustomClipLayout(getTimelineCustomClips()));
	const visibleCustomClips = $derived(
		customClipLayout.clips.filter(
			({ clip }) =>
				clip.getAlwaysShow?.() === true ||
				(clip.endTime >= visibleRangeStartMs && clip.startTime <= visibleRangeEndMs)
		)
	);

	type QuickMergeButtonCandidate = {
		key: string;
		leftPx: number;
		action: 'merge' | 'split';
		leftClip: TimedSubtitle;
		rightClip: TimedSubtitle;
		subtitlesToMerge: TimedSubtitle[];
	};

	let quickMergeContextMenu: ContextMenu | undefined = $state(undefined);
	let pasteMenu: ContextMenu | undefined = $state(undefined);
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

	/**
	 * Déplace la piste vers le haut sans propager le clic à la timeline.
	 * @param {MouseEvent} event Evenement du bouton.
	 * @returns {void}
	 */
	function handleMoveUp(event: MouseEvent): void {
		event.stopPropagation();
		onMoveUp();
	}

	/**
	 * Déplace la piste vers le bas sans propager le clic à la timeline.
	 * @param {MouseEvent} event Evenement du bouton.
	 * @returns {void}
	 */
	function handleMoveDown(event: MouseEvent): void {
		event.stopPropagation();
		onMoveDown();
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

<div
	class:compact
	class="flex-1 min-h-[75px] border-b border-[var(--timeline-track-border)] relative select-none"
	style="background: linear-gradient(90deg, var(--timeline-bg-accent) 0%, transparent 200px);"
>
	<div
		class="left-0 top-0 bottom-0 w-[var(--timeline-header)] h-full border-r border-[var(--timeline-track-border)] flex items-center px-3 gap-2 z-20 track-left-part sticky"
		style="background: linear-gradient(135deg, var(--timeline-bg-accent) 0%, var(--timeline-bg-secondary) 100%);"
	>
		<span class="material-icons text-base opacity-80" title={track.getName()}
			>{track.getIcon()}</span
		>
		{#if !compact}<span class="text-[var(--text-secondary)] text-xs font-medium truncate"
				>{track.getName()}</span
			>{/if}
		<div
			class="track-order-buttons ml-auto flex flex-col gap-0.5 opacity-0 [@media(any-pointer:coarse)]:opacity-100 transition-opacity"
		>
			{#if canMoveUp}
				<button
					class="track-order-button"
					type="button"
					title={$LL.editor.moveTrackUp()}
					aria-label={$LL.editor.moveTrackUp()}
					onclick={handleMoveUp}
				>
					<span class="material-icons-outlined text-[15px]! leading-none">keyboard_arrow_up</span>
				</button>
			{/if}
			{#if canMoveDown}
				<button
					class="track-order-button"
					type="button"
					title={$LL.editor.moveTrackDown()}
					aria-label={$LL.editor.moveTrackDown()}
					onclick={handleMoveDown}
				>
					<span class="material-icons-outlined text-[15px]! leading-none">keyboard_arrow_down</span>
				</button>
			{/if}
		</div>

		{#if track.type === TrackType.Audio}
			<div class="absolute bottom-0 right-0.5 opacity-45 hover:opacity-100 transition-opacity">
				<section class="flex items-center gap-1">
					<input
						type="checkbox"
						bind:checked={globalState.settings!.persistentUiState.showWaveforms}
						class="cursor-pointer scale-75"
						aria-label={$LL.editor.showWaveformsLabel()}
						title={$LL.editor.showWaveformsLabel()}
						id="show-waveforms-checkbox"
					/>
					<label
						class="text-xs text-[var(--text-secondary)] cursor-pointer pt-1"
						for="show-waveforms-checkbox"
					>
						<span class="material-icons text-sm! -ml-1">graphic_eq</span>
					</label>
				</section>
			</div>
		{/if}
		{#if track.type === TrackType.Video}
			<div class="absolute bottom-0 right-0.5 flex items-center gap-1 opacity-60 hover:opacity-100">
				<input
					type="checkbox"
					bind:checked={globalState.uiState.showVideoPreview}
					class="cursor-pointer scale-75"
					aria-label={videoPreviewCopy.showVideoPreview()}
					title={videoPreviewCopy.showVideoPreview()}
				/>
				<span
					class="material-icons text-sm! cursor-help"
					title={videoPreviewCopy.videoPreviewHelp()}
					aria-label={videoPreviewCopy.videoPreviewHelp()}>info_outline</span
				>
			</div>
		{/if}
	</div>
	<div
		data-timeline-menu={canPasteTimelineAsset(track.type) ? '' : undefined}
		class="absolute left-[var(--timeline-header)] top-0 bottom-0 right-0 z-[5]"
		oncontextmenu={(event) => {
			if (event.defaultPrevented || !canPasteTimelineAsset(track.type)) return;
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
						{@const nextIsSameVerse =
							clip instanceof SubtitleClipModel &&
							(track as SubtitleTrack).getSubtitleAfter(clipIndex)?.verse === clip.verse}
						{@const previousIsSameVerse =
							clip instanceof SubtitleClipModel &&
							(track as SubtitleTrack).getSubtitleBefore(clipIndex)?.verse === clip.verse}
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
								{showImageIconOnAllSubtitleClips}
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

	{#if track.type === TrackType.Subtitle}
		<div
			class="absolute left-[var(--timeline-header)] top-0 bottom-0 right-0 z-10 pointer-events-none"
		>
			{#each quickMergeButtons as button (button.key)}
				<button
					data-timeline-menu
					class="timeline-quick-merge-button"
					class:timeline-quick-split-button={button.action === 'split'}
					data-timeline-position-ms={button.leftClip.endTime}
					data-left-clip-id={button.leftClip.id}
					data-right-clip-id={button.rightClip.id}
					style="left: {button.leftPx}px;"
					title={button.action === 'split'
						? $LL.editor.splitVisualMergeHere()
						: $LL.editor.quickMergeTooltip()}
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
			{/each}
		</div>
	{/if}
</div>

<ContextMenu bind:this={quickMergeContextMenu}>
	<Item on:click={() => applyQuickMergeWithMode('arabic')}
		><div class="btn-icon">{$LL.editor.mergeArabic()}</div></Item
	>
	<Item on:click={() => applyQuickMergeWithMode('translation')}
		><div class="btn-icon">{$LL.editor.mergeTranslation()}</div></Item
	>
	<Item on:click={() => applyQuickMergeWithMode('both')}
		><div class="btn-icon">{$LL.editor.mergeBoth()}</div></Item
	>
	{#if track instanceof SpeechTrack}
		<Item on:click={applyPermanentQuickMerge}
			><div class="btn-icon">{$LL.editor.mergePermanently()}</div></Item
		>
	{/if}
</ContextMenu>

<ContextMenu bind:this={pasteMenu}>
	<Item on:click={() => pasteTimelineAsset(pasteTime)}>
		<div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">content_paste</span>{Reflect.get(
				$LL.common,
				'paste'
			)()}
		</div>
	</Item>
</ContextMenu>

<style>
	.compact {
		min-height: 62px;
	}
	.compact .track-left-part {
		padding: 2px 4px;
		gap: 2px;
	}
	.compact .track-order-buttons {
		opacity: 1;
		margin: 0;
		order: -1;
	}
	.compact .track-order-button {
		height: 28px;
		width: 30px;
	}
	.compact .track-left-part > span {
		align-self: flex-start;
		margin: 4px auto;
	}
	.compact .track-left-part > div.absolute {
		opacity: 1;
		bottom: 3px;
		right: 3px;
	}
	.compact input {
		min-width: 24px;
		min-height: 24px;
	}
	.compact .track-left-part :is(label, .cursor-help) {
		display: none;
	}

	.flex-1:hover {
		background: linear-gradient(90deg, rgba(88, 166, 255, 0.05) 0%, transparent 200px);
	}

	.track-left-part:hover .track-order-buttons {
		opacity: 1;
	}

	.track-order-button {
		display: flex;
		height: 18px;
		width: 18px;
		align-items: center;
		justify-content: center;
		border-radius: 4px;
		color: var(--text-secondary);
		background: color-mix(in srgb, var(--bg-primary) 80%, transparent);
	}

	.track-order-button:hover {
		color: var(--text-primary);
		background: var(--bg-primary);
	}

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
