import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { AssetTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { TrackType } from '$lib/classes/enums';
import { textPart, citationPart, quranPart } from '$lib/core/speechParts';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import Settings from '$lib/classes/settings/Settings.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
import * as access from '$lib/services/ai/community';
import { addSpeechTashkeel } from '$lib/services/subtitles/SpeechTashkeel';
import { markClipAsVerified } from '$lib/classes/timeline/clips/Clip.svelte';
import {
	applySubtitleCorrections,
	correctSubtitleCorrectionWarning,
	detectSubtitleCorrections
} from '$lib/services/subtitles/SubtitleCorrectionService';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const originalSettings = globalState.settings;
let track: SpeechTrack;
let project: Project;

/**
 * Produit une correction complète pour tester les réponses du fournisseur.
 * @param {Record<string, unknown>} values Champs à remplacer.
 * @returns {Record<string, unknown>} Proposition IA.
 */
function correction(values: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 1,
		before: 'He read a massage.',
		after: 'He read a message.',
		reason: 'Likely word confusion in context.',
		confidence: 0.99,
		...values
	};
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	track = new SpeechTrack();
	track.clips = [new SpeechClip(1000, 3000, 'He read a massage.')];
	project = new Project(
		new ProjectDetail('Corrections', 'speaker', undefined, undefined, null, null, 'speech'),
		new ProjectContent(new Timeline([track]))
	);
	globalState.currentProject = project;
	globalState.settings = new Settings();
	globalState.settings.aiTranslationSettings.openAiApiKey = 'personal-key';
	vi.spyOn(project.detail, 'updateVideoDetailAttributes').mockImplementation(() => {});
	vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => {});
	vi.mocked(invoke).mockResolvedValue({ corrections: [correction()] });
	ProjectHistoryManager.resetForCurrentProject();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(invoke).mockReset();
	ProjectHistoryManager.clear();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

test('tashkeel never sends a Quran-only or non-Arabic project to a provider', async () => {
	track.clips.push(
		new SpeechClip(3000, 4000, [quranPart({ surah: 1, verse: 1, startWord: null, endWord: null })])
	);
	await expect(
		addSpeechTashkeel(
			project,
			globalState.settings!.aiTranslationSettings,
			new ManualAiSession('personal'),
			new AbortController().signal
		)
	).rejects.toThrow();
	expect(invoke).not.toHaveBeenCalled();
});

test('personal tashkeel vocalizes only speech and citations and preserves word links in one undo', async () => {
	const clip = new SpeechClip(0, 1000, [
		textPart('قال'),
		quranPart({ surah: 1, verse: 1, startWord: null, endWord: null }),
		citationPart('كتب'),
		textPart('English')
	]);
	const translation = new SpeechTranslation(clip.parts, 'reviewed');
	translation.parts[clip.parts[0].id].wbwRanges = [
		{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }
	];
	clip.translations.english = translation;
	track.clips = [clip];
	const before = JSON.stringify(clip.parts);
	const translations = JSON.stringify(clip.translations);
	const verse = clip.parts.find((part) => part.type === 'quran');
	ProjectHistoryManager.resetForCurrentProject();
	vi.mocked(invoke).mockResolvedValue({
		subtitles: [
			{ id: 1, text: 'قَالَ' },
			{ id: 2, text: 'كَتَبَ' }
		]
	});
	await addSpeechTashkeel(
		project,
		globalState.settings!.aiTranslationSettings,
		new ManualAiSession('personal'),
		new AbortController().signal
	);
	expect(invoke).toHaveBeenCalledWith('add_speech_tashkeel', {
		request: expect.objectContaining({
			apiKey: 'personal-key',
			batch: {
				subtitles: [
					{ id: 1, text: 'قال' },
					{ id: 2, text: 'كتب' }
				]
			}
		})
	});
	expect(clip.parts).toContain(verse);
	expect(clip.parts).toContainEqual(expect.objectContaining({ type: 'citation', text: 'كَتَبَ' }));
	expect(clip.text).toContain('قَالَ');
	expect(JSON.stringify(clip.translations)).toBe(translations);
	ProjectHistoryManager.undo();
	expect(JSON.stringify(globalState.getSpeechClips[0].parts)).toBe(before);
});

