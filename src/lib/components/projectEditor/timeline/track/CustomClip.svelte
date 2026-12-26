<script lang="ts">
	import { getContext as readContext } from 'svelte';
	const view = readContext<() => number>('timeline-zoom');
	const timelineZoom = $derived(view?.() ?? globalState.getTimelineState.zoom);
	import { inspector, textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import ClipEnvelope from './ClipEnvelope.svelte';
	import ClipCommands from '../ClipCommands.svelte';
	import { normalizeTimeMs } from '$lib/core/time';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { createTimelineDrag, holdForDrag, timelineTools } from '../timelineDrag';
	const drag = createTimelineDrag();
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import type { Track } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { flushSync, tick } from 'svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { browseAnimation } from '../../tabs/animations/animationUi.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		getSnappedTimelineCustomClipTime,
		getTimelineCustomClipLabel,
		GlobalTimedOverlayTimelineClip,
		type TimelineCustomClipLike
	} from './timelineCustomClip';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import {
		canPasteTimelineAsset,
		editTimelineAsset,
		isTimelineClipSelected,
		pasteTimelineAsset,
		selectTimelineClip
	} from '../timelineAssetClipboard.svelte';

	let {
		clip = $bindable(),
		noteJoins,
		track = $bindable()
	}: {
		clip: TimelineCustomClipLike;
		noteJoins?: { top: Set<number>; bottom: Set<number> };
		track: Track;
	} = $props();

	let positionLeft = $derived(() => {
		// Si le custom text est visible sur toute la vidéo, on force le début à 0.
		return always ? 0 : timeToPixels(clip.startTime, timelineZoom);
	});

	let contextMenu: ReturnType<typeof ContextMenu> | null = $state(null);
	let menuRequested = $state(false);
	let contextTime = 0;
	const layerId = $derived(
		clip instanceof GlobalTimedOverlayTimelineClip
			? clip.id.replace(/^global-/, '').replace(/(?:-background-container)?(?:-\d+)?$/, '')
			: 'custom:' + clip.id
	);
	const flags = $derived(
		globalState.currentProject && layerFlags(globalState.currentProject.content, layerId)
	);
	const camera = $derived(clip instanceof GlobalTimedOverlayTimelineClip ? clip.camera : undefined);
	const locked = $derived(
		track.locked ||
			!!flags?.locked ||
			!!camera?.locked ||
			!!(
				camera?.target === 'text' &&
				globalState.currentProject &&
				layerFlags(globalState.currentProject.content, camera.layer).locked
			)
	);
	const sourceId = $derived(clip instanceof GlobalTimedOverlayTimelineClip ? null : clip.id);

	/**
	 * Modifie la source commune à toutes les plages du texte personnalisé.
	 * @returns {Promise<void>} Fin de la saisie, sans changement si elle est annulée.
	 */
	async function editText(): Promise<void> {
		if (locked || sourceId === null) return;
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
		if (locked) return;
		ProjectHistoryManager.track('edit custom text', () => source.setStyle('text', value));
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Déplace le clip ou une borne, avec la même accroche quel que soit le pointeur.
	 * @param {PointerEvent} event Appui initial.
	 * @param {'left'|'right'} [edge] Borne ciblée, ou déplacement du clip entier.
	 * @returns {void}
	 */
	function startDrag(event: PointerEvent, edge?: 'left' | 'right'): void {
		if (event.button !== 0 || locked || !(clip instanceof GlobalTimedOverlayTimelineClip)) return;
		event.stopPropagation();
		if (!edge) {
			if (
				event.pointerType === 'touch' &&
				sourceId !== null &&
				!isTimelineClipSelected(track, sourceId)
			)
				return;
			selectTimelineClip(track, sourceId);
			if (sourceId === null && globalState.currentProject && String(clip.id).startsWith('global-'))
				textSelection(globalState.currentProject).layer = layerId;
		}
		if (camera && globalState.currentProject)
			globalState.getStylesState.cameraIndex =
				globalState.currentProject.content.cameraMotion.indexOf(camera);
		if (always) return;
		const duration = clip.duration;
		const origin = edge === 'right' ? clip.endTime : clip.startTime;
		drag(event, {
			label: edge ? 'resize custom clip' : 'move custom clip',
			move: (point) => {
				const delta = pixelsToTime(point.clientX - event.clientX, timelineZoom);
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
					if (clip.camera) {
						clip.moveCamera(target, duration);
						return;
					}
					clip.setStartTime(target);
					clip.setEndTime(target + duration);
				}
			}
		});
	}

	/** @returns {Promise<void>} Ouvre les réglages de l'exemplaire visé après la restauration des panneaux. */
	async function inspectCamera(): Promise<void> {
		const project = globalState.currentProject;
		const motion = camera;
		if (!project || !motion) return;
		const state = project.projectEditorState;
		state.currentTab = ProjectEditorTabs.Animations;
		await tick();
		if (globalState.currentProject !== project || state.currentTab !== ProjectEditorTabs.Animations)
			return;
		const index = project.content.cameraMotion.indexOf(motion);
		if (index < 0) return;
		browseAnimation(-2);
		state.stylesEditor.cameraIndex = index;
		state.stylesEditor.compactAnimationInspector = true;
		state.videoPreview.showLayers = false;
		inspector.open = true;
	}

	const always = $derived(clip instanceof GlobalTimedOverlayTimelineClip && clip.getAlwaysShow());
	const montage = $derived(globalState.settings?.shortcuts.MONTAGE);
