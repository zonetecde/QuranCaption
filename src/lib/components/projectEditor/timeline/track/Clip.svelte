<script lang="ts">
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
	import { onDestroy, onMount, untrack } from 'svelte';
	import WaveSurfer from 'wavesurfer.js';
	import ContextMenu, { Item, Divider } from 'svelte-contextmenu';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import { currentMenu } from 'svelte-contextmenu/stores';
	import { showContextMenuInViewport } from '$lib/services/ContextMenuService';
	import { WaveformService } from '$lib/services/WaveformService.svelte.js';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import { normalizeTimelineAudio } from '$lib/services/AudioNormalizationService';
	import {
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
		thumbnailRangeStartMs = 0,
		thumbnailRangeEndMs = Number.POSITIVE_INFINITY
	}: {
		clip: Clip;
		track: Track;
		clipIndex: number;
		thumbnailRangeStartMs: number;
		thumbnailRangeEndMs: number;
	} = $props();

	onDestroy(() => {
		currentMenu.set(null);
		if (trimDragStartX !== null) stopTrim();
		if (clipGesturePointerId !== null) stopClipDragging();
	});

	let canMoveLeft = $state(false);
	let contextMenu: ContextMenu | undefined = $state(undefined); // Initialize context menu state
	const isSelectedAsset = $derived(isTimelineClipSelected(track, clip.id));

	let positionLeft = $derived(() => {
		return (track.getVisualClipStartTime(clipIndex) / 1000) * track.getPixelPerSecond();
	});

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
	let waveformElement: HTMLDivElement | undefined = $state(undefined);
	let trimDragStartX: number | null = $state(null);
	let trimOriginalStartTime = 0;
	let trimOriginalEndTime = 0;
	let trimOriginalSourceStartTime = 0;
	const clipDragHoldDelayMs = 300;
	const clipGestureMoveThresholdPx = 8;
	let clipDragHoldTimer: ReturnType<typeof setTimeout> | null = null;
	let clipContextMenuTimer: ReturnType<typeof setTimeout> | null = null;
	let clipContextMenuOpen = false;
	let clipGesturePointerId: number | null = null;
	let clipGestureStartX = 0;
	let clipGestureStartY = 0;
	let clipGestureScrollElement: HTMLElement | null = null;
	let clipGestureScrollLeft = 0;
	let clipGestureScrollTop = 0;
	let clipGestureDidScroll = false;
	let suppressClipClickUntil = 0;
	let alignedTrimClip: AssetClip | null = null;
	let clipDragStartX: number | null = null;
	let clipDragOriginalStartTime = 0;
	let clipDragVisualStarts: number[] | null = null;
	let timelineVideoThumbnails = $state<Array<TimelineVideoThumbnailSlot & { src: string }>>([]);
	let thumbnailRequestId = 0;
	const VIDEO_CLIP_SNAP_DISTANCE_PX = 8;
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
	let waveformWidth = $derived((asset.duration.ms / 1000) * track.getPixelPerSecond());
	let waveformOffset = $derived(
		(((clip instanceof AssetClip ? clip.sourceStartTime : 0) ?? 0) / 1000) *
			track.getPixelPerSecond()
	);

	$effect(() => {
		if (globalState.settings?.defaultValuesSettings.showTimelineVideoThumbnails === false) {
			timelineVideoThumbnails = [];
			return;
		}
		// Le relâchement du trim déclenche une seule extraction avec l'offset source final.
		if (trimDragStartX !== null) return;
		if (
			!(clip instanceof AssetClip) ||
			track.type !== TrackType.Video ||
			asset.type !== AssetType.Video
		) {
			timelineVideoThumbnails = [];
			return;
		}
		const visualClipStartMs = track.getVisualClipStartTime(clipIndex);
		const slots = getVisibleTimelineVideoThumbnailSlots({
			clipStartMs: visualClipStartMs,
			clipEndMs: visualClipStartMs + clip.duration,
			sourceStartMs: clip.sourceStartTime ?? 0,
			sourceDurationMs: asset.duration.ms,
			viewportStartMs: thumbnailRangeStartMs,
			viewportEndMs: thumbnailRangeEndMs,
			zoom: track.getPixelPerSecond(),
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
	 * Accroche les bords d'un clip audio ou vidéo aux repères de la timeline.
	 * @param {number} time Position brute du bord gauche en millisecondes.
	 * @param {number[]} edgeOffsets Décalages des bords à comparer depuis la position brute.
	 * @param {Clip | null} previousClip Clip précédent éventuel.
	 * @param {Clip | null} nextClip Clip suivant éventuel.
	 * @param {boolean} includeOppositeTrack Indique si les bords de la piste audio/vidéo opposée doivent être utilisés.
	 * @returns {number} Position du bord gauche, accrochée si un repère est assez proche.
	 */
	function getSnappedAssetClipTime(
		time: number,
		edgeOffsets: number[],
		previousClip: Clip | null = null,
		nextClip: Clip | null = null,
		includeOppositeTrack: boolean = false
	): number {
		if (
			track.type !== TrackType.Video &&
			(!includeOppositeTrack || track.type !== TrackType.Audio)
		) {
			return time;
		}
		const thresholdMs =
			(VIDEO_CLIP_SNAP_DISTANCE_PX / Math.max(track.getPixelPerSecond(), 0.0001)) * 1000;
		let snappedTime = time;
		let closestDistance = thresholdMs + 1;
		const oppositeTrackType = track.type === TrackType.Video ? TrackType.Audio : TrackType.Video;
		const oppositeTrack = includeOppositeTrack
			? globalState.currentProject?.content.timeline.tracks.find(
					(timelineTrack) => timelineTrack.type === oppositeTrackType
				)
			: null;
		const snapPoints = [
			...(track.type === TrackType.Video
				? (globalState.getSubtitleTrack?.clips ?? []).flatMap((subtitleClip) => [
						subtitleClip.startTime,
						subtitleClip.endTime
					])
				: []),
			...(oppositeTrack?.clips ?? []).flatMap((oppositeClip) => [
				oppositeClip.startTime,
				oppositeClip.endTime
			])
		];

		for (const snapPoint of snapPoints) {
			for (const edgeOffset of edgeOffsets) {
				const candidateTime = snapPoint - edgeOffset;
				const distance = Math.abs(candidateTime - time);
				if (distance <= thresholdMs && distance < closestDistance) {
					snappedTime = candidateTime;
					closestDistance = distance;
				}
			}
		}
		if (previousClip) {
			const candidateTime = previousClip.endTime + 1;
			const distance = Math.abs(candidateTime - time);
			if (distance <= thresholdMs && distance < closestDistance) {
				snappedTime = candidateTime;
				closestDistance = distance;
			}
		}
		if (nextClip) {
			const candidateTime = nextClip.startTime - Math.max(...edgeOffsets) - 1;
			const distance = Math.abs(candidateTime - time);
			if (distance <= thresholdMs && distance < closestDistance) snappedTime = candidateTime;
		}

		return snappedTime;
	}

	/**
	 * Waits for a long press before starting horizontal clip movement.
	 * @param {PointerEvent} event Initial pointer event.
	 * @returns {void}
	 */
	function startClipDragging(event: PointerEvent): void {
		if (
			!event.isPrimary ||
			event.button !== 0 ||
			!canMove ||
			clipGesturePointerId !== null ||
			(event.target instanceof Element && event.target.closest('button, .asset-trim-handle'))
		)
			return;

		event.preventDefault();
		clipGesturePointerId = event.pointerId;
		clipGestureStartX = event.clientX;
		clipGestureStartY = event.clientY;
		clipGestureScrollElement = (event.currentTarget as HTMLElement).closest<HTMLElement>(
			'.timeline-tracks'
		);
		clipGestureScrollLeft = clipGestureScrollElement?.scrollLeft ?? 0;
		clipGestureScrollTop = clipGestureScrollElement?.scrollTop ?? 0;
		clipGestureDidScroll = false;
		clipDragHoldTimer = setTimeout(activateClipDragging, clipDragHoldDelayMs);
		clipContextMenuTimer = setTimeout(openClipContextMenu, 650, event);
		document.addEventListener('pointermove', handlePendingClipGesture);
		document.addEventListener('pointerup', stopClipDragging);
		document.addEventListener('pointercancel', stopClipDragging);
	}

	/**
	 * Opens the asset menu while keeping the held clip ready to drag.
	 * @param {PointerEvent} event Initial pointer event used to position the menu.
	 * @returns {void}
	 */
	function openClipContextMenu(event: PointerEvent): void {
		if (event.pointerId !== clipGesturePointerId || clipGestureDidScroll) return;
		clipContextMenuTimer = null;
		clipContextMenuOpen = true;
		canMoveLeft = track.getAssetClipLeftStart(clip.id) !== null;
		void showContextMenuInViewport(contextMenu, event);
	}

	/**
	 * Activates clip movement once the hold delay has elapsed.
	 * @returns {void}
	 */
	function activateClipDragging(): void {
		if (clipGesturePointerId === null) return;

		clipDragHoldTimer = null;
		document.removeEventListener('pointermove', handlePendingClipGesture);
		ProjectHistoryManager.begin('move asset clip');
		clipDragVisualStarts =
			track.type === TrackType.Video &&
			track.shouldUseVideoCrossfadeVisualTiming() &&
			!track.hasExplicitVideoClipTiming()
				? track.clips.map((_, index) => track.getVisualClipStartTime(index))
				: null;
		clipDragStartX = clipGestureStartX;
		clipDragOriginalStartTime = clipDragVisualStarts?.[clipIndex] ?? clip.startTime;
		globalState.getTimelineState.showCursor = false;
		document.addEventListener('pointermove', moveClip);
	}

	/**
	 * Scrolls the timeline when movement starts before the long press delay.
	 * @param {PointerEvent} event Pointer movement event.
	 * @returns {void}
	 */
	function handlePendingClipGesture(event: PointerEvent): void {
		if (event.pointerId !== clipGesturePointerId) return;

		const deltaX = event.clientX - clipGestureStartX;
		const deltaY = event.clientY - clipGestureStartY;
		if (!clipGestureDidScroll && Math.hypot(deltaX, deltaY) < clipGestureMoveThresholdPx) return;

		if (clipDragHoldTimer !== null) clearTimeout(clipDragHoldTimer);
		if (clipContextMenuTimer !== null) clearTimeout(clipContextMenuTimer);
		clipDragHoldTimer = null;
		clipContextMenuTimer = null;
		clipGestureDidScroll = true;
		if (clipGestureScrollElement) {
			clipGestureScrollElement.scrollLeft = clipGestureScrollLeft - deltaX;
			clipGestureScrollElement.scrollTop = clipGestureScrollTop - deltaY;
		}
		event.preventDefault();
	}

	/**
	 * Moves the clip without crossing neighboring clips.
	 * @param {PointerEvent} event Pointer movement event.
	 * @returns {void}
	 */
	function moveClip(event: PointerEvent): void {
		if (clipDragStartX === null || event.pointerId !== clipGesturePointerId) return;
		if (
			Math.hypot(event.clientX - clipGestureStartX, event.clientY - clipGestureStartY) >=
			clipGestureMoveThresholdPx
		) {
			if (clipContextMenuTimer !== null) clearTimeout(clipContextMenuTimer);
			clipContextMenuTimer = null;
			if (clipContextMenuOpen) currentMenu.set(null);
			clipContextMenuOpen = false;
		}
		event.preventDefault();
		const deltaMs = Math.round(
			((event.clientX - clipDragStartX) / track.getPixelPerSecond()) * 1000
		);
		const visualStarts = clipDragVisualStarts;
		if (visualStarts) {
			if (deltaMs === 0) return;
			track.clips.forEach((trackClip, index) => {
				trackClip.startTime = visualStarts[index];
				trackClip.endTime = visualStarts[index] + trackClip.duration;
			});
			clipDragVisualStarts = null;
		}
		const previousClip = track.getClipBefore(clip.id);
		const nextClip = track.getClipAfter(clip.id);
		const allowCrossfadeOverlap =
			track.type === TrackType.Video &&
			String(globalState.getStyle('global', 'video-clip-transition')?.value ?? 'none') ===
				'crossfade';
		const minimumStart = previousClip
			? allowCrossfadeOverlap
				? Math.max(previousClip.startTime + 1, previousClip.endTime - clip.duration + 1)
				: previousClip.endTime + 1
			: 0;
		const maximumStart = nextClip
			? allowCrossfadeOverlap
				? Math.min(nextClip.startTime - 1, nextClip.endTime - clip.duration - 1)
				: nextClip.startTime - clip.duration - 1
			: Number.POSITIVE_INFINITY;
		const rawStart = clipDragOriginalStartTime + deltaMs;
		const snappedStart = getSnappedAssetClipTime(
			rawStart,
			[0, clip.duration],
			previousClip,
			nextClip,
			true
		);
		const newStart = Math.max(minimumStart, Math.min(maximumStart, snappedStart));

		clip.startTime = newStart;
		clip.endTime = newStart + clip.duration;
	}

	/**
	 * Ends clip movement and creates one undo/redo entry.
	 * @param {PointerEvent} [event] Pointer release event.
	 * @returns {void}
	 */
	function stopClipDragging(event?: PointerEvent): void {
		if (event && event.pointerId !== clipGesturePointerId) return;

		const didActivateDragging = clipDragStartX !== null;
		if (clipDragHoldTimer !== null) clearTimeout(clipDragHoldTimer);
		if (clipContextMenuTimer !== null) clearTimeout(clipContextMenuTimer);
		if (clipGestureDidScroll || didActivateDragging)
			suppressClipClickUntil = performance.now() + 500;
		clipDragHoldTimer = null;
		clipContextMenuTimer = null;
		clipContextMenuOpen = false;
		clipGesturePointerId = null;
		clipGestureScrollElement = null;
		clipGestureDidScroll = false;
		clipDragStartX = null;
		clipDragVisualStarts = null;
		document.removeEventListener('pointermove', handlePendingClipGesture);
		document.removeEventListener('pointermove', moveClip);
		document.removeEventListener('pointerup', stopClipDragging);
		document.removeEventListener('pointercancel', stopClipDragging);
		if (!didActivateDragging) return;

		globalState.getTimelineState.showCursor = true;
		globalState.getTimelineState.movePreviewTo = globalState.getTimelineState.cursorPosition + 1;
		ProjectHistoryManager.commit();
	}

	/**
	 * Starts non-destructive trimming on one clip edge.
	 * @param {'left' | 'right'} edge Edge being manipulated.
	 * @param {PointerEvent} event Initial pointer event.
	 * @returns {void}
	 */
	function startTrim(edge: 'left' | 'right', event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0 || !(clip instanceof AssetClip) || !canTrim) return;
		event.preventDefault();
		event.stopPropagation();
		ProjectHistoryManager.begin('trim asset clip');
		trimDragStartX = event.clientX;
		trimOriginalStartTime = clip.startTime;
		trimOriginalEndTime = clip.endTime;
		trimOriginalSourceStartTime = clip.sourceStartTime ?? 0;
		if (asset.type === AssetType.Video && track.getAlignedAssetClip(clip) === clip) {
			const oppositeType = track.type === TrackType.Video ? TrackType.Audio : TrackType.Video;
			const oppositeTrack = globalState.currentProject?.content.timeline.tracks.find(
				(candidate) => candidate.type === oppositeType
			);
			alignedTrimClip = oppositeTrack?.getAlignedAssetClip(clip) ?? null;
		}
		globalState.getTimelineState.showCursor = false;
		document.addEventListener('pointermove', edge === 'left' ? trimLeft : trimRight);
		document.addEventListener('pointerup', stopTrim);
		document.addEventListener('pointercancel', stopTrim);
	}

	/**
	 * Trims the left edge while preserving the source offset.
	 * @param {PointerEvent} event Pointer movement event.
	 * @returns {void}
	 */
	function trimLeft(event: PointerEvent): void {
		if (trimDragStartX === null || !(clip instanceof AssetClip)) return;
		const deltaMs = Math.round(
			((event.clientX - trimDragStartX) / track.getPixelPerSecond()) * 1000
		);
		const previousClip =
			track.type === TrackType.Audio
				? alignedTrimClip && globalState.getVideoTrack.getClipBefore(alignedTrimClip.id)
				: track.getClipBefore(clip.id);
		const minimumStart = Math.max(
			0,
			asset.type === AssetType.Image ? 0 : trimOriginalStartTime - trimOriginalSourceStartTime,
			previousClip ? previousClip.endTime + 1 : 0
		);
		const rawStart = getSnappedAssetClipTime(trimOriginalStartTime + deltaMs, [0], previousClip);
		const newStart = Math.min(trimOriginalEndTime - 100, Math.max(minimumStart, rawStart));

		const sourceStartTime =
			asset.type === AssetType.Image
				? 0
				: trimOriginalSourceStartTime + (newStart - trimOriginalStartTime);
		for (const trimmedClip of alignedTrimClip ? [clip, alignedTrimClip] : [clip]) {
			trimmedClip.startTime = newStart;
			trimmedClip.duration = trimmedClip.endTime - newStart;
			trimmedClip.sourceStartTime = sourceStartTime;
		}
	}

	/**
	 * Trims the right edge within the source and neighboring clip limits.
	 * @param {PointerEvent} event Pointer movement event.
	 * @returns {void}
	 */
	function trimRight(event: PointerEvent): void {
		if (trimDragStartX === null || !(clip instanceof AssetClip)) return;
		const deltaMs = Math.round(
			((event.clientX - trimDragStartX) / track.getPixelPerSecond()) * 1000
		);
		const nextClip =
			track.type === TrackType.Audio
				? alignedTrimClip && globalState.getVideoTrack.getClipAfter(alignedTrimClip.id)
				: track.getClipAfter(clip.id);
		const sourceEndTime =
			trimOriginalSourceStartTime + (trimOriginalEndTime - trimOriginalStartTime);
		const maximumEnd = Math.min(
			asset.type === AssetType.Image
				? Number.POSITIVE_INFINITY
				: trimOriginalEndTime + Math.max(0, asset.duration.ms - sourceEndTime),
			nextClip ? nextClip.startTime - 1 : Number.POSITIVE_INFINITY
		);
		const rawEnd = getSnappedAssetClipTime(trimOriginalEndTime + deltaMs, [0], null, nextClip);
		const newEnd = Math.max(trimOriginalStartTime + 100, Math.min(maximumEnd, rawEnd));

		for (const trimmedClip of alignedTrimClip ? [clip, alignedTrimClip] : [clip]) {
			trimmedClip.endTime = newEnd;
			trimmedClip.duration = newEnd - trimmedClip.startTime;
		}
	}

	/**
	 * Ends trimming and creates one undo/redo entry.
	 * @returns {void}
	 */
	function stopTrim(): void {
		if (track.type === TrackType.Audio) {
			track.clips.sort((left, right) => left.startTime - right.startTime);
		} else if (alignedTrimClip) {
			globalState.getAudioTrack.clips.sort((left, right) => left.startTime - right.startTime);
		}
		alignedTrimClip = null;
		trimDragStartX = null;
		document.removeEventListener('pointermove', trimLeft);
		document.removeEventListener('pointermove', trimRight);
		document.removeEventListener('pointerup', stopTrim);
		document.removeEventListener('pointercancel', stopTrim);
		globalState.getTimelineState.showCursor = true;
		globalState.getTimelineState.movePreviewTo = globalState.getTimelineState.cursorPosition + 1;
		ProjectHistoryManager.commit();
	}

	/**
	 * Règle le gain du clip audio sélectionné.
	 * @param {Event} event Modification du curseur de volume.
	 * @returns {void}
	 */
	function setClipAudioVolume(event: Event): void {
		if (!(clip instanceof AssetClip)) return;
		clip.volumePercent = Number((event.currentTarget as HTMLInputElement).value);
	}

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

	/**
	 * Retourne la hauteur actuelle du conteneur de waveform.
	 * @returns {number | 'auto'} Hauteur à appliquer à WaveSurfer.
	 */
	function getWaveformHeight(): number | 'auto' {
		const height = waveformElement?.clientHeight ?? 0;
		return height > 0 ? height : 'auto';
	}

	/**
	 * Ajuste la waveform à la hauteur visible du clip audio.
	 * @returns {void}
	 */
	function resizeWaveformToContainer(): void {
		if (!wavesurfer || !waveformElement) return;

		const height = getWaveformHeight();
		if (height === 'auto') return;

		wavesurfer.setOptions({ height });
	}

	onMount(() => {
		window.addEventListener('qurancaption-release-asset-media', releaseWaveformForAsset);
		return () => {
			window.removeEventListener('qurancaption-release-asset-media', releaseWaveformForAsset);
		};
	});

	$effect(() => {
		if (!waveformElement) return;

		const resizeObserver = new ResizeObserver(resizeWaveformToContainer);
		resizeObserver.observe(waveformElement);

		return () => resizeObserver.disconnect();
	});

	$effect(() => {
		if (
			(asset.duration.ms < 45 * 60 * 1000 || clip.showWaveform) &&
			globalState.settings?.persistentUiState.showWaveforms &&
			track.type === TrackType.Audio
		) {
			// On dépend de refreshVersion pour forcer le recalcul si besoin
			const _v = WaveformService.refreshVersion;
			const _mediaReloadToken = asset.mediaReloadToken;

			untrack(async () => {
				if (wavesurfer) {
					wavesurfer.destroy();
					wavesurfer = undefined;
				}

				try {
					const peaks = await WaveformService.getPeaks(asset.filePath);
					wavesurfer = WaveSurfer.create({
						container: waveformElement ?? '#clip-' + clip.id,
						waveColor: '#9d99cc',
						progressColor: '#9d99cc',
						url: file,
						peaks: [peaks], // Pass peaks to avoid decoding
						duration: asset.duration.ms / 1000,
						height: getWaveformHeight()
					});
					resizeWaveformToContainer();
				} catch (e) {
					console.error('Failed to load waveform:', e);
				}
			});
		}

		return () => {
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
		const imageClip = clip;
		const value = Number((event.currentTarget as HTMLInputElement).value);
		ProjectHistoryManager.track('set image zoom end', () => {
			imageClip.imageZoomEnd = Math.min(3, Math.max(1, value));
		});
	}

	function removeClip() {
		setTimeout(() => {
			if (track.type === TrackType.Video && globalState.getStylesState.isSelectedVideo(clip.id)) {
				globalState.getStylesState.removeVideoSelection(clip.id);
			}
			track.removeClip(clip.id);
		});
	}

	/**
	 * Coupe le clip multimédia courant au niveau du curseur de la timeline.
	 * @returns {void}
	 */
	function splitAssetClipFromContextMenu(): void {
		if (!(clip instanceof AssetClip)) return;

		const didSplit = track.splitAssetClip(clip.id);
		if (!didSplit) return;

		globalState.currentProject?.detail.updateVideoDetailAttributes();
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Ouvre les réglages de l'effet choisi pour le clip audio courant.
	 * @param {AudioEffectId} effect Effet présélectionné.
	 * @returns {void}
	 */
	function openAudioEffectFromContextMenu(effect: AudioEffectId): void {
		currentMenu.set(null);
		void ModalManager.audioEffectsModal(clip.id, effect);
	}

	function handleClipClick(event: MouseEvent) {
		if (performance.now() < suppressClipClickUntil) {
			event.stopPropagation();
			return;
		}

		if (globalState.getTimelineState.wasCursorDragged) {
			globalState.getTimelineState.wasCursorDragged = false;
			return;
		}

		const project = globalState.currentProject;
		if (
			!project ||
			event.button !== 0 ||
			clip.type !== 'Asset' ||
			(event.target instanceof Element && event.target.closest('button, .asset-trim-handle'))
		)
			return;

		let selectedClipId: number | null = clip.id;
		if (
			track.type === TrackType.Video &&
			project.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			clip instanceof AssetClip
		) {
			const styles = globalState.getStylesState;
			if (event.ctrlKey || event.metaKey) {
				styles.toggleVideoSelection(clip);
			} else {
				styles.selectOnlyVideo(clip);
			}
			if (!styles.isSelectedVideo(clip.id))
				selectedClipId = styles.selectedVideos.at(-1)?.id ?? null;
		}
		selectTimelineClip(track, selectedClipId);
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
	style="width: {clip.getWidth()}px; left: {positionLeft()}px; touch-action: {canMove
		? 'none'
		: 'auto'};"
	data-timeline-selectable-clip
	onclick={handleClipClick}
	onpointerdown={startClipDragging}
	oncontextmenu={(e) => {
		if (clipDragStartX !== null) {
			e.preventDefault();
			e.stopPropagation();
			return;
		}
		canMoveLeft = track.getAssetClipLeftStart(clip.id) !== null;
		void showContextMenuInViewport(contextMenu, e);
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
		<div class="absolute inset-0 overflow-hidden">
			<div
				class="clip-waveform h-full will-change-transform"
				style:--waveform-gain={Math.min(
					2,
					Math.max(0, clip instanceof AssetClip ? clip.volumePercent / 100 : 1)
				)}
				style="width: {waveformWidth}px; transform: translateX(-{waveformOffset}px);"
				id={'clip-' + clip.id}
				bind:this={waveformElement}
			></div>
		</div>
	{:else if asset.duration.ms >= 45 * 60 * 1000 && globalState.settings?.persistentUiState.showWaveforms && track.type === TrackType.Audio}
		<div class="h-full w-full" onclick={() => (clip.showWaveform = true)}>
			{get(LL).editor.clickToGenerateWaveform()}
		</div>
	{:else}
		<div class="absolute inset-0 z-5 flex overflow-hidden px-2 py-2">
			<span class="text-xs text-[var(--text-secondary)] font-medium">{asset.fileName}</span>
		</div>
	{/if}

	<section class="absolute bottom-0.5 left-0.5 z-5">
		<!-- delete clip -->
		<button
			class="text-[var(--text-secondary)] text-sm cursor-pointer opacity-0 group-hover:opacity-100"
			onclick={(e) => {
				e.stopPropagation();
				removeClip();
			}}
		>
			<span class="material-icons">delete</span>
		</button>
	</section>

	{#if canTrim}
		<div
			class="asset-trim-handle absolute inset-y-0 left-0 z-30 w-11 max-w-[40%] cursor-ew-resize touch-none"
			onpointerdown={(event) => startTrim('left', event)}
		>
			<div class="absolute inset-y-1 left-1 w-1 rounded-full bg-white/70"></div>
		</div>
		<div
			class="asset-trim-handle absolute inset-y-0 right-0 z-30 w-11 max-w-[40%] cursor-ew-resize touch-none"
			onpointerdown={(event) => startTrim('right', event)}
		>
			<div class="absolute inset-y-1 right-1 w-1 rounded-full bg-white/70"></div>
		</div>
	{/if}
</div>

<ContextMenu bind:this={contextMenu}>
	{#if track.type === TrackType.Video && clip instanceof AssetClip && asset.type === AssetType.Image}
		<Item autoclose={false} on:click={toggleImageZoom}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">
					{clip.animateImageZoom ? 'check_box' : 'check_box_outline_blank'}
				</span>
				{(Reflect.get(get(LL).editor, 'animateImageZoom') as () => string)()}
			</div>
		</Item>
		{#if clip.animateImageZoom}
			<li data-autoclose="false" class="px-2 py-1.5 text-sm text-[var(--text-primary)]">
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
					onfocus={() => ProjectHistoryManager.begin('set image zoom end')}
					oninput={setImageZoomEnd}
					onblur={() => ProjectHistoryManager.commit()}
				/>
			</li>
		{/if}
		<Divider />
	{/if}
	{#if track.type === TrackType.Audio && clip instanceof AssetClip}
		<li data-autoclose="false" class="px-2 py-1.5 text-sm text-[var(--text-primary)]">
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
				onfocus={() => ProjectHistoryManager.begin('set audio clip volume')}
				oninput={setClipAudioVolume}
				onblur={() => ProjectHistoryManager.commit()}
			/>
		</li>
		<Divider />
		<Item
			on:click={() => {
				currentMenu.set(null);
				void normalizeTimelineAudio();
			}}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">equalizer</span>
				{Reflect.get($LL.tools, 'normalizeAudio')()}
			</div>
		</Item>
		<Item on:click={() => openAudioEffectFromContextMenu('denoise')}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">hearing</span>
				{get(LL).tools.denoise()}
			</div>
		</Item>
		<Item on:click={() => openAudioEffectFromContextMenu('clarity')}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">record_voice_over</span>
				{get(LL).tools.clarity()}
			</div>
		</Item>
		<Item on:click={() => openAudioEffectFromContextMenu('echo')}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">graphic_eq</span>
				{get(LL).tools.echo()}
			</div>
		</Item>
		<Item on:click={() => openAudioEffectFromContextMenu('reverb')}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">surround_sound</span>
				{get(LL).tools.reverb()}
			</div>
		</Item>
		<Divider />
	{/if}
	{#if clip instanceof AssetClip && (asset.type === AssetType.Audio || asset.type === AssetType.Video)}
		<Item
			on:click={() => {
				currentMenu.set(null);
				void ModalManager.mediaSpeedModal(clip.id);
			}}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">speed</span>
				{(Reflect.get(get(LL).tools, 'mediaSpeed') as () => string)()}
			</div>
		</Item>
		<Divider />
	{/if}
	{#if track.type === TrackType.Video && clip instanceof AssetClip && asset.type === AssetType.Video}
		<Item on:click={loopUntilTheEndClicked}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">
					{(clip as AssetClip).loopUntilAudioEnd ? 'check_box' : 'check_box_outline_blank'}
				</span>
				{get(LL).editor.loopUntilTheEnd()}
			</div>
		</Item>
		<Divider />
	{/if}
	{#if canTrim}
		<Item on:click={splitAssetClipFromContextMenu}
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
			class="disabled:cursor-not-allowed disabled:opacity-50"
			on:click={() => track.moveAssetClipLeft(clip.id)}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1" aria-hidden="true">
					align_horizontal_left
				</span>
				{Reflect.get(get(LL).editor, 'moveClipLeft')()}
			</div>
		</Item>
		<Item on:click={() => editTimelineAsset('copy', track, clip.id)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_copy</span>{$LL.common.copy()}
			</div>
		</Item>
		<Item on:click={() => editTimelineAsset('cut', track, clip.id)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_cut</span>{Reflect.get(
					$LL.common,
					'cut'
				)()}
			</div>
		</Item>
		{#if track.type === TrackType.Audio && canPasteTimelineAsset(track.type)}
			<Item on:click={() => pasteTimelineAsset()}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_paste</span>{Reflect.get(
						$LL.common,
						'paste'
					)()}
				</div>
			</Item>
		{/if}
	{/if}
	<Item on:click={removeClip}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">remove</span>{get(LL).editor.removeClip()}
		</div></Item
	>
</ContextMenu>

<style>
	.clip-waveform > :global(div::part(canvases)),
	.clip-waveform > :global(div::part(progress)) {
		transform: scaleY(var(--waveform-gain));
	}
</style>
