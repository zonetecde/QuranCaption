import Assistant from '$lib/components/ai/Assistant.svelte';
import CommunityNotice from '$lib/components/ai/CommunityNotice.svelte';
import { communityResponse, incoming, storedNotices, consentKey } from '$lib/services/ai/community';
import { ProjectService } from '$lib/services/project/ProjectService';
import { cleanup, render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../../../../../src/app.css';
import 'material-icons/iconfont/material-icons.css';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { listen } from '@tauri-apps/api/event';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { VideoStyle } from '$lib/classes/styles';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType, ProjectEditorTabs } from '$lib/classes/enums';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { ToolTask } from '$lib/components/modals/background.svelte';
import AskIAModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AskIAModal.svelte';
import AiBoldModal from '$lib/components/projectEditor/tabs/styleEditor/AiBoldModal.svelte';
import AiTranslationReviewModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AiTranslationReviewModal.svelte';
import AiWbwTranslationModal from '$lib/components/projectEditor/tabs/translationsEditor/modal/AiWbwTranslationModal.svelte';
import AiSubtitleSplitModal from '$lib/components/projectEditor/tabs/subtitlesEditor/modal/AiSubtitleSplitModal.svelte';
import ExportVideo from '$lib/components/projectEditor/tabs/export/ExportVideo.svelte';
import {
	buildAiWbwTranslationCandidates,
	runAiWbwTranslationBatchStreaming
} from '$lib/services/ai/AiWbwTranslationMappingService';
import {
	applyAiSubtitleSplitValidationSuccess,
	buildAiSubtitleSplitCandidates,
	runAiSubtitleSplitBatchStreaming
} from '$lib/services/ai/AiSubtitleSplittingService';
import { buildMeaningExportVerses } from '$lib/services/export/MeaningExportRangeService';

vi.mock('$lib/services/ai/AiWbwTranslationMappingService', { spy: true });
vi.mock('$lib/services/ai/AiSubtitleSplittingService', { spy: true });
vi.mock('$lib/services/export/MeaningExportRangeService', { spy: true });
vi.mock('$lib/services/app/UserAttentionService', () => ({ notifyLongTaskCompletion: vi.fn() }));
// L’aperçu déclenche des requêtes natives de polices étrangères au protocole IA testé ici.
vi.mock('$lib/components/projectEditor/tabs/export/ExportPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/tabs/styleEditor/Style.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));
vi.mock('@tauri-apps/api/event', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/event')>()),
	listen: vi.fn().mockResolvedValue(vi.fn())
}));
vi.mock('@tauri-apps/plugin-opener', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-opener')>()),
	openUrl: vi.fn().mockResolvedValue(undefined)
}));

const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');
const originalSettings = globalState.settings;
let copied = '';

/**
 * Creates an untrimmed project using a controlled source translation.
 * @param {string} source Original edition text.
 * @param {number} verseCount Number of verses to include.
 * @returns {Project} Project opened in the editor.
 */
function setupProject(source = 'Source words', verseCount = 1): Project {
	const track = new SubtitleTrack();
	track.clips = Array.from({ length: verseCount }, (_, verse) => [
		new SubtitleClip(
			verse * 4000,
			verse * 4000 + 2000,
			1,
			verse + 1,
			0,
			0,
			'الأول',
			[],
			false,
			false,
			{ [edition.name]: new VerseTranslation(source, 'to review') }
		),
		new SubtitleClip(
			verse * 4000 + 2000,
			verse * 4000 + 4000,
			1,
			verse + 1,
			1,
			1,
			'الثاني',
			[],
			false,
			true,
			{ [edition.name]: new VerseTranslation(source, 'to review') }
		)
	]).flat();
	const project = new Project(
		new ProjectDetail('Manual translation', 'Speaker'),
		new ProjectContent(
			new Timeline([track, new AssetTrack(TrackType.Audio), new AssetTrack(TrackType.Video)])
		)
	);
	project.content.projectTranslation.addedTranslationEditions = [edition];
	project.content.projectTranslation.versesTranslations[edition.name] = Object.fromEntries(
		Array.from({ length: verseCount }, (_, index) => [`1:${index + 1}`, source])
	);
	globalState.currentProject = project;
	vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	ProjectHistoryManager.resetForCurrentProject();
	return project;
}

/**
 * Builds a complete reply for the prompt currently copied to the clipboard.
 * @param {string} verseKey Verse returned by this batch.
 * @param {string[]} texts Translation spans for its two segments.
 * @returns {string} Reply with the exact prompt identifier.
 */
function reply(verseKey = '1:1', texts = ['Source', 'words']): string {
	return JSON.stringify({
		requestId: copied.match(/"requestId":"([^"]+)"/)![1],
		result: {
			verses: [{ verseKey, segments: texts.map((text, i) => ({ i, text })) }]
		}
	});
}

