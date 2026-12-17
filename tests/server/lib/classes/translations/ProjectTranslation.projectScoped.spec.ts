import { getProjectSession } from '$lib/editor/session/projectSession';
import { describe, expect, it, vi } from 'vitest';

import { Edition } from '$lib/classes/translations/Edition';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { type Project } from '$lib/classes/project/Project';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Translation } from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

const edition = new Edition('key', 'edition', 'Author', 'English', 'ltr', '', '', '', '');

/**
 * Construit un projet explicite avec une piste Quran et un VideoStyle observable.
 * @param {ProjectTranslation} projectTranslation Gestionnaire de traduction sous test.
 * @returns {Project} Projet minimal indépendant du projet ouvert.
 */
function createProject(projectTranslation: ProjectTranslation): Project {
	const track = new SubtitleTrack();
	track.clips = [
		new SubtitleClip(0, 1000, 1, 1, 0, 4, 'Full', [], true, true),
		new SubtitleClip(1000, 2000, 1, 2, 0, 1, 'Partial', [], false, true)
	];
	return {
		kind: 'recitation',
		detail: { translations: {} },
		content: {
			overlayLayerOrder: [],
			timeline: new Timeline([track]),
			projectTranslation,
			videoStyle: { prepareStylesForEdition: vi.fn(async () => undefined) }
		}
	} as unknown as Project;
}

describe('ProjectTranslation project-scoped operations', () => {
	it('downloads, creates translations and styles in the explicitly supplied project', async () => {
		const projectTranslation = new ProjectTranslation();
		const project = createProject(projectTranslation);
		const currentProject = { detail: { id: 999 } } as Project;
		globalState.currentProject = currentProject;
		vi.spyOn(projectTranslation, 'downloadVerseTranslation').mockImplementation(
			async (_edition, surah, verse) => `${surah}:${verse} text`
		);

		const downloaded = await projectTranslation.getAllProjectSubtitlesTranslationsForProject(
			project,
			edition
		);
		const changed = await projectTranslation.addTranslationToProject(project, edition, downloaded);

		expect(changed).toBe(true);
		expect(downloaded).toEqual({ '1:1': '1:1 text', '1:2': '1:2 text' });
		expect(projectTranslation.addedTranslationEditions.map((item) => item.name)).toEqual([
			'edition'
		]);
		const clips = project.content.timeline.getRecitationTrack().clips as SubtitleClip[];
		expect(clips[0].translations.edition.status).toBe('completed by default');
		expect(clips[1].translations.edition.status).toBe('to review');
		expect(project.content.videoStyle.prepareStylesForEdition).toHaveBeenCalledWith(edition);
		expect(globalState.currentProject).toBe(currentProject);
	});

	it('skips an existing edition unless replacement is explicitly requested', async () => {
		const projectTranslation = new ProjectTranslation();
		projectTranslation.addedTranslationEditions.push(edition);
		const project = createProject(projectTranslation);

		expect(
			await projectTranslation.addTranslationToProject(
				project,
				edition,
				{},
				{ replaceExisting: false }
			)
		).toBe(false);
		expect(project.content.videoStyle.prepareStylesForEdition).not.toHaveBeenCalled();
	});

	it('consumes an injected translation source and reuses the loaded chapter', async () => {
		const translations = new ProjectTranslation();
		const provider = vi.fn(async () => [
			{ verse: 1, text: 'one' },
			{ verse: 2, text: 'two' }
		]);
		const result = await translations.getAllProjectSubtitlesTranslationsForProject(
			createProject(translations),
			{ ...edition, name: 'synthetic-provider' },
			provider
		);
		expect(provider).toHaveBeenCalledOnce();
		const other = vi.fn(async () => [{ verse: 1, text: 'different' }]);
		expect(
			await translations.downloadVerseTranslation(
				{ ...edition, name: 'synthetic-provider' },
				1,
				1,
				other
			)
		).toBe('different');
		expect(result).toEqual({ '1:1': 'one', '1:2': 'two' });
	});

	it('undoes a selection of two editions with their prepared styles as one operation', async () => {
		const translations = new ProjectTranslation();
		const project = createProject(translations);
		project.content.videoStyle.styles = [];
		project.content.videoStyle.prepareStylesForEdition = vi.fn(
			async ({ name }) => ({ target: name }) as never
		);
		globalState.currentProject = project;
		const history = getProjectSession(project).history;
		const selected = [edition, { ...edition, name: 'another', author: 'Another' }];
		await translations.addEditions(project, selected, {
			edition: { '1:1': 'one' },
			another: { '1:1': 'un' }
		});
		expect(translations.addedTranslationEditions).toHaveLength(2);
		expect(project.content.videoStyle.styles).toHaveLength(2);
		history.undo();
		expect(translations.addedTranslationEditions).toHaveLength(0);
		expect(project.content.videoStyle.styles).toEqual([]);
		expect(translations.versesTranslations).toEqual({});
		history.redo();
		expect(translations.getVerseTranslation(selected[1], '1:1')).toBe('un');
		expect(project.content.videoStyle.styles).toHaveLength(2);
	});

	it('prepares styles before editing and discards a selection for a closed project', async () => {
		const translations = new ProjectTranslation();
		const project = createProject(translations);
		globalState.currentProject = project;
		project.content.videoStyle.prepareStylesForEdition = vi.fn(async () => {
			globalState.currentProject = createProject(new ProjectTranslation());
			return undefined;
		});
		expect(
			await translations.addEditions(project, [edition], { edition: { '1:1': 'one' } })
		).toEqual([]);
		expect(translations.addedTranslationEditions).toHaveLength(0);
		expect(
			globalState.currentProject!.content.projectTranslation.addedTranslationEditions
		).toHaveLength(0);
	});

	it('removes an edition from predefined subtitle translations too', async () => {
		const projectTranslation = new ProjectTranslation();
		projectTranslation.addedTranslationEditions.push(edition);

		const quranSubtitle = new SubtitleClip(0, 1000, 1, 1, 0, 4, 'Full', [], true, true);
		quranSubtitle.translations[edition.name] = new Translation('Verse', 'completed by default');

		const predefinedSubtitle = new PredefinedSubtitleClip(
			1000,
			2000,
			'Basmala',
			'',
			false,
			null,
			projectTranslation
		);
		predefinedSubtitle.translations[edition.name] = new Translation(
			'Basmala',
			'completed by default'
		);

		const project = createProject(projectTranslation);
		project.content.timeline.getRecitationTrack().clips = [quranSubtitle, predefinedSubtitle];
		globalState.currentProject = project;

		projectTranslation.removeTranslation(project, edition);

		expect(quranSubtitle.translations[edition.name]).toBeUndefined();
		expect(predefinedSubtitle.translations[edition.name]).toBeUndefined();
	});
});
