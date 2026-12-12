<script lang="ts">
	import { timeToPixels, pixelsToTime } from '$lib/classes/timelineGeometry';
	import type { Track } from '$lib/classes';
	import { globalState } from '$lib/runes/main.svelte';
	import ContextMenu, { Item } from 'svelte-contextmenu';
	import { currentMenu } from 'svelte-contextmenu/stores';
	import { onDestroy } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		getSnappedTimelineCustomClipTime,
		getTimelineCustomClipLabel,
		GlobalTimedOverlayTimelineClip,
		type TimelineCustomClipLike
	} from './timelineCustomClip';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import {
		canPasteTimelineAsset,
		editTimelineAsset,
		isTimelineClipSelected,
		pasteTimelineAsset,
		selectTimelineClip
	} from '../timelineAssetClipboard.svelte';

	let {
		clip = $bindable(),
		track = $bindable()
	}: {
		clip: TimelineCustomClipLike;
		track: Track;
	} = $props();

	onDestroy(() => {
		currentMenu.set(null);
	});

	let positionLeft = $derived(() => {
		// Si le custom text est visible sur toute la vidéo, on force le début à 0.
		return clip.getAlwaysShow() ? 0 : timeToPixels(clip.startTime, track.getPixelPerSecond());
	});

	let contextMenu: ContextMenu | null = null;
	let contextTime = 0;
	const sourceId = $derived(
		clip instanceof GlobalTimedOverlayTimelineClip ? clip.getSourceClipId() : clip.id
	);

	/** Drag resizing state */
	let dragStartX: number | null = null;
	/** Drag whole clip state */
	let clipDragStartX: number | null = null;
	let originalStartTime = 0;
	let originalDuration = 0;

	function removeClip(_e: MouseEvent): void {
		if (clip instanceof GlobalTimedOverlayTimelineClip) {
			const sourceClipId = clip.getSourceClipId();
			if (sourceClipId === null) return;
			setTimeout(() => {
				track.removeClip(sourceClipId);
			});
			return;
		}
		setTimeout(() => {
			track.removeClip(Number(clip.id));
		});
	}

	// --- Redimensionnement gauche ---
	function startLeftDragging(e: MouseEvent) {
		if (e.button !== 0 || clip.getAlwaysShow()) return; // pas de drag si always-show
		ProjectHistoryManager.begin('resize custom clip');
		dragStartX = e.clientX;
		globalState.getTimelineState.showCursor = false;
		document.addEventListener('mousemove', onLeftDragging);
		document.addEventListener('mouseup', stopLeftDragging);
	}

	function onLeftDragging(_e: MouseEvent) {
		if (dragStartX === null) return;
		const cursorPosition = globalState.currentProject?.projectEditorState.timeline.cursorPosition;
		if (cursorPosition === undefined) return;
		const newStart = getSnappedTimelineCustomClipTime(cursorPosition, String(clip.id));
		// Durée minimale 100ms
		if (clip.endTime - newStart < 100) return;
		clip.setStartTime(newStart);
	}

	function stopLeftDragging() {
		dragStartX = null;
		document.removeEventListener('mousemove', onLeftDragging);
		document.removeEventListener('mouseup', stopLeftDragging);
		globalState.getTimelineState.showCursor = true;
		ProjectHistoryManager.commit();
	}

	// --- Redimensionnement droite ---
	function startRightDragging(e: MouseEvent) {
		if (e.button !== 0 || clip.getAlwaysShow()) return;
		ProjectHistoryManager.begin('resize custom clip');
		dragStartX = e.clientX;
		globalState.getTimelineState.showCursor = false;
		document.addEventListener('mousemove', onRightDragging);
		document.addEventListener('mouseup', stopRightDragging);
	}

	function onRightDragging(_e: MouseEvent) {
		if (dragStartX === null) return;
		const cursorPosition = globalState.currentProject?.projectEditorState.timeline.cursorPosition;
		if (cursorPosition === undefined) return;
		const newEnd = getSnappedTimelineCustomClipTime(cursorPosition, String(clip.id));
		if (newEnd - clip.startTime < 100) return;
		clip.setEndTime(newEnd);
	}

	function stopRightDragging() {
		dragStartX = null;
		document.removeEventListener('mousemove', onRightDragging);
		document.removeEventListener('mouseup', stopRightDragging);
		globalState.getTimelineState.showCursor = true;
		ProjectHistoryManager.commit();
	}

	// --- Déplacement complet du clip ---
	function startClipDragging(e: MouseEvent) {
		// Empêche le drag si on clique sur les poignées (géré séparément) ou si always-show
		if (e.button !== 0) return;
		selectTimelineClip(track, sourceId);
		if (clip.getAlwaysShow()) return;
		// Ignore si on a commencé sur une poignée (largeur 1px) - déjà capturé par leurs handlers.
		ProjectHistoryManager.begin('move custom clip');
		clipDragStartX = e.clientX;
		originalStartTime = clip.startTime;
		originalDuration = clip.duration; // conserver la durée
		globalState.getTimelineState.showCursor = false;
		document.addEventListener('mousemove', onClipDragging);
		document.addEventListener('mouseup', stopClipDragging);
	}

	function onClipDragging(e: MouseEvent) {
		if (clipDragStartX === null) return;
		const deltaPixels = e.clientX - clipDragStartX;
		const deltaMs = pixelsToTime(deltaPixels, track.getPixelPerSecond());
		const rawStart = Math.max(0, Math.round(originalStartTime + deltaMs));
		const newStart = getSnappedTimelineCustomClipTime(rawStart, String(clip.id), originalDuration);
		const newEnd = newStart + originalDuration;
		clip.setStartTime(newStart);
		clip.setEndTime(newEnd);
	}

	function stopClipDragging() {
		clipDragStartX = null;
		document.removeEventListener('mousemove', onClipDragging);
		document.removeEventListener('mouseup', stopClipDragging);
		globalState.getTimelineState.showCursor = true;
		ProjectHistoryManager.commit();
	}

	function toggleAlwaysShow(_e: MouseEvent): void {
		// Laisse le clic fermer le menu avant que le changement de style détruise le composant.
		setTimeout(() => {
			clip.setStyle('always-show', !clip.getAlwaysShow());
		});
	}
