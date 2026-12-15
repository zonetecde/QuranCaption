import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { citationPart, textPart } from '$lib/core/speechParts';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Edition } from '$lib/classes/translations/Edition';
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
import { MinimalQuranProvider } from '$lib/services/quran/MinimalQuranProvider';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
import {
	detectProjectReferences,
	previewReferenceAnnotations,
	applyReferenceAnnotations
} from '$lib/services/speech/ReferenceDetectionService';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('$lib/services/quran/MinimalQuranProvider', () => ({
	MinimalQuranProvider: { getVerses: vi.fn() }
}));
const originalSettings = globalState.settings;
const options = { detectQuran: true, detectCitations: true, additionalPreferences: '' };
let track: SpeechTrack;
let project: Project;

/**
 * Construit une réponse structurée du fournisseur pour les tests de validation.
 * @param {Record<string, unknown>} values Champs propres à la proposition.
 * @returns {Record<string, unknown>} Proposition complète.
 */
function finding(values: Record<string, unknown>): Record<string, unknown> {
	return {
		candidateId: null,
		kind: 'citation',
		status: 'confirmed',
		from: 1,
		to: 1,
		reference: null,
		reason: 'Reported speech.',
		...values
	};
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	track = new SpeechTrack();
	project = new Project(
		new ProjectDetail(
			'References',
			'speaker',
			undefined,
			undefined,
			undefined,
			null,
			null,
			'speech'
		),
		new ProjectContent(new Timeline([track]))
	);
	globalState.currentProject = project;
	globalState.settings = new Settings();
	globalState.settings.aiTranslationSettings.openAiApiKey = 'personal-key';
	vi.spyOn(project.detail, 'updateVideoDetailAttributes').mockImplementation(() => {});
	vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => {});
	vi.mocked(MinimalQuranProvider.getVerses).mockResolvedValue({
		'1:1': ['بسم', 'الله', 'الرحمن', 'الرحيم'],
		'99:1': ['قول', 'محدد', 'للتحقق', 'هنا']
	});
	vi.mocked(invoke).mockResolvedValue({ findings: [] });
	ProjectHistoryManager.resetForCurrentProject();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(invoke).mockReset();
	vi.mocked(MinimalQuranProvider.getVerses).mockReset();
	ProjectHistoryManager.clear();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

test('retries an invalid manual annotation without retaining partial findings or requiring a key', async () => {
	loadLocale('fr');
	setLocale('fr');
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	track.clips = [new SpeechClip(0, 2000, 'He said quoted words')];
	vi.mocked(invoke).mockResolvedValue('Reference instructions');
	const session = new ManualAiSession();
	session.start();
	const result = detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		{ ...options, detectQuran: false },
		new AbortController().signal,
		vi.fn(),
		session
	);
	await vi.waitFor(() => expect(session.steps).toHaveLength(1));
	const step = session.steps[0];
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	step.response = JSON.stringify({
		requestId,
		result: { findings: [finding({ from: 3, to: 4 }), finding({ from: 900, to: 901 })] }
	});
	session.submit();
	expect(step.status).toBe('waiting');
	expect(step.error).not.toBe('');
	step.response = JSON.stringify({
		requestId,
		result: { findings: [finding({ from: 3, to: 4 })] }
	});
	session.submit();
	const plan = await result;
	expect(plan.proposals).toHaveLength(1);
	expect(plan.proposals[0].id).toBe(0);
	expect((track.clips[0] as SpeechClip).text).toBe('He said quoted words');
	expect(invoke).toHaveBeenCalledTimes(1);
	expect(invoke).toHaveBeenCalledWith(
		'prepare_manual_ai_prompt',
		expect.objectContaining({
			request: expect.objectContaining({ batch: expect.objectContaining({ language: 'fr' }) })
		})
	);
	applyReferenceAnnotations(project, plan, [0]);
	expect((track.clips[0] as SpeechClip).parts[1]).toMatchObject({
		type: 'citation',
		text: 'quoted words'
	});
	ProjectHistoryManager.undo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('He said quoted words');
});