test('manual tashkeel retries rewrites, lost marks, changed spacing and marks on Latin letters', async () => {
	const clip = new SpeechClip(0, 1000, 'A قَال');
	track.clips = [clip];
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	vi.mocked(invoke).mockResolvedValue('Tashkeel prompt');
	const session = new ManualAiSession();
	const pending = addSpeechTashkeel(
		project,
		globalState.settings!.aiTranslationSettings,
		session,
		new AbortController().signal
	);
	await vi.waitFor(() => expect(session.steps).toHaveLength(1));
	const step = session.steps[0];
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	for (const text of ['A كتب', 'A قال', 'A  قَال', 'Aَ قَال', 'A قَُال', 'A قَالأ']) {
		step.response = JSON.stringify({ requestId, result: { subtitles: [{ id: 1, text }] } });
		session.submit();
		expect(step.error).toBeTruthy();
		expect(clip.text).toBe('A قَال');
	}
	step.response = JSON.stringify({
		requestId,
		result: { subtitles: [{ id: 1, text: 'A قَالَ' }] }
	});
	session.submit();
	await pending;
	expect(clip.text).toBe('A قَالَ');
	expect(invoke).toHaveBeenCalledTimes(1);
});

test.each([true, false])('community tashkeel respects review approval=%s', async (approve) => {
	vi.stubGlobal('localStorage', { getItem: () => '1' });
	try {
		const clip = new SpeechClip(0, 1000, 'كتب');
		track.clips = [clip];
		const session = new ManualAiSession('community');
		vi.mocked(invoke).mockResolvedValue('INPUT DATA');
		vi.spyOn(access, 'community').mockImplementation(async (input) => {
			expect(input.context).toMatchObject({ kind: 'add_speech_tashkeel' });
			return {
				requestId: input.message.match(/"requestId":"([^"]+)"/)![1],
				result: { subtitles: [{ id: 1, text: 'كَتَبَ' }] }
			};
		});
		const pending = addSpeechTashkeel(
			project,
			globalState.settings!.aiTranslationSettings,
			session,
			new AbortController().signal
		);
		await vi.waitFor(() => expect(session.review).toEqual(['كَتَبَ']));
		expect(clip.text).toBe('كتب');
		if (approve) {
			session.submit(-1);
			await pending;
			expect(clip.text).toBe('كَتَبَ');
		} else {
			session.cancel();
			await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
			expect(clip.text).toBe('كتب');
		}
	} finally {
		vi.unstubAllGlobals();
	}
});

test('tashkeel rejects a mismatched last batch without applying earlier batches', async () => {
	track.clips = Array.from(
		{ length: 26 },
		(_, i) => new SpeechClip(i * 1000, (i + 1) * 1000, 'كتب')
	);
	globalState.settings!.aiTranslationSettings.analysisBatchSize = 25;
	vi.mocked(invoke)
		.mockResolvedValueOnce({
			subtitles: track.clips.slice(0, 25).map((_, i) => ({ id: i + 1, text: 'كَتَبَ' }))
		})
		.mockResolvedValueOnce({ subtitles: [{ id: 2, text: 'كَتَبَ' }] });
	await expect(
		addSpeechTashkeel(
			project,
			globalState.settings!.aiTranslationSettings,
			new ManualAiSession('personal'),
			new AbortController().signal
		)
	).rejects.toThrow();
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(globalState.getSpeechClips.every((clip) => clip.text === 'كتب')).toBe(true);
});

test('rejects stale manual corrections even if an edit is subsequently reverted', async () => {
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	vi.mocked(invoke).mockResolvedValue('Correction instructions');
	const session = new ManualAiSession();
	session.start();
	const result = detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn(),
		session
	);
	await vi.waitFor(() => expect(session.steps).toHaveLength(1));
	const step = session.steps[0];
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	track.clips.push(new SpeechClip(4000, 6000, 'A new subtitle'));
	step.response = JSON.stringify({ requestId, result: { corrections: [correction()] } });
	session.submit();
	expect(step.error).toContain('changed');
	track.clips.pop();
	session.submit();
	expect(step.error).toContain('changed');
	session.cancel();
	await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});

test('rejects invalid manual corrections before retrying without a key', async () => {
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	vi.mocked(invoke).mockResolvedValue('Correction instructions');
	const session = new ManualAiSession();
	session.start();
	const result = detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn(),
		session
	);
	await vi.waitFor(() => expect(session.steps).toHaveLength(1));
	const step = session.steps[0];
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	step.response = JSON.stringify({
		requestId,
		result: { corrections: [correction({ before: 'Wrong source' })] }
	});
	session.submit();
	expect(step.status).toBe('waiting');
	step.response = JSON.stringify({ requestId, result: { corrections: [correction()] } });
	session.submit();
	const plan = await result;
	expect(plan.proposals).toHaveLength(1);
	expect((track.clips[0] as SpeechClip).text).toBe('He read a massage.');
	expect(invoke).toHaveBeenCalledTimes(1);
	expect(invoke).toHaveBeenCalledWith(
		'prepare_manual_ai_prompt',
		expect.objectContaining({ request: expect.not.objectContaining({ apiKey: expect.anything() }) })
	);
	applySubtitleCorrections(project, plan, [1]);
	expect((track.clips[0] as SpeechClip).text).toBe('He read a message.');
	ProjectHistoryManager.undo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('He read a massage.');
});

