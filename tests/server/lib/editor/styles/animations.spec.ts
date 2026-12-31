import QPC from '$lib/services/styles/FontProvider';
import { maddIntervals, calculateMadd } from '$lib/services/segmentation/madd';
import * as operations from '$lib/services/segmentation/operation';
import { globalState } from '$lib/runes/globalState.svelte';
import { getTimelineAnimationClips } from '$lib/components/projectEditor/timeline/track/timelineCustomClip';
import {
	cameraDefaults,
	editFreeCamera,
	freeFields,
	cameraPreset,
	environmentDefaults,
	environments,
	nativeEnvironment,
	cameraKinds,
	readCamera,
	readEnvironment
} from '$lib/core/cameraMotion';
import { recitationScreenId, screenDefaults, validScreen } from '$lib/core/screenEffects';
import { cameraPatch, cameraTargets } from '$lib/services/styles/OverlayLayerService';
import { nativeMedia } from '$lib/render/nativeProject';
import type { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import {
	wordGesture,
	wordEditor,
	paintWords,
	readWord,
	resetWords,
	wordParts
} from '$lib/editor/styles/wordStyles.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import {
	listCaptionRuns,
	nativeCaptions,
	nativePilot,
	resolveWordGuides
} from '$lib/render/nativeCaptions';
import { Quran, Verse, type Surah } from '$lib/classes/quran/Quran';
import { RiwayahProvider } from '$lib/services/quran/RiwayahProvider';
import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';
import { CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import { beforeAll, expect, it, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import cases from '../../../../fixtures/animation-timing.json';
import { animationInterval, resizeAnimation } from '$lib/editor/styles/animationTiming';
import {
	animationKeys,
	subtitleEchoes,
	validAnimation,
	parseAnimation,
	type Animation
} from '$lib/classes/styles/definitions/animations';
import { readStyles, saveStyles } from '$lib/classes/styles/styleDocument';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import type { EffectScope } from '$lib/editor/styles/styleEffects';
import {
	cameraMappingGaps,
	hasDiscontinuousMapping
} from '$lib/components/projectEditor/tabs/styleEditor/styleDependencies';
import {
	animationName,
	animationEasing,
	animationFields,
	animationSlots,
	animationScope,
	cameraScene,
	changeCamera,
	applyAnimation,
	updateAnimation,
	applyCombination,
	combinationName,
	cumulativeReading,
	cameraCombinations,
	orientCombination,
	combinationPatch,
	combinations,
	defaultAnimation,
	getAnimation,
	inheritAnimation,
	saveCombination,
	wordEffectTiming,
	variantCount
} from '$lib/editor/styles/animations';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { locales } from '$lib/i18n/i18n-util';
import { setLocale } from '$lib/i18n/i18n-svelte';
import tutorial from '../../../../fixtures/projects/1774428451900961.json';

beforeAll(() => initializeClassRegistry());

/** @returns {EffectScope} Fresh project with aligned verses and a translation. */
function target(): EffectScope {
	const project = decodeProject(tutorial);
	const layer = 'arabic';
	return { project, layer, clips: [], styles: project.content.videoStyle.getStylesOfTarget(layer) };
}

it('retains independent animation curves after reopening and preparing a native scene', () => {
	const scope = target();
	const keys = [
		{ time: 500, value: 0.25 },
		{ time: 1500, value: 1.5 }
	];
	applyAnimation(scope, 2, { variant: 10, parameters: { intensity: keys } });
	applyAnimation(scope, 13, { variant: 2 });
	changeCamera(scope, {}, { key: 'strength', keys });
	changeCamera(scope, { tilt: 15 });
	scope.project.projectEditorState.timeline.cursorPosition = 1000;
	changeCamera(scope, { strength: 80 });
	const copy = decodeProject(encodeProject(scope.project));
	const row = nativeCaptions(copy, 30, [1000, 1100])[0].rows.find((r) => r.id === 'arabic')!;
	expect(parseAnimation(row.styles['animation-2'])?.parameters?.intensity).toEqual(keys);
	expect(parseAnimation(row.styles['animation-13'])?.parameters?.strength).toEqual([
		keys[0],
		{ time: 1000, value: 80 },
		keys[1]
	]);
	expect(
		validAnimation(
			'animation-2',
			JSON.stringify({
				variant: 10,
				parameters: { intensity: [...keys].reverse() }
			})
		)
	).toBe(false);
});

it('uses a continuous word sweep only for Progressive Ink on both edges', () => {
	const scope = target();
	for (const family of [0, 1]) {
		const ink = defaultAnimation(family, 31);
		expect(ink.unit).toBe('word');
		expect(animationFields(scope, family, { ...ink, stagger: 0.11 }).stagger).toBe(false);
		expect(animationEasing(family, ink)).toBe('linear');
		expect(animationEasing(family, { ...ink, easing: 'easeIn' })).toBe('easeIn');
		for (const variant of [26, 27, 28, 29, 30]) {
			const other = defaultAnimation(family, variant);
			expect(animationFields(scope, family, other).stagger).toBe(true);
			expect(animationEasing(family, other)).toBe('easeOut');
		}
	}
});

it('names slides by their direction of travel for existing entry and exit variants', () => {
	loadLocale('en');
	setLocale('en');
	const slides = [1, 2, 3, 4];
	expect(slides.map((v) => animationName(0, v))).toEqual([
		'Slide Left',
		'Slide Right',
		'Slide Up',
		'Slide Down'
	]);
	expect(slides.map((v) => animationName(1, v))).toEqual([
		'Slide Right',
		'Slide Left',
		'Slide Down',
		'Slide Up'
	]);
});

it.each(locales)(
	'resolves all 218 labels, both directions and all combinations in %s',
	(locale) => {
		loadLocale(locale);
		setLocale(locale);
		let count = 0;
		for (const family of animationKeys.keys()) {
			for (let variant = 0; variant < variantCount(family); variant++) {
				expect(animationName(family, variant).trim()).toBeTruthy();
				const animation = defaultAnimation(family, variant);
				if (family < 2) expect(animation.duration).toBe(1000);
				expect(parseAnimation(JSON.stringify(animation))).toEqual(animation);
				if (animation.design)
					expect(validAnimation('animation-' + family, JSON.stringify(animation))).toBe(true);
				if (family !== 1) count++;
			}
		}
		expect(count).toBe(218);
		for (const index of combinations.keys()) expect(combinationName(index).trim()).toBeTruthy();
	}
);

it('keeps Madd on Arabic recitation when a preset targets several layers', () => {
	const scope = target();
	const edition = scope.project.content.projectTranslation.addedTranslationEditions[0];
	const translation = animationScope(scope.project, edition.name);
	const combo = { animations: { 11: defaultAnimation(11, 20) }, look: {} };
	expect(combinationPatch(scope, combo, true)['animation-11']).toBeTruthy();
	expect(combinationPatch(translation, combo, true)['animation-11']).toBeUndefined();
});

it('saves the Madd Stretch end mode and duration for each selection', () => {
	const scope = target();
	const clips = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const local = { ...scope, clips: [clips[0]] };
	const initial = defaultAnimation(11, 20);
	applyAnimation(scope, 11, initial);
	for (const maddEnd of ['shrink', 'next', 'keep'] as const) {
		const settings = { ...initial, maddEnd, maddReturn: 650, maddFixed: maddEnd === 'keep' };
		updateAnimation(local, 11, settings);
		const project = decodeProject(encodeProject(scope.project));
		expect(getAnimation({ ...animationScope(project, 'arabic'), clips: local.clips }, 11)).toEqual(
			settings
		);
		expect(getAnimation({ ...scope, clips }, 11) === null).toBe(maddEnd !== 'keep');
	}
	expect(validAnimation('animation-11', '{"variant":20,"maddEnd":"unknown"}')).toBe(false);
	expect(validAnimation('animation-11', '{"variant":20,"maddReturn":-1}')).toBe(false);
	expect(validAnimation('animation-11', '{"variant":20,"maddFixed":1}')).toBe(false);
});

it.each(['QPC1', 'QPC2'])('keeps %s except on words with an active madd', (font) => {
	const scope = target();
	const clip = scope.project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	const text = clip.text;
	const page = font + '_p001';
	const words = ['ﭯ', 'ﭰ', 'ﭱ', 'ﭲ'];
	const lookup = vi.spyOn(QPC, 'getFontNameForVerse').mockReturnValue(page);
	const parts = vi.spyOn(clip, 'getArabicRenderParts').mockReturnValue({
		text: words.join(' '),
		words,
		suffix: '',
		suffixFontFamily: null
	});
	try {
		scope.styles!.setStyle('font-family', font);
		clip.madd = {
			key: 'saved',
			intervals: [
				{ word: 2, letter: 5, start: 100, end: 300 },
				{ word: 3, letter: 5, start: 400, end: 1100 }
			]
		};
		for (const enabled of [true, false]) {
			updateAnimation(scope, 11, { ...defaultAnimation(11, 20), enabled, maddMin: 500 });
			const runs = nativeCaptions(scope.project, 30, [1000, 1100])[0]
				.rows.find((r) => r.id === 'arabic')!
				.runs.filter((r) => r.text.trim());
			expect(runs.slice(0, 3).map((r) => r.font)).toEqual([page, page, page]);
			expect(runs[3]).toMatchObject(
				enabled ? { font: 'Hafs', text: text.split(' ')[3] } : { font: page, text: words[3] }
			);
			expect(clip.text).toBe(text);
			expect(scope.styles!.getEffectiveValue('font-family')).toBe(font);
		}
	} finally {
		lookup.mockRestore();
		parts.mockRestore();
	}
});

it('uses the timed alif after a silent candidate and preserves the phoneme fallback', () => {
	const source = { word: 'بَاـبَاب', location: '1:1:1', start: 0, end: 3 };
	expect(maddIntervals({ ...source, vowels: [['ا', 1, 2, 6]] }, 0, 0, 3000)).toEqual([
		{ word: 0, letter: 3, start: 1000, end: 2000 }
	]);
	expect(maddIntervals({ ...source, vowels: [['ا', 1, 2, 50]] }, 0, 0, 3000)[0].letter).toBe(1);
});

it('distinguishes a timed long ya from a glide with sukun', () => {
	const source = { location: '67:27:4', word: 'سِيٓـَٔتْ', start: 0, end: 2 };
	expect(maddIntervals({ ...source, vowels: [['ۦ', 0.1, 1.8, 2]] }, 0, 0, 2000)).toEqual([
		{ word: 0, letter: 2, start: 100, end: 1800 }
	]);
	expect(
		maddIntervals(
			{ ...source, location: '66:11:14', word: 'بَيْتًۭا', vowels: [['ۦ', 0.1, 0.34, 2]] },
			0,
			0,
			2000
		)
	).toEqual([]);
});

it('matches both vowels of 1:7:9 and clips them to the subtitle', () => {
	expect(
		maddIntervals(
			{
				location: '1:7:9',
				word: 'ٱلضَّآلِّينَ',
				start: 0,
				end: 6,
				vowels: [
					['ا', 33.825, 37.44],
					['ۦ', 37.865, 39.31]
				]
			},
			8,
			33000,
			39200
		)
	).toEqual([
		{ word: 8, letter: 3, start: 825, end: 4440 },
		{ word: 8, letter: 6, start: 4865, end: 6200 }
	]);
});

it('reuses Madd analysis after local edits, keeps manual timings and detects changes to the mix', async () => {
	const scope = target();
	const clip = scope.project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	clip.wbwTimestampsManuallyEdited = true;
	clip.alignmentMetadata!.source = 'api';
	const before = JSON.stringify(clip.alignmentMetadata);
	const meta = clip.alignmentMetadata!;
	const w = meta.words[3];
	const start = meta.timeFrom + w.start;
	const invoke = vi.spyOn(operations, 'invokeSegmentation').mockResolvedValue({
		segments: [
			{
				time_from: meta.timeFrom,
				words: [
					{
						...w,
						end: w.start + 0.6,
						word: 'ٱلرَّحِيمِ',
						vowels: [['ۦ', start, start + 0.6]]
					},
					{ ...w, start: w.start + 0.6, word: 'ٱلرَّحِيمِ' }
				]
			}
		]
	});
	try {
		const signal = new AbortController().signal;
		applyAnimation(scope, 11, defaultAnimation(11, 20));
		expect(await calculateMadd(scope.project, signal)).toBe(1);
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		expect(JSON.stringify(clip.alignmentMetadata)).toBe(before);
		const history = getProjectSession(scope.project).history;
		expect(history.undo()).toBe(true);
		expect(clip.madd).toBeUndefined();
		expect(history.redo()).toBe(true);
		const copy = decodeProject(encodeProject(scope.project));
		expect(await calculateMadd(copy, signal)).toBe(1);
		expect(invoke).toHaveBeenCalledTimes(1);
		const runs = nativeCaptions(copy, 30, [1000, 1100])[0].rows.find(
			(r) => r.id === 'arabic'
		)!.runs;
		expect(runs.flatMap((r) => r.madds ?? [])).toEqual([
			[5, Math.round(start * 1000), Math.min(clip.endTime, Math.round(start * 1000) + 600)]
		]);
		const saved = copy.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
		// Shift the word to the repetition without a long vowel, within the same clip.
		saved.alignmentMetadata!.words[3].start = w.start + 0.61;
		expect(await calculateMadd(copy, signal)).toBe(0);
		expect(invoke).toHaveBeenCalledTimes(1);
		saved.alignmentMetadata!.words[3].start = w.start;
		expect(await calculateMadd(copy, signal)).toBe(1);
		expect(invoke).toHaveBeenCalledTimes(1);
		const interval = saved.madd!.intervals[0];
		interval.start += 25;
		interval.manual = true;
		const corrected = interval.start;
		saved.setStartTime(saved.startTime + 10);
		expect(await calculateMadd(copy, signal)).toBe(1);
		expect(saved.madd!.intervals[0].start).toBe(corrected - 10);
		expect(invoke).toHaveBeenCalledTimes(1);

		const audio = copy.content.timeline.tracks.find((track) => track.type === 'Audio')!.clips[0];
		audio.setStartTime(audio.startTime + 10);
		expect(await calculateMadd(copy, signal)).toBe(1);
		expect(invoke).toHaveBeenCalledTimes(2);
		expect(saved.madd!.intervals[0].start).toBe(corrected - 10);
		expect(await calculateMadd(copy, signal, true)).toBe(1);
		expect(await calculateMadd(copy, signal, true)).toBe(1);
		expect(invoke).toHaveBeenCalledTimes(3);
		expect(saved.madd!.intervals[0].start).toBe(corrected - 10);
		expect(await calculateMadd(copy, signal, false)).toBe(1);
		expect(invoke).toHaveBeenCalledTimes(4);
		expect(saved.madd!.intervals[0].manual).toBe(true);
	} finally {
		invoke.mockRestore();
	}
});

it('links adjacent words without editing the text, original alignment or neighboring clips', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	const clip = track.clips[0] as SubtitleClip;
	const { history } = getProjectSession(scope.project);
	const initial = JSON.stringify([clip.text, clip.alignmentMetadata]);
	applyAnimation(scope, 13, { variant: 0, camera: { transition: 2, groupHighlight: 1 } });
	for (const i of [1, 2, 3, 2]) track.toggleWordLink(clip, i);
	expect(clip.wordLinks).toEqual([1, 3]);
	expect(history.undo()).toBe(true);
	expect(clip.wordLinks).toEqual([1, 2, 3]);
	expect(history.redo()).toBe(true);
	expect(JSON.stringify([clip.text, clip.alignmentMetadata])).toBe(initial);
	const copy = decodeProject(encodeProject(scope.project));
	const row = nativeCaptions(copy, 30, [1000, 1100])[0].rows.find((r) => r.id === 'arabic')!;
	expect(row.links).toEqual([1, 3]);
	expect(row.times).toHaveLength(4);
	expect(
		(copy.content.timeline.getRecitationTrack().clips[1] as SubtitleClip).wordLinks
	).toBeUndefined();
	track.locked = true;
	track.toggleWordLink(clip, 1);
	expect(clip.wordLinks).toEqual([1, 3]);
});

it('reopens Orbit with Gallery on clips 4 to 6 and the original 2D motion on clip 8', () => {
	const scope = target();
	const { project } = scope;
	const clips = project.content.timeline.getRecitationTrack().clips;
	const ids = clips.map((clip) => clip.id);
	const { history } = getProjectSession(project);
	applyAnimation(scope, 0, { variant: 8 });
	applyAnimation(scope, 13, { variant: 0 });
	applyAnimation({ ...scope, clips: ids.slice(3, 6) }, 13, { variant: 8, camera: { rhythm: 1 } });
	applyAnimation({ ...scope, clips: [ids[7]] }, 13);
	const copy = decodeProject(encodeProject(project));
	const styles = copy.content.videoStyle.getStylesOfTarget('arabic');
	expect(
		ids.map((id) => parseAnimation(styles.getEffectiveValue('animation-13', id))?.variant)
	).toEqual([0, 0, 0, 8, 8, 8, 0, undefined]);
	expect(parseAnimation(styles.getEffectiveValue('animation-13', ids[4]))?.camera?.rhythm).toBe(1);
	expect(parseAnimation(styles.getEffectiveValue('animation-0', ids[7]))?.variant).toBe(8);
	for (const clip of clips) {
		const rows = nativeCaptions(copy, 30, [clip.startTime, clip.startTime + 80])[0].rows;
		const row = rows.find((r) => r.id === 'arabic')!;
		if (clip.id !== ids[7]) expect(row.times?.length).toBeGreaterThan(0);
		expect(row.styles['animation-13'] || '').toBe(
			styles.getEffectiveValue('animation-13', clip.id)
		);
	}
	expect(history.undo()).toBe(true);
	expect(getAnimation({ ...scope, clips: [ids[7]] }, 13)?.variant).toBe(0);
	expect(history.undo()).toBe(true);
	expect(getAnimation({ ...scope, clips: ids }, 13)?.variant).toBe(0);
	expect(history.undo()).toBe(true);
	expect(getAnimation(scope, 13)).toBeUndefined();
});

it('warns for reordered, split or shared words, independent of mapping edit order', () => {
	const { timeline, projectTranslation } = target().project.content;
	const clip = timeline.getRecitationTrack().clips.find((c) => c instanceof SubtitleClip)!;
	const edition = projectTranslation.addedTranslationEditions[0].name;
	const tr = clip.translations[edition] as VerseTranslation;
	tr.wbwRanges = [
		{ arabicWordIndex: 1, startUnitIndex: 2, endUnitIndex: 3 },
		{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 1 }
	];
	expect(hasDiscontinuousMapping(clip, edition)).toBe(false);
	tr.text = 'a b c d';
	expect(cameraMappingGaps(clip, edition)).toBeNull();
	tr.wbwRanges[0].arabicWordIndex = 99;
	expect(cameraMappingGaps(clip, edition)).toEqual(['c d']);
	tr.wbwRanges[0].arabicWordIndex = 1;
	tr.text = 'a b c d e';
	expect(cameraMappingGaps(clip, edition)).toEqual(['e']);
	tr.text = 'a b And sufficient is Allah';
	tr.wbwRanges[0].startUnitIndex = 4;
	tr.wbwRanges[0].endUnitIndex = 5;
	expect(cameraMappingGaps(clip, edition)).toEqual(['And sufficient']);
	tr.wbwRanges[0].endUnitIndex = 3;
	tr.text = 'a b c d e';
	expect(tr.wbwRanges[0].arabicWordIndex).toBe(1);
	tr.wbwRanges[0].startUnitIndex = 1;
	expect(hasDiscontinuousMapping(clip, edition)).toBe(true);
	tr.wbwRanges[0].startUnitIndex = 2;
	tr.wbwRanges.push({ arabicWordIndex: 0, startUnitIndex: 4, endUnitIndex: 4 });
	expect(hasDiscontinuousMapping(clip, edition)).toBe(true);
	tr.wbwRanges.pop();
	tr.wbwRanges[1].arabicWordIndex = 2;
	expect(hasDiscontinuousMapping(clip, edition)).toBe(true);
});

it('preserves local camera exceptions, mixed settings and the previous 2D motion', () => {
	const scope = target();
	const ids = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 4)
		.map((c) => c.id);
	const local = { ...scope, clips: [ids[0], ids[2]] };
	const off = { ...scope, clips: [ids[1]] };
	const { history } = getProjectSession(scope.project);
	applyAnimation(scope, 0, { variant: 8 });
	applyAnimation(off, 13);
	applyAnimation(scope, 13, { variant: 0, camera: { radius: 115 } });
	expect(getAnimation(off, 13)).toBeUndefined();
	applyAnimation(local, 13, { variant: 8, camera: { rhythm: 1 } });
	const mixed = { ...scope, clips: [ids[0], ids[3]] };
	expect(getAnimation(mixed, 13)).toBeNull();
	changeCamera(mixed, { size: 112 });
	expect(getAnimation(scope, 13)?.camera).toEqual({ radius: 115 });
	expect(getAnimation({ ...mixed, clips: [ids[0]] }, 13)?.camera).toEqual({ rhythm: 1, size: 112 });
	expect(getAnimation({ ...mixed, clips: [ids[3]] }, 13)?.camera).toEqual({
		radius: 115,
		size: 112
	});
	expect(history.undo()).toBe(true);
	expect(getAnimation(local, 13)?.camera).toEqual({ rhythm: 1 });
	expect(history.redo()).toBe(true);
	const copy = decodeProject(encodeProject(scope.project));
	const styles = copy.content.videoStyle.getStylesOfTarget('arabic');
	expect(styles.getEffectiveValue('animation-13', ids[1])).toBe('');
	expect(parseAnimation(styles.getEffectiveValue('animation-13', ids[2]))?.variant).toBe(8);
	inheritAnimation(local, 13);
	expect(getAnimation(local, 13)?.variant).toBe(0);
	expect(getAnimation(scope, 0)?.variant).toBe(8);
	const gallery = cameraScene(getAnimation(scope, 13), 8);
	expect(cameraScene(gallery, 0).camera).toEqual({ radius: 115 });
	expect(validAnimation('animation-13', '{"variant":0,"camera":{"fov":0}}')).toBe(false);
	expect(validAnimation('animation-13', '{"variant":0,"additional":[]}')).toBe(false);
});

