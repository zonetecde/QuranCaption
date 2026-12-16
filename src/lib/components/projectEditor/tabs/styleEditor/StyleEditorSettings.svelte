<script lang="ts">
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import { isTextProperty } from '$lib/classes/styles/textProperties';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { studioLabels } from './studioLabels';
	import {
		textClipIds,
		textSelection,
		isSubtitleLayer
	} from '$lib/editor/selection/textSelection.svelte';
	import { tick, untrack, type Snippet } from 'svelte';
	import PresetLibrary from './presets/components/PresetLibrary.svelte';
	import {
		CustomTextClip,
		PredefinedSubtitleClip,
		ClipWithTranslation
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import type { Category, Style, StyleName } from '$lib/classes/styles';
	import {
		SpeechTranslation,
		VerseTranslation
	} from '$lib/classes/translations/Translation.svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import CustomContentPanel from './custom/CustomContentPanel.svelte';
	import StyleCategoryBlock from './StyleCategoryBlock.svelte';
	import StyleEditorHeader from './StyleEditorHeader.svelte';
	import { getVisibleCustomStyles } from './custom/customContentStyleUtils';
	import { styleLabelId, isStyleInactive } from './styleDependencies';
	import { isGlobalClipStyleId } from '$lib/classes/styles/styleRuntime';
	import type {
		StyleControlGroup,
		StyleGroupCopyKey,
		StylePanel,
		StyleUiCopyKey
	} from './styleEditorTypes';

	type FeatureState = 'active' | 'inactive' | 'mixed';

	let {
		layer,
		layout,
		layoutMatches,
		presetLibraryOpen,
		revealSettings,
		openPresetLibrary,
		closePresetLibrary
	}: {
		layer?: string;
		layout?: Snippet;
		layoutMatches?: boolean;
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
	const canLayout = $derived(
		layer &&
			!['global', 'overlay', 'ayah-container'].includes(layer) &&
			(!isSubtitleLayer(project, layer) ||
				globalState.getStylesState.getCurrentSelection() === layer)
	);
	let desktopContainer: HTMLDivElement | undefined = $state();
	let compactContainer: HTMLDivElement | undefined = $state();
	const stylesContainer = $derived(display.compact ? compactContainer : desktopContainer);

	/** Mémorise le défilement du panneau actif uniquement. @param {Event} event Défilement. @returns {void} */
	function rememberPosition(event: Event): void {
		if (stylesContainer && event.currentTarget === stylesContainer)
			globalState.getStylesState.scrollPosition = stylesContainer.scrollTop;
	}

	$effect(() => {
		const container = stylesContainer;
		if (container) container.scrollTop = untrack(() => globalState.getStylesState.scrollPosition);
	});

	const activeClipIds = $derived(getSelectedStyleClipIds());
	let styleGuideCopy = $derived($LL.editor);

	const currentStyleTarget = $derived(() => globalState.getStylesState.getCurrentSelection());
	const styleSearchQuery = $derived(() =>
		globalState.getStylesState.searchQuery.toLowerCase().trim()
	);
	const hasWordByWordTimestamps = $derived(() =>
		globalState.getSubtitleTrack.hasWordByWordTimestamps()
	);

	const showHifz = $derived(
		project.kind !== 'speech' &&
			currentStyleTarget() === 'global' &&
			(!styleSearchQuery() ||
				['hifz', $LL.style.hifzMode(), $LL.style.enableHifzMode()].some((label) =>
					label.toLowerCase().includes(styleSearchQuery())
				))
	);
	const stylePanels = $derived(() => getStylePanels());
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
		const categories = globalState.getVideoStyle.getStylesOfTarget(target).categories;
		if (custom) return [];
		if (layer === 'global') return categories.filter((c) => c.ui?.panel.id !== 'on-screen');
		if (overlay) return categories.filter((c) => c.id === layer);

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
			let panelMetadata = category.ui?.panel;
			if (
				!panelMetadata ||
				(!display.compact && ['positioning', 'animation'].includes(category.id))
			)
				continue;
			if (layout && panelMetadata.id === 'effects')
				panelMetadata = { ...panelMetadata, id: 'appearance' };

			const panel = panels.get(panelMetadata.id) ?? {
				id: panelMetadata.id,
				icon: panelMetadata.icon,
				label: panelMetadata.label,
				order: panelMetadata.order,
				categoryNavigation: !overlay && panelMetadata.categoryNavigation,
				categoryIds: []
			};
			panel.categoryIds.push(category.id);
			panels.set(panel.id, panel);
		}

		const availablePanels = [...panels.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

		if (
			currentStyleTarget() === 'global' &&
			!overlay &&
			globalState.selectedStyleVideos.length === 0 &&
			globalState.selectedStyleSubtitles.length === 0
		) {
			availablePanels.push({
				id: 'custom-content',
				icon: 'add_photo_alternate',
				label: 'customElements',
				categoryIds: [],
				customContent: true
			});
		}

		if (canLayout)
			availablePanels.splice(1, 0, {
				id: 'layout',
				icon: 'open_with',
				label: 'groupLayout',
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
		if (panel.id === 'appearance' && layout) return $studioLabels.appearance();
		if (panel.id === 'advanced') return $LL.style.groupAdvanced();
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
		globalState.getStylesState.currentPanel = panelId;
		if (layout && panelId === 'custom-content' && !custom) {
			const first = getCustomStyleClips(project.content).find(
				(clip) => clip instanceof CustomTextClip
			);
			if (first) textSelection(project).layer = 'custom:' + first.id;
		}
		globalState.getStylesState.searchQuery = '';
		stylesContainer?.scrollTo({ top: 0, behavior: 'smooth' });
	}

	/**
	 * Efface la recherche de styles.
	 * @returns {void}
	 */
	function clearSearch(): void {
		globalState.getStylesState.searchQuery = '';
	}

	/**
	 * Masque l'aide de démarrage des styles pour le projet courant.
	 * @returns {void}
	 */
	function dismissStyleGuide(): void {
		ProjectHistoryManager.track('dismiss style guide', () => {
			globalState.currentProject!.projectEditorState.styleGuideDismissed = true;
		});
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
	 * Retourne le type d'aide à afficher pour le panneau WBW courant.
	 * @returns {'arabic' | 'translation' | null} Type d'aide requis.
	 */
	function getWordByWordHintTarget(): 'arabic' | 'translation' | null {
		const target = globalState.getStylesState.currentSelection;
		if (target === 'arabic' && !hasWordByWordTimestamps()) return 'arabic';
		if (target === 'translation' && !hasTranslationWbwMappings()) {
			return 'translation';
		}
		return null;
	}

	/**
	 * Indique si la traduction sélectionnée possède au moins un mapping WBW.
	 * @returns {boolean} `true` si une range WBW existe pour cette édition.
	 */
	function hasTranslationWbwMappings(): boolean {
		const target = globalState.getStylesState.currentSelectionTranslation;

		return globalState.getSubtitleTrack.clips.some((clip) => {
			if (!(clip instanceof ClipWithTranslation)) return false;
			const translation = clip.translations?.[target];
			if (translation instanceof SpeechTranslation)
				return Object.values(translation.parts).some((part) => part.wbwRanges?.length);
			return translation instanceof VerseTranslation && translation.wbwRanges.length > 0;
		});
	}

	/**
	 * Masque les styles incompatibles avec la cible ou une sélection locale.
	 * @param {Category} category Catégorie du style.
	 * @param {Style} style Style évalué.
	 * @returns {boolean} `true` si le style ne doit jamais être affiché dans ce contexte.
	 */
	function isStyleUnsupported(category: Category, style: Style): boolean {
		if (style.id === 'fade-duration') return true;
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
		const selectedVideos = globalState.selectedStyleVideos.length > 0;

		const speech = globalState.currentProject?.kind === 'speech';
		const target = currentStyleTarget();
		if (['salawat-as-symbol', 'text-orientation'].includes(style.id))
			return !speech || target !== 'arabic';
		if (speech && selection !== 'global') {
			const quran = target.endsWith('-quran');
			const reference = quran || target.endsWith('-citation');
			if (
				[
					'riwayah',
					'verse-number-new-line',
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
		if (style.id === 'verse-number-new-line' && selection !== 'arabic') return true;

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

		if (
			category.id === 'word-by-word-highlight' &&
			['wbw-always-show-verse-number', 'wbw-show-current-word-only'].includes(style.id) &&
			selection !== 'arabic'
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
		return isStyleInactive(
			currentStyleTarget(),
			category.id,
			style.id,
			(key) => getEffectiveStyleValues(key, category),
			category.id === 'word-by-word-highlight' && getWordByWordHintTarget() !== null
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

	/**
	 * Retourne les styles pertinents à afficher dans une catégorie.
	 * @param {Category} category Catégorie à filtrer.
	 * @returns {Style[]} Styles visibles.
	 */
	function getVisibleStyles(category: Category): Style[] {
		const styles = getDisplayCategoryStyles(category);
		const headerStyleId = category.ui?.headerStyle;

		return styles.filter((style) => {
			if (style.id === headerStyleId) return false;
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
		if (!definitions) return [{ styles }];

		const stylesById = new Map(styles.map((style) => [style.id, style]));
		const groups: StyleControlGroup[] = definitions
			.map(({ id, styleIds, layerControl }) => ({
				label: getStyleGroupCopyKey(id),
				layerControl,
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

		return groups.length > 1 || groups.some((group) => group.layerControl) ? groups : [{ styles }];
	}

	/**
	 * Indique si un style rendu par la recherche doit être désactivé.
	 * @param {Category} category Catégorie du style.
	 * @param {Style} style Style évalué.
	 * @returns {boolean} `true` si le style ne peut pas être modifié dans son contexte actuel.
	 */
	function isStyleDisabled(category: Category, style: Style): boolean {
		return (
			(style.id === 'font-family' && isMushafFontLocked()) ||
			(category.id === 'word-by-word-highlight' &&
				['wbw-line-background-position', 'wbw-line-background-height'].includes(style.id) &&
				isFeatureEnabled('line-background-enable')) ||
			(styleSearchQuery() !== '' && isStyleInactiveByDependency(category, style))
		);
	}

	/**
	 * Indique si un panneau possède au moins un résultat de recherche.
	 * @param {StylePanel} panel Panneau à vérifier.
	 * @returns {boolean} `true` si le panneau contient un résultat.
	 */
	function panelHasSearchResult(panel: StylePanel): boolean {
		if (panel.id === 'layout') return !!layoutMatches;
		if (panel.categoryIds.includes('general') && showHifz) return true;
		if (panel.customContent) {
			return getCustomStyleClips(globalState.currentProject!.content).some((clip) => {
				if (!(clip instanceof CustomTextClip) || (custom && layer !== 'custom:' + clip.id))
					return false;
				const category = clip.category;
				return !!category && getVisibleCustomStyles(category, styleSearchQuery()).length > 0;
			});
		}

		return getPanelCategories(panel).some((category) => {
			const headerStyle = getCategoryHeaderStyle(category);
			return (
				getVisibleStyles(category).length > 0 ||
				(!!headerStyle && matchesStyleSearch(headerStyle, category))
			);
		});
	}

	$effect(() => {
		if (globalState.getStylesState.currentSelection !== 'translation') return;
		ensureCurrentTranslationSelection();
	});

	$effect(() => {
		const panels = stylePanels();
		if (panels.some((panel) => panel.id === globalState.getStylesState.currentPanel)) return;
		globalState.getStylesState.currentPanel = panels[0]?.id ?? '';
	});

	$effect(() => {
		const categoryId = globalState.getStylesState.scrollAndHighlight;
		if (!categoryId) return;
		revealSettings?.();

		const panel = stylePanels().find((candidate) =>
			candidate.customContent
				? categoryId.startsWith('custom:')
				: candidate.categoryIds.includes(categoryId)
		);
		globalState.getStylesState.currentPanel = panel?.id ?? stylePanels()[0]?.id ?? '';
		if (panel?.categoryNavigation || panel?.customContent) {
			globalState.getStylesState.activePanelCategoryIds[panel.id] = categoryId;
		}
		globalState.getStylesState.searchQuery = '';

		void tick().then(() => {
			const element = stylesContainer?.querySelector(`[data-category="${categoryId}"]`);
			if (!element) return;

			element.querySelector<HTMLButtonElement>('[aria-expanded=false]')?.click();
			element.scrollIntoView({ behavior: 'smooth', block: 'start' });
			stylesContainer?.querySelector('.highlight')?.classList.remove('highlight');
			element.classList.add('highlight');
			setTimeout(() => element.classList.remove('highlight'), 900);
		});

		globalState.getStylesState.scrollAndHighlight = null;
	});
</script>

<div
	class:studio={!!layout}
	class="bg-secondary h-full min-h-0 border border-color mx-0.5 rounded-xl relative flex flex-col shadow"
>
	{#if presetLibraryOpen}
		<PresetLibrary onBack={closePresetLibrary} />
	{:else}
		<div class="settings-content" bind:this={compactContainer} onscroll={rememberPosition}>
			<StyleEditorHeader panels={stylePanels()} {openPresetLibrary} {getPanelLabel} {selectPanel} />
			<div
				class="style-settings-scroll flex-1 min-h-0 overflow-y-auto px-3 py-3 max-lg:px-2"
				bind:this={desktopContainer}
				onscroll={rememberPosition}
			>
				{#if !layout && globalState.settings?.persistentUiState.showFirstVideoGuide !== false && !globalState.currentProject!.projectEditorState.styleGuideDismissed}
					<section class="style-start-guide">
						<div class="style-guide-icon" aria-hidden="true">
							<span class="material-icons-outlined">style</span>
						</div>
						<div class="min-w-0 flex-1">
							<h2>{styleGuideCopy.styleGuideTitle()}</h2>
							<p>{styleGuideCopy.styleGuideDescription()}</p>
							<div class="style-guide-actions">
								<button type="button" class="btn-accent" onclick={openPresetLibrary}>
									<span class="material-icons-outlined">dashboard_customize</span
									>{$LL.editor.presetsLabel()}
								</button>
								<button type="button" class="btn" onclick={dismissStyleGuide}
									>{styleGuideCopy.customizeStyles()}</button
								>
							</div>
						</div>
						<button
							type="button"
							class="style-guide-close"
							aria-label={$LL.common.close()}
							onclick={dismissStyleGuide}
						>
							<span class="material-icons">close</span>
						</button>
					</section>
				{/if}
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
				{:else if styleSearchQuery() !== '' && visiblePanels().length === 0}
					<div class="style-empty-state">
						<span class="material-icons-outlined text-xl">search_off</span>
						<p>{getStyleUiCopy('noMatchingStyles')}</p>
						<button type="button" class="btn mt-2 px-3 py-1.5 text-xs" onclick={clearSearch}>
							{$LL.editor.clearSearch()}
						</button>
					</div>
				{:else}
					{#each visiblePanels() as panel (panel.id)}
						<div
							id={'style-panel-' + panel.id}
							class="style-panel-content"
							aria-label={getPanelLabel(panel)}
						>
							{#if styleSearchQuery() !== '' && panel.customContent}
								<div class="style-panel-result-heading">
									<span class="material-icons-outlined text-accent text-[18px]!">{panel.icon}</span>
									<h3>{getPanelLabel(panel)}</h3>
								</div>
							{/if}

							{#if panel.id === 'layout'}
								{@render layout?.()}
							{:else if panel.customContent}
								<CustomContentPanel {layer} />
							{:else}
								{#if panel.categoryNavigation && styleSearchQuery() === ''}
									<div class="style-category-tabs" aria-label={getPanelLabel(panel)}>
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

								{#each getVisiblePanelCategories(panel) as category (category.id)}
									{@const visibleStyles = getVisibleStyles(category)}
									{@const styleGroups = getStyleControlGroups(category, visibleStyles)}
									{@const headerStyle = getCategoryHeaderStyle(category)}
									{#if (showHifz && category.id === 'general') || visibleStyles.length > 0 || (headerStyle && (styleSearchQuery() === '' || matchesStyleSearch(headerStyle, category))) || category.id === 'word-by-word-highlight'}
										<StyleCategoryBlock
											{showHifz}
											{category}
											{visibleStyles}
											{styleGroups}
											{headerStyle}
											target={currentStyleTarget()}
											searchActive={styleSearchQuery() !== ''}
											mushafFontLocked={isMushafFontLocked()}
											wordByWordHint={getWordByWordHintTarget()}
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
		padding: 0;
		scrollbar-width: thin;
		overflow-x: hidden;
	}
	.studio .style-panel-content {
		gap: 0;
	}
	.studio .style-category-tabs {
		padding: 6px;
	}
	.studio :global(.style-category-block) {
		border: 0;
		border-bottom: 1px solid var(--border-color);
		border-radius: 0;
		padding: 5px 9px;
	}
	.studio :global(.style-category-heading) {
		padding: 0;
		min-height: 28px;
		border: none;
		gap: 4px;
		margin: 0;
	}
	.studio :global(.style-category-block-collapsed .style-control-groups) {
		display: none;
	}
	.studio :global(.style-control-direct) {
		padding: 4px 0;
	}
	.studio :global(.style-control-direct-header) {
		padding: 0;
		min-height: 23px;
	}

	.studio :global(.style-control-direct-header > div) {
		gap: 3px;
		min-width: 0;
	}
	.studio :global(.style-control-direct-header > div:first-child) {
		flex: 1;
	}
	.studio :global(.style-control-direct-header span) {
		overflow-wrap: anywhere;
	}
	.studio :global(.style-control-direct .style-info-trigger) {
		min-width: 14px;
		min-height: 16px;
		width: 14px;
		opacity: 0.6;
	}
	.studio :global(.style-control-direct input[type='number']) {
		width: 62px;
		flex-shrink: 0;
		border: 1px solid var(--border-color);
		border-radius: 4px;
		background: var(--bg-primary);
		padding-inline: 5px;
		cursor: text;
	}
	.studio :global(button.reset),
	.studio :global(.keyframe-controls button) {
		min-width: 18px;
		min-height: 20px;
		width: 18px;
		height: 20px;
	}
	.studio :global(.keyframe-controls) {
		padding: 0;
		border: 0;
		background: transparent;
	}
	.studio :global(.style-control-direct .style-control-direct-header) {
		padding: 0;
		min-height: 24px;
	}
	.studio :global(.style-control-number .style-control-direct-body) {
		padding: 0;
	}
	.studio
		:global(
			.style-control-number:not(.style-control-direct-mixed, .style-control-direct-overridden):not(
					:has(.keyframe-nav)
				)
		) {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(98px, 1.4fr) auto;
		align-items: center;
		gap: 3px;
	}
	.studio
		:global(
			.style-control-number:not(.style-control-direct-mixed, .style-control-direct-overridden):not(
					:has(.keyframe-nav)
				)
				> .style-heading
		) {
		display: contents;
	}
	.studio :global(.style-control-number > .style-heading > div:last-child) {
		order: 1;
	}
	.studio :global(.style-control-direct-body .style-color-picker) {
		min-width: 0;
	}
	.studio :global(.style-control-direct input[data-custom-dimension]) {
		width: 40%;
	}
	.studio :global(.style-control-direct select) {
		min-width: 0;
	}

	.studio :global(.style-control-direct-header > div:first-child > span:first-child) {
		display: none;
	}
	.studio :global(.style-control-direct-header .text-sm) {
		font-size: 12px;
	}
	.studio :global(.style-control-direct-body) {
		padding: 0;
		margin: 0;
	}
	.studio
		:global(
			.style-control-direct-body input:not([type='range'], [type='checkbox'], [type='color'])
		),
	.studio :global(.style-control-direct-body select) {
		height: 27px;
		font-size: 12px;
		padding-block: 2px;
	}
	.studio :global(.style-control-direct-body p) {
		padding: 3px 0;
	}
	.studio :global(.style-control-groups) {
		gap: 0;
	}
	.studio :global(.style-control-group-heading) {
		padding-top: 5px;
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

	.style-panel-result-heading {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--text-primary);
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

	.style-start-guide {
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
		margin-bottom: 0.75rem;
		border: 1px solid color-mix(in srgb, var(--accent-primary) 38%, var(--border-color));
		border-radius: 0.75rem;
		padding: 0.75rem;
		background: linear-gradient(
			135deg,
			color-mix(in srgb, var(--accent-primary) 11%, var(--bg-secondary)),
			var(--bg-secondary)
		);
	}
	.style-guide-icon {
		display: flex;
		height: 2.25rem;
		width: 2.25rem;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		border-radius: 0.65rem;
		background: color-mix(in srgb, var(--accent-primary) 15%, transparent);
		color: var(--accent-primary);
	}
	.style-start-guide h2 {
		color: var(--text-primary);
		font-size: 0.78rem;
		font-weight: 700;
	}
	.style-start-guide p {
		margin-top: 0.18rem;
		color: var(--text-secondary);
		font-size: 0.65rem;
		line-height: 1.4;
	}
	.style-guide-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-top: 0.6rem;
	}
	.style-guide-actions button {
		display: flex;
		min-height: 2rem;
		align-items: center;
		gap: 0.3rem;
		border-radius: 0.45rem;
		padding: 0.35rem 0.6rem;
		font-size: 0.62rem;
		font-weight: 700;
	}
	.style-guide-actions .material-icons-outlined {
		font-size: 0.95rem;
	}
	.style-guide-close {
		display: flex;
		height: 1.75rem;
		width: 1.75rem;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		border-radius: 9999px;
		color: var(--text-secondary);
	}
	.style-guide-close:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.style-guide-close .material-icons {
		font-size: 1rem;
	}
</style>
