<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import TranscriptComposer from './TranscriptComposer.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { stampManualWordByWordCurrentWordAtCursor } from '$lib/services/translations/WbwHelper';
	import { desk } from '../subtitlesEditor/desk';
	let {
		preview = $bindable(),
		onPanel
	}: { preview: boolean; onPanel: (value: 'settings' | 'list') => void } = $props();
	let composer: ReturnType<typeof TranscriptComposer> | undefined = $state();
	const video = $derived(globalState.getVideoPreviewState);
	const labels = $derived($LL.settings.shortcutAction);
</script>

<section
	class="subtitles-workspace relative flex min-h-0 flex-col overflow-hidden"
	style:height="100%"
>
	{#if display.compact}
		<nav class="flex shrink-0 justify-around items-center border-b border-color gap-1 bg-secondary">
			<button
				class="material-icons-outlined size-11"
				aria-label={$desk.inspector()}
				onclick={() => onPanel('settings')}>tune</button
			>
			<button
				class="material-icons-outlined size-11"
				aria-label={$LL.editor.subtitles()}
				onclick={() => onPanel('list')}>subtitles</button
			>
			<button
				class="material-icons-outlined size-11"
				class:text-accent={preview}
				aria-pressed={preview}
				aria-label={$LL.editor.videoPreview()}
				onclick={() => (preview = !preview)}>videocam</button
			>
			<button
				class="material-icons-outlined size-11"
				aria-label={labels.EDIT_LAST_SUBTITLE()}
				onclick={() => composer?.handleEditSubtitleShortcut()}>edit</button
			>
			{#if globalState.shared.wbwEdit.active}
				<button
					class="material-icons size-11"
					aria-label={$LL.common.apply()}
					onclick={stampManualWordByWordCurrentWordAtCursor}>timer</button
				>
			{:else if !globalState.getSubtitlesEditorState.editSubtitle}
				<button
					class="material-icons size-11"
					aria-label={labels.MARK_SUBTITLE_START()}
					onclick={() => composer?.handleMarkTranscriptStart()}>start</button
				>
			{/if}
			<button
				class="material-icons size-11 text-accent"
				aria-label={labels.PLAY_PAUSE()}
				onclick={() => video.togglePlayPause()}>{video.isPlaying ? 'pause' : 'play_arrow'}</button
			>
		</nav>
	{/if}
	<div class="min-h-0 flex-1">
		<TranscriptComposer bind:this={composer} />
	</div>
</section>