it('limits full looks to declared properties and groups each application into one transaction', () => {
	const scope = target();
	const { history } = getProjectSession(scope.project);
	const before = encodeProject(scope.project).content;
	for (const item of combinations) {
		const combo = orientCombination(item, true);
		const plain = combinationPatch(scope, combo, false);
		const full = combinationPatch(scope, combo, true);
		const { 'wbw-color': color, ...other } = combo.look;
		const word = color
			? { ...combo.animations[11], appearance: { ...combo.animations[11]?.appearance, color } }
			: undefined;
		expect(full).toEqual({
			...plain,
			...other,
			...(word ? { 'animation-11': JSON.stringify(word) } : {})
		});
		expect(full).not.toHaveProperty('font-family');
		expect(full).not.toHaveProperty('vertical-position');
		applyCombination(scope, combo, true);
		for (const [slot, animation] of Object.entries(combo.animations))
			expect(getAnimation(scope, Number(slot))).toEqual(slot === '11' && word ? word : animation);
		for (const [key, value] of Object.entries(other))
			expect(scope.styles!.getEffectiveValue(key as keyof typeof combo.look)).toBe(value);
		expect(history.undo()).toBe(true);
		expect(encodeProject(scope.project).content).toEqual(before);
	}
	expect(history.redo()).toBe(true);
	expect(getAnimation(scope, 0)).toEqual(combinations.at(-1)!.animations[0]);
});

