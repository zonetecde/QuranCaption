<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { editorSignal } from '$lib/editor/session/projectSession';
	import { highlightCategory } from '$lib/editor/styles/styleNavigation';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import SubtitleStyleContextMenu from './SubtitleStyleContextMenu.svelte';
	import OverlayLayerActions from './OverlayLayerActions.svelte';
	import SubtitleResizeHandles from './SubtitleResizeHandles.svelte';
	import {
		previewGeometryKey,
		type PreviewGeometry,
		type PreviewFrame,
		type ResizeDirection
	} from './helpers/previewGeometry';
	import { prepareGesture, type Guides } from './helpers/previewGesture';
	import TikTokOverlay from './TikTokOverlay.svelte';

	const geometry = getContext<PreviewGeometry | undefined>(previewGeometryKey);
	const frame = $derived(geometry?.());
	const project = $derived(globalState.currentProject);
	const preview = $derived(project?.projectEditorState.videoPreview);
	const subtitles = $derived(
		new Set([
			'arabic',
			...(project?.content.projectTranslation.addedTranslationEditions.map((e) => e.name) ?? [])
		])
	);
	let styleMenu: SubtitleStyleContextMenu | undefined = $state();
	let layerMenu: ReturnType<typeof ContextMenu> | undefined = $state();
	let selectedLayerId = $state('');
	let hovered = $state<string>();
	let selection = $state<{ id: string; touch: boolean }>();
	let active = $state<string>();
	let heldFrame = $state.raw<PreviewFrame>();
	let guides = $state.raw<Guides>({});
	let press:
		| {
				event: PointerEvent;
				id: string;
				frame: PreviewFrame;
				edit: NonNullable<ReturnType<typeof prepareGesture>>;
				signal: AbortSignal;
				resize?: ResizeDirection;
		  }
		| undefined;
	let hold: ReturnType<typeof setTimeout> | undefined;
	let lastTap: { event: PointerEvent; id: string } | undefined;
	let suppressTouchClick = false;
	let surface: HTMLDivElement;
	const shown = $derived(active ? heldFrame : frame);
	const focused = $derived(active ?? selection?.id ?? (preview?.isPlaying ? undefined : hovered));
	const collisions = $derived(active ? (shown?.collisions ?? []) : []);
	const styleTab = $derived(project?.projectEditorState.currentTab === ProjectEditorTabs.Style);
	const grid = $derived(
		preview?.showAlignmentGridWhileDragging || (styleTab && preview?.showAlignmentGrid)
	);
	$effect(() => {
		if (active && frame && frame.sampleUs === press?.frame.sampleUs) heldFrame = frame;
		if (!project) {
			hovered = undefined;
			selection = undefined;
			lastTap = undefined;
		}
	});

	/** @param {MouseEvent} e Événement de surface. @param {boolean} [frames] Accepter le cadre vide.
	 * @returns {string|undefined} Cible présentée ou poignée active.
	 */
	function hit(e: MouseEvent, frames = false): string | undefined {
		const grip = (e.target as Element).closest<HTMLElement>('[data-preview-handle]')?.dataset
			.previewHandle;
		if (grip) return frame?.layers.some((layer) => layer.id === grip) ? grip : undefined;
		return frame?.hit(e.clientX, e.clientY, frames ? subtitles : undefined);
	}
	/** @param {string} id Calque. @param {PreviewFrame} source Image double-cliquée. @returns {void} */
	function open(id: string, source: PreviewFrame): void {
		if (!project) return;
		if (!subtitles.has(id)) {
			if (['surah-name', 'reciter-name', 'verse-number'].includes(id))
				highlightCategory(project, 'global', id);
			return;
		}
		const arabic = id === 'arabic';
		const clip = globalState.getSubtitleTrack.getCurrentSubtitleToDisplay(source.sampleUs / 1000);
		highlightCategory(project, arabic ? 'arabic' : 'translation', arabic ? 'general' : id);
		if (clip) globalState.openQuickTimelineEditor(clip.id, arabic ? 'subtitle' : 'translation');
	}
	/** @param {MouseEvent} e Clic droit ou appui long. @param {string} id Calque. @returns {void} */
	function menu(e: MouseEvent, id: string): void {
		if (id === 'ayah') return;
		e.preventDefault();
		selectedLayerId = id;
		if (subtitles.has(id)) styleMenu?.show(e);
		else layerMenu?.show(e);
	}
	/** @param {PointerEvent} event Appui initial. @returns {void} */
	function down(event: PointerEvent): void {
		if (
			!project ||
			press ||
			event.button !== 0 ||
			(event.pointerType === 'touch' && !event.isPrimary)
		)
			return;
		const id = hit(event, true);
		selection = undefined;
		const signal = editorSignal(project);
		if (!id || !frame || !signal) return;
		const grip = (event.target as Element).closest<HTMLElement>('[data-resize-x]');
		const resize = grip
			? { x: Number(grip.dataset.resizeX), y: Number(grip.dataset.resizeY) }
			: undefined;
		const edit = prepareGesture(project, frame, id, subtitles.has(id), resize);
		if (!edit) return;
		press = { event, id, frame, edit, signal, resize };
		signal.addEventListener('abort', cancel, { once: true });
		document.addEventListener('pointermove', move);
		document.addEventListener('pointerup', release);
		document.addEventListener('pointercancel', release);
		window.addEventListener('blur', cancel);
		if (event.isTrusted) surface.setPointerCapture(event.pointerId);
		suppressTouchClick = false;
		if (event.pointerType !== 'touch') event.preventDefault();
		else if (!resize)
			hold = setTimeout(() => {
				suppressTouchClick = true;
				lastTap = undefined;
				finish(true);
				menu(new MouseEvent('contextmenu', { clientX: event.clientX, clientY: event.clientY }), id);
			}, 450);
	}
	/** @param {PointerEvent} event Mouvement du pointeur propriétaire. @returns {void} */
	function move(event: PointerEvent): void {
		if (!press || event.pointerId !== press.event.pointerId) return;
		const { event: start, id, edit } = press;
		const dx = event.clientX - start.clientX,
			dy = event.clientY - start.clientY;
		const threshold = start.pointerType === 'touch' ? 6 : 2;
		if (!active) {
			if (Math.hypot(dx, dy) < threshold) return;
			clearTimeout(hold);
			suppressTouchClick = true;
			lastTap = undefined;
			active = id;
			heldFrame = press.frame;
		}
		guides = edit.update(dx, dy, threshold);
	}
	/** @param {PointerEvent} event Relâchement ou annulation du contact. @returns {void} */
	function release(event: PointerEvent): void {
		if (!press || event.pointerId !== press.event.pointerId) return;
		const { id, frame: source, resize } = press;
		const tap = !active && !resize && event.type === 'pointerup';
		finish(event.type !== 'pointerup');
		if (tap) {
			const touch = event.pointerType === 'touch';
			if (touch || preview?.isPlaying) selection = { id, touch };
			if (!touch) return;
			if (
				lastTap?.id === id &&
				event.timeStamp - lastTap.event.timeStamp < 350 &&
				Math.hypot(event.clientX - lastTap.event.clientX, event.clientY - lastTap.event.clientY) <
					24
			) {
				lastTap = undefined;
				suppressTouchClick = true;
				open(id, source);
			} else lastTap = { event, id };
		}
	}
	/** @param {boolean} cancelled Perte du geste ou sortie de l'éditeur. @returns {void} */
	function finish(cancelled: boolean): void {
		if (!press) return;
		const { signal, edit, event } = press;
		press = undefined;
		clearTimeout(hold);
		signal.removeEventListener('abort', cancel);
		document.removeEventListener('pointermove', move);
		document.removeEventListener('pointerup', release);
		document.removeEventListener('pointercancel', release);
		window.removeEventListener('blur', cancel);
		if (surface?.hasPointerCapture(event.pointerId)) surface.releasePointerCapture(event.pointerId);
		if (active) edit.finish(cancelled);
		if (cancelled) lastTap = undefined;
		active = undefined;
		heldFrame = undefined;
		guides = {};
	}
	/** Annule même si le document change avant le relâchement. @returns {void} */
	function cancel(): void {
		finish(true);
	}
	onDestroy(cancel);