test.each([
	{ mode: 'api', enabled: undefined },
	{ mode: 'api', enabled: true },
	{ mode: 'api', enabled: false },
	{ mode: 'manual', enabled: undefined },
	{ mode: 'manual', enabled: true },
	{ mode: 'manual', enabled: false }
])(
	'passes phonetic Arabic conversion preference via $mode with enabled=$enabled',
	async ({ mode, enabled }) => {
		const session = mode === 'manual' ? new ManualAiSession() : undefined;
		if (session) {
			globalState.settings!.aiTranslationSettings.openAiApiKey = '';
			vi.mocked(invoke).mockResolvedValue('Correction instructions');
			session.start();
		} else vi.mocked(invoke).mockResolvedValue({ corrections: [] });
		const detecting = detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn(),
			session,
			enabled
		);
		if (session) {
			await vi.waitFor(() => expect(session.steps).toHaveLength(1));
			const step = session.steps[0];
			const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
			step.response = JSON.stringify({ requestId, result: { corrections: [] } });
			session.submit();
		}
		await detecting;
		expect(invoke).toHaveBeenCalledWith(
			session ? 'prepare_manual_ai_prompt' : 'detect_subtitle_corrections',
			expect.objectContaining({
				request: expect.objectContaining({
					batch: expect.objectContaining({ convertArabicPhonetics: enabled ?? true })
				})
			})
		);
	}
);

test('previews Arabic script conversion and applies it with undo while resetting changed word alignment', async () => {
	const clip = track.clips[0] as SpeechClip;
	clip.setParts([textPart('alhamdoulilah rabbi alameen')]);
	clip.alignmentMetadata = {
		source: 'api',
		matchedText: clip.text,
		timeFrom: 1,
		timeTo: 3,
		words: clip.text
			.split(' ')
			.map((word, index) => ({ word, start: index * 0.5, end: (index + 1) * 0.5 }))
	};
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction({ before: clip.text, after: 'الحمد لله رب العالمين' })]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(clip.text).toBe('alhamdoulilah rabbi alameen');
	applySubtitleCorrections(project, plan, [1]);
	expect(clip.text).toBe('الحمد لله رب العالمين');
	expect(clip.startTime).toBe(1000);
	expect(clip.endTime).toBe(3000);
	expect(clip.alignmentMetadata.words).toEqual([]);
	ProjectHistoryManager.undo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe(
		'alhamdoulilah rabbi alameen'
	);
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).alignmentMetadata?.words).toHaveLength(
		3
	);
	ProjectHistoryManager.redo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('الحمد لله رب العالمين');
});

test.each([99, 100, 101])(
	'keeps an approved correction after cancelling %i further transcript edits and reopening',
	async (count) => {
		project.content.timeline.tracks.push(
			new AssetTrack(TrackType.Audio),
			new AssetTrack(TrackType.Video),
			new CustomTextTrack()
		);
		const clip = track.clips[0] as SpeechClip;
		clip.setParts([textPart('Initial')]);
		const { history } = getProjectSession(project);
		const session = {};
		history.track('edit transcript', () => track.editTranscript(clip, 'He read a massage.'), {
			session,
			field: clip.parts[0].id
		});
		const plan = await detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		);
		expect(applySubtitleCorrections(project, plan, [1])).toBe(1);
		expect(clip.text).toBe('He read a message.');
		const first = clip.parts[0];
		for (let i = 0; i < count; i++) {
			// Ajouter puis retirer une citation produit deux actions distinctes du compositeur.
			const parts = i % 2 ? [first] : [first, citationPart('Quote')];
			expect(
				history.track('edit transcript', () => track.editTranscript(clip, parts), { session })
			).toBe(true);
		}
		history.cancelSession(session);
		const reopened = decodeProject(encodeProject(project));
		expect(getSpeechTrack(reopened).clips[0]).toMatchObject({ text: 'He read a message.' });
	}
);

