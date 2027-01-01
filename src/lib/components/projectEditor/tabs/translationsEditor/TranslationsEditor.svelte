<script lang="ts">
	import { tick } from 'svelte';
	import { panelContext } from '../../panelContext.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { workspaceWidths } from '$lib/constants/projectEditor';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import toast from 'svelte-5-french-toast';
	import CollapsedPanel from '../../CollapsedPanel.svelte';
	import AddTranslationModal from './modal/AddTranslationModal.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { display } from '$lib/runes/display.svelte';
	import { panelSheet } from '../../panelSheet';
	import Icon from '$lib/components/shared/Icon.svelte';
	import List from './leftPanel/TranslationsEditorSettings.svelte';
	import Inspector from './rightPanel/Inspector.svelte';
	import Workspace from './workspace/Workspace.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Divider from '../../ResizableDivider.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import { navigation } from './navigation.svelte';
	import { labels } from './labels';

	const nav = navigation(globalState.currentProject!);
	const editor = nav.editor;
	// Un filtre de révision épuisé ne doit pas masquer les passages à la réouverture.
	if (nav.reviewing && !nav.unfinished.size && !nav.edition && !editor.searchQuery.trim())
		nav.filter();
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	let previousTop = 0;
	let readingWidth = $state(0);
	const canCenter = $derived(readingWidth > 580 && !nav.speech);
	let barHeight = $state(0);
	let preview = $state(false);
	let barHidden = $state(false);
	let showReviewNotice = $derived(nav.reviewing);
	const autoHide = $derived(!editor.focus && !!nav.current && nav.visible.length > 0);
	const reading = panelContext(nav.project, 'translation-reading');
	reading.sizes ??= display.compact ? [-1, -1] : [0, 0];
	let sizes = $state(reading.sizes);
	let adding = $state<number | null>(null),
		choosing = $state(false),
		tools = $state(false);
	let panel = $state<'list' | 'settings' | null>(null);
	const compact = $derived(display.compact);
	const aiTitle = $derived(nav.speech ? $LL.translations.translateVideoWithAi() : $labels.trim());
	$effect(() => {
		if (!compact) panel = null;
	});
	/** @returns {void} Ferme le volet mobile. */
	function close(): void {
		panel = null;
	}
	/** @returns {void} Ouvre le catalogue du projet. */
	function add(): void {
		const lock = translationLock(nav.project, []);
		if (lock) {
			toast.error(lock);
			return;
		}
		close();
		adding = nav.catalog.addedTranslationEditions.length;
	}
	/** @returns {void} Retrouve la vue conservée pendant la consultation. */
	function finishAdding() {
		adding = null;
	}
	/** @param {Event} event Défilement de la zone de lecture. @returns {void} */
	function scrollWorkspace(event: Event): void {
		const pane = event.target;
		if (!(pane instanceof HTMLElement) || pane.parentElement?.id !== 'translations-workspace')
			return;
		const top = pane.scrollTop;
		if (top <= 0 || top < previousTop) barHidden = false;
		else if (top > previousTop && top > barHeight) barHidden = true;
		previousTop = top;
	}
	/** @param {number} id Sous-titre choisi. @returns {void} */
	function go(id: number): void {
		close();
		nav.jump(id);
		if (compact)
			void tick().then(() => {
				if (nav.project === globalState.currentProject && nav.current?.clip.id === id && !panel)
					document
						.querySelector<HTMLElement>('[data-translation-clip-id="' + id + '"]')
						?.focus({ preventScroll: true });
			});
	}
	/** @param {Edition} [edition] Cible explicite de la configuration IA. @returns {void} */
	function ai(edition?: Edition): void {
		close();
		const editions = nav.catalog.addedTranslationEditions;
		if (!editions.length) {
			add();
			return;
		}
		if (!edition && editions.length > 1) {
			choosing = true;
			return;
		}
		const target = edition ?? editions[0];
		const lock = translationLock(nav.project, [target.name]);
		if (lock) {
			toast.error(lock);
			return;
		}
		choosing = false;
		void ModalManager.askTranslationModal(target, nav);
	}
	/** @returns {void} Ouvre les éditions ou affiche le panneau masqué. */
	function settings(): void {
		if (compact) panel = 'settings';
		else editor.hideSettings = false;
		tools = false;
	}

	$effect(() => {
		const panelRequest = globalState.uiState.searchPanel;
		if (panelRequest === 'settings' || panelRequest === 'tools' || panelRequest === 'list') {
			tools = panelRequest === 'tools';
			if (compact) panel = panelRequest === 'list' ? 'list' : 'settings';
		}
	});