</script>

<div
	class="absolute inset-0 z-10 border border-[var(--timeline-customtext-clip-border)] bg-[var(--timeline-customtext-clip-color)] rounded-md group overflow-hidden {always
		? ''
		: 'cursor-move'} {isTimelineClipSelected(track, sourceId)
		? 'ring-2 ring-inset ring-[var(--accent-primary)]'
		: ''}"
	style="width: {clip.getWidth(timelineZoom)}px; left: {positionLeft()}px;"
	class:joined-top={sourceId !== null && noteJoins?.top.has(sourceId)}
	class:joined-bottom={sourceId !== null && noteJoins?.bottom.has(sourceId)}
	data-edit-clip={sourceId ?? undefined}
	data-overlay-clip={!camera && isAndroid && sourceId === null ? layerId : undefined}
	data-timeline-selectable-clip={sourceId === null ? undefined : ''}
	oncontextmenu={(e) => {
		e.preventDefault();
		if (!camera) {
			if (locked) return;
			selectTimelineClip(track, sourceId, false, true);
			if (isAndroid && sourceId === null)
				textSelection(globalState.currentProject!).layer = layerId;
			contextTime =
				(always ? 0 : clip.startTime) +
				pixelsToTime(e.clientX - e.currentTarget.getBoundingClientRect().left, timelineZoom);
		}
		if (!menuRequested) {
			menuRequested = true;
			flushSync();
		}
		contextMenu!.show(e);
	}}
	class:opacity-50={flags?.hidden}
	data-active-item={isTimelineClipSelected(track, sourceId) ||
		(isAndroid &&
			sourceId === null &&
			textSelection(globalState.currentProject!).layer === layerId) ||
		undefined}
	data-timeline-menu
	class:touch-none={(sourceId === null || isTimelineClipSelected(track, sourceId)) && !always}
	onpointerdown={(event) => {
		if (isAndroid && event.pointerType === 'touch' && sourceId === null) {
			holdForDrag(event, () => startDrag(event));
		} else startDrag(event);
	}}
	onclick={(event) => {
		if (event instanceof PointerEvent && event.pointerType === 'touch') {
			selectTimelineClip(track, sourceId, !!tools?.multiple);
			if (!camera && isAndroid && sourceId === null)
				textSelection(globalState.currentProject!).layer = layerId;
		}
	}}
>
	<div class="absolute inset-0 z-5 flex overflow-hidden px-2 py-2">
		<div class="flex items-center w-full">
			{#if (clip instanceof CustomTextClip && clip.translationNote) || (sourceId !== null && track.getClipById(sourceId)?.audioClipId != null)}<span
					class="material-icons-outlined text-sm!">link</span
				>{/if}
			<span class="text-xs text-[var(--text-secondary)] font-medium">
				{getTimelineCustomClipLabel(clip)}
			</span>
		</div>
	</div>

	{#if clip instanceof CustomTextClip}
		<ClipEnvelope
			{clip}
			{track}
			duration={clip.duration}
			selected={isTimelineClipSelected(track, clip.id)}
			projected={false}
		/>
	{/if}

	{#if !always && !locked}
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
		{#if !camera && canPasteTimelineAsset(track.type)}
			<Item shortcut={montage?.PASTE.keys} onclick={() => pasteTimelineAsset(contextTime, track)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_paste</span
					>{$LL.common.paste()}
				</div>
			</Item>
		{/if}
		{#if camera}
			<Item onclick={inspectCamera}>
				<div class="btn-icon">
					<span class="material-icons-outlined">tune</span>{$touchTimeline.inspector()}
				</div>
			</Item>
			<Item
				disabled={locked}
				onclick={() => {
					if (!locked && clip instanceof GlobalTimedOverlayTimelineClip) clip.removeCameraRange();
				}}
			>
				<div class="btn-icon">
					<span class="material-icons-outlined">delete_outline</span>{$LL.common.delete()}
				</div>
			</Item>
		{:else if sourceId === null}
			<Item onclick={() => clip.setStyle('always-show', !always)}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1"
						>{always ? 'visibility' : 'visibility_off'}</span
					>{$LL.editor.toggleAlwaysShow()}
				</div></Item
			>
		{/if}
	</ContextMenu>
{/if}
