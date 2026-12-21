import { tick } from 'svelte';
import {
	clampTimelineZoom,
	pixelsToTime,
	timeToPixels
} from '$lib/editor/timeline/timelineGeometry';
import { suppressTimelineClick } from './timelineDrag';

type View = { zoom: number; scrollX: number; minimum?: number; onZoom?: () => void };
type Memory = {
	previewCursor?: number;
	origin?: number;
	zoom?: number;
	vertical: Record<string, number>;
};
const views = new WeakMap<object, { edit: Memory; export: Memory }>();
/**
 * @param {object} project Instance ouverte du projet.
 * @param {boolean} exporting Vue en lecture seule.
 * @returns {Memory} Cadrage de session de la vue active.
 */
export function timelineMemory(project: object, exporting: boolean): Memory {
	let pair = views.get(project);
	if (!pair) {
		pair = { edit: { vertical: {} }, export: { vertical: {} } };
		views.set(project, pair);
	}
	return exporting ? pair.export : pair.edit;
}

/**
 * Garde l'instant visé sous le point de contact après mise à jour des dimensions Svelte.
 * @param {HTMLElement} tracks Conteneur de défilement natif.
 * @param {View} view État de la timeline.
 * @param {number} zoom Nouvelle échelle.
 * @param {number} anchor Instant à conserver.
 * @param {number} offset Distance au bord utile de la piste.
 * @returns {Promise<void>} Repositionnement après le rendu de la grille.
 */
export async function zoomAt(
	tracks: HTMLElement,
	view: View,
	zoom: number,
	anchor: number,
	offset: number
): Promise<void> {
	view.zoom = clampTimelineZoom(zoom, view.minimum);
	await tick();
	if (!tracks.isConnected) return;
	tracks.scrollLeft = timeToPixels(anchor, view.zoom) - offset;
	view.scrollX = tracks.scrollLeft;
	view.onZoom?.();
}

/**
 * Conserve le défilement natif à un doigt. Deux doigts zooment autour de leur milieu.
 * @param {HTMLElement} node Racine de la timeline.
 * @param {() => {tracks: HTMLElement | null, view:View, header:number}} read Géométrie courante.
 * @returns {{destroy:()=>void}} Nettoyage des écouteurs de la timeline.
 */
export function timelineGestures(
	node: HTMLElement,
	read: () => { tracks: HTMLElement | null; view: View; header: number }
) {
	const controller = new AbortController();
	const options = { capture: true, passive: false, signal: controller.signal };
	let pinch: { distance: number; time: number; zoom: number } | undefined;
	let press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
	let menuOpened = false;
	let raf = 0;
	/** Invalide l'appui long lors d'un défilement ou d'un pincement. @returns {void} */
	function clearPress(): void {
		clearTimeout(press?.timer);
		press = undefined;
	}
	/** Mesure l'écartement et le milieu des deux contacts par rapport aux pistes.
	 * @param {TouchList} touches Contacts actifs.
	 * @param {HTMLElement} tracks Conteneur des pistes.
	 * @param {number} header Largeur de l'en-tête fixe.
	 * @returns {{distance:number,offset:number}} Distances en pixels.
	 */
	function measure(touches: TouchList, tracks: HTMLElement, header: number) {
		const [a, b] = touches;
		return {
			distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
			offset: (a.clientX + b.clientX) / 2 - tracks.getBoundingClientRect().left - header
		};
	}
	node.addEventListener(
		'touchstart',
		(event) => {
			clearPress();
			const { tracks, view, header } = read();
			if (!tracks || !(event.target instanceof Element)) return;
			if (event.target.closest('.timeline-toolbar, [role=dialog]')) return;
			if (event.touches.length === 2) {
				event.preventDefault();
				const { distance, offset } = measure(event.touches, tracks, header);
				pinch = {
					distance,
					zoom: view.zoom,
					time: pixelsToTime(tracks.scrollLeft + offset, view.zoom)
				};
				return;
			}
			menuOpened = false;
			if (event.touches.length !== 1) return;
			const target = event.target.closest<HTMLElement>('[data-timeline-menu]');
			if (!target || event.target.closest('input,button:not([data-timeline-menu])')) return;
			const { clientX: x, clientY: y } = event.touches[0];
			press = {
				x,
				y,
				timer: setTimeout(() => {
					if (!target.isConnected) return;
					menuOpened = true;
					target.dispatchEvent(
						new MouseEvent('contextmenu', {
							bubbles: true,
							cancelable: true,
							clientX: x,
							clientY: y
						})
					);
				}, 450)
			};
		},
		options
	);
	node.addEventListener(
		'contextmenu',
		(event) => {
			if (
				event instanceof PointerEvent &&
				event.pointerType === 'touch' &&
				event.target instanceof Element &&
				event.target.closest('[data-timeline-menu]')
			) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		options
	);
	window.addEventListener(
		'pointermove',
		(event) => {
			if (menuOpened && event.pointerType === 'touch') {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		options
	);
	node.addEventListener(
		'touchmove',
		(event) => {
			if (
				press &&
				Math.hypot(press.x - event.touches[0].clientX, press.y - event.touches[0].clientY) >= 6
			)
				clearPress();
			if (menuOpened) event.preventDefault();
			if (!pinch || event.touches.length !== 2) return;
			event.preventDefault();
			const { tracks, view, header } = read();
			if (!tracks) return;
			const { distance, offset } = measure(event.touches, tracks, header);
			const { time, zoom, distance: initial } = pinch;
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(
				() => void zoomAt(tracks, view, (zoom * distance) / initial, time, offset)
			);
		},
		options
	);
	/** Désarme le geste sans convertir sa fin en déplacement du curseur.
	 * @param {TouchEvent} event Fin des contacts.
	 * @returns {void}
	 */
	function end(event: TouchEvent): void {
		clearPress();
		if (menuOpened || pinch) {
			if (event.cancelable) event.preventDefault();
			suppressTimelineClick();
		}
		if (!event.touches.length) {
			pinch = undefined;
			menuOpened = false;
		}
	}
	node.addEventListener('touchend', end, options);
	node.addEventListener('touchcancel', end, options);
	return {
		/** Libère les gestes lors de la fermeture du projet. @returns {void} */
		destroy() {
			clearPress();
			cancelAnimationFrame(raf);
			controller.abort();
		}
	};
}
