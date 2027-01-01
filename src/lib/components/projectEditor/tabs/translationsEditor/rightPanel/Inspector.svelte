<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { panelContext, rememberScroll } from '../../../panelContext.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import InspectorTabs from '../../InspectorTabs.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { WBW_TRANSLATION_LANGUAGES } from '$lib/services/translations/WbwTranslationService';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { Navigation } from '../navigation.svelte';
	import { desk } from '../../subtitlesEditor/desk';
	import { labels } from '../labels';
	import ToolAction from '../../ToolAction.svelte';
	import EditionViewer from './EditionViewer.svelte';

	let {
		nav,
		add,
		ai,
		close,
		canCenter,
		tools = $bindable(false),
		sizes = $bindable()
	}: {
		nav: Navigation;
		add: () => void;
		ai: (edition?: Edition) => void;
		close: () => void;
		canCenter: boolean;
		tools: boolean;
		sizes: number[];
	} = $props();
	let fetchOnly = $state(false);
	$effect(() => {
		if (globalState.uiState.searchPanel === 'tools') fetchOnly = false;
	});
	const editions = $derived(nav.catalog.addedTranslationEditions);
	const editor = $derived(nav.editor);
	const reading = $derived(panelContext(nav.project, 'translation-reading'));
</script>

