<script lang="ts">
	import type { TimelinePlacement } from '$lib/editor/timelineEdits';
	import { durationMs, toSeconds } from '$lib/core/time';
	import { inputHistory } from '../../inputHistory';
	import ClipCommands from '../ClipCommands.svelte';
	import { closeTimelineGap } from '$lib/editor/timelineEdits';
	import { timelineTools } from '../timelineDrag';
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timelineGeometry';
	import {
		AssetType,
		TrackType,
		AssetClip,
		ProjectEditorTabs,
		type Clip,
		type Track
	} from '$lib/classes';
	import { globalState } from '$lib/runes/main.svelte';
	import { convertFileSrc } from '@tauri-apps/api/core';
	import { flushSync, onMount, untrack } from 'svelte';
	import WaveSurfer from 'wavesurfer.js';
	import ContextMenu from '$lib/components/ContextMenu.svelte';
	import Item from '$lib/components/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import { WaveformService } from '$lib/services/WaveformService.svelte.js';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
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
		const clipAsset = globalState.currentProject?.content.getAssetById(clipAssetId);
		if (!clipAsset) throw new Error(`Missing asset ${clipAssetId} for clip ${clip.id}`);
		return clipAsset;
	});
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
	type AudioEffectId = 'denoise' | 'clarity' | 'echo' | 'reverb';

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
			zoom: globalState.getTimelineState.zoom,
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
						waveColor: '#9d99cc',
						progressColor: '#9d99cc',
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
						waveColor: '#9d99cc',
						progressColor: '#9d99cc',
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
	 * Active ou désactive le zoom progressif de l'image courante.
	 * @returns {void}
	 */
	function toggleImageZoom(): void {
		if (!(clip instanceof AssetClip) || asset.type !== AssetType.Image) return;
		const imageClip = clip;
		ProjectHistoryManager.track('toggle image zoom', () => {
			imageClip.animateImageZoom = !imageClip.animateImageZoom;
		});
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Met à jour le zoom final de l'image depuis le slider du menu.
	 * @param {Event} event Événement de saisie du slider.
	 * @returns {void}
	 */
	function setImageZoomEnd(event: Event): void {
		if (!(clip instanceof AssetClip)) return;
		const value = Number((event.currentTarget as HTMLInputElement).value);
		clip.imageZoomEnd = Math.min(3, Math.max(1, value));
	}

	/**
	 * Ouvre les réglages de l'effet choisi pour le clip audio courant.
	 * @param {AudioEffectId} effect Effet présélectionné.
	 * @returns {void}
	 */
	function openAudioEffectFromContextMenu(effect: AudioEffectId): void {
		void ModalManager.audioEffectsModal(clip.id, effect);
	}

	/**
	 * Met à jour le volume individuel du clip audio.
	 * @param {Event} event Événement de saisie du slider.
	 * @returns {void}
	 */
	function setClipAudioVolume(event: Event): void {
		if (!(clip instanceof AssetClip)) return;
		clip.volumePercent = Number((event.currentTarget as HTMLInputElement).value);
	}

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
			track.type === TrackType.Video &&
			project.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			clip instanceof AssetClip
		) {
			const styles = globalState.getStylesState;
			if (event.ctrlKey || event.metaKey || tools?.multiple) {
				styles.toggleVideoSelection(clip);
			} else {
				styles.selectOnlyVideo(clip);
			}
		}
		if (event instanceof PointerEvent && event.pointerType === 'touch')
			selectTimelineClip(track, clip.id, !!tools?.multiple);
	}
	function loopUntilTheEndClicked(): void {
		ProjectHistoryManager.begin('toggle looped video');
		try {
			const assetClip = clip as AssetClip;
			const willEnable = !assetClip.loopUntilAudioEnd;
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
					assetClip.setEndTime(assetClip.startTime + asset.duration.ms);
				}
			}
		} finally {
			ProjectHistoryManager.commit();
		}
	}
</script>

