<script lang="ts">
	import { fade } from 'svelte/transition';
	import AddTranslationModal from './modal/AddTranslationModal.svelte';
	import TranslationInlineStylePanel from './TranslationInlineStylePanel.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { MediaQuery } from 'svelte/reactivity';
	import TranslationsEditorSettings from './leftPanel/TranslationsEditorSettings.svelte';
	import Workspace from './workspace/Workspace.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { PROJECT_EDITOR_PANEL_WIDTHS } from '$lib/constants/projectEditor';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

	import type { Edition } from '$lib/classes/translations/Edition';
	import SpeechSettings from '../speechTranslations/leftPanel/TranslationsEditorSettings.svelte';
	import SpeechWorkspace from '../speechTranslations/workspace/Workspace.svelte';
	import AddLanguage from '../speechTranslations/modal/AddTranslationModal.svelte';
	import AskIAModal from '../speechTranslations/modal/AskIAModal.svelte';
	const speech = globalState.currentProject!.kind === 'speech';
	const EditorWorkspace = speech ? SpeechWorkspace : Workspace;
	const AddModal = speech ? AddLanguage : AddTranslationModal;
	let aiTranslationEdition = $state<Edition | null>(null);
	let addTranslationModalVisibility = $state(false);
	const pinnedStyles = new MediaQuery('(width >= 96rem)');
	let panel = $state<'settings' | 'styles' | null>(null);
	const drawer = $derived(
		panel === 'settings' ? display.compact : panel === 'styles' && !pinnedStyles.current
	);
	let textSize = $state(0);
	const visibleEditions = $derived(
		globalState.getProjectTranslation.addedTranslationEditions.filter(
			(edition) => edition.showInTranslationsEditor
		)
	);
	const progress = $derived(
		visibleEditions.length === 1
			? Math.round(
					globalState.currentProject!.detail.translations[visibleEditions[0].name]?.percentage ?? 0
				)
			: null
	);

	/** Ferme le volet au-dessus du texte sans remonter l'éditeur. @returns {void} */
	function closeDrawer(): void {
		panel = null;
	}

	/**
	 * Masque l'aide contextuelle des traductions pour le projet courant.
	 * @returns {void}
	 */
	function dismissTranslationGuide(): void {
		ProjectHistoryManager.track('dismiss translation guide', () => {
			globalState.currentProject!.projectEditorState.translationGuideDismissed = true;
		});
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape' && drawer && !document.querySelector('.modal-wrapper'))
			closeDrawer();
	}}
/>

