import { globalState, type QuickTimelineEditorMode } from '$lib/runes/main.svelte';
import { ProjectEditorTabs } from '$lib/classes';
import ShortcutService from '$lib/services/ShortcutService';
import {
	handleManualWordByWordEditShortcutKeyDown,
	handleManualWordByWordEditShortcutKeyUp
} from '$lib/services/WbwHelper';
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
	if (!settings) return;
	const tab = globalState.currentProject?.projectEditorState.currentTab;
	const { TIMELINE: timeline, SUBTITLES_EDITOR: subtitles } = settings.shortcuts;
	const bindings: Parameters<typeof ShortcutService.registerShortcut>[0][] = [
		{
			key: subtitles.SPLIT_SUBTITLE,
			onKeyDown: (e) => void actions.handleSplitSubtitle(e.ctrlKey || e.metaKey)
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_END,
			onKeyDown: (e) => void actions.setSubtitleBoundary('end', e.shiftKey)
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_START,
			onKeyDown: (e) => void actions.setSubtitleBoundary('start', e.shiftKey)
		},
		{ key: timeline.FRAME_BACKWARD, onKeyDown: () => actions.moveCursorByFrame(-1) },
		{ key: timeline.FRAME_FORWARD, onKeyDown: () => actions.moveCursorByFrame(1) },
		{ key: subtitles.REFETCH_WBW_TIMESTAMPS, onKeyDown: actions.handleRefetchWbwTimestamps },
		{ key: subtitles.REMOVE_SUBTITLE_AT_CURSOR, onKeyDown: actions.handleRemoveSubtitleAtCursor },
		{
			key: timeline.QUICK_MERGE_AT_CURSOR,
			onKeyDown: (e) => {
				if (!e.repeat) actions.handleQuickMergeAtCursor(tracks());
			}
		},
		{ key: timeline.NEXT_MARKED_SEGMENT, onKeyDown: actions.handleNextMarkedSegment },
		{ key: timeline.PREVIOUS_MARKED_SEGMENT, onKeyDown: actions.handlePreviousMarkedSegment }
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
			onKeyUp: () => handleManualWordByWordEditShortcutKeyUp(quickSubtitleEditShortcutHandlers)
		});
	}
	for (const binding of bindings) ShortcutService.registerShortcut(binding);
	return () => {
		if (quickEditLongPressTimer !== null) clearTimeout(quickEditLongPressTimer);
		for (const binding of bindings) ShortcutService.unregisterShortcut(binding.key);
	};
}
