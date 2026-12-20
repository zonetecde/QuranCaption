import {
	applyManualWordTimings,
	markLongSegmentsForReview,
	clearLongSegmentsReview
} from '$lib/services/segmentation/review';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { translationLock, editTranslations } from '$lib/editor/translations/translationEdits';
import { layerFlags, toggleLayer } from '$lib/services/styles/OverlayLayerService';
import { splitTimelineClips, deleteTimelineClips } from '$lib/editor/timeline/timelineEdits';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { removeSubtitles } from '$lib/services/subtitles/SubtitleActions';
import { translationRows } from '$lib/editor/translations/coverage';
import { buildAdvancedTrimVerseCandidates } from '$lib/services/ai/AdvancedAITrimming';

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
});

/** @param {boolean} [locked] Verrou anglais. @returns {object} Récitation avec une traduction validée. */
function fixture(locked = true) {
	const edition = new Edition('key', 'en', 'Author', 'English', 'ltr', '', '', '', '');
	const t = new VerseTranslation('Protected manual text', 'reviewed');
	t.manuallyEdited = true;
	t.isBruteForce = true;
	const clip = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'النص', [], false, false, { en: t });
	const track = new SubtitleTrack();
	track.clips = [clip];
	const timeline = new Timeline([
		track,
		new CustomTextTrack(),
		new AssetTrack(TrackType.Video),
		new AssetTrack(TrackType.Audio)
	]);
	const project = new Project(new ProjectDetail('Test', 'test'), new ProjectContent(timeline));
	project.content.projectTranslation.addedTranslationEditions.push(edition);
	timeline.translations.en = { locked };
	getProjectSession(project);
	return { track, clip, project, edition };
}

describe('Translation lock across source actions', () => {
	it('blocks deletion of a translated source while its edition is locked', () => {
		const { project, track, clip } = fixture();
		removeSubtitles(project, clip);
		expect(track.clips.map((c) => c.id)).toEqual([clip.id]);
	});
	it('keeps the reviewed manual text on conversion to Basmala', () => {
		const { track, clip } = fixture();
		track.editSubtitleToSpecial(clip, 'Basmala');
		expect((track.clips[0] as SubtitleClip).translations.en?.text).toBe('Protected manual text');
	});
	it('blocks insertion of a preset which would create another locked translation', () => {
		const { track } = fixture();
		track.addPredefinedSubtitle('Basmala', 2000, 1100);
		expect(track.clips).toHaveLength(1);
	});
	it('still permits normal conversion and deletion after unlocking', () => {
		const { project, track, clip } = fixture(false);
		track.editSubtitleToSpecial(clip, 'Basmala');
		expect(track.clips[0]).toBeInstanceOf(PredefinedSubtitleClip);
		removeSubtitles(project, track.clips[0]);
		expect(track.clips).toHaveLength(0);
	});
});

it('groups recitation parts consistently in the editor and advanced trim across a preset', () => {
	const { project, clip, track, edition } = fixture(false);
	const text = 'one two three four';
	project.content.projectTranslation.versesTranslations.en = { '1:1': text };
	const preset = new PredefinedSubtitleClip(1000, 1500, 'Basmala');
	const end = new SubtitleClip(1500, 2400, 1, 1, 2, 3, 'نص', [], false, true, {
		en: new VerseTranslation(text, 'to review')
	});
	track.clips = [clip, preset, end];
	const editor = translationRows([clip, preset, end])
		.filter((row) => row.part === 1)
		.map((row) => row.parts.map((c) => c.id));
	const ai = buildAdvancedTrimVerseCandidates(edition, true, project).map((v) =>
		v.subtitles.map((c) => c.id)
	);
	expect(editor).toEqual([[clip.id], [end.id]]);
	expect(ai).toEqual(editor);
});

