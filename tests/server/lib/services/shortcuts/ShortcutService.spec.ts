import { afterEach, describe, expect, it, vi } from 'vitest';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';

import {
	captureKey,
	conflicts,
	matchesKey,
	normalizeKey,
	restoreShortcuts
} from '$lib/services/shortcuts/shortcutKeys';

describe('ShortcutService', () => {
	it('ignores keyup events without a key', () => {
		const service = ShortcutService as unknown as {
			handleKeyUp: (event: KeyboardEvent) => void;
		};

		expect(() => service.handleKeyUp({} as KeyboardEvent)).not.toThrow();
	});
});

describe('desktop bindings', () => {
	it('matches every modifier exactly and respects the actual keyboard layout', () => {
		const event = { key: 'A', code: 'KeyQ', ctrlKey: true, shiftKey: true } as KeyboardEvent;
		expect(captureKey(event)).toBe('ctrl+shift+a');
		expect(matchesKey(['a', 'ctrl+a'], event)).toBe(false);
		expect(matchesKey(['shift+control+a'], event)).toBe(true);
		expect(captureKey({ key: 'ش', code: 'KeyA' } as KeyboardEvent)).toBe('ش');
		expect(normalizeKey(' ')).toBe('space');
		expect(normalizeKey('control+shift')).toBe('ctrl+shift+wheel');
	});
	it('preserves disabled actions while repairing incomplete preferences', () => {
		const shortcuts = restoreShortcuts({
			PREDEFINED_SUBTITLES: { ADD_BASMALA: { keys: ['Q'] } },
			SUBTITLES_EDITOR: { SET_END_TO_PREVIOUS: { keys: [] } },
			VIDEO_PREVIEW: {
				PLAY_PAUSE: { keys: ['disabled'] },
				GO_TO_START: { keys: ['Home', 'home'] }
			},
			TIMELINE: { ZOOM: { keys: ['shift'] } }
		});
		expect(shortcuts.VIDEO_PREVIEW.PLAY_PAUSE.keys).toEqual([]);
		expect(shortcuts.VIDEO_PREVIEW.GO_TO_START.keys).toEqual(['home']);
		expect(shortcuts.PREDEFINED_SUBTITLES.ADD_BASMALA.keys).toEqual(['q']);
		expect(shortcuts.SUBTITLES_EDITOR.SET_END_TO_PREVIOUS.keys).toEqual([]);
		expect(
			matchesKey(shortcuts.TIMELINE.ZOOM.keys, { deltaY: 5, shiftKey: true } as WheelEvent)
		).toBe(true);
	});
	it.each([
		['ADD_TRANSITION', 'PLAY_PAUSE', false],
		['ADD_TRANSITION', 'FRAME_FORWARD', false],
		['CLEAR_TRANSITION', 'DUPLICATE', false],
		['CLEAR_TRANSITION', 'COPY', false],
		['CLEAR_TRANSITION', 'SPLIT_SELECTION', false],
		['CLOSE_SEARCH', 'EXIT_FULLSCREEN', false],
		['CANCEL_DRAG', 'SNAP', false],
		['INSERT_ASSET', 'PLAY_PAUSE', false],
		['TRACK_UP', 'NEXT_SUBTITLE', false],
		['TRACK_DOWN', 'SELECT_PREVIOUS_WORD', false],
		['TRACK_UP', 'TRACK_DOWN', true],
		['CLEAR_TRANSITION', 'CLOSE_SEARCH', false],
		['TRACK_UP', 'COPY', false],
		['TRACK_UP', 'INSERT_ASSET', false],
		['NEXT_PROJECT', 'PREVIOUS_POINT', false],
		['COPY', 'GO_TO_START', false],
		['SPLIT_SELECTION', 'REFETCH_WBW_TIMESTAMPS', false],
		['REMOVE_LAST_SUBTITLE', 'TOGGLE_GRID', true],
		['MARK_SUBTITLE_START', 'TOGGLE_GRID', false],
		['MARK_SUBTITLE_START', 'REMOVE_TRANSCRIPT', false],
		['SAVE_TRANSCRIPT', 'REMOVE_TRANSCRIPT', false],
		['TRANSCRIPT_NEW_LINE', 'SAVE_TRANSCRIPT', true],
		['TRANSCRIPT_NEW_LINE', 'PLAY_PAUSE', false],
		['WBW_STAMP', 'SAVE_TRANSCRIPT', false],
		['WBW_STAMP', 'TRANSCRIPT_SPEED', false],
		['WBW_STAMP', 'REFETCH_WBW_TIMESTAMPS', false],
		['NEXT', 'REMOVE_TRANSCRIPT', false],
		['NEXT', 'WBW_NEXT', false],
		['CLOSE', 'WBW_NEXT', false],
		['CLOSE', 'FRAME_FORWARD', false],
		['NEXT', 'FRAME_FORWARD', false],
		['CLOSE', 'SPLIT_SUBTITLE', false],
		['CLOSE', 'EXIT_SUBTITLE_EDITING', false],
		['SAVE_STYLE_PRESET', 'SELECT_ALL_SUBTITLES', false],
		['ZOOM', 'VERTICAL_SCROLL', true],
		['ZOOM', 'PLAY_PAUSE', false]
	] as const)('checks both directions for %s and %s', (a, b, expected) => {
		expect(conflicts(a, b)).toBe(expected);
		expect(conflicts(b, a)).toBe(expected);
	});

	it('only warns about overlapping keyboard contexts', () => {
		expect(conflicts('UNDO', 'REDO')).toBe(true);
		expect(conflicts('NEXT_SUBTITLE', 'SELECT_NEXT_WORD')).toBe(false);
		expect(conflicts('SNAP', 'MARK_SUBTITLE_START')).toBe(false);
		expect(conflicts('COPY', 'SPLIT_SELECTION')).toBe(true);
		expect(conflicts('NEXT', 'PREVIOUS')).toBe(true);
		expect(conflicts('NEXT', 'MOVE_BACKWARD')).toBe(false);
	});
});

