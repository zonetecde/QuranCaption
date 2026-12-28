<script lang="ts">
	import InspectorHeading from '../../InspectorHeading.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { studioLabels } from './studioLabels';
	import { styleLabelId } from './styleDependencies';
	import type { Category, Style } from '$lib/classes/styles';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import OverlayPanel from './OverlayPanel.svelte';
	import StyleComponent from './Style.svelte';
	import type { StyleControlGroup, StyleUiCopyKey } from './styleEditorTypes';

	let {
		category,
		compactSections = false,
		addingZone = $bindable(false),
		visibleStyles,
		styleGroups,
		headerStyle,
		target,
		searchActive,
		mushafFontLocked,
		openMushaf,
		quran = false,
		isStyleDisabled,
		getStyleUiCopy
	}: {
		category: Category;
		compactSections?: boolean;
		addingZone?: boolean;
		visibleStyles: Style[];
		styleGroups: StyleControlGroup[];
		headerStyle?: Style;
		target: string;
		searchActive: boolean;
		mushafFontLocked: boolean;
		openMushaf: () => void;
		quran?: boolean;
		isStyleDisabled: (category: Category, style: Style) => boolean;
		getStyleUiCopy: (key: StyleUiCopyKey) => string;
	} = $props();
	const custom = $derived(target.startsWith('custom:'));
	const split = $derived(
		compactSections &&
			!searchActive &&
			(category.id === 'text' ||
				category.id === 'custom-css' ||
				(category.id === 'general' && target !== 'global'))
	);
	let expanded = $state<Record<string, boolean>>({
		groupTypography: true,
		groupSpacing: true,
		groupBasics: true,
		groupVerseNumber: true
	});
	let folded = $state<boolean>();
	const extras = ['overlay-blur', 'overlay-custom-css'];
	const zones = $derived(
		category.id === 'overlay' &&
			(!searchActive || visibleStyles.some((s) => s.id === 'overlay-zones'))
	);
	$effect(() => {
		const key = inspector.keyframe;
		if (!key) return;
		const group = styleGroups.find((g) => g.styles.some((s) => s.id === (key.parent ?? key.id)));
		if (group) {
			folded = false;
			if (zones)
				expanded[extras.includes(key.id) ? key.id : 'firstZone'] = key.id !== 'overlay-zones';
			expanded[group.label ?? category.id] = true;
		}
	});
	const collapsible = $derived(
		(!display.compact || ['video-frame', 'audio-visualizer'].includes(category.id)) && !searchActive
	);
	const closed = $derived(
		!split &&
			collapsible &&
			(folded ??
				(compactSections &&
					category.id !== 'general' &&
					!custom &&
					category.ui?.panel.id !== 'on-screen' &&
					category.ui?.panel.id !== 'overlay'))
	);
</script>

<div
	class="style-category-block"
	class:style-category-block-collapsed={!!headerStyle && visibleStyles.length === 0}
	data-category={category.id}
