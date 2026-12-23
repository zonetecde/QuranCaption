<script lang="ts">
	import { desk } from '../../subtitlesEditor/desk';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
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
		onOpenQuran: () => void;
		onUpdateQuotation: (value: string) => void;
		convertQuotationToTextLabel: string;
		onConvertToText: (text: string) => void;
		onRemove: () => void;
		onKeydown: (event: KeyboardEvent) => void;
	};

	let {
		anchor,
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

	let menu: HTMLDetailsElement;
	let field: HTMLDivElement;
	/** @param {Event} event Appui extérieur. @returns {void} Ferme le menu de la portion. */
	function closeOutside(event: Event): void {
		if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
	}
</script>

<svelte:window onpointerdown={closeOutside} />
<div class="anchor" class:verse={anchor.type === 'quran'} bind:this={field}>
	{#if anchor.type === 'quran'}
		{@const ref = anchor.reference}
		<button class="ref" onclick={onOpenQuran}>
			<Icon name="BookOpen" size={16} />{Quran.getSurahs().find((s) => s.id === ref.surah)?.name}
			<bdi dir="ltr">{ref.surah}:{ref.verse}</bdi><Icon name="ChevronDown" size={13} />
		</button>
		<button class="arabic" dir="rtl" onclick={onOpenQuran}>
			{#await quranText}{$LL.common.loading()}{:then text}{text || referenceKey(ref)}{/await}
		</button>
	{:else}
		<span class="material-icons-outlined">format_quote</span>
		<TranscriptPartInput
			partId={anchor.id}
			value={anchor.text}
			quotation
			placeholder={$LL.common.enterTextHere()}
			onInput={onUpdateQuotation}
			{onKeydown}
		/>
	{/if}
	<details
		bind:this={menu}
		onkeydown={(event) => {
			if (event.key === 'Escape') menu.open = false;
		}}
	>
		<summary aria-label={$desk.actions()}><Icon name="Ellipsis" /></summary>
		<div class="options" role="group">
			<button
				onclick={() => {
					menu.open = false;
					if (anchor.type === 'quran') onOpenQuran();
					else field.querySelector('textarea')?.focus();
				}}>{$LL.common.edit()}</button
			>
			{#await quranText then text}
				{#if anchor.type === 'citation' || text}<button
						aria-label={convertQuotationToTextLabel}
						onclick={() => onConvertToText(anchor.type === 'citation' ? anchor.text : text)}
						>{convertQuotationToTextLabel}</button
					>{/if}
			{/await}
			<button class="text-red-400" aria-label={$LL.common.remove()} onclick={onRemove}
				>{$LL.common.remove()}</button
			>
		</div>
	</details>
</div>

<style>
	.anchor {
		--tone: var(--speech-gold);
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 49px;
		padding: 5px 9px 5px 13px;
		border-inline-start: 3px solid var(--tone);
		border-radius: 5px;
		background: color-mix(in srgb, var(--tone) 11%, var(--bg-primary));
		color: var(--tone);
	}
	.verse {
		--tone: var(--speech-green);
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	.ref,
	summary {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		min-height: 34px;
	}
	.ref bdi {
		font-weight: 400;
	}
	.arabic {
		flex: 1;
		min-width: 0;
		text-align: right;
		font:
			calc(31px * var(--zoom)) / 1.55 Hafs,
			serif;
		color: var(--text-primary);
		padding-inline: 12px;
		overflow-wrap: anywhere;
	}
	details {
		position: relative;
	}
	summary {
		list-style: none;
		justify-content: center;
		width: 34px;
	}
	.options {
		position: absolute;
		inset-inline-end: 0;
		top: 100%;
		z-index: 5;
		display: grid;
		min-width: 165px;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		background: var(--bg-secondary);
		padding: 4px;
		color: var(--text-primary);
		box-shadow: 0 6px 18px #0004;
	}
	.options button {
		padding: 9px;
		font-size: 13px;
		text-align: start;
	}
	.options button:hover,
	summary:hover {
		background: var(--bg-accent);
	}
	@container (max-width:680px) {
		.anchor {
			padding: 4px 6px;
			gap: 6px;
		}
		.verse {
			display: grid;
			grid-template-columns: 1fr auto;
			gap: 0;
		}
		.arabic {
			grid-row: 2;
			grid-column: 1/-1;
			font-size: calc(27px * var(--zoom));
			padding: 0 6px;
		}
		.ref {
			font-size: 12px;
		}
	}
</style>
