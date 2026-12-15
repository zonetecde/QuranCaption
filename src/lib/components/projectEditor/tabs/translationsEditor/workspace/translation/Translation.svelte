<script lang="ts">
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { tick } from 'svelte';
	import { touchWordSelection } from '$lib/components/projectEditor/selection/touchWordSelection';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { type Edition } from '$lib/classes/translations/Edition';
	import {
		getInlineStyleCss,
		getInlineStyleFlagsForWordIndex,
		getTranslationTrimUnitCount,
		getTranslationTrimUnits,
		sliceTranslationTrimUnits,
		tokenizeTranslationText,
		type TranslationInlineStyleFlags,
		type TranslationInlineTextSegment,
		VerseTranslation
	} from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';
	import { onDestroy, onMount } from 'svelte';
	import { slide } from 'svelte/transition';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import TranslationWordSelector from './TranslationWordSelector.svelte';

	const LL_ = get(LL);
	const project = globalState.currentProject!;

	let {
		edition,
		subtitle = $bindable<SubtitleClip>(),
		previousSubtitle
	}: {
		edition: Edition;
		subtitle: SubtitleClip;
		previousSubtitle?: SubtitleClip;
	} = $props();

	const locked = $derived(
		project.content.timeline.getSubtitleTrack().locked ||
			project.content.timeline.translations[edition.name]?.locked === true
	);
	let translation = $derived(() => {
		return subtitle.getTranslation(edition) as VerseTranslation;
	});

	let translationsEditorState = $derived(() => project.projectEditorState.translationsEditor);
	let isInlineStyleMode = $derived(() => translationsEditorState().isInlineStyleMode);
	let isTranslationWbwMappingMode = $derived(
		() =>
			translation() instanceof VerseTranslation &&
			translationsEditorState().isTranslationWbwMappingMode
	);
	const translationMetadata = $derived(() =>
		translationCatalog.getTranslationMetadata(edition.language)
	);
	const translationDirection = $derived(() => (edition.direction === 'rtl' ? 'rtl' : 'ltr'));

	// Variables pour gérer le glisser-déposer
	let isDragging = $state(false);
	let dragStartIndex = $state(-1);

	let originalTranslation: string = $state('');
	let originalTranslationUnits = $derived(() => getTranslationTrimUnits(originalTranslation));
	let originalTranslationUnitCount = $derived(() =>
		getTranslationTrimUnitCount(originalTranslation)
	);
	let translationInput: HTMLInputElement | null = $state(null);
	let editableTranslationValue: string = $state('');

	let previousSubtitleTranslationStartIndex: number = $state(-1);
	let previousSubtitleTranslationEndIndex: number = $state(-1);
	let manualReviewTimeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
	let lastClickedWordIndex = $state(-1);
	let isTrimHistoryTransaction = false;
	let isTextHistoryTransaction = false;
	let wasWbwMappingMode = false;

	onMount(() => {
		if (translation().type === 'verse') {
			originalTranslation = globalState.getProjectTranslation.getVerseTranslation(
				edition,
				subtitle.getVerseKey()
			);
		}
	});

	onDestroy(() => {
		if (manualReviewTimeoutId) {
			clearTimeout(manualReviewTimeoutId);
			manualReviewTimeoutId = undefined;
		}
		if (isTrimHistoryTransaction || isTextHistoryTransaction) {
			ProjectHistoryManager.cancel();
			isTrimHistoryTransaction = false;
			isTextHistoryTransaction = false;
		}
	});

	$effect(() => {
		// Si le sous-titre d'avant est la continuité du verset:
		if (
			translation().type === 'verse' &&
			previousSubtitle &&
			previousSubtitle.type === 'Subtitle' &&
			previousSubtitle.verse === subtitle.verse &&
			previousSubtitle.surah === subtitle.surah
		) {
			const previousSubtitleTranslation = previousSubtitle.getTranslation(
				edition
			) as VerseTranslation;
			// Alors on highlight toute la traduction du sous-titre précédent
			const isTranslationLocked =
				locked ||
				(translation().isStatusComplete() && translation().status !== 'automatically trimmed');

			// Met à jour les indices de début et de fin de la traduction du sous-titre précédent
			if (
				!(
					previousSubtitleTranslation.startWordIndex === 0 &&
					previousSubtitleTranslation.endWordIndex === originalTranslationUnitCount() - 1 &&
					!previousSubtitleTranslation.isBruteForce
				)
			) {
				previousSubtitleTranslationStartIndex = previousSubtitleTranslation.startWordIndex;
				previousSubtitleTranslationEndIndex = previousSubtitleTranslation.endWordIndex;
			}

			// Si c'est la continuité du verset précédent, on met à jour la traduction
			if (
				previousSubtitle.endWordIndex + 1 === subtitle.startWordIndex && // Vérifie que le sous-titre précédent se termine juste avant le début du sous-titre actuel
				previousSubtitleTranslation.status === 'reviewed' && // vérifie que la traduction du sous-titre précédent n'est pas vide
				!previousSubtitleTranslation.isBruteForce // vérifie que la traduction du sous-titre précédent a été trimmed via l'outil
			) {
				// Commence la sélection de la traduction du verset actuel à celle de fin de la traduction du sous-titre précédent
				if (!isTranslationLocked) {
					translation().startWordIndex = previousSubtitleTranslationEndIndex + 1;
					if (translation().startWordIndex > translation().endWordIndex) {
						translation().endWordIndex = originalTranslationUnitCount() - 1;
					}
					updateTranslationText();

					// Si c'est les derniers mots du verset, normalement le trim est fait automatiquement
					// donc on met le status à 'automatically trimmed'
					// sinon on le met à 'to review' car il faut encore trim la fin de la traduction
					if (subtitle.isLastWordsOfVerse) {
						translation().updateStatus('automatically trimmed', edition, project);
					} else {
						translation().updateStatus('to review', edition, project);
					}
				}
			} else if (
				previousSubtitleTranslation.status === 'reviewed' &&
				subtitle.startWordIndex === previousSubtitle.startWordIndex &&
				subtitle.endWordIndex === previousSubtitle.endWordIndex &&
				!isTranslationLocked
			) {
				// Si c'est exactement la même sélection que le sous-titre précédent, alors on applique la même traduction que lui
				translation().startWordIndex = previousSubtitleTranslation.startWordIndex;
				translation().endWordIndex = previousSubtitleTranslation.endWordIndex;
				translation().isBruteForce = previousSubtitleTranslation.isBruteForce;
				translation().text = previousSubtitleTranslation.text;
				translation().copyInlineStylesFrom(previousSubtitleTranslation);
				translation().updateStatus('reviewed', edition, project);
			}
		}
	});

	type TranslationWordItem = {
		text: string;
		wordIndex: number;
		flags: TranslationInlineStyleFlags;
		style: string;
	};

	let arabicWordCount = $derived(
		() => subtitle.getArabicRenderParts().text.split(' ').filter(Boolean).length
	);
	let arabicWords = $derived(() => subtitle.getArabicRenderParts().text.split(' ').filter(Boolean));
	let wbwTranslationWords = $state<string[]>([]);
	let wbwTranslationRequestId = 0;
	let wbwTranslationDirection = $derived(() =>
		WbwTranslationService.getLanguageDirection(
			globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en'
		)
	);

	$effect(() => {
		const language = globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en';
		const requestId = ++wbwTranslationRequestId;

		void WbwTranslationService.getWordsForRange(
			language,
			subtitle.surah,
			subtitle.verse,
			subtitle.startWordIndex,
			subtitle.endWordIndex
		)
			.then((translatedWords) => {
				if (requestId === wbwTranslationRequestId) {
					wbwTranslationWords = translatedWords;
				}
			})
			.catch(() => {
				if (requestId === wbwTranslationRequestId) {
					wbwTranslationWords = [];
				}
			});
	});

	/**
	 * Retourne les toggles de style actuellement actifs dans le panneau de droite.
	 */
	function getCurrentInlineStyleFlags(): TranslationInlineStyleFlags {
		return {
			bold: translationsEditorState().inlineStyleBoldEnabled,
			italic: translationsEditorState().inlineStyleItalicEnabled,
			underline: translationsEditorState().inlineStyleUnderlineEnabled,
			lineBreak: translationsEditorState().inlineStyleLineBreakEnabled,
			color: translationsEditorState().inlineStyleColorEnabled
				? translationsEditorState().inlineStyleColorValue
				: null,
			glow: translationsEditorState().inlineStyleGlowEnabled
				? translationsEditorState().inlineStyleGlowColorValue
				: null
		};
	}

	/**
	 * Indique si au moins un style (bold/italic/underline/new line/color/glow) est actif.
	 */
	function hasActiveInlineStyleFlags(): boolean {
		const flags = getCurrentInlineStyleFlags();
		return (
			flags.bold ||
			flags.italic ||
			flags.underline ||
			Boolean(flags.lineBreak) ||
			Boolean(flags.color) ||
			Boolean(flags.glow)
		);
	}

	/**
	 * Tokenize la traduction trimmee et annote chaque mot avec ses styles inline.
	 */
	function getTrimmedTranslationWords(): TranslationWordItem[] {
		const tokens = tokenizeTranslationText(translation().text);
		return tokens
			.filter((token): token is { text: string; isWord: true; wordIndex: number } =>
				Boolean(token.isWord && token.wordIndex !== null)
			)
			.map((token) => ({
				text: token.text,
				wordIndex: token.wordIndex,
				flags: getInlineStyleFlagsForWordIndex(
					translation().inlineStyleRuns ?? [],
					token.wordIndex
				),
				lineBreak: getInlineStyleFlagsForWordIndex(
					translation().inlineStyleRuns ?? [],
					token.wordIndex
				).lineBreak,
				style: getInlineStyleCss(
					getInlineStyleFlagsForWordIndex(translation().inlineStyleRuns ?? [], token.wordIndex)
				)
			}));
	}

	/**
	 * Construit la liste de segments texte/styles pour le rendu final de la traduction.
	 */
	function getStyledSegments(): TranslationInlineTextSegment[] {
		return translation().getInlineStyledSegments();
	}

	/**
	 * Retourne les ranges WBW valides pour le sous-titre courant.
	 *
	 * @returns {import('$lib/classes/translations/Translation.svelte').TranslationWbwRange[]} Ranges normalisées.
	 */
	function getNormalizedWbwRanges() {
		return translation().getNormalizedWbwRanges(arabicWordCount());
	}

	/**
	 * Retourne la traduction mot à mot affichée pour un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index local du mot arabe.
	 * @returns {string} Traduction WBW ou libellé de secours.
	 */
	function getWbwHelperWordLabel(arabicWordIndex: number): string {
		return (
			wbwTranslationWords[arabicWordIndex] ||
			LL_.editor.translationWbwActiveWord({ index: arabicWordIndex + 1 })
		);
	}

	/**
	 * Retourne les mappings WBW d'un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index local du mot arabe.
	 * @returns {import('$lib/classes/translations/Translation.svelte').TranslationWbwRange[]} Ranges trouvées.
	 */
	function getWbwRangesForArabicWord(arabicWordIndex: number) {
		return getNormalizedWbwRanges().filter((range) => range.arabicWordIndex === arabicWordIndex);
	}

	/**
	 * Indique si une unité de traduction est liée à un mot arabe donné.
	 *
	 * @param {number} arabicWordIndex Index local du mot arabe.
	 * @param {number} unitIndex Index de l'unité trim.
	 * @returns {boolean} `true` si l'unité est mappée.
	 */
	function isWbwUnitMappedToArabicWord(arabicWordIndex: number, unitIndex: number): boolean {
		return getWbwRangesForArabicWord(arabicWordIndex).some(
			(range) => range.startUnitIndex <= unitIndex && unitIndex <= range.endUnitIndex
		);
	}

	/**
	 * Indique si l'unité doit apparaître sélectionnée sur une ligne WBW.
	 *
	 * @param {number} arabicWordIndex Index local du mot arabe.
	 * @param {number} unitIndex Index de l'unité trim.
	 * @returns {boolean} `true` si l'unité est sélectionnée ou déjà mappée.
	 */
	function isWbwUnitSelectedForArabicWord(arabicWordIndex: number, unitIndex: number): boolean {
		return isWbwUnitMappedToArabicWord(arabicWordIndex, unitIndex);
	}

	/**
	 * Retourne le prochain mot arabe non mappé à partir d'un index donné.
	 *
	 * @param {number} fromIndex Index de départ.
	 * @returns {number} Index du prochain mot, ou un index borné si tout est mappé.
	 */
	function getNextUnmappedArabicWordIndex(fromIndex: number): number {
		const mappedIndexes = new Set(getNormalizedWbwRanges().map((range) => range.arabicWordIndex));
		for (let index = fromIndex; index < arabicWordCount(); index++) {
			if (!mappedIndexes.has(index)) return index;
		}
		for (let index = 0; index < Math.min(fromIndex, arabicWordCount()); index++) {
			if (!mappedIndexes.has(index)) return index;
		}
		return Math.max(0, Math.min(arabicWordCount() - 1, fromIndex - 1));
	}

	/**
	 * Applique une plage sélectionnée au mapping WBW d'un mot arabe.
	 *
	 * @param {number} arabicWordIndex Index local du mot arabe.
	 * @param {number} startUnitIndex Début inclusif de la plage sélectionnée.
	 * @param {number} endUnitIndex Fin inclusive de la plage sélectionnée.
	 * @returns {void}
	 */
	function applyWbwMappingSelection(
		arabicWordIndex: number,
		startUnitIndex: number,
		endUnitIndex: number
	): void {
		if (locked || translation().type !== 'verse' || !isTranslationWbwMappingMode()) return;

		const start = Math.min(startUnitIndex, endUnitIndex);
		const end = Math.max(startUnitIndex, endUnitIndex);
		const shouldSelect = !isWbwUnitMappedToArabicWord(arabicWordIndex, start);

		translationsEditorState().translationWbwActiveArabicWordIndex = arabicWordIndex;
		ProjectHistoryManager.track('set translation wbw mapping', () => {
			translation().setWbwUnitRangeSelection(arabicWordIndex, start, end, shouldSelect);
		});
	}

	/**
	 * Supprime le mapping du mot arabe actif.
	 *
	 * @returns {void}
	 */
	function clearCurrentWbwMapping(arabicWordIndex: number): void {
		if (locked) return;
		ProjectHistoryManager.track('clear translation wbw mapping', () => {
			translation().clearWbwRange(arabicWordIndex);
		});
	}

	/**
	 * Supprime tous les mappings WBW de cette traduction.
	 *
	 * @returns {void}
	 */
	function clearAllWbwMappings(): void {
		if (locked) return;
		ProjectHistoryManager.track('clear all translation wbw mappings', () => {
			translation().clearWbwRanges();
		});
		translationsEditorState().translationWbwActiveArabicWordIndex = 0;
	}

	/**
	 * Applique (toggle) les styles actifs à la sélection courante puis nettoie la sélection.
	 */
	function applyInlineStylesFromSelection(startWordIndex: number, endWordIndex: number): void {
		if (locked) return;
		if (translation().type !== 'verse' || !isInlineStyleMode()) return;
		const flags = getCurrentInlineStyleFlags();
		// Rien a appliquer si aucun toggle n'est actif dans le panneau.
		if (!hasActiveInlineStyleFlags()) return;

		ProjectHistoryManager.track('style translation words', () => {
			translation().toggleInlineStyles(startWordIndex, endWordIndex, flags);
		});
	}

	function beginWordSelectionEditing(): void {
		if (locked) return;
		if (
			translation().type !== 'verse' ||
			!translation().isBruteForce ||
			isInlineStyleMode() ||
			isTranslationWbwMappingMode()
		)
			return;
		translation().isBruteForce = false;
	}

	function wordClicked(i: number): void {
		if (locked) return;
		if (translation().type === 'verse' && !isInlineStyleMode() && !isTranslationWbwMappingMode()) {
			beginWordSelectionEditing();
			if (i < translation().startWordIndex) {
				// Si le mot est avant le début de la traduction, on le sélectionne
				translation().startWordIndex = i;
				translation().endWordIndex = i;
			} else if (i > translation().endWordIndex) {
				// Si le mot est après la fin de la traduction, on étend la sélection
				translation().endWordIndex = i;
			} else if (i >= translation().startWordIndex && i <= translation().endWordIndex) {
				// Si le mot est déjà sélectionné, on arrête la traduction à ce mot SI
				// il nécessite review, sinon reset les curseurs sur ce mot
				translation().endWordIndex = i;
				if (lastClickedWordIndex === i) {
					translation().startWordIndex = i;
				}
			}

			lastClickedWordIndex = i;

			updateTranslationText();
			translation().updateStatus('reviewed', edition, project);
		}
	}

	function updateTranslationText(): void {
		translation().setTextAndClearInlineStyles(
			sliceTranslationTrimUnits(
				originalTranslation,
				translation().startWordIndex,
				translation().endWordIndex
			)
		);
	}

	function handleMouseDown(i: number, event: MouseEvent): void {
		if (locked) return;
		if (translation().type === 'verse' && !isInlineStyleMode() && !isTranslationWbwMappingMode()) {
			event.preventDefault();
			ProjectHistoryManager.begin('trim translation');
			beginWordSelectionEditing();
			isTrimHistoryTransaction = true;
			isDragging = true;
			dragStartIndex = i;
			wordClicked(i);
		}
	}

	function handleMouseEnter(i: number): void {
		if (locked) return;
		if (
			isDragging &&
			translation().type === 'verse' &&
			!isInlineStyleMode() &&
			!isTranslationWbwMappingMode()
		) {
			beginWordSelectionEditing();
			const startIndex = Math.min(dragStartIndex, i);
			const endIndex = Math.max(dragStartIndex, i);
			translation().startWordIndex = startIndex;
			translation().endWordIndex = endIndex;
			updateTranslationText();
		}
	}

	function handleMouseUp(): void {
		const shouldFlush = isDragging;
		isDragging = false;
		dragStartIndex = -1;
		if (shouldFlush) {
			ProjectHistoryManager.commit();
			isTrimHistoryTransaction = false;
		}
	}

	// Gestionnaire global pour le mouseup
	function handleGlobalMouseUp(): void {
		if (isDragging) {
			handleMouseUp();
		}
	}

	/**
	 * Convertis les vrais \\n en \\n pour affichage dans l'input traduction
	 */
	function escapeNewlinesForInput(value: string): string {
		return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\\n');
	}

	/**
	 * Convertit les \\n écrit brute en vrai \\n
	 */
	function normalizeInputToTranslation(value: string): string {
		return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\\n/g, '\n');
	}

	/** Bascule la saisie manuelle depuis la case ou le double clic.
	 * @param {boolean} enabled Édition libre de la traduction.
	 * @returns {void}
	 */
	function setManualEdit(enabled: boolean): void {
		if (locked) return;
		ProjectHistoryManager.track('toggle manual translation edit', () => {
			translation().isBruteForce = enabled;
			if (enabled) translation().updateStatus('reviewed', edition, project);
			else updateTranslationText();
		});
		if (enabled) void tick().then(() => translationInput?.focus());
	}

	function handleTranslationInput(event: Event): void {
		if (locked) return;
		const rawValue = (event.target as HTMLInputElement).value;
		editableTranslationValue = rawValue;

		const translationValue = normalizeInputToTranslation(rawValue);
		subtitle.translations[edition.name]?.setTextAndClearInlineStyles(translationValue);
	}

	/**
	 * Demarre une transaction pour grouper l'edition texte de traduction.
	 * @returns {void}
	 */
	function handleTranslationInputFocus(): void {
		if (locked) return;
		ProjectHistoryManager.begin('edit translation text');
		isTextHistoryTransaction = true;
	}

	/**
	 * Termine la transaction d'edition texte et envoie la telemetrie.
	 * @returns {void}
	 */
	function handleTranslationInputBlur(): void {
		if (isTextHistoryTransaction) {
			ProjectHistoryManager.commit();
			isTextHistoryTransaction = false;
		}
	}

	$effect(() => {
		const sourceValue = String(subtitle.translations[edition.name]?.text ?? '');
		const escapedValue = escapeNewlinesForInput(sourceValue);
		if (editableTranslationValue !== escapedValue) {
			editableTranslationValue = escapedValue;
		}
	});

	$effect(() => {
		if (!isTranslationWbwMappingMode()) {
			wasWbwMappingMode = false;
			return;
		}
		if (arabicWordCount() <= 0) return;
		if (!wasWbwMappingMode) {
			translationsEditorState().translationWbwActiveArabicWordIndex =
				getNextUnmappedArabicWordIndex(0);
			wasWbwMappingMode = true;
			return;
		}
		const activeIndex = translationsEditorState().translationWbwActiveArabicWordIndex;
		if (activeIndex < 0 || activeIndex >= arabicWordCount()) {
			translationsEditorState().translationWbwActiveArabicWordIndex =
				getNextUnmappedArabicWordIndex(0);
		}
	});