<div class="inspector">
	<InspectorTabs
		bind:tools
		compact={display.compact}
		{close}
		label={$labels.editions()}
		icon="Languages"
		openTools={() => (fetchOnly = false)}
	/>
	{#key tools}
		<div
			class="body"
			use:rememberScroll={panelContext(
				nav.project,
				fetchOnly && tools
					? 'translation-fetch'
					: tools
						? 'translation-tools'
						: 'translation-editions'
			)}
		>
			{#if !tools || fetchOnly}
				<section>
					{#if tools}<button data-panel-back class="back" onclick={() => (fetchOnly = false)}
							><Icon name="ChevronLeft" />{$desk.tools()}</button
						>{/if}
					<strong class="flex justify-between"
						>{tools ? $LL.editor.fetchTranslations() : $labels.project()}<small
							>{editions.length}</small
						></strong
					>
					<div>
						{#each editions as edition (edition.name)}
							<EditionViewer {nav} {edition} {ai} fetchOnly={tools} />
						{/each}
					</div>
					{#if !tools}<button class="add" onclick={add}
							><Icon name="Plus" />{$LL.translations.addTranslation()}</button
						>{/if}
				</section>
			{:else}
				<section class="group">
					<h3>{$labels.ai()}</h3>
					{#if !editions.length}<button class="add" onclick={add}
							><Icon name="Plus" />{$LL.translations.addTranslation()}</button
						>{/if}
					<ToolAction
						icon="WandSparkles"
						title={nav.speech ? $LL.translations.translateVideoWithAi() : $labels.trim()}
						hint={$labels.trimHint()}
						run={() => ai()}
						disabled={!editions.length}
					/>
					{#if !nav.speech}
						<ToolAction
							icon="FolderOpen"
							title={$LL.editor.fetchButton()}
							hint={$LL.editor.fetchTranslations()}
							run={() => (fetchOnly = true)}
							disabled={!editions.length}
						/>
					{/if}
				</section>
				<section class="group">
					<h3>{$desk.check()}</h3>
					<ToolAction
						icon="ListChecks"
						title={$labels.review()}
						hint={nav.unfinished.size + ' ' + $LL.editor.toReview()}
						run={() => {
							nav.review();
							close();
						}}
						disabled={!nav.unfinished.size}
					/>
					{#if !nav.speech}
						<ToolAction
							icon="WandSparkles"
							title={$LL.editor.reviewTranslationsWithAi()}
							hint=""
							run={() => {
								close();
								void ModalManager.aiTranslationReviewModal();
							}}
							disabled={!editions.length}
						/>
					{/if}
				</section>
				{#if !nav.speech}
					<section class="group">
						<h3>{$labels.link()}</h3>
						<ToolAction
							icon="Link2"
							navigate={false}
							title={editor.isTranslationWbwMappingMode ? $labels.exit() : $labels.link()}
							hint={$labels.linkHint()}
							run={() => {
								editor.isTranslationWbwMappingMode = !editor.isTranslationWbwMappingMode;
								close();
							}}
							disabled={!nav.visible.length}
						/>
						<ToolAction
							icon="WandSparkles"
							title={$LL.editor.aiWbwTranslationAssistant()}
							hint=""
							run={() => {
								close();
								void ModalManager.aiWbwTranslationModal();
							}}
							disabled={!editions.length}
						/>
					</section>
				{/if}
			{/if}
			{#if !tools || !fetchOnly}
				<section>
					<button
						class="disclosure"
						aria-expanded={!reading.collapsed}
						onclick={() => (reading.collapsed = !reading.collapsed)}
						>{$labels.display()}<Icon
							name={reading.collapsed ? 'ChevronDown' : 'ChevronUp'}
						/></button
					>
					{#if !reading.collapsed}
						{#if editor.focus && !nav.speech}
							<div use:choiceKeys class="focus-mode" role="group" aria-label={$labels.focus()}>
								<button
									aria-pressed={editor.focusByVerse}
									onclick={() => (editor.focusByVerse = true)}>{$labels.byVerse()}</button
								>
								<button
									aria-pressed={!editor.focusByVerse}
									onclick={() => (editor.focusByVerse = false)}>{$labels.bySubtitle()}</button
								>
							</div>
						{/if}
						{#if canCenter}
							<label
								>{$labels.centerText()}<input
									type="checkbox"
									bind:checked={editor.centerText}
								/></label
							>
						{/if}
						<label
							>{$labels.meanings()}<input
								type="checkbox"
								bind:checked={editor.showMeanings}
							/></label
						>
						{#if !nav.speech || editor.showMeanings}
							<label for="wbw-translation-language">{$LL.editor.wbwHelperLanguage()}</label>
							<Select
								id="wbw-translation-language"
								value={globalState.settings!.persistentUiState.wbwTranslationLanguage}
								onChange={(value) => {
									globalState.settings!.persistentUiState.wbwTranslationLanguage = value;
									void Settings.save();
								}}
								options={WBW_TRANSLATION_LANGUAGES.map((language) => ({
									value: language.code,
									label: language.label
								}))}
							/>
						{/if}
						<label
							>{$labels.play()}<input
								type="checkbox"
								bind:checked={editor.playOnSelection}
							/></label
						>
						{#each nav.speech ? [$LL.editor.normalText()] : [$LL.editor.arabic(), $LL.editor.translation()] as label, i}
							<div
								class="size-control flex items-center justify-between"
								role="group"
								aria-label={label}
							>
								<span class="text-secondary">{label}</span>
								<div class="flex items-center">
									<button
										aria-label={$LL.editor.zoomOut()}
										disabled={sizes[i] <= -1}
										onclick={() => sizes[i]--}><Icon name="Minus" /></button
									>
									<span class="w-14 text-center tabular-nums">{100 + sizes[i] * 12.5}%</span>
									<button
										aria-label={$LL.editor.zoomIn()}
										disabled={sizes[i] >= 4}
										onclick={() => sizes[i]++}><Icon name="Plus" /></button
									>
								</div>
							</div>
						{/each}
					{/if}
				</section>
			{/if}
		</div>
	{/key}
</div>

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--bg-secondary);
		font-size: 13px;
		color: var(--text-primary);
	}
	button {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	button {
		cursor: pointer;
		justify-content: center;
		min-height: 32px;
		padding: 4px 6px;
		border-radius: 6px;
		color: var(--text-secondary);
	}
	button:hover:not(:disabled) {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.42;
	}

	.body {
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}
	section {
		padding: 14px 16px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		border-bottom: 1px solid var(--border-color);
	}
	strong {
		font-size: 13px;
	}
	small,
	label {
		font-size: 12px;
		color: var(--text-secondary);
		line-height: 1.55;
	}
	small,
	label {
		display: block;
	}
	.group {
		padding: 17px 20px;
		gap: 0;
	}
	.back {
		justify-self: start;
		color: var(--accent-primary);
	}

	button.disclosure {
		justify-content: space-between;
		padding-inline: 0;
	}
	h3,
	.disclosure {
		text-transform: uppercase;
		letter-spacing: 1px;
		font-size: 11px;
		font-weight: 650;
		color: var(--text-secondary);
	}
	label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 13px;
		min-height: 26px;
	}

	.focus-mode {
		display: grid;
		grid-template-columns: 1fr 1fr;
		background: var(--bg-primary);
		padding: 3px;
		border-radius: 8px;
	}
	.focus-mode button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, currentColor 20%, transparent);
		font-weight: 600;
	}
	.add {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}
	input {
		appearance: none;
		border-radius: 12px !important;
		background: var(--border-color);
		position: relative;
		min-width: 30px;
		cursor: pointer;
		border: none !important;
		box-shadow: none !important;
		background-image: none !important;
	}
	input::after {
		content: '';
		position: absolute;
		inset-block-start: 2px;
		inset-inline-start: 2px;
		width: 12px;
		height: 12px;
		background: var(--text-primary);
		border-radius: 50%;
		transition: inset-inline-start 0.15s;
	}
	input:checked {
		background: var(--accent-primary);
	}
	input:checked::after {
		inset-inline-start: 16px;
		background: var(--text-primary);
	}
	input {
		accent-color: var(--accent-primary);
		width: 30px;
		height: 16px;
	}
	@media (max-width: 1023px), (pointer: coarse) {
		button,
		label {
			min-height: 40px;
		}
	}
</style>
