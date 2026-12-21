<script lang="ts">
	import {
		wordOffsetSeconds,
		timelineMsToSeconds,
		toSeconds,
		durationBetween,
		timelineMs
	} from '$lib/core/time';
	import { textPart, speechText, withTextSlots, type SpeechPart } from '$lib/core/speechParts';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
	import type { TranscriptAlignmentMetadata } from '$lib/services/speech/transcription';
	import TranscriptionToolbar from './TranscriptionToolbar.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount, tick } from 'svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import StructuredTranscriptEditor from './transcriptComposer/StructuredTranscriptEditor.svelte';
	import TranscriptBand from './TranscriptBand.svelte';
	import type { TranscriptBandSelection } from '$lib/services/speech/TranscriptBandService';
	import {
		finishSubtitleEdit,
		markSubtitleStart,
		notifySubtitleLock
	} from '$lib/services/subtitles/SubtitleActions';
	import { movePlayhead } from '../../timeline/timelineActions';
	import { deleteTimelineClips } from '$lib/editor/timeline/timelineEdits';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import {
		ProjectHistoryManager,
		projectHistoryAvailability
	} from '$lib/services/project/ProjectHistoryManager';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import {
		ensureManualWordByWordEditStateIsValid,
		enterManualWordByWordEdit,
		exitManualWordByWordEdit,
		handleManualWordByWordEditShortcutKeyDown,
		handleManualWordByWordEditShortcutKeyUp,
		openManualWordByWordEdit,
		type ManualWbwShortcutHandlers
	} from '$lib/services/translations/WbwHelper';

	// Le compositeur remplace la liste à chaque frappe sans muter le segment avant validation.
	let transcriptParts = $state.raw<SpeechPart[]>([textPart()]);
	let loadedEditId: number | null = $state(null);
	let gap: { start: number; end: number } | null = $state(null);
	type Draft = { parts: SpeechPart[]; selection: TranscriptBandSelection | null };
	let past = $state.raw<Draft[]>([]),
		future = $state.raw<Draft[]>([]);
	let session = {};
	let savedDraft: SpeechPart[] | null = null;
	/** @param {boolean} redo Sens de navigation. @returns {void} Restaure le brouillon ou la transaction du projet. */
	function step(redo: boolean): void {
		if (editedTranscript()) {
			if (redo) ProjectHistoryManager.redo();
			else ProjectHistoryManager.undo();
			return;
		}
		const stack = redo ? future : past;
		const draft = stack.at(-1);
		if (!draft) return;
		const current = { parts: transcriptParts, selection: selectedTranscriptSelection };
		if (redo) {
			future = future.slice(0, -1);
			past = [...past, current];
		} else {
			past = past.slice(0, -1);
			future = [...future, current];
		}
		transcriptParts = draft.parts;
		selectedTranscriptSelection = draft.selection;
		transcriptBandSelectionResetKey++;
	}
	/** @param {SpeechPart[]} parts Nouvelle saisie locale. @returns {void} */
	function change(parts: SpeechPart[]): void {
		if (!editedTranscript()) {
			past = [
				...past.slice(-99),
				{ parts: transcriptParts, selection: selectedTranscriptSelection }
			];
			future = [];
		}
		transcriptParts = parts;
		transcriptBandSelectionResetKey++;
	}
	/** @returns {void} Isole les actions de chaque session de saisie. */
	function resetHistory(): void {
		past = [];
		future = [];
		session = {};
		savedDraft = null;
	}
	/** @returns {void} Annule seulement les sauvegardes du segment courant. */
	function discard(): void {
		if (editedTranscript() && globalState.currentProject) {
			if (notifySubtitleLock(globalState.currentProject)) return;
			const { history } = getProjectSession(globalState.currentProject);
			history.cancelSession(session);
			globalState.updateVideoPreviewUI();
		}
		cancelEditing();
	}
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
		return clip instanceof SpeechClip ? clip : null;
	});
	// Synchronise l'orchestration locale avec le segment choisi dans la timeline.
	$effect(() => {
		const clip = editedTranscript();
		const parts = clip?.parts ?? null;
		if (clip && (clip.id !== loadedEditId || parts !== lastSavedParts)) {
			if (loadedEditId !== clip.id) resetHistory();
			savedDraft = null;
			loadedEditId = clip.id;
			gap = null;
			editorState().markedSubtitleStart = null;
			selectedTranscriptSelection = null;
			lastSavedParts = parts;
			transcriptParts = parts ?? [textPart()];
			return;
		}

		if (!clip && loadedEditId !== null) {
			resetHistory();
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
		resetHistory();
		loadedEditId = null;
		gap = null;
		editorState().markedSubtitleStart = null;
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
		if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
		const clip = editedTranscript();
		if (!(clip instanceof SpeechClip)) return;
		const parts = submittedParts(clip);
		if (!speechText(parts).trim()) {
			toast.error(get(LL).editor.transcriptCannotBeEmpty());
			return;
		}
		if (parts !== clip.parts && savedDraft !== transcriptParts) {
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
			result.push(...original.slice(start, index), part, ...original.slice(index + 1, end));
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
		if (
			!selection.parts.length ||
			!globalState.currentProject ||
			notifySubtitleLock(globalState.currentProject)
		)
			return;
		change(clip ? keepTextSlots(clip.parts, selection.parts) : selection.parts);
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
			durationS,
			true
		);
		if (words.some((word) => word.end <= word.start)) return null;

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
	 * Ouvre le sous-titre ou le trou situé sous le curseur timeline, ou referme sa saisie.
	 * @returns {void}
	 */
	export function handleEditSubtitleShortcut(): void {
		if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
		if (!editedTranscript() && speechText(transcriptParts).trim()) return;
		const track = globalState.getSpeechTrack;
		const time = globalState.getTimelineState.cursorPosition;
		const clip = track.getCurrentClip(time);
		if (clip instanceof SpeechClip) {
			if (editorState().editSubtitle?.id === clip.id) cancelEditing();
			else editorState().editSubtitle = clip;
			return;
		}
		const range = track.getTranscriptGap(time);
		if (!range) return;
		if (gap?.start === range.start && gap.end === range.end) {
			cancelEditing();
			return;
		}
		cancelEditing();
		gap = range;
	}

	/** Marque le début de la prochaine saisie au curseur. @returns {void} */
	export function handleMarkTranscriptStart(): void {
		if (markSubtitleStart()) {
			gap = null;
			transcriptBandSelectionResetKey++;
		}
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
		if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
		const clip = editedTranscript();
		if (keepEditing && !clip) return;

		const parts = submittedParts(clip ?? undefined);
		const normalizedText = speechText(parts).trim();

		if (!normalizedText) {
			if (!keepEditing) toast.error(get(LL).editor.transcriptCannotBeEmpty());
			return;
		}

		const selectionAlignment =
			keepEditing && clip instanceof SpeechClip
				? buildSelectionAlignmentMetadata(clip, selectedTranscriptSelection, normalizedText)
				: null;
		if (
			clip instanceof SpeechClip &&
			(clip.parts === parts || transcriptParts === savedDraft) &&
			!selectionAlignment
		) {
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
				const end = gap?.end ?? globalState.getTimelineState.cursorPosition;
				const { history } = getProjectSession(globalState.currentProject!);
				const added = history.track('add transcript', () => {
					const start = gap?.start ?? editorState().markedSubtitleStart ?? undefined;
					if (!globalState.getSpeechTrack.addTranscript(parts, end, start)) return false;
					if (selectedTranscriptSelection) {
						const created = globalState.getSpeechClips.find((item) => item.endTime === end);
						if (created) {
							const metadata = buildSelectionAlignmentMetadata(
								created,
								selectedTranscriptSelection,
								normalizedText
							);
							if (metadata) {
								created.alignmentMetadata = metadata;
								created.wbwTimestampsManuallyEdited = true;
							}
						}
					}
					history.assign(editorState(), 'markedSubtitleStart', end);
					return true;
				});
				if (!added) toast.error(get(LL).editor.endTimeMustBeGreater());
				return added;
			}

			const success = globalState.getSpeechTrack.editTranscript(clip, parts);
			if (success && selectionAlignment) {
				clip.alignmentMetadata = selectionAlignment;
				clip.wbwTimestampsManuallyEdited = true;
			}
			return success;
		};
		const { history } = getProjectSession(globalState.currentProject);
		// Seule la frappe dans un même champ est regroupée.
		const field =
			clip &&
			!selectedTranscriptSelection &&
			parts.length === clip.parts.length &&
			parts.every((p, i) => p.id === clip.parts[i].id && p.type === clip.parts[i].type)
				? parts.find((p, i) => {
						const old = clip.parts[i];
						return p.type !== 'quran' && old.type !== 'quran' && p.text !== old.text;
					})?.id
				: undefined;
		const success = clip
			? history.track(
					selectionAlignment ? 'edit transcript from transcript band' : 'edit transcript',
					editTranscript,
					{ session, field }
				)
			: editTranscript();
		if (!success) return;
		savedDraft = transcriptParts;
		selectedTranscriptSelection = null;
		lastSavedParts = clip instanceof SpeechClip ? clip.parts : null;
		globalState.updateVideoPreviewUI();
		if (keepEditing) return;
		toast.success(clip ? get(LL).editor.transcriptUpdated() : get(LL).editor.transcriptAdded());
		if (clip && finishSubtitleEdit(clip.id)) return;

		editorState().editSubtitle = null;
		editorState().pendingSplitEditNextId = null;
		selectedTranscriptSelection = null;
		transcriptBandSelectionResetKey += 1;
		resetHistory();
		loadedEditId = null;
		gap = null;
		transcriptParts = [textPart()];
	}

	/**
	 * Efface le sous-titre en cours et conserve les positions voisines.
	 * @returns {void}
	 */
	function removeEditedTranscript(): void {
		if (!globalState.currentProject || notifySubtitleLock(globalState.currentProject)) return;
		const clip = editedTranscript();
		const project = globalState.currentProject;
		if (!clip || !project || !deleteTimelineClips(project, [clip.id], false)) return;
		globalState.updateVideoPreviewUI();
		cancelEditing();
	}

	onMount(() => {
		const { EDITING: keys, SUBTITLES_EDITOR: subtitles } = globalState.settings!.shortcuts;
		const video = globalState.getVideoPreviewState;
		/** @returns {boolean} Le sélecteur de versets conserve ses propres commandes. */
		const available = () => !document.querySelector('[data-quran-passage-selector]');
		/**
		 * Limite les commandes de lecture aux champs du transcript pendant la saisie.
		 * @param {KeyboardEvent} event Touche reçue.
		 * @returns {boolean} La commande est disponible.
		 */
		const playback = (event: KeyboardEvent) =>
			available() &&
			(!(event.target instanceof HTMLElement) ||
				event.target.matches('.transcript-part-input') ||
				!event.target.closest('input, textarea, select, [contenteditable]'));
		/** @returns {void} Rétablit la vitesse après relâchement ou perte du focus. */
		const restoreSpeed = () => video.setTemporaryPlaybackSpeed(false);
		const transport = { enabled: playback, allowInInput: true, priority: 10 };
		return ShortcutService.registerShortcuts([
			{
				key: subtitles.EDIT_LAST_SUBTITLE,
				enabled: available,
				onKeyDown: (event) =>
					handleManualWordByWordEditShortcutKeyDown(event, editShortcutHandlers),
				onKeyUp: () => handleManualWordByWordEditShortcutKeyUp(editShortcutHandlers),
				cancel: () => {
					if (editShortcutTimer) clearTimeout(editShortcutTimer);
					editShortcutTimer = null;
				}
			},
			{
				key: keys.EXIT_SUBTITLE_EDITING,
				allowInInput: true,
				enabled: (event) =>
					playback(event) &&
					Boolean(
						editedTranscript() ||
							gap ||
							editorState().markedSubtitleStart !== null ||
							globalState.shared.wbwEdit.active
					),
				onKeyDown: discard
			},
			{
				key: subtitles.MARK_SUBTITLE_START,
				enabled: () => available() && !editedTranscript() && !globalState.shared.wbwEdit.active,
				onKeyDown: handleMarkTranscriptStart
			},
			{
				key: keys.REMOVE_TRANSCRIPT,
				enabled: () =>
					available() && Boolean(editedTranscript()) && !globalState.shared.wbwEdit.active,
				onKeyDown: removeEditedTranscript
			},
			{
				key: keys.SAVE_TRANSCRIPT,
				enabled: () =>
					available() && Boolean(editedTranscript() || gap) && !globalState.shared.wbwEdit.active,
				onKeyDown: () => void submitTranscript()
			},
			{
				...transport,
				key: keys.TRANSCRIPT_PLAY_PAUSE,
				onKeyDown: () => video.togglePlayPause()
			},
			{
				...transport,
				key: keys.TRANSCRIPT_BACKWARD,
				repeat: true,
				onKeyDown: () => movePlayhead(-2000)
			},
			{
				...transport,
				key: keys.TRANSCRIPT_FORWARD,
				repeat: true,
				onKeyDown: () => movePlayhead(2000)
			},
			{
				...transport,
				key: keys.TRANSCRIPT_SPEED,
				onKeyDown: () => video.setTemporaryPlaybackSpeed(true),
				onKeyUp: restoreSpeed,
				cancel: restoreSpeed
			}
		]);
	});
</script>

<div class="composer">
	<TranscriptionToolbar
		clip={editedTranscript()}
		{gap}
		onNew={() => {
			cancelEditing();
			void tick().then(() =>
				document.querySelector<HTMLTextAreaElement>('#transcript-text')?.focus()
			);
		}}
		busy={!editedTranscript() && !!speechText(transcriptParts).trim()}
	/>
	<div class="scroll">
		{#key loadedEditId}
			<StructuredTranscriptEditor
				bind:value={() => transcriptParts, change}
				isEditing={!!editedTranscript()}
				undo={() => step(false)}
				redo={() => step(true)}
				canUndo={editedTranscript() ? $projectHistoryAvailability.canUndo : !!past.length}
				canRedo={editedTranscript() ? $projectHistoryAvailability.canRedo : !!future.length}
				onCancelEditing={discard}
				onSubmit={submitTranscript}
				onEditTimestamps={editedTranscript() ? openManualTimestamps : undefined}
				onRemove={editedTranscript() ? removeEditedTranscript : undefined}
			/>
		{/key}
		<TranscriptBand
			editedClipId={editedTranscript()?.id ?? null}
			selectionResetKey={transcriptBandSelectionResetKey}
			onSelectRange={handleTranscriptBandSelection}
		/>
	</div>
</div>

<style>
	.composer {
		height: 100%;
		container-type: size;
		display: flex;
		flex-direction: column;
		--speech-green: color-mix(in srgb, var(--color-emerald-400) 73%, var(--text-primary));
		--speech-gold: color-mix(in srgb, var(--color-amber-400) 73%, var(--text-primary));
	}
	.scroll {
		min-height: 0;
		overflow: auto;
		scroll-padding-bottom: var(--panel-header);
		padding: 21px 24px;
		flex: 1;
	}
	@container (max-width:680px) {
		.scroll {
			padding: 10px;
		}
	}
	@container (max-height:560px) {
		.scroll {
			padding-block: 10px;
		}
	}
</style>
