import { citationPart, quranPart, textPart } from '$lib/core/speechParts';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
	Project,
	ProjectContent,
	ProjectDetail,
	SilenceClip,
	Timeline,
	TrackType
} from '$lib/classes';
import { SpeechTrack } from '$lib/classes/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import Settings from '$lib/classes/Settings.svelte';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/main.svelte';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { ManualAiSession } from '$lib/services/ManualAiSession.svelte';
import { VerseTranslation } from '$lib/classes/Translation.svelte';
import {
	rearrangeProjectSubtitles as previewProjectSubtitles,
	type RearrangementPreferences
} from '$lib/services/SubtitleRearrangementService';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const originalSettings = globalState.settings;
let project: Project;
let track: SpeechTrack;
const options = {
	maxWords: 8,
	maxDuration: 6,
	additionalPreferences: 'Keep poetic lines together.'
};

test('prepares a large manual project without repeatedly serializing the whole track or blocking timers', async () => {
	track.clips = Array.from({ length: 1000 }, (_, index) =>
		subtitle(index * 2000, 'one two three four')
	);
	const serializeTrack = vi.spyOn(track, 'toJSON');
	const serializeTranslations = vi.spyOn(project.content.projectTranslation, 'toJSON');
	const session = new ManualAiSession();
	session.start();
	let yielded = false;
	let yieldedBeforePrompt = false;
	vi.mocked(invoke).mockImplementation(async () => {
		yieldedBeforePrompt = yielded;
		return 'Rearrangement instructions';
	});
	const timer = setTimeout(() => {
		yielded = true;
	}, 0);
	const result = previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn(),
		session
	);
	const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
	try {
		// Prévoit la charge de la suite parallèle sans relâcher les contrôles de sérialisation.
		await vi.waitFor(() => expect(session.steps).toHaveLength(1), { timeout: 5000 });
		expect(serializeTrack.mock.calls.length).toBeLessThan(100);
		expect(serializeTranslations.mock.calls.length).toBeLessThan(100);
		expect(yieldedBeforePrompt).toBe(true);
		expect(track.clips).toHaveLength(1000);
	} finally {
		clearTimeout(timer);
		session.cancel();
		await rejected;
	}
}, 10000);

test.each(['edit', 'translations', 'switch', 'cancel'])(
	'stops preparation before the first prompt after %s while yielding to the UI',
	async (action) => {
		track.clips = Array.from({ length: 100 }, (_, index) => subtitle(index * 1000, 'one two'));
		const controller = new AbortController();
		const session = new ManualAiSession();
		session.start();
		const timer = setTimeout(() => {
			if (action === 'edit') (track.clips[0] as SpeechClip).setParts([textPart('Manual edit')]);
			if (action === 'translations')
				project.content.projectTranslation.versesTranslations.english = { '1:1': 'Updated' };
			if (action === 'switch') globalState.currentProject = null;
			if (action === 'cancel') controller.abort();
		}, 0);
		try {
			await expect(
				previewProjectSubtitles(
					project,
					globalState.settings!.aiTranslationSettings,
					options,
					controller.signal,
					vi.fn(),
					session
				)
			).rejects.toThrow();
			expect(session.steps).toHaveLength(0);
			expect(invoke).not.toHaveBeenCalled();
			expect(track.clips).toHaveLength(100);
		} finally {
			clearTimeout(timer);
			session.cancel();
		}
	}
);

test('checks complete manual word coverage before allowing preview and undoable application without a key', async () => {
	globalState.settings!.aiTranslationSettings.openAiApiKey = '';
	track.clips = [subtitle(0, 'One two three four')];
	vi.mocked(invoke).mockResolvedValue('Rearrangement instructions');
	const session = new ManualAiSession();
	session.start();
	const result = previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		{ ...options, maxWords: 2 },
		new AbortController().signal,
		vi.fn(),
		session
	);
	await vi.waitFor(() => expect(session.steps).toHaveLength(1));
	const step = session.steps[0];
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	step.response = JSON.stringify({ requestId, result: { blocks: [{ id: 0, ends: [2] }] } });
	session.submit();
	expect(step.status).toBe('waiting');
	expect(track.clips).toHaveLength(1);
	step.response = JSON.stringify({ requestId, result: { blocks: [{ id: 0, ends: [2, 4] }] } });
	session.submit();
	const plan = await result;
	expect(track.clips).toHaveLength(1);
	expect(invoke).toHaveBeenCalledTimes(1);
	plan.apply();
	expect(track.clips.filter((clip) => clip instanceof SpeechClip)).toHaveLength(2);
	ProjectHistoryManager.undo();
	expect((globalState.getSpeechTrack.clips[0] as SpeechClip).text).toBe('One two three four');
});

