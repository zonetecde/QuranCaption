import { afterEach, expect, test, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import RiwayahProvider from '$lib/services/quran/RiwayahProvider';
import QPC from '$lib/services/styles/FontProvider';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { nativeMedia } from '$lib/render/nativeProject';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { Translation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

afterEach(() => {
	vi.useRealTimers();
	globalState.currentProject = null;
});

/**
 * Prépare deux plans contigus avec les résolveurs de style de l'application.
 * @param {string} mode Mode de superposition.
 * @param {boolean} enabled Visibilité de la superposition.
 * @param {string} pair Paire décorative, vide pour la valeur par défaut.
 * @returns {void}
 */
function setup(mode: string, enabled = true, pair = ''): void {
	const track = new SubtitleTrack();
	track.clips = [
		new SubtitleClip(0, 150, 1, 1, 0, 0, 'بسم', [], false, false, {}),
		new SubtitleClip(150, 300, 1, 2, 0, 0, 'الحمد', [], false, false, {})
	];
	const project = new Project(
		new ProjectDetail('Native captions', ''),
		new ProjectContent(
			new Timeline([
				new AssetTrack(TrackType.Video),
				new AssetTrack(TrackType.Audio),
				track,
				new CustomTextTrack()
			])
		)
	);
	const arabic = new StylesData('arabic', [
		new Category({
			id: 'text',
			styles: [
				new Style({ id: 'font-family', value: 'Hafs' }),
				new Style({ id: 'font-size', value: 96 }),
				new Style({ id: 'max-line', value: 2 }),
				new Style({ id: 'max-height', value: 245 }),
				new Style({ id: 'show-decorative-brackets', value: true }),
				new Style({ id: 'decorative-brackets-font-family', value: pair })
			]
		})
	]);
	arabic.overrides[track.clips[1].id] = { 'max-line': 1 };
	project.content.videoStyle.styles.push(
		arabic,
		new StylesData('global', [
			new Category({
				id: 'video',
				styles: [
					new Style({ id: 'video-dimension', value: { width: 1280, height: 720 } }),
					new Style({ id: 'overlay-enable', value: enabled }),
					new Style({ id: 'overlay-color', value: '#ff0000' }),
					new Style({ id: 'overlay-opacity', value: 0.5 }),
					new Style({ id: 'overlay-blur', value: 5 }),
					new Style({ id: 'background-overlay-mode', value: mode }),
					new Style({ id: 'background-overlay-fade-intensity', value: 0.75 }),
					new Style({ id: 'background-overlay-fade-coverage', value: 0.625 })
				]
			})
		])
	);
	globalState.currentProject = project;
}

test.each([
	'uniform',
	'fade-up',
	'fade-left',
	'fade-four-corners',
	'fade-four-sides',
	'fade-vignette'
])('passes the %s overlay, color and blur to preview and export', (mode) => {
	setup(mode);
	for (const [scene] of [
		nativeCaptions(globalState.currentProject!, 30, [100, 120]),
		nativeCaptions(globalState.currentProject!, 60)
	]) {
		expect(scene.rows.find((row) => row.id === 'global')).toMatchObject({
			z: 0,
			styles: {
				'overlay-enable': 1,
				'overlay-color': '#ff0000',
				'overlay-opacity': 0.5,
				'overlay-blur': 5,
				'background-overlay-mode': mode,
				'background-overlay-fade-intensity': 0.75,
				'background-overlay-fade-coverage': 0.625
			}
		});
	}
});

test('isolates repeated styles from local overrides, temporary previews and later edits', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const last = new SubtitleClip(300, 450, 1, 3, 0, 0, 'الرحمن', [], false, false, {});
	globalState.getSubtitleTrack.clips.push(last);
	const scenes = nativeCaptions(project);
	const rows = scenes.slice(0, 3).map((scene) => scene.rows.find((row) => row.id === 'arabic')!);
	expect(rows.map((row) => row.styles['max-line'])).toEqual([2, 1, 2]);
	rows[0].styles['max-line'] = 7;
	expect(rows[2].styles['max-line']).toBe(2);
	const temporary = nativeCaptions(project, 30, undefined, undefined, (style, clip) =>
		style.id === 'max-line' && clip === last.id ? 4 : undefined
	);
	expect(temporary[2].rows.find((row) => row.id === 'arabic')?.styles['max-line']).toBe(4);
	project.content.videoStyle.getStylesOfTarget('arabic').setStyle('max-line', 5);
	const [preview] = nativeCaptions(project, 30, [320, 340]);
	expect(preview.rows.find((row) => row.id === 'arabic')?.styles['max-line']).toBe(5);
	expect(rows[2].styles['max-line']).toBe(2);
});

test('keeps the previous surah in a gap starting at a zero-length subtitle', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const track = globalState.getSubtitleTrack;
	track.clips[1] = new SubtitleClip(150, 150, 2, 1, 0, 0, 'الم', [], false, false, {});
	project.content.videoStyle
		.getStylesOfTarget('global')
		.categories[0].styles.push(
			new Style({ id: 'show-surah-name', value: true }),
			new Style({ id: 'surah-name-always-show', value: true }),
			new Style({ id: 'surah-name-format', value: '<number>' })
		);
	const [gap] = nativeCaptions(project, 30, [150, 200]);
	expect(gap.rows.find((row) => row.id === 'surah-name')?.runs[0].text).toBe('1');
});

