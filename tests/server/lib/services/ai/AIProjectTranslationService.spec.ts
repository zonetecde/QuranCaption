import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	applyAIProjectTranslationResults,
	buildAIProjectTranslationBatches,
	getEligibleAIProjectTranslationSubtitles,
	resolveAIProjectTranslationSuccessContext,
	validateAIProjectTranslationBatch,
	type AIProjectTranslationBatch,
	type AIProjectTranslationCandidate
} from '$lib/services/ai/AIProjectTranslationService';
import { citationPart, quranPart, textPart, referenceKey } from '$lib/core/speechParts';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
vi.mock('$lib/services/translations/translationCatalog.svelte', async (original) => ({
	...(await original<typeof import('$lib/services/translations/translationCatalog.svelte')>()),
	packJson: async () => ({ '2': { '255': [['Allah', 'not']] } })
}));
import Settings from '$lib/classes/settings/Settings.svelte';

/**
 * Construit un batch de test avec un passage Quran partiel et une citation.
 * @returns {AIProjectTranslationBatch} Batch structuré minimal.
 */
function createBatch(): AIProjectTranslationBatch {
	const quranAnchor = quranPart({ surah: 2, verse: 255, startWord: 1, endWord: 2 });
	const citationAnchor = citationPart('إنما الأعمال بالنيات');
	const subtitle = new SpeechClip(0, 1000, [
		textPart('قال '),
		quranAnchor,
		textPart(' ثم '),
		citationAnchor
	]);
	const translation = new SpeechTranslation(subtitle.parts, 'to translate');
	subtitle.translations.test = translation;
	const candidate: AIProjectTranslationCandidate = {
		subtitle,
		translation,
		snapshot: JSON.stringify([subtitle.parts, subtitle.startTime, subtitle.endTime, translation]),
		textIds: subtitle.parts.filter((p) => p.type === 'text').map((p) => p.id),
		anchors: [
			{
				i: quranAnchor.id,
				k: 'q',
				s: referenceKey(quranAnchor.reference),
				r: '2:255',
				f: false,
				l: false,
				a: 'اللَّهُ لَا',
				u: ['God', 'there', 'is', 'no', 'deity'],
				w: ['Allah', 'not']
			},
			{
				i: citationAnchor.id,
				k: 'c',
				s: citationAnchor.text
			}
		],
		quranExpectations: [
			{
				anchor: quranAnchor,
				unitCount: 5,
				locked: false,
				fullVerse: false,
				resetToFullVerse: false
			}
		],
		wordCount: 8
	};

	return {
		batchId: 'test-batch',
		candidates: [candidate],
		beforeSubtitleIds: [],
		afterSubtitleIds: [],
		request: {
			timeline: [{ i: subtitle.id, editable: true, durationMs: 1000, pauseBeforeMs: 0, parts: [] }]
		},
		wordCount: 8
	};
}

/**
 * Crée un projet minimal capable de sauvegarder une opération d'historique.
 * @returns {Project} Projet de test.
 */
function createProject(): Project {
	const videoStyle = new VideoStyle();
	videoStyle.styles = [
		new StylesData('arabic', [
			new Category({
				id: 'text',
				styles: [new Style({ id: 'font-size', value: 90, valueType: 'number' })]
			})
		])
	];
	return new Project(
		new ProjectDetail(
			'AI translation test',
			'speaker',
			undefined,
			undefined,
			undefined,
			null,
			null,
			'speech'
		),
		new ProjectContent(new Timeline([new SpeechTrack()]), [], undefined, videoStyle)
	);
}

