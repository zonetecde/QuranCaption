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
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { studioPresets } from '$lib/i18n/studioPresets';
	import { detectAll } from 'tinyld/light';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		inspectedMedia,
		clearTransitionSelection
	} from '../../timeline/timelineAssetClipboard.svelte';
	import { browseAnimation, studioFamily } from '../animations/animationUi.svelte';
	import { styleLabelId } from './styleDependencies';
	import { studioLabels as copy } from './studioLabels';

	/** @param {string | undefined} id Inspector layer. @returns {void} Keep the selected occurrences across editions. */
	export function select(id: string | undefined): void {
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

	/** @param {string} id Calque choisi dans le sélecteur ou la timeline.
	 * @param {string} layer Calque affiché avant le changement.
	 * @returns {void} Active les commandes adaptées au texte ou à la vidéo. */
	export function chooseTarget(id: string, layer: string): void {
		const project = globalState.currentProject!;
		const animations = project.projectEditorState.currentTab === ProjectEditorTabs.Animations;
		const state = project.projectEditorState.stylesEditor;
		project.projectEditorState.videoPreview.showLayers = false;
		if (animations && (id === 'global' || studioFamily(project) < -1)) {
			browseAnimation(id === 'global' ? -2 : state.animationTiming);
			if (display.compact) state.compactAnimationInspector = false;
			if (id === 'global') return;
		}
		select(id);
		if (!animations) {
			state.libraryTab = 'effects';
			if (id === 'global') state.currentPanel = 'video';
			else if (!isSubtitleLayer(project, layer)) state.currentPanel = 'essentials';
		}
		inspector.effectKey = undefined;
		if (!display.compact) inspector.open = true;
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
	import Select from '$lib/components/shared/Select.svelte';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import StyleControl from './Style.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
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
	const video = $derived(animations ? studioFamily(project) < -1 : composition);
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
	const primary = $derived.by(() => {
		if (!speech) return $LL.editor.arabic();
		let language = project.detail.audioLanguage;
		// « ar » est aussi la valeur initiale des projets saisis ou importés sans détection.
		if (!language || language === 'ar' || language === 'und') {
			let sample = '';
			for (const clip of globalState.getSpeechClips) {
				for (const part of clip.parts) {
					if (part.type === 'text' && part.text.trim()) sample += ' ' + part.text.trim();
				}
				if (sample.length >= 1000) break;
			}
			const [best, next] = detectAll(sample.slice(0, 1000));
			if (!best || (next && (sample.length < 20 || best.accuracy < 1.5 * next.accuracy)))
				return $studioPresets.source();
			language = best.lang;
		}
		if (language === 'ar') return $LL.editor.arabic();
		if (!/^[a-z]{2,3}$/i.test(language)) return $studioPresets.source();
		return (
			new Intl.DisplayNames($locale, { type: 'language', fallback: 'none' }).of(language) ??
			$studioPresets.source()
		);
	});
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

<div class="targets">
	<div class="switcher" role="group" aria-label={$LL.editor.chooseTarget()} use:choiceKeys>
		{#each ['arabic', 'translation', 'global'] as id (id)}
			{@const translation = id === 'translation'}
			{@const title = translation
				? $LL.editor.translation()
				: id === 'global'
					? $LL.status.video()
					: primary}
			<button
				type="button"
				class="target"
				data-target={id}
				disabled={translation && !editions.length}
				title={translation && !editions.length ? $LL.editor.noTranslationsYet() : title}
				aria-pressed={id === 'global'
					? video
					: !video &&
						(translation
							? layers.some((l) => editions.some((e) => e.name === l))
							: layers.includes('arabic'))}
				onclick={() => {
					const edition =
						editions.find(
							(e) => e.name === globalState.getStylesState.currentSelectionTranslation
						) ?? editions[0];
					chooseTarget(translation ? edition.name : id, layer);
				}}>{title}</button
			>
		{/each}
	</div>
	{#if !video && (mixed || (subtitle && layer !== 'arabic' && (!mobile || editions.length > 1)))}
		<Select
			class="edition mt-[7px] w-full"
			label={$LL.editor.selectTranslation()}
			value={mixed ? '' : layer}
			placeholder={mixed ? label : undefined}
			options={editions.map((edition) => ({
				value: edition.name,
				label: editionLabel(edition.language, edition.author)
			}))}
			onChange={select}
		/>
	{:else if !video && !subtitle && (mobile || animations || media?.track.type === TrackType.Video)}
		<div class="context">
			<span class="truncate">{context}</span>
			{#if !mobile && media?.track.type === TrackType.Video}
				<button
					type="button"
					class="btn"
					onclick={() =>
						(textSelection(project).layer = layer === 'overlay' ? undefined : 'overlay')}
					>{layer === 'overlay' ? $LL.editor.assets() : getStyleName('overlay', $LL)}</button
				>
			{/if}
		</div>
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
	.switcher {
		display: grid;
		grid-template-columns: 1fr 1.45fr 1fr;
		padding: 3px;
		gap: 2px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 9px;
	}
	.target {
		min-width: 0;
		min-height: 31px;
		border: 1px solid transparent;
		border-radius: 6px;
		color: var(--text-secondary);
		font-size: clamp(11px, 4.4cqw, 13px);
		font-weight: 600;
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	@media (hover: hover) {
		.target:hover:enabled {
			background: var(--bg-accent);
		}
	}
	.target:disabled {
		opacity: 0.42;
		cursor: default;
	}
	.target[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
		border-color: color-mix(in srgb, var(--accent-primary) 48%, transparent);
	}

	.context {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 12px;
		width: 100%;
		margin-top: 7px;
		min-height: 30px;
	}
	@media (width < 64rem) {
		.target {
			min-height: 39px;
		}
	}
</style>