test('shares the exact NTSC clock across playback, caption windows and full export', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	globalState.currentProject = null;
	Object.defineProperty(project, 'projectEditorState', {
		get() {
			throw new Error('Scene preparation must not consult the editor');
		}
	});
	const rate = { fps: 30000, fpsDenominator: 1001 };
	expect(nativeMedia(project, 29.97)).toMatchObject(rate);
	const [scene] = nativeCaptions(project, 29.97, [100, 120]);
	expect(scene).toMatchObject(rate);
	expect(scene).toEqual(nativeCaptions(project, 29.97)[0]);
});

test('disables the overlay even if the project retains a blur radius', () => {
	setup('uniform', false);
	expect(
		nativeCaptions(globalState.currentProject!)[0].rows.find((row) => row.id === 'global')?.styles
	).toMatchObject({
		'overlay-enable': 0,
		'overlay-blur': 5
	});
});

test.each([
	['NO', 'O', 'N'],
	['', 'M', 'L']
])(
	'exports the correct timed runs and %s glyphs with browser timers suspended',
	(pair, right, left) => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		setup('uniform', true, pair);
		const scenes = nativeCaptions(globalState.currentProject!, 60);
		for (const [i, text] of ['بسم', 'الحمد'].entries()) {
			const start = 150 * i;
			expect(scenes[i]).toMatchObject({
				start,
				end: start + 150,
				fps: 60,
				size: [1920, 1080],
				output: [1280, 720]
			});
			const arabic = scenes[i].rows.find((row) => row.id === 'arabic');
			expect(arabic).toMatchObject({
				ranges: [[start, start + 150]],
				styles: { 'font-size': 96, 'max-height': 245, 'max-line': 2 - i },
				runs: [
					{ text: right, font: 'QPC2BSML' },
					{ text, font: 'Hafs' },
					{ text: left, font: 'QPC2BSML' }
				]
			});
			expect(nativeCaptions(globalState.currentProject!, 60, [start, start + 1])).toEqual([
				// Le premier intervalle de chaque page transporte le décor commun de l'export.
				{ ...scenes[i], environment: scenes[0].environment }
			]);
		}
	}
);

test('projects long animations as sparse keys at any frame rate and cuts only on discrete changes', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const track = project.content.timeline.getSubtitleTrack();
	track.clips = [new SubtitleClip(0, 62000, 1, 1, 0, 0, 'بسم', [], false, false, {})];
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.categories[0].styles.push(
		new Style({ id: 'text-color', value: '#ffffff', valueType: 'color' }),
		new Style({ id: 'opacity', value: 1 })
	);
	styles.setKeyframe('opacity', 1000, 0);
	styles.setKeyframe('opacity', 61000, 1);
	styles.setKeyframe('text-color', 1000, '#ff0000');
	styles.setKeyframe('text-color', 61000, '#0000ff');
	styles.setKeyframe('show-decorative-brackets', 0, true);
	styles.setKeyframe('show-decorative-brackets', 30000, false);
	const scenes = nativeCaptions(project, 60);
	expect(scenes.map((scene) => scene.start)).toEqual([0, 30000, 62000]);
	const rows = scenes.map((scene) => scene.rows.find((row) => row.id === 'arabic'));
	expect(rows[0]?.runs).toHaveLength(3);
	expect(rows[1]?.runs).toHaveLength(1);
	expect(rows[0]?.curves).toEqual({
		opacity: [
			[1000, 0],
			[61000, 1]
		],
		'text-color': [
			[1000, '#ff0000'],
			[61000, '#0000ff']
		]
	});
	expect(nativeCaptions(project, 24, [50000, 51000])[0].rows).toEqual(scenes[1].rows);
});

