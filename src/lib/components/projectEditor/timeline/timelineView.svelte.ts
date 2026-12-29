import { tick, untrack } from 'svelte';
import type { Project } from '$lib/classes/project/Project';
import { fitTimeline, timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';

type Memory = {
	preview?: { cursor: number; playing: boolean };
	origin?: number;
	zoom?: number;
	vertical: Record<string, number>;
};
const views = new WeakMap<Project, { edit: Memory; export: Memory }>();
/**
 * @param {Project} project Instance ouverte du projet.
 * @param {boolean} exporting Vue en lecture seule.
 * @returns {Memory} Cadrage de session de la vue active.
 */
export function timelineMemory(project: Project, exporting: boolean): Memory {
	let pair = views.get(project);
	if (!pair) {
		pair = { edit: { vertical: {} }, export: { vertical: {} } };
		views.set(project, pair);
	}
	return exporting ? pair.export : pair.edit;
}

type Frame = { left: number; width: number; header: number };
export type ExportFrame = { start?: number; end?: number; duration: number; dragging: boolean };

type Geometry = {
	project: Project;
	tracks: HTMLElement | null;
	width: number;
	header: number;
	compact: boolean;
	range?: ExportFrame;
};

/**
 * Sépare le cadrage d'export du zoom du montage et restaure le point de vue au redimensionnement.
 * @param {() => Geometry} read Dimensions et projet de la timeline active.
 * @param {() => void} sync Aligne la règle et les pistes après le rendu.
 * @returns Cadrage et commandes de la vue active.
 */
export function createTimelineView(read: () => Geometry, sync: () => void) {
	const geometry = $derived(read());
	const duration = $derived(geometry.range?.duration);
	const exporting = $derived(duration !== undefined);
	const memory = $derived(timelineMemory(geometry.project, exporting));
	const output = $state({ zoom: 1, scrollX: 0, minimum: 0.0001, onZoom: remember });
	const view = $derived(exporting ? output : geometry.project.projectEditorState.timeline);
	let manual = $state(false);
	let previous: Frame | undefined;
	let revision = 0;

	/** Mémorise uniquement un geste de cadrage. @returns {void} */
	function remember(): void {
		const { tracks, range } = geometry;
		if (!range || range.dragging || !tracks) return;
		manual = true;
		memory.origin = pixelsToTime(tracks.scrollLeft, view.zoom);
		memory.zoom = view.zoom;
	}

	/**
	 * @param {boolean} [reset] Réactiver le cadrage automatique.
	 * @returns {void} Restaure les dimensions sans déplacer le curseur.
	 */
	function fit(reset = false): void {
		const { tracks, range, project, width, header, compact } = geometry;
		const id = ++revision;
		if (!tracks || !width || range?.dragging) return;
		const left = tracks.getBoundingClientRect().left;
		const before = previous;
		previous = compact ? undefined : { left, width, header };
		if (reset) memory.zoom = memory.origin = undefined;
		manual = memory.zoom !== undefined;
		let x: number | undefined;
		if (before && width !== before.width && (!range || manual)) {
			// Ne pas rappeler un curseur volontairement hors champ.
			const time = timeToPixels(project.projectEditorState.timeline.cursorPosition, view.zoom);
			const offset = before.header + time - view.scrollX;
			if (offset >= before.header && offset <= before.width) {
				const target = Math.min(width - 12, Math.max(header + 12, before.left + offset - left));
				x = time + header - target;
			}
		}
		if (range) {
			const available = width - header;
			const { duration } = range;
			output.minimum = Math.min(
				0.2,
				Math.max(0.0001, ((available - 32) * 1000) / Math.max(1, duration))
			);
			if (memory.zoom !== undefined && memory.origin !== undefined) {
				output.zoom = memory.zoom;
				x ??= timeToPixels(memory.origin, output.zoom);
			} else {
				const frame = fitTimeline(
					available,
					duration,
					project.content.timeline.getSubtitleTrack().clips,
					0,
					duration
				);
				output.zoom = frame.zoom;
				x = frame.scrollX;
			}
		}
		if (x === undefined) return;
		const target = x;
		void tick().then(() => {
			if (id !== revision || !tracks.isConnected) return;
			tracks.scrollLeft = target;
			sync();
		});
	}

	$effect(() => {
		// Seule la géométrie déclenche le cadrage, jamais le défilement ou la lecture.
		void geometry;
		// Une poignée modifie la sélection sans changer la durée du montage.
		void duration;
		untrack(fit);
	});
	return {
		get view() {
			return view;
		},
		get memory() {
			return memory;
		},
		get manual() {
			return manual;
		},
		get minimum() {
			return exporting ? output.minimum : 0.2;
		},
		remember,
		fit
	};
}
