<script lang="ts">
	import { getSubtitleClipsWithoutWbwTimestamps } from '$lib/services/segmentation/review';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { studioLabels } from './studioLabels';
	import { styleLabelId } from './styleDependencies';
	import type { Category, Style } from '$lib/classes/styles';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import ModalManager from '$lib/components/modals/ModalManager';
	import StyleComponent from './Style.svelte';
	import type { StyleControlGroup, StyleUiCopyKey } from './styleEditorTypes';

	let {
		category,
		compactSections = false,
		visibleStyles,
		styleGroups,
		headerStyle,
		target,
		searchActive,
		showHifz,
		mushafFontLocked,
		wordByWordHint,
		quran = false,
		isStyleDisabled,
		getStyleUiCopy
	}: {
		category: Category;
		compactSections?: boolean;
		visibleStyles: Style[];
		styleGroups: StyleControlGroup[];
		headerStyle?: Style;
		target: string;
		searchActive: boolean;
		showHifz: boolean;
		mushafFontLocked: boolean;
		quran?: boolean;
		wordByWordHint: 'arabic' | 'translation' | null;
		isStyleDisabled: (category: Category, style: Style) => boolean;
		getStyleUiCopy: (key: StyleUiCopyKey) => string;
	} = $props();
	const missingTimings = $derived(
		category.id === 'word-by-word-highlight' &&
			target === 'arabic' &&
			globalState.currentProject?.kind === 'recitation' &&
			getSubtitleClipsWithoutWbwTimestamps(globalState.currentProject).length > 0
	);
	const custom = $derived(target.startsWith('custom:'));
	const split = $derived(
		compactSections &&
			!searchActive &&
			(category.id === 'text' ||
				category.id === 'custom-css' ||
				(category.id === 'general' && target !== 'global'))
	);
	let expanded = $state<Record<string, boolean>>({ groupTypography: true, groupBasics: true });
	let folded = $state<boolean>();
	const collapsible = $derived(!display.compact && !searchActive);
	const closed = $derived(
		!split &&
			collapsible &&
			(folded ??
				(compactSections &&
					category.id !== 'general' &&
					!custom &&
					category.ui?.panel.id !== 'on-screen'))
	);
</script>

<div
	class="style-category-block"
	class:style-category-block-collapsed={!!headerStyle && visibleStyles.length === 0}
	data-category={category.id}
