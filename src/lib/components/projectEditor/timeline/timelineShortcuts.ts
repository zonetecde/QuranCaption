import { globalState } from '$lib/runes/globalState.svelte';
import { isStyleWorkspace } from '$lib/classes/enums';
import { desktopShortcuts } from '$lib/platform/capabilities';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import * as actions from './timelineActions';

/**
 * Installe les raccourcis du mode actif et conserve la liste exacte à désinscrire.
 * @param {() => HTMLElement | null} tracks Accès aux pistes après le montage.
 * @returns {(() => void) | undefined} Libération des touches.
 */
export function registerTimelineShortcuts(tracks: () => HTMLElement | null) {
	const settings = globalState.settings;
	if (!desktopShortcuts || !settings) return;
	const tab = globalState.currentProject?.projectEditorState.currentTab;
	const { TIMELINE: timeline, SUBTITLES_EDITOR: subtitles } = settings.shortcuts;
	const bindings: Parameters<typeof ShortcutService.registerShortcut>[0][] = [
		{ key: subtitles.SPLIT_SUBTITLE, onKeyDown: () => void actions.handleSplitSubtitle('words') },
		{
			key: subtitles.SPLIT_SUBTITLE_AT_CURSOR,
			onKeyDown: () => void actions.handleSplitSubtitle('cursor')
		},
		{
			key: subtitles.SPLIT_SUBTITLE_EXACT,
			onKeyDown: () => void actions.handleSplitSubtitle('keep')
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_END,
			onKeyDown: () => void actions.setSubtitleBoundary('end')
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_START,
			onKeyDown: () => void actions.setSubtitleBoundary('start')
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_END_TRANSFER,
			onKeyDown: () => void actions.setSubtitleBoundary('end', true)
		},
		{
			key: subtitles.SET_LAST_SUBTITLE_START_TRANSFER,
			onKeyDown: () => void actions.setSubtitleBoundary('start', true)
		},
		{
			key: timeline.FRAME_BACKWARD,
			repeat: true,
			onKeyDown: () => actions.moveCursorByFrame(-1)
		},
		{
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
	if (isStyleWorkspace(tab))
		bindings.push({
			key: subtitles.REMOVE_LAST_SUBTITLE,
			onKeyDown: actions.handleRemoveSelectedSubtitles
		});

	return ShortcutService.registerShortcuts(bindings);
}