/**
 * Exécute la préparation et l'approbation pour les tests du découpage existant.
 * @param {Project} project Projet de test.
 * @param {RearrangementPreferences} preferences Limites et préférences de découpage.
 * @param {AbortSignal} signal Annulation du traitement.
 * @param {(progress: number) => void} onProgress Suivi de progression.
 * @returns {Promise<{count: number; skipped: number}>} Résultat appliqué.
 */
async function rearrangeProjectSubtitles(
	project: Project,
	preferences: RearrangementPreferences,
	signal: AbortSignal,
	onProgress: (progress: number) => void
): Promise<{ count: number; skipped: number }> {
	const plan = await previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		preferences,
		signal,
		onProgress
	);
	return plan.apply();
}

/**
 * Construit un sous-titre avec des durées vocales mesurées.
 * @param {number} start Début en millisecondes.
 * @param {string} text Texte source.
 * @returns {SpeechClip} Clip aligné.
 */
function subtitle(start: number, text: string): SpeechClip {
	const words = text
		.split(' ')
		.map((word, i) => ({ word, start: i * 0.5, end: i * 0.5 + 0.3, spokenDuration: 0.3 }));
	return new SpeechClip(start, start + words.length * 500, text, {}, true, null, {
		source: 'api',
		timeFrom: start / 1000,
		timeTo: start / 1000 + words.length * 0.5,
		words
	});
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	track = new SpeechTrack();
	project = new Project(
		new ProjectDetail(
			'Rearrangement',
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
	ProjectHistoryManager.resetForCurrentProject();
	vi.mocked(invoke).mockImplementation(async (_command, args) => {
		const request = (
			args as {
				request: { batch: { timeline: { type: string; id: number; words?: unknown[] }[] } };
			}
		).request;
		return {
			blocks: request.batch.timeline
				.filter((entry) => entry.type === 'speech')
				.map((entry) => ({ id: entry.id, ends: [entry.words!.length] }))
		};
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(invoke).mockReset();
	ProjectHistoryManager.clear();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

test('previews only changed subtitles without mutating the track until approval', async () => {
	const first = subtitle(0, 'one two');
	const second = subtitle(1000, 'three four');
	const untouched = new SpeechClip(4000, 5000, 'untimed and unchanged');
	track.clips = [first, second, untouched];
	const plan = await previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(track.clips).toEqual([first, second, untouched]);
	expect(project.projectEditorState.subtitlesEditor.completedAiSteps.rearrangement).toBe(false);
	expect(plan.before).toEqual([first, second]);
	expect(plan.after.map((clip) => clip.text)).toEqual(['one two three four']);
	expect(plan.skipped).toBe(1);
	plan.apply();
	expect(project.projectEditorState.subtitlesEditor.completedAiSteps.rearrangement).toBe(true);
	expect(track.clips).toContain(untouched);
	expect(() => plan.apply()).toThrow();
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechClips.map((clip) => clip.text)).toEqual([
		'one two',
		'three four',
		'untimed and unchanged'
	]);
});

test('normalizes Arabic punctuation after rearrangement with consistent aligned words and undo', async () => {
	track.clips = [subtitle(0, 'كيف حالك?')];
	const plan = await previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect((track.clips[0] as SpeechClip).text).toBe('كيف حالك?');
	expect(plan.after[0].text).toBe('كيف حالك؟');
	expect(plan.after[0].alignmentMetadata!.matchedText).toBe('كيف حالك؟');
	expect(plan.after[0].alignmentMetadata!.words.map((word) => word.word)).toEqual(['كيف', 'حالك؟']);
	plan.apply();
	expect(globalState.getSpeechClips[0].text).toBe('كيف حالك؟');
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechClips[0].text).toBe('كيف حالك?');
});

test.each(['edit', 'switch', 'cancel', 'translations', 'undo'])(
	'refuses applying an outdated preview after %s',
	async (action) => {
		track.clips = [subtitle(0, 'one two')];
		const controller = new AbortController();
		const plan = await previewProjectSubtitles(
			project,
			globalState.settings!.aiTranslationSettings,
			options,
			controller.signal,
			vi.fn()
		);
		if (action === 'edit') (track.clips[0] as SpeechClip).setParts([textPart('Manual edit')]);
		if (action === 'switch') globalState.currentProject = null;
		if (action === 'cancel') controller.abort();
		if (action === 'translations')
			project.content.projectTranslation.versesTranslations.english = {
				'1:1': 'Updated translation'
			};
		if (action === 'undo') {
			ProjectHistoryManager.track('edit', () => {
				(track.clips[0] as SpeechClip).setParts([textPart('Manual edit')]);
			});
			ProjectHistoryManager.undo();
		}
		expect(() => plan.apply()).toThrow();
	}
);

test('sends chronological speech blocks then extends short results into silence with undo support', async () => {
	const silence = new SilenceClip(1001, 1999);
	track.clips = [
		subtitle(0, 'one two'),
		silence,
		subtitle(2000, 'three four'),
		subtitle(3000, 'five six')
	];
	const before = track.clips.map((clip) => [
		clip.id,
		clip.startTime,
		clip.endTime,
		clip instanceof SpeechClip ? clip.text : ''
	]);
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(project.projectEditorState.subtitlesEditor.completedAiSteps.rearrangement).toBe(true);
	const request = vi.mocked(invoke).mock.calls[0][1] as { request: { batch: unknown } };
	expect(request.request.batch).toMatchObject({
		preferences: options,
		timeline: [
			{ type: 'speech', words: [{ text: 'one' }, { text: 'two' }] },
			{ type: 'silence', start: 1.001, end: 1.999 },
			{
				type: 'speech',
				words: [{ text: 'three' }, { text: 'four' }, { text: 'five' }, { text: 'six' }]
			}
		]
	});
	expect(JSON.stringify(request.request.batch)).not.toMatch(/clipId|subtitleId/);
	expect(track.clips.find((clip) => clip instanceof SilenceClip)).toMatchObject({
		startTime: 1501,
		endTime: 1999
	});
	const subs = track.clips.filter((clip): clip is SpeechClip => clip instanceof SpeechClip);
	expect(subs.map((clip) => clip.text)).toEqual(['one two', 'three four five six']);
	expect(subs.map((clip) => [clip.startTime, clip.endTime])).toEqual([
		[0, 1500],
		[2000, 4000]
	]);
	expect([silence.startTime, silence.endTime]).toEqual([1001, 1999]);
	await ProjectHistoryManager.undo();
	expect(globalState.getSubtitlesEditorState.completedAiSteps.rearrangement).toBe(false);
	expect(
		globalState
			.currentProject!.content.timeline.getFirstTrack(TrackType.Subtitle)
			.clips.map((clip) => [
				clip.id,
				clip.startTime,
				clip.endTime,
				clip instanceof SpeechClip ? clip.text : ''
			])
	).toEqual(before);
	await ProjectHistoryManager.redo();
	expect(globalState.getSubtitlesEditorState.completedAiSteps.rearrangement).toBe(true);
	expect(
		globalState.getSpeechTrack.clips.filter((clip) => clip instanceof SpeechClip)
	).toHaveLength(2);
});

test('extends split subtitles into existing silence without losing padding or WBW timing and supports undo', async () => {
	const padded = subtitle(1000, 'one two');
	padded.endTime = 2500;
	padded.duration = 1500;
	padded.alignmentMetadata!.timeTo = 2.5;
	const original = SpeechClip.fromJSON<SpeechClip>(padded.toJSON());
	const silence = new SilenceClip(2501, 2999);
	track.clips = [original, silence, subtitle(3000, 'three four'), new SilenceClip(4001, 6000)];
	vi.mocked(invoke).mockResolvedValue({
		blocks: [
			{ id: 0, ends: [1, 2] },
			{ id: 1, ends: [2] }
		]
	});
	const before = JSON.stringify(track.toJSON());
	const plan = await previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		{ ...options, maxWords: 2 },
		new AbortController().signal,
		vi.fn()
	);
	expect(JSON.stringify(track.toJSON())).toBe(before);
	const last = plan.after.find((clip) => clip.text === 'two')!;
	expect([last.startTime, last.endTime, last.duration]).toEqual([1500, 3000, 1500]);
	expect(last.alignmentMetadata).toMatchObject({
		timeFrom: 1.5,
		timeTo: 3,
		words: [{ word: 'two', start: 0, end: 1.5, spokenDuration: 0.3 }]
	});
	plan.apply();
	expect(track.clips).not.toContain(silence);
	expect(track.clips.some((clip) => clip instanceof SilenceClip && clip.startTime === 4501)).toBe(
		true
	);
	ProjectHistoryManager.undo();
	expect(JSON.stringify(globalState.getSpeechTrack.toJSON())).toBe(before);
	ProjectHistoryManager.redo();
	expect(globalState.getSpeechTrack.clips.find((clip) => clip.id === last.id)?.endTime).toBe(3000);
});

test('extends short results without changing their semantic boundaries or translations', async () => {
	const first = subtitle(0, 'one two');
	const translation = project.content.projectTranslation.createTranslationForText(first.parts);
	translation.partTexts[first.parts[0].id] = 'un deux';
	first.translations.french = translation;
	const silence = new SilenceClip(1001, 1999);
	track.clips = [first, silence, subtitle(2000, 'three four')];
	const plan = await previewProjectSubtitles(
		project,
		globalState.settings!.aiTranslationSettings,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(plan.before).toEqual([first, track.clips[2]]);
	expect(plan.after.map((clip) => [clip.startTime, clip.endTime])).toEqual([
		[0, 1500],
		[1500, 3000]
	]);
	plan.apply();
	expect(
		((track.clips[0] as SpeechClip).translations.french as VerseTranslation).partTexts[
			first.parts[0].id
		]
	).toBe('un deux');
	expect(first.endTime).toBe(1000);
	expect(translation.partTexts[first.parts[0].id]).toBe('un deux');
});

test('keeps measured pauses as semantic boundaries and shares insufficient silence between short results', async () => {
	const clip = new SpeechClip(0, 1600, 'before after', {}, true, null, {
		source: 'api',
		timeFrom: 0,
		timeTo: 1.6,
		words: [
			{ word: 'before', start: 0, end: 0.3, spokenDuration: 0.3 },
			{ word: 'after', start: 1.3, end: 1.6, spokenDuration: 0.3 }
		]
	});
	track.clips = [SpeechClip.fromJSON<SpeechClip>(clip.toJSON())];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(
		track.clips
			.filter((item) => item instanceof SpeechClip)
			.map((item) => [item.startTime, item.endTime])
	).toEqual([
		[0, 800],
		[800, 1600]
	]);
	expect(
		track.clips.some(
			(item) => item instanceof SilenceClip && item.startTime === 301 && item.endTime === 1299
		)
	).toBe(false);
});

test('adds missing silence from zero to the first subtitle and restores the gap with undo', async () => {
	track.clips = [subtitle(1000, 'first words')];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(track.clips[0]).toBeInstanceOf(SilenceClip);
	expect([track.clips[0].startTime, track.clips[0].endTime]).toEqual([0, 499]);
	ProjectHistoryManager.undo();
	expect(globalState.getSpeechTrack.clips).toHaveLength(1);
	expect(globalState.getSpeechTrack.clips[0].startTime).toBe(1000);
});

test('shortens an existing initial silence without duplicating it or mutating its source', async () => {
	const silence = new SilenceClip(0, 999);
	track.clips = [silence, subtitle(1000, 'first words')];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(track.clips.filter((clip) => clip instanceof SilenceClip)).toHaveLength(1);
	expect([track.clips[0].startTime, track.clips[0].endTime]).toEqual([0, 499]);
	expect(silence.endTime).toBe(999);
});

test('preserves quotations and Quran ranges when splitting and merging', async () => {
	const first = subtitle(0, 'one two three');
	first.setParts([textPart('one '), citationPart('two three')]);
	track.clips = [first];
	track.clips[1] = new SpeechClip(
		1500,
		2500,
		[quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 })],
		{},
		true,
		null,
		{
			source: 'api',
			timeFrom: 1.5,
			timeTo: 2.5,
			words: [
				{ word: 'بسم', start: 0, end: 0.5 },
				{ word: 'الله', start: 0.5, end: 1 }
			]
		}
	);
	vi.mocked(invoke).mockResolvedValue({ blocks: [{ id: 0, ends: [2, 4, 5] }] });
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(
		track.clips
			.filter((item): item is SpeechClip => item instanceof SpeechClip)
			.map((item) => item.parts.filter((part) => part.type !== 'text'))
	).toMatchObject([
		[{ type: 'citation', text: 'two' }],
		[
			{ type: 'citation', text: 'three' },
			{ type: 'quran', reference: { startWord: 1, endWord: 1 } }
		],
		[{ type: 'quran', reference: { startWord: 2, endWord: 2 } }]
	]);
});

test.each([
	{ blocks: [{ id: 0, ends: [1] }] },
	{ blocks: [] },
	{ blocks: [{ id: 0, ends: [2, 2] }] },
	{
		blocks: [
			{ id: 0, ends: [2] },
			{ id: 0, ends: [2] }
		]
	}
])('rejects invalid AI boundaries atomically: %j', async (response) => {
	track.clips = [subtitle(0, 'one two')];
	const before = JSON.stringify(track.toJSON());
	vi.mocked(invoke).mockResolvedValue(response);
	await expect(
		rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn())
	).rejects.toThrow();
	expect(JSON.stringify(track.toJSON())).toBe(before);
});

