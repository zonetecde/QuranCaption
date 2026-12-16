import { beforeEach, expect, it } from 'vitest';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Project } from '$lib/classes/project/Project';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { clipValue } from '$lib/core/clipParameters';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { nativeMedia } from '$lib/render/nativeProject';
import { getImageClips, importImageClips } from '$lib/services/styles/imageClips';
import { applyStylePresetToProject } from '$lib/services/styles/StylePresetApplicationService';
import { VideoStyleSchemaService } from '$lib/classes/styles/VideoStyleSchemaService';

beforeEach(() => initializeClassRegistry());

const image = {
	type: 'Custom Image',
	id: 21,
	startTime: 0,
	endTime: 1000,
	duration: 1000,
	category: {
		styles: [
			{ id: 'filepath', value: 'logo.png' },
			{ id: 'above-overlay', value: true },
			{ id: 'always-show', value: false },
			{
				id: 'time-ranges',
				value: [
					{ startTime: 0, endTime: 1000 },
					{ startTime: 2000, endTime: 4000 }
				]
			},
			{ id: 'vertical-position', value: 108 },
			{ id: 'scale', value: 0.25 },
			{ id: 'opacity', value: 0.8, keyframes: [{ time: 2500, value: 0.4 }] }
		]
	}
};

it('preserves local animation, image dimensions and selective preset inclusion', async () => {
	const content = new ProjectContent();
	const map = importImageClips(content, [image], 200);
	const [first, second] = getImageClips(content);
	expect(map.get('custom:21')).toEqual([`media:${first.id}`, `media:${second.id}`]);
	expect(first.adjustments).toMatchObject({ y: 10, zoomX: 25, zoomY: 25, naturalSize: true });
	expect(clipValue(second, 'opacity', 400)).toBeCloseTo(60);
	content.overlayLayerOrder = ['arabic', `media:${second.id}`];
	const preset = content.videoStyle.exportStylesData(new Set([second.id]), content);
	expect(preset.imageClips).toHaveLength(1);
	applyStylePresetToProject({
		projectContent: content,
		data: preset,
		schema: await VideoStyleSchemaService.load()
	});
	expect(content.assets).toHaveLength(1);
	const copy = getImageClips(content).find((c) => c !== first && c !== second)!;
	expect(copy.id).not.toBe(second.id);
	expect(copy.curves).toEqual(second.curves);
	expect(copy.adjustments).toEqual(second.adjustments);
	expect(content.overlayLayerOrder.slice(0, 2)).toEqual(['arabic', `media:${copy.id}`]);
});

it.each(['speech', 'recitation'] as const)(
	'migrates %s watermarks once and follows subsequent edits',
	async (kind) => {
		const content = await ProjectContent.getDefaultProjectContent(kind);
		const file = encodeProject(
			new Project(
				new ProjectDetail('logo', '', undefined, undefined, undefined, undefined, undefined, kind),
				content
			)
		);
		file.content.timeline.tracks
			.find((track) => track.type === 'CustomClip')!
			.clips.push(image, {
				...image,
				id: 22,
				category: {
					styles: [
						{ id: 'filepath', value: 'logo.png' },
						{ id: 'always-show', value: true },
						{ id: 'above-overlay', value: false }
					]
				}
			});
		file.content.overlayLayerOrder = ['arabic', 'custom:21', 'custom:22'];
		const project = decodeProject(encodeProject(decodeProject(file)));
		const clips = getImageClips(project.content);
		expect(clips).toHaveLength(3);
		const watermark = clips.find((clip) => clip.loopUntilAudioEnd)!;
		expect(watermark.adjustments.aboveOverlay).toBe(false);
		const media = nativeMedia(project);
		const logo = media.videos.find((clip) => clip.id !== watermark.id)!;
		expect(logo.appearance.settings).toMatchObject({ overlayZ: 3, naturalSize: true });
		expect(media.videos.find((clip) => clip.id === watermark.id)?.end).toBe(4);
		expect(
			media.videos.filter((clip) => clip.id !== watermark.id).map((clip) => [clip.start, clip.end])
		).toEqual([
			[0, 1],
			[2, 4]
		]);
		expect(project.content.assets).toHaveLength(1);
	}
);