test('annotates reported speech across a gap without changing words, translations or timings', async () => {
	const first = new SpeechClip(1000, 2000, 'Il dit : voici les');
	const second = new SpeechClip(2500, 4000, 'paroles citées puis commente.');
	const firstTranslation = new SpeechTranslation(first.parts, 'reviewed');
	firstTranslation.textPart(first.parts[0].id).text = 'He says these words.';
	first.translations = { english: firstTranslation };
	track.clips = [first, second];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding({ from: 4, to: 7 })] });
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(vi.mocked(invoke).mock.calls[0]?.[1]).toMatchObject({
		request: { batch: { pauses: [{ afterWord: 5, beforeWord: 6, duration: 0.5 }] } }
	});
	expect(first.text).toBe('Il dit : voici les');
	expect(
		previewReferenceAnnotations(plan, [0]).map(
			(change) => change.parts.find((part) => part.type === 'citation')?.text
		)
	).toEqual(['voici les', 'paroles citées']);
	expect(applyReferenceAnnotations(project, plan, [0])).toBe(2);
	expect(track.clips).toEqual([first, second]);
	expect([first.startTime, first.endTime, second.startTime, second.endTime]).toEqual([
		1000, 2000, 2500, 4000
	]);
	expect(firstTranslation.textPart(first.parts[0].id).text).toBe('He says these words.');
	ProjectHistoryManager.undo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('Il dit : voici les');
	ProjectHistoryManager.redo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).parts[1]).toMatchObject({
		type: 'citation',
		text: 'voici les'
	});
});

test('lets AI reject a locally matched basmala as ordinary speech', async () => {
	track.clips = [new SpeechClip(0, 3000, 'بسم الله الرحمن الرحيم نبدأ درسنا')];
	vi.mocked(invoke).mockResolvedValue({
		findings: [
			finding({
				candidateId: 0,
				kind: 'none',
				status: 'rejected',
				from: 1,
				to: 4,
				reason: 'An ordinary opening, not a Quran quotation.'
			})
		]
	});
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	const batch = (
		vi.mocked(invoke).mock.calls[0][1] as { request: { batch: { candidates: unknown[] } } }
	).request.batch;
	expect(batch.candidates).toHaveLength(1);
	expect(plan.proposals[0].status).toBe('rejected');
	expect(previewReferenceAnnotations(plan, [])).toEqual([]);
	expect(() => applyReferenceAnnotations(project, plan, [0])).toThrow();
});

test('accepts an AI Quran discovery absent from local candidates and splits canonical word ranges per clip', async () => {
	track.clips = [new SpeechClip(0, 1000, 'قال قول'), new SpeechClip(1001, 2000, 'محدد!')];
	vi.mocked(invoke).mockResolvedValue({
		findings: [
			finding({
				kind: 'quran',
				from: 2,
				to: 3,
				reference: { surah: 99, verse: 1, startWord: 1, endWord: 2 }
			})
		]
	});
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(
		(vi.mocked(invoke).mock.calls[0][1] as { request: { batch: { candidates: unknown[] } } })
			.request.batch.candidates
	).toEqual([]);
	expect(plan.proposals[0].status).toBe('confirmed');
	expect(previewReferenceAnnotations(plan, [0]).map((change) => change.after)).toEqual([
		'قال 99:1:1-1',
		'99:1:2-2!'
	]);
});

test('demotes invented Quran references and mismatched canonical text to uncertain proposals', async () => {
	track.clips = [new SpeechClip(0, 2000, 'كلام آخر هنا')];
	vi.mocked(invoke).mockResolvedValue({
		findings: [
			finding({
				kind: 'quran',
				from: 1,
				to: 2,
				reference: { surah: 99, verse: 1, startWord: 1, endWord: 2 }
			})
		]
	});
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.proposals[0].status).toBe('uncertain');
	expect(() => applyReferenceAnnotations(project, plan, [0])).toThrow();
});

test('protects existing parts and preserves spacing around new annotations', async () => {
	track.clips = [
		new SpeechClip(0, 3000, [
			textPart('Avant '),
			citationPart('citation existante'),
			textPart(' puis :  nouvelle\n citation !')
		])
	];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding({ from: 5, to: 6 })] });
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(previewReferenceAnnotations(plan, [0])[0].after).toBe(
		'Avant citation existante puis :  nouvelle\n citation !'
	);
});

test.each([
	{ from: 0, to: 2 },
	{ from: 2, to: 1 },
	{ from: 1, to: 99 },
	{ from: 1, to: 2 },
	{ candidateId: 42 }
])('rejects invalid IDs, protected parts and unknown candidates: %j', async (values) => {
	track.clips = [
		new SpeechClip(0, 2000, [
			textPart('before '),
			citationPart('protected words'),
			textPart(' after')
		])
	];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding(values)] });
	await expect(
		detectProjectReferences(
			project,
			globalState.settings!.aiTranslationSettings,
			options,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	expect((track.clips[0] as SpeechClip).text).toBe('before protected words after');
});