it('leaves unlinked translations and unlinked clips unchanged during cumulative reading', () => {
	const data = structuredClone(tutorial);
	const { projectTranslation, videoStyle } = data.content;
	const [edition] = projectTranslation.addedTranslationEditions;
	projectTranslation.addedTranslationEditions.push({ ...edition, name: 'other' });
	videoStyle.styles.push({ ...videoStyle.styles[2], target: 'other' });
	const project = decodeProject(data);
	const arabic = animationScope(project, 'arabic');
	const translated = animationScope(project, edition.name);
	const other = animationScope(project, 'other');
	const [first, second] = project.content.timeline
		.getRecitationTrack()
		.clips.filter((c) => c instanceof SubtitleClip);
	(first.translations[edition.name] as VerseTranslation).wbwRanges = [];
	const before = encodeProject(project).content;
	applyCombination(arabic, cumulativeReading, true);
	expect(getAnimation(arabic, 11)?.variant).toBe(21);
	expect(getAnimation({ ...translated, clips: [first.id] }, 11)).toBeUndefined();
	expect(getAnimation({ ...translated, clips: [second.id] }, 11)?.variant).toBe(21);
	expect(other.styles!.getEffectiveValue('text-color')).not.toBe('#808080');
	expect(getAnimation(other, 11)).toBeUndefined();
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(encodeProject(project).content).toEqual(before);
	applyCombination({ ...translated, clips: [first.id] }, cumulativeReading, true);
	expect(getAnimation({ ...arabic, clips: [first.id] }, 11)?.variant).toBe(21);
	expect(translated.styles!.getEffectiveValue('text-color', first.id)).not.toBe('#808080');
});

it('temporarily colors only the selected layer and restores its style when muted or removed', () => {
	const { project } = target();
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	for (const layer of ['arabic', edition]) {
		const scope = animationScope(project, layer);
		scope.styles!.setStyle('text-color', '#fed123');
		const read = {
			...defaultAnimation(11, 21),
			appearance: { unreadColor: '#996633', color: '#ffeeee' }
		};
		const rendered = () =>
			nativeCaptions(project, 30, [1000, 1100])[0].rows.find((r) => r.id === layer)!.styles;
		applyAnimation(scope, 11, read);
		expect(rendered()['text-color']).toBe('#996633');
		expect(parseAnimation(rendered()['animation-11'])).toMatchObject({
			variant: 1,
			appearance: { color: '#ffeeee' }
		});
		expect(scope.styles!.getEffectiveValue('text-color')).toBe('#fed123');
		updateAnimation(scope, 11, { ...read, enabled: false });
		expect(rendered()['text-color']).toBe('#fed123');
		updateAnimation(scope, 11, undefined, 21);
		expect(rendered()['text-color']).toBe('#fed123');
		applyAnimation(scope, 11, defaultAnimation(11, 1));
		expect(rendered()['text-color']).toBe('#fed123');
		applyAnimation(scope, 11, undefined);
	}
});

it('applies cumulative reading to Arabic and linked translations with optional colors', () => {
	const { project } = target();
	const { history } = getProjectSession(project);
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	for (const layer of ['arabic', edition]) {
		const scope = animationScope(project, layer);
		const before = encodeProject(project).content;
		expect(combinationPatch(scope, cumulativeReading, false)).not.toHaveProperty('text-color');
		const patch = combinationPatch(scope, cumulativeReading, true);
		expect(Object.keys(patch).sort()).toEqual(['animation-11', 'wbw-enable']);
		applyCombination(scope, cumulativeReading, true);
		const copy = animationScope(decodeProject(encodeProject(project)), layer);
		expect(copy.styles!.getEffectiveValue('text-color')).not.toBe('#808080');
		expect(getAnimation(copy, 11)).toMatchObject({
			variant: 21,
			sync: 'word',
			appearance: { color: '#ffffff', unreadColor: '#808080' }
		});
		expect(history.undo()).toBe(true);
		expect(encodeProject(project).content).toEqual(before);
	}
});

it('previews and applies a paired scene in one undo step without replacing manual screens', async () => {
	const { effectPreview, previewCombination } = await import(
		'$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte'
	);
	const scope = target();
	const { project } = scope;
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	const other = animationScope(project, edition);
	const screen = project.content.screenEffects;
	screen['screen:manual'] = screenDefaults('stars');
	const before = encodeProject(project).content;
	const combo = combinations[0];
	previewCombination(scope, combo, true);
	expect(parseAnimation(effectPreview.value?.(other.styles!.findStyle('animation-0')!))).toEqual(
		combo.translation!.animations[0]
	);
	expect(effectPreview.value?.screen?.kind).toBe('rain');
	expect(encodeProject(project).content).toEqual(before);
	effectPreview.value = undefined;
	applyCombination(other, combo, true);
	expect(getAnimation(scope, 0)).toEqual(combo.animations[0]);
	expect(getAnimation(other, 0)).toEqual(combo.translation!.animations[0]);
	expect(validScreen(screen[recitationScreenId])).toBe(true);
	expect(nativeMedia(project).screen.map((fx) => fx.code)).toContain(0);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(encodeProject(project).content).toEqual(before);
});

it('replaces the preceding scene without retaining its echo or removing custom motion', () => {
	const scope = target();
	applyCombination(scope, combinations[2], true);
	expect(getAnimation(scope, 12)).toEqual(defaultAnimation(12, 0));
	const reopened = decodeProject(encodeProject(scope.project));
	const rows = nativeCaptions(reopened, 30, [1000, 1100])[0].rows;
	const echo = rows.find((row) => row.id.startsWith('arabic-echo-'));
	const lead = rows.find((row) => row.id === 'arabic');
	expect(echo?.runs.length).toBeGreaterThan(0);
	expect(echo?.runs).toEqual(lead?.runs);
	expect(echo?.ranges).toEqual(lead?.ranges);
	expect(rows.indexOf(echo!)).toBeLessThan(rows.indexOf(lead!));
	expect(reopened.content.screenEffects[recitationScreenId].kind).toBe('fog');
	const custom = { variant: 3, intensity: 0.31 };
	applyAnimation(scope, 8, custom);
	applyCombination(scope, combinations[1], true);
	expect(getAnimation(scope, 2)).toBeUndefined();
	expect(getAnimation(scope, 8)).toEqual(custom);
	expect(getProjectSession(scope.project).history.undo()).toBe(true);
	expect(getAnimation(scope, 12)).toEqual(defaultAnimation(12, 0));
});

it('keeps mirrored slides independent of reading direction and echoes independent of classic loops', () => {
	const scope = target();
	for (const i of [2, 3, 9, 11]) {
		const combo = combinations[i];
		for (const edge of [0, 1]) {
			expect(combo.animations[edge]).toMatchObject(
				i === 2 || i === 9 ? { variant: 2 } : { variant: 6, reverse: true }
			);
			expect(combo.translation!.animations[edge]).toMatchObject(
				i === 2 || i === 9 ? { variant: 1 } : { variant: 6, reverse: false }
			);
		}
	}
	applyAnimation(scope, 2, defaultAnimation(2, 7));
	for (let i = 0; i < variantCount(12); i++) {
		const echoColors = subtitleEchoes[i].layers.map((_, j) => ['#e45335', '#82beec', '#dce357'][j]);
		const echo = { ...defaultAnimation(12, i), echoColors, echoOpacity: 0.32, echoY: -0.8 };
		applyAnimation(scope, 12, echo);
		const loaded = decodeProject(encodeProject(scope.project));
		const other = animationScope(loaded, 'arabic');
		expect(getAnimation(other, 12)).toEqual(echo);
		expect(getAnimation(other, 2)).toEqual(defaultAnimation(2, 7));
		const rows = nativeCaptions(loaded, 30, [1000, 1100])[0].rows;
		const copies = rows.filter((r) => r.id.startsWith('arabic-echo-'));
		expect(copies[0].styles['group-opacity']).toBeGreaterThan(0);
		expect(copies.map((r) => r.styles['text-color'])).toEqual(echoColors);
		expect(echoColors).not.toContain(rows.find((r) => r.id === 'arabic')?.styles['text-color']);
	}
	expect(
		validAnimation('animation-12', JSON.stringify({ variant: 0, echoColors: ['invalid'] }))
	).toBe(false);
	expect(
		validAnimation('animation-12', JSON.stringify({ variant: 2, echoColors: ['#ffffff'] }))
	).toBe(false);
	applyAnimation(scope, 12);
	expect(getAnimation(scope, 2)).toEqual(defaultAnimation(2, 7));
});

it('limits paired motion to selected clips and reserves screen changes for a global full look', () => {
	const scope = target();
	const { project } = scope;
	const other = animationScope(
		project,
		project.content.projectTranslation.addedTranslationEditions[0].name
	);
	const combo = combinations[0];
	applyCombination({ ...scope, clips: [33] }, combo, true);
	expect(getAnimation({ ...other, clips: [33] }, 0)).toEqual(combo.translation!.animations[0]);
	expect(getAnimation(other, 0)).not.toEqual(combo.translation!.animations[0]);
	expect(project.content.screenEffects).toEqual({});
	applyCombination(scope, combo, false);
	expect(project.content.screenEffects).toEqual({});
	for (const scene of combinations) {
		expect(validScreen(scene.screen!)).toBe(true);
		expect(scene.screen?.protect).toBe(false);
		applyCombination(scope, scene, true);
	}
	expect(Object.keys(project.content.screenEffects)).toEqual([recitationScreenId]);
});

it('keeps global, mixed, cleared and inherited slots separate across save and reopening', () => {
	const scope = target();
	const { project } = scope;
	const clips = project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const selection = { ...scope, clips };
	const one = { ...scope, clips: [clips[0]] };
	applyAnimation(scope, 0, { variant: 1, duration: 840, easing: [0.2, 0, 0.8, 1] });
	applyAnimation(one, 0);
	expect(getAnimation(one, 0)).toBeUndefined();
	expect(getAnimation(selection, 0)).toBeNull();
	expect(saveCombination(selection, 'Mixed')).toBeUndefined();
	applyAnimation(selection, 2, { variant: 2, repeat: 3 });
	inheritAnimation(selection, 0);
	expect(getAnimation(selection, 0)).toEqual(getAnimation(scope, 0));
	expect(getAnimation(scope, 2)).toBeUndefined();
	const loaded = decodeProject(encodeProject(project));
	const styles = loaded.content.videoStyle.getStylesOfTarget(scope.layer);
	expect(getAnimation({ ...selection, styles }, 2)).toEqual({ variant: 2, repeat: 3 });
	const file = VideoStylePresetSerializer.serialize(project.content.videoStyle, new Set());
	const preset = readStyles(file.videoStyle, true).find((s) => s.target === scope.layer)!;
	expect(getAnimation({ ...scope, styles: preset }, 0)).toEqual(getAnimation(scope, 0));
	expect(preset.overrides).toEqual({});
	const saved = saveCombination(selection, 'Motion')!;
	const other = target();
	applyCombination(other, JSON.parse(JSON.stringify(saved)), false);
	expect(getAnimation(other, 2)).toEqual(getAnimation(selection, 2));
	expect(other.styles?.findStyle('animation-2')?.keyframes).toEqual([]);
});

it('keeps word fades and capsule travel independent across selections and reopening', () => {
	for (let variant = 0; variant < variantCount(11); variant++) {
		const timing = wordEffectTiming(defaultAnimation(11, variant));
		expect(timing.fadeIn).toBe(250);
		expect(timing.fadeOut).toBe(variant === 7 ? 650 : [1, 6, 11, 21].includes(variant) ? 0 : 250);
	}
	const scope = target();
	const clips = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const local = { ...scope, clips: [clips[0]] };
	const capsule = {
		...defaultAnimation(11, 3),
		appearance: { color: '#776644', opacity: 65, paddingY: 4 },
		fadeIn: 0,
		fadeOut: 240,
		moveDuration: 310
	};
	applyAnimation(scope, 11, capsule);
	for (const key of ['fadeIn', 'fadeOut', 'moveDuration']) {
		updateAnimation(local, 11, { ...capsule, [key]: 45 });
		expect(getAnimation({ ...scope, clips }, 11)).toBeNull();
		expect(getProjectSession(scope.project).history.undo()).toBe(true);
		expect(getAnimation({ ...scope, clips }, 11)).toEqual(capsule);
	}
	const project = decodeProject(encodeProject(scope.project));
	expect(getAnimation(animationScope(project, 'arabic'), 11)).toEqual(capsule);
});

