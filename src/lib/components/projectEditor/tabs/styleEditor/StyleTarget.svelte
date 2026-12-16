<script lang="ts">
	import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { TrackType } from '$lib/classes/enums';
	import {
		textSelection,
		isSubtitleLayer,
		timelineAssetSelection,
		selectPreviewLayer
	} from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import {
		inspectedMedia,
		clearTransitionSelection
	} from '../../timeline/timelineAssetClipboard.svelte';
	import TextScope from '../videoEditor/TextScope.svelte';
	import { styleLabelId } from './styleDependencies';
	import { studioLabels as copy } from './studioLabels';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const speech = $derived(project.kind === 'speech');
	const state = $derived(project.projectEditorState.stylesEditor);
	const media = $derived(inspectedMedia());
	const overlays = $derived(
		project.content.videoStyle
			.getStylesOfTarget('global')
			.categories.filter(
				(c) => c.ui?.panel.id === 'on-screen' && (!speech || c.id === 'reciter-name')
			)
	);

	/** @param {string} id Layer, composition or selected media. @returns {void} Keep the same subtitle occurrences when switching editions. */
	function select(id: string): void {
		clearTransitionSelection();
		state.searchQuery = '';
		state.scrollPosition = 0;
		const selection = textSelection(project);
		if (id === 'media' || id === 'overlay') {
			selection.layer = id === 'media' ? undefined : id;
			return;
		}
		if (isSubtitleLayer(project, id)) {
			if (timelineAssetSelection.current?.trackType !== TrackType.Subtitle)
				timelineAssetSelection.current = null;
			selection.layer = id;
		} else
			selectPreviewLayer(
				project,
				id === 'ayah-container' ? 'ayah' : id,
				project.projectEditorState.timeline.cursorPosition
			);
	}
</script>

<div class="w-64 max-w-[42%] py-1" data-tour-id="style-subtabs">
	<select
		class="w-full text-xs h-8"
		aria-label={$LL.editor.chooseTarget()}
		value={media && !textSelection(project).layer ? 'media' : layer}
		onchange={(event) => select(event.currentTarget.value)}
	>
		{#if layer === 'transition'}<option value="transition">{$transitionLabels.title()}</option>{/if}
		{#if media}
			<option value="media">{$LL.editor.assets()}</option>
			{#if media.track.type === TrackType.Video}<option value="overlay"
					>{getStyleName('overlay', $LL)} · {$LL.editor.videoClipsSelected({
						count: globalState.selectedStyleVideos.length || 1
					})}</option
				>{/if}
		{/if}
		<option value="global">{$copy.composition()}</option>
		<option value="arabic">{speech ? $LL.editor.normalText() : $LL.editor.arabic()}</option>
		{#each globalState.getProjectTranslation.addedTranslationEditions as translation (translation.name)}
			<option value={translation.name}
				>{$LL.editor.translation()} · {translation.author} ({translation.name})</option
			>
		{/each}
		{#each overlays as item (item.id)}
			<option value={item.id}>{getStyleName(styleLabelId(item.id, speech), $LL)}</option>
		{/each}
		{#each getCustomStyleClips(project.content) as clip, index (clip.id)}
			{#if clip instanceof CustomTextClip}<option value={'custom:' + clip.id}
					>{$LL.editor.customText()} {index + 1} · {clip.getText().slice(0, 48)}</option
				>{/if}
		{/each}
	</select>
</div>
<TextScope {layer} />