test('requires an explicit AI verdict for every locally suggested candidate', async () => {
	track.clips = [new SpeechClip(0, 2000, 'بسم الله الرحمن الرحيم')];
	await expect(
		detectProjectReferences(
			project,
			globalState.settings!.aiTranslationSettings,
			options,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
});

test.each(['cancel', 'edit', 'switch', 'network'])(
	'does not produce an applicable plan after %s',
	async (action) => {
		track.clips = [new SpeechClip(0, 2000, 'reported words')];
		const controller = new AbortController();
		vi.mocked(invoke).mockImplementation(async () => {
			if (action === 'cancel') controller.abort();
			if (action === 'edit') (track.clips[0] as SpeechClip).setParts([textPart('edited words')]);
			if (action === 'switch') globalState.currentProject = null;
			if (action === 'network') throw new Error('private provider failure');
			return { findings: [finding({ from: 1, to: 2 })] };
		});
		await expect(
			detectProjectReferences(
				project,
				globalState.settings!.aiTranslationSettings,
				options,
				controller.signal,
				vi.fn()
			)
		).rejects.toThrow();
	}
);

test('refuses applying a preview after subtitles have changed', async () => {
	const clip = new SpeechClip(0, 2000, 'reported words');
	track.clips = [clip];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding({ from: 1, to: 2 })] });
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	clip.setParts([textPart('edited words')]);
	expect(() => applyReferenceAnnotations(project, plan, [0])).toThrow();
	expect(clip.text).toBe('edited words');
});

test('does not load Quran data when only ordinary quotations are requested', async () => {
	loadLocale('fr');
	setLocale('fr');
	track.clips = [new SpeechClip(0, 2000, 'reported words')];
	await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		{ ...options, detectQuran: false },
		new AbortController().signal,
		vi.fn()
	);
	expect(MinimalQuranProvider.getVerses).not.toHaveBeenCalled();
	expect(invoke).toHaveBeenCalledWith(
		'detect_subtitle_references',
		expect.objectContaining({
			request: expect.objectContaining({ batch: expect.objectContaining({ language: 'fr' }) })
		})
	);
	expect(getSpeechTrack(project).completedAiSteps.references).toBe(true);
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechTrack.completedAiSteps.references).toBe(false);
	ProjectHistoryManager.redo();
	expect(globalState.getSpeechTrack.completedAiSteps.references).toBe(true);
});

test('provides context on both sides of long batches and supports a quotation crossing the batch boundary', async () => {
	const text = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ');
	track.clips = [new SpeechClip(0, 60000, text)];
	vi.mocked(invoke)
		.mockResolvedValueOnce({ findings: [finding({ from: 644, to: 660 })] })
		.mockResolvedValueOnce({ findings: [] });
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(invoke).toHaveBeenCalledTimes(2);
	const batches = vi.mocked(invoke).mock.calls.map(
		(call) =>
			(
				call[1] as {
					request: {
						batch: { editableFrom: number; editableTo: number; words: { id: number }[] };
					};
				}
			).request.batch
	);
	expect([batches[0].editableFrom, batches[0].editableTo, batches[0].words.length]).toEqual([
		1, 650, 800
	]);
	expect([batches[1].editableFrom, batches[1].editableTo, batches[1].words[0].id]).toEqual([
		651, 900, 501
	]);
	const { parts, after } = previewReferenceAnnotations(plan, [0])[0];
	expect(parts.find((part) => part.type === 'citation')?.text).toBe(
		Array.from({ length: 17 }, (_, i) => 'word' + (i + 643)).join(' ')
	);
	expect(after).toBe(text);
});

test.each([false, true])(
	'shares configurable reference batches between API and manual mode: %s',
	async (manual) => {
		const text = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ');
		track.clips = [new SpeechClip(0, 60000, text)];
		const session = new ManualAiSession();
		const request = vi
			.spyOn(session, 'request')
			.mockImplementation(async (_kind, _input, validate) => validate({ findings: [] }));
		for (const [size, calls] of [
			[25, 6],
			[100, 2],
			[2000, 1]
		]) {
			globalState.settings!.aiTranslationSettings.analysisBatchSize = size;
			vi.mocked(invoke).mockClear();
			request.mockClear();
			await detectProjectReferences(
				project,
				globalState.settings!.aiTranslationSettings,
				options,
				new AbortController().signal,
				vi.fn(),
				manual ? session : undefined
			);
			expect(manual ? request : invoke).toHaveBeenCalledTimes(calls);
			expect((track.clips[0] as SpeechClip).text).toBe(text);
		}
	}
);

