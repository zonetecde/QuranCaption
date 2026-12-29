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
		for (const verse of [1, 2]) expect(await loadReferencedVerse(102, verse)).toBeTruthy();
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
			])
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
		const phrases: Record<string, string> = {
			'ربنا يقول': 'Notre Seigneur dit',
			قال: 'Il dit',
			'ثم قال': 'puis il dit',
			انتهى: 'Fin',
			'قال الله تعالى': 'Allah le Très-Haut dit'
		};
		for (const clip of examples) {
			if (!(clip instanceof SpeechClip)) continue;
			const tr = new SpeechTranslation(clip.parts, 'reviewed');
			clip.translations.French = tr;
			for (const part of clip.parts) {
				if (part.type !== 'quran') {
					tr.textPart(part.id).text = phrases[part.text] ?? '';
					continue;
				}
				const { verse, startWord, endWord } = part.reference;
				const manualText =
					verse === 1
						? 'La rivalité pour accumuler vous distrait'
						: endWord === 1
							? 'jusqu’à ce que'
							: startWord === 2
								? 'vous visitiez les tombes'
								: 'jusqu’à ce que vous visitiez les tombes';
				tr.quranPart(part.id).selection = {
					startUnitIndex: 0,
					endUnitIndex: 0,
					isBruteForce: true,
					manualText
				};
			}
		}
		const brackets = nativeCaptions(decodeProject(encodeProject(speech)), 10);
		writeFileSync(
			destination,
			JSON.stringify({
				background: { environment, camera_motion },
				animations,
				numbers,
				echoes,
				camera,
				screen,
				presets,
				reading: {
					'animation-11': reading['animation-11'],
					'text-color': reading['text-color'],
					'wbw-enable': true
				},
				speech: scenes,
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
