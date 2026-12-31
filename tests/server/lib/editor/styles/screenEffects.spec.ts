import { effectKeyPatch } from '$lib/core/keyframes';
import { beforeAll, expect, it } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import { screenKinds, screenDefaults, validScreen } from '$lib/core/screenEffects';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import {
	addScreens,
	deselectScreen,
	editScreen,
	screenChoice
} from '$lib/editor/styles/screenEffects';
import {
	getOverlayLayerOrder,
	toggleLayer,
	placeLayer
} from '$lib/services/styles/OverlayLayerService';
import { applyStylePresetToProject } from '$lib/services/styles/StylePresetApplicationService';
import { appendTimedOverlayRange, screenTiming } from '$lib/services/styles/TimedOverlayRanges';
import { nativeMedia } from '$lib/render/nativeProject';
import tutorial from '../../../../fixtures/projects/1774428451900961.json';

beforeAll(() => initializeClassRegistry());

it.each(['recitation', 'speech'] as const)(
	'round trips every screen layer and its native projection in %s',
	async (kind) => {
		const project =
			kind === 'recitation'
				? decodeProject(tutorial)
				: new Project(
						new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, kind),
						await ProjectContent.getDefaultProjectContent(kind)
					);
		const { content } = project;
		const duration = nativeMedia(project).duration;
		const effects = screenKinds.map(screenDefaults);
		expect(effects.every(validScreen)).toBe(true);
		const last = addScreens(content, effects);
		const scene = nativeMedia(project);
		expect(scene.duration).toBe(duration);
		const end = duration * 1000 + 10_000;
		const extended = nativeMedia(project, 30, undefined, undefined, undefined, end);
		expect(extended.screen.every((effect) => effect.end === end)).toBe(true);
		expect(extended.duration).toBe(duration);
		expect(scene.screen.map((e) => e.code)).toEqual(screenKinds.map((_, i) => i));
		expect(
			scene.screen.every(
				(e) => e.end === duration * 1000 && e.protection === 0 && e.knobs.length === 8
			)
		).toBe(true);
		expect(getOverlayLayerOrder(content).at(-1)).toBe(last);
		expect(
			nativeMedia(project, 30, undefined, screenDefaults('glass')).screen.at(-1)?.preview
		).toBe(true);
		expect(nativeMedia(project).screen).toEqual(scene.screen);
		const reloaded = decodeProject(encodeProject(project));
		expect(nativeMedia(reloaded).screen).toEqual(scene.screen);
		expect(nativeMedia(project.clone()).screen).toEqual(scene.screen);
		for (const id of Object.keys(content.screenEffects)) toggleLayer(content, id, 'hidden');
		expect(nativeMedia(project).screen).toEqual([]);
	}
);

it('inserts refraction around text, restores layer order and honours locks', () => {
	const project = decodeProject(tutorial);
	const { content } = project;
	const history = getProjectSession(project).history;
	const id = addScreens(content, [screenDefaults('glass')]);
	const other = addScreens(content, [content.screenEffects[id]]);
	const order = getOverlayLayerOrder(content);
	placeLayer(content, id, 'arabic', false);
	expect(getOverlayLayerOrder(content).indexOf(id)).toBeLessThan(
		getOverlayLayerOrder(content).indexOf('arabic')
	);
	expect(history.undo()).toBe(true);
	expect(getOverlayLayerOrder(content)).toEqual(order);
	expect(history.redo()).toBe(true);
	editScreen(content, id, {
		start: 4000,
		end: 6000,
		keys: [{ time: 100, value: 40 }],
		fadeIn: 250,
		protect: true
	});
	expect(nativeMedia(project).screen[0]).toMatchObject({
		start: 4000,
		end: 6000,
		intensity: [{ time: 100, value: 0.4 }],
		fadeIn: 250,
		protection: 1
	});
	expect(content.screenEffects[other].start).toBe(0);
	toggleLayer(content, id, 'locked');
	editScreen(content, id);
	placeLayer(content, id, other, true);
	expect(content.screenEffects[id].start).toBe(4000);
	const preset = VideoStylePresetSerializer.serialize(content.videoStyle, new Set(), content);
	const copy = decodeProject(tutorial);
	applyStylePresetToProject({ projectContent: copy.content, data: preset });
	expect(nativeMedia(copy).screen).toEqual(nativeMedia(project).screen);
	const target = decodeProject(tutorial);
	applyStylePresetToProject({
		projectContent: target.content,
		data: { ...preset, groups: ['layers'] }
	});
	expect(nativeMedia(target).screen).toHaveLength(0);
	editScreen(content, other);
	expect(getOverlayLayerOrder(content)).not.toContain(other);
	history.undo();
	expect(getOverlayLayerOrder(content).at(-1)).toBe(other);
});

