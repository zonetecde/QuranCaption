import { describe, expect, it } from 'vitest';

import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import {
	ProjectEditorState,
	StylesEditorState
} from '$lib/classes/project/ProjectEditorState.svelte';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import type { Project } from '$lib/classes/project/Project';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import {
	clearSelection,
	selectAllSubtitles,
	selectSubtitle,
	removeSubtitleSelection,
	reconcileSelection,
	selectVideo
} from '$lib/editor/selection/selection';
import { TrackType } from '$lib/classes/enums';

/**
 * Cree un sous-titre Quran minimal pour les tests de selection.
 *
 * @param {number} startTime Debut du clip.
 * @param {number} endTime Fin du clip.
 * @param {number} verse Numero de verset.
 * @returns {SubtitleClip} Clip de test.
 */
function createSubtitle(startTime: number, endTime: number, verse: number): SubtitleClip {
	return new SubtitleClip(startTime, endTime, 1, verse, 0, 0, `Verse ${verse}`, [], true, true);
}

/** @param {SubtitleTrack | SpeechTrack} track Source track. @returns {Project} Detached editor fixture. */
function createProject(track: SubtitleTrack | SpeechTrack): Project {
	return {
		detail: { id: 1 },
		projectEditorState: new ProjectEditorState(),
		content: { timeline: new Timeline([track]) }
	} as Project;
}

describe('styles editor merge selection', () => {
	it('isolates same-ID documents and excludes stale clips without an active editor', () => {
		const left = new SpeechClip(0, 1000, 'left');
		const right = new SpeechClip(1000, 2000, 'right');
		left.setVisualMerge('speech', 'both');
		right.setVisualMerge('speech', 'both');
		const speech = new SpeechTrack();
		speech.clips = [left, right];
		const a = createProject(speech);
		const other = createSubtitle(0, 1000, 1);
		other.id = left.id;
		const recitation = new SubtitleTrack();
		recitation.clips = [other];
		const b = createProject(recitation);
		selectAllSubtitles(b);
		b.projectEditorState.subtitlesEditor.editSubtitle = other;
		selectSubtitle(a, other);
		expect(a.projectEditorState.stylesEditor.selectedSubtitles).toEqual([]);
		selectSubtitle(a, left);
		expect(a.projectEditorState.stylesEditor.selectedSubtitles).toEqual([left, right]);
		selectSubtitle(a, right);
		expect(a.projectEditorState.stylesEditor.selectedSubtitles).toEqual([]);
		expect(b.projectEditorState.stylesEditor.selectedSubtitles).toEqual([other]);
		expect(b.projectEditorState.subtitlesEditor.editSubtitle).toBe(other);
	});

	it('keeps video selection local and drops invalidated references', () => {
		const subtitle = createSubtitle(0, 1000, 1);
		const track = new SubtitleTrack();
		track.clips = [subtitle];
		const project = createProject(track);
		const video = new AssetTrack(TrackType.Video);
		const clip = new AssetClip(0, 1000, 1);
		const replacement = new AssetClip(0, 900, 1);
		replacement.id = clip.id;
		video.clips = [clip];
		project.content.timeline.tracks.push(video);
		const { stylesEditor, subtitlesEditor } = project.projectEditorState;
		selectAllSubtitles(project);
		selectVideo(project, replacement);
		expect(stylesEditor.selectedSubtitles).toEqual([subtitle]);
		selectVideo(project, clip);
		expect(stylesEditor.selectedSubtitles).toEqual([]);
		video.clips = [replacement];
		reconcileSelection(project, false);
		expect(stylesEditor.selectedVideos[0]).toBe(replacement);
		reconcileSelection(project, true);
		expect(stylesEditor.selectedVideos).toEqual([]);
		subtitlesEditor.pendingSplitEditNextId = subtitle.id;
		clearSelection(project);
		expect(subtitlesEditor.pendingSplitEditNextId).toBeNull();
	});

	it('selects the full merge group when selecting a single merged subtitle', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		first.setVisualMerge('group-a', 'arabic');
		second.setVisualMerge('group-a', 'arabic');

		const subtitleTrack = new SubtitleTrack();
		subtitleTrack.clips = [first, second];

		const project = createProject(subtitleTrack);
		const { projectEditorState } = project;

		selectSubtitle(project, second);

		expect(projectEditorState.stylesEditor.selectedSubtitles).toEqual([first, second]);
	});

	it('toggles a merged group as a single selection unit', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		const third = createSubtitle(2000, 2999, 3);
		first.setVisualMerge('group-b', 'translation');
		second.setVisualMerge('group-b', 'translation');

		const subtitleTrack = new SubtitleTrack();
		subtitleTrack.clips = [first, second, third];

		const project = createProject(subtitleTrack);
		const { projectEditorState } = project;

		selectSubtitle(project, third, true);
		selectSubtitle(project, second, true);
		expect(projectEditorState.stylesEditor.selectedSubtitles).toEqual([first, second, third]);

		selectSubtitle(project, first, true);
		expect(projectEditorState.stylesEditor.selectedSubtitles).toEqual([third]);
	});

	it('removes the full merge group when one merged subtitle is unselected', () => {
		const first = createSubtitle(0, 999, 1);
		const second = createSubtitle(1000, 1999, 2);
		first.setVisualMerge('group-c', 'both');
		second.setVisualMerge('group-c', 'both');

		const subtitleTrack = new SubtitleTrack();
		subtitleTrack.clips = [first, second];

		const project = createProject(subtitleTrack);
		const { projectEditorState } = project;
		projectEditorState.stylesEditor.selectedSubtitles = [first, second];

		removeSubtitleSelection(project, first.id);

		expect(projectEditorState.stylesEditor.selectedSubtitles).toEqual([]);
	});
});

describe('styles editor navigation persistence', () => {
	it('restores the active category of each style panel', () => {
		const state = new StylesEditorState();
		state.currentPanel = 'on-screen';
		state.activePanelCategoryIds['on-screen'] = 'verse-number';

		const restored = StylesEditorState.fromJSON(state.toJSON()) as StylesEditorState;

		expect(restored.currentPanel).toBe('on-screen');
		expect(restored.activePanelCategoryIds['on-screen']).toBe('verse-number');
	});
});
