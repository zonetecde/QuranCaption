<script lang="ts">
	import { canSplit } from '$lib/core/tracks';
	import { holdHelp } from './timelineDrag';
	import {
		editTimelineAsset,
		linkAction,
		selectedClipIds,
		pasteTimelineAsset,
		splitSelection,
		toggleMediaLink,
		clearTransitionSelection,
		inspectedMedia,
		inspectedTransition
	} from './timelineAssetClipboard.svelte';
	import { actionLabel, actionDescription, shortcutTitle } from '$lib/i18n/shortcutKey';
	import {
		workspaceMedia,
		transitionLabels,
		touchTimeline as labels
	} from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import type { Snippet } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import {
		ProjectHistoryManager,
		projectHistoryAvailability
	} from '$lib/services/project/ProjectHistoryManager';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { TrackType, ProjectEditorTabs } from '$lib/classes/enums';
	import { getVerseCount } from '$lib/core/quran';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { AssetTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
	import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
	import { projectTask } from '$lib/services/providers/projectTask';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LL from '$lib/i18n/i18n-svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { addTransitionAtCursor } from './timelineTransitions.svelte';

	let {
		snap = $bindable(),
		showWords = $bindable(true),
		showVerses = $bindable(true),
		pinned = $bindable(false),
		select,
		center,
		canCenter,
		selectionRange,
		transitionsEnabled = false,
		zoomControls,
		openLibrary
	}: {
		snap: boolean;
		showWords?: boolean;
		showVerses?: boolean;
		pinned?: boolean;
		select: (key: string) => void;
		center: () => void;
		canCenter: boolean;
		selectionRange: { startTime: number; endTime: number } | null;
		transitionsEnabled?: boolean;
		zoomControls?: Snippet;
		openLibrary?: (texts: boolean) => void;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const timeline = $derived(project.content.timeline);
	const view = $derived(project.projectEditorState.timeline);
	const current = $derived(timeline.markers.find((m) => m.time === view.cursorPosition));
	const rangeEnd = $derived(timeline.getLongestTrackDuration().ms);
	const exportState = $derived(globalState.getExportState);
	const selection = $derived(selectedClipIds().length > 0);
	const link = $derived(linkAction());
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	let markers: ReturnType<typeof ContextMenu> | undefined = $state();
	let nav: HTMLElement;
	let more: ReturnType<typeof ContextMenu> | undefined = $state();
	const mobileVideo = $derived(display.compact && !!openLibrary);
	const activeVerse = $derived(
		mobileVideo && project.kind === 'recitation'
			? globalState.getSubtitleTrack.getCurrentClip(view.cursorPosition)
			: null
	);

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
		const target = adjacentPoint(direction);
		if (target !== undefined) seek(target);
	}

	/** @param {number} direction Sens de navigation.
	 * @returns {number | undefined} Position accessible dans ce sens. */
	function adjacentPoint(direction: number): number | undefined {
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
		if (direction < 0 || target !== timeline.getPlaybackDuration().ms) return target;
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

	const controls = $derived(globalState.settings?.shortcuts.TIMELINE);
	$effect(() => {
		if (!desktopShortcuts || !controls) return;
		return ShortcutService.registerShortcuts([
			{
				key: controls.TOGGLE_VERSE_RULER,
				onKeyDown: () => {
					if (project.kind === 'recitation') showVerses = !showVerses;
				}
			},
			{ key: controls.TOGGLE_WORD_TIMINGS, onKeyDown: () => (showWords = !showWords) },
			{ key: controls.PIN_MERGE_CONTROLS, onKeyDown: () => (pinned = !pinned) }
		]);
	});
	const centerKey = $derived(globalState.settings?.shortcuts.TIMELINE.CENTER_PLAYHEAD);
	$effect(() => {
		if (desktopShortcuts && centerKey)
			return ShortcutService.registerShortcut({ key: centerKey, onKeyDown: center });
	});
	const keys = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.VideoEditor
			? globalState.settings?.shortcuts.MONTAGE
			: undefined
	);
	const selectedTransition = $derived(transitionsEnabled ? inspectedTransition() : undefined);

	/** @returns {void} Duplique la transition ou les clips sélectionnés au curseur. */
	function duplicate(): void {
		if (selectedTransition) {
			addTransitionAtCursor(
				{ ...selectedTransition.transition, id: selectedTransition.transition.effect },
				selectedTransition.track,
				view.cursorPosition,
				true
			);
		} else pasteTimelineAsset(undefined, undefined, true);
	}

	/** @param {KeyboardEvent} event Commande courante. @returns {number} Priorité sur les actions de lecture uniquement dans la timeline. */
	function priority(event: KeyboardEvent): number {
		return event.target instanceof Node && nav.parentElement?.contains(event.target) ? 10 : -1;
	}

	$effect(() => {
		if (!desktopShortcuts || !keys) return;
		return ShortcutService.registerShortcuts([
			{
				key: keys.CLEAR_TRANSITION,
				enabled: () => !!selectedTransition,
				onKeyDown: clearTransitionSelection
			},
			{
				key: keys.ADD_TRANSITION,
				enabled: () => transitionsEnabled,
				onKeyDown: () =>
					addTransitionAtCursor(undefined, selectedTransition?.track ?? inspectedMedia()?.track)
			},
			{
				key: keys.DUPLICATE,
				enabled: () => !!selectedTransition || selection,
				priority: 20,
				onKeyDown: duplicate
			},
			{
				key: keys.SPLIT_SELECTION,
				enabled: () => selection,
				priority: 20,
				onKeyDown: () => void splitSelection()
			},
			{ key: keys.CLEAR_RANGE, onKeyDown: () => range('clear') },
			{ key: keys.PREVIOUS_POINT, onKeyDown: () => point(-1) },
			{ key: keys.NEXT_POINT, onKeyDown: () => point(1) },
			{ key: keys.SNAP, priority, onKeyDown: () => (snap = !snap) },
			{ key: keys.LINK, priority, enabled: () => !!link, onKeyDown: toggleMediaLink },
			{ key: keys.MARKER, priority, onKeyDown: () => void mark() },
			{ key: keys.MARK_IN, priority, onKeyDown: () => range('i') },
			{ key: keys.MARK_OUT, priority, onKeyDown: () => range('o') }
		]);
	});
</script>

<nav
	onpointerdowncapture={holdHelp}
	class="timeline-toolbar"
	class:mobile={display.compact}
	class:mobileVideo
	bind:this={nav}
	aria-label={$labels.tracks()}
>
	<button
		class="add"
		aria-haspopup="menu"
		title={$workspaceMedia.addTrack()}
		onclick={(e) => menu?.show(e)}
		><Icon name="Plus" size={15} />{$workspaceMedia.addTrack()}{#if !display.compact}<Icon
				name="ChevronDown"
				size={12}
			/>{/if}</button
	>
	{#if display.compact && openLibrary}
		<button onclick={() => openLibrary(false)}
			><Icon name="Images" size={14} />{$transitionLabels.title()}</button
		>
		<button onclick={() => openLibrary(true)}
			><Icon name="Type" size={14} />{$labels.texts()}</button
		>
	{/if}
	{#if !display.compact}
		<i></i>
		<button
			title={shortcutTitle(actionLabel('UNDO'), globalState.settings?.shortcuts.EDITOR.UNDO.keys)}
			disabled={!$projectHistoryAvailability.canUndo}
			onclick={() => ProjectHistoryManager.undo()}><Icon name="Undo2" size={16} /></button
		>
		<button
			title={shortcutTitle(actionLabel('REDO'), globalState.settings?.shortcuts.EDITOR.REDO.keys)}
			disabled={!$projectHistoryAvailability.canRedo}
			onclick={() => ProjectHistoryManager.redo()}><Icon name="Redo2" size={16} /></button
		>
		<i></i>
		<button
			title={shortcutTitle($LL.editor.splitAtCursor(), keys?.SPLIT_SELECTION.keys)}
			disabled={!selection}
			onclick={() => splitSelection()}><Icon name="Scissors" size={16} /></button
		>
		<button
			title={shortcutTitle($labels.duplicate(), keys?.DUPLICATE.keys)}
			disabled={!selection && !selectedTransition}
			onclick={duplicate}><Icon name="Copy" size={16} /></button
		>
		<button
			title={shortcutTitle(
				$LL.common.delete(),
				globalState.settings?.shortcuts.MONTAGE.DELETE_SELECTION.keys
			)}
			disabled={!selection}
			onclick={() => editTimelineAsset('delete')}><Icon name="Trash2" size={16} /></button
		>
		<i></i>
		<button
			title={shortcutTitle($labels.snap(), keys?.SNAP.keys)}
			class:on={snap}
			aria-pressed={snap}
			onclick={() => (snap = !snap)}><Icon name="Magnet" size={16} /></button
		>{/if}
	{#if mobileVideo}
		<button
			class="more"
			aria-label={$LL.common.actions()}
			aria-haspopup="menu"
			onclick={(e) => more?.show(e)}
		>
			{#if activeVerse instanceof SubtitleClip}
				<b>{$LL.export.reflectionAyahLabel()} {activeVerse.verse}</b>
				<span>/ {getVerseCount(activeVerse.surah)}</span>
			{:else}
				{new Duration(view.cursorPosition).getFormattedTime(false, false)}
			{/if}
			<Icon name="ChevronDown" size={14} />
		</button>
	{:else}
		{@render navigationActions()}
	{/if}
	{@render zoomControls?.()}
</nav>
{#if mobileVideo}
	<ContextMenu bind:this={more}>
		<li class="navigation-actions" onpointerdowncapture={holdHelp}>
			{@render navigationActions()}
		</li>
		{@const verses = globalState.getSubtitleClips}
		{#each verses as clip, index}
			{@const previous = verses[index - 1]}
			{#if !previous || previous.surah !== clip.surah || previous.verse !== clip.verse}
				<Item onclick={() => seek(clip.startTime)}>
					<span class="btn-icon"
						>{clip.surah}:{clip.verse} · {new Duration(clip.startTime).getFormattedTime(
							false
						)}</span
					>
				</Item>
			{/if}
		{/each}
	</ContextMenu>
{/if}
{#snippet navigationActions()}
	{#if project.kind === 'recitation'}
		<button
			title={shortcutTitle(
				actionDescription('TOGGLE_VERSE_RULER'),
				controls?.TOGGLE_VERSE_RULER.keys
			)}
			class:on={showVerses}
			aria-pressed={showVerses}
			onclick={() => (showVerses = !showVerses)}
			><span class="material-icons-outlined">view_column</span><span class="sr-only"
				>{$LL.export.versesColumn()}</span
			></button
		>
	{/if}
	<button
		title={shortcutTitle(
			actionDescription('TOGGLE_WORD_TIMINGS'),
			controls?.TOGGLE_WORD_TIMINGS.keys
		)}
		class:on={showWords}
		aria-pressed={showWords}
		onclick={() => (showWords = !showWords)}
		><span class="material-icons-outlined">view_week</span><span class="sr-only"
			>{$LL.settings.resources.wbw()}</span
		></button
	>
	<button
		title={shortcutTitle(
			actionDescription('PIN_MERGE_CONTROLS'),
			controls?.PIN_MERGE_CONTROLS.keys
		)}
		class:on={pinned}
		aria-pressed={pinned}
		onclick={() => (pinned = !pinned)}
		><span class="material-icons-outlined">link</span><span class="sr-only"
			>{$LL.editor.visualMerge()}</span
		></button
	>
	<button
		class="material-icons-outlined"
		data-command="PREVIOUS_POINT"
		disabled={display.compact && view.cursorPosition <= 0}
		title={shortcutTitle($labels.previousPoint(), keys?.PREVIOUS_POINT.keys)}
		onclick={() => point(-1)}>skip_previous</button
	>
	<button
		class="time"
		data-command="CENTER_PLAYHEAD"
		disabled={display.compact && !canCenter}
		title={shortcutTitle($labels.centerPlayhead(), centerKey?.keys)}
		onclick={center}>{new Duration(view.cursorPosition).getFormattedTime(false, true)}</button
	>
	<button
		class="material-icons-outlined"
		data-command="NEXT_POINT"
		disabled={display.compact && adjacentPoint(1) === undefined}
		title={shortcutTitle($labels.nextPoint(), keys?.NEXT_POINT.keys)}
		onclick={() => point(1)}>skip_next</button
	>
	<button
		class="material-icons-outlined"
		data-command="MARKER"
		title={shortcutTitle($labels.marker(), keys?.MARKER.keys)}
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
	<button
		class="material-icons-outlined"
		data-command="MARK_IN"
		disabled={display.compact &&
			(view.cursorPosition >= rangeEnd || view.cursorPosition === exportState.videoStartTime)}
		title={shortcutTitle($labels.markIn(), keys?.MARK_IN.keys)}
		onclick={() => range('i')}>first_page</button
	>
	<button
		class="material-icons-outlined"
		data-command="MARK_OUT"
		disabled={display.compact &&
			(view.cursorPosition <= 0 ||
				view.cursorPosition > rangeEnd ||
				view.cursorPosition === exportState.videoEndTime)}
		title={shortcutTitle($labels.markOut(), keys?.MARK_OUT.keys)}
		onclick={() => range('o')}>last_page</button
	>
	<button
		class="material-icons-outlined"
		data-command="CLEAR_RANGE"
		disabled={display.compact &&
			!exportState.videoStartTime &&
			(!exportState.videoEndTime || exportState.videoEndTime === rangeEnd)}
		title={shortcutTitle($labels.clearRange(), keys?.CLEAR_RANGE.keys)}
		onclick={() => range('clear')}>deselect</button
	>
	{#if selection}
		{#if display.compact}<button
				class="material-icons-outlined"
				data-command="SPLIT_SELECTION"
				disabled={display.compact &&
					(!selectionRange || !canSplit(selectionRange, view.cursorPosition))}
				title={shortcutTitle($LL.editor.splitAtCursor(), keys?.SPLIT_SELECTION.keys)}
				onclick={() => splitSelection()}>content_cut</button
			>
			<button
				class="material-icons-outlined"
				data-command="DUPLICATE"
				disabled={display.compact && !selectionRange}
				title={shortcutTitle($labels.duplicate(), keys?.DUPLICATE.keys)}
				onclick={duplicate}>library_add</button
			>
		{/if}{#if link}<button
				class="material-icons-outlined"
				data-command="LINK"
				disabled={display.compact && !selectionRange}
				title={shortcutTitle($labels[link](), keys?.LINK.keys)}
				onclick={toggleMediaLink}>{link === 'link' ? 'link' : 'link_off'}</button
			>{/if}
	{/if}
{/snippet}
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
		background: var(--bg-secondary);
		height: 46px;
		border-bottom: 1px solid var(--border-color);
		align-items: center;
		padding: 0 10px;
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
		height: 30px;
		min-width: 31px;
		font-size: 12px;
		border-radius: 6px;
		white-space: nowrap;
	}
	button[aria-pressed='false'] {
		color: var(--text-primary);
		background: transparent;
	}
	button:not([aria-pressed]):hover,
	button.on {
		color: var(--accent-primary);
		background: var(--active-surface);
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

	i {
		height: 18px;
		width: 1px;
		background: var(--border-color);
		margin: 0 5px;
		flex: none;
	}
	@media (width>=64rem) and (width<1230px) {
		nav {
			gap: 1px;
			padding: 0 6px;
		}
		button {
			min-width: 28px;
			padding: 0 4px;
		}
		i {
			margin: 0 2px;
		}
	}
	nav:not(.mobile) .add {
		background: var(--bg-accent);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		padding: 0 9px;
		gap: 7px;
		font-size: 13px;
	}
	nav.mobile {
		order: 5;
		height: max(40px, calc(46px * var(--density)));
		padding: 0 6px;
		border-top: 1px solid var(--border-color);
	}
	nav.mobileVideo {
		overflow: hidden;
	}
	.mobileVideo button {
		flex-shrink: 1;
		min-width: 0;
	}
	.mobileVideo .more {
		margin-left: auto;
		font-size: 11px;
		flex-shrink: 0;
	}
	.more b {
		color: var(--accent-primary);
		font-weight: 550;
	}
	.navigation-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 5px;
		padding: 8px;
	}
	.navigation-actions button {
		min-width: 44px;
		height: 44px;
	}
	@media (width < 380px) {
		nav.mobileVideo button {
			font-size: 11px;
			padding-inline: 3px;
		}
	}
	@media (width < 350px) {
		.mobileVideo button :global(svg),
		.mobileVideo .more span {
			display: none;
		}
	}
	.mobile button {
		padding: 0 5px;
	}
</style>