test('enforces word limits even if AI requests one long subtitle before extending short results', async () => {
	track.clips = [subtitle(0, 'one two three four five six')];
	await rearrangeProjectSubtitles(
		project,
		{ ...options, maxWords: 2, maxDuration: 1 },
		new AbortController().signal,
		vi.fn()
	);
	const clips = track.clips.filter((item): item is SpeechClip => item instanceof SpeechClip);
	expect(clips.flatMap((item) => item.text.split(' '))).toEqual([
		'one',
		'two',
		'three',
		'four',
		'five',
		'six'
	]);
	expect(
		clips.every((item) => item.alignmentMetadata!.words.length <= 2 && item.duration <= 1500)
	).toBe(true);
});

test('keeps independent translations attached to their occurrences through regrouping and undo', async () => {
	const first = subtitle(0, 'one two');
	const second = subtitle(2000, 'three four');
	const third = subtitle(3000, 'five six');
	for (const clip of [first, second, third]) {
		clip.alignmentMetadata!.words.forEach((word) => {
			delete word.spokenDuration;
		});
		const translation = project.content.projectTranslation.createTranslationForText(clip.parts);
		translation.status = 'ai translated';
		translation.partTexts[clip.parts[0].id] = 'Translation: ' + clip.text;
		clip.translations = { french: translation };
	}
	const silence = new SilenceClip(1001, 1999);
	track.clips = [first, silence, second, third];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	const extended = track.clips.find(
		(clip): clip is SpeechClip => clip instanceof SpeechClip && clip.text === first.text
	)!;
	expect(extended.parts[0].id).toBe(first.parts[0].id);
	expect((extended.translations.french as VerseTranslation).partTexts[first.parts[0].id]).toBe(
		'Translation: one two'
	);
	const changed = track.clips.find(
		(clip): clip is SpeechClip => clip instanceof SpeechClip && clip.text === 'three four five six'
	)!;
	expect((changed.translations.french as VerseTranslation).partTexts).toMatchObject({
		[second.parts[0].id]: 'Translation: three four',
		[third.parts[0].id]: 'Translation: five six'
	});
	expect(changed.parts.map((part) => part.id)).toEqual(
		expect.arrayContaining([second.parts[0].id, third.parts[0].id])
	);
	ProjectHistoryManager.undo();
	const restored = globalState.getSpeechTrack.clips.find(
		(clip) => clip.id === second.id
	) as SpeechClip;
	expect((restored.translations.french as VerseTranslation).partTexts[second.parts[0].id]).toBe(
		'Translation: three four'
	);
});

