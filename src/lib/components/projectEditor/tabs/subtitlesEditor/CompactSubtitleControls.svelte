<script lang="ts">
	import { SUBTITLE_PLAYBACK_SPEEDS } from '$lib/constants/projectEditor';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { markSubtitleStart, setSubtitleBoundary } from '$lib/services/subtitles/SubtitleActions';
	import {
		openManualWordByWordEdit,
		resolveManualWordByWordTargetClip
	} from '$lib/services/translations/WbwHelper';
	import { movePlayhead } from '../../timeline/timelineActions';
	import type WordsSelector from '../../selection/WordsSelector.svelte';

	let {
		words,
		confirm,
		split,
		presets,
		segment,
		guide
	}: {
		words: ReturnType<typeof WordsSelector> | undefined;
		confirm: () => void;
		split: () => void;
		presets: () => void;
		segment: () => void;
		guide?: () => void;
	} = $props();

	const editor = $derived(globalState.getSubtitlesEditorState);
	const wbw = $derived(globalState.shared.wbwEdit);
	const video = $derived(globalState.getVideoPreviewState);
	const labels = $derived($LL.settings.shortcutAction);
	const editing = $derived(editor.editSubtitle);
	const target = $derived(
		editing instanceof SubtitleClip ? editing : resolveManualWordByWordTargetClip()
	);
	const canSplitWord = $derived(words?.canShowAutomaticSplitForWord(editor.endWordIndex));
	const speedKey = $derived(wbw.active ? 'wbwPlaybackSpeed' : 'playbackSpeed');
	const speeds = $derived(
		wbw.active ? SUBTITLE_PLAYBACK_SPEEDS.wbw : SUBTITLE_PLAYBACK_SPEEDS.normal
	);
	const time = $derived(
		new Duration(globalState.getTimelineState.cursorPosition).getFormattedTime(false, true)
	);
	let more = $state(false);
</script>