it('remembers deselected effects only for the open project until reset', () => {
	const { content } = decodeProject(tutorial);
	const defaults = screenDefaults('snow');
	const custom = { ...defaults, intensity: 47, controls: { ...defaults.controls, size: 21 } };
	const id = addScreens(content, [custom]);
	deselectScreen(content, id);
	expect(content.screenEffects[id]).toBeUndefined();
	expect(screenChoice(content, 'snow')).toEqual(custom);
	expect(screenChoice(decodeProject(tutorial).content, 'snow')).toEqual(defaults);
	const restored = addScreens(content, [screenChoice(content, 'snow')]);
	editScreen(content, restored, defaults);
	deselectScreen(content, restored);
	expect(screenChoice(content, 'snow')).toEqual(defaults);
});

it('previews a screen preset and replaces only unlocked effects in one undo step', () => {
	const project = decodeProject(tutorial);
	const { content } = project;
	const history = getProjectSession(project).history;
	const locked = addScreens(content, [screenDefaults('glass')]);
	toggleLayer(content, locked, 'locked');
	const old = addScreens(content, [screenDefaults('snow')]);
	const hidden = addScreens(content, [screenDefaults('stars')]);
	toggleLayer(content, hidden, 'hidden');
	const order = getOverlayLayerOrder(content);
	const preset = [screenDefaults('fog'), screenDefaults('rain')];
	const preview = nativeMedia(project, 30, undefined, preset);
	expect(preview.screen.map((fx) => fx.preview)).toEqual([false, true, true]);
	expect(getOverlayLayerOrder(content)).toEqual(order);
	addScreens(content, preset, true);
	expect(content.screenEffects[old]).toBeUndefined();
	expect(content.screenEffects[hidden]).toBeUndefined();
	expect(content.screenEffects[locked].kind).toBe('glass');
	expect(nativeMedia(project).screen.map((fx) => fx.code)).toEqual(
		preview.screen.map((fx) => fx.code)
	);
	expect(history.undo()).toBe(true);
	expect(getOverlayLayerOrder(content)).toEqual(order);
	expect(content.layerFlags[hidden].hidden).toBe(true);
});

it('keeps multiple appearances on one screen layer and renders overlaps only once', () => {
	const p = decodeProject(tutorial);
	const id = addScreens(p.content, [screenDefaults('glass')]);
	const ranges = appendTimedOverlayRange([{ startTime: 1000, endTime: 2000 }]);
	editScreen(p.content, id, screenTiming(ranges));
	const out = nativeMedia(p).screen;
	expect(out).toMatchObject([
		{ start: 1000, end: 2000 },
		{ start: 3000, end: 6000 }
	]);
	expect(out[1].z).toBe(out[0].z);
	expect(nativeMedia(decodeProject(encodeProject(p))).screen).toEqual(out);
	expect(nativeMedia(p, 30, undefined, id).screen).toHaveLength(1);
	editScreen(p.content, id, screenTiming([...ranges, { startTime: 1500, endTime: 3500 }]));
	expect(nativeMedia(p).screen).toMatchObject([{ start: 1000, end: 6000 }]);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(nativeMedia(p).screen).toEqual(out);
});

it('keeps independent speed, opacity and appearance curves across edits and project reloads', () => {
	const project = decodeProject(tutorial);
	const id = addScreens(project.content, [screenDefaults('fireflies')]);
	const fx = project.content.screenEffects[id];
	for (const [field, value] of [
		['speed', 250],
		['opacity', 50],
		['glow', 30]
	] as const) {
		editScreen(project.content, id, effectKeyPatch(fx, field, 500, value));
	}
	expect(validScreen(fx)).toBe(true);
	expect(validScreen({ ...fx, parameters: { speed: [{ time: 0, value: 301 }] } })).toBe(false);
	const scene = nativeMedia(decodeProject(encodeProject(project))).screen.at(-1)!;
	expect(scene.speed).toEqual([{ time: 500, value: 2.5 }]);
	expect(scene.opacity).toEqual([{ time: 500, value: 0.5 }]);
	expect(scene.knobs[2]).toEqual([{ time: 500, value: 0.3 }]);
	editScreen(project.content, id, effectKeyPatch(fx, 'glow', 500));
	expect(nativeMedia(project).screen.at(-1)?.knobs[2]).toBe(0.62);
	expect(fx.parameters?.speed).toHaveLength(1);
});