beforeEach(async () => {
	await page.viewport(1280, 900);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
	vi.mocked(invoke).mockResolvedValue('Hidden instructions');
	vi.mocked(listen).mockResolvedValue(vi.fn());
	vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async (text) => {
		copied = text;
	});
	copied = '';
	setupProject();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.mocked(invoke).mockReset();
	vi.unstubAllGlobals();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

/**
 * Wraps any feature response using the currently copied prompt identifier.
 * @param {unknown} result Feature-specific JSON result.
 * @returns {string} Complete response envelope.
 */
function featureReply(result: unknown): string {
	return JSON.stringify({ requestId: copied.match(/"requestId":"([^"]+)"/)![1], result });
}

test('runs manual bold with the API validator and supports undo', async () => {
	const close = vi.fn();
	const component = render(AiBoldModal, { close });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	const input = component.getByRole('textbox', { name: '2. Paste the full reply here' });
	await input.fill(featureReply({ segments: [{ segmentIndex: 0, boldWordIndexes: [99] }] }));
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.element(component.getByRole('button', { name: 'Copy retry prompt' })).toBeVisible();
	await input.fill(
		featureReply({
			segments: [
				{ segmentIndex: 0, boldWordIndexes: [0] },
				{ segmentIndex: 1, boldWordIndexes: [] }
			]
		})
	);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(
		(globalState.getSubtitleClips[0].translations[edition.name] as VerseTranslation)
			.inlineStyleRuns?.[0].bold
	).toBe(true);
	expect(
		vi.mocked(invoke).mock.calls.every(([command]) => command === 'prepare_manual_ai_prompt')
	).toBe(true);
	expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({ kind: 'translation_bold' });
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(
		(globalState.getSubtitleClips[0].translations[edition.name] as VerseTranslation).inlineStyleRuns
	).toEqual([]);
});

test('reviews translations manually using the existing issue marking and undo', async () => {
	globalState.getSubtitleClips.forEach((clip) => {
		clip.translations[edition.name].status = 'ai trimmed';
	});
	const close = vi.fn();
	const component = render(AiTranslationReviewModal, { close });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill(
		featureReply({
			issues: [{ id: 0, reason: 'semantic_mismatch' }]
		})
	);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(
		globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
	).toEqual(['to review', 'ai trimmed']);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getSubtitleClips[0].translations[edition.name].status).toBe('ai trimmed');
});

test('maps WBW manually with the same indexed ranges and undo', async () => {
	const subtitle = globalState.getSubtitleClips[0];
	vi.mocked(buildAiWbwTranslationCandidates).mockResolvedValue([
		{
			segmentIndex: 0,
			verseKey: '1:1',
			startTime: 0,
			endTime: 2000,
			segmentArabic: subtitle.text,
			arabicWords: [{ index: 0, arabic: subtitle.text, helper: 'Source' }],
			translationText: 'Source words',
			translationIndexed: '0:Source 1:words',
			translationUnits: ['Source', 'words'],
			wordCount: 2,
			arabicWordCount: 1,
			subtitle
		}
	]);
	const close = vi.fn();
	const component = render(AiWbwTranslationModal, { close });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await expect
		.element(component.getByRole('button', { name: 'Prepare prompts', exact: true }))
		.toBeEnabled();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill(
		featureReply({
			s: [{ i: 0, r: [{ i: 0, s: 0, e: 1 }] }]
		})
	);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect((subtitle.translations[edition.name] as VerseTranslation).wbwRanges).toEqual([
		{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 1 }
	]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(
		(globalState.getSubtitleClips[0].translations[edition.name] as VerseTranslation).wbwRanges
	).toEqual([]);
});

test('runs WBW again for only the segment that failed', async () => {
	globalState.settings!.aiTranslationSettings.openAiApiKey = 'test-key';
	globalState.settings!.aiTranslationSettings.textAiApiEndpoint = 'https://test.invalid';
	const subtitles = globalState.getSubtitleClips;
	const links = () =>
		subtitles.map(
			(subtitle) => (subtitle.translations[edition.name] as VerseTranslation).wbwRanges.length
		);
	const build = vi
		.mocked(buildAiWbwTranslationCandidates)
		.mockClear()
		.mockResolvedValue(
			subtitles.map((subtitle, segmentIndex) => ({
				segmentIndex,
				verseKey: '1:1',
				startTime: subtitle.startTime,
				endTime: subtitle.endTime,
				segmentArabic: subtitle.text,
				arabicWords: [{ index: 0, arabic: subtitle.text, helper: 'Source' }],
				translationText: 'Source words',
				translationIndexed: '0:Source 1:words',
				translationUnits: ['Source', 'words'],
				wordCount: 2,
				arabicWordCount: 1,
				subtitle
			}))
		);
	// The first answer leaves out the second segment.
	let answered = [0];
	const run = vi
		.mocked(runAiWbwTranslationBatchStreaming)
		.mockClear()
		.mockImplementation(async ({ batchId }) => ({
			batchId,
			rawText: '',
			parsed: { s: answered.map((i) => ({ i, r: [{ i: 0, s: 0, e: 1 }] })) }
		}));
	const sent = () => run.mock.calls.map(([{ batch }]) => batch.s.map((segment) => segment.i));
	const component = render(AiWbwTranslationModal, { close: vi.fn() });
	await component.getByRole('tab', { name: 'Personal key' }).click();
	const include = component.getByRole('checkbox', {
		name: 'Include segments that already have word links'
	});
	await expect.element(include).toBeChecked();
	await include.click();

	const button = component.getByRole('button', { name: 'Run AI WBW Translation', exact: true });
	await button.click();
	await expect
		.element(component.getByText('1/2 segments updated. 1 segment had issues.'))
		.toBeVisible();
	await expect.element(button).toBeEnabled();
	expect(links()).toEqual([1, 0]);

	answered = [1];
	await button.click();
	await expect
		.element(component.getByText('1/1 segment updated. 0 segments had issues.'))
		.toBeVisible();
	expect(links()).toEqual([1, 1]);
	expect(sent()).toEqual([[0, 1], [1]]);

	// Nothing is left until linked segments are included again.
	await expect.element(button).toBeDisabled();
	await include.click();
	await expect.element(button).toBeEnabled();
	expect(build).toHaveBeenCalledTimes(1);
});

test.each(['switch', 'edit'])(
	'stops a multi-batch semantic split after an independent project %s',
	async (mode) => {
		const source = globalState.currentProject!;
		globalState.settings!.aiTranslationSettings.openAiApiKey = 'test-key';
		globalState.settings!.aiTranslationSettings.textAiApiEndpoint = 'https://test.invalid';
		// Each candidate occupies a separate batch (500 words maximum).
		source.projectEditorState.subtitlesEditor.aiSemanticSplitMaxWords = 5;
		const candidates = globalState.getSubtitleClips.map((subtitle, segmentIndex) => {
			subtitle.endWordIndex = 254;
			return {
				segmentIndex,
				verseKey: '1:1',
				startTime: subtitle.startTime,
				endTime: subtitle.endTime,
				wordCount: 255,
				maxWords: 5,
				words: Array.from({ length: 255 }, (_, index) => ({ index, arabic: 'word' })),
				subtitle
			};
		});
		vi.mocked(buildAiSubtitleSplitCandidates).mockResolvedValue(candidates);
		const run = vi
			.mocked(runAiSubtitleSplitBatchStreaming)
			.mockClear()
			.mockImplementation(async ({ batchId }) => {
				if (mode === 'switch') setupProject();
				return {
					batchId,
					rawText: '',
					parsed: { s: [{ i: 0, e: Array.from({ length: 51 }, (_, index) => 5 * index + 4) }] }
				};
			});
		const apply = vi
			.mocked(applyAiSubtitleSplitValidationSuccess)
			.mockClear()
			.mockImplementation(async () => {
				ProjectHistoryManager.track('rename', () => (source.detail.name = 'Edited'));
				return { appliedSegments: 0, appliedSplits: 0, erroredSegments: 1, errors: [] };
			});
		const component = render(AiSubtitleSplitModal, { close: vi.fn() });
		await component.getByRole('tab', { name: 'Personal key' }).click();
		const button = component.getByRole('button', { name: 'Run AI split', exact: true });
		await button.click();
		await expect.element(button).toBeEnabled();
		expect(run).toHaveBeenCalledTimes(1);
		if (mode === 'switch') expect(apply).not.toHaveBeenCalled();
		else {
			expect(apply).toHaveBeenCalledWith([expect.anything()], source, expect.any(Function));
			expect(source.detail.name).toBe('Edited');
			expect(ProjectHistoryManager.undo()).toBe(true);
		}
	}
);

test('validates semantic split boundaries manually and cancels without editing subtitles', async () => {
	const subtitle = globalState.getSubtitleClips[0];
	subtitle.endWordIndex = 5;
	vi.mocked(buildAiSubtitleSplitCandidates)
		.mockClear()
		.mockResolvedValue([
			{
				segmentIndex: 0,
				verseKey: '1:1',
				startTime: 0,
				endTime: 2000,
				wordCount: 6,
				maxWords: 5,
				words: Array.from({ length: 6 }, (_, index) => ({ index, arabic: `word${index}` })),
				subtitle
			}
		]);
	const component = render(AiSubtitleSplitModal, { close: vi.fn() });
	const slider = component.container.querySelector<HTMLInputElement>('input[type="range"]')!;
	const limit = component.container.querySelector<HTMLInputElement>('#ai-split-max-words')!;
	const metrics = ['Segments', 'Words', 'Resulting chunks'];
	for (const [value, segments, words, chunks] of [
		['2', '1', '6', '3'],
		['6', '0', '0', '0'],
		['5', '1', '6', '2']
	]) {
		slider.value = value;
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		await expect.poll(() => limit.value).toBe(value);
		expect(
			metrics.map(
				(label) =>
					component.getByText(label, { exact: true }).element().nextElementSibling?.textContent
			)
		).toEqual([segments, words, chunks]);
	}
	expect(buildAiSubtitleSplitCandidates).toHaveBeenCalledTimes(1);
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await expect
		.element(component.getByRole('button', { name: 'Prepare prompts', exact: true }))
		.toBeEnabled();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	await component
		.getByRole('textbox', { name: '2. Paste the full reply here' })
		.fill(featureReply({ s: [{ i: 0, e: [5] }] }));
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.element(component.getByRole('button', { name: 'Copy retry prompt' })).toBeVisible();
	await component.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect
		.element(component.getByRole('button', { name: 'Prepare prompts', exact: true }))
		.toBeEnabled();
	expect(globalState.getSubtitleClips).toHaveLength(2);
	expect(subtitle.endWordIndex).toBe(5);
});

test.each(['missing-key', 'quota-error', 'success'])(
	'configures meaning ranges before requesting AI suggestions: %s',
	async (mode) => {
		vi.spyOn(VerseRange.prototype, 'toString').mockReturnValue('Surah 1: 1');
		vi.mocked(buildMeaningExportVerses).mockResolvedValue([
			{
				key: '1:1',
				surah: 1,
				verse: 1,
				startTime: 0,
				endTime: 4000,
				durationMs: 4000,
				arabic: 'Source'
			}
		]);
		globalState.currentProject!.content.videoStyle = await VideoStyle.getDefaultVideoStyle(
			globalState.getProjectTranslation.addedTranslationEditions
		);
		globalState.currentProject!.projectEditorState.currentTab = ProjectEditorTabs.Export;
		globalState.getExportState.exportRangeMode = 'meaning';
		globalState.settings!.persistentUiState.videoExportFolder = 'C:/exports';
		globalState.settings!.aiTranslationSettings.openAiApiKey =
			mode === 'missing-key' ? '' : 'test-key';
		const fetchMock = vi.fn().mockResolvedValue(
			mode === 'quota-error'
				? new Response('', { status: 429 })
				: Response.json({
						choices: [{ message: { content: '{"ranges":[{"start":"1:1","end":"1:1"}]}' } }]
					})
		);
		vi.stubGlobal('fetch', fetchMock);
		const component = render(ExportVideo);
		const open = component.getByRole('button', { name: 'Generate meaning ranges', exact: true });
		localStorage.removeItem(consentKey);
		expect(component.container.querySelector('.ai-access')).toBeNull();
		await open.click();
		expect(fetchMock).not.toHaveBeenCalled();
		const modal = page.getByRole('dialog', { name: 'Generate meaning ranges' });
		if (mode === 'success') {
			await modal.getByRole('spinbutton').fill('12');
			await modal.getByRole('button', { name: 'Cancel', exact: true }).last().click();
			expect(globalState.getExportState.meaningMaxDurationSeconds).toBe(60);
			expect(fetchMock).not.toHaveBeenCalled();
			await open.click();
		}
		await modal
			.getByRole('tab', { name: mode === 'missing-key' ? 'Copy and paste' : 'Personal key' })
			.click();
		const submit = modal.getByRole('button', {
			name: mode === 'missing-key' ? 'Prepare prompts' : 'Generate meaning ranges',
			exact: true
		});
		const duration = modal.getByRole('spinbutton');
		await duration.fill('0');
		await expect.element(submit).toBeDisabled();
		await duration.fill('45');
		await modal.getByText('Include all verses', { exact: true }).click();
		await submit.click();
		if (mode !== 'success') {
			await expect
				.element(page.getByRole('button', { name: 'Copy prompt', exact: true }))
				.toBeVisible();
			await page.getByRole('button', { name: 'Copy prompt', exact: true }).click();
			expect(copied).toContain('You are a Quran video semantic range assistant.');
			await page
				.getByRole('textbox', { name: '2. Paste the full reply here' })
				.fill(featureReply({ ranges: [{ start: '1:1', end: '1:1' }] }));
			await page.getByRole('button', { name: 'Check reply and continue' }).click();
		}
		await expect.poll(() => globalState.getExportState.meaningRanges.length).toBe(1);
		await expect.poll(() => document.querySelector('.modal-wrapper')).toBeNull();
		expect(globalState.getExportState.meaningMaxDurationSeconds).toBe(45);
		expect(globalState.getExportState.includeAllMeaningVerses).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(mode === 'missing-key' ? 0 : 1);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(globalState.getExportState.meaningRanges).toEqual([]);
	}
);

test('selects Community AI before consent and keeps its content in sync with the active tab', async () => {
	localStorage.removeItem(consentKey);
	globalState.settings!.aiTranslationSettings.openAiApiKey = 'test-key';
	globalState.settings!.aiTranslationSettings.activeModalTab = 'manual';
	const modal = render(AskIAModal, { close: vi.fn(), edition });
	const community = modal.getByRole('tab', { name: 'Community AI' });
	const personal = modal.getByRole('tab', { name: 'Personal key' });
	const accept = modal.getByRole('button', { name: 'Accept and continue' });
	const send = modal.getByRole('button', { name: 'Send', exact: true });
	const run = modal.getByRole('button', { name: 'Run Advanced AI Trimming' });
	try {
		await expect.element(community).toHaveAttribute('aria-selected', 'true');
		await expect.element(accept).toBeVisible();
		await expect.element(send).toBeDisabled();
		await expect.element(run).not.toBeInTheDocument();
		await personal.click();
		await expect.element(run).toBeVisible();
		await expect.element(accept).not.toBeInTheDocument();
		await community.click();
		await expect.element(community).toHaveAttribute('aria-selected', 'true');
		await expect.element(run).not.toBeInTheDocument();
		await expect.element(send).toBeDisabled();
		await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect.element(personal).toHaveAttribute('aria-selected', 'true');
		expect(localStorage.getItem(consentKey)).toBeNull();
		await community.click();
		await accept.click();
		await expect.element(send).toBeEnabled();
		await expect.element(accept).not.toBeInTheDocument();
	} finally {
		localStorage.removeItem(consentKey);
	}
});

test('keeps the API workflow and automatically applies the final reply in one undoable operation', async () => {
	const close = vi.fn();
	const component = render(AskIAModal, { close, edition });
	await component.getByRole('tab', { name: 'Personal key' }).click();
	await expect
		.element(component.getByRole('button', { name: 'Run Advanced AI Trimming' }))
		.toBeVisible();
	expect(component.container.textContent).not.toContain('Legacy AI Mapping');
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	const input = component.getByRole('textbox', { name: '2. Paste the full reply here' });
	await expect.element(input).toBeVisible();
	await expect
		.element(component.getByRole('button', { name: 'Check reply and continue' }))
		.toBeDisabled();
	expect(component.container.textContent).not.toContain('Hidden instructions');
	await component.getByRole('button', { name: 'Open ChatGPT' }).click();
	expect(openUrl).toHaveBeenCalledWith('https://chatgpt.com/');
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	await input.fill('{incomplete');
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.element(component.getByRole('button', { name: 'Copy retry prompt' })).toBeVisible();
	await input.fill(reply().replace(/"requestId":"[^"]+"/, '"requestId":"wrong"'));
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect
		.element(component.getByText('This reply does not match this prompt.', { exact: false }))
		.toBeVisible();
	await input.fill(reply());
	expect(globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].text)).toEqual([
		'Source words',
		'Source words'
	]);
	expect(
		vi.mocked(invoke).mock.calls.every(([command]) => command === 'prepare_manual_ai_prompt')
	).toBe(true);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].text)).toEqual([
		'Source',
		'words'
	]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].text)).toEqual([
		'Source words',
		'Source words'
	]);
});