</script>

<div
	class="absolute inset-0 z-10 border border-[var(--timeline-customtext-clip-border)] bg-[var(--timeline-customtext-clip-color)] rounded-md group overflow-hidden {clip.getAlwaysShow()
		? ''
		: 'cursor-move'} {isTimelineClipSelected(track, sourceId)
		? 'ring-2 ring-inset ring-[var(--accent-primary)]'
		: ''}"
	style="width: {clip.getWidth()}px; left: {positionLeft()}px;"
	data-timeline-selectable-clip={sourceId === null ? undefined : ''}
	oncontextmenu={(e) => {
		e.preventDefault();
		contextTime =
			(clip.getAlwaysShow() ? 0 : clip.startTime) +
			pixelsToTime(
				e.clientX - e.currentTarget.getBoundingClientRect().left,
				track.getPixelPerSecond()
			);
		contextMenu!.show(e);
	}}
	onmousedown={startClipDragging}
>
	<div class="absolute inset-0 z-5 flex overflow-hidden px-2 py-2">
		<div class="flex items-center w-full">
			<span class="text-xs text-[var(--text-secondary)] font-medium">
				{getTimelineCustomClipLabel(clip)}
			</span>
		</div>
	</div>

	{#if !clip.getAlwaysShow()}
		<!-- Poignée gauche -->
		<div
			class="h-full w-1 left-0 cursor-w-resize absolute top-0 bottom-0 z-10"
			onmousedown={(e) => {
				e.stopPropagation();
				startLeftDragging(e);
			}}
		></div>
		<!-- Poignée droite -->
		<div
			class="h-full w-1 right-0 cursor-w-resize absolute top-0 bottom-0 z-10"
			onmousedown={(e) => {
				e.stopPropagation();
				startRightDragging(e);
			}}
		></div>
	{/if}
</div>

<ContextMenu bind:this={contextMenu}>
	{#if sourceId !== null}
		<Item on:click={() => editTimelineAsset('copy', track, sourceId!)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_copy</span>{$LL.common.copy()}
			</div>
		</Item>
		<Item on:click={() => editTimelineAsset('cut', track, sourceId!)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_cut</span>{Reflect.get(
					$LL.common,
					'cut'
				)()}
			</div>
		</Item>
	{/if}
	{#if canPasteTimelineAsset(track.type)}
		<Item on:click={() => pasteTimelineAsset(contextTime)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">content_paste</span>{Reflect.get(
					$LL.common,
					'paste'
				)()}
			</div>
		</Item>
	{/if}
	{#if !(clip instanceof GlobalTimedOverlayTimelineClip) || clip.canRemove}
		<Item on:click={removeClip}
			><div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">remove</span>{clip.type ===
				'Custom Image'
					? ((
							$LL.editor as typeof $LL.editor & { removeCustomImage?: () => string }
						).removeCustomImage?.() ?? `${$LL.common.remove()} ${$LL.editor.customImage()}`)
					: $LL.editor.removeCustomText()}
			</div></Item
		>
	{/if}
	<Item on:click={toggleAlwaysShow}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">
				{clip.getAlwaysShow() ? 'visibility' : 'visibility_off'}
			</span>{$LL.editor.toggleAlwaysShow()}
		</div></Item
	>
</ContextMenu>
