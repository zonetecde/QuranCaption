<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { SUBTITLE_PLAYBACK_SPEEDS } from '$lib/constants/projectEditor';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { movePlayhead } from '../../timeline/timelineActions';
	import { clock, desk } from './desk';
	let { compact, preview = $bindable() }: { compact: boolean; preview: boolean } = $props();
	const video = $derived(globalState.getVideoPreviewState);
	const editor = $derived(globalState.getSubtitlesEditorState);
	const time = $derived(globalState.getTimelineState.cursorPosition);
	const length = $derived(globalState.currentProject!.content.timeline.getPlaybackDuration().ms);
	let loop = $state<number>();
	$effect(() => {
		const clip = editor.editSubtitle;
		if (!clip || clip.id !== loop || globalState.shared.guidedReviewId !== null) {
			loop = undefined;
			return;
		}
		if (video.isPlaying && time >= clip.endTime) video.playFrom(clip.startTime);
	});
</script>

<div class="panel-transport transport border-color" class:border-t={!compact} dir="ltr">
	<span
		>{clock(time)}{#if !compact}<small> / {clock(length)}</small>{/if}</span
	>
	<div class="play">
		<button
			aria-label={$LL.settings.shortcutAction.MOVE_BACKWARD()}
			onclick={() => movePlayhead(-2000)}
			><span class="material-icons-outlined">fast_rewind</span></button
		>
		<button
			class="main"
			aria-label={video.isPlaying ? $desk.pause() : $desk.play()}
			onclick={() => video.togglePlayPause()}
			><Icon name={video.isPlaying ? 'Pause' : 'Play'} size={18} /></button
		>
		<button
			aria-label={$LL.settings.shortcutAction.MOVE_FORWARD()}
			onclick={() => movePlayhead(2000)}
			><span class="material-icons-outlined">fast_forward</span></button
		>
	</div>
	<div>
		{#if globalState.shared.guidedReviewId === null}<button
				aria-label={$LL.editor.recitationAI.loop()}
				disabled={!editor.editSubtitle}
				aria-pressed={loop !== undefined}
				onclick={() => {
					const clip = editor.editSubtitle;
					if (!clip) return;
					loop = loop === clip.id ? undefined : clip.id;
					if (loop !== undefined) video.playFrom(clip.startTime);
				}}><span class="material-icons-outlined">repeat</span></button
			>{/if}
		<select aria-label={$LL.editor.playbackSpeed()} bind:value={editor.playbackSpeed}>
			{#each [...SUBTITLE_PLAYBACK_SPEEDS.normal, 0.5, 1.25].sort((a, b) => a - b) as speed}<option
					value={speed}>{speed}×</option
				>{/each}</select
		>
		<button
			aria-label={$LL.editor.videoPreview()}
			aria-pressed={preview}
			onclick={() => (preview = !preview)}
			><Icon name="Video" />{#if !compact}{$desk.preview()}{/if}</button
		>
	</div>
</div>

<style>
	.transport,
	.transport div,
	button {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.transport {
		height: 56px;
		flex: none;
		justify-content: space-between;
		position: relative;
		background: var(--bg-primary);
		padding: 0 16px;
		font-size: 13px;
		font-weight: 500;
		color: var(--text-primary);
	}
	small,
	button {
		color: var(--text-secondary);
	}
	.play {
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
	}
	button,
	select {
		cursor: pointer;
		border-radius: 6px;
		min-height: 32px;
		min-width: 32px;
		justify-content: center;
	}
	button:hover,
	select {
		background: var(--bg-accent);
	}
	select {
		appearance: none;
		text-align: center;
		padding: 3px 6px;
	}
	button:disabled {
		opacity: 0.4;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.main,
	.main:hover {
		width: 38px;
		height: 38px;
		border-radius: 50%;
		background: #61afff;
		color: #081526;
	}
	.material-icons-outlined {
		font-size: 21px;
	}
	@media (width<64rem) {
		.transport {
			height: 48px;
			padding: 0 8px;
		}
		.main,
		.main:hover {
			background: var(--bg-accent);
			color: var(--text-primary);
		}
		.transport div {
			gap: 2px;
		}
		.play {
			left: 47%;
		}
		select {
			font-size: 12px;
			padding: 2px;
		}
	}
	@media (width<360px) {
		.play {
			left: 43%;
		}
		.transport {
			padding: 0 3px;
			font-size: 11px;
		}
		button {
			min-width: 27px;
		}
	}
</style>
