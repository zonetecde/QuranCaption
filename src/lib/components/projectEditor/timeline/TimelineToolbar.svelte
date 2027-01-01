<script lang="ts">
	import { isAndroid } from '$lib/platform/capabilities';
	import { textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { editableSelectionRange } from '$lib/editor/timeline/timelineEdits';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import {
		canRequestWordTimings,
		timingRequests
	} from '../tabs/subtitlesEditor/requestWordTimings';
	import {
		splitSelection,
		selectTimelineClip,
		canPasteTimelineAsset,
		editTimelineAsset,
		pasteTimelineAsset,
		timelineAssetSelection
	} from './timelineAssetClipboard.svelte';
	import type { Snippet } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { wordTimingLabels } from '$lib/i18n/wordTiming';
	import { openManualWordByWordEdit } from '$lib/services/translations/WbwHelper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectEditorTabs, TrackType, isStyleWorkspace } from '$lib/classes/enums';
	import { canSplit } from '$lib/core/tracks';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		adjacentSubtitle,
		goToAdjacentSubtitleFromCursor
	} from '$lib/services/subtitles/SubtitleNavigation';
	import { display } from '$lib/runes/display.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import * as actions from './timelineActions';
	import { holdHelp, type TimelineTools } from './timelineDrag';
	import { getLocaleDirection } from '$lib/i18n/direction';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';

	let {
		tracks,
		canCenter,
		selectionRange,
		tools,
		mediaLayout,
		mediaOpen,
		openMedia,
		openInspector,
		subtitleActions,
		moreNavigation,
		openNavigation,
		deleteSelection,
		children,
		snap = $bindable()
	}: {
		subtitleActions?: Snippet;
		moreNavigation?: Snippet;
		openNavigation?: (event: MouseEvent) => void;
		deleteSelection: Snippet;
		children?: Snippet;
		mediaLayout?: boolean;
		mediaOpen?: boolean;
		openMedia?: (stock?: boolean) => void;
		openInspector?: () => void;
		snap?: boolean;
		tracks: HTMLElement | null;
		canCenter: boolean;
		selectionRange: { startTime: number; endTime: number } | null;
		tools: TimelineTools;
	} = $props();

	const keys = $derived(globalState.settings?.shortcuts);
	const navigation = $derived(
		globalState.currentProject?.projectEditorState.currentTab ===
			ProjectEditorTabs.SubtitlesEditor ||
			globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Translations
			? undefined
			: keys?.EDITOR
	);
	const shortcuts = $derived($LL.settings.shortcutAction);
	const style = $derived(
		isStyleWorkspace(globalState.currentProject?.projectEditorState.currentTab)
	);
	const project = $derived(globalState.currentProject!);
	const selected = $derived.by(() => {
		const target = timelineAssetSelection.current;
		const project = globalState.currentProject;
		if (!project || target?.project !== project) return;
		return project.content.timeline.tracks
			.find((track) => track.clips.some((clip) => clip.id === target.clipId))
			?.clips.find((clip) => clip.id === target.clipId);
	});
	let open = $state(false);
	const mobileVideo = $derived(display.compact && !!openMedia);
	const androidVideo = $derived(isAndroid && mobileVideo);
	const layer = $derived(isAndroid && textSelection(project).layer);
	const overlay = $derived(
		!selected &&
			layer &&
			tracks?.querySelector<HTMLElement>('[data-overlay-clip="' + CSS.escape(layer) + '"]')
	);
	const animation = $derived(timelineAssetSelection.current?.animation);
	const clipActions = $derived(isAndroid && (selected || overlay || animation));

	/** Affiche le même menu que le clic droit pour le média sélectionné ou le sous-titre courant.
	 * @param {MouseEvent} event Appui du bouton.
	 * @returns {void}
	 */
	function showClipMenu(event: MouseEvent): void {
		event.stopPropagation();
		const id = globalState.getSubtitleTrack.getCurrentClip(
			globalState.getTimelineState.cursorPosition
		)?.id;
		const selector = '[data-edit-clip="' + selected?.id + '"]';
		const translation =
			selected &&
			layer &&
			tracks?.querySelector<HTMLElement>(selector + '[data-edition="' + CSS.escape(layer) + '"]');
		const item =
			(animation &&
				tracks?.querySelector<HTMLElement>('[data-kind="Animations"] [data-active-item]')) ||
			overlay ||
			translation ||
			tracks?.querySelector<HTMLElement>(selector) ||
			(!clipActions &&
				(tracks?.querySelector<HTMLElement>('[data-active-item]') ??
					tracks?.querySelector<HTMLElement>('[data-subtitle-id="' + id + '"]')));
		if (!item) {
			open = true;
			return;
		}
		const rect = item.getBoundingClientRect();
		const cursor = tracks?.querySelector('#cursor')?.getBoundingClientRect().left ?? rect.left;
		item.dispatchEvent(
			new MouseEvent('contextmenu', {
				bubbles: true,
				cancelable: true,
				clientX: Math.max(rect.left, Math.min(cursor, rect.right)),
				clientY: rect.top
			})
		);
	}

	const subtitles = $derived(globalState.getSubtitleTrack);
	const cursor = $derived(globalState.getTimelineState.cursorPosition);
	const current = $derived(subtitles.getCurrentClip(cursor));
	// Ne jamais couper implicitement une piste masquée dans le montage portrait.
	const implicit = $derived.by(() => {
		if (!androidVideo || clipActions) return;
		if (current && !mediaLayout) return { track: subtitles, clip: current };
		const media = project.content.timeline.tracks.flatMap((track) =>
			track.type === TrackType.Audio || track.type === TrackType.Video
				? track.getCurrentClips(cursor).map((clip) => ({ track, clip }))
				: []
		);
		return media.length === 1 ? media[0] : undefined;
	});
	const splitRange = $derived(
		mediaLayout && timelineAssetSelection.current?.trackType === TrackType.Subtitle
			? null
			: implicit
				? editableSelectionRange(project, [implicit.clip.id])
				: selectionRange
	);
	const canTransfer = $derived(
		!subtitles.isLocked() && subtitles.clips.some((_, i) => transferable(i))
	);

	/** @param {number} index Position du segment de gauche.
	 * @returns {boolean} La paire adjacente dispose de mots à redistribuer. */
	function transferable(index: number): boolean {
		const left = subtitles.clips[index];
		const right = subtitles.clips[index + 1];
		if (!isTimedSubtitle(left) || !isTimedSubtitle(right)) return false;
		const a = left.alignmentMetadata?.words.length ?? 0;
		const b = right.alignmentMetadata?.words.length ?? 0;
		if (!b || Math.max(a, b) < 2) return false;
		if (left instanceof SubtitleClip && right instanceof SubtitleClip)
			return (
				right.startTime - left.endTime <= 1 &&
				left.surah === right.surah &&
				left.verse === right.verse &&
				left.endWordIndex + 1 === right.startWordIndex
			);
		return a > 0 && right.startTime - left.endTime <= 2;
	}

	/** @param {boolean} start Début du segment plutôt que fin.
	 * @returns {boolean} La borne peut être déplacée au curseur. */
	function canSetBoundary(start: boolean): boolean {
		if (subtitles.isLocked()) return false;
		if (globalState.shared.wbwEdit.active) return true;
		if (tools.transferWords) {
			if (
				!current ||
				!isTimedSubtitle(current) ||
				(current.alignmentMetadata?.words.length ?? 0) < 2
			)
				return false;
			return transferable(subtitles.clips.indexOf(current) - (start ? 1 : 0));
		}
		if (current)
			return start
				? cursor > current.startTime && current.endTime - cursor > 50
				: cursor < current.endTime && cursor - current.startTime > 50;
		const outer = start ? subtitles.clips[0] : subtitles.clips.at(-1);
		return !!outer && (start ? cursor < outer.startTime : cursor > outer.endTime);
	}

	/** @param {string} [command] Identifiant de la commande affichée.
	 * @returns {boolean} Action disponible dans le contexte courant. */
	function available(command?: string): boolean {
		switch (command) {
			case 'GO_TO_START':
				return cursor > 1 || globalState.getVideoPreviewState.isPlaying;
			case 'CENTER_PLAYHEAD':
				return !!canCenter;
			case 'MOVE_BACKWARD':
				return cursor > 1;
			case 'MOVE_FORWARD':
				return cursor < project.content.timeline.getPlaybackDuration().ms;
			case 'FRAME_BACKWARD':
			case 'FRAME_FORWARD':
				return (
					!globalState.getVideoPreviewState.isPlaying &&
					(command === 'FRAME_BACKWARD'
						? cursor > 1
						: cursor < project.content.timeline.getPlaybackDuration().ms)
				);
			case 'PREVIOUS_SUBTITLE':
				return !!adjacentSubtitle(project, 'previous');
			case 'NEXT_SUBTITLE':
				return !!adjacentSubtitle(project, 'next');
			case 'PREVIOUS_MARKED_SEGMENT':
				return !!subtitles.getPreviousMarkedClip(cursor);
			case 'NEXT_MARKED_SEGMENT':
				return !!subtitles.getNextMarkedClip(cursor);
			case 'SET_LAST_SUBTITLE_START':
				return canSetBoundary(true);
			case 'SET_LAST_SUBTITLE_END':
				return canSetBoundary(false);
			case 'SPLIT_SUBTITLE':
			case 'SPLIT_SUBTITLE_EXACT': {
				const selection = globalState.selectedStyleSubtitles;
				const clip = selection.length === 1 ? selection[0] : current;
				return (
					!subtitles.isLocked() &&
					(isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip) &&
					subtitles.clips.includes(clip) &&
					canSplit(clip, cursor)
				);
			}
			case 'QUICK_MERGE_AT_CURSOR':
				return !subtitles.locked && !!actions.quickMergeTarget(tracks);
			case 'MANUAL_WBW_TIMESTAMPS':
				return (
					!subtitles.isLocked() && current instanceof SubtitleClip && !timingRequests.has(current)
				);
			case 'REFETCH_WBW_TIMESTAMPS':
				return (
					!subtitles.isLocked() &&
					canRequestWordTimings(project, current) &&
					!timingRequests.has(current)
				);
			case 'REMOVE_SUBTITLE_AT_CURSOR':
				return !subtitles.isLocked() && !!current;
			case 'CUT':
				return !!selectionRange;
			case 'DELETE_SELECTION':
				return !!selectionRange || !!animation;
			default:
				return true;
		}
	}

	const editing = $derived([
		[
			'SET_LAST_SUBTITLE_START',
			'first_page',
			shortcutTitle(
				$LL.editor.captionDesk.start(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START.keys
			),
			() => actions.setSubtitleBoundary('start', tools.transferWords)
		],
		[
			'SET_LAST_SUBTITLE_END',
			'last_page',
			shortcutTitle(
				$LL.editor.captionDesk.end(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END.keys
			),
			() => actions.setSubtitleBoundary('end', tools.transferWords)
		],
		[
			'SPLIT_SUBTITLE',
			'content_cut',
			shortcutTitle($labels.splitByWords(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE.keys),
			() => actions.handleSplitSubtitle('words')
		],
		[
			'SPLIT_SUBTITLE_EXACT',
			'call_split',
			shortcutTitle($labels.splitKeepText(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE_EXACT.keys),
			() => actions.handleSplitSubtitle('keep')
		],
		...(globalState.currentProject?.kind === 'speech'
			? []
			: [
					[
						'REFETCH_WBW_TIMESTAMPS',
						'sync',
						shortcutTitle(
							$labels.reloadTimings(),
							keys?.SUBTITLES_EDITOR.REFETCH_WBW_TIMESTAMPS.keys
						),
						actions.handleRefetchWbwTimestamps
					] as const,
					[
						'MANUAL_WBW_TIMESTAMPS',
						'edit',
						$wordTimingLabels.setManually(),
						() => openManualWordByWordEdit()
					] as const
				]),
		[
			'QUICK_MERGE_AT_CURSOR',
			'merge_type',
			shortcutTitle($labels.mergeOrSeparate(), keys?.TIMELINE.QUICK_MERGE_AT_CURSOR.keys),
			() => actions.handleQuickMergeAtCursor(tracks)
		],
		[
			'REMOVE_SUBTITLE_AT_CURSOR',
			'delete_outline',
			shortcutTitle($labels.deleteHere(), keys?.SUBTITLES_EDITOR.REMOVE_SUBTITLE_AT_CURSOR.keys),
			actions.handleRemoveSubtitleAtCursor
		]
	] as const);

	const movement = $derived([
		[
			'PREVIOUS_MARKED_SEGMENT',
			'outlined_flag',
			shortcutTitle($labels.previousMarked(), keys?.TIMELINE.PREVIOUS_MARKED_SEGMENT.keys),
			actions.handlePreviousMarkedSegment
		],
		[
			'NEXT_MARKED_SEGMENT',
			'flag',
			shortcutTitle($labels.nextMarked(), keys?.TIMELINE.NEXT_MARKED_SEGMENT.keys),
			actions.handleNextMarkedSegment
		],
		[
			'MOVE_BACKWARD',
			'fast_rewind',
			shortcutTitle($labels.backTwoSeconds(), keys?.VIDEO_PREVIEW.MOVE_BACKWARD.keys),
			() => actions.movePlayhead(-2000)
		],
		[
			'MOVE_FORWARD',
			'fast_forward',
			shortcutTitle($labels.forwardTwoSeconds(), keys?.VIDEO_PREVIEW.MOVE_FORWARD.keys),
			() => actions.movePlayhead(2000)
		],
		[
			'GO_TO_START',
			'skip_previous',
			shortcutTitle(shortcuts.GO_TO_START(), keys?.VIDEO_PREVIEW.GO_TO_START.keys),
			() => actions.movePlayhead()
		],
		[
			'CENTER_PLAYHEAD',
			'my_location',
			shortcutTitle($labels.centerPlayhead(), keys?.TIMELINE.CENTER_PLAYHEAD.keys),
			() => globalState.getVideoPreviewState.scrollTimelineToCursor()
		]
	] as const);
</script>

{#snippet commandButtons(items: typeof editing | typeof movement)}
	{#each items as [command, icon, label, run] (command)}
		{#if command !== 'CENTER_PLAYHEAD' || !moreNavigation}
			<button
				data-command={command}
				disabled={!available(command)}
				onclick={() => {
					open = false;
					void run();
				}}
			>
				<span class="material-icons-outlined" aria-hidden="true">{icon}</span>
				{label}
			</button>
		{/if}
	{/each}
{/snippet}

{#snippet tool(
	icon: string,
	label: string,
	run: (event: MouseEvent) => void,
	active = false,
	binding?: string[],
	command?: string
)}
	<button
		type="button"
		title={shortcutTitle(label, binding)}
		aria-label={label}
		data-command={command}
		disabled={!available(command)}
		data-help={icon === 'checklist' ? $labels.multipleHelp() : undefined}
		aria-pressed={icon === 'checklist' ? active : undefined}
		class:active={icon === 'checklist' && active}
		class:text-accent={active}
		onclick={run}
	>
		<span class="material-icons-outlined text-lg!" aria-hidden="true">{icon}</span>
		<span class="tool-label">{label}</span>
	</button>
{/snippet}
{#snippet multipleSelection()}
	{@render tool(
		'checklist',
		$labels.multipleSelection(),
		() => (tools.multiple = !tools.multiple),
		tools.multiple
	)}
{/snippet}
{#snippet steps()}
	{@render tool(
		'skip_previous',
		$labels.previousSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'previous'),
		false,
		navigation?.PREVIOUS_SUBTITLE.keys,
		'PREVIOUS_SUBTITLE'
	)}
	{@render tool(
		'skip_next',
		$labels.nextSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'next'),
		false,
		navigation?.NEXT_SUBTITLE.keys,
		'NEXT_SUBTITLE'
	)}
	{@render tool(
		'navigate_before',
		shortcuts.FRAME_BACKWARD(),
		() => actions.moveCursorByFrame(-1),
		false,
		keys?.TIMELINE.FRAME_BACKWARD.keys,
		'FRAME_BACKWARD'
	)}
	{@render tool(
		'navigate_next',
		shortcuts.FRAME_FORWARD(),
		() => actions.moveCursorByFrame(1),
		false,
		keys?.TIMELINE.FRAME_FORWARD.keys,
		'FRAME_FORWARD'
	)}
{/snippet}
{#snippet selectionTools()}
	{#if selected}
		{@render tool(
			'content_copy',
			$LL.common.copy(),
			() => editTimelineAsset('copy'),
			false,
			keys?.MONTAGE.COPY.keys,
			'COPY'
		)}
		{@render tool(
			'content_cut',
			$LL.common.cut(),
			() => editTimelineAsset('cut'),
			false,
			keys?.MONTAGE.CUT.keys,
			'CUT'
		)}
	{/if}
	{#if (selected || animation) && (!display.compact || mobileVideo || subtitleActions)}
		{@render tool(
			'delete',
			$LL.common.delete(),
			() => editTimelineAsset('delete'),
			false,
			keys?.MONTAGE.DELETE_SELECTION.keys,
			'DELETE_SELECTION'
		)}
	{/if}
	{#if canPasteTimelineAsset()}
		{@render tool(
			'content_paste',
			$LL.common.paste(),
			() => pasteTimelineAsset(),
			false,
			keys?.MONTAGE.PASTE.keys,
			'PASTE'
		)}
	{/if}
{/snippet}
<div
	onpointerdowncapture={holdHelp}
	class:mobileVideo
	class:androidVideo
	class:mediaLayout
	class="timeline-toolbar flex items-center justify-between bg-secondary text-primary border-b border-color shrink-0"
>
	<div class="flex items-center flex-1 min-w-0 overflow-x-auto">
		{@render subtitleActions?.()}
		{#if openInspector}<button
				class="inspector-switch"
				class:media={!androidVideo}
				aria-label={$labels.inspector()}
				onclick={openInspector}
				><span class="material-icons-outlined">tune</span
				>{#if !mobileVideo}{$labels.inspector()}{/if}</button
			>{/if}
		{#if openMedia && !androidVideo && !mediaLayout}<button
				class="media asset-switch"
				aria-label={$LL.batch.media()}
				aria-expanded={mediaOpen}
				onclick={() => openMedia?.()}
			>
				<Icon name="Plus" size={16} />
				{#if !mobileVideo || display.width >= (openInspector ? 435 : 350)}
					<span>{$LL.batch.media()}</span>
				{/if}
			</button>{/if}
		{#if clipActions}
			<button class="media clip-actions" aria-haspopup="menu" onclick={showClipMenu}>
				<span>{$LL.common.actions()}</span><Icon name="ChevronDown" size={15} />
			</button>
		{:else if mobileVideo && !isAndroid && !mediaLayout}
			<button aria-label={$LL.editor.stockMedia()} onclick={() => openMedia?.(true)}
				><Icon name="Images" size={17} /></button
			>
		{/if}
		{#if subtitleActions}
			{@render tool(
				'content_cut',
				shortcuts.SPLIT_SUBTITLE(),
				() => actions.handleSplitSubtitle('words'),
				false,
				undefined,
				'SPLIT_SUBTITLE'
			)}
		{:else}
			<button
				data-command="SPLIT_SELECTION"
				disabled={!splitRange || !canSplit(splitRange, cursor)}
				title={$LL.editor.splitAtCursor()}
				onclick={() => {
					if (implicit) selectTimelineClip(implicit.track, implicit.clip.id);
					void splitSelection();
				}}><Icon name="Scissors" size={16} /></button
			>
		{/if}
		{#if mobileVideo && !isAndroid && !mediaLayout}
			{@render tool(
				'call_split',
				shortcuts.SPLIT_SUBTITLE(),
				() => actions.handleSplitSubtitle('words'),
				false,
				undefined,
				'SPLIT_SUBTITLE'
			)}
			{@render multipleSelection()}
		{/if}
		<button
			data-command="SNAP"
			class:active={snap}
			aria-pressed={snap}
			title={$labels.snap()}
			onclick={() => (snap = !snap)}><Icon name="Magnet" /></button
		>
		{#if !mobileVideo && !subtitleActions}{@render tool(
				'tune',
				$LL.editor.quickActions(),
				() => (open = true),
				tools.transferWords
			)}{/if}

		{#if !mobileVideo && !subtitleActions}
			{@render steps()}
			{@render tool(
				'my_location',
				$labels.centerPlayhead(),
				() => globalState.getVideoPreviewState.scrollTimelineToCursor(),
				false,
				keys?.TIMELINE.CENTER_PLAYHEAD.keys,
				'CENTER_PLAYHEAD'
			)}
			{@render multipleSelection()}
			{@render selectionTools()}
		{/if}
	</div>
	{@render deleteSelection()}
	{#if mobileVideo || subtitleActions}
		{@render tool(
			'more_horiz',
			$LL.editor.quickActions(),
			() => (open = true),
			tools.transferWords || (androidVideo && tools.multiple)
		)}
	{:else if !clipActions}
		{@render tool('more_horiz', $LL.common.actions(), showClipMenu)}
	{/if}
	{@render children?.()}
</div>
{#if open}
	<div
		class="quick-backdrop fixed inset-0 z-[1500] flex items-end justify-center bg-black/50"
		dir={getLocaleDirection($locale)}
	>
		<button class="absolute inset-0" aria-label={$LL.common.close()} onclick={() => (open = false)}
		></button>
		<div
			class="quick-actions relative max-h-[78dvh] w-full max-w-lg overflow-auto rounded-t-2xl bg-secondary text-primary"
			use:modalSheet={() => (open = false)}
			onpointerdowncapture={holdHelp}
			role="dialog"
			aria-label={$LL.editor.quickActions()}
		>
			<div class="sticky top-0 z-10">
				<ModalHeader icon="bolt" title={$LL.editor.quickActions()} close={() => (open = false)} />
			</div>

			{#if androidVideo}
				<div class="commands grid grid-cols-2 gap-2 px-4 pt-4">
					<button
						class="rounded-lg flex items-center justify-center gap-2 min-h-11 text-sm"
						onclick={(event) => {
							open = false;
							openNavigation?.(event);
						}}
					>
						<Icon name="List" size={16} />
						{current instanceof SubtitleClip
							? $LL.export.reflectionAyahLabel() + ' ' + current.verse
							: $LL.editor.timeline()}
						<Icon name="ChevronDown" size={14} />
					</button>
					<button
						class="rounded-lg flex items-center justify-center gap-2 min-h-11 text-sm"
						onclick={() => {
							open = false;
							openMedia?.(true);
						}}><Icon name="Images" size={16} />{$LL.editor.stockMedia()}</button
					>
				</div>
			{/if}
			<section>
				<h3>{$LL.editor.subtitles()}</h3>
				{#if !globalState.getSubtitleTrack.clips.length}
					<p class="text-sm text-secondary mb-2">{$LL.editor.noSubtitlesInTimeline()}</p>
				{/if}
				<div class="action-grid">
					{@render commandButtons(editing)}
					{#if style && globalState.selectedStyleSubtitles.length}
						<button
							disabled={subtitles.isLocked()}
							onclick={() => {
								open = false;
								actions.handleRemoveSelectedSubtitles();
							}}
							><Icon name="Trash2" />{$LL.common.delete()} ({globalState.selectedStyleSubtitles
								.length})</button
						>
					{/if}
				</div>
				<label data-help={$labels.transferHelp()} class="flex items-center gap-2 min-h-11 text-sm">
					<input
						type="checkbox"
						disabled={!tools.transferWords && !canTransfer}
						bind:checked={tools.transferWords}
					/>
					{$labels.transferWords()}
				</label>
			</section>
			{#if mobileVideo || subtitleActions}
				<div class="action-grid px-4 pb-3">
					{@render multipleSelection()}
					{@render selectionTools()}
					{#if !isAndroid && (selected || openInspector)}
						{@render tool('more_horiz', $LL.common.actions(), (event) => {
							open = false;
							showClipMenu(event);
						})}
					{/if}
				</div>
			{/if}
			{#if moreNavigation}<div>{@render moreNavigation()}</div>{/if}
			<section>
				<h3>{$labels.navigate()}</h3>
				<div class="action-grid">
					{#if mobileVideo || subtitleActions}{@render steps()}{/if}
					{@render commandButtons(movement)}
				</div>
			</section>
			<p class="text-xs text-secondary p-4 leading-relaxed">
				{$labels.holdHint()}
				{isAndroid ? $labels.mobileGestureHint() : $labels.gestureHint()}
			</p>
		</div>
	</div>
{/if}

<style>
	.quick-backdrop:global(.compact-sheet-wrapper) {
		/* La timeline annule le zoom de l’interface Android. */
		--modal-bottom: env(safe-area-inset-bottom, 0px);
		height: auto !important;
	}
	.quick-actions:global(.compact-sheet-panel) {
		display: flex;
		flex-direction: column;
		height: auto !important;
		max-height: min(78dvh, 100%) !important;
	}
	.quick-actions:global(.compact-sheet-panel) > .sticky {
		padding-top: 12px;
		background: var(--bg-secondary);
	}
	.quick-actions :global(.compact-sheet-grip) {
		position: sticky;
		order: -1;
		align-self: center;
		left: auto;
		transform: none;
		flex: none;
		margin-bottom: -24px;
		z-index: 11;
	}
	.quick-actions > * {
		flex-shrink: 0;
	}
	.timeline-toolbar {
		height: var(--toolbar-height, 44px);
		padding-inline-start: 8px;
	}
	.timeline-toolbar.mediaLayout {
		height: 39px;
	}
	.mediaLayout button[data-command] {
		height: 33px;
	}
	.mobileVideo > div:first-child {
		flex: 1 1 auto;
		gap: 1px;
	}
	.timeline-toolbar.mobileVideo .asset-switch {
		flex-shrink: 1;
	}
	.mobileVideo .asset-switch span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.timeline-toolbar.mobileVideo button {
		min-width: clamp(30px, 9vw, 37px);
	}
	.mobileVideo .media {
		max-width: 27vw;
		overflow: hidden;
		white-space: nowrap;
	}
	@media (width < 410px) {
		.timeline-toolbar.mobileVideo .asset-switch {
			padding-inline: 5px;
		}
	}
	.timeline-toolbar.mobileVideo .inspector-switch {
		padding: 0;
		max-width: 36px;
	}
	.timeline-toolbar button {
		min-width: 36px;
		height: 36px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		border-radius: 9px;
		color: var(--text-secondary);
	}
	.timeline-toolbar .tool-label {
		display: none;
	}
	.quick-actions section {
		padding: 14px 16px 0;
	}
	.quick-actions section + section,
	.quick-actions .action-grid + section {
		border-top: 1px solid var(--border-color);
	}
	.quick-actions h3 {
		margin-bottom: 10px;
		color: var(--text-secondary);
		font-size: 12px;
		font-weight: 650;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.action-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}
	.action-grid button {
		display: flex;
		align-items: center;
		min-height: 48px;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 9px;
		text-align: start;
		font-size: 13px;
		line-height: 1.25;
	}
	.action-grid .material-icons-outlined {
		font-size: 19px;
		color: var(--accent-primary);
	}
	.action-grid [data-command^='REMOVE'] .material-icons-outlined,
	.action-grid [data-command='DELETE_SELECTION'] .material-icons-outlined {
		color: var(--danger-color);
	}
	.action-grid button:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}
	.action-grid button,
	.commands button {
		border: 1px solid var(--border-color);
		background: var(--bg-accent);
		color: var(--text-primary);
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	button:disabled,
	label:has(input:disabled) {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.action-grid button.text-accent,
	.action-grid button:enabled:active,
	.commands button:enabled:active {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
		background: var(--active-surface);
	}
	.timeline-toolbar .media,
	.timeline-toolbar .active {
		color: var(--accent-primary);
		background: var(--active-surface);
	}
	.timeline-toolbar .media {
		height: 34px;
		padding: 0 9px;
		border: 1px solid #315785;
		font-size: 13px;
		font-weight: 650;
	}
	.timeline-toolbar .clip-actions {
		background: var(--accent-primary);
		border-color: var(--accent-primary);
		color: var(--text-on-accent);
	}
	.timeline-toolbar:not(.mobileVideo) .clip-actions {
		margin-inline-start: 8px;
	}
	.timeline-toolbar.androidVideo > div:first-child {
		gap: clamp(4px, 1.5vw, 8px);
	}
	.androidVideo .inspector-switch {
		background: var(--bg-accent);
		color: var(--text-secondary);
	}
	@media (width < 370px) {
		.androidVideo .clip-actions :global(svg) {
			display: none;
		}
	}
</style>