test('processes long speech with overlapping context and no missing or duplicated words', async () => {
	const tokens = Array.from({ length: 900 }, (_, i) => `word${i}`);
	track.clips = [subtitle(0, tokens.join(' '))];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(
		track.clips
			.filter((clip): clip is SpeechClip => clip instanceof SpeechClip)
			.flatMap((clip) => clip.text.split(' '))
	).toEqual(tokens);
	for (const call of vi.mocked(invoke).mock.calls) {
		const batch = (call[1] as { request: { batch: { timeline: { words?: unknown[] }[] } } }).request
			.batch;
		expect(
			batch.timeline.reduce((sum, entry) => sum + (entry.words?.length ?? 0), 0)
		).toBeLessThanOrEqual(650);
	}
	const secondBatch = (
		vi.mocked(invoke).mock.calls[1][1] as { request: { batch: { contextBefore: string } } }
	).request.batch;
	expect(secondBatch.contextBefore.split(' ')).toHaveLength(25);
});

test.each([false, true])(
	'preserves every word with configurable rearrangement batches in manual mode: %s',
	async (manual) => {
		const tokens = Array.from({ length: 900 }, (_, i) => `word${i}`);
		const session = new ManualAiSession();
		const request = vi
			.spyOn(session, 'request')
			.mockImplementation(async (_kind, input, validate) => {
				const timeline = (
					input.batch as { timeline: { type: string; id: number; words?: unknown[] }[] }
				).timeline;
				return validate({
					blocks: timeline
						.filter((entry) => entry.type === 'speech')
						.map((entry) => ({ id: entry.id, ends: [entry.words!.length] }))
				});
			});
		for (const [size, calls] of [
			[25, 8],
			[100, 2],
			[2000, 1]
		]) {
			globalState.settings!.aiTranslationSettings.analysisBatchSize = size;
			track.clips = [subtitle(0, tokens.join(' '))];
			vi.mocked(invoke).mockClear();
			request.mockClear();
			const plan = await previewProjectSubtitles(
				project,
				globalState.settings!.aiTranslationSettings,
				options,
				new AbortController().signal,
				vi.fn(),
				manual ? session : undefined
			);
			expect(manual ? request : invoke).toHaveBeenCalledTimes(calls);
			plan.apply();
			expect(globalState.getSpeechClips.flatMap((clip) => clip.text.split(' '))).toEqual(tokens);
		}
	}
);

