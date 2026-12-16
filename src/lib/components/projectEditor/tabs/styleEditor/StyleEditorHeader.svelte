<script lang="ts">
	import { clearSelection, selectAllSubtitles } from '$lib/editor/selection/selection';
	import { display } from '$lib/runes/display.svelte';
	import type { VisualMergeMode } from '$lib/classes/timeline/clips/Clip.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		canMergeArabicVisualModes,
		getActiveVisualMergeGroupId,
		getActiveVisualMergeMode
	} from './visualMergeStyleUtils';
	import type { StylePanel } from './styleEditorTypes';

	let {
		panels,
		openPresetLibrary,
		getPanelLabel,
		selectPanel
	}: {
		panels: StylePanel[];
		openPresetLibrary: () => void;
		getPanelLabel: (panel: StylePanel) => string;
		selectPanel: (panelId: string) => void;
	} = $props();

	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const audioLanguage = $derived(
		speech ? globalState.currentProject?.detail.audioLanguage || 'ar' : 'ar'
	);
	const audioLanguageLabel = $derived.by(() => {
		if (!/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(audioLanguage)) return audioLanguage;
		return audioLanguage === 'ar'
			? $LL.editor.arabic()
			: (new Intl.DisplayNames(undefined, { type: 'language' }).of(audioLanguage) ?? audioLanguage);
	});
	const contentTabs = [
		{ arabic: 'arabic', translation: 'normal', label: 'normalText', icon: 'text_fields' },
		{ arabic: 'arabic-quran', translation: 'quran', label: 'quranPassages', icon: 'menu_book' },
		{
			arabic: 'arabic-citation',
			translation: 'citation',
			label: 'citations',
			icon: 'format_quote'
		}
	] as const;
	const visualMergeSelection = $derived(
		globalState.getSubtitleTrack.getVisualMergeSelection(globalState.selectedStyleSubtitles)
	);
	const activeVisualMergeMode = $derived(
		getActiveVisualMergeMode(globalState.selectedStyleSubtitles, globalState.getSubtitleTrack)
	);
	const activeVisualMergeGroupId = $derived(
		getActiveVisualMergeGroupId(globalState.selectedStyleSubtitles, activeVisualMergeMode)
	);
	const canMergeArabicModes = $derived(
		canMergeArabicVisualModes(visualMergeSelection, globalState.getSubtitleTrack)
	);

	/**
	 * Applique un merge visuel à la sélection courante.
	 * @param {VisualMergeMode} mode Mode de merge à appliquer.
	 * @returns {void}
	 */
	function applyVisualMerge(mode: VisualMergeMode): void {
		globalState.getSubtitleTrack.applyVisualMerge(globalState.selectedStyleSubtitles, mode);
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Retourne les classes du bouton correspondant au mode de merge.
	 * @param {VisualMergeMode} mode Mode représenté par le bouton.
	 * @returns {string} Classes CSS du bouton.
	 */
	function getMergeButtonClass(mode: VisualMergeMode): string {
		return (
			'py-1.5 2xl:text-sm text-xs 2xl:px-2 ' +
			(activeVisualMergeMode === mode ? 'btn-accent' : 'btn')
		);
	}

	/**
	 * Retire le merge visuel actuellement sélectionné.
	 * @returns {void}
	 */
	function unmergeSelectedVisualGroup(): void {
		if (activeVisualMergeGroupId) {
			globalState.getSubtitleTrack.unmergeVisualGroup(activeVisualMergeGroupId);
			globalState.updateVideoPreviewUI();
		}
	}
</script>

{#if display.compact}
	<header class="flex items-center gap-2 px-3 pt-3 pb-2 max-lg:py-1">
		{#if display.touchControls}
			<button
				type="button"
				class="material-icons size-10 text-primary shrink-0"
				aria-label={$LL.common.selectAll()}
				onclick={() => selectAllSubtitles(globalState.currentProject!)}>select_all</button
			>
		{/if}
		<div
			class="flex max-lg:hidden size-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent"
		>
			<span class="material-icons-outlined text-[22px]!">auto_fix_high</span>
		</div>
		<div class="min-w-0">
			<h2 class="text-base font-semibold tracking-wide text-primary">{$LL.style.styleEditor()}</h2>
			<p class="truncate max-lg:hidden text-[11px] text-secondary">{$LL.editor.chooseTarget()}</p>
		</div>
		<button
			type="button"
			class="btn-accent ms-auto flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-xs"
			onclick={openPresetLibrary}
			title={$LL.editor.saveStylesTooltip()}
		>
			<span class="material-icons-outlined text-[18px]!">style</span>
			{$LL.editor.presetsLabel()}
		</button>
	</header>{/if}

<div
	class:studio={!display.compact}
	class="space-y-2.5 max-lg:space-y-1.5 border-b border-color bg-[var(--bg-primary)]/45 px-3 pb-3"
>
	{#if display.compact}<div
			data-tour-id="style-subtabs"
			class="grid grid-cols-3 gap-1.5 max-lg:[&>button]:min-h-10"
		>
			{#each ['global', 'arabic', 'translation'] as selection (selection)}
				<button
					type="button"
					aria-pressed={globalState.getStylesState.currentSelection === selection}
					onclick={() =>
						(globalState.getStylesState.currentSelection = selection as
							| 'global'
							| 'arabic'
							| 'translation')}
					class={'style-target-tab ' +
						(globalState.getStylesState.currentSelection === selection
							? 'style-target-tab-active'
							: '')}
					title={selection === 'arabic'
						? audioLanguageLabel
						: selection === 'translation'
							? $LL.editor.translation()
							: $LL.status.video()}
				>
					<span class="material-icons-outlined text-[16px]!">
						{selection === 'global'
							? 'movie'
							: selection === 'arabic'
								? 'text_fields'
								: 'translate'}
					</span>
					<span class="truncate">
						{selection === 'arabic'
							? audioLanguageLabel
							: selection === 'translation'
								? $LL.editor.translation()
								: $LL.status.video()}
					</span>
				</button>
			{/each}
		</div>

		{#if globalState.getStylesState.currentSelection === 'translation'}
			{#if globalState.getProjectTranslation.addedTranslationEditions.length > 0}
				<label class="flex items-center gap-2">
					<span class="material-icons-outlined text-sm text-secondary">translate</span>
					<select
						class="flex-1 text-sm"
						aria-label={$LL.editor.selectTranslation()}
						bind:value={globalState.getStylesState.currentSelectionTranslation}
					>
						{#each globalState.getProjectTranslation.addedTranslationEditions as translation (translation.name)}
							<option value={translation.name}>{translation.author}</option>
						{/each}
					</select>
				</label>
			{:else}
				<p class="py-1 text-center text-xs text-secondary">{$LL.editor.noTranslationsYet()}</p>
			{/if}
		{/if}
	{/if}
	{#if speech}
		{#if globalState.getStylesState.currentSelection === 'arabic' || (globalState.getStylesState.currentSelection === 'translation' && globalState.getProjectTranslation.addedTranslationEditions.length > 0)}
			<div
				class="grid grid-cols-3 gap-1.5"
				aria-label={globalState.getStylesState.currentSelection === 'arabic'
					? $LL.editor.selectArabicContent()
					: $LL.editor.selectTranslation()}
			>
				{#each contentTabs as tab (tab.translation)}
					{@const active =
						globalState.getStylesState.currentSelection === 'arabic'
							? globalState.getStylesState.currentSelectionArabic === tab.arabic
							: globalState.getStylesState.currentSelectionTranslationContent === tab.translation}
					<button
						type="button"
						class="style-panel-tab"
						style:min-height={display.compact ? '44px' : undefined}
						class:style-panel-tab-active={active}
						aria-pressed={active}
						title={$LL.editor[tab.label]()}
						onclick={() => {
							if (globalState.getStylesState.currentSelection === 'arabic') {
								globalState.getStylesState.currentSelectionArabic = tab.arabic;
							} else {
								globalState.getStylesState.currentSelectionTranslationContent = tab.translation;
							}
						}}
					>
						<span class="material-icons-outlined text-[16px]!">{tab.icon}</span>
						<span>{$LL.editor[tab.label]()}</span>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
	<div class="relative">
		<span
			class="material-icons-outlined absolute top-1/2 start-2.5 -translate-y-1/2 text-sm text-secondary"
			>search</span
		>
		<input
			type="text"
			role="searchbox"
			placeholder={$LL.style.searchStyles()}
			aria-label={$LL.style.searchStyles()}
			class="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] py-1.5 pe-8 ps-9! text-sm focus:ring-1 focus:ring-white/20"
			bind:value={globalState.getStylesState.searchQuery}
		/>
		{#if globalState.getStylesState.searchQuery}
			<button
				type="button"
				title={$LL.editor.clearSearch()}
				aria-label={$LL.editor.clearSearch()}
				onclick={() => (globalState.getStylesState.searchQuery = '')}
				class="absolute top-1/2 end-2 -translate-y-1/2 text-secondary hover:text-primary"
			>
				<span class="material-icons-outlined text-sm">close</span>
			</button>
		{/if}
	</div>

	{#if globalState.selectedStyleSubtitles.length > 0 && (display.compact || visualMergeSelection || activeVisualMergeGroupId)}
		{#if display.compact}
			<div class="style-selection-context">
				<span class="material-icons-outlined text-base">select_all</span>
				<p class="min-w-0 flex-1 text-xs leading-snug">
					{$LL.editor.subtitlesSelected({
						count: globalState.selectedStyleSubtitles.length
					})}
				</p>
				<button
					type="button"
					class="text-secondary hover:text-primary"
					title={$LL.editor.clearSelection()}
					aria-label={$LL.editor.clearSelection()}
					onclick={() => clearSelection(globalState.currentProject!)}
				>
					<span class="material-icons-outlined text-base">close</span>
				</button>
			</div>
		{/if}
		{#if visualMergeSelection && canMergeArabicModes}
			<div class="rounded-lg border border-emerald-400/30 bg-emerald-500/8 px-2.5 py-2">
				{#if display.compact}<div class="flex items-start gap-2 text-xs text-[var(--text-primary)]">
						<span class="material-icons-outlined mt-0.5 text-base">merge_type</span>
						<div class="min-w-0">
							<p class="font-medium">{$LL.editor.visualMerge()}</p>
							<p class="mt-0.5 leading-relaxed text-secondary">
								{$LL.editor.visualMergeDescription()}
							</p>
						</div>
					</div>
				{/if}
				<div class="grid grid-cols-3 gap-1.5">
					<button
						type="button"
						data-testid="Merge Arabic"
						class={getMergeButtonClass('arabic')}
						onclick={() => applyVisualMerge('arabic')}
					>
						{audioLanguageLabel}
					</button>
					<button
						type="button"
						data-testid="Merge Translation"
						class={getMergeButtonClass('translation')}
						onclick={() => applyVisualMerge('translation')}
					>
						{$LL.editor.translation()}
					</button>
					<button
						type="button"
						data-testid="Merge Both"
						class={getMergeButtonClass('both')}
						onclick={() => applyVisualMerge('both')}
					>
						{$LL.editor.both()}
					</button>
				</div>
				{#if activeVisualMergeGroupId}
					<button
						type="button"
						class="btn mt-2 w-full py-1.5 text-xs"
						onclick={unmergeSelectedVisualGroup}
					>
						{$LL.editor.unmergeGroup()}
					</button>
				{/if}
			</div>
		{/if}
	{:else if display.compact && globalState.selectedStyleVideos.length > 0}
		<div class="style-selection-context">
			<span class="material-icons-outlined text-base">perm_media</span>
			<p class="min-w-0 flex-1 text-xs leading-snug">
				{$LL.editor.videoClipsSelected({
					count: globalState.selectedStyleVideos.length
				})}
			</p>
			<button
				type="button"
				class="text-secondary hover:text-primary"
				title={$LL.editor.clearSelection()}
				aria-label={$LL.editor.clearSelection()}
				onclick={() => clearSelection(globalState.currentProject!)}
			>
				<span class="material-icons-outlined text-base">close</span>
			</button>
		</div>
	{/if}

	{#if !display.compact || (!(globalState.getStylesState.getCurrentSelection() === 'global' && globalState.selectedStyleSubtitles.length > 0) && !(globalState.getStylesState.currentSelection === 'translation' && globalState.getProjectTranslation.addedTranslationEditions.length === 0))}
		<div class="style-panel-tabs" aria-label={$LL.style.styleEditor()}>
			{#each panels as panel (panel.id)}
				<button
					type="button"
					title={getPanelLabel(panel)}
					aria-label={getPanelLabel(panel)}
					aria-pressed={globalState.getStylesState.currentPanel === panel.id}
					class={'style-panel-tab ' +
						(globalState.getStylesState.currentPanel === panel.id ? 'style-panel-tab-active' : '')}
					onclick={() => selectPanel(panel.id)}
				>
					<span class="material-icons-outlined text-[16px]!">{panel.icon}</span>
					<span>{getPanelLabel(panel)}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.studio {
		padding: 6px 8px;
		display: grid;
		gap: 6px;
		max-height: 42%;
		overflow-y: auto;
	}
	.studio > * {
		margin: 0;
	}
	.studio .style-panel-tabs {
		display: flex;
		gap: 2px;
		flex-wrap: wrap;
	}
	.studio .style-panel-tab {
		padding: 5px 3px;
		flex: 1 1 auto;
		width: auto;
		justify-content: center;
		border-radius: 4px;
		gap: 3px;
		font-size: 12px;
	}
	.studio .style-panel-tab:not(.style-panel-tab-active) {
		background: transparent;
	}
	.studio .style-panel-tabs .material-icons-outlined {
		display: none;
	}
	.studio .style-panel-tabs {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(45px, 1fr));
		align-items: stretch;
	}
	.studio .style-panel-tabs .style-panel-tab {
		padding: 5px 1px;
		font-size: 11px;
	}
	.studio .style-panel-tabs .style-panel-tab span {
		overflow-wrap: normal;
		hyphens: auto;
	}
	.studio .style-panel-tabs:has(button:nth-child(5)) {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.studio .style-panel-tabs:has(button:nth-child(5)) button:first-child {
		grid-column: span 2;
	}

	.studio input {
		font-size: 12px;
		padding-block: 4px;
	}

	.style-target-tab {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-width: 0;
		border: 1px solid var(--border-color);
		border-radius: 0.55rem;
		padding: 0.45rem 0.35rem;
		background: color-mix(in srgb, var(--bg-secondary) 85%, transparent);
		color: var(--text-secondary);
		font-size: 0.75rem;
		font-weight: 600;
		cursor: pointer;
		transition: 150ms ease;
	}
	.style-target-tab:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.style-target-tab-active {
		border-color: color-mix(in srgb, var(--accent-primary) 70%, var(--border-color));
		background: color-mix(in srgb, var(--accent-primary) 18%, var(--bg-secondary));
		color: var(--accent-primary);
	}
	.style-selection-context {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		border: 1px solid color-mix(in srgb, var(--accent-primary) 35%, var(--border-color));
		border-radius: 0.55rem;
		padding: 0.4rem 0.5rem;
		background: color-mix(in srgb, var(--accent-primary) 8%, transparent);
		color: var(--text-secondary);
	}
	.style-panel-tabs {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.35rem;
	}
	.style-panel-tab {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 0.35rem;
		width: 100%;
		min-width: 0;
		border: 1px solid transparent;
		border-radius: 0.6rem;
		padding: 0.45rem 0.55rem;
		background: var(--bg-accent);
		color: var(--text-secondary);
		font-size: 0.7rem;
		font-weight: 600;
		line-height: 1.2;
		text-align: start;
		cursor: pointer;
		transition: 150ms ease;
	}
	.style-panel-tab > span:last-child {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.style-panel-tab:hover {
		color: var(--text-primary);
		border-color: var(--border-color);
	}
	.style-panel-tab-active {
		background: color-mix(in srgb, var(--accent-primary) 28%, var(--bg-secondary));
		border-color: var(--accent-primary);
		color: var(--text-primary);
	}
	.style-panel-tab-active:hover {
		border-color: var(--accent-primary);
		color: var(--text-primary);
	}
	@media (width < 64rem) {
		.style-panel-tabs {
			display: flex;
			overflow-x: auto;
			scrollbar-width: thin;
		}
		.style-panel-tab {
			min-height: 2.5rem;
			width: auto;
			flex-shrink: 0;
			white-space: nowrap;
		}
		.style-target-tab {
			padding-inline: 0.2rem;
			font-size: 0.72rem;
		}
	}
	@media (width < 23rem), (width >= 64rem) and (height <= 760px) {
		.style-target-tab span:last-child {
			display: none;
		}
		.style-target-tab {
			padding-inline: 0.35rem;
		}
	}
</style>
