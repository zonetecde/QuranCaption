import {
	deleteTimelineClips,
	unbindTimelineFootnotes,
	planTimelineMove,
	applyTimelineEdit
} from '$lib/editor/timeline/timelineEdits';
import { languageOrder } from '$lib/services/translations/editionImport';
import { Verse, Word } from '$lib/classes/quran/Quran';
import { textStyle } from '$lib/editor/selection/textSelection.svelte';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

afterEach(() => {
	globalState.currentProject = null;
	vi.restoreAllMocks();
});

/** @param {boolean} split Two consecutive fragments. @returns Test project with a single linked note. */
async function setup(split = false) {
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	const p = new Project(
		new ProjectDetail('Notes', ''),
		await ProjectContent.getDefaultProjectContent('recitation')
	);
	globalState.currentProject = p;
	const { timeline, projectTranslation: tr } = p.content;
	const source = timeline.getRecitationTrack();
	const first = new SubtitleClip(0, 1000, 1, 4, 0, split ? 0 : 2, 'a', [], !split, !split);
	const second = new SubtitleClip(1000, 2000, 1, 4, 1, 2, 'b', [], false, true);
	source.clips = split ? [first, second] : [first];
	const e = new Edition('fr-test', 'fr-test', 'A', 'French', 'ltr', '', '', '', '1');
	e.includeNotes = true;
	const text = 'First¹ last';
	await tr.addEditions(p, [e], { [e.name]: { '1:4': text } }, true, false, undefined, {
		[e.name]: { '1:4': [{ position: 0.1, text: '¹ Explanation' }] }
	});
	const track = timeline.tracks.find((t) => t.footnoteEdition === e.name)!;
	const note = track.clips[0] as CustomTextClip;
	expect(note.translationNote?.source).toBe(first.id);
	const history = getProjectSession(p).history;
	const trim = () =>
		history.track('trim two fragments', () => {
			first.translations[e.name].text = 'First';
			second.translations[e.name].text = 'last¹';
		});
	return { p, timeline, source, first, second, e, track, note, history, trim, tr };
}

it('audit - two repetitions replaced by one keep a single automatic note', async () => {
	const { source, first, history, timeline } = await setup();
	const verse = new Verse(
		4,
		['a', 'b', 'c'].map((w) => new Word(w, w, w))
	);
	expect(await source.addSubtitle(verse, 0, 2, 1, 2000, 1000)).toBe(true);
	const linked = () =>
		timeline.tracks.flatMap((t) =>
			t.clips.filter((c) => c instanceof CustomTextClip && c.translationNote)
		);
	expect(linked()).toHaveLength(2);
	const next = new SubtitleClip(0, 2000, 1, 4, 0, 2, 'a', [], true, true);
	next.translations = first.translations;
	history.track('replace segments', () => {
		source.clips = [next];
	});
	expect(linked()).toHaveLength(1);
});

it('audit - changing a partial verse does not leave a footnote outside the recited words', async () => {
	const { first, source, history, track, e } = await setup();
	const verse = new Verse(
		4,
		['a', 'b', 'c'].map((w) => new Word(w, w, w))
	);
	expect(await source.editSubtitle(first, verse, 1, 2, 1)).toBe(true);
	const kept = source.clips[0] as SubtitleClip;
	history.track('trim to the translated end', () => {
		kept.translations[e.name].text = 'last';
		kept.translations[e.name].manuallyEdited = true;
	});
	expect(track.clips).toHaveLength(0);
	expect(history.undo()).toBe(true);
	expect(track.clips).toHaveLength(1);
	expect(history.redo()).toBe(true);
	expect(track.clips).toHaveLength(0);
});

it('rechecks the marker when a temporary empty fragment is filled', async () => {
	const { first, history, track, e } = await setup();
	const tr = first.translations[e.name];
	history.track('start replacement', () => {
		tr.manuallyEdited = true;
		tr.text = '';
	});
	expect(track.clips).toHaveLength(1);
	history.track('retain last word', () => {
		tr.text = 'last';
	});
	expect(track.clips).toHaveLength(0);
	history.track('restore marker', () => {
		tr.text = 'First¹ last';
	});
	expect(track.clips).toHaveLength(1);
});

it('retains a linked note during empty input and when its wording is customized', async () => {
	const { first, history, track, note, e } = await setup();
	history.track('temporary empty input', () => {
		first.translations[e.name].manuallyEdited = true;
		first.translations[e.name].text = '';
	});
	expect(track.clips).toHaveLength(1);
	note.setStyle('text', 'Custom');
	history.track('remove marker', () => {
		first.translations[e.name].text = 'last';
	});
	expect(track.clips[0]).toBe(note);
	expect(note.getText()).toBe('Custom');
});

