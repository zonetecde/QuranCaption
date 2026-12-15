import Settings from '$lib/classes/settings/Settings.svelte';
import { page } from '@vitest/browser/context';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
	class SubtitleClip {
		constructor(public id: number) {}
	}

	const clips = [new SubtitleClip(1), new SubtitleClip(2), new SubtitleClip(3)];
	const quickTimelineEditor = {
		active: true,
		clipId: 2,
		mode: 'translation' as 'translation' | 'wbw' | 'subtitle' | 'wbwTimestamp'
	};
	const openQuickTimelineEditor = vi.fn((clipId: number, mode: typeof quickTimelineEditor.mode) => {
		quickTimelineEditor.clipId = clipId;
		quickTimelineEditor.mode = mode;
	});

	return {
		SubtitleClip,
		clips,
		quickTimelineEditor,
		openQuickTimelineEditor,
		goToSubtitleClip: vi.fn(),
		globalState: {
			settings: undefined as Settings | undefined,
			shared: {
				quickTimelineEditor,
				wbwEdit: { active: false }
			},
			currentProject: {
				projectEditorState: {
					translationsEditor: {
						isInlineStyleMode: false,
						isTranslationWbwMappingMode: false
					}
				},
				content: { projectTranslation: { addedTranslationEditions: [] } }
			},
			getSubtitleTrack: {
				clips,
				getClipById: (clipId: number) => clips.find((clip) => clip.id === clipId) ?? null,
				getSubtitleBefore: (index: number) => clips[index - 1] ?? null,
				getSubtitleAfter: (index: number) => clips[index + 1] ?? null
			},
			getSubtitlesEditorState: { editSubtitle: null },
			getVideoPreviewState: { scrollTimelineToCursor: vi.fn() },
			openQuickTimelineEditor,
			closeQuickTimelineEditor: vi.fn()
		}
	};
});

vi.mock('$lib/components/projectEditor/timeline/timelineActions', () => ({
	moveCursorByFrame: vi.fn(),
	setSubtitleBoundary: vi.fn()
}));
vi.mock('$lib/classes/timeline/clips/Clip.svelte', () => ({ SubtitleClip: mocks.SubtitleClip }));
vi.mock('$lib/runes/globalState.svelte', () => ({ globalState: mocks.globalState }));
vi.mock('$lib/services/subtitles/SubtitleNavigation', () => ({
	goToSubtitleClip: mocks.goToSubtitleClip
}));
vi.mock('$lib/services/translations/WbwHelper', () => ({
	moveManualWordByWordSelection: vi.fn(),
	stampManualWordByWordCurrentWordAtCursor: vi.fn(),
	enterManualWordByWordEdit: vi.fn(),
	exitManualWordByWordEdit: vi.fn()
}));

vi.mock('$lib/classes/timeline/clips/SpeechClip.svelte', () => ({
	SpeechClip: class {},
	isTimedSubtitle: (value: unknown) => value instanceof mocks.SubtitleClip
}));
vi.mock(
	'$lib/components/projectEditor/tabs/speechSubtitles/TranscriptComposer.svelte',
	async () => ({
		default: (await import('../../../../stubs/EmptyComponent.svelte')).default
	})
);
vi.mock(
	'$lib/components/projectEditor/tabs/speechTranslations/workspace/ArabicText.svelte',
	async () => ({
		default: (await import('../../../../stubs/EmptyComponent.svelte')).default
	})
);
vi.mock(
	'$lib/components/projectEditor/tabs/speechTranslations/workspace/translation/Translation.svelte',
	async () => ({
		default: (await import('../../../../stubs/EmptyComponent.svelte')).default
	})
);
vi.mock('$lib/components/projectEditor/selection/VersePicker.svelte', async () => ({
	default: (await import('../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/selection/WordsSelector.svelte', async () => ({
	default: (await import('../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock(
	'$lib/components/projectEditor/tabs/translationsEditor/TranslationInlineStylePanel.svelte',
	async () => ({ default: (await import('../../../../stubs/EmptyComponent.svelte')).default })
);
vi.mock(
	'$lib/components/projectEditor/tabs/translationsEditor/workspace/ArabicText.svelte',
	async () => ({ default: (await import('../../../../stubs/EmptyComponent.svelte')).default })
);
vi.mock(
	'$lib/components/projectEditor/tabs/translationsEditor/workspace/translation/Translation.svelte',
	async () => ({ default: (await import('../../../../stubs/EmptyComponent.svelte')).default })
);

import QuickTimelineEditorOverlay from '$lib/components/projectEditor/timeline/QuickTimelineEditorOverlay.svelte';

describe('quick timeline editor subtitle navigation', () => {
	beforeEach(() => {
		mocks.globalState.settings = new Settings();
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		mocks.quickTimelineEditor.active = true;
		mocks.quickTimelineEditor.clipId = 2;
		mocks.quickTimelineEditor.mode = 'translation';
	});

	test.each(['translation', 'subtitle', 'wbw'] as const)(
		'ArrowRight opens the next subtitle while preserving %s mode',
		(mode) => {
			mocks.quickTimelineEditor.mode = mode;
			render(QuickTimelineEditorOverlay);

			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));

			expect(mocks.goToSubtitleClip).toHaveBeenCalledWith(
				mocks.globalState.currentProject,
				mocks.clips[2]
			);
			expect(mocks.openQuickTimelineEditor).toHaveBeenCalledWith(3, mode);
		}
	);

	test('navigates by touch without switching tools after a rotation', async () => {
		loadLocale('en');
		setLocale('en');
		await page.viewport(390, 844);
		const component = render(QuickTimelineEditorOverlay);
		await page.viewport(844, 390);
		await component.getByRole('button', { name: 'Next subtitle' }).click();
		expect(mocks.openQuickTimelineEditor).toHaveBeenCalledWith(3, 'translation');
	});

	test('uses the updated key for navigation and ignores the former binding', () => {
		render(QuickTimelineEditorOverlay);
		mocks.globalState.settings!.shortcuts.QUICK.NEXT.keys = ['shift+j'];
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
		expect(mocks.openQuickTimelineEditor).not.toHaveBeenCalled();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'J', shiftKey: true }));
		expect(mocks.openQuickTimelineEditor).toHaveBeenCalledWith(3, 'translation');
	});

	test('ArrowLeft opens the previous subtitle', () => {
		render(QuickTimelineEditorOverlay);

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));

		expect(mocks.goToSubtitleClip).toHaveBeenCalledWith(
			mocks.globalState.currentProject,
			mocks.clips[0]
		);
		expect(mocks.openQuickTimelineEditor).toHaveBeenCalledWith(1, 'translation');
	});

	test('arrow keys keep their native behavior in text inputs', () => {
		const component = render(QuickTimelineEditorOverlay);
		const input = document.createElement('input');
		component.container.append(input);

		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

		expect(mocks.openQuickTimelineEditor).not.toHaveBeenCalled();
	});
});
