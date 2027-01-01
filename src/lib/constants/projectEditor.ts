export const PROJECT_EDITOR_TIMELINE_HEIGHT = { default: 55.5, min: 22, max: 84 } as const;
export const PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT = {
	default: 30,
	min: 10,
	max: 80
} as const;

export const SUBTITLE_PLAYBACK_SPEEDS = {
	normal: [0.75, 1, 1.5, 1.75, 2],
	wbw: [0.25, 0.5, 0.75, 1, 1.25]
} as const;

export const PROJECT_EDITOR_SUBTITLES_WORDS_HEIGHT = { default: 72, min: 35, max: 75 } as const;

export const DEFAULT_PROJECT_EDITOR_LAYOUT = {
	libraryHeightPercent: 40,
	captionsHeight: 64,
	subtitlesWordsHeight: PROJECT_EDITOR_SUBTITLES_WORDS_HEIGHT.default,
	subtitlesWordsWidth: 52,
	videoEditorPanelWidth: 0,
	timelineHeight: 0,
	inspectorWidth: 0,
	timelineHeaderWidth: 0,
	videoPreviewHeightPercent: 0,
	videoMediaHeightPercent: 34,
	styleTimeline: 23,
	styleLandscapeTimeline: 50,
	videoPreviewWidthPercent: 46,
	subtitlesEditorPreviewHeight: PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.default,
	videoPanels: 0,
	subtitlePanels: 0,
	speechPanels: 0,
	exportPanels: 0,
	stylePanels: 0,
	animationPanels: 0,
	// Extension jusqu’en bas, 1 pour le début de ligne et 2 pour la fin.
	videoExtensions: 1,
	subtitleExtensions: 0,
	speechExtensions: 0,
	styleExtensions: 3,
	animationExtensions: 3,
	exportExtensions: 0,
	catalogPreview: 0,
	exportSheet: 0,
	exportLandscapeSheet: 0
} as const;

export type ProjectEditorLayout = {
	-readonly [Key in keyof typeof DEFAULT_PROJECT_EDITOR_LAYOUT]: number;
};

/**
 * Réduit ensemble les volets sans modifier les préférences.
 * @param {ProjectEditorLayout} layout Dimensions demandées.
 * @param {number} width Largeur disponible en pixels.
 * @returns Dimensions, limites et commandes de redimensionnement des volets.
 */
export function workspaceWidths(layout: ProjectEditorLayout, width: number) {
	const budget = Math.max(470, width - 482);
	const left = Math.max(
		220,
		Math.min(560, layout.videoEditorPanelWidth || Math.min(390, Math.round(width * 0.21)))
	);
	const right = Math.max(
		250,
		Math.min(560, layout.inspectorWidth || Math.min(435, Math.ceil(width * 0.23)))
	);
	const scale = Math.min(1, (budget - 470) / Math.max(1, left + right - 470));
	const start = 220 + Math.round((left - 220) * scale);
	const end = scale < 1 ? budget - start : right;
	return {
		// Un geste part des deux tailles affichées. Conserver une préférence encore
		// réduite en face ferait appliquer une deuxième fois le facteur de réduction.
		left: start,
		/** @param {number} value Largeur demandée en pixels. @returns {void} */
		setLeft(value: number): void {
			if (value === start) return;
			if (end !== right) layout.inspectorWidth = end;
			layout.videoEditorPanelWidth = value;
		},
		right: end,
		/** @param {number} value Largeur demandée en pixels. @returns {void} */
		setRight(value: number): void {
			if (value === end) return;
			if (start !== left) layout.videoEditorPanelWidth = start;
			layout.inspectorWidth = value;
		},
		leftMax: Math.min(560, budget - end),
		rightMax: Math.min(560, budget - start)
	};
}

/**
 * @param {number} preferred Part réservée au lecteur dans cette orientation.
 * @param {number} width Largeur disponible en pixels.
 * @param {number} height Hauteur disponible en pixels.
 * @returns {number} Pourcentage affiché, transport compris.
 */
export function previewSplit(preferred: number, width: number, height: number): number {
	return Math.min(
		65,
		Math.max(28, preferred || (((width * 9) / 16 + 46) / Math.max(1, height)) * 100)
	);
}
