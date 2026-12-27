<script lang="ts">
	import { panelContext } from '../../panelContext.svelte';
	import { tick } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { studioLabels } from './studioLabels';
	import type { effectResults } from './styleDependencies';
	let {
		results,
		settings = []
	}: {
		results: ReturnType<typeof effectResults>;
		settings?: { key: string; name: string; icon: string; panel: string; label: string }[];
	} = $props();
</script>

{#each settings as setting (setting.panel + ':' + setting.key)}
	<button
		type="button"
		class="result"
		data-inspector-result={setting.key}
		onclick={async () => {
			const state = globalState.getStylesState;
			if (!display.compact) inspector.open = true;
			globalState.getVideoPreviewState.showLayers = false;
			if (display.compact) state.compactStyleInspector = true;
			state.currentPanel = setting.panel;
			state.scrollPosition = 0;
			state.searchQuery = setting.name;
			await tick();
			const control = document.querySelector(
				'#style-panel-' +
					setting.panel +
					' :is([data-style="' +
					setting.key +
					'"], [data-property="' +
					setting.key +
					'"])'
			);
			const section = control?.closest('details');
			if (section) section.open = true;
			control?.scrollIntoView({ block: 'nearest' });
		}}
	>
		<span class="material-icons-outlined text-accent">{setting.icon}</span>
		<span class="flex-1">{setting.name}</span>
		<small>{setting.label}</small>
	</button>
{/each}

{#each results as result (result.group.category + result.key)}
	<button
		type="button"
		class="result"
		data-effect-result={result.key}
		onclick={() => {
			inspector.libraryOpen = true;
			globalState.getStylesState.currentPanel = 'effect';
			inspector.open = true;
			if (display.compact) globalState.getStylesState.compactStyleInspector = true;
			globalState.getStylesState.libraryTab = 'effects';
			Object.assign(panelContext(globalState.currentProject!, 'style-effects'), {
				query: '',
				gallery: false
			});
			globalState.getStylesState.effectCategory = result.group.category;
			inspector.effectKey = result.key;
			globalState.getStylesState.searchQuery = '';
		}}
	>
		<span class="material-icons-outlined text-accent">{result.group.icon}</span>
		<span class="flex-1">{result.name}</span>
		<small
			>{result.group.category === 'effects'
				? $studioLabels.filters()
				: $studioLabels[result.group.category as keyof typeof $studioLabels]()}</small
		>
	</button>
{/each}

<style>
	.result {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 10px 12px;
		text-align: start;
		color: var(--text-primary);
		font-size: 13px;
		border-radius: 6px;
		cursor: pointer;
	}
	.result:hover,
	.result:focus-visible {
		background: var(--bg-accent);
	}
	small {
		color: var(--text-secondary);
	}
</style>
