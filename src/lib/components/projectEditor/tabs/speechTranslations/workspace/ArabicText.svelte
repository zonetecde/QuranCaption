<script lang="ts">
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { getTranscriptReferenceRenderParts } from '$lib/render/transcriptReferences';
	import { type QuranPart } from '$lib/core/speechParts';
	import {
		WbwTranslationService,
		type WbwTranslationLanguageCode
	} from '$lib/services/translations/WbwTranslationService';
	import { globalState } from '$lib/runes/globalState.svelte';

	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';

	let { anchor }: { anchor: QuranPart } = $props();
	let renderVersion = $state(0);
	const renderParts = $derived.by(() => {
		void renderVersion;
		const mushafStyle = String(
			globalState.getStyle('arabic-quran', 'mushaf-style')?.value ?? 'Uthmani'
		);
		const fontFamily = String(globalState.getStyle('arabic-quran', 'font-family')?.value ?? 'QPC2');
		return getTranscriptReferenceRenderParts([anchor], mushafStyle, fontFamily, false);
	});
	$effect(() => {
		for (const part of renderParts) if (part.font) QPCFontProvider.loadEditorPages(part.font);
	});
	$effect(() => {
		void prefetchTranscriptReferences([[anchor]])
			.then(() => {
				// Les glyphes QPC sont chargés après le verset et ne sont pas réactifs.
				renderVersion += 1;
			})
			.catch((reason) => console.error(reason));
	});
	/**
	 * Retourne la langue WBW choisie dans les paramètres de l'éditeur.
	 * @returns {WbwTranslationLanguageCode} Code de langue WBW à utiliser.
	 */
	function getQuranWbwLanguageCode(): WbwTranslationLanguageCode {
		return globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en';
	}

	let meanings = $state<string[]>([]);
	$effect(() => {
		const { surah, verse, startWord, endWord } = anchor.reference;
		meanings = [];
		if (
			!globalState.currentProject?.projectEditorState.translationsEditor.showMeanings ||
			startWord === null ||
			endWord === null
		)
			return;
		let active = true;
		void WbwTranslationService.getWordsForRange(
			getQuranWbwLanguageCode(),
			surah,
			verse,
			startWord - 1,
			endWord - 1
		)
			.then((words) => {
				if (active) meanings = words.filter((word) => word.trim());
			})
			.catch(console.error);
		return () => {
			active = false;
		};
	});
</script>

{#each renderParts as part (part.id)}
	<div
		class="noto-sans-arabic"
		style:font-size="calc(28px * var(--reading-scale,1))"
		style={part.extraCss}
		dir="rtl"
	>
		{part.text}
	</div>
{/each}
{#if meanings.length}<div
		class="text-xs text-thirdly"
		dir={WbwTranslationService.getLanguageDirection(getQuranWbwLanguageCode())}
	>
		{meanings.join(' · ')}
	</div>{/if}