test('previews changes without mutation and applies only approved subtitles in one undoable action', async () => {
	const first = track.clips[0] as SpeechClip;
	first.alignmentMetadata = {
		source: 'api',
		matchedText: first.text,
		timeFrom: 1,
		timeTo: 3,
		words: [{ word: 'massage.', start: 0, end: 2 }]
	};
	const tr = new SpeechTranslation(first.parts, 'reviewed');
	tr.textPart(first.parts[0].id).text = 'Il a lu un message.';
	first.translations.english = tr;
	const second = new SpeechClip(4000, 6000, 'He rote it.');
	track.clips.push(second);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction(), correction({ id: 2, before: second.text, after: 'He wrote it.' })]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(first.text).toBe('He read a massage.');
	expect(first.alignmentMetadata.words).toHaveLength(1);
	expect(applySubtitleCorrections(project, plan, [1])).toBe(1);
	expect(first.text).toBe('He read a message.');
	expect(second.text).toBe('He rote it.');
	expect(first.alignmentMetadata.words).toEqual([]);
	expect(first.alignmentMetadata.matchedText).toBe(first.text);
	expect(tr.textPart(first.parts[0].id).text).toBe('Il a lu un message.');
	expect(track.clips).toEqual([first, second]);
	expect(track.getCurrentClip(3500)).toBeNull();
	expect([first.startTime, first.endTime, second.startTime, second.endTime]).toEqual([
		1000, 3000, 4000, 6000
	]);
	ProjectHistoryManager.undo();
	const restored = globalState.getSpeechTrack.clips[0] as SpeechClip;
	expect(restored.text).toBe('He read a massage.');
	expect(restored.alignmentMetadata?.words).toHaveLength(1);
	ProjectHistoryManager.redo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('He read a message.');
});

test('routes uncertain corrections to editable warnings and omits unchanged proposals', async () => {
	vi.mocked(invoke).mockResolvedValue({ corrections: [correction({ confidence: 0.97 })] });
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.proposals).toEqual([]);
	expect(plan.warnings).toMatchObject([{ id: 1, suggestion: 'He read a message.' }]);
	expect((track.clips[0] as SpeechClip).needsReview).toBe(true);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction({ after: 'He read a massage.' })]
	});
	expect(
		(
			await detectSubtitleCorrections(
				project,
				globalState.settings!.aiTranslationSettings,
				new AbortController().signal,
				vi.fn()
			)
		).proposals
	).toEqual([]);
	expect(getSpeechTrack(project).completedAiSteps.correction).toBe(true);
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechTrack.completedAiSteps.correction).toBe(false);
	ProjectHistoryManager.redo();
	expect(globalState.getSpeechTrack.completedAiSteps.correction).toBe(true);
});

test.each(['api', 'manual'])(
	'persists suspected transcription warnings without applying a correction via %s',
	async (mode) => {
		loadLocale('fr');
		setLocale('fr');
		const clip = track.clips[0] as SpeechClip;
		clip.hasBeenVerified = true;
		const response = {
			corrections: [],
			warnings: [
				{
					id: 1,
					text: clip.text,
					suggestion: 'He read a message.',
					reason: 'Wording is garbled; listen to the recording.'
				}
			]
		};
		const session = mode === 'manual' ? new ManualAiSession() : undefined;
		if (session) {
			globalState.settings!.aiTranslationSettings.openAiApiKey = '';
			vi.mocked(invoke).mockResolvedValue('Correction instructions');
			session.start();
		} else vi.mocked(invoke).mockResolvedValue(response);
		const detecting = detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn(),
			session
		);
		if (session) {
			await vi.waitFor(() => expect(session.steps).toHaveLength(1));
			const step = session.steps[0];
			const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
			step.response = JSON.stringify({
				requestId,
				result: { corrections: [], warnings: [{ ...response.warnings[0], suggestion: '' }] }
			});
			session.submit();
			expect(step.status).toBe('waiting');
			expect(step.error).not.toBe('');
			expect(clip.needsReview).toBe(false);
			step.response = JSON.stringify({ requestId, result: response });
			session.submit();
		}
		const plan = await detecting;
		expect(invoke).toHaveBeenCalledWith(
			session ? 'prepare_manual_ai_prompt' : 'detect_subtitle_corrections',
			expect.objectContaining({
				request: expect.objectContaining({ batch: expect.objectContaining({ language: 'fr' }) })
			})
		);
		expect(plan.proposals).toEqual([]);
		expect(plan.warnings).toHaveLength(1);
		expect(plan.warnings[0].suggestion).toBe('He read a message.');
		expect(clip.text).toBe('He read a massage.');
		expect(clip.needsReview).toBe(true);
		expect(clip.hasBeenVerified).toBe(false);
		const restored = Project.fromJSON(project.toJSON()) as Project;
		expect(
			(restored.content.timeline.getFirstTrack(track.type).clips[0] as SpeechClip).needsReview
		).toBe(true);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect((globalState.getSpeechTrack.clips[0] as SpeechClip).needsReview).toBe(false);
		ProjectHistoryManager.redo();
		expect((globalState.getSpeechTrack.clips[0] as SpeechClip).needsReview).toBe(true);
	}
);

