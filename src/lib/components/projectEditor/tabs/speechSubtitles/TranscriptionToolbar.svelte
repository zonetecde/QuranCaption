<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { actionLabel, shortcutLabel } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import { speechWaveform } from '$lib/services/speech/waveform';
	import { recitationPlan } from '$lib/services/segmentation/audio';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { desk, clock } from '../subtitlesEditor/desk';
	import { speech } from './labels';
	import { notifySubtitleLock } from '$lib/services/subtitles/SubtitleActions';
	let {
		clip,
		gap,
		onNew,
		busy
	}: {
		clip: SpeechClip | null;
		gap: { start: number; end: number } | null;
		onNew: () => void;
		busy: boolean;
	} = $props();
	const clips = $derived(globalState.getSpeechClips);
	const index = $derived(clips.findIndex((item) => item.id === clip?.id));
	const editor = $derived(globalState.getSubtitlesEditorState);
	const video = $derived(globalState.getVideoPreviewState);
	const timeline = $derived(globalState.getTimelineState);
	const end = $derived(clip?.endTime ?? gap?.end ?? timeline.cursorPosition);
	const start = $derived(
		clip?.startTime ??
			gap?.start ??
			editor.markedSubtitleStart ??
			globalState.getSpeechTrack.getDefaultSubtitleStart(end)
	);
	const audios = $derived(recitationPlan(globalState.currentProject!).audios);
	const wave = $derived(speechWaveform(start, end, audios));
	/** @param {SpeechClip} target Sous-titre à afficher. @returns {void} */
	function navigate(target: SpeechClip): void {
		if (!target || busy || notifySubtitleLock(globalState.currentProject!)) return;
		editor.pendingSplitEditNextId = null;
		editor.editSubtitle = target;
		timeline.cursorPosition = timeline.movePreviewTo = target.startTime;
		video.scrollTimelineToCursor();
	}
	const keys = $derived(globalState.settings!.shortcuts.EDITING);
	const help = $derived([
		[
			clip ? actionLabel('REMOVE_TRANSCRIPT') : $LL.settings.shortcutAction.MARK_SUBTITLE_START(),
			clip
				? keys.REMOVE_TRANSCRIPT
				: globalState.settings!.shortcuts.SUBTITLES_EDITOR.MARK_SUBTITLE_START
		],
		[$LL.editor.saveTranscriptShortcut(), keys.SAVE_TRANSCRIPT],
		[$LL.editor.newLineShortcut(), keys.TRANSCRIPT_NEW_LINE],
		[$LL.editor.playPauseShortcut(), keys.TRANSCRIPT_PLAY_PAUSE],
		[$LL.editor.seekBackwardShortcut(), keys.TRANSCRIPT_BACKWARD],
		[$LL.editor.seekForwardShortcut(), keys.TRANSCRIPT_FORWARD],
		[$LL.editor.temporarySpeedShortcut(), keys.TRANSCRIPT_SPEED]
	] as const);
</script>

