<script lang="ts">
	import { getContext as readContext } from 'svelte';
	const view = readContext<() => number>('timeline-zoom');
	const timelineZoom = $derived(view?.() ?? globalState.getTimelineState.zoom);
	import { usesTimelineSelection } from '$lib/editor/selection/textSelection.svelte';
	import { selectVideo } from '$lib/editor/selection/selection';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { closeTimelineGap, type TimelinePlacement } from '$lib/editor/timeline/timelineEdits';
	import { durationMs, toSeconds } from '$lib/core/time';
	import TimelineKeyframeMarkers from '../TimelineKeyframeMarkers.svelte';
	import ClipEnvelope from './ClipEnvelope.svelte';
	import ClipCommands from '../ClipCommands.svelte';
	import { timelineTools } from '../timelineDrag';
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import { AssetType, TrackType, ProjectEditorTabs } from '$lib/classes/enums';
	import { AssetClip, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { type Track } from '$lib/classes/timeline/tracks';
	import { DEFAULT_IMAGE_CLIP_DURATION_MS } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { convertFileSrc } from '@tauri-apps/api/core';
	import { flushSync, onMount, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import WaveSurfer from 'wavesurfer.js';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import { WaveformService } from '$lib/services/media/WaveformService.svelte.js';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { handleNormalizeAudio } from '$lib/components/projectEditor/timeline/timelineActions';
	import {
		selectedClipIds,
		splitSelection,
		canPasteTimelineAsset,
		editTimelineAsset,
		isTimelineClipSelected,
		pasteTimelineAsset,
		selectTimelineClip
	} from '../timelineAssetClipboard.svelte';
	import {
		getVisibleTimelineVideoThumbnailSlots,
		loadTimelineVideoThumbnailPaths,
		type TimelineVideoThumbnailSlot
	} from './timelineVideoThumbnails';

	let {
		clip = $bindable(),
		track = $bindable(),
		clipIndex,
		placement,
		thumbnailRangeStartMs = 0,
		thumbnailRangeEndMs = Number.POSITIVE_INFINITY
	}: {
		clip: Clip;
		track: Track;
		clipIndex: number;
		placement?: TimelinePlacement;
		thumbnailRangeStartMs: number;
		thumbnailRangeEndMs: number;
	} = $props();

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let menuRequested = $state(false);
	let contextTime = 0;
	let canMoveLeft = $state(false);
	const isSelectedAsset = $derived(isTimelineClipSelected(track, clip.id));
	const clipWidth = $derived(clip.getWidth(timelineZoom));

	const visualStartMs = $derived(placement?.startTime ?? track.getVisualClipStartTime(clipIndex));
	const visibleDurationMs = $derived(
		placement ? placement.endTime - placement.startTime : clip.duration
	);
	const sourceStartMs = $derived(
		clip instanceof AssetClip
			? Math.max(
					0,
					clip.sourceStartTime + (placement?.slice ? placement.slice.startTime - clip.startTime : 0)
				)
			: 0
	);

	let asset = $derived.by(() => {
		const clipAssetId = (clip as AssetClip).assetId;
		const clipAsset =
			placement?.previewAsset ?? globalState.currentProject?.content.getAssetById(clipAssetId);
		if (!clipAsset) throw new Error(`Missing asset ${clipAssetId} for clip ${clip.id}`);
		return clipAsset;
	});
	const letters = $derived(Array.from(asset.fileName));
	const tail = $derived(Math.min(18, Math.floor(clipWidth / 16), Math.floor(letters.length / 2)));
	const middle = $derived(letters.length - tail);
	let file = $derived(`${convertFileSrc(asset.filePath)}?v=${asset.mediaReloadToken}`);

	const isSelectedVideo = $derived(() => {
		return (
			track.type === TrackType.Video &&
			globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			globalState.getStylesState.isSelectedVideo(clip.id)
		);
	});

	const hasOverlayOverride = $derived(() => {
		if (track.type !== TrackType.Video) return false;
		return globalState.getVideoStyle.getStylesOfTarget('global').hasAnyOverrideForClip(clip.id);
	});

	let wavesurfer: WaveSurfer | undefined;
	let waveformContainer: HTMLDivElement | null = $state(null);
	let timelineVideoThumbnails = $state<Array<TimelineVideoThumbnailSlot & { src: string }>>([]);
	let thumbnailRequestId = 0;

	let isFullVideoBackgroundImage = $derived(
		asset.type === AssetType.Image &&
			track.type === TrackType.Video &&
			track.clips.length === 1 &&
			clip.endTime === 0
	);
	let canTrim = $derived(
		clip instanceof AssetClip && !clip.loopUntilAudioEnd && !isFullVideoBackgroundImage
	);
	let canMove = $derived(clip instanceof AssetClip && !isFullVideoBackgroundImage);

	$effect(() => {
		if (globalState.settings?.defaultValuesSettings.showTimelineVideoThumbnails === false) {
			timelineVideoThumbnails = [];
			return;
		}
		if (
			!(clip instanceof AssetClip) ||
			track.type !== TrackType.Video ||
			asset.type !== AssetType.Video
		) {
			timelineVideoThumbnails = [];
			return;
		}
		const slots = getVisibleTimelineVideoThumbnailSlots({
			clipStartMs: visualStartMs,
			clipEndMs: visualStartMs + visibleDurationMs,
			sourceStartMs,
			sourceDurationMs: asset.duration.ms,
			viewportStartMs: thumbnailRangeStartMs,
			viewportEndMs: thumbnailRangeEndMs,
			zoom: timelineZoom,
			loop: clip.loopUntilAudioEnd
		});
		const filePath = asset.filePath;
		const mediaReloadToken = asset.mediaReloadToken;
		const requestId = ++thumbnailRequestId;
		if (slots.length === 0) {
			timelineVideoThumbnails = [];
			return;
		}

		const timeout = setTimeout(() => {
			untrack(async () => {
				try {
					const paths = await loadTimelineVideoThumbnailPaths(
						filePath,
						slots.map((slot) => slot.timestampMs),
						mediaReloadToken
					);
					if (requestId !== thumbnailRequestId) return;
					timelineVideoThumbnails = slots.flatMap((slot) => {
						const path = paths.get(slot.timestampMs);
						return path ? [{ ...slot, src: convertFileSrc(path) }] : [];
					});
				} catch (error) {
					if (requestId === thumbnailRequestId) timelineVideoThumbnails = [];
					console.error('Failed to load timeline video thumbnails:', error);
				}
			});
		}, 80);

		return () => {
			clearTimeout(timeout);
			if (requestId === thumbnailRequestId) thumbnailRequestId++;
		};
	});

	/**
	 * Libère la waveform si son fichier doit être remplacé.
	 *
	 * @param {Event} event Événement global contenant le chemin du fichier.
	 * @returns {void}
	 */
	function releaseWaveformForAsset(event: Event): void {
		const filePath = (event as CustomEvent<{ filePath?: string }>).detail?.filePath;
		if (filePath !== asset.filePath || !wavesurfer) return;

		wavesurfer.destroy();
		wavesurfer = undefined;
	}

	onMount(() => {
		window.addEventListener('qurancaption-release-asset-media', releaseWaveformForAsset);
		return () => {
			if (tools?.hoveredClip === clip) tools.hoveredClip = undefined;
			window.removeEventListener('qurancaption-release-asset-media', releaseWaveformForAsset);
		};
	});

	$effect(() => {
		const container = waveformContainer;
		if (!container) return;

		const observer = new ResizeObserver(([entry]) => {
			wavesurfer?.setOptions({ height: Math.max(1, Math.floor(entry.contentRect.height)) });
		});
		observer.observe(container);
		return () => observer.disconnect();
	});

	$effect(() => {
		let active = true;
		if (
			(asset.duration.ms < 45 * 60 * 1000 || clip.showWaveform) &&
			globalState.settings?.persistentUiState.showWaveforms &&
			track.type === TrackType.Audio
		) {
			// On dépend de refreshVersion pour forcer le recalcul si besoin
			const _v = WaveformService.refreshVersion;
			const _mediaReloadToken = asset.mediaReloadToken;
			const sourceStartTime = sourceStartMs;
			const clipDuration = visibleDurationMs;

			const container = waveformContainer;
			if (!container) return;

			untrack(async () => {
				if (wavesurfer) {
					wavesurfer.destroy();
					wavesurfer = undefined;
				}

				try {
					const peaks = await WaveformService.getPeaks(asset.filePath);
					if (!active || container !== waveformContainer || !container.isConnected) return;
					const sourceDuration = Math.max(1, asset.duration.ms);
					const startIndex = Math.floor((sourceStartTime / sourceDuration) * peaks.length);
					const endIndex = Math.ceil(
						((sourceStartTime + clipDuration) / sourceDuration) * peaks.length
					);
					const visiblePeaks = peaks.slice(startIndex, endIndex);

					wavesurfer = WaveSurfer.create({
						container,
						waveColor: '#bda2ff',
						progressColor: '#bda2ff',
						url: file,
						peaks: [visiblePeaks], // Pass peaks to avoid decoding
						duration: toSeconds(durationMs(clipDuration)),
						height: Math.max(1, container.clientHeight)
					});
				} catch (e) {
					if (!active || container !== waveformContainer || !container.isConnected) return;
					console.error('Failed to load waveform:', e);
					// Fallback to normal loading if backend fails
					wavesurfer = WaveSurfer.create({
						container,
						waveColor: '#bda2ff',
						progressColor: '#bda2ff',
						url: file,
						height: Math.max(1, container.clientHeight)
					});
				}
			});
		}

		return () => {
			active = false;
			if (wavesurfer) {
				wavesurfer.destroy();
				wavesurfer = undefined;
			}
		};
	});

	/**
	 * Sélectionne le clip dès l'appui gauche, avant le déplacement éventuel.
	 * @param {MouseEvent} event Événement de souris initial.
	 * @returns {void}
	 */
	function selectAsset(event: MouseEvent): void {
		const project = globalState.currentProject;
		if (
			!project ||
			event.button !== 0 ||
			clip.type !== 'Asset' ||
			(event.target instanceof Element && event.target.closest('button, .asset-trim-handle'))
		)
			return;

		if (
			!usesTimelineSelection(project) &&
			track.type === TrackType.Video &&
			project.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			clip instanceof AssetClip
		) {
			selectVideo(project, clip, Boolean(event.ctrlKey || event.metaKey || tools?.multiple));
		}
		if (event instanceof PointerEvent && event.pointerType === 'touch')
			selectTimelineClip(track, clip.id, !!tools?.multiple);
	}
	function loopUntilTheEndClicked(): void {
		if (track.locked) return;
		ProjectHistoryManager.begin('toggle looped video');
		try {
			const assetClip = clip as AssetClip;
			const willEnable = !assetClip.loopUntilAudioEnd && !isFullVideoBackgroundImage;
			assetClip.loopUntilAudioEnd = willEnable;

			if (assetClip.loopUntilAudioEnd) {
				// If there are other clips in the track, the loop cannot be activated.
				if (track.clips.length > 1) {
					assetClip.loopUntilAudioEnd = false;
					ModalManager.errorModal(
						get(LL).editor.loopingError(),
						get(LL).editor.canOnlyEnableLoopIfOnlyClip()
					);
					return;
				}

				if (globalState.currentProject) {
					assetClip.setEndTime(
						globalState.currentProject.content.timeline.getLongestTrackDurationIgnoringLoopedVideo()
							.ms
					);
				}
			} else {
				const asset = globalState.currentProject?.content.getAssetById(assetClip.assetId);
				if (asset) {
					const duration =
						asset.type === AssetType.Image
							? assetClip.duration || DEFAULT_IMAGE_CLIP_DURATION_MS
							: asset.duration.ms;
					assetClip.setEndTime(assetClip.startTime + duration);
				}
			}
		} finally {
			ProjectHistoryManager.commit();
		}
	}
	const montage = $derived(globalState.settings?.shortcuts.MONTAGE);
</script>

<div
	class={'absolute inset-0 z-10 border rounded-md group ' +
		(track.type === TrackType.Audio
			? 'border-[var(--timeline-audio-clip-border)] bg-[var(--timeline-audio-clip-color)]'
			: 'border-[var(--timeline-video-clip-border)] bg-[var(--timeline-video-clip-color)]') +
		(isSelectedVideo() ? ' bg-[var(--video-clip-selection)]!' : '') +
		(canMove ? ' cursor-move' : '')}
	style="width: {clipWidth}px; left: {timeToPixels(visualStartMs, timelineZoom)}px;"
	data-edit-clip={clip.id}
	data-static={!canMove || undefined}
	data-timeline-selectable-clip
	data-active-item={isSelectedAsset || undefined}
	data-timeline-menu
	class:touch-none={isSelectedAsset && canMove}
	onpointerenter={(event) => {
		if (
			tools &&
			event.pointerType !== 'touch' &&
			(track.type === TrackType.Audio || clip.linkId != null)
		)
			tools.hoveredClip = clip;
	}}
	onpointerleave={() => {
		if (tools?.hoveredClip === clip) tools.hoveredClip = undefined;
	}}
	onclick={(event) => {
		event.stopPropagation();
		selectAsset(event);
	}}
	oncontextmenu={(e) => {
		e.preventDefault();
		if (track.locked) return;
		selectTimelineClip(track, clip.id, false, true);
		canMoveLeft = track.getAssetClipLeftStart(clip.id) !== null;
		contextTime =
			track.getVisualClipStartTime(clipIndex) +
			pixelsToTime(e.clientX - e.currentTarget.getBoundingClientRect().left, timelineZoom);
		if (!menuRequested) {
			menuRequested = true;
			flushSync();
		}
		contextMenu!.show(e);
	}}
>
	{#if isSelectedAsset || isSelectedVideo()}
		<div
			class="pointer-events-none absolute inset-0 z-40 rounded-[inherit] border-[var(--accent-primary)] {isSelectedAsset
				? 'border-2'
				: 'border'}"
			aria-hidden="true"
		></div>
	{/if}
	{#if clip instanceof AssetClip && clipWidth > 0}
		<ClipEnvelope
			{clip}
			{track}
			selected={isSelectedAsset}
			projected={!!placement}
			duration={clip.loopUntilAudioEnd || !visibleDurationMs
				? Math.max(
						0,
						globalState.currentProject!.content.timeline.getLongestTrackDurationIgnoringLoopedVideo()
							.ms - visualStartMs
					)
				: visibleDurationMs}
		/>
	{/if}
	{#if isSelectedAsset && clip instanceof AssetClip}
		<TimelineKeyframeMarkers
			media={{ clip, start: visualStartMs, name: asset.fileName }}
			times={[
				...new Set(
					Object.entries(clip.curves)
						.flatMap(([id, keys]) =>
							track.type === TrackType.Audio && id === 'volumePercent' ? [] : keys
						)
						.map((k) => k.time)
						.filter((t) => t >= 0 && (!visibleDurationMs || t < visibleDurationMs))
				)
			]}
			zoom={timelineZoom}
			offset={0}
		/>
	{/if}
	{#if placement?.previewAsset && asset.type === AssetType.Image}
		<img
			class="pointer-events-none absolute inset-0 h-full w-full object-contain"
			src={file}
			alt=""
		/>
	{:else if timelineVideoThumbnails.length > 0}
		<div class="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]">
			{#each timelineVideoThumbnails as thumbnail (thumbnail.key)}
				<div
					class="absolute inset-y-0"
					aria-hidden="true"
					style={`left: ${thumbnail.leftPx}px; width: ${thumbnail.widthPx}px; background-image: url('${thumbnail.src}'); background-position: left center; background-repeat: repeat-x; background-size: auto 100%;`}
				></div>
			{/each}
		</div>
	{/if}

	{#if track.type === TrackType.Video && hasOverlayOverride()}
		<div class="absolute top-0.5 left-0.5 z-20 flex items-center gap-1">
			<span
				class="material-icons-outlined text-[10px] opacity-80"
				title={get(LL).editor.overlayIndividualApplied()}
			>
				auto_fix_high
			</span>
		</div>
	{/if}

	{#if (asset.duration.ms < 45 * 60 * 1000 || clip.showWaveform) && globalState.settings?.persistentUiState.showWaveforms && track.type === TrackType.Audio}
		<div
			class="clip-waveform h-full w-full pointer-events-none"
			id={'clip-' + clip.id}
			style:--waveform-gain={Math.min(
				2,
				Math.max(0, ((clip as AssetClip).volumePercent ?? 100) / 100)
			)}
			bind:this={waveformContainer}
		></div>
	{:else if asset.duration.ms >= 45 * 60 * 1000 && globalState.settings?.persistentUiState.showWaveforms && track.type === TrackType.Audio}
		<div class="h-full w-full" onclick={() => (clip.showWaveform = true)}>
			{get(LL).editor.clickToGenerateWaveform()}
		</div>
	{/if}
	<div class="pointer-events-none absolute inset-x-1 top-1 z-5 flex">
		<span
			class="clip-name truncate rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white font-medium"
			title={asset.fileName}
		>
			<span class="overflow-hidden text-ellipsis">{letters.slice(0, middle).join('')}</span>
			<span class="shrink-0">{letters.slice(middle).join('')}</span>
		</span>
	</div>

	<section class="absolute bottom-0.5 left-2 z-5">
		{#if (clip.linkId != null && tools?.hoveredClip?.linkId === clip.linkId) || tools?.hoveredClip?.audioClipId === clip.id}
			<span
				transition:fade={{ duration: 150 }}
				aria-hidden="true"
				class="material-icons-outlined text-sm! pointer-events-none opacity-50">link</span
			>
		{/if}
		<!-- Sur un plan court, la corbeille intercepterait le clic de sélection au centre. -->
		{#if !track.locked && clipWidth >= 108}
			<button
				title={shortcutTitle($LL.common.delete(), montage?.DELETE_SELECTION.keys)}
				aria-label={$LL.common.delete()}
				class="text-[var(--text-secondary)] text-sm cursor-pointer opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-lg:hidden [@media(any-pointer:coarse)]:hidden"
				onclick={(e) => {
					e.stopPropagation();
					editTimelineAsset('delete', track, clip.id);
				}}
			>
				<span class="material-icons" aria-hidden="true">delete</span>
			</button>
		{/if}
	</section>

	{#if canTrim}
		<div
			class="asset-trim-handle timeline-grip touch-none absolute inset-y-0 left-0 z-30 w-2 cursor-ew-resize"
			data-trim="start"
		></div>
		<div
			class="asset-trim-handle timeline-grip touch-none absolute inset-y-0 right-0 z-30 w-2 cursor-ew-resize"
			data-trim="end"
		></div>
	{/if}
</div>

{#if menuRequested}
	<ContextMenu bind:this={contextMenu}>
		<ClipCommands {track} id={clip.id} />
		{#if track.type === TrackType.Audio && clip instanceof AssetClip}
			<Item
				onclick={() => {
					void handleNormalizeAudio(track.id);
				}}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">equalizer</span>
					{$LL.tools.normalizeAudio()}
				</div>
			</Item>
			<hr />
		{/if}
		{#if clip instanceof AssetClip && (asset.type === AssetType.Audio || asset.type === AssetType.Video)}
			<Item
				onclick={() => {
					void ModalManager.mediaSpeedModal(clip.id);
				}}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">speed</span>
					{get(LL).tools.mediaSpeed()}
				</div>
			</Item>
			<hr />
		{/if}
		{#if track.type === TrackType.Video && clip instanceof AssetClip && (asset.type === AssetType.Video || asset.type === AssetType.Image)}
			<Item onclick={loopUntilTheEndClicked}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">
						{(clip as AssetClip).loopUntilAudioEnd || isFullVideoBackgroundImage
							? 'check_box'
							: 'check_box_outline_blank'}
					</span>
					{get(LL).editor.loopUntilTheEnd()}
				</div>
			</Item>
			<hr />
		{/if}
		{#if canTrim && selectedClipIds().length <= 1}
			<Item
				shortcut={globalState.currentProject?.projectEditorState.currentTab ===
				ProjectEditorTabs.VideoEditor
					? montage?.SPLIT_SELECTION.keys
					: undefined}
				onclick={() => void splitSelection()}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">call_split</span>{get(
						LL
					).editor.splitAtCursor()}
				</div></Item
			>
		{/if}
		{#if clip.type === 'Asset'}
			<Item
				disabled={!canMoveLeft}
				onclick={() => closeTimelineGap(globalState.currentProject!, track, clip.startTime - 0.001)}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1" aria-hidden="true">
						align_horizontal_left
					</span>
					{get(LL).editor.moveClipLeft()}
				</div>
			</Item>
			<Item shortcut={montage?.COPY.keys} onclick={() => editTimelineAsset('copy', track, clip.id)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_copy</span>{$LL.common.copy()}
				</div>
			</Item>
			<Item shortcut={montage?.CUT.keys} onclick={() => editTimelineAsset('cut', track, clip.id)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_cut</span>{$LL.common.cut()}
				</div>
			</Item>
			{#if canPasteTimelineAsset(track.type)}
				<Item shortcut={montage?.PASTE.keys} onclick={() => pasteTimelineAsset(contextTime, track)}>
					<div class="btn-icon">
						<span class="material-icons-outlined text-sm mr-1">content_paste</span
						>{$LL.common.paste()}
					</div>
				</Item>
			{/if}
		{/if}
		{#if selectedClipIds().length <= 1}
			<Item
				shortcut={montage?.DELETE_SELECTION.keys}
				onclick={() => editTimelineAsset('delete', track, clip.id)}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">remove</span>{get(
						LL
					).editor.removeClip()}
				</div></Item
			>
		{/if}
	</ContextMenu>
{/if}

<style>
	.clip-name {
		display: flex;
		direction: ltr;
		white-space: pre;
		max-width: min(100%, 20rem);
		pointer-events: auto;
		opacity: 0.6;
		transition: opacity 0.15s;
	}
	.clip-name:hover {
		opacity: 1;
	}
	.clip-waveform > :global(div::part(canvases)),
	.clip-waveform > :global(div::part(progress)) {
		transform: scaleY(var(--waveform-gain));
	}
</style>
