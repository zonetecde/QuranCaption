import { afterEach, expect, it, vi } from 'vitest';
import { Edition } from '$lib/classes/translations/Edition';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import {
	convertLegacy,
	parseLegacy,
	resolveEdition
} from '$lib/services/project/migration/convert';
import { readSpeech, type LegacyClip } from '$lib/services/project/migration/readers';

initializeClassRegistry();
afterEach(() => vi.restoreAllMocks());

const old = new Edition('a', 'fra-muhammadhameedu', 'Original', 'French', 'ltr', '', '', '', '');
const current = new Edition(
	'qc-fr-hamidullah',
	'qc-fr-hamidullah',
	'Renamed',
	'French',
	'ltr',
	'',
	'',
	'',
	'1'
);
const verses = { '1:1': 'A B', '1:2': 'C D' };
const installed = [{ edition: current, verses }];

it('requires a single matching edition across all recorded verses, independently of author spelling', () => {
	expect(resolveEdition(old, verses, installed).name).toBe(current.name);
	for (const other of [{ ...verses, '1:2': 'C' }, {}])
		expect(resolveEdition(old, other, installed).personal).toBe('project');
	expect(resolveEdition(old, verses, []).personal).toBe('project');
	expect(resolveEdition({ ...old, name: 'personal' }, verses, installed).personal).toBe('project');
	const second = { ...current, key: 'qc-fr-hamidullah-tanzil', name: 'qc-fr-hamidullah-tanzil' };
	expect(resolveEdition(old, verses, [...installed, { edition: second, verses }]).personal).toBe(
		'project'
	);
});

it('links Khattab across spacing differences only when all indexed units match', () => {
	const legacy = { ...old, name: 'eng-mustafakhattaba' };
	const key = 'qc-en-mustafakhattab';
	const edition = { ...current, name: key, key };
	const source = { '56:27': 'right— how', '56:51': 'O  misguided', '56:89': 'fragrance, and' };
	const local = {
		'56:27': 'right—how',
		'56:51': 'O \u00a0misguided',
		'56:89': 'fragrance,\u00a0and'
	};
	const catalog = [{ edition, verses: local }];
	expect(resolveEdition(legacy, source, catalog).key).toBe(key);
	expect(source['56:27']).toBe('right— how');
	for (const text of ['left— how', 'right how', 'right — how', 'right— how!']) {
		expect(resolveEdition(legacy, { ...source, '56:27': text }, catalog).personal).toBe('project');
	}
	expect(resolveEdition(legacy, { ...source, '56:90': 'missing' }, catalog).personal).toBe(
		'project'
	);
});

it('preserves partial ranges, a manual correction, pauses, local styles and history through a native save', async () => {
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	vi.spyOn(Quran, 'getVerse').mockResolvedValue(
		new Verse(
			1,
			['x', 'y', 'x', 'z'].map((s) => new Word(s, '', ''))
		)
	);
	const clips = [0, 2].map((index) => ({
		id: index + 5,
		type: 'Subtitle',
		surah: 1,
		verse: 1,
		startWordIndex: index,
		endWordIndex: index,
		text: 'x',
		startTime: index * 1000,
		endTime: index * 1000 + 1200.145,
		translations: {
			[old.name]: {
				type: 'verse',
				status: 'reviewed',
				isBruteForce: !!index,
				text: index ? 'manual' : 'A',
				startWordIndex: 0,
				endWordIndex: 0
			}
		}
	}));
	const raw = JSON.stringify({
		detail: { name: 'Test', id: 1, reciter: 'R' },
		content: {
			assets: [],
			timeline: {
				tracks: ['CustomText', 'Subtitle', 'Video', 'Audio'].map((type) => ({
					type,
					clips: type === 'Subtitle' ? clips : []
				}))
			},
			projectTranslation: {
				addedTranslationEditions: [old],
				versesTranslations: { [old.name]: verses }
			},
			videoStyle: {
				styles: ['global', 'arabic', old.name].map((target) => ({
					target,
					categories:
						target === 'global'
							? [{ id: 'global', styles: [{ id: 'fade-duration', value: 500 }] }]
							: [
									{
										id: 'background',
										styles: [
											{ id: 'background-enable', value: true },
											{ id: 'enable-wbw-highlight', value: target === 'arabic' },
											{ id: 'wbw-color', value: '#facc15' },
											{ id: 'max-height', value: target === 'arabic' ? 0 : 140 }
										]
									}
								],
					overrides: {
						5: { 'font-size': 71 },
						...(target === 'arabic' ? { 7: { 'enable-wbw-highlight': false } } : {})
					}
				}))
			}
		}
	});
	const { file } = await convertLegacy(parseLegacy(raw), 2, installed);
	const project = decodeProject(JSON.parse(JSON.stringify(file)));
	const history = getProjectSession(project).history;
	history.track('rename', () => {
		project.detail.name = 'Edit';
	});
	expect(history.undo()).toBe(true);
	expect(project.detail.name).toBe('Test');
	expect(history.redo()).toBe(true);
	const saved = encodeProject(project);
	expect(saved.detail.name).toBe('Edit');
	expect(saved.content.timeline.tracks[1].clips[1]).toMatchObject({
		startTime: 2000,
		endTime: 3200.145,
		startWordIndex: 2,
		translations: { [current.name]: { text: 'manual', status: 'reviewed', isBruteForce: true } }
	});
	const styles = saved.content.videoStyle.styles as {
		values: Record<string, unknown>;
		overrides?: unknown;
	}[];
	const arabic = styles[1];
	expect(arabic.overrides).toMatchObject({
		5: { 'font-size': 71 },
		7: { 'animation-11': '', 'wbw-enable': false }
	});
	expect(arabic.values['wbw-color']).toBe('#facc15');
	expect(JSON.parse(String(arabic.values['animation-11']))).toMatchObject({
		variant: 0,
		sync: 'word',
		fadeIn: 500,
		fadeOut: 500
	});
	expect(styles[2].values['animation-11']).toBeUndefined();
	// Le fond V3 est un bloc indépendant, même lorsque sa hauteur est nulle.
	for (const [index, height] of [0, 140].entries()) {
		const values = styles[index + 1].values;
		for (const edge of ['animation-0', 'animation-1'])
			expect(JSON.parse(String(values[edge]))).toEqual({
				variant: 0,
				duration: 250,
				easing: 'linear'
			});
		expect(values).toMatchObject({
			'background-enable': true,
			'max-height': height,
			'fit-text-to-box': true
		});
	}
});

