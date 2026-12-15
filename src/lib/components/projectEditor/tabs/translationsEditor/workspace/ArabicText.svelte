<script lang="ts">
	import { touchWordSelection } from '$lib/components/projectEditor/selection/touchWordSelection';
	import {
		ClipWithTranslation,
		PredefinedSubtitleClip,
		SubtitleClip
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import {
		EMPTY_INLINE_STYLE_FLAGS,
		getInlineStyleCss,
		getInlineStyleFlagsForWordIndex,
		VerseTranslation,
		type TranslationInlineStyleFlags
	} from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		subtitle,
		overlapEndWordIndex = null,
		isPlaying = false,
		onPlaybackToggle
	}: {
		subtitle: SubtitleClip | PredefinedSubtitleClip;
		overlapEndWordIndex?: number | null;
		isPlaying?: boolean;
		onPlaybackToggle?: () => void;
	} = $props();

	let translationsEditorState = $derived(
		() => globalState.currentProject!.projectEditorState.translationsEditor
	);
	let isInlineStyleMode = $derived(() => translationsEditorState().isInlineStyleMode);
	let isTranslationWbwMappingMode = $derived(
		() => translationsEditorState().isTranslationWbwMappingMode
	);
	let isInlineDragging = $state(false);
	let inlineDragStartIndex = $state(-1);
	let inlineSelectionStart = $state(-1);
	let inlineSelectionEnd = $state(-1);

	let arabicDisplayParts = $derived(() => subtitle.getArabicRenderParts());
	let words = $derived(() => arabicDisplayParts().text.split(' ').filter(Boolean));
	let arabicVerseNumberSuffix = $derived(() => {
		if (arabicDisplayParts().suffix) return arabicDisplayParts().suffix;
		if (!(subtitle instanceof SubtitleClip) || !subtitle.isLastWordsOfVerse) return '';

		return ` ${String(subtitle.verse).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])}`;
	});
	let wbwTranslationWords = $state<string[]>([]);
	let wbwTranslationRequestId = 0;
	let activeInlineFlags = $derived(() => ({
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
	}));
	let wbwTranslationDirection = $derived(() =>
		WbwTranslationService.getLanguageDirection(
			globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en'
		)
	);

	$effect(() => {
		const language = globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en';
		const currentSubtitle = subtitle;
		const requestId = ++wbwTranslationRequestId;

		if (!(currentSubtitle instanceof SubtitleClip)) {
			wbwTranslationWords = [];
			return;
		}

		void WbwTranslationService.getWordsForRange(
			language,
			currentSubtitle.surah,
			currentSubtitle.verse,
			currentSubtitle.startWordIndex,
			currentSubtitle.endWordIndex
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
	 * Termine le drag en appliquant les styles actifs sur la plage sélectionnée.
	 */
	function finishInlineDrag(): void {
		if (
			subtitle instanceof ClipWithTranslation &&
			isInlineDragging &&
			isInlineStyleMode() &&
			inlineSelectionStart !== -1 &&
			inlineSelectionEnd !== -1 &&
			(activeInlineFlags().bold ||
				activeInlineFlags().italic ||
				activeInlineFlags().underline ||
				Boolean(activeInlineFlags().lineBreak) ||
				Boolean(activeInlineFlags().color) ||
				Boolean(activeInlineFlags().glow))
		) {
			// Comme pour les traductions, un drag applique/toggle les styles actifs sur toute la plage.
			ProjectHistoryManager.track('style arabic words', () => {
				subtitle.toggleArabicInlineStyles(
					inlineSelectionStart,
					inlineSelectionEnd,
					activeInlineFlags()
				);
			});
		}

		isInlineDragging = false;
		inlineDragStartIndex = -1;
		inlineSelectionStart = -1;
		inlineSelectionEnd = -1;
	}

	/**
	 * Démarre une sélection par drag sur les mots arabes.
	 */
	function handleInlineMouseDown(wordIndex: number, event: MouseEvent): void {
		if (!(subtitle instanceof ClipWithTranslation) || !isInlineStyleMode()) return;
		event.preventDefault();
		isInlineDragging = true;
		inlineDragStartIndex = wordIndex;
		inlineSelectionStart = wordIndex;
		inlineSelectionEnd = wordIndex;
	}

	function handleInlineMouseEnter(wordIndex: number): void {
		if (!(subtitle instanceof ClipWithTranslation) || !isInlineDragging || !isInlineStyleMode())
			return;

		inlineSelectionStart = Math.min(inlineDragStartIndex, wordIndex);
		inlineSelectionEnd = Math.max(inlineDragStartIndex, wordIndex);
	}

	/**
	 * Indique si un mot arabe possède déjà un mapping WBW sur une traduction du sous-titre.
	 *
	 * @param {number} wordIndex Index local du mot arabe.
	 * @returns {boolean} `true` si au moins une traduction le mappe.
	 */
	function isArabicWordMapped(wordIndex: number): boolean {
		if (!(subtitle instanceof ClipWithTranslation)) return false;

		const wordCount = words().length;
		return Object.values(subtitle.translations ?? {}).some(
			(translation) =>
				translation instanceof VerseTranslation &&
				translation
					.getNormalizedWbwRanges(wordCount)
					.some((range) => range.arabicWordIndex === wordIndex)
		);
	}

	onMount(() => {
		// Le mouseup peut arriver hors du composant pendant le drag.
		window.addEventListener('mouseup', finishInlineDrag);

		return () => {
			window.removeEventListener('mouseup', finishInlineDrag);
		};
	});
</script>

{#if subtitle instanceof ClipWithTranslation}
	<div
		class="text-3xl max-lg:text-[length:calc(1.75rem*var(--reading-scale,1))] max-lg:leading-[1.85] flex flex-row arabic text-end gap-x-2 flex-wrap gap-y-2"
		dir="rtl"
		use:touchWordSelection={{
			start: handleInlineMouseDown,
			extend: handleInlineMouseEnter,
			finish: finishInlineDrag
		}}
		onmouseleave={finishInlineDrag}
	>
		{#each words() as word, i (`${subtitle.id}-${i}-${word}`)}
			{@const absoluteWordIndex =
				subtitle instanceof SubtitleClip ? subtitle.startWordIndex + i : i}
			{@const isOverlapWord =
				subtitle instanceof SubtitleClip &&
				overlapEndWordIndex !== null &&
				absoluteWordIndex <= overlapEndWordIndex}
			{@const isInlineSelected =
				isInlineStyleMode() &&
				inlineSelectionStart !== -1 &&
				inlineSelectionStart <= i &&
				i <= inlineSelectionEnd}
			{@const isWbwMappingActive =
				isTranslationWbwMappingMode() &&
				translationsEditorState().translationWbwActiveArabicWordIndex === i}
			{@const isWbwMappingMapped = isTranslationWbwMappingMode() && isArabicWordMapped(i)}
			{@const flags = getInlineStyleFlagsForWordIndex(subtitle.arabicInlineStyleRuns, i)}
			<button
				type="button"
				class="word group relative flex flex-col items-center gap-y-2 rounded-md p-0 ring-1 ring-transparent transition-colors {isOverlapWord
					? 'overlap-arabic-word'
					: ''} {isInlineSelected ? 'arabic-inline-selected' : ''} {isWbwMappingActive
					? 'arabic-wbw-active'
					: isWbwMappingMapped
						? 'arabic-wbw-mapped'
						: ''} {isInlineStyleMode() || isTranslationWbwMappingMode()
					? 'cursor-pointer'
					: 'cursor-default'}"
				data-word-index={i}
				onmousedown={(event) => handleInlineMouseDown(i, event)}
				onmouseenter={() => handleInlineMouseEnter(i)}
				onclick={(event) => {
					if (!isInlineStyleMode() && !isTranslationWbwMappingMode()) {
						event.currentTarget.focus({ preventScroll: true });
					}
					if (isTranslationWbwMappingMode()) {
						translationsEditorState().translationWbwActiveArabicWordIndex = i;
					}
				}}
			>
				<span style={getInlineStyleCss(flags)}>
					{word}
					{#if flags.lineBreak}
						<span class="material-icons arabic-inline-line-break" aria-hidden="true">
							keyboard_return
						</span>
					{/if}
				</span>

				<span
					class="word-translation-tooltip group-hover:block group-focus:block hidden text-sm absolute top-full w-max max-w-36 whitespace-normal px-1.5 border-2 rounded-lg text-center z-20"
					dir={wbwTranslationDirection()}
				>
					{subtitle instanceof SubtitleClip
						? wbwTranslationWords[absoluteWordIndex - subtitle.startWordIndex] || ''
						: ''}
				</span>
			</button>
		{/each}

		{#if arabicVerseNumberSuffix()}
			<span
				style={arabicDisplayParts().suffixFontFamily
					? `font-family: ${arabicDisplayParts().suffixFontFamily};`
					: ''}
			>
				{arabicVerseNumberSuffix()}
			</span>
		{/if}

		{#if onPlaybackToggle}
			<button
				type="button"
				class="flex h-7 w-7 max-lg:size-11 [@media(any-pointer:coarse)]:size-11 shrink-0 items-center justify-center self-center rounded-full bg-accent text-primary opacity-30 max-lg:opacity-100 [@media(any-pointer:coarse)]:opacity-100 transition-opacity duration-200 group-hover/translation-card:opacity-100 me-4"
				aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
				data-translation-playback-clip-id={subtitle.id}
				onclick={onPlaybackToggle}
			>
				<span class="material-icons text-lg">{isPlaying ? 'pause' : 'play_arrow'}</span>
			</button>
		{/if}
	</div>

	{#if subtitle instanceof SubtitleClip && !isInlineStyleMode() && !isTranslationWbwMappingMode()}
		<p
			class="text-sm text-thirdly mt-1 space-x-1 {wbwTranslationDirection() === 'rtl'
				? 'text-end'
				: 'text-start'}"
			dir={wbwTranslationDirection()}
		>
			{#each wbwTranslationWords as word, i (`${subtitle.id}-wbw-${i}`)}
				{@const wordIndex = subtitle.startWordIndex + i}
				<span
					class={overlapEndWordIndex !== null && wordIndex <= overlapEndWordIndex
						? 'overlap-wbw-word'
						: ''}
				>
					{word}
				</span>
			{/each}
		</p>
	{/if}
{/if}

<style>
	.overlap-arabic-word {
		color: var(--translation-overlap-text);
		text-decoration-line: underline;
		text-decoration-color: var(--translation-overlap-decoration);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.35rem;
	}

	.overlap-wbw-word {
		color: var(--translation-overlap-text);
		text-decoration-line: underline;
		text-decoration-color: var(--translation-overlap-decoration);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.2rem;
	}

	.arabic-inline-selected {
		background: color-mix(in srgb, var(--accent-primary) 18%, transparent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-primary) 38%, transparent);
	}

	.arabic-wbw-active {
		background: color-mix(in srgb, var(--accent-primary) 24%, transparent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-primary) 60%, transparent);
	}

	.arabic-wbw-mapped {
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}

	.arabic-inline-line-break {
		margin-inline-start: 0.1em;
		font-size: 0.55em;
		vertical-align: 0.05em;
		color: var(--accent-primary);
	}
</style>
