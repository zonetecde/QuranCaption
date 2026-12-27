export type Zone = {
	'background-overlay-mode': string;
	'overlay-opacity': number;
	'overlay-color': string;
	'background-overlay-fade-coverage': number;
	'background-overlay-fade-softness': number;
	'background-overlay-fade-curve': string;
	'background-overlay-fade-intensity': number;
	'background-overlay-fade-invert': boolean;
	'background-overlay-fade-position-x': number;
	'background-overlay-fade-position-y': number;
	'background-overlay-fade-width': number;
	'background-overlay-fade-height': number;
	hidden?: boolean;
	bezier?: [number, number, number, number];
};

export const groups: Record<string, string[]> = {
	'fade-top-bottom': ['fade-down', 'fade-up'],
	'fade-left-right': ['fade-left', 'fade-right'],
	'fade-four-sides': ['fade-down', 'fade-up', 'fade-left', 'fade-right'],
	'fade-four-corners': ['fade-top-left', 'fade-top-right', 'fade-bottom-left', 'fade-bottom-right']
};

/** @param {string} mode Zone choisie. @returns {Zone} Réglages initiaux du fondu. */
export function newZone(mode: string): Zone {
	const top = mode === 'fade-down';
	const bottom = mode === 'fade-up';
	return {
		'background-overlay-mode': mode,
		'overlay-opacity': top ? 0.3 : bottom ? 0.8 : 0.65,
		'overlay-color': '#000000',
		'background-overlay-fade-coverage': top || bottom ? 1 : mode === 'fade-vignette' ? 0.75 : 0.42,
		'background-overlay-fade-softness': top ? 0.24 : bottom ? 0.46 : 1,
		'background-overlay-fade-curve': 'smooth',
		'background-overlay-fade-intensity': 1,
		'background-overlay-fade-invert': false,
		'background-overlay-fade-position-x': 0.5,
		'background-overlay-fade-position-y': 0.5,
		'background-overlay-fade-width': 1,
		'background-overlay-fade-height': 1
	};
}

/** La première zone garde ses propriétés animables dans les styles vidéo.
 * @param {unknown} value Compléments de la première zone et zones suivantes.
 * @returns {Partial<Zone>[]} Données utilisables par l’inspecteur et le rendu natif.
 */
export function readZones(value: unknown): Partial<Zone>[] {
	if (typeof value !== 'string' || !value) return [];
	try {
		const rows = JSON.parse(value);
		if (
			!Array.isArray(rows) ||
			!rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))
		)
			return [];
		return rows.slice(0, 15).map((row, i) => {
			if (i && typeof row['background-overlay-mode'] !== 'string')
				throw Error('Invalid overlay zone');
			if (
				row.bezier !== undefined &&
				(!Array.isArray(row.bezier) ||
					row.bezier.length !== 4 ||
					!row.bezier.every((p: unknown) => typeof p === 'number' && p >= 0 && p <= 1))
			)
				delete row.bezier;
			return row;
		});
	} catch {
		return [];
	}
}