test.each([
	['```json\n', '\n```'],
	['Here is the JSON response:\n', '\nThe response is complete.'],
	['Here is the response:\n```json\n', '\n```\nThe response is complete.']
])('cleans pasted replies wrapped in %s and %s before validation', async (prefix, suffix) => {
	const close = vi.fn();
	const component = render(AskIAModal, { close, edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	const input = component.getByRole('textbox', { name: '2. Paste the full reply here' });
	const json = reply();
	await input.fill(prefix + json + suffix);
	await expect.element(input).toHaveValue(prefix + json + suffix);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
});

test('repairs Gemini text quotes before removing unit indexes and automatically applying translations', async () => {
	setupProject('He said: "Hello".');
	const close = vi.fn();
	const component = render(AskIAModal, { close, edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	const response = reply('1:1', ['0:He 1:said:', '2:"Hello".']).replace(/\\"/g, '"');
	const input = component.getByRole('textbox', { name: '2. Paste the full reply here' });
	await input.fill(response);
	await expect.element(input).toHaveValue(response);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].text)).toEqual([
		'He said:',
		'"Hello".'
	]);
	expect(
		globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
	).toEqual(['ai trimmed', 'ai trimmed']);
});

test('keeps accepted batches when the next reply must be regenerated, then cancels without partial edits', async () => {
	const words = Array.from({ length: 101 }, (_, index) => `word${index}`);
	const source = words.join(' ');
	setupProject(source, 2);
	const component = render(AskIAModal, { close: vi.fn(), edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	const slider = component.container.querySelector('#manual-ai-batch-size') as HTMLInputElement;
	slider.value = '100';
	slider.dispatchEvent(new Event('input', { bubbles: true }));
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	const firstReply = reply('1:1', [words.slice(0, 50).join(' '), words.slice(50).join(' ')]);
	await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill(firstReply);
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.poll(() => vi.mocked(invoke).mock.calls.length).toBe(2);
	await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
	await component
		.getByRole('textbox', { name: '2. Paste the full reply here' })
		.fill(reply('1:2', ['words']));
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.element(component.getByRole('button', { name: 'Copy retry prompt' })).toBeVisible();
	await component.getByRole('button', { name: 'Prompt 1', exact: true }).click();
	expect((component.getByRole('textbox').element() as HTMLTextAreaElement).value).toBe(firstReply);
	await component.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect
		.element(component.getByRole('button', { name: 'Prepare prompts', exact: true }))
		.toBeEnabled();
	expect(
		globalState.getSubtitleClips.every((clip) => clip.translations[edition.name].text === source)
	).toBe(true);
	expect(ProjectService.saveAndIndex).not.toHaveBeenCalled();
});

test.each([
	['missing tail', ['Source', 'words'], 'Source words missing', 'ai trimmed'],
	['duplicate', ['Source words', 'words'], 'Source words', 'ai error'],
	['duplicate and missing tail', ['Source', 'Source'], 'Source words', 'ai error'],
	['unmappable text', ['Source words', 'Source invented'], 'Source words', 'ai trimmed']
] as const)(
	'accepts content errors and marks only affected translations on application: %s',
	async (_, texts, source, first) => {
		setupProject(source);
		const close = vi.fn();
		const component = render(AskIAModal, { close, edition });
		await component.getByRole('tab', { name: 'Copy and paste' }).click();
		await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
		await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
		await component
			.getByRole('textbox', { name: '2. Paste the full reply here' })
			.fill(reply('1:1', [...texts]));
		expect(
			globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
		).toEqual(['to review', 'to review']);
		await component.getByRole('button', { name: 'Check reply and continue' }).click();
		await expect.poll(() => close.mock.calls.length).toBe(1);
		expect(
			globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
		).toEqual([first, 'ai error']);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(
			globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
		).toEqual(['to review', 'to review']);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(
			globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].status)
		).toEqual([first, 'ai error']);
	}
);

test('prepares all prompt tabs, keeps drafts and applies once after out-of-order validation', async () => {
	const words = Array.from({ length: 101 }, (_, index) => `word${index}`);
	const source = words.join(' ');
	setupProject(source, 3);
	vi.mocked(invoke)
		.mockResolvedValueOnce('First batch instructions')
		.mockResolvedValueOnce('Second batch instructions')
		.mockResolvedValueOnce('Third batch instructions');
	const close = vi.fn();
	const component = render(AskIAModal, { close, edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	const slider = component.container.querySelector('#manual-ai-batch-size') as HTMLInputElement;
	slider.value = '100';
	slider.dispatchEvent(new Event('input', { bubbles: true }));
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	const first = component.getByRole('button', { name: 'Prompt 1', exact: true });
	const second = component.getByRole('button', { name: 'Prompt 2', exact: true });
	const third = component.getByRole('button', { name: 'Prompt 3', exact: true });
	const input = component.getByRole('textbox', { name: '2. Paste the full reply here' });
	const copyPrompt = component.getByRole('button', { name: 'Copy prompt', exact: true });
	const check = component.getByRole('button', { name: 'Check reply and continue' });
	await expect.element(first).toHaveAttribute('aria-current', 'step');
	await expect.element(second).toBeVisible();
	await expect.element(third).toBeVisible();
	const texts = [words.slice(0, 50).join(' '), words.slice(50).join(' ')];
	await copyPrompt.click();
	const firstReply = reply('1:1', texts);
	await input.fill(firstReply);
	await second.click();
	await copyPrompt.click();
	const secondReply = reply('1:2', texts);
	await input.fill(secondReply);
	await third.click();
	await copyPrompt.click();
	const thirdReply = reply('1:3', texts);
	await input.fill(firstReply);
	await check.click();
	await expect.element(third).toHaveAttribute('aria-current', 'step');
	await expect.element(component.getByText('This reply does not match this prompt.')).toBeVisible();
	await input.fill(thirdReply);
	await check.click();
	await expect.element(first).toHaveAttribute('aria-current', 'step');
	await expect.element(input).toHaveValue(firstReply);
	expect(ProjectService.saveAndIndex).not.toHaveBeenCalled();
	expect(close).not.toHaveBeenCalled();
	expect(
		globalState.getSubtitleClips.every((clip) => clip.translations[edition.name].text === source)
	).toBe(true);
	await check.click();
	await expect.element(second).toHaveAttribute('aria-current', 'step');
	await expect.element(input).toHaveValue(secondReply);
	await third.click();
	await expect.element(input).toHaveValue(thirdReply);
	await expect.element(input).toHaveAttribute('readonly');
	await second.click();
	await check.click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	expect(ProjectService.saveAndIndex).toHaveBeenCalledTimes(1);
	expect(globalState.getSubtitleClips.map((clip) => clip.translations[edition.name].text)).toEqual([
		...texts,
		...texts,
		...texts
	]);
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(
		globalState.getSubtitleClips.every((clip) => clip.translations[edition.name].text === source)
	).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(false);
});

test('selects every verse by default and counts the chosen verses when their timings overlap', async () => {
	setupProject('Source words', 3);
	// An earlier verse can extend beyond the last one when it occurs again in the timeline.
	globalState.getSubtitleClips[3].endTime = 14000;
	const component = render(AskIAModal, { close: vi.fn(), edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	const end = component.getByRole('slider', { name: 'To Ayah', exact: true });
	await expect.element(end).toHaveAttribute('aria-valuetext', '1:3');
	expect((end.element() as HTMLElement).style.left).toBe('100%');
	await expect.element(component.getByText('3 items selected', { exact: true })).toBeVisible();
	end.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
	await expect.element(end).toHaveAttribute('aria-valuetext', '1:2');
	await expect.element(component.getByText('2 items selected', { exact: true })).toBeVisible();
	component
		.getByRole('slider', { name: 'From Ayah', exact: true })
		.element()
		.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await expect.element(component.getByText('1 item selected', { exact: true })).toBeVisible();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await expect.poll(() => vi.mocked(invoke).mock.calls.length).toBe(1);
	expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({
		request: { batch: { verses: [{ verseKey: '1:2' }] } }
	});
});

test('only requests the selected occurrence when a verse appears again later', async () => {
	setupProject('Source words', 3);
	for (const clip of globalState.getSubtitleClips.slice(4)) clip.verse = 1;
	const component = render(AskIAModal, { close: vi.fn(), edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	const end = component.getByRole('slider', { name: 'To Ayah', exact: true });
	end.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
	await expect.element(component.getByText('1 item selected', { exact: true })).toBeVisible();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await expect
		.element(component.getByRole('button', { name: 'Copy prompt', exact: true }))
		.toBeVisible();
	expect(vi.mocked(invoke).mock.calls).toHaveLength(1);
	expect(vi.mocked(invoke).mock.calls[0][1]).toMatchObject({
		request: { batch: { verses: [{ verseKey: '1:1' }] } }
	});
});

test('does not send a different occurrence when the selection becomes ineligible', async () => {
	setupProject('Source words', 2);
	const component = render(AskIAModal, { close: vi.fn(), edition });
	await component.getByRole('tab', { name: 'Copy and paste' }).click();
	const end = component.getByRole('slider', { name: 'To Ayah', exact: true });
	end.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
	await expect.element(component.getByText('1 item selected', { exact: true })).toBeVisible();
	for (const clip of globalState.getSubtitleClips.slice(0, 2)) {
		clip.translations[edition.name].status = 'reviewed';
	}
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	expect(invoke).not.toHaveBeenCalled();
	await expect
		.element(
			component.getByText('The project, subtitles or translations changed.', { exact: false })
		)
		.toBeVisible();
});

test.each([false, true])(
	'only requests the selected personal-key occurrence and rejects stale work (changed: %s)',
	async (changed) => {
		setupProject('Source words', 3);
		const [first, second, ...rest] = globalState.getSubtitleClips;
		for (const clip of rest.slice(2)) clip.verse = 1;
		globalState.settings!.aiTranslationSettings.openAiApiKey = 'test-key';
		const target = document.body.appendChild(document.createElement('div'));
		const task = new ToolTask(target);
		const component = render(AskIAModal, {
			target,
			props: { close: vi.fn(), edition },
			context: new Map([[ToolTask, task]])
		});
		try {
			await component.getByRole('tab', { name: 'Personal key' }).click();
			const end = component.getByRole('slider', { name: 'To Ayah', exact: true });
			end.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
			const run = component.getByRole('button', { name: 'Run Advanced AI Trimming' });
			const pending = Promise.withResolvers<unknown>();
			vi.mocked(invoke).mockReturnValueOnce(pending.promise);
			await run.click();
			const command = 'run_advanced_ai_trim_batch_streaming';
			await expect.poll(() => task.active).toBe(true);
			const request = vi.mocked(invoke).mock.calls.find(([name]) => name === command);
			if (changed)
				globalState.currentProject!.content.projectTranslation.versesTranslations[edition.name][
					'1:1'
				] = 'Changed source';
			const parsed = {
				verses: [
					{
						verseKey: '1:1',
						segments: [
							{ i: 0, text: 'Source' },
							{ i: 1, text: 'words' }
						]
					}
				]
			};
			pending.resolve({ parsed, rawText: JSON.stringify(parsed) });
			await expect.poll(() => task.active).toBe(false);
			expect(request?.[1]).toMatchObject({ request: { batch: { verses: [{ verseKey: '1:1' }] } } });
			expect(first.translations[edition.name].text).toBe(changed ? 'Source words' : 'Source');
			expect(second.translations[edition.name].text).toBe(changed ? 'Source words' : 'words');
			expect(rest.every((clip) => clip.translations[edition.name].text === 'Source words')).toBe(
				true
			);
			if (!changed) {
				await run.click();
				await run.click();
				expect(vi.mocked(invoke).mock.calls.filter(([name]) => name === command)).toHaveLength(1);
			}
		} finally {
			task.stop();
			task.remove();
			await component.unmount();
			target.remove();
		}
	}
);

test.each(['subtitle', 'reference translation', 'target translation'])(
	'rejects replies after the requested %s changes',
	async (changed) => {
		const component = render(AskIAModal, { close: vi.fn(), edition });
		await component.getByRole('tab', { name: 'Copy and paste' }).click();
		await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
		await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
		await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill(reply());
		const [first, second] = globalState.getSubtitleClips;
		if (changed === 'subtitle') first.text = 'Changed source';
		else if (changed === 'reference translation')
			globalState.currentProject!.content.projectTranslation.versesTranslations[edition.name][
				'1:1'
			] = 'Changed source';
		else first.translations[edition.name].text = 'Changed target';
		await component.getByRole('button', { name: 'Check reply and continue' }).click();
		await expect
			.element(
				component.getByText('The project, subtitles or translations changed.', { exact: false })
			)
			.toBeVisible();
		await expect
			.element(component.getByRole('button', { name: 'Prepare prompts', exact: true }))
			.toBeVisible();
		expect(first.translations[edition.name].text).toBe(
			changed === 'target translation' ? 'Changed target' : 'Source words'
		);
		expect(second.translations[edition.name].text).toBe('Source words');
	}
);

test('applies an AI trim to its original project after editing another edition and opening another project', async () => {
	const original = globalState.currentProject!;
	const [first, second] = globalState.getSubtitleClips;
	const target = document.body.appendChild(document.createElement('div'));
	const task = new ToolTask(target);
	const close = vi.fn();
	const component = render(AskIAModal, {
		target,
		props: { close, edition },
		context: new Map([[ToolTask, task]])
	});
	try {
		await component.getByRole('tab', { name: 'Copy and paste' }).click();
		await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
		await component.getByRole('button', { name: 'Copy prompt', exact: true }).click();
		await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill(reply());
		first.translations.other = new VerseTranslation('Edited separately', 'reviewed');
		const other = setupProject('Another project');
		await component.getByRole('button', { name: 'Check reply and continue' }).click();
		await expect.poll(() => task.active).toBe(false);
		expect(close).toHaveBeenCalledOnce();
		expect(ProjectService.saveAndIndex).toHaveBeenCalledWith(original, false);
		expect(first.translations[edition.name].text).toBe('Source');
		expect(second.translations[edition.name].text).toBe('words');
		expect(first.translations.other.text).toBe('Edited separately');
		expect(globalState.currentProject).toBe(other);
		expect(globalState.getSubtitleClips[0].translations[edition.name].text).toBe('Another project');
	} finally {
		task.stop();
		await component.unmount();
		target.remove();
	}
});

test('supports keyboard tabs and keeps retry controls reachable in a narrow window', async () => {
	await page.viewport(540, 900);
	const component = render(AskIAModal, { close: vi.fn(), edition });
	expect(Array.from(component.container.querySelectorAll('[role="tab"]'))).toEqual(
		['Community AI', 'Personal key', 'Copy and paste'].map((name) =>
			component.getByRole('tab', { name, exact: true }).element()
		)
	);
	const apiTab = component.getByRole('tab', { name: 'Personal key', exact: true }).element();
	apiTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await expect
		.element(component.getByRole('tab', { name: 'Copy and paste' }))
		.toHaveAttribute('aria-selected', 'true');
	await component.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	await component.getByRole('textbox', { name: '2. Paste the full reply here' }).fill('invalid');
	await component.getByRole('button', { name: 'Check reply and continue' }).click();
	await expect.element(component.getByRole('button', { name: 'Copy retry prompt' })).toBeVisible();
	const shell = component.container.firstElementChild as HTMLElement;
	expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
});

test('blocks a locked translation before preparing AI prompts', async () => {
	const project = globalState.currentProject!;
	project.content.timeline.translations[edition.name] = { locked: true, name: 'French editing' };
	const modal = render(AskIAModal, { close: vi.fn(), edition });
	await modal.getByRole('tab', { name: 'Copy and paste' }).click();
	const calls = vi.mocked(invoke).mock.calls.length;
	await modal.getByRole('button', { name: 'Prepare prompts', exact: true }).click();
	expect(modal.container.textContent).toContain('Unlock track · French editing');
	expect(vi.mocked(invoke).mock.calls.length).toBe(calls);
});

test('uses all cached segments without sending a model request and waits for approval', async () => {
	localStorage.setItem(consentKey, '1');
	try {
		const fetchMock = vi.fn(async (url: string) => {
			if (url.includes('/limits?'))
				return Response.json([
					{ scope: 'action', unit: 'requests', amount: 3, used: 1, reset: Date.now() + 60000 },
					{
						scope: 'individual',
						period: 'week',
						unit: 'requests',
						amount: 10,
						used: 10,
						reset: Date.now() + 60000
					}
				]);
			return Response.json([
				[
					[0, 0],
					[1, 1]
				]
			]);
		});
		vi.stubGlobal('fetch', fetchMock);
		const close = vi.fn();
		const modal = render(AskIAModal, { close, edition });
		await expect
			.element(modal.getByRole('tab', { name: 'Community AI' }))
			.toHaveAttribute('aria-selected', 'true');
		const balance = modal.getByRole('button', { name: 'Remaining', exact: true });
		await expect.element(balance).toHaveTextContent('0/10 this week');
		await balance.click();
		await expect.element(modal.getByText('2/3', { exact: true })).toBeVisible();
		await expect.element(modal.getByText(/today .* Resets/)).toBeVisible();
		await balance.click();
		await modal.getByRole('button', { name: 'Send', exact: true }).click();
		await expect.element(modal.getByRole('button', { name: 'Apply', exact: true })).toBeVisible();
		expect(globalState.getSubtitleClips[0].translations[edition.name].text).toBe('Source words');
		await modal.getByRole('button', { name: 'Apply', exact: true }).click();
		await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
		expect(fetchMock.mock.calls.filter(([url]) => !url.includes('/limits?'))).toEqual([
			[expect.stringMatching(/trim\/lookup$/), expect.anything()]
		]);
		expect(globalState.getSubtitleClips.map((s) => s.translations[edition.name].text)).toEqual([
			'Source',
			'words'
		]);
	} finally {
		localStorage.removeItem(consentKey);
	}
});

test.each([true, false])(
	'asks before overwriting one edit among 50 community translations (apply: %s)',
	async (apply) => {
		setupProject('Source words', 25);
		localStorage.setItem(consentKey, '1');
		try {
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: string) =>
					Response.json(
						url.includes('/limits?')
							? []
							: Array(25).fill([
									[0, 0],
									[1, 1]
								])
					)
				)
			);
			const modal = render(AskIAModal, { close: vi.fn(), edition });
			await modal.getByRole('button', { name: 'Send', exact: true }).click();
			const applyButton = modal.getByRole('button', { name: 'Apply', exact: true });
			await expect.element(applyButton).toBeVisible();
			const translations = globalState.getSubtitleClips.map(
				(clip) => clip.translations[edition.name]
			);
			translations[24].text = 'My edit';
			const before = translations.map((t) => t.text);
			const confirm = page.getByRole('button', { name: 'Apply AI changes', exact: true });
			await expect.element(confirm).not.toBeInTheDocument();
			await applyButton.click();
			await expect.element(confirm).toBeVisible();
			expect(translations.map((t) => t.text)).toEqual(before);
			await (apply ? confirm : page.getByRole('button', { name: 'Cancel', exact: true })).click();
			await expect.element(confirm).not.toBeInTheDocument();
			if (apply) {
				await expect
					.poll(() => translations.map((t) => t.text))
					.toEqual(Array.from({ length: 50 }, (_, i) => (i % 2 ? 'words' : 'Source')));
				expect(ProjectHistoryManager.undo()).toBe(true);
			}
			expect(translations.map((t) => t.text)).toEqual(before);
		} finally {
			localStorage.removeItem(consentKey);
		}
	}
);

test('shows transient Community AI summaries and clears them before review', async () => {
	localStorage.setItem(consentKey, '1');
	try {
		let final: object;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init: RequestInit) => {
				if (url.includes('/limits?')) return Response.json([]);
				if (url.endsWith('lookup')) return Response.json([null]);
				if (init.method === 'DELETE') return new Response(null, { status: 204 });
				if (init.method === 'POST') {
					const { id, thread, revision, message } = JSON.parse(String(init.body));
					copied = message;
					final = {
						version: 1,
						id,
						thread,
						revision,
						projectId: null,
						usage: [{ model: 'gpt-6-luna', effort: 'high' }],
						result: JSON.parse(reply())
					};
					return Response.json(
						{ pending: true, progress: { summary: '**Checking source text**' } },
						{ status: 202 }
					);
				}
				return Response.json(final);
			})
		);
		const modal = render(AskIAModal, { close: vi.fn(), edition });
		await modal.getByRole('button', { name: 'Send', exact: true }).click();
		await expect.element(modal.getByText('Checking source text', { exact: true })).toBeVisible();
		await expect.element(modal.getByRole('timer')).toBeVisible();
		await expect.element(modal.getByRole('button', { name: 'Apply', exact: true })).toBeVisible();
		await expect
			.element(modal.getByText('Checking source text', { exact: true }))
			.not.toBeInTheDocument();
		await expect.element(modal.getByRole('timer')).not.toBeInTheDocument();
	} finally {
		localStorage.removeItem(consentKey);
		vi.unstubAllGlobals();
	}
});

test('queues administrator notices and AI limits until explicitly acknowledged', async () => {
	loadLocale('fr');
	setLocale('fr');
	render(CommunityNotice);
	const notice = { id: 1, created: Date.now(), reason: 'Ralentissez' };
	localStorage.removeItem('qc.community.notices');
	try {
		await communityResponse('chat', Response.json({ notices: [notice] }));
		await communityResponse('chat', Response.json({ notices: [notice] }));
		expect(storedNotices()).toEqual([notice]);
		for (const data of [
			{ error: 'suspended', expires: Date.now() + 60000, message: 'Pause' },
			{ error: 'suspended', expires: null, message: 'Blocage' },
			{ error: 'limit' }
		]) {
			await expect(
				communityResponse('tool', Response.json(data, { status: 403 }))
			).rejects.toThrow();
		}
		for (const text of ['Ralentissez', 'Pause', 'Blocage', 'Vous avez atteint votre plafond IA.']) {
			await vi.waitFor(() =>
				expect(document.querySelector('dialog[open]')?.textContent).toContain(text)
			);
			const dialog = document.querySelector('dialog[open]')!;
			expect(dialog.querySelectorAll('button')).toHaveLength(1);
			expect(dialog.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false);
			const button = dialog.querySelector('button')!;
			expect(button.textContent).toContain(
				text.startsWith('Vous') ? 'J’ai compris' : 'J’ai pris connaissance du message'
			);
			button.click();
		}
		await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
	} finally {
		incoming.set([]);
		localStorage.removeItem('qc.community.notices');
		setLocale('en');
	}
});

test.each(['reply', 'cancel', 'error'])(
	'keeps the next Dotty draft without sending it on %s',
	async (outcome) => {
		globalState.currentProject = null;
		localStorage.setItem(consentKey, '1');
		const pending = Promise.withResolvers<void>();
		const post = vi.fn(async (body: string) => {
			const { id, thread, revision } = JSON.parse(body);
			await pending.promise;
			if (outcome === 'error') return Response.json({}, { status: 400 });
			return Response.json({
				version: 1,
				id,
				thread,
				revision,
				projectId: null,
				result: { message: 'First reply', links: [] }
			});
		});
		vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) =>
			init?.method === 'POST' ? post(String(init.body)) : Response.json([])
		);
		try {
			const { container } = render(Assistant, { open: true });
			const input = container.querySelector('textarea')!;
			input.value = 'First question';
			input.dispatchEvent(new Event('input'));
			input.form!.requestSubmit();
			await expect.poll(() => post.mock.calls.length).toBe(1);
			expect(input.readOnly || input.disabled).toBe(false);
			expect(input.form!.querySelector('[type="submit"]')).toBeNull();
			input.value = 'Next question';
			input.dispatchEvent(new Event('input'));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
			input.form!.requestSubmit();
			if (outcome === 'cancel')
				input.form!.querySelector<HTMLButtonElement>('.compose button:last-child')!.click();
			pending.resolve();
			await expect.poll(() => input.form!.querySelector('[type="submit"]:enabled')).toBeTruthy();
			if (outcome === 'reply') expect(container.textContent).toContain('First reply');
			expect(input.value).toBe('Next question');
			expect(post).toHaveBeenCalledTimes(1);
		} finally {
			pending.resolve();
			localStorage.removeItem(consentKey);
			localStorage.removeItem('qc.community.chats.1');
		}
	}
);

