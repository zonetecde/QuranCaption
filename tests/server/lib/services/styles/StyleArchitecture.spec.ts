import { describe, expect, it } from 'vitest';

import { readText, saveText } from '$lib/classes/styles/styleDocument';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import {
	loadCustomStyleCategoryDefinition,
	loadStyleCategoryDefinitions
} from '$lib/services/styles/StyleDefinitionCatalog';
import { applyStyleMutation, coerceStyleValue } from '$lib/services/styles/StyleMutationService';
import { applySegmentationRiwayahToProject } from '$lib/services/segmentation/riwayah';
import type { Project } from '$lib/classes/project/Project';
import { isWordByWordVisualEnabled } from '$lib/services/styles/StyleVisualResolver';

describe('style architecture modules', () => {
	it('defaults old custom text to automatic direction and keeps explicit choices on reopen', () => {
		const category = readText({ values: { text: 'محمد عبد الحليم' } });
		const composite = category.getCompositeStyle()!;
		const fields = (composite.value as Style[]).map((child) => child.id);
		expect(fields[fields.indexOf('font-weight') + 1]).toBe('custom-text-direction');
		expect(composite.getCompositeStyle('custom-text-direction')?.value).toBe('auto');
		for (const direction of ['rtl', 'ltr', 'auto']) {
			composite.setCompositeStyleValue('custom-text-direction', direction);
			const copy = readText(saveText(category));
			expect(copy.getCompositeStyle()?.getCompositeStyle('custom-text-direction')?.value).toBe(
				direction
			);
			expect(copy.getStyle('text')?.value).toBe('محمد عبد الحليم');
		}
	});

	it('can pin a local transform to its default while the global value animates', async () => {
		const video = await VideoStyle.getDefaultVideoStyle([]);
		const source = video.getStylesOfTarget('arabic');
		source.setKeyframe('scale', 500, 100);
		source.setKeyframe('scale', 1000, 150);
		source.setStyleForClips([11], 'scale', 100);
		expect(source.getEffectiveValue('scale', 12, 750)).toBe(125);
		expect(source.getEffectiveValue('scale', 11, 750)).toBe(100);
		source.clearStyleForClips([11], 'scale');
		expect(source.getEffectiveValue('scale', 11, 1000)).toBe(150);
	});
	it('keeps independent instances for every loaded catalogue', async () => {
		const first = await loadStyleCategoryDefinitions('subtitle');
		const next = await loadStyleCategoryDefinitions('subtitle');
		expect(first).toEqual(next);
		expect(first[0].styles).not.toBe(next[0].styles);
		expect(
			(await loadCustomStyleCategoryDefinition()).styles?.some((s) => s.id === 'fit-text-to-box')
		).toBe(true);
	});

	it('keeps scope, coercion and Arabic invariants in one mutation', () => {
		const riwayahStyle = new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' });
		const mushafStyle = new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' });
		const fontStyle = new Style({ id: 'font-family', value: 'Hafs', valueType: 'select' });
		const opacityStyle = new Style({ id: 'opacity', value: 1, valueType: 'number' });
		const videoStyle = new VideoStyle();
		videoStyle.styles = [
			new StylesData('arabic', [
				new Category({ id: 'general', styles: [riwayahStyle, mushafStyle] }),
				new Category({ id: 'text', styles: [fontStyle] }),
				new Category({ id: 'effects', styles: [opacityStyle] })
			])
		];

		const result = applyStyleMutation({
			videoStyle,
			style: mushafStyle,
			target: 'arabic',
			clipIds: [],
			value: 'Tajweed',
			applyBaseValue: (value) => (mushafStyle.value = value)
		});
		applyStyleMutation({
			videoStyle,
			style: opacityStyle,
			target: 'arabic',
			clipIds: [42],
			value: '0.4',
			applyBaseValue: (value) => (opacityStyle.value = value)
		});

		expect(result).toEqual({ refreshPreview: true });
		expect(fontStyle.value).toBe('QPC2');
		expect(videoStyle.getStylesOfTarget('arabic').getEffectiveValue('opacity', 42)).toBe(0.4);
		expect(coerceStyleValue(opacityStyle, '0.75')).toBe(0.75);

		applyStyleMutation({
			videoStyle,
			style: riwayahStyle,
			target: 'arabic',
			clipIds: [],
			value: 'Warsh',
			applyBaseValue: (value) => (riwayahStyle.value = value)
		});
		expect(riwayahStyle.value).toBe('Warsh');
		expect(fontStyle.value).toBe('warsh10');
		const reopened = VideoStyle.fromJSON(JSON.parse(JSON.stringify(videoStyle))) as VideoStyle;
		expect(reopened.getStylesOfTarget('arabic').findStyle('riwayah')?.value).toBe('Warsh');
		expect(reopened.getStylesOfTarget('arabic').findStyle('font-family')?.value).toBe('warsh10');

		applyStyleMutation({
			videoStyle,
			style: mushafStyle,
			target: 'arabic',
			clipIds: [],
			value: 'Uthmani',
			applyBaseValue: (value) => (mushafStyle.value = value)
		});
		expect(mushafStyle.value).toBe('Uthmani');
		expect(fontStyle.value).toBe('warsh10');

		applyStyleMutation({
			videoStyle,
			style: riwayahStyle,
			target: 'arabic',
			clipIds: [],
			value: 'Hafs',
			applyBaseValue: (value) => (riwayahStyle.value = value)
		});
		expect(fontStyle.value).toBe('QPC2');

		applyStyleMutation({
			videoStyle,
			style: riwayahStyle,
			target: 'arabic',
			clipIds: [42],
			value: 'Warsh',
			applyBaseValue: (value) => (riwayahStyle.value = value)
		});
		const arabicStyles = videoStyle.getStylesOfTarget('arabic');
		expect(riwayahStyle.value).toBe('Hafs');
		expect(arabicStyles.getEffectiveValue('riwayah', 42)).toBe('Warsh');
		expect(arabicStyles.getEffectiveValue('font-family', 42)).toBe('warsh10');
		applyStyleMutation({
			videoStyle,
			style: riwayahStyle,
			target: 'arabic',
			clipIds: [42],
			value: 'Hafs',
			applyBaseValue: (value) => (riwayahStyle.value = value)
		});
		expect(arabicStyles.getEffectiveValue('riwayah', 42)).toBe('Hafs');
		expect(arabicStyles.getEffectiveValue('font-family', 42)).toBe('QPC2');
	});

	it.each(['QPC1', 'QPC2', 'SomeCustomFont'])(
		'preserves the %s font when segmentation keeps Hafs',
		async (font) => {
			const videoStyle = new VideoStyle();
			const arabicStyles = new StylesData('arabic', [
				new Category({
					id: 'general',
					styles: [
						new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' }),
						new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' }),
						new Style({ id: 'font-family', value: font, valueType: 'select' })
					]
				})
			]);
			videoStyle.styles = [arabicStyles];
			const project = { content: { videoStyle }, detail: { id: -1 } } as unknown as Project;

			await applySegmentationRiwayahToProject(project, 'hafs');

			expect(arabicStyles.findStyle('riwayah')?.value).toBe('Hafs');
			expect(arabicStyles.findStyle('font-family')?.value).toBe(font);

			arabicStyles.setStyle('riwayah', 'Warsh');
			arabicStyles.setStyle('font-family', 'warsh10');
			await applySegmentationRiwayahToProject(project, 'hafs');

			expect(arabicStyles.findStyle('riwayah')?.value).toBe('Hafs');
			expect(arabicStyles.findStyle('font-family')?.value).toBe('QPC2');
		}
	);

	it('resolves WBW activation independently from its adapters', () => {
		const values: Record<string, string | number | boolean> = {
			'animation-11': ''
		};
		expect(isWordByWordVisualEnabled((id) => values[id] ?? false)).toBe(false);
		values['animation-11'] = JSON.stringify({
			variant: 12,
			sync: 'word',
			appearance: { css: 'opacity: .8' }
		});
		expect(isWordByWordVisualEnabled((id) => values[id] ?? false)).toBe(true);
	});

	it('preserves Hafs clip data across repeated riwayah style round trips', () => {
		const clips = [
			new SubtitleClip(0, 1_000, 57, 24, 0, 11, '57:24 Hafs', [], true, true),
			new SubtitleClip(1_000, 2_000, 2, 255, 0, 49, '2:255 Hafs', [], true, true),
			new SubtitleClip(2_000, 3_000, 2, 1, 0, 0, '2:1 Hafs', [], true, true),
			new SubtitleClip(3_000, 4_000, 2, 2, 0, 6, '2:2 Hafs', [], true, true)
		];
		const originalClips = JSON.stringify(clips);
		const riwayahStyle = new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' });
		const mushafStyle = new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' });
		const fontStyle = new Style({
			id: 'font-family',
			value: 'SomeCustomFont',
			valueType: 'select'
		});
		const videoStyle = new VideoStyle();
		videoStyle.styles = [
			new StylesData('arabic', [
				new Category({ id: 'general', styles: [riwayahStyle, mushafStyle] }),
				new Category({ id: 'text', styles: [fontStyle] })
			])
		];
		for (const [value, expectedFont] of [
			['Warsh', 'warsh10'],
			['Qaloon', 'qaloon10'],
			['Shouba', 'shouba8'],
			['Doori', 'doori9'],
			['Soosi', 'soosi9'],
			['Bazzi', 'bazzi7'],
			['Qumbul', 'qumbul7'],
			['Hafs', 'QPC2'],
			['Warsh', 'warsh10']
		]) {
			applyStyleMutation({
				videoStyle,
				style: riwayahStyle,
				target: 'arabic',
				clipIds: [],
				value,
				applyBaseValue: (nextValue) => (riwayahStyle.value = nextValue)
			});
			expect(fontStyle.value).toBe(expectedFont);
		}

		const reopened = VideoStyle.fromJSON(JSON.parse(JSON.stringify(videoStyle))) as VideoStyle;
		expect(reopened.getStylesOfTarget('arabic').findStyle('riwayah')?.value).toBe('Warsh');
		expect(reopened.getStylesOfTarget('arabic').findStyle('font-family')?.value).toBe('warsh10');
		expect(JSON.stringify(clips)).toBe(originalClips);
	});
});
