<script lang="ts">
	import InspectorSearch from '../InspectorSearch.svelte';
	import StudioHeading from '../StudioHeading.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import RecitersManager from '$lib/classes/quran/Reciter';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';

	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import {
		isTextProperty,
		textDefaults,
		type TextProperty
	} from '$lib/classes/styles/textProperties';
	import ModalManager from '$lib/components/modals/ModalManager';
	import EmptySearch from '../EmptySearch.svelte';
	import EffectResults from './EffectResults.svelte';
	import StyleSearchResults from './StyleSearchResults.svelte';
	import LibraryHeader from './LibraryHeader.svelte';
	import StyleLibrary from './StyleLibrary.svelte';

	import { availableEffects, effectGroups, effectScope } from '$lib/editor/styles/styleEffects';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { studioLabels } from './studioLabels';
	import {
		inspector,
		textClipIds,
		textStyle,
		isSubtitleLayer,
		textSelection,
		usesTimelineSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { tick, untrack, type Snippet } from 'svelte';
	import PresetLibrary from './presets/components/PresetLibrary.svelte';
	import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import customText from '$lib/classes/styles/definitions/customText';
	import type { Category, Style, StyleName } from '$lib/classes/styles';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import StyleCategoryBlock from './StyleCategoryBlock.svelte';
	import { styleMergeSelection } from './visualMergeStyleUtils';
	import StyleEditorHeader from './StyleEditorHeader.svelte';
	import { effectResults, styleLabelId, isStyleInactive } from './styleDependencies';
	import { isGlobalClipStyleId } from '$lib/classes/styles/styleRuntime';
	import type {
		StyleControlGroup,
		StyleGroupCopyKey,
		StylePanel,
		StyleUiCopyKey
	} from './styleEditorTypes';

	type FeatureState = 'active' | 'inactive' | 'mixed';

	let {
		navigation = false,
		layer,
		layout,
		layoutMatches,
		libraryQuery,
		showEmpty,

		presetLibraryOpen,
		revealSettings,
		openPresetLibrary,
		closePresetLibrary
	}: {
		navigation?: boolean;
		layer?: string;
		layout?: Snippet;
		layoutMatches?: boolean;
		libraryQuery?: string;
		showEmpty?: boolean;

		presetLibraryOpen: boolean;
		revealSettings?: () => void;
		openPresetLibrary: () => void;
		closePresetLibrary: () => void;
	} = $props();

	const project = $derived(globalState.currentProject!);
	const custom = $derived(layer?.startsWith('custom:'));
	const overlay = $derived(
		layer && !isSubtitleLayer(project, layer) && !custom && layer !== 'global'
	);
	const studio = $derived(navigation || !!layout || display.compact || !!libraryQuery);
	const canLayout = $derived(
		(layout || ((navigation || libraryQuery) && !display.compact)) &&
			layer &&
			!['global', 'overlay', 'video-frame', 'audio-visualizer', 'ayah-container'].includes(layer) &&
			(!isSubtitleLayer(project, layer) ||
				globalState.getStylesState.getCurrentSelection() === layer)
	);
	let desktopContainer: HTMLDivElement | undefined = $state();
	let addingZone = $state(false);
	let compactContainer: HTMLDivElement | undefined = $state();
	const stylesContainer = $derived(display.compact ? compactContainer : desktopContainer);

	/** Mémorise le défilement du panneau actif uniquement. @param {Event} event Défilement. @returns {void} */
	function rememberPosition(event: Event): void {
		if (globalState.currentProject && stylesContainer && event.currentTarget === stylesContainer)
			globalState.getStylesState.scrollPosition = stylesContainer.scrollTop;
	}

	$effect(() => {
		const container = stylesContainer;
		if (container) container.scrollTop = untrack(() => globalState.getStylesState.scrollPosition);
	});

	const activeClipIds = $derived(getSelectedStyleClipIds());

	const currentStyleTarget = $derived(() => globalState.getStylesState.getCurrentSelection());
	const styleSearchQuery = $derived(
		() => libraryQuery ?? globalState.getStylesState.searchQuery.toLowerCase().trim()
	);

	const hits = $derived(
		studio && layer && styleSearchQuery()
			? effectResults(effectScope(project, layer), styleSearchQuery(), $LL)
			: []
	);
	const selectedEffect = $derived.by(() => {
		const state = project.projectEditorState.stylesEditor;
		if (
			!studio ||
			libraryQuery ||
			!layer ||
			layer === 'global' ||
			state.libraryTab !== 'effects' ||
			!state.effectCategory
		)
			return;
		const scope = effectScope(project, layer);
		const group = availableEffects(scope).find((item) => item.category === state.effectCategory);
		if (group) return { scope, group };
	});
	const visualMergeSelection = $derived(
		studio && layer && isSubtitleLayer(project, layer) ? styleMergeSelection(project) : null
	);
	const editions = $derived(globalState.getProjectTranslation.addedTranslationEditions);
	const activeVisualMergeGroupId = $derived.by(() => {
		if (!visualMergeSelection || !layer) return null;
		const group = globalState.getSubtitleTrack.getVisualMergeGroupForClipId(
			visualMergeSelection.clips[0].id,
			layer
		);
		return group?.clips.length === visualMergeSelection.clips.length ? group.groupId : null;
	});

	/**
	 * Applique un merge visuel à la sélection courante.
	 * @param {string} mode Mode de merge à appliquer.
	 * @returns {void}
	 */
	function applyVisualMerge(mode: string): void {
		globalState.getSubtitleTrack.applyVisualMerge(globalState.selectedStyleSubtitles, mode);
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Retire le merge visuel actuellement sélectionné.
	 * @returns {void}
	 */
	function unmergeSelectedVisualGroup(): void {
		if (activeVisualMergeGroupId && layer) {
			globalState.getSubtitleTrack.unmergeVisualGroup(activeVisualMergeGroupId, layer);
			globalState.updateVideoPreviewUI();
		}
	}

	const stylePanels = $derived(() => getStylePanels());
	const inspectorResults = $derived.by(() => {
		const query = libraryQuery;
		if (!query || !layer) return [];
		return stylePanels().flatMap((panel) => {
			const styles =
				canLayout && panel.id === 'layout'
					? (Object.keys(textDefaults) as TextProperty[]).flatMap(
							(id) => textStyle(project, layer, id) ?? []
						)
					: getPanelCategories(panel).flatMap((category) => getVisibleStyles(category, panel));
			return styles.flatMap((style) => {
				const name = getStyleName(styleLabelId(style.id, project.kind === 'speech'), $LL);
				if (
					![name, style.name, style.id, style.id.replaceAll('-', ' ')].some((label) =>
						label.toLocaleLowerCase().includes(query)
					)
				)
					return [];
				return [
					{
						key: style.id,
						name,
						icon: style.icon || panel.icon,
						panel: panel.id,
						label: getPanelLabel(panel)
					}
				];
			});
		});
	});
	const visiblePanels = $derived(() => {
		if (styleSearchQuery() === '') {
			const currentPanel = stylePanels().find(
				(panel) => panel.id === globalState.getStylesState.currentPanel
			);
			return currentPanel ? [currentPanel] : [];
		}

		return stylePanels().filter((panel) => panelHasSearchResult(panel));
	});

	/**
	 * Sélectionne la première traduction disponible si la sélection courante est vide ou invalide.
	 * @returns {void}
	 */
	function ensureCurrentTranslationSelection(): void {
		const translations = globalState.getProjectTranslation.addedTranslationEditions;
		if (translations.length === 0) return;

		const currentTranslation = globalState.getStylesState.currentSelectionTranslation;
		if (translations.some((translation) => translation.name === currentTranslation)) return;

		globalState.getStylesState.currentSelectionTranslation = translations[0].name;
	}

	/**
	 * Retourne les catégories réellement accessibles pour la cible et la sélection en cours.
	 * @returns {Category[]} Catégories disponibles.
	 */
	function getCategoriesToDisplay(): Category[] {
		const target = currentStyleTarget();
		const categories = globalState.getVideoStyle
			.getStylesOfTarget(target)
			.categories.filter((c) => c.id !== 'word-by-word-highlight');
		if (custom) {
			const clip = getCustomStyleClips(project.content).find((c) => layer === 'custom:' + c.id);
			return clip?.category ? [clip.category] : [];
		}
		if (layer === 'global') return categories.filter((c) => c.ui?.panel.id !== 'on-screen');
		if (overlay)
			return categories.filter(
				(c) =>
					c.id === layer ||
					(layer === 'overlay' &&
						globalState.selectedStyleVideos.length > 0 &&
						c.id === 'video-frame')
			);

		if (globalState.currentProject?.kind === 'speech') {
			if (target === 'global' && !globalState.selectedStyleVideos.length)
				return categories.filter(
					(category) => !['surah-name', 'verse-number', 'ayah-container'].includes(category.id)
				);
			if (/-(quran|citation)$/.test(target))
				return categories.filter(
					(category) =>
						['text', 'text-glow', 'text-neon', 'effects'].includes(category.id) ||
						(target.endsWith('-quran') && category.id === 'general')
				);
		}

		// Une sélection média expose uniquement les réglages personnalisables par clip.
		if (target === 'global' && globalState.selectedStyleVideos.length > 0) {
			return categories.filter((category) =>
				category.styles.some((style) => isGlobalClipStyleId(style.id as StyleName))
			);
		}

		return categories;
	}

	/**
	 * Regroupe les catégories techniques en panneaux compréhensibles par l'utilisateur.
	 * @returns {StylePanel[]} Panneaux de style disponibles.
	 */
	function getStylePanels(): StylePanel[] {
		const panels = new Map<string, StylePanel>();
		for (const category of getCategoriesToDisplay()) {
			const ui: Category['ui'] = custom ? customText.ui : category.ui;
			const panelMetadata = ui?.panel;
			if (
				!panelMetadata ||
				(!display.compact && ['positioning', 'animation'].includes(category.id))
			)
				continue;
			if (studio && effectGroups.some((g) => g.category === category.id)) continue;

			const id = display.compact && category.id === 'animation' ? 'layout' : panelMetadata.id;
			const panel = panels.get(id) ?? {
				id,
				icon: panelMetadata.icon,
				label: panelMetadata.label,
				order: panelMetadata.order,
				categoryNavigation: !studio && !layout && !overlay && panelMetadata.categoryNavigation,
				categoryIds: []
			};
			panel.categoryIds.push(category.id);
			panels.set(panel.id, panel);
		}

		const availablePanels = [...panels.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

		if (canLayout)
			availablePanels.splice(1, 0, {
				id: 'layout',
				icon: 'open_with',
				label: 'groupLayout',
				categoryIds: []
			});
		if (
			studio &&
			panels.get('essentials')?.categoryIds.includes('general') &&
			getCategoriesToDisplay().some(
				(c) =>
					c.id === 'general' &&
					getDisplayCategoryStyles(c).some(
						(style) => isQuran(style) && !isStyleUnsupported(c, style)
					)
			)
		)
			availablePanels.push({
				id: 'quran',
				icon: 'menu_book',
				label: 'text',
				categoryIds: ['general']
			});
		if (!overlay && !custom && project.kind !== 'speech' && currentStyleTarget() === 'global')
			availablePanels.push({ id: 'misc', icon: 'more_horiz', label: 'misc', categoryIds: [] });
		if (visualMergeSelection)
			availablePanels.push({ id: 'merge', icon: 'merge_type', label: 'merge', categoryIds: [] });
		if (selectedEffect)
			availablePanels.push({
				id: 'effect',
				icon: selectedEffect.group.icon,
				label: 'effects',
				categoryIds: []
			});
		return availablePanels;
	}

	/**
	 * Retourne les catégories affichées dans un panneau.
	 * @param {StylePanel} panel Panneau à résoudre.
	 * @returns {Category[]} Catégories du panneau.
	 */
	function getPanelCategories(panel: StylePanel): Category[] {
		return getCategoriesToDisplay()
			.filter((category) => panel.categoryIds.includes(category.id))
			.sort(
				(a, b) =>
					(a.ui?.panel.order ?? 0) - (b.ui?.panel.order ?? 0) ||
					(a.ui?.panel.categoryOrder ?? 0) - (b.ui?.panel.categoryOrder ?? 0)
			);
	}

	/**
	 * Retourne la catégorie active d'un panneau possédant une sous-navigation.
	 * @param {StylePanel} panel Panneau à résoudre.
	 * @returns {string} Identifiant de la catégorie active.
	 */
	function getActivePanelCategoryId(panel: StylePanel): string {
		const categories = getPanelCategories(panel);
		const activeCategoryId = globalState.getStylesState.activePanelCategoryIds[panel.id];
		return categories.some((category) => category.id === activeCategoryId)
			? activeCategoryId
			: (categories[0]?.id ?? '');
	}

	/**
	 * Retourne les catégories à afficher selon la sous-navigation et la recherche.
	 * @param {StylePanel} panel Panneau à filtrer.
	 * @returns {Category[]} Catégories visibles dans le panneau.
	 */
	function getVisiblePanelCategories(panel: StylePanel): Category[] {
		const categories = getPanelCategories(panel);
		if (!panel.categoryNavigation || styleSearchQuery() !== '') return categories;

		const activeCategoryId = getActivePanelCategoryId(panel);
		return categories.filter((category) => category.id === activeCategoryId);
	}

	/**
	 * Sélectionne une catégorie dans la sous-navigation d'un panneau.
	 * @param {string} panelId Identifiant du panneau parent.
	 * @param {string} categoryId Identifiant de la catégorie choisie.
	 * @returns {void}
	 */
	function selectPanelCategory(panelId: string, categoryId: string): void {
		globalState.getStylesState.activePanelCategoryIds[panelId] = categoryId;
	}

	/**
	 * Retourne le libellé localisé d'un panneau de style.
	 * @param {StylePanel} panel Panneau à traduire.
	 * @returns {string} Libellé du panneau.
	 */
	function getPanelLabel(panel: StylePanel): string {
		if (studio) {
			if (panel.id === 'essentials') return $studioLabels.fontText();
			if (panel.id === 'effect') return $LL.style.screens.effects();
			if (panel.id === 'layout') return $studioLabels.positionSize();
			if (panel.id === 'quran') return $studioLabels.quranTab();
		}
		if (panel.id === 'appearance' && layout) return $studioLabels.appearance();

		if (panel.id === 'video') return $studioLabels.composition();
		if (panel.id === 'merge') return $studioLabels.merge();
		if (panel.id === 'misc') return $LL.style.hifzMode();
		const LL_ = $LL;
		const copy = (LL_.style as unknown as Record<string, (() => string) | undefined>)[panel.label];
		return copy?.() || getStyleName(panel.label, LL_);
	}

	/**
	 * Résout le libellé de style dans la langue active.
	 * @param {StyleUiCopyKey} key Clé de microcopie à résoudre.
	 * @returns {string} Texte localisé.
	 */
	function getStyleUiCopy(key: StyleUiCopyKey): string {
		return $LL.style[key]();
	}

	/**
	 * Met à jour le panneau actif et replace le contenu en haut.
	 * @param {string} panelId Identifiant du panneau choisi.
	 * @returns {void}
	 */
	function selectPanel(panelId: string): void {
		if (globalState.getStylesState.currentPanel === panelId && !styleSearchQuery()) return;
		globalState.getStylesState.currentPanel = panelId;
		globalState.getStylesState.searchQuery = '';
		stylesContainer?.scrollTo({ top: 0, behavior: 'smooth' });
	}

	/** Ouvre les réglages globaux du Mushaf, indisponibles par clip. @returns {void} */
	function openMushaf(): void {
		if (activeClipIds.length) {
			if (usesTimelineSelection(project)) textSelection(project).local = false;
			else globalState.getStylesState.selectedSubtitles = [];
		}
		selectPanel('quran');
	}

	/**
	 * Efface la recherche de styles.
	 * @returns {void}
	 */
	function clearSearch(): void {
		globalState.getStylesState.searchQuery = '';
	}

	/**
	 * Retourne les IDs de clips concernés par les styles de la cible active.
	 * @returns {number[]} IDs de clips sélectionnés.
	 */
	function getSelectedStyleClipIds(): number[] {
		if (currentStyleTarget() !== 'global') {
			return textClipIds(project, layer ?? currentStyleTarget());
		}

		return globalState.selectedStyleVideos.map((clip) => clip.id);
	}

	/**
	 * Retourne les valeurs effectives d'un style pour la portée en cours.
	 * @param {string} styleId Identifiant du style à résoudre.
	 * @param {Category} [category] Catégorie contenant le style lorsque disponible.
	 * @returns {unknown[]} Valeurs globales ou valeurs effectives de la sélection.
	 */
	function getEffectiveStyleValues(styleId: string, category?: Category): unknown[] {
		const target = currentStyleTarget();
		const selectedClipIds = activeClipIds;
		const styles = globalState.getVideoStyle.getStylesOfTarget(target);

		if (selectedClipIds.length > 0) {
			return selectedClipIds.map((clipId) =>
				styles.getEffectiveValue(styleId as StyleName, clipId)
			);
		}

		const style =
			category?.getStyle(styleId as StyleName) ?? styles.findStyle(styleId as StyleName);
		return [style?.getValueAt(globalState.getTimelineState.cursorPosition)];
	}

	/**
	 * Résout l'état effectif d'un toggle, y compris pour une sélection de clips.
	 * @param {string} styleId Identifiant du style parent.
	 * @param {Category} [category] Catégorie contenant le style lorsque disponible.
	 * @returns {FeatureState} État actif, inactif ou mixte.
	 */
	function getFeatureState(styleId: string, category?: Category): FeatureState {
		const values = getEffectiveStyleValues(styleId, category).map(Boolean);
		if (values.every(Boolean)) return 'active';
		if (values.some(Boolean)) return 'mixed';
		return 'inactive';
	}

	/**
	 * Indique si un style parent est actif ou possède des valeurs mixtes dans la sélection.
	 * @param {string} styleId Identifiant du style parent.
	 * @param {Category} [category] Catégorie contenant le style.
	 * @returns {boolean} `true` si les réglages enfants restent utiles.
	 */
	function isFeatureEnabled(styleId: string, category?: Category): boolean {
		return getFeatureState(styleId, category) !== 'inactive';
	}

	/**
	 * Vérifie si un style ou sa catégorie correspond à la recherche courante.
	 * @param {Style} style Style évalué.
	 * @param {Category} category Catégorie du style.
	 * @returns {boolean} `true` si le style correspond.
	 */
	function matchesStyleSearch(style: Style, category: Category): boolean {
		const query = styleSearchQuery();
		if (query === '' || style.id.includes(query)) return true;
		if (category.id === 'effects' && $studioLabels.filters().toLowerCase().includes(query))
			return true;
		if (style.valueType === 'composite' && Array.isArray(style.value))
			return (
				(style.value as Style[]).some((child) => matchesStyleSearch(child, category)) ||
				getStyleName(style.id, $LL).toLocaleLowerCase().includes(query)
			);

		const LL_ = $LL;
		return (
			style.name.toLowerCase().includes(query) ||
			getStyleName(styleLabelId(style.id, globalState.currentProject?.kind === 'speech'), LL_)
				.toLowerCase()
				.includes(query) ||
			category.name.toLowerCase().includes(query) ||
			getStyleName(styleLabelId(category.id, globalState.currentProject?.kind === 'speech'), LL_)
				.toLowerCase()
				.includes(query)
		);
	}

	/**
	 * Masque les styles incompatibles avec la cible ou une sélection locale.
	 * @param {Category} category Catégorie du style.
	 * @param {Style} style Style évalué.
	 * @returns {boolean} `true` si le style ne doit jamais être affiché dans ce contexte.
	 */
	function isStyleUnsupported(category: Category, style: Style): boolean {
		if (
			!display.compact &&
			(isTextProperty(style.id) ||
				/^(?:(?:surah-name|reciter-name|verse-number)-(?:horizontal|vertical)-position|(?:reciter|surah)-opacity)$/.test(
					style.id
				))
		)
			return true;
		const selection = globalState.getStylesState.currentSelection;
		const selectedSubtitles = activeClipIds.length > 0;
		const selectedVideos = layer !== 'global' && globalState.selectedStyleVideos.length > 0;

		const speech = globalState.currentProject?.kind === 'speech';
		if (
			[
				'reciter-show-arabic',
				'reciter-size',
				'reciter-arabic-opacity',
				'reciter-arabic-color',
				'reciter-latin-spacing'
			].includes(style.id)
		) {
			const person = speech
				? SpeakersManager.getSpeakerObject(project.detail.speaker)
				: RecitersManager.getReciterObject(project.detail.reciter);
			if (!person.arabic && person.number === -1) return true;
		}
		const target = currentStyleTarget();
		if (style.id.startsWith('word-phonetics') || style.id.startsWith('word-translation'))
			return speech || target !== 'arabic';
		if (['salawat-as-symbol', 'text-orientation'].includes(style.id))
			return !speech || target !== 'arabic';
		if (speech && selection !== 'global') {
			const quran = target.endsWith('-quran');
			const reference = quran || target.endsWith('-citation');
			if (
				[
					'riwayah',
					'verse-number-new-line',
					'verse-number-keep-with-word',
					'basmala-style',
					'basmala-scale',
					'istiadha-style',
					'istiadha-scale'
				].includes(style.id)
			)
				return true;
			if (
				reference &&
				['show-subtitles', 'line-height', 'max-height', 'max-line', 'text-direction'].includes(
					style.id
				)
			)
				return true;
			if (
				!quran &&
				(style.id.includes('verse-number') ||
					style.id.includes('decorative-brackets') ||
					style.id === 'mushaf-style')
			)
				return true;
		}

		if (selectedVideos && !isGlobalClipStyleId(style.id as StyleName)) return true;

		if (
			selection === 'arabic' &&
			[
				'verse-number-format',
				'verse-number-position',
				'verse-number-numeral-system',
				'text-direction'
			].includes(style.id)
		)
			return true;

		if (style.id === 'show-decorative-brackets' && selection !== 'arabic') return true;
		if (style.id === 'decorative-brackets-font-family' && selection !== 'arabic') return true;
		if (style.id === 'riwayah' && selection !== 'arabic') return true;
		if (['basmala-style', 'basmala-scale', 'istiadha-style', 'istiadha-scale'].includes(style.id)) {
			if (selection !== 'arabic') return true;
			const isIstiadha = style.id.startsWith('istiadha-');
			const subtitleType = isIstiadha ? "Isti'adha" : 'Basmala';
			const selected = selectedSubtitles ? globalState.selectedStyleSubtitles : [];
			const hasUnsupportedSelection =
				selected.length > 0
					? selected.some(
							(clip) =>
								!(
									clip instanceof PredefinedSubtitleClip &&
									clip.predefinedSubtitleType === subtitleType
								)
						)
					: !globalState.getSubtitleTrack.clips.some(
							(clip) =>
								clip instanceof PredefinedSubtitleClip &&
								clip.predefinedSubtitleType === subtitleType
						);
			if (hasUnsupportedSelection) return true;
			return (
				style.id.endsWith('-scale') &&
				getEffectiveStyleValues(isIstiadha ? 'istiadha-style' : 'basmala-style', category).every(
					(value) => String(value) === 'current-font'
				)
			);
		}
		if (
			style.id === 'mushaf-style' &&
			(selection !== 'arabic' ||
				String(globalState.getStyle('arabic', 'riwayah')?.value ?? 'Hafs') !== 'Hafs')
		)
			return true;
		if (
			['verse-number-use-text-color', 'verse-number-style'].includes(style.id) &&
			target !== 'arabic' &&
			target !== 'arabic-quran'
		)
			return true;
		if (
			['verse-number-new-line', 'verse-number-keep-with-word'].includes(style.id) &&
			selection !== 'arabic'
		)
			return true;

		if (
			style.id === 'decorative-brackets-font-family' &&
			!isFeatureEnabled('show-decorative-brackets', category)
		)
			return true;

		if (
			selectedSubtitles &&
			[
				'show-subtitles',
				'show-verse-number',
				'verse-number-new-line',
				'verse-number-keep-with-word',
				'show-decorative-brackets',
				'mushaf-style',
				'decorative-brackets-font-family',
				'verse-number-format',
				'max-height',
				'max-line',
				'verse-number-position',
				'verse-number-numeral-system',
				'text-direction'
			].includes(style.id)
		)
			return true;

		return false;
	}

	/**
	 * Indique si le mushaf sélectionné impose la police arabe.
	 * @returns {boolean} `true` si la police ne peut pas être modifiée manuellement.
	 */
	function isMushafFontLocked(): boolean {
		if (globalState.currentProject?.kind === 'speech' && currentStyleTarget() !== 'arabic-quran')
			return false;
		return (
			globalState.getStylesState.currentSelection === 'arabic' &&
			(getEffectiveStyleValues('riwayah').some((value) => String(value ?? 'Hafs') !== 'Hafs') ||
				getEffectiveStyleValues('mushaf-style').some(
					(value) => !['Uthmani', 'Minimal Quran'].includes(String(value))
				))
		);
	}

	/**
	 * Détermine si un style est actuellement inutile parce que son prérequis est inactif.
	 * Les résultats de recherche conservent ces styles, mais les rendent inactifs.
	 * @param {Category} category Catégorie du style.
	 * @param {Style} style Style évalué.
	 * @returns {boolean} `true` si le style dépend d'une fonctionnalité inactive.
	 */
	function isStyleInactiveByDependency(category: Category, style: Style): boolean {
		return isStyleInactive(currentStyleTarget(), category.id, style.id, (key) =>
			overlay && key === category.ui?.headerStyle ? [true] : getEffectiveStyleValues(key, category)
		);
	}

	/**
	 * Résout les styles rattachés visuellement à une catégorie par les métadonnées JSON.
	 * @param {Category} category Catégorie d'affichage.
	 * @returns {Style[]} Styles ordonnés pour cette catégorie.
	 */
	function getDisplayCategoryStyles(category: Category): Style[] {
		const categories = getCategoriesToDisplay();
		const localStyleIds = new Set(category.styles.map((style) => style.id));
		const groupedStyleIds =
			category.ui?.groups?.flatMap((group) =>
				group.styleIds.filter(
					(styleId) => styleSearchQuery() === '' || !group.shared || localStyleIds.has(styleId)
				)
			) ?? [];
		const groupedStyles = groupedStyleIds.flatMap((styleId) => {
			const style = categories
				.flatMap((candidate) => candidate.styles)
				.find((candidate) => candidate.id === styleId);
			return style ? [style] : [];
		});
		const stylesClaimedByAnotherCategory = new Set(
			categories
				.filter((candidate) => candidate.id !== category.id)
				.flatMap(
					(candidate) =>
						candidate.ui?.groups
							?.filter((group) => !group.shared)
							.flatMap((group) => group.styleIds) ?? []
				)
		);
		const localStyles = category.styles.filter(
			(style) => !stylesClaimedByAnotherCategory.has(style.id)
		);

		return [
			...new Map([...groupedStyles, ...localStyles].map((style) => [style.id, style])).values()
		];
	}

	/** @param {Style} style General setting. @returns {boolean} Quran-specific setting. */
	function isQuran(style: Style): boolean {
		return /^(riwayah|mushaf-style|word-phonetics|word-translation|basmala-|istiadha-|show-verse-number|verse-number-|show-decorative-brackets|decorative-brackets-font-family)/.test(
			style.id
		);
	}
	/**
	 * @param {StylePanel} panel Active tab.
	 * Retourne les styles pertinents à afficher dans une catégorie.
	 * @param {Category} category Catégorie à filtrer.
	 * @returns {Style[]} Styles visibles.
	 */
	function getVisibleStyles(category: Category, panel: StylePanel): Style[] {
		const styles = getDisplayCategoryStyles(category);
		const headerStyleId = category.ui?.headerStyle;

		return styles.filter((style) => {
			if (
				studio &&
				category.id === 'general' &&
				['essentials', 'quran'].includes(panel.id) &&
				isQuran(style) !== (panel.id === 'quran')
			)
				return false;
			if (style.id === headerStyleId || style.valueType === 'animation') return false;
			if (isStyleUnsupported(category, style) || !matchesStyleSearch(style, category)) return false;
			return styleSearchQuery() !== '' || !isStyleInactiveByDependency(category, style);
		});
	}

	/**
	 * Retourne le booléen principal à afficher dans l'en-tête d'une catégorie.
	 * @param {Category} category Catégorie affichée.
	 * @returns {Style | undefined} Style principal de la catégorie.
	 */
	function getCategoryHeaderStyle(category: Category): Style | undefined {
		const styleId = category.ui?.headerStyle;
		return category.styles.find((style) => style.id === styleId && style.valueType === 'boolean');
	}

	/**
	 * Convertit l'identifiant JSON d'un groupe vers sa clé de traduction.
	 * @param {string} groupId Identifiant du groupe.
	 * @returns {StyleGroupCopyKey} Clé de traduction correspondante.
	 */
	function getStyleGroupCopyKey(groupId: string): StyleGroupCopyKey {
		return `group${groupId.charAt(0).toUpperCase()}${groupId.slice(1)}` as StyleGroupCopyKey;
	}

	/**
	 * Réorganise les longues catégories en groupes visuels sans masquer de style.
	 * @param {Category} category Catégorie affichée.
	 * @param {Style[]} styles Styles visibles de la catégorie.
	 * @returns {StyleControlGroup[]} Groupes ordonnés à afficher.
	 */
	function getStyleControlGroups(category: Category, styles: Style[]): StyleControlGroup[] {
		if (styleSearchQuery() !== '') return [{ styles }];
		const definitions = category.ui?.groups;
		if (layout && category.id === 'text') {
			const spacing = new Set(definitions?.find((group) => group.id === 'spacing')?.styleIds);
			const groups: StyleControlGroup[] = [
				{
					label: 'groupTypography',
					styles: styles.filter((style) => !spacing.has(style.id as StyleName))
				},
				{
					label: 'groupSpacing',
					styles: styles.filter((style) => spacing.has(style.id as StyleName))
				}
			];
			return groups.filter((group) => group.styles.length);
		}
		if (!definitions) return [{ styles }];

		const stylesById = new Map(styles.map((style) => [style.id, style]));
		const groups: StyleControlGroup[] = definitions
			.map(({ id, styleIds }) => ({
				label:
					category.id === 'reciter-name' && id === 'basics' ? undefined : getStyleGroupCopyKey(id),
				styles: styleIds.flatMap((styleId) => {
					const style = stylesById.get(styleId);
					if (!style) return [];
					stylesById.delete(styleId);
					return [style];
				})
			}))
			.filter((group) => group.styles.length > 0);

		const remainingStyles = styles.filter((style) => stylesById.has(style.id));
		if (remainingStyles.length > 0) {
			const advancedGroup = groups.find((group) => group.label === 'groupAdvanced');
			if (advancedGroup) advancedGroup.styles.push(...remainingStyles);
			else groups.push({ label: 'groupAdvanced', styles: remainingStyles });
		}

		return (layout && category.id === 'general') || groups.length > 1 ? groups : [{ styles }];
	}

	/**
	 * Indique si un style rendu par la recherche doit être désactivé.
	 * @param {Category} category Catégorie du style.
	 * @param {Style} style Style évalué.
	 * @returns {boolean} `true` si le style ne peut pas être modifié dans son contexte actuel.
	 */
	function isStyleDisabled(category: Category, style: Style): boolean {
		const id = style.id === 'overlay-custom-css' ? 'overlay-svg' : category.id;
		return (
			(!!overlay &&
				!!category.ui?.headerStyle &&
				style.id !== category.ui.headerStyle &&
				!isFeatureEnabled(category.ui.headerStyle, category)) ||
			!!layerFlags(project.content, id).locked ||
			!!layerFlags(project.content, layer ?? currentStyleTarget()).locked ||
			(style.id === 'font-family' && isMushafFontLocked()) ||
			(styleSearchQuery() !== '' && isStyleInactiveByDependency(category, style))
		);
	}

	/**
	 * Indique si un panneau possède au moins un résultat de recherche.
	 * @param {StylePanel} panel Panneau à vérifier.
	 * @returns {boolean} `true` si le panneau contient un résultat.
	 */
	function panelHasSearchResult(panel: StylePanel): boolean {
		if (panel.id === 'merge')
			return $studioLabels.merge().toLowerCase().includes(styleSearchQuery());
		if (layout && panel.id === 'layout') return !!layoutMatches;
		if (panel.id === 'misc')
			return ['hifz', $LL.style.hifzMode(), $LL.style.enableHifzMode()].some((label) =>
				label.toLowerCase().includes(styleSearchQuery())
			);

		return getPanelCategories(panel).some((category) => {
			const headerStyle = getCategoryHeaderStyle(category);
			return (
				getVisibleStyles(category, panel).length > 0 ||
				(!!headerStyle && matchesStyleSearch(headerStyle, category))
			);
		});
	}

	$effect(() => {
		if (libraryQuery || navigation) return;
		if (globalState.getStylesState.currentSelection !== 'translation') return;
		ensureCurrentTranslationSelection();
	});

	$effect(() => {
		if (libraryQuery || navigation) return;
		const panels = stylePanels();
		if (panels.some((panel) => panel.id === globalState.getStylesState.currentPanel)) return;
		globalState.getStylesState.currentPanel = panels[0]?.id ?? '';
	});

	$effect(() => {
		if (libraryQuery || navigation) return;
		const categoryId = globalState.getStylesState.scrollAndHighlight;
		if (!categoryId) return;
		revealSettings?.();

		const key = inspector.keyframe;
		const property =
			key && canLayout && layer
				? (Object.keys(textDefaults) as TextProperty[]).find(
						(id) => textStyle(project, layer, id)?.id === key.id
					)
				: undefined;
		const panels = stylePanels();
		const panel =
			(property
				? panels.find((p) => p.id === 'layout')
				: key &&
					panels.find((p) =>
						getPanelCategories(p).some((c) =>
							getVisibleStyles(c, p).some((s) => s.id === (key.parent ?? key.id))
						)
					)) ?? panels.find((candidate) => candidate.categoryIds.includes(categoryId));
		globalState.getStylesState.currentPanel = panel?.id ?? stylePanels()[0]?.id ?? '';
		if (panel?.categoryNavigation) {
			globalState.getStylesState.activePanelCategoryIds[panel.id] = categoryId;
		}
		globalState.getStylesState.searchQuery = '';

		void tick().then(() => {
			if (key) {
				inspector.keyframe = undefined;
				const parent = key.parent ? `[data-style="${CSS.escape(key.parent)}"] ` : '';
				const control = stylesContainer?.querySelector(
					property
						? `[data-property="${property}"]`
						: `${parent}[data-style="${CSS.escape(key.id)}"]`
				);
				if (control) {
					control.scrollIntoView({ block: 'center' });
					control.animate(
						[{ backgroundColor: 'var(--accent-primary)' }, { backgroundColor: 'transparent' }],
						850
					);
					return;
				}
			}
			const element = stylesContainer?.querySelector(`[data-category="${categoryId}"]`);
			if (!element) return;

			element.querySelector<HTMLButtonElement>('.section-title[aria-expanded=false]')?.click();
			if (overlay) {
				stylesContainer?.scrollTo({ top: 0 });
				return;
			}
			element.scrollIntoView({ behavior: 'smooth', block: 'start' });
			stylesContainer?.querySelector('.highlight')?.classList.remove('highlight');
			element.classList.add('highlight');
			setTimeout(() => element.classList.remove('highlight'), 900);
		});

		globalState.getStylesState.scrollAndHighlight = null;
	});
	$effect(() => {
		void project.projectEditorState.stylesEditor.currentPanel;
		if (!navigation && stylesContainer) stylesContainer.scrollTop = 0;
	});
</script>

{#if navigation && layer}
	<LibraryHeader {layer} panels={stylePanels()} {getPanelLabel} />
{:else}
	<div
		class:studio={studio && !libraryQuery}
		class={libraryQuery
			? 'contents'
			: 'bg-secondary h-full min-h-0 border border-color mx-0.5 rounded-xl relative flex flex-col shadow'}
	>
		{#if libraryQuery}
			<EffectResults results={hits} settings={inspectorResults} />
			{#if showEmpty && !hits.length && !inspectorResults.length}<p>
					{$LL.style.noMatchingStyles()}
				</p>{/if}
		{:else if presetLibraryOpen}
			{#key project}<PresetLibrary onBack={closePresetLibrary} />{/key}
		{:else}
			{#if layer}
				<div class="studio-search">
					<InspectorSearch
						library
						label={$LL.style.searchStyles()}
						bind:query={globalState.getStylesState.searchQuery}
					/>
				</div>
			{/if}
			<div class="settings-content" bind:this={compactContainer} onscroll={rememberPosition}>
				{#if layer && globalState.getStylesState.currentPanel !== 'effect'}
					{@const current = stylePanels().find(
						(p) => p.id === globalState.getStylesState.currentPanel
					)}
					{#if current && (!current.categoryIds.includes('overlay') || styleSearchQuery())}
						<div class="px-(--studio-pad) shrink-0">
							<StudioHeading title={getPanelLabel(current)} {layer} preview={false} />
						</div>
					{/if}
				{/if}
				<StyleEditorHeader
					{layer}
					panels={stylePanels()}
					{openPresetLibrary}
					{getPanelLabel}
					{selectPanel}
				/>
				<div
					class="style-settings-scroll flex-1 min-h-0 overflow-y-auto px-3 py-3 max-lg:px-2"
					bind:this={desktopContainer}
					onscroll={rememberPosition}
				>
					{#if !layout && globalState.getStylesState.getCurrentSelection() === 'global' && globalState.selectedStyleSubtitles.length > 0}
						<div class="style-empty-state border-amber-400/40 bg-amber-500/10 text-amber-100">
							<span class="material-icons-outlined text-xl">info</span>
							<p>{$LL.editor.cannotEditGlobalWithSelection()}</p>
						</div>
					{:else if globalState.getStylesState.currentSelection === 'translation' && globalState.getProjectTranslation.addedTranslationEditions.length === 0}
						<div class="style-empty-state">
							<span class="material-icons-outlined text-xl">translate</span>
							<p>{$LL.editor.noTranslationsYet()}</p>
						</div>
					{:else if styleSearchQuery() !== '' && visiblePanels().length === 0 && !hits.length}
						<EmptySearch message={$LL.style.noMatchingStyles()} clear={clearSearch} />
						{#if layer}
							<StyleSearchResults
								query={styleSearchQuery()}
								{layer}
								panels={stylePanels()}
								clear={clearSearch}
							/>
						{/if}
					{:else}
						<EffectResults results={hits} />
						{#each visiblePanels() as panel (panel.id)}
							<div
								id={'style-panel-' + panel.id}
								class="style-panel-content"
								aria-label={getPanelLabel(panel)}
							>
								{#if panel.id === 'effect' && selectedEffect}
									<StyleLibrary layer={selectedEffect.scope.layer} />
								{:else if panel.id === 'merge' && visualMergeSelection}
									{@const targets = [
										{
											id: 'arabic',
											label:
												project.kind === 'speech' ? $LL.editor.mergeArabic() : $LL.editor.arabic(),
											icon: 'text_fields'
										},
										...editions.map((e) => ({
											id: e.name,
											label: e.author || e.title || e.name,
											icon: 'translate'
										})),
										{ id: '*', label: $LL.editor.mergeBoth(), icon: 'layers' }
									]}
									<div class="mx-(--studio-pad) flex flex-col gap-2">
										<div class="mb-1 flex flex-col gap-1">
											{#if !display.compact}
												<span class="text-sm font-medium">
													{$LL.editor.touchTimeline.selectedClips({
														count: visualMergeSelection.clips.length
													})}
												</span>
											{/if}
											<span class="text-xs text-secondary"
												>{$LL.editor.visualMergeDescription()}</span
											>
										</div>
										{#each targets as target (target.id)}
											<button
												type="button"
												class="flex items-center gap-3 border border-color text-sm disabled:opacity-50"
												data-testid={target.id === 'arabic'
													? 'Merge Arabic'
													: target.id === '*'
														? 'Merge Both'
														: undefined}
												data-merge-target={target.id}
												disabled={target.id === '*'
													? editions.some(
															(e) => project.content.timeline.translations[e.name]?.locked
														)
													: project.content.timeline.translations[target.id]?.locked}
												onclick={() => applyVisualMerge(target.id)}
											>
												<span class="material-icons-outlined text-lg text-accent"
													>{target.icon}</span
												>
												<span class="flex-1 truncate text-start">{target.label}</span>
												<span class="material-icons-outlined text-base text-secondary"
													>merge_type</span
												>
											</button>
										{/each}
										{#if activeVisualMergeGroupId}
											<button
												type="button"
												class="btn mt-2 flex items-center justify-center gap-2 text-sm"
												onclick={unmergeSelectedVisualGroup}
											>
												<span class="material-icons-outlined text-base">call_split</span>
												{$LL.editor.unmergeGroup()}
											</button>
										{/if}
									</div>
								{:else if panel.id === 'misc'}
									<div class="flex items-center justify-between gap-3">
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
								{:else if layout && panel.id === 'layout'}
									{@const element = overlay && getCategoriesToDisplay().find((c) => c.id === layer)}
									{#if element && element.ui?.headerStyle && !isFeatureEnabled(element.ui.headerStyle, element)}
										<div inert class="opacity-50">{@render layout?.()}</div>
									{:else}
										{@render layout?.()}
									{/if}
								{:else}
									{#if panel.categoryNavigation && styleSearchQuery() === ''}
										<div
											use:choiceKeys
											class="style-category-tabs panel-tabs"
											aria-label={getPanelLabel(panel)}
										>
											{#each getPanelCategories(panel) as category (category.id)}
												{@const categoryLabel = getStyleName(
													styleLabelId(category.id, globalState.currentProject?.kind === 'speech'),
													$LL
												)}
												<button
													type="button"
													aria-pressed={getActivePanelCategoryId(panel) === category.id}
													class:style-category-tab-active={getActivePanelCategoryId(panel) ===
														category.id}
													class="style-category-tab"
													onclick={() => selectPanelCategory(panel.id, category.id)}
												>
													<span class="material-icons-outlined text-[16px]!">{category.icon}</span>
													<span>{categoryLabel}</span>
												</button>
											{/each}
										</div>
									{/if}

									{@const categories = getVisiblePanelCategories(panel)}
									{@const basics =
										layout &&
										panel.id === 'essentials' &&
										!styleSearchQuery() &&
										categories.some((c) => c.id === 'text')
											? categories.find((c) => c.id === 'general')
											: undefined}
									{#each categories.filter((c) => c !== basics && (!addingZone || c.id !== 'video-frame')) as category (category.id)}
										{@const visibleStyles =
											basics && category.id === 'text'
												? [...getVisibleStyles(basics, panel), ...getVisibleStyles(category, panel)]
												: getVisibleStyles(category, panel)}
										{@const styleGroups = getStyleControlGroups(category, visibleStyles)}
										{@const headerStyle = getCategoryHeaderStyle(category)}
										{#if visibleStyles.length > 0 || (headerStyle && (styleSearchQuery() === '' || matchesStyleSearch(headerStyle, category)))}
											<StyleCategoryBlock
												bind:addingZone
												compactSections={!!layout || display.compact}
												quran={panel.id === 'quran'}
												{category}
												{visibleStyles}
												{styleGroups}
												{headerStyle}
												target={custom ? layer! : currentStyleTarget()}
												searchActive={styleSearchQuery() !== ''}
												mushafFontLocked={isMushafFontLocked()}
												{openMushaf}
												{isStyleDisabled}
												{getStyleUiCopy}
											/>
										{/if}
									{/each}
								{/if}
							</div>
						{/each}
					{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.studio {
		border: 0;
		box-shadow: none;
		margin: 0;
		min-height: 0;
		flex: 1;
		border-radius: 0;
	}
	.studio .style-settings-scroll {
		scrollbar-gutter: stable;
		padding: 0;
		overflow-x: hidden;
	}
	.studio .style-panel-content {
		gap: 0;
	}
	#style-panel-merge button {
		min-height: 44px;
		padding: 10px 12px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--bg-accent) 60%, var(--bg-secondary));
	}
	#style-panel-merge button:enabled:hover {
		background: var(--bg-accent);
	}
	.studio #style-panel-misc {
		padding: 12px 16px;
	}
	.studio .style-category-tabs {
		padding: 6px;
	}
	.studio :global(.style-category-block) {
		border: 0;
		border-radius: 0;
		margin-inline: var(--studio-pad);
		padding: 0;
	}
	.studio :global(.style-category-block + .style-category-block) {
		border-top: 1px solid var(--border-color);
	}
	.studio :global(.style-category-heading) {
		padding: 0;
		min-height: 46px;
		border: none;
		gap: 4px;
		margin: 0;
	}
	.studio :global(.style-category-block-collapsed .style-control-groups) {
		display: none;
	}
	.settings-content {
		display: contents;
	}
	@media (width < 64rem) {
		.settings-content {
			display: block;
			overflow-y: auto;
			min-height: 0;
		}
		.style-settings-scroll {
			overflow: visible;
		}
	}

	.style-panel-content {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.style-category-tabs {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.35rem;
		margin-bottom: 0.1rem;
	}

	.style-category-tab {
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

	.style-category-tab > span:last-child {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.style-category-tab:hover {
		border-color: var(--border-color);
		color: var(--text-primary);
	}

	.style-category-tab-active,
	.style-category-tab-active:hover {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 28%, var(--bg-secondary));
		color: var(--text-primary);
	}

	:global(.style-category-block.highlight) {
		animation: none;
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary));
	}

	.style-empty-state {
		display: flex;
		min-height: 8rem;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		padding: 1rem;
		border: 1px dashed var(--border-color);
		border-radius: 0.75rem;
		background: color-mix(in srgb, var(--bg-accent) 45%, transparent);
		color: var(--text-secondary);
		font-size: 0.8rem;
		text-align: center;
	}
</style>