describe('AIProjectTranslationService', () => {
	const originalSettings = globalState.settings;
	beforeEach(() => {
		loadLocale('en');
		setLocale('en');
		globalState.settings = new Settings();
	});

	afterEach(() => {
		ProjectHistoryManager.clear();
		globalState.currentProject = null;
		globalState.settings = originalSettings;
		vi.unstubAllGlobals();
	});

	test('keeps an uncertain translation intact, saves its review reason and focuses only review items with undo/redo', () => {
		initializeClassRegistry();
		const project = createProject();
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const batch = createBatch();
		const { subtitle, translation } = batch.candidates[0];
		const initialId = subtitle.parts[0].id;
		translation.textPart(initialId).text = 'Existing safe translation';
		translation.parts[initialId].inlineStyleRuns = [
			{ startWordIndex: 0, endWordIndex: 1, bold: true, italic: false, underline: false }
		];
		const before = JSON.stringify(translation.toJSON());
		batch.candidates[0].snapshot = JSON.stringify([
			subtitle.parts,
			subtitle.startTime,
			subtitle.endTime,
			translation
		]);
		project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(subtitle);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		edition.showInTranslationsEditor = false;
		globalState.currentProject = project;
		project.projectEditorState.translationsEditor.searchQuery = 'previous search';
		project.projectEditorState.translationsEditor.filters = { 'to translate': true };
		ProjectHistoryManager.resetForCurrentProject();
		const report = {
			errors: [],
			validItems: [
				{
					candidate: batch.candidates[0],
					partTexts: {},
					quranRanges: {},
					reviewReason: 'The source phrase is garbled. Listen and correct it first.'
				}
			]
		};
		expect(translation.status).toBe('to translate');
		expect(
			resolveAIProjectTranslationSuccessContext(
				globalState.currentProject!,
				edition,
				report.validItems[0]
			)
		).toBe('');
		const applied = applyAIProjectTranslationResults(
			globalState.currentProject!,
			edition,
			report.validItems
		);
		expect(applied).toEqual({ appliedSubtitles: 0, reviewSubtitles: 1 });
		expect(translation.textPart(initialId).text).toBe('Existing safe translation');
		expect(translation.parts[initialId].inlineStyleRuns).toHaveLength(1);
		expect(translation.status).toBe('to review');
		expect(translation.getFilterStatus()).toBe('to review');
		expect(translation.reviewReason).toContain('garbled');
		expect(globalState.getTranslationsState.filters).toEqual({
			'to translate': false,
			'to review': true,
			'ai translated': false,
			reviewed: false
		});
		expect(globalState.getTranslationsState.searchQuery).toBe('');
		expect(edition.showInTranslationsEditor).toBe(true);
		const restored = Project.fromJSON(project.toJSON()) as Project;
		expect(
			(
				restored.content.timeline.getFirstTrack(TrackType.Subtitle).clips[0] as SpeechClip
			).getTranslation('test').reviewReason
		).toContain('garbled');
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(JSON.stringify(globalState.getSpeechClips[0].getTranslation('test').toJSON())).toBe(
			before
		);
		expect(globalState.getTranslationsState.searchQuery).toBe('previous search');
		expect(globalState.getTranslationsState.filters).toEqual({ 'to translate': true });
		ProjectHistoryManager.redo();
		expect(globalState.getSpeechClips[0].getTranslation('test').status).toBe('to review');
		expect(
			getEligibleAIProjectTranslationSubtitles(
				globalState.currentProject!,
				globalState.getProjectTranslation.addedTranslationEditions[0],
				{
					retryErrors: true,
					overwriteAiTranslated: false,
					overwriteReviewed: false,
					overwriteManualQuran: false
				}
			)
		).toHaveLength(1);
	});

	test.each(['plain', 'structured'])(
		'applies an uncertain %s proposal as editable text with its review reason and undo/redo',
		(kind) => {
			initializeClassRegistry();
			const project = createProject();
			const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
			const batch = createBatch();
			const candidate = batch.candidates[0];
			if (kind === 'plain') {
				candidate.subtitle.setParts([textPart('ده كم شخص يأخذ كم شخص')]);
				candidate.anchors = [];
				candidate.textIds = [candidate.subtitle.parts[0].id];
				candidate.quranExpectations = [];
			}
			candidate.snapshot = JSON.stringify([
				candidate.subtitle.parts,
				candidate.subtitle.startTime,
				candidate.subtitle.endTime,
				candidate.translation
			]);
			const originalSource = candidate.subtitle.text;
			const before = JSON.stringify(candidate.translation.toJSON());
			project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(candidate.subtitle);
			project.content.projectTranslation.addedTranslationEditions = [edition];
			globalState.currentProject = project;
			ProjectHistoryManager.resetForCurrentProject();
			const issue = 'Contextual guess: listen to verify the intended wording.';
			const report = validateAIProjectTranslationBatch(batch, {
				i: [
					{
						i: candidate.subtitle.id,
						f:
							kind === 'plain'
								? ['How many people does this involve?']
								: ['He said ', ' then ', ''],
						c: kind === 'plain' ? [] : [{ i: 'citation-1', t: 'Actions depend on intentions' }],
						q: kind === 'plain' ? [] : [{ i: 'quran-0', s: 0, e: 1 }],
						issue
					}
				]
			});
			expect(report.errors).toEqual([]);
			expect(report.validItems).toHaveLength(1);
			// Une supposition ne doit pas devenir une référence fiable pour les lots suivants.
			expect(
				resolveAIProjectTranslationSuccessContext(
					globalState.currentProject!,
					edition,
					report.validItems[0]
				)
			).toBe('');
			expect(
				applyAIProjectTranslationResults(globalState.currentProject!, edition, report.validItems)
			).toEqual({
				appliedSubtitles: 0,
				reviewSubtitles: 1
			});
			const proposal =
				kind === 'plain'
					? { [candidate.textIds[0]]: 'How many people does this involve?' }
					: {
							[candidate.textIds[0]]: 'He said ',
							[candidate.textIds[1]]: ' then ',
							[candidate.textIds[2]]: '',
							[candidate.anchors[1].i]: 'Actions depend on intentions'
						};
			for (const [id, text] of Object.entries(proposal))
				expect(candidate.translation.textPart(id).text).toBe(text);
			expect(candidate.translation.status).toBe('to review');
			expect(candidate.translation.reviewReason).toBe(issue);
			expect(candidate.subtitle.text).toBe(originalSource);
			expect(globalState.getTranslationsState.filters['to review']).toBe(true);
			if (kind === 'structured') {
				const segment = candidate.translation.getQuranSegment(candidate.anchors[0].i, 4);
				expect(segment.startUnitIndex).toBe(0);
				expect(segment.endUnitIndex).toBe(1);
			}
			expect(ProjectHistoryManager.undo()).toBe(true);
			expect(JSON.stringify(globalState.getSpeechClips[0].getTranslation('test').toJSON())).toBe(
				before
			);
			expect(ProjectHistoryManager.redo()).toBe(true);
			for (const [id, text] of Object.entries(proposal))
				expect(globalState.getSpeechClips[0].getTranslation('test').textPart(id).text).toBe(text);
			expect(globalState.getSpeechClips[0].getTranslation('test').reviewReason).toBe(issue);
			expect(globalState.getSpeechClips[0].getTranslation('test').status).toBe('to review');
		}
	);

	test('focuses remaining review translations after another subtitle is translated successfully', () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const batch = createBatch();
		const pending = new SpeechClip(2000, 3000, 'Source to verify');
		pending.translations.test = new SpeechTranslation(pending.parts, 'to review');
		pending.translations.test.textPart(pending.parts[0].id).text = 'Existing translation';
		project.content.timeline
			.getFirstTrack(TrackType.Subtitle)
			.clips.push(batch.candidates[0].subtitle, pending);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		globalState.currentProject = project;
		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: batch.candidates[0].subtitle.id,
					f: ['He said ', ' then ', ''],
					c: [{ i: 'citation-1', t: 'Quoted words' }],
					q: [{ i: 'quran-0', s: 0, e: 1 }],
					issue: ''
				}
			]
		});
		const applied = applyAIProjectTranslationResults(
			globalState.currentProject!,
			edition,
			report.validItems
		);
		expect(applied).toEqual({ appliedSubtitles: 1, reviewSubtitles: 1 });
		expect(globalState.getTranslationsState.filters['to review']).toBe(true);
		expect(globalState.getTranslationsState.filters['ai translated']).toBe(false);
		expect(globalState.shared.translationScrollTargetClipId).toBeNull();
	});

	test.each(['free text', 'citation'])(
		'converts an uncertainty placeholder in %s into a review notice without using it as subtitle text',
		(location) => {
			const batch = createBatch();
			const report = validateAIProjectTranslationBatch(batch, {
				i: [
					{
						i: batch.candidates[0].subtitle.id,
						f: [location === 'free text' ? 'O Allah, [unclear phrase].' : 'He said ', ' then ', ''],
						c: [{ i: 'citation-1', t: location === 'citation' ? '[inaudible]' : 'Quoted words' }],
						q: [{ i: 'quran-0', s: 0, e: 1 }],
						issue: ''
					}
				]
			});
			expect(report.errors).toEqual([]);
			expect(report.validItems[0].reviewReason).toContain('uncertainty');
			expect(report.validItems[0].partTexts).toEqual({});
		}
	);

	test('preserves manual Quran text on a review item even when full-verse reset is enabled', () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const batch = createBatch();
		const candidate = batch.candidates[0];
		const full = quranPart({ surah: 2, verse: 255, startWord: null, endWord: null });
		candidate.subtitle.setParts([textPart('Speech '), full]);
		candidate.translation.textPart(candidate.subtitle.parts[0].id).text = 'Existing ';
		const segment = candidate.translation.getOrCreateQuranSegment(full.id, 4);
		segment.isBruteForce = true;
		segment.manualText = 'My manual verse translation';
		const originalSegments = JSON.stringify(candidate.translation.parts);
		candidate.snapshot = JSON.stringify([
			candidate.subtitle.parts,
			candidate.subtitle.startTime,
			candidate.subtitle.endTime,
			candidate.translation
		]);
		project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(candidate.subtitle);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		globalState.currentProject = project;
		const report = {
			validItems: [
				{
					candidate,
					partTexts: {},
					quranRanges: {},
					reviewReason: 'Source wording needs checking.'
				}
			]
		};
		applyAIProjectTranslationResults(globalState.currentProject!, edition, report.validItems, {
			retryErrors: true,
			overwriteAiTranslated: true,
			overwriteReviewed: true,
			overwriteManualQuran: true
		});
		expect(candidate.translation.textPart(candidate.subtitle.parts[0].id).text).toBe('Existing ');
		expect(JSON.stringify(candidate.translation.parts)).toBe(originalSegments);
	});

	test.each([
		{ issue: 'No proposal', f: [], c: [], q: [] },
		{ issue: null, f: [], c: [], q: [] },
		{ issue: 12, f: [], c: [], q: [] },
		{ issue: 'Unclear source', f: ['Partial translation'], c: [], q: [] },
		{ issue: 'Unclear source', f: [], c: [{ i: 'citation-1', t: 'Partial' }], q: [] }
	])('rejects malformed or mixed review responses: %j', (item) => {
		const batch = createBatch();
		const report = validateAIProjectTranslationBatch(batch, {
			i: [{ i: batch.candidates[0].subtitle.id, ...item }]
		});
		expect(report.validItems).toEqual([]);
		expect(report.errors).not.toEqual([]);
	});

	test('builds contextual batches with Quran edition units and English WBW helpers', async () => {
		loadLocale('fr');
		setLocale('fr');
		const project = createProject();
		const quranEdition = new Edition(
			'quran-en',
			'quran-en',
			'Test edition',
			'English',
			'ltr',
			'test',
			'',
			'',
			''
		);
		const edition = new Edition(
			'language-english',
			'language-english',
			'English',
			'English',
			'ltr',
			'project-language',
			'',
			'',
			'',
			true,
			quranEdition
		);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		project.content.projectTranslation.versesTranslations[edition.name] = {
			'2:255': 'God there is no deity except Him'
		};
		const before = new SpeechClip(0, 1000, 'مقدمة');
		const target = new SpeechClip(1000, 2000, [
			textPart('قال '),
			quranPart({ surah: 2, verse: 255, startWord: 1, endWord: 2 }),
			textPart(' ثم '),
			citationPart('حديث')
		]);
		const after = new SpeechClip(2000, 3000, 'خاتمة');
		before.translations[edition.name] = new SpeechTranslation(before.parts, 'reviewed');
		before.translations[edition.name].textPart(before.parts[0].id).text = 'Introduction';
		target.translations[edition.name] = new SpeechTranslation(target.parts, 'to translate');
		after.translations[edition.name] = new SpeechTranslation(after.parts, 'reviewed');
		after.translations[edition.name].textPart(after.parts[0].id).text = 'Conclusion';
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(before, target, after);
		globalState.currentProject = project;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				json: async () => ({ verses: { '2:255': ['اللَّهُ', 'لَا'] } })
			}))
		);

		const batches = await buildAIProjectTranslationBatches(
			globalState.currentProject!,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: false,
				overwriteReviewed: false,
				overwriteManualQuran: false
			}
		);

		expect(batches).toHaveLength(1);
		expect(batches[0].request.language).toBe('fr');
		expect(batches[0].beforeSubtitleIds).toEqual([before.id]);
		expect(batches[0].afterSubtitleIds).toEqual([after.id]);
		expect(batches[0].request.timeline.map((item) => item.i)).toEqual([0, 1, 2]);
		expect(batches[0].request.timeline.map((item) => item.editable)).toEqual([false, true, false]);
		expect(batches[0].request.timeline[1]).toMatchObject({ durationMs: 1000, pauseBeforeMs: 0 });
		expect(batches[0].request.timeline[1].parts).toEqual([
			{ k: 't', i: 0, s: 'قال ' },
			expect.objectContaining({
				i: 'quran-0',
				k: 'q',
				a: 'اللَّهُ لَا',
				u: ['God', 'there', 'is', 'no', 'deity', 'except', 'Him'],
				w: ['Allah', 'not']
			}),
			{ k: 't', i: 1, s: ' ثم ' },
			expect.objectContaining({ i: 'citation-1', k: 'c', s: 'حديث' }),
			{ k: 't', i: 2, s: '' }
		]);
	});
	test('maps compact batch indexes back to the persistent subtitle', () => {
		const batch = createBatch();
		batch.request.timeline[0].i = 0;
		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: 0,
					f: ['He said ', ' then ', ''],
					c: [{ i: 'citation-1', t: 'Actions are judged by intentions.' }],
					q: [{ i: 'quran-0', s: 1, e: 3 }]
				}
			]
		});

		expect(report.errors).toEqual([]);
		expect(report.validItems[0].candidate.subtitle.id).toBe(batch.candidates[0].subtitle.id);
	});

	test('keeps reviewed subtitles between editable items in the chronological context', async () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		const first = new SpeechClip(0, 1000, [citationPart('بداية الحديث')]);
		const middle = new SpeechClip(2000, 3000, 'تفسير المتكلم');
		const last = new SpeechClip(4000, 5000, [citationPart('نهاية الحديث')]);
		first.translations.test = new SpeechTranslation(first.parts, 'to translate');
		middle.translations.test = new SpeechTranslation(middle.parts, 'reviewed');
		middle.translations.test.textPart(middle.parts[0].id).text = 'Speaker explanation';
		last.translations.test = new SpeechTranslation(last.parts, 'to translate');
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(first, middle, last);
		globalState.currentProject = project;
		const [batch] = await buildAIProjectTranslationBatches(
			globalState.currentProject!,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: false,
				overwriteReviewed: false,
				overwriteManualQuran: false
			}
		);
		expect(batch.request.timeline.map((item) => item.editable)).toEqual([true, false, true]);
		expect(batch.request.timeline[1]).toMatchObject({
			t: 'Speaker explanation',
			pauseBeforeMs: 1000
		});
		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{ i: 0, f: ['« ', ''], c: [{ i: 'citation-0', t: 'Beginning' }] },
				{ i: 2, f: ['', ' »'], c: [{ i: 'citation-0', t: 'End' }] }
			]
		});
		expect(report.errors).toEqual([]);
		expect(report.validItems.map((item) => item.candidate.subtitle)).toEqual([first, last]);
	});

	test('groups scattered review subtitles without resending the whole translated video', async () => {
		globalState.settings!.aiTranslationSettings.projectTranslationBatchWords = 1500;
		const project = createProject();
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		const clips = Array.from({ length: 1200 }, (_, index) => {
			const clip = new SpeechClip(
				index * 3000,
				(index + 1) * 3000,
				`Source phrase number ${index}`
			);
			const translation = new SpeechTranslation(clip.parts, 'ai translated');
			translation.textPart(clip.parts[0].id).text = 'Traduction du passage ' + index;
			clip.translations.test = translation;
			return clip;
		});
		const targets = Array.from({ length: 36 }, (_, index) => clips[index * 33 + 10]);
		for (const clip of targets) {
			clip.translations.test.status = 'to review';
			clip.translations.test.reviewReason = 'Verify the source';
		}
		project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(...clips);
		globalState.currentProject = project;
		const before = JSON.stringify(project.content.timeline.toJSON());
		const batches = await buildAIProjectTranslationBatches(
			globalState.currentProject!,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: false,
				overwriteReviewed: false,
				overwriteManualQuran: false
			}
		);
		expect(batches).toHaveLength(1);
		const batch = batches[0];
		expect(batch.candidates.map(({ subtitle }) => subtitle)).toEqual(targets);
		expect(batch.request.timeline.filter((item) => item.editable)).toHaveLength(36);
		expect(JSON.stringify(batch.request).length).toBeLessThan(20000);
		for (const target of targets) {
			const targetIndex = clips.indexOf(target);
			const promptIndex = batch.request.timeline.findIndex(
				(item) => item.editable && item.parts.some((part) => part.s === target.text)
			);
			expect(batch.request.timeline[promptIndex - 1].t).toBe(
				'Traduction du passage ' + (targetIndex - 1)
			);
			expect(batch.request.timeline[promptIndex + 1].t).toBe(
				'Traduction du passage ' + (targetIndex + 1)
			);
		}
		expect(batch.request.timeline.some((item) => item.contextGapBefore)).toBe(true);
		expect(batch.request.timeline.map((item) => item.i)).toEqual(
			batch.request.timeline.map((_, index) => index)
		);
		expect(JSON.stringify(project.content.timeline.toJSON())).toBe(before);
	});

	test('protects existing text by default and includes legacy statuses in the all scope', () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		const missing = new SpeechClip(0, 1000, 'Missing');
		const failed = new SpeechClip(1000, 2000, 'Failed');
		const existing = new SpeechClip(2000, 3000, 'Existing');
		missing.translations.test = new SpeechTranslation(missing.parts, 'to translate');
		failed.translations.test = new SpeechTranslation(failed.parts, 'ai error');
		existing.translations.test = new SpeechTranslation(existing.parts, 'to review');
		existing.translations.test.textPart(existing.parts[0].id).text = 'Edited translation';
		project.content.timeline
			.getFirstTrack(TrackType.Subtitle)!
			.clips.push(missing, failed, existing);
		globalState.currentProject = project;
		const options = {
			retryErrors: true,
			overwriteAiTranslated: false,
			overwriteReviewed: false,
			overwriteManualQuran: false
		};
		expect(
			getEligibleAIProjectTranslationSubtitles(globalState.currentProject!, edition, options)
		).toEqual([missing, failed]);
		expect(
			getEligibleAIProjectTranslationSubtitles(globalState.currentProject!, edition, {
				...options,
				overwriteReviewed: true
			})
		).toEqual([missing, failed, existing]);
	});

	test('prefers sentence boundaries once a batch is large enough', async () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		const clips = [
			new SpeechClip(0, 1000, 'word '.repeat(590) + '.'),
			new SpeechClip(1000, 2000, 'word '.repeat(30))
		];
		for (const clip of clips)
			clip.translations.test = new SpeechTranslation(clip.parts, 'to translate');
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(...clips);
		globalState.currentProject = project;
		const batches = await buildAIProjectTranslationBatches(
			globalState.currentProject!,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: false,
				overwriteReviewed: false,
				overwriteManualQuran: false
			}
		);
		expect(batches.map((batch) => batch.candidates.length)).toEqual([1, 1]);
	});

	test.each([
		{ size: 150, count: 10 },
		{ size: 650, count: 2 },
		{ size: 8000, count: 1 }
	])(
		'uses the separate translation size without losing candidates: $size',
		async ({ size, count }) => {
			globalState.settings!.aiTranslationSettings.projectTranslationBatchWords = size;
			globalState.settings!.aiTranslationSettings.analysisBatchSize = 25;
			const project = createProject();
			const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
			const clips = Array.from(
				{ length: 30 },
				(_, i) => new SpeechClip(i * 1000, (i + 1) * 1000, 'word '.repeat(40))
			);
			for (const clip of clips)
				clip.translations.test = new SpeechTranslation(clip.parts, 'to translate');
			project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(...clips);
			globalState.currentProject = project;
			const batches = await buildAIProjectTranslationBatches(
				globalState.currentProject!,
				globalState.settings!.aiTranslationSettings,
				edition,
				{
					retryErrors: true,
					overwriteAiTranslated: false,
					overwriteReviewed: false,
					overwriteManualQuran: false
				}
			);
			expect(batches).toHaveLength(count);
			expect(
				batches.flatMap((batch) => batch.candidates.map((candidate) => candidate.subtitle.id))
			).toEqual(clips.map((clip) => clip.id));
		}
	);

	test('bounds requests with long unspaced text and trims distant context', async () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		const before = new SpeechClip(0, 1000, 'x'.repeat(10000));
		const first = new SpeechClip(1000, 2000, '字'.repeat(13000));
		const last = new SpeechClip(2000, 3000, '字'.repeat(13000));
		before.translations.test = new SpeechTranslation(before.parts, 'reviewed');
		before.translations.test.textPart(before.parts[0].id).text = 'Reviewed';
		first.translations.test = new SpeechTranslation(first.parts, 'to translate');
		last.translations.test = new SpeechTranslation(last.parts, 'to translate');
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(before, first, last);
		globalState.currentProject = project;
		const batches = await buildAIProjectTranslationBatches(
			globalState.currentProject!,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: false,
				overwriteReviewed: false,
				overwriteManualQuran: false
			}
		);
		expect(batches).toHaveLength(2);
		expect(batches[0].beforeSubtitleIds).toEqual([]);
		expect(batches[0].afterSubtitleIds).toEqual([]);
		expect(batches[1].beforeSubtitleIds).toEqual([]);
		expect(batches.every((batch) => JSON.stringify(batch.request).length < 24000)).toBe(true);
	});

	test('accepts structured free text, citation translations and Quran ranges', () => {
		const batch = createBatch();
		const subtitleId = batch.candidates[0].subtitle.id;

		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: subtitleId,
					f: ['He said ', ' then he recalled ', ''],
					c: [{ i: 'citation-1', t: 'Actions are judged by intentions.' }],
					q: [{ i: 'quran-0', s: 1, e: 3 }]
				}
			]
		});

		expect(report.errors).toEqual([]);
		expect(report.validItems).toHaveLength(1);
		expect(report.validItems[0].quranRanges[batch.candidates[0].anchors[0].i]).toEqual({
			startUnitIndex: 1,
			endUnitIndex: 3
		});
		expect(report.validItems[0].partTexts[batch.candidates[0].anchors[1].i]).toBe(
			'Actions are judged by intentions.'
		);
	});

	test('rejects a missing required speech slot while allowing empty optional slots', () => {
		const batch = createBatch();
		const item = {
			i: batch.candidates[0].subtitle.id,
			f: [' ', ' then ', ''],
			c: [{ i: 'citation-1', t: 'Quotation' }],
			q: [{ i: 'quran-0', s: 1, e: 3 }]
		};
		expect(validateAIProjectTranslationBatch(batch, { i: [item] }).validItems).toHaveLength(0);
		item.f[0] = 'He said';
		expect(validateAIProjectTranslationBatch(batch, { i: [item] }).validItems).toHaveLength(1);
	});

	test('rejects missing anchors and generated marker braces', () => {
		const batch = createBatch();
		const subtitleId = batch.candidates[0].subtitle.id;

		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: subtitleId,
					f: ['{{unsafe}}', '', ''],
					c: [],
					q: [{ i: 'quran-0', s: 1, e: 3 }]
				}
			]
		});

		expect(report.validItems).toEqual([]);
		expect(report.errors).toContain(`Subtitle ${subtitleId}: invalid free text slots.`);
	});

	test('accepts omitted empty anchor arrays when the source has no editable anchors', () => {
		const batch = createBatch();
		const candidate = batch.candidates[0];
		candidate.anchors = [];
		candidate.textIds = [candidate.subtitle.parts[0].id];
		candidate.quranExpectations = [];
		const subtitleId = candidate.subtitle.id;

		const report = validateAIProjectTranslationBatch(batch, {
			i: [{ i: subtitleId, f: ['Plain translation'] }]
		});

		expect(report.errors).toEqual([]);
		expect(report.validItems).toHaveLength(1);
	});

	test('rejects Quran ranges outside the associated edition translation', () => {
		const batch = createBatch();
		const subtitleId = batch.candidates[0].subtitle.id;

		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: subtitleId,
					f: ['He said ', ' then ', ''],
					c: [{ i: 'citation-1', t: 'Actions are judged by intentions.' }],
					q: [{ i: 'quran-0', s: 2, e: 12 }]
				}
			]
		});

		expect(report.validItems).toEqual([]);
		expect(report.errors).toContain(
			`Subtitle ${subtitleId}: Quran ranges do not match the editable partial passages.`
		);
	});

	test('applies validated values by stable ID without changing the Quran reference', () => {
		const batch = createBatch();
		const subtitleId = batch.candidates[0].subtitle.id;
		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: subtitleId,
					f: ['He said ', ' then he recalled ', ''],
					c: [{ i: 'citation-1', t: 'Actions are judged by intentions.' }],
					q: [{ i: 'quran-0', s: 1, e: 3 }]
				}
			]
		});
		const project = createProject();
		const quranEdition = new Edition(
			'quran-en',
			'quran-en',
			'Test edition',
			'English',
			'ltr',
			'test',
			'',
			'',
			''
		);
		const edition = new Edition(
			'language-english',
			'language-english',
			'English',
			'English',
			'ltr',
			'project-language',
			'',
			'',
			'',
			true,
			quranEdition
		);
		globalState.currentProject = project;
		project.content.projectTranslation.addedTranslationEditions = [edition];
		batch.candidates[0].subtitle.translations[edition.name] = batch.candidates[0].translation;
		project.content.timeline
			.getFirstTrack(TrackType.Subtitle)!
			.clips.push(batch.candidates[0].subtitle);

		project.content.projectTranslation.versesTranslations[edition.name] = {
			'2:255': 'God there is no deity except Him'
		};
		expect(
			resolveAIProjectTranslationSuccessContext(
				globalState.currentProject!,
				edition,
				report.validItems[0]
			)
		).toBe('He said there is no then he recalled Actions are judged by intentions.');

		const applied = applyAIProjectTranslationResults(
			globalState.currentProject!,
			edition,
			report.validItems
		);
		const translation = batch.candidates[0].translation;

		expect(applied.appliedSubtitles).toBe(1);
		expect(translation.textPart(batch.candidates[0].anchors[1].i).text).toBe(
			'Actions are judged by intentions.'
		);
		expect(translation.textPart(batch.candidates[0].textIds[1]).text).toBe(' then he recalled ');
		expect(translation.quranPart(batch.candidates[0].anchors[0].i).selection).toMatchObject({
			startUnitIndex: 1,
			endUnitIndex: 3,
			isBruteForce: false
		});
		expect(translation.status).toBe('ai translated');
		expect(translation.isStatusComplete()).toBe(false);
	});

	test('resets manual full-verse translations while preserving AI trims for partial verses', () => {
		const batch = createBatch();
		const partialId = batch.candidates[0].subtitle.id;
		const partialReport = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: partialId,
					f: ['He said ', ' then ', ''],
					c: [{ i: 'citation-1', t: 'the narration' }],
					q: [{ i: 'quran-0', s: 1, e: 3 }]
				}
			]
		});
		const project = createProject();
		const quranEdition = new Edition(
			'quran-en',
			'quran-en',
			'Test edition',
			'English',
			'ltr',
			'test',
			'',
			'',
			''
		);
		const edition = new Edition(
			'language-english',
			'language-english',
			'English',
			'English',
			'ltr',
			'project-language',
			'',
			'',
			'',
			true,
			quranEdition
		);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		project.content.projectTranslation.versesTranslations[edition.name] = {
			'2:255': 'God there is no deity except Him'
		};
		batch.candidates[0].subtitle.translations[edition.name] = batch.candidates[0].translation;

		const fullOnly = new SpeechClip(1000, 2000, [
			quranPart({ surah: 2, verse: 255, startWord: null, endWord: null })
		]);
		const fullOnlyTranslation = new SpeechTranslation(fullOnly.parts, 'reviewed');
		fullOnlyTranslation.quranPart(fullOnly.parts[1].id).selection = {
			startUnitIndex: 2,
			endUnitIndex: 3,
			isBruteForce: true,
			manualText: 'Custom verse'
		};
		fullOnly.translations[edition.name] = fullOnlyTranslation;
		project.content.timeline
			.getFirstTrack(TrackType.Subtitle)!
			.clips.push(batch.candidates[0].subtitle, fullOnly);
		globalState.currentProject = project;

		applyAIProjectTranslationResults(
			globalState.currentProject!,
			edition,
			partialReport.validItems,
			{
				retryErrors: true,
				overwriteAiTranslated: true,
				overwriteReviewed: true,
				overwriteManualQuran: true
			}
		);

		expect(fullOnlyTranslation.quranPart(fullOnly.parts[1].id).selection).toBeUndefined();
		expect(fullOnlyTranslation.status).toBe('completed by default');
		expect(
			project.content.projectTranslation.resolveStructuredTranslationText(
				edition,
				fullOnly,
				fullOnlyTranslation
			)
		).toBe('God there is no deity except Him');
		expect(
			batch.candidates[0].translation.quranPart(batch.candidates[0].anchors[0].i).selection
		).toMatchObject({
			startUnitIndex: 1,
			endUnitIndex: 3,
			isBruteForce: false
		});
	});

	test('does not accept a Quran range for a locked passage', () => {
		const batch = createBatch();
		batch.candidates[0].quranExpectations[0].locked = true;
		batch.candidates[0].anchors[0].l = true;
		const subtitleId = batch.candidates[0].subtitle.id;

		const report = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: subtitleId,
					f: ['He said ', ' then ', ''],
					c: [{ i: 'citation-1', t: 'Actions are judged by intentions.' }],
					q: [{ i: 'quran-0', s: 0, e: 1 }]
				}
			]
		});

		expect(report.validItems).toEqual([]);
		expect(report.errors).toContain(
			`Subtitle ${subtitleId}: Quran ranges do not match the editable partial passages.`
		);
	});

	test('marks invalid manual translations as AI errors in an undoable action', () => {
		initializeClassRegistry();
		const project = createProject();
		globalState.currentProject = project;
		const candidate = createBatch().candidates[0];
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(candidate.subtitle);
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		applyAIProjectTranslationResults(globalState.currentProject!, edition, [], undefined, [
			candidate
		]);
		expect(candidate.translation.status).toBe('ai error');
		expect(
			Object.values(candidate.translation.parts).every(
				(part) => part.type === 'quran' || !part.text
			)
		).toBe(true);
		ProjectHistoryManager.undo();
		expect(globalState.getSpeechClips.at(-1)!.translations.test.status).toBe('to translate');
	});

	test('rejects late results after a source edit without overwriting the translation', () => {
		loadLocale('en');
		setLocale('en');
		const batch = createBatch();
		const project = createProject();
		globalState.currentProject = project;
		const candidate = batch.candidates[0];
		project.content.timeline.getFirstTrack(TrackType.Subtitle)!.clips.push(candidate.subtitle);
		const edition = new Edition('test', 'test', 'French', 'French', 'ltr', 'test', '', '', '');
		candidate.subtitle.setParts([...candidate.subtitle.parts, textPart(' edited')]);
		expect(() =>
			applyAIProjectTranslationResults(globalState.currentProject!, edition, [
				{ candidate, partTexts: {}, quranRanges: {} }
			])
		).toThrow('changed during translation');
		expect(
			Object.values(candidate.translation.parts).every(
				(part) => part.type === 'quran' || !part.text
			)
		).toBe(true);
		expect(() =>
			applyAIProjectTranslationResults(globalState.currentProject!, edition, [], undefined, [
				candidate
			])
		).toThrow('changed during translation');
	});

	test('routes adjacent text and identical numeric quotations back to their own IDs through undo and redo', async () => {
		initializeClassRegistry();
		const project = createProject();
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const left = textPart('a');
		const right = textPart('b');
		const first = citationPart('10:30');
		const second = citationPart('10:30');
		const clip = new SpeechClip(0, 1000, [left, right, first, textPart(' '), second]);
		const translation = project.content.projectTranslation.createTranslationForText(clip.parts);
		translation.textPart(second.id).text = 'second';
		translation.parts[second.id].inlineStyleRuns = [
			{ startWordIndex: 0, endWordIndex: 0, bold: true, italic: false, underline: false }
		];
		translation.parts[second.id].wbwRanges = [
			{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }
		];
		clip.translations.test = translation;
		project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(clip);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		globalState.currentProject = project;
		ProjectHistoryManager.resetForCurrentProject();
		const [batch] = await buildAIProjectTranslationBatches(
			project,
			globalState.settings!.aiTranslationSettings,
			edition,
			{
				retryErrors: true,
				overwriteAiTranslated: true,
				overwriteReviewed: true,
				overwriteManualQuran: false
			}
		);
		expect(batch.request.timeline[0].parts.filter((p) => p.k !== 't')).toEqual([
			{ k: 'c', i: 'citation-0', s: '10:30' },
			{ k: 'c', i: 'citation-1', s: '10:30' }
		]);
		const result = validateAIProjectTranslationBatch(batch, {
			i: [
				{
					i: 0,
					f: ['A', 'B', ' ', ''],
					c: [
						{ i: 'citation-1', t: 'second' },
						{ i: 'citation-0', t: 'first' }
					],
					q: []
				}
			]
		});
		expect(result.errors).toEqual([]);
		applyAIProjectTranslationResults(project, edition, result.validItems);
		expect(translation.parts).toMatchObject({
			[first.id]: { text: 'first' },
			[second.id]: { text: 'second' },
			[left.id]: { text: 'A' },
			[right.id]: { text: 'B' }
		});
		expect(translation.parts[second.id].inlineStyleRuns).toHaveLength(1);
		expect(translation.parts[second.id].wbwRanges).toHaveLength(1);
		ProjectHistoryManager.undo();
		expect(globalState.getSpeechClips[0].translations.test.parts).toMatchObject({
			[second.id]: { text: 'second' }
		});
		ProjectHistoryManager.redo();
		expect(globalState.getSpeechClips[0].translations.test.textPart(first.id).text).toEqual(
			'first'
		);
	});

	test('rejects late results when an occurrence was replaced by a visually identical one', () => {
		const project = createProject();
		const edition = new Edition('test', 'test', 'English', 'English', 'ltr', 'test', '', '', '');
		const [candidate] = createBatch().candidates;
		const { subtitle } = candidate;
		project.content.timeline.getFirstTrack(TrackType.Subtitle).clips.push(subtitle);
		globalState.currentProject = project;
		const original = subtitle.text;
		subtitle.setParts(
			subtitle.parts.map((p) => (p.type === 'citation' ? citationPart(p.text) : p))
		);
		expect(subtitle.text).toBe(original);
		expect(() =>
			applyAIProjectTranslationResults(project, edition, [], undefined, [candidate])
		).toThrow('changed during translation');
		expect(candidate.translation.status).toBe('to translate');
	});
});
