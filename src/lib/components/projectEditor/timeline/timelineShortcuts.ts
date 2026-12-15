import { globalState, type QuickTimelineEditorMode } from '$lib/runes/globalState.svelte';
import { ProjectEditorTabs } from '$lib/classes/enums';
import { desktopShortcuts } from '$lib/platform/capabilities';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import {
	handleManualWordByWordEditShortcutKeyDown,
	handleManualWordByWordEditShortcutKeyUp
} from '$lib/services/translations/WbwHelper';
import * as actions from './timelineActions';

const quickEditorShortcutModes = {
	EDIT_SUBTITLE_AT_CURSOR: 'subtitle',
	EDIT_TRANSLATION_AT_CURSOR: 'translation',
	EDIT_WBW_TIMESTAMP_AT_CURSOR: 'wbwTimestamp',
	EDIT_WBW_STYLE_AT_CURSOR: 'wbw'
} as const satisfies Record<string, QuickTimelineEditorMode>;

/**
 * Installe les raccourcis du mode actif et conserve la liste exacte à désinscrire.
 * @param {() => HTMLElement | null} tracks Accès aux pistes après le montage.
 * @returns {(() => void) | undefined} Libération des touches et de l’appui long.
 */
export function registerTimelineShortcuts(tracks: () => HTMLElement | null) {
	const settings = globalState.settings;
	if (!desktopShortcuts || !settings) return;
	const tab = globalState.currentProject?.projectEditorState.currentTab;
	const { TIMELINE: timeline, SUBTITLES_EDITOR: subtitles } = settings.shortcuts;
	const timing = {
		overlay: true,
		enabled: () =>
			!globalState.shared.quickTimelineEditor.active ||
			globalState.shared.quickTimelineEditor.mode === 'wbwTimestamp'
	};
	const bindings: Parameters<typeof ShortcutService.registerShortcut>[0][] = [
		{ key: subtitles.SPLIT_SUBTITLE, onKeyDown: () => void actions.handleSplitSubtitle(false) },
		{
			key: subtitles.SPLIT_SUBTITLE_EXACT,
			onKeyDown: () => void actions.handleSplitSubtitle(true)
		},
		{
			...timing,
			key: subtitles.SET_LAST_SUBTITLE_END,
			onKeyDown: () => void actions.setSubtitleBoundary('end')
		},
		{
			...timing,
			key: subtitles.SET_LAST_SUBTITLE_START,
			onKeyDown: () => void actions.setSubtitleBoundary('start')
		},
		{
			...timing,
			key: subtitles.SET_LAST_SUBTITLE_END_TRANSFER,
			onKeyDown: () => void actions.setSubtitleBoundary('end', true)
		},
		{
			...timing,
			key: subtitles.SET_LAST_SUBTITLE_START_TRANSFER,
			onKeyDown: () => void actions.setSubtitleBoundary('start', true)
		},
		{
			...timing,
			key: timeline.FRAME_BACKWARD,
			repeat: true,
			onKeyDown: () => actions.moveCursorByFrame(-1)
		},
		{
			...timing,
			key: timeline.FRAME_FORWARD,
			repeat: true,
			onKeyDown: () => actions.moveCursorByFrame(1)
		},
		{
			key: subtitles.REFETCH_WBW_TIMESTAMPS,
			enabled: () => globalState.currentProject?.kind !== 'speech',
			onKeyDown: actions.handleRefetchWbwTimestamps
		},
		{ key: subtitles.REMOVE_SUBTITLE_AT_CURSOR, onKeyDown: actions.handleRemoveSubtitleAtCursor },
		{
			key: timeline.QUICK_MERGE_AT_CURSOR,
			onKeyDown: () => actions.handleQuickMergeAtCursor(tracks())
		},
		{ key: timeline.NEXT_MARKED_SEGMENT, repeat: true, onKeyDown: actions.handleNextMarkedSegment },
		{
			key: timeline.PREVIOUS_MARKED_SEGMENT,
			repeat: true,
			onKeyDown: actions.handlePreviousMarkedSegment
		}
	];
	if (tab === ProjectEditorTabs.Style)
		bindings.push({
			key: subtitles.REMOVE_LAST_SUBTITLE,
			onKeyDown: actions.handleRemoveSelectedSubtitles
		});

	let quickEditLongPressTimer: ReturnType<typeof setTimeout> | null = null;
	let didTriggerQuickLongPressAction = false;
	const quickEdit =
		tab === ProjectEditorTabs.VideoEditor ||
		tab === ProjectEditorTabs.Style ||
		tab === ProjectEditorTabs.Export;
	if (quickEdit || tab === ProjectEditorTabs.SubtitlesEditor) {
		for (const [action, mode] of Object.entries(quickEditorShortcutModes)) {
			bindings.push({
				key: subtitles[action as keyof typeof quickEditorShortcutModes],
				onKeyDown: () => actions.openQuickEditorForSubtitleAtCursor(mode)
			});
		}
	}
	if (quickEdit) {
		const quickSubtitleEditShortcutHandlers = {
			getTimer: () => quickEditLongPressTimer,
			setTimer: (timer: ReturnType<typeof setTimeout> | null) => {
				quickEditLongPressTimer = timer;
			},
			getDidTrigger: () => didTriggerQuickLongPressAction,
			setDidTrigger: (value: boolean) => {
				didTriggerQuickLongPressAction = value;
			},
			onShortPress: () => {
				actions.handleOpenQuickSubtitleEditor();
			},
			onLongPress: () => actions.handleOpenQuickWbwTimestampEditor(),
			delayMs: 500
		};

		bindings.push({
			key: subtitles.EDIT_LAST_SUBTITLE,
			onKeyDown: (e) =>
				handleManualWordByWordEditShortcutKeyDown(e, quickSubtitleEditShortcutHandlers),
			onKeyUp: () => handleManualWordByWordEditShortcutKeyUp(quickSubtitleEditShortcutHandlers),
			cancel: () => {
				if (quickEditLongPressTimer !== null) clearTimeout(quickEditLongPressTimer);
				quickEditLongPressTimer = null;
			}
		});
	}
	return ShortcutService.registerShortcuts(bindings);
}
