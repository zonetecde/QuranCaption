import type { fetchSurah } from '$lib/services/providers/translations';
import { expect, it, vi } from 'vitest';
import { fixture, talkCodec } from './talk';
import { ProjectStore } from '$lib/core/ProjectStore';
import { TrackClipQueries } from '$lib/core/TrackClipQueries';
import { readProjectFile } from '$lib/core/document';
import {
	assertRenderableTracks,
	canSplit,
	recitationTrack,
	selectTrack,
	splitClip,
	translationTracks
} from '$lib/core/tracks';
import { request } from '$lib/services/providers/request';

it('shares media, undo, persistence and translation links with a different project kind', async () => {
	const a = talkCodec.decode(fixture());
	const b = talkCodec.decode(fixture());
	const tracks = a.document.content.timeline.tracks;
	const text = selectTrack(tracks, 'CustomClip', 5).clips;
	const citation = selectTrack(tracks, 'CustomClip', 6).clips;
	expect(() => recitationTrack(tracks)).toThrow('Expected one recitation track');
	expect(() => selectTrack(tracks, 'Audio')).toThrow('Ambiguous track');
	expect(() => selectTrack(tracks, 'Video', 3)).toThrow('Track not found');
	const voice = selectTrack(tracks, 'Audio', 4);
	expect(selectTrack([...tracks].reverse(), 'Audio', 4)).toBe(voice);
	/** @param {object} input Sourate demandée. @returns {Promise<Array>} Versets de test. */
	const provider: typeof fetchSurah = async ({ surah }) =>
		surah === 1 ? [{ verse: 1, text: 'Au nom de Dieu' }] : [];
	const [translated] = await request(provider, {
		surah: 1,
		edition: {
			name: 'fr',
			language: 'French',
			author: 'Example',
			key: 'fr',
			direction: 'ltr',
			source: '',
			comments: '',
			link: '',
			linkmin: '',
			showInTranslationsEditor: true
		}
	});
	const [french] = translationTracks(citation, ['fr']);
	a.history.track('cut', () => {
		splitClip(text, 0, { ...text[0], id: 7, startTime: 1000, duration: 1000, text: 'mots' });
		text[0].text = 'Quelques';
		voice.clips[0].volumePercent = 80;
		french.clips[0].translation.text = translated.text;
	});
	b.history.track('edit', () => (b.document.content.assets[0].filePath = 'other'));
	expect(b.document.content.timeline.tracks[4].clips).toHaveLength(1);
	expect(a.history.undo()).toBe(true);
	expect(text[0].duration).toBe(2000);
	expect(voice.clips[0].volumePercent).toBeUndefined();
	expect(french.clips[0].translation.text).toBe('Au nom');
	expect(a.history.redo()).toBe(true);
	expect(text[1].text).toBe('mots');
	expect(TrackClipQueries.findClipIndexAtTime(text, 1000)).toBe(1);
	expect(TrackClipQueries.getClipIndexById(voice, 4)).toBe(0);
	expect(voice.clips[0].volumePercent).toBe(80);
	expect(selectTrack(tracks, 'Audio', 3).clips[0].volumePercent).toBeUndefined();
	expect(french.clips[0].translation.text).toBe('Au nom de Dieu');
	expect(a.document.content.assets[0].filePath).toBe('media');
	const linked = translationTracks(citation, ['fr', 'en']);
	expect(linked.map((t) => t.id)).toEqual(['translation:fr', 'translation:en']);
	expect(linked[0].clips[0].source).toBe(citation[0]);
	expect(() => assertRenderableTracks(tracks)).toThrow();
	const write = vi.fn().mockResolvedValue(undefined);
	const store = new ProjectStore(
		{
			exists: async () => write.mock.calls.length > 0,
			read: async () => write.mock.calls[0][1],
			write,
			remove: vi.fn()
		},
		talkCodec
	);
	await store.save(a);
	const loaded = await store.load(42);
	expect(loaded.document).toEqual(a.document);
	expect(loaded.history.canUndo).toBe(false);
	expect(() => readProjectFile(loaded.document, 'recitation')).toThrow();
	expect(a.history.dirty).toBe(false);
	expect(b.history.dirty).toBe(true);
});

