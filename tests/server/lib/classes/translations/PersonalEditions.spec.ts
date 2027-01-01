import {
	applyTimelineEdit,
	planTimelineMove,
	unbindTimelineFootnotes
} from '$lib/editor/timeline/timelineEdits';
import {
	selectPreviewLayer,
	textSelection,
	textStyle
} from '$lib/editor/selection/textSelection.svelte';
import { resetTextOverride } from '$lib/editor/styles/textTrackStyles';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { CustomTextTrack } from '$lib/classes/timeline/tracks/CustomTextTrack.svelte';
import { reviewTranslation } from '$lib/editor/translations/translationEdits';
import { navigation } from '$lib/components/projectEditor/tabs/translationsEditor/navigation.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { annotatedVerse } from '$lib/services/translations/footnotes';
import { afterEach, expect, it, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import {
	CustomTextClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { textPart, citationPart, quranPart } from '$lib/core/speechParts';
import { globalState } from '$lib/runes/globalState.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

const blank = new Edition('a', 'a', 'A', 'English', 'ltr', '', '', '', '');
blank.personal = 'blank';
const imported = new Edition('b', 'b', 'B', 'French', 'ltr', '', '', '', '');
imported.personal = 'project';

/** @param {'recitation'|'speech'} kind Mode. @returns {Promise<Project>} Document sans média. */
async function setup(kind: 'recitation' | 'speech') {
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	const p = new Project(
		new ProjectDetail('Test', '', undefined, undefined, null, null, kind),
		await ProjectContent.getDefaultProjectContent(kind)
	);
	globalState.currentProject = p;
	return p;
}
afterEach(() => {
	globalState.currentProject = null;
	vi.restoreAllMocks();
});

it('shows a blank edition on its own with All, including older recitations with no filter for it', async () => {
	const project = await setup('recitation');
	const clip = new SubtitleClip(0, 1000, 1, 4, 0, 2, 'test', [], true, true);
	project.content.timeline.getRecitationTrack().clips.push(clip);
	await project.content.projectTranslation.addEditions(project, [blank], { a: {} });
	const editor = project.projectEditorState.translationsEditor;
	expect.soft(navigation(project).current?.clip).toBe(clip);
	delete editor.filters['to translate'];
	const reopened = decodeProject(encodeProject(project));
	expect.soft(navigation(reopened).current?.clip.id).toBe(clip.id);
	editor.filters['to translate'] = false;
	expect(navigation(decodeProject(encodeProject(project))).current).toBeUndefined();
	navigation(project).filter();
	expect(navigation(project).current?.clip).toBe(clip);
});

it('allows editing a missing verse of a recovered personal edition without filling or unhiding it', async () => {
	const p = await setup('recitation');
	const track = p.content.timeline.getRecitationTrack();
	track.clips = [4, 5].map(
		(v, i) => new SubtitleClip(i * 1000, (i + 1) * 1000, 1, v, 0, 2, 'test', [], true, true)
	);
	await p.content.projectTranslation.addEditions(p, [imported], {
		b: { '1:4': 'Source', '1:5': 'Other' }
	});
	const file = encodeProject(p);
	const clips = file.content.timeline.tracks.find((t) => t.type === 'Subtitle')!.clips;
	delete clips[0].translations!.b;
	clips[1].translations!.b.text = 'Saved edit';
	Object.assign(file.content.projectTranslation.addedTranslationEditions[0], {
		showInTranslationsEditor: false
	});
	const reopened = decodeProject(file);
	const edition = reopened.content.projectTranslation.addedTranslationEditions[0];
	expect(edition.showInTranslationsEditor).toBe(false);
	edition.showInTranslationsEditor = true;
	expect(navigation(reopened).current?.clip.id).toBe(clips[0].id);
	const first = reopened.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	expect(first.translations.b).toMatchObject({ text: '', status: 'to translate' });
	first.translations.b.text = 'New';
	const saved = decodeProject(encodeProject(reopened));
	expect(
		saved.content.timeline
			.getRecitationTrack()
			.clips.map((c) => (c as SubtitleClip).translations.b.text)
	).toEqual(['New', 'Saved edit']);
	expect(saved.content.projectTranslation.versesTranslations.b['1:4']).toBe('Source');
	expect(clips[0].translations!.b).toBeUndefined();
});

it('keeps manual tracks empty, separates fragments and preserves edits after reopening', async () => {
	const p = await setup('recitation');
	const t = p.content.timeline.getRecitationTrack();
	const tr = p.content.projectTranslation;
	const clips = [4, 4, 5].map(
		(v, i) => new SubtitleClip(i * 1000, (i + 1) * 1000, 1, v, 0, 1, 'test', [], i === 2, true)
	);
	t.clips = clips;
	expect(tr.projectRefs(p)).toEqual(['1:4', '1:5']);
	const texts = { a: {}, b: { '1:4': 'translated verse' } };
	await tr.addEditions(p, [blank, imported], texts);
	expect(clips[0].translations.a).toMatchObject({
		text: '',
		isBruteForce: true,
		status: 'to translate'
	});
	expect(clips[0].translations.b).toMatchObject({ text: '', status: 'to review' });
	expect(clips[2].translations.b).toMatchObject({ text: '', isBruteForce: true });
	clips[0].translations.a.text = 'سلام';
	const copy = decodeProject(encodeProject(p));
	expect(
		(copy.content.timeline.getRecitationTrack().clips[0] as SubtitleClip).translations.a.text
	).toBe('سلام');
	expect((await copy.content.projectTranslation.getTranslations(1, 6, true)).a).toMatchObject({
		text: '',
		isBruteForce: true
	});
	expect(copy.content.projectTranslation.getVerseTranslation(imported, '1:4')).toBe(
		'translated verse'
	);
});

it('keeps an imported SRT local to the original clips when a new verse is added', async () => {
	const project = await setup('recitation');
	const name = 'captions.srt';
	const edition = new Edition('srt-test', name, name, 'English', 'ltr', 'srt-import', '', '', '');
	project.content.projectTranslation.addedTranslationEditions.push(edition);
	project.content.timeline.getRecitationTrack().clips = [
		new SubtitleClip(0, 1000, 1, 4, 0, 0, 'test', [], false, false, {
			[name]: new VerseTranslation('From the file', 'fetched')
		})
	];
	const reopened = decodeProject(encodeProject(project));
	const draft = reopened.content.projectTranslation.prepareClipTranslations();
	const next = await draft.getTranslations(1, 6, true);

	expect(next[name]).toMatchObject({ text: '', status: 'to translate', isBruteForce: true });
	expect(draft.versesTranslations[name]).toBeUndefined();
	expect(
		(reopened.content.timeline.getRecitationTrack().clips[0] as SubtitleClip).translations[name]
			.text
	).toBe('From the file');
});

it('keeps a new Basmala blank in an SRT edition while filling a catalogue edition', async () => {
	const project = await setup('recitation');
	const translations = project.content.projectTranslation;
	const name = 'captions.srt';
	translations.addedTranslationEditions.push(
		new Edition('srt-test', name, name, 'English', 'ltr', 'srt-import', '', '', ''),
		new Edition('en-test', 'en-test', 'Edition', 'English', 'ltr', '', '', '', '')
	);
	const clip = new PredefinedSubtitleClip(0, 1000, 'Basmala', '', false, null, translations);

	expect(clip.translations[name]).toMatchObject({ text: '', status: 'to translate' });
	expect(clip.translations['en-test'].text).not.toBe('');
});

it('rejects a late lock before committing any track', async () => {
	const p = await setup('recitation');
	vi.spyOn(p.content.videoStyle, 'prepareStylesForEdition').mockImplementation(async () => {
		p.content.timeline.getSubtitleTrack().locked = true;
		return undefined;
	});
	const tr = p.content.projectTranslation;
	expect(await tr.addEditions(p, [blank], { a: {} })).toEqual([]);
	expect(tr.addedTranslationEditions).toHaveLength(0);
});

it('adds speech languages together without replacing free text or citations', async () => {
	const p = await setup('speech');
	const q = quranPart({ surah: 1, verse: 4, startWord: null, endWord: null });
	const clip = new SpeechClip(0, 2000, [textPart('Intro'), citationPart('Quote'), q]);
	p.content.timeline.getSubtitleTrack().clips.push(clip);
	const tr = p.content.projectTranslation;
	expect(tr.projectRefs(p)).toEqual(['1:4']);
	const added = await tr.addLanguages(
		p,
		[blank, imported],
		{ a: {}, b: { '1:4': 'Translation' } },
		new AbortController().signal
	);
	expect(p.content.timeline.tracks.some((t) => t.footnoteEdition)).toBe(false);
	expect(
		await tr.addLanguages(
			p,
			[{ ...imported, language: ' FRÉNCH ' }],
			{},
			new AbortController().signal
		)
	).toEqual([]);
	expect(added).toHaveLength(2);
	expect(clip.translations['language-english'].quranPart(q.id).selection).toMatchObject({
		isBruteForce: true,
		manualText: ''
	});
	expect(clip.text).toContain('Intro');
	const translation = clip.translations['language-french'];
	translation.textPart(clip.parts[0].id).text = '[1] Intro¹';
	translation.textPart(clip.parts[1].id).text = '[2] Quote²';
	await tr.resetTranslation(p, tr.addedTranslationEditions.find((e) => e.language === 'French')!);
	expect(clip.translations['language-french'].textPart(clip.parts[0].id).text).toBe('[1] Intro¹');
	expect(clip.translations['language-french'].textPart(clip.parts[1].id).text).toBe('[2] Quote²');
	await getProjectSession(p).history.undo();
	const reopened = decodeProject(encodeProject(p));
	expect(
		reopened.content.projectTranslation.addedTranslationEditions[0].quranEdition?.personal
	).toBe('blank');
	expect(tr.versesTranslations['language-french']).toEqual({ '1:4': 'Translation' });
	await getProjectSession(p).history.undo();
	expect(p.content.projectTranslation.addedTranslationEditions).toHaveLength(0);
});

it('adds editable timed notes with the edition, supports undo and reopening, and removes only generated notes', async () => {
	const p = await setup('recitation');
	const timeline = p.content.timeline;
	const tr = p.content.projectTranslation;
	const row = {
		sura: 1,
		aya: 4,
		translation: '[Texte] mot[12] et fin[13].',
		footnotes: '[12] Première. [13] Deuxième.'
	};
	expect(annotatedVerse(row, false)).toEqual({ text: '[Texte] mot et fin.', notes: [] });
	const result = annotatedVerse(row, true);
	expect(result.text).toBe('[Texte] mot¹² et fin¹³.');
	timeline.getRecitationTrack().clips = [
		new SubtitleClip(500, 2500, 1, 4, 0, 2, 'test', [], true, true)
	];
	const e = { ...imported, includeNotes: true };
	const notes = { b: { '1:4': result.notes } };
	const texts = { b: { '1:4': result.text } };
	await tr.addEditions(p, [e], texts, true, false, undefined, notes);
	const history = getProjectSession(p).history;
	await history.undo();
	expect(p.content.timeline.getCustomClipTrack()?.clips).toHaveLength(0);
	await history.redo();
	const copy = decodeProject(encodeProject(p));
	const note = copy.content.timeline.tracks.find((t) => t.footnoteEdition === 'b')!
		.clips[0] as CustomTextClip;
	expect(note.getText()).toBe('¹² Première.\n¹³ Deuxième.');
	expect(note).toMatchObject({ startTime: 500, endTime: 2500, translationNote: { edition: 'b' } });
	const manager = p.content.projectTranslation;
	await manager.addEditions(p, [e], texts, true, false, undefined, notes);
	expect(p.content.timeline.tracks.filter((t) => t.footnoteEdition === 'b')).toHaveLength(1);
	expect(timeline.getCustomClipTrack()?.clips).toHaveLength(0);
	manager.removeTranslation(p, e);
	expect(timeline.tracks.some((t) => t.footnoteEdition)).toBe(false);
	expect(p.content.timeline.getCustomClipTrack()?.clips).toHaveLength(0);
});

it('moves the original custom note with the trimmed translation and subsequent timing edits', async () => {
	const p = await setup('recitation');
	const { timeline, projectTranslation } = p.content;
	const clips = [0, 1, 2].map(
		(i) => new SubtitleClip(i * 1200, (i + 1) * 1200, 1, 4, i, i, 'test', [], false, i === 2)
	);
	timeline.getRecitationTrack().clips = clips;
	const e = { ...imported, personal: undefined, includeNotes: true };
	const text = 'First word¹² then last';
	await projectTranslation.addEditions(p, [e], { b: { '1:4': text } }, true, false, undefined, {
		b: { '1:4': [{ position: 0.05, text: '¹² Footnote' }] }
	});
	const note = timeline.tracks.find((t) => t.footnoteEdition === 'b')!.clips[0] as CustomTextClip;
	expect(note.startTime).toBe(0);
	note.setStyle('text', 'Custom wording');
	const { history } = getProjectSession(p);
	history.track('review first fragment', () => {
		const first = clips[0].translations.b as VerseTranslation;
		first.selectRange(text, 0, 0);
		first.manuallyEdited = true;
		reviewTranslation(p, clips[0], e);
	});
	expect(clips[1].translations.b.text).toContain('¹²');
	expect(note).toMatchObject({
		startTime: 1200,
		endTime: 2400,
		translationNote: { source: clips[1].id }
	});
	expect(note.getText()).toBe('Custom wording');
	await history.undo();
	expect(note.startTime).toBe(0);
	await history.redo();
	expect(note.startTime).toBe(1200);
	history.track('manual correction', () => {
		clips[1].translations.b.text = 'word¹';
		clips[2].translations.b.text = 'then last¹²';
		clips[2].translations.b.manuallyEdited = true;
	});
	expect(note.startTime).toBe(2400);
	expect(
		planTimelineMove(p, clips[2].id, [], 4200)?.clips.get(
			timeline.tracks.find((t) => t.footnoteEdition === 'b')!
		)?.[0].startTime
	).toBe(4200);
	clips[2].setEndTime(3900);
	expect(note).toMatchObject({ endTime: 3900, duration: 1500 });
	const copy = decodeProject(encodeProject(p));
	const copyClips = copy.content.timeline.getRecitationTrack().clips as SubtitleClip[];
	getProjectSession(copy).history.track('return note to first', () => {
		copyClips[0].translations.b.text = 'First¹²';
		copyClips[2].translations.b.text = 'last';
	});
	expect(
		copy.content.timeline.tracks.find((t) => t.footnoteEdition === 'b')!.clips[0].startTime
	).toBe(0);
});

it('separates grouped notes by exact marker without crossing a repeated verse', async () => {
	const p = await setup('recitation');
	const { timeline, projectTranslation } = p.content;
	const clips = [0, 1, 0, 1].map(
		(w, i) => new SubtitleClip(i * 1000, (i + 1) * 1000, 1, 4, w, w ? 2 : 0, 'test', [], false, !!w)
	);
	timeline.getRecitationTrack().clips = clips;
	const e = { ...imported, personal: undefined, includeNotes: true };
	await projectTranslation.addEditions(
		p,
		[e],
		{ b: { '1:4': 'First¹ last¹²' } },
		true,
		false,
		undefined,
		{
			b: {
				'1:4': [
					{ position: 0.1, text: '¹ A' },
					{ position: 0.12, text: '¹² B' }
				]
			}
		}
	);
	const track = timeline.tracks.find((t) => t.footnoteEdition === 'b')!;
	const { history } = getProjectSession(p);
	history.track('trim two notes', () => {
		clips[0].translations.b.text = 'First¹';
		clips[1].translations.b.text = 'last¹²';
	});
	expect(track.clips.map((c) => [c.startTime, (c as CustomTextClip).getText()])).toEqual([
		[0, '¹ A'],
		[1000, '¹² B'],
		[2000, '¹ A\n¹² B']
	]);
	await history.undo();
	expect(track.clips).toHaveLength(2);
	await history.redo();
	expect(track.clips).toHaveLength(3);
});

it('moves a footnote with its source until explicitly detached, including after reopening', async () => {
	const p = await setup('recitation');
	const { timeline, projectTranslation } = p.content;
	const source = new SubtitleClip(0, 1200, 1, 4, 0, 0, 'test', [], false, true);
	timeline.getRecitationTrack().clips = [source];
	await projectTranslation.addEditions(
		p,
		[{ ...imported, includeNotes: true }],
		{ b: { '1:4': 'word¹' } },
		true,
		false,
		undefined,
		{
			b: { '1:4': [{ position: 0, text: '¹ Footnote' }] }
		}
	);
	const track = timeline.tracks.find((t) => t.footnoteEdition === 'b')!;
	const note = track.clips[0] as CustomTextClip;
	track.locked = true;
	expect(planTimelineMove(p, source.id, [], 1500)).not.toBeNull();
	expect(planTimelineMove(p, note.id, [], 1500)).toBeNull();
	expect(unbindTimelineFootnotes(p, note.id)).toBe(false);
	track.locked = false;
	expect(await applyTimelineEdit(p, planTimelineMove(p, source.id, [], 1500))).toBe(true);
	expect(note).toMatchObject({ startTime: 1500, endTime: 2700 });
	expect(await applyTimelineEdit(p, planTimelineMove(p, note.id, [], 3000))).toBe(true);
	expect(source.startTime).toBe(3000);
	expect(unbindTimelineFootnotes(p, source.id, 'other')).toBe(false);
	expect(unbindTimelineFootnotes(p, source.id, 'b')).toBe(true);
	const { history } = getProjectSession(p);
	await history.undo();
	expect(note.translationNote?.source).toBe(source.id);
	await history.redo();
	expect(note.translationNote).toBeUndefined();
	const copy = decodeProject(encodeProject(p));
	expect(await applyTimelineEdit(copy, planTimelineMove(copy, source.id, [], 4500))).toBe(true);
	expect(
		copy.content.timeline.tracks.find((t) => t.footnoteEdition === 'b')!.clips[0]
	).toMatchObject({
		startTime: 3000,
		endTime: 4200
	});
});

it.each(['', 'b'])(
	'applies appearance only within the selected text track (%s) and supports local edits',
	async (edition) => {
		const p = await setup('recitation');
		const { timeline } = p.content;
		const track = new CustomTextTrack();
		track.footnoteEdition = edition;
		timeline.addTrack(track);
		const other = new CustomTextTrack();
		timeline.addTrack(other);
		const a = track.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
		const b = track.addCustomClip(VideoStyleFactory.createCustomCategory(), 1000, 2000);
		const c = other.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
		const { history } = getProjectSession(p);
		const layer = 'custom:' + a.id;
		selectPreviewLayer(p, layer, 0);
		const first = textStyle(p, layer, 'font-size')!;
		const second = textStyle(p, 'custom:' + b.id, 'font-size')!;
		const third = textStyle(p, 'custom:' + c.id, 'font-size')!;
		const initial = second.value;
		const content = b.getText();
		history.track('edit text appearance', () => {
			first.value = 127;
			a.setStyle('text', 'Only A');
			a.setStyle('width', 63);
		});
		expect(second.value).toBe(127);
		expect(b.category!.getStyle('width')!.value).toBe(63);
		expect(b.getText()).toBe(content);
		expect(third.value).toBe(initial);
		await history.undo();
		expect(second.value).toBe(initial);
		await history.redo();
		expect(second.value).toBe(127);
		textSelection(p).localText = true;
		history.track('local', () => {
			first.value = 99;
		});
		expect(second.value).toBe(127);
		textSelection(p).localText = false;
		const shared = textStyle(p, layer, 'font-size')!;
		history.track('key', () => shared.setKeyframe(250, 110));
		expect(second.keyframes).toEqual([{ time: 1250, value: 110 }]);
		p.content.layerFlags['custom:' + b.id] = { locked: true };
		history.track('locked', () => {
			shared.value = 116;
		});
		expect(second.value).toBe(127);
		delete p.content.layerFlags['custom:' + b.id];
		history.track('update key', () => shared.setKeyframe(250, 108));
		expect(second.keyframes).toEqual([{ time: 1250, value: 108 }]);
		expect(first.keyframes).toEqual([]);
		expect(first.value).toBe(99);
		expect(second.value).toBe(127);
	}
);

it.each(['', 'b'])(
	'preserves only explicit text overrides across track edits, reset and reopening (%s)',
	async (edition) => {
		const p = await setup('recitation');
		const track = new CustomTextTrack();
		track.footnoteEdition = edition;
		p.content.timeline.addTrack(track);
		const a = track.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
		const b = track.addCustomClip(VideoStyleFactory.createCustomCategory(), 1000, 2000);
		const { history } = getProjectSession(p);
		const layer = 'custom:' + a.id;
		const other = 'custom:' + b.id;
		selectPreviewLayer(p, layer, 0);
		textSelection(p).localText = true;
		const color = textStyle(p, layer, 'text-color')!;
		const position = textStyle(p, layer, 'horizontal-position')!;
		history.track('local color and position', () => {
			color.value = '#ff0000';
			position.value = 17;
		});
		await history.undo();
		expect(a.inheritedStyles).toHaveLength(0);
		await history.redo();
		selectPreviewLayer(p, other, 1100);
		textSelection(p).localText = false;
		history.track('track appearance', () => {
			textStyle(p, other, 'text-color')!.value = '#00ff00';
			textStyle(p, other, 'horizontal-position')!.value = 88;
			textStyle(p, other, 'vertical-position')!.value = 43;
			textStyle(p, other, 'font-size')!.value = 97;
		});
		expect(color.value).toBe('#ff0000');
		expect(position.value).toBe(17);
		expect(a.category!.getStyle('vertical-position')!.value).toBe(43);
		expect(textStyle(p, layer, 'font-size')!.value).toBe(97);
		const copy = decodeProject(encodeProject(p));
		const { history: reopened } = getProjectSession(copy);
		selectPreviewLayer(copy, layer, 0);
		const inherited = textStyle(copy, layer, 'text-color')!;
		expect(inherited.getValueAt(0)).toBe('#00ff00');
		reopened.track('entire track from protected clip', () => {
			inherited.value = '#0000ff';
		});
		expect(textStyle(copy, other, 'text-color')!.value).toBe('#0000ff');
		textSelection(copy).localText = true;
		const local = textStyle(copy, layer, 'text-color')!;
		expect(local.value).toBe('#ff0000');
		const clip = copy.content.timeline.tracks
			.find((t) => t.id === track.id)!
			.getClipById(a.id) as CustomTextClip;
		reopened.track('reset local color', () => resetTextOverride(clip, local));
		expect(local.value).toBe('#0000ff');
		expect(textStyle(copy, layer, 'horizontal-position')!.value).toBe(17);
		await reopened.undo();
		expect(local.value).toBe('#ff0000');
		await reopened.redo();
		expect(clip.inheritedStyles.map((s) => s.id)).toEqual(['horizontal-position']);
	}
);
