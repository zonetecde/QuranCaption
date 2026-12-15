<script lang="ts">
	import { loadReferencedVerse } from '$lib/services/speech/TranscriptReferenceService';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		referenceKey,
		type CitationPart,
		type QuranPart,
		type QuranTranscriptReference
	} from '$lib/core/speechParts';
	import TranscriptPartInput from './TranscriptPartInput.svelte';

	type Props = {
		anchor: CitationPart | QuranPart;
		inputStyle: string;
		blockStyle: string;
		fontStyle: string;
		onOpenQuran: () => void;
		onUpdateQuotation: (value: string) => void;
		convertQuotationToTextLabel: string;
		onConvertToText: (text: string) => void;
		onRemove: () => void;
		onKeydown: (event: KeyboardEvent) => void;
	};

	let {
		anchor,
		inputStyle,
		blockStyle,
		fontStyle,
		onOpenQuran,
		onUpdateQuotation,
		convertQuotationToTextLabel,
		onConvertToText,
		onRemove,
		onKeydown
	}: Props = $props();

	const quranText = $derived(getQuranText(anchor.type === 'quran' ? anchor.reference : null));

	/**
	 * Retourne le texte arabe couvert par une référence Quran.
	 * @param {QuranTranscriptReference | null} reference Référence du passage à afficher.
	 * @returns {Promise<string>} Texte arabe du passage.
	 */
	async function getQuranText(reference: QuranTranscriptReference | null): Promise<string> {
		if (!reference) return '';
		const verse = await loadReferencedVerse(reference.surah, reference.verse);
		if (!verse?.words.length) return '';
		return verse.getArabicTextBetweenTwoIndexes(
			reference.startWord === null ? 0 : reference.startWord - 1,
			reference.endWord === null ? verse.words.length - 1 : reference.endWord - 1
		);
	}
</script>

<div class="group/transcript-block relative w-fit max-w-full shrink-0" dir="ltr" style={blockStyle}>
	{#if anchor.type === 'quran'}
		<button
			type="button"
			class="transcript-block-main flex w-fit max-w-full cursor-pointer items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-left"
			style={blockStyle}
			onclick={onOpenQuran}
		>
			<span
				class="arabic block text-right text-xl leading-normal text-primary"
				dir="rtl"
				style={fontStyle}
			>
				{#await quranText}
					{$LL.common.loading()}
				{:then arabicText}
					{arabicText || referenceKey(anchor.reference)}
				{/await}
			</span>
		</button>
	{:else}
		<TranscriptPartInput
			value={anchor.text}
			variant="quotation"
			{inputStyle}
			placeholder={$LL.common.enterTextHere()}
			onInput={onUpdateQuotation}
			{onKeydown}
		/>
	{/if}

	{#if anchor.type === 'citation'}
		<button
			type="button"
			class="pointer-events-none absolute left-0 top-full z-20 flex h-5 w-full cursor-pointer items-center justify-center rounded-b-md border border-amber-500/35 bg-amber-500/90 text-black opacity-0 transition hover:bg-amber-400 group-hover/transcript-block:pointer-events-auto group-hover/transcript-block:opacity-100 group-focus-within/transcript-block:pointer-events-auto group-focus-within/transcript-block:opacity-100"
			onclick={() => {
				if (anchor.type === 'citation') onConvertToText(anchor.text);
			}}
			aria-label={convertQuotationToTextLabel}
			title={convertQuotationToTextLabel}
		>
			<span class="material-icons text-sm!" aria-hidden="true">format_clear</span>
		</button>
	{/if}

	<button
		type="button"
		class="pointer-events-none absolute left-0 top-[calc(100%+1.25rem)] z-10 flex h-4 w-full cursor-pointer items-center justify-center rounded-b-lg bg-red-500 text-white opacity-0 transition hover:bg-red-700 group-hover/transcript-block:pointer-events-auto group-hover/transcript-block:opacity-100"
		onclick={onRemove}
		aria-label={$LL.common.remove()}
	>
		<span class="material-icons text-base!">close</span>
	</button>

	{#if anchor.type === 'quran'}
		{#await quranText then arabicText}
			{#if arabicText}
				<button
					type="button"
					class="pointer-events-none absolute left-0 top-full z-20 flex h-5 w-full cursor-pointer items-center justify-center rounded-b-md border border-amber-500/35 bg-amber-500/90 text-black opacity-0 transition hover:bg-amber-400 group-hover/transcript-block:pointer-events-auto group-hover/transcript-block:opacity-100 group-focus-within/transcript-block:pointer-events-auto group-focus-within/transcript-block:opacity-100"
					onclick={() => onConvertToText(arabicText)}
					aria-label={convertQuotationToTextLabel}
					title={convertQuotationToTextLabel}
				>
					<span class="material-icons text-sm!" aria-hidden="true">format_clear</span>
				</button>
			{/if}
		{/await}
	{/if}
</div>

<style>
	.group\/transcript-block:hover > :global(.transcript-block-main) {
		border-bottom-right-radius: 0;
		border-bottom-left-radius: 0;
	}
</style>
