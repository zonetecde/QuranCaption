import { afterEach, expect, test, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Category, Style, StylesData } from '$lib/classes/styles';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { nativeMedia } from '$lib/render/nativeProject';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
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
			z: -1,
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
				scenes[i]
			]);
		}
	}
);

test('uses the frozen Arabic and translated word timings and interpolates overrides without an active project', () => {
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
	const styles = project.content.videoStyle;
	styles.styles.push(
		new StylesData('fr', [
			new Category({ id: 'text', styles: [new Style({ id: 'enable-wbw-highlight', value: true })] })
		])
	);
	const arabic = styles.getStylesOfTarget('arabic');
	arabic.categories[0].styles.push(
		new Style({ id: 'enable-wbw-highlight', value: true }),
		new Style({ id: 'opacity', value: 1 })
	);
	arabic.overrides[clip.id] = { opacity: 0.2 };
	arabic.setKeyframe('opacity', 100, 1, [clip.id]);
	styles
		.getStylesOfTarget('global')
		.categories[0].styles.push(new Style({ id: 'fade-duration', value: 100 }));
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
	expect(original?.styles.opacity).toBe(0.2);
	expect(original?.changes?.opacity[1]).toBeCloseTo(0.6);
});
