import type { fetchSurah } from '$lib/services/providers/translations';
import { expect, it, vi } from 'vitest';
import { ProjectSession } from '$lib/core/ProjectSession';
import { readProjectFile, type ProjectFile } from '$lib/core/document';
import { assertRenderableTracks, canSplit, splitClip, translationTracks } from '$lib/core/tracks';
import { request } from '$lib/services/providers/request';

/** @returns {ProjectFile} Montage de test sans dépendance d'interface ni d'IPC. */
function fixture(): ProjectFile {
	const interval = { startTime: 0, endTime: 2000, duration: 2000 };
	return {
		version: 4,
		kind: 'test-talk',
		detail: { id: 42, name: 'Conférence', projectType: 'Studio' },
		preferences: {},
		content: {
			assets: [{ id: 10, filePath: 'media' }],
			videoStyle: { styles: [] },
			projectTranslation: {
				addedTranslationEditions: [{ name: 'fr' }, { name: 'en' }],
				versesTranslations: {}
			},
			timeline: {
				tracks: [
					{ id: 1, type: 'Video', clips: [{ ...interval, id: 1, type: 'Asset', assetId: 10 }] },
					{ id: 2, type: 'Video', clips: [{ ...interval, id: 2, type: 'Asset', assetId: 10 }] },
					{ id: 3, type: 'Audio', clips: [{ ...interval, id: 3, type: 'Asset', assetId: 10 }] },
					{ id: 4, type: 'Audio', clips: [{ ...interval, id: 4, type: 'Asset', assetId: 10 }] },
					{
						id: 5,
						type: 'CustomClip',
						clips: [{ ...interval, id: 5, type: 'test-speech', text: 'Quelques mots' }]
					},
					{
						id: 6,
						type: 'CustomClip',
						clips: [
							{
								...interval,
								id: 6,
								type: 'quran-verse',
								surah: 1,
								verse: 1,
								startWordIndex: 0,
								endWordIndex: 3,
								translations: { fr: { text: 'Au nom' }, en: { text: 'In the name' } }
							}
						]
					}
				]
			}
		}
	};
}

it('shares media, undo, persistence and translation links with a different project kind', async () => {
	const a = new ProjectSession(fixture());
	const b = new ProjectSession(fixture());
	const tracks = a.document.content.timeline.tracks;
	const text = tracks[4].clips;
	const citation = tracks[5].clips;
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
		french.clips[0].translation.text = translated.text;
	});
	b.history.track('edit', () => (b.document.content.assets[0].filePath = 'other'));
	expect(b.document.content.timeline.tracks[4].clips).toHaveLength(1);
	expect(a.history.undo()).toBe(true);
	expect(text[0].duration).toBe(2000);
	expect(french.clips[0].translation.text).toBe('Au nom');
	expect(a.history.redo()).toBe(true);
	expect(text[1].text).toBe('mots');
	expect(french.clips[0].translation.text).toBe('Au nom de Dieu');
	expect(a.document.content.assets[0].filePath).toBe('media');
	const linked = translationTracks(citation, ['fr', 'en']);
	expect(linked.map((t) => t.id)).toEqual(['translation:fr', 'translation:en']);
	expect(linked[0].clips[0].source).toBe(citation[0]);
	expect(() => assertRenderableTracks(tracks)).toThrow();
	let file = '';
	await a.save(JSON.stringify(a.document), async (value) => {
		file = value;
	});
	expect(readProjectFile(JSON.parse(file), 'test-talk')).toEqual(a.document);
	expect(() => readProjectFile(JSON.parse(file), 'recitation')).toThrow();
	expect(a.history.dirty).toBe(false);
	expect(b.history.dirty).toBe(true);
});

it('serializes overlapping saves, keeping the correct savepoint and recovering from failure', async () => {
	const session = new ProjectSession({ name: 'one' });
	const write = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined);
	const first = session.save('one', write);
	session.history.track('two', () => (session.document.name = 'two'));
	const second = session.save('two', write);
	session.history.track('three', () => (session.document.name = 'three'));
	await expect(first).rejects.toThrow('disk');
	await second;
	expect(write.mock.calls).toEqual([['one'], ['two']]);
	expect(session.history.dirty).toBe(true);
	session.history.undo();
	expect(session.history.dirty).toBe(false);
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