</script>

<svelte:document
	onpointerdowncapture={(e) => {
		if (!surface?.contains(e.target as Node)) {
			selection = undefined;
			lastTap = undefined;
		}
	}}
/>
<SubtitleStyleContextMenu bind:this={styleMenu} target={selectedLayerId} />
<ContextMenu bind:this={layerMenu}><OverlayLayerActions layerId={selectedLayerId} /></ContextMenu>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	id="overlay"
	class="absolute inset-0"
	bind:this={surface}
	class:cursor-move={!!hovered || !!active}
	onpointerdowncapture={down}
	onpointermove={(e) => {
		if (!press && e.pointerType !== 'touch') {
			hovered = hit(e, true);
			if (!preview?.isPlaying && !selection?.touch) selection = undefined;
		}
	}}
	onpointerleave={() => (hovered = undefined)}
	onlostpointercapture={(e) => {
		if (press?.event.pointerId === e.pointerId) cancel();
	}}
	ontouchend={(e) => {
		if (suppressTouchClick && e.cancelable) e.preventDefault();
	}}
	ondblclick={(e) => {
		const id = hit(e);
		if (id && frame) open(id, frame);
	}}
	oncontextmenu={(e) => {
		if (e instanceof PointerEvent && e.pointerType === 'touch') {
			e.preventDefault();
			return;
		}
		const id = hit(e);
		if (id) menu(e, id);
	}}
