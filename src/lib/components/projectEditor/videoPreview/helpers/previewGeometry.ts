/** Boîtes locales en x, y, largeur, hauteur. La matrice inclut déjà l'anticollision. */
type Box = [number, number, number, number];
type Layer = {
	id: string;
	transform: [number, number, number, number, number, number];
	frame: Box;
	ink: Box;
	background: Box | null;
	collisionY: number;
	opacity: number;
};

export type FrameGeometry = { width: number; height: number; layers: Layer[] };
export type PreviewView = { rect: number[]; clip: number[]; size: number[] };
export const previewGeometryKey = Symbol('previewGeometry');
export type SubtitleDrag = { timeMs: number; offsets: Map<string, number> };
export type PreviewGeometry = () =>
	| (ReturnType<typeof projectGeometry> & {
			sampleUs: number;
			setSubtitleDrag?: (drag?: SubtitleDrag) => void;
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
 * @returns {object} Calques visibles et recherche locale du premier plan vers le fond.
 */
export function projectGeometry(geometry: FrameGeometry, view: PreviewView, dpr: number) {
	const rect = view.rect.map((v) => v / dpr);
	const [left, top, right, bottom] = view.clip.map((v) => v / dpr);
	const sx = rect[2] / geometry.width;
	const sy = rect[3] / geometry.height;
	/** @param {DOMRect} r Enveloppe projetée. @returns {boolean} Intersection avec la surface. */
	const visible = (r: DOMRect) =>
		r.left < right && r.right > left && r.top < bottom && r.bottom > top;
	const grouped = new Map<string, { id: string; rect: DOMRect; collisionY: number }>();
	const targets: { id: string; layer: Layer }[] = [];
	for (const layer of geometry.layers) {
		const [a, b, c, d] = layer.transform;
		if (layer.opacity <= 0 || !Number.isFinite(sx + sy) || !sx || !sy || !(a * d - b * c)) continue;
		if (['global', 'video-frame', 'overlay-svg'].includes(layer.id)) continue;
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
		} else grouped.set(id, { id, rect: r, collisionY: layer.collisionY });
		targets.push({ id, layer });
	}

	/** Inverse la transformation sans interroger le DOM ni le lecteur.
	 * @param {number} clientX Abscisse du pointeur.
	 * @param {number} clientY Ordonnée du pointeur.
	 * @param {ReadonlySet<string>} [frameTargets] Cibles déplaçables depuis leur cadre vide.
	 * @returns {string|undefined} Identifiant de la cible.
	 */
	function hit(
		clientX: number,
		clientY: number,
		frameTargets?: ReadonlySet<string>
	): string | undefined {
		if (clientX < left || clientY < top || clientX >= right || clientY >= bottom) return;
		let background: string | undefined;
		let frame: string | undefined;
		for (let i = targets.length - 1; i >= 0; i--) {
			const { id, layer } = targets[i];
			const [a, b, c, d, e, f] = layer.transform;
			const dx = (clientX - rect[0]) / sx - e,
				dy = (clientY - rect[1]) / sy - f;
			const x = (d * dx - c * dy) / (a * d - b * c),
				y = (a * dy - b * dx) / (a * d - b * c);
			// Les fonds sont peints après le bandeau et avant tous les textes.
			if (contains(layer.ink, x, y)) return id === 'ayah' ? (background ?? id) : id;
			if (!background && layer.background && contains(layer.background, x, y)) background = id;
			if (!frame && frameTargets?.has(id) && contains(layer.frame, x, y)) frame = id;
		}
		return background ?? frame;
	}
	return { layers: Array.from(grouped.values()), hit };
}