it('does not leave an automatic note pointing to a deleted subtitle after reopening', async () => {
	const { p, source, first } = await setup();
	expect(deleteTimelineClips(p, [first.id])).toBe(true);
	expect(source.clips).toHaveLength(0);
	const copy = decodeProject(encodeProject(p));
	const orphans = copy.content.timeline.tracks.flatMap((t) =>
		t.clips.filter((c) => c instanceof CustomTextClip && c.translationNote?.source === first.id)
	);
	expect(orphans.map((c) => c.id)).toEqual([]);
});

it('preserves note keyframe offsets when its marker moves to a later fragment', async () => {
	const { p, note, history, trim } = await setup(true);
	const size = textStyle(p, 'custom:' + note.id, 'font-size')!;
	history.track('animate note', () => size.setKeyframe(250, 35));
	trim();
	expect(note.startTime).toBe(1000);
	expect(size.keyframes.map((k) => k.time)).toEqual([1250]);
});

it('keeps hidden notes hidden when trimming a translation', async () => {
	const { track, timeline, trim, note } = await setup(true);
	track.hidden = true;
	trim();
	const destination = timeline.tracks.find((t) => t.clips.some((c) => c.id === note.id))!;
	expect(destination.hidden).toBe(true);
});

it.each(['track', 'layer'])(
	'protects direct edits but follows its parent with a %s lock',
	async (lock) => {
		const { p, track, note, trim, tr, e, timeline, history } = await setup(true);
		if (lock === 'track') track.locked = true;
		else p.content.layerFlags['custom:' + note.id] = { locked: true };
		expect(unbindTimelineFootnotes(p, note.id)).toBe(false);
		expect(deleteTimelineClips(p, [note.id])).toBe(false);
		trim();
		expect(note.startTime).toBe(1000);
		expect(track.clips[0].id).toBe(note.id);
		tr.removeTranslation(p, e);
		expect(timeline.tracks.some((t) => t.clips.some((c) => c.id === note.id))).toBe(false);
		await history.undo();
		expect(timeline.tracks.some((t) => t.clips.some((c) => c.id === note.id))).toBe(true);
	}
);

it('preserves independent text after detachment and deleting the source', async () => {
	const { p, note, first, track } = await setup();
	expect(unbindTimelineFootnotes(p, note.id)).toBe(true);
	expect(deleteTimelineClips(p, [first.id])).toBe(true);
	expect(track.clips).toHaveLength(1);
	expect(note.translationNote).toBeUndefined();
});

it('preserves edited wording as independent text when the linked subtitle disappears', async () => {
	const { p, note, first, track } = await setup();
	note.setStyle('text', 'Custom');
	expect(deleteTimelineClips(p, [first.id])).toBe(true);
	expect(track.clips).toHaveLength(1);
	expect(note.getText()).toBe('Custom');
	expect(note.translationNote).toBeUndefined();
});

it('moves the parent and its locked note as one operation', async () => {
	const { p, note, first, track } = await setup();
	track.locked = true;
	expect(planTimelineMove(p, note.id, [], 1500)).toBeNull();
	expect(await applyTimelineEdit(p, planTimelineMove(p, first.id, [], 1500))).toBe(true);
	expect(note.startTime).toBe(1500);
	expect(track.locked).toBe(true);
});

it('provides a note for the second occurrence when repeating an annotated verse', async () => {
	const { p } = await setup();
	const copy = decodeProject(encodeProject(p));
	globalState.currentProject = copy;
	const { timeline, projectTranslation } = copy.content;
	const source = timeline.getRecitationTrack();
	const e = projectTranslation.addedTranslationEditions[0];
	const verse = new Verse(
		4,
		['a', 'b', 'c'].map((w) => new Word(w, w, w))
	);
	expect(await source.addSubtitle(verse, 0, 2, 1, 2000, 1000)).toBe(true);
	const repeated = source.clips[1] as SubtitleClip;
	expect(repeated.translations[e.name].text).toContain('¹');
	expect(
		timeline.tracks.flatMap((t) =>
			t.clips.filter(
				(c) => c instanceof CustomTextClip && c.translationNote?.source === repeated.id
			)
		)
	).toHaveLength(1);
});