test('opens Dotty beside the inspector and only minimizes on resize release', async () => {
	const shell = document.createElement('div');
	shell.dataset.display = 'expanded';
	const main = shell.appendChild(document.createElement('main'));
	const inspector = main.appendChild(document.createElement('aside'));
	inspector.className = 'panel-end';
	inspector.style.cssText = 'width:300px;height:500px';
	document.body.appendChild(shell);
	localStorage.removeItem('qc.chat.width');
	try {
		const { container } = render(Assistant, { open: true });
		await expect.poll(() => main.style.marginInlineEnd).toBe('350px');
		expect(inspector.className).toBe('panel-end');
		const divider = container.querySelector<HTMLElement>('.ai-dock .vertical')!;
		const input = container.querySelector('textarea')!;
		input.value = 'Draft';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		divider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 930 }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 980 }));
		await expect.poll(() => main.style.marginInlineEnd).toBe('300px');
		document.dispatchEvent(new PointerEvent('pointerup'));
		divider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 980 }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1090 }));
		await expect.poll(() => container.querySelector('.reduce')?.textContent).toContain('Minimize');
		expect(input.isConnected).toBe(true);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 980 }));
		await expect.poll(() => container.querySelector('.reduce')).toBeNull();
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1090 }));
		document.dispatchEvent(new PointerEvent('pointercancel'));
		await expect.poll(() => main.style.marginInlineEnd).toBe('300px');
		divider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 980 }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1090 }));
		document.dispatchEvent(new PointerEvent('pointerup'));
		await expect.poll(() => container.querySelector('.minimized .rail')).toBeTruthy();
		expect(main.style.marginInlineEnd).toBe('');
		container.querySelector<HTMLButtonElement>('.minimized .rail')!.click();
		await expect.poll(() => main.style.marginInlineEnd).toBe('300px');
		expect(container.querySelector('textarea')!.value).toBe('Draft');
	} finally {
		shell.remove();
		localStorage.removeItem('qc.chat.width');
		localStorage.removeItem('qc.community.chats.1');
	}
});

