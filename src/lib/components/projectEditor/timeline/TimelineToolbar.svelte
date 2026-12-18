<script lang="ts">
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
	import { goToAdjacentSubtitleFromCursor } from '$lib/services/subtitles/SubtitleNavigation';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import * as actions from './timelineActions';
	import type { TimelineTools } from './timelineDrag';
	import { getLocaleDirection } from '$lib/i18n/direction';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';

	let {
		tracks,
		tools,
		mediaOpen,
		openMedia,
		openInspector,
		children,
		snap = $bindable()
	}: {
		children?: Snippet;
		mediaOpen?: boolean;
		openMedia?: (stock?: boolean) => void;
		openInspector?: () => void;
		snap?: boolean;
		tracks: HTMLElement | null;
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

	const commands = $derived([
		[
			shortcutTitle(shortcuts.GO_TO_START(), keys?.VIDEO_PREVIEW.GO_TO_START.keys),
			() => actions.movePlayhead()
		],
		[
			shortcutTitle($labels.centerPlayhead(), keys?.TIMELINE.CENTER_PLAYHEAD.keys),
			() => globalState.getVideoPreviewState.scrollTimelineToCursor()
		],
		[
			shortcutTitle(shortcuts.MOVE_BACKWARD(), keys?.VIDEO_PREVIEW.MOVE_BACKWARD.keys),
			() => actions.movePlayhead(-2000)
		],
		[
			shortcutTitle(shortcuts.MOVE_FORWARD(), keys?.VIDEO_PREVIEW.MOVE_FORWARD.keys),
			() => actions.movePlayhead(2000)
		],
		[
			shortcutTitle(
				shortcuts.PREVIOUS_MARKED_SEGMENT(),
				keys?.TIMELINE.PREVIOUS_MARKED_SEGMENT.keys
			),
			actions.handlePreviousMarkedSegment
		],
		[
			shortcutTitle(shortcuts.NEXT_MARKED_SEGMENT(), keys?.TIMELINE.NEXT_MARKED_SEGMENT.keys),
			actions.handleNextMarkedSegment
		],
		[
			shortcutTitle(
				shortcuts.SET_LAST_SUBTITLE_START(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START.keys
			),
			() => actions.setSubtitleBoundary('start', tools.transferWords)
		],
		[
			shortcutTitle(
				shortcuts.SET_LAST_SUBTITLE_END(),
				tools.transferWords
					? keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END_TRANSFER.keys
					: keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END.keys
			),
			() => actions.setSubtitleBoundary('end', tools.transferWords)
		],
		[
			shortcutTitle(shortcuts.SPLIT_SUBTITLE(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE.keys),
			() => actions.handleSplitSubtitle(false)
		],
		[
			shortcutTitle($labels.exactSplit(), keys?.SUBTITLES_EDITOR.SPLIT_SUBTITLE_EXACT.keys),
			() => actions.handleSplitSubtitle(true)
		],
		[
			shortcutTitle(shortcuts.QUICK_MERGE_AT_CURSOR(), keys?.TIMELINE.QUICK_MERGE_AT_CURSOR.keys),
			() => actions.handleQuickMergeAtCursor(tracks)
		],
		...(globalState.currentProject?.kind === 'speech'
			? []
			: [
					[
						shortcutTitle(
							shortcuts.REFETCH_WBW_TIMESTAMPS(),
							keys?.SUBTITLES_EDITOR.REFETCH_WBW_TIMESTAMPS.keys
						),
						actions.handleRefetchWbwTimestamps
					] as const
				]),
		[
			shortcutTitle(shortcuts.EDIT_SUBTITLE_AT_CURSOR(), quickEdit?.EDIT_SUBTITLE_AT_CURSOR.keys),
			() => actions.openQuickEditorForSubtitleAtCursor('subtitle')
		],
		[
			shortcutTitle(
				shortcuts.EDIT_TRANSLATION_AT_CURSOR(),
				quickEdit?.EDIT_TRANSLATION_AT_CURSOR.keys
			),
			() => actions.openQuickEditorForSubtitleAtCursor('translation')
		],
		[
			shortcutTitle(
				shortcuts.EDIT_WBW_TIMESTAMP_AT_CURSOR(),
				quickEdit?.EDIT_WBW_TIMESTAMP_AT_CURSOR.keys
			),
			() => actions.openQuickEditorForSubtitleAtCursor('wbwTimestamp')
		],
		[
			shortcutTitle(shortcuts.EDIT_WBW_STYLE_AT_CURSOR(), quickEdit?.EDIT_WBW_STYLE_AT_CURSOR.keys),
			() => actions.openQuickEditorForSubtitleAtCursor('wbw')
		],
		[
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
	binding?: string[]
)}
	<button
		type="button"
		title={shortcutTitle(label, binding)}
		aria-label={label}
		class:text-accent={active}
		onclick={run}
	>
		<span class="material-icons-outlined text-lg!">{icon}</span>
	</button>
{/snippet}
{#snippet extraTools()}
	{@render tool(
		'skip_previous',
		$labels.previousSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'previous'),
		false,
		navigation?.PREVIOUS_SUBTITLE.keys
	)}
	{@render tool(
		'navigate_before',
		shortcuts.FRAME_BACKWARD(),
		() => actions.moveCursorByFrame(-1),
		false,
		keys?.TIMELINE.FRAME_BACKWARD.keys
	)}
	{@render tool(
		'navigate_next',
		shortcuts.FRAME_FORWARD(),
		() => actions.moveCursorByFrame(1),
		false,
		keys?.TIMELINE.FRAME_FORWARD.keys
	)}
	{@render tool(
		'skip_next',
		$labels.nextSubtitle(),
		() => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'next'),
		false,
		navigation?.NEXT_SUBTITLE.keys
	)}
	{@render tool(
		'my_location',
		$labels.centerPlayhead(),
		() => globalState.getVideoPreviewState.scrollTimelineToCursor(),
		false,
		keys?.TIMELINE.CENTER_PLAYHEAD.keys
	)}
	{@render tool(
		'checklist',
		$labels.multipleSelection(),
		() => (tools.multiple = !tools.multiple),
		tools.multiple
	)}
	{#if selected}
		{@render tool(
			'content_copy',
			$LL.common.copy(),
			() => editTimelineAsset('copy'),
			false,
			keys?.MONTAGE.COPY.keys
		)}
		{@render tool(
			'content_cut',
			$LL.common.cut(),
			() => editTimelineAsset('cut'),
			false,
			keys?.MONTAGE.CUT.keys
		)}
		{@render tool(
			'delete',
			$LL.common.delete(),
			() => editTimelineAsset('delete'),
			false,
			keys?.MONTAGE.DELETE_SELECTION.keys
		)}
	{/if}
	{#if canPasteTimelineAsset()}
		{@render tool(
			'content_paste',
			$LL.common.paste(),
			() => pasteTimelineAsset(),
			false,
			keys?.MONTAGE.PASTE.keys
		)}
	{/if}
{/snippet}
<div
	class:mobileVideo
	class="timeline-toolbar flex items-center justify-between bg-secondary text-primary border-b border-color shrink-0"
>
	<div class="flex items-center flex-1 min-w-0 overflow-x-auto">
		{#if openInspector}<button
				class="media inspector-switch"
				aria-label={$labels.inspector()}
				onclick={openInspector}
				><span class="material-icons-outlined">tune</span
				>{#if !mobileVideo}{$labels.inspector()}{/if}</button
			>{/if}
		{#if openMedia}<button
				class="media asset-switch"
				aria-expanded={mediaOpen}
				onclick={() => openMedia?.()}><Icon name="Plus" size={16} />{$LL.batch.media()}</button
			>{/if}
		{#if mobileVideo}
			<button aria-label={$LL.editor.stockMedia()} onclick={() => openMedia?.(true)}
				><Icon name="Images" size={17} /></button
			>
		{/if}
		<button title={$LL.editor.splitAtCursor()} onclick={() => splitSelection()}
			><Icon name="Scissors" size={16} /></button
		>
		<button class:active={snap} title={$labels.snap()} onclick={() => (snap = !snap)}
			><Icon name="Magnet" /></button
		>
		{#if !mobileVideo}{@render tool(
				'tune',
				$LL.editor.quickActions(),
				() => (open = true),
				tools.transferWords
			)}{/if}

		{#if !mobileVideo}{@render extraTools()}{/if}
	</div>
	{#if mobileVideo}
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
			{#if mobileVideo}
				<div class="extra-tools flex flex-wrap justify-evenly px-3">
					{@render extraTools()}
					{#if selected || openInspector}
						{@render tool('more_horiz', $LL.common.actions(), (event) => {
							open = false;
							showClipMenu(event);
						})}
					{/if}
				</div>
			{/if}
			<p class="text-sm text-secondary px-4">{$labels.gestureHint()}</p>
			<label class="flex gap-2 p-4 text-sm"
				><input
					type="checkbox"
					bind:checked={tools.transferWords}
				/>{$labels.transferWords()}</label
			>
			<div class="grid grid-cols-2 text-sm">
				{#each commands as [label, run] (run)}
					<button
						class="min-h-12 text-start border-t border-color px-4 py-2"
						onclick={() => {
							open = false;
							void run();
						}}>{label}</button
					>
				{/each}
				{#if style && globalState.selectedStyleSubtitles.length}
					<button
						class="min-h-12 text-start border-t border-color px-4 py-2"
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
		flex: 1 0 auto;
		gap: 1px;
	}
	.timeline-toolbar.mobileVideo button {
		min-width: clamp(30px, 9vw, 37px);
	}
	.mobileVideo .media {
		max-width: 27vw;
		overflow: hidden;
		white-space: nowrap;
	}
	@media (width < 380px) {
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