test('keeps custom text and composite curves scoped to the clip with independent fades', async () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const category = VideoStyleFactory.createCustomCategory();
	const track = project.content.timeline.getCustomClipTrack()!;
	const clip = track.addCustomClip(category, 25, 125);
	const position = category.getStyle('vertical-position')!;
	position.setKeyframe(25, -50);
	position.setKeyframe(125, 50);
	clip.adjustments = { fadeIn: 15, fadeOut: 20, fadeOutCurve: -100 };
	const color = (category.getCompositeStyle()!.value as Style[]).find(
		(s) => s.id === 'text-color'
	)!;
	color.setKeyframe(25, '#000000');
	color.setKeyframe(125, '#ffffff');
	const rows = nativeCaptions(project).flatMap((scene) =>
		scene.rows.filter((row) => row.id === 'custom:' + clip.id)
	);
	expect(rows).toHaveLength(1);
	expect(rows[0]).toMatchObject({
		ranges: [[25, 125]],
		fades: { fadeIn: 15, fadeOut: 20, fadeInCurve: 0, fadeOutCurve: -100 },
		curves: {
			'vertical-position': [
				[25, -50],
				[125, 50]
			],
			'text-color': [
				[25, '#000000'],
				[125, '#ffffff']
			]
		}
	});
});

test('clips decoration curves to adjacent keys and keeps explicit CSS overrides', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const global = project.content.videoStyle.getStylesOfTarget('global');
	global.categories[0].styles.push(
		new Style({ id: 'show-ayah-container', value: true }),
		new Style({ id: 'ayah-container-image', value: 'frame.png' }),
		new Style({ id: 'always-show', value: true }),
		new Style({ id: 'ayah-container-width', value: 60 }),
		new Style({ id: 'overlay-custom-css', value: 'opacity: 0.25' })
	);
	for (const t of [0, 100, 200, 300]) {
		global.setKeyframe('ayah-container-width', t, 60 + t / 10);
		global.setKeyframe('overlay-opacity', t, t / 300);
	}
	const [scene] = nativeCaptions(project, 30, [175, 180]);
	expect(scene.rows.find((row) => row.id === 'ayah-container')?.curves?.['box-width']).toEqual([
		[100, 70],
		[200, 80],
		[300, 90]
	]);
	const overlay = scene.rows.find((row) => row.id === 'global')!;
	expect(overlay.styles['overlay-opacity']).toBe(0.25);
	expect(overlay.curves?.['overlay-opacity']).toBeUndefined();
});

