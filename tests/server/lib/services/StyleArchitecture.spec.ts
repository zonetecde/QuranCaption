import { getProjectSession } from '$lib/editor/projectSession';
import { ProjectService } from '$lib/services/ProjectService';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Category, Style, StylesData, VideoStyle } from '$lib/classes/VideoStyle.svelte';
import { CustomTextClip, PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/Clip.svelte';
import { ProjectContent } from '$lib/classes/ProjectContent.svelte';
import { CustomTextTrack } from '$lib/classes/Track.svelte';
import globalDefinitions from '../../../../static/styles/globalStyles.json';
import subtitleDefinitions from '../../../../static/styles/styles.json';
import customTextDefinitions from '../../../../static/styles/customText.json';
import compositeDefinitions from '../../../../static/styles/compositeStyles.json';
import { globalState } from '$lib/runes/main.svelte';
import {
	loadCustomStyleCategoryDefinition,
	loadStyleCategoryDefinitions,
	type RawCategoryDefinition
} from '$lib/services/StyleDefinitionCatalog';
import { applyStyleMutation, coerceStyleValue } from '$lib/services/StyleMutationService';
import { applySegmentationRiwayahToProject } from '$lib/services/autoSegmentation/riwayah';
import type { Project } from '$lib/classes/Project';
import MigrationService from '$lib/services/MigrationService';
import {
	isWordByWordVisualEnabled,
	resolveOverlayVisualState,
	resolveTimedVisualState
} from '$lib/services/StyleVisualResolver';

describe('style architecture modules', () => {
	afterEach(() => vi.unstubAllGlobals());
	it('upgrades global and custom text composites together and preserves their saved values', async () => {
		const catalogs: Record<string, unknown> = {
			'./styles/globalStyles.json': globalDefinitions,
			'./styles/styles.json': subtitleDefinitions,
			'./styles/customText.json': customTextDefinitions,
			'./styles/compositeStyles.json': compositeDefinitions
		};
		vi.stubGlobal(
			'fetch',
			vi.fn(async (path: string) => ({ json: async () => catalogs[path] }))
		);
		const content = new ProjectContent();
		const globalComposite = new Style({
			id: 'surah-latin-text-style',
			valueType: 'composite',
			value: [new Style({ id: 'font-size', value: 77 })]
		});
		const customComposite = new Style({
			id: 'custom-text-composite-old',
			valueType: 'composite',
			value: [new Style({ id: 'font-size', value: 88 })]
		});
		content.videoStyle.styles = [
			new StylesData('global', [new Category({ id: 'surah-name', styles: [globalComposite] })])
		];
		const track = new CustomTextTrack();
		track.clips = [
			new CustomTextClip(new Category({ id: 'custom-text-old', styles: [customComposite] }))
		];
		content.timeline.tracks = [track];

		expect(await content.videoStyle.ensureStylesSchemaUpToDate(content)).toBe(true);
		expect(globalComposite.getCompositeStyle('font-size')!.value).toBe(77);
		expect(customComposite.getCompositeStyle('font-size')!.value).toBe(88);
		expect(globalComposite.getCompositeStyle('rotation')!.value).toBe(0);
		expect(customComposite.getCompositeStyle('rotation')!.value).toBe(0);
		customComposite.getCompositeStyle('rotation')!.value = 35;
		expect(await content.videoStyle.ensureStylesSchemaUpToDate(content)).toBe(false);
		expect(customComposite.generateCSSForComposite()).toContain('rotate: 35deg;');
	});

	it('refreshes legacy outline CSS and maximum without changing values, overrides or keyframes', async () => {
		const catalogs: Record<string, unknown> = {
			'./styles/globalStyles.json': globalDefinitions,
			'./styles/styles.json': subtitleDefinitions,
			'./styles/compositeStyles.json': compositeDefinitions
		};
		vi.stubGlobal(
			'fetch',
			vi.fn(async (path: string) => ({ json: async () => catalogs[path] }))
		);
		const videoStyle = new VideoStyle();
		const outline = new Style({
			id: 'text-outline',
			value: 5,
			valueMax: 10,
			css: 'text-shadow: old;'
		});
		outline.keyframes = [{ time: 1000, value: 3 }];
		const subtitles = new StylesData('arabic', [
			new Category({ id: 'outline', styles: [outline] })
		]);
		subtitles.overrides = { 101: { 'text-outline': 2.5 } };
		subtitles.overrideKeyframes = { 101: { 'text-outline': [{ time: 2000, value: 4 }] } };
		const child = new Style({ id: 'text-outline', value: 6, css: 'text-shadow: old !important;' });
		const composite = new Style({
			id: 'surah-latin-text-style',
			valueType: 'composite',
			value: [child]
		});
		videoStyle.styles = [
			subtitles,
			new StylesData('global', [new Category({ id: 'surah-name', styles: [composite] })])
		];

		expect(await videoStyle.ensureStylesSchemaUpToDate()).toBe(true);
		for (const style of [outline, child]) {
			expect(style.css).toContain('-webkit-text-stroke:');
			expect(style.css).not.toContain('text-shadow:');
		}
		expect(outline).toMatchObject({ value: 5, valueMax: 20 });
		expect(child.value).toBe(6);
		expect(outline.keyframes).toEqual([{ time: 1000, value: 3 }]);
		expect(subtitles.overrides[101]['text-outline']).toBe(2.5);
		expect(subtitles.overrideKeyframes[101]['text-outline']).toEqual([{ time: 2000, value: 4 }]);
		expect(await videoStyle.ensureStylesSchemaUpToDate()).toBe(false);
	});

	it('migrates subtitle spacing minimums without changing existing values', async () => {
		const videoStyle = new VideoStyle();
		/**
		 * Builds one legacy subtitle style collection.
		 * @param {string} target Style target identifier.
		 * @returns {StylesData} Legacy collection with the former spacing limits.
		 */
		const createSpacingStyles = (target: string) =>
			new StylesData(target, [
				new Category({
					id: 'text',
					styles: [
						new Style({
							id: 'letter-spacing',
							value: -8,
							valueType: 'number',
							valueMin: -10
						}),
						new Style({ id: 'word-spacing', value: 4, valueType: 'number', valueMin: 0 })
					]
				})
			]);
		videoStyle.styles = [createSpacingStyles('arabic'), createSpacingStyles('translation')];
		const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
		const originalProject = globalState.currentProject;
		globalState.currentProject = { content: { videoStyle } } as never;

		try {
			await MigrationService.FromQC3750ToQC3751();
			await MigrationService.FromQC3750ToQC3751();

			for (const target of ['arabic', 'translation']) {
				const styles = videoStyle.getStylesOfTarget(target);
				expect(styles.findStyle('letter-spacing')).toMatchObject({ value: -8, valueMin: -30 });
				expect(styles.findStyle('word-spacing')).toMatchObject({ value: 4, valueMin: -30 });
			}
			expect(save).toHaveBeenCalledOnce();
			expect(save).toHaveBeenCalledWith(globalState.currentProject, false);
		} finally {
			save.mockRestore();
			globalState.currentProject = originalProject;
		}
	});

	it('loads valid catalogs and rejects malformed definitions', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce({ json: async () => [{ id: 'text', styles: [{ id: 'font-size' }] }] })
			.mockResolvedValueOnce({ json: async () => ({ styles: [] }) });
		vi.stubGlobal('fetch', fetchMock);

		await expect(loadStyleCategoryDefinitions('subtitle')).resolves.toEqual([
			{ id: 'text', styles: [{ id: 'font-size' }] }
		]);
		await expect(loadCustomStyleCategoryDefinition('text')).rejects.toThrow(
			'Invalid custom style catalog'
		);
	});

	it('hydrates an old project without overwriting values or persisting UI metadata', async () => {
		const legacy = VideoStyle.fromJSON({
			styles: [
				{
					target: 'global',
					categories: [
						{
							id: 'overlay',
							styles: [
								{
									id: 'background-overlay-mode',
									value: 'fade-up',
									valueType: 'select',
									options: ['uniform', 'fade-up', 'fade-down', 'fade-center']
								}
							]
						}
					]
				},
				{
					target: 'arabic',
					categories: [
						{
							id: 'general',
							styles: [{ id: 'mushaf-style', value: 'Soosi', valueType: 'select' }]
						},
						{
							id: 'text',
							styles: [{ id: 'font-size', value: 77, valueType: 'number' }]
						}
					]
				}
			]
		}) as VideoStyle;
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce({
				json: async () => [
					{ id: 'general', styles: [{ id: 'fade-duration', value: 1000 }] },
					{
						id: 'overlay',
						styles: [
							{
								id: 'background-overlay-mode',
								value: 'uniform',
								valueType: 'select',
								options: ['uniform', 'fade-up', 'fade-down', 'fade-center', 'fade-four-sides']
							},
							{
								id: 'background-overlay-fade-softness',
								value: 1,
								valueType: 'number'
							}
						]
					}
				]
			})
			.mockResolvedValueOnce({
				json: async () => [
					{
						id: 'general',
						styles: [
							{ id: 'riwayah', value: 'Hafs', valueType: 'select' },
							{
								id: 'mushaf-style',
								value: 'Uthmani',
								valueType: 'select',
								options: ['Uthmani', 'Indopak', 'Tajweed', 'Minimal Quran']
							}
						]
					},
					{
						id: 'text',
						ui: { panel: { id: 'text', icon: 'text', label: 'text', order: 1, categoryOrder: 1 } },
						styles: [
							{ id: 'font-size', value: 90, valueType: 'number' },
							{ id: 'text-color', value: '#ffffff', valueType: 'color' }
						]
					}
				]
			})
			.mockResolvedValueOnce({ json: async () => [] });
		vi.stubGlobal('fetch', fetchMock);

		await legacy.ensureStylesSchemaUpToDate();

		expect(legacy.getStylesOfTarget('arabic').findStyle('font-size')?.value).toBe(77);
		expect(legacy.getStylesOfTarget('arabic').findStyle('text-color')?.value).toBe('#ffffff');
		expect(legacy.getStylesOfTarget('arabic').findStyle('riwayah')?.value).toBe('Hafs');
		expect(legacy.getStylesOfTarget('arabic').findStyle('mushaf-style')?.value).toBe('Soosi');
		expect(legacy.getStylesOfTarget('global').findStyle('background-overlay-mode')).toMatchObject({
			value: 'fade-up',
			options: ['uniform', 'fade-up', 'fade-down', 'fade-center', 'fade-four-sides']
		});
		expect(
			legacy.getStylesOfTarget('global').findStyle('background-overlay-fade-softness')?.value
		).toBe(1);
		expect(legacy.doesTargetStyleExist('global')).toBe(true);
		expect(
			legacy.getStylesOfTarget('arabic').categories.find((category) => category.id === 'text')?.ui
				?.panel.id
		).toBe('text');
		expect(JSON.stringify(legacy)).not.toContain('"ui"');
	});

	it('resolves identical overlay and timing values for every adapter', () => {
		const styles = new StylesData('global', [
			new Category({
				id: 'overlay',
				styles: [
					new Style({ id: 'overlay-enable', value: true }),
					new Style({ id: 'overlay-blur', value: 4 }),
					new Style({ id: 'overlay-opacity', value: 0.5 }),
					new Style({ id: 'overlay-color', value: '#112233' }),
					new Style({ id: 'background-overlay-mode', value: 'uniform' }),
					new Style({ id: 'background-overlay-fade-intensity', value: 0.8 }),
					new Style({ id: 'background-overlay-fade-coverage', value: 60 }),
					new Style({ id: 'background-overlay-fade-softness', value: 0.6 }),
					new Style({ id: 'background-overlay-fade-curve', value: 'smooth' }),
					new Style({ id: 'background-overlay-fade-invert', value: true }),
					new Style({ id: 'background-overlay-fade-position-x', value: 0.4 }),
					new Style({ id: 'background-overlay-fade-position-y', value: 0.7 }),
					new Style({ id: 'background-overlay-fade-width', value: 1.2 }),
					new Style({ id: 'background-overlay-fade-height', value: 0.8 }),
					new Style({ id: 'overlay-custom-css', value: 'mix-blend-mode: multiply' })
				]
			}),
			new Category({
				id: 'surah-name',
				styles: [
					new Style({ id: 'show-surah-name', value: true }),
					new Style({ id: 'surah-name-always-show', value: false }),
					new Style({ id: 'surah-name-time-appearance', value: 500 }),
					new Style({ id: 'surah-name-time-disappearance', value: 2500 })
				]
			})
		]);
		styles.setStyleForClips([7], 'overlay-blur', 9);
		styles.setStyleForClips([7], 'background-overlay-fade-width', 1.7);

		expect(resolveOverlayVisualState(styles, 7)).toMatchObject({
			enable: true,
			blur: 9,
			fadeSoftness: 0.6,
			fadeCurve: 'smooth',
			fadeInvert: true,
			fadePositionX: 0.4,
			fadePositionY: 0.7,
			fadeWidth: 1.7,
			fadeHeight: 0.8
		});
		expect(
			resolveTimedVisualState(styles, {
				enabled: 'show-surah-name',
				alwaysShow: 'surah-name-always-show',
				startTime: 'surah-name-time-appearance',
				endTime: 'surah-name-time-disappearance'
			})
		).toEqual({ enabled: true, alwaysShow: false, startTime: 500, endTime: 2500 });
	});

	it('ignores stored blur when the overlay is disabled globally or for a clip', () => {
		const styles = new StylesData('global', [
			new Category({
				id: 'overlay',
				styles: [
					new Style({ id: 'overlay-enable', value: false }),
					new Style({ id: 'overlay-blur', value: 5.5 })
				]
			})
		]);

		expect(resolveOverlayVisualState(styles)).toMatchObject({ enable: false, blur: 0 });
		expect(styles.findStyle('overlay-blur')?.value).toBe(5.5);

		styles.setStyleForClips([7], 'overlay-enable', true);
		expect(resolveOverlayVisualState(styles, 7)).toMatchObject({ enable: true, blur: 5.5 });

		styles.findStyle('overlay-enable')!.value = true;
		styles.setStyleForClips([7], 'overlay-enable', false);
		styles.setStyleForClips([7], 'overlay-blur', 9);
		expect(resolveOverlayVisualState(styles)).toMatchObject({ enable: true, blur: 5.5 });
		expect(resolveOverlayVisualState(styles, 7)).toMatchObject({ enable: false, blur: 0 });
		expect(styles.getEffectiveValue('overlay-blur', 7)).toBe(9);

		styles.setStyleForClips([7], 'overlay-enable', true);
		expect(resolveOverlayVisualState(styles, 7)).toMatchObject({ enable: true, blur: 9 });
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

		expect(result).toEqual({ refreshPreview: true, showTajweedWarning: true });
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
			'enable-wbw-highlight': false,
			'enable-wbw-underline': false,
			'enable-wbw-glow': false,
			'wbw-reveal-specific-word-style': false,
			'wbw-reveal-on-recitation': false,
			'enable-wbw-background': false,
			'enable-wbw-line-background': false,
			'wbw-show-current-word-only': false,
			'wbw-current-word-custom-css': 'opacity: .8',
			'enable-wbw-current-word-opacity': false
		};
		expect(isWordByWordVisualEnabled((id) => values[id] ?? false)).toBe(true);
	});

	it('renders IndoPak right to left with the saved direction toggle disabled', () => {
		const clip = new SubtitleClip(0, 1_000, 78, 30, 0, 4, 'text', [], true, true);
		const arabicStyles = new StylesData('arabic', subtitleDefinitions as RawCategoryDefinition[]);
		arabicStyles.setStyle('mushaf-style', 'Indopak');
		arabicStyles.setStyle('text-direction', false);
		const videoStyle = new VideoStyle();
		videoStyle.styles = [arabicStyles];
		const originalProject = globalState.currentProject;
		globalState.currentProject = {
			content: { videoStyle, timeline: { getSubtitleTrack: () => ({ getClipById: () => clip }) } }
		} as never;
		getProjectSession(globalState.currentProject!).history.observe(clip);

		try {
			expect(arabicStyles.generateCSS(clip.id)).toContain('direction: rtl;');
		} finally {
			globalState.currentProject = originalProject;
		}
	});

	it('forces the bundled riwayah font for Quran clips', () => {
		const clip = new SubtitleClip(0, 1_000, 1, 2, 0, 3, 'text', [], true, true);
		const arabicStyles = new StylesData('arabic', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'riwayah', value: 'Warsh', valueType: 'select' }),
					new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' })
				]
			}),
			new Category({
				id: 'text',
				styles: [
					new Style({
						id: 'font-family',
						value: 'SomeCustomFont',
						valueType: 'select',
						css: "font-family: '{value}', sans-serif;"
					})
				]
			})
		]);
		const videoStyle = new VideoStyle();
		videoStyle.styles = [arabicStyles];
		const originalProject = globalState.currentProject;
		globalState.currentProject = {
			content: {
				videoStyle,
				timeline: { getSubtitleTrack: () => ({ getClipById: () => clip }) }
			}
		} as never;
		getProjectSession(globalState.currentProject!).history.observe(clip);

		try {
			expect(arabicStyles.generateCSS(clip.id)).toContain('font-family: warsh10, sans-serif;');
		} finally {
			globalState.currentProject = originalProject;
		}
	});

	it('forces the individually selected riwayah font for Quran clips', () => {
		const clip = new SubtitleClip(0, 1_000, 1, 2, 0, 3, 'text', [], true, true);
		const arabicStyles = new StylesData('arabic', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' }),
					new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' })
				]
			}),
			new Category({
				id: 'text',
				styles: [
					new Style({
						id: 'font-family',
						value: 'Hafs',
						valueType: 'select',
						css: "font-family: '{value}', sans-serif;"
					})
				]
			})
		]);
		arabicStyles.setStyleForClips([clip.id], 'riwayah', 'Warsh');
		const videoStyle = new VideoStyle();
		videoStyle.styles = [arabicStyles];
		const originalProject = globalState.currentProject;
		globalState.currentProject = {
			content: {
				videoStyle,
				timeline: { getSubtitleTrack: () => ({ getClipById: () => clip }) }
			}
		} as never;
		getProjectSession(globalState.currentProject!).history.observe(clip);

		try {
			expect(arabicStyles.generateCSS(clip.id)).toContain('font-family: warsh10, sans-serif;');
		} finally {
			globalState.currentProject = originalProject;
		}
	});

	it('renders the selected calligraphic basmala with its bundled font', () => {
		const clip = new PredefinedSubtitleClip(0, 1_000, 'Basmala');
		const arabicStyles = new StylesData('arabic', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'riwayah', value: 'Hafs', valueType: 'select' }),
					new Style({ id: 'mushaf-style', value: 'Uthmani', valueType: 'select' }),
					new Style({ id: 'basmala-style', value: '122', valueType: 'select' }),
					new Style({ id: 'basmala-scale', value: 125, valueType: 'number' })
				]
			}),
			new Category({
				id: 'text',
				styles: [
					new Style({
						id: 'font-family',
						value: 'QPC2',
						valueType: 'select',
						css: "font-family: '{value}', sans-serif;"
					}),
					new Style({
						id: 'letter-spacing',
						value: 2,
						valueType: 'number',
						css: 'letter-spacing: {value}px;'
					})
				]
			}),
			new Category({
				id: 'animation',
				styles: [
					new Style({ id: 'scale', value: 80, valueType: 'number', css: '--scale: {value}%;' })
				]
			})
		]);
		const videoStyle = new VideoStyle();
		videoStyle.styles = [arabicStyles];
		const originalProject = globalState.currentProject;
		globalState.currentProject = {
			content: {
				videoStyle,
				timeline: { getSubtitleTrack: () => ({ getClipById: () => clip }) }
			}
		} as never;
		getProjectSession(globalState.currentProject!).history.observe(clip);

		try {
			expect(clip.getText()).toBe('122');
			expect(arabicStyles.generateCSS(clip.id)).toContain('font-family: Basmalah;');
			expect(arabicStyles.generateCSS(clip.id)).toContain('letter-spacing: 0px !important;');
			expect(arabicStyles.generateCSS(clip.id)).toContain('--scale: 125%;');
			arabicStyles.findStyle('basmala-style')!.value = 'current-font';
			expect(arabicStyles.generateCSS(clip.id)).toContain('letter-spacing: 2px;');
			expect(arabicStyles.generateCSS(clip.id)).not.toContain('letter-spacing: 0px');
		} finally {
			globalState.currentProject = originalProject;
		}
	});

	it('renders the selected calligraphic istiadha with its bundled font', () => {
		const clip = new PredefinedSubtitleClip(0, 1_000, "Isti'adha");
		const arabicStyles = new StylesData('arabic', [
			new Category({
				id: 'general',
				styles: [
					new Style({ id: 'istiadha-style', value: '16', valueType: 'select' }),
					new Style({ id: 'istiadha-scale', value: 125, valueType: 'number' })
				]
			}),
			new Category({
				id: 'text',
				styles: [
					new Style({
						id: 'font-family',
						value: 'QPC2',
						valueType: 'select',
						css: "font-family: '{value}', sans-serif;"
					}),
					new Style({
						id: 'letter-spacing',
						value: -2,
						valueType: 'number',
						css: 'letter-spacing: {value}px;'
					})
				]
			}),
			new Category({
				id: 'animation',
				styles: [
					new Style({ id: 'scale', value: 80, valueType: 'number', css: '--scale: {value}%;' })
				]
			})
		]);
		const videoStyle = new VideoStyle();
		videoStyle.styles = [arabicStyles];
		const originalProject = globalState.currentProject;
		globalState.currentProject = {
			content: {
				videoStyle,
				timeline: { getSubtitleTrack: () => ({ getClipById: () => clip }) }
			}
		} as never;
		getProjectSession(globalState.currentProject!).history.observe(clip);

		try {
			expect(clip.getText()).toBe('16');
			expect(arabicStyles.generateCSS(clip.id)).toContain('font-family: Elgharib-istieadha;');
			expect(arabicStyles.generateCSS(clip.id)).toContain('letter-spacing: 0px !important;');
			expect(arabicStyles.generateCSS(clip.id)).toContain('--scale: 125%;');
			arabicStyles.findStyle('istiadha-style')!.value = 'current-font';
			expect(arabicStyles.generateCSS(clip.id)).toContain('letter-spacing: -2px;');
			expect(arabicStyles.generateCSS(clip.id)).not.toContain('letter-spacing: 0px');
		} finally {
			globalState.currentProject = originalProject;
		}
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
