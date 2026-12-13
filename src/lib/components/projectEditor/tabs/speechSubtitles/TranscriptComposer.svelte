<script lang="ts">
	import {
		wordOffsetSeconds,
		timelineMsToSeconds,
		toSeconds,
		durationBetween,
		timelineMs
	} from '$lib/core/time';
	import { textPart, speechText, withTextSlots, type SpeechPart } from '$lib/core/speechParts';
	import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
	import { SilenceClip } from '$lib/classes';
	import { normalizeTranscriptWordTimings } from '$lib/services/TranscriptTiming';
	import type { TranscriptAlignmentMetadata } from '$lib/types/transcription';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import { onDestroy, onMount } from 'svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import StructuredTranscriptEditor from './transcriptComposer/StructuredTranscriptEditor.svelte';
	import TranscriptBand from './TranscriptBand.svelte';
	import type { TranscriptBandSelection } from '$lib/services/TranscriptBandService';
	import { addSubtitlePreset, finishSubtitleEdit } from '$lib/services/SubtitleActions';
	import ShortcutService from '$lib/services/ShortcutService';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import {
		ensureManualWordByWordEditStateIsValid,
		enterManualWordByWordEdit,
		exitManualWordByWordEdit,
		handleManualWordByWordEditShortcutKeyDown,
		handleManualWordByWordEditShortcutKeyUp,
		openManualWordByWordEdit,
		moveManualWordByWordSelection,
		stampManualWordByWordCurrentWordAtCursor,
		type ManualWbwShortcutHandlers
	} from '$lib/services/WbwHelper';

	// Le compositeur remplace la liste à chaque frappe sans muter le segment avant validation.
	let transcriptParts = $state.raw<SpeechPart[]>([textPart()]);
	let loadedEditId: number | null = $state(null);
	let lastSavedParts: SpeechPart[] | null = null;
	let selectedTranscriptSelection = $state.raw<TranscriptBandSelection | null>(null);
	let transcriptBandSelectionResetKey = $state(0);
	let editShortcutTimer: ReturnType<typeof setTimeout> | null = null;
	let didTriggerManualEdit = false;
	const editShortcutHandlers: ManualWbwShortcutHandlers = {
		getTimer: () => editShortcutTimer,
		setTimer: (timer) => {
			editShortcutTimer = timer;
		},
		getDidTrigger: () => didTriggerManualEdit,
		setDidTrigger: (value) => {
			didTriggerManualEdit = value;
		},
		onShortPress: handleEditSubtitleShortcut,
		onLongPress: openManualWordByWordEdit
	};

	const editorState = $derived(() => globalState.getSubtitlesEditorState);
	const editedTranscript = $derived(() => {
		const clip = editorState().editSubtitle;
		return clip instanceof SpeechClip || clip instanceof SilenceClip ? clip : null;
	});
	// Synchronise l'orchestration locale avec le segment choisi dans la timeline.
	$effect(() => {
		const clip = editedTranscript();
		const parts = clip instanceof SpeechClip ? clip.parts : null;
		if (clip && (clip.id !== loadedEditId || parts !== lastSavedParts)) {
			loadedEditId = clip.id;
			selectedTranscriptSelection = null;
			lastSavedParts = parts;
			transcriptParts = parts ?? [textPart()];
			return;
		}

		if (!clip && loadedEditId !== null) {
			loadedEditId = null;
			selectedTranscriptSelection = null;
			transcriptParts = [textPart()];
		}
	});

	$effect(() => {
		const selection = selectedTranscriptSelection;
		if (!selection || transcriptParts === selection.parts) return;
		selectedTranscriptSelection = null;
		transcriptBandSelectionResetKey += 1;
	});

	/** Annule le brouillon et libère la sélection de la bande. @returns {void} */
	function cancelEditing(): void {
		if (globalState.shared.wbwEdit.active) exitManualWordByWordEdit();
		editorState().editSubtitle = null;
		editorState().pendingSplitEditNextId = null;
		selectedTranscriptSelection = null;
		transcriptBandSelectionResetKey += 1;
		loadedEditId = null;
		transcriptParts = [textPart()];
	}

	$effect(() => {
		ensureManualWordByWordEditStateIsValid();
	});

	/**
	 * Enregistre le texte courant avant d'ouvrir la saisie manuelle des timestamps.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture du mode WBW.
	 */
	async function openManualTimestamps(): Promise<void> {
		const clip = editedTranscript();
		if (!(clip instanceof SpeechClip)) return;
		const parts = submittedParts();
		if (!speechText(parts).trim()) {
			toast.error(get(LL).editor.transcriptCannotBeEmpty());
			return;
		}
		if (parts !== clip.parts) {
			if (!globalState.getSpeechTrack.editTranscript(clip, parts)) return;
			globalState.updateVideoPreviewUI();
		}
		if (!(await enterManualWordByWordEdit(clip))) {
			toast.error(get(LL).editor.cannotEnterWordEditMode());
		}
	}

	/**
	 * @param {SpeechPart} part Portion du sous-titre.
	 * @returns {boolean} Zone libre sans mot dans la bande, éventuellement traduite.
	 */
	function isEmptySlot(part: SpeechPart): boolean {
		return part.type === 'text' && !part.text.trim();
	}

	/**
	 * Rétablit les zones libres absentes de la bande autour des portions intégralement retenues.
	 * @param {SpeechPart[]} original Portions du segment édité.
	 * @param {SpeechPart[]} selected Mots choisis, avec leurs identités sources lorsqu'ils sont complets.
	 * @returns {SpeechPart[]} Nouvelle séquence avec les zones traduisibles d'origine.
	 */
	function keepTextSlots(original: SpeechPart[], selected: SpeechPart[]): SpeechPart[] {
		const indexes = new Map(original.map((part, index) => [part.id, index]));
		const result: SpeechPart[] = [];
		for (const part of selected) {
			if (isEmptySlot(part)) continue;
			const index = indexes.get(part.id);
			if (index === undefined) {
				result.push(part);
				continue;
			}
			// Une zone entre deux portions retenues n'est insérée qu'une fois.
			let start = index;
			if (result.at(-1)?.id !== original[index - 1]?.id) {
				while (start > 0 && isEmptySlot(original[start - 1])) start--;
			}
			let end = index + 1;
			while (end < original.length && isEmptySlot(original[end])) end++;
			result.push(...original.slice(start, end));
		}
		return withTextSlots(result);
	}

	/**
	 * Remplace le brouillon structuré par la plage choisie dans la bande transcript.
	 * @param {TranscriptBandSelection} selection Plage de mots sélectionnée.
	 * @returns {void}
	 */
	function handleTranscriptBandSelection(selection: TranscriptBandSelection): void {
		const clip = editedTranscript();
		if (!clip || !selection.parts.length) return;
		transcriptParts =
			clip instanceof SpeechClip ? keepTextSlots(clip.parts, selection.parts) : selection.parts;
		selectedTranscriptSelection = { ...selection, parts: transcriptParts };
		void submitTranscript(true);
	}

	/**
	 * Construit les timestamps WBW correspondant à une sélection de la bande.
	 *
	 * @param {SpeechClip} clip Sous-titre en cours d'édition.
	 * @param {TranscriptBandSelection | null} selection Sélection issue de la bande.
	 * @param {string} text Texte structuré sélectionné.
	 * @returns {TranscriptAlignmentMetadata | null} Métadonnées conservées ou `null`.
	 */
	function buildSelectionAlignmentMetadata(
		clip: SpeechClip,
		selection: TranscriptBandSelection | null,
		text: string
	): TranscriptAlignmentMetadata | null {
		if (!selection || transcriptParts !== selection.parts) return null;
		const selectedWords = selection.words;
		if (selectedWords.length === 0 || selectedWords.some((word) => word.estimatedTiming))
			return null;

		const durationS = Math.max(
			0,
			toSeconds(durationBetween(timelineMs(clip.startTime), timelineMs(clip.endTime)))
		);
		const words = normalizeTranscriptWordTimings(
			selectedWords.map((word) => ({
				...(word.location ? { location: word.location } : {}),
				...(typeof word.confidence === 'number' ? { confidence: word.confidence } : {}),
				word: word.text,
				start: Math.max(0, Math.min(durationS, wordOffsetSeconds(word.startMs, clip.startTime))),
				end: Math.max(0, Math.min(durationS, wordOffsetSeconds(word.endMs, clip.startTime)))
			})),
			durationS
		);

		return {
			source: 'manual',
			segment: clip.alignmentMetadata?.segment,
			refFrom: clip.alignmentMetadata?.refFrom,
			refTo: clip.alignmentMetadata?.refTo,
			matchedText: text,
			specialType: clip.alignmentMetadata?.specialType,
			timeFrom: timelineMsToSeconds(clip.startTime),
			timeTo: timelineMsToSeconds(clip.endTime),
			words
		};
	}

	/**
	 * Ouvre ou ferme l'édition du sous-titre situé sous le curseur timeline.
	 *
	 * @returns {void}
	 */
	export function handleEditSubtitleShortcut(): void {
		ProjectHistoryManager.track('edit subtitle shortcut', () => {
			const subtitleTrack = globalState.getSpeechTrack;
			const clipUnderCursor = subtitleTrack.getCurrentClip(
				globalState.getTimelineState.cursorPosition
			);
			if (!(clipUnderCursor instanceof SpeechClip || clipUnderCursor instanceof SilenceClip))
				return;
			const clip = clipUnderCursor;

			if (editorState().editSubtitle?.id === clip.id) {
				editorState().editSubtitle = null;
				return;
			}

			editorState().editSubtitle = clip;
		});
	}

	/**
	 * Une citation en cours de remplacement conserve sa traduction tant qu'elle est provisoirement vide.
	 * @param {SpeechClip} [editing] Segment source pendant la saisie automatique.
	 * @returns {SpeechPart[]} Contenu à écrire sur la piste.
	 */
	function submittedParts(editing?: SpeechClip): SpeechPart[] {
		if (!transcriptParts.some((part) => part.type === 'citation' && !part.text.trim()))
			return transcriptParts;
		return transcriptParts.flatMap((part) => {
			if (part.type !== 'citation' || part.text.trim()) return [part];
			const previous = editing?.parts.find((item) => item.id === part.id);
			return previous ? [previous] : [];
		});
	}

	/**
	 * Enregistre le texte courant et conserve l'édition lors d'une sauvegarde automatique.
	 * @param {boolean} [keepEditing=false] Garde les champs ouverts sans notification.
	 * @returns {Promise<void>} Promesse résolue après l'enregistrement.
	 */
	async function submitTranscript(keepEditing: boolean = false): Promise<void> {
		const clip = editedTranscript();
		// Un silence reste intact pendant la saisie jusqu'à la validation explicite.
		if (keepEditing && clip instanceof SilenceClip) return;

		const parts = submittedParts(keepEditing && clip instanceof SpeechClip ? clip : undefined);
		const normalizedText = speechText(parts).trim();

		if (!normalizedText) {
			if (!keepEditing) toast.error(get(LL).editor.transcriptCannotBeEmpty());
			return;
		}

		const selectionAlignment =
			keepEditing && clip instanceof SpeechClip
				? buildSelectionAlignmentMetadata(clip, selectedTranscriptSelection, normalizedText)
				: null;
		if (clip instanceof SpeechClip && clip.parts === parts && !selectionAlignment) {
			if (!keepEditing && !finishSubtitleEdit(clip.id)) cancelEditing();
			return;
		}
		/**
		 * Applique la modification et rattache les timestamps issus de la bande si nécessaire.
		 *
		 * @returns {boolean} `true` si la modification a réussi.
		 */
		const editTranscript = (): boolean => {
			if (!clip) {
				const added = globalState.getSpeechTrack.addTranscript(
					parts,
					globalState.getTimelineState.cursorPosition
				);
				if (!added) toast.error(get(LL).editor.endTimeMustBeGreater());
				return added;
			}
			if (clip instanceof SilenceClip) {
				return ProjectHistoryManager.track('convert silence to subtitle', () => {
					const track = globalState.getSpeechTrack;
					const index = track.clips.indexOf(clip);
					if (index === -1) return false;
					track.clips[index] = new SpeechClip(
						clip.startTime,
						clip.endTime,
						parts,
						globalState.getProjectTranslation.createTranslationsForSubtitleText(parts)
					);
					return true;
				});
			}

			const success = globalState.getSpeechTrack.editTranscript(clip, parts);
			if (success && selectionAlignment) {
				clip.alignmentMetadata = selectionAlignment;
				clip.wbwTimestampsManuallyEdited = true;
			}
			return success;
		};
		const success = selectionAlignment
			? ProjectHistoryManager.track('edit transcript from transcript band', editTranscript)
			: editTranscript();

		if (!success) return;

		lastSavedParts = clip instanceof SpeechClip ? clip.parts : null;
		globalState.updateVideoPreviewUI();
		if (keepEditing) return;
		toast.success(clip ? get(LL).editor.transcriptUpdated() : get(LL).editor.transcriptAdded());
		if (clip && finishSubtitleEdit(clip.id)) return;

		editorState().editSubtitle = null;
		editorState().pendingSplitEditNextId = null;
		selectedTranscriptSelection = null;
		transcriptBandSelectionResetKey += 1;
		loadedEditId = null;
		transcriptParts = [textPart()];
	}

	// Les raccourcis de lecture restent au niveau du composeur afin de couvrir tous ses champs.
	let temporarySpeedShortcutActive = false;

	/** Déclenche les commandes de saisie et de transport hors des sélecteurs. @param {KeyboardEvent} event Touche du composeur. @returns {void} */
	function handleComposerKeydown(event: KeyboardEvent): void {
		if (
			event.defaultPrevented ||
			event.isComposing ||
			document.querySelector('[data-quran-passage-selector]')
		)
			return;
		if (event.key === 'Escape' && editedTranscript()) {
			event.preventDefault();
			cancelEditing();
			return;
		}

		const isTypingTarget =
			event.target instanceof HTMLInputElement ||
			event.target instanceof HTMLTextAreaElement ||
			event.target instanceof HTMLSelectElement ||
			(event.target instanceof HTMLElement && event.target.isContentEditable);
		if (globalState.shared.wbwEdit.active && !isTypingTarget) {
			if (event.key === 'Enter') {
				event.preventDefault();
				if (!event.repeat) stampManualWordByWordCurrentWordAtCursor();
				return;
			}
			if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
				if (!event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
					event.preventDefault();
					moveManualWordByWordSelection(event.key === 'ArrowRight' ? 1 : -1);
					return;
				}
			}
		}
		if (
			(editedTranscript()
				? event.key.toLowerCase() === 's'
				: globalState.settings?.shortcuts.SUBTITLES_EDITOR.ADD_SILENCE.keys.some(
						(key) => key.toLowerCase() === event.key.toLowerCase()
					)) &&
			!event.ctrlKey &&
			!event.metaKey &&
			!event.altKey &&
			!event.shiftKey &&
			!isTypingTarget
		) {
			event.preventDefault();
			event.stopPropagation();
			if (editedTranscript()) {
				replaceEditedSubtitleWithSilence();
			} else if (!event.repeat) addSubtitlePreset('Silence');
			return;
		}

		if (
			event.key === 'Enter' &&
			editedTranscript() &&
			!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) &&
			!(
				event.target instanceof Element &&
				event.target.closest('[data-structured-transcript-editor], [data-quran-passage-selector]')
			)
		) {
			event.preventDefault();
			void submitTranscript();
			return;
		}

		const hasSupportedModifier =
			(event.ctrlKey || event.shiftKey) && !event.altKey && !event.metaKey;
		if (!hasSupportedModifier) return;

		const key = event.key.toLowerCase();
		const isSpace = key === ' ' || event.code === 'Space';
		const isArrowLeft = key === 'arrowleft';
		const isArrowRight = key === 'arrowright';
		const isSpeedKey = key === 'pageup' || key === 'pagedown';
		if (!isSpace && !isArrowLeft && !isArrowRight && !isSpeedKey) return;

		event.preventDefault();
		event.stopPropagation();

		if (isSpace) {
			if (!event.repeat) globalState.getVideoPreviewState.togglePlayPause();
			return;
		}

		if (isArrowLeft || isArrowRight) {
			const offset = isArrowRight ? 2000 : -2000;
			const currentTime = globalState.getTimelineState.cursorPosition;
			const nextTime = Math.max(1, currentTime + offset);
			globalState.getTimelineState.cursorPosition = nextTime;
			globalState.getTimelineState.movePreviewTo = nextTime;
			globalState.getVideoPreviewState.scrollTimelineToCursor();
			return;
		}

		if (!event.repeat && !temporarySpeedShortcutActive) {
			temporarySpeedShortcutActive = true;
			globalState.getVideoPreviewState.setTemporaryPlaybackSpeed(true);
		}
	}

	/** Rétablit la vitesse après l'appui temporaire. @param {KeyboardEvent} event Touche du composeur. @returns {void} */
	function handleComposerKeyup(event: KeyboardEvent): void {
		const key = event.key.toLowerCase();
		if ((key !== 'pageup' && key !== 'pagedown') || !temporarySpeedShortcutActive) return;

		event.preventDefault();
		event.stopPropagation();
		temporarySpeedShortcutActive = false;
		globalState.getVideoPreviewState.setTemporaryPlaybackSpeed(false);
	}

	/**
	 * Remplace le sous-titre en cours par un silence et valide l'édition.
	 *
	 * @returns {void}
	 */
	function replaceEditedSubtitleWithSilence(): void {
		const clip = editedTranscript();
		if (!(clip instanceof SpeechClip)) return;

		ProjectHistoryManager.track('replace subtitle with silence', () => {
			globalState.getSpeechTrack.editSubtitleToSpecial(clip, 'Silence');
		});
		globalState.updateVideoPreviewUI();
		toast.success(get(LL).editor.subtitleUpdated());
		cancelEditing();
	}

	/**
	 * Quitte l'édition avant que les champs internes ne puissent intercepter Échap.
	 *
	 * @param {KeyboardEvent} event Événement clavier reçu en phase de capture.
	 * @returns {void}
	 */
	function handleComposerEscape(event: KeyboardEvent): void {
		if (
			event.key !== 'Escape' ||
			event.defaultPrevented ||
			!editedTranscript() ||
			document.querySelector('[data-quran-passage-selector]')
		)
			return;

		event.preventDefault();
		event.stopPropagation();
		cancelEditing();
	}

	onMount(() => {
		const shortcut = globalState.settings?.shortcuts.SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE;
		window.addEventListener('keydown', handleComposerEscape, true);
		// Dans l'overlay rapide, la timeline conserve la gestion du raccourci E.
		if (!shortcut || globalState.shared.quickTimelineEditor.active) {
			return () => window.removeEventListener('keydown', handleComposerEscape, true);
		}

		ShortcutService.registerShortcut({
			key: shortcut,
			onKeyDown: (event) => handleManualWordByWordEditShortcutKeyDown(event, editShortcutHandlers),
			onKeyUp: () => handleManualWordByWordEditShortcutKeyUp(editShortcutHandlers)
		});

		return () => {
			window.removeEventListener('keydown', handleComposerEscape, true);
			ShortcutService.unregisterShortcut(shortcut);
		};
	});

	onDestroy(() => {
		if (editShortcutTimer) clearTimeout(editShortcutTimer);
		if (globalState.shared.wbwEdit.active && !globalState.shared.quickTimelineEditor.active) {
			exitManualWordByWordEdit();
		}
		if (temporarySpeedShortcutActive) {
			globalState.getVideoPreviewState.setTemporaryPlaybackSpeed(false);
		}
	});