test('does not apply earlier batches when a later request fails', async () => {
	track.clips = [subtitle(0, Array.from({ length: 900 }, (_, i) => `word${i}`).join(' '))];
	const original = track.clips[0];
	vi.mocked(invoke)
		.mockResolvedValueOnce({ blocks: [{ id: 0, ends: [650] }] })
		.mockRejectedValueOnce(new Error('failed'));
	await expect(
		rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn())
	).rejects.toThrow();
	expect(track.clips).toEqual([original]);
});

test('protects subtitles whose displayed text no longer matches its alignment', async () => {
	const edited = subtitle(0, 'one two');
	edited.setParts([textPart('changed text')]);
	track.clips = [edited];
	await expect(
		rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn())
	).rejects.toThrow('No editable subtitles');
	expect(invoke).not.toHaveBeenCalled();
	expect(track.clips).toEqual([edited]);
});

test('clears editor selections that refer to replaced subtitles', async () => {
	const first = subtitle(0, 'one two');
	const second = subtitle(1000, 'three four');
	track.clips = [first, second];
	project.projectEditorState.subtitlesEditor.editSubtitle = first;
	project.projectEditorState.subtitlesEditor.pendingSplitEditNextId = second.id;
	project.projectEditorState.stylesEditor.selectedSubtitles = [first, second];
	await rearrangeProjectSubtitles(project, options, new AbortController().signal, vi.fn());
	expect(project.projectEditorState.subtitlesEditor.editSubtitle).toBeNull();
	expect(project.projectEditorState.subtitlesEditor.pendingSplitEditNextId).toBeNull();
	expect(project.projectEditorState.stylesEditor.selectedSubtitles).toEqual([]);
});

