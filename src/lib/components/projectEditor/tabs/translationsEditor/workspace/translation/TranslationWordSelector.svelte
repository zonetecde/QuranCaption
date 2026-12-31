<script lang="ts">
	import type { Snippet } from 'svelte';
	import { touchWordSelection } from '$lib/components/projectEditor/selection/touchWordSelection';

	type TranslationWordSelectorItem = {
		text: string;
		wordIndex: number;
	};

	let {
		words,
		direction = 'ltr',
		mapping = false,
		isPrevious,
		disabled = false,
		trailing,
		clickStart,
		isWordSelected = () => false,
		onSelection
	}: {
		words: TranslationWordSelectorItem[];
		direction?: 'ltr' | 'rtl';
		mapping?: boolean;
		isPrevious?: (wordIndex: number) => boolean;
		disabled?: boolean;
		trailing?: Snippet;
		clickStart?: (index: number) => number;
		isWordSelected?: (wordIndex: number, start?: number, end?: number) => boolean;
		onSelection: (startWordIndex: number, endWordIndex: number) => void;
	} = $props();

	let isDragging = $state(false);
	let dragStartIndex = $state(-1);
	let selectionStart = $state(-1);
	let selectionEnd = $state(-1);
	const previewStart = $derived(
		isDragging && selectionStart === selectionEnd && clickStart
			? clickStart(selectionStart)
			: selectionStart
	);

	/**
	 * Réinitialise la sélection temporaire.
	 *
	 * @returns {void}
	 */
	function resetSelection(): void {
		isDragging = false;
		dragStartIndex = -1;
		selectionStart = -1;
		selectionEnd = -1;
	}

	/**
	 * Indique si un mot est dans la sélection temporaire.
	 *
	 * @param {number} wordIndex Index du mot.
	 * @returns {boolean} `true` si le mot est sélectionné pendant le drag.
	 */
	function isDragSelected(wordIndex: number): boolean {
		return previewStart !== -1 && previewStart <= wordIndex && wordIndex <= selectionEnd;
	}

	/**
	 * Démarre une sélection à la souris.
	 *
	 * @param {number} wordIndex Index du mot cliqué.
	 * @param {MouseEvent} event Événement souris source.
	 * @returns {void}
	 */
	function handleMouseDown(wordIndex: number, event: MouseEvent): void {
		if (disabled || event.button !== 0) return;
		event.preventDefault();
		isDragging = true;
		dragStartIndex = wordIndex;
		selectionStart = wordIndex;
		selectionEnd = wordIndex;
	}

	/**
	 * Étend la sélection pendant le survol.
	 *
	 * @param {number} wordIndex Index du mot survolé.
	 * @returns {void}
	 */
	function handleMouseEnter(wordIndex: number): void {
		if (!isDragging) return;

		selectionStart = Math.min(dragStartIndex, wordIndex);
		selectionEnd = Math.max(dragStartIndex, wordIndex);
	}

	/**
	 * Termine le drag et transmet la plage sélectionnée.
	 *
	 * @returns {void}
	 */
	function finishSelection(): void {
		if (!isDragging || selectionStart === -1 || selectionEnd === -1) {
			resetSelection();
			return;
		}

		onSelection(selectionStart, selectionEnd);
		resetSelection();
	}
</script>

<svelte:window onmouseup={finishSelection} onblur={resetSelection} />

<div
	use:touchWordSelection={{
		start: handleMouseDown,
		extend: handleMouseEnter,
		finish: finishSelection,
		cancel: resetSelection
	}}
	class="translation-style-flow select-none"
	class:mapping
	dir={direction}
	onmouseup={finishSelection}
	role="presentation"
>
	{#each words as word (`${word.wordIndex}-${word.text}`)}
		{@const isSelected = isDragging
			? isDragSelected(word.wordIndex) ||
				(mapping && isWordSelected(word.wordIndex, selectionStart, selectionEnd))
			: isWordSelected(word.wordIndex)}
		<button
			type="button"
			class="translation-word"
			class:chosen={isSelected}
			class:used={isPrevious?.(word.wordIndex)}
			{disabled}
			aria-pressed={isSelected}
			onclick={(event) => {
				if (event.detail === 0) onSelection(word.wordIndex, word.wordIndex);
			}}
			data-word-index={word.wordIndex}
			onmousedown={(event) => handleMouseDown(word.wordIndex, event)}
			onmouseenter={() => handleMouseEnter(word.wordIndex)}
			ondragstart={(event) => event.preventDefault()}
		>
			{word.text}
		</button>
	{/each}
	{@render trailing?.()}
</div>

<style>
	.translation-style-flow {
		display: flex;
		flex-wrap: wrap;
		row-gap: 4px;
		--selection: var(--accent-primary);
	}
	.mapping {
		--selection: var(--translation-link);
	}
	.translation-word {
		padding: 3px 0.25rem;
		border-block: 2px solid transparent;
		border-inline-width: 0;
		max-width: 100%;
		overflow-wrap: anywhere;
		line-height: 1.55;
		border-radius: 5px;
		color: var(--text-secondary);
		background: transparent;
		font-size: calc(var(--word-size, 14px) * var(--translation-scale, 1));
		transition: background 0.12s;
	}
	.translation-word.chosen {
		border: 2px solid var(--selection);
		border-radius: 8px;
		background: var(--selected-word-bg);
		color: var(--text-on-selected-word);
	}
	.chosen + .chosen,
	.used:not(.chosen) + .used:not(.chosen) {
		border-inline-start-width: 0;
		border-start-start-radius: 0;
		border-end-start-radius: 0;
	}
	.chosen:has(+ .chosen),
	.used:not(.chosen):has(+ .used:not(.chosen)) {
		border-inline-end-width: 0;
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
	.translation-word.used:not(.chosen) {
		background: color-mix(in srgb, var(--color-yellow-500) 10%, transparent);
	}
	.mapping .translation-word.used:not(.chosen) {
		color: var(--translation-warning);
	}
	.translation-word.used.chosen {
		background: color-mix(in srgb, var(--translation-link) 30%, transparent);
		border-color: var(--translation-link);
	}
	.translation-word:hover:not(:disabled) {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	@media (max-width: 1023px), (any-pointer: coarse) {
		.translation-word {
			min-height: 36px;
			padding-block: 4px;
		}
	}
</style>