</script>

<svelte:window onkeydown={handleComposerKeydown} onkeyup={handleComposerKeyup} />

<div class="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-2 lg:gap-6 lg:p-8">
	{#if globalState.shared.wbwEdit.active}
		<section class="flex flex-col gap-4 rounded-xl border border-yellow-400/30 bg-secondary p-4">
			<div class="flex items-start justify-between gap-3">
				<p>{$LL.editor.wbwTimestampGuide()}</p>
				<button
					type="button"
					class="shrink-0 cursor-pointer rounded-lg border border-color p-2 hover:bg-accent"
					onclick={cancelEditing}
					aria-label={$LL.editor.closeButton()}
				>
					<span class="material-icons-outlined">close</span>
				</button>
			</div>
			<div class="flex flex-wrap gap-2 text-2xl" dir="auto" data-manual-wbw-words>
				{#each globalState.shared.wbwEdit.draftWords as word, index (index)}
					<button
						type="button"
						class="cursor-pointer rounded-lg border px-3 py-2"
						class:border-yellow-400={index === globalState.shared.wbwEdit.currentWordIndex}
						class:bg-accent={index === globalState.shared.wbwEdit.currentWordIndex}
						aria-current={index === globalState.shared.wbwEdit.currentWordIndex
							? 'step'
							: undefined}
						onclick={() => {
							globalState.shared.wbwEdit.currentWordIndex = index;
						}}
					>
						{word.word}
					</button>
				{/each}
			</div>
		</section>
	{:else}
		{#key loadedEditId}
			<StructuredTranscriptEditor
				bind:value={transcriptParts}
				isEditing={Boolean(editedTranscript())}
				isSilence={editedTranscript() instanceof SilenceClip}
				onCancelEditing={cancelEditing}
				onSubmit={submitTranscript}
				onEditTimestamps={editedTranscript() instanceof SpeechClip
					? openManualTimestamps
					: undefined}
				onConvertToSilence={editedTranscript() instanceof SpeechClip
					? replaceEditedSubtitleWithSilence
					: undefined}
			/>
		{/key}

		<TranscriptBand
			editedClipId={editedTranscript()?.id ?? null}
			selectionResetKey={transcriptBandSelectionResetKey}
			onSelectRange={handleTranscriptBandSelection}
		/>
	{/if}
</div>
