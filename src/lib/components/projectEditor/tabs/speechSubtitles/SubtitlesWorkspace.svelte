<script lang="ts">
	import { globalState } from '$lib/runes/main.svelte';
	import TranscriptComposer from './TranscriptComposer.svelte';
	import TranscriptionToolbar from './TranscriptionToolbar.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { stampManualWordByWordCurrentWordAtCursor } from '$lib/services/WbwHelper';
	import { addSubtitlePreset } from '$lib/services/SubtitleActions';
	let { onPanel }: { onPanel: (value: 'settings' | 'list') => void } = $props();
	let composer: ReturnType<typeof TranscriptComposer> | undefined = $state();
	const video = $derived(globalState.getVideoPreviewState);
	const labels = $derived($LL.settings.shortcutAction);
</script>

<section
	data-tour-id="transcription-composer-area"
	class="subtitles-workspace relative flex min-h-0 flex-col overflow-hidden rounded-lg border border-color bg-primary shadow-lg"
	style="height: {globalState.settings!.persistentUiState.projectEditorLayout.upperSectionHeight}%;"
>
	{#if display.compact}
		<nav class="flex shrink-0 justify-around items-center border-b border-color gap-1 bg-secondary">
			<button
				class="material-icons-outlined size-11"
				aria-label={$LL.settings.settings()}
				onclick={() => onPanel('settings')}>auto_awesome</button
			>
			<button
				class="material-icons-outlined size-11"
				aria-label={$LL.editor.videoPreview() + ' · ' + $LL.editor.subtitles()}
				onclick={() => onPanel('list')}>video_library</button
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
					aria-label={labels.ADD_SILENCE()}
					onclick={() => addSubtitlePreset('Silence')}>volume_off</button
				>
			{/if}
			<button
				class="material-icons size-11 text-accent"
				aria-label={labels.PLAY_PAUSE()}
				onclick={() => video.togglePlayPause()}>{video.isPlaying ? 'pause' : 'play_arrow'}</button
			>
		</nav>
	{:else}
		<TranscriptionToolbar />
	{/if}
	<div class="min-h-0 flex-1">
		{#if !globalState.shared.quickTimelineEditor.active || (globalState.shared.quickTimelineEditor.mode !== 'subtitle' && globalState.shared.quickTimelineEditor.mode !== 'wbwTimestamp')}
			<TranscriptComposer bind:this={composer} />
		{/if}
	</div>
</section>
