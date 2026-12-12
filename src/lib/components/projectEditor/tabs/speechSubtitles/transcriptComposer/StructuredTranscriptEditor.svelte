<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import Settings from '$lib/classes/Settings.svelte';
	import { Quran } from '$lib/classes/Quran';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import {
		citationPart,
		quranPart,
		withTextSlots,
		type SpeechPart,
		type QuranTranscriptReference
	} from '$lib/core/speechParts';

	import QuranPassageSelector from './QuranPassageSelector.svelte';
	import TranscriptAnchorBlock from './TranscriptAnchorBlock.svelte';
	import TranscriptPartInput from './TranscriptPartInput.svelte';

	type Props = {
		value: SpeechPart[];
		isEditing: boolean;
		isSilence?: boolean;
		onCancelEditing: () => void;
		onSubmit: (keepEditing?: boolean) => void | Promise<void>;
		onEditTimestamps?: () => void | Promise<void>;
		onConvertToSilence?: () => void;
	};

	const INSERT_BUTTON_CLASS =
		'flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-primary transition';
	const FONT_SIZE_BUTTON_CLASS =
		'flex h-7 w-7 cursor-pointer items-center justify-center text-secondary transition hover:bg-accent hover:text-primary disabled:cursor-default disabled:opacity-40';

	let {
		value = $bindable(),
		isEditing,
		isSilence = false,
		onCancelEditing,
		onSubmit,
		onEditTimestamps,
		onConvertToSilence
	}: Props = $props();

	let transcriptFontSize = $state(globalState.settings?.persistentUiState.transcriptFontSize ?? 16);
	let verseEditor = $state.raw<{
		source: SpeechPart[];
		targetId: string | null;
		reference: QuranTranscriptReference;
	} | null>(null);

	const copy = $derived($LL.editor);
	const transcriptDirection = $derived(() => getTranscriptDirection());
	const transcriptInputHeight = $derived(
		48 + Math.ceil(Math.max(0, transcriptFontSize - 16) * 1.5)
	);
	const transcriptFontStyle = $derived(`font-size: ${transcriptFontSize}px !important`);
	const transcriptInputStyle = $derived(
		`${transcriptFontStyle}; height: ${transcriptInputHeight}px !important; min-height: ${transcriptInputHeight}px !important; max-height: ${transcriptInputHeight}px !important`
	);
	const transcriptBlockStyle = $derived(`height: ${transcriptInputHeight}px`);
	$effect(() => {
		void Quran.load();
	});

	// Une annulation ou un changement de segment peut remplacer la cible pendant la sélection.
	$effect(() => {
		if (verseEditor && verseEditor.source !== value) verseEditor = null;
	});

	/**
	 * Met à jour et sauvegarde la taille d'affichage du transcript.
	 * @param {number} delta Variation demandée en pixels.
	 * @returns {void}
	 */
	function changeTranscriptFontSize(delta: number): void {
		transcriptFontSize = Math.max(12, Math.min(32, transcriptFontSize + delta));
		if (!globalState.settings) return;
		globalState.settings.persistentUiState.transcriptFontSize = transcriptFontSize;
		void Settings.save();
	}

	/**
	 * Publie une nouvelle liste sans modifier les objets du document en cours d'édition.
	 * @param {SpeechPart[]} parts Brouillon dans l'ordre d'affichage.
	 * @returns {void}
	 */
	function updateDraft(parts: SpeechPart[]): void {
		value = withTextSlots(parts);
		if (isEditing) void onSubmit(true);
	}

	/**
	 * Remplace une seule occurrence ou la supprime, même si sa voisine a le même contenu.
	 * @param {string} id Identité de l'occurrence ciblée.
	 * @param {SpeechPart | null} replacement Nouvelle portion ou suppression.
	 * @returns {void}
	 */
	function replacePart(id: string, replacement: SpeechPart | null): void {
		updateDraft(
			value.flatMap((part) => (part.id !== id ? [part] : replacement ? [replacement] : []))
		);
	}

	/**
	 * Détermine le sens du composeur depuis le premier contenu textuel affiché.
	 * @returns {'ltr' | 'rtl'} Sens de lecture des blocs.
	 */
	function getTranscriptDirection(): 'ltr' | 'rtl' {
		const displayText = value.map((part) => (part.type === 'quran' ? 'ا' : part.text)).join('');
		const firstStrongCharacter = displayText.match(
			/[\p{Script=Arabic}\p{Script=Hebrew}\p{L}]/u
		)?.[0];
		return firstStrongCharacter &&
			/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstStrongCharacter)
			? 'rtl'
			: 'ltr';
	}

	/**
	 * Ouvre un brouillon de passage sans créer de référence provisoire dans le projet.
	 * @param {SpeechPart} [part] Passage existant ou insertion en fin de segment.
	 * @returns {void}
	 */
	function openVerseSelector(part?: SpeechPart): void {
		verseEditor = {
			source: value,
			targetId: part?.id ?? null,
			reference:
				part?.type === 'quran'
					? part.reference
					: { surah: 1, verse: 1, startWord: null, endWord: null }
		};
	}

	/**
	 * Applique la sélection à la portion qui a ouvert le sélecteur.
	 * @param {QuranTranscriptReference} reference Référence confirmée.
	 * @returns {void}
	 */
	function applyVerseSelection(reference: QuranTranscriptReference): void {
		const pending = verseEditor;
		verseEditor = null;
		if (!pending || pending.source !== value) return;
		if (!pending.targetId) {
			updateDraft([...value, quranPart(reference)]);
			return;
		}
		const target = value.find((part) => part.id === pending.targetId);
		if (target?.type === 'quran') replacePart(target.id, { ...target, reference });
	}

	/**
	 * Gère la validation et l'annulation depuis chaque champ éditable.
	 * @param {KeyboardEvent} event Événement clavier du champ.
	 * @returns {void}
	 */
	function handleTranscriptKeydown(event: KeyboardEvent): void {
		if (!event.isComposing && event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			event.stopPropagation();
			void onSubmit();
			return;
		}

		if (event.key === 'Escape' && isEditing) {
			event.preventDefault();
			onCancelEditing();
		}
	}

	/**
	 * Valide une modification quand Enter est utilisé dans l'éditeur, hors champ texte ou sélecteur Quran.
	 * @param {KeyboardEvent} event Événement clavier de l'éditeur.
	 * @returns {void}
	 */
	function handleEditorKeydown(event: KeyboardEvent): void {
		if (
			event.key !== 'Enter' ||
			!isEditing ||
			event.target instanceof HTMLInputElement ||
			event.target instanceof HTMLTextAreaElement ||
			(event.target instanceof Element && event.target.closest('[data-quran-passage-selector]'))
		) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		void onSubmit();
	}
