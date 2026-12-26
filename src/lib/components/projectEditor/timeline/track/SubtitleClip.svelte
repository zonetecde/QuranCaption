<script lang="ts">
	import { getContext as readContext } from 'svelte';
	const view = readContext<() => number>('timeline-zoom');
	const timelineZoom = $derived(view?.() ?? globalState.getTimelineState.zoom);
	import { notifySubtitleLock } from '$lib/services/subtitles/SubtitleActions';
	import { fade } from 'svelte/transition';
	import {
		timelineAssetSelection,
		isSubtitleLayer,
		textSelection,
		usesTimelineSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { selectSubtitle } from '$lib/editor/selection/selection';
	import type { TimelinePlacement } from '$lib/editor/timeline/timelineEdits';
	import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
	import {
		selectTimelineClip,
		isTimelineClipSelected,
		selectedClipIds
	} from '../timelineAssetClipboard.svelte';
	import { normalizeTimeMs, relativeSeconds, toMs } from '$lib/core/time';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';

	import { createTimelineDrag, timelineTools } from '../timelineDrag';
	const drag = createTimelineDrag();
	const edges = ['start', 'end'] as const;
	const tools = timelineTools();
	import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
	import {
		PredefinedSubtitleClip,
		SubtitleClip,
		canonicalizePredefinedSubtitleType,
		getClipPrimaryReviewIssueCategory
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { type Track, SubtitleTrack } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import SubtitleClipMenu from './SubtitleClipMenu.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import { flushSync, onDestroy, type Snippet } from 'svelte';
	import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
	import { isWbwTimestampClip } from '$lib/services/segmentation/review';
	import {
		canRestoreWordTimings,
		getAutoRealignStatus,
		restoreWordTimings
	} from '$lib/services/segmentation/auto-realign.svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import LL from '$lib/i18n/i18n-svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import type { StyleName } from '$lib/classes/styles/types';
	import StyleInfo from '../../tabs/styleEditor/StyleInfo.svelte';
	import { animationLabels, familyNames } from '../../tabs/animations/animationLabels';
	import {
		animationKeys,
		animationList,
		parseAnimation
	} from '$lib/classes/styles/definitions/animations';
	import { isWordByWordVisualEnabled } from '$lib/services/styles/StyleVisualResolver';
	import { animationName, animationVariant } from '$lib/editor/styles/animations';
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { readingFont, readingWords } from '../../selection/reading';
	import { getTimelineWbwWordLabel } from '$lib/services/translations/WbwHelper';
	import {
		getTranscriptReferenceRenderParts,
		type TranscriptReferenceRenderPart
	} from '$lib/render/transcriptReferences';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';
	import { Quran } from '$lib/classes/quran/Quran';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

	let {
		clip = $bindable(),
		track = $bindable(),
		placement,
		showWords = true,
		edition,
		nextEdition,
		translation,
		openTranslation,
		clipIndex = -1
	}: {
		clip: TimedSubtitle | PredefinedSubtitleClip;
		track: Track;
		placement?: TimelinePlacement;
		showWords?: boolean;
		edition?: string;
		nextEdition?: string;
		translation?: Snippet<[Snippet, (event: MouseEvent) => void, boolean, boolean]>;
		openTranslation?: (id: number) => void;
		clipIndex?: number;
	} = $props();

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);
	let menuRequested = $state(false);

	let positionLeft = $derived(() => {
		return timeToPixels(clip.startTime, timelineZoom);
	});

	// Le bloc source regroupe aussi les réglages locaux de chaque traduction.
	const localStyles = $derived.by(() => {
		const lines: string[] = [];
		for (const layer of globalState.getVideoStyle.styles) {
			const values = layer.overrides[clip.id];
			const curves = layer.overrideKeyframes[clip.id];
			if (!values && !curves) continue;
			const edition = globalState.getProjectTranslation.addedTranslationEditions.find(
				(e) => e.name === layer.target
			);
			const name = edition
				? editionLabel(edition.language, edition.author)
				: layer.target === 'arabic'
					? globalState.currentProject?.kind === 'speech'
						? $LL.editor.normalText()
						: $LL.editor.arabic()
					: getStyleName(layer.target, $LL);
			const ids = new Set([
				...Object.keys(values ?? {}),
				...Object.keys(curves ?? {})
			] as StyleName[]);
			let previousPath = '';
			for (const id of ids) {
				const category = layer.categories.find((c) => c.getStyle(id));
				const family = animationKeys.findIndex((key) => key === id);
				const tab = family >= 0 ? $animationLabels.title() : $LL.editor.style();
				const section =
					category?.id === 'text'
						? category.ui?.groups?.some((g) => g.id === 'spacing' && g.styleIds.includes(id))
							? $LL.style.groupSpacing()
							: $LL.style.groupTypography()
						: category && getStyleName(category.id, $LL);
				const path = [
					tab,
					$touchTimeline.inspector(),
					name,
					$touchTimeline.selectedClips({ count: 1 }),
					family >= 0 ? undefined : section
				]
					.filter(Boolean)
					.join(' › ');
				if (previousPath !== path) lines.push(path);
				previousPath = path;
				const value = values?.[id];
				if (family >= 0) {
					const names = animationList(parseAnimation(value)).map((a) =>
						animationName(family, animationVariant(family, a))
					);
					lines.push('• ' + [$familyNames[family], ...names].join(' · '));
					continue;
				}
				const label =
					typeof value === 'boolean' ? (value ? $LL.common.yes() : $LL.common.no()) : value;
				const detail = typeof label === 'string' || typeof label === 'number' ? ' · ' + label : '';
				lines.push('• ' + getStyleName(id, $LL) + detail + (curves?.[id]?.length ? ' ◆' : ''));
			}
		}
		return lines.join('\n');
	});

	const selectedLayer = $derived(textSelection(globalState.currentProject!).layer);
	const showLink = $derived(
		clip.audioClipId != null &&
			(tools?.hoveredClip?.audioClipId != null
				? tools.hoveredClip === clip
				: tools?.hoveredClip?.id === clip.audioClipId ||
					selectedClipIds().includes(clip.audioClipId))
	);
	onDestroy(() => {
		if (!translation && tools?.hoveredClip === clip) tools.hoveredClip = undefined;
	});
	const layer = $derived(edition ?? 'arabic');
	const locked = $derived(
		track.locked ||
			!!(edition && globalState.currentProject!.content.timeline.translations[edition]?.locked)
	);
	const joinedLeft = $derived(
		clipIndex >= 0 && (track as SubtitleTrack).linked(clipIndex - 1, layer)
	);
	const joinedRight = $derived(clipIndex >= 0 && (track as SubtitleTrack).linked(clipIndex, layer));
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

	const reviewColor = $derived(
		primaryReviewIssueCategory === 'long' && globalState.currentProject?.kind === 'recitation'
			? 'low-confidence'
			: primaryReviewIssueCategory
	);
	const fullReviewClass = $derived(
		clip.hasBeenVerified || !reviewColor
			? ''
			: {
					coverage: ' ai-coverage-gap ',
					'low-confidence': ' ai-low-confidence ',
					long: ' ai-too-long '
				}[reviewColor]
	);
	const verifiedReviewBandClass = $derived(
		clip.hasBeenVerified && reviewColor ? `review-band review-band-${reviewColor}` : ''
	);

	let resolvedWbwLabels = $state<string[]>([]);
	$effect(() => {
		if (edition) return;
		const currentClip = clip;
		const words = currentClip.alignmentMetadata?.words ?? [];
		resolvedWbwLabels = [];
		if (
			!showWords ||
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

	const resolvedReferences = $derived(
		clip instanceof SpeechClip
			? getTranscriptReferenceRenderParts(clip.parts, 'Uthmani', 'Hafs')
			: null
	);
	$effect(() => {
		if (!edition && clip instanceof SpeechClip) {
			void prefetchTranscriptReferences([clip.parts]).catch((reason) => console.error(reason));
		}
	});

	const wordReading = $derived(
		clip instanceof SubtitleClip
			? globalState.getVideoStyle
					.getStylesOfTarget('arabic')
					.getEffectiveValue('riwayah', clip.id, clip.startTime)
			: undefined
	);
	const smart = $derived(
		clip instanceof SubtitleClip ? hafsSmartWords(wordReading, clip) : undefined
	);
	const readingSlice = $derived(
		clip instanceof SubtitleClip && isNonHafsRiwayah(wordReading)
			? RiwayahProvider.getVerseSlice(
					wordReading,
					clip.surah,
					clip.verse,
					clip.startWordIndex,
					clip.endWordIndex,
					false
				)
			: null
	);
	const linkable = $derived.by(() => {
		if (
			edition ||
			!showWords ||
			globalState.shared.wbwEdit.active ||
			globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Export ||
			track.isLocked() ||
			!clip.alignmentMetadata?.words.length
		)
			return false;
		if (clip.wordLinks?.length) return true;
		return globalState.getVideoStyle.styles.some((styles) => {
			if (styles.target !== 'arabic' && !clip.translations[styles.target]) return false;
			const scene = parseAnimation(styles.getEffectiveValue('animation-13', clip.id));
			return (
				(scene && scene.enabled !== false) ||
				isWordByWordVisualEnabled(
					(key) => styles.getEffectiveValue(key as StyleName, clip.id) as string | number | boolean
				)
			);
		});
	});
	const clipDurationMs = $derived(
		Math.max(1, placement ? placement.endTime - placement.startTime : clip.endTime - clip.startTime)
	);
	const offsetMs = $derived((placement?.slice?.startTime ?? clip.startTime) - clip.startTime);
	const maddMarkers = $derived.by(() => {
		if (!(clip instanceof SubtitleClip) || !clip.madd?.intervals.length) return [];
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		const stretch = animationList(
			parseAnimation(styles.getEffectiveValue('animation-11', clip.id))
		).find((a) => a.variant === 20 && a.enabled !== false);
		return stretch
			? clip.madd.intervals.filter((m) => m.end - m.start >= (stretch.maddMin ?? 500))
			: [];
	});
	const wordBoundaryMarkers = $derived.by(() => {
		if (!showWords) return [];
		if (!(clip instanceof SpeechClip) && !isWbwTimestampClip(clip)) return [];
		if ((clip.alignmentMetadata?.words.length ?? 0) === 0) return [];

		const words = clip.alignmentMetadata?.words ?? [];
		const canonical =
			clip instanceof SubtitleClip && words.length === clip.endWordIndex - clip.startWordIndex + 1
				? clip.text.trim().split(/\s+/u)
				: [];
		const labels =
			canonical.length === words.length
				? canonical
				: words.map((word, i) => resolvedWbwLabels[i] || getTimelineWbwWordLabel(clip, word, i));
		return readingWords(
			labels,
			canonical.length === words.length ? readingSlice : null,
			clip instanceof SubtitleClip ? clip.startWordIndex : 0
		)
			.map(({ first: index, last, word }) => {
				const start = toMs(relativeSeconds(words[index].start)) - offsetMs;
				const end = toMs(relativeSeconds(words[last].end)) - offsetMs;
				const leftPercent = Math.min(100, Math.max(0, (start * 100) / clipDurationMs));
				const rightPercent = Math.min(100, Math.max(leftPercent, (end * 100) / clipDurationMs));
				return {
					key: `${clip.id}-wbw-marker-${index}`,
					leftPercent,
					widthPercent: rightPercent - leftPercent,
					start: (placement?.startTime ?? clip.startTime) + start,
					end: (placement?.startTime ?? clip.startTime) + end,
					label: smart?.length === words.length ? smart[index] : word,
					index
				};
			})
			.filter((marker) => marker.leftPercent < 100 && marker.widthPercent > 0);
	});

	// Masque les mots pendant le redimensionnement sans Shift, puis affiche le spinner du re-MFA.
	const isResizing = $derived(tools?.resizingSubtitleId === clip.id);
	const realignStatus = $derived(
		clip instanceof SubtitleClip ? getAutoRealignStatus(clip) : 'idle'
	);

	/**
	 * Redimensionne une borne et réaligne les mots des deux voisins après le geste.
	 * @param {PointerEvent} event Appui initial.
	 * @param {'start'|'end'} edge Borne ciblée.
	 * @returns {void}
	 */
	function resize(event: PointerEvent, edge: 'start' | 'end'): void {
		if (notifySubtitleLock(globalState.currentProject!)) return;
		const left = edge === 'start';
		const origin = left ? clip.startTime : clip.endTime;
		let transfer: ReturnType<SubtitleTrack['createWordBoundaryResize']> = null;
		drag(event, {
			label: 'resize subtitle',
			move: (point) => {
				const time = Math.max(
					1,
					normalizeTimeMs(origin + pixelsToTime(point.clientX - event.clientX, timelineZoom))
				);
				const words = point.shiftKey || tools?.transferWords;
				if (tools) tools.resizingSubtitleId = isTimedSubtitle(clip) && !words ? clip.id : undefined;
				if (words && (track instanceof SubtitleTrack || track instanceof SpeechTrack)) {
					if (!transfer) {
						const neighbor = left ? track.getClipBefore(clip.id) : track.getClipAfter(clip.id);
						const boundary = left ? neighbor?.endTime : neighbor?.startTime;
						if (boundary === undefined) {
							track.resizeBoundary(clip, edge, time, 'drag');
							return;
						}
						// Un seul mouvement peut traverser tout le vide et atteindre un mot du voisin.
						if ((left ? clip.startTime - boundary : boundary - clip.endTime) > 1) {
							const limit = left ? Math.max(time, boundary) : Math.min(time, boundary);
							track.resizeBoundary(clip, edge, limit, 'drag');
							if (limit !== boundary) return;
							// Terminer le redimensionnement avant de capturer la révision du transfert.
							flushSync();
						}
						transfer = track.createWordBoundaryResize(clip.id, edge);
					}
					void transfer?.(time);
				} else {
					void transfer?.(null);
					transfer = null;
					if (track instanceof SubtitleTrack || track instanceof SpeechTrack)
						track.resizeBoundary(clip, edge, time, 'drag');
				}
			},
			end: (up) => {
				if (tools) tools.resizingSubtitleId = undefined;
				void transfer?.(null);
				if (!up) return;
				const moved = Math.abs((left ? clip.startTime : clip.endTime) - origin);
				const neighbor = left ? track.getClipBefore(clip.id) : track.getClipAfter(clip.id);
				// Ne recadrer les courbes qu'au relâchement pour permettre les allers-retours.
				if (moved) {
					retimeSubtitleStyles(clip);
					if (neighbor) retimeSubtitleStyles(neighbor);
				}
				if (track instanceof SpeechTrack) return;
				if (!(clip instanceof SubtitleClip)) {
					clip.markAsManualEdit();
					return;
				}
			}
		});
	}

	/** @param {MouseEvent} e Clic sur le segment source ou traduit. @returns {void} */
	function showMenu(e: MouseEvent): void {
		e.preventDefault();
		e.stopPropagation();
		if (locked || (!edition && track.isLocked())) {
			notifySubtitleLock(globalState.currentProject!);
			return;
		}
		selectTimelineClip(track, clip.id, false, true, edition);
		// Évite de monter tous les menus invisibles à chaque défilement.
		if (!menuRequested) {
			menuRequested = true;
			flushSync();
		}
		contextMenu?.show(e);
	}

	function clipClicked(event?: MouseEvent) {
		const project = globalState.currentProject;
		if (
			project?.projectEditorState.currentTab !== ProjectEditorTabs.Style ||
			usesTimelineSelection(project)
		)
			return;
		selectSubtitle(project, clip, Boolean(event?.ctrlKey || event?.metaKey || tools?.multiple));
	}

	// Sur clic gauche, ouvre l'édition si l'on est dans Subtitles Editor sinon gère la sélection Style
	function handleClipClick(event: MouseEvent) {
		if (event instanceof PointerEvent && event.pointerType === 'touch')
			selectTimelineClip(track, clip.id, !!tools?.multiple);
		if (globalState.getTimelineState.wasCursorDragged) {
			globalState.getTimelineState.wasCursorDragged = false;
			return;
		}

		const currentTab = globalState.currentProject!.projectEditorState.currentTab;
		if (currentTab === ProjectEditorTabs.SubtitlesEditor) {
			if (notifySubtitleLock(globalState.currentProject!)) return;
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
				if (selectedClipIds().includes(clip.id)) selectTimelineClip(track, clip.id, true);
				return;
			}
			globalState.getSubtitlesEditorState.editSubtitle = clip;
		});
	}
</script>

{#snippet transcriptParts(parts: TranscriptReferenceRenderPart[], original = false)}
	{#each parts as part (part.id)}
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

{#snippet grips()}
	{#each edges as edge (edge)}
		<span
			class="timeline-grip touch-none h-full w-1 absolute top-0 bottom-0 z-10"
			class:left-0={edge === 'start'}
			class:cursor-w-resize={edge === 'start'}
			class:right-0={edge === 'end'}
			class:cursor-e-resize={edge === 'end'}
			onpointerdown={(e) => resize(e, edge)}
		></span>
	{/each}
{/snippet}

{#if translation}
	{@render translation(grips, showMenu, joinedLeft, joinedRight)}
{:else}
	<div
		data-subtitle-id={clip.id}
		class:joined-bottom={nextEdition && !!clip.translations[nextEdition]}
		data-timeline-selectable-clip
		data-edit-clip={clip.id}
		data-active-item={(isTimelineClipSelected(track, clip.id) &&
			(!selectedLayer ||
				(timelineAssetSelection.current?.layers?.arabic?.includes(clip.id) ??
					selectedLayer === 'arabic') ||
				!isSubtitleLayer(globalState.currentProject!, selectedLayer))) ||
			undefined}
		class:touch-none={isTimelineClipSelected(track, clip.id)}
		data-timeline-menu
		class:predefined-continuity={clip instanceof PredefinedSubtitleClip &&
			!isSelected() &&
			!fullReviewClass}
		data-predefined-type={clip instanceof PredefinedSubtitleClip
			? canonicalizePredefinedSubtitleType(clip.predefinedSubtitleType)
			: undefined}
		class={'absolute inset-0 z-10 border border-[var(--timeline-subtitle-clip-border)] bg-[var(--timeline-subtitle-clip-color)] rounded-md group overflow-visible transition-colors duration-200 ' +
			' caption ' +
			(isSelected() ? ' active ' : '') +
			(joinedLeft ? ' joined-left ' : '') +
			(joinedRight ? ' joined-right ' : '') +
			fullReviewClass +
			(globalState.currentProject!.projectEditorState.currentTab === 'Style' ||
			globalState.currentProject!.projectEditorState.currentTab === 'Video editor'
				? 'cursor-pointer'
				: '')}
		style="width: {clip.getWidth(timelineZoom)}px; left: {positionLeft()}px;"
		oncontextmenu={showMenu}
		onclick={handleClipClick}
		onpointerenter={(event) => {
			if (tools && event.pointerType !== 'touch' && clip.audioClipId != null)
				tools.hoveredClip = clip;
		}}
		onpointerleave={() => {
			if (tools?.hoveredClip === clip) tools.hoveredClip = undefined;
		}}
	>
		{#if localStyles || clip.bookmarked}
			<div class="clip-badges absolute bottom-0.5 right-1 z-20 flex items-center">
				{#if clip.bookmarked}<span class="material-icons-outlined text-xs! pointer-events-none"
						>flag</span
					>{/if}
				{#if localStyles}<StyleInfo icon="auto_fix_high" description={localStyles} />{/if}
			</div>
		{/if}
		{#if showLink}<span
				transition:fade={{ duration: 150 }}
				aria-hidden="true"
				class="absolute bottom-0.5 left-2 z-10 material-icons-outlined text-xs! pointer-events-none opacity-50"
				>link</span
			>{/if}
		{#if !isResizing}
			{#if !track.isLocked() && clip instanceof SubtitleClip && canRestoreWordTimings(clip)}
				<button
					type="button"
					transition:fade={{ duration: 180 }}
					class="restore-timings absolute z-9 flex cursor-pointer items-center gap-0.5 rounded-tl-md px-1.5 py-0.5 text-[10px] leading-tight"
					title={$localTimingLabels.restoreWordTimings()}
					onpointerdown={(event) => event.stopPropagation()}
					onclick={(event) => {
						event.stopPropagation();
						if (clip instanceof SubtitleClip) restoreWordTimings(clip);
					}}
				>
					<span class="material-icons-outlined text-xs!" aria-hidden="true">restore</span>
					<span class="truncate">{$localTimingLabels.restoreWordTimings()}</span>
				</button>
			{/if}
			{#if realignStatus === 'computing'}
				<div class="absolute inset-0 z-6 pointer-events-none overflow-hidden">
					<div class="wbw-bar-spinner" role="status" aria-label={$LL.editor.computingWordTimings()}>
						<div
							class="h-3 w-3 rounded-full border-2 border-white/70 border-t-transparent animate-spin"
						></div>
					</div>
				</div>
			{:else if wordBoundaryMarkers.length > 0}
				{@const wordFont = readingFont(wordReading)}
				<div
					class="absolute inset-x-px top-px h-[18px] z-6 pointer-events-none overflow-hidden wbw-markers-fade"
				>
					{#each wordBoundaryMarkers as marker, i (marker.key)}
						<div
							class="wbw-word-marker"
							class:live={globalState.getTimelineState.cursorPosition >= marker.start &&
								globalState.getTimelineState.cursorPosition < marker.end}
							style={`left: ${marker.leftPercent}%; width: ${marker.widthPercent}%;`}
							title={marker.label}
						>
							<span class="arabic" style:font-family={wordFont}>{marker.label}</span>
						</div>
						{#if i && linkable && marker.index > 0}
							{@const joined = !!clip.wordLinks?.includes(marker.index)}
							{@const label = joined
								? $animationLabels.cameraUnlink()
								: $animationLabels.cameraLink()}
							<button
								type="button"
								class="word-link timeline-quick-merge-button"
								class:near={Math.abs(
									timeToPixels(
										globalState.getTimelineState.cursorPosition - marker.start,
										timelineZoom
									)
								) <= 4}
								aria-pressed={joined}
								aria-label={label + ' ' + wordBoundaryMarkers[i - 1].label + ' ' + marker.label}
								title={label}
								data-timeline-menu
								data-left-clip-id={clip.id}
								data-right-clip-id={clip.id}
								data-timeline-position-ms={marker.start}
								style:left={marker.leftPercent + '%'}
								style:max-width={Math.min(
									marker.widthPercent,
									wordBoundaryMarkers[i - 1].widthPercent
								) + '%'}
								onpointerdown={(e) => e.stopPropagation()}
								onclick={(e) => {
									e.stopPropagation();
									if (track instanceof SubtitleTrack || track instanceof SpeechTrack) {
										track.toggleWordLink(clip, marker.index);
										globalState.updateVideoPreviewUI();
									}
								}}
							>
								<span class="material-icons-outlined">{joined ? 'link_off' : 'link'}</span>
							</button>
						{/if}
					{/each}
					{#each maddMarkers as madd (madd)}
						<span
							aria-hidden="true"
							class="wbw-madd-marker absolute bottom-0 h-[3px] rounded-full bg-[#1a3960]"
							style:left={((madd.start - offsetMs) * 100) / clipDurationMs + '%'}
							style:width={((madd.end - madd.start) * 100) / clipDurationMs + '%'}
						></span>
					{/each}
				</div>
			{/if}
		{/if}

		<div
			class="absolute inset-0 z-5 flex px-2"
			style:padding-right={localStyles ? (clip.bookmarked ? '32px' : '20px') : undefined}
			class:with-words={!isResizing && wordBoundaryMarkers.length > 0}
		>
			<div class="w-full h-full flex flex-col justify-center items-center gap-1">
				<p
					class:timeline-speech={clip instanceof SpeechClip}
					style:font-family={readingSlice ? readingFont(wordReading) : undefined}
					class="arabic truncate leading-tight text-center min-h-5 max-w-full overflow-hidden"
					class:text-[var(--text-primary)]={!isSelected()}
					class:text-[var(--text-on-selection)]={isSelected()}
					dir={clip instanceof SpeechClip ? 'auto' : 'rtl'}
				>
					{#if resolvedReferences}{@render transcriptParts(
							resolvedReferences,
							true
						)}{:else}{smart?.join(' ') || readingSlice?.text || clip.text}{/if}
				</p>
			</div>
		</div>

		{#if verifiedReviewBandClass}
			<div class={verifiedReviewBandClass}></div>
		{/if}

		{@render grips()}
	</div>
{/if}

{#if menuRequested}
	<ContextMenu bind:this={contextMenu}>
		<SubtitleClipMenu
			{clip}
			{track}
			{layer}
			joined={joinedLeft || joinedRight}
			{openTranslation}
			editStyle={clipClicked}
			{editSubtitle}
		/>
	</ContextMenu>
{/if}

<style>
	.timeline-speech {
		font-family: 'Noto Sans Arabic', sans-serif;
	}
	.timeline-quran-reference {
		color: #5eead4;
		font-family: var(--ui-hafs, 'Hafs'), sans-serif;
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

	.ai-low-confidence {
		background-color: rgba(230, 195, 60, 0.35) !important;
		border-color: rgba(230, 195, 60, 0.6) !important;
	}

	.ai-coverage-gap {
		background-color: rgba(219, 60, 60, 0.35) !important;
		border-color: rgba(219, 92, 92, 0.7) !important;
	}

	.ai-too-long {
		background-color: rgba(244, 63, 94, 0.32) !important;
		border-color: rgba(251, 113, 133, 0.82) !important;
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

	.with-words {
		padding-top: 16px;
	}
	.restore-timings {
		--inset: 0px;
		right: var(--inset);
		bottom: var(--inset);
		max-width: calc(100% - 2 * var(--inset));
		border-bottom-right-radius: calc(4px - var(--inset));
	}
	.clip-badges ~ .restore-timings {
		right: 32px;
		max-width: calc(100% - 32px);
	}
	.caption:is(.active, [data-active-item]) .restore-timings {
		/* Laisser visible le contour intérieur de sélection. */
		--inset: 2px;
	}
	.joined-bottom .restore-timings,
	.joined-right .restore-timings {
		border-bottom-right-radius: 0;
	}
	.wbw-word-marker {
		position: absolute;
		height: 18px;
		padding-right: 1px;
	}
	.wbw-word-marker span {
		display: block;
		text-align: center;
		overflow: hidden;
		white-space: nowrap;
		line-height: 18px;
		font-size: 11px;
		border-radius: 2px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.wbw-word-marker span {
			transition:
				background-color 80ms ease-out,
				color 80ms ease-out;
		}
	}
	.restore-timings,
	.wbw-word-marker span {
		background: #c9e2ff24;
		color: #d4e7fc;
	}
	.restore-timings:hover,
	.wbw-word-marker.live span {
		background: #a2d4ff59;
		color: white;
	}
</style>