it('reopens the handoff fill and border independently and restores the selected clip on undo', () => {
	const scope = target();
	const clips = [scope.project.content.timeline.getRecitationTrack().clips[0].id];
	const local = { ...scope, clips };
	const initial = defaultAnimation(11, 14);
	applyAnimation(scope, 11, initial);
	const custom = {
		...initial,
		design: {
			...initial.design,
			color: '#bfeaad',
			opacity: 62,
			borderWidth: 0,
			borderColor: '#704113',
			borderOpacity: 34,
			travel: 480
		}
	};
	updateAnimation(local, 11, custom);
	expect(getAnimation(scope, 11)).toEqual(initial);
	const restored = decodeProject(encodeProject(scope.project));
	expect(getAnimation({ ...animationScope(restored, 'arabic'), clips }, 11)).toEqual(custom);
	expect(getProjectSession(scope.project).history.undo()).toBe(true);
	expect(getAnimation(local, 11)).toEqual(initial);
	expect(getProjectSession(scope.project).history.redo()).toBe(true);
	expect(getAnimation(local, 11)).toEqual(custom);
	for (const bad of [{ borderWidth: -1 }, { opacity: 110 }, { color: 'green' }, { count: 3 }])
		expect(
			validAnimation(
				'animation-11',
				JSON.stringify({ ...custom, design: { ...custom.design, ...bad } })
			)
		).toBe(false);
});

it('imports legacy line widths once and reopens independent padding in projects and presets', () => {
	const height = 'line-background-height';
	const pad = 'line-background-padding';
	const [styles] = readStyles({
		styles: [
			{
				target: 'arabic',
				values: { [height]: 73 },
				curves: { [height]: [{ time: 0, value: 30 }] },
				overrides: { 7: { [height]: 24 } },
				overrideKeyframes: { 8: { [height]: [{ time: 0, value: 42 }] } }
			}
		]
	});
	expect(styles.findStyle(pad)?.value).toBe(36.5);
	expect(styles.getEffectiveValue(pad)).toBe(15);
	expect(styles.getEffectiveValue(pad, 7)).toBe(12);
	expect(styles.getEffectiveValue(pad, 8)).toBe(21);
	styles.overrides[7][height] = 90;
	styles.findStyle(pad)!.keyframes = [];
	styles.findStyle(pad)!.value = 0;
	const [loaded] = readStyles(saveStyles([styles]));
	expect(loaded.getEffectiveValue(pad, 7)).toBe(12);
	expect(loaded.getEffectiveValue(height, 7)).toBe(90);
	expect(readStyles(saveStyles([styles], true), true)[0].getEffectiveValue(pad)).toBe(0);
});

it('preserves independent effects across editing, undo, projects and saved combinations', () => {
	const scope = target();
	const lift = { ...defaultAnimation(11, 4), appearance: { lift: 18 }, fadeIn: 70 };
	const stack = { ...defaultAnimation(11, 1), additional: [lift] };
	applyAnimation(scope, 11, stack);
	updateAnimation(scope, 11, { ...lift, intensity: 2 });
	expect(getAnimation(scope, 11)).toEqual({ ...stack, additional: [{ ...lift, intensity: 2 }] });
	expect(getProjectSession(scope.project).history.undo()).toBe(true);
	const project = decodeProject(encodeProject(scope.project));
	expect(getAnimation(animationScope(project, 'arabic'), 11)).toEqual(stack);
	const other = target();
	const combo = saveCombination(scope, 'Reading')!;
	applyCombination(other, combo, false);
	expect(getAnimation(other, 11)?.additional).toEqual([{ ...defaultAnimation(11, 4), fadeIn: 70 }]);
	applyCombination(other, combo, true);
	expect(getAnimation(other, 11)).toEqual(stack);
});

it('targets the speech paragraph and transfers a personal composition through settings', async () => {
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
		await ProjectContent.getDefaultProjectContent('speech')
	);
	const scope = animationScope(project, 'arabic');
	applyCombination(scope, combinations[12], true);
	expect(getAnimation(scope, 3)).toEqual({ variant: 1 });
	applyAnimation(scope, 3, { variant: 1, additional: [{ variant: 6 }] });
	const reopened = decodeProject(encodeProject(project));
	expect(getAnimation(animationScope(reopened, 'arabic'), 3)).toEqual(getAnimation(scope, 3));
	const settings = new Settings();
	settings.animationPresets.push(saveCombination(scope, 'Lecture')!);
	settings.animationFavorites.push(settings.animationPresets[0].id);
	const restored = Settings.fromJSON(JSON.parse(JSON.stringify(settings.toJSON()))) as Settings;
	expect(restored.animationFavorites).toEqual(settings.animationFavorites);
	expect(restored.animationPresets).toEqual(settings.animationPresets);
	const other = target();
	applyCombination(other, restored.animationPresets[0], true);
	expect(other.styles?.getEffectiveValue('line-background-height')).toBe(10);
	expect(getAnimation(other, 3)).toEqual(getAnimation(scope, 3));
});

it('limits free text to compatible effects and preserves motion on embedded elements', () => {
	const { project } = target();
	const track = new CustomTextTrack();
	const text = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	track.clips.push(text);
	project.content.timeline.tracks.push(track);
	const layer = 'custom:' + text.id;
	const scope = animationScope(project, layer);
	const patch = combinationPatch(scope, combinations[0], true);
	expect(patch).toHaveProperty('animation-4');
	expect(patch).not.toHaveProperty('animation-3');
	expect(combinationPatch(scope, combinations[6], true)).not.toHaveProperty('animation-4');
	applyCombination(scope, combinations[0], true);
	track.locked = true;
	updateAnimation(scope, 0, { variant: 2, duration: 123 });
	track.locked = false;
	project.content.layerFlags[layer] = { locked: true };
	applyAnimation(scope, 0);
	expect(getAnimation(scope, 0)).toEqual(combinations[0].animations[0]);
	applyCombination(animationScope(project, 'surah-name'), combinations[8], true);
	const loaded = decodeProject(encodeProject(project));
	expect(getAnimation(animationScope(loaded, layer), 0)).toEqual(combinations[0].animations[0]);
	expect(getAnimation(animationScope(loaded, 'surah-name'), 0)).toEqual(
		combinations[8].animations[0]
	);
});

it('excludes the hover patch from history, saved documents and unselected clips', async () => {
	const { effectPreview, previewCombination } = await import(
		'$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte'
	);
	const scope = target();
	const { history } = getProjectSession(scope.project);
	const before = encodeProject(scope.project).content;
	previewCombination({ ...scope, clips: [33] }, combinations[0], true);
	const slot = scope.styles!.findStyle('animation-0')!;
	expect(effectPreview.value?.(slot, 44)).toBeUndefined();
	expect(parseAnimation(effectPreview.value?.(slot, 33))).toEqual(combinations[0].animations[0]);
	expect(encodeProject(scope.project).content).toEqual(before);
	expect(history.undo()).toBe(false);
	effectPreview.value = undefined;
});

it('rejects invalid variants, controls and malformed definitions before loading the native scene', () => {
	for (const value of [
		'{',
		'{"variant":14}',
		'{"variant":8,"design":{"opacity":101}}',
		'{"variant":8,"design":{"color":"red"}}',
		'{"variant":3,"origin":[0]}',
		'{"variant":2,"repeat":-1}',
		'{"variant":2,"sync":"guess"}',
		'{"variant":2,"fadeIn":-1}',
		'{"variant":2,"fadeOut":"slow"}',
		'{"variant":2,"moveDuration":-1}',
		'{"variant":2,"additional":[{"variant":2}]}',
		'{"variant":2,"additional":[{"variant":14}]}',
		'{"variant":2,"additional":[{"variant":1,"fadeIn":-1}]}'
	]) {
		expect(() =>
			readStyles({ styles: [{ target: 'arabic', values: { 'animation-3': value } }] })
		).toThrow('Invalid style value: animation-3');
	}
});

it('orients paired line draws and wipes without mutating combinations', () => {
	for (const rtl of [true, false]) {
		expect(orientCombination(combinations[0], rtl).animations[3]?.variant).toBe(rtl ? 0 : 1);
		const accent = orientCombination(combinations[12], rtl).animations;
		expect(accent[0]?.variant).toBe(rtl ? 16 : 17);
		expect(accent[3]?.variant).toBe(rtl ? 0 : 1);
	}
	expect(combinations[12].animations[3]?.variant).toBe(1);
});

it('edits only the animation even when its effect is disabled or keyframed', () => {
	const scope = target();
	const styles = scope.styles!;
	const { history } = getProjectSession(scope.project);
	const glow = defaultAnimation(4, 1);
	applyAnimation(scope, 4, glow);
	expect(styles.getEffectiveValue('text-glow-enable')).toBe(true);
	styles.setKeyframe('text-glow-enable', 0, false);
	styles.setKeyframe('text-glow-enable', 2000, false);
	scope.project.projectEditorState.timeline.cursorPosition = 900;
	const before = JSON.stringify(styles.findStyle('text-glow-enable')!.keyframes);
	updateAnimation(scope, 4, { ...glow, intensity: 2, delay: 100 });
	expect(JSON.stringify(styles.findStyle('text-glow-enable')!.keyframes)).toBe(before);
	expect(history.undo()).toBe(true);
	expect(getAnimation(scope, 4)).toEqual(glow);
	expect(history.redo()).toBe(true);
	expect(getAnimation(scope, 4)?.intensity).toBe(2);
	const wbw = defaultAnimation(11, 2);
	applyAnimation(scope, 11, { ...wbw, additional: [defaultAnimation(11, 13)] });
	const clips = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	updateAnimation({ ...scope, clips }, 11, { ...wbw, enabled: false });
	updateAnimation({ ...scope, clips }, 11, { ...wbw, enabled: true });
	for (const clip of clips) {
		expect(getAnimation({ ...scope, clips: [clip] }, 11)?.additional?.[0].variant).toBe(13);
		expect(styles.hasOverrideForAny([clip], 'wbw-enable')).toBe(false);
	}
});
it('compares effective defaults without losing explicit overrides or direction', () => {
	const scope = target();
	const clips = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const local = { ...scope, clips: [clips[1]] };
	const both = { ...scope, clips };
	applyAnimation(scope, 0, { variant: 8 });
	updateAnimation(local, 0, {
		duration: 1000,
		origin: [0.5, 0.5],
		sync: 'fixed',
		enabled: true,
		easing: 'easeOut',
		variant: 8,
		delay: 0
	});
	expect(getAnimation(both, 0)).toEqual({ variant: 8 });
	expect(saveCombination(both, 'same')).toBeDefined();
	expect(scope.styles!.hasOverrideForAny(clips, 'animation-0')).toBe(true);
	updateAnimation(local, 0, { variant: 8, enabled: false });
	expect(getAnimation(both, 0)).toBeNull();
	inheritAnimation(local, 0);
	applyAnimation(scope, 2, defaultAnimation(2, 10));
	updateAnimation(local, 2, { ...defaultAnimation(2, 10), reverse: false });
	expect(getAnimation(both, 2)).toBeNull();
});

it('matches native edge windows and inverts both handles without changing the paired request', () => {
	const clock = { range: [1000, 2000], ayah: [0, 3000] };
	for (const pair of cases) {
		const edges = [pair.in, pair.out] as Animation[];
		for (const family of [0, 1]) {
			const a = edges[family],
				other = edges[1 - family];
			const bar = animationInterval(clock, a, family, other);
			const absolute = [bar.left, bar.right].map((t) => Math.round(t + bar.start - 1000));
			expect(absolute).toEqual(pair.expected.slice(family * 2, family * 2 + 2));
			if (a.sync === 'word') continue;
			for (const handle of ['left', 'right'] as const) {
				const target = { ...bar, [handle]: bar[handle] + (handle === 'left' ? 100 : -100) };
				const resized = resizeAnimation(clock, a, family, target, other);
				const final = animationInterval(clock, resized, family, other);
				for (const side of ['left', 'right'] as const)
					expect(Math.abs(final[side] - target[side])).toBeLessThan(1);
			}
		}
	}
	const fade = { variant: 0, duration: 750 };
	const bar = animationInterval(clock, fade, 0, fade);
	const resized = resizeAnimation(clock, fade, 0, { ...bar, right: 400 }, fade);
	expect(animationInterval(clock, resized, 0, fade).right).toBe(400);
	expect(animationInterval({ range: [0, 3000] }, resized, 0, fade).right).toBe(500);
	expect(animationInterval(clock, fade, 0, { ...fade, enabled: false }).right).toBe(750);
});

