<script lang="ts">
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { wordEditor, wordGesture, wordsLocked } from '$lib/editor/styles/wordStyles.svelte';
	import { chooseLayer, selectedLayer, runLayerAction } from './layers';
	import { dismissClipSelection, inspectedMedia } from '../timeline/timelineAssetClipboard.svelte';
	import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { getContext, onDestroy } from 'svelte';
	import { isStyleWorkspace, ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import {
		textClipIds,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import {
		editorSignal,
		getProjectSession,
		projectChanged
	} from '$lib/editor/session/projectSession';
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
	import { panelContext } from '../panelContext.svelte';
	import { prepareGesture, prepareCameraGesture, type Guides } from './helpers/previewGesture';
	import TikTokOverlay from './TikTokOverlay.svelte';

	const geometry = getContext<PreviewGeometry | undefined>(previewGeometryKey);
	const frame = $derived(geometry?.());
	const project = $derived(globalState.currentProject);
	const editor = $derived(project && wordEditor(project));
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
	const selectionState = $derived(project && textSelection(project));
	const inspected = $derived(project && selectedLayer(project));
	const selection = $derived(inspected === selectionState?.dismissedLayer ? undefined : inspected);
	$effect(() => {
		const state = selectionState;
		const visible = frame?.layers.map((l) => l.id);
		if (
			state &&
			visible &&
			(state.presented?.length !== visible.length ||
				visible.some((id, i) => state.presented?.[i] !== id))
		)
			state.presented = visible;
	});
	let touchLayer = $state<string>();
	let active = $state<string>();
	let heldFrame = $state.raw<PreviewFrame>();
	// Keep the keyboard reference while Rust presents the preceding nudge.
	let keyboardFrame: PreviewFrame | undefined;
	$effect(() => {
		const cursor = project?.projectEditorState.timeline.cursorPosition;
		if (
			!selection ||
			!project ||
			preview?.isPlaying ||
			(keyboardFrame && Math.abs(keyboardFrame.sampleUs / 1000 - (cursor ?? 0)) > 1)
		)
			keyboardFrame = undefined;
		if (frame && selection && !preview?.isPlaying) keyboardFrame = frame;
	});
	let guides = $state.raw<Guides>({});
	let press:
		| {
				event: PointerEvent;
				id: string;
				altClick?: string;
				frame: PreviewFrame;
				edit: NonNullable<ReturnType<typeof prepareGesture>>;
				signal: AbortSignal;
				resize?: ResizeDirection;
				axis?: 'x' | 'y';
		  }
		| undefined;
	let hold: ReturnType<typeof setTimeout> | undefined;
	let lastTap: { event: PointerEvent; id: string } | undefined;
	let suppressTouchClick = false;
	let surface: HTMLDivElement;
	let measuredLayer: string | undefined;
	const shown = $derived(active ? heldFrame : frame);
	const focused = $derived(active ?? selection ?? (preview?.isPlaying ? undefined : hovered));
	const media = $derived(selection?.startsWith('track:') ? inspectedMedia() : undefined);
	const collisions = $derived(active ? (shown?.collisions ?? []) : []);
	const camera = $derived(
		project?.projectEditorState.currentTab === ProjectEditorTabs.Animations &&
			project.projectEditorState.stylesEditor.animationTab === 'cameraMotion' &&
			!editor?.active
			? panelContext(project, 'camera-inspector').dragCamera
			: undefined
	);
	$effect(() => {
		if (!camera && press?.id === 'freeCamera') cancel();
	});
	const styleTab = $derived(isStyleWorkspace(project?.projectEditorState.currentTab));
	const grid = $derived(
		preview?.showAlignmentGridWhileDragging || (styleTab && preview?.showAlignmentGrid)
	);
	$effect(() => {
		if (selectionState && project) {
			const id = inspected ?? (styleTab ? 'arabic' : undefined);
			const native = shown?.layers.find((layer) => layer.id === id)?.native;
			selectionState.fittedFontSize = native?.fittedFontSize;
			let limit = native?.fontSizeLimit;
			if (limit && shown && id && subtitles.has(id)) {
				const clip = globalState.getSubtitleTrack.getCurrentSubtitleToDisplay(
					shown.sampleUs / 1000
				);
				const ids = textClipIds(project, id);
				const styles = project.content.videoStyle.getStylesOfTarget(id);
				if (
					!clip ||
					(ids.length
						? !ids.includes(clip.id)
						: styles.hasOverrideForAny([clip.id], 'font-size') ||
							styles.overrideKeyframes[clip.id]?.['font-size']?.length)
				)
					limit = undefined;
			}
			// A pending frame has no geometry. Only a presented frame can clear a limit on the same layer.
			if (shown || id !== measuredLayer) selectionState.fontSizeLimit = limit;
			measuredLayer = id;
		}
		if (active && frame && frame.sampleUs === press?.frame.sampleUs) heldFrame = frame;
		if (!project) {
			hovered = undefined;
			touchLayer = undefined;
			lastTap = undefined;
		}
	});

	/** @returns {boolean} Le cadre visible impose une hauteur et un ajustement du texte. */
	function fitsHeight(): boolean {
		if (!project || !focused || !shown) return false;
		const time = shown.sampleUs / 1000;
		const subtitle = subtitles.has(focused);
		const styles = subtitle ? project.content.videoStyle.getStylesOfTarget(focused) : undefined;
		const clip = subtitle ? globalState.getSubtitleTrack.getCurrentSubtitleToDisplay(time) : null;
		/** @param {'fit-text-to-box'|'max-height'} key Propriété du cadre. @returns {unknown} Valeur présentée. */
		function value(key: 'fit-text-to-box' | 'max-height'): unknown {
			return styles
				? styles.getEffectiveValue(key, clip?.id, time)
				: textStyle(project!, focused!, key)?.getValueAt(time);
		}
		return Number(value('max-height')) > 0 && value('fit-text-to-box') !== false;
	}

	/** @param {number} x Déplacement horizontal logique. @param {number} y Déplacement vertical logique. @returns {void} */
	function nudge(x: number, y: number): void {
		const source = frame ?? keyboardFrame;
		if (!project || !source || !selection || layerFlags(project.content, selection).locked) return;
		const edit = prepareGesture(
			project,
			source,
			selection,
			subtitles.has(selection),
			undefined,
			true
		);
		edit?.update(x, y, 0);
		edit?.finish(false);
	}

	/** @returns {void} Annule le geste éventuel et efface le cadre sélectionné. */
	function deselect(): void {
		cancel();
		hovered = touchLayer = undefined;
		lastTap = undefined;
		if (project && camera) panelContext(project, 'camera-inspector').dragCamera = undefined;
		else if (project) dismissClipSelection(project);
	}

	/** @returns {{ id: string, style: import('$lib/classes/styles').Style } | undefined} Élément actif à l’appui sur Suppr. */
	function selectedElement() {
		if (!project) return;
		// La sélection du projet peut précéder la mise à jour du cadre de l’aperçu.
		const id = selectedLayer(project);
		if (!id || id === textSelection(project).dismissedLayer) return;
		const category = project.content.videoStyle
			.getStylesOfTarget('global')
			.categories.find((c) => c.id === (id === 'overlay-svg' ? 'overlay' : id));
		if (!category?.ui || !['on-screen', 'overlay'].includes(category.ui.panel.id)) return;
		const style = category.styles.find((s) => s.id === category.ui?.headerStyle);
		if (style) return { id, style };
	}

	/** @returns {void} Désactive l’élément sélectionné sans supprimer ses réglages. */
	function disableElement(): void {
		const element = selectedElement();
		if (!project || !element || press || layerFlags(project.content, element.id).locked) return;
		const { style } = element;
		applyStyleMutation({
			videoStyle: project.content.videoStyle,
			style,
			target: 'global',
			clipIds: [],
			time: project.projectEditorState.timeline.cursorPosition,
			value: false,
			applyBaseValue: (value) => (style.value = value)
		});
		deselect();
		projectChanged(project, 'style');
	}

	$effect(() => {
		const keys = globalState.settings?.shortcuts.VIDEO_PREVIEW;
		if (!desktopShortcuts || !keys) return;
		const moves = [
			[keys.NUDGE_LEFT, -1, 0],
			[keys.NUDGE_RIGHT, 1, 0],
			[keys.NUDGE_UP, 0, -1],
			[keys.NUDGE_DOWN, 0, 1],
			[keys.NUDGE_LEFT_10, -10, 0],
			[keys.NUDGE_RIGHT_10, 10, 0],
			[keys.NUDGE_UP_10, 0, -10],
			[keys.NUDGE_DOWN_10, 0, 10]
		] as const;
		return ShortcutService.registerShortcuts([
			{
				key: globalState.settings!.shortcuts.MONTAGE.DELETE_SELECTION,
				priority: 35,
				enabled: () => !camera && document.activeElement === surface && !!selectedElement(),
				onKeyDown: disableElement
			},
			{
				key: keys.CLEAR_PREVIEW_SELECTION,
				priority: 35,
				enabled: () => (!!selection || !!camera) && document.activeElement === surface,
				onKeyDown: deselect
			},
			...moves.map(([key, x, y]) => ({
				key,
				repeat: true,
				priority: 35,
				enabled: () => !camera && !!selection && !press && document.activeElement === surface,
				onKeyDown: () => nudge(x, y)
			}))
		]);
	});

	/** @param {MouseEvent} e Événement de surface. @param {boolean} [frames] Accepter le cadre vide.
	 * @param {boolean} [drag] Privilégier le calque sélectionné sous Alt pendant le déplacement.
	 * @returns {string|undefined} Cible présentée ou poignée active.
	 */
	function hit(e: MouseEvent, frames = false, drag = false): string | undefined {
		const grip = (e.target as Element).closest<HTMLElement>('[data-preview-handle]')?.dataset
			.previewHandle;
		if (!frame || !project) return;
		const owner = project;
		const candidates = frame
			.hits(e.clientX, e.clientY, frames ? subtitles : undefined)
			.filter(
				(id) => !layerFlags(owner.content, id).locked && !layerFlags(owner.content, id).hidden
			);
		if (e.altKey && !drag && candidates.length)
			return candidates[(candidates.indexOf(selection ?? '') + 1) % candidates.length];
		if (
			grip &&
			(!candidates.length || (e.target as Element).closest('[data-resize-x], [data-media-grip]')) &&
			!layerFlags(owner.content, grip).locked &&
			frame.layers.some((l) => l.id === grip)
		)
			return grip;
		if (drag && e.altKey && selection && candidates.includes(selection)) return selection;
		return candidates[0];
	}
	/** @param {string} id Calque. @returns {void} */
	function open(id: string): void {
		if (!project) return;
		if (
			id.startsWith('track:') ||
			['overlay', 'overlay-svg', 'video-frame', 'ayah-container'].includes(id)
		) {
			runLayerAction(project, id, 'LAYER_REVEAL');
			return;
		}
		if (['surah-name', 'reciter-name', 'verse-number', 'audio-visualizer'].includes(id))
			highlightCategory(project, 'global', id);
	}
	/** @param {MouseEvent} e Clic droit ou appui long. @param {string} id Calque. @returns {void} */
	function menu(e: MouseEvent, id: string): void {
		if (!project) return;
		chooseLayer(project, id, (frame?.sampleUs ?? 0) / 1000);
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
		// Alt ne passe au calque suivant que si le geste reste un clic.
		const altClick = !camera && event.altKey ? hit(event, true) : undefined;
		const id = camera ? 'freeCamera' : hit(event, true, true);
		const signal = editorSignal(project);
		if (!frame || !signal) return;
		if (!id || (!event.altKey && (id === 'overlay' || id === 'overlay-svg'))) {
			deselect();
			return;
		}
		surface.focus({ preventScroll: true });
		touchLayer = event.pointerType === 'touch' ? id : undefined;
		if (!camera) chooseLayer(project, id, frame.sampleUs / 1000);
		const grip = (event.target as Element).closest<HTMLElement>('[data-resize-x]');
		const resize: ResizeDirection | undefined = grip
			? { x: Number(grip.dataset.resizeX), y: Number(grip.dataset.resizeY), crop: event.shiftKey }
			: undefined;
		if (resize && grip?.hasAttribute('data-rotate')) {
			resize.rotate = {
				x: (event.clientX - frame.left) / frame.sx,
				y: (event.clientY - frame.top) / frame.sy
			};
		}
		const edit = camera
			? prepareCameraGesture(project, frame, camera)
			: prepareGesture(project, frame, id, subtitles.has(id), resize);
		if (!edit) {
			if (altClick && altClick !== id) chooseLayer(project, altClick, frame.sampleUs / 1000);
			return;
		}
		press = { event, id, altClick, frame, edit, signal, resize };
		signal.addEventListener('abort', cancel, { once: true });
		document.addEventListener('pointermove', move);
		document.addEventListener('pointerup', release);
		document.addEventListener('pointercancel', release);
		window.addEventListener('blur', cancel);
		if (event.isTrusted) surface.setPointerCapture(event.pointerId);
		suppressTouchClick = false;
		if (event.pointerType !== 'touch') event.preventDefault();
		else if (!resize && !camera)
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
		let dx = event.clientX - start.clientX,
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
		if (event.shiftKey && !press.resize) {
			press.axis ??= Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
			if (press.axis === 'x') dy = 0;
			else dx = 0;
		} else press.axis = undefined;
		const snap = globalState.settings?.persistentUiState.previewSnapping ?? true;
		guides = edit.update(dx, dy, threshold, snap && !event.altKey);
	}
	/** @param {PointerEvent} event Relâchement ou annulation du contact. @returns {void} */
	function release(event: PointerEvent): void {
		if (!press || event.pointerId !== press.event.pointerId) return;
		const { id, altClick, frame: source, resize } = press;
		const tap = !active && !resize && event.type === 'pointerup';
		finish(event.type !== 'pointerup');
		if (tap && id !== 'freeCamera') {
			if (project && altClick && altClick !== id)
				chooseLayer(project, altClick, source.sampleUs / 1000);
			if (event.pointerType !== 'touch') return;
			if (
				lastTap?.id === id &&
				event.timeStamp - lastTap.event.timeStamp < 350 &&
				Math.hypot(event.clientX - lastTap.event.clientX, event.clientY - lastTap.event.clientY) <
					24
			) {
				lastTap = undefined;
				suppressTouchClick = true;
				open(id);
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
			lastTap = undefined;
			if (
				e.target === surface?.closest('#video-preview-section') &&
				e.button === 0 &&
				e.isPrimary &&
				!press &&
				!editor?.active
			)
				deselect();
		}
	}}
/>
<SubtitleStyleContextMenu bind:this={styleMenu} target={selectedLayerId} />
<ContextMenu bind:this={layerMenu}><OverlayLayerActions layerId={selectedLayerId} /></ContextMenu>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	id="overlay"
	tabindex="-1"
	class="absolute inset-0"
	bind:this={surface}
	class:cursor-move={!!camera ||
		!!active ||
		(!!hovered &&
			!hovered.startsWith('track:') &&
			!['overlay', 'overlay-svg', 'video-frame'].includes(hovered))}
	onpointerdowncapture={(e) => {
		if (!editor?.active) down(e);
	}}
	onpointermove={(e) => {
		if (!camera && !editor?.active && !press && e.pointerType !== 'touch') {
			hovered = hit(e, true);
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
		if (camera || editor?.active) return;
		const id = hit(e);
		if (id && frame) open(id);
	}}
	oncontextmenu={(e) => {
		if (camera || editor?.active) {
			e.preventDefault();
			return;
		}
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
	{#if editor?.active && project && shown}
		{#each shown.words as [key, [x, y, w, h], [a, b, c, d, e, f], perspective], i (i)}
			{@const [, layer, , index, verse] = JSON.parse(key)}
			<button
				type="button"
				class="native-word"
				data-word={key}
				aria-label={verse
					? getStyleName('verse-number', $LL)
					: $LL.editor.wordStyles() + ' ' + (index + 1)}
				aria-pressed={editor.selected.includes(key)}
				disabled={wordsLocked(project, layer)}
				style:width={w + 'px'}
				style:height={h + 'px'}
				style:transform={perspective
					? `matrix(${a},${b},${c},${d},${e},${f}) matrix3d(1,0,0,${perspective[0]},0,1,0,${perspective[1]},0,0,1,0,0,0,0,1) translate(${x}px,${y}px)`
					: 'matrix(' + [a, b, c, d, e + a * x + c * y, f + b * x + d * y].join(',') + ')'}
				onclick={(event) => {
					if (event.detail === 0) wordGesture(project!, [key], event.ctrlKey || event.metaKey);
				}}
			></button>
		{/each}
	{:else if !camera && shown && focused}
		{#each shown.layers as layer (layer.id)}
			{@const resizable =
				layer.id === 'audio-visualizer' ||
				subtitles.has(layer.id) ||
				(project && layer.id.startsWith('custom:') && !!textStyle(project, layer.id, 'text'))}
			{#if resizable && (layer.id === focused || collisions.includes(layer.id))}
				<SubtitleResizeHandles
					layer={layer.native}
					engaged={active === layer.id || hovered === layer.id}
					touch={touchLayer === layer.id}
					subtitle={subtitles.has(layer.id)}
					vertical={layer.id === focused && (layer.id === 'audio-visualizer' || fitsHeight())}
					collision={collisions.includes(layer.id)}
					controls={layer.id === focused}
				/>
			{:else if project && media && layer.id === focused && layer.id === selection && media.track.getCurrentClip(shown.sampleUs / 1000)?.id === media.clip.id && !media.track.locked && !getProjectSession(project).history.command}
				<SubtitleResizeHandles
					layer={layer.native}
					engaged={active === layer.id || hovered === layer.id}
					touch={touchLayer === layer.id}
					media
					subtitle={false}
					vertical
					collision={false}
					controls
				/>
			{:else if layer.id === focused}
				<span
					class="preview-layer-frame absolute pointer-events-none"
					aria-hidden="true"
					style:left={(layer.rect.left - shown.left) / shown.sx + 'px'}
					style:top={(layer.rect.top - shown.top) / shown.sy + 'px'}
					style:width={layer.rect.width / shown.sx + 'px'}
					style:height={layer.rect.height / shown.sy + 'px'}
				></span>
			{/if}
		{/each}
		{#if collisions.length && project?.projectEditorState.currentTab === ProjectEditorTabs.Style}
			<div class="anti-collision-drag-notice" role="status">{$LL.editor.antiCollisionNotice()}</div>
		{/if}
	{/if}
</div>

<style>
	.native-word {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		cursor: crosshair;
		touch-action: none;
		border-radius: 5px;
	}
	.native-word:enabled:hover {
		outline: 1px solid var(--accent-primary);
	}
	.native-word[aria-pressed='true'] {
		outline: 3px solid var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, transparent);
	}
	.native-word:disabled {
		cursor: not-allowed;
	}
	#overlay {
		touch-action: none;
	}
	.preview-layer-frame {
		outline: calc(1px / var(--preview-scale, 1)) solid var(--accent-primary);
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
