export const PROJECT_EDITOR_PANEL_WIDTHS = {
	video: { default: 0, min: 220, max: 560 },
	style: { default: 316, min: 244, max: 560, expandedMin: 340 },
	subtitlesLeft: { default: 300, min: 180, max: 520 },
	subtitlesRight: { default: 300, min: 180, max: 520 },
	translationsLeft: { default: 310, min: 200, max: 560 },
	translationsRight: { default: 330, min: 260, max: 600 },
	export: { default: 450, min: 280, max: 640 }
} as const;

export const PROJECT_EDITOR_TIMELINE_HEIGHT = { default: 55.5, min: 22, max: 84 } as const;
export const PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT = {
	default: 30,
	min: 10,
	max: 80
} as const;

export const PROJECT_EDITOR_STYLE_SECTION_HEIGHTS = {
	preview: { default: 28, min: 20, max: 36 },
	timeline: { default: 10, min: 7, max: 14 }
} as const;

export const PROJECT_EDITOR_VIDEO_TIMELINE_HEIGHT = { min: 7, max: 40 } as const;

export const SUBTITLE_PLAYBACK_SPEEDS = {
	normal: [0.75, 1, 1.5, 1.75, 2],
	wbw: [0.25, 0.5, 0.75, 1, 1.25]
} as const;

export const PROJECT_EDITOR_SUBTITLES_WORDS_HEIGHT = { default: 72, min: 35, max: 75 } as const;

export const DEFAULT_STYLE_PANEL_WIDTH = PROJECT_EDITOR_PANEL_WIDTHS.style.default;

export const DEFAULT_PROJECT_EDITOR_LAYOUT = {
	upperSectionHeight: PROJECT_EDITOR_TIMELINE_HEIGHT.default,
	subtitlesWordsHeight: PROJECT_EDITOR_SUBTITLES_WORDS_HEIGHT.default,
	subtitlesWordsWidth: 52,
	stylePreviewHeight: PROJECT_EDITOR_STYLE_SECTION_HEIGHTS.preview.default,
	styleTimelineHeight: PROJECT_EDITOR_STYLE_SECTION_HEIGHTS.timeline.default,
	videoEditorPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.video.default,
	// Barre, règle, quatre pistes, séparation audio et défilement horizontal.
	videoTimelineHeight: 46 + 29 + 2 * 36 + 2 * 40 + 3 + 10 + 1,
	inspectorWidth: 0,
	timelineHeaderWidth: 0,
	videoPreviewHeightPercent: 0,
	videoPreviewWidthPercent: 46,
	stylePanelWidth: DEFAULT_STYLE_PANEL_WIDTH,
	subtitlesEditorLeftPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.subtitlesLeft.default,
	subtitlesEditorRightPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.subtitlesRight.default,
	subtitlesEditorPreviewHeight: PROJECT_EDITOR_SUBTITLES_PREVIEW_HEIGHT.default,
	translationsEditorLeftPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.translationsLeft.default,
	translationsEditorRightPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.translationsRight.default,
	exportPanelWidth: PROJECT_EDITOR_PANEL_WIDTHS.export.default
} as const;

export type ProjectEditorLayout = {
	-readonly [Key in keyof typeof DEFAULT_PROJECT_EDITOR_LAYOUT]: number;
};