it('serializes overlapping saves, keeping the correct savepoint and recovering from failure', async () => {
	const session = talkCodec.decode(fixture());
	const write = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined);
	const store = new ProjectStore(
		{ exists: vi.fn().mockResolvedValue(false), read: vi.fn(), write, remove: vi.fn() },
		talkCodec
	);
	const first = store.save(session);
	session.history.track('two', () => (session.document.detail.name = 'two'));
	const second = store.save(session);
	session.history.track('three', () => (session.document.detail.name = 'three'));
	await expect(first).rejects.toThrow('disk');
	await second;
	expect(write.mock.calls.map(([, json]) => JSON.parse(json).detail.name)).toEqual([
		'Conférence',
		'two'
	]);
	expect(session.history.dirty).toBe(true);
	session.history.undo();
	expect(session.history.dirty).toBe(false);
});

it('invalidates an open session only after removal, even when media cleanup then fails', async () => {
	const session = talkCodec.decode(fixture());
	const remove = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue(undefined);
	const write = vi.fn().mockResolvedValue(undefined);
	const store = new ProjectStore(
		{
			exists: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
			read: vi.fn().mockResolvedValue(JSON.stringify(fixture())),
			write,
			remove
		},
		talkCodec
	);
	await store.save(session);
	const failed = store.delete(42);
	const retry = store.save(session);
	await expect(failed).rejects.toThrow('locked');
	await retry;
	await expect(store.delete(42, vi.fn().mockRejectedValue(new Error('media')))).rejects.toThrow(
		'media'
	);
	await expect(store.save(session)).rejects.toThrow('Stale project revision');
	expect(write).toHaveBeenCalledTimes(2);
});

it('never saves transient gesture data or advances the savepoint on cancellation', async () => {
	const session = talkCodec.decode(fixture());
	const write = vi.fn();
	const files = { exists: vi.fn().mockResolvedValue(false), read: vi.fn(), write, remove: vi.fn() };
	const store = new ProjectStore(files, talkCodec);
	session.history.track('rename', () => (session.document.detail.name = 'Edited'));
	session.history.begin('drag');
	session.document.detail.name = 'Temporary';
	const pending = store.save(session);
	session.history.cancel();
	await expect(pending).rejects.toThrow('active transaction');
	expect(write).not.toHaveBeenCalled();
	expect(session.document.detail.name).toBe('Edited');
	expect(session.history.dirty).toBe(true);
	await store.save(session);
	expect(session.history.dirty).toBe(false);
});

it('serializes competing project kinds and permits repeated publications only by the owner', async () => {
	const files = {
		exists: vi.fn().mockResolvedValue(false),
		read: vi.fn(),
		write: vi.fn(),
		remove: vi.fn()
	};
	const first = new ProjectStore(files, talkCodec);
	const second = new ProjectStore(files, { ...talkCodec, kind: 'other' });
	const a = talkCodec.decode(fixture());
	const b = talkCodec.decode({ ...fixture(), kind: 'other' });
	const creating = first.save(a);
	const competing = second.save(b);
	const updating = first.save(a);
	await expect(competing).rejects.toThrow('Stale project revision');
	await Promise.all([creating, updating]);
	expect(files.write).toHaveBeenCalledTimes(2);
	expect(files.exists).toHaveBeenCalledTimes(1);
});

it('rejects duplicate recitation tracks, edition collisions, invalid IDs and broken asset links', () => {
	const doc = fixture();
	const tracks = doc.content.timeline.tracks;
	tracks.push({ id: 9, type: 'Subtitle', clips: [] });
	tracks.push({ id: 10, type: 'Subtitle', clips: [] });
	expect(() => readProjectFile(doc, doc.kind)).toThrow();
	tracks.pop();
	tracks[0].id = 2;
	expect(() => readProjectFile(doc, doc.kind)).toThrow();
	tracks[0].id = 1;
	doc.content.projectTranslation.addedTranslationEditions.push({ name: 'fr' });
	expect(() => readProjectFile(doc, doc.kind)).toThrow();
	doc.content.projectTranslation.addedTranslationEditions.pop();
	doc.content.assets = [];
	expect(() => readProjectFile(doc, doc.kind)).toThrow();
	expect(canSplit({ startTime: 0, endTime: 200 }, 100)).toBe(true);
	expect(canSplit({ startTime: 0, endTime: 200 }, 0)).toBe(false);
	expect(canSplit({ startTime: 0, endTime: 0 }, 0)).toBe(false);
});
