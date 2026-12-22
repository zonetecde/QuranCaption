import { beforeAll, expect, it } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import { screenKinds, screenDefaults, validScreen } from '$lib/core/screenEffects';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
import {
	getOverlayLayerOrder,
	toggleLayer,
	placeLayer
} from '$lib/services/styles/OverlayLayerService';
import { applyStylePresetToProject } from '$lib/services/styles/StylePresetApplicationService';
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
		expect(scene.screen.map((e) => e.code)).toEqual(screenKinds.map((_, i) => i));
		expect(
			scene.screen.every(
				(e) => e.end === duration * 1000 && e.protection === 1 && e.knobs.length === 8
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
		protect: false
	});
	expect(nativeMedia(project).screen[0]).toMatchObject({
		start: 4000,
		end: 6000,
		intensity: [{ time: 100, value: 0.4 }],
		fadeIn: 250,
		protection: 0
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
