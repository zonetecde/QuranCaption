import type { FontSizeLimit } from '$lib/editor/selection/textSelection.svelte';

/** Boîtes locales en x, y, largeur, hauteur. La matrice inclut déjà l'anticollision. */
type Box = [number, number, number, number];
export type Layer = {
	id: string;
	transform: [number, number, number, number, number, number];
	frame: Box;
	ink: Box;
	background: Box | null;
	collisionY: number;
	fittedFontSize?: number;
	fontSizeLimit?: FontSizeLimit;
	opacity: number;
	mask?: number[];
	aperture?: Box;
};

export type FrameGeometry = {
	width: number;
	height: number;
	layers: Layer[];
	words?: [string, Box, Layer['transform'], [number, number]?][];
	collisions?: string[];
};
export type PreviewView = { rect: number[]; clip: number[]; size: number[] };
export const previewGeometryKey = Symbol('previewGeometry');
export type PreviewDrag = {
	timeMs: number;
	target: string;
	offsets?: Record<string, number>;
	originY?: number;
};
export type PreviewFrame = NonNullable<ReturnType<PreviewGeometry>>;
export type ResizeDirection = {
	x: number;
	y: number;
	crop?: boolean;
	rotate?: { x: number; y: number };
};
export type PreviewGeometry = () =>
	| (ReturnType<typeof projectGeometry> & {
			sampleUs: number;
			pauseAt: (sampleUs: number) => void;
			setPreviewDrag: (drag?: PreviewDrag) => void;
	  })
	| undefined;

/** Vérifie une boîte locale, y compris après rotation.
 * @param {Box} box Limites locales.
 * @param {number} x Abscisse locale.
 * @param {number} y Ordonnée locale.
 * @returns {boolean} Appartenance à la zone peinte.
 */
function contains([left, top, w, h]: Box, x: number, y: number): boolean {
	return x >= left && y >= top && x < left + w && y < top + h;
}

/** Projette les quatre coins en pixels CSS pour le magnétisme.
 * @param {Layer} layer Calque natif.
 * @param {Box} box Emprise locale.
 * @param {number[]} rect Position écran de la vidéo.
 * @param {number} sx Facteur horizontal.
 * @param {number} sy Facteur vertical.
 * @returns {DOMRect} Enveloppe alignée sur les axes de la vue.
 */
function bounds(
	{ transform: [a, b, c, d, e, f] }: Layer,
	[x, y, w, h]: Box,
	rect: number[],
	sx: number,
	sy: number
): DOMRect {
	const left = a * x + c * y + e + Math.min(0, a * w) + Math.min(0, c * h);
	const top = b * x + d * y + f + Math.min(0, b * w) + Math.min(0, d * h);
	return new DOMRect(
		rect[0] + left * sx,
		rect[1] + top * sy,
		(Math.abs(a * w) + Math.abs(c * h)) * sx,
		(Math.abs(b * w) + Math.abs(d * h)) * sy
	);
}

/**
 * Convertit la vue physique envoyée à Rust une seule fois, avant découpage Android.
 * @param {FrameGeometry} geometry Disposition de l'image présentée.
 * @param {PreviewView} view Vue absolue envoyée avec cette révision.
 * @param {number} dpr Rapport pixels physiques / pixels CSS lors de la mesure.
 * @param {ReadonlyMap<string, number>} ranks Ordre du projet.
 * @returns {object} Calques visibles et recherche locale du premier plan vers le fond.
 */
