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
import globalStyleDefinitions from '$lib/classes/styles/definitions/globalStyles';
import type { RawCategoryDefinition } from '$lib/services/styles/StyleDefinitionCatalog';

const schema = {
	globalDefaults: globalStyleDefinitions as RawCategoryDefinition[],
	subtitleDefaults: [],
	compositeDefaults: []
};

describe('StylePresetApplicationService', () => {
	beforeEach(() => initializeClassRegistry());
	it.each([true, false])(
		'discards obsolete media and transition styles when preset settings are present: %s',
		(includePreservedStyles) => {
			const values = {
				'video-clip-transition': 'crossfade',
				'video-clip-transition-duration': 1200
			};
			const previous = new StylesData('global', [
				new Category({
					id: 'general',
					styles: Object.entries(values).map(([id, value]) => new Style({ id, value }))
				})
			]);
			const target = new VideoStyle();
			target.styles = [previous];
			previous.overrides[8] = { 'overlay-opacity': 0.6 };
			previous.overrideKeyframes[8] = { 'overlay-opacity': [{ time: 100, value: 0.7 }] };
			const source = new VideoStyle();
			source.styles = [
				new StylesData('global', [
					new Category({
						id: 'general',
						styles: [
							...(includePreservedStyles
								? Object.keys(values).map((id) => new Style({ id, value: 0 }))
								: []),
							new Style({ id: 'fade-duration', value: 300 })
						]
					})
				])
			];
			source.styles[0].categories[0].styles.push(new Style({ id: 'media-scale', value: 150 }));
			Object.assign(source.styles[0].overrides, {
				7: { 'media-scale': 200, 'overlay-opacity': 0.4 }
			});
			Object.assign(source.styles[0].overrideKeyframes, {
				7: { 'media-position-x': [{ time: 1000, value: 80 }] }
			});
			const content = new ProjectContent(
				new Timeline([new CustomTextTrack()]),
				[],
				new ProjectTranslation(),
				target
			);
			applyStylePresetToProject({
				schema,
				projectContent: content,
				data: { videoStyle: JSON.parse(JSON.stringify(source)), customClips: [] }
			});
			const actual = target.getStylesOfTarget('global');
			for (const id of Object.keys(values)) {
				expect(actual.categories[0].styles.some((style) => style.id === id)).toBe(false);
			}
			expect(actual.categories[0].styles.some((s) => s.id === 'media-scale')).toBe(false);
			expect(actual.overrides[7]).toBeUndefined();
			expect(actual.overrides[8]).toEqual(previous.overrides[8]);
			expect(actual.overrideKeyframes[8]).toEqual(previous.overrideKeyframes[8]);
			expect(actual.overrideKeyframes[7]).toBeUndefined();
			expect(actual.findStyle('fade-duration')?.value).toBe(300);
		}
	);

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

	it('applies legacy preset data to an explicit project without global state', () => {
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
		const customClip = new CustomTextClip(
			new Category({
				id: 'custom-text-old',
				styles: [
					new Style({ id: 'text', value: 'Legacy custom text' }),
					new Style({ id: 'time-appearance', value: 0 }),
					new Style({ id: 'time-disappearance', value: 3000 })
				]
			})
		);
		const data = {
			videoStyle: JSON.parse(JSON.stringify(source)) as Record<string, unknown>,
			customClips: [],
			customTextClips: [
				new Proxy(JSON.parse(JSON.stringify(customClip)) as Record<string, unknown>, {})
			]
		};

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
			schema,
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
		expect(exported.overlayLayerOrder).toEqual(content.overlayLayerOrder);
		applyStylePresetToProject({
			schema,
			projectContent: content,
			data: exported
		});
		const newClipId = getCustomStyleClips(content).find((c) => c.id !== importedClipId)!.id;
		expect(content.overlayLayerOrder.slice(0, 4)).toEqual([
			'arabic',
			`custom:${newClipId}`,
			'surah-name',
			'project-edition'
		]);
		expect(exported.customClips).toHaveLength(1);
		expect(exported.customTextClips).toBeUndefined();
	});
});