</script>

<div
	class="flex flex-col gap-3 mt-4 p-4 max-lg:p-2 max-lg:gap-2 max-lg:mt-2 bg-accent border border-color rounded-lg transition-all duration-200 group"
	onmouseleave={() => {
		handleMouseUp();
	}}
>
	{#if translation()}
		{@const status = translation().status}
		{@const isCompleted = translation().isStatusComplete()}

		<!-- En-tête avec flag et info -->
		<div class="flex items-center gap-3 flex-wrap pb-2 border-b border-color">
			<div class="flex items-center gap-2">
				{#if translationMetadata()?.flag}
					<img src={translationMetadata()!.flag} alt={edition.language} class="w-5 h-5 rounded" />
				{:else if translationMetadata()}
					<div class="w-5 h-5 rounded-sm bg-black border border-color shrink-0"></div>
				{/if}
				<div>
					<p class="text-primary text-sm font-medium">{edition.language}</p>
					<p class="text-thirdly text-xs">{edition.author}</p>
				</div>
			</div>

			<div class="ms-auto">
				<div class="flex items-center gap-2">
					<span class="text-xs text-secondary font-medium">{$LL.editor.statusLabel()}</span>
					<div
						class="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors duration-200 {status ===
							'ai error' || status === 'error'
							? 'bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 hover:bg-red-500/30'
							: isCompleted
								? 'bg-green-500/20 text-green-600 dark:text-green-400 border border-green-500/30 hover:bg-green-500/30'
								: 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/30 hover:bg-orange-500/30'}"
					>
						<div
							class="w-1.5 h-1.5 rounded-full {status === 'ai error' || status === 'error'
								? 'bg-red-500'
								: isCompleted
									? 'bg-green-500'
									: 'bg-orange-500'}"
						></div>
						{#if status === 'completed by default'}
							{$LL.editor.completedByDefault()}
						{:else if status === 'automatically trimmed'}
							{$LL.editor.automaticallyTrimmed()}
						{:else if status === 'fetched'}
							{$LL.editor.fetched()}
						{:else if status === 'to review'}
							{$LL.editor.toReview()}
						{:else if status === 'reviewed'}
							{$LL.editor.reviewed()}
						{:else if status === 'ai trimmed'}
							{$LL.editor.aiTrimmed()}
						{:else if status === 'ai error'}
							{$LL.editor.aiError()}
						{:else if status === 'error'}
							{$LL.editor.errorStatus()}
						{:else if status === 'undefined'}
							{$LL.editor.undefinedStatus()}
						{:else}
							{status}
						{/if}
					</div>
				</div>
			</div>
		</div>

		{#if translation().type === 'verse' && !isInlineStyleMode() && !isTranslationWbwMappingMode()}
			<!-- Affiche la traduction complète du verset mot à mot -->
			<div
				class="flex flex-row original-words select-none flex-wrap items-center gap-y-1 duration-300 {translation()
					.isBruteForce
					? 'opacity-[0.14] group-hover:opacity-[0.55]'
					: 'opacity-20 group-hover:opacity-100'}"
				dir={translationDirection()}
				role="presentation"
				use:touchWordSelection={{
					start: handleMouseDown,
					extend: handleMouseEnter,
					finish: handleMouseUp
				}}
				onmouseup={handleGlobalMouseUp}
				transition:slide
			>
				{#each originalTranslationUnits() as unit, i (`${i}-${unit.text}`)}
					{@const isSelected = translation().startWordIndex <= i && i <= translation().endWordIndex}
					{@const isFirstSelected = isSelected && i === translation().startWordIndex}
					{@const isLastSelected = isSelected && i === translation().endWordIndex}
					{@const isSingleSelected =
						isSelected && translation().startWordIndex === translation().endWordIndex}
					{@const selectedEdgeClass =
						translationDirection() === 'rtl'
							? isLastSelected
								? 'translation-word-last-selected'
								: isFirstSelected
									? 'translation-word-first-selected'
									: 'translation-word-middle-selected'
							: isLastSelected
								? 'translation-word-first-selected'
								: isFirstSelected
									? 'translation-word-last-selected'
									: 'translation-word-middle-selected'}
					{@const isPreviousSubtitleTranslation =
						previousSubtitleTranslationStartIndex !== -1 &&
						previousSubtitleTranslationStartIndex <= i &&
						i <= previousSubtitleTranslationEndIndex}
					<button
						class="translation-word text-sm cursor-pointer px-1 py-1 transition-all duration-200 border-2 border-transparent
						{isPreviousSubtitleTranslation && !isSelected
							? 'bg-yellow-500/10 hover:bg-yellow-500/20! hover:border-yellow-400/20! rounded-none border-yellow-400/10'
							: ''}
						{isSelected
							? // Effet jaune si le mot est sélectionné alors que pourtant il ne devrait pas comme c'est la suite de la traduction du verset précédent
								`translation-word-selected ${isPreviousSubtitleTranslation ? 'bg-purple-500/30! border-purple-400/70! hover:bg-purple-500/80! hover:border-purple-400/80!' : ''} text-[var(--text-on-selected-word)] ${
									isSingleSelected
										? 'translation-word-first-selected translation-word-last-selected'
										: selectedEdgeClass
								}`
							: 'translation-word-not-selected text-secondary hover:bg-secondary hover:border-border-color hover:text-primary rounded-md'}
						{isDragging ? 'select-none' : ''}"
						data-word-index={i}
						onmousedown={(event) => handleMouseDown(i, event)}
						onmouseenter={() => handleMouseEnter(i)}
						ondragstart={(event) => event.preventDefault()}
					>
						{unit.text}
					</button>
				{/each}
			</div>
		{/if}

		<!-- Indicateur de sélection - toujours visible -->
		<div class="p-2 bg-secondary border border-color rounded-md relative">
			{#if translation().type === 'verse' && !isInlineStyleMode() && !isTranslationWbwMappingMode()}
				<!-- toggle: brute force -->
				<label
					class="manual-edit absolute top-1 end-1.75 text-primary opacity-40 hover:opacity-100 duration-200 cursor-pointer"
				>
					<span class="text-xs">{$LL.editor.manuallyEdit()}</span>
					<!-- prettier-ignore -->
					<input
						type="checkbox"
						checked={translation().isBruteForce}
						onchange={(event) => setManualEdit(event.currentTarget.checked)}
						class="size-3 max-lg:size-6 [@media(any-pointer:coarse)]:size-6 rounded"
					/>
				</label>
			{/if}

			<p class="text-xs text-thirdly mb-1">
				{isTranslationWbwMappingMode()
					? $LL.editor.translationWbwMapping()
					: isInlineStyleMode()
						? $LL.editor.styledSubtitleTranslation()
						: $LL.editor.subtitleTranslation()}
			</p>

			{#if translation().type === 'verse' && isTranslationWbwMappingMode()}
				<div class="space-y-2">
					<div class="flex justify-end">
						<button
							type="button"
							class="rounded-md border border-red-500/35 px-2 py-1 text-xs text-red-300 hover:bg-red-500/10"
							onclick={clearAllWbwMappings}
						>
							{$LL.editor.clearAllWbwMappings()}
						</button>
					</div>
					{#each arabicWords() as arabicWord, arabicWordIndex (`${subtitle.id}-wbw-map-${arabicWordIndex}-${arabicWord}`)}
						<div class="rounded-lg border border-color bg-primary/30 px-3 py-2">
							<div
								class="mb-2 flex flex-wrap items-center justify-between gap-3 text-xs text-secondary"
							>
								<div class="flex min-w-0 items-center gap-2">
									<span class="font-semibold text-primary arabic text-base" dir="rtl">
										{arabicWord}
									</span>
									<span class="shrink-0" dir={wbwTranslationDirection()}>
										{getWbwHelperWordLabel(arabicWordIndex)}
									</span>
								</div>
								<button
									type="button"
									class="shrink-0 rounded-md border border-color px-2 py-1 hover:bg-accent"
									onclick={() => clearCurrentWbwMapping(arabicWordIndex)}
								>
									{$LL.editor.clearCurrentWbwMapping()}
								</button>
							</div>
							<TranslationWordSelector
								words={getTrimmedTranslationWords()}
								direction={translationDirection()}
								isWordSelected={(wordIndex) =>
									isWbwUnitSelectedForArabicWord(arabicWordIndex, wordIndex)}
								onSelection={(start, end) => applyWbwMappingSelection(arabicWordIndex, start, end)}
							/>
						</div>
					{/each}
				</div>
			{:else if translation().type === 'verse' && isInlineStyleMode()}
				<TranslationWordSelector
					words={getTrimmedTranslationWords()}
					direction={translationDirection()}
					onSelection={applyInlineStylesFromSelection}
				/>
			{:else if translation().type === 'verse' && !translation().isBruteForce}
				<p
					class="reading-text text-sm font-medium whitespace-pre-line"
					dir={translationDirection()}
					ondblclick={() => setManualEdit(true)}
				>
					{#each getStyledSegments() as segment, index (`${index}-${segment.text}`)}
						<span style={getInlineStyleCss(segment)}>
							{segment.text}
							{#if segment.lineBreak}
								<span class="material-icons translation-inline-line-break" aria-hidden="true">
									keyboard_return
								</span>
							{/if}
						</span>
					{/each}
				</p>
			{:else}
				<!-- prettier-ignore -->
				<input
					bind:this={translationInput}
					readonly={locked}
					type="text"
					value={editableTranslationValue}
					onfocus={handleTranslationInputFocus}
					oninput={handleTranslationInput}
					onblur={handleTranslationInputBlur}
					class="reading-text w-full bg-secondary text-primary border border-color rounded-md px-2 py-1 text-sm"
					dir={translationDirection()}
					placeholder={$LL.translations.enterTranslationHere()}
				/>
			{/if}
		</div>
	{/if}
</div>

<style>
	@media (width < 64rem), (any-pointer: coarse) {
		.original-words,
		.manual-edit {
			opacity: 1;
		}
		.manual-edit {
			position: static;
			display: flex;
			align-items: center;
			justify-content: space-between;
			min-height: 2.5rem;
		}
		.translation-word,
		.reading-text {
			font-size: calc(1rem * var(--reading-scale, 1));
			line-height: 1.5;
			overflow-wrap: anywhere;
			min-height: 2.25rem;
			max-width: 100%;
		}
	}

	.translation-word {
		border-left: 0px solid var(--accent-primary);
		border-right: 0px solid var(--accent-primary);
	}

	.translation-word-selected {
		background-color: var(--selected-word-bg);
		border-top: 2px solid var(--accent-primary);
		border-bottom: 2px solid var(--accent-primary);
	}

	.translation-word-first-selected {
		border-right: 2px solid var(--accent-primary);
		border-left: 0px solid var(--accent-primary);
		border-radius: 0 8px 8px 0;
		margin-left: 0;
	}

	.translation-word-last-selected {
		border-left: 2px solid var(--accent-primary);
		border-right: 0px solid var(--accent-primary);
		border-radius: 8px 0 0 8px;
		margin-right: 0;
	}

	/* Si un seul mot est sélectionné, il doit avoir des bords arrondis partout */
	.translation-word-first-selected.translation-word-last-selected {
		border-radius: 8px;
		border: 2px solid var(--accent-primary);
		margin-left: 0;
		margin-right: 0;
	}

	.translation-word-selected:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
		z-index: 10;
		position: relative;
	}

	.translation-word-not-selected:hover {
		background-color: var(--bg-accent);
		border-color: var(--border-color);
		color: var(--text-primary);
	}

	.translation-wbw-mapped {
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
		box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--accent-primary) 50%, transparent);
	}

	/* Style pour la traduction du sous-titre précédent */
	.translation-word.bg-orange-500\/30 {
		background-color: rgba(249, 115, 22, 0.2);
		border-color: rgba(251, 146, 60, 0.3);
		position: relative;
	}

	.translation-word.bg-orange-500\/30::after {
		content: '';
		position: absolute;
		bottom: -2px;
		left: 0;
		right: 0;
		height: 2px;
		background: linear-gradient(90deg, transparent, rgba(249, 115, 22, 0.6), transparent);
	}

	.translation-inline-line-break {
		margin-left: 0.12em;
		font-size: 0.95em;
		vertical-align: -0.16em;
		color: var(--accent-primary);
	}
</style>
