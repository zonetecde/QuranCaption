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
					categories: [],
					overrides: { 5: { 'font-size': 71 } }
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
	expect(saved.content.videoStyle.styles[1].overrides).toEqual({ 5: { 'font-size': 71 } });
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
