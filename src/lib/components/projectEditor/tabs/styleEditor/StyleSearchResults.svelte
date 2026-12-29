<script lang="ts">
	import { ProjectEditorTabs as Tabs } from '$lib/classes/enums';
	import { prepare, requirement, reveal } from '$lib/components/shell/search/navigate';
	import { rank } from '$lib/components/shell/search/rank';
	import type { Destination } from '$lib/components/shell/search/catalogue';

	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import {
		lastSubtitleLayer,
		showStudioPanel,
		textSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { featureSearchLabels } from '$lib/i18n/shortcutKey';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { studioLabels as copy } from './studioLabels';
	import { select } from './StyleTarget.svelte';
	import type { StylePanel } from './styleEditorTypes';

	let {
		query,
		layer,
		panels,
		clear,
		showEmpty = false
	}: {
		query: string;
		layer: string;
		panels: StylePanel[];
		clear: () => void;
		showEmpty?: boolean;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const compact = $derived(display.compact);
	const results = $derived.by(() => {
		if (!query) return [];
		const { entries, index } = prepare($locale, compact, project.kind === 'speech');
		const saved: Destination[] = globalState
			.settings!.effectPresets.filter((p) =>
				p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())
			)
			.map((p) => ({
				area: Tabs.Style,
				group: 'effect',
				id: 'look:' + p.category + ':' + p.id,
				item: p.category,
				field: p.id,
				title: p.name,
				path: [$copy.effects(), getStyleName(p.category, $LL)],
				icon: 'bookmark',
				keywords: p.name
			}));
		return saved
			.concat(rank(query, entries, index, project.projectEditorState.currentTab))
			.filter(
				(item) =>
					[Tabs.Style, Tabs.Animations].some((area) => area === item.area) &&
					item.group &&
					item.group !== 'preview' &&
					(item.group !== 'merge' || panels.some((p) => p.id === 'merge')) &&
					(!item.kind || item.kind === project.kind)
			);
	});

	/** @returns {void} Ouvre le premier réglage accessible au clavier. */
	export function openFirst(): void {
		const match = results.find((hit) => !requirement(hit));
		if (match) void openResult(match);
	}
	/** @param {Destination} hit Réglage ou carte. @returns {Promise<void>} Suit la navigation F1 sans appliquer le résultat. */
	async function openResult(hit: Destination): Promise<void> {
		if (requirement(hit)) return;
		const text =
			hit.area === Tabs.Style
				? ['arabic', 'translation', 'words', 'effect'].includes(hit.group!)
				: ![
						'motion',
						'motionControls',
						'environment',
						'environmentControls',
						'screen',
						'screenControls'
					].includes(hit.group!);
		if (text && textSelection(project).layer === 'global')
			select(layer === 'global' ? lastSubtitleLayer(project) : layer);
		clear();
		showStudioPanel();
		await reveal(hit);
	}
</script>

{#if !showEmpty && results.length}
	<h3 class="px-(--studio-pad) pt-4 pb-1 text-start text-xs font-semibold text-secondary">
		{featureSearchLabels($LL).suggestions()}
	</h3>
{/if}
{#each results as hit (hit.id)}
	{@const reason = requirement(hit)}
	<button
		type="button"
		class="entry result flex w-full items-center gap-[9px] rounded-lg border border-transparent text-start text-sm font-medium cursor-pointer hover:enabled:bg-accent disabled:opacity-30 disabled:cursor-default max-lg:text-[13px]"
		disabled={!!reason}
		title={reason || hit.title}
		data-result={hit.id}
		onclick={() => openResult(hit)}
	>
		<span class="material-icons-outlined text-secondary text-[19px]!" aria-hidden="true"
			>{hit.icon}</span
		>
		<span class="min-w-0 flex-1 text-start">{hit.title}<small>{hit.path.join(' / ')}</small></span>
	</button>
{:else}
	{#if showEmpty}<p class="text-secondary text-sm p-2">{$LL.style.noMatchingStyles()}</p>{/if}
{/each}

<style>
	.result {
		justify-content: flex-start;
		text-align: start;
		overflow-wrap: anywhere;
		padding: 8px;
		min-height: 48px;
	}
	:global(.style-settings-scroll) .result {
		padding-inline: var(--studio-pad);
	}
	small {
		display: block;
		color: var(--text-secondary);
		font-size: 11px;
		padding-top: 3px;
	}
</style>