it('uses the recorded interval only for word timing, including the exit', () => {
	const clock = {
		range: [1000, 6000],
		ayah: [0, 8000],
		times: [
			[2000, 2400],
			[4300, 5000]
		]
	};
	for (const family of animationKeys.keys()) {
		const a = { variant: 1, duration: 500, delay: 100 };
		const word = { ...a, sync: 'word' as const };
		expect(animationInterval(clock, word, family)).toMatchObject({ left: 1000, right: 4000 });
		expect(animationInterval({ ...clock, times: [] }, word, family)).toMatchObject({
			left: 0,
			right: 0
		});
		for (const sync of ['fixed', 'clip', 'ayah'] as const) {
			const bar = animationInterval(clock, { ...a, sync }, family);
			expect(bar.start).toBe(sync === 'ayah' ? 0 : 1000);
			expect(bar.right - bar.left).toBe(sync === 'fixed' ? 500 : sync === 'clip' ? 4900 : 7900);
		}
	}
});

it('bounds global requests at both compressed edges without shortening the opposite fade', () => {
	const clock = { range: [0, 1000] };
	const fade = { variant: 0, duration: 750 };
	for (const family of [0, 1]) {
		const bar = animationInterval(clock, fade, family, fade);
		for (const extent of [400, 500, 980, 990, 999, 1000]) {
			const target = family ? { ...bar, left: 1000 - extent } : { ...bar, right: extent };
			const resized = resizeAnimation(clock, fade, family, target, fade);
			expect(resized.duration).toBe(extent === 400 ? 500 : extent === 500 ? 750 : 1000);
			const final = animationInterval(clock, resized, family, fade);
			expect(final.right - final.left).toBeCloseTo(Math.min(extent, (1000 * 1000) / 1750));
			const delayed = resizeAnimation(
				clock,
				fade,
				family,
				{ ...target, ...(family ? { right: 900 } : { left: 100 }) },
				fade
			);
			expect(delayed.duration! + delayed.delay!).toBeLessThanOrEqual(1000);
			const result = animationInterval(clock, delayed, family, fade);
			expect(Math.abs((family ? 1000 - result.right : result.left) - 100)).toBeLessThan(1);
			expect(
				resizeAnimation(clock, fade, family, target, { ...fade, enabled: false }).duration
			).toBe(extent);
		}
	}
});

it('round trips stacked word effects and local overrides in the current format', () => {
	const slot = JSON.stringify({
		...defaultAnimation(11, 6),
		fadeIn: 55,
		additional: [defaultAnimation(11, 1), defaultAnimation(11, 9)]
	});
	const local = JSON.stringify(defaultAnimation(11, 13));
	const [styles] = readStyles({
		styles: [
			{
				target: 'arabic',
				values: { 'animation-11': slot },
				overrides: { 1: { 'animation-11': '' }, 2: { 'animation-11': local } }
			}
		]
	});
	const saved = saveStyles([styles]);
	const [restored] = readStyles(saved);
	expect(restored.getEffectiveValue('animation-11')).toBe(slot);
	expect(restored.getEffectiveValue('animation-11', 1)).toBe('');
	expect(restored.getEffectiveValue('animation-11', 2)).toBe(local);
	expect(readStyles(saved, true)[0].getEffectiveValue('animation-11', 2)).toBe(slot);
});

it('suppresses Hafs word guides in Warsh without clearing the saved choices', ({
	onTestFinished
}) => {
	const slice = vi.spyOn(RiwayahProvider, 'getVerseSlice').mockReturnValue({
		text: 'وَأَنْ',
		words: ['وَأَنْ'],
		sourceWordIndexes: [[0, 1]],
		suffix: '',
		targetAyahs: [1],
		relation: 'mapped'
	});
	const number = vi.spyOn(RiwayahProvider, 'getTranslationVerseNumber').mockReturnValue('1');
	onTestFinished(() => {
		slice.mockRestore();
		number.mockRestore();
	});
	const { project, styles } = target();
	styles!.setStyle('word-phonetics', true);
	styles!.setStyle('word-translation', true);
	styles!.setStyle('riwayah', 'Warsh');
	const row = nativeCaptions(project, 30, [1000, 1100])[0].rows.find((r) => r.id === 'arabic')!;
	expect(row.styles).toMatchObject({ 'word-phonetics': false, 'word-translation': false });
	expect(row.runs.some((run) => run.wordSource)).toBe(false);
	styles!.setStyle('riwayah', 'Hafs');
	const restored = nativeCaptions(project, 30, [1000, 1100])[0].rows.find(
		(r) => r.id === 'arabic'
	)!;
	expect(restored.runs.some((run) => run.wordSource)).toBe(true);
});

it('aligns phonetics and translations to source indices after reopening a partial verse', async () => {
	const { project, styles } = target();
	const clip = project.content.timeline
		.getRecitationTrack()
		.clips.find((c) => c instanceof SubtitleClip)!;
	expect(styles!.findStyle('word-translation')?.value).toBe(false);
	expect(styles!.findStyle('word-phonetics')?.value).toBe(false);
	clip.startWordIndex = 1;
	clip.endWordIndex = 2;
	clip.text = 'اللَّهِ الرَّحْمَٰنِ';
	styles!.setStyle('font-family', 'Hafs');
	styles!.setStyle('word-phonetics', true);
	styles!.setStyleForClips([clip.id], 'word-translation', true);
	styles!.setStyle('word-translation-language', 'Français');
	styles!.setStyle('word-phonetics-size', 24);
	styles!.setStyle('word-translation-size', 32);
	styles!.setStyle('word-phonetics-opacity', 80);
	styles!.setStyle('word-translation-opacity', 60);
	styles!.setStyle('word-phonetics-gap', 3);
	styles!.setStyle('word-translation-gap', 7);
	const loaded = decodeProject(encodeProject(project));
	const frames = nativeCaptions(loaded, 30, [1000, 1100]);
	const verse = Verse.fromJson('1', {
		w: ['bismi', 'llāhi', 'r-raḥmāni'].map((d) => ({ c: '', d, e: '' }))
	});
	const load = vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	const chapter = vi.spyOn(Quran, 'getSurah').mockResolvedValue({ verses: [verse] } as Surah);
	const meanings = vi
		.spyOn(WbwTranslationService, 'loadLanguage')
		.mockResolvedValue({ 1: { 1: [['Au nom', 'd’Allah', 'le Tout Miséricordieux']] } });
	try {
		await resolveWordGuides(frames);
		expect(meanings).toHaveBeenCalledWith('fr');
		const row = frames[0].rows.find((r) => r.id === 'arabic')!;
		expect(row.styles).toMatchObject({
			'word-phonetics-size': 24,
			'word-translation-size': 32,
			'word-phonetics-opacity': 80,
			'word-translation-opacity': 60,
			'word-phonetics-gap': 3,
			'word-translation-gap': 7
		});
		const runs = row.runs;
		expect(runs.flatMap((r) => r.guides ?? [])).toEqual([
			'llāhi',
			'd’Allah',
			'r-raḥmāni',
			'le Tout Miséricordieux'
		]);
	} finally {
		load.mockRestore();
		chapter.mockRestore();
		meanings.mockRestore();
	}
});

it('keeps the previous verse in custom text through a gap until the next subtitle starts', () => {
	const { project } = target();
	const { timeline } = project.content;
	const track = timeline.getRecitationTrack();
	const [first, next] = track.clips.filter((clip) => clip instanceof SubtitleClip);
	first.startTime = 500;
	first.endTime = 1000;
	first.surah = 1;
	first.verse = 7;
	next.startTime = 2000;
	next.endTime = 3000;
	next.surah = 2;
	next.verse = 1;
	track.clips = [first, next];
	const custom = new CustomTextTrack();
	timeline.tracks.push(custom);
	const text = custom.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 4000);
	text.setStyle('text', '<surah>:<verse> (<number>)');
	for (const time of [0, 500, 1000, 1900, 2000, 3500]) {
		const frame = nativeCaptions(project, 30, [time, time + 50])[0];
		const layer = frame.rows.find((row) => row.id === 'custom:' + text.id);
		expect(layer?.runs[0].text).toBe(time < 2000 ? '1:7 (7)' : '2:1 (1)');
	}
});

it('limits range tags to the exported verses even with short neighboring clips', () => {
	const { project } = target();
	const { timeline } = project.content;
	const track = timeline.getRecitationTrack();
	track.clips = [1, 39, 40, 50, 51, 286].map(
		(verse, i) => new SubtitleClip(i * 500, i * 500 + 500, 2, verse, 0, 0, '', [], true, true)
	);
	const custom = new CustomTextTrack();
	timeline.tracks.push(custom);
	const text = custom.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 3000);
	text.setStyle('text', '<min-range>–<max-range>');
	const skipRanges = [{ startTime: 500, endTime: 1000 }];
	for (const { bounds, expected } of [
		{ bounds: { startTime: 0, endTime: 3000 }, expected: '1–286' },
		{ bounds: { startTime: 1000, endTime: 2000 }, expected: '40–50' },
		{ bounds: { startTime: 1100, endTime: 1500 }, expected: '40–40' },
		{ bounds: { startTime: 500, endTime: 2000, skipRanges }, expected: '40–50' }
	]) {
		const frame = nativeCaptions(project, 30, [1200, 1250], bounds)[0];
		expect(frame.rows.find((row) => row.id === 'custom:' + text.id)?.runs[0].text).toBe(expected);
	}
});

it('localizes only the numeric verse overlay tags in editing and saved project rendering', () => {
	const { project } = target();
	const { timeline, videoStyle } = project.content;
	const [first, last] = timeline
		.getRecitationTrack()
		.clips.filter((c) => c instanceof SubtitleClip);
	first.surah = last.surah = 18;
	first.verse = 2;
	last.verse = 110;
	project.detail.verseRange.parts = [{ surah: 18, verseStart: 2, verseEnd: 110 }];
	const global = videoStyle.getStylesOfTarget('global');
	global.setStyle('show-verse-number', true);
	global.setStyle(
		'verse-number-format',
		'আয়াত <number><br><surah>:<verse> (<min-range>–<max-range>) 2026'
	);
	expect(listCaptionRuns(project, first, 'verse-number')[0].text).toBe(
		'আয়াত 2\n18:2 (2–110) 2026'
	);
	global.setStyle('verse-number-numeral-system', 'Bengali');
	const expected = 'আয়াত ২\n১৮:২ (২–১১০) 2026';
	expect(listCaptionRuns(project, first, 'verse-number')[0].text).toBe(expected);
	const loaded = decodeProject(encodeProject(project));
	const frame = nativeCaptions(loaded, 30, [1000, 1100], undefined, undefined, true)[0];
	expect(frame.rows.find((row) => row.id === 'verse-number')?.runs[0].text).toBe(expected);
});

it('reuses the active verse across cuts and falls back on overlapping or reordered tracks', () => {
	const { project } = target();
	const track = project.content.timeline.getRecitationTrack();
	const [first, second] = track.clips.filter((clip) => clip instanceof SubtitleClip);
	track.clips = [first, second];
	first.startTime = 0;
	first.endTime = 1000;
	second.startTime = 1200;
	second.endTime = 2000;
	first.verse = 1;
	second.verse = 2;
	const global = project.content.videoStyle.getStylesOfTarget('global');
	global.setStyle('show-verse-number', true);
	global.setStyle('verse-number-format', '<number>');
	const lookup = vi.spyOn(track, 'getCurrentClip');
	/** @returns {(string | undefined)[]} Verse labels at the tested cuts. */
	const numbers = () =>
		nativeCaptions(project)
			.filter(({ start }) => [0, 1000, 1200, 2000].includes(start))
			.map(({ rows }) => rows.find((row) => row.id === 'verse-number')?.runs[0].text);
	expect(numbers()).toEqual(['1', undefined, '2', undefined]);
	expect(lookup).not.toHaveBeenCalled();
	first.endTime = 2200;
	expect(numbers()).toEqual(['1', '2', '1']);
	expect(lookup).toHaveBeenCalled();
	lookup.mockClear();
	track.clips = [second, first];
	expect(numbers()).toEqual(['1', '2', '1']);
	expect(lookup).toHaveBeenCalled();
	lookup.mockRestore();
});

it('prefixes a translation according to its own first word even across Arabic fragments', () => {
	const { project } = target();
	const { timeline, videoStyle, projectTranslation } = project.content;
	const clip = timeline.getRecitationTrack().clips.find((c) => c instanceof SubtitleClip)!;
	const edition = projectTranslation.addedTranslationEditions[0].name;
	const styles = videoStyle.getStylesOfTarget(edition);
	styles.setStyle('show-verse-number', true);
	styles.setStyle('verse-number-position', 'before');
	styles.setStyle('verse-number-format', '[<number>] ');
	clip.startWordIndex = 1;
	expect(listCaptionRuns(project, clip, edition)[0].text).toBe('[1] ');
	clip.startWordIndex = 0;
	(clip.translations[edition] as VerseTranslation).selectRange('First then last', 1, 2);
	expect(listCaptionRuns(project, clip, edition).some((run) => run.verse)).toBe(false);
});

