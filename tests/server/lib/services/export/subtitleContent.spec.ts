import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import type { SubtitleExportSettings } from '$lib/classes/settings/Settings.svelte';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { quranPart, textPart } from '$lib/core/speechParts';
import { generateSubtitles, generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import QPCFontProvider from '$lib/services/styles/FontProvider';

// Lire les mêmes tables que l'application sans installer les packs via Tauri.
vi.mock('$lib/services/translations/translationCatalog.svelte', async (original) => ({
	...(await original<typeof import('$lib/services/translations/translationCatalog.svelte')>()),
	packJson: async (id: string, name: string) =>
		JSON.parse(await readFile('resources/' + id + '/' + name, 'utf8')),
	packBytes: async (id: string, name: string) => readFile('resources/' + id + '/' + name)
}));

beforeAll(async () => {
	initializeClassRegistry();
	vi.stubGlobal(
		'fetch',
		async (path: string) => new Response(await readFile('static' + path, 'utf8'))
	);
	await Promise.all([QPCFontProvider.loadLayout('1'), QPCFontProvider.loadLayout('2')]);
});
afterAll(() => vi.unstubAllGlobals());

const hafs = 'ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ';
const warsh = 'اِ۬لْحَمْدُ لِلهِ رَبِّ اِ۬لْعَٰلَمِينَ';

/** @returns {Promise<object>} Projet de récitation avec le verset 1:2 et les styles par défaut. */
async function recitation() {
	const content = await ProjectContent.getDefaultProjectContent();
	const track = content.timeline.getRecitationTrack();
	const clip = new SubtitleClip(250, 1250, 1, 2, 0, 3, hafs, [], true, true);
	track.clips = [clip];
	const project = new Project(new ProjectDetail('Al-Fatiha', ''), content);
	return { project, track, clip, styles: content.videoStyle.getStylesOfTarget('arabic') };
}

describe.each(['SRT', 'VTT'] as const)('%s Arabic subtitles', (subtitleFormat) => {
	const plain: SubtitleExportSettings = {
		subtitleFormat,
		arabicTextFormat: 'Plain',
		includedTarget: { arabic: true },
		exportVerseNumbers: { arabic: true },
		customFileName: ''
	};

	it('exports readable Tajweed cues without changing the project or JSON display text', async () => {
		const { project, styles } = await recitation();
		styles.setStyle('mushaf-style', 'Tajweed');
		styles.setStyle('show-verse-number', false);
		const header =
			subtitleFormat === 'SRT'
				? '1\n00:00:00,250 --> 00:00:01,250'
				: 'WEBVTT\n\n00:00:00.250 --> 00:00:01.250';

		const full = await generateSubtitles(project, plain);
		const page = await generateSubtitles(project, plain, { start: 0, size: 1 });
		expect(full.fileContent).toBe(header + '\n' + hafs + ' ٢');
		expect(page.subtitles).toEqual(full.subtitles);
		expect(styles.findStyle('font-family')?.value).toBe('QPC2');
		expect(styles.findStyle('show-verse-number')?.value).toBe(false);
		expect(JSON.parse(generateSubtitlesJson(project).content).segments[0]).toMatchObject({
			arabicText: hafs,
			displayText: 'ﱆ ﱇ ﱈ ﱉ'
		});
	});

	it('keeps Plain output identical when the Tajweed glyph table becomes available', async () => {
		const { project, styles } = await recitation();
		styles.setStyle('mushaf-style', 'Tajweed');
		const glyphs = QPCFontProvider.qpc2Glyphs;
		try {
			QPCFontProvider.qpc2Glyphs = undefined;
			const cold = await generateSubtitles(project, plain);
			QPCFontProvider.qpc2Glyphs = glyphs;
			const loaded = await generateSubtitles(project, plain);
			expect(cold.subtitles[0].text).toBe(hafs + ' ٢');
			expect(loaded.fileContent).toBe(cold.fileContent);
		} finally {
			QPCFontProvider.qpc2Glyphs = glyphs;
		}
	});

	it.each(['QPC1', 'QPC2'])('ignores local %s in Plain without verse numbers', async (font) => {
		const { project, clip, styles } = await recitation();
		styles.setStyle('font-family', 'Hafs');
		styles.setStyleForClips([clip.id], 'font-family', font);
		const result = await generateSubtitles(project, {
			...plain,
			exportVerseNumbers: { arabic: false }
		});
		expect(result.subtitles[0].text).toBe(hafs);
		expect(styles.overrides[clip.id]['font-family']).toBe(font);
	});

	it('ignores a QPC2 keyframe and numbers only the last fragment', async () => {
		const { project, track, styles } = await recitation();
		const first = new SubtitleClip(0, 500, 1, 2, 0, 1, 'ٱلۡحَمۡدُ لِلَّهِ', [], false, false);
		const last = new SubtitleClip(500, 1000, 1, 2, 2, 3, 'رَبِّ ٱلۡعَٰلَمِينَ', [], false, true);
		track.clips = [first, last];
		styles.setKeyframe('font-family', 0, 'QPC2', [first.id, last.id]);
		const { subtitles } = await generateSubtitles(project, plain);
		expect(subtitles.map((cue) => cue.text)).toEqual([first.text, last.text + ' ٢']);
	});

	it('keeps Warsh numbering and a local Hafs selection with its QPC2 override', async () => {
		const { project, track, clip, styles } = await recitation();
		styles.setStyle('riwayah', 'Warsh');
		styles.setStyle('font-family', 'warsh10');
		styles.overrides[clip.id] = { riwayah: 'Hafs', 'font-family': 'QPC2' };
		const repeated = new SubtitleClip(1250, 2250, 1, 2, 0, 3, hafs, [], true, true);
		track.clips.push(repeated);
		const fr = new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '');
		project.content.projectTranslation.addedTranslationEditions.push(fr);
		await project.content.videoStyle.addStylesForEdition(fr);
		for (const cue of [clip, repeated])
			cue.translations.fr = new VerseTranslation('Louange', 'reviewed');
		const options = { ...plain, includedTarget: { arabic: true, fr: true } };
		const { subtitles } = await generateSubtitles(project, options);
		expect(subtitles.map((cue) => cue.text)).toEqual([hafs + ' ٢\nLouange', warsh + ' ١\nLouange']);
		const translations = await generateSubtitles(project, {
			...plain,
			includedTarget: { fr: true }
		});
		expect(translations.subtitles.map((cue) => cue.text)).toEqual(['Louange', 'Louange']);
	});

	it('uses ordinary predefined phrases even with local QPC2 and calligraphy', async () => {
		const { project, track, styles } = await recitation();
		const clips = [
			new PredefinedSubtitleClip(0, 500, 'Basmala'),
			new PredefinedSubtitleClip(500, 1000, "Isti'adha"),
			new PredefinedSubtitleClip(1000, 1500, 'Sadaqa')
		];
		track.clips = clips;
		styles.setStyle('font-family', 'Hafs');
		styles.setStyleForClips(
			clips.map((clip) => clip.id),
			'font-family',
			'QPC2'
		);
		styles.setStyle('basmala-style', '3');
		const { subtitles } = await generateSubtitles(project, plain);
		expect(subtitles.map((cue) => cue.text)).toEqual(clips.map((clip) => clip.text));
	});

	it.each([
		['V1', 'ﭖ ﭗ ﭘ ﭙ ﭚ', '#"!'],
		['V2', 'ﱆ ﱇ ﱈ ﱉ ﱊ', 'ﭑﭒﭓ']
	] as const)(
		'still exports the requested %s glyphs',
		async (arabicTextFormat, glyphs, basmala) => {
			const { project, track, styles } = await recitation();
			track.clips.unshift(new PredefinedSubtitleClip(0, 250, 'Basmala'));
			styles.setStyle('font-family', 'Hafs');
			const { subtitles } = await generateSubtitles(project, { ...plain, arabicTextFormat });
			expect(subtitles.map((cue) => cue.text)).toEqual([basmala, glyphs]);
		}
	);

	it('uses V1 for a Tajweed export and keeps QPC2 for the project', async () => {
		const { project, clip, styles } = await recitation();
		styles.setStyle('mushaf-style', 'Tajweed');
		styles.setStyle('show-verse-number', false);
		const options = { ...plain, arabicTextFormat: 'V1' as const };

		const full = await generateSubtitles(project, options);
		const page = await generateSubtitles(project, options, { start: 0, size: 1 });
		expect(full.fileContent).toContain('\nﭖ ﭗ ﭘ ﭙ ﭚ');
		expect(page.subtitles).toEqual(full.subtitles);
		expect(clip.getText(clip.startTime, styles)).toBe('ﱆ ﱇ ﱈ ﱉ');
	});

	it.each([
		['V1', 'QPC2', '#"!', 'ﭖ ﭗ ﭘ ﭙ'],
		['V2', 'QPC1', 'ﭑﭒﭓ', 'ﱆ ﱇ ﱈ ﱉ']
	] as const)('uses %s despite a local %s font', async (arabicTextFormat, font, basmala, verse) => {
		const { project, track, clip, styles } = await recitation();
		const intro = new PredefinedSubtitleClip(0, 250, 'Basmala');
		track.clips.unshift(intro);
		styles.setStyle('font-family', 'Hafs');
		styles.setStyleForClips([intro.id, clip.id], 'font-family', font);
		const { subtitles } = await generateSubtitles(project, {
			...plain,
			arabicTextFormat,
			exportVerseNumbers: { arabic: false }
		});
		expect(subtitles.map((cue) => cue.text)).toEqual([basmala, verse]);
		expect(styles.overrides[clip.id]['font-family']).toBe(font);
	});

	it('keeps V2 word ranges and final numbering across font keyframes', async () => {
		const { project, track, styles } = await recitation();
		const first = new SubtitleClip(0, 500, 1, 2, 0, 1, 'ٱلۡحَمۡدُ لِلَّهِ', [], false, false);
		const last = new SubtitleClip(500, 1000, 1, 2, 2, 3, 'رَبِّ ٱلۡعَٰلَمِينَ', [], false, true);
		track.clips = [first, last];
		styles.setKeyframe('font-family', 0, 'Hafs', [first.id, last.id]);
		const { subtitles } = await generateSubtitles(project, { ...plain, arabicTextFormat: 'V2' });
		expect(subtitles.map((cue) => cue.text)).toEqual(['ﱆ ﱇ', 'ﱈ ﱉ ﱊ']);
	});

	it.each([
		['Minimal Quran', 'Lifta Black', 'الحَمدُ لِلَّهِ رَبِّ العالَمينَ'],
		['Indopak', 'IndoPak', 'اَلۡحَمۡدُ لِلّٰهِ رَبِّ الۡعٰلَمِيۡنَۙ']
	])('keeps the selected %s text', async (mushaf, font, expected) => {
		const { project, styles } = await recitation();
		styles.setStyle('mushaf-style', mushaf);
		styles.setStyle('font-family', font);
		const result = await generateSubtitles(project, {
			...plain,
			exportVerseNumbers: { arabic: false }
		});
		expect(result.subtitles[0].text).toBe(expected);
	});

	it('keeps speech references and their requested brackets', async () => {
		const content = await ProjectContent.getDefaultProjectContent('speech');
		const detail = new ProjectDetail('Talk', '', undefined, undefined, null, null, 'speech');
		content.timeline.getSubtitleTrack().clips = [
			new SpeechClip(0, 1000, [
				textPart('Intro'),
				quranPart({ surah: 1, verse: 2, startWord: null, endWord: null })
			])
		];
		const { subtitles } = await generateSubtitles(new Project(detail, content), {
			...plain,
			exportArabicAyahParentheses: true
		});
		expect(subtitles[0].text).toBe('Intro ﴿' + hafs + ' ٢﴾');
	});
});