test('can correct a warning and still apply another correction without losing pending warnings', async () => {
	const second = new SpeechClip(4000, 6000, 'Garbled wording');
	const third = new SpeechClip(7000, 9000, 'Other garbled wording');
	track.clips.push(second, third);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction()],
		warnings: [second, third].map((clip, index) => ({
			id: index + 2,
			text: clip.text,
			suggestion: 'He read a message.',
			reason: 'Listen to confirm these words.'
		}))
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	correctSubtitleCorrectionWarning(plan, 2, 'Corrected wording');
	expect(second.text).toBe('Corrected wording');
	expect(second.needsReview).toBe(true);
	expect(third.hasBeenVerified).toBe(false);
	applySubtitleCorrections(project, plan, [1]);
	expect((track.clips[0] as SpeechClip).text).toBe('He read a message.');
	expect(third.needsReview).toBe(true);
	expect(third.hasBeenVerified).toBe(false);
});

test('allows confirming warning edits and existing suggestions after the timeline automatically verifies a clip', async () => {
	const suspect = new SpeechClip(4000, 6000, 'Garbled wording');
	track.clips.push(suspect);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction()],
		warnings: [
			{ id: 2, text: suspect.text, suggestion: 'He read a message.', reason: 'Listen to confirm.' }
		]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	ProjectHistoryManager.ignore(() => markClipAsVerified(suspect));
	expect(suspect.hasBeenVerified).toBe(true);
	correctSubtitleCorrectionWarning(plan, 2, 'Corrected wording');
	expect(suspect.text).toBe('Corrected wording');
	ProjectHistoryManager.ignore(() => markClipAsVerified(track.clips[0] as SpeechClip));
	expect(applySubtitleCorrections(project, plan, [1])).toBe(1);
	expect((track.clips[0] as SpeechClip).text).toBe('He read a message.');
});

test('allows applying suggestions directly after automatic verification without confirming a warning first', async () => {
	const suspect = new SpeechClip(4000, 6000, 'Garbled wording');
	track.clips.push(suspect);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction()],
		warnings: [
			{ id: 2, text: suspect.text, suggestion: 'He read a message.', reason: 'Listen to confirm.' }
		]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	ProjectHistoryManager.ignore(() => markClipAsVerified(suspect));
	expect(applySubtitleCorrections(project, plan, [1])).toBe(1);
	expect(suspect.text).toBe('Garbled wording');
});

test('preserves an independent manual verification instead of applying an obsolete correction', async () => {
	const suspect = new SpeechClip(4000, 6000, 'Garbled wording');
	track.clips.push(suspect);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction()],
		warnings: [
			{ id: 2, text: suspect.text, suggestion: 'Other wording', reason: 'Listen to confirm.' }
		]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	markClipAsVerified(suspect);
	expect(() => applySubtitleCorrections(project, plan, [1])).toThrow('changed');
	expect(suspect.hasBeenVerified).toBe(true);
	expect((track.clips[0] as SpeechClip).text).toBe('He read a massage.');
});

test('confirms a manual warning correction with word alignment and undo/redo', async () => {
	const clip = track.clips[0] as SpeechClip;
	const tr = new SpeechTranslation(clip.parts, 'reviewed');
	tr.textPart(clip.parts[0].id).text = 'Existing translation';
	clip.translations.french = tr;
	clip.alignmentMetadata = {
		source: 'api',
		timeFrom: 1,
		timeTo: 3,
		matchedText: clip.text,
		words: clip.text
			.split(' ')
			.map((word, index) => ({ word, start: index / 2, end: (index + 1) / 2 }))
	};
	vi.mocked(invoke).mockResolvedValue({
		corrections: [],
		warnings: [
			{ id: 1, text: clip.text, suggestion: 'He read a message.', reason: 'Check this wording.' }
		]
	});
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	correctSubtitleCorrectionWarning(plan, 1, 'He read a message.');
	expect(clip.text).toBe('He read a message.');
	expect(plan.warnings[0].text).toBe('He read a message.');
	expect(clip.needsReview).toBe(true);
	expect(clip.startTime).toBe(1000);
	expect(clip.endTime).toBe(3000);
	expect(clip.alignmentMetadata.words[3]).toEqual({ word: 'message.', start: 1.5, end: 2 });
	expect(tr.textPart(clip.parts[0].id).text).toBe('Existing translation');
	expect(() => correctSubtitleCorrectionWarning(plan, 1, 'He read a message.')).toThrow();
	ProjectHistoryManager.undo();
	const restored = globalState.getSpeechTrack.clips[0] as SpeechClip;
	expect(restored.text).toBe('He read a massage.');
	expect(restored.needsReview).toBe(true);
	ProjectHistoryManager.redo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('He read a message.');
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).needsReview).toBe(true);
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).hasBeenVerified).toBe(false);
});

