<script lang="ts">
	import { ProjectEditorTabs as Tabs } from '$lib/classes/enums';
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
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { prepare, requirement, reveal } from '$lib/components/shell/search/navigate';
	import { rank } from '$lib/components/shell/search/rank';
	import type { Destination } from '$lib/components/shell/search/catalogue';
	import { panelContext, rememberScroll } from '../../panelContext.svelte';
	import InspectorSearch from '../InspectorSearch.svelte';
	import { animationLabels as labels, familyNames } from '../animations/animationLabels';
	import { browseAnimation, studioFamily } from '../animations/animationUi.svelte';
	import { studioInspector } from '../../timeline/timelineAssetClipboard.svelte';
	import StyleTarget, { select } from './StyleTarget.svelte';
	import { studioLabels as copy } from './studioLabels';
	import type { StylePanel } from './styleEditorTypes';
	import { advancedEffects } from './styleDependencies';
	import EffectCategories from './EffectCategories.svelte';

	let {
		layer,
		animations = false,
		panels = [],
		getPanelLabel
	}: {
		layer: string;
		animations?: boolean;
		panels?: StylePanel[];
		getPanelLabel?: (p: StylePanel) => string;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const state = $derived(project.projectEditorState.stylesEditor);
	const compact = $derived(display.compact);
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
	const query = $derived(memory.query.trim());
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
	const browsing = $derived(
		!project.projectEditorState.videoPreview.showLayers && !studioInspector()
	);
	const selected = $derived(
		state.libraryTab === 'presets'
			? 'presets'
			: state.libraryTab === 'elements' && layer === 'global'
				? 'elements'
				: state.currentPanel === 'effect'
					? state.effectCategory
					: state.currentPanel
	);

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
		if (text && textSelection(project).layer === 'global') select(textLayer);
		memory.query = '';
		showStudioPanel();
		await reveal(hit);
	}
	/** @param {string} id Rubrique ou effet. @returns {void} Montre un seul panneau et conserve les clips de la piste active. */
	function openStyle(id: string): void {
		showStudioPanel();
		const effect = effectGroups.some((g) => g.category === id);
		const global = ['video', 'overlay', 'misc', 'elements'].includes(id);
		if (global && layer !== 'global') select('global');
		else if (!global && id !== 'presets' && video) select(textLayer);
		project.projectEditorState.videoPreview.showLayers = false;
		state.libraryTab = id === 'presets' || id === 'elements' ? id : 'effects';
		if (effect) state.effectCategory = id;
		state.currentPanel = effect ? 'effect' : id;
		state.searchQuery = '';
		state.scrollPosition = 0;
		inspector.effectKey = undefined;
		Object.assign(panelContext(project, 'style-effects'), { query: '', gallery: false });
		if (compact) {
			state.compactStyleTimeline = false;
			state.compactStyleInspector = true;
		} else inspector.open = true;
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
<aside class="catalogue">
	<header>
		<div class="flex items-stretch gap-2">
			<InspectorSearch
				library
				bind:query={memory.query}
				label={$copy.searchSettings()}
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						const match = results.find((hit) => !requirement(hit));
						if (match) void openResult(match);
					}
				}}
			/>
			<button
				type="button"
				class="presets flex shrink-0 items-center gap-1.5 px-2.5 text-xs"
				disabled={animations && !supportsAnimation(scope, 0)}
				aria-pressed={browsing &&
					(animations
						? family === -1 &&
							(compact ? state.compactAnimationInspector : inspector.open !== false)
						: state.libraryTab === 'presets' &&
							(compact ? state.compactStyleInspector : inspector.open !== false))}
				title={animations ? $copy.animationModels() : $copy.styleModels()}
				onclick={() => (animations ? openMotion(-1) : openStyle('presets'))}
			>
				<span class="material-icons-outlined text-[18px]!" aria-hidden="true">style</span>
				{$LL.editor.presetsLabel()}
			</button>
		</div>
		<StyleTarget {layer} />
	</header>
	<div class="items" use:rememberScroll={memory}>
		{#if query}
			{#each results as hit (hit.id)}
				{@const reason = requirement(hit)}
				<button
					type="button"
					class="entry result"
					disabled={!!reason}
					title={reason || hit.title}
					data-result={hit.id}
					onclick={() => openResult(hit)}
				>
					<span class="material-icons-outlined" aria-hidden="true">{hit.icon}</span>
					<span>{hit.title}<small>{hit.path.join(' / ')}</small></span>
				</button>
			{:else}
				<p class="text-secondary text-sm p-2">{$LL.style.noMatchingStyles()}</p>
			{/each}
		{:else}
			{#if compact && video}{@render videoRows()}{/if}
			<h3>{animations ? $copy.textMotion() : $copy.textTab()}</h3>
			<div class="rows">
				{#if animations}
					{#each [0, 2, 1, 11, 12, 13] as id, i (id)}
						{@render row(
							id,
							id === 13 ? $copy.scenes() : $familyNames[id],
							['login', 'all_inclusive', 'logout', 'graphic_eq', 'filter_none', 'view_in_ar'][i],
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
	{#if !compact}<footer>{@render presetRow()}</footer>{/if}
</aside>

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
	.presets {
		border: 1px solid var(--border-color);
		border-radius: var(--ui-radius);
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.presets[aria-pressed='true'] {
		background: var(--accent-primary);
		border-color: var(--accent-primary);
		color: var(--text-on-accent);
	}
	@media (hover: hover) {
		.presets[aria-pressed='false']:hover {
			background: color-mix(in srgb, var(--bg-accent) 92%, var(--text-primary));
			border-color: var(--accent-primary);
		}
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
	.result {
		padding: 8px;
		min-height: 48px;
	}
	small {
		display: block;
		color: var(--text-secondary);
		font-size: 11px;
		padding-top: 3px;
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
		.entry .arrow {
			display: none;
		}
		header {
			padding-block-start: 9px;
			gap: 8px;
		}
		.result {
			background: none;
			border-color: transparent;
		}
	}
	@container (height < 285px) {
		.catalogue {
			overflow: auto;
		}
		.items {
			overflow: visible;
			flex: none;
		}
	}
</style>
