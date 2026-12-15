import { afterEach, describe, expect, it, vi } from 'vitest';
import ShortcutService from '$lib/services/ShortcutService';

import {
	captureKey,
	conflicts,
	matchesKey,
	normalizeKey,
	restoreShortcuts
} from '$lib/services/shortcutKeys';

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
	it('preserves disabled actions and aliases while repairing incomplete preferences', () => {
		const shortcuts = restoreShortcuts({
			SUBTITLES_EDITOR: { ADD_BASMALA: { keys: ['Q'] }, SET_START_TO_PREVIOUS: { keys: [] } },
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
		const { default: service } = await import('$lib/services/ShortcutService');
		const keys = await import('$lib/services/shortcutKeys');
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
		const keys = await import('$lib/services/shortcutKeys');
		const mac = platform === 'macos';
		expect(
			keys.captureKey({ key: 'z', ctrlKey: !mac, metaKey: mac, shiftKey: true } as KeyboardEvent)
		).toBe('ctrl+shift+z');
		expect(keys.captureKey({ key: 'z', ctrlKey: mac, metaKey: !mac } as KeyboardEvent)).toBe(
			mac ? 'physicalctrl+z' : 'meta+z'
		);
	});
});
