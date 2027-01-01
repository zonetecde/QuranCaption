import { notifySubtitleLock } from '$lib/services/subtitles/SubtitleActions';
import { previewRecitationSubtitles } from '$lib/services/segmentation/run-preload';
import type { SegmentationDraft } from '$lib/services/segmentation/types';
import { applyRecitationSubtitles } from '../tabs/videoEditor/assetsManager/insertMedia';
import {
	textSelection,
	timelineAssetSelection,
	usesTimelineSelection
} from '$lib/editor/selection/textSelection.svelte';
import { editorSignal } from '$lib/editor/session/projectSession';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import { capabilities, desktopShortcuts, isAndroid } from '$lib/platform/capabilities';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { importAsset } from '../tabs/videoEditor/assetsManager/importAsset';
import { isStyleWorkspace, AssetType, TrackType } from '$lib/classes/enums';
import { Asset } from '$lib/classes/media/Asset.svelte';
import type { Track } from '$lib/classes/timeline/tracks/Track.svelte';
import { timelineStreams } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
import {
	applyTimelineEdit,
	selectionTouchesLockedSubtitles,
	planTimelineDrop,
	planTimelineMove,
	planTimelineTrim,
	timelineSnapPoints,
	type TimelineEditPlan
} from '$lib/editor/timeline/timelineEdits';
import toast from 'svelte-5-french-toast';
import { get } from 'svelte/store';
import { touchTimeline } from '$lib/i18n/touchTimeline';
import { projectTask } from '$lib/services/providers/projectTask';
import { globalState } from '$lib/runes/globalState.svelte';
import { display } from '$lib/runes/display.svelte';
import { holdForDrag, suppressTimelineClick, type TimelineTools } from './timelineDrag';
import {
	selectedClipIds,
	dismissClipSelection,
	selectTimelineClip,
	isTimelineClipSelected
} from './timelineAssetClipboard.svelte';

export type Draft = {
	plan: TimelineEditPlan | null;
	recitation?: SegmentationDraft['clips'];
	snap: number | null;
	types: TrackType[];
	edge?: { type: TrackType; edge: 'above' | 'below' };
};

/**
 * @param {HTMLElement} pane Volet survolé.
 * @param {TrackType} kind Famille de pistes.
 * @param {number} y Ordonnée du pointeur dans la fenêtre.
 * @returns {{edge:'above'|'below', id:number}|undefined} Bord extérieur et piste voisine.
 */
export function trackBoundary(pane: HTMLElement, kind: TrackType, y: number) {
	const rows = pane.querySelectorAll<HTMLElement>(
		'[data-kind="' + kind + '"]:not([data-provisional])'
	);
	const first = rows[0];
	const last = rows[rows.length - 1];
	if (!first) return;
	const top = first.getBoundingClientRect().top;
	const bottom = last.getBoundingClientRect().bottom;
	if (y < top + 10 && y >= top - 10)
		return { edge: 'above' as const, id: Number(first.dataset.lane) };
	if (y > bottom - 10 && y <= bottom + 10)
		return { edge: 'below' as const, id: Number(last.dataset.lane) };
}

/** Suit le geste dans le repère horizontal partagé et le volet sous le pointeur.
 * @param {HTMLElement} root Racine de la timeline.
 * @param {() => object} read Options et coordonnées réactives.
 * @returns {{destroy:()=>void}} Nettoyage des gestes et des écouteurs de la session.
 */
