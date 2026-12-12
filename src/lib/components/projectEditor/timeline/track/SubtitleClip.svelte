<script lang="ts">
	import type { TimedSubtitle } from '$lib/classes/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/SpeechClip.svelte';
	import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';

	import { addSubtitlePreset, removeSubtitles, splitSubtitle } from '$lib/services/SubtitleActions';
	import { createTimelineDrag, timelineTools } from '../timelineDrag';
	const drag = createTimelineDrag();
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timelineGeometry';
	import {
		PredefinedSubtitleClip,
		SubtitleClip,
		ProjectEditorTabs,
		type Track
	} from '$lib/classes';
	import {
		canonicalizePredefinedSubtitleType,
		getClipPrimaryReviewIssueCategory,
		markClipAsVerified
	} from '$lib/classes/Clip.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { globalState, type QuickTimelineEditorMode } from '$lib/runes/main.svelte';
	import { quranAuthService } from '$lib/services/QuranAuthService.svelte';
	import ContextMenu, { Divider, Item } from 'svelte-contextmenu';
	import { currentMenu } from 'svelte-contextmenu/stores';
	import { SubtitleTrack } from '$lib/classes/Track.svelte';
	import { flushSync, onDestroy, tick } from 'svelte';
	import { pickImageFile } from '$lib/platform/files';
	import toast from 'svelte-5-french-toast';
	import {
		computeWbwTimestampsForClips,
		isWbwTimestampClip,
		scheduleWbwRealign,
		getAutoRealignStatus,
		AUTO_REALIGN_DRAG_THRESHOLD_MS
	} from '$lib/services/AutoSegmentation';
	import LL from '$lib/i18n/i18n-svelte';
	import { getTimelineWbwWordLabel } from '$lib/services/WbwHelper';
	import {
		getTranscriptReferenceRenderParts,
		translatedParts,
		type TranscriptReferenceRenderPart
	} from '$lib/render/transcriptReferences';
	import { spaceStructuredTranslationMarkers } from '$lib/services/StructuredTranslationService';
	import { prefetchTranscriptReferences } from '$lib/services/TranscriptReferenceService';
	import { VerseTranslation } from '$lib/classes/Translation.svelte';
	import { Quran } from '$lib/classes/Quran';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

	let {
		clip = $bindable(),
		track = $bindable(),
		nextIsSameVerse = false,
		previousIsSameVerse = false,
		showImageIconOnAllSubtitleClips = false
	}: {
		clip: TimedSubtitle | PredefinedSubtitleClip;
		track: Track;
		nextIsSameVerse?: boolean;
		previousIsSameVerse?: boolean;
		showImageIconOnAllSubtitleClips?: boolean;
	} = $props();

	let contextMenu: ContextMenu | undefined = $state(undefined);
	let menuRequested = $state(false);

	// Vrai si ce sous-titre Quran n'a pas encore de timestamps mot à mot.
	let isMissingWbwTimestamps = $derived(
		isWbwTimestampClip(clip) && (clip.alignmentMetadata?.words.length ?? 0) === 0
	);

	let positionLeft = $derived(() => {
		return timeToPixels(clip.startTime, track.getPixelPerSecond());
	});

	// Détecte s'il existe des overrides de style pour ce clip (utilise VideoStyle)
	const hasOverrides = $derived(() => {
		return globalState.getVideoStyle.hasAnyOverrideForClip(clip.id);
	});

	const visualMergeGroup = $derived.by(() => {
		if (!isTimedSubtitle(clip) || !clip.isVisuallyMerged()) return null;
		return (track as SubtitleTrack).getVisualMergeGroupForClipId(clip.id);
	});

	const visualMergeLabel = $derived(() => {
		if (!visualMergeGroup) return '';
		if (visualMergeGroup.mode === 'arabic') return $LL.editor.mergeGroupArabic();
		if (visualMergeGroup.mode === 'translation') return $LL.editor.mergeGroupTranslation();
		return $LL.editor.mergeGroupBoth();
	});

	const isFirstClipInVisualMergeGroup = $derived(() => {
		const group = visualMergeGroup;
		if (!group) return false;
		return group.clips[0]?.id === clip.id;
	});

	const isLastClipInVisualMergeGroup = $derived(() => {
		const group = visualMergeGroup;
		if (!group) return false;
		return group.clips[group.clips.length - 1]?.id === clip.id;
	});

	const hasVisualMergeOverrides = $derived(() => {
		const group = visualMergeGroup;
		if (!group) return false;
		return group.clips.some((groupClip) =>
			globalState.getVideoStyle.hasAnyOverrideForClip(groupClip.id)
		);
	});

	const isSelected = $derived(() => {
		return (
			globalState.getStylesState.isSelected(clip.id) ||
			globalState.getSubtitlesEditorState.editSubtitle?.id === clip.id
		);
	});

	const primaryReviewIssueCategory = $derived(
		isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip
			? getClipPrimaryReviewIssueCategory(clip)
			: null
	);

	const fullReviewClass = $derived(
		clip.hasBeenVerified === true
			? ''
			: primaryReviewIssueCategory === 'coverage'
				? ' ai-coverage-gap '
				: primaryReviewIssueCategory === 'low-confidence'
					? ' ai-low-confidence '
					: primaryReviewIssueCategory === 'long'
						? ' ai-too-long '
						: primaryReviewIssueCategory === 'wbw-timestamps'
							? ' ai-wbw-timestamps '
							: ''
	);

	const verifiedReviewBandClass = $derived(
		clip.hasBeenVerified === true
			? primaryReviewIssueCategory === 'coverage'
				? 'review-band review-band-coverage'
				: primaryReviewIssueCategory === 'low-confidence'
					? 'review-band review-band-low-confidence'
					: primaryReviewIssueCategory === 'long'
						? 'review-band review-band-long'
						: primaryReviewIssueCategory === 'wbw-timestamps'
							? 'review-band review-band-wbw-timestamps'
							: ''
			: ''
	);

	const canBookmarkWithQuran = $derived(() => quranAuthService.publicState.status === 'connected');

	let resolvedWbwLabels = $state<string[]>([]);
	$effect(() => {
		const currentClip = clip;
		const words = currentClip.alignmentMetadata?.words ?? [];
		resolvedWbwLabels = [];
		if (
			!(currentClip instanceof SubtitleClip) ||
			words.every((word, index) => getTimelineWbwWordLabel(currentClip, word, index))
		)
			return;
		let active = true;
		void Quran.getVerse(currentClip.surah, currentClip.verse)
			.then(() => {
				if (active)
					resolvedWbwLabels = words.map((word, index) =>
						getTimelineWbwWordLabel(currentClip, word, index)
					);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	});

	// Les références ne sont jamais remplacées par leur texte dans le document.
	let resolvedReferences = $state.raw<TranscriptReferenceRenderPart[] | null>(null);
	$effect(() => {
		resolvedReferences = null;
		if (!(clip instanceof SpeechClip) || !clip.text.includes('{{')) return;
		const text = spaceStructuredTranslationMarkers(clip.text);
		let active = true;
		/** Actualise la vue après chargement tant que ce segment reste affiché. @returns {void} */
		const resolve = () => {
			if (active) resolvedReferences = getTranscriptReferenceRenderParts(text, 'Uthmani', 'Hafs');
		};
		resolve();
		void prefetchTranscriptReferences([text]).then(resolve, resolve);
		return () => {
			active = false;
		};
	});

	const wordBoundaryMarkers = $derived(() => {
		if (!(clip instanceof SpeechClip) && !isWbwTimestampClip(clip)) return [];
		if ((clip.alignmentMetadata?.words.length ?? 0) === 0) return [];

		const clipDurationMs = Math.max(1, clip.endTime - clip.startTime);
		return (clip.alignmentMetadata?.words ?? [])
			.map((word, index) => {
				const startPercent = (word.start * 1000 * 100) / clipDurationMs;
				const endPercent = (word.end * 1000 * 100) / clipDurationMs;
				const leftPercent = Math.min(100, Math.max(0, startPercent));
				const rightPercent = Math.min(100, Math.max(leftPercent, endPercent));
				return {
					key: `${clip.id}-wbw-marker-${index}`,
					leftPercent,
					widthPercent: Math.max(0.8, rightPercent - leftPercent),
					label: resolvedWbwLabels[index] || getTimelineWbwWordLabel(clip, word, index)
				};
			})
			.filter((marker) => marker.leftPercent < 100 && marker.widthPercent > 0);
	});

	// Masque les mots pendant le redimensionnement sans Shift, puis affiche le spinner du re-MFA.
	let isResizing = $state(false);
	const realignStatus = $derived(
		clip instanceof SubtitleClip ? getAutoRealignStatus(clip.id) : 'idle'
	);

	/**
	 * Redimensionne une borne et réaligne les mots des deux voisins après le geste.
	 * @param {PointerEvent} event Appui initial.
	 * @param {'start'|'end'} edge Borne ciblée.
	 * @returns {void}
	 */
	function resize(event: PointerEvent, edge: 'start' | 'end'): void {
		const left = edge === 'start';
		const origin = left ? clip.startTime : clip.endTime;
		let transfer: ReturnType<SubtitleTrack['createWordBoundaryResize']> = null;
		drag(event, {
			label: 'resize subtitle',
			move: (point) => {
				const time = Math.max(
					1,
					Math.round(
						origin + pixelsToTime(point.clientX - event.clientX, track.getPixelPerSecond())
					)
				);
				const words = point.shiftKey || tools?.transferWords;
				isResizing = isTimedSubtitle(clip) && !words;
				if (words && (track instanceof SubtitleTrack || track instanceof SpeechTrack)) {
					transfer ??= track.createWordBoundaryResize(clip.id, edge);
					void transfer?.(time);
				} else {
					void transfer?.(null);
					transfer = null;
					if (track instanceof SubtitleTrack || track instanceof SpeechTrack)
						track.resizeBoundary(clip, edge, time, 'drag');
				}
			},
			end: () => {
				isResizing = false;
				void transfer?.(null);
				if (track instanceof SpeechTrack) return;
				if (clip.type !== 'Silence' && !(clip instanceof SubtitleClip)) {
					clip.markAsManualEdit();
					return;
				}
				const moved = Math.abs((left ? clip.startTime : clip.endTime) - origin);
				if (transfer || moved <= AUTO_REALIGN_DRAG_THRESHOLD_MS) return;
				const neighbor = left ? track.getClipBefore(clip.id) : track.getClipAfter(clip.id);
				const pair = left ? [neighbor, clip] : [clip, neighbor];
				scheduleWbwRealign(
					pair.filter((item): item is SubtitleClip => item instanceof SubtitleClip),
					{ reason: 'drag' }
				);
			}
		});
	}

	function addSilence(): void {
		addSubtitlePreset('Silence', clip.id);
	}

	function removeSubtitle(): void {
		// Laisser le menu contextuel se fermer avant de retirer son élément.
		const project = globalState.currentProject;
		const id = clip.id;
		setTimeout(() => {
			if (project === globalState.currentProject) removeSubtitles(id);
		}, 0);
	}

	function editStyle(): void {
		clipClicked();
	}

	async function selectLinkedImage(event?: MouseEvent): Promise<void> {
		if (event) {
			event.preventDefault();
			event.stopPropagation();
		}

		const project = globalState.currentProject;
		if (!project) return;
		const result = await pickImageFile(project.detail.id);
		if (!result || project !== globalState.currentProject) return;

		clip.setAssociatedImagePath(result);
		globalState.updateVideoPreviewUI();
	}

	async function selectLinkedImageFromContextMenu(): Promise<void> {
		currentMenu.set(null);
		await tick();
		await selectLinkedImage();
	}

	function removeLinkedImage(): void {
		clip.setAssociatedImagePath(null);
		globalState.updateVideoPreviewUI();
	}

	function clipClicked(event?: MouseEvent) {
		// Sélectionne le clip si on est dans la page de style
		if (globalState.currentProject!.projectEditorState.currentTab !== 'Style') return;
		if (!(isTimedSubtitle(clip) || clip instanceof PredefinedSubtitleClip)) return;

		ProjectHistoryManager.track('select subtitle style clip', () => {
			const isMultiSelect = Boolean(event?.ctrlKey || event?.metaKey || tools?.multiple);
			if (isMultiSelect) {
				globalState.getStylesState.toggleSelection(clip);
			} else {
				const selectionUnit = globalState.getStylesState.getSelectionUnitForSubtitle(clip);
				const selectedIds = new Set(
					globalState.getStylesState.selectedSubtitles.map((subtitle) => subtitle.id)
				);
				const allUnitSelected = selectionUnit.every((subtitle) => selectedIds.has(subtitle.id));
				const noExtraSelected =
					globalState.getStylesState.selectedSubtitles.length === selectionUnit.length;
				const alreadyOnlySelected = allUnitSelected && noExtraSelected;
				if (alreadyOnlySelected) {
					globalState.getStylesState.clearSelection();
				} else {
					globalState.getStylesState.selectOnly(clip);
				}
			}
		});
	}

	// Sur clic gauche, ouvre l'édition si l'on est dans Subtitles Editor sinon gère la sélection Style
	function handleClipClick(event: MouseEvent) {
		if (globalState.getTimelineState.wasCursorDragged) {
			globalState.getTimelineState.wasCursorDragged = false;
			return;
		}

		markClipAsVerified(clip);

		const currentTab = globalState.currentProject!.projectEditorState.currentTab;
		if (currentTab === ProjectEditorTabs.SubtitlesEditor) {
			editSubtitle();
		} else {
			clipClicked(event);
		}
	}

	function editSubtitle(): void {
		ProjectHistoryManager.track('edit subtitle clip', () => {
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
	 * Ouvre l'éditeur rapide superposé à la timeline pour le clip courant.
	 * @param {QuickTimelineEditorMode} mode Mode d'ouverture demandé.
	 * @returns {Promise<void>}
	 */
	async function openQuickTimelineEditorFromContextMenu(
		mode: QuickTimelineEditorMode
	): Promise<void> {
		if (!isTimedSubtitle(clip)) return;

		// Ferme le menu avant d'afficher l'overlay pour éviter de garder le context menu ouvert.
		currentMenu.set(null);
		await tick();

		// Le mode "translation" force la saisie classique, le mode "wbw" active le word styling.
		globalState.openQuickTimelineEditor(clip.id, mode);
	}

	/**
	 * Ouvre l'éditeur rapide de traduction sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editTranslationFromContextMenu(): Promise<void> {
		globalState.currentProject!.projectEditorState.translationsEditor.isTranslationWbwMappingMode = false;
		globalState.currentProject!.projectEditorState.translationsEditor.isInlineStyleMode = false;
		await openQuickTimelineEditorFromContextMenu('translation');
	}

	/**
	 * Ouvre l'editeur rapide de styles WBW sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editWbwStyleFromContextMenu(): Promise<void> {
		await openQuickTimelineEditorFromContextMenu('wbw');
	}

	/**
	 * Ouvre l'editeur rapide de timestamps WBW sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editWbwTimestampFromContextMenu(): Promise<void> {
		await openQuickTimelineEditorFromContextMenu('wbwTimestamp');
	}

	/**
	 * Calcule à la demande les timestamps WBW pour ce seul sous-titre via l'API du Universal Aligner.
	 * @returns {Promise<void>}
	 */
	async function generateWbwTimestampsFromContextMenu(): Promise<void> {
		if (!isWbwTimestampClip(clip)) return;

		currentMenu.set(null);
		await tick();

		const loadingToast = toast.loading('Computing WBW timestamps…');
		try {
			const { enriched } = await computeWbwTimestampsForClips([clip]);
			if (enriched > 0) {
				toast.success('WBW timestamps generated.', { id: loadingToast });
				globalState.currentProject?.detail.updateVideoDetailAttributes(
					globalState.currentProject.content.timeline
				);
				globalState.updateVideoPreviewUI();
			} else {
				toast.error('Could not generate WBW timestamps.', { id: loadingToast });
			}
		} catch (error) {
			console.error('[WBW] Failed to generate timestamps for clip:', error);
			toast.error('Failed to generate WBW timestamps.', { id: loadingToast });
		}
	}

	/**
	 * Ouvre l'editeur rapide de sous-titre sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editSubtitleFromQuickEditorContextMenu(): Promise<void> {
		await openQuickTimelineEditorFromContextMenu('subtitle');
	}

	async function bookmarkVerseFromContextMenu(): Promise<void> {
		if (!canBookmarkWithQuran()) return;
		if (!(clip instanceof SubtitleClip)) return;

		currentMenu.set(null);
		await tick();
		await ModalManager.bookmarkVerseModal(clip.surah, clip.verse);
	}

	/**
	 * Retire le merge visuel du groupe du clip courant.
	 * @returns {Promise<void>}
	 */
	async function unmergeVisualGroupFromContextMenu(): Promise<void> {
		if (!isTimedSubtitle(clip) || !clip.visualMergeGroupId) return;

		currentMenu.set(null);
		await tick();
		(track as SubtitleTrack).unmergeVisualGroup(clip.visualMergeGroupId);
	}

	/**
	 * Coupe le clip courant depuis le menu contextuel.
	 * Sans Ctrl, on prefere une coupe alignee sur les mots WBW.
	 * Avec Ctrl, on force la position exacte du curseur.
	 *
	 * @param {MouseEvent} event Evenement de clic du menu.
	 * @returns {Promise<void>}
	 */
	async function splitSubtitleFromContextMenu(event: MouseEvent): Promise<void> {
		if (!isTimedSubtitle(clip)) return;

		await splitSubtitle(clip, { forceExactCursor: event.ctrlKey || event.metaKey });
	}

	onDestroy(() => {
		currentMenu.set(null);
	});
</script>

{#snippet transcriptParts(parts: TranscriptReferenceRenderPart[], original = false)}
	{#each parts as part, index (index)}
		<span
			class:timeline-quran-reference={part.isQuran && !isSelected()}
			class:timeline-quote-reference={part.isCitation && !isSelected()}
			style={part.extraCss}
		>
			{original && part.isQuran
				? part.text.replace('۝', '').replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
				: part.text}</span
		>
	{/each}
{/snippet}

<div
	data-subtitle-id={clip.id}
	data-timeline-menu
	data-resizing-without-shift={isResizing}
	class:timeline-silence={clip.type === 'Silence'}
	class:predefined-continuity={clip instanceof PredefinedSubtitleClip &&
		!isSelected() &&
		!fullReviewClass}
	data-predefined-type={clip instanceof PredefinedSubtitleClip
		? canonicalizePredefinedSubtitleType(clip.predefinedSubtitleType)
		: undefined}
	class={'absolute inset-0 z-10 border border-[var(--timeline-subtitle-clip-border)] bg-[var(--timeline-subtitle-clip-color)] rounded-md group overflow-visible duration-200 ' +
		(isSelected()
			? visualMergeGroup
				? ' bg-[var(--subtitle-selection-bg)]! '
				: ' bg-[var(--subtitle-selection-bg)]! border-[var(--subtitle-selection-border)]! '
			: '') +
		(visualMergeGroup ? ' visual-merged ' : '') +
		(visualMergeGroup && isFirstClipInVisualMergeGroup() ? ' visual-merged-first ' : '') +
		(visualMergeGroup && isLastClipInVisualMergeGroup() ? ' visual-merged-last ' : '') +
		fullReviewClass +
		(globalState.currentProject!.projectEditorState.currentTab === 'Style' ||
		globalState.currentProject!.projectEditorState.currentTab === 'Video editor'
			? 'cursor-pointer'
			: '')}
	style="width: {clip.getWidth()}px; left: {positionLeft()}px;"
	oncontextmenu={(e) => {
		e.preventDefault();
		// Évite de monter tous les menus invisibles à chaque défilement.
		if (!menuRequested) {
			menuRequested = true;
			flushSync();
		}
		contextMenu?.show(e);
	}}
	onclick={handleClipClick}
>
	{#if clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'}
		{#if !isResizing}
			{#if realignStatus === 'computing'}
				<div class="absolute inset-0 z-6 pointer-events-none overflow-hidden">
					<div class="wbw-bar-spinner">
						<div
							class="h-3 w-3 rounded-full border-2 border-white/70 border-t-transparent animate-spin"
						></div>
					</div>
				</div>
			{:else if wordBoundaryMarkers().length > 0}
				<div class="absolute inset-0 z-6 pointer-events-none overflow-hidden wbw-markers-fade">
					{#each wordBoundaryMarkers() as marker (marker.key)}
						<div
							class="wbw-word-marker"
							style={`left: ${marker.leftPercent}%; width: ${marker.widthPercent}%;`}
							title={marker.label}
						>
							<span class="arabic">{marker.label}</span>
						</div>
					{/each}
				</div>
			{/if}
		{/if}

		<div class="absolute top-0.5 left-0.5 z-20 flex items-center gap-1">
			{#if (visualMergeGroup && isFirstClipInVisualMergeGroup() && hasVisualMergeOverrides()) || (!visualMergeGroup && hasOverrides())}
				<span
					class="material-icons-outlined text-[10px] opacity-80"
					title={$LL.editor.subtitleIndividualStyles()}
				>
					auto_fix_high
				</span>
			{/if}

			{#if visualMergeGroup && isFirstClipInVisualMergeGroup()}
				<span
					class="material-icons-outlined text-[13px] opacity-90 text-emerald-100"
					title={visualMergeLabel()}
				>
					link
				</span>
			{/if}

			{#if showImageIconOnAllSubtitleClips}
				<span
					class={'material-icons-outlined text-[17px]! cursor-pointer transition-opacity ' +
						(clip.hasAssociatedImage() ? 'opacity-90' : 'opacity-20 hover:opacity-90')}
					title={clip.hasAssociatedImage()
						? $LL.editor.linkedImageOnClip()
						: $LL.editor.linkedImageOnOtherClip()}
					onclick={selectLinkedImage}
				>
					image
				</span>
			{/if}
		</div>

		<div class="absolute inset-0 z-5 flex px-2 py-2">
			<div class="w-full h-full flex flex-col justify-center items-center gap-1">
				<p
					class:timeline-speech={clip instanceof SpeechClip}
					class="arabic truncate leading-tight text-center min-h-5 max-w-full overflow-hidden mt-1"
					class:text-[var(--text-primary)]={!isSelected()}
					class:text-[var(--text-on-selection)]={isSelected()}
					dir={clip instanceof SpeechClip ? 'auto' : 'rtl'}
				>
					{#if resolvedReferences}{@render transcriptParts(
							resolvedReferences,
							true
						)}{:else}{clip.text}{/if}
				</p>

				{#if Object.keys(clip.translations).length > 0}
					<div class="w-full flex flex-col items-center gap-0.5 -mt-1">
						{#each Object.entries(clip.translations) as [lang, translation] (lang)}
							{@const parts =
								clip instanceof SpeechClip &&
								translation instanceof VerseTranslation &&
								translation.isStructuredTranslation
									? translatedParts(globalState.getProjectTranslation, clip, lang, translation)
									: null}
							<p
								dir="auto"
								class="text-[11px] sm:text-[12px] truncate w-full font-medium mx-auto my-auto text-center italic"
								class:text-[var(--text-secondary)]={!isSelected()}
								class:text-[var(--text-on-selection)]={isSelected()}
								title={parts ? parts.map((part) => part.text).join(' ') : translation.text}
							>
								{#if parts}{@render transcriptParts(parts)}{:else}{translation.text}{/if}
							</p>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{:else if clip.type === 'Silence'}
		<div
			class="absolute inset-0 z-5 opacity-10"
			style="background: repeating-linear-gradient(45deg, transparent 0px, transparent 8px, var(--timeline-subtitle-clip-border) 8px, var(--timeline-subtitle-clip-border) 16px);"
		></div>
	{/if}

	{#if verifiedReviewBandClass}
		<div class={verifiedReviewBandClass}></div>
	{/if}

	<div
		class="timeline-grip touch-none h-full w-1 left-0 cursor-w-resize absolute top-0 bottom-0 z-10"
		onpointerdown={(e) => resize(e, 'start')}
	></div>

	<div
		class="timeline-grip touch-none h-full w-1 right-0 cursor-w-resize absolute top-0 bottom-0 z-10"
		onpointerdown={(e) => resize(e, 'end')}
	></div>

	<!-- Indicateur de verset -->
	<div class="absolute -bottom-1 left-0 right-0 h-[20px] flex items-center">
		<!-- Début du verset (si le précédent n'est pas le même verset) -->
		{#if !previousIsSameVerse && clip.type !== 'Silence'}
			<div class="verse-indicator-start"></div>
		{/if}
		<!-- Ligne du milieu -->
		{#if clip.type !== 'Silence'}
			<div class="flex-1 -mx-0.5 mb-1 h-[4px] bg-black/40"></div>
		{/if}
		<!-- Fin du verset (si le suivant n'est pas le même verset) -->
		{#if !nextIsSameVerse && clip.type !== 'Silence'}
			<div class="verse-indicator-end"></div>
		{/if}
	</div>
</div>

{#if menuRequested}
	<ContextMenu bind:this={contextMenu}>
		{#if globalState.currentProject!.projectEditorState.currentTab === 'Style' && (clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle')}
			<Item on:click={editStyle}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">auto_fix_high</span
					>{$LL.editor.editStyleContext()}
				</div></Item
			>
		{/if}
		{#if globalState.currentProject!.projectEditorState.currentTab === 'Subtitles editor' && clip.type !== 'Subtitle'}
			<Item on:click={editSubtitle}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">edit</span
					>{$LL.editor.editSubtitleContext()}
				</div></Item
			>
		{/if}
		<Item on:click={addSilence}
			><div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">space_bar</span
				>{$LL.editor.addSilenceLeft()}
			</div></Item
		>
		{#if clip.type === 'Subtitle'}
			<Item
				on:click={(event) => {
					void splitSubtitleFromContextMenu(event as MouseEvent);
				}}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">call_split</span
					>{$LL.editor.splitSubtitleContext()}
				</div></Item
			>
		{/if}
		{#if clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'}
			<Item on:click={selectLinkedImageFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">image</span>{clip.hasAssociatedImage()
						? $LL.editor.changeLinkedImage()
						: $LL.editor.linkImage()}
				</div></Item
			>
		{/if}
		{#if (clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle') && clip.hasAssociatedImage()}
			<Item on:click={removeLinkedImage}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">image_not_supported</span
					>{$LL.editor.removeLinkedImage()}
				</div></Item
			>
		{/if}
		{#if clip.type === 'Subtitle' && visualMergeGroup}
			<Item on:click={unmergeVisualGroupFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">link_off</span
					>{$LL.editor.unmergeGroup()}
				</div></Item
			>
		{/if}
		<Item on:click={removeSubtitle}
			><div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">remove</span
				>{$LL.editor.removeSubtitleContext()}
			</div></Item
		>
		{#if clip instanceof SubtitleClip && canBookmarkWithQuran()}
			<Divider />
			<Item
				on:click={bookmarkVerseFromContextMenu}
				disabled={!canBookmarkWithQuran()}
				title={!canBookmarkWithQuran()
					? $LL.editor.connectQuranComFirst()
					: $LL.editor.addVerseToCollection()}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">bookmark_add</span
					>{$LL.editor.bookmarkContext()}
				</div></Item
			>
		{/if}
		{#if isMissingWbwTimestamps}
			<Divider />
			<Item on:click={generateWbwTimestampsFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">auto_awesome</span>Generate WBW
					timestamps
				</div></Item
			>
		{/if}
		{#if clip.type === 'Subtitle'}
			<Divider />
			<Item on:click={editSubtitleFromQuickEditorContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">subtitles</span
					>{$LL.editor.editSubtitleContext()}
				</div></Item
			>
			<Item on:click={editTranslationFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">translate</span
					>{$LL.editor.editTranslationContext()}
				</div></Item
			>
			<Item on:click={editWbwTimestampFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">timeline</span
					>{$LL.editor.editWbwTimestampContext()}
				</div></Item
			>
			<Item on:click={editWbwStyleFromContextMenu}
				><div class="btn-icon">
					<span class="material-icons-outlined text-sm mr-1">format_color_text</span
					>{$LL.editor.editWbwStyleContext()}
				</div></Item
			>
		{/if}
	</ContextMenu>
{/if}

<style>
	.timeline-speech {
		font-family: 'Noto Sans Arabic', sans-serif;
	}
	.timeline-quran-reference {
		color: #5eead4;
		font-family: 'Hafs', sans-serif;
	}
	.timeline-quote-reference {
		color: #fcd34d;
	}

	[data-predefined-type] {
		--predefined-clip-tint: #70a7d6;
		background-color: color-mix(in srgb, var(--predefined-clip-tint) 24%, transparent);
		border-color: color-mix(in srgb, var(--predefined-clip-tint) 48%, transparent);
	}

	[data-predefined-type='Basmala'] {
		--predefined-clip-tint: #66afc4;
	}

	[data-predefined-type="Isti'adha"] {
		--predefined-clip-tint: #7c9ed1;
	}

	.predefined-continuity {
		background: linear-gradient(
			to top,
			var(--timeline-subtitle-clip-color) 6px,
			color-mix(in srgb, var(--predefined-clip-tint) 24%, transparent) 6px
		);
		border-bottom-color: var(--timeline-subtitle-clip-border);
	}

	.timeline-silence {
		overflow-x: clip;
		background-color: color-mix(in srgb, var(--timeline-subtitle-clip-color) 25%, transparent);
		border-color: color-mix(in srgb, var(--timeline-subtitle-clip-border) 30%, transparent);
	}

	/* Formes pour l'indicateur de verset sans clip-path pour eviter les soucis de stacking */
	.verse-indicator-start {
		width: 0;
		height: 0;
		border-top: 6px solid transparent;
		border-bottom: 6px solid transparent;
		border-left: 12px solid rgba(0, 0, 0, 0.4);
		margin-bottom: 3px;
	}

	.verse-indicator-end {
		width: 0;
		height: 0;
		border-top: 6px solid transparent;
		border-bottom: 6px solid transparent;
		border-right: 12px solid rgba(0, 0, 0, 0.4);
		margin-bottom: 3px;
	}

	.ai-low-confidence {
		background-color: rgba(230, 195, 60, 0.35) !important;
		border-color: rgba(230, 195, 60, 0.6) !important;
	}

	.ai-coverage-gap {
		background-color: rgba(219, 128, 92, 0.35) !important;
		border-color: rgba(219, 92, 92, 0.7) !important;
	}

	.ai-wbw-timestamps {
		background-color: rgba(125, 211, 252, 0.35) !important;
		border-color: rgba(56, 189, 248, 0.7) !important;
	}

	.ai-too-long {
		background-color: rgba(244, 63, 94, 0.32) !important;
		border-color: rgba(251, 113, 133, 0.82) !important;
	}

	.visual-merged {
		border-radius: 0 !important;
		border-top-width: 2px !important;
		border-bottom-width: 2px !important;
		border-left-color: transparent !important;
		border-right-color: transparent !important;
		border-top-color: color-mix(
			in srgb,
			var(--timeline-subtitle-clip-border) 100%,
			black
		) !important;
		border-bottom-color: color-mix(
			in srgb,
			var(--timeline-subtitle-clip-border) 100%,
			black
		) !important;
		box-shadow: inset 0 -8px 0 rgba(16, 185, 129, 0.2);
	}

	.visual-merged-first {
		border-left-width: 2px !important;
		border-left-color: color-mix(
			in srgb,
			var(--timeline-subtitle-clip-border) 100%,
			black
		) !important;
		border-top-left-radius: 0.375rem !important;
		border-bottom-left-radius: 0.375rem !important;
	}

	.visual-merged-last {
		border-right-width: 2px !important;
		border-right-color: color-mix(
			in srgb,
			var(--timeline-subtitle-clip-border) 100%,
			black
		) !important;
		border-top-right-radius: 0.375rem !important;
		border-bottom-right-radius: 0.375rem !important;
	}

	.review-band {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 6px;
		z-index: 12;
		pointer-events: none;
	}

	.review-band-low-confidence {
		background-color: rgba(230, 195, 60, 0.88);
	}

	.review-band-coverage {
		background-color: rgba(219, 92, 92, 0.88);
	}

	.review-band-wbw-timestamps {
		background-color: rgba(56, 189, 248, 0.88);
	}

	.review-band-long {
		background-color: rgba(244, 63, 94, 0.88);
	}

	.wbw-bar-spinner {
		position: absolute;
		top: 0;
		left: 0;
		height: 16px;
		display: flex;
		align-items: center;
		padding-left: 4px;
	}

	.wbw-markers-fade {
		animation: wbwFadeIn 200ms ease-out;
	}

	@keyframes wbwFadeIn {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	.wbw-word-marker {
		position: absolute;
		top: 0px;
		height: 16px;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		border-radius: 3px;
		background: rgba(255, 255, 255, 0.12);
		box-shadow:
			inset 0 0 0 1px rgba(255, 255, 255, 0.18),
			0 0 0 1px rgba(0, 0, 0, 0.08);
		color: rgba(255, 255, 255, 0.92);
		font-size: 9px;
		line-height: 1;
		white-space: nowrap;
		text-overflow: clip;
	}

	.wbw-word-marker span {
		overflow: hidden;
		text-overflow: clip;
	}
</style>