</script>

<div
	data-structured-transcript-editor
	class:touch={display.touchControls || display.compact}
	class="flex grow shrink-0 flex-col gap-3"
	onkeydown={handleEditorKeydown}
>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-2">
			<label
				for="transcript-text"
				class="flex items-center gap-2 text-sm font-semibold text-primary"
			>
				<span class="material-icons text-base text-accent-primary">notes</span>
				{$LL.editor.transcriptText()}
			</label>
			<div class="flex items-center overflow-hidden rounded-lg border border-color bg-secondary">
				<button
					type="button"
					class={FONT_SIZE_BUTTON_CLASS}
					aria-label={copy.decreaseTranscriptTextSize()}
					title={copy.decreaseTranscriptTextSize()}
					disabled={transcriptFontSize <= 12}
					onclick={() => changeTranscriptFontSize(-2)}
				>
					<span class="material-icons text-base">text_decrease</span>
				</button>
				<button
					type="button"
					class={`${FONT_SIZE_BUTTON_CLASS} border-s border-color`}
					aria-label={copy.increaseTranscriptTextSize()}
					title={copy.increaseTranscriptTextSize()}
					disabled={transcriptFontSize >= 32}
					onclick={() => changeTranscriptFontSize(2)}
				>
					<span class="material-icons text-base">text_increase</span>
				</button>
			</div>
			{#if isEditing}
				<div class="ms-1 flex items-center gap-2 text-xs font-semibold text-accent-primary">
					<span class="material-icons text-sm">edit</span>
					{isSilence ? $LL.editor.silenceLabel() : $LL.editor.editingTranscript()}
					<button
						type="button"
						class="cursor-pointer rounded-md border border-color bg-secondary px-2 py-1 text-xs font-semibold text-secondary transition hover:bg-accent hover:text-primary"
						onclick={onCancelEditing}
						aria-label={copy.exitEditing()}
					>
						{copy.exitEditing()}
					</button>
				</div>
			{/if}
		</div>

		<div class="flex flex-wrap items-center justify-end gap-2">
			{#if isEditing && onConvertToSilence}
				<button
					type="button"
					class={`${INSERT_BUTTON_CLASS} border-color bg-secondary hover:bg-accent`}
					onclick={onConvertToSilence}
					onkeydown={(event) => {
						if (event.key === 'Enter') event.stopPropagation();
					}}
				>
					<span class="material-icons-outlined text-sm">space_bar</span>
					{$LL.editor.silenceLabel()}
				</button>
			{/if}
			<button
				type="button"
				class={`${INSERT_BUTTON_CLASS} border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20`}
				onclick={() => openVerseSelector()}
			>
				<span class="material-icons text-sm text-emerald-400">menu_book</span>
				{copy.insertVerse()}
			</button>
			<button
				type="button"
				class={`${INSERT_BUTTON_CLASS} border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20`}
				onclick={() => (value = withTextSlots([...value, citationPart()]))}
			>
				<span class="material-icons-outlined text-sm text-amber-400">format_quote</span>
				{copy.insertQuotation()}
			</button>

			{#if isEditing}
				{#if onEditTimestamps}
					<button
						type="button"
						class={`${INSERT_BUTTON_CLASS} border-color bg-secondary hover:bg-accent`}
						onclick={onEditTimestamps}
						onkeydown={(event) => {
							if (event.key === 'Enter') event.stopPropagation();
						}}
					>
						<span class="material-icons-outlined text-sm">timer</span>
						{$LL.editor.editWbwTimestampContext()}
					</button>
				{/if}
			{/if}
		</div>
	</div>

	<div
		class="min-h-32 lg:min-h-48 flex-1 overflow-y-auto rounded-xl border border-color bg-secondary p-3 outline-none transition focus-within:border-[var(--accent-primary)]"
	>
		<!-- Recréer les champs force Chromium à recalculer `field-sizing: content`. -->
		{#key transcriptFontSize}
			<div class="flex flex-wrap items-start gap-2" dir={transcriptDirection()}>
				{#each value as part, index (part.id)}
					{#if part.type === 'text'}
						<TranscriptPartInput
							id={index === value.length - 1 ? 'transcript-text' : undefined}
							value={part.text}
							compactWhenEmpty={value.length > 1 && !part.text}
							placeholder={value.length === 1 ? $LL.editor.transcriptPlaceholder() : ''}
							inputStyle={transcriptInputStyle}
							blockStyle={transcriptBlockStyle}
							convertLabel={copy.convertToQuotation()}
							onConvert={() => replacePart(part.id, { ...part, type: 'citation' })}
							onInput={(text) => replacePart(part.id, { ...part, text })}
							onKeydown={handleTranscriptKeydown}
						/>
					{:else}
						<TranscriptAnchorBlock
							anchor={part}
							inputStyle={transcriptInputStyle}
							blockStyle={transcriptBlockStyle}
							fontStyle={transcriptFontStyle}
							onOpenQuran={() => openVerseSelector(part)}
							onUpdateQuotation={(text) => {
								if (part.type === 'citation') replacePart(part.id, { ...part, text });
							}}
							convertQuotationToTextLabel={copy.convertQuotationToText()}
							onConvertToText={(text) =>
								replacePart(part.id, {
									type: 'text',
									id: part.id,
									text,
									inlineStyleRuns: part.inlineStyleRuns
								})}
							onRemove={() => replacePart(part.id, null)}
							onKeydown={handleTranscriptKeydown}
						/>
					{/if}
				{/each}
			</div>
		{/key}

		{#if verseEditor}
			<QuranPassageSelector
				reference={verseEditor.reference}
				title={copy.selectQuranPassage()}
				onCancel={() => (verseEditor = null)}
				onApply={applyVerseSelection}
			/>
		{/if}
	</div>
	{#if display.touchControls || display.compact || (isEditing && isSilence)}
		<button
			type="button"
			class={`${INSERT_BUTTON_CLASS} self-end border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20`}
			onclick={() => void onSubmit()}
		>
			{isEditing ? $LL.editor.confirmEditing() : $LL.common.apply()}
		</button>
	{/if}
</div>

<style>
	/* Rendre les actions de survol accessibles sans pointeur fin. */
	.touch :global(.group\/transcript-block:has(> button.absolute)) {
		margin-bottom: 5rem;
	}
	.touch :global(.group\/transcript-block > button.absolute) {
		opacity: 1;
		pointer-events: auto;
		height: 2.5rem;
		min-width: 2.5rem;
	}
	.touch :global(.group\/transcript-block > button.absolute.bg-red-500) {
		top: calc(100% + 2.5rem);
	}
	.touch :global([data-quran-passage-selector]) {
		position: fixed;
		z-index: 100;
	}
</style>
