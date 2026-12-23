<script lang="ts">
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { actionLabel } from '$lib/i18n/shortcutKey';
	import { tick } from 'svelte';
	import { speech } from '../labels';
	import { desk } from '../../subtitlesEditor/desk';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { getTranscriptReferenceLogicalParts } from '$lib/services/speech/TranscriptReferenceService';
	import { sliceWordRuns, textPart } from '$lib/core/speechParts';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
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
		undo: () => void;
		redo: () => void;
		canUndo: boolean;
		canRedo: boolean;
		onCancelEditing: () => void;
		onSubmit: (keepEditing?: boolean) => void | Promise<void>;
		onEditTimestamps?: () => void | Promise<void>;
		onRemove?: () => void;
	};

	let {
		value = $bindable(),
		isEditing,
		undo,
		redo,
		canUndo,
		canRedo,
		onCancelEditing,
		onSubmit,
		onEditTimestamps,
		onRemove
	}: Props = $props();

	let transcriptFontSize = $state(globalState.settings?.persistentUiState.transcriptFontSize ?? 16);
	let verseEditor = $state.raw<{
		source: SpeechPart[];
		targetId: string | null;
		reference: QuranTranscriptReference;
	} | null>(null);

	const copy = $derived($LL.editor);
	const count = $derived(
		getTranscriptReferenceLogicalParts(value).reduce(
			(total, part) => total + (part.wordCount ?? 0),
			0
		)
	);
	let paper: HTMLDivElement;
	let field: HTMLTextAreaElement | undefined;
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
	 * Replace le curseur après le rendu de la portion.
	 * @param {string} [id] Champ cible.
	 * @param {number} [offset] Position dans le champ.
	 * @returns {Promise<void>}
	 */
	async function restore(id = field?.dataset.part, offset?: number): Promise<void> {
		await tick();
		const target = Array.from(paper?.querySelectorAll('textarea') ?? []).find(
			(el) => el.dataset.part === id
		);
		target?.focus();
		if (target && offset !== undefined) target.setSelectionRange(offset, offset);
	}
	/**
	 * Insère au curseur sans supprimer le texte sélectionné lors de l'ajout d'un verset.
	 * @param {SpeechPart} anchor Portion à insérer.
	 * @returns {void}
	 */
	function insert(anchor: SpeechPart): void {
		const parts = value.slice();
		const index = parts.findIndex((p) => p.id === field?.dataset.part);
		const part = parts[index];
		if (field && part && part.type !== 'quran') {
			const start = field.selectionStart;
			const end = anchor.type === 'citation' && part.type === 'text' ? field.selectionEnd : start;
			const left = part.text.slice(0, start),
				right = part.text.slice(end);
			if (anchor.type === 'citation') {
				anchor.text = part.text.slice(start, end);
				if (part.type === 'text' && !left && !right && anchor.text) {
					replacePart(part.id, { ...part, type: 'citation' });
					void restore(part.id, anchor.text.length);
					return;
				}
			}
			const before = { ...part, text: left };
			const after = { ...part, text: right, id: left ? textPart().id : part.id };
			if (part.inlineStyleRuns?.length) {
				const words = Array.from(part.text.matchAll(/\S+/gu));
				const from = words.filter((w) => w.index + w[0].length <= start).length;
				const to = words.filter((w) => w.index < end).length;
				before.inlineStyleRuns = sliceWordRuns(
					part.inlineStyleRuns,
					0,
					words.filter((w) => w.index < start).length
				);
				after.inlineStyleRuns = sliceWordRuns(
					part.inlineStyleRuns,
					words.filter((w) => w.index + w[0].length <= end).length,
					Infinity
				);
				if (anchor.type === 'citation' && anchor.text)
					anchor.inlineStyleRuns = sliceWordRuns(part.inlineStyleRuns, from, to);
			}
			parts.splice(
				index,
				1,
				...(left || !right ? [before] : []),
				anchor,
				...(right ? [after] : [])
			);
		} else parts.push(anchor);
		updateDraft(parts);
		const next = value[value.findIndex((p) => p.id === anchor.id) + 1];
		if (anchor.type === 'citation') void restore(anchor.id, anchor.text.length);
		else void restore(next.id, 0);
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
			insert(quranPart(reference));
			return;
		}
		const target = value.find((part) => part.id === pending.targetId);
		if (target?.type === 'quran') replacePart(target.id, { ...target, reference });
		const following = value[value.findIndex((p) => p.id === pending.targetId) + 1];
		void restore(field?.dataset.part ?? following?.id);
	}

	/**
	 * Gère la validation et le saut de ligne depuis chaque champ éditable.
	 * @param {KeyboardEvent} event Événement clavier du champ.
	 * @returns {void}
	 */
	function handleTranscriptKeydown(event: KeyboardEvent): void {
		if (!desktopShortcuts || event.isComposing || verseEditor) return;
		const keys = globalState.settings!.shortcuts.EDITING;
		if (matchesKey(keys.SAVE_TRANSCRIPT.keys, event)) {
			event.preventDefault();
			event.stopPropagation();
			if (!event.repeat) void onSubmit();
		} else if (matchesKey(keys.TRANSCRIPT_NEW_LINE.keys, event)) {
			event.preventDefault();
			event.stopPropagation();
			const field = event.currentTarget as HTMLTextAreaElement;
			field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
			field.dispatchEvent(new Event('input', { bubbles: true }));
		}
	}