test.each([undefined, null, '', '   ', 'He read a massage.', '{{1:1}}', 'x'.repeat(501)])(
	'rejects a warning without a usable contextual proposal: %j',
	async (suggestion) => {
		vi.mocked(invoke).mockResolvedValue({
			corrections: [],
			warnings: [{ id: 1, text: 'He read a massage.', suggestion, reason: 'Garbled wording.' }]
		});
		await expect(
			detectSubtitleCorrections(
				project,
				globalState.settings!.aiTranslationSettings,
				new AbortController().signal,
				vi.fn()
			)
		).rejects.toThrow();
		expect((track.clips[0] as SpeechClip).text).toBe('He read a massage.');
		expect((track.clips[0] as SpeechClip).needsReview).toBe(false);
	}
);

test.each(['', '   ', '{{1:1}}', 'He read a massage.'])(
	'rejects invalid manual warning corrections: %j',
	async (text) => {
		vi.mocked(invoke).mockResolvedValue({
			corrections: [],
			warnings: [
				{
					id: 1,
					text: 'He read a massage.',
					suggestion: 'He read a message.',
					reason: 'Check this wording.'
				}
			]
		});
		const plan = await detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		);
		expect(() => correctSubtitleCorrectionWarning(plan, 1, text)).toThrow();
		expect((track.clips[0] as SpeechClip).text).toBe('He read a massage.');
		expect((track.clips[0] as SpeechClip).needsReview).toBe(true);
	}
);

test.each(
	[
		[{ id: 99, text: 'He read a massage.', suggestion: 'He read a message.', reason: 'Suspect' }],
		[{ id: 1, text: 'Wrong text', suggestion: 'He read a message.', reason: 'Suspect' }],
		[{ id: 1, text: 'He read a massage.', suggestion: 'He read a message.', reason: '' }],
		[
			{ id: 1, text: 'He read a massage.', suggestion: 'He read a message.', reason: 'Suspect' },
			{ id: 1, text: 'He read a massage.', suggestion: 'He read a message.', reason: 'Duplicate' }
		]
	].map((warnings) => ({ warnings }))
)('rejects invalid warnings without persisting any flag: %j', async ({ warnings }) => {
	vi.mocked(invoke).mockResolvedValue({ corrections: [], warnings });
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	expect((track.clips[0] as SpeechClip).needsReview).toBe(false);
});

test('preserves measured word timings for one-to-one substitutions and resets them when word counts change', async () => {
	const clip = track.clips[0] as SpeechClip;
	clip.wbwTimestampsManuallyEdited = true;
	clip.alignmentMetadata = {
		source: 'api',
		matchedText: clip.text,
		timeFrom: 1,
		timeTo: 3,
		words: ['He', 'read', 'a', 'massage.'].map((word, i) => ({
			word,
			start: i / 2,
			end: (i + 1) / 2
		}))
	};
	const timings = clip.alignmentMetadata.words.map(({ start, end }) => ({ start, end }));
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	applySubtitleCorrections(project, plan, [1]);
	expect(clip.alignmentMetadata.words.map(({ start, end }) => ({ start, end }))).toEqual(timings);
	expect(clip.alignmentMetadata.words[3].word).toBe('message.');
	expect(clip.wbwTimestampsManuallyEdited).toBe(true);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction({ before: clip.text, after: 'He read one short message.' })]
	});
	const next = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	applySubtitleCorrections(project, next, [1]);
	expect(clip.alignmentMetadata.words).toEqual([]);
	expect(clip.wbwTimestampsManuallyEdited).toBe(false);
});

test.each([
	{ id: 99 },
	{ id: 1.5 },
	{ before: 'Invented source' },
	{ after: '' },
	{ after: '{{1:1}}' },
	{ reason: '' },
	{ confidence: 98 },
	{ confidence: '0.99' }
])('rejects invalid or ungrounded corrections: %j', async (values) => {
	vi.mocked(invoke).mockResolvedValue({ corrections: [correction(values)] });
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	expect((track.clips[0] as SpeechClip).text).toBe('He read a massage.');
});