it('links Arabic verse numbers to the text color by default and preserves a separate color', () => {
	const { project } = target();
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	arabic.setStyle('text-color', '#7558ef');
	arabic.setStyle('verse-number-color', '#deac45');
	expect(arabic.getEffectiveValue('verse-number-use-text-color')).toBe(true);
	for (const linked of [true, false, true]) {
		arabic.setStyle('verse-number-use-text-color', linked);
		const frame = nativeCaptions(project, 30, [1000, 1100])[0];
		const row = frame.rows.find((row) => row.id === 'arabic')!;
		expect(row.styles['verse-number-color']).toBe(linked ? '#7558ef' : '#deac45');
	}
});

it('links new translation numbers and keeps legacy number colors independent after saving', async () => {
	const { project } = target();
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	const translation = project.content.videoStyle.getStylesOfTarget(edition);
	const link = 'verse-number-use-translation-color';
	expect((await VideoStyleFactory.createTranslationStyles(edition)).getEffectiveValue(link)).toBe(
		true
	);
	expect(translation.getEffectiveValue(link)).toBe(false);
	translation.setStyle('text-color', '#7558ef');
	translation.setStyle('verse-number-color', '#deac45');
	for (const linked of [false, true, false]) {
		translation.setStyle(link, linked);
		const copy = decodeProject(encodeProject(project));
		const frame = nativeCaptions(copy, 30, [1000, 1100])[0];
		const row = frame.rows.find((row) => row.id === edition)!;
		expect(row.styles['verse-number-color']).toBe(linked ? '#7558ef' : '#deac45');
	}
});

it('keeps the Arabic verse number with the last word by default and allows normal wrapping', () => {
	const { project } = target();
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	expect(arabic.getEffectiveValue('verse-number-new-line')).toBe(false);
	for (const keep of [true, false]) {
		if (!keep) arabic.setStyle('verse-number-keep-with-word', false);
		const frame = nativeCaptions(project, 30, [1000, 1100])[0];
		const row = frame.rows.find((row) => row.id === 'arabic')!;
		expect(row.styles['verse-number-keep-with-word']).toBe(keep);
	}
});

it('anchors each styled number to the displayed end of the verse without adding a word', () => {
	const { project } = target();
	const { timeline, videoStyle, projectTranslation } = project.content;
	const clip = timeline.getRecitationTrack().clips.find((c) => c instanceof SubtitleClip)!;
	const edition = projectTranslation.addedTranslationEditions[0].name;
	const arabic = videoStyle.getStylesOfTarget('arabic');
	const translation = videoStyle.getStylesOfTarget(edition);
	arabic.setStyle('font-family', 'Hafs');
	arabic.setStyle('mushaf-style', 'Uthmani');
	arabic.setStyle('verse-number-new-line', true);
	translation.setStyle('verse-number-format', '[<number>] ');
	translation.setStyle('verse-number-position', 'before');
	for (const styles of [arabic, translation]) {
		styles.setStyle('show-verse-number', true);
		styles.setStyle('animation-11', JSON.stringify({ variant: 0, sync: 'word' }));
	}
	videoStyle.getStylesOfTarget('global').setStyle('show-verse-number', true);
	const overlay = listCaptionRuns(project, clip, 'verse-number')[0];
	paintWords(project, [overlay.edit!], { italic: true });
	const source = listCaptionRuns(project, clip, 'arabic');
	const number = source.find((run) => run.verse)!;
	expect(number.text).toBe('\n١');
	const prefix = listCaptionRuns(project, clip, edition)[0];
	expect(prefix.text).toBe('[1] ');
	paintWords(project, [number.edit!], { color: '#123456' });
	paintWords(project, [prefix.edit!], { color: '#654321' });
	expect(readWord(project, source.find((run) => run.edit && !run.verse)!.edit!)?.color).not.toBe(
		'#123456'
	);
	translation.setStyle('verse-number-position', 'after');
	expect(listCaptionRuns(project, clip, edition).at(-1)?.edit).toBe(prefix.edit);
	const loaded = decodeProject(encodeProject(project));
	const frame = nativeCaptions(loaded, 30, [1000, 1100], undefined, undefined, true)[0];
	expect(frame.rows.find((row) => row.id === 'verse-number')?.runs[0]).toMatchObject({
		edit: overlay.edit,
		italic: true
	});
	for (const [layer, key, color] of [
		['arabic', number.edit!, '#123456'],
		[edition, prefix.edit!, '#654321']
	]) {
		const row = frame.rows.find((row) => row.id === layer)!;
		expect(row.times).toHaveLength(4);
		expect(row.runs.find((run) => run.verse)).toMatchObject({ edit: key, color, words: [3] });
		expect(readWord(loaded, key)?.color).toBe(color);
	}
	translation.setStyle('verse-number-position', 'before');
	clip.isLastWordsOfVerse = false;
	const partial = nativeCaptions(project, 30, [1000, 1100])[0].rows.find(
		(row) => row.id === edition
	)!;
	expect(partial.runs[0].verse).toBe(true);
	expect(partial.runs[0].words).toEqual([0]);
	expect(partial.times).toHaveLength(4);
	clip.isLastWordsOfVerse = true;
	resetWords(project);
	expect(readWord(project, number.edit!)?.color).toBeNull();
	getProjectSession(project).history.undo();
	expect(readWord(project, number.edit!)?.color).toBe('#123456');
	arabic.setStyle('show-verse-number', false);
	expect(listCaptionRuns(project, clip, 'arabic').some((run) => run.verse)).toBe(false);
});

it('shows which word effects are suspended while the 3D camera drives reading', () => {
	const scope = target();
	applyAnimation(scope, 11, {
		...defaultAnimation(11, 2),
		additional: [defaultAnimation(11, 6), defaultAnimation(11, 13)]
	});
	for (const enabled of [true, false]) {
		applyAnimation(scope, 13, { variant: 2, enabled });
		const slots = animationSlots(scope).filter((slot) => slot.family === 11);
		expect(slots.map((slot) => slot.paused)).toEqual([false, enabled, enabled]);
	}
});

it('keeps individual formatting independent from word timing, locking, clearing animations and undo', () => {
	const scope = target();
	const { project } = scope;
	const track = project.content.timeline.getRecitationTrack();
	const clip = track.clips.find((c) =>
		wordParts(project, c, 'arabic').some((p) => p.words.length >= 2)
	)!;
	const keys = [0, 1].map((i) => JSON.stringify([clip.id, 'arabic', '', i]));
	const editor = wordEditor(project);
	editor.tool = 'brush';
	const appearance = {
		size: 130,
		opacity: 65,
		outlineWidth: 3,
		outlineColor: '#102030',
		shadowColor: '#2e4050',
		backgroundOpacity: 45,
		backgroundColor: '#123456'
	};
	editor.brush = { bold: true, italic: false, underline: true, color: '#123abc', appearance };
	wordGesture(project, keys);
	paintWords(project, [keys[1]], { appearance: { size: 160 } });
	const second = readWord(project, keys[1]);
	expect(second?.appearance).toEqual({ ...appearance, size: 160 });
	expect(readWord(project, keys[0])?.appearance).toEqual(appearance);
	const reopened = decodeProject(encodeProject(project));
	expect(readWord(reopened, keys[1])).toEqual(second);
	applyAnimation(scope, 11, defaultAnimation(11, 11));
	applyAnimation(scope, 11);
	expect(readWord(project, keys[1])).toEqual(second);
	track.locked = true;
	editor.tool = 'eraser';
	wordGesture(project, keys);
	expect(readWord(project, keys[1])).toEqual(second);
	track.locked = false;
	resetWords(project);
	expect(readWord(project, keys[1])?.color).toBeNull();
	getProjectSession(project).history.undo();
	expect(readWord(project, keys[1])).toEqual(second);
});
it('toggles enabled brush styles once per word and keeps decoration settings together', () => {
	const { project } = target();
	const clip = project.content.timeline
		.getRecitationTrack()
		.clips.find((c) => wordParts(project, c, 'arabic').some((p) => p.words.length >= 2))!;
	const keys = [0, 1].map((i) => JSON.stringify([clip.id, 'arabic', '', i]));
	const editor = wordEditor(project);
	editor.brushMode = 'toggle';
	wordGesture(project, [keys[0]]);
	const appearance = { outlineColor: '#123456', outlineWidth: 3, opacity: 0 };
	editor.brush = { bold: true, italic: false, underline: false, color: '#123abc', appearance };
	wordGesture(project, [...keys, keys[0]]);
	expect(readWord(project, keys[0])).toMatchObject({ bold: true, color: '#123abc', appearance });
	editor.brush.appearance = { outlineWidth: 7, opacity: 0 };
	wordGesture(project, keys);
	for (const key of keys) {
		expect(readWord(project, key)).toMatchObject({ bold: false, color: null });
		expect(readWord(project, key)?.appearance).toEqual({
			outlineColor: '#123456',
			outlineWidth: 3
		});
	}
	getProjectSession(project).history.undo();
	expect(readWord(project, keys[1])?.appearance).toEqual(appearance);
	editor.brush.appearance = appearance;
	wordGesture(project, keys);
	expect(readWord(project, keys[0])?.appearance).toBeUndefined();
	expect(readWord(project, keys[1])?.color).toBeNull();
});
it('[QC review] animation-only keeps target word appearance (product decision)', () => {
	const s = target();
	const word = { ...defaultAnimation(11, 2), appearance: { color: '#bb1122', thickness: 15 } };
	applyAnimation(s, 11, word);
	const combo = saveCombination(s, 'red')!;
	const t = target();
	applyAnimation(t, 11, { ...word, appearance: { color: '#225533', thickness: 4 } });
	applyCombination(t, combo, false);

	expect(getAnimation(t, 11)?.appearance).toEqual({ color: '#225533', thickness: 4 });
	applyCombination(t, combo, true);
	expect(getAnimation(t, 11)?.appearance).toEqual(word.appearance);
});

it('keeps each selected clip’s word appearance through a stacked combination, undo and reload', () => {
	const scope = target();
	const clips = scope.project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const local = { ...scope, clips: [clips[1]] };
	const global = { ...defaultAnimation(11, 2), appearance: { color: '#fed321', thickness: 15 } };
	applyAnimation(scope, 11, global);
	const custom = { ...global, appearance: { color: '#abcdef', thickness: 4 } };
	applyAnimation(local, 11, custom);
	const { history } = getProjectSession(scope.project);
	const stack = {
		...defaultAnimation(11, 3),
		additional: [{ ...defaultAnimation(11, 2), fadeIn: 120 }]
	};
	applyCombination(
		{ ...scope, clips },
		{ animations: { 11: stack }, look: { 'wbw-color': '#eeff00' } },
		false
	);
	expect(getAnimation(local, 11)?.additional?.[0]).toMatchObject({
		appearance: custom.appearance,
		fadeIn: 120
	});
	expect(getAnimation({ ...scope, clips: [clips[0]] }, 11)?.additional?.[0].appearance).toEqual(
		global.appearance
	);
	expect(history.undo()).toBe(true);
	expect(getAnimation(local, 11)).toEqual(custom);
	expect(getAnimation(scope, 11)).toEqual(global);
	expect(history.redo()).toBe(true);
	const project = decodeProject(encodeProject(scope.project));
	expect(
		getAnimation({ ...animationScope(project, 'arabic'), clips: local.clips }, 11)?.additional?.[0]
			.appearance
	).toEqual(custom.appearance);
});

it('captures inherited word colors only for full personal looks', () => {
	const source = target(),
		destination = target();
	source.styles!.setStyle('wbw-color', '#553322');
	destination.styles!.setStyle('wbw-color', '#445566');
	applyAnimation(source, 11, defaultAnimation(11, 3));
	const preset = saveCombination(source, 'Capsule')!;
	applyCombination(destination, preset, false);
	expect(getAnimation(destination, 11)?.appearance?.color).toBeUndefined();
	applyCombination(destination, preset, true);
	expect(getAnimation(destination, 11)?.appearance?.color).toBe('#553322');
});

