import { afterEach, expect, it, vi } from 'vitest';
import { Batch } from '$lib/classes/project/Batch';
import { ProjectService } from '$lib/services/project/ProjectService';
import { editRow } from '$lib/services/batch/editRow';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	applyAiSubtitleSplitValidationSuccess,
	buildAiSubtitleSplitCandidates
} from '$lib/services/ai/AiSubtitleSplittingService';
import {
	splitSubtitleClipLocally,
	subdivideLongSubtitleSegments
} from '$lib/services/segmentation/split';
import tutorial from '../../../../fixtures/projects/1774428451900961.json';

afterEach(() => {
	globalState.currentProject = null;
	vi.restoreAllMocks();
});

/**
 * Prepare three successive cuts in the first verse of the public tutorial.
 * @param {string} mode Source of the word boundaries.
 * @returns {Promise<object>} Project, local history and deferred operation.
 */
async function setup(mode: string) {
	initializeClassRegistry();
	const project = decodeProject(tutorial);
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	track.clips = [clip];
	globalState.currentProject = project;
	const state = project.projectEditorState.subtitlesEditor;
	state.subdivideMaxWordsPerSegment = 1;
	state.subdivideOnlySplitAtStopSigns = false;
	const { history } = getProjectSession(project);
	const verse = new Verse(
		1,
		['a', 'b', 'c', 'd'].map((w) => new Word(w, w, w))
	);
	vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
	vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
	const translation = project.content.projectTranslation;
	const before = JSON.stringify(translation.versesTranslations);
	const download = vi.spyOn(translation, 'downloadVerseTranslation').mockResolvedValue('prepared');
	const [candidate] = await buildAiSubtitleSplitCandidates(1, project);
	const onSplit = vi.fn();
	/** @returns {Promise<number>} Number of committed cuts. */
	const run = async () =>
		mode === 'AI'
			? (
					await applyAiSubtitleSplitValidationSuccess(
						[{ candidate, chunkEndWordIndexes: [0, 1, 2, 3] }],
						project
					)
				).appliedSplits
			: subdivideLongSubtitleSegments(project, state, { onSplit });
	return { history, project, track, clip, before, download, run, onSplit, translation };
}

it('splits a batch member outside the editor using both word limits and skips unchanged projects', async () => {
	const { project, track } = await setup('local');
	globalState.currentProject = null;
	const batch = Batch.fromJSON<Batch>({
		version: 1,
		id: 95,
		name: 'Test',
		projects: [
			{
				projectId: project.detail.id,
				order: 1,
				projectName: 'Test',
				source: { kind: 'file', value: 'a.mp3' }
			}
		]
	});
	project.detail.batchId = batch.id;
	const item = batch.projects[0];
	vi.spyOn(ProjectService, 'load').mockResolvedValue(project);
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	const options = {
		value: '',
		edition: '',
		visible: true,
		status: 0,
		settings: globalState.settings!,
		personalId: '',
		language: '',
		split: { min: 2, max: 3, onlyStopSigns: false }
	};
	expect(await editRow(batch, item, 'manualSplit', options)).toBe(1);
	expect(track.clips.map((c) => c.startTime)).toEqual([200, 1410]);
	expect(item.segmentation.segmentsApplied).toBe(2);
	expect(await editRow(batch, item, 'manualSplit', options)).toBe(0);
	expect(save).toHaveBeenCalledTimes(1);
	expect(globalState.currentProject).toBeNull();
});

it.each(['AI', 'local'])(
	'commits all %s cuts and callbacks in one reversible command',
	async (mode) => {
		const { history, track, clip, run, onSplit, translation, before } = await setup(mode);
		const command = vi.spyOn(history, 'track');
		onSplit.mockImplementation((left, right) => {
			expect(track.clips).toContain(left);
			expect(track.clips).toContain(right);
			left.needsReview = true;
		});
		expect(await run()).toBe(3);
		expect(command).toHaveBeenCalledTimes(1);
		expect(onSplit).toHaveBeenCalledTimes(mode === 'AI' ? 0 : 3);
		expect(track.clips[0]).toBe(clip);
		expect(track.clips.map((c) => c.startTime)).toEqual([200, 780, 1410, 2360]);
		expect(history.undo()).toBe(true);
		expect(history.canUndo).toBe(false);
		expect(track.clips).toEqual([clip]);
		expect(clip.endWordIndex).toBe(3);
		expect(JSON.stringify(translation.versesTranslations)).toBe(before);
		expect(history.redo()).toBe(true);
		expect(track.clips).toHaveLength(4);
	}
);

