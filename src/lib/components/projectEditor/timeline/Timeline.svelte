<script lang="ts">
	import toast from 'svelte-5-french-toast';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { textSelection } from '$lib/editor/selection/textSelection.svelte';
	import { desktopShortcuts, isAndroid, isIOS, isMobile } from '$lib/platform/capabilities';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { timelineMsToSeconds, timelineSecondsToMs } from '$lib/core/time';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';

	import type ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import TimelineToolbar from './TimelineToolbar.svelte';
	import { createTimelineView, type ExportFrame } from './timelineView.svelte';
	import { timelineGestures, zoomAt } from './timelineGestures';
	import {
		markSubtitleStart,
		subtitleOverwriteCount
	} from '$lib/services/subtitles/SubtitleActions';
	import { createTimelineDrag, type TimelineTools } from './timelineDrag';
	import {
		timeToPixels,
		pixelsToTime,
		timelineRanges
	} from '$lib/editor/timeline/timelineGeometry';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import MergeControls from './MergeControls.svelte';
	import { DEFAULT_PROJECT_EDITOR_LAYOUT } from '$lib/constants/projectEditor';
	import TimelineNavigation from './TimelineNavigation.svelte';
	import TrackHeader from './TrackHeader.svelte';
	import TranslationLane from './TranslationLane.svelte';
	import {
		timelineLanes,
		type Lane,
		type TextTemplate,
		type TextLaneDraft,
		insertText
	} from './timelineLanes';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { timelinePlacement, trackBoundary, type Draft } from './timelinePlacement';
	import {
		clearTransitionSelection,
		dismissClipSelection,
		editTimelineAsset,
		inspectedTransition,
		selectTimelineTransition,
		selectedClipIds,
		timelineAssetSelection
	} from './timelineAssetClipboard.svelte';
	import { touchTimeline as labels, transitionLabels } from '$lib/i18n/touchTimeline';
	import { onMount, setContext, tick, type Snippet } from 'svelte';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import TrackComponent from './track/Track.svelte';
	import ClipComponent from './track/Clip.svelte';
	import CustomClipComponent from './track/CustomClip.svelte';
	import SubtitleClipComponent from './track/SubtitleClip.svelte';
	import {
		editableSelectionRange,
		projectedRecitation,
		projectedTransitions,
		type TimelinePlacement
	} from '$lib/editor/timeline/timelineEdits';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { TrackType, ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import {
		AssetClip,
		SubtitleClip,
		PredefinedSubtitleClip,
		CustomClip,
		CustomTextClip,
		ClipWithTranslation,
		markClipAsVerified
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { AssetTrack, CustomTextTrack, Track } from '$lib/classes/timeline/tracks';
	import { registerTimelineShortcuts } from './timelineShortcuts';
	import { moveCursorByFrame } from './timelineActions';
	import {
		getTimelineAnimationClips,
		getTimelineCustomClipLayout,
		getTimelineCustomClips
	} from './track/timelineCustomClip';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import VerseRuler from './VerseRuler.svelte';
	import TimelineKeyframeMarkers from './TimelineKeyframeMarkers.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { planTransitionDrop } from './transitionDrop';
	import type { TransitionPlan } from '$lib/editor/timeline/transitionPlan';
	import { setTransition } from '$lib/editor/timeline/timelineTransitions';
	import TimelineTransitionLane from './TimelineTransitionLane.svelte';
	import {
		confirmOverlap,
		type TransitionDrag,
		transitionTrackKind,
		transitionUi
	} from './timelineTransitions.svelte';

	let {
		exportRange,
		rangeOverlay,
		rangeActions,
		studioScope,
		onTrackSelect,
		subtitleActions,
		transitionsEnabled = false,
		showTextTrack = false,
		mediaLayout = false,
		holdMedia,
		mediaOpen,
		openMedia,
		openLibrary,
		openInspector
	}: {
		exportRange?: ExportFrame & {
			begin: (event: PointerEvent) => void;
			seek: (event: MouseEvent) => void;
		};
		rangeOverlay?: Snippet<[number, number]>;
		rangeActions?: Snippet;
		studioScope?: Snippet;
		onTrackSelect?: (lane: Lane) => void;
		subtitleActions?: import('svelte').Snippet;
		transitionsEnabled?: boolean;
		showTextTrack?: boolean;
		mediaLayout?: boolean;
		holdMedia?: (down: PointerEvent, start: () => void) => void;
		mediaOpen?: boolean;
		openMedia?: (stock?: boolean) => void;
		openLibrary?: (texts: boolean) => void;
		openInspector?: () => void;
	} = $props();
	let transitionDraft = $state.raw<{ track: Track; plan: TransitionPlan }>();
	let transitionDropError = $state<'locked' | 'noCut' | 'noHandles'>();

	const tools = $state<TimelineTools>({ multiple: false, transferWords: false });
	setContext('timeline-tools', tools);
	$effect(() => {
		if (display.compact && !selectedClipIds().length) tools.multiple = false;
	});
	const scrub = createTimelineDrag();
	const sizeHeader = createTimelineDrag();
	const longestClipEnd = $derived(
		globalState.currentProject?.content.timeline.getLongestTrackDuration() ?? new Duration(0)
	);
	const totalDuration = $derived(
		globalState.currentProject?.content.timeline.getPlaybackDuration() ?? new Duration(0)
	);

	$effect(() => {
		const project = globalState.currentProject;
		if (project && !exporting) project.detail.duration = longestClipEnd;
	});

	let timelineState = $derived(
		() =>
			globalState.currentProject?.projectEditorState.timeline ?? {
				cursorPosition: 0,
				movePreviewTo: 0,
				previewRefreshToken: 0,
				zoom: 1,
				scrollX: 0,
				showCursor: true,
				wasCursorDragged: false
			}
	);

	let navigationMenu = $state<ReturnType<typeof ContextMenu>>();
	let tracksViewportWidth = $state(0);
	const compact = $derived(
		display.compact || (tracksViewportWidth > 0 && tracksViewportWidth < 620)
	);
	const project = $derived(globalState.currentProject!);
	const timeline = $derived(project.content.timeline);
	const showRecitationImport = $derived(
		isAndroid &&
			display.compact &&
			openMedia &&
			!mediaOpen &&
			!mediaLayout &&
			project.kind === 'recitation' &&
			!project.content.assets.length &&
			timeline.tracks.every((track) => !track.clips.length)
	);
	const exporting = $derived(!!exportRange);
	const framing = createTimelineView(
		() => ({
			project,
			/** @returns {ExportFrame | undefined} Plage lue à la demande sans invalider la géométrie à chaque geste. */
			get range() {
				return exportRange;
			},
			tracks: timelineTracksDiv,
			width: tracksViewportWidth,
			header: headerWidth,
			compact: display.compact
		}),
		syncScroll
	);
	const memory = $derived(framing.memory);
	const view = $derived(framing.view);
	setContext('timeline-zoom', () => view.zoom);
	let pendingScroll: number | undefined;
	let panning = false;
	const markedStart = $derived(
		project.projectEditorState.currentTab === ProjectEditorTabs.SubtitlesEditor
			? (project.projectEditorState.subtitlesEditor.markedSubtitleStart ??
					timeline.getSubtitleTrack().getDefaultSubtitleStart(timelineState().cursorPosition))
			: null
	);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const maxHeader = $derived(
		Math.max(174, Math.min(420, Math.round((tracksViewportWidth || 1200) * 0.36)))
	);
	// Réserver la poignée avant le temps zéro sans modifier la largeur mémorisée des pistes.
	const exportGrip = $derived(exporting ? 16 : 0);
	const trackHeaderWidth = $derived(
		compact
			? display.compact
				? 55
				: 76
			: Math.min(
					maxHeader,
					Math.max(
						150,
						layout.timelineHeaderWidth ||
							(display.width <= 1080
								? 154
								: display.width <= 1250
									? 171
									: Math.max(175, Math.min(234, display.width * 0.134)))
					)
				)
	);
	const headerWidth = $derived(trackHeaderWidth + exportGrip);
	let showWords = $derived(project.kind === 'recitation');
	let showVerses = $state(false),
		pinned = $state(false);

	const hasWordMarkers = $derived(
		showWords &&
			timeline
				.getSubtitleTrack()
				.clips.some((clip) => isTimedSubtitle(clip) && clip.alignmentMetadata?.words.length)
	);
	const ruler = $derived(
		showVerses &&
			project.kind === 'recitation' &&
			timeline.getSubtitleTrack().clips.some((clip) => clip instanceof SubtitleClip)
	);
	let draft = $state.raw<Draft | null>(null);
	const subtitlePlacements = $derived(
		(draft?.plan && draft.recitation && projectedRecitation(draft.plan, draft.recitation)) ??
			draft?.plan?.clips.get(timeline.getSubtitleTrack())
	);
	/** Positionne un repère dans le contenu défilant.
	 * @param {number} ms Instant du projet.
	 * @returns {number} Position absolue en pixels.
	 */
	function position(ms: number): number {
		return timeToPixels(ms, view.zoom, headerWidth);
	}
	// Garder de la place après la poignée sans inclure cette marge dans le zoom.
	const timelineWidth = $derived(
		exportRange
			? Math.max(
					tracksViewportWidth,
					position(Math.max(exportRange.duration, exportRange.end ?? 0))
				) + Math.max(120, (tracksViewportWidth - headerWidth) / 4)
			: position(totalDuration.ms)
	);
	let timelineDiv: HTMLDivElement | null = null;
	let timelineTracksDiv: HTMLDivElement | null = $state(null);
	let tracksViewport: HTMLDivElement | null = null;
	let tracksResizeObserver: ResizeObserver | null = null;
	let visibleRangeStartMs = $state(0);
	let visibleRangeEndMs = $state(0);
	const visibleSubtitles = $derived(
		timeline.getSubtitleTrack().getClipsInRange(visibleRangeStartMs, visibleRangeEndMs)
	);
	const overviewPath = $derived.by(() => {
		let path = '',
			end = -1;
		for (const { clip } of visibleSubtitles) {
			const x = Math.round(position(clip.startTime));
			const right = Math.max(x + 1, Math.round(position(clip.endTime)));
			if (right <= end) continue;
			path += 'M' + x + ' 1H' + right + 'V9H' + x + 'Z';
			end = right;
		}
		return path;
	});
	const overview = $derived(exporting && (view.zoom < 2 || visibleSubtitles.length > 300));

	let thumbnailRangeStartMs = $state(0);
	let thumbnailRangeEndMs = $state(0);
	const visibleSeconds = $derived.by(() => {
		const startSecond = Math.max(0, Math.floor(timelineMsToSeconds(visibleRangeStartMs)));
		const endSecond = Math.min(
			exportRange ? (timelineWidth - headerWidth) / view.zoom : totalDuration.toSeconds(),
			Math.ceil(timelineMsToSeconds(visibleRangeEndMs))
		);
		const step = view.zoom < 2 ? getTimestampInterval(view.zoom) : 1;
		const start = Math.floor(startSecond / step) * step;
		const count = Math.max(0, Math.floor((endSecond - start) / step) + 1);
		return Array.from({ length: count }, (_, index) => start + index * step);
	});
	const draftTransitions = $derived(
		transitionsEnabled && draft?.plan ? projectedTransitions(draft.plan) : undefined
	);
	let selectedLane = $state('');

	const dragTransition = createTimelineDrag();
	let textDraft = $state.raw<{
		track: Track;
		start: number;
		template: TextTemplate;
		lane?: TextLaneDraft;
	}>();
	let draggingText = $state(false);
	/** @param {PointerEvent} event Position du pointeur. @param {TextTemplate} template Texte proposé.
	 * @returns {typeof textDraft} Destination compatible et temps dans la scène. */
	function textDestination(event: PointerEvent, template: TextTemplate): typeof textDraft {
		const node = document.elementFromPoint(event.clientX, event.clientY);
		const pane = node?.closest<HTMLElement>('[data-pane=picture]');
		if (!pane || !tracksViewport?.contains(pane)) return;
		const left = event.clientX - pane.getBoundingClientRect().left + pane.scrollLeft - headerWidth;
		if (left < 0) return;
		const start = Math.round(pixelsToTime(left, view.zoom));
		const row = node?.closest<HTMLElement>('[data-lane]');
		if (row?.dataset.kind === TrackType.Audio) return;
		if (textDraft?.lane) {
			const preview = pane
				.querySelector<HTMLElement>('[data-provisional]')
				?.getBoundingClientRect();
			if (preview && event.clientY >= preview.top - 10 && event.clientY <= preview.bottom + 10)
				return { ...textDraft, start };
		}
		const boundary = trackBoundary(pane, TrackType.CustomClip, event.clientY);
		const id = boundary?.id ?? Number(row?.dataset.lane);
		const track = timeline.tracks.find((t) => t.id === id);
		if (!(track instanceof CustomTextTrack) || (track.footnoteEdition && !boundary)) return;
		if (!boundary || (display.compact && !track.clips.length))
			return track.locked ? undefined : { track, start, template };
		const index = timeline.tracks.indexOf(track) + (boundary.edge === 'below' ? 1 : 0);
		if (textDraft?.track === track && textDraft.lane?.index === index)
			return { ...textDraft, start };
		const lane = { track: new CustomTextTrack(), index };
		lane.track.freeSubtitle = track.freeSubtitle;
		void reveal(String(lane.track.id));
		return { track, start, template, lane };
	}
	/** @returns {void} Efface le cadre temporaire du dépôt. */
	function clearTextDrop(): void {
		draggingText = false;
		textDraft = undefined;
	}
	/** @param {PointerEvent|undefined} down Appui ou activation au clavier. @param {TextTemplate} template Modèle.
	 * @returns {void} Dépose une occurrence sur une piste texte compatible. */
	export function beginTextDrag(down: PointerEvent | undefined, template: TextTemplate): void {
		if (!transitionsEnabled) return;
		if (!down) {
			const track = timeline.tracks.find(
				(t) => t.type === TrackType.CustomClip && !t.footnoteEdition && !t.locked
			);
			if (track) insertText(project, track, timelineState().cursorPosition, template);
			return;
		}
		const current = projectTask(project);
		dragTransition(down, {
			bothAxes: true,
			start: () => {
				draggingText = true;
			},
			move: (event) => {
				textDraft = current() ? textDestination(event, template) : undefined;
			},
			cancel: clearTextDrop,
			end: (up) => {
				const drop = up && current() ? textDestination(up, template) : undefined;
				clearTextDrop();
				if (drop) insertText(project, drop.track, drop.start, template, drop.lane);
			}
		});
	}
	let dragPoint = $state.raw<PointerEvent>();

	/** @returns {void} Clears the preview on cancellation or release. */
	function clearTransitionDrag(): void {
		transitionUi.drag = undefined;
		dragPoint = undefined;
		transitionDraft = undefined;
		transitionDropError = undefined;
	}

	/**
	 * Uses timeline pointer gestures so WebView file drops cannot intercept internal drags.
	 * @param {PointerEvent} down Initial press.
	 * @param {TransitionDrag} item Library effect or existing transition.
	 * @returns {void}
	 */
	export function beginTransitionDrag(down: PointerEvent, item: TransitionDrag): void {
		if (!transitionsEnabled) return;
		const valid = projectTask(project);
		dragTransition(down, {
			bothAxes: true,
			start: () => {
				transitionUi.hover = undefined;
				transitionUi.drag = item;
			},
			move: (event) => {
				if (valid()) dropTransition(event);
				else clearTransitionDrag();
			},
			cancel: clearTransitionDrag,
			end: (up) => {
				try {
					if (up && valid()) dropTransition(up);
				} finally {
					clearTransitionDrag();
				}
			}
		});
	}

	/** @param {PointerEvent} event Current pointer. @returns {void} Previews or commits the cut. */
	function dropTransition(event: PointerEvent): void {
		const item = transitionUi.drag;
		dragPoint = event;
		transitionDraft = undefined;
		transitionDropError = undefined;
		const target = document.elementFromPoint(event.clientX, event.clientY);
		if (
			!transitionsEnabled ||
			!item ||
			!target ||
			!tracksViewport?.contains(target) ||
			!timelineTracksDiv
		)
			return;
		const { track, planned, overlap, near, duplicate } = planTransitionDrop(
			project,
			item,
			event,
			target,
			timelineTracksDiv,
			headerWidth
		);
		if (event.type === 'pointermove') {
			transitionDraft = !!track && !!planned ? { track, plan: planned } : undefined;
			transitionDropError = planned
				? undefined
				: track?.locked
					? 'locked'
					: near
						? 'noHandles'
						: 'noCut';
			return;
		}
		if (track && overlap) {
			void confirmOverlap(project, track, overlap);
			return;
		}
		if (
			track &&
			planned &&
			setTransition(project, track, planned.transition, item.source, duplicate)
		)
			selectTimelineTransition(track, planned.transition);
	}

	let snap = $state(true);
	const outside = $state<Record<string, boolean>>({});
	let paneHeight = $state(0);
	let audioShare = $state<number>();
	/** Suspend vignettes et formes d'onde dans les lignes hors du volet.
	 * @param {HTMLElement} node Ligne dans son volet de défilement.
	 * @returns {{destroy:()=>void}} Arrêt de l'observation. */
	function observeLane(node: HTMLElement) {
		const key = node.dataset.lane!;
		const observer = new IntersectionObserver(
			([entry]) => {
				outside[key] = !entry.isIntersecting;
			},
			{ root: node.closest('[data-pane]'), rootMargin: '100px 0px' }
		);
		observer.observe(node);
		return {
			/** @returns {void} Libère l’observation de la ligne retirée. */
			destroy() {
				observer.disconnect();
				delete outside[key];
			}
		};
	}
	/**
	 * Isole les placements qui modifient une piste pour garder les autres clips montés.
	 * @param {Track} track Piste affichée.
	 * @param {readonly TimelinePlacement[]} placements Clips proposés sur cette piste.
	 * @returns {{ replaced: Set<number>; changed: TimelinePlacement[] }} Clips masqués et aperçus à dessiner.
	 */
	function lanePreview(track: Track, placements: readonly TimelinePlacement[]) {
		const replaced = new Set(track.clips.map(({ id }) => id));
		const changed = placements.filter((placement) => {
			if (
				!replaced.has(placement.id) ||
				placement.slice ||
				placement.startTime !== placement.sourceStart ||
				placement.endTime !== placement.clip.endTime
			)
				return true;
			replaced.delete(placement.id);
			return false;
		});
		return { replaced, changed };
	}
	// Les éditions partagent le même aperçu, y compris les fragments après écrasement.
	const subtitlePreview = $derived(
		subtitlePlacements ? lanePreview(timeline.getSubtitleTrack(), subtitlePlacements) : undefined
	);
	const translationPreview = $derived(
		subtitlePreview?.changed.filter(
			(p) => p.endTime >= visibleRangeStartMs && p.startTime <= visibleRangeEndMs
		)
	);
	const overwritten = $derived.by(() => {
		if (!draft?.plan || !subtitlePreview) return [];
		const moving = new Set(draft.plan.movingIds);
		if (
			!draft.recitation &&
			!subtitlePreview.changed.some((part) => moving.has(part.id) && !part.slice)
		)
			return [];
		const fragments = subtitlePreview.changed.filter((part) => part.slice);
		const ranges = [];
		for (const { clip } of visibleSubtitles) {
			if (moving.has(clip.id) || !subtitlePreview.replaced.has(clip.id)) continue;
			// Plusieurs sous-titres déplacés peuvent laisser des fragments entre eux.
			let startTime = clip.startTime;
			for (const part of fragments) {
				if (part.clip !== clip) continue;
				if (startTime < part.startTime) ranges.push({ startTime, endTime: part.startTime });
				startTime = part.endTime;
			}
			if (startTime < clip.endTime) ranges.push({ startTime, endTime: clip.endTime });
		}
		// Réunir les zones contiguës, y compris la milliseconde entre deux sous-titres.
		const merged: { startTime: number; endTime: number }[] = [];
		for (const range of ranges) {
			const last = merged.at(-1);
			if (last && range.startTime <= last.endTime + 1)
				last.endTime = Math.max(last.endTime, range.endTime);
			else merged.push(range);
		}
		return merged;
	});
	const previewLane = $derived(textDraft?.lane);
	const textTracks = $derived.by(() => {
		if (!previewLane) return timeline.tracks;
		const tracks = [...timeline.tracks];
		tracks.splice(previewLane.index, 0, previewLane.track);
		return tracks;
	});
	// Cette piste projette les plages du projet sans ajouter de piste au fichier.
	const animationTrack = new Track(TrackType.Unknown);
	const animationClips = $derived(getTimelineAnimationClips());
	const animationLayout = $derived(getTimelineCustomClipLayout(animationClips));
	const allLanes = $derived(
		timelineLanes(
			project,
			draft?.plan?.tracks ?? textTracks,
			showTextTrack || draggingText || getTimelineCustomClips().length > 0,
			$labels,
			animationLayout.laneCount ? animationTrack : undefined
		)
	);
	const lanes = $derived(
		mediaLayout
			? allLanes.filter(({ track }) => track.type !== TrackType.Subtitle && !track.footnoteEdition)
			: allLanes
	);
	// Raccorde uniquement les clips liés et alignés sur deux lignes voisines.
	const noteJoins = $derived.by(() => {
		const top = new Set<number>();
		const bottom = new Set<number>();
		let previous = new Map<number, number>();
		for (const [index, lane] of lanes.entries()) {
			if (!lane.track.footnoteEdition) continue;
			const above = lanes[index - 1];
			const current = new Map<number, number>();
			for (const clip of lane.track.clips) {
				if (!(clip instanceof CustomTextClip) || !clip.translationNote) continue;
				const source = clip.translationNote.source;
				const parent = above.edition ? source : previous.get(source);
				if (parent === undefined) continue;
				const target = above.track.getClipById(parent);
				if (
					!target ||
					target.startTime !== clip.startTime ||
					target.endTime !== clip.endTime ||
					(above.edition &&
						!(target instanceof ClipWithTranslation && target.translations?.[above.edition.name]))
				)
					continue;
				top.add(clip.id);
				bottom.add(parent);
				current.set(source, clip.id);
			}
			previous = current;
		}
		return { top, bottom };
	});
	const panes = $derived(
		isMobile || studioScope
			? [{ name: 'picture', rows: lanes }]
			: ['picture', 'audio'].map((name) => ({
					name,
					rows: lanes.filter((lane) => (lane.track.type === TrackType.Audio) === (name === 'audio'))
				}))
	);
	const rowHeight = $derived(
		display.compact ? (globalState.settings?.persistentUiState.comfortableEditor ? 48 : 44) : 36
	);
	// Les deux groupes grandissent ensemble tant que leur séparateur n’a pas été déplacé.
	const paneSizes = $derived(
		panes.map((pane) =>
			pane.rows.reduce(
				(total, row) =>
					total +
					(row.flags.collapsed ? 26 : pane.name === 'audio' ? Math.max(40, rowHeight) : rowHeight),
				0
			)
		)
	);
	const audioFraction = $derived(
		audioShare ?? (mediaLayout ? 0.5 : paneSizes[1] / Math.max(1, paneSizes[0] + paneSizes[1]))
	);
	const divider = createTimelineDrag();

	/** @param {string} key Identifiant de la ligne. @returns {Promise<void>} Défile uniquement dans le volet de destination. */
	async function reveal(key: string): Promise<void> {
		await tick();
		const row = Array.from(tracksViewport?.querySelectorAll<HTMLElement>('[data-lane]') ?? []).find(
			(el) => el.dataset.lane === key
		);
		const pane = row?.closest<HTMLElement>('[data-pane]');
		if (!row || !pane) return;
		const box = pane.getBoundingClientRect();
		const area = row.getBoundingClientRect();
		if (area.bottom > box.bottom) pane.scrollTop += area.bottom - box.bottom;
		else if (area.top < box.top) pane.scrollTop += area.top - box.top;
	}

	/** @param {TrackType} type Groupe de destination. @returns {void} */
	export function addTrack(type: TrackType): void {
		const track = type === TrackType.CustomClip ? new CustomTextTrack() : new AssetTrack(type);
		track.freeSubtitle = type === TrackType.CustomClip;
		getProjectSession(project).history.track('add timeline track', () => {
			const first = timeline.tracks.findIndex(
				(t) => t.type === type && (type !== TrackType.CustomClip || t.freeSubtitle)
			);
			if (type === TrackType.Audio || first === -1) timeline.tracks.push(track);
			else timeline.tracks.splice(first, 0, track);
		});
		projectChanged(project, 'clips');
		select(String(track.id));
	}

	/** @param {string} key En-tête choisi. @returns {void} */
	function select(key: string): void {
		selectedLane = key;
		clearTransitionSelection();
		timelineAssetSelection.current = null;
		if (!onTrackSelect || !key) textSelection(project).layer = undefined;
		if (key) void reveal(key);
	}

	/** @param {Lane} lane Édition choisie. @param {number} id Segment à éditer.
	 * @returns {Promise<void>} Édition de la traduction d'une formule. */
	async function openTranslation(lane: Lane, id: number): Promise<void> {
		select(lane.key);
		if (!lane.edition) return;
		const lock = translationLock(project, [lane.edition.name]);
		if (lock) {
			toast.error(lock, { id: 'subtitle-track-lock' });
			return;
		}
		const source = lane.track.getClipById(id);
		const name = lane.edition.name;
		if (source instanceof PredefinedSubtitleClip) {
			const translation = source.translations[name];
			const valid = projectTask(project);
			const value = await ModalManager.inputModal(
				name,
				translation.text,
				undefined,
				undefined,
				'multiline'
			);
			if (value == null || value === translation.text) return;
			const blocked = translationLock(project, [name]);
			if (blocked) {
				toast.error(blocked, { id: 'subtitle-track-lock' });
				return;
			}
			if (!valid()) return;
			getProjectSession(project).history.track('edit formula translation', () =>
				translation.setTextAndClearInlineStyles(value)
			);
			globalState.updateVideoPreviewUI();
		}
	}

	$effect(() => {
		const tab = project.projectEditorState.currentTab;
		if (
			exporting ||
			tab === ProjectEditorTabs.Export ||
			isStyleWorkspace(tab) ||
			tab === ProjectEditorTabs.VideoEditor
		)
			return;
		clearTransitionSelection();
		selectedLane = '';
		timelineAssetSelection.current = null;
		textSelection(project).layer = undefined;
	});

	// Garder la destination du glisser visible au changement d’outil.
	$effect(() => {
		if (!mediaLayout) return;
		const type = showTextTrack ? TrackType.CustomClip : TrackType.Video;
		const target = timeline.tracks.find((track) => track.type === type && !track.footnoteEdition);
		if (target) void reveal(String(target.id));
	});

	let knownTracks: Set<number> | undefined;
	$effect(() => {
		const tracks = timeline.tracks;
		if (knownTracks) {
			const added = tracks.find((track) => !knownTracks!.has(track.id));
			if (added) void reveal(String(added.id));
		}
		knownTracks = new Set(tracks.map((track) => track.id));
	});

	$effect(() => (exporting ? undefined : registerTimelineShortcuts(() => timelineTracksDiv)));

	/**
	 * Ajuste le zoom de la timeline avec la même logique que la molette.
	 * @param {number} direction Sens de variation.
	 * @param {number} [x] Abscisse de la souris dans la fenêtre.
	 * @returns {void}
	 */
	function adjustTimelineZoom(direction: number, x?: number): void {
		if (!timelineTracksDiv || draft || exportRange?.dragging) return;
		const state = timelineState();
		const width = timelineTracksDiv.clientWidth - headerWidth;
		const cursor = timeToPixels(state.cursorPosition, view.zoom) - timelineTracksDiv.scrollLeft;
		const offset =
			x === undefined
				? cursor >= 0 && cursor <= width
					? cursor
					: width / 2
				: Math.max(0, x - timelineTracksDiv.getBoundingClientRect().left - headerWidth);
		const anchor = pixelsToTime(timelineTracksDiv.scrollLeft + offset, view.zoom);
		void zoomAt(timelineTracksDiv, view, view.zoom * Math.pow(1.25, direction), anchor, offset);
	}

	onMount(() => {
		/** Libère la piste avant les gestes des autres panneaux.
		 * @param {PointerEvent} event Appui dans la fenêtre.
		 * @returns {void}
		 */
		function clearHeader(event: PointerEvent): void {
			if (!selectedLane || !(event.target instanceof Element)) return;
			if (event.target.closest('.track-left-part.selected, .context-menu')) return;
			selectedLane = '';
		}
		window.addEventListener('pointerdown', clearHeader, true);
		// Restitue le scroll
		if (timelineTracksDiv) {
			tracksViewportWidth = timelineTracksDiv.clientWidth;
			const left = view.scrollX;
			const saved = memory;
			void tick().then(() => {
				if (!timelineTracksDiv) return;
				if (!exporting) {
					timelineTracksDiv.scrollLeft = left;
					syncScroll();
				}
				tracksViewport?.querySelectorAll<HTMLElement>('[data-pane]').forEach((pane) => {
					const key = pane.dataset.pane!;
					// En portrait, garder V1 et A1 visibles même avec plusieurs pistes audio.
					if (mediaLayout && key === 'picture') {
						const audio = pane.querySelector<HTMLElement>('[data-kind="Audio"]');
						pane.scrollTop =
							saved.vertical.media ??
							(audio
								? audio.offsetTop + audio.offsetHeight - pane.clientHeight
								: pane.scrollHeight);
					} else pane.scrollTop = saved.vertical[studioScope ? 'studio' : key] ?? 0;
				});
			});
			tracksResizeObserver = new ResizeObserver((entries) => {
				const [entry] = entries;
				if (!entry) return;
				tracksViewportWidth = entry.contentRect.width;
			});
			tracksResizeObserver.observe(timelineTracksDiv);
		}

		// Au cas où il serait en false après un changement de taille de sous-titre
		globalState.getTimelineState.showCursor = true;

		globalState.getVideoPreviewState.scrollTimelineToCursor = scrollTimelineToCursor;

		return () => {
			window.removeEventListener('pointerdown', clearHeader, true);
			tracksResizeObserver?.disconnect();
			tracksResizeObserver = null;
		};
	});

	$effect(() => {
		const scrollX = view.scrollX;
		const range = timelineRanges(
			scrollX,
			tracksViewportWidth,
			headerWidth,
			view.zoom,
			exportRange ? pixelsToTime(timelineWidth, view.zoom, headerWidth) : totalDuration.ms
		);
		thumbnailRangeStartMs = range.start;
		thumbnailRangeEndMs = range.end;
		visibleRangeStartMs = range.first;
		visibleRangeEndMs = range.last;
	});

	$effect(() => {
		// Une écoute ou un déplacement ne constitue pas une validation de la récitation.
		if (
			exporting ||
			project.projectEditorState.currentTab === ProjectEditorTabs.Export ||
			globalState.currentProject?.kind === 'recitation'
		)
			return;
		// Le retour d’un aperçu ne valide pas le segment écouté.
		if (memory.preview?.playing) {
			memory.preview.playing = project.projectEditorState.videoPreview.isPlaying;
			memory.preview.cursor = timelineState().cursorPosition;
			return;
		}
		if (memory.preview?.cursor === timelineState().cursorPosition) return;
		memory.preview = undefined;
		const clipUnderCursor = globalState.getSubtitleTrack?.getCurrentClip(
			timelineState().cursorPosition
		);
		if (
			globalState.getSubtitleTrack.isLocked() ||
			!(isTimedSubtitle(clipUnderCursor) || clipUnderCursor instanceof PredefinedSubtitleClip)
		) {
			return;
		}

		// La lecture d'un avertissement ne change pas la source des analyses en attente.
		ProjectHistoryManager.ignore(() => markClipAsVerified(clipUnderCursor));
	});

	// Seul le repère visuel glisse entre deux mesures du lecteur. Les éditions restent à l’heure exacte.
	const playhead = new Tween(0);
	let previousTime = 0;
	let previousSeek: number | undefined;
	$effect.pre(() => {
		const { cursorPosition, movePreviewTo } = timelineState();
		const delta = cursorPosition - previousTime;
		const smooth =
			!prefersReducedMotion.current &&
			project.projectEditorState.videoPreview.isPlaying &&
			previousSeek === movePreviewTo &&
			delta > 0 &&
			delta <= 200;
		previousTime = cursorPosition;
		previousSeek = movePreviewTo;
		void playhead.set(cursorPosition, { duration: smooth ? 32 : 0 });
	});
	const cursorPixelPosition = $derived(position(playhead.current));
	const selectionRange = $derived(
		display.touchControls ? editableSelectionRange(project, selectedClipIds()) : null
	);
	const canDelete = $derived.by(() => {
		if (!display.compact || exporting) return false;
		const transition = inspectedTransition();
		if (transition) return transitionsEnabled && !transition.track.locked;
		const selection = timelineAssetSelection.current;
		if (selection?.project !== project) return false;
		if (selection.animation) {
			const { source, rangeIndex } = selection.animation;
			return animationClips.some(
				(clip) => clip.animation === source && clip.rangeIndex === rangeIndex && !clip.locked
			);
		}
		return !!selectionRange && !(mediaLayout && selection.trackType === TrackType.Subtitle);
	});
	const canCenter = $derived(
		Math.abs(
			Math.max(0, cursorPixelPosition - (tracksViewportWidth + headerWidth) / 2) - view.scrollX
		) > 1
	);
	let lastPlaybackScroll: number | undefined;

	$effect(() => {
		if (
			!timelineTracksDiv ||
			exportRange?.dragging ||
			!globalState.currentProject?.projectEditorState.videoPreview.isPlaying
		) {
			lastPlaybackScroll = undefined;
			return;
		}

		const left = cursorPixelPosition - (tracksViewportWidth + headerWidth) / 2;
		// Un défilement manuel suspend le suivi jusqu'à la reprise ou au recentrage explicite.
		if (
			lastPlaybackScroll !== undefined &&
			Math.abs(timelineTracksDiv.scrollLeft - lastPlaybackScroll) > 1
		)
			return;
		timelineTracksDiv.scrollLeft = left;
		lastPlaybackScroll = timelineTracksDiv.scrollLeft;
	});

	/**
	 * Centre les pistes sans déplacer le curseur.
	 * @param {number} [time] Position du clip ajouté, sinon position du curseur.
	 * @returns {void}
	 */
	function scrollTimelineToCursor(time?: number): void {
		if (!timelineTracksDiv) return;
		lastPlaybackScroll = undefined;
		timelineTracksDiv.scrollLeft =
			(time === undefined ? cursorPixelPosition : position(time)) -
			(timelineTracksDiv.clientWidth + headerWidth) / 2;
	}

	// Fonction pour déterminer l'intervalle d'affichage des timestamps selon le zoom
	function getTimestampInterval(zoom: number): number {
		if (zoom >= 50) return 1; // Chaque seconde
		if (zoom >= 30) return 2; // Toutes les 2 secondes
		if (zoom >= 20) return 5; // Toutes les 5 secondes
		if (zoom >= 10) return 10; // Toutes les 10 secondes
		if (zoom >= 5) return 15; // Toutes les 15 secondes
		if (zoom >= 2) return 30; // Toutes les 30 secondes
		return 60 * Math.max(1, Math.ceil(1 / zoom));
	}

	// Fonction pour determiner si on doit afficher un timestamp a cette position
	function shouldShowTimestamp(secondIndex: number, zoom: number): boolean {
		const interval = getTimestampInterval(zoom);
		return secondIndex % interval === 0;
	}

	/**
	 * Déplace le curseur depuis la règle ou les pistes.
	 * @param {MouseEvent} event Point de visée dans la fenêtre.
	 * @param {boolean} [dragging] Déplacement continu du curseur.
	 * @returns {void}
	 */
	function seek(event: MouseEvent, dragging = false): void {
		if (draft || !timelineTracksDiv || !(event.target instanceof Element)) return;
		if (
			event.target.closest(
				'.track-left-part, .ruler-header-spacer, button, input, .material-icons, [data-timeline-selectable-clip], .timeline-grip, [data-transition-outgoing]'
			)
		)
			return;
		const x = event.clientX - timelineTracksDiv.getBoundingClientRect().left;
		if (x < headerWidth) return;
		if (!exporting && !dragging) dismissClipSelection(project);
		const state = timelineState();
		state.cursorPosition = Math.max(
			1,
			Math.min(
				exportRange?.duration ?? totalDuration.ms,
				pixelsToTime(x + timelineTracksDiv.scrollLeft, view.zoom, headerWidth)
			)
		);
		state.movePreviewTo = state.cursorPosition;
		state.wasCursorDragged = dragging;
	}

	/**
	 * Aligne la règle et les clips sur la barre des pistes, seule source du défilement horizontal.
	 * @returns {void}
	 */
	function syncScroll(): void {
		if (!timelineTracksDiv?.isConnected) return;
		const left = timelineTracksDiv.scrollLeft;
		if (timelineDiv) timelineDiv.scrollLeft = left;
		tracksViewport?.querySelectorAll('[data-pane]').forEach((pane) => (pane.scrollLeft = left));
		view.scrollX = left;
		if (exporting && pendingScroll !== undefined && Math.abs(left - pendingScroll) > 0.5) {
			framing.remember();
			panning = true;
			pendingScroll = left;
		}
	}

	/**
	 * Vérifie si une action timeline est déclenchée par l'événement de molette.
	 * @param {keyof Settings['shortcuts']['TIMELINE']} action Action timeline à tester.
	 * @param {WheelEvent} event Événement de molette courant.
	 * @returns {boolean} `true` si au moins une option enregistrée correspond.
	 */
	function isTimelineWheelAction(
		action: keyof Settings['shortcuts']['TIMELINE'],
		event: WheelEvent
	): boolean {
		const shortcuts = globalState.settings?.shortcuts.TIMELINE[action].keys ?? [];
		return matchesKey(shortcuts, event);
	}

	function handleMouseWheelWheeling(event: WheelEvent) {
		if (exportRange?.dragging) {
			event.preventDefault();
			return;
		}
		if (event.defaultPrevented || (!event.deltaX && !event.deltaY)) return;
		const delta = event.deltaY || event.deltaX;
		if (
			(!event.ctrlKey &&
				!event.altKey &&
				!event.metaKey &&
				!event.shiftKey &&
				Math.abs(event.deltaX) > Math.abs(event.deltaY)) ||
			isTimelineWheelAction('HORIZONTAL_SCROLL', event)
		) {
			if (!timelineTracksDiv) return;

			event.preventDefault();
			const left = timelineTracksDiv.scrollLeft;
			timelineTracksDiv.scrollLeft += event.deltaX || event.deltaY;
			if (timelineTracksDiv.scrollLeft !== left) framing.remember();
			return;
		}

		if (isTimelineWheelAction('ZOOM', event)) {
			event.preventDefault();
			adjustTimelineZoom(delta > 0 ? -1 : 1, event.clientX);

			return;
		}

		if (
			isTimelineWheelAction('FRAME_BY_FRAME_SCROLL', event) &&
			!globalState.getVideoPreviewState.isPlaying
		) {
			event.preventDefault();
			const direction = delta > 0 ? 1 : -1;
			moveCursorByFrame(direction);

			return;
		}

		if (!isTimelineWheelAction('VERTICAL_SCROLL', event)) return;

		event.preventDefault();
		const pane = exporting
			? Array.from(tracksViewport?.querySelectorAll('[data-pane]') ?? []).find((el) => {
					const { top, bottom } = el.getBoundingClientRect();
					return event.clientY >= top && event.clientY < bottom;
				})
			: event.target instanceof Element
				? event.target.closest('[data-pane]')
				: null;
		if (pane) pane.scrollTop += delta;
	}
	/** Ne branche aucun écouteur de montage dans la vue d'export.
	 * @param {HTMLElement} node Surface des pistes.
	 * @param {Parameters<typeof timelinePlacement>[1]} options Contrôleur de montage.
	 * @returns {ReturnType<typeof timelinePlacement>|undefined} Nettoyage des gestes.
	 */
	function placement(node: HTMLElement, options: Parameters<typeof timelinePlacement>[1]) {
		if (!exporting) return timelinePlacement(node, options);
	}
</script>

{#snippet timelineMarker(time: number, name: string, start = false)}
	<button
		class="timeline-marker"
		class:subtitle-start={start}
		class:overwrite={start && subtitleOverwriteCount() > 0}
		title={name}
		aria-label={name}
		style:left={position(time) + 'px'}
		onpointerdown={(event) => {
			if (!start || event.button !== 0 || !event.isPrimary) return;
			event.stopPropagation();
			const initial = time;
			const origin = event.clientX + view.scrollX - position(initial);
			scrub(event, {
				label: 'move subtitle start marker',
				keepCursor: true,
				move: (point) => {
					const { scrollX, zoom } = timelineState();
					const next = pixelsToTime(point.clientX + scrollX - origin, zoom, headerWidth);
					markSubtitleStart(Math.max(0, Math.min(totalDuration.ms, next)));
				}
			});
		}}
		onclick={() => {
			timelineState().movePreviewTo = timelineState().cursorPosition = time;
		}}
	></button>
{/snippet}

{#snippet headerResize()}
	{#if !compact}
		<button
			class="header-resize touch-none"
			type="button"
			onkeydown={(event) => event.stopPropagation()}
			aria-label={$labels.tracks()}
			onpointerdown={(e) => {
				if (e.button !== 0 || !e.isPrimary) return;
				e.stopPropagation();
				e.currentTarget.setPointerCapture(e.pointerId);
				const start = trackHeaderWidth;
				const previous = layout.timelineHeaderWidth;
				sizeHeader(e, {
					keepCursor: true,
					move: (point) => {
						layout.timelineHeaderWidth = Math.round(
							Math.max(150, Math.min(maxHeader, start + point.clientX - e.clientX))
						);
					},
					cancel: () => {
						layout.timelineHeaderWidth = previous;
					},
					end: () => void Settings.save()
				});
			}}
			ondblclick={() => {
				layout.timelineHeaderWidth = DEFAULT_PROJECT_EDITOR_LAYOUT.timelineHeaderWidth;
				void Settings.save();
			}}
		></button>
	{/if}
{/snippet}

{#snippet deleteSelection()}
	{#if canDelete}
		<button
			type="button"
			class="flex size-9 shrink-0 items-center justify-center rounded-lg danger-color active:bg-[var(--active-surface)]"
			data-command="DELETE_SELECTION"
			title={$LL.common.delete()}
			aria-label={$LL.common.delete()}
			onclick={() => editTimelineAsset('delete')}><Icon name="Trash2" size={18} /></button
		>
	{/if}
{/snippet}

{#snippet zoomControls()}
	<div class="zoom" class:video-zoom={display.compact && !!openMedia}>
		<button
			disabled={view.zoom <= framing.minimum}
			title={$LL.editor.zoomOut()}
			onclick={() => adjustTimelineZoom(-1)}><Icon name="Minus" size={16} /></button
		>
		{#if !display.compact}
			<input
				aria-label={$LL.editor.zoomIn()}
				type="range"
				min={Math.log(framing.minimum)}
				max={Math.log(100)}
				step=".01"
				value={Math.log(view.zoom)}
				oninput={(event) =>
					adjustTimelineZoom(
						(event.currentTarget.valueAsNumber - Math.log(view.zoom)) / Math.log(1.25)
					)}
			/>
		{/if}
		<button
			disabled={view.zoom >= 100}
			title={$LL.editor.zoomIn()}
			onclick={() => adjustTimelineZoom(1)}><Icon name="Plus" size={16} /></button
		>
	</div>
{/snippet}
<section dir="ltr" class="relative overflow-hidden min-w-0 timeline-section h-full flex-1 min-h-0">
	{#if dragPoint && transitionUi.drag && !transitionDraft}
		<div
			class="pointer-events-none fixed z-[1300] rounded-md border border-color bg-primary px-2 py-1 text-xs text-primary"
			style:left={dragPoint.clientX + 12 + 'px'}
			style:top={dragPoint.clientY + 12 + 'px'}
		>
			{transitionUi.drag.name ?? $transitionLabels.effects[transitionUi.drag.effect]()}
		</div>
	{/if}
	{#if transitionUi.drag && transitionDropError}
		<div
			class="pointer-events-none absolute start-2 top-10 z-30 rounded-md border border-color bg-primary px-2 py-1 text-xs text-primary"
			role="status"
		>
			{$transitionLabels[transitionDropError]()}
		</div>
	{/if}
	<div
		use:placement={() => ({
			holdMedia,
			header: headerWidth,
			snap,
			tools,
			draft: (value) => (draft = value),
			reveal: (id) => void reveal(String(id)),
			clear: () => (selectedLane = '')
		})}
		use:timelineGestures={() => ({
			tracks: timelineTracksDiv,
			view,
			header: headerWidth
		})}
		class="timeline-container select-none"
		class:invalid={draft !== null && !draft.plan}
		class:compact
		class:android={isAndroid && !exporting}
		class:webkit={isIOS || import.meta.env.TAURI_ENV_PLATFORM === 'linux'}
		class:touch={display.touchControls}
		class:pin-links={pinned}
		style:--export-grip={exportGrip + 'px'}
		style:--timeline-header={headerWidth + 'px'}
		onwheel={desktopShortcuts ? handleMouseWheelWheeling : undefined}
	>
		{#snippet navigation()}
			<TimelineNavigation
				bind:more={navigationMenu}
				narrow={!display.compact && tracksViewportWidth > 0 && tracksViewportWidth < 760}
				{canCenter}
				{selectionRange}
				{deleteSelection}
				{studioScope}
				{openLibrary}
				{openMedia}
				{mediaOpen}
				zoomControls={display.touchControls ? undefined : zoomControls}
				bind:showWords
				bind:showVerses
				bind:pinned
				bind:snap
				add={addTrack}
				{mediaLayout}
				center={() => scrollTimelineToCursor()}
				{transitionsEnabled}
			/>
		{/snippet}
		{#if exporting}
			<div class="range-tools">
				{@render rangeActions?.()}
				<button
					class="fit"
					title={$LL.export.desk.fitAll()}
					aria-label={$LL.export.desk.fitAll()}
					aria-pressed={!framing.manual}
					onclick={() => framing.fit(true)}
					><Icon name="Maximize" size={16} />{#if !display.compact}<span
							>{$LL.export.desk.fitAll()}</span
						>{/if}</button
				>
				{@render zoomControls()}
			</div>
		{:else if display.touchControls && !studioScope}
			<TimelineToolbar
				openNavigation={(e) => navigationMenu?.show(e)}
				{subtitleActions}
				moreNavigation={subtitleActions ? navigation : undefined}
				tracks={timelineTracksDiv}
				{canCenter}
				{selectionRange}
				{deleteSelection}
				{tools}
				{mediaLayout}
				{mediaOpen}
				{openMedia}
				{openInspector}
				bind:snap>{@render zoomControls()}</TimelineToolbar
			>
		{/if}
		{#if !exporting && !subtitleActions}{@render navigation()}{/if}
		<!-- Timeline Header -->
		<div
			class="timeline-ruler"
			class:expanded={ruler}
			bind:this={timelineDiv}
			style:width={tracksViewportWidth + 'px'}
		>
			<div
				class="ruler-content touch-none"
				style:--tick={(getTimestampInterval(view.zoom) * view.zoom) / 10 + 'px'}
				onpointerdown={(event) => {
					if (
						event.pointerType !== 'touch' ||
						(event.target instanceof Element && event.target.closest('.ruler-header-spacer'))
					)
						return;
					scrub(event, {
						keepCursor: true,
						move: (point) => seek(point, true),
						end: () => {
							timelineState().wasCursorDragged = false;
						}
					});
				}}
				style="width: {timelineWidth}px;"
				onclick={(event) => seek(event)}
				onmousemove={(event) =>
					event.buttons === 1 && timelineState().showCursor && seek(event, true)}
				role="button"
				data-shortcut-surface
				tabindex="0"
			>
				<!-- Header spacer for alignment -->
				<div class="ruler-header-spacer">
					{@render headerResize()}
					<div class="track-count">
						<span class="material-icons-outlined">layers</span>{#if !compact}{$labels.tracks()} ({lanes.length}){/if}
					</div>
				</div>

				{#if ruler}
					<VerseRuler
						items={subtitlePlacements ?? timeline.getSubtitleTrack().clips}
						{visibleRangeStartMs}
						{visibleRangeEndMs}
						{position}
					/>
				{/if}
				<!-- Time markers -->
				{#each visibleSeconds as i (i)}
					{#if shouldShowTimestamp(i, view.zoom)}
						<div
							class="time-marker"
							class:first={i === 0}
							class:major={getTimestampInterval(view.zoom) >= 10 &&
								i % (getTimestampInterval(view.zoom) * 2) === 0}
							style="left: {position(timelineSecondsToMs(i))}px;"
						>
							<div class="time-label z-5">
								{new Duration(timelineSecondsToMs(i)).getFormattedTime(false)}
							</div>
							<div class="time-tick"></div>
						</div>
					{/if}
				{/each}

				{#if !exporting}<TimelineKeyframeMarkers
						times={globalState.getAllStyleKeyframeTimes()}
						zoom={view.zoom}
						offset={headerWidth}
					/>

					{#each timeline.markers as marker (marker.time)}
						{@render timelineMarker(marker.time, marker.name)}
					{/each}
					{#if markedStart !== null}
						{@render timelineMarker(
							markedStart,
							$LL.settings.shortcutAction.MARK_SUBTITLE_START(),
							true
						)}
					{/if}
				{/if}<!-- Playhead cursor in ruler -->
				<div
					class="playhead-ruler"
					style:transform={`translateX(${cursorPixelPosition}px)`}
					style:opacity={timelineState().showCursor ? 1 : 0}
				>
					<div class="playhead-handle"></div>
				</div>
			</div>
		</div>

		<!-- Timeline Tracks Area -->
		<div
			class="timeline-tracks"
			onclickcapture={(event) => {
				if (!display.touchControls || !(event.target instanceof Element)) return;
				const icon = event.target.closest('.timeline-quick-merge-button')?.querySelector('span');
				if (!icon) return;
				// Garder le pictogramme de l’action effectuée avant que le bouton propose l’inverse.
				clearTimeout(Number(icon.dataset.timer));
				icon.dataset.feedback = icon.textContent ?? '';
				icon.dataset.timer = String(
					window.setTimeout(() => {
						delete icon.dataset.feedback;
						delete icon.dataset.timer;
					}, 500)
				);
			}}
			onpointerdowncapture={(event) => {
				if (
					exporting &&
					!(event.target as Element).closest('[data-edge]') &&
					(event.pointerType === 'touch' || event.target === timelineTracksDiv)
				)
					pendingScroll = event.currentTarget.scrollLeft;
			}}
			onpointerupcapture={() => (pendingScroll = undefined)}
			ontouchmove={() => {
				if (exporting && !exportRange?.dragging && timelineTracksDiv)
					pendingScroll ??= timelineTracksDiv.scrollLeft;
			}}
			ontouchcancel={() => (pendingScroll = undefined)}
			ontouchend={() => {
				pendingScroll = undefined;
			}}
			onscroll={syncScroll}
			onscrollend={(event) => {
				// L'inertie native peut continuer après la fin des contacts.
				if (panning && event.currentTarget.isConnected && framing.manual) framing.remember();
				panning = false;
			}}
			id="timeline"
			data-selected-lane={selectedLane}
			bind:this={timelineTracksDiv}
			style:--timeline-width={timelineWidth + 'px'}
		>
			<div
				class="tracks-viewport"
				bind:this={tracksViewport}
				bind:clientHeight={paneHeight}
				style:grid-template-rows={isMobile || studioScope
					? 'minmax(0, 1fr)'
					: 'minmax(32px,' + (1 - audioFraction) + 'fr) 3px minmax(28px,' + audioFraction + 'fr)'}
				style:width={tracksViewportWidth + 'px'}
			>
				{#if showRecitationImport}
					<div
						class="pointer-events-none absolute inset-y-0 right-0 left-(--timeline-header) z-20 grid place-items-center"
					>
						<button
							class="recitation-import pointer-events-auto flex w-56 max-w-[80%] flex-col items-center gap-1.5 rounded-xl border border-dashed px-3 py-3 text-sm font-semibold text-accent"
							onclick={() => openMedia?.()}
						>
							<Icon name="Upload" size={21} />
							{$LL.editor.importRecitation()}
						</button>
					</div>
				{/if}
				{@render headerResize()}
				{#if rangeOverlay}<div class="range-overlay">
						{@render rangeOverlay(view.zoom, view.scrollX)}
					</div>{/if}
				{#each panes as pane, i (pane.name)}
					{#if i}
						<button
							class="divider touch-none"
							aria-label={$labels.tracks()}
							ondblclick={() => (audioShare = undefined)}
							onpointerdown={(e) => {
								if (e.button !== 0 || !e.isPrimary) return;
								e.currentTarget.setPointerCapture(e.pointerId);
								const initial = e.currentTarget.nextElementSibling!.getBoundingClientRect().height;
								divider(e, {
									keepCursor: true,
									vertical: true,
									cancel: () => (audioShare = initial / (paneHeight - 3)),
									move: (point) =>
										(audioShare = Math.max(
											0,
											Math.min(1, (initial + e.clientY - point.clientY) / (paneHeight - 3))
										))
								});
							}}
						></button>
					{/if}
					<div
						class="pane"
						data-pane={pane.name}
						onscroll={(e) => {
							// Un dernier événement peut arriver après le changement d'onglet.
							if (!e.currentTarget.isConnected) return;
							const key = studioScope
								? 'studio'
								: mediaLayout && pane.name === 'picture'
									? 'media'
									: pane.name;
							memory.vertical[key] = e.currentTarget.scrollTop;
							if (timelineTracksDiv && e.currentTarget.scrollLeft !== timelineTracksDiv.scrollLeft)
								e.currentTarget.scrollLeft = timelineTracksDiv.scrollLeft;
						}}
					>
						<div
							class="tracks-content"
							onpointerdown={exportRange?.begin}
							onclick={(event) => (exportRange ? exportRange.seek(event) : seek(event))}
							onmousemove={(event) =>
								!exporting &&
								event.buttons === 1 &&
								timelineState().showCursor &&
								seek(event, true)}
							role="button"
							data-shortcut-surface
							tabindex="0"
						>
							<!-- Background grid -->
							<div class="timeline-grid">
								{#each visibleSeconds as i (i)}
									<div
										class="grid-line"
										class:major={shouldShowTimestamp(i, view.zoom)}
										style="left: {position(timelineSecondsToMs(i))}px;"
									></div>
								{/each}
							</div>

							<!-- Track lanes -->
							{#each pane.rows as lane, laneIndex (lane.key)}
								{@const track = lane.track}
								{@const nextEdition = pane.rows[laneIndex + 1]?.edition?.name}
								{@const resizable = laneIndex < pane.rows.length - 1}
								{@const height = lane.flags.collapsed
									? 26
									: hasWordMarkers && !lane.edition && track.type === TrackType.Subtitle
										? Math.max(rowHeight, 52)
										: track.type === TrackType.Audio
											? Math.max(40, rowHeight)
											: rowHeight}
								{@const projected = draft?.plan?.clips.get(track)}
								{@const preview =
									track.type === TrackType.Subtitle
										? subtitlePreview
										: projected
											? lanePreview(track, projected)
											: undefined}
								{@const animations = track === animationTrack}
								{@const provisional = !animations && !timeline.tracks.includes(track)}
								<div
									class="lane"
									inert={exporting}
									class:resizable
									class:emptyVideo={isAndroid &&
										(openMedia || subtitleActions) &&
										track.type === TrackType.Video &&
										!track.clips.length &&
										!lane.flags.height &&
										!pane.rows[laneIndex - 1]?.flags.height}
									use:observeLane
									data-lane={lane.key}
									data-track-id={track.id}
									data-kind={animations ? 'Animations' : lane.edition ? 'translation' : track.type}
									data-provisional={provisional || undefined}
									class:provisional
									class:compatible={!lane.edition &&
										!lane.flags.locked &&
										(draft?.types.includes(track.type) ||
											(draggingText && track.type === TrackType.CustomClip))}
									class:target={draft?.plan?.targetTrack === track && !lane.edition}
									class:dim={lane.flags.hidden}
									class:locked={lane.edition ? lane.flags.locked || track.locked : track.isLocked()}
									onpointerdowncapture={(event) => {
										if (
											lane.edition &&
											event.target instanceof Element &&
											event.target.closest('[data-edit-clip]')
										)
											selectedLane = lane.key;
									}}
									style:--lane-color={lane.edition
										? laneIndex % 2
											? '#57cebf'
											: '#79bcdb'
										: track.type === TrackType.Audio
											? '#a78bfa'
											: track.type === TrackType.Video
												? '#53bf85'
												: track.type === TrackType.CustomClip
													? '#ebaf56'
													: '#58a6ff'}
									style:--grow={lane.flags.collapsed ? 0 : lane.flags.height || height}
									style:--row-height={(animations
										? Math.max(height, animationLayout.laneCount * (compact ? 36 : 24))
										: height) + 'px'}
								>
									<TrackHeader
										readOnly={exporting || animations}
										{lane}
										{resizable}
										{lanes}
										{compact}
										{provisional}
										{select}
										{onTrackSelect}
										selected={selectedLane === lane.key}
									/>
									<div class="lane-body">
										{#if track.type === TrackType.Subtitle && !lane.flags.collapsed}
											{@const previous = pane.rows[laneIndex - 1]}
											{@const next = pane.rows[laneIndex + 1]}
											{#each overwritten as range}
												<div
													class="overwrite-preview"
													class:first={previous?.track !== track || previous.flags.collapsed}
													class:last={next?.track !== track || next.flags.collapsed}
													style:left={position(range.startTime) + 'px'}
													style:width={timeToPixels(range.endTime - range.startTime, view.zoom) +
														'px'}
												></div>
											{/each}
										{/if}
										{#if !exporting && track.type === TrackType.Subtitle && !outside[lane.key] && !lane.flags.collapsed && !lane.flags.locked && !track.locked && !globalState.shared.wbwEdit.active}
											<MergeControls
												track={timeline.getSubtitleTrack()}
												target={lane.edition?.name ?? 'arabic'}
												visible={visibleSubtitles}
												replaced={preview?.replaced}
											/>
										{/if}
										{#if textDraft && (previewLane?.track ?? textDraft.track) === track}
											<div
												data-text-draft
												class="pointer-events-none absolute inset-y-1 z-40 truncate rounded border px-2 py-1 text-xs"
												style:left={position(textDraft.start) + 'px'}
												style:width={timeToPixels(3000, view.zoom) + 'px'}
												style:background="color-mix(in srgb, var(--lane-color) 45%, transparent)"
												style:border-color="var(--lane-color)"
											>
												{textDraft.template.name}
											</div>
										{/if}
										{#if transitionsEnabled && !lane.edition && !outside[lane.key] && transitionTrackKind(track)}
											<TimelineTransitionLane
												projected={draftTransitions?.get(track)}
												{beginTransitionDrag}
												{track}
												first={visibleRangeStartMs}
												last={visibleRangeEndMs}
												preview={transitionUi.drag && transitionDraft?.track === track
													? transitionDraft.plan
													: undefined}
											/>
										{/if}
										{#if overview && track.type === TrackType.Subtitle}
											{#if !outside[lane.key]}
												<svg
													class="overview"
													width="100%"
													height="100%"
													preserveAspectRatio="none"
													viewBox="0 0 {Math.max(1, timelineWidth)} 10"
												>
													<path d={overviewPath} />
												</svg>
											{/if}
										{:else if lane.edition}
											{#if !outside[lane.key]}<TranslationLane
													{track}
													edition={lane.edition}
													previousEdition={pane.rows[laneIndex - 1]?.edition?.name}
													joinedNotes={noteJoins.bottom}
													{nextEdition}
													visible={visibleSubtitles}
													replaced={preview?.replaced}
													projected={translationPreview}
													selected={selectedLane === lane.key}
													open={(id) => void openTranslation(lane, id)}
												/>{/if}
										{:else if !outside[lane.key] || track.type === TrackType.Subtitle}
											{#if !provisional}
												<TrackComponent
													animations={animations ? animationLayout : undefined}
													{noteJoins}
													{nextEdition}
													{visibleSubtitles}
													{showWords}
													{track}
													{visibleRangeStartMs}
													{visibleRangeEndMs}
													{thumbnailRangeStartMs}
													{thumbnailRangeEndMs}
													replacedClipIds={preview?.replaced}
												/>
											{/if}
											{#each preview?.changed ?? [] as placement (placement.id)}
												{#if placement.endTime >= visibleRangeStartMs && placement.startTime <= visibleRangeEndMs}
													<div
														class="projected"
														class:moving={draft?.plan?.movingIds.includes(placement.id)}
														style:left={position(placement.startTime) + 'px'}
														style:width={timeToPixels(
															placement.endTime - placement.startTime,
															view.zoom
														) + 'px'}
														inert
													>
														{#if placement.clip instanceof AssetClip}
															<ClipComponent
																clip={placement.clip}
																{track}
																clipIndex={-1}
																{placement}
																{thumbnailRangeStartMs}
																{thumbnailRangeEndMs}
															/>
														{:else if placement.clip instanceof CustomClip}
															<CustomClipComponent clip={placement.clip} {track} {noteJoins} />
														{:else if track.type === TrackType.Subtitle}
															{@const clip = placement.clip as
																| TimedSubtitle
																| PredefinedSubtitleClip}
															<SubtitleClipComponent
																{clip}
																{track}
																{placement}
																{showWords}
																{nextEdition}
															/>
														{/if}
													</div>
												{/if}
											{/each}
										{/if}
									</div>
								</div>
							{/each}
							{#if draft?.snap != null}
								<div class="snap-line" style:left={position(draft.snap) + 'px'}></div>
							{/if}
							<!-- Main playhead cursor -->
							<div
								class="playhead-cursor"
								id={i ? undefined : 'cursor'}
								style:transform={`translateX(${cursorPixelPosition}px)`}
								style:opacity={timelineState().showCursor ? 1 : 0}
							></div>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</div>
</section>

<style>
	@media (hover: none) {
		.timeline-container:not(.pin-links) :global(.timeline-quick-merge-button) {
			display: none;
		}
	}
	.timeline-container :global(.timeline-quick-merge-button) {
		position: absolute;
		z-index: 1;
		pointer-events: auto;
		transform: translateX(-50%);
		width: 20px;
		height: 18px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		cursor: pointer;
		opacity: 0;
		transition: opacity 120ms;
	}
	.pin-links :global(.timeline-quick-merge-button),
	.timeline-container :global(.timeline-quick-merge-button:is(.near, [aria-pressed='true'])) {
		opacity: 1;
	}
	.timeline-container :global(.timeline-quick-merge-button span) {
		display: grid;
		place-items: center;
		width: var(--link-width, 2px);
		height: 10px;
		border-radius: 5px;
		background: var(--link-color, #dcecffb3);
		overflow: hidden;
		color: transparent;
		font-size: 15px !important;
		pointer-events: none;
		transition:
			width 140ms ease-out,
			height 140ms ease-out,
			color 100ms;
	}
	.timeline-container :global(.timeline-quick-merge-button[aria-pressed='true']) {
		--link-width: 4px;
		--link-color: #78dccc;
	}
	.touch :global(.timeline-quick-merge-button) {
		width: 28px;
	}
	.timeline-container:not(.touch) :global(.timeline-quick-merge-button:hover),
	.timeline-container :global(.timeline-quick-merge-button:is(.approach, :focus-visible, :active)) {
		opacity: 1;
		z-index: 2;
	}
	.timeline-container
		:global(.timeline-quick-merge-button:not(.word-link)[aria-pressed='true'] span),
	.touch :global(.timeline-quick-merge-button span[data-feedback]),
	.timeline-container:not(.touch) :global(.timeline-quick-merge-button:hover span),
	.timeline-container
		:global(.timeline-quick-merge-button:is(.approach, :focus-visible, :active) span) {
		width: 20px;
		height: 18px;
		color: #19354b;
		background: var(--link-color, #dcecff);
	}
	.touch :global(.timeline-quick-merge-button:not(.word-link)) {
		width: 34px;
		height: 24px;
	}
	.pin-links :global(.timeline-quick-merge-button:not(.word-link) span) {
		width: min(100%, 20px);
		height: 18px;
		color: #19354b;
		background: var(--link-color, #dcecff);
	}
	.touch.pin-links :global(.timeline-quick-merge-button:not(.word-link) span) {
		width: min(100%, 22px);
		height: 16px;
	}
	.touch :global(.timeline-quick-merge-button span[data-feedback]) {
		font-size: 0 !important;
	}
	.touch :global(.timeline-quick-merge-button span[data-feedback]::before) {
		content: attr(data-feedback);
		font-size: 16px;
	}
	.range-overlay {
		position: absolute;
		inset: 0 0 0 var(--timeline-header);
		pointer-events: none;
		clip-path: inset(0 0 0 calc(-1 * var(--export-grip)));
		z-index: 27;
	}
	@container tracks (width < 620px) {
		.range-tools :global(button span) {
			display: none;
		}
		.zoom input {
			max-width: 66px;
		}
	}
	.range-tools {
		display: flex;
		align-items: center;
		height: 46px;
		padding: 0 10px;
		gap: 8px;
		background: var(--bg-secondary);
		color: var(--text-secondary);
	}
	@media (width<64rem) {
		.range-tools {
			height: var(--toolbar-height, 44px);
		}
	}
	.fit {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		min-width: 32px;
		padding-inline: 6px;
		justify-content: center;
		border-radius: var(--ui-radius);
		font-size: var(--ui-label);
	}
	.fit:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.fit[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.timeline-section {
		height: 100%;
	}
	.overview {
		position: absolute;
		inset: 0;
		fill: var(--lane-color);
		opacity: 0.62;
	}

	.header-resize {
		position: absolute;
		inset-block: 0;
		left: calc(var(--timeline-header) - var(--export-grip) - 8px);
		width: 8px;
		z-index: 27;
		cursor: col-resize !important;
	}
	.header-resize:hover,
	.header-resize:active,
	.header-resize:focus-visible {
		border-right: 1px solid var(--accent-primary);
	}
	.timeline-ruler.expanded {
		height: 45px;
	}
	.expanded .time-marker {
		height: 23px;
	}
	.lane :global(.caption) {
		inset-block: 2px;
		--fill: var(--timeline-subtitle-clip-color);
		background: var(--fill);
		color: #eff6ff;
		border: 1px solid color-mix(in srgb, var(--lane-color) 54%, var(--fill));
		border-radius: 5px;
	}
	.lane[data-kind='translation'] :global(.caption) {
		--fill: #174540;
	}
	.lane :global(.caption:hover) {
		background: color-mix(in srgb, var(--fill), white 10%);
		border-color: var(--lane-color);
	}
	.lane :global(.caption.active),
	.lane :global(.caption[data-active-item]) {
		box-shadow: inset 0 0 0 2px #cceaff;
		background: color-mix(in srgb, var(--fill), #85bdff 22%);
	}
	.lane :global(.joined-top) {
		top: 0;
		border-top-width: 0;
		border-top-left-radius: 0;
		border-top-right-radius: 0;
	}
	.lane :global(.joined-bottom) {
		/* Recouvre le séparateur de piste uniquement sous le segment traduit. */
		bottom: -1px;
		border-bottom-width: 0;
		border-bottom-left-radius: 0;
		border-bottom-right-radius: 0;
	}
	.lane :global(.caption.joined-left) {
		border-left-color: transparent;
		border-top-left-radius: 0;
		border-bottom-left-radius: 0;
	}
	.lane :global(.caption.joined-right) {
		border-right-color: transparent;
		border-top-right-radius: 0;
		border-bottom-right-radius: 0;
	}
	.lane :global(.caption p.arabic) {
		color: inherit;
	}
	.locked .lane-body {
		filter: saturate(0.55);
	}

	.timeline-container {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--timeline-bg-primary);
		border-top: 1px solid var(--border-color);
		position: relative;
	}

	:global(.timeline-row) .timeline-container {
		border-top: 0;
	}

	.touch .timeline-ruler {
		height: max(27px, calc(36px * var(--density, 0.74)));
		flex-shrink: 0;
	}

	.compact .time-marker.first .time-label {
		transform: none;
		padding-left: 4px;
	}
	.time-label {
		font-size: 11px;
	}
	.timeline-tracks {
		touch-action: pan-x pan-y;
		overscroll-behavior: contain;
	}
	.android .lane.emptyVideo {
		flex-grow: 0;
	}
	.android :global([data-edit-clip].touch-none),
	.android :global([data-overlay-clip].touch-none) {
		touch-action: pan-x pan-y;
	}
	.android :global([data-edit-clip]:not([data-active-item], .caption.active) .timeline-grip),
	.android :global([data-overlay-clip]:not([data-active-item]) .timeline-grip) {
		display: none;
	}
	.android :global([data-held-clip]) {
		outline: 2px solid var(--accent-primary);
		outline-offset: -2px;
		filter: brightness(1.25);
	}
	.touch :global(.timeline-grip) {
		width: 20px;
		max-width: 32%;
		display: grid;
		place-items: center;
	}
	.touch :global(.timeline-grip)::after {
		content: '';
		height: 45%;
		width: 3px;
		border-radius: 4px;
		background: rgb(255 255 255 / 55%);
		box-shadow: 0 0 2px #0008;
	}
	:global(.timeline-media-preview) {
		position: fixed;
		inset: 0 auto auto 0;
		z-index: 1201;
		pointer-events: none;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		box-shadow: 0 4px 14px #0006;
	}
	.invalid .pane,
	.invalid .tracks-content {
		cursor: not-allowed;
	}
	/* Timeline Ruler */
	.timeline-ruler {
		height: 29px;
		background: var(--timeline-ruler-bg);
		border-bottom: 1px solid var(--timeline-track-border);
		overflow: hidden;
		position: relative;
		z-index: 10;
	}

	.ruler-content::after {
		content: '';
		position: absolute;
		inset: auto 0 0 var(--timeline-header);
		height: 5px;
		pointer-events: none;
		background: repeating-linear-gradient(90deg, #475566 0 1px, transparent 1px var(--tick));
	}
	.ruler-content:focus-visible,
	.tracks-content:focus-visible {
		outline: none;
	}
	.ruler-content {
		height: 100%;
		position: relative;
		min-width: 100%;
		cursor: crosshair;
	}

	.ruler-header-spacer {
		position: sticky;
		left: 0;
		width: var(--timeline-header);
		height: 100%;
		background: var(--timeline-ruler-bg);
		border-right: 1px solid var(--timeline-track-border);
		z-index: 22;
		pointer-events: auto;
		cursor: default;
	}

	.track-count {
		display: flex;
		align-items: center;
		height: 100%;
		padding-inline: 10px;
		gap: 6px;
		color: var(--text-thirdly);
		font-size: 12px;
	}
	.compact .track-count {
		justify-content: center;
	}
	.track-count span {
		font-size: 16px;
	}
	.zoom {
		display: flex;
		align-items: center;
		flex: none;
		margin-left: auto;
		padding-inline: 5px;
	}
	.zoom input {
		width: clamp(65px, 6.1vw, 122px);
		height: 3px;
		appearance: none;
		background: #485667;
		border-radius: 4px;
		cursor: pointer;
		accent-color: var(--accent-primary);
	}
	.zoom input::-webkit-slider-thumb {
		appearance: none;
		background: var(--accent-primary);
		width: 12px;
		height: 12px;
		border-radius: 50%;
	}
	.zoom button {
		width: 31px;
		height: 30px;
		display: grid;
		place-items: center;
		color: var(--text-secondary);
	}
	.zoom button:hover {
		background: var(--bg-accent);
	}
	@media (width<64rem) {
		.zoom button {
			width: clamp(29px, 9vw, 37px);
			height: 38px;
		}
	}
	.video-zoom {
		padding-inline: 3px;
		border-left: 1px solid var(--border-color);
	}
	.time-marker {
		position: absolute;
		top: 0;
		height: 100%;
		pointer-events: none;
	}

	.time-marker.first .time-label {
		transform: none;
		padding-left: 4px;
	}
	.time-label {
		position: absolute;
		top: 2px;
		left: 0;
		transform: translateX(-50%);
		font-size: 10px;
		font-weight: 500;
		color: var(--timeline-timestamp);
		font-family: 'JetBrains Mono', 'SF Mono', 'Monaco', 'Cascadia Code', monospace;
		text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
		white-space: nowrap;
	}

	.time-marker.major .time-label {
		color: var(--timeline-timestamp-major);
		font-weight: 600;
		font-size: 11px;
	}

	.time-tick {
		position: absolute;
		bottom: 0;
		left: 0;
		width: 1px;
		height: 6px;
		background: var(--timeline-grid-minor);
		transform: translateX(-50%);
	}

	.time-marker.major .time-tick {
		height: 12px;
		width: 2px;
		background: var(--timeline-grid-major);
		box-shadow: 0 0 4px rgba(88, 166, 255, 0.3);
	}

	/* Playhead in ruler */
	.playhead-ruler {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--timeline-cursor);

		z-index: 20;
		pointer-events: none;
	}

	.playhead-handle {
		position: absolute;
		top: 0;
		left: -6px;
		width: 13px;
		height: 15px;
		background: var(--timeline-cursor);
		clip-path: polygon(0 0, 100% 0, 100% 65%, 50% 100%, 0 65%);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
	}

	/* Timeline Tracks */
	.timeline-tracks {
		flex: 1;
		display: grid;
		grid-template-columns: max(100%, var(--timeline-width));
		grid-template-rows: minmax(0, 1fr);
		min-height: 0;
		overflow-x: auto;
		overflow-y: hidden;
		background: var(--timeline-bg-primary);
	}

	/* Le contenu reste fixe entre le déplacement de la barre et le rendu des nouveaux clips. */
	.tracks-viewport {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		position: sticky;
		left: 0;
		overflow: hidden;
	}

	.tracks-viewport::after {
		content: '';
		position: absolute;
		inset-block: 0;
		left: var(--file-drop-x, -4px);
		width: 2px;
		background: var(--accent-primary);
		pointer-events: none;
		z-index: 25;
	}

	.recitation-import {
		border-color: color-mix(in srgb, var(--accent-primary) 55%, transparent);
		background: color-mix(in srgb, var(--accent-primary) 10%, var(--timeline-bg-primary));
	}

	.recitation-import:active {
		background: color-mix(in srgb, var(--accent-primary) 20%, var(--timeline-bg-primary));
	}

	.tracks-content {
		width: var(--timeline-width);
		min-width: 100%;
		display: flex;
		flex-direction: column;
		min-height: 100%;
		position: relative;
		cursor: crosshair;
	}

	/* Timeline Grid */
	.timeline-grid {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		pointer-events: none;
	}

	.grid-line {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1px;
		background: var(--timeline-grid-minor);
		opacity: 0.5;
	}

	.grid-line.major {
		width: 1px;
		background: var(--timeline-grid-major);
		opacity: 0.35;
	}
	/* Track Lanes */
	.pane {
		overflow-y: auto;
		overflow-x: hidden;
		min-height: 0;
		scrollbar-gutter: stable;
		overscroll-behavior-y: contain;
	}
	.divider {
		background: color-mix(in srgb, var(--timeline-track-border) 78%, var(--text-secondary));
		cursor: ns-resize !important;
		position: relative;
		z-index: 26;
	}
	.divider::before {
		content: '';
		position: absolute;
		inset: -4px 0;
	}
	.divider:hover,
	.divider:active {
		background: #58a6ff88;
	}
	.lane {
		position: relative;
		flex-grow: var(--grow);
		flex-basis: var(--sizing, 0px);
		flex-shrink: 0;
		min-height: var(--sizing, var(--row-height));
	}
	/* WebKit peut résoudre la hauteur en pourcentage avant la répartition des pistes. */
	.webkit .lane {
		display: flex;
	}
	.webkit .lane > :global(.track-left-part) {
		height: auto;
		align-self: stretch;
	}
	.webkit .lane.resizable > :global(.track-left-part) {
		margin-bottom: -1px;
	}
	.lane.resizable {
		border-bottom: 1px solid var(--timeline-track-border);
	}
	.lane-body {
		position: absolute;
		inset: 0;
		z-index: 2;
	}
	.dim .lane-body {
		opacity: 0.45;
	}
	.compatible {
		background: color-mix(in srgb, var(--lane-color), transparent 90%);
	}
	.target,
	.provisional {
		box-shadow: inset 0 0 0 1px var(--lane-color);
	}
	.overwrite-preview {
		position: absolute;
		inset-block: 0;
		z-index: 12;
		pointer-events: none;
		border-inline: 1px solid #ffbf59;
		background: repeating-linear-gradient(135deg, #ffbf5933 0 4px, transparent 4px 9px);
	}
	.overwrite-preview.first {
		border-top: 1px solid #ffbf59;
		border-top-left-radius: 6px;
		border-top-right-radius: 6px;
	}
	.overwrite-preview:not(.last) {
		bottom: -1px;
	}
	.overwrite-preview.last {
		border-bottom: 1px solid #ffbf59;
		border-bottom-left-radius: 6px;
		border-bottom-right-radius: 6px;
	}
	.projected {
		position: absolute;
		inset-block: 0;
		z-index: 11;
		pointer-events: none;
	}
	.projected > :global(div) {
		left: 0 !important;
		width: 100% !important;
	}
	.moving > :global(div) {
		outline: 2px solid var(--accent-primary);
		outline-offset: -2px;
	}
	.snap-line {
		position: absolute;
		inset-block: 0;
		width: 1px;
		background: #ffe472;
		z-index: 14;
		pointer-events: none;
	}
	.timeline-marker {
		position: absolute;
		bottom: 1px;
		width: 10px;
		height: 10px;
		transform: translateX(-50%) rotate(45deg);
		background: #ffd264;
		border: 1px solid #392e1b;
		cursor: pointer;
		z-index: 15;
	}
	.timeline-marker.subtitle-start {
		cursor: ew-resize !important;
		z-index: 21;
		transform: none;
		background: #46dfb0;
		border-color: #124e43;
		clip-path: polygon(0 0, 100% 0, 75% 42%, 100% 78%, 18% 78%, 18% 100%, 0 100%);
	}
	.timeline-marker.subtitle-start.overwrite {
		background: #ff6262;
		border-color: #782727;
	}
	.timeline-ruler {
		flex-shrink: 0;
	}

	.lane :global([data-active-item]) {
		outline: 2px solid #90c6ff;
		outline-offset: -2px;
	}
	.lane :global(.timeline-grip) {
		width: 10px;
		max-width: 24%;
	}

	/* Main Playhead Cursor */
	.playhead-cursor {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--timeline-cursor);
		z-index: 12;
		pointer-events: none;
	}
</style>