test.each(['Hafs', 'Warsh'])(
	'keeps %s and translated words synchronized across a missing timing',
	async (reading) => {
		setup('uniform');
		const project = globalState.currentProject!;
		const clip = new SubtitleClip(0, 3000, 1, 2, 1, 3, 'لله رب العالمين', [], false, true);
		clip.needsWbwTimestampReview = true;
		clip.wordLinks = [2];
		clip.alignmentMetadata = {
			source: 'import',
			segment: 1,
			refFrom: '1:2:2',
			refTo: '1:2:4',
			matchedText: clip.text,
			timeFrom: 0,
			timeTo: 3,
			words: [
				{ location: '1:2:2', start: 0, end: 1 },
				{ location: '1:2:4', start: 2, end: 3 }
			]
		};
		const en = new VerseTranslation('Allah Lord worlds', 'reviewed');
		for (const i of [0, 1, 2]) en.setWbwRange(i, i, i);
		clip.translations.en = en;
		project.content.timeline.getRecitationTrack().clips = [clip];
		const editions = project.content.projectTranslation.addedTranslationEditions;
		editions.push(new Edition('en', 'en', '', 'en', 'ltr', '', '', '', ''));
		const video = await VideoStyle.getDefaultVideoStyle(editions);
		project.content.videoStyle = video;
		const arabic = video.getStylesOfTarget('arabic');
		arabic.setStyle('font-family', 'Hafs');
		arabic.setStyle('riwayah', reading);
		for (const styles of [arabic, video.getStylesOfTarget('en')]) {
			styles.setStyle('show-verse-number', false);
			styles.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
		}
		const slice = vi.spyOn(RiwayahProvider, 'getVerseSlice').mockReturnValue({
			text: clip.text,
			words: clip.text.split(' '),
			sourceWordIndexes: [[1], [2], [3]],
			suffix: '',
			targetAyahs: [1],
			relation: 'mapped'
		});
		try {
			const [scene] = nativeCaptions(project);
			for (const [id, expected] of [
				['arabic', ['لله', 'العالمين']],
				['en', ['Allah', 'worlds']]
			] as const) {
				const row = scene.rows.find((r) => r.id === id)!;
				expect(row.times).toEqual([
					[0, 1000],
					[2000, 3000]
				]);
				expect(row.runs.filter((r) => r.words?.length).map((r) => [r.text, r.words])).toEqual([
					[expected[0], [0]],
					[expected[1], [1]]
				]);
				expect(row.links).toBeUndefined();
			}
		} finally {
			slice.mockRestore();
		}
	}
);

test('uses the frozen Arabic and translated word timings and interpolates overrides without an active project', async () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const clip = globalState.getSubtitleTrack.clips[0] as SubtitleClip;
	clip.alignmentMetadata = {
		source: 'import',
		segment: 1,
		refFrom: '1:1:1',
		refTo: '1:1:1',
		matchedText: clip.text,
		timeFrom: 0,
		timeTo: 0.15,
		words: [{ location: '1:1:1', start: 0.01, end: 0.12 }]
	};
	const fr = new VerseTranslation('Au nom', 'reviewed');
	fr.setWbwRange(0, 0, 1);
	clip.translations.fr = fr;
	project.content.projectTranslation.addedTranslationEditions.push(
		new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
	);
	project.content.videoStyle = await VideoStyle.getDefaultVideoStyle(
		project.content.projectTranslation.addedTranslationEditions
	);
	const styles = project.content.videoStyle;
	styles.getStylesOfTarget('fr').setStyle('show-verse-number', false);
	styles.getStylesOfTarget('fr').setStyle('wbw-enable', true);
	styles
		.getStylesOfTarget('fr')
		.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	const arabic = styles.getStylesOfTarget('arabic');
	arabic.setStyle('font-family', 'Hafs');
	arabic.setStyle('wbw-enable', true);
	arabic.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	arabic.overrides[clip.id] = { opacity: 0.2 };
	arabic.setKeyframe('opacity', 0, 0.2, [clip.id]);
	arabic.setKeyframe('opacity', 100, 1, [clip.id]);
	arabic.setStyle('animation-0', JSON.stringify({ variant: 0, duration: 750 }));
	initializeClassRegistry();
	const snapshot = decodeProject(JSON.parse(JSON.stringify(encodeProject(project.clone()))));
	const [preview] = nativeCaptions(project, 20, [0, 80]);
	fr.text = 'changed';
	clip.alignmentMetadata.words[0].end = 0.15;
	globalState.currentProject = null;
	const [exported] = nativeCaptions(snapshot, 20);
	expect(exported).toEqual(preview);
	const translation = exported.rows.find((row) => row.id === 'fr');
	expect(translation?.times).toEqual([[10, 120]]);
	expect(translation?.runs.filter((run) => run.words?.includes(0)).map((run) => run.text)).toEqual([
		'Au',
		'nom'
	]);
	const original = exported.rows.find((row) => row.id === 'arabic');
	expect(original?.times).toEqual([[10, 120]]);
	expect(original?.styles['animation-0']).toBe(JSON.stringify({ variant: 0, duration: 750 }));
	expect(original?.styles.opacity).toBe(0.2);
	expect(original?.curves?.opacity).toEqual([
		[0, 0.2],
		[100, 1]
	]);
});