it.each(['AI', 'local'])('keeps an independent edit during a later %s boundary', async (mode) => {
	const { history, track, project, download, run, onSplit, translation, before } =
		await setup(mode);
	const name = project.detail.name;
	download
		.mockResolvedValueOnce('one')
		.mockResolvedValueOnce('one')
		.mockImplementationOnce(async () => {
			expect(history.inTransaction).toBe(false);
			expect(track.clips).toHaveLength(1);
			history.track('rename', () => (project.detail.name = 'Edited'));
			return 'two';
		});
	expect(await run()).toBe(0);
	expect(project.detail.name).toBe('Edited');
	expect(JSON.stringify(translation.versesTranslations)).toBe(before);
	expect(onSplit).not.toHaveBeenCalled();
	expect(history.undo()).toBe(true);
	expect(project.detail.name).toBe(name);
	expect(history.canUndo).toBe(false);
});

it.each(['AI', 'local'])('discards %s cuts after switching projects', async (mode) => {
	const { history, track, run, onSplit, translation, before } = await setup(mode);
	const pending = run();
	const replacement = decodeProject(tutorial);
	globalState.currentProject = replacement;
	expect(await pending).toBe(0);
	expect(track.clips).toHaveLength(1);
	expect(JSON.stringify(translation.versesTranslations)).toBe(before);
	expect(history.canUndo).toBe(false);
	expect(getProjectSession(replacement).history.canUndo).toBe(false);
	expect(onSplit).not.toHaveBeenCalled();
});

it('invalidates an AI batch when the user has edited and undone during preparation', async () => {
	const { history, project, run, track } = await setup('AI');
	const revision = history.revision;
	const pending = run();
	history.track('rename', () => (project.detail.name = 'Edited'));
	history.undo();
	expect(history.revision).toBe(revision);
	expect(await pending).toBe(0);
	expect(history.canRedo).toBe(true);
	expect(track.clips).toHaveLength(1);
});

it('applies a headless batch without joining the visible project gesture', async () => {
	const { history, run, clip } = await setup('AI');
	const other = decodeProject(tutorial);
	const visible = getProjectSession(other).history;
	globalState.currentProject = other;
	visible.begin('rename');
	other.detail.name = 'Edited';
	clip.setVisualMerge('group', 'arabic');
	expect(await run()).toBe(3);
	expect(clip.visualMerges.arabic).toBeUndefined();
	expect(history.undo()).toBe(true);
	expect(clip.visualMerges.arabic).toBe('group');
	expect(visible.inTransaction).toBe(true);
	visible.commit();
	expect(other.detail.name).toBe('Edited');
	expect(visible.undo()).toBe(true);
	expect(globalState.updateVideoPreviewUI).not.toHaveBeenCalled();
});

it('discards the translations of a superseded word transfer', async () => {
	const { history, project, track, clip, download, translation } = await setup('local');
	await splitSubtitleClipLocally(clip, 1, project);
	// The first cut cached this verse. Force only that lookup to wait for the pending response.
	delete translation.versesTranslations['eng-mustafakhattaba']['1:1'];
	const before = JSON.stringify(translation.versesTranslations);
	const resize = track.createWordBoundaryResize(clip.id, 'end')!;
	download.mockImplementationOnce(async () => {
		history.track('rename', () => (project.detail.name = 'Edited'));
		return 'stale';
	});
	expect(await resize(2360)).toBe(false);
	expect(project.detail.name).toBe('Edited');
	expect(clip.endWordIndex).toBe(1);
	expect(JSON.stringify(translation.versesTranslations)).toBe(before);
});

it('refuses a stale track and a pending boundary during a user gesture', async () => {
	const { history, track, clip, project } = await setup('local');
	const pending = splitSubtitleClipLocally(clip, 1, project);
	history.begin('drag');
	expect(await pending).toBeNull();
	expect(history.inTransaction).toBe(true);
	history.cancel();
	globalState.currentProject = decodeProject(tutorial);
	expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
		false
	);
	globalState.currentProject = null;
	expect(await splitSubtitleClipLocally(clip, 1, globalState.currentProject)).toBeNull();
	expect(history.canUndo).toBe(false);
});

it('keeps a failed callback from partially committing a local subdivision', async () => {
	const { history, track, run, onSplit, translation, before } = await setup('local');
	onSplit
		.mockImplementationOnce(() => undefined)
		.mockImplementationOnce(() => {
			throw new Error('callback');
		});
	await expect(run()).rejects.toThrow('callback');
	expect(history.inTransaction).toBe(false);
	expect(history.canUndo).toBe(false);
	expect(track.clips).toHaveLength(1);
	expect(JSON.stringify(translation.versesTranslations)).toBe(before);
});