<div
	class={'absolute inset-0 z-10 border rounded-md group ' +
		(track.type === TrackType.Audio
			? 'border-[var(--timeline-audio-clip-border)] bg-[var(--timeline-audio-clip-color)]'
			: 'border-[var(--timeline-video-clip-border)] bg-[var(--timeline-video-clip-color)]') +
		(isSelectedVideo() ? ' bg-[var(--video-clip-selection)]!' : '') +
		(canMove ? ' cursor-move' : '')}
	style="width: {clip.getWidth(globalState.getTimelineState.zoom)}px; left: {timeToPixels(
		visualStartMs,
		globalState.getTimelineState.zoom
	)}px;"
	data-edit-clip={clip.id}
	data-static={!canMove || undefined}
	data-timeline-selectable-clip
	data-active-item={isSelectedAsset || undefined}
	data-timeline-menu
	class:touch-none={isSelectedAsset && canMove}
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
			pixelsToTime(
				e.clientX - e.currentTarget.getBoundingClientRect().left,
				globalState.getTimelineState.zoom
			);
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
	{#if timelineVideoThumbnails.length > 0}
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
	{:else}
		<div class="absolute inset-0 z-5 flex overflow-hidden px-2 py-2">
			<span class="text-xs text-[var(--text-secondary)] font-medium">{asset.fileName}</span>
		</div>
	{/if}

	<section class="absolute bottom-0.5 left-2 z-5 max-lg:hidden [@media(any-pointer:coarse)]:hidden">
		{#if clip.linkId != null}<span class="material-icons-outlined text-sm! pointer-events-none"
				>link</span
			>{/if}
		<!-- delete clip -->
		<button
			class="text-[var(--text-secondary)] text-sm cursor-pointer opacity-0 group-hover:opacity-100"
			onclick={(e) => {
				e.stopPropagation();
				editTimelineAsset('delete', track, clip.id);
			}}
		>
			<span class="material-icons">delete</span>
		</button>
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
		{#if track.type === TrackType.Video && clip instanceof AssetClip && asset.type === AssetType.Image}
			<Item autoclose={false} onclick={toggleImageZoom}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">
						{clip.animateImageZoom ? 'check_box' : 'check_box_outline_blank'}
					</span>
					{(Reflect.get(get(LL).editor, 'animateImageZoom') as () => string)()}
				</div>
			</Item>
			{#if clip.animateImageZoom}
				<li role="presentation" class="px-2 py-1.5 text-sm text-[var(--text-primary)]">
					<div class="mb-1 flex items-center justify-between gap-4">
						<label for={`image-zoom-end-${clip.id}`}>
							{(Reflect.get(get(LL).editor, 'imageZoomEnd') as () => string)()}
						</label>
						<span>{clip.imageZoomEnd.toFixed(1)}×</span>
					</div>
					<input
						id={`image-zoom-end-${clip.id}`}
						type="range"
						min="1"
						max="3"
						step="0.1"
						value={clip.imageZoomEnd}
						class="w-44 cursor-pointer"
						use:inputHistory={'set image zoom end'}
						oninput={setImageZoomEnd}
					/>
				</li>
			{/if}
			<hr />
		{/if}
		{#if track.type === TrackType.Audio && clip instanceof AssetClip}
			<li role="presentation" class="px-2 py-1.5 text-sm text-[var(--text-primary)]">
				<div class="mb-1 flex items-center justify-between gap-4">
					<span>{get(LL).editor.volumeLabel()}</span>
					<span>{clip.volumePercent}%</span>
				</div>
				<input
					type="range"
					min="0"
					max="200"
					step="1"
					value={clip.volumePercent}
					class="w-44 cursor-pointer"
					aria-label={get(LL).editor.volumeLabel()}
					use:inputHistory={'set audio clip volume'}
					oninput={setClipAudioVolume}
				/>
			</li>
			<hr />
			<Item
				onclick={() => {
					void handleNormalizeAudio(track.id);
				}}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">equalizer</span>
					{Reflect.get($LL.tools, 'normalizeAudio')()}
				</div>
			</Item>
			<Item onclick={() => openAudioEffectFromContextMenu('denoise')}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">hearing</span>
					{get(LL).tools.denoise()}
				</div>
			</Item>
			<Item onclick={() => openAudioEffectFromContextMenu('clarity')}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">record_voice_over</span>
					{get(LL).tools.clarity()}
				</div>
			</Item>
			<Item onclick={() => openAudioEffectFromContextMenu('echo')}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">graphic_eq</span>
					{get(LL).tools.echo()}
				</div>
			</Item>
			<Item onclick={() => openAudioEffectFromContextMenu('reverb')}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">surround_sound</span>
					{get(LL).tools.reverb()}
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
					{(Reflect.get(get(LL).tools, 'mediaSpeed') as () => string)()}
				</div>
			</Item>
			<hr />
		{/if}
		{#if track.type === TrackType.Video && clip instanceof AssetClip && asset.type === AssetType.Video}
			<Item onclick={loopUntilTheEndClicked}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">
						{(clip as AssetClip).loopUntilAudioEnd ? 'check_box' : 'check_box_outline_blank'}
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
					? 'Ctrl+K'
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
					{Reflect.get(get(LL).editor, 'moveClipLeft')()}
				</div>
			</Item>
			<Item shortcut="Ctrl+C" onclick={() => editTimelineAsset('copy', track, clip.id)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_copy</span>{$LL.common.copy()}
				</div>
			</Item>
			<Item shortcut="Ctrl+X" onclick={() => editTimelineAsset('cut', track, clip.id)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_cut</span>{Reflect.get(
						$LL.common,
						'cut'
					)()}
				</div>
			</Item>
			{#if canPasteTimelineAsset(track.type)}
				<Item shortcut="Ctrl+V" onclick={() => pasteTimelineAsset(contextTime, track)}>
					<div class="btn-icon">
						<span class="material-icons-outlined text-sm mr-1">content_paste</span>{Reflect.get(
							$LL.common,
							'paste'
						)()}
					</div>
				</Item>
			{/if}
		{/if}
		{#if selectedClipIds().length <= 1}
			<Item
				shortcut={['delete', 'backspace']}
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
	.clip-waveform > :global(div::part(canvases)),
	.clip-waveform > :global(div::part(progress)) {
		transform: scaleY(var(--waveform-gain));
	}
</style>
