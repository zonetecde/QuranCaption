<script lang="ts">
	import { getContext, type Snippet } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import {
		isSubtitleLayer,
		inspector,
		lastSubtitleLayer,
		showStudioPanel,
		textSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import {
		availableEffects,
		effectDisabled,
		effectGroups,
		effectScope,
		effectTargets,
		type EffectGroup
	} from '$lib/editor/styles/styleEffects';
	import {
		animationCategories,
		animationScope,
		animationSlots,
		supportsAnimation
	} from '$lib/editor/styles/animations';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import StyleSearchResults from './StyleSearchResults.svelte';
	import InspectorSearch from '../InspectorSearch.svelte';
	import { animationLabels as labels, familyNames } from '../animations/animationLabels';
	import {
		animationFilters,
		browseAnimation,
		studioFamily
	} from '../animations/animationUi.svelte';
	import { studioInspector } from '../../timeline/timelineAssetClipboard.svelte';
	import StyleTarget, { select } from './StyleTarget.svelte';
	import { studioLabels as copy } from './studioLabels';
	import type { StylePanel } from './styleEditorTypes';
	import { advancedEffects } from './styleDependencies';
	import EffectCategories from './EffectCategories.svelte';

	let {
		layer,
		animations = false,
		modes,
		openFirst,
		panels = [],
		getPanelLabel
	}: {
		layer: string;
		animations?: boolean;
		modes?: Snippet;
		openFirst?: () => void;
		panels?: StylePanel[];
		getPanelLabel?: (p: StylePanel) => string;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const styles = $derived(project.projectEditorState.stylesEditor);
	const compact = $derived(display.compact);
	const back = getContext<() => void>('studio-back');
	const searchingLayers = $derived(!!modes && project.projectEditorState.videoPreview.showLayers);
	const inspecting = $derived(
		!!modes &&
			!searchingLayers &&
			(animations ? styles.compactAnimationInspector : styles.compactStyleInspector)
	);
	const toolbarOnly = $derived(searchingLayers || inspecting);
	let targetHeight = $state(0);
	let hideTargets = $state(false);
	let lastScroll = 0;

	/** @param {Event & {currentTarget: HTMLDivElement}} event Défilement du catalogue mobile.
	 * @returns {void} Ignore les petits mouvements et le rebond en bout de liste. */
	function followScroll(event: Event & { currentTarget: HTMLDivElement }): void {
		const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
		const top = Math.max(0, Math.min(scrollTop, scrollHeight - clientHeight));
		if (top && Math.abs(top - lastScroll) < 6) return;
		hideTargets = top > lastScroll;
		lastScroll = top;
	}

	const styleFilter = $derived(inspecting && !animations && styles.libraryTab === 'effects');
	const overlayActive = $derived.by(() => {
		const styles = project.content.videoStyle.getStylesOfTarget('global');
		const clips = globalState.selectedStyleVideos;
		return (clips.length ? clips : [undefined]).some(
			(clip) =>
				styles.getEffectiveValue('overlay-enable', clip?.id) ||
				styles.getEffectiveValue('video-frame-enable', clip?.id)
		);
	});
	const family = $derived(studioFamily(project));
	const video = $derived(animations ? family < -1 : layer === 'global');
	const textLayer = $derived(layer === 'global' ? lastSubtitleLayer(project) : layer);
	const scope = $derived(
		animations ? animationScope(project, textLayer) : effectScope(project, textLayer)
	);
	const supported = $derived(availableEffects(scope));
	const slots = $derived(animations ? animationSlots(scope) : []);
	const motion = $derived(project.content.cameraMotion);
	const environment = $derived(project.content.environment);
	const effects = $derived(effectGroups.filter((g) => g.category !== 'word-by-word-highlight'));
	const memory = $derived(
		panelContext(project, animations ? 'animation-navigation' : 'style-navigation')
	);
	const searchMemory = $derived(
		searchingLayers
			? panelContext(project, 'layers')
			: inspecting && animations
				? animationFilters(project)
				: memory
	);
	const query = $derived(memory.query.trim());
	let matches: StyleSearchResults | undefined = $state();
	const browsing = $derived(
		!project.projectEditorState.videoPreview.showLayers && !studioInspector()
	);
	const selected = $derived(
		styles.libraryTab === 'presets'
			? 'presets'
			: styles.libraryTab === 'elements' && layer === 'global'
				? 'elements'
				: styles.currentPanel === 'effect'
					? styles.effectCategory
					: styles.currentPanel
	);

	/** @param {string} id Rubrique ou effet. @returns {void} Montre un seul panneau et conserve les clips de la piste active. */
	function openStyle(id: string): void {
		showStudioPanel();
		const effect = effectGroups.some((g) => g.category === id);
		const global = ['video', 'overlay', 'misc', 'elements'].includes(id);
		if (global && layer !== 'global') select('global');
		else if (!global && id !== 'presets' && video) select(textLayer);
		project.projectEditorState.videoPreview.showLayers = false;
		styles.libraryTab = id === 'presets' || id === 'elements' ? id : 'effects';
		if (effect) styles.effectCategory = id;
		styles.currentPanel = effect ? 'effect' : id;
		styles.searchQuery = '';
		styles.scrollPosition = 0;
		inspector.effectKey = undefined;
		Object.assign(panelContext(project, 'style-effects'), { query: '', gallery: false });
		if (compact) styles.compactStyleInspector = true;
		else inspector.open = true;
	}
	/** @param {number} id Destination du panneau. @returns {void} Les scènes de texte et l'environnement ont leur propre entrée. */
	function openMotion(id: number): void {
		if (id >= -1 && textSelection(project).layer === 'global') select(textLayer);
		browseAnimation(
			id === -3 ? 13 : id === -4 ? 3 : id,
			false,
			id === -3 ? 'environment' : id === -4 ? 'screen' : 'text'
		);
	}
	/** @param {EffectGroup} group Effet affiché. @returns {boolean} Un clip sélectionné personnalise cet effet. */
	function hasLocalChange(group: EffectGroup): boolean {
		if (!scope.clips.length) return false;
		const { timing, advanced } = advancedEffects(group);
		const keys = [...group.keys, ...timing, ...advanced];
		return effectTargets(scope).some(({ styles, clips }) =>
			keys.some(
				(key) =>
					styles?.hasOverrideForAny(clips, key) ||
					clips.some((id) => styles?.overrideKeyframes[id]?.[key]?.length)
			)
		);
	}
	/** @param {number} id Famille. @returns {number} Nombre de variantes actives. */
	function count(id: number): number {
		return slots.filter(
			(s) => s.family === id && s.animation && s.animation.enabled !== false && !s.paused
		).length;
	}
</script>

{#snippet row(
	id: string | number,
	label: string,
	icon: string,
	disabled = false,
	n: number | boolean = false
)}
	<button
		type="button"
		class="entry"
		class:enabled={!!n}
		data-studio={id}
		data-family={id === 11 || id === 'word-by-word-highlight'
			? 'word-by-word-highlight'
			: undefined}
		{disabled}
		aria-pressed={!compact &&
			!disabled &&
			browsing &&
			(animations ? family === id : selected === id)}
		onclick={() => (typeof id === 'string' ? openStyle(id) : openMotion(id))}
	>
		<span class="material-icons-outlined" aria-hidden="true">{icon}</span>
		<span class="grow">{label}</span>
		{#if n}<span
				class="badge"
				class:dot={n === true}
				aria-label={n === true ? $LL.common.enabled() : $LL.common.enabled() + ' ' + n}
				>{n === true ? '' : n}</span
			>{/if}
		<span aria-hidden="true" class="arrow material-icons-outlined">chevron_right</span>
	</button>
{/snippet}

{#snippet presetRow()}
	{@render row(
		animations ? -1 : 'presets',
		animations ? $copy.animationModels() : $copy.styleModels(),
		'bookmark_border',
		animations && !supportsAnimation(scope, 0)
	)}
{/snippet}

{#snippet videoRows()}
	<h3>{$LL.status.video()}</h3>
	<div class="rows">
		{#if animations}
			{@render row(
				-4,
				$copy.screenEffects(),
				'auto_awesome',
				false,
				Object.keys(project.content.screenEffects).filter(
					(id) => !project.content.layerFlags[id]?.hidden
				).length
			)}
			{@render row(
				-2,
				$labels.cameraMotion(),
				'videocam',
				false,
				motion.filter((m) => m.enabled).length
			)}
			{@render row(
				-3,
				$labels.environment(),
				'landscape',
				false,
				environment.kind !== 'staticScene' && (environment.mode !== 1 || environment.opacity > 0)
			)}
		{:else}
			{@render row('video', $copy.composition(), 'aspect_ratio')}
			{@render row('elements', $copy.elements(), 'dashboard_customize')}
			{@render row('overlay', getStyleName('overlay', $LL), 'layers', false, !!overlayActive)}
			{#if project.kind === 'recitation'}{@render row('misc', $LL.style.hifzMode(), 'repeat')}{/if}
		{/if}
	</div>
{/snippet}
<aside class="catalogue" class:toolbarOnly class:mobile={compact}>
	<header>
		<div class="flex items-stretch gap-2" class:compact>
			<InspectorSearch
				library
				bind:query={
					() => (styleFilter ? styles.searchQuery : searchMemory.query),
					(value) => {
						if (styleFilter) styles.searchQuery = value;
						else searchMemory.query = value;
					}
				}
				oninput={inspecting && !animations && !styleFilter ? back : undefined}
				label={searchingLayers
					? $LL.common.search()
					: animations
						? $labels.search()
						: $LL.style.searchStyles()}
				onkeydown={(e) => {
					if (e.key !== 'Enter') return;
					if (inspecting && animations) openFirst?.();
					else if (!toolbarOnly) matches?.openFirst();
				}}
			/>
			{@render modes?.()}
			<button
				type="button"
				class="presets flex shrink-0 items-center justify-center gap-1.5 px-2.5 text-xs"
				disabled={animations && !supportsAnimation(scope, 0)}
				aria-pressed={browsing &&
					(animations
						? family === -1 &&
							(compact ? styles.compactAnimationInspector : inspector.open !== false)
						: styles.libraryTab === 'presets' &&
							(compact ? styles.compactStyleInspector : inspector.open !== false))}
				title={animations ? $copy.animationModels() : $copy.styleModels()}
				onclick={() => (animations ? openMotion(-1) : openStyle('presets'))}
			>
				<span class="material-icons-outlined text-[18px]!" aria-hidden="true">style</span>
				{animations ? $copy.animationModels() : $copy.styleModels()}
			</button>
		</div>
		{#if !compact && !toolbarOnly}<StyleTarget {layer} />{/if}
	</header>
	{#if !toolbarOnly}{@render items()}{/if}
	{#if !compact}<footer>{@render presetRow()}</footer>{/if}
</aside>

{#snippet items()}
	<div class="items" use:rememberScroll={memory} onscroll={compact ? followScroll : undefined}>
		{#if compact}
			<div
				class="target-strip"
				bind:offsetHeight={targetHeight}
				style:--offset={(hideTargets ? -targetHeight : 0) + 'px'}
			>
				<StyleTarget {layer} />
			</div>
		{/if}
		{#if query}
			<StyleSearchResults
				bind:this={matches}
				{query}
				{layer}
				{panels}
				clear={() => (memory.query = '')}
				showEmpty
			/>
		{:else}
			{#if compact && video}{@render videoRows()}{/if}
			<h3>{animations ? $copy.textMotion() : $copy.textTab()}</h3>
			<div class="rows" class:motions={animations}>
				{#if animations}
					{#each [0, 2, 1, 12, 13, 11] as id, i (id)}
						{@render row(
							id,
							id === 11 ? $copy.wordAnimation() : id === 13 ? $copy.scenes() : $familyNames[id],
							['login', 'all_inclusive', 'logout', 'filter_none', 'view_in_ar', 'graphic_eq'][i],
							!supportsAnimation(scope, id),
							id >= 2 && id !== 13 ? count(id) : count(id) > 0
						)}
					{/each}
				{:else}
					{#each panels.filter((p) => !['essentials', 'layout', 'quran', 'effect', 'merge', 'misc', 'overlay', 'video'].includes(p.id)) as panel (panel.id)}
						{@render row(panel.id, getPanelLabel!(panel), panel.icon)}
					{/each}
					{#if compact || !panels.some((p) => p.id === 'on-screen')}
						{@render row(
							'essentials',
							$copy.fontText(),
							'text_fields',
							!video && !panels.some((p) => p.id === 'essentials')
						)}
					{/if}
					{@render row(
						'layout',
						$copy.positionSize(),
						'open_with',
						!video && !panels.some((p) => p.id === 'layout')
					)}
					{#if project.kind === 'recitation' || panels.some((p) => p.id === 'quran')}
						{@render row(
							'quran',
							$copy.quranTab(),
							'menu_book',
							!video && !panels.some((p) => p.id === 'quran')
						)}
					{/if}
					{@render row(
						'word-by-word-highlight',
						$LL.style.wordStyles.title(),
						'spellcheck',
						!isSubtitleLayer(project, textLayer)
					)}
					{#if panels.some((p) => p.id === 'merge')}
						{@render row('merge', $copy.merge(), 'merge_type')}
					{/if}
				{/if}
			</div>
			<h3>{animations ? $copy.animatedEffects() : $copy.effects()}</h3>
			<EffectCategories
				items={effects.map((group) => {
					const id = animationCategories.findIndex((c) => c === group.category);
					const disabled = animations ? !supportsAnimation(scope, id) : !supported.includes(group);
					const n = disabled ? 0 : animations ? count(id) : Number(!effectDisabled(scope, group));
					return {
						group,
						title:
							group.category === 'effects'
								? $copy.filters()
								: $copy[group.category as keyof typeof $copy](),
						disabled,
						enabled: n > 0,
						local: !animations && n > 0 && hasLocalChange(group),
						count: animations ? n : undefined,
						selected:
							!compact &&
							browsing &&
							!disabled &&
							(animations ? family === id : selected === group.category),
						onclick: () => (animations ? openMotion(id) : openStyle(group.category))
					};
				})}
			/>
			{#if !compact || !video}{@render videoRows()}{/if}
		{/if}
		{#if compact}
			<h3>{$LL.editor.presetsLabel()}</h3>
			{@render presetRow()}
		{/if}
	</div>
{/snippet}

<style>
	.catalogue {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		background: var(--bg-secondary);
		color: var(--text-primary);
		--pad: var(--studio-pad);
	}
	header {
		display: grid;
		gap: 10px;
		padding: var(--pad) var(--pad) 4px;
		flex: none;
	}
	header :global(input[type='search']) {
		height: 100%;
		min-height: 36px;
	}
	header :global(input:placeholder-shown) {
		padding-inline-end: 6px;
		text-overflow: ellipsis;
	}
	header > .compact {
		margin-inline: calc(8px - var(--pad));
	}
	@container (width < 500px) {
		header > .compact {
			gap: 4px;
		}
		.compact .presets {
			max-width: 32%;
			padding-inline: 5px;
			overflow-wrap: anywhere;
		}
	}
	.presets {
		border: 1px solid var(--accent-primary);
		border-radius: var(--ui-radius);
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
	.toolbarOnly {
		height: auto;
		flex: none;
	}
	.items {
		min-height: 0;
		flex: 1;
		overflow: auto;
		overscroll-behavior: contain;
		padding: 0 var(--pad) 12px;
		scrollbar-width: thin;
		scrollbar-gutter: stable;
	}
	.mobile .items {
		margin-top: 5px;
	}
	.target-strip {
		position: sticky;
		top: var(--offset);
		z-index: 1;
		background: var(--bg-secondary);
	}
	.target-strip:has(:global(:focus-visible)) {
		top: 0;
	}
	@media (prefers-reduced-motion: no-preference) {
		.target-strip {
			transition: top 160ms ease-out;
		}
	}
	h3 {
		margin: clamp(10px, 1.8cqh, 18px) 5px 7px;
		font-size: 11px;
		letter-spacing: 0.085em;
		text-transform: uppercase;
		color: var(--text-secondary);
		font-weight: 600;
	}
	h3:dir(rtl) {
		letter-spacing: normal;
	}
	h3:has(+ .rows > button:only-child:disabled),
	h3:has(+ .rows:not(:has(:enabled))) {
		opacity: 0.52;
	}
	.rows {
		display: grid;
		gap: 2px;
	}
	.entry {
		display: flex;
		width: 100%;
		align-items: center;
		text-align: start;
		padding: 5px 9px;
		min-height: clamp(32px, 5.1cqh, 43px);
		gap: 9px;
		cursor: pointer;
		border: 1px solid transparent;
		border-radius: 8px;
		font-size: clamp(12px, 4.7cqw, 14px);
		line-height: 1.28;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	@media (hover: hover) {
		.entry:enabled:hover {
			background: var(--bg-accent);
		}
	}
	.entry > span:first-child {
		color: var(--text-secondary);
		font-size: 19px;
	}
	.entry .arrow {
		font-size: 15px;
		color: var(--text-secondary);
	}
	.arrow:dir(rtl) {
		transform: rotate(180deg);
	}
	.entry[data-studio='11']:enabled {
		font-weight: 600;
	}
	.entry[data-studio='11']:enabled[aria-pressed='false'] {
		background-image: linear-gradient(
			110deg,
			color-mix(in srgb, var(--accent-secondary) 10%, transparent),
			color-mix(in srgb, var(--accent-primary) 6%, transparent)
		);
	}
	.entry[data-studio='11'] > span:first-child,
	.entry[aria-pressed='true'],
	.entry[aria-pressed='true'] > span {
		color: var(--accent-primary);
	}
	.entry[aria-pressed='true'] {
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
		border-color: color-mix(in srgb, var(--accent-primary) 69%, transparent);
	}
	.entry:disabled {
		opacity: 0.32;
		cursor: default;
	}
	.badge {
		flex: none;
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
		color: var(--accent-primary);
		padding: 2px 6px;
		font-size: 11px;
		border-radius: 5px;
	}
	.dot {
		padding: 0;
		width: 6px;
		height: 6px;
		background: var(--accent-primary);
		border-radius: 50%;
	}
	footer {
		padding: 9px var(--pad);
		border-block-start: 1px solid var(--border-color);
	}
	footer .entry {
		background: var(--bg-accent);
		border-color: var(--border-color);
		min-height: 36px;
	}
	@container (height < 650px) {
		header {
			padding-top: 8px;
			gap: 6px;
		}
		.entry {
			min-height: 31px;
			padding-block: 4px;
		}
		h3 {
			margin-block: 9px 5px;
		}
	}
	@media (width < 64rem) {
		.rows {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 7px;
		}
		.entry {
			font-size: 13px;
			gap: 6px;
			min-height: 44px;
			background: var(--bg-accent);
			border-color: var(--border-color);
			padding: 6px;
		}
		.motions {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
		.motions .entry {
			grid-column: span 3;
			justify-content: center;
		}
		.motions .entry:nth-child(-n + 3) {
			grid-column: span 2;
		}
		.motions .entry[data-studio='11'] {
			grid-column: 1 / -1;
		}
		.motions .grow {
			flex-grow: 0;
		}
		.entry .arrow {
			display: none;
		}
		header {
			padding-block-start: 9px;
			gap: 8px;
		}
	}
	@container (height < 285px) {
		.catalogue:not(.mobile) {
			overflow: auto;
		}
		.catalogue:not(.mobile) .items {
			overflow: visible;
			flex: none;
		}
	}
</style>