it('keeps new and previously implicit video backgrounds still in preview and export', () => {
	const { project } = target();
	const file = encodeProject(project);
	const implicit = { ...environmentDefaults('staticScene'), mode: 2 };
	file.content.environment = implicit;
	const restored = decodeProject(file);
	for (const source of [project, restored, decodeProject(encodeProject(restored))]) {
		expect(source.content.environment.mode).toBe(0);
		for (const range of [undefined, [0, 4000] as [number, number]]) {
			expect(nativeCaptions(source, 30, range)[0]).not.toHaveProperty('environment');
		}
	}
	expect(implicit.mode).toBe(2);
	file.content.environment = { ...implicit, ambientSpeed: 40 };
	expect(decodeProject(file).content.environment).toEqual(file.content.environment);
	project.content.environment = implicit;
	const explicit = decodeProject(encodeProject(project));
	expect(explicit.content.environment).toEqual(implicit);
	expect(nativeCaptions(explicit, 30)[0].environment).toMatchObject({
		kind: 0,
		mode: 2,
		parallax: 0.6
	});
});

it('keeps the background mode independent of 3D text Parallax', () => {
	const scope = target();
	const c = scope.project.content;
	expect(c.cameraMotion).toEqual([]);
	expect(c.environment).toMatchObject({ kind: 'staticScene', mode: 0 });
	const frame = nativeCaptions(scope.project, 30)[0];
	expect(frame).not.toHaveProperty('camera_motion');
	expect(frame).not.toHaveProperty('environment');
	for (const mode of [0, 1]) {
		c.environment.mode = mode;
		const restored = decodeProject(encodeProject(scope.project));
		expect(restored.content.environment.mode).toBe(mode);
		expect(nativeCaptions(restored, 30)[0]).not.toHaveProperty('environment');
	}
	applyAnimation(scope, 13, { variant: 12 });
	const impact = cameraDefaults('impact', 5000);
	impact.keys = [
		{ time: 0, value: 80 },
		{ time: 600, value: 0 }
	];
	impact.additionalRanges = [{ startTime: 9000, endTime: 9800 }];
	c.cameraMotion.push(impact);
	c.environment.mode = 2;
	c.environment.parallax = 37;
	const copy = decodeProject(encodeProject(scope.project));
	expect(copy.content.cameraMotion[0]).toEqual(impact);
	expect(getAnimation(animationScope(copy, 'arabic'), 13)?.variant).toBe(12);
	const caption = nativeCaptions(copy, 30)[0];
	expect(caption).toMatchObject({
		environment: { kind: 0, mode: 2, parallax: 0.37 },
		camera_motion: [{ kind: 'impact', start: 5000 }, { start: 9000 }]
	});
});

it('keeps independent free camera keys in presets, saved projects, preview and export', () => {
	const { project } = target();
	const motion = cameraDefaults('freeCamera', 3500);
	expect(motion).toMatchObject({ start: 0, end: null, x: 0, y: 0, zoom: 100, rotation: 0 });
	for (const [i, field] of freeFields.entries()) {
		editFreeCamera(motion, field, 0, motion[field], true);
		editFreeCamera(motion, field, 1000 + i, [-15, 20, 245, 230, -12, 24, -720, 78, 25, 75][i]);
	}
	editFreeCamera(motion, 'z', 0, -1600);
	expect(motion.curves!.z!.map((key) => key.value)).toEqual([-1600, 245]);
	motion.curves!.x![0].easing = 'easeIn';
	motion.curves!.zoom![0].easing = 'instant';
	project.content.cameraMotion.push(motion);
	const preset = cameraPreset({ cameraMotion: [motion] });
	const saved = decodeProject(encodeProject(project));
	expect(saved.content.cameraMotion).toEqual([motion]);
	expect(preset.cameraMotion).toEqual([motion]);
	editFreeCamera(preset.cameraMotion![0], 'zoom', 1003, 100);
	expect(motion.curves!.zoom![1].value).toBe(230);
	for (const range of [undefined, [0, 4000] as [number, number]]) {
		expect(nativeCaptions(saved, 30, range)[0]).toMatchObject({
			camera_motion: [
				{
					kind: 'freeCamera',
					x: motion.curves!.x,
					y: motion.curves!.y,
					z: motion.curves!.z,
					pitch: motion.curves!.pitch,
					yaw: motion.curves!.yaw,
					fov: motion.curves!.fov,
					zoom: motion.curves!.zoom,
					rotation: motion.curves!.rotation,
					pivot_x: motion.curves!.pivotX,
					pivot_y: motion.curves!.pivotY
				}
			]
		});
	}
	editFreeCamera(motion, 'x', 0);
	expect(motion.curves!.x).toEqual([{ time: 1000, value: -15, easing: 'easeIn' }]);
	editFreeCamera(motion, 'x', 1000);
	expect(motion.x).toBe(-15);
	expect(motion.curves!.x).toBeUndefined();
});

it('replays only the hovered movement at a paused playhead', () => {
	const { project } = target();
	const c = project.content;
	c.cameraMotion.push(cameraDefaults('drift'));
	const camera = cameraPatch(c, { cameraMotion: [cameraDefaults('impact', 42500)], append: true });
	const preview = Object.assign(() => undefined, { camera });
	const frame = nativeCaptions(project, 30, undefined, undefined, preview)[0];
	expect(frame.camera_motion).toHaveLength(2);
	expect(frame.camera_motion?.[0]).not.toHaveProperty('preview');
	expect(frame.camera_motion?.[1]).toMatchObject({
		kind: 'impact',
		start: 0,
		end: 740,
		preview: true
	});
	expect(c.cameraMotion).toHaveLength(1);
	expect(nativeCaptions(project, 30)[0].camera_motion).toEqual(frame.camera_motion?.slice(0, 1));
});

it('plays the existing 3D reading track only while previewing an environment', () => {
	const scope = target();
	const { project } = scope;
	applyAnimation(scope, 13, { variant: 10 });
	const camera = { environment: environmentDefaults('goldenHall') };
	const preview = Object.assign(() => undefined, { camera });
	const frames = nativeCaptions(project, 30, undefined, undefined, preview);
	const rows = frames.flatMap((f) => f.rows).filter((r) => r.styles['preview-motion'] === 13);
	expect(rows.length).toBeGreaterThan(0);
	expect(rows.every((r) => r.id === 'arabic')).toBe(true);
	expect(project.content.environment.kind).toBe('staticScene');
	expect(
		nativeCaptions(project, 30).some((f) => f.rows.some((r) => 'preview-motion' in r.styles))
	).toBe(false);
});

it('pairs each 3D reading scene with a quiet translation and preserves manual camera moves', async () => {
	const { effectPreview, previewCombination } = await import(
		'$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte'
	);
	const scope = target();
	const { project } = scope;
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	project.content.cameraMotion.push(cameraDefaults('pan'));
	const before = encodeProject(project).content;
	for (const combo of Object.values(cameraCombinations)) {
		const text = combo.animations[13]!;
		const environment = combo.camera!.environment!;
		expect(validAnimation('animation-13', JSON.stringify(text))).toBe(true);
		expect(validScreen(combo.screen!)).toBe(true);
		previewCombination(scope, combo, true);
		expect(effectPreview.value?.camera?.environment).toEqual(environment);
		expect(encodeProject(project).content).toEqual(before);
		effectPreview.value = undefined;
		applyCombination(scope, combo, true);
		const copy = decodeProject(encodeProject(project));
		expect(copy.content.cameraMotion).toEqual([cameraDefaults('pan')]);
		expect(copy.content.environment).toEqual(environment);
		expect(getAnimation(animationScope(copy, 'arabic'), 13)).toEqual(text);
		expect(getAnimation(animationScope(copy, edition), 0)).toEqual(
			combo.translation!.animations[0]
		);
		expect(getAnimation(animationScope(copy, edition), 13)).toBeFalsy();
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(encodeProject(project).content).toEqual(before);
	}
});

it('removes only the preceding 3D preset accents when switching reading scenes', () => {
	const scope = target();
	applyCombination(scope, cameraCombinations.petalDrift, true);
	expect(getAnimation(scope, 11)).toBeDefined();
	applyCombination(scope, cameraCombinations.starAtlas, true);
	expect(getAnimation(scope, 11)).toBeUndefined();
	expect(getAnimation(scope, 4)).toBeDefined();
	applyCombination(scope, cameraCombinations.polarVeil, true);
	expect(getAnimation(scope, 4)).toBeUndefined();
});

it('applies a portable camera combination in one history entry and retains locked movements', () => {
	const scope = target();
	const c = scope.project.content;
	const { history } = getProjectSession(scope.project);
	c.cameraMotion.push({ ...cameraDefaults('pan'), locked: true });
	const scene = cameraCombinations.amberArcade;
	applyCombination(
		scope,
		{
			...scene,
			camera: { ...scene.camera, cameraMotion: [cameraDefaults('handheld')] }
		},
		true
	);
	expect(c.environment.kind).toBe('andalusianPalace');
	expect(c.cameraMotion.map((m) => m.kind)).toEqual(['pan', 'handheld']);
	expect(getAnimation(scope, 13)?.variant).toBe(10);
	expect(history.undo()).toBe(true);
	expect(c.environment.kind).toBe('staticScene');
	expect(c.cameraMotion).toHaveLength(1);
	expect(history.redo()).toBe(true);
	const preset = VideoStylePresetSerializer.serialize(c.videoStyle, new Set(), c);
	const other = target();
	applyCombination(
		other,
		{ animations: {}, look: {}, camera: JSON.parse(JSON.stringify(preset.camera)) },
		true
	);
	expect(other.project.content.environment.kind).toBe('andalusianPalace');
	expect(other.project.content.cameraMotion.map((m) => m.kind)).toEqual(['pan', 'handheld']);
	expect(other.project.content.cameraMotion[0].locked).toBe(false);
	expect(c.cameraMotion[0].locked).toBe(true);
});

it('opens the camera library on the composition without retargeting existing movements', () => {
	const { project } = target();
	project.projectEditorState.stylesEditor.cameraTarget = 'background';
	project.content.cameraMotion.push({ ...cameraDefaults('pan'), target: 'background' });
	const copy = decodeProject(encodeProject(project));
	expect(copy.projectEditorState.stylesEditor.cameraTarget).toBe('composition');
	expect(copy.content.cameraMotion[0].target).toBe('background');
});

it('isolates malformed camera options and keeps all catalogue entries portable', () => {
	const codes = environments.map((kind) => nativeEnvironment(environmentDefaults(kind)).kind);
	expect(codes.slice(0, 11)).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
	expect(new Set(codes).size).toBe(environments.length);
	for (const kind of environments)
		expect(readEnvironment(environmentDefaults(kind))).toEqual(environmentDefaults(kind));
	for (const kind of cameraKinds) {
		const defaults = cameraDefaults(kind);
		expect(defaults.target).toBe('composition');
		expect(defaults.keepZoom).toBe(['zoomIn', 'zoomOut'].includes(kind));
		if (kind === 'freeCamera')
			expect(defaults).toMatchObject({ fadeIn: 0, fadeOut: 0, intensity: 100 });
		else if (defaults.end === null) expect(defaults).toMatchObject({ fadeIn: 500, fadeOut: 500 });
		else expect(defaults.fadeIn + defaults.fadeOut).toBeLessThan(defaults.end);
		expect(readCamera([null, { kind: 'invalid' }, defaults])).toEqual([defaults]);
	}
	const motion = {
		...cameraDefaults('shake'),
		layer: 'C:/media/file.mp4',
		fadeIn: 0,
		fadeOut: 420,
		intensity: Infinity,
		edge: 55
	};
	expect(cameraPreset({ cameraMotion: [motion], append: true })).toMatchObject({
		append: true,
		cameraMotion: [{ layer: 'arabic', fadeIn: 0, fadeOut: 420, intensity: 70, edge: 5 }]
	});
	expect(readEnvironment({ mode: 1, kind: 'missing', depth: 0, parallax: 250 })).toMatchObject({
		kind: 'staticScene',
		mode: 0,
		depth: 25,
		parallax: 100
	});
});