test.each([
	['Basmala', 'basmala', 'Basmalah'],
	["Isti'adha", 'istiadha', 'Elgharib-istieadha']
] as const)(
	'combines %s scale with the block transform only on the matching clip',
	(kind, prefix, font) => {
		setup('uniform');
		const project = globalState.currentProject!;
		const clips = project.content.timeline.getSubtitleTrack().clips;
		clips[0] = new PredefinedSubtitleClip(0, 150, kind);
		const styles = project.content.videoStyle.getStylesOfTarget('arabic');
		styles.categories[0].styles.push(
			new Style({ id: prefix + '-style', value: 'A' }),
			new Style({ id: prefix + '-scale', value: 125 }),
			new Style({ id: 'scale', value: 80 }),
			new Style({ id: 'letter-spacing', value: 2 })
		);
		const rows = nativeCaptions(project, 60).map(
			(scene) => scene.rows.find((r) => r.id === 'arabic')!
		);
		expect(rows[0].runs).toContainEqual({ text: 'A', font });
		expect(rows[0].styles).toMatchObject({ scale: 80 * 1.25, 'letter-spacing': 0 });
		expect(rows[1].styles).toMatchObject({ scale: 80, 'letter-spacing': 2 });
		styles.setKeyframe('scale', 0, 80);
		styles.setKeyframe('scale', 150, 100);
		const [scene] = nativeCaptions(project, 60);
		expect(scene.rows.find((row) => row.id === 'arabic')).toMatchObject({
			styles: { 'symbol-scale': 125 },
			curves: {
				scale: [
					[0, 80],
					[150, 100]
				]
			}
		});
	}
);

test.each(['Uthmani', 'Tajweed'])(
	'keeps %s verse pages and merge timing independent of the translation without loading browser fonts',
	(mushaf) => {
		setup('uniform');
		const project = globalState.currentProject!;
		const clips = project.content.timeline.getSubtitleTrack().clips as SubtitleClip[];
		const styles = project.content.videoStyle.getStylesOfTarget('arabic');
		styles.setStyle('font-family', 'QPC2');
		styles.categories[0].styles.push(
			new Style({ id: 'mushaf-style', value: mushaf }),
			new Style({ id: 'show-verse-number', value: true }),
			new Style({ id: 'verse-number-new-line', value: true })
		);
		project.content.projectTranslation.addedTranslationEditions.push(
			new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
		);
		project.content.videoStyle.styles.push(new StylesData('fr'));
		for (const [i, clip] of clips.entries()) {
			clip.setVisualMerge('test', 'arabic');
			clip.isLastWordsOfVerse = true;
			clip.translations.fr = new VerseTranslation(['Au nom', 'Louange'][i], 'reviewed');
		}
		const { qpc2Glyphs, verseMappingV2 } = QPC;
		try {
			QPC.qpc2Glyphs = { '1:1:1': 'a', '1:1:2': 'b', '1:2:1': 'c', '1:2:2': 'd' };
			QPC.verseMappingV2 = { '1:1': 'QPC2_p001', '1:2': 'QPC2_p002' };
			const pending = [...QPC.fontLoadPromises.keys()];
			const scenes = nativeCaptions(project, 60);
			expect(scenes.map((scene) => scene.start)).toEqual([0, 150, 300]);
			expect(scenes[2].rows.some((r) => r.id === 'arabic' || r.id === 'fr')).toBe(false);
			for (const [i, scene] of scenes.slice(0, 2).entries()) {
				const ar = scene.rows.find((r) => r.id === 'arabic')!;
				expect(ar.ranges).toEqual([[0, 300]]);
				expect(ar.runs.filter((run) => run.verse).map((run) => [run.text, run.font])).toEqual(
					[1, 2].map((n) => [
						n === 1 ? '\nb' : '\nd',
						(mushaf === 'Tajweed' ? 'p' + n + '-v4, ' : '') + 'QPC2_p00' + n
					])
				);
				expect(
					scene.rows
						.find((r) => r.id === 'fr')
						?.runs.map((r) => r.text)
						.join('')
				).toBe(['Au nom', 'Louange'][i]);
			}
			styles.categories[0].styles.push(
				new Style({ id: 'verse-number-style', value: 'Alkalami' }),
				new Style({ id: 'verse-number-use-text-color', value: true })
			);
			const [frame] = nativeCaptions(project, 60);
			const markers = frame.rows
				.find((row) => row.id === 'arabic')!
				.runs.filter((run) => run.verse);
			expect(markers.map(({ font, text }) => [font, text])).toEqual([
				['qc-markers', '\n\ue000'],
				['qc-markers', '\n\ue001']
			]);
			expect([...QPC.fontLoadPromises.keys()]).toEqual(pending);
		} finally {
			QPC.qpc2Glyphs = qpc2Glyphs;
			QPC.verseMappingV2 = verseMappingV2;
		}
	}
);

