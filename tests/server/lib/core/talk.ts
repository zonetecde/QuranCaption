import { ProjectSession } from '$lib/core/ProjectSession';
import type { ProjectCodec } from '$lib/core/ProjectStore';
import type { ProjectFile } from '$lib/core/document';

/** Le projet de test utilise les données V4 directement, sans classe de l'éditeur de récitation. */
export const talkCodec: ProjectCodec<ProjectSession<ProjectFile>> = {
	kind: 'test-talk',
	/** @param {ProjectSession<ProjectFile>} session Session de test. @returns {ProjectFile} Document. */
	encode: (session) => session.document,
	/** @param {ProjectFile} file Document validé. @returns {ProjectSession<ProjectFile>} Session indépendante. */
	decode: (file) => new ProjectSession(file),
	/** @param {ProjectSession<ProjectFile>} session Session de test. @returns {ProjectSession<ProjectFile>} Session courante. */
	session: (session) => session
};

/** @returns {ProjectFile} Montage de test sans dépendance d'interface ni d'IPC. */
export function fixture(): ProjectFile {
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
