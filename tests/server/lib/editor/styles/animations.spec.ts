import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { VideoStyle } from '$lib/classes/styles';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import { beforeAll, expect, it } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { animationKeys, parseAnimation } from '$lib/classes/styles/definitions/animations';
import { readStyles } from '$lib/classes/styles/styleDocument';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import type { EffectScope } from '$lib/editor/styles/styleEffects';
import {
	animationName,
	animationScope,
	applyAnimation,
	applyCombination,
	combinationName,
	orientCombination,
	combinationPatch,
	combinations,
	defaultAnimation,
	getAnimation,
	inheritAnimation,
	saveCombination,
	variantCount
} from '$lib/editor/styles/animations';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { locales } from '$lib/i18n/i18n-util';
import { setLocale } from '$lib/i18n/i18n-svelte';
import tutorial from '../../../../../static/tutorial/1774428451900961.json';

beforeAll(() => initializeClassRegistry());

/** @returns {EffectScope} Fresh project with aligned verses and a translation. */
function target(): EffectScope {
	const project = decodeProject(tutorial);
	const layer = 'arabic';
	return { project, layer, clips: [], styles: project.content.videoStyle.getStylesOfTarget(layer) };
}

it.each(locales)(
	'resolves all 120 labels, both directions and all combinations in %s',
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
				if (family !== 1) count++;
			}
		}
		expect(count).toBe(120);
		for (const index of combinations.keys()) expect(combinationName(index).trim()).toBeTruthy();
	}
);

it('limits full looks to declared properties and groups each application into one transaction', () => {
	const scope = target();
	const { history } = getProjectSession(scope.project);
	const before = encodeProject(scope.project).content;
	for (const combo of combinations) {
		const plain = combinationPatch(scope, combo, false);
		const full = combinationPatch(scope, combo, true);
		expect(full).toEqual({ ...plain, ...combo.look });
		expect(full).not.toHaveProperty('font-family');
		expect(full).not.toHaveProperty('vertical-position');
		applyCombination(scope, combo, true);
		for (const [slot, animation] of Object.entries(combo.animations))
			expect(getAnimation(scope, Number(slot))).toEqual(animation);
		for (const [key, value] of Object.entries(combo.look))
			expect(scope.styles!.getEffectiveValue(key as keyof typeof combo.look)).toBe(value);
		expect(history.undo()).toBe(true);
		expect(encodeProject(scope.project).content).toEqual(before);
	}
	expect(history.redo()).toBe(true);
	expect(getAnimation(scope, 0)).toEqual(combinations.at(-1)!.animations[0]);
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

it('targets the speech paragraph and transfers a personal composition through settings', async () => {
	const project = new Project(
		new ProjectDetail('Lesson', 'Speaker', undefined, undefined, undefined, null, null, 'speech')
	);
	project.content.videoStyle = await VideoStyle.getDefaultVideoStyle([], 'speech');
	const scope = animationScope(project, 'arabic');
	applyCombination(scope, combinations[12], true);
	expect(getAnimation(scope, 3)).toEqual({ variant: 1 });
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
	applyCombination(animationScope(project, 'surah-name'), combinations[8], true);
	const loaded = decodeProject(encodeProject(project));
	expect(getAnimation(animationScope(loaded, layer), 0)).toEqual({ variant: 1, duration: 1000 });
	expect(getAnimation(animationScope(loaded, 'surah-name'), 0)).toEqual({
		variant: 15,
		duration: 1000
	});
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
	expect(parseAnimation(effectPreview.value?.(slot, 33))).toEqual({ variant: 1, duration: 1000 });
	expect(encodeProject(scope.project).content).toEqual(before);
	expect(history.undo()).toBe(false);
	effectPreview.value = undefined;
});

it('rejects invalid variants, controls and malformed definitions before loading the native scene', () => {
	for (const value of [
		'{',
		'{"variant":8}',
		'{"variant":3,"origin":[0]}',
		'{"variant":2,"repeat":-1}',
		'{"variant":2,"sync":"guess"}'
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
