<script lang="ts">
	import { panelContext, rememberScroll } from '../panelContext.svelte';
	import EmptySearch from '../tabs/EmptySearch.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { screenRanges } from '$lib/services/styles/TimedOverlayRanges';
	import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
	import { screenLabels, inspectScreen } from '../tabs/animations/animationUi.svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { display } from '$lib/runes/display.svelte';
	import { tick } from 'svelte';
	import { inheritedLockLabel } from '../timeline/timelineLanes';
	import { createTimelineDrag } from '../timeline/timelineDrag';
	import { AssetType, TrackType, isStyleWorkspace } from '$lib/classes/enums';
	import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import { layerFlags, placeLayer } from '$lib/services/styles/OverlayLayerService';
	import { projectChanged } from '$lib/editor/session/projectSession';
	import { inspector, textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import LL from '$lib/i18n/i18n-svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import { styleLabelId } from '../tabs/styleEditor/styleDependencies';
	import { chooseLayer, selectedLayer, usedLayers, layerCopy, runLayerAction } from './layers';
	import OverlayLayerActions from './OverlayLayerActions.svelte';

	let { onClose }: { onClose?: () => void } = $props();
	const project = $derived(globalState.currentProject!);
	const content = $derived(project.content);
	const selection = $derived(textSelection(project));
	const selected = $derived(selectedLayer(project));
	const speech = $derived(project.kind === 'speech');
	const keys = $derived(globalState.settings?.shortcuts.VIDEO_PREVIEW);
	const tracks = $derived(content.timeline.tracks.filter((t) => t.type === TrackType.Video));
	const texts = $derived(new Map(getCustomStyleClips(content).map((c) => ['custom:' + c.id, c])));
	const editions = $derived(
		new Map(content.projectTranslation.addedTranslationEditions.map((e) => [e.name, e]))
	);
	const icons: Record<string, string> = {
		'video-frame': 'crop_free',
		'audio-visualizer': 'graphic_eq',
		overlay: 'gradient',
		'overlay-svg': 'texture',
		'ayah-container': 'panorama',
		'surah-name': 'menu_book',
		'reciter-name': 'record_voice_over',
		'verse-number': 'tag',
		arabic: 'subtitles'
	};
	const preview = $derived(project.projectEditorState.videoPreview);
	const memory = $derived(panelContext(project, 'layers'));
	let list: HTMLDivElement;
	let menu: ReturnType<typeof ContextMenu>;
	let context = $state('');
	const follow = createTimelineDrag();
	let drag = $state('');
	let pointerY = 0;
	let target = $state('');
	let before = $state(false);
	let speed = 0,
		raf = 0;
	const used = $derived(usedLayers(project));
	const visible = $derived.by(() => {
		const ids = new Set(selection.presented);
		const t = project.projectEditorState.timeline.cursorPosition;
		const duration = content.timeline.getLongestTrackDuration().ms;
		for (const [id, fx] of Object.entries(content.screenEffects))
			if (
				!content.layerFlags[id]?.hidden &&
				t < duration &&
				screenRanges(fx, duration).some((r) => t >= r.startTime && t < r.endTime)
			)
				ids.add(id);
		return ids;
	});
	const rows = $derived(
		globalState.overlayOrder
			.slice()
			.reverse()
			.filter((id) => !speech || !['ayah-container', 'verse-number', 'surah-name'].includes(id))
			.map((id) => {
				const flags = layerFlags(content, id);
				const track = id.startsWith('track:')
					? tracks.find((t) => t.id === Number(id.slice(6)))
					: undefined;
				const text = texts.get(id);
				const edition = editions.get(id);
				const first = track?.clips[0];
				const asset =
					first instanceof AssetClip
						? content.assets.find((a) => a.id === first.assetId)
						: undefined;
				const fx = content.screenEffects[id];
				const icon = fx
					? 'auto_awesome'
					: track
						? asset?.type === AssetType.Image
							? 'image'
							: 'movie'
						: text
							? 'title'
							: (icons[id] ?? 'translate');
				const label = fx
					? $screenLabels[fx.kind]()
					: track
						? ['V' + (tracks.length - tracks.indexOf(track)), track.name || asset?.fileName]
								.filter(Boolean)
								.join(' · ')
						: text
							? String(text.category?.getStyle('text')?.value || $LL.editor.customText())
							: edition
								? content.timeline.translations[id]?.name ||
									editionLabel(edition.language, edition.author)
								: id === 'arabic'
									? content.timeline.getSubtitleTrack().name ||
										(speech ? $LL.editor.normalText() : $LL.editor.arabic())
									: id === 'overlay-svg'
										? getStyleName('overlay', $LL) + ' SVG'
										: getStyleName(styleLabelId(id, speech), $LL);
				return { id, flags, label, icon };
			})
	);
	const filtered = $derived(
		rows.filter(
			(r) =>
				(preview.layersNow ? visible : used).has(r.id) &&
				r.label.toLocaleLowerCase().includes(memory.query.trim().toLocaleLowerCase())
		)
	);
	$effect(() => {
		const state = selection;
		const id = state.reveal;
		if (!id) return;
		memory.query = '';
		preview.layersNow = false;
		state.reveal = undefined;
		tick().then(() =>
			list?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
		);
	});
	/** @param {string} id Calque. @param {boolean} [open] Afficher les propriétés. @returns {void} */
	function select(id: string, open = false): void {
		chooseLayer(project, id, project.projectEditorState.timeline.cursorPosition);
		if (open || content.screenEffects[id]) {
			preview.showLayers = false;
			onClose?.();
		}
	}
	/** @param {MouseEvent} e Position. @param {string} id Calque. @returns {void} */
	function actions(e: MouseEvent, id: string): void {
		context = id;
		menu.show(e);
	}
	/** @param {PointerEvent} event Position du pointeur. @returns {void} */
	function over(event: PointerEvent): void {
		const bounds = list.getBoundingClientRect();
		pointerY = event.clientY;
		const inside =
			event.clientX >= bounds.left &&
			event.clientX < bounds.right &&
			pointerY >= bounds.top &&
			pointerY < bounds.bottom;
		speed = !inside ? 0 : pointerY < bounds.top + 28 ? -6 : pointerY > bounds.bottom - 28 ? 6 : 0;
		if (!inside) {
			target = '';
			return;
		}
		destination();
		if (speed && !raf) raf = requestAnimationFrame(scroll);
	}
	/** @returns {void} Repère la ligne sous le pointeur, y compris entre deux lignes. */
	function destination(): void {
		const bounds = list.getBoundingClientRect();
		const x = bounds.left + bounds.width / 2;
		const row =
			document.elementFromPoint(x, pointerY)?.closest<HTMLElement>('[data-layer]') ??
			document.elementFromPoint(x, pointerY + 1)?.closest<HTMLElement>('[data-layer]') ??
			(pointerY < bounds.top + 8 ? list.firstElementChild : list.lastElementChild);
		target = row?.getAttribute('data-layer') ?? '';
		if (row) {
			const rect = row.getBoundingClientRect();
			before = pointerY < rect.top + rect.height / 2;
		}
	}
	/** @returns {void} Actualise la destination même si la souris reste immobile. */
	function scroll(): void {
		raf = 0;
		if (!speed) return;
		const top = list.scrollTop;
		list.scrollTop += speed;
		if (list.scrollTop === top) return;
		destination();
		raf = requestAnimationFrame(scroll);
	}
	/** @returns {void} Efface les repères sans modifier le projet. */
	function stop(): void {
		speed = 0;
		cancelAnimationFrame(raf);
		raf = 0;
		target = drag = '';
	}
	/** @param {PointerEvent} event Appui sur la ligne. @param {string} id Calque déplacé. @returns {void} */
	function start(event: PointerEvent, id: string): void {
		if ((event.target as Element).closest('button:not(.name)')) return;
		follow(event, {
			vertical: true,
			keepCursor: true,
			start: () => {
				// Le gestionnaire des raccourcis ignore les touches tant que la liste a le focus.
				if (document.activeElement instanceof HTMLElement && list.contains(document.activeElement))
					document.activeElement.blur();
				drag = id;
			},
			move: over,
			cancel: stop,
			end: (up) => {
				if (up) over(up);
				if (target && id !== target) {
					placeLayer(content, id, target, before);
					projectChanged(project, 'clips');
				}
				stop();
			}
		});
	}
</script>

<section class="layers">
	{#if !display.compact || !isStyleWorkspace(project.projectEditorState.currentTab)}
		<header>
			<label
				><span class="material-icons-outlined">search</span><input
					type="search"
					bind:value={memory.query}
					placeholder={$LL.common.search()}
					aria-label={$LL.common.search()}
				/></label
			>
			{#if display.compact}<button
					type="button"
					title={$LL.common.close()}
					onclick={() => (onClose ? onClose() : (inspector.open = false))}
					><span class="material-icons-outlined">close</span></button
				>{/if}
		</header>
	{/if}
	<div class="modes" use:choiceKeys>
		<button
			type="button"
			aria-pressed={!preview.layersNow}
			onclick={() => (preview.layersNow = false)}
			>{$layerCopy.layersAll()}
			{#if used.size}<span
					>{#if memory.query && !preview.layersNow}{filtered.length}/{/if}{used.size}</span
				>{/if}</button
		>
		<button
			type="button"
			aria-pressed={preview.layersNow}
			onclick={() => (preview.layersNow = true)}
			>{$layerCopy.layersNow()}
			{#if preview.layersNow && used.size}<span>{filtered.length}</span>{/if}</button
		>
	</div>
	<div
		class="stack"
		use:rememberScroll={memory}
		role="listbox"
		data-shortcut-surface
		aria-label={$layerCopy.layersAll()}
		tabindex="-1"
		bind:this={list}
		class:dragging={!!drag}
	>
		{#each filtered as { id, icon, label, flags } (id)}
			{@const lock = flags.inheritedLock
				? inheritedLockLabel(project, id, $touchTimeline)
				: flags.locked
					? $layerCopy.layerUnlock()
					: $layerCopy.layerLock()}
			{@const hide = flags.hidden ? $layerCopy.layerShow() : $layerCopy.layerHide()}
			<div
				role="option"
				aria-selected={selected === id}
				tabindex="-1"
				data-layer={id}
				class="row"
				class:ghost={drag === id}
				class:before={target === id && id !== drag && before}
				class:after={target === id && id !== drag && !before}
				onpointerdown={(e) => {
					if (!flags.locked) start(e, id);
				}}
				oncontextmenu={(e) => actions(e, id)}
			>
				<span class="material-icons-outlined grip">{flags.locked ? '' : 'drag_indicator'}</span>
				<button
					type="button"
					class="name"
					class:muted={flags.hidden}
					title={label}
					onclick={() => select(id)}
					ondblclick={() => select(id, true)}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							select(id, true);
						}
					}}
				>
					<span class="material-icons-outlined icon">{icon}</span><b class="truncate" dir="auto"
						>{label}</b
					></button
				>
				<button
					type="button"
					title={shortcutTitle(hide, keys?.LAYER_HIDE.keys)}
					aria-label={hide + ' ' + label}
					onclick={() => runLayerAction(project, id, 'LAYER_HIDE')}
					><span class="material-icons-outlined"
						>{flags.hidden ? 'visibility_off' : 'visibility'}</span
					></button
				>
				<button
					type="button"
					title={shortcutTitle(lock, keys?.LAYER_LOCK.keys)}
					aria-label={lock + ' ' + label}
					class:muted={flags.inheritedLock}
					class:locked={flags.locked && !flags.inheritedLock}
					onclick={() => runLayerAction(project, id, 'LAYER_LOCK')}
					><span class="material-icons-outlined">{flags.locked ? 'lock' : 'lock_open'}</span
					></button
				>
				<button
					type="button"
					title={$layerCopy.layerMenu()}
					aria-label={$layerCopy.layerMenu() + ' ' + label}
					onclick={(e) => actions(e, id)}
					><span class="material-icons-outlined">more_horiz</span></button
				>
			</div>
		{:else}{#if memory.query || preview.layersNow}<EmptySearch
					filters
					message={$layerCopy.layersEmpty()}
					clear={() => {
						memory.query = '';
						preview.layersNow = false;
					}}
				/>{:else}<p>{$layerCopy.layersEmpty()}</p>{/if}{/each}
	</div>
	<footer><span class="material-icons-outlined">info</span>{$layerCopy.layerHint()}</footer>
	<ContextMenu bind:this={menu}>
		<OverlayLayerActions layerId={context} visible={filtered.map((r) => r.id)} />
		<Item onclick={() => select(context, true)}
			><span class="material-icons-outlined">tune</span>{$touchTimeline.inspector()}</Item
		>
		{#if content.screenEffects[context]}
			<Item
				disabled={content.layerFlags[context]?.locked}
				onclick={() => {
					inspectScreen(project, addScreens(content, [content.screenEffects[context]]));
					onClose?.();
				}}
				><span class="material-icons-outlined">content_copy</span>{$screenLabels.duplicate()}</Item
			>
			<Item
				disabled={content.layerFlags[context]?.locked}
				onclick={() => editScreen(content, context)}
				><span class="material-icons-outlined">delete_outline</span>{$LL.common.delete()}</Item
			>
		{/if}
	</ContextMenu>
</section>

<style>
	.layers {
		height: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: hidden;
		border: 1px solid var(--border-color);
		border-radius: var(--radius-l);
		background: var(--bg-secondary);
		font-size: 12px;
		color: var(--text-primary);
	}
	header,
	.row,
	label,
	.modes,
	footer,
	button {
		display: flex;
		align-items: center;
	}
	header {
		gap: 4px;
		padding: 10px 6px 8px 10px;
	}
	label {
		flex: 1;
		min-width: 0;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 7px;
		padding: 0 9px;
		color: var(--text-secondary);
	}
	label:focus-within {
		border-color: var(--accent-primary);
	}
	label input {
		width: 100%;
		min-width: 0;
		border: none;
		box-shadow: none;
		background: transparent;
		height: 32px;
		padding: 0 6px;
		color: var(--text-primary);
		outline: none;
		font-size: 13px;
	}
	button {
		justify-content: center;
		cursor: pointer;
		border-radius: 5px;
		width: 27px;
		height: 28px;
		flex-shrink: 0;
		color: var(--text-secondary);
	}
	button:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.material-icons-outlined {
		font-size: 17px;
	}
	.modes {
		background: var(--bg-primary);
		margin: 0 10px 9px;
		padding: 3px;
		border-radius: 7px;
		gap: 3px;
	}
	.modes:first-child {
		margin-top: 6px;
	}
	.modes button {
		gap: 5px;
		flex: 1;
		font-size: 11px;
		width: auto;
		font-weight: 600;
		height: auto;
		min-height: 25px;
		padding: 2px 3px;
	}
	.modes [aria-pressed='true'] {
		color: var(--text-primary);
		background: var(--bg-accent);
	}
	.stack {
		overflow-y: auto;
		min-height: 0;
		flex: 1;
		padding: 5px;
		border-block-start: 1px solid var(--border-color);
		overscroll-behavior: contain;
	}
	.stack.dragging,
	.stack.dragging * {
		cursor: grabbing !important;
	}
	.row {
		user-select: none;
		position: relative;
		height: 39px;
		border-radius: 6px;
		margin-block: 1px;
		padding: 0 2px;
		content-visibility: auto;
		contain-intrinsic-size: auto 39px;
	}
	@media (any-pointer: coarse) {
		.row {
			min-height: 44px;
		}
		.row button:not(.name),
		header button {
			width: 44px;
			height: 44px;
		}
		.modes button {
			min-height: 44px;
		}
	}
	.row:hover {
		background: var(--bg-accent);
	}
	.row[aria-selected='true'] {
		background: color-mix(in srgb, var(--accent-primary) 15%, transparent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-primary) 50%, transparent);
	}
	.name {
		min-width: 0;
		flex: 1;
		gap: 8px;
		justify-content: flex-start;
		color: inherit;
		height: 100%;
		text-align: start;
	}
	.name:hover {
		background: none;
	}
	b {
		font-weight: 500;
	}
	/* Android peut cibler l’icône voisine lors d’un appui sur la poignée. */
	.grip:not(:empty),
	.grip:not(:empty) + .name .icon {
		touch-action: none;
	}
	.grip {
		color: var(--text-secondary);
		opacity: 0.45;
		cursor: grab;
		width: 18px;
	}
	.icon {
		color: var(--text-secondary);
		background: var(--bg-primary);
		border-radius: 5px;
		padding: 5px;
	}
	.row[aria-selected='true'] .icon,
	.locked {
		color: var(--accent-primary);
	}
	.muted,
	.ghost {
		opacity: 0.48;
	}
	.before {
		border-top: 2px solid var(--accent-primary);
	}
	.after {
		border-bottom: 2px solid var(--accent-primary);
	}
	footer,
	p {
		color: var(--text-secondary);
		padding: 10px 12px;
		gap: 7px;
		font-size: 11px;
	}
	footer {
		border-top: 1px solid var(--border-color);
	}
</style>
