<script lang="ts">
	import { focusLibraryItem } from '../animations/animationUi.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';

	import { selectPreviewLayer } from '$lib/editor/selection/textSelection.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { styleLabelId } from './styleDependencies';
	import StyleControl from './Style.svelte';

	let { layer }: { layer: string } = $props();
	const project = $derived(globalState.currentProject!);
	const speech = $derived(project.kind === 'speech');
	const styles = $derived(project.content.videoStyle.getStylesOfTarget('global'));
	const elements = $derived(
		styles.categories
			.filter(
				(c) =>
					c.ui?.panel.id === 'on-screen' &&
					(!speech || ['reciter-name', 'audio-visualizer'].includes(c.id))
			)
			.sort((a, b) => (a.ui?.panel.categoryOrder ?? 0) - (b.ui?.panel.categoryOrder ?? 0))
			.concat(styles.categories.filter((c) => c.ui?.panel.id === 'overlay'))
	);

	/** @param {string} id Element category. @returns {void} */
	function selectElement(id: string): void {
		const state = project.projectEditorState.stylesEditor;
		state.searchQuery = '';
		if (display.compact) {
			state.selectedSubtitles = [];
			state.scrollPosition = 0;
		}
		selectPreviewLayer(project, id, project.projectEditorState.timeline.cursorPosition);
		focusLibraryItem(project);
	}
</script>

<div class="elements" aria-label={$LL.style.onScreenElements()}>
	{#each elements as item (item.id)}
		{@const title = getStyleName(styleLabelId(item.id, speech), $LL)}
		{@const toggle =
			item.ui?.headerStyle && item.styles.find((style) => style.id === item.ui?.headerStyle)}
		<div
			class="element"
			data-category={item.id}
			class:selected={layer === item.id}
			onchange={({ target }) => {
				if (!display.compact && target instanceof HTMLInputElement && target.checked)
					selectElement(item.id);
			}}
		>
			<button
				type="button"
				class="pick"
				aria-pressed={layer === item.id}
				onclick={() => selectElement(item.id)}
			>
				<span class="sample" aria-hidden="true">
					{#if item.id === 'overlay'}
						<span class="material-icons-outlined text-4xl">gradient</span>
					{:else if item.id === 'audio-visualizer'}
						<span class="wave">
							{#each [2, 4, 6, 3, 5, 9, 7, 4, 2, 4, 7, 10, 8, 5, 3, 2, 5, 8, 6, 3, 4, 6, 3, 2] as level, i}
								<span style:height={level * 10 + '%'} style:animation-delay={i * -0.17 + 's'}
								></span>
							{/each}
						</span>
					{:else if item.id === 'video-frame'}
						<span class="material-icons-outlined text-4xl">crop_16_9</span>
					{:else if item.id === 'ayah-container'}
						<img alt="" src="/styles/ayah-container/banniere_20.png" />
					{:else if item.id === 'verse-number'}
						<span dir="ltr">2:255</span>
					{:else if item.id === 'surah-name'}
						<!-- Surahs needs an explicit script and normal spacing to form the ligature. -->
						<span class="surahs-font text-6xl leading-none tracking-normal" dir="rtl">البقرة</span>
					{:else}
						<span class="material-icons-outlined">mic_none</span><span class="lines"></span>
					{/if}
				</span>
				<span class="name">{title}</span>
			</button>
			{#if toggle}
				<StyleControl
					style={toggle}
					target="global"
					headerControl
					showKeyframeControls={false}
					disabled={!!layerFlags(project.content, item.id).locked}
					applyValueSimple={(value) => (toggle.value = value)}
				/>
			{/if}
		</div>
	{/each}
</div>

<style>
	.elements {
		overflow: auto;
		padding: 12px;
		display: grid;
		gap: 12px;
		grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
	}
	@media (width < 64rem) {
		.elements {
			grid-auto-rows: max-content;
			--sample-height: 56px;
		}
	}
	.element {
		display: flex;
		align-items: center;
		justify-content: space-between;
		position: relative;
		padding-inline-end: 10px;
		background: var(--bg-primary);
		border-radius: 9px;
		border: 1px solid var(--border-color);
		overflow: hidden;
	}
	@media (hover: hover) {
		.element:not(.selected):hover {
			border-color: var(--text-secondary);
		}
	}
	.selected {
		border-color: var(--accent-primary);
	}
	.selected .name {
		color: var(--accent-primary);
	}
	.pick {
		flex: 1;
		min-width: 0;
		cursor: pointer;
		text-align: start;
		padding-top: calc(var(--sample-height, 84px) + 4px);
	}
	.sample {
		position: absolute;
		inset: 0 0 auto;
		height: var(--sample-height, 84px);
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		background: radial-gradient(ellipse at top, #34495e, #182532);
		color: #fff;
		font:
			28px Georgia,
			serif;
	}
	.sample img {
		width: 85%;
		height: 78%;
		object-fit: contain;
	}
	.wave {
		display: flex;
		align-items: center;
		width: 70%;
		height: 55%;
		gap: 1.25%;
		color: #a7daff;
	}
	.wave span {
		flex: 1;
		background: currentColor;
		border-radius: 99px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.wave span {
			animation: pulse-wave 0.85s ease-in-out infinite alternate;
		}
	}
	@keyframes pulse-wave {
		to {
			transform: scaleY(0.35);
		}
	}
	.lines {
		width: 54px;
		height: 12px;
		border-block: 3px solid currentColor;
	}
	.name {
		display: block;
		font-weight: 600;
		line-height: 1.35;
		padding: 9px 0 12px;
		padding-inline-start: 11px;
		overflow-wrap: anywhere;
	}
	.element > :global(div) {
		margin-top: calc(var(--sample-height, 84px) + 4px);
	}
</style>