describe('Tauri platform', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.resetModules();
	});

	it.each(['android', 'ios'])('leaves %s free of bindings and listeners', async (platform) => {
		vi.stubEnv('TAURI_ENV_PLATFORM', platform);
		vi.resetModules();
		const { default: service } = await import('$lib/services/shortcuts/ShortcutService');
		const keys = await import('$lib/services/shortcuts/shortcutKeys');
		const addEventListener = vi.fn();
		vi.stubGlobal('window', { addEventListener });
		vi.stubGlobal('document', { addEventListener });
		service.init();
		service.registerShortcut({ key: { keys: ['f11'] }, onKeyDown: vi.fn() })();
		expect(addEventListener).not.toHaveBeenCalled();
		expect(keys.captureKey({ key: 's' } as KeyboardEvent)).toBe('');
		expect(keys.restoreShortcuts({ EDITOR: { UNDO: { keys: ['a'] } } }).EDITOR.UNDO.keys).toEqual(
			[]
		);
	});

	it.each(['windows', 'linux', 'macos'])('uses the primary modifier on %s', async (platform) => {
		vi.stubEnv('TAURI_ENV_PLATFORM', platform);
		vi.resetModules();
		const keys = await import('$lib/services/shortcuts/shortcutKeys');
		const mac = platform === 'macos';
		expect(
			keys.captureKey({ key: 'z', ctrlKey: !mac, metaKey: mac, shiftKey: true } as KeyboardEvent)
		).toBe('ctrl+shift+z');
		expect(keys.captureKey({ key: 'z', ctrlKey: mac, metaKey: !mac } as KeyboardEvent)).toBe(
			mac ? 'physicalctrl+z' : 'meta+z'
		);
	});
});
