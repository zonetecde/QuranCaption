import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { get } from 'svelte/store';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { citationPart } from '$lib/core/speechParts';
import { getProjectSession } from '$lib/editor/session/projectSession';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';

const mocks = vi.hoisted(() => ({
	globalState: { currentProject: null as unknown, updateVideoPreviewUI: vi.fn() },
	confirmModal: vi.fn()
}));

vi.mock('$lib/components/modals/ModalManager', () => ({
	default: { confirmModal: mocks.confirmModal }
}));
vi.mock('$lib/runes/globalState.svelte', () => ({ globalState: mocks.globalState }));

import TranslationInlineStylePanel from '$lib/components/projectEditor/tabs/translationsEditor/TranslationInlineStylePanel.svelte';

describe('translation inline style panel', () => {
	afterEach(() => {
		cleanup();
		mocks.globalState.currentProject = null;
	});

	test('resets and restores speech and translation styles in one undo', async () => {
		loadLocale('en');
		setLocale('en');
		const track = new SpeechTrack();
		const quote = citationPart('10:30');
		const run = { startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false };
		quote.inlineStyleRuns = [run];
		const tr = new SpeechTranslation([quote], 'reviewed');
		tr.textPart(quote.id).text = 'half past ten';
		tr.parts[quote.id].inlineStyleRuns = [run];
		const clip = new SpeechClip(0, 1000, [quote], { en: tr });
		track.clips = [clip];
		const project = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([track]))
		);
		project.projectEditorState.translationsEditor.isInlineStyleMode = true;
		mocks.globalState.currentProject = project;
		mocks.confirmModal.mockResolvedValueOnce(true);
		const { history } = getProjectSession(project);
		const component = render(TranslationInlineStylePanel);
		await component.getByRole('button', { name: get(LL).editor.resetAllSegmentStyles() }).click();
		const part = clip.parts.find((part) => part.id === quote.id)!;
		expect(part.inlineStyleRuns).toBeUndefined();
		expect(tr.parts[quote.id].inlineStyleRuns).toBeUndefined();
		expect(history.undo()).toBe(true);
		expect(part.inlineStyleRuns).toEqual([run]);
		expect(tr.parts[quote.id].inlineStyleRuns).toEqual([run]);
		expect(history.redo()).toBe(true);
		expect(part.inlineStyleRuns).toBeUndefined();
		expect(tr.parts[quote.id].inlineStyleRuns).toBeUndefined();
		expect(tr.textPart(quote.id).text).toBe('half past ten');
	});

	test('clicking either color picker does not toggle its style', async () => {
		const translationsEditor = {
			isInlineStyleMode: true,
			isTranslationWbwMappingMode: false,
			inlineStyleBoldEnabled: false,
			inlineStyleItalicEnabled: false,
			inlineStyleUnderlineEnabled: false,
			inlineStyleLineBreakEnabled: false,
			inlineStyleColorEnabled: false,
			inlineStyleColorValue: '#f59e0b',
			inlineStyleGlowEnabled: false,
			inlineStyleGlowColorValue: '#ffffff'
		};
		mocks.globalState.currentProject = { projectEditorState: { translationsEditor } };

		const component = render(TranslationInlineStylePanel);
		const colorPickers =
			component.container.querySelectorAll<HTMLInputElement>('input[type="color"]');

		expect(colorPickers).toHaveLength(2);
		await colorPickers[0].click();
		await colorPickers[1].click();
		expect(translationsEditor.inlineStyleColorEnabled).toBe(false);
		expect(translationsEditor.inlineStyleGlowEnabled).toBe(false);
	});
});