>
	{#if styleTab && preview?.showTikTokOverlay && project?.content.videoStyle.isPortrait()}
		<TikTokOverlay />
	{/if}
	{#if grid}
		<div class="alignment-overlay absolute inset-0 pointer-events-none" aria-hidden="true">
			<div class="alignment-grid"></div>
			{#if guides.x !== undefined}<div
					class="element-snap-guide element-snap-guide-x"
					id="preview-element-snap-x"
					style:left={guides.x + 'px'}
				></div>{/if}
			{#if guides.y !== undefined}<div
					class="element-snap-guide element-snap-guide-y"
					id="preview-element-snap-y"
					style:top={guides.y + 'px'}
				></div>{/if}
		</div>
	{/if}
	{#if shown && focused}
		{#each shown.layers as layer (layer.id)}
			{#if subtitles.has(layer.id) && (layer.id === focused || collisions.includes(layer.id))}
				<SubtitleResizeHandles
					layer={layer.native}
					touch={selection?.id === layer.id && selection.touch}
					collision={collisions.includes(layer.id)}
					controls={layer.id === focused}
				/>
			{/if}
		{/each}
		{#if collisions.length}
			<div class="anti-collision-drag-notice" role="status">{$LL.editor.antiCollisionNotice()}</div>
		{/if}
	{/if}
</div>

<style>
	#overlay {
		touch-action: none;
	}
	.anti-collision-drag-notice {
		position: absolute;
		z-index: 30;
		bottom: 24px;
		left: 24px;
		border: 3px solid #ef4444;
		border-radius: 10px;
		background: rgb(15 23 42 / 90%);
		padding: 10px 16px;
		color: white;
		font-size: 24px;
		font-weight: 600;
		line-height: 1.2;
		pointer-events: none;
	}

	/** Couche de grille d'alignement au-dessus des sous-titres. */
	.alignment-overlay {
		z-index: 2;
	}

	/**
	 * Grille de repère pour le positionnement des éléments.
	 * Affiche des lignes horizontales et verticales tous les 10%
	 * de la largeur/hauteur de la vidéo.
	 */
	.alignment-grid {
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(
				to right,
				color-mix(in srgb, var(--text-primary) 28%, transparent) 2px,
				transparent 2px
			),
			linear-gradient(
				to bottom,
				color-mix(in srgb, var(--text-primary) 28%, transparent) 2px,
				transparent 2px
			);
		background-size: 10% 10%;
	}

	.element-snap-guide {
		position: absolute;
		background: var(--accent-primary);
		box-shadow: 0 0 4px color-mix(in srgb, var(--accent-primary) 75%, transparent);
	}

	.element-snap-guide-x {
		top: 0;
		bottom: 0;
		width: 2px;
	}

	.element-snap-guide-y {
		left: 0;
		right: 0;
		height: 2px;
	}
</style>
