<script lang="ts">
	import { supportsLocalWordTiming } from '$lib/services/segmentation/local-word-timing';
	import {
		splitSelection,
		canPasteTimelineAsset,
		editTimelineAsset,
		pasteTimelineAsset,
		timelineAssetSelection
	} from './timelineAssetClipboard.svelte';
	import type { Snippet } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import { canSplit } from '$lib/core/tracks';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		adjacentSubtitle,
		goToAdjacentSubtitleFromCursor
	} from '$lib/services/subtitles/SubtitleNavigation';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import * as actions from './timelineActions';
	import { holdHelp, type TimelineTools } from './timelineDrag';
	import { getLocaleDirection } from '$lib/i18n/direction';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';

	let {
		tracks,
		canCenter,
		selectionRange,
		tools,
		mediaOpen,
		openMedia,
		openInspector,
		subtitleActions,
		moreNavigation,
		children,
		snap = $bindable()
	}: {
		subtitleActions?: Snippet;
		moreNavigation?: Snippet;
		children?: Snippet;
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
	const quickEdit = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Translations
			? undefined
			: keys?.SUBTITLES_EDITOR
	);
	const shortcuts = $derived($LL.settings.shortcutAction);
	const style = $derived(
		isStyleWorkspace(globalState.currentProject?.projectEditorState.currentTab)
	);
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
	/** Affiche le même menu que le clic droit pour le média sélectionné ou le sous-titre courant.
	 * @param {MouseEvent} event Appui du bouton.
	 * @returns {void}
	 */
	function showClipMenu(event: MouseEvent): void {
		event.stopPropagation();
		const id = globalState.getSubtitleTrack.getCurrentClip(
			globalState.getTimelineState.cursorPosition
		)?.id;
		const item =
			tracks?.querySelector<HTMLElement>('[data-edit-clip="' + selected?.id + '"]') ??
			tracks?.querySelector<HTMLElement>('[data-active-item]') ??
			tracks?.querySelector<HTMLElement>('[data-subtitle-id="' + id + '"]');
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

	const project = $derived(globalState.currentProject!);
	const subtitles = $derived(globalState.getSubtitleTrack);
	const cursor = $derived(globalState.getTimelineState.cursorPosition);
	const current = $derived(subtitles.getCurrentClip(cursor));
	const canTransfer = $derived(
		!subtitles.locked && subtitles.clips.some((_, i) => transferable(i))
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
		if (subtitles.locked) return false;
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
					!subtitles.locked &&
					(isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip) &&
					subtitles.clips.includes(clip) &&
					canSplit(clip, cursor)
				);
			}
			case 'QUICK_MERGE_AT_CURSOR':
				return !subtitles.locked && !!actions.quickMergeTarget(tracks);
			case 'REFETCH_WBW_TIMESTAMPS': {
				const context = project.content.segmentationContext;
				return (
					!subtitles.locked &&
					current instanceof SubtitleClip &&
					!current.wbwTimestampsManuallyEdited &&
					(supportsLocalWordTiming(project) ||
						(current.alignmentMetadata?.source !== 'local' &&
							context.source === 'api' &&
							!!context.audioId))
				);
			}
			case 'EDIT_TRANSLATION_AT_CURSOR':
				return (
					isTimedSubtitle(current) &&
					project.content.projectTranslation.addedTranslationEditions.some(
						(edition) => !project.content.timeline.translations[edition.name]?.locked
					)
				);
			case 'EDIT_SUBTITLE_AT_CURSOR':
			case 'EDIT_WBW_TIMESTAMP_AT_CURSOR':
			case 'EDIT_WBW_STYLE_AT_CURSOR':
				return !subtitles.locked && isTimedSubtitle(current);
			case 'REMOVE_SUBTITLE_AT_CURSOR':
				return !subtitles.locked && !!current;
			case 'CUT':
			case 'DELETE_SELECTION':
				return !!selectionRange;
			default:
				return true;
		}
	}

	const commands = $derived([
		[
			'GO_TO_START',
			shortcutTitle(shortcuts.GO_TO_START(), keys?.VIDEO_PREVIEW.GO_TO_START.keys),
			() => actions.movePlayhead()
		],
		[
			'CENTER_PLAYHEAD',
			shortcutTitle($labels.centerPlayhead(), keys?.TIMELINE.CENTER_PLAYHEAD.keys),
			() => globalState.getVideoPreviewState.scrollTimelineToCursor()
		],
		[
			'MOVE_BACKWARD',
			shortcutTitle(shortcuts.MOVE_BACKWARD(), keys?.VIDEO_PREVIEW.MOVE_BACKWARD.keys),
			() => actions.movePlayhead(-2000)
		],
		[
			'MOVE_FORWARD',
			shortcutTitle(shortcuts.MOVE_FORWARD(), keys?.VIDEO_PREVIEW.MOVE_FORWARD.keys),
			() => actions.movePlayhead(2000)
		],
		[
			'PREVIOUS_MARKED_SEGMENT',
			shortcutTitle(
				shortcuts.PREVIOUS_MARKED_SEGMENT(),
				keys?.TIMELINE.PREVIOUS_MARKED_SEGMENT.keys
			),
			actions.handlePreviousMarkedSegment
		],
		[
			'NEXT_MARKED_SEGMENT',
			shortcutTitle(shortcuts.NEXT_MARKED_SEGMENT(), keys?.TIMELINE.NEXT_MARKED_SEGMENT.keys),
			actions.handleNextMarkedSegment
		],
		[
			'SET_LAST_SUBTITLE_START',
			shortcutTitle(
				shortcuts.SET_LAST_SUBTITLE_START(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START.keys
			),
			() => actions.setSubtitleBoundary('start', tools.transferWords)
		],
		[
			'SET_LAST_SUBTITLE_END',
			shortcutTitle(
				shortcuts.SET_LAST_SUBTITLE_END(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END.keys
			),
			() => actions.setSubtitleBoundary('end', tools.transferWords)
		],
		[
			'SPLIT_SUBTITLE',
			shortcutTitle(shortcuts.SPLIT_SUBTITLE(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE.keys),
			() => actions.handleSplitSubtitle(false)
		],
		[
			'SPLIT_SUBTITLE_EXACT',
			shortcutTitle($labels.exactSplit(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE_EXACT.keys),
			() => actions.handleSplitSubtitle(true)
		],
		[
			'QUICK_MERGE_AT_CURSOR',
			shortcutTitle(shortcuts.QUICK_MERGE_AT_CURSOR(), keys?.TIMELINE.QUICK_MERGE_AT_CURSOR.keys),
			() => actions.handleQuickMergeAtCursor(tracks)
		],
		...(globalState.currentProject?.kind === 'speech'
			? []
			: [
					[
						'REFETCH_WBW_TIMESTAMPS',
						shortcutTitle(
							shortcuts.REFETCH_WBW_TIMESTAMPS(),
							keys?.SUBTITLES_EDITOR.REFETCH_WBW_TIMESTAMPS.keys
						),
						actions.handleRefetchWbwTimestamps
					] as const
				]),
		[
			'EDIT_SUBTITLE_AT_CURSOR',
			shortcutTitle(shortcuts.EDIT_SUBTITLE_AT_CURSOR(), quickEdit?.EDIT_SUBTITLE_AT_CURSOR.keys),
			() => actions.openQuickEditorForSubtitleAtCursor('subtitle')
		],
		[
			'EDIT_TRANSLATION_AT_CURSOR',
			shortcutTitle(
				shortcuts.EDIT_TRANSLATION_AT_CURSOR(),
				quickEdit?.EDIT_TRANSLATION_AT_CURSOR.keys
			),
			() => actions.openQuickEditorForSubtitleAtCursor('translation')
		],
		[
			'EDIT_WBW_TIMESTAMP_AT_CURSOR',
			shortcutTitle(
				shortcuts.EDIT_WBW_TIMESTAMP_AT_CURSOR(),
				quickEdit?.EDIT_WBW_TIMESTAMP_AT_CURSOR.keys
			),
			() => actions.openQuickEditorForSubtitleAtCursor('wbwTimestamp')
		],
		[
			'EDIT_WBW_STYLE_AT_CURSOR',
			shortcutTitle(shortcuts.EDIT_WBW_STYLE_AT_CURSOR(), quickEdit?.EDIT_WBW_STYLE_AT_CURSOR.keys),
			() => actions.openQuickEditorForSubtitleAtCursor('wbw')
		],
		[
			'REMOVE_SUBTITLE_AT_CURSOR',
			shortcutTitle(
				shortcuts.REMOVE_SUBTITLE_AT_CURSOR(),
				keys?.SUBTITLES_EDITOR.REMOVE_SUBTITLE_AT_CURSOR.keys
			),
			actions.handleRemoveSubtitleAtCursor
		]
	] as const);
</script>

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
		<span class="material-icons-outlined text-lg!">{icon}</span>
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
{#snippet extraTools()}
	{@render tool(
		'skip_previous',
		$labels.previousSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'previous'),
		false,
		navigation?.PREVIOUS_SUBTITLE.keys,
		'PREVIOUS_SUBTITLE'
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
	{@render tool(
		'skip_next',
		$labels.nextSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'next'),
		false,
		navigation?.NEXT_SUBTITLE.keys,
		'NEXT_SUBTITLE'
	)}
	{@render tool(
		'my_location',
		$labels.centerPlayhead(),
		() => globalState.getVideoPreviewState.scrollTimelineToCursor(),
		false,
		keys?.TIMELINE.CENTER_PLAYHEAD.keys,
		'CENTER_PLAYHEAD'
	)}
	{@render multipleSelection()}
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
	class="timeline-toolbar flex items-center justify-between bg-secondary text-primary border-b border-color shrink-0"
>
	<div class="flex items-center flex-1 min-w-0 overflow-x-auto">
		{@render subtitleActions?.()}
		{#if openInspector}<button
				class="media inspector-switch"
				aria-label={$labels.inspector()}
				onclick={openInspector}
				><span class="material-icons-outlined">tune</span
				>{#if !mobileVideo}{$labels.inspector()}{/if}</button
			>{/if}
		{#if openMedia}<button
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
		{#if mobileVideo}
			<button aria-label={$LL.editor.stockMedia()} onclick={() => openMedia?.(true)}
				><Icon name="Images" size={17} /></button
			>
		{/if}
		{#if subtitleActions}
			{@render tool(
				'content_cut',
				shortcuts.SPLIT_SUBTITLE(),
				() => actions.handleSplitSubtitle(false),
				false,
				undefined,
				'SPLIT_SUBTITLE'
			)}
		{:else}
			<button
				data-command="SPLIT_SELECTION"
				disabled={!selectionRange || !canSplit(selectionRange, cursor)}
				title={$LL.editor.splitAtCursor()}
				onclick={() => splitSelection()}><Icon name="Scissors" size={16} /></button
			>
		{/if}
		{#if mobileVideo}
			{@render tool(
				'call_split',
				shortcuts.SPLIT_SUBTITLE(),
				() => actions.handleSplitSubtitle(false),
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

		{#if !mobileVideo && !subtitleActions}{@render extraTools()}{/if}
	</div>
	{#if mobileVideo || subtitleActions}
		{@render tool(
			'more_horiz',
			$LL.editor.quickActions(),
			() => (open = true),
			tools.transferWords
		)}
	{:else}
		{@render tool('more_horiz', $LL.common.actions(), showClipMenu)}
	{/if}
	{@render children?.()}
</div>
{#if open}
	<div
		class="fixed inset-0 z-[1500] flex items-end justify-center bg-black/50"
		dir={getLocaleDirection($locale)}
		use:androidBackButton={() => (open = false)}
	>
		<button class="absolute inset-0" aria-label={$LL.common.close()} onclick={() => (open = false)}
		></button>
		<div
			class="relative max-h-[78dvh] w-full max-w-lg overflow-auto rounded-t-xl bg-secondary text-primary pb-[env(safe-area-inset-bottom)]"
			onpointerdowncapture={holdHelp}
			role="dialog"
			aria-label={$LL.editor.quickActions()}
		>
			<header class="sticky top-0 bg-secondary flex justify-between items-center px-4 py-2">
				<strong>{$LL.editor.quickActions()}</strong>
				<button
					class="size-10 material-icons"
					aria-label={$LL.common.close()}
					onclick={() => (open = false)}>close</button
				>
			</header>
			{@render moreNavigation?.()}
			{#if mobileVideo || subtitleActions}
				<div class="extra-tools grid grid-cols-6 gap-2 px-4 pb-3">
					{@render extraTools()}
					{#if selected || openInspector}
						{@render tool('more_horiz', $LL.common.actions(), (event) => {
							open = false;
							showClipMenu(event);
						})}
					{/if}
				</div>
			{/if}
			<p class="text-sm text-secondary px-4">{$labels.holdHint()} {$labels.gestureHint()}</p>
			{#if !globalState.getSubtitleTrack.clips.length}
				<p class="text-sm text-secondary px-4 mt-2">{$LL.editor.noSubtitlesInTimeline()}</p>
			{/if}
			<label data-help={$labels.transferHelp()} class="flex gap-2 p-4 text-sm"
				><input
					type="checkbox"
					disabled={!tools.transferWords && !canTransfer}
					bind:checked={tools.transferWords}
				/>{$labels.transferWords()}</label
			>
			<div class="commands grid grid-cols-2 gap-2 text-sm px-4 pb-4">
				{#each commands as [command, label, run] (command)}
					<button
						data-command={command}
						disabled={!available(command)}
						class="min-h-12 rounded-lg px-2 py-2 leading-snug"
						onclick={() => {
							open = false;
							void run();
						}}>{label}</button
					>
				{/each}
				{#if style && globalState.selectedStyleSubtitles.length}
					<button
						disabled={subtitles.locked}
						class="min-h-12 rounded-lg px-2 py-2 leading-snug"
						onclick={() => {
							open = false;
							actions.handleRemoveSelectedSubtitles();
						}}>{$LL.common.delete()} ({globalState.selectedStyleSubtitles.length})</button
					>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.timeline-toolbar {
		height: var(--toolbar-height, 44px);
		padding-inline-start: 8px;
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
	.timeline-toolbar button,
	.extra-tools button {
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
	.extra-tools button {
		min-width: 0;
		height: 42px;
	}
	.extra-tools button,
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
	.extra-tools button.text-accent,
	.extra-tools button:enabled:active,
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
</style>