>
	{#if !split}<div class="style-category-heading">
			<button
				class="section-title"
				type="button"
				disabled={!collapsible}
				aria-expanded={!closed}
				onclick={() => (folded = !closed)}
			>
				<span class="material-icons-outlined text-[16px]! text-accent"
					>{collapsible ? (closed ? 'chevron_right' : 'expand_more') : category.icon}</span
				>
				<h4>
					{category.id === 'effects'
						? $studioLabels.filters()
						: getStyleName(
								styleLabelId(category.id, globalState.currentProject?.kind === 'speech'),
								$LL
							) || category.name}
				</h4></button
			>

			{#if headerStyle}
				<div class="style-category-header-control">
					<StyleComponent
						style={headerStyle}
						{target}
						disabled={isStyleDisabled(category, headerStyle)}
						headerControl
						applyValueSimple={(value) => (headerStyle.value = value as typeof headerStyle.value)}
					/>
				</div>
			{/if}
		</div>
	{/if}{#if !closed}
		{#if category.id === 'text' && mushafFontLocked}
			<div class="style-inline-hint">
				<span class="material-icons-outlined text-sm">lock</span>
				<p>{getStyleUiCopy('fontControlledByMushaf')}</p>
			</div>
		{/if}

		{#if category.id === 'word-by-word-highlight' && wordByWordHint}
			<div class="style-inline-hint style-inline-hint-warning">
				<span class="material-icons-outlined text-sm">info</span>
				<div>
					{#if wordByWordHint === 'translation'}
						<p>{$LL.style.translationWbwMissingMappingInfo()}</p>
					{:else}
						<p>{$LL.style.wbwMissingInfo()}</p>
						<p class="mt-1">{$LL.style.wbwStep1()}</p>
						<p class="mt-1">{$LL.style.wbwStep2()}</p>
					{/if}
				</div>
			</div>
		{:else if missingTimings}
			<p class="style-inline-hint style-inline-hint-warning">{$LL.style.wbwMissingInfo()}</p>
		{/if}

		<div class="style-control-groups">
			{#each styleGroups as group (group.label ?? group.styles.map((style) => style.id).join(':'))}
				{#snippet controls()}<div class="style-control-group">
						{#if group.label && !split && (!compactSections || styleGroups.length > 1)}
							<div class="style-control-group-heading">
								<span>{getStyleUiCopy(group.label)}</span>
							</div>
						{/if}
						<div class="style-control-list">
							{#each group.styles as style (style.id)}
								<StyleComponent
									{style}
									target={custom ? undefined : target}
									descriptionId={custom && style.id === 'text' ? 'custom-text' : undefined}
									showControl
									disabled={isStyleDisabled(category, style)}
									applyValueSimple={(value) => (style.value = value as typeof style.value)}
								/>
							{/each}
						</div>
					</div>{/snippet}
				{#if split}{@const key = group.label ?? category.id}
					<details bind:open={expanded[key]}>
						<summary
							><span class="material-icons-outlined text-accent text-[16px]!"
								>{expanded[key] ? 'expand_more' : 'chevron_right'}</span
							>{group.label === 'groupBasics'
								? quran
									? $studioLabels.quranTab()
									: $studioLabels.reading()
								: group.label
									? getStyleUiCopy(group.label)
									: getStyleName(
											category.id,
											$LL
										)}{#if !expanded[key] && !globalState.selectedStyleSubtitles.length}<span
									class="ms-auto truncate text-xs text-secondary font-normal"
									>{group.styles
										.filter((style) =>
											[
												'font-family',
												'font-size',
												'word-spacing',
												'letter-spacing',
												'line-height',
												'riwayah',
												'mushaf-style'
											].includes(style.id)
										)
										.map((style) => style.value)
										.join(' · ')}</span
								>{/if}</summary
						>{#if expanded[key]}{@render controls()}{/if}
					</details>{:else}{@render controls()}{/if}
			{/each}
		</div>

		{#if category.id === 'general' && showHifz}
			<div class="mt-2 flex items-center justify-between gap-3 border-t border-color pt-2">
				<div class="min-w-0">
					<p class="text-sm font-medium text-primary">{$LL.style.hifzMode()}</p>
					<p class="mt-0.5 text-xs leading-relaxed text-secondary">
						{$LL.style.createMemorizationVideos()}
					</p>
				</div>
				<button
					type="button"
					class="btn shrink-0 px-2 py-1.5 text-xs"
					onclick={() => void ModalManager.hifzRepetitionModal()}
				>
					{$LL.style.enableHifzMode()}
				</button>
			</div>
		{/if}{/if}
</div>

<style>
	summary {
		display: flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
		padding: 13px 0;
		font-size: 13px;
		font-weight: 600;
	}
	summary:hover {
		color: var(--accent-primary);
	}
	.style-category-heading .section-title {
		display: flex;
		justify-content: flex-start;
		background: none;
		padding: 0;
		color: var(--text-primary);
		align-items: center;
		text-align: start;
		gap: 4px;
		flex: 1;
		min-width: 0;
	}
	.section-title:disabled {
		cursor: default;
	}

	.style-category-block {
		border: 1px solid color-mix(in srgb, var(--border-color) 78%, transparent);
		border-radius: 0.75rem;
		padding: 0.65rem 0.7rem 0.2rem;
		background: color-mix(in srgb, var(--bg-secondary) 62%, transparent);
		transition:
			border-color 200ms ease,
			background 200ms ease;
	}
	.style-category-block-collapsed {
		padding-bottom: 0.65rem;
	}
	.style-category-block-collapsed .style-category-heading {
		margin-bottom: 0;
		padding-bottom: 0;
		border-bottom: 0;
	}
	.style-category-block-collapsed .style-control-groups {
		display: none;
	}
	.style-category-heading {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.1rem;
		padding: 0 0.05rem 0.55rem;
		border-bottom: 1px solid color-mix(in srgb, var(--border-color) 65%, transparent);
	}
	.style-category-heading h4 {
		min-width: 0;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--text-primary);
	}
	.style-category-header-control {
		margin-inline-start: auto;
	}
	.style-control-list,
	.style-control-groups {
		display: flex;
		flex-direction: column;
	}
	.style-control-groups {
		gap: 0.35rem;
	}
	.style-control-group-heading {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.45rem 0.15rem 0.1rem;
		color: var(--text-thirdly);
		font-size: 0.625rem;
		font-weight: 700;
		letter-spacing: 0.065em;
		text-transform: uppercase;
	}
	.style-control-group-heading::after {
		content: '';
		min-width: 1rem;
		height: 1px;
		flex: 1;
		background: color-mix(in srgb, var(--border-color) 45%, transparent);
	}
	.style-inline-hint {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0 0 0.5rem;
		padding: 0.45rem 0.5rem;
		border: 1px solid rgb(56 189 248 / 30%);
		border-radius: 0.5rem;
		background: rgb(14 165 233 / 8%);
		color: var(--text-secondary);
		font-size: 0.7rem;
		line-height: 1.35;
	}
	.style-inline-hint-warning {
		border-color: rgb(251 191 36 / 35%);
		background: rgb(245 158 11 / 9%);
		color: var(--text-primary);
	}
</style>