test('keeps overlapping alternatives uncertain instead of nesting Quran passages and quotations', async () => {
	track.clips = [new SpeechClip(0, 2000, 'قال قول محدد')];
	vi.mocked(invoke).mockResolvedValue({
		findings: [
			finding({ from: 1, to: 3 }),
			finding({
				kind: 'quran',
				from: 2,
				to: 3,
				reference: { surah: 99, verse: 1, startWord: 1, endWord: 2 }
			})
		]
	});
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.proposals.map((proposal) => proposal.status)).toEqual(['uncertain', 'confirmed']);
	expect(previewReferenceAnnotations(plan, [1])[0].after).toBe('قال 99:1:1-2');
});

test('protects a part even when it touches adjacent unmarked text', async () => {
	track.clips = [
		new SpeechClip(0, 2000, [
			textPart('before'),
			citationPart('protected words'),
			textPart('after')
		])
	];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding({ from: 2, to: 2 })] });
	await expect(
		detectProjectReferences(
			project,
			globalState.settings!.aiTranslationSettings,
			options,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
});

test('does not apply earlier batches if a later detection request fails', async () => {
	const clip = new SpeechClip(
		0,
		60000,
		Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ')
	);
	track.clips = [clip];
	const before = clip.text;
	vi.mocked(invoke)
		.mockResolvedValueOnce({ findings: [finding({ from: 1, to: 2 })] })
		.mockRejectedValueOnce(new Error('network failure'));
	await expect(
		detectProjectReferences(
			project,
			globalState.settings!.aiTranslationSettings,
			options,
			new AbortController().signal,
			vi.fn()
		)
	).rejects.toThrow();
	expect(clip.text).toBe(before);
});

test('preserves the displayed translation when adding Quran anchors to previously translated text', async () => {
	const clip = new SpeechClip(0, 2000, 'قول محدد');
	track.clips = [clip];
	const language = new Edition(
		'en',
		'english',
		'English',
		'English',
		'ltr',
		'project-language',
		'',
		'',
		''
	);
	project.content.projectTranslation.addedTranslationEditions = [language];
	project.content.projectTranslation.versesTranslations.english = {
		'99:1': 'A complete canonical translation.'
	};
	const translation = new SpeechTranslation(clip.parts, 'reviewed');
	const originalId = clip.parts[0].id;
	translation.textPart(originalId).text = 'Specific words.';
	clip.translations.english = translation;
	vi.mocked(invoke).mockResolvedValue({
		findings: [
			finding({
				kind: 'quran',
				from: 1,
				to: 2,
				reference: { surah: 99, verse: 1, startWord: 1, endWord: 2 }
			})
		]
	});
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	applyReferenceAnnotations(project, plan, [0]);
	expect(translation.quranPart(originalId).selection).toMatchObject({
		manualText: 'Specific words.',
		isBruteForce: true
	});
	expect(clip.parts.find((part) => part.type === 'quran')?.id).toBe(originalId);
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechClips[0].translations.english.textPart(originalId).text).toBe(
		'Specific words.'
	);
});

test('keeps a numeric time as a citation and retains the translations of neighbouring occurrences', async () => {
	const quote = citationPart('10:30');
	const incoming = textPart(' 10:30 ');
	const source = [quote, textPart(' puis '), incoming];
	const translation = new SpeechTranslation(source, 'reviewed');
	translation.textPart(quote.id).text = 'first';
	translation.textPart(incoming.id).text = 'second';
	const clip = new SpeechClip(0, 2000, source, { test: translation });
	track.clips = [clip];
	vi.mocked(invoke).mockResolvedValue({ findings: [finding({ from: 3, to: 3 })] });
	const plan = await detectProjectReferences(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.proposals[0].status).toBe('confirmed');
	applyReferenceAnnotations(project, plan, [0]);
	expect(clip.parts.filter((part) => part.type === 'citation').map((part) => part.id)).toEqual([
		quote.id,
		incoming.id
	]);
	expect(translation.parts).toMatchObject({
		[quote.id]: { text: 'first' },
		[incoming.id]: { text: 'second' }
	});
	expect(ProjectHistoryManager.undo()).toBe(true);
	expect(globalState.getSpeechClips[0].parts.find((part) => part.id === incoming.id)?.type).toBe(
		'text'
	);
	expect(ProjectHistoryManager.redo()).toBe(true);
	expect(globalState.getSpeechClips[0].parts.find((part) => part.id === incoming.id)?.type).toBe(
		'citation'
	);
});
