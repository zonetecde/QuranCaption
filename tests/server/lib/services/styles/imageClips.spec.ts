import { beforeEach, expect, it } from 'vitest';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { clipValue } from '$lib/core/clipParameters';
import { getImageClips, importImageClips } from '$lib/services/styles/imageClips';
import { applyStylePresetToProject } from '$lib/services/styles/StylePresetApplicationService';

beforeEach(() => initializeClassRegistry());
it('preserves local animation, image dimensions and selective preset inclusion', async () => {
	const content = new ProjectContent();
	const map = importImageClips(content, [
		{
			type: 'Asset',
			filePath: 'logo.png',
			id: 21,
			startTime: 0,
			endTime: 1000,
			adjustments: { naturalSize: true, y: 10, zoomX: 25, zoomY: 25 }
		},
		{
			type: 'Asset',
			filePath: 'logo.png',
			id: 22,
			startTime: 2000,
			endTime: 4000,
			adjustments: { aboveOverlay: true },
			curves: {
				opacity: [
					{ time: 0, value: 80 },
					{ time: 800, value: 40 }
				]
			}
		}
	]);
	const [first, second] = getImageClips(content);
	expect([...map.values()].flat()).toEqual([`media:${first.id}`, `media:${second.id}`]);
	expect(first.adjustments).toMatchObject({ y: 10, zoomX: 25, zoomY: 25, naturalSize: true });
	expect(clipValue(second, 'opacity', 400)).toBeCloseTo(60);
	content.overlayLayerOrder = ['arabic', `media:${second.id}`];
	const preset = content.videoStyle.exportStylesData(new Set([second.id]), content);
	expect(preset.imageClips).toHaveLength(1);
	applyStylePresetToProject({
		projectContent: content,
		data: preset
	});
	expect(content.assets).toHaveLength(1);
	const copy = getImageClips(content).find((c) => c !== first && c !== second)!;
	expect(copy.id).not.toBe(second.id);
	expect(copy.curves).toEqual(second.curves);
	expect(copy.adjustments).toEqual(second.adjustments);
	expect(content.overlayLayerOrder.slice(0, 2)).toEqual(['arabic', `media:${copy.id}`]);
});