it('keeps the catalogue available with a Chromium POSIX language string', () => {
	const result = languageOrder(['French', 'English'], 'en-US@posix', 'fr', {
		French: 'fr',
		English: 'en'
	});
	expect(result.ordered).toEqual(['English', 'French']);
});

it.each(['detach', 'delete'])(
	'does not restore a deliberate %s during a later edit',
	async (action) => {
		const { p, note, history, first, track } = await setup();
		expect(
			action === 'detach' ? unbindTimelineFootnotes(p, note.id) : deleteTimelineClips(p, [note.id])
		).toBe(true);
		history.track('resize', () => {
			first.endTime = 1200;
		});
		expect(track.clips).toHaveLength(action === 'detach' ? 1 : 0);
		const copy = decodeProject(encodeProject(p));
		globalState.currentProject = copy;
		getProjectSession(copy).history.track('resize again', () => {
			copy.content.timeline.getRecitationTrack().clips[0].endTime = 1300;
		});
		expect(
			copy.content.timeline.tracks.flatMap((t) =>
				t.clips.filter((c) => c instanceof CustomTextClip && c.translationNote)
			)
		).toHaveLength(0);
	}
);

it('preserves independent text and effective visibility on a collision', async () => {
	const { track, note, trim, timeline, history } = await setup(true);
	const independent = new CustomTextClip(note.category!.clone(), 1000, 2000);
	track.clips.push(independent);
	track.hidden = true;
	track.locked = true;
	trim();
	const destination = timeline.tracks.find((t) => t.clips.includes(note))!;
	expect(destination).not.toBe(track);
	expect(destination.hidden && destination.locked).toBe(true);
	expect(track.clips.map((c) => c.id)).toEqual([independent.id]);
	await history.undo();
	expect(track.clips.map((c) => c.id)).toEqual([note.id, independent.id]);
	await history.redo();
	expect(note.startTime).toBe(1000);
});

it('orders regional and empty locales without duplicate choices', () => {
	const names = ['English', 'Traditional', 'Simplified', 'Traditional'];
	const codes = { English: 'en', Traditional: 'zh-Hant', Simplified: 'zh-Hans' };
	expect(languageOrder(names, 'zh_TW.UTF-8', 'ar', codes).ordered.slice(0, 2)).toEqual([
		'Traditional',
		'English'
	]);
	for (const locale of ['', 'not_a_real_locale!'])
		expect(languageOrder(names, locale, locale, codes).ordered).toEqual([
			'English',
			'Simplified',
			'Traditional'
		]);
});

it('loads annotations for a new verse with its text and retains them offline', async () => {
	const { p, source, e, tr } = await setup();
	tr.addedTranslationEditions[0].provider = 'QuranEnc.com';
	const catalog = await import('$lib/services/translations/translationCatalog.svelte');
	const load = vi.spyOn(catalog, 'editionText').mockResolvedValue({
		version: '1',
		verses: [{ sura: 1, aya: 5, translation: 'First[2] last', footnotes: '[2] Next' }]
	});
	const verse = new Verse(
		5,
		['a', 'b', 'c', 'd'].map((w) => new Word(w, w, w))
	);
	expect(await source.addSubtitle(verse, 0, 3, 1, 2000, 1000)).toBe(true);
	expect(tr.verseNotes[e.name]['1:5']).toHaveLength(1);
	expect(p.content.timeline.tracks.find((t) => t.footnoteEdition === e.name)?.clips).toHaveLength(
		2
	);
	const copy = decodeProject(encodeProject(p));
	globalState.currentProject = copy;
	expect(
		await copy.content.timeline.getRecitationTrack().addSubtitle(verse, 0, 3, 1, 4000, 3000)
	).toBe(true);
	expect(load).toHaveBeenCalledTimes(1);
	expect(
		copy.content.timeline.tracks
			.filter((t) => t.footnoteEdition === e.name)
			.flatMap((t) => t.clips.map((c) => (c as CustomTextClip).getText()))
	).toEqual(['¹ Explanation', '² Next', '² Next']);
});

it('keeps the customized note when resegmenting a verse in place', async () => {
	const { source, first, note, history, track } = await setup();
	note.setStyle('text', 'Custom');
	const next = new SubtitleClip(0, 1000, 1, 4, 0, 2, 'a', [], true, true);
	next.translations = first.translations;
	history.track('replace segments', () => {
		source.clips = [next];
	});
	expect(track.clips).toHaveLength(1);
	expect(note.translationNote?.source).toBe(next.id);
	expect(note.getText()).toBe('Custom');
	await history.undo();
	expect(note.translationNote?.source).toBe(first.id);
});
