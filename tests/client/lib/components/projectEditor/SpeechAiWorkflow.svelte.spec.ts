import { textPart } from '$lib/core/speechParts';
import { page } from '@vitest/browser/context';
import '../../../../../src/app.css';
import MeaningExportModal from '$lib/components/modals/tools/MeaningExportModal.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { Category, Style, StylesData } from '$lib/classes/styles';
import Settings from '$lib/classes/settings/Settings.svelte';
import SpeechToTextModal from '$lib/components/modals/tools/SpeechToTextModal.svelte';
import AskIAModal from '$lib/components/projectEditor/tabs/speechTranslations/modal/AskIAModal.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { MinimalQuranProvider } from '$lib/services/quran/MinimalQuranProvider';
import { ProjectService } from '$lib/services/project/ProjectService';
import { getProjectSession } from '$lib/editor/session/projectSession';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
const previous = globalState.settings;
let project: Project;
let track: SpeechTrack;

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.settings.speechToTextSettings.groqApiKey = 'fake-stt';
	globalState.settings.aiTranslationSettings.openAiApiKey = 'fake-text';
	vi.spyOn(Settings, 'save').mockResolvedValue();
	vi.spyOn(ProjectService, 'save').mockResolvedValue();
	vi.spyOn(MinimalQuranProvider, 'prefetch').mockResolvedValue();
	const asset = new Asset();
	asset.filePath = '/fake/audio.wav';
	asset.id = 7;
	const audio = new AssetTrack(TrackType.Audio);
	audio.clips.push(new AssetClip(0, 4000, asset.id));
	track = new SpeechTrack();
	project = new Project(
		new ProjectDetail('Lecture', 'Test', undefined, undefined, null, null, 'speech'),
		new ProjectContent(new Timeline([audio, track]), [asset])
	);
	project.content.videoStyle.styles = [
		new StylesData('arabic', [
			new Category({ id: 'general', styles: [new Style({ id: 'text-orientation', value: 'rtl' })] })
		])
	];
	globalState.currentProject = project;
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.mocked(invoke).mockReset();
	globalState.currentProject = null;
	globalState.settings = previous;
});

test('applies timed words from the selected clip through the transcription dialog', async () => {
	vi.mocked(invoke).mockResolvedValue({ words: [{ word: 'Welcome', start: 0.1, end: 0.9 }] });
	const close = vi.fn();
	const modal = render(SpeechToTextModal, { close });
	await modal.getByRole('button', { name: 'Transcribe and add subtitles' }).click();
	await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
	expect(invoke).toHaveBeenCalledWith(
		'transcribe_audio_chunk',
		expect.objectContaining({
			request: expect.objectContaining({ sourcePath: '/fake/audio.wav', provider: 'groq' })
		})
	);
	expect(globalState.getSpeechClips[0].text).toBe('Welcome');
	expect(track.rawTranscription?.segments[0].clipId).toBe(globalState.getSpeechClips[0].id);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(track.clips).toHaveLength(0);
});

test.each([false, true])(
	'applies a validated AI translation only if the source remains current (concurrent edit %s)',
	async (changed) => {
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const translation = new SpeechTranslation([], 'to translate');
		const clip = new SpeechClip(0, 3500, 'Bonjour', { test: translation });
		track.clips.push(clip);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		vi.mocked(invoke).mockImplementation(async (command) => {
			expect(command).toBe('run_ai_project_translation_batch_streaming');
			if (changed)
				getProjectSession(project).history.track('manual edit', () => {
					clip.setParts([textPart('Correction')]);
				});
			return { parsed: { i: [{ i: 0, f: ['Hello'], c: [], q: [], issue: '' }] } };
		});
		const modal = render(AskIAModal, { close: vi.fn(), edition });
		await modal.getByRole('tab', { name: 'Personal key' }).click();
		await modal.getByRole('button', { name: 'Translate video', exact: true }).click();
		await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
		if (changed) {
			await expect
				.element(
					modal.getByText(
						'The project or subtitles changed during translation. Run the translation again.'
					)
				)
				.toBeVisible();
			expect(translation.textPart(clip.parts[0].id).text).toBe('');
			expect(ProjectService.save).not.toHaveBeenCalled();
		} else {
			await vi.waitFor(() => expect(translation.textPart(clip.parts[0].id).text).toBe('Hello'));
			expect(ProjectService.save).toHaveBeenCalledWith(project);
		}
	}
);

test('lets users apply and undo excerpt proposals on a portrait screen', async () => {
	await page.viewport(390, 844);
	track.clips.push(new SpeechClip(1200, 3700, 'Welcome'));
	vi.mocked(invoke).mockResolvedValue({
		ranges: [{ from: 1, to: 1, title: 'Introduction', context: 'Welcome to our viewers' }]
	});
	const close = vi.fn();
	const modal = render(MeaningExportModal, { close });
	await modal.getByRole('tab', { name: 'Personal key' }).click();
	await modal.getByRole('button', { name: 'Suggest excerpts' }).click();
	await modal.getByRole('button', { name: 'Use these suggestions' }).click();
	expect(close).toHaveBeenCalledOnce();
	expect(project.projectEditorState.export.meaningRanges[0]).toMatchObject({
		title: 'Introduction',
		startTime: 1200,
		endTime: 3700,
		durationMs: 2500
	});
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(project.projectEditorState.export.meaningRanges).toHaveLength(0);
});