test('uses the clip reading and translated verse range without leaking them to the next subtitle', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const first = project.content.timeline.getSubtitleTrack().clips[0] as SubtitleClip;
	const video = project.content.videoStyle;
	const arabic = video.getStylesOfTarget('arabic');
	arabic.categories[0].styles.push(new Style({ id: 'riwayah', value: 'Hafs' }));
	arabic.overrides[first.id] = { riwayah: 'Warsh' };
	first.translations.fr = new VerseTranslation('Louange', 'reviewed');
	project.content.projectTranslation.addedTranslationEditions.push(
		new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
	);
	video.styles.push(
		new StylesData('fr', [
			new Category({
				id: 'verse-number',
				styles: [
					new Style({ id: 'show-verse-number', value: true }),
					new Style({ id: 'verse-number-position', value: 'before' }),
					new Style({ id: 'verse-number-format', value: '<number>. ' })
				]
			})
		])
	);
	const slice = vi.spyOn(RiwayahProvider, 'getVerseSlice').mockReturnValue({
		text: 'نص',
		words: ['نص'],
		sourceWordIndexes: [[0]],
		suffix: '',
		targetAyahs: [1, 2],
		relation: 'mapped'
	});
	const number = vi.spyOn(RiwayahProvider, 'getTranslationVerseNumber').mockReturnValue('1-2');
	try {
		const [a, b] = nativeCaptions(project, 60);
		expect(a.rows.find((r) => r.id === 'arabic')?.runs[1]).toMatchObject({
			text: 'نص',
			font: 'warsh10'
		});
		expect(a.rows.find((r) => r.id === 'fr')?.runs[0]).toMatchObject({
			text: '1-2. ',
			verse: true
		});
		expect(b.rows.find((r) => r.id === 'arabic')?.runs[1]).toMatchObject({
			text: 'الحمد',
			font: 'Hafs'
		});
		expect(b.rows.some((r) => r.id === 'fr')).toBe(false);
	} finally {
		slice.mockRestore();
		number.mockRestore();
	}
});

test('keeps split ayahs separate on rewind and isolates hover from saved styles', async () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const track = globalState.getSubtitleTrack;
	track.clips = [0, 1, 0, 1].map(
		(word, i) =>
			new SubtitleClip(
				i * 500,
				(i + 1) * 500,
				1,
				1,
				word,
				word,
				word ? 'الله' : 'بسم',
				[],
				false,
				false,
				{}
			)
	);
	project.content.videoStyle = await VideoStyle.getDefaultVideoStyle([]);
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	arabic.setStyle('font-family', 'Hafs');
	const loop = JSON.stringify({ variant: 2, sync: 'ayah' });
	arabic.setStyle('animation-2', loop);
	const rows = nativeCaptions(project)
		.slice(0, 4)
		.map((c) => c.rows.find((r) => r.id === 'arabic')!);
	expect(rows.map((r) => r.ayah)).toEqual([
		[0, 1000],
		[0, 1000],
		[1000, 2000],
		[1000, 2000]
	]);
	const [preview] = nativeCaptions(project, 30, [1200, 1300], undefined, (style) =>
		style.id === 'animation-2' ? JSON.stringify({ variant: 4 }) : undefined
	);
	const layer = preview.rows.find((r) => r.id === 'arabic')!;
	expect(layer.ayah).toEqual([1000, 2000]);
	expect(layer.styles['preview-motion']).toBe(2);
	expect(arabic.findStyle('animation-2')?.value).toBe(loop);
	expect(nativeCaptions(project)[2].rows.find((r) => r.id === 'arabic')).toEqual(rows[2]);
});