<div class="transport">
	<button
		disabled={busy || !clips.length || index === 0}
		aria-label={$LL.common.back()}
		onclick={() => navigate(clips[index === -1 ? clips.length - 1 : index - 1])}
		><Icon name="ChevronLeft" size={16} /></button
	>
	<strong
		><span>{$speech.subtitle()}</span>
		<bdi>#{index < 0 ? clips.length + 1 : index + 1}</bdi></strong
	>
	<button
		disabled={busy || !clips[index + 1]}
		aria-label={$LL.common.next()}
		onclick={() => navigate(clips[index + 1])}><Icon name="ChevronRight" size={16} /></button
	>
	<button
		class="play"
		aria-label={video.isPlaying ? $desk.pause() : $desk.play()}
		onclick={() =>
			video.isPlaying || start >= end ? video.togglePlayPause() : video.playRange(start, end)}
		><Icon name={video.isPlaying ? 'Pause' : 'Play'} size={15} /></button
	>
	<bdi dir="ltr">{clock(start)} → {clock(end)}</bdi>
	{#if wave}<svg width="252" height="28" viewBox="0 0 252 28" aria-hidden="true"
			><path d={wave} stroke="currentColor" stroke-width="1.5" /></svg
		>{/if}
	<button class="new" disabled={busy} aria-label={$desk.newSubtitle()} onclick={onNew}
		><Icon name="Plus" size={16} /><span>{$desk.newSubtitle()}</span></button
	>
	<div class="group relative flex items-center">
		<button
			type="button"
			class="flex h-8 w-8 cursor-help items-center justify-center rounded-full text-secondary transition hover:bg-accent hover:text-primary"
			aria-label={$LL.editor.transcriptionHelpTitle()}
		>
			<span class="material-icons-outlined !text-[17px]">help</span>
		</button>

		<div
			class="pointer-events-none absolute end-0 top-7 max-h-[75cqh] overflow-auto group-focus-within:pointer-events-auto group-focus-within:opacity-100 z-50 w-[420px] max-w-[90cqw] translate-y-1 rounded-lg border-2 border-[var(--border-color)]/90 bg-primary px-4 py-4 text-sm text-secondary opacity-0 shadow-2xl transition-all group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100"
		>
			<h3 class="mb-2 font-semibold text-primary">{$LL.editor.transcriptionHelpTitle()}</h3>
			<p class="mb-4 text-xs leading-relaxed text-thirdly">
				{$LL.editor.transcriptionHelpDescription()}
			</p>

			<div class="space-y-2 text-xs">
				<div class="flex gap-3">
					<span
						class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-bold"
						>1</span
					>
					<span>{$LL.editor.transcriptionHelpPlayhead()}</span>
				</div>
				<div class="flex gap-3">
					<span
						class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-bold"
						>2</span
					>
					<span>{$LL.editor.transcriptionHelpText()}</span>
				</div>
			</div>

			{#if desktopShortcuts}
				<div class="my-4 border-t border-color"></div>
				<h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">
					{$LL.editor.transcriptionShortcuts()}
				</h4>
				<div class="space-y-2 text-xs">
					{#each help as [label, shortcut] (label)}
						{#if shortcut.keys.length}
							<div class="flex items-center justify-between gap-4">
								<span>{label}</span>
								<kbd class="rounded bg-accent px-2 py-1 text-right font-mono"
									>{shortcutLabel(shortcut.keys)}</kbd
								>
							</div>
						{/if}
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

<style>
	.transport,
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.transport {
		min-height: 54px;
		padding: 7px 16px;
		flex: none;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-secondary);
		color: var(--text-secondary);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	strong {
		font-size: 14px;
		color: var(--text-primary);
	}
	strong bdi {
		color: var(--accent-primary);
	}
	button {
		min-width: 24px;
		min-height: 32px;
		border-radius: 6px;
	}
	button:disabled {
		opacity: 0.38;
	}
	button:hover {
		background: var(--bg-accent);
	}
	.play,
	.new {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		width: 32px;
		border-radius: 50%;
		margin: 0 6px;
	}
	.new {
		margin-inline-start: auto;
		border-radius: 6px;
		width: auto;
		padding: 0 10px;
		font-size: 13px;
	}
	svg {
		min-width: 0;
		flex-shrink: 4;
		opacity: 0.5;
		margin-inline: 10px;
		color: var(--accent-primary);
	}
	@container (max-width:680px) {
		.transport {
			padding: 5px 7px;
			min-height: 46px;
			gap: 1px;
			font-size: 11px;
		}
		strong {
			font-size: 12px;
		}
		strong span,
		.new span,
		svg {
			display: none;
		}
		.new {
			width: 32px;
			padding: 0;
		}
		.play {
			min-width: 29px;
			min-height: 29px;
			width: 29px;
		}
		button {
			min-width: 19px;
		}
	}
</style>