</script>

{#snippet history()}
	<div class="history">
		<button
			aria-label={actionLabel('UNDO') + ' · ' + $speech.title()}
			disabled={!canUndo}
			onclick={undo}><Icon name="Undo2" size={16} /></button
		>
		<button
			aria-label={actionLabel('REDO') + ' · ' + $speech.title()}
			disabled={!canRedo}
			onclick={redo}><Icon name="Redo2" size={16} /></button
		>
	</div>
{/snippet}
<section data-structured-transcript-editor style:--zoom={transcriptFontSize / 16}>
	<header>
		<label for="transcript-text"
			><span class="material-icons-outlined text-accent-primary">notes</span
			>{$speech.title()}</label
		>
		<div class="zoom">
			<button
				aria-label={copy.decreaseTranscriptTextSize()}
				disabled={transcriptFontSize <= 12}
				onclick={() => changeTranscriptFontSize(-2)}>A−</button
			>
			<button
				aria-label={$desk.reset()}
				onclick={() => changeTranscriptFontSize(16 - transcriptFontSize)}
				>{Math.round((transcriptFontSize / 16) * 100)}%</button
			>
			<button
				aria-label={copy.increaseTranscriptTextSize()}
				disabled={transcriptFontSize >= 32}
				onclick={() => changeTranscriptFontSize(2)}>A+</button
			>
		</div>
		{@render history()}
		<div class="tools">
			<button onclick={() => openVerseSelector()}
				><Icon name="BookOpen" size={16} />{copy.insertVerse()}</button
			>
			<button onclick={() => insert(citationPart())}
				><span class="material-icons-outlined">format_quote</span>{copy.insertQuotation()}</button
			>
		</div>
	</header>
	<div
		class="paper"
		bind:this={paper}
		onfocusin={(event) => {
			if (event.target instanceof HTMLTextAreaElement) field = event.target;
		}}
	>
		{#each value as part, index (part.id)}
			{#if part.type === 'text'}
				<TranscriptPartInput
					partId={part.id}
					id={index === value.length - 1 ? 'transcript-text' : undefined}
					value={part.text}
					placeholder={value.length === 1 ? $LL.editor.transcriptPlaceholder() : ''}
					convertLabel={copy.convertToQuotation()}
					onConvert={() => replacePart(part.id, { ...part, type: 'citation' })}
					onInput={(text) => replacePart(part.id, { ...part, text })}
					onKeydown={handleTranscriptKeydown}
				/>
			{:else}
				<TranscriptAnchorBlock
					anchor={part}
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
	<!-- Le champ vide se replie au flou. Garder la cible sous le pointeur jusqu'au clic. -->
	<footer role="presentation" onmousedown={(event) => event.preventDefault()}>
		{@render history()}
		{#if onEditTimestamps}<button onclick={onEditTimestamps}
				><span class="material-icons-outlined">timer</span>{$desk.wbw()}</button
			>{/if}
		<small>{count} {$LL.editor.words().toLocaleLowerCase()}</small>
		<div class="actions">
			{#if onRemove}<button onclick={onRemove} aria-label={copy.removeSubtitleContext()}
					><Icon name="Trash2" size={16} /></button
				>{/if}
			<button class="cancel" onclick={onCancelEditing}>{$LL.common.cancel()}</button>
			<button class="save" onclick={() => void onSubmit()}
				><Icon name="Check" size={15} />{isEditing ? $desk.save() : $desk.add()}</button
			>
		</div>
	</footer>
</section>
{#if verseEditor}
	<QuranPassageSelector
		reference={verseEditor.reference}
		editing={!!verseEditor.targetId}
		title={verseEditor.targetId ? copy.selectQuranPassage() : copy.insertVerse()}
		onCancel={() => {
			verseEditor = null;
			void restore();
		}}
		onApply={applyVerseSelection}
	/>
{/if}

<style>
	section {
		border: 1px solid var(--border-color);
		border-radius: 10px;
		background: var(--bg-secondary);
	}
	header,
	footer,
	label,
	.tools,
	.history,
	.zoom,
	.actions,
	button {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	header,
	footer {
		padding: 5px 16px;
		flex-wrap: wrap;
		min-height: var(--panel-header);
		color: var(--text-secondary);
	}
	header {
		border-bottom: 1px solid var(--border-color);
		gap: 15px;
	}
	footer {
		border-top: 1px solid var(--border-color);
		position: sticky;
		bottom: 0;
		background: var(--bg-secondary);
	}
	label {
		font-size: 14px;
		font-weight: 600;
		color: var(--text-primary);
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	button {
		border-radius: var(--ui-radius);
		min-height: var(--control-height);
		padding: 0 10px;
		font-size: var(--ui-label);
		justify-content: center;
	}
	button:hover {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.36;
	}
	.zoom {
		gap: 0;
		background: var(--bg-primary);
		border-radius: var(--ui-radius);
	}
	.zoom button,
	.history button {
		padding: 0 7px;
		min-height: 30px;
	}
	.zoom button:nth-child(2),
	small {
		font-size: var(--ui-meta);
	}
	.tools,
	.actions {
		margin-inline-start: auto;
	}
	.tools button {
		--tone: var(--speech-green);
		color: var(--tone);
		background: color-mix(in srgb, var(--tone) 12%, var(--bg-primary));
		border: 1px solid color-mix(in srgb, var(--tone) 28%, transparent);
	}
	.tools button + button {
		--tone: var(--speech-gold);
	}
	.paper {
		padding: 14px 21px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-height: clamp(125px, 38.6cqh, 330px);
		font-size: calc(18px * var(--zoom));
	}
	.save {
		background: var(--accent-primary);
		color: var(--text-on-accent);
		font-weight: 600;
		padding: 0 15px;
		min-height: 36px;
	}
	header .history {
		display: none;
	}
	footer .history {
		border-inline-end: 1px solid var(--border-color);
		padding-inline-end: 6px;
	}
	@container (min-width:681px) and (max-height:560px) {
		.paper {
			padding-block: 10px;
			gap: 7px;
		}
	}
	@container (max-width:680px) {
		header,
		footer {
			padding: 5px 8px;
			gap: 5px;
			min-height: 48px;
		}
		label {
			font-size: var(--ui-label);
		}
		header .history {
			display: flex;
		}
		footer .history,
		small {
			display: none;
		}
		.zoom {
			margin-inline-start: auto;
			background: none;
		}
		.tools {
			width: 100%;
		}
		.tools button {
			flex: 1;
		}
		button,
		.zoom button,
		.history button {
			font-size: var(--ui-meta);
			padding: 0 4px;
		}
		.actions,
		.history {
			gap: 3px;
		}
		.save {
			padding: 0 9px;
		}
		.paper {
			padding: 10px 9px;
			font-size: calc(16px * var(--zoom));
			gap: 5px;
			min-height: 120px;
		}
	}
	@container (max-height:400px) {
		.paper {
			min-height: 64px;
			padding-block: 6px;
		}
	}
</style>
