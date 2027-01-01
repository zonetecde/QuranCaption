<script lang="ts">
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { readingFont, verseForReading } from './reading';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		addSubtitlePreset,
		applySubtitlePreset,
		finishSubtitleEdit,
		markSubtitleStart,
		removeSubtitles
	} from '$lib/services/subtitles/SubtitleActions';
	import { touchWordSelection } from '$lib/components/projectEditor/selection/touchWordSelection';
	import {
		SubtitleClip,
		PredefinedSubtitleClip,
		type PredefinedSubtitleType,
		type ReviewIssueCategory,
		isClipPendingVerification
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { automaticSplitSubtitleAtWord } from '$lib/services/segmentation/split';
	import {
		ensureManualWordByWordEditStateIsValid,
		exitManualWordByWordEdit,
		handleManualWordByWordEditShortcutKeyDown,
		handleManualWordByWordEditShortcutKeyUp,
		moveManualWordByWordSelection,
		openManualWordByWordEdit,
		stampManualWordByWordCurrentWordAtCursor,
		syncManualWordByWordSelectionFromVerseWord,
		syncVerseSelectionWithManualWordByWordIndex
	} from '$lib/services/translations/WbwHelper';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { tick, untrack } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';

	let {
		compact = false,
		onConfirm,
		phrase,
		onPreset
	}: {
		phrase?: { text: string; name: string };
		onPreset?: (value: Exclude<PredefinedSubtitleType, 'Other'>) => void;
		compact?: boolean;
		onConfirm?: () => Promise<void>;
	} = $props();
	let viewport: HTMLElement;
	let viewportHeight = $state(0);
	const buttons = $state<HTMLButtonElement[]>([]);
	// Attendre le rendu asynchrone du verset et ne jamais déplacer le texte sous le doigt.
	$effect(() => {
		if (!compact || isWordDragging || !viewportHeight) return;
		const button =
			buttons[subtitlesEditorState().endWordIndex] ??
			buttons[subtitlesEditorState().endWordIndex + 1];
		if (!button) return;
		const frame = requestAnimationFrame(() => {
			const bounds = viewport.getBoundingClientRect();
			const word = button.getBoundingClientRect();
			if (word.top < bounds.top) viewport.scrollTop += word.top - bounds.top;
			else if (word.bottom > bounds.bottom) viewport.scrollTop += word.bottom - bounds.bottom;
		});
		return () => cancelAnimationFrame(frame);
	});
	let subtitlesEditorState = $derived(() => globalState.getSubtitlesEditorState);
	let isWordDragging = $state(false);
	let didWordDrag = $state(false);
	let beforeDrag: [number, number];
	let dragStartWordIndex = $state(-1);
	let suppressNextWordClick = $state(false);
	let wordContextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let contextMenuWordIndex: number | null = $state(null);
	let editShortcutLongPressTimer: ReturnType<typeof setTimeout> | null = $state(null);
	let didTriggerManualWbwEdit = $state(false);

	const wbwShortcutHandlers = {
		getTimer: () => editShortcutLongPressTimer,
		setTimer: (timer: ReturnType<typeof setTimeout> | null) => {
			editShortcutLongPressTimer = timer;
		},
		getDidTrigger: () => didTriggerManualWbwEdit,
		setDidTrigger: (value: boolean) => {
			didTriggerManualWbwEdit = value;
		},
		onShortPress: () => {
			editCurrentOrLastSubtitle();
		},
		onLongPress: () => openManualWordByWordEdit(),
		delayMs: 500
	};

	export function goNextVerse(): void {
		if (
			subtitlesEditorState().selectedVerse <
			Quran.getVerseCount(subtitlesEditorState().selectedSurah)
		) {
			subtitlesEditorState().selectedVerse += 1;
			resetFirstAndLastWordIndex();
		} else {
			// go next surah
			if (subtitlesEditorState().selectedSurah < 114) {
				subtitlesEditorState().selectedSurah += 1;
				subtitlesEditorState().selectedVerse = 1;
				resetFirstAndLastWordIndex();
			}
		}
	}

	export async function goPreviousVerse(): Promise<void> {
		if (subtitlesEditorState().selectedVerse > 1) {
			subtitlesEditorState().selectedVerse -= 1;

			// Met le curseur à la fin du verset précédent
			// Récupère le verset précédent
			const previousVerse = await Quran.getVerse(
				subtitlesEditorState().selectedSurah,
				subtitlesEditorState().selectedVerse
			);
			if (previousVerse) {
				subtitlesEditorState().startWordIndex = previousVerse.words.length - 1;
				subtitlesEditorState().endWordIndex = previousVerse.words.length - 1;
			}
		} else {
			// go previous surah
			if (subtitlesEditorState().selectedSurah > 1) {
				subtitlesEditorState().selectedSurah -= 1;
				subtitlesEditorState().selectedVerse = Quran.getVerseCount(
					subtitlesEditorState().selectedSurah
				);

				// Met le curseur à la fin du verset précédent
				// Récupère le verset précédent
				const previousVerse = await Quran.getVerse(
					subtitlesEditorState().selectedSurah,
					subtitlesEditorState().selectedVerse
				);
				if (previousVerse) {
					subtitlesEditorState().startWordIndex = previousVerse.words.length - 1;
					subtitlesEditorState().endWordIndex = previousVerse.words.length - 1;
				}
			}
		}
	}

	const reading = $derived(
		globalState.currentProject?.content.videoStyle
			.getStylesOfTarget('arabic')
			.getEffectiveValue(
				'riwayah',
				subtitlesEditorState().editSubtitle?.id ?? -1,
				globalState.getTimelineState.cursorPosition
			)
	);
	const displayVerse = $derived(
		phrase
			? []
			: verseForReading(
					subtitlesEditorState().selectedSurah,
					subtitlesEditorState().selectedVerse,
					reading
				)
	);
	let selectedVerse = $derived(
		async () =>
			await Quran.getVerse(
				subtitlesEditorState().selectedSurah,
				subtitlesEditorState().selectedVerse
			)
	);

	/** Déplace la fin de la sélection sans inverser ses bornes.
	 * @param {boolean} previous Chercher le signe d'arrêt précédent.
	 * @returns {Promise<void>} Mise à jour une fois le verset chargé.
	 */
	async function selectPunctuation(previous: boolean): Promise<void> {
		const verse = await selectedVerse();
		if (!verse) return;
		const state = subtitlesEditorState();
		state.endWordIndex = previous
			? verse.getPreviousPunctuationMarkIndex(state.endWordIndex)
			: verse.getNextPunctuationMarkIndex(state.endWordIndex);
		state.startWordIndex = Math.min(state.startWordIndex, state.endWordIndex);
	}

	/** Sélectionne le verset chargé dans son intégralité. @returns {Promise<void>} Fin de la sélection. */
	export async function selectAllWords(): Promise<void> {
		const verse = await selectedVerse();
		if (!verse) return;
		subtitlesEditorState().startWordIndex = 0;
		subtitlesEditorState().endWordIndex = verse.words.length - 1;
	}
	const selectionCommands = [
		[
			'RESET_START_CURSOR',
			() => {
				subtitlesEditorState().startWordIndex = subtitlesEditorState().endWordIndex;
			}
		],
		['SELECT_ALL_WORDS', selectAllWords],
		['SET_END_TO_LAST', () => selectPunctuation(false)],
		['SET_END_TO_PREVIOUS', () => selectPunctuation(true)],
		['MARK_SUBTITLE_START', () => markSubtitleStart()],
		['ADD_CUSTOM_TEXT_CLIP', addCustomTextClip],
		['REMOVE_LAST_SUBTITLE', removeLastSubtitle]
	] as const;
	const wordCommands = [
		['PREVIOUS_VERSE', goPreviousVerse],
		['NEXT_VERSE', goNextVerse],
		['SELECT_NEXT_WORD', selectNextWord],
		['SELECT_PREVIOUS_WORD', selectPreviousWord],
		['ADD_SUBTITLE', () => (onConfirm ?? addSubtitle)()],
		...selectionCommands
	] as const;
	/**
	 * Applique le préréglage au segment en cours ou en crée un nouveau.
	 * @param {Exclude<PredefinedSubtitleType, 'Other'>} preset Type sélectionné.
	 * @returns {void}
	 */
	function usePreset(preset: Exclude<PredefinedSubtitleType, 'Other'>): void {
		const clip = subtitlesEditorState().editSubtitle;
		if (clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip) {
			if (onPreset) onPreset(preset);
			else applySubtitlePreset(clip, preset);
		} else addSubtitlePreset(preset);
	}

	const predefinedCommands = [
		['ADD_BASMALA', () => usePreset('Basmala')],
		['ADD_ISTIADHAH', () => usePreset("Isti'adha")],
		['ADD_AMIN', () => usePreset('Amin')],
		['ADD_TAKBIR', () => usePreset('Takbir')],
		['ADD_TAHMEED', () => usePreset('Tahmeed')],
		['ADD_TASLEEM', () => usePreset('Tasleem')],
		['ADD_SADAQA', () => usePreset('Sadaqa')]
	] as const;
	export const quickCommands = [...selectionCommands, ...predefinedCommands];

	/** Quitte le calage mot à mot ou la séquence de modification en cours. @returns {void} */
	export function exitEditing(): void {
		if (globalState.shared.wbwEdit.active) return exitManualWordByWordEdit();
		const editor = subtitlesEditorState();
		editor.editSubtitle = null;
		editor.pendingSplitEditNextId = null;
		editor.markedSubtitleStart = null;
	}

	$effect(() => {
		document.addEventListener('mouseup', handleGlobalWordMouseUp);
		const { SUBTITLES_EDITOR, PREDEFINED_SUBTITLES, EDITING } = globalState.settings!.shortcuts;
		const bindings: Parameters<typeof ShortcutService.registerShortcut>[0][] = [];
		for (const [action, onKeyDown] of wordCommands) {
			const move = action === 'SELECT_NEXT_WORD' || action === 'SELECT_PREVIOUS_WORD';
			bindings.push({
				key: SUBTITLES_EDITOR[action],
				allowOnButton: action === 'ADD_SUBTITLE' || action === 'MARK_SUBTITLE_START',
				onKeyDown,
				enabled: () =>
					action === 'ADD_SUBTITLE' || (!phrase && (!globalState.shared.wbwEdit.active || move)),
				repeat: move
			});
		}
		for (const [action, onKeyDown] of predefinedCommands) {
			bindings.push({
				key: PREDEFINED_SUBTITLES[action],
				onKeyDown,
				enabled: () => !globalState.shared.wbwEdit.active
			});
		}

		bindings.push({
			key: SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE,
			onKeyDown: (event) => handleManualWordByWordEditShortcutKeyDown(event, wbwShortcutHandlers),
			onKeyUp: () => handleManualWordByWordEditShortcutKeyUp(wbwShortcutHandlers),
			cancel: () => {
				if (editShortcutLongPressTimer) clearTimeout(editShortcutLongPressTimer);
				editShortcutLongPressTimer = null;
			}
		});
		bindings.push({
			key: EDITING.EXIT_SUBTITLE_EDITING,
			enabled: () =>
				Boolean(
					globalState.shared.wbwEdit.active ||
						subtitlesEditorState().editSubtitle ||
						subtitlesEditorState().markedSubtitleStart !== null
				),
			onKeyDown: exitEditing
		});
		const unregister = ShortcutService.registerShortcuts(bindings);
		return () => {
			document.removeEventListener('mouseup', handleGlobalWordMouseUp);
			unregister();
		};
	});

	export function editCurrentOrLastSubtitle(): void {
		ProjectHistoryManager.track('edit subtitle shortcut', () => {
			const subtitleTrack = globalState.getRecitationTrack;
			if (subtitleTrack.clips.length <= 0) return;

			const cursorPosition = globalState.getTimelineState.cursorPosition;
			const clipUnderCursor = subtitleTrack.getCurrentClip(cursorPosition);

			let clip: SubtitleClip | PredefinedSubtitleClip | null = null;
			if (clipUnderCursor) {
				clip = clipUnderCursor as SubtitleClip | PredefinedSubtitleClip;
			} else {
				clip = (subtitleTrack.clips.findLast((item) => item.endTime <= cursorPosition) ?? null) as
					| SubtitleClip
					| PredefinedSubtitleClip
					| null;
			}

			if (!clip) return;

			// Modifie le sous-titre
			if (globalState.getSubtitlesEditorState.editSubtitle?.id === clip.id) {
				// Si on est déjà en train de modifier ce sous-titre, on le quitte
				globalState.getSubtitlesEditorState.editSubtitle = null;
				return;
			}
			globalState.getSubtitlesEditorState.editSubtitle = clip;
		});
	}

	/**
	 * Sélectionne le mot suivant dans le verset.
	 * Si on est à la fin du verset, passe au verset suivant.
	 */
	export async function selectNextWord(): Promise<void> {
		if (globalState.shared.wbwEdit.active) {
			moveManualWordByWordSelection(1);
			syncVerseSelectionWithManualWordByWordIndex(subtitlesEditorState);
			return;
		}

		const project = globalState.currentProject;
		const verse = await displayVerse;
		if (!verse.length || project !== globalState.currentProject) return;
		const next = verse.find((word) => word.last > subtitlesEditorState().endWordIndex);
		if (next) {
			subtitlesEditorState().endWordIndex = next.last;
		} else {
			// Passe au verse suivant si on est à la fin du verset
			goNextVerse();
		}
	}

	/**
	 * Sélectionne le mot précédent dans le verset.
	 * Si on est au début du verset, passe au verset précédent.
	 */
	export async function selectPreviousWord(): Promise<void> {
		if (globalState.shared.wbwEdit.active) {
			moveManualWordByWordSelection(-1);
			syncVerseSelectionWithManualWordByWordIndex(subtitlesEditorState);
			return;
		}

		const current = displayVerse;
		const verse = await current;
		if (current !== displayVerse) return;
		const state = subtitlesEditorState();
		const previous = verse.findLast((word) => word.last < state.endWordIndex);
		if (previous) {
			if (previous.last < state.startWordIndex) state.startWordIndex = previous.first;
			state.endWordIndex = previous.last;
		} else {
			// Passe au verse précédent si on est au début du verset
			goPreviousVerse();
		}
	}

	let isAddingSubtitle = false;

	/**
	 * Ajoute ou modifie le sous-titre avec les mots sélectionnés.
	 * @param {ReviewIssueCategory} [issue] Motif confirmé pendant la révision guidée.
	 * @returns {Promise<void>} Fin de l’édition.
	 */
	export async function addSubtitle(issue?: ReviewIssueCategory): Promise<void> {
		if (globalState.shared.wbwEdit.active) {
			stampManualWordByWordCurrentWordAtCursor();
			return;
		}

		if (isAddingSubtitle) return;
		isAddingSubtitle = true;
		const project = globalState.currentProject;

		try {
			// Ajoute une sous-titre avec les mots sélectionnés
			const verse = await selectedVerse();
			if (!verse || !project || project !== globalState.currentProject) return;

			const subtitleTrack = globalState.getRecitationTrack;

			const currentEdited = subtitlesEditorState().editSubtitle;
			if (currentEdited) {
				const applied = await subtitleTrack.editSubtitle(
					currentEdited,
					verse,
					subtitlesEditorState().startWordIndex,
					subtitlesEditorState().endWordIndex,
					subtitlesEditorState().selectedSurah,
					issue
				);

				if (!applied || project !== globalState.currentProject) return;
				if (issue) {
					const result = subtitleTrack.getClipById(currentEdited.id);
					if (result instanceof SubtitleClip && isClipPendingVerification(result)) {
						subtitlesEditorState().editSubtitle = result;
						return;
					}
				}
				// Si on était en train de diviser un sous-titre, on passe au suivant
				const didAdvance = finishSubtitleEdit(currentEdited.id);
				toast.success(get(LL).editor.subtitleUpdated());
				if (!didAdvance) {
					await selectNextWord();
					if (project !== globalState.currentProject) return;
					subtitlesEditorState().startWordIndex = subtitlesEditorState().endWordIndex;
				}
				return;
			}

			const editor = subtitlesEditorState();
			const end = project.projectEditorState.timeline.cursorPosition;
			const start = editor.markedSubtitleStart;
			if (subtitleTrack.isLocked()) return;
			if (subtitleTrack.getSubtitleInsertionStart(end, start ?? undefined) === null) {
				toast.error(get(LL).editor.endTimeMustBeGreater());
				return;
			}
			const success = await subtitleTrack.addSubtitle(
				verse,
				editor.startWordIndex,
				editor.endWordIndex,
				editor.selectedSurah,
				end,
				start ?? undefined,
				() => {
					if (project === globalState.currentProject && editor.markedSubtitleStart === start)
						markSubtitleStart(end);
				}
			);
			if (success && project === globalState.currentProject) {
				await selectNextWord();
				if (project !== globalState.currentProject) return;
				subtitlesEditorState().startWordIndex = subtitlesEditorState().endWordIndex;
			}
		} finally {
			isAddingSubtitle = false;
		}
	}

	/**
	 * Réinitialise les indices de début et de fin des mots sélectionnés.
	 * Utilisé pour réinitialiser la sélection après un changement de verset
	 */
	function resetFirstAndLastWordIndex() {
		subtitlesEditorState().startWordIndex = 0;
		subtitlesEditorState().endWordIndex = 0;
	}

	/**
	 * Supprime le dernier sous-titre de la timeline (shortcut REMOVE_LAST_SUBTITLE).
	 */
	export function removeLastSubtitle(): void {
		const project = globalState.currentProject;
		if (!project) return;
		const target =
			project.projectEditorState.subtitlesEditor.editSubtitle ??
			project.content.timeline.getRecitationTrack().getLastClip();
		if (target) removeSubtitles(project, target);
	}

	/**
	 * Gère le clic sur un mot dans le sélecteur de mots.
	 * Met à jour les indices de début et de fin des mots sélectionnés.
	 * @param wordIndex L'index du mot cliqué.
	 */
	function handleWordClick(wordIndex: number): void {
		if (syncManualWordByWordSelectionFromVerseWord(wordIndex, subtitlesEditorState)) {
			return;
		}

		if (suppressNextWordClick) {
			suppressNextWordClick = false;
			return;
		}

		const state = subtitlesEditorState();
		if (wordIndex < state.startWordIndex || wordIndex === state.endWordIndex)
			state.startWordIndex = Number(buttons[wordIndex]?.dataset.first ?? wordIndex);
		state.endWordIndex = wordIndex;
	}
	function handleWordMouseDown(wordIndex: number, event: MouseEvent): void {
		if (globalState.shared.wbwEdit.active) {
			void wordIndex;
			void event;
			return;
		}

		if (event.button !== 0) return;
		event.preventDefault();
		const state = subtitlesEditorState();
		beforeDrag = [state.startWordIndex, state.endWordIndex];
		isWordDragging = true;
		didWordDrag = false;
		dragStartWordIndex = wordIndex;
	}

	function handleWordMouseEnter(wordIndex: number): void {
		if (globalState.shared.wbwEdit.active) {
			void wordIndex;
			return;
		}

		if (!isWordDragging) return;

		didWordDrag = true;
		const start = Math.min(dragStartWordIndex, wordIndex);
		subtitlesEditorState().startWordIndex = Number(buttons[start]?.dataset.first ?? start);
		subtitlesEditorState().endWordIndex = Math.max(dragStartWordIndex, wordIndex);
	}

	function stopWordDrag(): void {
		if (globalState.shared.wbwEdit.active) return;

		if (!isWordDragging) return;

		if (didWordDrag) {
			suppressNextWordClick = true;
			// Ne bloque que le clic natif déclenché juste après le drag.
			setTimeout(() => {
				suppressNextWordClick = false;
			}, 0);
		}

		isWordDragging = false;
		didWordDrag = false;
		dragStartWordIndex = -1;
	}

	function handleGlobalWordMouseUp(): void {
		stopWordDrag();
	}

	/**
	 * Vérifie si le mot visé peut déclencher un split automatique.
	 *
	 * @param {number} wordIndex Index 0-based du mot cliqué.
	 * @returns {boolean} True si l'action est disponible.
	 */
	export function canShowAutomaticSplitForWord(wordIndex: number): boolean {
		const editSubtitle = subtitlesEditorState().editSubtitle;
		if (!(editSubtitle instanceof SubtitleClip)) return false;
		if (
			!editSubtitle.alignmentMetadata ||
			editSubtitle.surah !== subtitlesEditorState().selectedSurah ||
			editSubtitle.verse !== subtitlesEditorState().selectedVerse
		)
			return false;
		if (wordIndex < editSubtitle.startWordIndex || wordIndex >= editSubtitle.endWordIndex)
			return false;
		return (
			wordIndex >= subtitlesEditorState().startWordIndex &&
			wordIndex <= subtitlesEditorState().endWordIndex
		);
	}

	/**
	 * Ouvre le menu contextuel du mot si le split automatique est permis.
	 *
	 * @param {number} wordIndex Index 0-based du mot cliqué.
	 * @param {MouseEvent} event Événement natif de clic droit.
	 */
	function handleWordContextMenu(wordIndex: number, event: MouseEvent): void {
		event.preventDefault();

		if (!canShowAutomaticSplitForWord(wordIndex)) {
			const editSubtitle = subtitlesEditorState().editSubtitle;
			if (
				editSubtitle instanceof SubtitleClip &&
				editSubtitle.alignmentMetadata &&
				editSubtitle.alignmentMetadata.words.length === 0
			) {
				console.warn(
					'[WordsSelector] Automatic split is unavailable because MFA word timestamps were not loaded for this clip.',
					{
						clipId: editSubtitle.id,
						surah: editSubtitle.surah,
						verse: editSubtitle.verse,
						wordIndex
					}
				);
			}
			contextMenuWordIndex = null;
			return;
		}

		event.preventDefault();
		contextMenuWordIndex = wordIndex;
		wordContextMenu?.show(event);
	}

	/**
	 * Coupe au mot indiqué par le menu contextuel ou au dernier mot sélectionné.
	 * @param {number | null} wordIndex Index du mot dans le verset.
	 * @returns {Promise<void>} Fin de la coupe.
	 */
	export async function splitAtWord(wordIndex: number | null): Promise<void> {
		if (wordIndex === null || !canShowAutomaticSplitForWord(wordIndex)) return;
		const editSubtitle = subtitlesEditorState().editSubtitle;
		const segmentationContext = globalState.currentProject!.content.segmentationContext;
		contextMenuWordIndex = null;
		wordContextMenu?.close();
		await tick();

		if (!(editSubtitle instanceof SubtitleClip)) return;
		if (
			!segmentationContext.includeWbwTimestamps &&
			(editSubtitle.alignmentMetadata?.words.length ?? 0) === 0
		) {
			toast.error(get(LL).editor.noWbwTimestampsError());
			return;
		}

		await toast.promise(
			(async () => {
				const didSplit = await automaticSplitSubtitleAtWord(editSubtitle, wordIndex);
				if (!didSplit) {
					throw new Error('Automatic split failed for this word.');
				}
				globalState.getSubtitlesEditorState.editSubtitle = null;
				globalState.getSubtitlesEditorState.pendingSplitEditNextId = null;
			})(),
			{
				loading: get(LL).editor.calculatingSplitPoint(),
				success: get(LL).editor.subtitleSplitApplied(),
				error: get(LL).editor.unableToSplitSubtitle()
			}
		);
	}

	$effect(() => {
		ensureManualWordByWordEditStateIsValid();
	});

	$effect(() => {
		const editSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		untrack(() => {
			if (editSubtitle && editSubtitle instanceof SubtitleClip) {
				// Met l'éditeur de sous-titres à la position du verset à éditer
				if (globalState.shared.wbwEdit.active) return;
				subtitlesEditorState().selectedSurah = editSubtitle.surah;
				subtitlesEditorState().selectedVerse = editSubtitle.verse;
				subtitlesEditorState().startWordIndex = editSubtitle.startWordIndex;
				subtitlesEditorState().endWordIndex = editSubtitle.endWordIndex;
			}
		});
	});

	/**
	 * Ajoute le texte entre le dernier sous-titre et le curseur au moment de la commande.
	 * @returns {Promise<void>} Fin de la saisie ou de l'ajout.
	 */
	async function addCustomTextClip(): Promise<void> {
		const cursorPosition = globalState.getTimelineState.cursorPosition;
		const lastSubtitleEndTime = globalState.getRecitationTrack.getLastClip()?.endTime;
		const threeSecondsInMs = 3000;

		let startTime = lastSubtitleEndTime ?? Math.max(0, cursorPosition - threeSecondsInMs);
		let endTime = cursorPosition;

		// Si le dernier sous-titre finit après le curseur, on crée un clip de 3s qui se termine au curseur.
		if (lastSubtitleEndTime !== undefined && lastSubtitleEndTime > cursorPosition) {
			startTime = Math.max(0, cursorPosition - threeSecondsInMs);
		}

		// Sécurise une plage valide même sur les cas limites (ex: curseur à la fin exacte du dernier sous-titre).
		if (endTime <= startTime) {
			endTime = startTime + threeSecondsInMs;
		}

		const style = globalState.getVideoStyle;
		if (!compact) return style.addCustomClip(startTime, endTime);

		const text = await ModalManager.inputModal(
			get(LL).editor.customText(),
			'',
			undefined,
			undefined,
			'custom-text'
		);
		if (text && globalState.currentProject && globalState.getVideoStyle === style)
			style.addCustomClip(startTime, endTime, text);
	}
</script>

<section
	bind:this={viewport}
	bind:clientHeight={viewportHeight}
	class:compact
	class={'w-full h-full overflow-y-auto bg-secondary border duration-100 rounded-lg ' +
		(subtitlesEditorState().editSubtitle ? 'border-yellow-500' : ' border-color')}
>
	<div
		class="words-content min-h-full flex flex-row-reverse flex-wrap justify-start content-center xl:leading-[4.5rem] lg:leading-[3rem] leading-[2.5rem]
	           px-6 text-4xl xl:text-5xl arabic py-4"
		use:touchWordSelection={{
			start: handleWordMouseDown,
			extend: handleWordMouseEnter,
			finish: stopWordDrag,
			cancel: () => {
				if (!isWordDragging) return;
				const state = subtitlesEditorState();
				[state.startWordIndex, state.endWordIndex] = beforeDrag;
				didWordDrag = false;
				stopWordDrag();
			}
		}}
		onmouseleave={stopWordDrag}
	>
		{#await displayVerse then verse}
			{@const smart = hafsSmartWords(reading, {
				surah: subtitlesEditorState().selectedSurah,
				verse: subtitlesEditorState().selectedVerse
			})}
			{#if phrase}
				<div class="phrase text-center">
					<p dir="auto" lang="ar" style:font-family={readingFont(reading)}>{phrase.text}</p>
					<p class="text-sm text-secondary font-sans">{phrase.name}</p>
				</div>
			{:else if verse}
				{#each verse as word (word.last)}
					{@const index = word.last}
					{@const isSelected =
						index >= subtitlesEditorState().startWordIndex &&
						word.first <= subtitlesEditorState().endWordIndex}
					{@const isFirstSelected =
						isSelected && word.first <= subtitlesEditorState().startWordIndex}
					{@const isLastSelected = isSelected && index >= subtitlesEditorState().endWordIndex}
					{@const isSingleSelected = isFirstSelected && isLastSelected}

					<button
						class="word-button flex h-fit flex-col outline-none text-center px-3 cursor-pointer
					       transition-all border-2 duration-200 border-transparent py-3 -mx-0.5 select-none
					       {isSelected
							? `word-selected text-[var(--text-on-selected-word)]  ${
									isSingleSelected
										? 'word-first-selected word-last-selected'
										: isLastSelected
											? 'word-first-selected'
											: isFirstSelected
												? 'word-last-selected'
												: 'word-middle-selected'
								}`
							: 'word-not-selected text-primary hover:bg-accent hover:border-color rounded-lg'}"
						bind:this={buttons[index]}
						aria-pressed={isSelected}
						data-word-index={index}
						data-first={word.first}
						onmousedown={(event) => handleWordMouseDown(index, event)}
						onmouseenter={() => handleWordMouseEnter(index)}
						onclick={() => handleWordClick(index)}
						oncontextmenu={(event) => handleWordContextMenu(index, event)}
						ondragstart={(event) => event.preventDefault()}
					>
						<p
							dir="rtl"
							lang="ar"
							style:font-family={readingFont(reading)}
							class="text-center w-full font-medium"
						>
							{smart?.[word.first] ?? word.word}
						</p>
						{#if subtitlesEditorState().showWordTranslation}
							<p class="xl:text-sm text-xs text-thirdly mt-1 font-normal opacity-80">
								{word.translation}
							</p>
						{/if}
						{#if subtitlesEditorState().showWordTransliteration}
							<p class="xl:text-sm text-xs text-thirdly mt-0.5 font-normal opacity-70 italic">
								{word.transliteration}
							</p>
						{/if}
					</button>
				{/each}
			{/if}
		{:catch error}
			<div class="w-full flex items-center justify-center p-8">
				<div class="bg-red-500/10 border border-red-500/30 rounded-lg p-4 flex items-center gap-3">
					<span class="material-icons text-red-400">error</span>
					<p class="text-red-400 text-sm">
						{get(LL).editor.errorLoadingVerse({ error: error.message })}
					</p>
				</div>
			</div>
		{/await}
	</div>
</section>

<ContextMenu bind:this={wordContextMenu}>
	{#if contextMenuWordIndex !== null}
		<Item onclick={() => splitAtWord(contextMenuWordIndex)}
			><div class="btn-icon">
				<span class="material-icons-outlined text-sm me-1">call_split</span
				>{$LL.editor.splitAutomaticallyAtWord()}
			</div></Item
		>
	{/if}
</ContextMenu>

<style>
	.phrase {
		padding: 0.25em 0.6em;
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
		border: 1px solid var(--accent-primary);
		border-radius: 10px;
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
	.compact {
		overscroll-behavior: contain;
		overflow-anchor: none;
	}
	.compact .words-content {
		padding: 0.4rem 0.55rem;
		font-size: clamp(1.7rem, 7.6vw, 2.15rem);
		line-height: 1.9;
	}
	.compact .word-button {
		margin-inline: 0;
		padding: 0.2rem 0.55rem;
		max-width: 100%;
		align-items: center;
		transition: background-color 80ms;
	}
	.compact .word-button.word-selected:not(:where(.subtitles-workspace *)) {
		border: 1px solid var(--accent-primary);
		border-radius: 0.65rem;
		padding: calc(0.2rem + 1px) calc(0.55rem + 1px);
	}
	.compact .word-button p:not(:first-child) {
		line-height: 1.35;
		overflow-wrap: anywhere;
		max-width: 100%;
	}

	@media (orientation: landscape) and (height < 470px) {
		.compact .words-content {
			font-size: 1.55rem;
			line-height: 1.65;
		}
		.compact .words-content .word-button {
			padding-block: 0;
			border-width: 1px;
		}
	}

	.word-selected {
		background-color: var(--selected-word-bg);
		border-top: 2px solid var(--accent-primary);
		border-bottom: 2px solid var(--accent-primary);
	}

	.word-first-selected {
		border-left: 2px solid var(--accent-primary);
		border-radius: 12px 0 0 12px;
	}

	.word-last-selected {
		border-right: 2px solid var(--accent-primary);
		border-radius: 0 12px 12px 0;
	}

	.word-middle-selected {
		border-radius: 0;
		border-left: 2px solid transparent;
		border-right: 2px solid transparent;
	}

	/* Si un seul mot est sélectionné, il doit avoir des bords arrondis partout */
	.word-first-selected.word-last-selected {
		border-radius: 12px;
		border: 2px solid var(--accent-primary);
	}

	.word-selected:hover {
		background: var(--bg-accent);
		z-index: 10;
		position: relative;
	}

	.word-not-selected:hover {
		background-color: var(--bg-accent);
		border-color: var(--border-color);
	}
</style>