export function timelinePlacement(
	root: HTMLElement,
	read: () => {
		holdMedia?: (down: PointerEvent, start: () => void) => void;
		header: number;
		snap: boolean;
		tools: TimelineTools;
		draft: (value: Draft | null) => void;
		reveal: (id: number) => void;
		clear: () => void;
	}
) {
	const project = globalState.currentProject!;
	const lifetime = editorSignal(project);
	const { timeline } = project.content;
	const view = project.projectEditorState.timeline;
	const tracks = root.querySelector<HTMLElement>('#timeline')!;
	const controller = new AbortController();
	const options = { capture: true, signal: controller.signal };
	let cancel: (() => void) | undefined;
	let repeatedClip: HTMLElement | undefined;
	let lastTap: { clip: Element; event: MouseEvent } | undefined;

	/** @param {TimelineEditPlan} plan Résultat affiché. @param {string} [edition] Piste saisie. @param {Asset} [asset] Média déposé. @returns {Promise<void>} Insère le montage puis révèle la destination. */
	async function commit(plan: TimelineEditPlan, edition?: string, asset?: Asset): Promise<void> {
		const applied = await applyTimelineEdit(project, plan);
		if (lifetime?.aborted || globalState.currentProject !== project) return;
		if (!applied) {
			toast.error(get(touchTimeline).blocked());
			return;
		}
		const lane = plan.targetTrack;
		for (const track of plan.tracks)
			if (
				track !== lane &&
				track.type !== lane?.type &&
				plan.clips.get(track)?.some((c) => plan.movingIds.includes(c.id))
			)
				read().reveal(track.id);
		if (lane) {
			const selected = lane.clips.find((c) => plan.movingIds.includes(c.id));
			if (
				selected &&
				(selectedClipIds().length <= 1 ||
					!selectedClipIds().some((id) => plan.movingIds.includes(id)))
			)
				selectTimelineClip(lane, selected.id);
			if (edition) textSelection(project).layer = edition;
			else read().reveal(lane.id);
			if (asset && selected && lane.type === TrackType.Audio)
				await applyRecitationSubtitles(project, asset, selected.id, lane.id);
		}
		globalState.updateVideoPreviewUI();
	}

	/** @param {Event} event Activation depuis le chutier. @returns {void} Insertion sur une piste libre. */
	function insert(event: Event): void {
		if (
			lifetime?.aborted ||
			globalState.currentProject !== project ||
			!(event.target instanceof Element)
		)
			return;
		const button = event.target.closest<HTMLElement>('[data-bin-asset]');
		if (!button) return;
		const asset = project.content.assets.find((a) => a.id === Number(button.dataset.binAsset));
		if (
			!asset ||
			!asset.exists ||
			asset.durationLoadState === 'loading' ||
			(asset.type === AssetType.Video && !asset.metadata.timelineStreams)
		)
			return;
		event.preventDefault();
		event.stopPropagation();
		const plan = planTimelineDrop(project, asset, view.cursorPosition);
		if (plan) void commit(plan, undefined, asset);
	}

	/** @param {PointerEvent} down Appui initial sur une occurrence ou dans le chutier.
	 * @param {boolean} held Appui long déjà validé. @returns {void} */
	function start(down: PointerEvent, held = false): void {
		cancel?.();
		repeatedClip = undefined;
		if (
			(down.pointerType === 'touch' && !down.isPrimary) ||
			!(down.target instanceof Element) ||
			globalState.currentProject !== project
		)
			return;
		const bin = down.target.closest<HTMLElement>('[data-bin-asset]');
		const hold = bin && !held && read().holdMedia;
		if (hold) return hold(down, () => start(down, true));
		// Mémoriser la cible avant que l’appui ne sélectionne le clip pour un éventuel déplacement.
		const item = down.target.closest<HTMLElement>('[data-timeline-selectable-clip]');
		if (
			item &&
			root.contains(item) &&
			!held &&
			down.button === 0 &&
			!down.ctrlKey &&
			!down.metaKey &&
			!read().tools.multiple &&
			!down.target.closest('.timeline-grip, button:not([data-edition]), input, .envelope')
		) {
			const selection = timelineAssetSelection.current;
			const ids = selectedClipIds();
			const same = selection?.animation
				? item.hasAttribute('data-active-item') && !item.hasAttribute('data-edit-clip')
				: ids.length === 1 &&
					ids[0] === Number(item.dataset.editClip) &&
					(selection?.trackType !== TrackType.Subtitle ||
						(usesTimelineSelection(project) &&
							textSelection(project).layer === (item.dataset.edition ?? 'arabic') &&
							(!selection.layers || Object.keys(selection.layers).length === 1)));
			if (same) repeatedClip = item;
		}
		const node = down.target.closest<HTMLElement>('[data-edit-clip]');
		const edition = node?.dataset.edition;
		if (edition && down.pointerType === 'touch' && !isAndroid && !display.compact) return;
		if (
			!bin &&
			(!node ||
				!root.contains(node) ||
				down.target.closest('[data-subtitle-id] .timeline-grip, [data-edition] .timeline-grip') ||
				(!edition && down.target.closest('button,input')))
		)
			return;
		const lane = timeline.tracks.find(
			(t) => t.id === Number(node?.closest<HTMLElement>('[data-lane]')?.dataset.trackId)
		);
		const clip = lane?.clips.find((c) => c.id === Number(node?.dataset.editClip));
		const asset = bin
			? project.content.assets.find((a) => a.id === Number(bin.dataset.binAsset))
			: undefined;
		if (!asset && !clip) return;
		const handle = down.target.closest<HTMLElement>('[data-trim]')?.dataset.trim as
			| 'start'
			| 'end'
			| undefined;
		const mobileClip =
			down.pointerType === 'touch' &&
			clip &&
			lane &&
			node &&
			!handle &&
			(isAndroid || (display.compact && lane.type === TrackType.Subtitle));
		if (mobileClip && !held) {
			if (lane.isLocked() || node.hasAttribute('data-static') || node.closest('.lane.locked'))
				return;
			return holdForDrag(
				down,
				() => {
					if (!root.isConnected || globalState.currentProject !== project) return;
					node.setAttribute('data-held-clip', '');
					start(down, true);
				},
				() => node.removeAttribute('data-held-clip')
			);
		}
		const additive =
			!mobileClip &&
			(down.ctrlKey ||
				down.metaKey ||
				(read().tools.multiple &&
					(down.pointerType === 'touch' ||
						lane?.type !== TrackType.Subtitle ||
						!isStyleWorkspace(project.projectEditorState.currentTab))));
		if (clip && lane && (!edition || mobileClip)) {
			node?.closest<HTMLElement>('.tracks-content')?.focus({ preventScroll: true });
			read().clear();
			const touch = down.pointerType === 'touch';
			if (touch && !held && !handle && (!isTimelineClipSelected(lane, clip.id) || additive)) return;
			selectTimelineClip(lane, clip.id, down.button === 0 && additive && !handle, true, edition);
			if (
				(lane.locked && lane.type !== TrackType.Subtitle) ||
				(additive && !handle) ||
				node?.dataset.editClip === undefined ||
				node.hasAttribute('data-static')
			)
				return;
		}
		if (
			down.button !== 0 ||
			(asset &&
				(!asset.exists ||
					asset.durationLoadState === 'loading' ||
					(asset.type === AssetType.Video && !asset.metadata.timelineStreams)))
		)
			return;
		// Le simple clic sur une traduction reste géré par sa piste.
		if (
			edition &&
			(!clip || !lane || (lane.locked && lane.type !== TrackType.Subtitle) || additive)
		)
			return;
		const ids =
			edition && clip && lane && !isTimelineClipSelected(lane, clip.id)
				? [clip.id]
				: selectedClipIds();

		const types = asset ? mediaTypes(asset) : [lane!.type];
		const startScroll = tracks.scrollLeft;
		const offset =
			lane && clip && lane.type === TrackType.Video
				? lane.getVisualClipStartTime(lane.clips.indexOf(clip)) - clip.startTime
				: 0;
		const valid = projectTask(project);
		let boundaries: number[] = [];
		const session = new AbortController();
		const listeners = { signal: session.signal, capture: true };
		let active = false;
		let mediaPreview: HTMLElement | undefined;
		let current: Draft | null = null;
		let recitation: SegmentationDraft['clips'] | undefined;
		let point = down;
		let timer: ReturnType<typeof setInterval> | undefined;
		let previousEdge: Draft['edge'];
		let lastPane: HTMLElement | null = null;

		/** @returns {void} Efface la projection sans modifier le document. */
		function clear(): void {
			clearInterval(timer);
			mediaPreview?.remove();
			session.abort();
			cancel = undefined;
			if (active) read().draft(null);
		}
		cancel = clear;

		/** @returns {void} Recalcule l'aperçu après déplacement ou défilement. */
		function paint(): void {
			if (!valid()) {
				clear();
				return;
			}
			const { clientX: x, clientY: y } = point;
			const rect = tracks.getBoundingClientRect();
			const header = read().header;
			const overHeader = x < rect.left + header;
			let zone = document.elementFromPoint(x, y);
			if (overHeader && zone?.closest('.tracks-viewport')) {
				// Garder la dernière projection et suspendre le défilement dans les en-têtes.
				if (clip && !handle) {
					lastPane = null;
					return;
				}
				// La poignée de largeur recouvre les derniers pixels de la piste de dépôt.
				if (asset && zone.matches('.header-resize'))
					zone =
						document.elementsFromPoint(x, y).find((el) => el.hasAttribute('data-lane')) ?? null;
			}
			const pane = zone?.closest<HTMLElement>('[data-pane]') ?? null;
			const ruler = asset && zone?.closest('.timeline-ruler') && !overHeader;
			const row = zone?.closest<HTMLElement>('[data-lane]');
			const hovered = timeline.tracks.find((t) => t.id === Number(row?.dataset.trackId));
			const target =
				mobileClip || (lane && Math.abs(y - down.clientY) < 6 && !handle) ? lane : hovered;
			const raw = clip
				? (handle === 'end' ? clip.endTime : clip.startTime) +
					offset +
					pixelsToTime(x - down.clientX + tracks.scrollLeft - startScroll, view.zoom)
				: pixelsToTime(x - rect.left - header + tracks.scrollLeft, view.zoom);
			const time = Math.max(0, asset && overHeader ? 0 : raw);
			let snap: number | null = null;
			if (read().snap && !overHeader) {
				let distance = pixelsToTime(6, view.zoom) + 1e-6;
				/** @param {number} edge Instant candidat. @returns {void} Retient le plus proche. */
				function consider(edge: number): void {
					if (Math.abs(edge - time) < distance) {
						snap = edge;
						distance = Math.abs(edge - time);
					}
				}
				consider(view.cursorPosition);
				for (const boundary of boundaries) consider(boundary);
			}
			let plan: TimelineEditPlan | null = null;
			let edge: Draft['edge'];
			if (handle && clip) {
				plan = planTimelineTrim(project, clip.id, ids, handle, snap ?? time);
				const position = plan && [...plan.clips.values()].flat().find((p) => p.id === clip.id);
				if (snap !== null && position?.[handle === 'end' ? 'endTime' : 'startTime'] !== snap) {
					snap = null;
					plan = planTimelineTrim(project, clip.id, ids, handle, time);
				}
			} else if ((pane && root.contains(pane)) || ruler) {
				if (!mobileClip && pane && !overHeader && (asset || Math.abs(y - down.clientY) >= 6)) {
					// Sur mobile, la ligne survolée distingue le son dans le volet commun.
					const audio = pane.dataset.pane === 'audio' || row?.dataset.kind === TrackType.Audio;
					const kind = audio ? TrackType.Audio : asset ? TrackType.Video : lane!.type;
					if (
						types.includes(kind) &&
						kind !== TrackType.Subtitle &&
						(kind === TrackType.Audio) === audio
					) {
						if (previousEdge && row?.hasAttribute('data-provisional') && previousEdge.type === kind)
							edge = previousEdge;
						else {
							const boundary = trackBoundary(pane, kind, y);
							if (
								boundary &&
								(kind === TrackType.CustomClip ||
									timeline.tracks.some((t) => t.id === boundary.id && t.clips.length))
							)
								edge = { type: kind, edge: boundary.edge };
						}
					}
				}
				const destination = edge
					? {
							...edge,
							track:
								previousEdge?.type === edge.type && previousEdge.edge === edge.edge
									? current?.plan?.targetTrack
									: undefined
						}
					: target;
				if (ruler || (destination && types.includes(destination.type))) {
					plan = asset
						? planTimelineDrop(project, asset, snap ?? time, ruler ? undefined : destination)
						: planTimelineMove(project, clip!.id, ids, snap ?? time, destination);
				}
			}
			if (
				plan &&
				plan.targetTrack &&
				!timeline.tracks.includes(plan.targetTrack) &&
				edge &&
				!previousEdge
			)
				read().reveal(plan.targetTrack.id);
			lastPane = pane;
			previousEdge = edge;
			if (
				plan &&
				snap !== null &&
				clip &&
				!handle &&
				!plan.clips.get(plan.targetTrack!)?.some((c) => c.id === clip.id && c.startTime === snap)
			)
				snap = null;
			if (mediaPreview) {
				mediaPreview.style.display = plan ? 'none' : '';
				mediaPreview.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
			}
			current = { plan, snap: plan ? snap : null, types, edge, recitation };
			read().draft(current);
		}
		/** @returns {void} Défile aux bords du seul volet visé. */
		function scroll(): void {
			if (!lastPane || !root.contains(lastPane)) return;
			const box = lastPane.getBoundingClientRect();
			const top = lastPane.scrollTop,
				left = tracks.scrollLeft;
			if (!mobileClip && point.clientY < box.top + 20) lastPane.scrollTop -= 5;
			else if (!mobileClip && point.clientY > box.bottom - 20) lastPane.scrollTop += 5;
			const gutter = box.left + read().header;
			if (point.clientX > box.right - 20) tracks.scrollLeft += 8;
			else if (point.clientX >= gutter && point.clientX < gutter + 20) tracks.scrollLeft -= 8;
			if (top !== lastPane.scrollTop || left !== tracks.scrollLeft) paint();
		}
		window.addEventListener(
			'pointermove',
			(event) => {
				if (event.pointerId !== down.pointerId) return;
				if (!active) {
					if (
						Math.hypot(
							event.clientX - down.clientX,
							handle || mobileClip ? 0 : event.clientY - down.clientY
						) < 6
					)
						return;
					if (clip && selectionTouchesLockedSubtitles(project, ids)) {
						suppressTimelineClick();
						clear();
						notifySubtitleLock(project);
						return;
					}
					active = true;
					if (bin && asset) {
						if (asset.metadata.recitationSubtitles && project.kind === 'recitation') {
							const audio = timelineStreams(asset).find((s) => s.type === 'audio');
							if (audio)
								void previewRecitationSubtitles(
									project,
									asset,
									audio.durationMs,
									session.signal
								).then((clips) => {
									if (session.signal.aborted || !valid() || !clips.length) return;
									recitation = clips;
									if (current) read().draft({ ...current, recitation });
								});
						}
						mediaPreview = bin.cloneNode(true) as HTMLElement;
						mediaPreview.removeAttribute('data-bin-asset');
						mediaPreview.inert = true;
						mediaPreview.classList.add('timeline-media-preview');
						mediaPreview.style.width = held ? '150px' : `${bin.offsetWidth}px`;
						document.body.append(mediaPreview);
					}
					boundaries = timelineSnapPoints(project, clip?.id, ids);
					timer = setInterval(scroll, 20);
				}
				event.preventDefault();
				event.stopPropagation();
				point = event;
				paint();
			},
			listeners
		);
		window.addEventListener(
			'pointerup',
			(event) => {
				if (event.pointerId !== down.pointerId) return;
				// Un maintien sans déplacement active la sélection multiple au relâchement.
				if (!active && mobileClip && lane.type === TrackType.Subtitle) read().tools.multiple = true;
				if (active) {
					suppressTimelineClick();
					if (event.clientX !== point.clientX || event.clientY !== point.clientY) {
						point = event;
						paint();
					}
					if (current?.plan && valid()) void commit(current.plan, edition, asset);
					else if (lastPane && valid() && !current?.plan && asset)
						toast.error(get(touchTimeline).blocked());
				}
				clear();
			},
			listeners
		);
		window.addEventListener('blur', clear, { signal: session.signal });
		window.addEventListener(
			'pointercancel',
			(event) => {
				if (event.pointerId === down.pointerId) clear();
			},
			listeners
		);
		document.addEventListener('contextmenu', clear, listeners);
	}
	lifetime?.addEventListener(
		'abort',
		() => {
			cancel?.();
			controller.abort();
		},
		{ signal: controller.signal }
	);
	document.addEventListener('pointerdown', start, options);
	// Les glissements et appuis longs ont déjà neutralisé leur clic au niveau de la fenêtre.
	root.addEventListener(
		'click',
		(event) => {
			const item = repeatedClip;
			repeatedClip = undefined;
			const clip =
				event instanceof PointerEvent &&
				event.pointerType === 'touch' &&
				event.target instanceof Element &&
				!event.target.closest('.timeline-grip, button:not([data-edition]), input, .envelope') &&
				event.target.closest('[data-edit-clip], [data-overlay-clip], [data-animation-clip]');
			// Ouvrir les actions avant que le second appui ne désélectionne le clip.
			if (
				clip &&
				lastTap?.clip === clip &&
				event.timeStamp - lastTap.event.timeStamp < 300 &&
				Math.hypot(event.clientX - lastTap.event.clientX, event.clientY - lastTap.event.clientY) <
					24
			) {
				lastTap = undefined;
				event.preventDefault();
				event.stopPropagation();
				// Le double-clic émis ensuite par Android ouvrirait aussi l'éditeur de traduction.
				if (clip.hasAttribute('data-edition'))
					clip.addEventListener('dblclick', (e) => e.stopPropagation(), {
						capture: true,
						once: true,
						signal: AbortSignal.timeout(150)
					});
				clip.dispatchEvent(new MouseEvent('contextmenu', event));
				return;
			}
			lastTap = clip ? { clip, event } : undefined;
			if (!item || !(event.target instanceof Node) || !item.contains(event.target)) return;
			event.stopPropagation();
			dismissClipSelection(project);
		},
		options
	);
	document.addEventListener('dblclick', insert, options);
	if (capabilities.fileDrop) {
		let file: { path: string; asset: Asset } | undefined;
		let hover: { time: number; preferred?: Track } | undefined;
		let frame: number | undefined;

		/** @returns {void} Projette le média analysé à la dernière position survolée. */
		function paintFile(): void {
			frame = undefined;
			if (!hover || !file || controller.signal.aborted) return;
			const { asset } = file;
			if (!asset.exists || asset.hasDurationLoadError() || asset.isDurationLoading()) return;
			const plan = planTimelineDrop(project, asset, hover.time, {
				preferred: hover.preferred,
				preview: true
			});
			read().draft(plan ? { plan, types: mediaTypes(asset), snap: null } : null);
		}

		/** @returns {void} Retire uniquement la projection du fichier externe. */
		function clearFilePreview(): void {
			tracks.style.removeProperty('--file-drop-x');
			if (frame !== undefined) cancelAnimationFrame(frame);
			frame = undefined;
			if (hover) read().draft(null);
			hover = undefined;
		}

		const stop = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
			if (controller.signal.aborted) return;
			if (
				payload.type === 'leave' ||
				globalState.uiState.isSettingsOpen ||
				globalState.shared.autoSegmentationOpen
			) {
				clearFilePreview();
				file = undefined;
				return;
			}
			if (payload.type === 'enter') {
				clearFilePreview();
				file = undefined;
				const path = payload.paths.find((path) => !path.toLowerCase().endsWith('.json'));
				if (path) {
					const asset = new Asset(path);
					if (asset.type !== AssetType.Unknown) {
						file = { path, asset };
						void asset.ensureDurationLoaded().then(() => {
							if (file?.asset === asset && hover) frame ??= requestAnimationFrame(paintFile);
						});
					}
				}
			}
			const prepared = file;
			if (payload.type === 'drop') file = undefined;
			const { x, y } = payload.position.toLogical(window.devicePixelRatio);
			const node = document.elementFromPoint(x, y);
			const left = x - tracks.getBoundingClientRect().left;
			const header = read().header;
			if (
				!node ||
				!root.contains(node) ||
				!node.closest('#timeline, .timeline-ruler') ||
				left < header
			) {
				clearFilePreview();
				return;
			}
			// Figer le point de dépôt avant l’analyse asynchrone des fichiers.
			let time = pixelsToTime(left + tracks.scrollLeft, view.zoom, header);
			const id = node.closest<HTMLElement>('[data-lane]')?.dataset.trackId;
			const preferred = timeline.tracks.find((track) => track.id === Number(id));
			if (payload.type !== 'drop') {
				tracks.style.setProperty('--file-drop-x', left + 'px');
				if (file && (hover?.time !== time || hover.preferred !== preferred)) {
					hover = { time, preferred };
					frame ??= requestAnimationFrame(paintFile);
				}
				return;
			}
			clearFilePreview();
			for (const path of payload.paths) {
				if (lifetime?.aborted || globalState.currentProject !== project) return;
				if (path.toLowerCase().endsWith('.json')) continue;
				const asset = importAsset(project.content, prepared?.path === path ? prepared.asset : path);
				if (!asset) continue;
				await asset.ensureDurationLoaded();
				if (lifetime?.aborted || globalState.currentProject !== project) return;
				if (
					!asset.exists ||
					asset.hasDurationLoadError() ||
					!project.content.assets.includes(asset)
				)
					continue;
				const plan = planTimelineDrop(project, asset, time, { preferred });
				if (!plan) {
					toast.error(get(touchTimeline).blocked());
					continue;
				}
				await commit(plan, undefined, asset);
				time += Math.max(
					...timelineStreams(asset).map((stream) => stream.startMs + stream.durationMs)
				);
			}
		});
		controller.signal.addEventListener('abort', () => void stop.then((off) => off()));
	}
	if (desktopShortcuts && globalState.settings) {
		const unregister = ShortcutService.registerShortcuts([
			{
				/** @returns {{keys: string[]}} Raccourci de désélection partagé avec la prévisualisation. */
				get key() {
					return globalState.settings!.shortcuts.VIDEO_PREVIEW.CLEAR_PREVIEW_SELECTION;
				},
				priority: 20,
				enabled: () =>
					!!timelineAssetSelection.current?.animation ||
					(selectedClipIds().length > 0 &&
						!project.projectEditorState.subtitlesEditor.editSubtitle),
				onKeyDown: () => {
					read().clear();
					dismissClipSelection(project);
				}
			},
			{
				/** @returns {{keys: string[]}} Affectation courante après remplacement des réglages. */
				get key() {
					return globalState.settings!.shortcuts.MONTAGE.INSERT_ASSET;
				},
				priority: 40,
				enabled: (event) =>
					event.target instanceof Element && !!event.target.closest('[data-bin-asset]'),
				onKeyDown: insert
			},
			{
				/** @returns {{keys: string[]}} Affectation courante après remplacement des réglages. */
				get key() {
					return globalState.settings!.shortcuts.MONTAGE.CANCEL_DRAG;
				},
				priority: 50,
				enabled: () => !!cancel,
				onKeyDown: () => cancel?.()
			}
		]);
		controller.signal.addEventListener('abort', unregister);
	}
	return {
		/** @returns {void} Annule le geste et détache les écouteurs de la session. */
		destroy() {
			cancel?.();
			controller.abort();
		}
	};
}

/** @param {Asset} asset Média analysé. @returns {TrackType[]} Pistes compatibles avec ses flux. */
function mediaTypes(asset: Asset): TrackType[] {
	return timelineStreams(asset).map((s) =>
		s.type === 'audio' ? TrackType.Audio : TrackType.Video
	);
}