test('projects real word alignment for an animated marker independently of WBW styling', async () => {
	setup('uniform');
	const project = globalState.currentProject!;
	project.content.videoStyle = await VideoStyle.getDefaultVideoStyle([]);
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	arabic.setStyle('font-family', 'Hafs');
	arabic.setStyle('wbw-enable', false);
	arabic.setStyle('animation-3', JSON.stringify({ variant: 7, sync: 'word' }));
	const clip = globalState.getSubtitleTrack.clips[0] as SubtitleClip;
	clip.alignmentMetadata = {
		source: 'import',
		segment: 1,
		refFrom: '1:1:1',
		refTo: '1:1:1',
		matchedText: clip.text,
		timeFrom: 0,
		timeTo: 0.15,
		words: [{ location: '1:1:1', start: 0.01, end: 0.12 }]
	};
	const [first, second] = nativeCaptions(project);
	expect(first.rows.find((r) => r.id === 'arabic')?.times).toEqual([[10, 120]]);
	expect(second.rows.find((r) => r.id === 'arabic')?.times).toBeUndefined();
});

test('keeps untimed translation words selectable and exports their formatting without editing metadata', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const clip = globalState.getSubtitleTrack.clips[0] as SubtitleClip;
	project.content.projectTranslation.addedTranslationEditions.push(
		new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
	);
	project.content.videoStyle.styles.push(new StylesData('fr'));
	const tr = new Translation('Un— mot', 'reviewed');
	clip.translations.fr = tr;
	tr.inlineStyleRuns = [
		{
			startWordIndex: 1,
			endWordIndex: 1,
			bold: true,
			italic: false,
			underline: false,
			color: '#ff5252'
		}
	];
	const preview = nativeCaptions(project, 30, undefined, undefined, undefined, true)[0].rows.find(
		(r) => r.id === 'fr'
	)!;
	const exported = nativeCaptions(project)[0].rows.find((r) => r.id === 'fr')!;
	expect(preview.runs[1].edit).toBe(JSON.stringify([clip.id, 'fr', '', 1]));
	expect(exported.runs[1]).toMatchObject({ text: 'mot', bold: true, color: '#ff5252' });
	expect(exported.runs.map((r) => r.text).join('')).toBe('Un—mot');
	expect(exported.runs).toEqual(preview.runs.map(({ edit: _edit, ...run }) => run));
});

test('projects overlapping source and edition ranges identically for preview and export', () => {
	setup('uniform');
	const project = globalState.currentProject!;
	const track = project.content.timeline.getRecitationTrack();
	const clips = track.clips as SubtitleClip[];
	clips.push(new SubtitleClip(300, 450, 1, 3, 0, 0, 'الرحمن', [], false, true, {}));
	for (const id of ['fr', 'en']) {
		project.content.projectTranslation.addedTranslationEditions.push(
			new Edition(id, id, id, id, 'ltr', '', '', '', '')
		);
		project.content.videoStyle.styles.push(new StylesData(id));
		for (const [i, clip] of clips.entries()) {
			clip.isLastWordsOfVerse = true;
			clip.translations[id] = new VerseTranslation(id + i, 'reviewed');
		}
	}
	track.applyVisualMerge(clips.slice(0, 2), 'arabic');
	track.applyVisualMerge(clips.slice(1), 'fr');
	const [first, scene] = nativeCaptions(project, 60);
	expect(nativeCaptions(project, 60, [170, 171])).toEqual([
		{ ...scene, environment: first.environment }
	]);
	for (const [id, start, end] of [
		['arabic', 0, 300],
		['fr', 150, 450],
		['en', 150, 300]
	] as const)
		expect(scene.rows.find((row) => row.id === id)?.ranges).toEqual([[start, end]]);
	expect(
		scene.rows
			.find((row) => row.id === 'fr')
			?.runs.map((r) => r.text)
			.join('')
	).toContain('fr2');
});
