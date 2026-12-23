<script lang="ts">
	import { androidBackButton } from '$lib/platform/android/back';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import TranslationWordSelector from '../../../translationsEditor/workspace/translation/TranslationWordSelector.svelte';
	import { labels } from '../../../translationsEditor/labels';
	import { shortcutTitle, actionLabel } from '$lib/i18n/shortcutKey';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import Icon from '$lib/components/shared/Icon.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		shiftTranslationAnnotations,
		getTranslationTrimUnits,
		type QuranTranslationSegment
	} from '$lib/classes/translations/Translation.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { referenceKey, type QuranPart, type SpeechPart } from '$lib/core/speechParts';
	import { getProjectSession } from '$lib/editor/session/projectSession';

	const project = globalState.currentProject!;
	const { history } = getProjectSession(project);

	let {
		edition,
		anchor,
		optional = false,
		remove,
		subtitle
	}: {
		edition: Edition;
		subtitle: SpeechClip;
		anchor: SpeechPart;
		optional?: boolean;
		remove: () => void;
	} = $props();

	const locked = $derived(translationLock(project, [edition.name]));
	const copy = $derived($LL.translations);
	const translation = $derived(() => subtitle.getTranslation(edition));
	const direction = $derived(() => (edition.direction === 'rtl' ? 'rtl' : 'ltr'));
	const complete = $derived(
		project.content.projectTranslation.hasSpeechTranslation(edition, subtitle, translation())
	);

	// undefined suit le mode par défaut, null respecte une fermeture explicite.
	let draft = $state<[number, number] | null>();
	let lastClicked = $state<number | null>(null);
	let confirming = $state(false);
	const passage = $derived(anchor.type === 'quran' ? referenceKey(anchor.reference) : null);
	$effect(() => {
		// Une même portion peut changer de limites sans changer d'identifiant.
		void passage;
		draft = undefined;
		lastClicked = null;
	});
	/**
	 * Comme dans les projets Quran, un second clic sur le même mot l'isole.
	 * @param {number} index Mot pressé.
	 * @returns {number} Début de la plage prévisualisée puis retenue dans le brouillon.
	 */
	function clickStart(index: number): number {
		const start = draft?.[0] ?? 0;
		return index < start || lastClicked === index ? index : start;
	}

	/**
	 * Insère la bénédiction prophétique à la position du curseur.
	 * @param {KeyboardEvent} event Événement clavier du textarea.
	 * @param {(value: string) => void} update Fonction de mise à jour du champ.
	 * @returns {void}
	 */
	function handleBlessingShortcut(event: KeyboardEvent, update: (value: string) => void): void {
		if (
			!desktopShortcuts ||
			!matchesKey(globalState.settings!.shortcuts.EDITING.INSERT_BLESSING.keys, event)
		)
			return;
		event.stopPropagation();
		event.preventDefault();
		if (event.repeat) return;
		const textarea = event.currentTarget as HTMLTextAreaElement;
		const start = textarea.selectionStart ?? textarea.value.length;
		const end = textarea.selectionEnd ?? start;
		const nextValue = `${textarea.value.slice(0, start)}ﷺ${textarea.value.slice(end)}`;
		update(nextValue);
		requestAnimationFrame(() => {
			textarea.focus();
			textarea.setSelectionRange(start + 1, start + 1);
		});
	}

	/** @param {string} id Portion modifiée. @returns {void} Invalide seulement ses plages de mots. */
	function clearRanges(id: string): void {
		delete translation().parts[id].inlineStyleRuns;
		delete translation().parts[id].wbwRanges;
	}

	/**
	 * @param {string} id Zone libre ou citation sélectionnée.
	 * @param {string} value Texte littéral de la traduction.
	 * @returns {void}
	 */
	function updateText(id: string, value: string): void {
		if (locked || translation().textPart(id).text === value) return;
		history.track('edit structured translation', () => {
			translation().textPart(id).text = value;
			clearRanges(id);
			translation().manuallyEdited = true;
			translation().updateStatus(complete ? 'reviewed' : 'to translate', edition, project);
			globalState.updateVideoPreviewUI();
		});
	}

	/**
	 * Retourne la traduction complète de l'édition pour une ancre Quran.
	 * @param {QuranPart} anchor Ancre Quran.
	 * @returns {string} Traduction complète du verset.
	 */
	function getQuranOriginal(anchor: QuranPart): string {
		const reference = anchor.reference;
		if (!reference) return '';
		return (
			project.content.projectTranslation.versesTranslations[edition.name]?.[
				`${reference.surah}:${reference.verse}`
			] ?? ''
		);
	}

	/**
	 * Retourne les réglages persistants d'une ancre Quran.
	 * @param {QuranPart} anchor Ancre concernée.
	 * @returns {QuranTranslationSegment} Réglages de sélection ou de traduction manuelle.
	 */
	function getQuranSettings(anchor: QuranPart): QuranTranslationSegment {
		const units = getTranslationTrimUnits(getQuranOriginal(anchor));
		return translation().getQuranSegment(anchor.id, Math.max(0, units.length - 1));
	}

	/**
	 * Retourne les réglages persistants d'une ancre Quran pour une mutation utilisateur.
	 * @param {QuranPart} anchor Ancre concernée.
	 * @returns {QuranTranslationSegment} Réglages persistants de l'occurrence.
	 */
	function getMutableQuranSettings(anchor: QuranPart): QuranTranslationSegment {
		const units = getTranslationTrimUnits(getQuranOriginal(anchor));
		// Hors ligne, conserver la plage enregistrée jusqu'au retour du texte officiel.
		return translation().getOrCreateQuranSegment(
			anchor.id,
			units.length ? units.length - 1 : Number.MAX_SAFE_INTEGER
		);
	}

	/**
	 * Retourne le texte Quran actuellement choisi pour une ancre.
	 * @param {QuranPart} anchor Ancre Quran.
	 * @returns {string} Traduction de l'édition ou remplacement manuel.
	 */
	function getSelectedQuranText(anchor: QuranPart): string {
		return project.content.projectTranslation.resolveSpeechQuranText(
			edition.name,
			translation(),
			anchor
		);
	}

	/**
	 * Applique une plage continue à une ancre Quran pendant une sélection souris.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @param {number} startUnitIndex Index de début.
	 * @param {number} endUnitIndex Index de fin.
	 * @returns {void}
	 */
	function updateQuranRange(anchor: QuranPart, startUnitIndex: number, endUnitIndex: number): void {
		if (locked) return;
		const settings = getMutableQuranSettings(anchor);
		const part = translation().parts[anchor.id];
		Object.assign(
			part,
			shiftTranslationAnnotations(
				part,
				startUnitIndex - settings.startUnitIndex,
				endUnitIndex - startUnitIndex + 1
			)
		);
		settings.startUnitIndex = startUnitIndex;
		settings.endUnitIndex = endUnitIndex;
		settings.isBruteForce = false;
		translation().manuallyEdited = true;
		translation().updateStatus(complete ? 'reviewed' : 'to translate', edition, project);
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Active ou désactive la traduction manuelle d'une ancre Quran.
	 * @param {QuranPart} anchor Ancre concernée.
	 * @param {boolean} manual État du mode manuel.
	 * @returns {void}
	 */
	function setQuranManualMode(anchor: QuranPart, manual: boolean): void {
		if (locked) return;
		history.track('toggle manual Quran translation', () => {
			const settings = getMutableQuranSettings(anchor);
			const before = getSelectedQuranText(anchor);
			if (manual && !settings.manualText) settings.manualText = before;
			settings.isBruteForce = manual;
			if (before !== getSelectedQuranText(anchor)) {
				clearRanges(anchor.id);
				translation().updateStatus('to translate', edition, project);
			}
		});
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Met à jour le remplacement manuel d'une ancre Quran.
	 * @param {QuranPart} anchor Ancre concernée.
	 * @param {string} value Nouveau texte manuel.
	 * @returns {void}
	 */
	function updateQuranManualText(anchor: QuranPart, value: string): void {
		if (locked) return;
		history.track('edit structured translation', () => {
			const settings = getMutableQuranSettings(anchor);
			settings.manualText = value;
			clearRanges(anchor.id);
			translation().manuallyEdited = true;
			translation().updateStatus(complete ? 'reviewed' : 'to translate', edition, project);
			globalState.updateVideoPreviewUI();
		});
	}

	/** @param {string} value Texte saisi dans la portion active. @returns {void} */
	function edit(value: string): void {
		if (anchor.type === 'quran') updateQuranManualText(anchor, value);
		else updateText(anchor.id, value);
	}
</script>

{#snippet field(value: string)}
	<div class="relative">
		<textarea
			readonly={!!locked}
			aria-label={anchor.type === 'quran' ? copy.manualTranslation() : copy.enterTranslationHere()}
			dir={direction()}
			{value}
			oninput={(event) => edit(event.currentTarget.value)}
			title={desktopShortcuts
				? shortcutTitle(
						actionLabel('INSERT_BLESSING'),
						globalState.settings?.shortcuts.EDITING.INSERT_BLESSING.keys
					)
				: undefined}
			onkeydown={desktopShortcuts ? (event) => handleBlessingShortcut(event, edit) : undefined}
			rows="1"
			placeholder={copy.enterTranslationHere()}
		></textarea>
		{#if optional && !locked}
			<button
				class="remove"
				aria-label={$LL.common.remove()}
				onclick={() => (value ? (confirming = true) : remove())}><Icon name="X" size={15} /></button
			>
		{:else if !locked}
			<span class="material-icons-outlined pen">edit</span>
		{/if}
	</div>
	{#if confirming}
		<div class="tools" use:androidBackButton={() => (confirming = false)}>
			{$labels.discard()}<button onclick={() => (confirming = false)}>{$LL.common.cancel()}</button
			><button
				disabled={!!locked}
				onclick={() => {
					edit('');
					confirming = false;
					remove();
				}}>{$LL.common.remove()}</button
			>
		</div>
	{/if}
{/snippet}

{#if anchor.type !== 'quran'}
	{@render field(translation().textPart(anchor.id).text)}
{:else}
	{@const verse = anchor}
	{@const units = getTranslationTrimUnits(getQuranOriginal(verse))}
	{@const last = units.length - 1}
	{@const settings = getQuranSettings(verse)}
	{@const manual = settings.isBruteForce}
	{@const trimmed = settings.startUnitIndex > 0 || settings.endUnitIndex < last}
	{@const partial = verse.reference.startWord !== null}
	{@const pending = partial && !manual && !trimmed && translation().status !== 'reviewed'}
	{@const range = draft === undefined && pending && !locked && units.length ? [0, last] : draft}
	<div class="tools">
		<span
			class="flex items-center gap-1 me-auto"
			style:color={pending ? 'var(--translation-warning)' : 'var(--translation-done)'}
		>
			<Icon name="BookOpen" size={14} />
			{#if manual}{$labels.manualMode()}
			{:else if trimmed}{$labels.selected()}
			{:else if pending}{$LL.editor.toReview()}
			{:else if partial}{$LL.editor.reviewed()}
			{:else}{copy.fullVerse()}{/if}
		</span>
		{#if !range && !manual && units.length}<button
				disabled={!!locked}
				onclick={() => {
					lastClicked = null;
					draft = [settings.startUnitIndex, settings.endUnitIndex];
				}}><span class="material-icons-outlined">select_all</span>{copy.editQuranRange()}</button
			>{/if}
		{#if !range || pending}
			<label class="relative flex items-center gap-1 cursor-pointer">
				<input
					class="sr-only"
					type="checkbox"
					checked={manual}
					disabled={!!locked}
					onchange={() => {
						draft = undefined;
						lastClicked = null;
						setQuranManualMode(verse, !manual);
					}}
				/>
				<span class="material-icons-outlined">{manual ? 'undo' : 'edit'}</span>{manual
					? $labels.useEdition()
					: $labels.manualMode()}
			</label>
		{/if}
	</div>
	{#if manual}
		{@render field(settings.manualText)}
	{:else if !units.length}
		<p class="text-sm text-secondary">{copy.quranTranslationMissing()}</p>
	{:else if range}
		<TranslationWordSelector
			direction={direction()}
			disabled={!!locked}
			words={units.map((unit, wordIndex) => ({ text: unit.text, wordIndex }))}
			{clickStart}
			isWordSelected={(i) => !!range && i >= range[0] && i <= range[1]}
			onSelection={(start, end) => {
				const click = start === end;
				draft = [click ? clickStart(end) : start, end];
				lastClicked = click ? end : null;
			}}
		/>
		<div class="tools">
			{#if draft}<span hidden use:androidBackButton={() => (draft = null)}></span>{/if}
			<button
				class="me-auto"
				onclick={() => {
					lastClicked = null;
					draft = [0, last];
				}}>{copy.fullVerse()}</button
			>
			<button onclick={() => (draft = null)}>{$LL.common.cancel()}</button>
			<button
				disabled={!!locked}
				onclick={() => {
					const next = range;
					if (next && (next[0] !== settings.startUnitIndex || next[1] !== settings.endUnitIndex))
						history.track('select Quran translation range', () =>
							updateQuranRange(verse, next[0], next[1])
						);
					draft = null;
				}}>{$LL.common.apply()}</button
			>
		</div>
	{:else}
		<p class="verse" dir={direction()}>{getSelectedQuranText(verse)}</p>
	{/if}
{/if}

<style>
	textarea,
	.verse {
		width: 100%;
		display: block;
		white-space: pre-wrap;
		border: 1px solid var(--border-color);
		border-radius: 7px;
		padding: 12px 13px;
		background: color-mix(in srgb, var(--bg-primary) 70%, var(--bg-secondary));
		color: var(--text-primary);
		font: inherit;
		line-height: 1.5;
	}
	textarea {
		field-sizing: content;
		resize: none;
		padding-inline-end: 34px;
		scroll-margin-block: 72px;
	}
	textarea:focus,
	label:focus-within {
		outline: 1px solid var(--accent-primary);
	}
	.verse {
		background: color-mix(in srgb, var(--translation-done) 9%, transparent);
		border-color: color-mix(in srgb, var(--translation-done) 20%, transparent);
		padding-block: 10px;
	}
	.tools,
	button {
		display: flex;
		align-items: center;
		font-size: 12px;
		gap: 5px;
		color: var(--accent-primary);
	}
	.tools {
		flex-wrap: wrap;
		gap: 4px 14px;
		color: var(--text-secondary);
		margin-bottom: 6px;
	}
	button,
	label {
		min-height: 26px;
	}
	button:hover,
	label:hover {
		text-decoration: underline;
	}
	button:disabled,
	label:has(:disabled) {
		opacity: 0.5;
	}
	.material-icons-outlined {
		font-size: 14px;
	}
	.pen,
	.remove {
		position: absolute;
		inset-inline-end: 12px;
		top: 50%;
		transform: translateY(-50%);
		color: var(--text-thirdly);
		opacity: 0.65;
	}
	.pen {
		pointer-events: none;
	}
	@container (max-width:680px) {
		textarea,
		.verse {
			padding-block: 9px;
			padding-inline-start: 10px;
		}
		.tools {
			gap: 4px 10px;
		}
	}
	@media (pointer: coarse) {
		button,
		label {
			min-height: 36px;
		}
		.remove {
			padding: 9px;
			inset-inline-end: 0;
		}
	}
</style>
