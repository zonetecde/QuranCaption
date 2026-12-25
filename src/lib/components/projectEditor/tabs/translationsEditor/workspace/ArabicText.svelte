<script lang="ts">
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';

	let {
		subtitle,
		overlapEndWordIndex,
		meaning = $bindable(),
		active = $bindable()
	}: {
		subtitle: SubtitleClip | PredefinedSubtitleClip;
		overlapEndWordIndex: number | null;
		meaning?: string;
		active: number;
	} = $props();
	const editor = globalState.getTranslationsState;
	const smart = $derived(
		subtitle instanceof SubtitleClip ? hafsSmartWords('Hafs', subtitle) : undefined
	);
	const words = $derived(subtitle.text.split(/\s+/).filter(Boolean));
	const language = $derived(globalState.settings!.persistentUiState.wbwTranslationLanguage);
	const direction = $derived(WbwTranslationService.getLanguageDirection(language));
	const linking = $derived(editor.isTranslationWbwMappingMode && subtitle instanceof SubtitleClip);
	let meanings = $state<string[]>([]);
	$effect(() => {
		meanings = [];
		if ((!editor.showMeanings && !linking) || !(subtitle instanceof SubtitleClip)) return;
		let live = true;
		void WbwTranslationService.getWordsForRange(
			language,
			subtitle.surah,
			subtitle.verse,
			subtitle.startWordIndex,
			subtitle.endWordIndex
		)
			.then((value) => {
				if (live) meanings = value;
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	});
	$effect(() => {
		meaning = linking ? meanings[active ?? 0] : undefined;
	});
	const mapped = $derived(
		new Set(
			globalState.getProjectTranslation.addedTranslationEditions.flatMap((e) => {
				const t = subtitle.translations[e.name];
				return e.showInTranslationsEditor && t instanceof VerseTranslation
					? t.getNormalizedWbwRanges(words.length).map((r) => r.arabicWordIndex)
					: [];
			})
		)
	);
</script>

<div class="words" dir="rtl">
	{#each words as word, i (i)}
		<button
			type="button"
			disabled={!linking && !meanings[i]}
			class:linked={linking && mapped.has(i)}
			class:active={linking && (active ?? 0) === i}
			class:overlap={subtitle instanceof SubtitleClip &&
				overlapEndWordIndex !== null &&
				subtitle.startWordIndex + i <= overlapEndWordIndex}
			onclick={(event) => {
				if (linking) active = i;
				event.currentTarget.focus({ preventScroll: true });
			}}
		>
			<span class="arabic">{smart?.[i] ?? word}</span>
			{#if meanings[i]}
				<span class="word-translation-tooltip" role="tooltip" dir={direction}>{meanings[i]}</span>
			{/if}
		</button>
	{/each}
	{#if subtitle instanceof SubtitleClip && subtitle.isLastWordsOfVerse}<span
			class="arabic text-secondary"
			>{String(subtitle.verse).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])}</span
		>{/if}
</div>

{#if meanings.length && subtitle instanceof SubtitleClip && !linking}
	<p class="meanings" dir={direction}>
		{#each meanings as meaning, i}
			<span
				class:overlap={overlapEndWordIndex !== null &&
					subtitle.startWordIndex + i <= overlapEndWordIndex}>{meaning}</span
			>{i < meanings.length - 1 ? ' ' : ''}
		{/each}
	</p>
{/if}

<style>
	.words {
		display: flex;
		justify-content: var(--source-align, flex-start);
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.5rem;
		min-width: 0;
	}
	button {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		max-width: 100%;
		border-radius: 7px;
		overflow-wrap: anywhere;
		padding: 0;
	}
	button:disabled {
		opacity: 1;
		cursor: default;
	}
	.arabic {
		font-size: calc(var(--arabic-size, 26px) * var(--reading-scale, 1));
		line-height: 1.85;
	}
	.meanings {
		margin-top: 4px;
		text-align: var(--source-align, left);
		color: var(--text-secondary);
		font-size: calc(14px * var(--reading-scale, 1));
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.word-translation-tooltip {
		display: none;
		position: absolute;
		bottom: 100%;
		z-index: 20;
		width: max-content;
		max-width: 9rem;
		padding: 3px 7px;
		border-width: 2px;
		border-radius: 8px;
		pointer-events: none;
		font-size: 14px;
	}
	/* Évite que le défilement coupe l’infobulle de la première ligne. */
	@supports (anchor-scope: --word) {
		button {
			anchor-scope: --word;
			anchor-name: --word;
		}
		.word-translation-tooltip {
			position: fixed;
			position-anchor: --word;
			bottom: anchor(top);
			left: anchor(center);
			transform: translateX(-50%);
		}
	}
	button:hover .word-translation-tooltip,
	button:focus-visible .word-translation-tooltip {
		display: block;
	}
	@media (hover: none) {
		button:focus .word-translation-tooltip {
			display: block;
		}
	}
	.overlap {
		color: var(--translation-overlap-text);
		text-decoration: underline var(--translation-overlap-decoration);
	}
	.linked {
		background: color-mix(in srgb, var(--translation-link) 14%, var(--bg-primary));
	}
	.active {
		background: color-mix(in srgb, var(--translation-link) 30%, var(--bg-primary));
		outline: 1px solid var(--translation-link);
	}
</style>