>
	{#snippet toggle()}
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
	{/snippet}
	{#if !split && !zones}<div class="style-category-heading">
			<InspectorHeading
				title={category.id === 'effects'
					? $studioLabels.filters()
					: getStyleName(
							styleLabelId(category.id, globalState.currentProject?.kind === 'speech'),
							$LL
						) || category.name}
				expanded={!closed}
				disabled={!collapsible}
				icon={category.icon}
				onclick={() => (folded = !closed)}
			/>

			{@render toggle()}
		</div>
	{/if}{#if !closed}
		{#if zones && headerStyle}
			<OverlayPanel
				bind:gallery={addingZone}
				{toggle}
				disabled={isStyleDisabled(category, headerStyle)}
			/>
		{/if}
		{#if zones && !searchActive && !addingZone}
			{#snippet control(style: Style)}
				<StyleComponent
					{style}
					{target}
					showControl
					disabled={isStyleDisabled(category, style)}
					applyValueSimple={(value) => (style.value = value as typeof style.value)}
				/>
			{/snippet}
			{#each visibleStyles.filter((s) => extras.includes(s.id)) as style (style.id)}
				<details bind:open={expanded[style.id]}>
					<InspectorHeading title={getStyleName(style.id, $LL)} />
					{#if expanded[style.id]}{@render control(style)}{/if}
				</details>
			{/each}
			{#if visibleStyles.length > 1}
				<details bind:open={expanded.firstZone}>
					<InspectorHeading title={$studioLabels.firstZone()} />
					{#if expanded.firstZone}
						<div class="style-control-list">
							{#each visibleStyles.filter((s) => s.id !== 'overlay-zones' && !extras.includes(s.id)) as style (style.id)}
								{@render control(style)}
							{/each}
						</div>
					{/if}
				</details>
			{/if}
		{/if}
	{/if}
	{#if !closed && (!zones || (searchActive && !addingZone))}
		<div class="style-control-groups">
			{#each styleGroups as group (group.label ?? group.styles.map((style) => style.id).join(':'))}
				{@const nameToggle =
					group.label === 'groupArabicCalligraphy' || group.label === 'groupLatinText'
						? group.styles[0]
						: undefined}
				{#snippet controls()}<div class="style-control-group">
						{#if group.label && !split && (nameToggle || !compactSections || styleGroups.length > 1)}
							<div class="style-control-group-heading">
								<span
									>{category.id === 'reciter-name' && group.label === 'groupArabicCalligraphy'
										? $LL.editor.arabic()
										: getStyleUiCopy(group.label)}</span
								>
								{#if nameToggle}
									<div class="ms-auto" data-style={nameToggle.id}>
										<StyleComponent
											style={nameToggle}
											{target}
											headerControl
											disabled={isStyleDisabled(category, nameToggle)}
											applyValueSimple={(value) => (nameToggle.value = value)}
										/>
									</div>
								{/if}
							</div>
						{/if}
						<div class="style-control-list">
							{#each nameToggle ? group.styles.slice(1) : group.styles.filter((s) => s.id !== 'overlay-zones') as style (style.id)}
								<StyleComponent
									{style}
									target={custom ? undefined : target}
									customLayer={custom ? target : undefined}
									descriptionId={custom && style.id === 'text' ? 'custom-text' : undefined}
									showControl
									disabled={isStyleDisabled(category, style)}
									applyValueSimple={(value) => (style.value = value as typeof style.value)}
								/>
								{#if category.id === 'text' && style.id === 'font-family' && mushafFontLocked}
									<div class="style-inline-hint">
										<span class="material-icons-outlined text-sm" aria-hidden="true">lock</span>
										<p>
											{getStyleUiCopy('fontControlledByMushaf')}
											<button
												type="button"
												class="block text-start text-accent-primary underline underline-offset-2"
												onclick={openMushaf}>{$LL.style.changeMushaf()}</button
											>
										</p>
									</div>
								{/if}
							{/each}
						</div>
					</div>{/snippet}
				{#if split}{@const key = group.label ?? category.id}
					<details
						open={expanded[key]}
						ontoggle={(event) => {
							// Le navigateur peut livrer le changement après la fermeture du panneau.
							if (event.currentTarget.isConnected) expanded[key] = event.currentTarget.open;
						}}
					>
						<InspectorHeading
							title={group.label === 'groupBasics'
								? quran
									? $studioLabels.quranTab()
									: $studioLabels.reading()
								: group.label
									? getStyleUiCopy(group.label)
									: getStyleName(category.id, $LL)}
						>
							{#if !expanded[key] && !globalState.selectedStyleSubtitles.length}<span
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
										.map((style) =>
											style.id === 'font-size'
												? style.value + '\u00a0px'
												: typeof style.value === 'number'
													? getStyleName(style.id, $LL) +
														'\u00a0' +
														style.value.toLocaleString($locale)
													: style.value
										)
										.join('\u2003')}</span
								>{/if}
						</InspectorHeading>
						{#if expanded[key]}{@render controls()}{/if}
					</details>{:else}{@render controls()}{/if}
			{/each}
		</div>
	{/if}
</div>

<style>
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
	.style-control-group-heading:not(:has([data-style]))::after {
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
</style>
