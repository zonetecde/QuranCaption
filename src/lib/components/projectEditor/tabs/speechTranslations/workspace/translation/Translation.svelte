<script lang="ts">
	import { shortcutTitle, actionLabel } from '$lib/i18n/shortcutKey';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		getInlineStyleCss,
		getInlineStyleFlagsForWordIndex,
		getTranslationTrimUnits,
		tokenizeTranslationText,
		type QuranTranslationSegment,
		type TranslationInlineStyleFlags
	} from '$lib/classes/translations/Translation.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { type QuranPart, referenceKey } from '$lib/core/speechParts';
	import { translatedParts, toggleSpeechInlineStyles } from '$lib/render/transcriptReferences';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { onDestroy } from 'svelte';
	import {
		WbwTranslationService,
		type WbwTranslationLanguageCode
	} from '$lib/services/translations/WbwTranslationService';
	import TranslationWordSelector from './TranslationWordSelector.svelte';

	const project = globalState.currentProject!;
	const { history } = getProjectSession(project);
	onDestroy(finishQuranRangeDrag);

	type StyledTranslationWord = {
		text: string;
		wordIndex: number;
		flags: TranslationInlineStyleFlags;
		style: string;
	};

	let {
		edition,
		subtitle
	}: {
		edition: Edition;
		subtitle: SpeechClip;
		previousSubtitle?: SpeechClip;
	} = $props();

	const locked = $derived(
		project.content.timeline.getSubtitleTrack().locked ||
			project.content.timeline.translations[edition.name]?.locked === true
	);
	const copy = $derived($LL.translations);
	const translationsEditorState = $derived(() => project.projectEditorState.translationsEditor);
	const translation = $derived(() => subtitle.getTranslation(edition));
	const direction = $derived(() => (edition.direction === 'rtl' ? 'rtl' : 'ltr'));
	const rendered = $derived(
		translatedParts(project.content.projectTranslation, subtitle, edition.name, translation())
	);
	const hasAnchors = $derived(subtitle.parts.some((part) => part.type !== 'text'));
	const resolvedText = $derived(() =>
		project.content.projectTranslation.resolveStructuredTranslationText(
			edition,
			subtitle,
			translation()
		)
	);

	const requestedQuranWbwRanges = new Set<string>();
	let quranWbwWordsByKey = $state<Record<string, string[]>>({});
	let optionalIds = $state<string[]>([]);
	let expandedFullVerseAnchorIds = $state<string[]>([]);

	let quranDragAnchorId = $state<string | null>(null);
	let quranDragStartIndex = $state(-1);
	let quranDragHistoryActive = false;

	/**
	 * Retourne le libellé d'une zone libre selon sa position autour des ancres.
	 * @param {number} index Index de la zone libre.
	 * @param {number} anchorCount Nombre total d'ancres.
	 * @returns {string} Libellé localisé.
	 */
	function getFreeTextLabel(index: number, anchorCount: number): string {
		if (anchorCount === 0) return $LL.editor.subtitleTranslation();
		if (index === 0) return copy.freeTextBefore();
		if (index === anchorCount) return copy.freeTextAfter();
		return copy.freeTextBetween();
	}

	/**
	 * @param {string} id Identité de la zone facultative.
	 * @returns {void} Efface la traduction locale sans toucher aux autres plages.
	 */
	function removeOptionalFreeText(id: string): void {
		if (translation().textPart(id).text) updateText(id, '');
		optionalIds = optionalIds.filter((visible) => visible !== id);
	}

	/**
	 * Affiche le sélecteur de plage d'un verset complet.
	 * @param {string} anchorId Identifiant de l'ancre Quran.
	 * @returns {void}
	 */
	function showFullVerseRangeSelector(anchorId: string): void {
		if (expandedFullVerseAnchorIds.includes(anchorId)) return;
		expandedFullVerseAnchorIds = [...expandedFullVerseAnchorIds, anchorId];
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
		if (locked) return;
		history.track('edit structured translation', () => {
			translation().textPart(id).text = value;
			clearRanges(id);
			translation().updateStatus('reviewed', edition, project);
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
	 * Retourne la langue WBW choisie dans les paramètres de l'éditeur.
	 * @returns {WbwTranslationLanguageCode} Code de langue WBW à utiliser.
	 */
	function getQuranWbwLanguageCode(): WbwTranslationLanguageCode {
		return globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en';
	}

	/**
	 * Construit la clé de cache WBW d'une ancre Quran partielle.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @returns {string} Clé stable pour la plage et la langue.
	 */
	function getQuranWbwKey(anchor: QuranPart): string {
		return `${anchor.id}:${referenceKey(anchor.reference)}:${getQuranWbwLanguageCode()}`;
	}

	/**
	 * Retourne les mots WBW déjà chargés pour une ancre Quran.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @returns {string[]} Traductions mot à mot de la plage citée.
	 */
	function getQuranWbwWords(anchor: QuranPart): string[] {
		return quranWbwWordsByKey[getQuranWbwKey(anchor)] ?? [];
	}

	/**
	 * Charge les traductions mot à mot de la plage Quran réellement citée.
	 * @param {QuranPart} anchor Ancre Quran partielle.
	 * @returns {void}
	 */
	function ensureQuranWbwWords(anchor: QuranPart): void {
		const reference = anchor.reference;
		if (!reference || reference.startWord === null || reference.endWord === null) {
			return;
		}

		const key = getQuranWbwKey(anchor);
		if (requestedQuranWbwRanges.has(key) || quranWbwWordsByKey[key]) return;
		requestedQuranWbwRanges.add(key);

		void WbwTranslationService.getWordsForRange(
			getQuranWbwLanguageCode(),
			reference.surah,
			reference.verse,
			reference.startWord - 1,
			reference.endWord - 1
		)
			.then((words) => {
				quranWbwWordsByKey = {
					...quranWbwWordsByKey,
					[key]: words.filter((word) => word.trim().length > 0)
				};
			})
			.catch(() => requestedQuranWbwRanges.delete(key));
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
		settings.startUnitIndex = Math.min(startUnitIndex, endUnitIndex);
		settings.endUnitIndex = Math.max(startUnitIndex, endUnitIndex);
		settings.isBruteForce = false;
		clearRanges(anchor.id);
		translation().status = 'reviewed';
		project.content.projectTranslation.updateProjectPercentage(project, edition);
		translation().reviewReason = '';
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Démarre la sélection par glissement d'une traduction Quran.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @param {number} unitIndex Index du premier mot.
	 * @param {PointerEvent} event Événement souris.
	 * @returns {void}
	 */
	function beginQuranRangeDrag(anchor: QuranPart, unitIndex: number, event: PointerEvent): void {
		if (locked) return;
		if (!event.isPrimary || event.button !== 0 || quranDragHistoryActive) return;
		(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		event.preventDefault();
		history.begin('select Quran translation range');
		quranDragHistoryActive = true;
		quranDragAnchorId = anchor.id;
		quranDragStartIndex = unitIndex;
		updateQuranRange(anchor, unitIndex, unitIndex);
	}

	/**
	 * Étend la sélection Quran jusqu'au mot survolé.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @param {number} unitIndex Index actuellement survolé.
	 * @returns {void}
	 */
	function extendQuranRangeDrag(anchor: QuranPart, unitIndex: number): void {
		if (quranDragAnchorId !== anchor.id || quranDragStartIndex < 0) return;
		updateQuranRange(anchor, quranDragStartIndex, unitIndex);
	}

	/**
	 * Termine la transaction de sélection Quran en cours.
	 * @returns {void}
	 */
	function finishQuranRangeDrag(): void {
		quranDragAnchorId = null;
		quranDragStartIndex = -1;
		if (!quranDragHistoryActive) return;
		history.commit();
		quranDragHistoryActive = false;
	}

	/**
	 * Sélectionne un seul mot Quran au clavier.
	 * @param {QuranPart} anchor Ancre Quran concernée.
	 * @param {number} unitIndex Index du mot.
	 * @returns {void}
	 */
	function selectSingleQuranUnit(anchor: QuranPart, unitIndex: number): void {
		if (locked) return;
		history.track('select Quran translation range', () => {
			updateQuranRange(anchor, unitIndex, unitIndex);
		});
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
			if (manual && !settings.manualText) settings.manualText = getSelectedQuranText(anchor);
			settings.isBruteForce = manual;
			clearRanges(anchor.id);
			translation().updateStatus('to translate', edition, project);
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
			translation().updateStatus('reviewed', edition, project);
			globalState.updateVideoPreviewUI();
		});
	}

	/**
	 * Retourne les mots stylables de la traduction finale résolue.
	 * @returns {StyledTranslationWord[]} Liste de mots et leurs styles actuels.
	 */
	function getStyledWords(): StyledTranslationWord[] {
		const words: StyledTranslationWord[] = [];
		for (const part of rendered) {
			for (const token of tokenizeTranslationText(part.text)) {
				if (!token.isWord || token.wordIndex === null) continue;
				const flags = getInlineStyleFlagsForWordIndex(part.inlineStyleRuns ?? [], token.wordIndex);
				words.push({
					text: token.text,
					wordIndex: words.length,
					flags,
					style: getInlineStyleCss(flags)
				});
			}
		}
		return words;
	}

	/**
	 * Applique les styles actifs du panneau droit sur une plage de mots résolus.
	 * @param {number} start Index de début.
	 * @param {number} end Index de fin.
	 * @returns {void}
	 */
	function applyInlineStyles(start: number, end: number): void {
		if (locked) return;
		const flags: TranslationInlineStyleFlags = {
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
		history.track('style translation words', () => {
			toggleSpeechInlineStyles(rendered, start, end, flags, (id, runs) => {
				translation().parts[id].inlineStyleRuns = runs;
			});
		});
		globalState.updateVideoPreviewUI();
	}

	$effect(() => {
		for (const anchor of subtitle.parts) {
			if (anchor.type !== 'quran') continue;

			ensureQuranWbwWords(anchor);
		}
	});
</script>

<svelte:window
	onpointerup={finishQuranRangeDrag}
	onpointercancel={finishQuranRangeDrag}
	onblur={finishQuranRangeDrag}
/>

<div class="rounded-xl border border-color bg-accent p-2 sm:p-4 transition-colors">
	<div class="flex flex-wrap items-center gap-3 border-b border-color pb-3">
		{#if translationCatalog.getTranslationMetadata(edition.language)?.flag}
			<img
				src={translationCatalog.getTranslationMetadata(edition.language)!.flag}
				alt={edition.language}
				class="h-5 w-5 rounded-sm"
			/>
		{/if}
		<div class="min-w-0">
			<p class="text-sm font-semibold text-primary">{edition.language}</p>
			<p class="truncate text-xs text-thirdly">{edition.quranEdition?.author ?? ''}</p>
		</div>
		<div class="ms-auto flex items-center gap-2">
			<span
				class="rounded-full border px-2 py-1 text-xs {translation().status === 'ai translated'
					? 'border-blue-500/30 bg-blue-500/15 text-blue-300'
					: translation().status === 'to review'
						? 'border-yellow-500/30 bg-yellow-500/15 text-yellow-300'
						: translation().isStatusComplete()
							? 'border-green-500/30 bg-green-500/15 text-green-300'
							: 'border-orange-500/30 bg-orange-500/15 text-orange-300'}"
			>
				{translation().getFilterStatus() === 'ai translated'
					? copy.aiTranslatedStatus()
					: translation().status === 'to review'
						? $LL.status.toReview()
						: translation().getFilterStatus() === 'reviewed'
							? copy.manuallyTranslatedStatus()
							: $LL.editor.toReview()}
			</span>
		</div>
	</div>

	{#if translation().status === 'to review' && translation().reviewReason}
		<div
			class="mt-3 space-y-3 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-yellow-300"
		>
			<p dir="auto">{translation().reviewReason}</p>
			<button
				type="button"
				class="btn px-3 py-2 text-xs disabled:opacity-50"
				disabled={locked || !resolvedText().trim()}
				onclick={() =>
					history.track('review translation', () =>
						translation().updateStatus('reviewed', edition, project)
					)}>{$LL.translations.markAsReviewed()}</button
			>
		</div>
	{/if}

	{#if translationsEditorState().isInlineStyleMode}
		<div class="mt-4 rounded-lg border border-color bg-secondary p-3">
			<TranslationWordSelector
				words={getStyledWords()}
				direction={direction()}
				onSelection={applyInlineStyles}
			/>
		</div>
	{:else}
		<div class="mt-4 space-y-3" dir={direction()}>
			{#each subtitle.parts as anchor, anchorIndex (anchor.id)}
				{#if anchor.type === 'text'}
					{@const optional = hasAnchors && !anchor.text.trim()}
					{@const label = getFreeTextLabel(anchorIndex, subtitle.parts.length - 1)}
					{#if !optional || translation().textPart(anchor.id).text || optionalIds.includes(anchor.id)}
						<div class="relative">
							<label class="block">
								<span
									class="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-thirdly"
									>{label}</span
								>
								<textarea
									readonly={locked}
									value={translation().textPart(anchor.id).text ?? ''}
									oninput={(event) => updateText(anchor.id, event.currentTarget.value)}
									title={desktopShortcuts
										? shortcutTitle(
												actionLabel('INSERT_BLESSING'),
												globalState.settings?.shortcuts.EDITING.INSERT_BLESSING.keys
											)
										: undefined}
									onkeydown={desktopShortcuts
										? (event) =>
												handleBlessingShortcut(event, (value) => updateText(anchor.id, value))
										: undefined}
									rows={hasAnchors ? 2 : 4}
									class="w-full scroll-my-4 resize-y rounded-lg border border-dashed border-color bg-secondary px-3 py-2 text-sm text-primary"
									placeholder={$LL.translations.enterTranslationHere()}
								></textarea>
							</label>
							{#if optional}
								<button
									type="button"
									class="absolute right-0 -top-1 rounded p-0.5 text-thirdly opacity-15 transition hover:bg-secondary hover:opacity-70"
									aria-label={$LL.common.remove() + ' ' + label}
									onclick={() => removeOptionalFreeText(anchor.id)}
								>
									<span class="material-icons text-sm">close</span>
								</button>
							{/if}
						</div>
					{:else}
						<button
							type="button"
							class="mx-auto flex items-center gap-1 rounded-full px-2 py-1 text-[10px] text-thirdly opacity-30 transition hover:bg-secondary hover:opacity-100"
							aria-label={$LL.translations.add() + ' ' + label}
							onclick={() => (optionalIds = [...optionalIds, anchor.id])}
						>
							<span class="material-icons text-sm">add</span>{label}
						</button>
					{/if}
				{:else if anchor.type === 'citation'}
					<div class="rounded-xl border border-amber-500/35 bg-amber-500/8 p-3" dir={direction()}>
						<div class="mb-2 flex items-center justify-between gap-3">
							<div class="flex items-center gap-2">
								<span class="material-icons-outlined text-amber-300">format_quote</span>
								<div>
									<p class="text-sm font-semibold text-primary">{copy.quotationBlock()}</p>
								</div>
							</div>
						</div>
						<textarea
							readonly={locked}
							value={translation().textPart(anchor.id).text ?? ''}
							oninput={(event) => updateText(anchor.id, event.currentTarget.value)}
							title={desktopShortcuts
								? shortcutTitle(
										actionLabel('INSERT_BLESSING'),
										globalState.settings?.shortcuts.EDITING.INSERT_BLESSING.keys
									)
								: undefined}
							onkeydown={desktopShortcuts
								? (event) => handleBlessingShortcut(event, (value) => updateText(anchor.id, value))
								: undefined}
							rows="3"
							class="w-full scroll-my-4 resize-y rounded-lg border border-amber-500/25 bg-secondary px-3 py-2 text-sm text-primary"
							placeholder={$LL.translations.enterTranslationHere()}
						></textarea>
					</div>
				{:else}
					{@const reference = anchor.reference}
					{@const quranOriginal = getQuranOriginal(anchor)}
					{@const units = getTranslationTrimUnits(quranOriginal)}
					{@const settings = getQuranSettings(anchor)}
					{@const quranWbwWords = getQuranWbwWords(anchor)}
					{@const isFullVerse = reference?.startWord === null}
					{@const lastUnitIndex = Math.max(0, units.length - 1)}
					{@const hasCustomQuranRange =
						settings.startUnitIndex > 0 || settings.endUnitIndex < lastUnitIndex}
					{@const showQuranRangeSelector =
						!isFullVerse || hasCustomQuranRange || expandedFullVerseAnchorIds.includes(anchor.id)}
					<div
						class="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-3"
						dir={direction()}
					>
						<div class="flex flex-wrap items-center justify-between gap-3">
							<div>
								<p class="text-sm font-semibold text-primary">
									{copy.quranPassage()}
									{reference?.surah}:{reference?.verse}
									{#if isFullVerse}
										<span class="font-normal text-thirdly"> ({copy.fullVerse()})</span>
									{:else}
										<span class="ml-2 text-xs font-normal text-thirdly">
											{copy.wordsRange({
												start: reference?.startWord ?? 1,
												end: reference?.endWord ?? 1
											})}
										</span>
									{/if}
								</p>
								{#if !isFullVerse}
									{#if quranWbwWords.length > 0}
										<div
											class="mt-0.5 flex max-w-xl flex-wrap items-center gap-x-1 text-[11px] text-thirdly opacity-65"
											dir={WbwTranslationService.getLanguageDirection(getQuranWbwLanguageCode())}
										>
											<span class="material-icons-outlined text-xs! opacity-70">translate</span>
											<span>{quranWbwWords.join(' · ')}</span>
										</div>
									{/if}
								{/if}
							</div>
							<div class="flex items-center gap-3">
								{#if isFullVerse && !showQuranRangeSelector}
									<button
										type="button"
										class="flex items-center gap-1 text-xs text-thirdly opacity-55 transition hover:text-primary hover:opacity-100"
										onclick={() => showFullVerseRangeSelector(anchor.id)}
									>
										<span class="material-icons text-sm">tune</span>
										{copy.editQuranRange()}
									</button>
								{/if}
								<label class="flex cursor-pointer items-center gap-2 text-xs text-secondary">
									<input
										type="checkbox"
										checked={settings.isBruteForce}
										disabled={locked}
										onchange={(event) => setQuranManualMode(anchor, event.currentTarget.checked)}
									/>
									{copy.manualTranslation()}
								</label>
							</div>
						</div>

						{#if !quranOriginal && !settings.isBruteForce}
							<p class="mt-3 text-sm text-thirdly">{copy.quranTranslationMissing()}</p>
						{:else if settings.isBruteForce}
							<textarea
								readonly={locked}
								aria-label={copy.manualTranslation()}
								value={settings.manualText}
								oninput={(event) => updateQuranManualText(anchor, event.currentTarget.value)}
								title={desktopShortcuts
									? shortcutTitle(
											actionLabel('INSERT_BLESSING'),
											globalState.settings?.shortcuts.EDITING.INSERT_BLESSING.keys
										)
									: undefined}
								onkeydown={desktopShortcuts
									? (event) =>
											handleBlessingShortcut(event, (value) => updateQuranManualText(anchor, value))
									: undefined}
								rows="3"
								class="mt-3 w-full resize-y rounded-lg border border-emerald-500/25 bg-secondary px-3 py-2 text-sm text-primary"
							></textarea>
						{:else if isFullVerse && !showQuranRangeSelector}
							<div class="mt-3 rounded-lg border border-emerald-400/35 bg-emerald-500/7 px-4 py-3">
								<p class="whitespace-pre-line text-sm font-medium leading-relaxed text-primary">
									{getSelectedQuranText(anchor)}
								</p>
							</div>
						{:else}
							<div class="mt-3 rounded-lg border border-color bg-secondary p-3">
								<p class="mb-2 text-xs font-semibold text-thirdly">{copy.editQuranRange()}</p>
								<div
									class="flex select-none flex-wrap items-center gap-y-1"
									role="presentation"
									onpointerup={finishQuranRangeDrag}
								>
									{#each units as unit, unitIndex (`${anchor.id}-${unitIndex}-${unit.text}`)}
										{@const isSelected =
											settings.startUnitIndex <= unitIndex && unitIndex <= settings.endUnitIndex}
										{@const isFirstSelected = isSelected && unitIndex === settings.startUnitIndex}
										{@const isLastSelected = isSelected && unitIndex === settings.endUnitIndex}
										{@const isSingleSelected =
											isSelected && settings.startUnitIndex === settings.endUnitIndex}
										{@const selectedEdgeClass =
											direction() === 'rtl'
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
										<button
											type="button"
											class="translation-word max-sm:min-h-10 touch-none cursor-pointer border-2 border-transparent px-1 py-1 text-sm transition-all duration-200 {isSelected
												? `translation-word-selected text-[var(--text-on-selected-word)] ${
														isSingleSelected
															? 'translation-word-first-selected translation-word-last-selected'
															: selectedEdgeClass
													}`
												: 'translation-word-not-selected rounded-md text-secondary'}"
											onpointerdown={(event) => beginQuranRangeDrag(anchor, unitIndex, event)}
											onpointerenter={(event) => {
												if (event.isPrimary) extendQuranRangeDrag(anchor, unitIndex);
											}}
											onkeydown={(event) => {
												if (event.key === 'Enter' || event.key === ' ') {
													event.preventDefault();
													selectSingleQuranUnit(anchor, unitIndex);
												}
											}}
											ondragstart={(event) => event.preventDefault()}
										>
											{unit.text}
										</button>
									{/each}
								</div>
								<p class="mt-3 whitespace-pre-line text-sm font-medium text-primary">
									{getSelectedQuranText(anchor)}
								</p>
							</div>
						{/if}
					</div>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<style>
	textarea,
	.translation-word {
		font-size: calc(0.875rem * var(--reading-scale, 1));
	}
	@media (max-width: 640px) {
		textarea {
			font-size: max(1rem, calc(1rem * var(--reading-scale, 1)));
		}
	}
	.translation-word {
		border-left: 0 solid var(--accent-primary);
		border-right: 0 solid var(--accent-primary);
	}

	.translation-word-selected {
		background-color: var(--selected-word-bg);
		border-top: 2px solid var(--accent-primary);
		border-bottom: 2px solid var(--accent-primary);
	}

	.translation-word-first-selected {
		border-right: 2px solid var(--accent-primary);
		border-left: 0 solid var(--accent-primary);
		border-radius: 0 8px 8px 0;
	}

	.translation-word-last-selected {
		border-left: 2px solid var(--accent-primary);
		border-right: 0 solid var(--accent-primary);
		border-radius: 8px 0 0 8px;
	}

	.translation-word-first-selected.translation-word-last-selected {
		border: 2px solid var(--accent-primary);
		border-radius: 8px;
	}

	.translation-word-selected:hover {
		position: relative;
		z-index: 10;
		background: var(--bg-accent);
		color: var(--text-primary);
	}

	.translation-word-not-selected:hover {
		background-color: var(--bg-accent);
		border-color: var(--border-color);
		color: var(--text-primary);
	}
</style>