test('retains untimed and decorated clips unchanged and reports them', async () => {
	const untimed = new SpeechClip(2000, 3000, 'untimed');
	const decorated = subtitle(4000, 'image caption');
	decorated.associatedImagePath = '/image.png';
	track.clips = [subtitle(0, 'one two'), untimed, decorated];
	const result = await rearrangeProjectSubtitles(
		project,
		options,
		new AbortController().signal,
		vi.fn()
	);
	expect(result.skipped).toBe(2);
	expect(track.clips).toContain(untimed);
	expect(track.clips).toContain(decorated);
});

test.each(['cancel', 'edit', 'switch', 'network'])(
	'does not apply a stale or failed result: %s',
	async (action) => {
		track.clips = [subtitle(0, 'one two')];
		const controller = new AbortController();
		vi.mocked(invoke).mockImplementation(async () => {
			if (action === 'cancel') controller.abort();
			if (action === 'edit') (track.clips[0] as SpeechClip).setParts([textPart('edited text')]);
			if (action === 'switch') globalState.currentProject = null;
			if (action === 'network') throw new Error('secret provider detail');
			return { blocks: [{ id: 0, ends: [2] }] };
		});
		await expect(
			rearrangeProjectSubtitles(project, options, controller.signal, vi.fn())
		).rejects.toThrow();
		expect(track.clips).toHaveLength(1);
		if (action === 'edit') expect((track.clips[0] as SpeechClip).text).toBe('edited text');
	}
);
