<script lang="ts">
	import { textSelection } from '$lib/editor/selection/textSelection.svelte';
	import ClipCommands from '../ClipCommands.svelte';
	import { normalizeTimeMs } from '$lib/core/time';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { createTimelineDrag, timelineTools } from '../timelineDrag';
	const drag = createTimelineDrag();
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import type { Track } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { flushSync } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		getSnappedTimelineCustomClipTime,
		getTimelineCustomClipLabel,
		GlobalTimedOverlayTimelineClip,
		type TimelineCustomClipLike
	} from './timelineCustomClip';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import {
		selectedClipIds,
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

	let positionLeft = $derived(() => {
		// Si le custom text est visible sur toute la vidéo, on force le début à 0.
		return clip.getAlwaysShow()
			? 0
			: timeToPixels(clip.startTime, globalState.getTimelineState.zoom);
	});

	let contextMenu: ReturnType<typeof ContextMenu> | null = $state(null);
	let menuRequested = $state(false);
	let contextTime = 0;
	const sourceId = $derived(
		clip instanceof GlobalTimedOverlayTimelineClip ? clip.getSourceClipId() : clip.id
	);

	/**
	 * Modifie la source commune à toutes les plages du texte personnalisé.
	 * @returns {Promise<void>} Fin de la saisie, sans changement si elle est annulée.
	 */
	async function editText(): Promise<void> {
		if (sourceId === null) return;
		const source = track.getClipById(sourceId);
		if (!(source instanceof CustomTextClip)) return;
		const original = source.getText();
		const value = await ModalManager.inputModal(
			$LL.editor.customText(),
			original,
			undefined,
			undefined,
			'multiline'
		);
		if (value === original || !value || track.getClipById(source.id) !== source) return;
		if (track.locked) return;
		ProjectHistoryManager.track('edit custom text', () => source.setStyle('text', value));
		globalState.updateVideoPreviewUI();
	}

	function removeClip(_e: MouseEvent): void {
		if (sourceId !== null) {
			editTimelineAsset('delete', track, sourceId);
			return;
		}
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

	/**
	 * Déplace le clip ou une borne, avec la même accroche quel que soit le pointeur.
	 * @param {PointerEvent} event Appui initial.
	 * @param {'left'|'right'} [edge] Borne ciblée, ou déplacement du clip entier.
	 * @returns {void}
	 */
	function startDrag(event: PointerEvent, edge?: 'left' | 'right'): void {
		if (event.button !== 0 || track.locked || track.freeSubtitle) return;
		event.stopPropagation();
		if (!edge) {
			if (
				event.pointerType === 'touch' &&
				sourceId !== null &&
				!isTimelineClipSelected(track, sourceId)
			)
				return;
			selectTimelineClip(track, sourceId);
			if (sourceId === null && typeof clip.id === 'string' && globalState.currentProject) {
				const layer = clip.id.match(/^global-(surah-name|reciter-name)(?:-\d+)?$/)?.[1];
				if (layer) textSelection(globalState.currentProject).layer = layer;
			}
		}
		if (clip.getAlwaysShow()) return;
		const duration = clip.duration;
		const origin = edge === 'right' ? clip.endTime : clip.startTime;
		drag(event, {
			label: edge ? 'resize custom clip' : 'move custom clip',
			move: (point) => {
				const delta = pixelsToTime(
					point.clientX - event.clientX,
					globalState.getTimelineState.zoom
				);
				const target = getSnappedTimelineCustomClipTime(
					Math.max(0, normalizeTimeMs(origin + delta)),
					String(clip.id),
					edge ? 0 : duration
				);
				if (edge === 'left') {
					if (clip.endTime - target >= 100) clip.setStartTime(target);
				} else if (edge === 'right') {
					if (target - clip.startTime >= 100) clip.setEndTime(target);
				} else {
					clip.setStartTime(target);
					clip.setEndTime(target + duration);
				}
			}
		});
	}

	function toggleAlwaysShow(_e: MouseEvent): void {
		// Laisse le clic fermer le menu avant que le changement de style détruise le composant.
		setTimeout(() => {
			ProjectHistoryManager.track('toggle custom clip visibility', () =>
				clip.setStyle('always-show', !clip.getAlwaysShow())
			);
		});
	}
	const montage = $derived(globalState.settings?.shortcuts.MONTAGE);
</script>

<div
	class="absolute inset-0 z-10 border border-[var(--timeline-customtext-clip-border)] bg-[var(--timeline-customtext-clip-color)] rounded-md group overflow-hidden {clip.getAlwaysShow()
		? ''
		: 'cursor-move'} {isTimelineClipSelected(track, sourceId)
		? 'ring-2 ring-inset ring-[var(--accent-primary)]'
		: ''}"
	style="width: {clip.getWidth(globalState.getTimelineState.zoom)}px; left: {positionLeft()}px;"
	data-edit-clip={track.freeSubtitle ? sourceId : undefined}
	data-timeline-selectable-clip={sourceId === null ? undefined : ''}
	oncontextmenu={(e) => {
		e.preventDefault();
		if (track.locked) return;
		selectTimelineClip(track, sourceId, false, true);
		contextTime =
			(clip.getAlwaysShow() ? 0 : clip.startTime) +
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
	data-active-item={isTimelineClipSelected(track, sourceId) || undefined}
	data-timeline-menu
	class:touch-none={(sourceId === null || isTimelineClipSelected(track, sourceId)) &&
		!clip.getAlwaysShow()}
	onpointerdown={(event) => startDrag(event)}
	onclick={(event) => {
		if (event instanceof PointerEvent && event.pointerType === 'touch')
			selectTimelineClip(track, sourceId, !!tools?.multiple);
	}}
>
	<div class="absolute inset-0 z-5 flex overflow-hidden px-2 py-2">
		<div class="flex items-center w-full">
			{#if sourceId !== null && track.getClipById(sourceId)?.audioClipId != null}<span
					class="material-icons-outlined text-sm!">link</span
				>{/if}
			<span class="text-xs text-[var(--text-secondary)] font-medium">
				{getTimelineCustomClipLabel(clip)}
			</span>
		</div>
	</div>

	{#if !clip.getAlwaysShow()}
		<!-- Poignée gauche -->
		<div
			class="timeline-grip touch-none h-full w-1 left-0 cursor-w-resize absolute top-0 bottom-0 z-10"
			data-trim="start"
			onpointerdown={(event) => startDrag(event, 'left')}
		></div>
		<!-- Poignée droite -->
		<div
			class="timeline-grip touch-none h-full w-1 right-0 cursor-w-resize absolute top-0 bottom-0 z-10"
			data-trim="end"
			onpointerdown={(event) => startDrag(event, 'right')}
		></div>
	{/if}
</div>

{#if menuRequested}
	<ContextMenu bind:this={contextMenu}>
		{#if sourceId !== null}<ClipCommands {track} id={sourceId} />{/if}
		{#if clip.type === 'Custom Text'}
			<Item onclick={editText}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">edit</span>{$LL.common.edit()}
				</div>
			</Item>
		{/if}
		{#if sourceId !== null}
			<Item
				shortcut={montage?.COPY.keys}
				onclick={() => editTimelineAsset('copy', track, sourceId!)}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_copy</span>{$LL.common.copy()}
				</div>
			</Item>
			<Item shortcut={montage?.CUT.keys} onclick={() => editTimelineAsset('cut', track, sourceId!)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_cut</span>{$LL.common.cut()}
				</div>
			</Item>
		{/if}
		{#if canPasteTimelineAsset(track.type)}
			<Item shortcut={montage?.PASTE.keys} onclick={() => pasteTimelineAsset(contextTime, track)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_paste</span
					>{$LL.common.paste()}
				</div>
			</Item>
		{/if}
		{#if (sourceId === null || (!track.freeSubtitle && selectedClipIds().length <= 1)) && (!(clip instanceof GlobalTimedOverlayTimelineClip) || clip.canRemove)}
			<Item
				shortcut={sourceId === null ? undefined : montage?.DELETE_SELECTION.keys}
				onclick={removeClip}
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
		{#if !track.freeSubtitle}<Item onclick={toggleAlwaysShow}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">
						{clip.getAlwaysShow() ? 'visibility' : 'visibility_off'}
					</span>{$LL.editor.toggleAlwaysShow()}
				</div></Item
			>{/if}
	</ContextMenu>
{/if}
