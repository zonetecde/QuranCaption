<script lang="ts">
	import { onMount } from 'svelte';
	import ContextMenu from '$lib/components/ContextMenu.svelte';
	import Item from '$lib/components/MenuItem.svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import { TrackType, ProjectEditorTabs, Duration } from '$lib/classes';
	import { AssetTrack, CustomTextTrack } from '$lib/classes/Track.svelte';
	import { getProjectSession, projectChanged } from '$lib/editor/projectSession';
	import { projectTask } from '$lib/services/providers/projectTask';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import LL from '$lib/i18n/i18n-svelte';
	import ShortcutService from '$lib/services/ShortcutService';
	import { addTransitionAtCursor } from './timelineTransitions.svelte';
	import {
		linkAction,
		selectedClipIds,
		pasteTimelineAsset,
		splitSelection,
		toggleMediaLink,
		clearTransitionSelection,
		inspectedMedia,
		inspectedTransition
	} from './timelineAssetClipboard.svelte';

	let {
		snap = $bindable(),
		select,
		center,
		transitionsEnabled = false
	}: {
		snap: boolean;
		select: (key: string) => void;
		center: () => void;
		transitionsEnabled?: boolean;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const timeline = $derived(project.content.timeline);
	const view = $derived(project.projectEditorState.timeline);
	const current = $derived(timeline.markers.find((m) => m.time === view.cursorPosition));
	const selection = $derived(selectedClipIds().length > 0);
	const link = $derived(linkAction());
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	let markers: ReturnType<typeof ContextMenu> | undefined = $state();
	let nav: HTMLElement;

	/** @param {TrackType} type Groupe de destination. @returns {void} */
	function add(type: TrackType): void {
		const track = type === TrackType.CustomClip ? new CustomTextTrack() : new AssetTrack(type);
		track.freeSubtitle = type === TrackType.CustomClip;
		getProjectSession(project).history.track('add timeline track', () => {
			const first = timeline.tracks.findIndex(
				(t) => t.type === type && (type !== TrackType.CustomClip || t.freeSubtitle)
			);
			if (type === TrackType.Audio || first === -1) timeline.tracks.push(track);
			else timeline.tracks.splice(first, 0, track);
		});
		projectChanged(project, 'clips');
		select(String(track.id));
	}

	/** @param {boolean} remove Retire le repère au curseur. @returns {Promise<void>} */
	async function mark(remove = false): Promise<void> {
		const valid = projectTask(project);
		const time = view.cursorPosition;
		const marker = current;
		const name = remove
			? ''
			: (
					await ModalManager.inputModal(
						$labels.marker(),
						marker?.name ?? $labels.marker() + ' ' + (timeline.markers.length + 1)
					)
				)?.trim();
		if (!valid() || (!remove && !name)) return;
		getProjectSession(project).history.track('timeline marker', () => {
			timeline.markers = timeline.markers.filter((m) => m.time !== time);
			if (name) timeline.markers.push({ time, name });
			timeline.markers.sort((a, b) => a.time - b.time);
		});
	}

	/** @param {number} time Instant à centrer. @returns {void} */
	function seek(time: number): void {
		view.movePreviewTo = view.cursorPosition = time;
		center();
	}

	/** @param {number} direction Sens de navigation. @returns {void} */
	function point(direction: number): void {
		const cursor = view.cursorPosition;
		let target = direction < 0 ? 0 : timeline.getPlaybackDuration().ms;
		/** @param {number} time Bord de clip ou repère. @returns {void} */
		function consider(time: number): void {
			if ((time - cursor) * direction > 0 && (time - target) * direction < 0) target = time;
		}
		for (const track of timeline.tracks)
			for (const clip of track.clips) {
				consider(clip.startTime);
				consider(clip.endTime);
			}
		for (const m of timeline.markers) consider(m.time);
		consider(globalState.getExportState.videoStartTime);
		consider(globalState.getExportState.videoEndTime);
		if (direction < 0 || target !== timeline.getPlaybackDuration().ms) seek(target);
	}

	/** @param {'i'|'o'|'clear'} edge Borne d’export à poser ou réinitialiser. @returns {void} */
	function range(edge: 'i' | 'o' | 'clear'): void {
		const state = globalState.getExportState;
		const end = timeline.getLongestTrackDuration().ms;
		const cursor = view.cursorPosition;
		if ((edge === 'i' && cursor >= end) || (edge === 'o' && (cursor <= 0 || cursor > end))) return;
		getProjectSession(project).history.track('set export range', () => {
			state.exportRangeMode = 'time';
			if (edge === 'clear') {
				state.videoStartTime = 0;
				state.videoEndTime = end;
			} else if (edge === 'i') {
				state.videoStartTime = cursor;
				if (state.videoEndTime <= cursor) state.videoEndTime = end;
			} else {
				state.videoEndTime = cursor;
				if (state.videoStartTime >= cursor) state.videoStartTime = 0;
			}
		});
	}

	/** @param {KeyboardEvent} event Commande du montage hors champs de saisie. @returns {void} */
	function shortcut(event: KeyboardEvent): void {
		if (
			event.defaultPrevented ||
			event.repeat ||
			event.isComposing ||
			project.projectEditorState.currentTab !== ProjectEditorTabs.VideoEditor ||
			globalState.shared.quickTimelineEditor.active ||
			document.querySelector('.modal-wrapper,[role="dialog"]') ||
			(event.target instanceof Element &&
				event.target.closest('input,textarea,select,[contenteditable=true],[role=menu]'))
		)
			return;
		const key = event.key.toLowerCase();
		const effect = transitionsEnabled ? inspectedTransition() : undefined;
		if (key === 'escape' && effect && !event.defaultPrevented) {
			clearTransitionSelection();
			return;
		}
		if (event.ctrlKey || event.metaKey) {
			if (event.altKey) return;
			if (transitionsEnabled && !event.shiftKey && key === 't')
				addTransitionAtCursor(undefined, effect?.track ?? inspectedMedia()?.track);
			else if (effect && !event.shiftKey && key === 'd')
				addTransitionAtCursor(
					{ ...effect.transition, id: effect.transition.effect },
					effect.track,
					view.cursorPosition,
					true
				);
			else if (event.shiftKey && key === 'x') range('clear');
			else if (!event.shiftKey && key === 'k' && selection) void splitSelection();
			else if (!event.shiftKey && key === 'd' && selection)
				pasteTimelineAsset(undefined, undefined, true);
			else return;
		} else if (event.altKey && !event.shiftKey) {
			if (key === 'arrowleft' || key === 'arrowright') point(key === 'arrowleft' ? -1 : 1);
			else return;
		} else {
			if (event.altKey || event.shiftKey) return;
			// Les commandes configurées restent prioritaires hors du montage actif.
			if (
				ShortcutService.hasShortcut(key) &&
				!(event.target instanceof Element && nav.parentElement?.contains(event.target))
			)
				return;
			if (key === 's') snap = !snap;
			else if (key === 'u' && link) toggleMediaLink();
			else if (key === 'm') void mark();
			else if (key === 'i' || key === 'o') range(key);
			else return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
	}
	onMount(() => {
		window.addEventListener('keydown', shortcut, true);
		return () => window.removeEventListener('keydown', shortcut, true);
	});
</script>

<nav class="timeline-toolbar" bind:this={nav} aria-label={$labels.tracks()}>
	<button aria-haspopup="menu" title={$labels.tracks()} onclick={(e) => menu?.show(e)}
		><span class="material-icons-outlined">add</span>{$labels.tracks()}</button
	>
	<button
		title={$labels.snap() + ' · S'}
		class:on={snap}
		aria-pressed={snap}
		onclick={() => (snap = !snap)}
		><span class="material-icons-outlined">align_horizontal_left</span>{$labels.snap()}</button
	>
	<button
		class="material-icons-outlined"
		title={$labels.previousPoint() + ' · Alt+←'}
		onclick={() => point(-1)}>skip_previous</button
	>
	<button class="time" title={$labels.tracks()} onclick={center}
		>{new Duration(view.cursorPosition).getFormattedTime(false, true)}</button
	>
	<button
		class="material-icons-outlined"
		title={$labels.nextPoint() + ' · Alt+→'}
		onclick={() => point(1)}>skip_next</button
	>
	<button
		class="material-icons-outlined"
		title={$labels.marker() + ' · M'}
		class:on={!!current}
		onclick={() => mark()}>bookmark_add</button
	>
	{#if timeline.markers.length}
		<button
			class="material-icons-outlined"
			title={$labels.marker()}
			aria-haspopup="menu"
			onclick={(e) => markers?.show(e)}>bookmarks</button
		>
	{/if}
	<button title={$labels.markIn()} onclick={() => range('i')}>[ I</button>
	<button title={$labels.markOut()} onclick={() => range('o')}>O ]</button>
	<button
		class="material-icons-outlined"
		title={$labels.clearRange() + ' · Ctrl+Shift+X'}
		onclick={() => range('clear')}>deselect</button
	>
	{#if selection}
		<button
			class="material-icons-outlined"
			title={$LL.editor.splitAtCursor() + ' · Ctrl+K'}
			onclick={() => splitSelection()}>content_cut</button
		>
		<button
			class="material-icons-outlined"
			title={$labels.duplicate() + ' · Ctrl+D'}
			onclick={() => pasteTimelineAsset(undefined, undefined, true)}>library_add</button
		>
		{#if link}<button
				class="material-icons-outlined"
				title={$labels[link]() + ' · U'}
				onclick={toggleMediaLink}>{link === 'link' ? 'link' : 'link_off'}</button
			>{/if}
	{/if}
</nav>
<ContextMenu bind:this={menu}>
	<Item onclick={() => add(TrackType.Video)}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">videocam</span>{$labels.videoTrack()}
		</div></Item
	>
	<Item onclick={() => add(TrackType.Audio)}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">audiotrack</span
			>{$labels.audioTrack()}
		</div></Item
	>
	<Item onclick={() => add(TrackType.CustomClip)}
		><div class="btn-icon">
			<span class="material-icons-outlined" aria-hidden="true">title</span>{$labels.freeTrack()}
		</div></Item
	>
</ContextMenu>
<ContextMenu bind:this={markers}>
	{#if current}<Item onclick={() => mark(true)}
			><div class="btn-icon">{$LL.common.delete()} · {current.name}</div></Item
		>{/if}
	{#each timeline.markers as marker (marker.time)}
		<Item onclick={() => seek(marker.time)}
			><div class="btn-icon">
				{new Duration(marker.time).getFormattedTime(false, true)} · {marker.name}
			</div></Item
		>
	{/each}
</ContextMenu>

<style>
	nav {
		display: flex;
		flex-shrink: 0;
		gap: 2px;
		background: var(--timeline-ruler-bg);
		align-items: center;
		padding: 2px 6px;
		overflow-x: auto;
		scrollbar-width: none;
		color: var(--text-secondary);
	}
	button {
		flex: none;
		padding: 0 6px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		cursor: pointer;
		height: 24px;
		font-size: 12px;
		border-radius: 4px;
		white-space: nowrap;
	}
	button:hover,
	button.on {
		color: #58a6ff;
		background: #58a6ff22;
	}
	.time {
		font: 12px monospace;
		color: var(--text-primary);
	}
	.material-icons-outlined {
		font-size: 17px !important;
	}
	@media (pointer: coarse) {
		button {
			height: 34px;
			min-width: 34px;
		}
	}
</style>