</script>

{#snippet list()}<List {nav} {go} {close} />{/snippet}
{#snippet inspector()}<Inspector
		{canCenter}
		{nav}
		{add}
		{ai}
		bind:tools
		bind:sizes
		{close}
	/>{/snippet}
<!-- Sur mobile, isoler les volets les placerait sous la barre de navigation. -->
<div
	class="translation-desk"
	class:isolate={!compact || (!panel && !choosing)}
	inert={adding !== null}
	style:display={adding !== null && !compact ? 'none' : undefined}
>
	<div class="audio-player invisible absolute inset-0 pointer-events-none overflow-hidden" inert>
		<VideoPreview showControls={false} />
	</div>
	{#if !compact && !editor.hideList}
		<aside class="panel-start" style:width={grid.left + 'px'}>{@render list()}</aside>
		<Divider
			orientation="vertical"
			onMinimize={() => (editor.hideList = true)}
			bind:value={() => grid.left, (value) => grid.setLeft(value)}
			min={220}
			max={grid.leftMax}
			dataTestId="translations-left-panel-resizer"
		/>
	{:else if !compact}
		<CollapsedPanel
			icon="subtitles"
			label={$LL.editor.subtitles()}
			onclick={() => (editor.hideList = false)}
		/>
	{/if}
	<main
		bind:clientWidth={readingWidth}
		style:--bar-space={autoHide ? barHeight + 'px' : '0px'}
		class:centered={canCenter && editor.centerText}
		onscrollcapture={scrollWorkspace}
		inert={!!panel}
		style:--reading-scale={1 + sizes[0] * 0.125}
		style:--translation-scale={1 + sizes[1] * 0.125}
	>
		<nav
			class:compact
			class:speechBar={nav.speech}
			bind:offsetHeight={barHeight}
			class:retracted={autoHide && barHidden}
			onfocusin={() => (barHidden = false)}
		>
			{#if compact}
				<div class="shortcuts">
					<button class="side" aria-haspopup="dialog" onclick={() => (panel = 'list')}
						><Icon name="Subtitles" size={18} />{$LL.editor.subtitles()}</button
					>
					<button class="side" aria-haspopup="dialog" onclick={settings}
						><Icon name="Languages" size={18} />{$labels.editions()}</button
					>
					<button
						class="side"
						aria-haspopup="dialog"
						onclick={() => {
							tools = true;
							panel = 'settings';
						}}><Icon name="Settings2" size={18} />{$LL.editor.captionDesk.tools()}</button
					>
				</div>
			{/if}
			<div class="modes" use:choiceKeys>
				<button
					aria-label={$labels.continuous()}
					title={$labels.continuous()}
					aria-pressed={!editor.focus}
					onclick={() => (editor.focus = false)}
					><Icon name="List" size={16} /><span>{$labels.continuous()}</span></button
				>
				<button
					aria-label={$labels.focus()}
					title={$labels.focus()}
					aria-pressed={editor.focus}
					onclick={() => (editor.focus = true)}
					><Icon name="Maximize" size={16} /><span>{$labels.focus()}</span></button
				>
			</div>
			{#if showReviewNotice && !nav.speech && nav.visible.length && nav.current}
				<div class="review-notice flex items-center justify-center">
					<span>
						{$labels.trimmingOnly()}
						<button
							onclick={() => {
								nav.edition = '';
								editor.searchQuery = '';
								nav.filter();
							}}>{$LL.editor.showAllSubtitles()}</button
						>
					</span>
					<button
						aria-label={$LL.common.dismiss()}
						title={$LL.common.dismiss()}
						onclick={() => (showReviewNotice = false)}><Icon name="X" size={15} /></button
					>
				</div>
			{/if}
			{#if nav.speech && nav.current && nav.visible.length}
				<button
					class="preview ms-auto"
					aria-pressed={preview}
					aria-label={preview ? $LL.common.edit() : $labels.preview()}
					title={preview ? $LL.common.edit() : $labels.preview()}
					onclick={() => (preview = !preview)}
					><Icon name="Eye" size={16} /><span
						>{preview ? $LL.common.edit() : $labels.preview()}</span
					></button
				>
			{/if}
			<button
				class="ai"
				class:pending={compact && !nav.speech && nav.unfinished.size > 0}
				class:ms-auto={!nav.speech || !nav.current || !nav.visible.length}
				class:speech={nav.speech}
				aria-label={aiTitle}
				title={aiTitle}
				onclick={() => ai()}><Icon name="WandSparkles" size={16} /><span>{aiTitle}</span></button
			>
		</nav>
		{#if editor.isTranslationWbwMappingMode && !nav.speech}
			<div class="banner" title={$LL.editor.translationWbwMappingDescription()}>
				<Icon name="Link2" />{$labels.link()}<button
					onclick={() => void ModalManager.aiWbwTranslationModal()}
					aria-label={$LL.editor.aiWbwTranslationAssistant()}><Icon name="WandSparkles" /></button
				><button class="ms-auto" onclick={() => (editor.isTranslationWbwMappingMode = false)}
					><Icon name="X" />{$labels.exit()}</button
				>
			</div>
		{:else if nav.checking || (nav.speech && nav.reviewing)}
			<div class="banner">
				{#if nav.checking}{$labels.issues()} <bdi>{nav.problems.size}</bdi>
					{$labels.withContext()}{:else}{$labels.review()}{/if}
				{nav.filtered.length}
				<button class="ms-auto" onclick={() => nav.filter()}
					><Icon name="X" />{$LL.common.all()}</button
				>
			</div>
		{/if}
		<Workspace
			{preview}
			{nav}
			{add}
			open={settings}
			covered={autoHide && !barHidden ? barHeight : 0}
		/>
	</main>
	{#if !compact && !editor.hideSettings}
		<Divider
			orientation="vertical"
			onMinimize={() => (editor.hideSettings = true)}
			bind:value={() => grid.right, (value) => grid.setRight(value)}
			min={250}
			max={grid.rightMax}
			reverse
			dataTestId="translations-right-panel-resizer"
		/>
		<aside class="panel-end" style:width={grid.right + 'px'}>
			{@render inspector()}
		</aside>
	{:else if !compact}
		<CollapsedPanel
			right
			icon="translate"
			label={$LL.editor.translations()}
			onclick={() => (editor.hideSettings = false)}
		/>
	{/if}
	{#if compact && panel}
		<div class="modal-wrapper" class:subtitle-list={isAndroid && panel === 'list'}>
			<button tabindex="-1" class="absolute inset-0" aria-label={$LL.common.close()} onclick={close}
			></button>
			<div
				class="drawer"
				role="dialog"
				aria-label={panel === 'list' ? $LL.editor.subtitles() : $LL.editor.translations()}
				use:panelSheet={close}
			>
				<div class="handle"></div>
				{#if panel === 'list'}{@render list()}{:else}{@render inspector()}{/if}
			</div>
		</div>
	{/if}
	{#if choosing}
		<div class="modal-wrapper bg-black/40">
			<button
				tabindex="-1"
				class="absolute inset-0"
				aria-label={$LL.common.close()}
				onclick={() => (choosing = false)}
			></button>
			<div
				class="modal-surface choose"
				role="dialog"
				aria-label={$labels.choose()}
				use:panelSheet={() => (choosing = false)}
			>
				<div class="-mx-5 -mt-5 mb-2">
					<ModalHeader
						title={aiTitle}
						icon="auto_awesome"
						subtitle={$labels.choose()}
						close={() => (choosing = false)}
					/>
				</div>
				{#each nav.catalog.addedTranslationEditions as e (e.name)}<button
						class="w-full text-start"
						onclick={() => ai(e)}><Icon name="Languages" />{e.language} {e.author || e.name}</button
					>{/each}
			</div>
		</div>
	{/if}
</div>
{#if adding !== null}<AddTranslationModal {nav} close={finishAdding} />{/if}

<style>
	:global(:is(.theme-polar-ice, .theme-desert-gold, .theme-vintage-paper, .theme-minimal-zen))
		.translation-desk {
		--translation-warning: var(--color-amber-800);
		--translation-done: var(--color-emerald-800);
	}
	.translation-desk {
		--translation-link: var(--color-purple-400);
		--translation-warning: var(--color-amber-400);
		--translation-done: var(--color-emerald-400);
		display: flex;
		width: 100%;
		height: 100%;
		min-height: 0;
		position: relative;
		overflow: hidden;
		background: var(--bg-primary);
		color: var(--text-primary);
	}
	/* L’espacement négatif de l’éditeur superpose les signes du texte coranique. */
	.translation-desk :global(.arabic),
	.translation-desk :global([dir='rtl']) {
		letter-spacing: normal;
	}
	@media (width < 64rem) {
		.translation-desk :global(.translation-style-flow) {
			row-gap: 2px;
		}
		.translation-desk :global(.translation-word) {
			min-height: 28px;
			padding-block: 2px;
		}
	}
	.audio-player {
		width: 5rem;
		height: 7rem;
	}
	.audio-player :global(#video-preview-section) {
		height: 100%;
	}
	aside {
		flex: none;
		max-width: 29%;
		min-height: 0;
		overflow: hidden;
	}
	main.centered {
		--source-align: center;
		--source-margin: -40px 90px 6px;
	}
	main {
		background: color-mix(in srgb, var(--bg-primary) 55%, var(--bg-secondary));
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
		container-type: inline-size;
	}
	nav,
	.modes,
	button,
	.banner {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: var(--ui-label);
	}
	nav {
		flex: none;
		background: var(--bg-secondary);
		min-height: var(--panel-header);
		padding: 6px 10px;
		border-bottom: 1px solid var(--border-color);
		/* La barre glisse au-dessus des passages sans redimensionner la liste virtuelle. */
		margin-bottom: calc(-1 * var(--bar-space));
	}
	nav,
	.banner {
		position: relative;
		z-index: 1;
		transition: transform 0.18s ease-out;
	}
	nav.retracted {
		transform: translateY(-100%);
	}
	nav:not(.retracted) + .banner {
		transform: translateY(var(--bar-space));
	}
	.review-notice {
		flex: 1;
		text-align: center;
		font-size: var(--ui-meta);
		color: var(--text-secondary);
	}
	.review-notice span button {
		display: inline;
		padding: 0;
		min-height: 0;
		font-size: inherit;
		color: var(--accent-primary);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.review-notice span button:hover {
		color: var(--text-primary);
		background: transparent;
	}
	@container (max-width: 860px) {
		nav {
			flex-wrap: wrap;
		}
		.review-notice {
			order: 1;
			flex-basis: 100%;
		}
	}
	button {
		padding: 5px 8px;
		min-height: 30px;
		color: var(--text-secondary);
		border-radius: var(--ui-radius);
		justify-content: center;
		transition: background 0.15s;
	}
	button:hover:not(.modal-wrapper > button) {
		background: var(--bg-accent);
	}
	.shortcuts {
		display: flex;
		flex: 1;
		max-width: 22rem;
		padding-inline-end: 6px;
		border-inline-end: 1px solid var(--border-color);
		margin-inline-end: 4px;
	}
	.shortcuts .side {
		flex: 1;
		flex-direction: column;
		gap: 3px;
		min-height: 44px;
		padding: 2px;
		font-size: 12px;
		line-height: 1.2;
		font-weight: 500;
		color: var(--text-primary);
	}
	.side :global(svg),
	.ai {
		color: var(--accent-primary);
	}
	.side:active {
		background: var(--bg-accent);
	}
	.modes {
		background: var(--bg-primary);
		padding: 3px;
		border-radius: 8px;
		gap: 2px;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 20%, transparent);
		font-weight: 600;
	}
	@media (width < 64rem) {
		.ai,
		.modes button[aria-pressed='true'] {
			color: var(--text-primary);
		}
		.modes button[aria-pressed='true'] {
			background: var(--bg-accent);
		}
	}
	.banner {
		flex-wrap: wrap;
		padding: 4px 12px;
		background: color-mix(in srgb, var(--translation-link) 14%, var(--bg-secondary));
	}
	.subtitle-list {
		background: rgb(0 0 0 / 28%);
	}
	.subtitle-list .handle {
		position: absolute;
		inset: 0 0 auto;
		height: 18px;
		touch-action: none;
	}
	.subtitle-list :global(.compact-sheet-grip::before) {
		background: var(--text-placeholder);
		width: 54px;
		height: 5px;
	}
	.subtitle-list :global(.list) {
		background: var(--bg-secondary);
	}
	.subtitle-list :global(.list header) {
		touch-action: pan-x;
	}
	.subtitle-list :global(.list .search) {
		background: var(--bg-primary);
	}
	.drawer,
	.choose {
		position: relative;
		background: var(--bg-secondary);
		height: min(78dvh, 100%) !important;
		overflow: hidden !important;
		padding-top: 18px;
	}
	.choose {
		padding: 20px;
		max-height: 70dvh;
		width: min(420px, 95vw);
		height: auto !important;
		overflow: auto !important;
		font-size: 14px;
		overflow-wrap: anywhere;
	}
	.choose button {
		justify-content: start;
		padding: 12px;
	}
	@container (max-width:580px) {
		nav:not(.compact) .modes :global(svg),
		.compact .modes span {
			display: none;
		}
		nav {
			gap: 3px;
			padding: 4px;
		}
		button {
			font-size: var(--ui-meta);
			padding: 4px 7px;
			min-height: 36px;
		}
		.ai {
			gap: 4px;
		}
		.modes button {
			min-height: 30px;
		}
		.compact .modes button,
		.compact .ai,
		.compact .preview {
			min-height: 38px;
			min-width: 38px;
			padding: 4px;
		}
		.compact .ai:not(.pending) span {
			display: none;
		}
		.compact .ai {
			color: var(--accent-primary);
			background: color-mix(in srgb, currentColor 12%, transparent);
		}
	}
	.compact .ai.pending {
		color: var(--text-on-accent);
		background: var(--accent-primary);
		font-weight: 600;
		padding-inline: 10px;
	}
	@container (max-width: 430px) {
		.compact .ai.pending {
			max-width: 90px;
			padding-inline: 4px;
			font-size: 11px;
			line-height: 1.15;
		}
	}
	.speechBar {
		padding-inline: 16px;
		gap: 14px;
	}
	.speechBar .ai {
		border-inline-start: 1px solid var(--border-color);
		border-radius: 0;
		padding-inline-start: 16px;
	}
	@container (max-width:680px) {
		.speechBar {
			padding-inline: 5px;
			gap: 2px;
		}
		.speechBar .ai {
			padding-inline-start: 8px;
		}
		.speechBar .ai span,
		.preview span {
			display: none;
		}
	}
</style>
