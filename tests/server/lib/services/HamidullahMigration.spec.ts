import { encodeProject } from '$lib/editor/projectFile';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { expect, it, vi } from 'vitest';
import { Project, ProjectDetail, StylesData, SubtitleClip, TrackType } from '$lib/classes';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/Track.svelte';
import { sliceTranslationTrimUnits, VerseTranslation } from '$lib/classes/Translation.svelte';
import { ProjectService } from '$lib/services/ProjectService';
import frenchChapter from '../../../../static/translations/fr/44.json';

vi.mock('@tauri-apps/plugin-fs', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/plugin-fs')>()),
	exists: vi.fn(async () => true),
	readTextFile: vi.fn()
}));
vi.mock('@tauri-apps/api/path', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/path')>()),
	appDataDir: vi.fn(async () => '/app-data'),
	join: vi.fn(async (...parts: string[]) => parts.join('/'))
}));

it('migrates the saved Hamidullah source and its clip selections once on load', async () => {
	initializeClassRegistry();
	const edition = 'fra-muhammadhameedu';
	const verse = frenchChapter.filter(Array.isArray).find((entry) => entry[0] === 37);
	const corrected = String(verse?.[1]).trim();
	const original = corrected.replace('avons fait périr', 'avons périr');
	const track = new SubtitleTrack();
	const project = new Project(new ProjectDetail('Ad-Dukhan', ''));
	project.content.timeline.tracks.push(
		track,
		new CustomTextTrack(),
		new AssetTrack(TrackType.Video),
		new AssetTrack(TrackType.Audio)
	);
	project.content.videoStyle.styles.push(new StylesData('arabic'));
	project.content.projectTranslation.versesTranslations[edition] = { '44:37': original };
	for (const [start, end, verse] of [
		[0, 14, 37],
		[15, 18, 37],
		[18, 18, 37],
		[19, 24, 37],
		[15, 18, 37],
		[15, 18, 38]
	]) {
		const clip = new SubtitleClip(0, 1_000, 44, verse, 0, 0, '', [], false, false);
		const translation = new VerseTranslation(
			sliceTranslationTrimUnits(original, start, end),
			'reviewed'
		);
		translation.startWordIndex = start;
		translation.endWordIndex = end;
		clip.translations[edition] = translation;
		track.clips.push(clip);
	}
	const originalClips = track.clips.filter((clip) => clip instanceof SubtitleClip);
	const styled = originalClips[1].translations[edition] as VerseTranslation;
	styled.inlineStyleRuns = [
		{ startWordIndex: 3, endWordIndex: 3, bold: true, italic: false, underline: false }
	];
	styled.wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 3, endUnitIndex: 3 }];
	const manual = originalClips[4].translations[edition] as VerseTranslation;
	manual.isBruteForce = true;
	manual.text = 'Texte personnalisé';
	originalClips[1].translations.other = new VerseTranslation(styled.text, 'reviewed');

	vi.mocked(readTextFile).mockResolvedValueOnce(JSON.stringify(encodeProject(project)));
	const loaded = await ProjectService.load(project.detail.id);
	const clips = loaded.content.timeline.tracks[0].clips.filter(
		(clip) => clip instanceof SubtitleClip
	);
	expect(loaded.content.projectTranslation.versesTranslations[edition]['44:37']).toBe(corrected);
	expect(clips.map((clip) => clip.translations[edition])).toMatchObject([
		{ startWordIndex: 0, endWordIndex: 14, text: sliceTranslationTrimUnits(original, 0, 14) },
		{
			startWordIndex: 15,
			endWordIndex: 19,
			text: 'Nous les avons fait périr',
			status: 'reviewed',
			inlineStyleRuns: [{ startWordIndex: 4, endWordIndex: 4, bold: true }],
			wbwRanges: [{ arabicWordIndex: 0, startUnitIndex: 3, endUnitIndex: 4 }]
		},
		{ startWordIndex: 18, endWordIndex: 19, text: 'fait périr' },
		{ startWordIndex: 20, endWordIndex: 25, text: 'parce que vraiment ils étaient criminels.' },
		{ startWordIndex: 15, endWordIndex: 19, text: 'Texte personnalisé', isBruteForce: true },
		{ startWordIndex: 15, endWordIndex: 18, text: 'Nous les avons périr' }
	]);
	expect(clips[1].translations.other.text).toBe('Nous les avons périr');

	vi.mocked(readTextFile).mockResolvedValueOnce(JSON.stringify(encodeProject(loaded)));
	const reloaded = await ProjectService.load(loaded.detail.id);
	expect(reloaded.toJSON()).toEqual(loaded.toJSON());
});
