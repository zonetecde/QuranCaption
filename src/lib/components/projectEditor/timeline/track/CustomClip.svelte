<script lang="ts">
	import { flushSync, getContext as readContext, tick } from 'svelte';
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
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { browseAnimation, inspectScreen } from '../../tabs/animations/animationUi.svelte';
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
		clearTransitionSelection,
		timelineAssetSelection,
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
	const animation = $derived(
		clip instanceof GlobalTimedOverlayTimelineClip ? clip.animation : undefined
	);
	const flags = $derived(
		globalState.currentProject &&
			layerFlags(
				globalState.currentProject.content,
				animation && clip instanceof GlobalTimedOverlayTimelineClip ? clip.layerId : layerId
			)
	);
	const locked = $derived(
		animation && clip instanceof GlobalTimedOverlayTimelineClip
			? clip.locked
			: track.locked || !!flags?.locked
	);
	const selected = $derived(timelineAssetSelection.current?.animation);
	const active = $derived(
		!!animation &&
			selected?.source === animation &&
			clip instanceof GlobalTimedOverlayTimelineClip &&
			selected.rangeIndex === clip.rangeIndex
	);

	/** @returns {void} Sélectionne une apparition indépendamment de l’ordre des mouvements. */
	function selectAnimation(): void {
		const project = globalState.currentProject;
		if (!project || !animation || !(clip instanceof GlobalTimedOverlayTimelineClip)) return;
		clearTransitionSelection();
		textSelection(project).layer = undefined;
		timelineAssetSelection.current = {
			project,
			trackType: 'Animations',
			animation: { source: animation, rangeIndex: clip.rangeIndex }
		};
		if ('target' in animation)
			globalState.getStylesState.cameraIndex = project.content.cameraMotion.indexOf(animation);
		else if ('controls' in animation) globalState.getStylesState.screenId = clip.layerId;
	}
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
			'custom-text'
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
		if (event.button !== 0 || !(clip instanceof GlobalTimedOverlayTimelineClip)) return;
		if (animation) selectAnimation();
		if (locked) return;
		event.stopPropagation();
		if (!edge && !animation) {
			selectTimelineClip(track, null);
			if (globalState.currentProject && clip.id.startsWith('global-'))
				textSelection(globalState.currentProject).layer = layerId;
		}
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
					if (clip.animation) {
						clip.moveAnimation(target, duration);
						return;
					}
					clip.setStartTime(target);
					clip.setEndTime(target + duration);
				}
			}
		});
	}

	/** @returns {Promise<void>} Ouvre les réglages de l'exemplaire visé après la restauration des panneaux. */
	async function inspectAnimation(): Promise<void> {
		const project = globalState.currentProject;
		const fx = animation;
		if (!project || !fx || !(clip instanceof GlobalTimedOverlayTimelineClip)) return;
		const id = clip.layerId;
		const state = project.projectEditorState;
		state.currentTab = ProjectEditorTabs.Animations;
		await tick();
		if (globalState.currentProject !== project || state.currentTab !== ProjectEditorTabs.Animations)
			return;
		if ('controls' in fx) return inspectScreen(project, id);
		if ('pilot' in fx) {
			browseAnimation(13);
			state.stylesEditor.environmentTab = true;
		} else {
			const index = project.content.cameraMotion.indexOf(fx);
			if (index < 0) return;
			browseAnimation(-2);
			state.stylesEditor.cameraIndex = index;
		}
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
	style:background-color={animation
		? 'color-mix(in srgb, var(--lane-color) 28%, var(--bg-secondary))'
		: undefined}
	style:border-color={animation ? 'var(--lane-color)' : undefined}
	style="width: {clip.getWidth(timelineZoom)}px; left: {positionLeft()}px;"
	class:joined-top={sourceId !== null && noteJoins?.top.has(sourceId)}
	class:joined-bottom={sourceId !== null && noteJoins?.bottom.has(sourceId)}
	data-edit-clip={sourceId ?? undefined}
	data-animation-clip={animation ? '' : undefined}
	data-overlay-clip={!animation && isAndroid && sourceId === null ? layerId : undefined}
	data-timeline-selectable-clip={!animation && sourceId === null ? undefined : ''}
	oncontextmenu={(e) => {
		e.preventDefault();
		if (animation) selectAnimation();
		else {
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
	data-active-item={active ||
		isTimelineClipSelected(track, sourceId) ||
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
		if (animation) {
			selectAnimation();
			if (
				globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Animations
			)
				void inspectAnimation();
		} else if (event instanceof PointerEvent && event.pointerType === 'touch') {
			selectTimelineClip(track, sourceId, !!tools?.multiple);
			if (isAndroid && sourceId === null)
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
	{:else if animation && 'fadeIn' in animation && !locked}
		<ClipEnvelope
			clip={animation}
			{track}
			duration={clip.duration}
			selected={active}
			{selectAnimation}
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
		{#if !animation && canPasteTimelineAsset(track.type)}
			<Item shortcut={montage?.PASTE.keys} onclick={() => pasteTimelineAsset(contextTime, track)}>
				<div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">content_paste</span
					>{$LL.common.paste()}
				</div>
			</Item>
		{/if}
		{#if animation}
			<Item onclick={inspectAnimation}>
				<div class="btn-icon">
					<span class="material-icons-outlined">tune</span>{$touchTimeline.inspector()}
				</div>
			</Item>
			<Item
				disabled={locked}
				onclick={() => {
					if (!locked) {
						selectAnimation();
						editTimelineAsset('delete');
					}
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