it('moves and trims the second camera range without changing the first one', () => {
	const original = globalState.currentProject;
	const { project } = target();
	try {
		globalState.currentProject = project;
		const c = project.content;
		const motion = cameraDefaults('impact', 1000);
		motion.additionalRanges = [{ startTime: 4000, endTime: 4740 }];
		c.cameraMotion.push(motion);
		const clip = getTimelineAnimationClips().find((v) => v.startTime === 4000)!;
		clip.moveAnimation(8000, clip.duration);
		clip.setEndTime(8900);
		expect(c.cameraMotion[0]).toMatchObject({
			start: 1000,
			end: 1740,
			additionalRanges: [{ startTime: 8000, endTime: 8900 }]
		});
		c.cameraMotion[0].locked = true;
		clip.setStartTime(8300);
		expect(clip.startTime).toBe(8000);
	} finally {
		globalState.currentProject = original;
	}
});

it('migrates a video loop once without extending either end of the clip', () => {
	const file = encodeProject(target().project);
	const video = file.content.timeline.tracks.find((track) => track.type === 'Video')!;
	const audio = file.content.timeline.tracks.find((track) => track.type === 'Audio')!;
	const clip = audio.clips[0];
	const legacy = { ...clip, id: 910001, loopUntilAudioEnd: true };
	Reflect.deleteProperty(legacy, 'loopToClipEnd');
	video.clips.push(legacy);
	const reopened = decodeProject(encodeProject(decodeProject(file)));
	const saved = encodeProject(reopened).content.timeline.tracks.find(
		(track) => track.type === 'Video'
	)!.clips[0];
	expect(saved).toMatchObject({
		startTime: clip.startTime,
		endTime: clip.endTime,
		loopToClipEnd: true
	});
	expect(saved).not.toHaveProperty('loopUntilAudioEnd');
	expect(nativeMedia(reopened).videos[0].repeat).toBe(true);
	video.clips[0].loopToClipEnd = false;
	expect(nativeMedia(decodeProject(file)).videos[0].repeat).toBe(false);
});

it('skips unused camera paths but keeps local and hovered reading effects', () => {
	const scope = target();
	const project = scope.project;
	const { environment, timeline } = project.content;
	environment.mode = 2;
	const id = timeline.getSubtitleTrack().clips[1].id;
	expect(nativePilot(project)).toBeUndefined();
	const hovered = nativePilot(project, (style, clip) =>
		style.id === 'animation-13' && clip === id ? '{"variant":2}' : undefined
	);
	expect(hovered?.map((row) => row.sequence)).toEqual([1]);
	applyAnimation({ ...scope, clips: [id] }, 13, { variant: 2 });
	expect(nativePilot(project)).toEqual(hovered);
	const file = encodeProject(project);
	delete file.content.videoBackgroundSelected;
	expect(decodeProject(file).content.environment.mode).toBe(2);
	environment.follow = 0;
	expect(nativePilot(project)).toBeUndefined();
	expect(nativeCaptions(project, 30, [1000, 1100])[0].camera_path).toBeUndefined();
});

it('only cuts 3D continuity on the captions containing the export limits', () => {
	const scope = target();
	const { project } = scope;
	const track = project.content.timeline.getRecitationTrack();
	track.clips = [1, 2, 3, 4].map(
		(v, i) => new SubtitleClip(i * 1000, i * 1000 + 1000, 1, v, 0, 0, 'نص', [], false, false)
	);
	applyAnimation(scope, 13, { variant: 1 });
	for (const offset of [0, 125.5]) {
		const bounds = { startTime: 1000 + offset, endTime: 3000 - offset };
		const frames = nativeCaptions(project, 30, undefined, bounds);
		for (const clip of track.clips) {
			const rows = frames.find((frame) => frame.start === clip.startTime)!.rows;
			const { styles } = rows.find((row) => row.id === 'arabic')!;
			expect(!!styles['camera-no-prev']).toBe(clip.startTime === 1000);
			expect(!!styles['camera-no-next']).toBe(clip.endTime === 3000);
		}
	}
});

it('matches fractional subtitle boundaries to the microsecond clock of the export', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	const cuts = [0, 1000.0004, 1999.9996, 3000];
	track.clips = [1, 2, 3].map(
		(v, i) => new SubtitleClip(cuts[i], cuts[i + 1], 1, v, 0, 0, 'نص', [], false, false)
	);
	applyAnimation(scope, 13, { variant: 1 });
	for (const offset of [0, 0.0004]) {
		const frames = nativeCaptions(scope.project, 30, undefined, {
			startTime: 1000 + offset,
			endTime: 2000 - offset
		});
		const rows = frames.flatMap((f) => f.rows.filter((r) => r.id === 'arabic'));
		expect(rows.filter((r) => r.styles['camera-no-prev']).map((r) => r.sequence)).toEqual([1]);
		expect(rows.filter((r) => r.styles['camera-no-next']).map((r) => r.sequence)).toEqual([1]);
	}
});

it('keeps excluded captions out of 3D transitions without breaking a cut inside one caption', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	track.clips = [1, 2, 3, 4, 5].map(
		(v, i) => new SubtitleClip(i * 1000, i * 1000 + 1000, 1, v, 0, 0, 'نص', [], false, false)
	);
	applyAnimation(scope, 13, { variant: 1 });
	for (const offset of [0, 125.5]) {
		const frames = nativeCaptions(scope.project, 30, undefined, {
			startTime: 0,
			endTime: 5000,
			cameraRanges: [
				{ start: 0, end: 2000 - offset },
				{ start: 3000 + offset, end: 3500 },
				{ start: 3750, end: 5000 }
			]
		});
		for (const clip of track.clips) {
			const rows = frames.find((frame) => frame.start === clip.startTime)!.rows;
			const { styles } = rows.find((row) => row.id === 'arabic')!;
			expect(!!styles['camera-no-prev']).toBe([0, 3000].includes(clip.startTime));
			expect(!!styles['camera-no-next']).toBe([2000, 5000].includes(clip.endTime));
		}
	}
});

it('isolates export edges inside a millisecond gap bridged by the 3D camera', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	track.clips = [1, 2, 3].map(
		(v, i) => new SubtitleClip(i * 1000, i * 1000 + 999, 1, v, 0, 0, 'نص', [], false, false)
	);
	applyAnimation(scope, 13, { variant: 1 });
	for (const offset of [0, 0.5, 1]) {
		const frames = nativeCaptions(scope.project, 30, undefined, {
			startTime: 999 + offset,
			endTime: 1999 + offset
		});
		const row = frames.find((f) => f.start === 1000)!.rows.find((r) => r.id === 'arabic')!;
		expect(row.styles).toMatchObject({ 'camera-no-prev': true, 'camera-no-next': true });
	}
});

it('keeps the first 3D sequence of a visual merge when seeking into its middle', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	const clips = [0, 1, 2, 3].map(
		(i) => new SubtitleClip(i * 1000, i * 1000 + 1000, 1, 1, i, i, 'نص', [], false, false)
	);
	track.clips = clips;
	expect(track.applyVisualMerge(clips.slice(1, 3), 'arabic')).toBe(true);
	applyAnimation(scope, 13, { variant: 1 });
	for (const start of [2100, 1100, 2100]) {
		const [frame] = nativeCaptions(scope.project, 30, [start, start + 10]);
		expect(frame.rows.find((row) => row.id === 'arabic')).toMatchObject({
			ranges: [[1000, 3000]],
			sequence: 1
		});
	}
});

it('preserves both neighbors for long relative 3D motions on a narrow editing page', () => {
	const scope = target();
	const track = scope.project.content.timeline.getRecitationTrack();
	track.clips = [1, 2, 3].map(
		(v, i) => new SubtitleClip(i * 10000, i * 10000 + 10000, 1, v, 0, 0, 'نص', [], false, false)
	);
	expect(nativeCaptions(scope.project, 30, [10500, 11500, 'neighbors'])).toEqual(
		nativeCaptions(scope.project, 30, [10500, 11500])
	);
	applyAnimation(scope, 13, { variant: 1, camera: { relative: 1, ratio: 50 } });
	for (const t of [19000, 11000]) {
		const page = nativeCaptions(scope.project, 30, [t - 500, t + 500, 'neighbors']);
		for (const edge of [9998.99, 20001.01]) {
			const frame = page.find((f) => f.start <= edge && edge < f.end);
			expect(frame?.rows.some((row) => row.id === 'arabic')).toBe(true);
		}
	}
});

it('keeps pilot groups across pages and serializes ambient settings for the native renderer', () => {
	const scope = target();
	applyAnimation(scope, 13, { variant: 10 });
	scope.project.content.environment = { ...environmentDefaults('goldenHall'), ambient: 2 };
	const project = decodeProject(encodeProject(scope.project));
	const pilot = nativePilot(project)!;
	const full = nativeCaptions(project);
	const page = nativeCaptions(project, 30, [1000, 1100], undefined, undefined, false, pilot);
	expect(pilot.length).toBeGreaterThan(1);
	expect(page.length).toBeLessThan(full.length);
	expect(page[0].camera_path).toBe(pilot);
	const inspector = nativeCaptions(project, 30, [1000, 1100], undefined, undefined, false, []);
	expect(inspector[0].rows).toEqual(page[0].rows);
	expect(inspector[0].camera_path).toEqual([]);
	const next = nativeCaptions(project, 30, [4000, 5000], undefined, undefined, false, 42);
	expect(next[0].camera_path_id).toBe(42);
	expect(next[0].camera_path).toBeUndefined();
	expect(nativeCaptions(project, 30, [4000, 5000])[0].camera_path).toEqual(pilot);
	expect(page[0].environment).toMatchObject({
		ambient: 2,
		ambient_strength: 0.35,
		ambient_speed: 0.35
	});
	expect(full[0].camera_path).toBeUndefined();
	expect(full[0].camera_path_id).toBeUndefined();
	for (const r of pilot) {
		const row = full
			.flatMap((c) => c.rows)
			.find((row) => row.id === r.id && row.sequence === r.sequence);
		expect([r.ranges, r.times, r.links]).toEqual([row?.ranges, row?.times, row?.links]);
	}
});

it('keeps a custom camera target and rejects partial presets until all targets are resolved', () => {
	const scope = target();
	const c = scope.project.content;
	const track = new CustomTextTrack();
	const text = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	track.clips.push(text);
	c.timeline.tracks.push(track);
	const layer = 'custom:' + text.id;
	const preset = cameraPreset({
		cameraMotion: [cameraDefaults('impact'), { ...cameraDefaults('shake'), target: 'text', layer }],
		environment: environmentDefaults('goldenHall')
	});
	expect(cameraPatch(c, preset).cameraMotion?.[1].layer).toBe(layer);
	track.locked = true;
	expect(cameraPatch(c, preset)).toEqual({});
	const other = target();
	other.project.content.cameraMotion.push(cameraDefaults('pan'));
	const combo = { ...cameraCombinations.amberArcade, camera: preset };
	applyCombination(other, combo, true);
	expect(getAnimation(other, 13)).toBeFalsy();
	expect(other.project.content.cameraMotion.map((m) => m.kind)).toEqual(['pan']);
	expect(other.project.content.environment.kind).toBe('staticScene');
	const resolved = cameraTargets(preset, new Map([[layer, 'arabic']]));
	applyCombination(other, { ...combo, camera: resolved }, true);
	expect(other.project.content.cameraMotion[1].layer).toBe('arabic');
	expect(other.project.content.environment.kind).toBe('goldenHall');
	expect(
		cameraPatch(c, {
			environment: { ...environmentDefaults('darkness'), pilot: 'missing-translation' }
		})
	).toEqual({});
});

it('auditions a customized movement in place instead of adding it twice', async () => {
	const { effectPreview, previewCombination } = await import(
		'$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte'
	);
	const scope = target();
	const stack = scope.project.content.cameraMotion;
	stack.push({ ...cameraDefaults('shake'), intensity: 17 }, cameraDefaults('pan'));
	previewCombination(
		scope,
		{ animations: {}, look: {}, camera: { append: true, cameraMotion: [stack[0]] } },
		true
	);
	const frame = nativeCaptions(scope.project, 30, undefined, undefined, effectPreview.value)[0];
	expect(frame.camera_motion).toHaveLength(2);
	expect(frame.camera_motion?.[0]).toMatchObject({ preview: true, intensity: 17 });
	expect(frame.camera_motion?.[1]).not.toHaveProperty('preview');
	effectPreview.value = undefined;
});