{#snippet tool(icon: string, label: string, action: () => void, disabled = false)}
	<button
		type="button"
		class="material-icons-outlined"
		aria-label={label}
		title={label}
		{disabled}
		onclick={action}>{icon}</button
	>
{/snippet}

<div class="commands shrink-0">
	<div dir="ltr" class="status text-xs text-secondary justify-between px-1 border-b border-color">
		<span class="monospaced text-primary">{time}</span>
		{#if wbw.active}
			<span class="text-accent font-bold"
				>WBW · {wbw.currentWordIndex + 1}/{wbw.draftWords.length}</span
			>
		{:else}
			<span dir="auto" class:text-amber-400={!!editing}
				>{editing ? $LL.common.edit() : $LL.editor.words()} · {editor.startWordIndex +
					1}{#if editor.endWordIndex !== editor.startWordIndex}–{editor.endWordIndex + 1}{/if}</span
			>
		{/if}
		<select
			class="bg-transparent text-primary font-semibold text-sm py-1 px-2 min-h-9"
			aria-label={wbw.active ? $LL.editor.wbwPlaybackSpeed() : $LL.editor.playbackSpeed()}
			bind:value={editor[speedKey]}
		>
			{#each speeds as speed}<option value={speed}>{speed}×</option>{/each}
		</select>
	</div>
	<div class="tools" dir="ltr">
		{#if wbw.active}
			{@render tool('close', $LL.editor.exit(), () => words?.exitEditing())}
			{@render tool('first_page', labels.SET_LAST_SUBTITLE_START(), () =>
				setSubtitleBoundary('start')
			)}
			{@render tool('last_page', labels.SET_LAST_SUBTITLE_END(), () => setSubtitleBoundary('end'))}
		{:else}
			{#if editing}
				{@render tool('close', $LL.editor.exitSubtitleEditing(), () => words?.exitEditing())}
			{:else}
				{@render tool('edit', labels.EDIT_LAST_SUBTITLE(), () =>
					words?.editCurrentOrLastSubtitle()
				)}
			{/if}
			{@render tool('dashboard_customize', $LL.editor.predefinedLabel(), presets)}
			{#if editing}
				{@render tool('first_page', labels.SET_LAST_SUBTITLE_START(), () =>
					setSubtitleBoundary('start')
				)}
				{@render tool('last_page', labels.SET_LAST_SUBTITLE_END(), () =>
					setSubtitleBoundary('end')
				)}
			{:else}
				{@render tool('start', labels.MARK_SUBTITLE_START(), markSubtitleStart)}
				{@render tool('auto_awesome', $LL.editor.autoSegment(), segment)}
			{/if}
			{@render tool('content_cut', labels.SPLIT_SUBTITLE(), split)}
			{@render tool(
				'graphic_eq',
				$LL.editor.editWbw(),
				() => openManualWordByWordEdit(target),
				!target
			)}
		{/if}
		{@render tool('more_horiz', $LL.common.actions(), () => (more = true))}
	</div>
	<div dir="ltr" class="transport">
		<button type="button" aria-label={labels.MOVE_BACKWARD()} onclick={() => movePlayhead(-2000)}
			>−2s</button
		>
		{@render tool(video.isPlaying ? 'pause' : 'play_arrow', labels.PLAY_PAUSE(), () =>
			video.togglePlayPause()
		)}
		<button type="button" aria-label={labels.MOVE_FORWARD()} onclick={() => movePlayhead(2000)}
			>+2s</button
		>
		{@render tool('chevron_left', labels.SELECT_PREVIOUS_WORD(), () => words?.selectPreviousWord())}
		{@render tool('chevron_right', labels.SELECT_NEXT_WORD(), () => words?.selectNextWord())}
		<button
			type="button"
			class="confirm"
			aria-label={wbw.active
				? $touchTimeline.stampWord()
				: editing
					? $LL.common.apply()
					: labels.ADD_SUBTITLE()}
			onclick={confirm}
		>
			<span class="material-icons">{wbw.active ? 'timer' : editing ? 'done' : 'add'}</span>
			<span dir="auto"
				>{wbw.active
					? $touchTimeline.stamp()
					: editing
						? $LL.common.apply()
						: $touchTimeline.addSubtitle()}</span
			>
		</button>
	</div>
</div>

{#if more}
	<div class="modal-wrapper">
		<section
			class="flex flex-col max-h-full bg-secondary text-primary rounded-t-xl px-3"
			use:modalSheet={() => (more = false)}
		>
			<header class="flex justify-between items-center pt-2 shrink-0 font-semibold">
				{$LL.editor.quickActions()}
				<button
					type="button"
					class="material-icons size-11"
					aria-label={$LL.common.close()}
					onclick={() => (more = false)}>close</button
				>
			</header>
			<div class="actions grid grid-cols-2 gap-1 overflow-y-auto pb-2 text-sm">
				{#if wbw.active}
					<p class="col-span-2 text-sm text-secondary pb-2">{$touchTimeline.wbwHint()}</p>
				{:else}
					<p class="col-span-2 text-sm text-secondary pb-2">{$touchTimeline.wordSelectionHint()}</p>
					{#if canSplitWord}
						<button
							class="col-span-2 text-accent"
							onclick={() => {
								more = false;
								void words?.splitAtWord(editor.endWordIndex);
							}}>{$LL.editor.splitAutomaticallyAtWord()} · {editor.endWordIndex + 1}</button
						>
					{/if}
				{/if}
				<button
					onclick={() => {
						more = false;
						void setSubtitleBoundary('start');
					}}>{labels.SET_LAST_SUBTITLE_START()}</button
				>
				<button
					onclick={() => {
						more = false;
						void setSubtitleBoundary('end');
					}}>{labels.SET_LAST_SUBTITLE_END()}</button
				>
				{#if !wbw.active}
					{#each words?.quickCommands ?? [] as [action, run]}
						<button
							onclick={() => {
								more = false;
								void run();
							}}>{labels[action]()}</button
						>
					{/each}
				{/if}
				<button
					class="col-span-2 text-accent"
					onclick={() => {
						more = false;
						guide?.();
					}}>{$LL.editor.subtitlesEditorWalkthrough()}</button
				>
			</div>
		</section>
	</div>
{/if}

<style>
	@media (height < 470px) {
		.commands .status {
			display: none;
		}
	}
	.status select {
		width: auto;
		max-width: 5.75rem;
	}

	.commands {
		touch-action: manipulation;
	}
	.commands > div {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.tools {
		justify-content: space-between;
		color: var(--text-secondary);
	}
	.commands button {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		display: flex;
		justify-content: center;
		align-items: center;
		border-radius: 0.65rem;
	}
	.commands button:disabled {
		opacity: 0.38;
	}
	.transport button {
		background: var(--bg-secondary);
		color: var(--text-primary);
		font-weight: 600;
		min-height: 48px;
	}
	.transport button:not(.material-icons-outlined) {
		font-size: 0.82rem;
	}
	.transport button:nth-child(2) {
		color: var(--accent-primary);
		font-size: 1.75rem;
	}
	.transport .confirm {
		flex: 2.5;
		gap: 0.15rem;
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
	.confirm span:last-child {
		overflow-wrap: anywhere;
		line-height: 1.1;
	}
	.actions button {
		border-radius: 0.5rem;
		padding: 0.5rem;
		background: var(--bg-accent);
		min-height: 48px;
	}
	button:active {
		filter: brightness(1.3);
		background: var(--bg-accent);
	}
	@media (orientation: landscape) and (height < 470px) {
		.commands .tools {
			position: absolute;
			inset-block: 4px;
			right: 4px;
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(42px, 1fr));
			width: var(--tools-width);
			overflow-y: auto;
			gap: 0;
			align-content: space-evenly;
			background: var(--bg-secondary);
			border-radius: 0.5rem;
		}
		.commands:dir(rtl) .tools {
			right: auto;
			left: 4px;
		}
		.commands .tools button {
			min-height: 42px;
			width: 100%;
		}
	}
</style>