test('keeps annotations, styling and mapped translations protected while supplying their context', async () => {
	const marked = new SpeechClip(3001, 4000, [
		quranPart({ surah: 1, verse: 1, startWord: null, endWord: null })
	]);
	const styled = new SpeechClip(4001, 5000, 'Styled words');
	styled.parts[0].inlineStyleRuns = [
		{ startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false }
	];
	const mapped = new SpeechClip(5001, 6000, 'Mapped words');
	const translation = new SpeechTranslation(mapped.parts, 'reviewed');
	translation.parts[mapped.parts[0].id].wbwRanges = [
		{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }
	];
	mapped.translations.english = translation;
	track.clips.push(marked, styled, mapped);
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.skipped).toBe(3);
	const request = vi.mocked(invoke).mock.calls[0][1] as {
		request: { batch: { subtitles: { editable: boolean }[] } };
	};
	expect(request.request.batch.subtitles.map(({ editable }) => editable)).toEqual([
		true,
		false,
		false,
		false
	]);
	vi.mocked(invoke).mockResolvedValue({
		corrections: [correction({ id: 2, before: marked.text, after: 'Rewritten words' })]
	});
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
});

test('supplies read-only context across batches and never accepts a correction to a context-only subtitle', async () => {
	track.clips = Array.from(
		{ length: 104 },
		(_, i) => new SpeechClip(i * 1000, (i + 1) * 1000, `Subtitle ${i + 1}`)
	);
	vi.mocked(invoke).mockResolvedValue({ corrections: [] });
	await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	const batches = vi
		.mocked(invoke)
		.mock.calls.map(
			(call) =>
				(call[1] as { request: { batch: { subtitles: { id: number; editable: boolean }[] } } })
					.request.batch.subtitles
		);
	expect(batches[0]).toHaveLength(102);
	expect(batches[0][100]).toEqual({ id: 101, text: 'Subtitle 101', editable: false });
	expect(batches[1][0]).toEqual({ id: 99, text: 'Subtitle 99', editable: false });
	vi.mocked(invoke).mockResolvedValueOnce({
		corrections: [correction({ id: 101, before: 'Subtitle 101' })]
	});
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
});

test.each([
	{ texts: Array.from({ length: 205 }, (_, i) => `Subtitle ${i + 1}`), sizes: [100, 100, 5] },
	{
		texts: Array.from({ length: 1090 }, (_, i) => `Subtitle ${i + 1}`),
		sizes: [250, 250, 250, 250, 90],
		batchSize: 250
	},
	{
		texts: Array.from({ length: 55 }, (_, i) => `Subtitle ${i + 1}`),
		sizes: [25, 25, 5],
		batchSize: 25
	},
	{
		texts: Array.from({ length: 205 }, (_, i) => `Subtitle ${i + 1}`),
		sizes: [205],
		batchSize: 2000
	},
	{ texts: ['a'.repeat(3500), 'b'.repeat(3500), 'short', 'last'], sizes: [1, 3] },
	{ texts: ['a'.repeat(6500), 'short', 'last'], sizes: [1, 2] }
])(
	'limits manual batches by subtitle count and text length: $sizes',
	async ({ texts, sizes, batchSize }) => {
		track.clips = texts.map((text, i) => new SpeechClip(i * 1000, (i + 1) * 1000, text));
		globalState.settings!.aiTranslationSettings.analysisBatchSize = batchSize ?? 100;
		globalState.settings!.aiTranslationSettings.openAiApiKey = '';
		vi.mocked(invoke).mockResolvedValue('Correction instructions');
		const session = new ManualAiSession();
		session.start();
		const progress = vi.fn();
		const detecting = detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			progress,
			session
		);
		let offset = 0;
		for (const [index, size] of sizes.entries()) {
			await vi.waitFor(() => expect(session.steps).toHaveLength(index + 1));
			const { request } = vi.mocked(invoke).mock.calls[index][1] as {
				request: { batch: { subtitles: { id: number; text: string; editable: boolean }[] } };
			};
			const input = request.batch.subtitles;
			expect(input.filter((entry) => entry.editable).map((entry) => entry.id)).toEqual(
				Array.from({ length: size }, (_, i) => offset + i + 1)
			);
			expect(input.map((entry) => entry.text)).toEqual(
				texts.slice(Math.max(0, offset - 2), offset + size + 2)
			);
			expect(progress).toHaveBeenLastCalledWith(index / sizes.length, sizes.length);
			// Modifier les préférences ne doit pas changer les lots d'une session en cours.
			globalState.settings!.aiTranslationSettings.analysisBatchSize = 2000;
			const step = session.steps[index];
			const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
			const context = input.find((entry) => !entry.editable);
			if (context) {
				step.response = JSON.stringify({
					requestId,
					result: { corrections: [], warnings: [{ ...context, reason: 'Read-only context' }] }
				});
				session.submit();
				expect(step.status).toBe('waiting');
				expect(step.error).not.toBe('');
			}
			step.response = JSON.stringify({ requestId, result: { corrections: [], warnings: [] } });
			session.submit();
			expect(step.status).toBe('valid');
			offset += size;
		}
		await detecting;
		expect(invoke).toHaveBeenCalledTimes(sizes.length);
		expect(progress).toHaveBeenLastCalledWith(1, sizes.length);
		expect((track.clips as SpeechClip[]).map((clip) => clip.text)).toEqual(texts);
	}
);