export function projectGeometry(
	geometry: FrameGeometry,
	view: PreviewView,
	dpr: number,
	ranks: ReadonlyMap<string, number> = new Map()
) {
	const rect = view.rect.map((v) => v / dpr);
	const [left, top, right, bottom] = view.clip.map((v) => v / dpr);
	const sx = rect[2] / geometry.width;
	const sy = rect[3] / geometry.height;
	/** @param {DOMRect} r Enveloppe projetée. @returns {boolean} Intersection avec la surface. */
	const visible = (r: DOMRect) =>
		r.left < right && r.right > left && r.top < bottom && r.bottom > top;
	const grouped = new Map<string, { id: string; rect: DOMRect; native: Layer }>();
	const targets: { id: string; layer: Layer }[] = [];
	for (const layer of geometry.layers) {
		const [a, b, c, d] = layer.transform;
		if (layer.opacity <= 0 || !Number.isFinite(sx + sy) || !sx || !sy || !(a * d - b * c)) continue;
		if (layer.id === 'global') continue;
		const id = layer.id.replace(/^(surah-name|reciter-name):arabic$/, '$1');
		const box = layer.ink[2] && layer.ink[3] ? layer.ink : layer.background;
		if (!box) continue;
		let r = bounds(layer, box, rect, sx, sy);
		if (!visible(r)) {
			if (!layer.background || box === layer.background) continue;
			r = bounds(layer, layer.background, rect, sx, sy);
			if (!visible(r)) continue;
		}
		const group = grouped.get(id);
		if (group) {
			const previous = group.rect;
			const x = Math.min(previous.left, r.left),
				y = Math.min(previous.top, r.top);
			group.rect = new DOMRect(
				x,
				y,
				Math.max(previous.right, r.right) - x,
				Math.max(previous.bottom, r.bottom) - y
			);
		} else grouped.set(id, { id, rect: r, native: layer });
		targets.push({ id, layer });
	}

	targets.sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));
	/** @param {number} clientX Abscisse. @param {number} clientY Ordonnée.
	 * @param {ReadonlySet<string>} [frameTargets] Cadres déplaçables.
	 * @returns {string[]} Calques sous le pointeur, du premier plan au fond. */
	function hits(clientX: number, clientY: number, frameTargets?: ReadonlySet<string>): string[] {
		const found = new Set<string>();
		const overflow = new Set<string>();
		const empty = new Set<string>();
		if (clientX < left || clientY < top || clientX >= right || clientY >= bottom) return [];
		for (let i = targets.length - 1; i >= 0; i--) {
			const { id, layer } = targets[i];
			const [, , , , e, f] = layer.transform;
			const [x, y] = localDelta(layer, (clientX - rect[0]) / sx - e, (clientY - rect[1]) / sy - f);
			if (layer.aperture) {
				const [w, h, r] = layer.aperture;
				const u = Math.abs(x - layer.frame[2] / 2) - w + r,
					v = Math.abs(y - layer.frame[3] / 2) - h + r;
				if (Math.hypot(Math.max(0, u), Math.max(0, v)) + Math.min(Math.max(u, v), 0) < r) continue;
			}
			if (layer.mask && !(layer.mask[Math.floor(y * 32)] & (1 << Math.floor(x * 32)))) continue;
			if (layer.background && contains(layer.background, x, y)) found.add(id);
			else if (contains(layer.ink, x, y)) {
				// Un halo hors du cadre laisse sélectionner le texte situé dessous.
				if (contains(layer.frame, x, y)) found.add(id);
				else overflow.add(id);
			} else if (frameTargets?.has(id) && contains(layer.frame, x, y)) empty.add(id);
		}
		return [...new Set([...found, ...overflow, ...empty])];
	}
	return {
		layers: Array.from(grouped.values()),
		hits,
		/** @param {number} x Abscisse. @param {number} y Ordonnée. @param {ReadonlySet<string>} [frames] Cadres actifs. @returns {string|undefined} Premier calque. */
		hit: (x: number, y: number, frames?: ReadonlySet<string>) => hits(x, y, frames)[0],
		sx,
		sy,
		left: rect[0],
		top: rect[1],
		width: geometry.width,
		height: geometry.height,
		words: geometry.words ?? [],
		collisions: geometry.collisions ?? []
	};
}

/** Inverse la partie linéaire de la matrice native, sans déplacer le pivot.
 * @param {Layer} layer Calque saisi.
 * @param {number} dx Déplacement horizontal logique.
 * @param {number} dy Déplacement vertical logique.
 * @returns {number[]} Déplacement dans les axes du calque.
 */
export function localDelta({ transform: [a, b, c, d] }: Layer, dx: number, dy: number): number[] {
	const det = a * d - b * c;
	return [(d * dx - c * dy) / det, (a * dy - b * dx) / det];
}
