import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { beforeEach, describe, expect, it } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';

import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import {
	applyStylePresetToProject,
	getPresetTranslationTargets
} from '$lib/services/styles/StylePresetApplicationService';
import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
describe('StylePresetApplicationService', () => {
	beforeEach(() => initializeClassRegistry());

	it('reads custom clips and their layer order across all custom tracks', () => {
		const tracks = [new CustomTextTrack(), new CustomTextTrack()];
		const clips = [new CustomTextClip(), new CustomTextClip()];
		for (const [index, track] of tracks.entries()) {
			clips[index].id = index + 10;
			track.clips.push(clips[index]);
		}
		const content = new ProjectContent(new Timeline(tracks));
		expect(getCustomStyleClips(content)).toEqual(clips);
		expect(getOverlayLayerOrder(content)).toEqual(
			expect.arrayContaining(['custom:10', 'custom:11'])
		);
	});

	it('applies preset data to an explicit project without global state', () => {
		const source = new VideoStyle();
		source.styles = [
			new StylesData('global', [
				new Category({ id: 'overlay', styles: [new Style({ id: 'overlay-opacity', value: 0.4 })] }),
				new Category({ id: 'surah-name', styles: [new Style({ id: 'surah-size', value: 40 })] })
			]),
			new StylesData('arabic', [
				new Category({ id: 'text', styles: [new Style({ id: 'font-size', value: 95 })] })
			]),
			new StylesData('source-edition', [
				new Category({ id: 'text', styles: [new Style({ id: 'font-size', value: 52 })] })
			])
		];

		const customClip = new CustomTextClip(VideoStyleFactory.createCustomCategory());
		const sourceTrack = new CustomTextTrack();
		sourceTrack.clips.push(customClip);
		const data = source.exportStylesData(
			new Set([customClip.id]),
			new ProjectContent(new Timeline([sourceTrack]))
		);
		const target = new VideoStyle();
		target.styles = [
			new StylesData('global'),
			new StylesData('arabic'),
			new StylesData('project-edition')
		];
		const translations = new ProjectTranslation();
		translations.addedTranslationEditions = [{ name: 'project-edition' } as Edition];
		const content = new ProjectContent(
			new Timeline([new CustomTextTrack()]),
			[],
			translations,
			target
		);
		content.overlayLayerOrder = [
			'reciter-name',
			'arabic',
			'project-edition',
			'surah-name',
			'verse-number'
		];

		applyStylePresetToProject({
			projectContent: content,
			data,
			translationAssignments: { 'project-edition': 'source-edition' }
		});

		expect(getPresetTranslationTargets(data)).toEqual(['source-edition']);
		const layerOrder = getOverlayLayerOrder(content);
		expect(content.overlayLayerOrder).toEqual(layerOrder);
		expect(layerOrder.indexOf('surah-name')).toBeLessThan(layerOrder.indexOf('arabic'));
		expect(layerOrder.indexOf('surah-name')).toBeLessThan(layerOrder.indexOf('project-edition'));
		expect(target.getStylesOfTarget('global').findStyle('overlay-opacity')?.value).toBe(0.4);
		expect(target.getStylesOfTarget('global').findStyle('surah-size')?.value).toBe(40);
		expect(target.getStylesOfTarget('arabic').findStyle('font-size')?.value).toBe(95);
		expect(target.getStylesOfTarget('project-edition').findStyle('font-size')?.value).toBe(52);
		expect(getCustomStyleClips(content)).toHaveLength(1);
		expect(getCustomStyleClips(content)[0]).toBeInstanceOf(CustomTextClip);
		expect(getCustomStyleClips(content)[0].id).not.toBe(customClip.id);
		const importedClipId = getCustomStyleClips(content)[0].id;
		content.overlayLayerOrder = [
			'arabic',
			`custom:${importedClipId}`,
			'surah-name',
			'project-edition',
			'reciter-name',
			'verse-number'
		];
		const exported = target.exportStylesData(new Set([importedClipId]), content);
		expect(exported.overlayLayerOrder).toEqual(getOverlayLayerOrder(content));
		applyStylePresetToProject({
			projectContent: content,
			data: exported
		});
		const newClipId = getCustomStyleClips(content).find((c) => c.id !== importedClipId)!.id;
		expect(
			content.overlayLayerOrder.filter((id) =>
				['arabic', 'custom:' + newClipId, 'surah-name', 'project-edition'].includes(id)
			)
		).toEqual(['arabic', `custom:${newClipId}`, 'surah-name', 'project-edition']);
		expect(exported.customClips).toHaveLength(1);
	});
});