it('restores Urdu reading order when V3 stored the default LTR style', async () => {
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	const urdu = { ...old, name: 'urd-muhammadjunagar', language: 'Urdu', direction: 'rtl' };
	const raw = JSON.stringify({
		detail: { name: 'Al-Fatihah', id: 1, reciter: 'R' },
		content: {
			assets: [],
			timeline: {
				tracks: ['CustomText', 'Subtitle', 'Video', 'Audio'].map((type) => ({ type, clips: [] }))
			},
			projectTranslation: { addedTranslationEditions: [urdu, old], versesTranslations: {} },
			videoStyle: {
				styles: ['global', 'arabic', urdu.name, old.name].map((target) => ({
					target,
					categories: [{ id: 'general', styles: [{ id: 'text-direction', value: false }] }]
				}))
			}
		}
	});
	const { file } = await convertLegacy(parseLegacy(raw), 2);
	const { videoStyle } = decodeProject(file).content;
	expect(videoStyle.getStylesOfTarget(urdu.name).getEffectiveValue('text-direction')).toBe(true);
	expect(videoStyle.getStylesOfTarget(old.name).getEffectiveValue('text-direction')).toBe(false);
});

it('converts the V3 two-edge overlay once and preserves clip-specific fades and the frame', async () => {
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	const raw = JSON.stringify({
		detail: { name: 'Fades', id: 1, reciter: 'R' },
		content: {
			assets: [],
			timeline: {
				tracks: ['CustomText', 'Subtitle', 'Video', 'Audio'].map((type) => ({ type, clips: [] }))
			},
			projectTranslation: { addedTranslationEditions: [], versesTranslations: {} },
			videoStyle: {
				styles: [
					{
						target: 'global',
						categories: [
							{
								id: 'overlay',
								styles: [
									{ id: 'overlay-enable', value: true },
									{ id: 'overlay-opacity', value: 1 },
									{ id: 'overlay-color', value: '#23010d' },
									{ id: 'background-overlay-mode', value: 'fade-top-bottom' },
									{ id: 'background-overlay-fade-coverage', value: 1 },
									{ id: 'background-overlay-fade-intensity', value: 0.66 },
									{ id: 'background-overlay-fade-curve', value: 'ease-in' },
									{ id: 'video-frame-enable', value: true }
								]
							}
						],
						overrides: {
							4: { 'background-overlay-mode': 'fade-left' },
							5: { 'overlay-opacity': 0.5 }
						}
					},
					{ target: 'arabic', categories: [] }
				]
			}
		}
	});
	const { file } = await convertLegacy(parseLegacy(raw), 2);
	const global = decodeProject(file).content.videoStyle.getStylesOfTarget('global');
	expect(global.getEffectiveValue('background-overlay-mode')).toBe('fade-down');
	expect(global.getEffectiveValue('background-overlay-fade-curve')).toBe('ease-out');
	expect(global.getEffectiveValue('background-overlay-fade-softness')).toBe(0.5);
	expect(global.getEffectiveValue('video-frame-enable')).toBe(true);
	const [, bottom, base] = JSON.parse(String(global.getEffectiveValue('overlay-zones')));
	expect(bottom).toMatchObject({
		'background-overlay-mode': 'fade-up',
		'overlay-color': '#23010d',
		'background-overlay-fade-curve': 'ease-in'
	});
	expect(base['overlay-opacity']).toBeCloseTo(0.34);
	expect(global.getEffectiveValue('background-overlay-mode', 4)).toBe('fade-left');
	expect(global.getEffectiveValue('background-overlay-fade-curve', 4)).toBe('ease-in');
	expect(global.getEffectiveValue('overlay-zones', 4)).toBe('');
	const local = JSON.parse(String(global.getEffectiveValue('overlay-zones', 5)));
	expect(local[2]['overlay-opacity']).toBeCloseTo(0.17);
	expect(local[1]['overlay-opacity'] * 0.83 + 0.17).toBeCloseTo(0.5);
});