{#snippet drawerHeader(title: string)}
	<div class="flex shrink-0 items-center justify-between bg-secondary ps-4 border-b border-color">
		<strong class="text-sm text-primary">{title}</strong>
		<button
			class="material-icons size-11"
			type="button"
			aria-label={$LL.common.close()}
			onclick={closeDrawer}>close</button
		>
	</div>
{/snippet}

<div class="relative flex-grow w-full max-w-full flex overflow-hidden h-full min-h-0">
	<!-- La lecture d'un verset requiert une surface mesurable pour le lecteur natif. -->
	<div class="audio-player invisible absolute inset-0 pointer-events-none overflow-hidden" inert>
		<VideoPreview showControls={false} />
	</div>
	{#if drawer}
		<button
			type="button"
			class="absolute inset-0 z-30 bg-black/45"
			use:androidBackButton={closeDrawer}
			aria-label={$LL.common.close()}
			onclick={closeDrawer}
		></button>
	{/if}
	<section
		class:drawer={drawer && panel === 'settings'}
		class="start-0 max-lg:hidden flex-shrink-0 divide-y-2 divide-color h-full min-h-0 max-h-full overflow-hidden flex flex-col"
		style={`width: ${globalState.settings!.persistentUiState.projectEditorLayout.translationsEditorLeftPanelWidth}px;`}
	>
		{#if drawer && panel === 'settings'}{@render drawerHeader($LL.editor.translations())}{/if}
		{#if speech}
			<SpeechSettings
				setAddTranslationModalVisibility={(visible: boolean) =>
					(addTranslationModalVisibility = visible)}
				setAiTranslationEdition={(edition: Edition) => {
					panel = null;
					aiTranslationEdition = edition;
				}}
			/>
		{:else}
			<TranslationsEditorSettings
				setAddTranslationModalVisibility={(visible: boolean) =>
					(addTranslationModalVisibility = visible)}
			/>
		{/if}
	</section>
	<DiviseurRedimensionnable
		orientation="vertical"
		bind:value={
			globalState.settings!.persistentUiState.projectEditorLayout.translationsEditorLeftPanelWidth
		}
		min={PROJECT_EDITOR_PANEL_WIDTHS.translationsLeft.min}
		max={PROJECT_EDITOR_PANEL_WIDTHS.translationsLeft.max}
		class="max-lg:hidden"
		dataTestId="translations-left-panel-resizer"
	/>
	<section class="flex-1 min-w-0 flex flex-row max-h-full min-h-0">
		<section
			class="w-full min-w-0 flex flex-col min-h-0"
			inert={drawer}
			style:--reading-scale={display.compact ? 1 + textSize * 0.125 : 1}
		>
			{#if display.compact}
				<nav
					class="flex shrink-0 items-center justify-between bg-secondary text-primary border-b border-color"
				>
					<button
						class="material-icons size-11"
						type="button"
						aria-label={$LL.editor.translations()}
						onclick={() => (panel = 'settings')}>tune</button
					>
					<button
						class="material-icons size-11"
						type="button"
						aria-label={$LL.translations.addTranslation()}
						onclick={() => (addTranslationModalVisibility = true)}>add</button
					>
					{#if progress !== null}
						<progress
							class="w-12 min-w-0 accent-[var(--accent-primary)]"
							max="100"
							value={progress}
							aria-label={$LL.editor.reviewProgress({ progress })}
						></progress>
						<span class="text-xs tabular-nums">{progress}%</span>
					{/if}
					<button
						class="material-icons size-11 disabled:opacity-40"
						type="button"
						aria-label={$LL.editor.zoomOut()}
						disabled={textSize <= -1}
						onclick={() => textSize--}>text_decrease</button
					>
					<button
						class="material-icons size-11 disabled:opacity-40"
						type="button"
						aria-label={$LL.editor.zoomIn()}
						disabled={textSize >= 4}
						onclick={() => textSize++}>text_increase</button
					>
					<button
						class="material-icons size-11"
						type="button"
						aria-label={$LL.editor.wordStyles()}
						class:text-accent-primary={globalState.getTranslationsState.isInlineStyleMode ||
							globalState.getTranslationsState.isTranslationWbwMappingMode}
						onclick={() => (panel = 'styles')}>brush</button
					>
				</nav>
			{/if}
			{#if !speech && globalState.settings?.persistentUiState.showFirstVideoGuide !== false && globalState.getProjectTranslation.addedTranslationEditions.length > 0 && !globalState.currentProject!.projectEditorState.translationGuideDismissed}
				<div class="translation-context-guide">
					<div class="translation-guide-icon" aria-hidden="true">
						<span class="material-icons-outlined">drag_indicator</span>
					</div>
					<div class="min-w-0 flex-1">
						<h2>{$LL.editor.translationGuideTitle()}</h2>
						<p>{$LL.editor.translationGuideDescription()}</p>
					</div>
					<button type="button" aria-label={$LL.common.close()} onclick={dismissTranslationGuide}>
						<span class="material-icons">close</span>
					</button>
				</div>
			{/if}
			<EditorWorkspace
				setAddTranslationModalVisibility={(visible: boolean) =>
					(addTranslationModalVisibility = visible)}
			/>
		</section>
	</section>

	<DiviseurRedimensionnable
		orientation="vertical"
		bind:value={
			globalState.settings!.persistentUiState.projectEditorLayout.translationsEditorRightPanelWidth
		}
		min={PROJECT_EDITOR_PANEL_WIDTHS.translationsRight.min}
		max={PROJECT_EDITOR_PANEL_WIDTHS.translationsRight.max}
		reverse
		class="hidden 2xl:block"
		dataTestId="translations-right-panel-resizer"
	/>
	<section
		class:drawer={drawer && panel === 'styles'}
		class="end-0 hidden 2xl:flex flex-shrink-0 h-full min-h-0 max-h-full overflow-hidden flex-col border-s border-color border-t ms-1 rounded-lg bg-secondary"
		style={`width: ${globalState.settings!.persistentUiState.projectEditorLayout.translationsEditorRightPanelWidth}px;`}
	>
		{#if drawer && panel === 'styles'}{@render drawerHeader($LL.editor.wordStyles())}{/if}
		<TranslationInlineStylePanel />
	</section>

	<button
		class="hidden lg:flex 2xl:hidden absolute end-0 top-0 z-20 size-9 items-center justify-center rounded-s-md border border-color bg-secondary text-primary"
		type="button"
		onclick={() => (panel = 'styles')}
		aria-label={$LL.editor.wordStyles()}
		title={$LL.editor.wordStyles()}
	>
		<span class="material-icons">tune</span>
	</button>
</div>

{#if addTranslationModalVisibility}
	<div class="modal-wrapper" transition:fade>
		<AddModal close={() => (addTranslationModalVisibility = false)} />
	</div>
{/if}

{#if aiTranslationEdition}
	<div class="modal-wrapper" transition:fade>
		<AskIAModal edition={aiTranslationEdition} close={() => (aiTranslationEdition = null)} />
	</div>
{/if}

<style>
	.audio-player {
		width: 5rem;
		height: 7rem;
	}
	.audio-player :global(#video-preview-section) {
		height: 100%;
	}

	.drawer {
		position: absolute;
		top: 0;
		z-index: 31;
		display: flex;
		width: min(94%, 24rem) !important;
		background: var(--bg-secondary);
	}
	@media (width < 64rem) {
		.translation-context-guide {
			max-height: 22%;
			overflow: auto;
			padding: 0.4rem;
		}
	}

	.translation-context-guide {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		gap: 0.7rem;
		border-bottom: 1px solid color-mix(in srgb, var(--accent-primary) 35%, var(--border-color));
		padding: 0.65rem 0.8rem;
		background: color-mix(in srgb, var(--accent-primary) 8%, var(--bg-secondary));
	}
	.translation-guide-icon {
		display: flex;
		height: 2.2rem;
		width: 2.2rem;
		align-items: center;
		justify-content: center;
		border-radius: 0.65rem;
		background: color-mix(in srgb, var(--accent-primary) 15%, transparent);
		color: var(--accent-primary);
	}
	.translation-context-guide h2 {
		color: var(--text-primary);
		font-size: 0.75rem;
		font-weight: 700;
	}
	.translation-context-guide p {
		margin-top: 0.1rem;
		color: var(--text-secondary);
		font-size: 0.65rem;
		line-height: 1.35;
	}
	.translation-context-guide button {
		display: flex;
		height: 1.9rem;
		width: 1.9rem;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		border-radius: 9999px;
		color: var(--text-secondary);
	}
	.translation-context-guide button:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.translation-context-guide button .material-icons {
		font-size: 1rem;
	}
</style>
