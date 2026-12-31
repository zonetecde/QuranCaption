import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import {
	SpeechTranslation,
	type VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { animationVariantCounts } from '$lib/classes/styles/definitions/animations';
import { quranPart, textPart } from '$lib/core/speechParts';
import { loadReferencedVerse } from '$lib/services/speech/TranscriptReferenceService';
import { transitionCatalog } from '$lib/core/transitions';
import {
	cameraDefaults,
	cameraKinds,
	environments,
	environmentDefaults,
	nativeEnvironment
} from '$lib/core/cameraMotion';
import { screenDefaults, screenKinds } from '$lib/core/screenEffects';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import {
	animationScope,
	applyCombination,
	combinations,
	cumulativeReading,
	defaultAnimation
} from '$lib/editor/styles/animations';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { retainedRanges } from '$lib/services/export/exportRanges';
import { nativeMedia } from '$lib/render/nativeProject';
import { subtitleEchoLayers } from '$lib/render/subtitleEcho';
import tutorial from '../../../fixtures/projects/1774428451900961.json';

it('covers every native animation family and exports the editor catalogue for visual tests', async () => {
	const animations = animationVariantCounts.map((count, family) =>
		Array.from({ length: count }, (_, variant) => defaultAnimation(family, variant))
	);
	expect(animations.map((variants) => variants.length)).toEqual([
		32, 32, 16, 14, 14, 14, 14, 14, 14, 14, 14, 22, 9, 27
	]);
	initializeClassRegistry();
	const project = decodeProject(tutorial);
	project.content.environment = new ProjectContent().environment;
	const { environment, camera_motion } = nativeCaptions(project, 10)[0];
	expect(environment).toBeUndefined();
	expect(camera_motion).toBeUndefined();
	const echoes = animations[12].map((effect) =>
		subtitleEchoLayers({
			id: 'arabic',
			z: 1,
			styles: { 'font-size': 50, 'text-color': '#f5f2d9', 'animation-12': JSON.stringify(effect) },
			runs: [{ text: 'الْحَمْدُ لِلَّهِ', font: 'Hafs' }]
		})
	);
	expect(echoes.every((layers) => layers.length > 0)).toBe(true);
	const keyedEchoes = subtitleEchoLayers({
		id: 'arabic',
		z: 1,
		runs: [{ text: 'الْحَمْدُ', font: 'Hafs' }],
		styles: {
			'font-size': 50,
			'text-color': '#75caff',
			'animation-12': JSON.stringify({
				...animations[12][0],
				parameters: {
					echoSize: [
						{ time: 12000, value: 0.6 },
						{ time: 12800, value: 1.6 }
					],
					echoOpacity: [
						{ time: 12000, value: 0.8 },
						{ time: 12800, value: 0.2 }
					],
					echoY: [
						{ time: 12000, value: -1 },
						{ time: 12800, value: 1 }
					]
				}
			})
		}
	});
	expect(keyedEchoes[0].curves?.scale?.map((k) => k[1])).toEqual([60, 160]);
	// Change the written order independently of recitation order, then reopen the project.
	const numbers = [];
	for (const position of ['before', 'after'] as const) {
		for (const [mode, order] of [
			['reordered', [1, 0, 3, 2]],
			['shared', [1, 0, 2, 2]],
			['linked', [1, 0, 2, 3]],
			['partial', [1, 2, 3, 1]],
			['rtl', [1, 0, 3, 2]],
			['untimed', []]
		] as const) {
			const copy = decodeProject(tutorial);
			const { timeline, videoStyle, projectTranslation } = copy.content;
			const clip = timeline.getRecitationTrack().clips.find((c) => c instanceof SubtitleClip)!;
			const id = projectTranslation.addedTranslationEditions[0].name;
			const translation = clip.translations[id] as VerseTranslation;
			translation.text = mode === 'rtl' ? 'نور على نور سلام' : 'One two three four';
			translation.wbwRanges = order.map((arabicWordIndex, i) => ({
				arabicWordIndex,
				startUnitIndex: i,
				endUnitIndex: i
			}));
			if (mode === 'shared')
				translation.wbwRanges.push({ arabicWordIndex: 3, startUnitIndex: 2, endUnitIndex: 3 });
			if (mode === 'linked') clip.wordLinks = [1];
			const styles = videoStyle.getStylesOfTarget(id);
			styles.setStyle('show-verse-number', true);
			styles.setStyle('verse-number-position', position);
			styles.setStyle('verse-number-format', position === 'before' ? '[<number>] ' : ' [<number>]');
			styles.setStyle(
				'verse-number-numeral-system',
				mode === 'rtl' ? 'Arabic-Indic' : 'Western Arabic'
			);
			styles.setStyle('animation-13', JSON.stringify({ variant: 2, camera: { rhythm: 2 } }));
			const loaded = decodeProject(encodeProject(copy));
			const row = nativeCaptions(loaded, 10, [1000, 1100])[0].rows.find((r) => r.id === id)!;
			const count = new Set(translation.wbwRanges.map((r) => r.arabicWordIndex)).size;
			expect(row.times ?? []).toHaveLength(count);
			expect(row.runs.filter((r) => r.verse)).toHaveLength(1);
			const number = row.runs.at(position === 'before' ? 0 : -1)!;
			expect(number.verse).toBe(true);
			expect(number.text.trim()).toBe(mode === 'rtl' ? '[١]' : '[1]');
			expect(number.words).toEqual(count ? [position === 'before' ? 0 : count - 1] : undefined);
			if (mode === 'linked') expect(row.links).toEqual([1]);
			if (mode === 'reordered' || mode === 'rtl') {
				expect(row.runs.filter((r) => !r.verse && r.text.trim()).map((r) => r.words)).toEqual([
					[1],
					[0],
					[3],
					[2]
				]);
			}
			if (mode === 'shared') {
				expect(row.runs.filter((r) => r.words?.length === 2).map((r) => r.words)).toEqual([
					[2, 3],
					[2, 3]
				]);
			}
			numbers.push({ mode, position, runs: row.runs, times: row.times, links: row.links });
			if (mode !== 'reordered') continue;
			// A continuation may only repeat the suffix, a leading fragment only the prefix.
			for (const first of [true, false]) {
				translation.startWordIndex = first ? 0 : 2;
				clip.isLastWordsOfVerse = !first;
				for (const visible of [true, false]) {
					styles.setStyle('show-verse-number', visible);
					const fragment = nativeCaptions(copy, 10, [1000, 1100])[0].rows.find((r) => r.id === id)!;
					expect(fragment.runs.filter((r) => r.verse)).toHaveLength(
						visible && first === (position === 'before') ? 1 : 0
					);
				}
			}
		}
	}
	const destination = process.env.QC_RENDER_CATALOG;
	if (!destination) return;
	const screen = nativeMedia(project, 10, undefined, screenKinds.map(screenDefaults)).screen;
	expect(screen).toHaveLength(screenKinds.length);
	project.content.cameraMotion = cameraKinds.map((kind) => cameraDefaults(kind));
	const camera = nativeCaptions(project, 10)[0].camera_motion;
	expect(camera).toHaveLength(cameraKinds.length);

	const presets = combinations.map((combo) => {
		const copy = decodeProject(tutorial);
		applyCombination(animationScope(copy, 'arabic'), combo, true);
		return nativeCaptions(decodeProject(encodeProject(copy)), 10, [1000, 1100])[0].rows;
	});
	vi.stubGlobal(
		'fetch',
		async (path: string) => new Response(readFileSync('static/' + path, 'utf8'))
	);
	try {
		const content = await ProjectContent.getDefaultProjectContent('speech');
		const speech = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
			content
		);
		content.timeline.getSubtitleTrack().clips = [
			new SpeechClip(0, 1000, [textPart('A short lesson')], {}),
			new SpeechClip(1000, 2000, [textPart('Peace be upon you ﷺ')], {})
		];
		// Progressive Reading is projected onto the cumulative native pass and tested separately.
		animations[11] = animations[11].filter((a) => a.variant !== 21);
		applyCombination(animationScope(project, 'arabic'), cumulativeReading, true);
		const reading = nativeCaptions(project, 10, [1000, 1100])[0].rows.find(
			(r) => r.id === 'arabic'
		)!.styles;
		const scenes = nativeCaptions(decodeProject(encodeProject(speech)), 10);
		expect(scenes.length).toBeGreaterThanOrEqual(2);
		for (const verse of [1, 2, 6, 7, 8]) expect(await loadReferencedVerse(102, verse)).toBeTruthy();
		expect(await loadReferencedVerse(103, 1)).toBeTruthy();
		const quran = content.videoStyle.getStylesOfTarget('arabic-quran');
		quran.setStyle('show-decorative-brackets', true);
		quran.setStyle('show-verse-number', true);
		quran.setStyle('font-family', 'Hafs');
		quran.setStyle('mushaf-style', 'Uthmani');
		quran.setStyle('font-size', 114);
		content.videoStyle.getStylesOfTarget('global').setStyle('show-reciter-name', false);
		const arabic = content.videoStyle.getStylesOfTarget('arabic');
		arabic.setStyle('width', 42);
		arabic.setStyle('max-height', 760);
		arabic.setStyle('vertical-position', -210);
		arabic.setStyle('line-height', 1.3);
		const first = { surah: 102, verse: 1, startWord: null, endWord: null };
		const second = { ...first, verse: 2 };
		const sixth = { ...first, verse: 6, startWord: 1, endWord: 2 };
		const seventh = { ...first, verse: 7, startWord: 1, endWord: 4 };
		content.timeline.getSubtitleTrack().clips = [
			new SpeechClip(0, 1000, [textPart('ربنا يقول'), quranPart(first), quranPart(second)]),
			new SpeechClip(1000, 2000, [
				textPart('قال'),
				quranPart(first),
				textPart('ثم قال'),
				quranPart(second)
			]),
			new SpeechClip(2000, 3000, [
				textPart('قال'),
				quranPart({ ...second, startWord: 1, endWord: 1 })
			]),
			new SpeechClip(3500, 4500, [quranPart({ ...second, startWord: 2, endWord: 3 })]),
			new SpeechClip(4500, 5500, [quranPart(second), textPart('انتهى')]),
			new SpeechClip(5500, 6500, [quranPart(first)]),
			new SpeechClip(6500, 7500, [
				textPart('قال الله تعالى'),
				quranPart(first),
				textPart('ثم قال'),
				quranPart(second)
			]),
			new SpeechClip(7500, 9500, [quranPart(sixth), textPart(' '), quranPart(seventh)]),
			new SpeechClip(9500, 10500, [textPart('قال'), quranPart(sixth)]),
			new SpeechClip(11000, 12000, [quranPart(seventh)])
		];
		const examples = content.timeline.getSubtitleTrack().clips;
		quran.setStyleForClips([examples[5].id, examples[6].id], 'show-verse-number', false);
		arabic.setStyleForClips([examples[6].id], 'width', 31);
		const french = new Edition('fr', 'French', 'Test', 'French', 'ltr', '', '', '', '');
		content.projectTranslation.addedTranslationEditions = [french];
		content.videoStyle.styles.push(
			...(await content.videoStyle.prepareSpeechStylesForEdition(french))
		);
		const translation = content.videoStyle.getStylesOfTarget(french.name);
		translation.setStyle('vertical-position', 390);
		translation.setStyle('width', 72);
		translation.setStyle('max-height', 340);
		const translatedQuran = content.videoStyle.getStylesOfTarget('French-quran');
		translatedQuran.setStyle('verse-number-format', '<surah>:<number>');
		translatedQuran.setStyle('text-color', '#ffdf91');
		translatedQuran.setStyleForClips([examples[5].id, examples[6].id], 'show-verse-number', false);
		// Les plages coupent les sous-titres aux deux extrémités et retirent la parole intermédiaire.
		const skipRanges = [
			{ startTime: 2400, endTime: 3600 },
			{ startTime: 4500, endTime: 6000 }
		];
		const bounds = { startTime: 1500, endTime: 26400, skipRanges };
		const eighth = { ...first, verse: 8 };
		const next = { ...first, surah: 103 };
		const said = 'قال';
		const split = ['Puis', 'vous serez interrogés', 'ce jour-là', 'sur', 'les bienfaits.'];
		const wrapped = new SpeechClip(10000, 11000, [
			textPart(said),
			quranPart(first),
			quranPart(sixth),
			quranPart(seventh)
		]);
		arabic.setStyleForClips([wrapped.id], 'vertical-position', -270);
		translation.setStyleForClips([wrapped.id], 'vertical-position', 270);
		translation.setStyleForClips([wrapped.id], 'width', 46);
		const disabled = new SpeechClip(22400, 23400, [quranPart(seventh)]);
		const timed = new SpeechClip(24400, 26900, [quranPart(sixth)], {}, true, 1, {
			source: 'manual',
			timeFrom: 0,
			timeTo: 2.5,
			words: [
				{ start: 0, end: 1 },
				{ start: 1, end: 2 }
			]
		});
		// Les lettres indiquent les glyphes attendus en arabe, inversés pour le français.
		const cases: [SpeechClip, string][] = [
			[new SpeechClip(0, 1000, [quranPart(first)]), 'ML'],
			[new SpeechClip(1000, 2500, [quranPart(sixth)]), 'M'],
			[new SpeechClip(2500, 3500, [textPart(said)]), ''],
			[new SpeechClip(3500, 5000, [quranPart(seventh)]), 'L'],
			[new SpeechClip(5000, 6000, [quranPart(eighth)]), 'ML'],
			...['،', '.', '\n'].map((separator, i): [SpeechClip, string] => [
				new SpeechClip(6000 + i * 1000, 7000 + i * 1000, [
					textPart(said),
					quranPart(first),
					textPart(separator),
					quranPart(second)
				]),
				'ML'
			]),
			[new SpeechClip(9000, 10000, [textPart(said), quranPart(first), quranPart(first)]), 'ML'],
			[wrapped, 'ML'],
			[new SpeechClip(11000, 12000, [textPart(said), quranPart(eighth), quranPart(next)]), 'ML'],
			[new SpeechClip(12000, 13000, [textPart(said), quranPart(sixth)]), 'M'],
			[new SpeechClip(13000, 13400, [textPart('')]), ''],
			[new SpeechClip(13400, 14400, [quranPart(seventh)]), 'L'],
			...split.map((_, i): [SpeechClip, string] => [
				new SpeechClip(14400 + i * 1000, 15200 + i * 1000, [
					...(i ? [] : [textPart(said)]),
					quranPart({ ...eighth, startWord: i + 1, endWord: i + 1 })
				]),
				i === 0 ? 'M' : i === 4 ? 'L' : ''
			]),
			[new SpeechClip(19400, 20400, [textPart(said), quranPart(sixth), quranPart(seventh)]), 'ML'],
			[new SpeechClip(20400, 21400, [textPart(said), quranPart(sixth), quranPart(seventh)]), 'ML'],
			[new SpeechClip(21400, 22400, [textPart(said), quranPart(sixth)]), 'ML'],
			[disabled, ''],
			[new SpeechClip(23400, 24400, [quranPart(eighth), textPart('انتهى')]), 'ML'],
			[timed, 'ML'],
			[new SpeechClip(26900, 27900, [quranPart(seventh)]), 'ML']
		];
		for (const target of [quran, translatedQuran])
			target.setStyleForClips([disabled.id], 'show-decorative-brackets', false);
		for (const target of [arabic, translation]) {
			target.setStyleForClips([timed.id], 'wbw-enable', true);
			target.setStyleForClips(
				[timed.id],
				'animation-11',
				JSON.stringify({ variant: 0, sync: 'word' })
			);
		}
		const phrases: Record<string, string> = {
			'،': ',',
			'.': '.',
			'\n': '\n',
			'ربنا يقول': 'Notre Seigneur dit',
			قال: 'Il dit',
			'ثم قال': 'puis il dit',
			انتهى: 'Fin',
			'قال الله تعالى': 'Allah le Très-Haut dit'
		};
		const verses: Record<number, string> = {
			1: 'La rivalité pour accumuler vous distrait',
			6: 'Vous verrez, certes, la Fournaise.',
			7: 'Puis, vous la verrez certes, avec l’œil de certitude.',
			8: 'Puis vous serez interrogés ce jour-là sur les bienfaits.'
		};
		for (const clip of [...examples, ...cases.map(([clip]) => clip)]) {
			if (!(clip instanceof SpeechClip)) continue;
			const tr = new SpeechTranslation(clip.parts, 'reviewed');
			clip.translations.French = tr;
			for (const part of clip.parts) {
				if (part.type !== 'quran') {
					tr.textPart(part.id).text = phrases[part.text] ?? '';
					continue;
				}
				const { verse, startWord, endWord } = part.reference;
				let manualText =
					part.reference.surah === 103
						? 'Par le temps !'
						: verse === 8 && startWord
							? split[startWord - 1]
							: (verses[verse] ??
								(endWord === 1
									? 'jusqu’à ce que'
									: startWord === 2
										? 'vous visitiez les tombes'
										: 'jusqu’à ce que vous visitiez les tombes'));
				if ((clip.startTime === 19400 && verse === 6) || (clip.startTime === 20400 && verse === 7))
					manualText = '';
				if (clip === timed)
					tr.parts[part.id].wbwRanges = [
						{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 2 },
						{ arabicWordIndex: 1, startUnitIndex: 3, endUnitIndex: 4 }
					];
				tr.quranPart(part.id).selection = {
					startUnitIndex: 0,
					endUnitIndex: 0,
					isBruteForce: true,
					manualText
				};
			}
		}
		// Les derniers exemples sont prévisualisés après la fin de la plage d'export.
		const brackets = nativeCaptions(decodeProject(encodeProject(speech)), 10, undefined, {
			startTime: 0,
			endTime: 7500
		});
		for (const [start, arabicMarks, frenchMarks] of [
			[7500, 'ML', 'LM'],
			[9500, 'M', 'L'],
			[11000, 'L', 'M']
		] as const) {
			const rows = brackets.find((scene) => scene.start === start)!.rows;
			for (const [id, marks] of [
				['arabic', arabicMarks],
				['French', frenchMarks]
			]) {
				const runs = rows.find((row) => row.id === id)!.runs;
				expect(runs.filter((run) => run.font === 'QPC2BSML').map((run) => run.text)).toEqual([
					...marks
				]);
			}
		}
		content.timeline.getSubtitleTrack().clips = cases.map(([clip]) => clip);
		const reopened = decodeProject(encodeProject(speech));
		reopened.projectEditorState.export.skipRanges = skipRanges;
		const ranges = retainedRanges(reopened, bounds.startTime, bounds.endTime);
		expect(ranges).toEqual([
			{ start: 1500, end: 2400 },
			{ start: 3600, end: 4500 },
			{ start: 6000, end: 26400 }
		]);
		const edgeCases = nativeCaptions(reopened, 10, undefined, { ...bounds, cameraRanges: ranges });
		for (const [clip, marks] of cases) {
			const rows = edgeCases.find((scene) => scene.start === clip.startTime)!.rows;
			for (const id of ['arabic', 'French']) {
				const runs = rows.find((row) => row.id === id)?.runs ?? [];
				if (clip.startTime !== 13000) expect(runs.length).toBeGreaterThan(0);
				const signs = runs.filter((run) => run.font === 'QPC2BSML');
				const expected =
					id === 'arabic' ? [...marks] : [...marks].map((sign) => (sign === 'M' ? 'L' : 'M'));
				expect
					.soft(
						signs.map((run) => run.text),
						id + ' ' + clip.startTime
					)
					.toEqual(expected);
				if (clip === timed)
					expect
						.soft(
							signs.map((run) => run.words),
							id
						)
						.toEqual([[0], [1]]);
			}
		}
		writeFileSync(
			destination,
			JSON.stringify({
				background: { environment, camera_motion },
				animations,
				numbers,
				echoes,
				keyedEchoes,
				camera,
				screen,
				presets,
				reading: {
					'animation-11': reading['animation-11'],
					'text-color': reading['text-color'],
					'wbw-enable': true
				},
				speech: scenes,
				edgeCases,
				ranges,
				brackets,
				transitions: Object.entries(transitionCatalog)
					.filter(([, t]) => t.kind === 'video')
					.map(([id]) => id),
				environments: environments.map((kind) => nativeEnvironment(environmentDefaults(kind)))
			})
		);
	} finally {
		vi.unstubAllGlobals();
	}
}, 30000);
