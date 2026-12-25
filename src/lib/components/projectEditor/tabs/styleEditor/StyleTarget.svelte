<script module lang="ts">
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { display } from '$lib/runes/display.svelte';
	import { clearSelection } from '$lib/editor/selection/selection';
	import { isStyleWorkspace, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
	import {
		inspector,
		selectedTextLayers,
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

	/** @param {string | undefined} id Inspector layer. @returns {void} Keep the selected occurrences across editions. */
	function select(id: string | undefined): void {
		const project = globalState.currentProject!;
		clearTransitionSelection();
		const state = project.projectEditorState.stylesEditor;
		state.searchQuery = '';
		state.scrollPosition = 0;
		if (timelineAssetSelection.current?.trackType !== TrackType.Subtitle)
			timelineAssetSelection.current = null;
		const selection = textSelection(project);
		const active = timelineAssetSelection.current;
		if (id && isSubtitleLayer(project, id) && active?.layers && active.project === project) {
			const ids = active.layers[id] ?? active.ids!;
			timelineAssetSelection.current = {
				...active,
				ids,
				clipId: ids[0],
				layers: display.compact ? { [id]: ids } : undefined
			};
		}
		if (display.compact && id && !isSubtitleLayer(project, id)) clearSelection(project);
		if (id !== 'global') selection.beforeComposition = undefined;
		selection.compositionId = undefined;
		selection.dismissedLayer = undefined;
		selection.layer = id;
	}

	/** @returns {void} Toggle composition without losing the previous subtitle selection. */
	export function toggleComposition(): void {
		const project = globalState.currentProject!;
		const selection = textSelection(project);
		if (selection.layer === 'global') {
			const previous = selection.beforeComposition;
			select(previous ? previous.layer : 'arabic');
			if (previous) timelineAssetSelection.current = previous.clips;
		} else {
			selection.beforeComposition = {
				layer: selection.layer,
				clips: timelineAssetSelection.current
			};
			select('global');
		}
		if (display.compact) {
			project.projectEditorState.videoPreview.showLayers = false;
			project.projectEditorState.stylesEditor.compactStyleInspector = true;
		} else inspector.open = true;
	}
</script>

<script lang="ts">
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import StyleControl from './Style.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import MenuItem from '$lib/components/shared/MenuItem.svelte';

	let menu: ReturnType<typeof ContextMenu>;

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const speech = $derived(project.kind === 'speech');
	const subtitle = $derived(isSubtitleLayer(project, layer));
	const layers = $derived(selectedTextLayers(project, layer));
	const mixed = $derived(layers.length > 1);
	const composition = $derived(layer === 'global');
	const mobile = $derived(
		display.compact && isStyleWorkspace(project.projectEditorState.currentTab)
	);
	const animations = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.Animations
	);
	const toggle = $derived.by(() => {
		if (
			!mobile ||
			animations ||
			subtitle ||
			project.projectEditorState.stylesEditor.compactStyleInspector
		)
			return;
		const item = project.content.videoStyle
			.getStylesOfTarget('global')
			.categories.find(
				(category) => category.id === layer && category.ui?.panel.id === 'on-screen'
			);
		return item?.styles.find((style) => style.id === item.ui?.headerStyle);
	});
	const fullWidth = $derived(mobile || subtitle || composition);
	const media = $derived(inspectedMedia(true));
	const context = $derived(
		layer === 'global'
			? $copy.composition()
			: layer === 'media'
				? $LL.editor.assets()
				: layer.startsWith('custom:')
					? $LL.editor.customText()
					: getStyleName(styleLabelId(layer, speech), $LL)
	);
	const primary = $derived(speech ? $LL.editor.normalText() : $LL.editor.arabic());
	const editions = $derived(globalState.getProjectTranslation.addedTranslationEditions);
	const label = $derived.by(() => {
		if (mixed)
			return (layers.includes('arabic') ? primary + ' + ' : '') + $LL.editor.translations();
		if (layer === 'arabic') return primary;
		const edition = editions.find((item) => item.name === layer);
		if (edition) return editionLabel(edition.language, edition.author);
		return composition || mobile ? context : $LL.editor.subtitles();
	});
</script>

{#snippet option(id: string, name: string, icon: string)}
	{@const active = !mixed && layer === id}
	<MenuItem onclick={() => select(id)}>
		<span class="material-icons-outlined" class:text-accent={active} aria-hidden="true">{icon}</span
		>
		<span class="flex-1" class:text-accent={active} dir="auto">{name}</span>
		{#if active}<span class="material-icons-outlined text-accent" aria-hidden="true">check</span
			>{/if}
	</MenuItem>
{/snippet}

<div class="targets flex items-center min-w-0 flex-1" class:flex-wrap={toggle && !toggle.value}>
	{#if !fullWidth}<strong class="truncate min-w-0 flex-1 me-2" title={context}>{context}</strong
		>{/if}
	{#if !mobile && media?.track.type === TrackType.Video}
		<button
			type="button"
			class="material-icons-outlined"
			title={layer === 'overlay' ? $LL.editor.assets() : getStyleName('overlay', $LL)}
			onclick={() => (textSelection(project).layer = layer === 'overlay' ? undefined : 'overlay')}
			>{layer === 'overlay' ? 'arrow_back' : 'layers'}</button
		>
	{/if}
	<button
		type="button"
		class="target flex min-w-0 items-center gap-2 px-3 text-start"
		class:flex-1={fullWidth}
		style:width={fullWidth ? '100%' : '46%'}
		aria-label={$LL.editor.chooseTarget() + ' · ' + label}
		aria-haspopup="menu"
		aria-expanded="false"
		title={label}
		onclick={(event) => menu.show(event)}
	>
		<span class="flex-1 truncate" dir="auto">{label}</span>
		<span class="material-icons-outlined text-base! text-secondary" aria-hidden="true"
			>expand_more</span
		>
	</button>
	<ContextMenu bind:this={menu} matchTriggerWidth>
		{@render option('arabic', primary, speech ? 'text_fields' : 'menu_book')}
		{#each editions as translation (translation.name)}
			{@render option(
				translation.name,
				editionLabel(translation.language, translation.author),
				'translate'
			)}
		{/each}
		{#if mobile && !animations}
			<li class="px-2 pt-2 pb-1 text-xs font-semibold text-secondary">{$copy.elements()}</li>
			{#each speech ? ['reciter-name'] : ['surah-name', 'reciter-name', 'verse-number'] as id}
				{@render option(id, getStyleName(styleLabelId(id, speech), $LL), 'layers')}
			{/each}
		{/if}
	</ContextMenu>
	{#if !animations && (mobile ? !project.projectEditorState.stylesEditor.compactStyleInspector : inspector.open === false)}
		<button
			type="button"
			class="composition"
			title={$copy.composition()}
			aria-label={$copy.composition()}
			aria-pressed={composition}
			onclick={toggleComposition}
		>
			<span class="material-icons-outlined text-[18px]!">tune</span>
			{#if fullWidth && !mobile}<span class="composition-label">{$copy.composition()}</span>{/if}
		</button>{/if}
	{#if mobile && subtitle && globalState.selectedStyleSubtitles.length}
		<button
			class="ms-1 flex items-center text-xs text-accent px-1 h-10"
			type="button"
			aria-label={$LL.editor.clearSelection()}
			onclick={() => clearSelection(project)}
			>{globalState.selectedStyleSubtitles.length}<span class="material-icons-outlined text-base!"
				>deselect</span
			></button
		>
	{/if}
	{#if toggle && !toggle.value}
		<div class="mt-1 flex w-full items-center gap-2 rounded-md bg-primary px-3 py-2 text-xs">
			<span class="material-icons-outlined text-accent text-base!">visibility_off</span>
			<span class="flex-1">{getStyleName(styleLabelId(toggle.id, speech), $LL)}</span>
			<StyleControl
				style={toggle}
				target="global"
				headerControl
				showKeyframeControls={false}
				disabled={!!layerFlags(project.content, layer).locked}
				applyValueSimple={(value) => (toggle.value = value)}
			/>
		</div>
	{/if}
</div>

<style>
	.targets {
		container-type: inline-size;
	}
	.target {
		height: 32px;
		border: var(--border-w) solid var(--border-color);
		border-radius: var(--radius-l);
		background: var(--bg-accent);
		color: var(--text-primary);
		font-size: var(--ui-label);
		font-weight: 600;
	}
	.target:has(+ .composition) {
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
	.targets .composition {
		display: flex;
		flex-shrink: 0;
		height: 32px;
		align-items: center;
		gap: 5px;
		border: var(--border-w) solid var(--border-color);
		border-inline-start: 0;
		border-radius: var(--radius-l);
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		padding: 0 8px;
		color: var(--text-primary);
		background: var(--bg-accent);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
	.targets .composition:is(:hover, [aria-pressed='true']) {
		background: color-mix(in srgb, var(--accent-primary) 12%, var(--bg-accent));
		color: var(--accent-primary);
	}
	@container (width < 310px) {
		.composition-label {
			display: none;
		}
	}
	.target:hover,
	.target:global([aria-expanded='true']) {
		border-color: var(--accent-primary);
	}
	.target:global([aria-expanded='true']) .material-icons-outlined {
		transform: rotate(180deg);
		color: var(--accent-primary);
	}
</style>
