<script lang="ts">
	import { TrackType } from '$lib/classes/enums';
	import {
		textSelection,
		isSubtitleLayer,
		timelineAssetSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		inspectedMedia,
		clearTransitionSelection
	} from '../../timeline/timelineAssetClipboard.svelte';
	import { styleLabelId } from './styleDependencies';
	import { studioLabels as copy } from './studioLabels';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const speech = $derived(project.kind === 'speech');
	const subtitle = $derived(isSubtitleLayer(project, layer));
	const media = $derived(inspectedMedia());
	const context = $derived(
		layer === 'global'
			? $copy.composition()
			: layer === 'media'
				? $LL.editor.assets()
				: layer.startsWith('custom:')
					? $LL.editor.customText()
					: getStyleName(styleLabelId(layer, speech), $LL)
	);

	/** @param {string} id Subtitle track. @returns {void} Keep the selected occurrences across editions. */
	function select(id: string): void {
		clearTransitionSelection();
		const state = project.projectEditorState.stylesEditor;
		state.searchQuery = '';
		state.scrollPosition = 0;
		if (timelineAssetSelection.current?.trackType !== TrackType.Subtitle)
			timelineAssetSelection.current = null;
		textSelection(project).layer = id;
	}
</script>

<div class="flex items-center min-w-0 flex-1 gap-2" data-tour-id="style-subtabs">
	{#if !subtitle}<strong class="truncate min-w-0 flex-1" title={context}>{context}</strong>{/if}
	<select
		class="min-w-0 h-8 text-xs truncate"
		class:flex-1={subtitle}
		style:width={subtitle ? '100%' : '46%'}
		aria-label={$LL.editor.chooseTarget()}
		value={subtitle ? layer : ''}
		onchange={(e) => select(e.currentTarget.value)}
	>
		{#if !subtitle}<option hidden disabled value="">{$LL.editor.subtitles()}</option>{/if}
		<option value="arabic">{speech ? $LL.editor.normalText() : $LL.editor.arabic()}</option>
		{#each globalState.getProjectTranslation.addedTranslationEditions as translation (translation.name)}
			<option value={translation.name}
				>{[translation.language, translation.author].filter(Boolean).join(' · ')}</option
			>
		{/each}
	</select>
	{#if media?.track.type === TrackType.Video}
		<button
			type="button"
			class="material-icons-outlined"
			title={layer === 'overlay' ? $LL.editor.assets() : getStyleName('overlay', $LL)}
			onclick={() => (textSelection(project).layer = layer === 'overlay' ? undefined : 'overlay')}
			>{layer === 'overlay' ? 'arrow_back' : 'layers'}</button
		>
	{/if}
</div>

<style>
	select:is(:hover, :focus) {
		border-color: var(--border-color);
		box-shadow: none;
	}
	select:focus-visible {
		border-color: var(--text-secondary);
	}
</style>