test('counts only batches containing editable subtitles in the actual request total', async () => {
	globalState.settings!.aiTranslationSettings.analysisBatchSize = 25;
	track.clips = Array.from(
		{ length: 28 },
		(_, i) =>
			new SpeechClip(
				i * 1000,
				(i + 1) * 1000,
				i < 25
					? [quranPart({ surah: 1, verse: 1, startWord: null, endWord: null })]
					: `Subtitle ${i}`
			)
	);
	const progress = vi.fn();
	vi.mocked(invoke).mockResolvedValue({ corrections: [], warnings: [] });
	await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		progress
	);
	expect(invoke).toHaveBeenCalledTimes(1);
	expect(progress.mock.calls).toEqual([
		[0, 1],
		[1, 1]
	]);
});

test.each([
	{ size: 25, calls: 3 },
	{ size: 2000, calls: 1 }
])('uses the saved analysis size with an API key: $size', async ({ size, calls }) => {
	globalState.settings!.aiTranslationSettings.analysisBatchSize = size;
	track.clips = Array.from(
		{ length: 55 },
		(_, i) => new SpeechClip(i * 1000, (i + 1) * 1000, `Subtitle ${i}`)
	);
	vi.mocked(invoke).mockResolvedValue({ corrections: [], warnings: [] });
	await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(invoke).toHaveBeenCalledTimes(calls);
});

test.each(['cancel', 'edit', 'switch', 'network'])(
	'prevents applying partial results after %s',
	async (action) => {
		const controller = new AbortController();
		vi.mocked(invoke).mockImplementation(async () => {
			if (action === 'cancel') controller.abort();
			if (action === 'edit') (track.clips[0] as SpeechClip).setParts([textPart('Manual edit')]);
			if (action === 'switch') globalState.currentProject = null;
			if (action === 'network') throw new Error('Provider failed');
			return { corrections: [correction()] };
		});
		await expect(
			detectSubtitleCorrections(
				project,
				globalState.settings!.aiTranslationSettings,
				controller.signal,
				vi.fn()
			)
		).rejects.toThrow();
		expect(getSpeechTrack(project).completedAiSteps.correction).toBe(false);
	}
);

test('rejects stale plans after edits or undo/redo and rejects repeated application', async () => {
	const plan = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	ProjectHistoryManager.track('edit', () => {
		(track.clips[0] as SpeechClip).setParts([textPart('Manual edit')]);
	});
	expect(() => applySubtitleCorrections(project, plan, [1])).toThrow();
	ProjectHistoryManager.undo();
	expect(() => applySubtitleCorrections(project, plan, [1])).toThrow();
	project = globalState.currentProject!;
	vi.spyOn(project.detail, 'updateVideoDetailAttributes').mockImplementation(() => {});
	const fresh = await detectSubtitleCorrections(
		project,
		globalState.settings!.aiTranslationSettings,
		new AbortController().signal,
		vi.fn()
	);
	expect(() => applySubtitleCorrections(project, fresh, [1, 1])).toThrow();
	applySubtitleCorrections(project, fresh, [1]);
	expect(() => applySubtitleCorrections(project, fresh, [1])).toThrow();
});

test('requires a key and editable text before sending subtitles', async () => {
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	globalState.settings!.aiTranslationSettings.openAiApiKey = 'personal-key';
	(track.clips[0] as SpeechClip).setParts([citationPart('protected')]);
	await expect(
		detectSubtitleCorrections(
			project,
			globalState.settings!.aiTranslationSettings,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	expect(invoke).not.toHaveBeenCalled();
});