test('shows global Dotty history and protects proposals from another project', async () => {
	const key = 'qc.community.chats.1';
	const project = globalState.currentProject!;
	const scope = project.kind + '-' + project.detail.id;
	const reply = { message: 'A reply', links: [], proposal: { summary: 'Rename', changes: [] } };
	const messages = [{ id: 'm', question: 'Rename it', reply, state: 'available' }];
	localStorage.setItem(
		key,
		JSON.stringify([
			{ id: 'other', scope: 'speech-999', projectName: 'Lecture', draft: '', messages },
			{ id: 'home', scope: 'home', draft: 'Hello', messages: [] },
			{ id: 'here', scope, draft: '', messages }
		])
	);
	try {
		const chat = render(Assistant, { open: true });
		const history = chat.getByRole('button', { name: 'History' });
		const apply = chat.getByRole('button', { name: 'Apply', exact: true });
		await expect.element(apply).toBeVisible();
		await history.click();
		await chat.getByRole('button', { name: /Rename it.*Lecture/ }).click();
		await expect
			.element(chat.getByText('This conversation started in another project (Lecture).'))
			.toBeVisible();
		await expect.element(apply).not.toBeInTheDocument();
		await history.click();
		await chat.getByRole('button', { name: /Hello.*Home/ }).click();
		await expect
			.element(chat.getByText('This conversation started on the home screen.'))
			.toBeVisible();
		await history.click();
		await chat
			.getByRole('button', { name: /Rename it/ })
			.last()
			.click();
		await expect.element(apply).toBeVisible();
		expect(globalState.currentProject).toBe(project);
		expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(3);
	} finally {
		cleanup();
		localStorage.removeItem(key);
	}
});