it('positions the fitted image within the V3 zoomed frame and keeps a fallback for missing media', async () => {
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	const raw = JSON.stringify({
		detail: { name: 'Image', id: 1, reciter: 'R' },
		content: {
			assets: [
				{
					id: 3,
					type: 'image',
					fileName: 'image.webp',
					filePath: 'image.webp',
					duration: { ms: 0 }
				}
			],
			timeline: {
				tracks: ['CustomText', 'Subtitle', 'Video', 'Audio'].map((type) => ({
					type,
					clips:
						type === 'Video' ? [{ id: 4, assetId: 3, type: 'Asset', startTime: 0, endTime: 0 }] : []
				}))
			},
			projectTranslation: { addedTranslationEditions: [], versesTranslations: {} },
			videoStyle: {
				styles: [
					{
						target: 'global',
						categories: [
							{
								id: 'global',
								styles: [
									{ id: 'video-dimension', value: { width: 1920, height: 1080 } },
									{ id: 'media-scale', value: 132 },
									{ id: 'media-position-x', value: 76 },
									{ id: 'media-position-y', value: -25 }
								]
							}
						]
					},
					{ target: 'arabic', categories: [] }
				]
			}
		}
	});
	const { file, issues } = await convertLegacy(parseLegacy(raw), 2, [], async () => ({
		width: 1887,
		height: 1258
	}));
	expect(file.content.timeline.tracks[2].clips[0]).toMatchObject({
		adjustments: { x: expect.closeTo(-4.3225, 4), y: 4 }
	});
	expect(issues).not.toContain('#4');
	const fallback = await convertLegacy(parseLegacy(raw), 2);
	expect(fallback.issues).toContain('#4');
	expect(fallback.file.content.timeline.tracks[2].clips[0]).toMatchObject({
		adjustments: { x: -12.16, y: 4 }
	});
});

it('links repeated speech markers by occurrence and preserves damaged surrounding text', () => {
	const text = 'a {{1:1:1-2}} {{quote}}\n{{1:1:1-2}} b {{';
	const source = {
		id: 7,
		type: 'Subtitle',
		text,
		translations: {
			fr: {
				text,
				status: 'reviewed',
				quranSegments: {
					'quran-2': {
						reference: '1:1:1-2',
						startUnitIndex: 0,
						endUnitIndex: 1,
						isBruteForce: true,
						manualText: 'other'
					}
				}
			}
		}
	} as unknown as LegacyClip;
	const issues = new Set<string>();
	const result = readSpeech(source, ['fr'], { fr: verses }, issues);
	expect(result.parts).toMatchObject([
		{ text: 'a ' },
		{ type: 'quran', id: 'p7_1' },
		{ text: ' ' },
		{ type: 'citation', text: 'quote' },
		{ text: '\n' },
		{ type: 'quran', id: 'p7_5' },
		{ text: ' b {{' }
	]);
	expect(result.translations!.fr.parts).toMatchObject({
		p7_5: { selection: { manualText: 'other' } }
	});
	expect(issues.size).toBeGreaterThan(0);
});

it('rejects reserved keys and V4 data before hydration', () => {
	expect(() => parseLegacy('{"__proto__":{}}')).toThrow();
	expect(() => parseLegacy('{"version":4}')).toThrow();
});
