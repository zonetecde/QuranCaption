import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { env } from 'node:process';
import { it, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran, Surah, Verse } from '$lib/classes/quran/Quran';
import type { Project } from '$lib/classes/project/Project';
import { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { ProjectStore } from '$lib/core/ProjectStore';
import { Utilities } from '$lib/core/Utilities';
import { durationBetweenMs, timelineSeconds, toSeconds } from '$lib/core/time';
import type { ProjectFile } from '$lib/core/document';
import { decodeProject, editorCodec, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { execute, fixture, profiles, type State, type Step } from './commands';
import chapters from '../../static/quran/surahs.json';
import chapter from '../../static/quran/chapters/1.json';

type Scenario = {
	seed: number;
	initial: ProjectFile;
	steps: Step[];
	differential: boolean;
	cycle?: boolean;
};
const replay: Scenario | undefined = env.QC_REPLAY
	? JSON.parse(readFileSync(env.QC_REPLAY, 'utf8'))
	: undefined;
const profile = (env.QC_PROFILE ?? 'mixed') as keyof typeof profiles;
const seed = replay?.seed ?? Number(env.QC_SEED ?? 42);
const length = Number(env.QC_STEPS ?? 40),
	size = Number(env.QC_SIZE ?? 1);
const minutes = Number(env.QC_MINUTES ?? 0);
const runs = replay ? 1 : Number(env.QC_RUNS ?? (minutes ? Number.MAX_SAFE_INTEGER : 12));
const report = {
	profile: replay ? 'replay' : profile,
	seed,
	kind: replay?.initial.kind ?? env.QC_KIND ?? 'both',
	size,
	steps: replay?.steps.length ?? (profile === 'cycle' ? 300 : length),
	minutes,
	complete: false,
	scenarios: 0,
	operations: 0,
	changes: 0,
	counts: {} as Record<string, number>,
	applied: {} as Record<string, number>,
	pairs: {} as Record<string, number>
};
const folder = 'tmp/simulation';
let id = 0;

/** @param {Project} project Document courant. @returns {ProjectFile} État réellement sérialisable. */
function snapshot(project: Project): ProjectFile {
	const { timeline, projectTranslation: catalog, videoStyle } = project.content;
	const ids = new Set<number>();
	for (const track of timeline.tracks)
		for (const clip of track.clips) {
			assert.ok(!ids.has(clip.id), 'duplicate clip id\n' + clip.id);
			ids.add(clip.id);
			assert.ok(
				clip.startTime >= 0 && Math.abs(clip.duration - (clip.endTime - clip.startTime)) < 0.0011,
				'clip bounds\n' + [clip.id, clip.startTime, clip.endTime, clip.duration]
			);
			if (clip instanceof ClipWithTranslation)
				for (const edition of catalog.addedTranslationEditions)
					assert.ok(
						clip.translations[edition.name],
						'missing translation\n' + [clip.id, edition.name]
					);
			if (isTimedSubtitle(clip)) {
				// Le codec recalcule ce champ et pourrait dissimuler une dérive née à la coupe.
				assert.equal(
					clip.duration,
					durationBetweenMs(clip.startTime, clip.endTime),
					'subtitle duration'
				);
				const words = clip.alignmentMetadata?.words ?? [];
				for (const word of words)
					assert.ok(
						word.start >= -0.000001 &&
							word.start <= word.end &&
							word.end <= clip.duration / 1000 + 0.000001,
						'word outside clip\n' + [clip.id, clip.duration, word.start, word.end]
					);
				for (const link of clip.wordLinks ?? [])
					assert.ok(
						link > 0 && link < words.length,
						'orphan word link\n' + JSON.stringify({ clip: clip.id, link, words: words.length })
					);
			}
		}
	for (const target of videoStyle.styles)
		for (const map of [target.overrides, target.overrideKeyframes, target.quickPresets])
			for (const key of Object.keys(map))
				assert.ok(ids.has(Number(key)), 'orphan style\n' + [target.target, key]);
	for (const cue of project.projectEditorState.stylesEditor.selectedSubtitles)
		assert.ok(timeline.getSubtitleTrack().clips.includes(cue), 'stale selection\n' + cue.id);
	return JSON.parse(
		JSON.stringify(encodeProject(project), function (key, value) {
			if (typeof value === 'number') assert.ok(Number.isFinite(value), 'non-finite ' + key);
			// Les repères de récitation peuvent n'avoir que la référence du mot, sans son libellé.
			if (
				(key === 'timeFrom' ||
					key === 'timeTo' ||
					((key === 'start' || key === 'end') && ('word' in this || 'location' in this))) &&
				typeof value === 'number'
			)
				return toSeconds(timelineSeconds(value));
			return value;
		})
	);
}

/** @param {number} start Graine de ce seul scénario. @param {number} length Nombre de gestes.
 * @returns {Step[]} Paramètres conservés tels quels pour le rejeu et la réduction. */
function generate(start: number, length: number): Step[] {
	let x = start >>> 0;
	/** @returns {number} Entier non signé indépendant des générateurs de l'application. */
	function draw() {
		x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
		return x >>> 5;
	}
	const ops = profiles[profile];
	return Array.from({ length: profile === 'cycle' ? 300 : length }, (_, i) => {
		let op = ops[draw() % ops.length];
		if (profile === 'cycle') op = i >= 200 ? 'redo' : i >= 100 ? 'undo' : ops[i % ops.length];
		// Créer des branches au milieu d'une série d'annulations et de rétablissements.
		if (profile === 'history' && i % 32 >= 21) op = i % 32 < 28 ? 'undo' : 'redo';
		return { op, pick: draw(), value: draw() };
	});
}

/** @param {Scenario} scenario Trace autonome. @param {boolean} count Comptabiliser uniquement la campagne.
 * @returns {Promise<void>} Première divergence levée avec son étape et son diagnostic. */
async function run(scenario: Scenario, count: boolean) {
	const { initial, steps, differential } = scenario;
	const state: State = { project: decodeProject(initial) };
	let saved = '';
	const store = new ProjectStore(
		{
			exists: async () => !!saved,
			read: async () => saved,
			write: async (_, data) => {
				saved = data;
			},
			remove: async () => {
				saved = '';
			}
		},
		editorCodec
	);
	const undo: ProjectFile[] = [],
		redo: ProjectFile[] = [];
	globalState.currentProject = state.project;
	let before = snapshot(state.project);
	const direct: State | undefined = differential ? { project: decodeProject(initial) } : undefined;
	let previous = '';
	for (const [index, step] of steps.entries()) {
		const { op } = step;
		const { history } = getProjectSession(state.project);
		const revision = history.revision;
		const previousClipboard = state.clipboard;
		const previousSelection =
			op === 'select'
				? state.project.projectEditorState.stylesEditor.selectedSubtitles.slice()
				: [];
		let expected: ProjectFile | undefined;
		try {
			// Les constructeurs de la réouverture ne doivent pas décaler les identités du geste suivant.
			const base = 4_000_000_000_000 + index * 100000;
			id = base;
			if (op === 'undo' || op === 'redo') {
				const [from, to] = op === 'undo' ? [undo, redo] : [redo, undo];
				expected = from.pop();
				assert.equal(ProjectHistoryManager[op](), !!expected, op + ' availability');
				if (expected) to.push(before);
			} else if (op === 'reopen') {
				await store.save(state.project);
				assert.equal(history.dirty, false, 'saved revision');
				globalState.currentProject = null;
				state.project = await store.load(state.project.detail.id);
				globalState.currentProject = state.project;
				state.clipboard = undefined;
				undo.length = redo.length = 0;
				expected = before;
				const check = decodeProject(before);
				const catalog = check.content.projectTranslation;
				for (const edition of catalog.addedTranslationEditions)
					catalog.updateProjectPercentage(
						check,
						edition,
						check.detail.translations[edition.name]?.label
					);
				assert.deepEqual(
					JSON.parse(saved).detail.translations,
					check.detail.translations,
					'stored translation progress'
				);
				assert.deepEqual(
					check.detail.translations,
					state.project.detail.translations,
					'saved translation progress'
				);
				if (check.kind === 'recitation') {
					check.detail.updateVerseRange(check.content.timeline.getRecitationTrack());
					assert.deepEqual(
						JSON.parse(saved).detail.verseRange.parts,
						check.detail.verseRange.parts,
						'stored verse range'
					);
					assert.deepEqual(
						check.detail.verseRange.parts,
						state.project.detail.verseRange.parts,
						'saved verse range'
					);
				}
			} else {
				const saving = op === 'saveEdit' ? store.save(state.project) : undefined;
				await execute(state, step);
				if (saving) {
					await saving;
					assert.ok(history.dirty, 'newer edit marked as saved');
					assert.deepEqual(
						snapshot(await store.load(state.project.detail.id)),
						before,
						'in-flight save'
					);
				}
				if (history.revision !== revision) {
					undo.push(before);
					if (undo.length > 100) undo.shift();
					redo.length = 0;
					if (count) report.changes++;
				} else expected = before;
			}
			const after = snapshot(state.project);
			if (scenario.cycle)
				assert.notEqual(history.revision, revision, 'cycle must change the revision');
			assert.ok(!history.inTransaction, 'unclosed transaction');
			if (expected) assert.deepEqual(after, expected, op + ' snapshot');
			assert.equal(getProjectSession(state.project).history.canUndo, undo.length > 0, 'undo stack');
			assert.equal(getProjectSession(state.project).history.canRedo, redo.length > 0, 'redo stack');
			if (direct && op !== 'reopen') {
				globalState.currentProject = direct.project;
				id = base;
				await execute(direct, step);
				assert.deepEqual(snapshot(direct.project), after, 'continuous vs reopened');
				globalState.currentProject = state.project;
			}
			before = after;
			if (count) {
				report.operations++;
				report.counts[op] = (report.counts[op] ?? 0) + 1;
				const selected = state.project.projectEditorState.stylesEditor.selectedSubtitles;
				const changedSelection =
					op === 'select' &&
					(selected.length !== previousSelection.length ||
						selected.some((c, i) => c !== previousSelection[i]));
				if (
					history.revision !== revision ||
					(op === 'copy' && state.clipboard !== previousClipboard) ||
					['export', 'switch', 'reopen', 'cancel'].includes(op) ||
					changedSelection
				) {
					report.applied[op] = (report.applied[op] ?? 0) + 1;
					if (previous) {
						const pair = previous + ' > ' + op;
						report.pairs[pair] = (report.pairs[pair] ?? 0) + 1;
					}
					previous = op;
				}
			}
		} catch (error) {
			throw Object.assign(error as Error, { index, op });
		}
	}
}

/** @param {Scenario} scenario Trace arrêtée sur le défaut. @param {Error} cause Défaut d'origine.
 * @returns {Promise<Scenario>} Trace réduite en retirant des blocs sans changer le défaut. */
async function reduce(scenario: Scenario, cause: Error & { op: string }) {
	let steps = scenario.steps;
	let budget = 48;
	for (let n = Math.floor(steps.length / 2); n > 0; n = Math.floor(n / 2)) {
		for (let i = 0; i + n < steps.length && budget-- > 0; ) {
			const candidate = steps.slice(0, i).concat(steps.slice(i + n));
			try {
				await run({ ...scenario, steps: candidate }, false);
			} catch (e) {
				if (
					e instanceof Error &&
					'op' in e &&
					'index' in e &&
					typeof e.index === 'number' &&
					e.op === cause.op &&
					e.message.split('\n')[0] === cause.message.split('\n')[0]
				) {
					steps = candidate.slice(0, e.index + 1);
					continue;
				}
			}
			i += n;
		}
	}
	return { ...scenario, steps };
}

it('replays editor operations against snapshots and the V4 codec', async () => {
	initializeClassRegistry();
	const surah = Surah.fromJson(chapters[0]);
	surah.verses = Object.entries(chapter).map(([key, data]) => Verse.fromJson(key, data));
	Quran.surahs = [surah];
	vi.stubGlobal('fetch', () => {
		throw new Error('Unexpected network request');
	});
	vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) });
	const numbers = vi.spyOn(Utilities, 'randomId').mockImplementation(() => ++id);
	const uuids = vi
		.spyOn(crypto, 'randomUUID')
		.mockImplementation(
			() =>
				('00000000-0000-4000-8000-' + (++id).toString(16).padStart(12, '0')) as ReturnType<
					typeof crypto.randomUUID
				>
		);
	vi.spyOn(console, 'error').mockImplementation((...args) => {
		throw Error(args.join(' '));
	});
	assert.ok(
		Object.hasOwn(profiles, profile) &&
			[length, runs, size, seed].every(Number.isSafeInteger) &&
			length > 0 &&
			runs > 0 &&
			size >= 0 &&
			Number.isFinite(minutes) &&
			minutes >= 0,
		'invalid campaign'
	);
	assert.ok(!env.QC_KIND || ['speech', 'recitation'].includes(env.QC_KIND), 'invalid kind');
	mkdirSync(folder, { recursive: true });
	const path = folder + '/' + report.profile + '-' + seed;
	const until = performance.now() + minutes * 60000;
	try {
		for (let i = 0; i < runs && (!minutes || !i || performance.now() < until); i++) {
			numbers.mockClear();
			uuids.mockClear();
			id = 1_000_000;
			const current = seed + i;
			const kind =
				env.QC_KIND === 'speech' || (!env.QC_KIND && current % 2) ? 'speech' : 'recitation';
			const scenario = replay ?? {
				seed: current,
				initial: snapshot(await fixture(kind, size)),
				steps: generate(current, length),
				differential: profile === 'persistence',
				cycle: profile === 'cycle'
			};
			if (!replay && scenario.differential)
				scenario.steps.splice(Math.floor(length / 2), 0, { op: 'reopen', pick: 0, value: 0 });
			try {
				await run(scenario, true);
			} catch (error) {
				const e = error as Error & {
					index: number;
					op: string;
					actual: unknown;
					expected: unknown;
				};
				if (!replay) {
					const failure = {
						...scenario,
						steps: scenario.steps.slice(0, e.index + 1),
						index: e.index,
						invariant: e.message,
						actual: e.actual,
						expected: e.expected,
						stack: e.stack
					};
					writeFileSync(path + '-failure.json', JSON.stringify(failure, null, 2));
					const small = await reduce({ ...scenario, steps: failure.steps }, e);
					writeFileSync(
						path + '-reduced.json',
						JSON.stringify(
							{ ...small, index: small.steps.length - 1, invariant: e.message.split('\n')[0] },
							null,
							2
						)
					);
				}
				throw new Error(
					'Seed ' + scenario.seed + ', step ' + (e.index + 1) + ' (' + e.op + '), ' + path,
					{ cause: e }
				);
			}
			report.scenarios++;
			if (i % 20 === 0) writeFileSync(path + '.json', JSON.stringify(report, null, 2));
		}
		report.complete = true;
	} finally {
		globalState.currentProject = null;
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
		writeFileSync(path + '.json', JSON.stringify(report, null, 2));
	}
});