it('keeps sibling edits independent and restores explicit locks with undo and redo', async () => {
	const { project, track, clip } = fixture(false);
	const { timeline } = project.content;
	const { history } = getProjectSession(project);
	const fr = new Edition('fr', 'fr', 'Hamidullah', 'French', 'ltr', '', '', '', '');
	project.content.projectTranslation.addedTranslationEditions.push(fr);
	clip.translations.fr = new VerseTranslation('Français', 'reviewed');
	timeline.translations.fr = { name: 'Ma traduction' };
	history.track('lock French', () => {
		timeline.translations.fr.locked = true;
	});
	expect(track.locked).toBe(false);
	expect(track.isLocked()).toBe(true);
	expect(translationLock(project)).toContain('Ma traduction');
	expect(translationLock(project, ['en'])).toBe('');
	expect(history.undo()).toBe(true);
	expect(track.isLocked()).toBe(false);
	expect(history.redo()).toBe(true);
	expect(track.isLocked()).toBe(true);
	expect(deleteTimelineClips(project, [clip.id])).toBe(false);
	expect(await splitTimelineClips(project, [clip.id], 500)).toBe(false);
	expect(track.resizeBoundary(clip, 'end', 800, 'cursor')).toBe(false);
	expect(track.shiftAllClips(500)).toBe(false);
	expect(() => {
		clip.endTime = 800;
	}).toThrow('Locked timeline track');
	expect(() => {
		clip.translations.fr.text = 'blocked';
	}).toThrow('Locked timeline track');
	editTranslations(project, 'English', ['en'], [clip], () => {
		clip.translations.en.text = 'Edited';
	});
	expect(clip.translations.en.text).toBe('Edited');
	expect(clip.translations.fr.text).toBe('Français');
	expect(layerFlags(project.content, 'arabic').inheritedLock).toBe(true);
	toggleLayer(project.content, 'arabic', 'hidden');
	expect(track.hidden).toBe(true);
	timeline.translations.en.locked = true;
	timeline.translations.fr.locked = false;
	expect(track.isLocked()).toBe(true);
	track.locked = true;
	timeline.translations.en.locked = false;
	expect(translationLock(project, ['en'])).toContain('Quran');
	expect(layerFlags(project.content, 'fr').inheritedLock).toBe(true);
	toggleLayer(project.content, 'en', 'hidden');
	expect(timeline.translations.en.hidden).toBe(true);
	expect(timeline.translations.en.locked).toBe(false);
	track.locked = false;
	expect(track.isLocked()).toBe(false);
});

it('allows visual joins on another edition but not on the protected edition or under a source lock', () => {
	const { project, track, clip } = fixture(false);
	const end = new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'نص', [], false, true);
	track.clips.push(end);
	project.content.timeline.translations.fr = { locked: true };
	expect(track.applyVisualMerge([clip, end], 'fr')).toBe(false);
	expect(track.applyVisualMerge([clip, end], 'en')).toBe(true);
	expect(track.linked(0, 'en')).toBe(true);
	track.locked = true;
	expect(track.splitVisualMergeBetween(clip, end, 'en')).toBe(false);
	expect(track.linked(0, 'en')).toBe(true);
});

it('recomputes inherited locks on reopening without saving them on the source', () => {
	initializeClassRegistry();
	const { project } = fixture();
	const reopened = decodeProject(encodeProject(project));
	getProjectSession(reopened);
	const timeline = reopened.content.timeline;
	expect(timeline.getSubtitleTrack().locked).toBe(false);
	expect(timeline.getSubtitleTrack().isLocked()).toBe(true);
	expect(timeline.translations.en.locked).toBe(true);
	timeline.translations.en.locked = false;
	expect(timeline.getSubtitleTrack().isLocked()).toBe(false);
});

it('rejects review flags, word timings and a pending edit when a translation is locked', () => {
	const { project, track, clip } = fixture(false);
	clip.needsLongReview = true;
	const edit = track.prepareEdit('pending changes', project);
	project.content.timeline.translations.en.locked = true;
	const { history } = getProjectSession(project);
	const revision = history.revision;
	expect(
		edit.apply(() => {
			clip.endTime = 500;
		})
	).toBe(false);
	expect(markLongSegmentsForReview(project, 100, 150)).toBe(0);
	clearLongSegmentsReview(project);
	expect(clip.needsLongReview).toBe(true);
	expect(
		applyManualWordTimings(project, clip, [
			{ location: '1:1:1', word: 'أ', start: 0, end: 0.4 },
			{ location: '1:1:2', word: 'ب', start: 0.4, end: 1 }
		])
	).toBe(false);
	expect(history.revision).toBe(revision);
});
