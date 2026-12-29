import { guideRoutes, handbook, replyGuide } from '$lib/services/ai/guides';
import { transitionCatalog } from '$lib/core/transitions';
import { scalar, screenPatch, excluded } from '$lib/services/ai/aiContract';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType } from '$lib/classes/enums';
import { Duration } from '$lib/classes/timeline/Duration';
import { AssetClip, CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { it, expect, vi, beforeAll } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SpeechTranslation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';
import * as catalog from '$lib/services/translations/translationCatalog.svelte';
import { prepare, targets, prepareEditor, translationResources } from '$lib/services/ai/assistant';
import { prepareDocument } from '$lib/services/ai/documentEdits';
import {
	loadCustomStyleCategoryDefinition,
	loadCompositeStyleDefinitions,
	loadStyleCategoryDefinitions
} from '$lib/services/styles/StyleDefinitionCatalog';
import { screenCatalogue, screenKinds, validScreen } from '$lib/core/screenEffects';
import { clipParameters } from '$lib/core/clipParameters';
import { cameraCombinations } from '$lib/editor/styles/animations';
import { environments, movements } from '$lib/core/cameraMotion';
import {
	animationVariantCounts,
	cameraControls,
	cameraLayouts
} from '$lib/classes/styles/definitions/animations';
import { createHash } from 'node:crypto';

vi.mock('$lib/platform/appData', () => ({ v4Path: async (...parts: string[]) => parts.join('/') }));

it('links only published guide and video pairs, including the two trimming methods', () => {
	for (const [, ...targets] of handbook.tutorials) {
		for (const target of targets) {
			expect(guideRoutes).toContain(target);
			expect(replyGuide([{ target }])?.media).toBeDefined();
			expect(guideRoutes).toContain(target.slice(0, -3));
		}
	}
	expect(replyGuide([{ target: 'guide:madd-stretch:52' }])).toEqual({
		url: 'https://qurancaption.com/documentation/madd-stretch',
		media: 'https://videos.qurancaption.com/v4/52-Madd-Stretch'
	});
	expect(replyGuide([{ target: 'guide:trimming:12' }])?.media).toMatch(/12-Trim-by-hand$/);
	expect(
		replyGuide([{ target: 'guide:trimming' }, { target: 'guide:trimming:13' }])?.media
	).toMatch(/13-Trim-with-AI$/);
	expect(replyGuide([{ target: 'guide:monitor' }])?.media).toBeUndefined();
	for (const target of [
		'guide:madd-stretch:13',
		'guide:../other',
		'https://example.org',
		'settings'
	])
		expect(replyGuide([{ target }])).toBeUndefined();
});

beforeAll(() => {
	initializeClassRegistry();
	loadLocale('fr');
	setLocale('fr');
});
/** @returns {Promise<Project>} Projet indépendant avec deux éditions. */
async function fixture() {
	const c = await ProjectContent.getDefaultProjectContent();
	for (const name of ['French', 'English']) {
		c.projectTranslation.addedTranslationEditions.push(
			new Edition(name, name, name, name, 'ltr', '', '', '', '')
		);
		c.videoStyle.styles.push(await VideoStyleFactory.createTranslationStyles(name));
	}
	return new Project(new ProjectDetail('Dotty', ''), c);
}
/** @returns {Promise<Project>} Sous-titre chronométré avec texte de référence. */
async function alignedProject() {
	const p = await fixture();
	const clip = new SubtitleClip(
		0,
		4000,
		1,
		1,
		0,
		3,
		'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ',
		['a', 'b', 'c', 'd'],
		true,
		true
	);
	clip.alignmentMetadata = {
		source: 'api',
		segment: 1,
		timeFrom: 0,
		timeTo: 4,
		refFrom: '1:1:1',
		refTo: '1:1:4',
		matchedText: clip.text,
		words: Array.from({ length: 4 }, (_, i) => ({
			location: '1:1:' + (i + 1),
			start: i,
			end: i + 1
		}))
	};
	for (const name of ['French', 'English']) {
		clip.translations[name] = new VerseTranslation('one two three four', 'completed by default');
		p.content.projectTranslation.versesTranslations[name] = { '1:1': 'one two three four' };
	}
	p.content.timeline.getRecitationTrack().clips.push(clip);
	getProjectSession(p);
	return p;
}
it('previews, applies and undoes 817 caption edits in a single transaction', async () => {
	const p = await alignedProject();
	const clips = p.content.timeline.getRecitationTrack().clips as SubtitleClip[];
	const first = clips[0];
	for (let i = 1; i < 817; i++) clips.push(first.cloneWithTimes(i * 4000, (i + 1) * 4000));
	const changes = clips.map((c) => ({
		target: 'clip:' + c.id,
		key: 'patch',
		value: [
			{ op: 'replace', path: '/bookmarked', value: true },
			{ op: 'add', path: '/wordLinks', value: [1, 3] }
		]
	}));
	const plan = prepareDocument(p, changes);
	expect(plan.diffs).toHaveLength(1634);
	expect(
		plan
			.previewCopy()
			.content.timeline.getRecitationTrack()
			.clips.every((c) => (c as SubtitleClip).bookmarked)
	).toBe(true);
	expect(clips.every((c) => !c.bookmarked)).toBe(true);
	await plan.apply();
	expect(clips.every((c) => c.bookmarked)).toBe(true);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(clips.every((c) => !c.bookmarked && !c.wordLinks?.length)).toBe(true);
}, 20000);

it('previews native edition removal, respects locks and restores the texts with one undo', async () => {
	const p = await alignedProject();
	const pt = p.content.projectTranslation;
	const proposal = {
		summary: 'Remove French',
		changes: [{ target: 'translations', key: 'remove', value: { edition: 'French' } }]
	};
	const plan = await prepareEditor(p, proposal, []);
	expect(plan.diffs).toMatchObject([{ target: 'French', key: 'remove' }]);
	expect(pt.versesTranslations.French).toBeDefined();
	const track = p.content.timeline.getRecitationTrack();
	track.locked = true;
	await expect(prepareEditor(p, proposal, [])).rejects.toThrow();
	track.locked = false;
	await (await prepareEditor(p, proposal, [])).apply();
	expect(pt.versesTranslations.French).toBeUndefined();
	expect(pt.versesTranslations.English).toBeDefined();
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(p.content.projectTranslation.versesTranslations.French['1:1']).toBe('one two three four');
});

it('previews grouped words and structured edits without mutating, applies to stable ids and undoes together', async () => {
	const p = await alignedProject();
	const timeline = p.content.timeline;
	const clip = timeline.getRecitationTrack().clips[0] as SubtitleClip;
	const changes = [
		{
			target: 'clip:' + clip.id,
			key: 'patch',
			value: [
				{ op: 'add', path: '/wordLinks', value: [1, 2] },
				{ op: 'replace', path: '/bookmarked', value: true }
			]
		},
		{
			target: 'document',
			key: 'patch',
			value: [
				{ op: 'add', path: '/content/timeline/markers/-', value: { time: 1000, name: 'Cue' } }
			]
		}
	];
	const plan = prepareDocument(p, changes);
	expect(plan.diffs[0]).toMatchObject({
		key: 'wordLinks',
		after: clip.text.split(' ').slice(0, 3).join(' ') + ' | ' + clip.text.split(' ')[3]
	});
	expect(plan.diffs[2]).toMatchObject({
		json: true,
		before: [],
		after: [{ time: 1000, name: 'Cue' }]
	});
	expect(clip.wordLinks).toBeUndefined();
	expect(timeline.markers).toHaveLength(0);
	const scene = plan.previewCopy();
	const copied = scene.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	expect(copied.id).toBe(clip.id);
	expect(copied.bookmarked).toBe(true);
	expect(copied.wordLinks).toEqual([1, 2]);
	expect(scene.content.timeline.markers).toEqual([{ time: 1000, name: 'Cue' }]);
	copied.wordLinks!.push(3);
	expect(clip.wordLinks).toBeUndefined();
	expect(clip.bookmarked).toBe(false);
	expect(timeline.markers).toHaveLength(0);
	await plan.apply();
	expect(clip.wordLinks).toEqual([1, 2]);
	expect(clip.bookmarked).toBe(true);
	expect(timeline.markers).toHaveLength(1);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(clip.wordLinks).toBeUndefined();
	expect(clip.bookmarked).toBe(false);
	expect(timeline.markers).toHaveLength(0);
	expect(() => plan.previewCopy()).toThrow('stale');
});
it('previews links and a recut together, keeps local links and undoes the entire proposal', async () => {
	const p = await alignedProject();
	const track = p.content.timeline.getRecitationTrack();
	const id = track.clips[0].id;
	const target = 'clip:' + id;
	const cut = { target, key: 'regroup', value: { ids: [id], ends: [1, 3] } };
	const links = { target, key: 'patch', value: [{ op: 'add', path: '/wordLinks', value: [1, 3] }] };
	const plan = prepareDocument(p, [cut, links]);
	expect(plan.diffs.map((d) => d.key)).toContain('wordLinks');
	expect(plan.diffs.map((d) => d.key)).toContain('regroup');
	expect(track.clips).toHaveLength(1);
	expect((track.clips[0] as SubtitleClip).wordLinks).toBeUndefined();
	const scene = plan.previewCopy();
	expect(
		scene.content.timeline.getRecitationTrack().clips.map((c) => (c as SubtitleClip).wordLinks)
	).toEqual([[1], [1]]);
	expect(track.clips).toHaveLength(1);
	await plan.apply();
	expect(track.clips.map((c) => (c as SubtitleClip).wordLinks)).toEqual([[1], [1]]);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(track.clips).toHaveLength(1);
	expect((track.clips[0] as SubtitleClip).wordLinks).toBeUndefined();
	links.value[0].value = [2];
	expect(() => prepare(p, { summary: 'across cut', changes: [links, cut] })).toThrow('boundary');
});
it('splits, trims, and rejoins an aligned verse with exact edition ranges and one undo per proposal', async () => {
	const p = await alignedProject();
	const track = p.content.timeline.getRecitationTrack();
	const target = 'clip:' + track.clips[0].id;
	const history = getProjectSession(p).history;
	const original = encodeProject(p);
	const cut = prepare(p, {
		summary: 'cut',
		changes: [{ target, key: 'regroup', value: { ids: [track.clips[0].id], ends: [1, 3] } }]
	});
	expect(track.clips.length).toBe(1);
	await cut.apply();
	expect(track.clips.map((c) => [c.startTime, c.endTime])).toEqual([
		[0, 2000],
		[2000, 4000]
	]);
	const rows = track.clips as SubtitleClip[];
	expect(rows[1].alignmentMetadata?.words[0].start).toBe(0);
	const changes = rows.map((clip, i) => ({
		target: 'clip:' + clip.id,
		key: 'patch',
		value: [
			{ op: 'replace', path: '/translations/English/text', value: i ? 'three four' : 'one two' }
		]
	}));
	expect(() => prepare(p, { summary: 'gap', changes: [changes[0]] })).toThrow();
	expect(() =>
		prepare(p, {
			summary: 'bad',
			changes: [
				{
					...changes[0],
					value: [{ op: 'replace', path: '/translations/English/text', value: 'rewritten' }]
				}
			]
		})
	).toThrow();
	await prepare(p, { summary: 'trim', changes }).apply();
	expect(rows[1].translations.English).toMatchObject({
		text: 'three four',
		startWordIndex: 2,
		endWordIndex: 3,
		status: 'ai trimmed'
	});
	expect(rows[1].translations.French.text).toBe('one two three four');
	await prepare(p, {
		summary: 'join',
		changes: [{ target, key: 'regroup', value: { ids: rows.map((c) => c.id), ends: [3] } }]
	}).apply();
	expect(track.clips).toHaveLength(1);
	expect((track.clips[0] as SubtitleClip).translations.English.text).toBe('one two three four');
	expect(history.undo()).toBe(true);
	expect(track.clips).toHaveLength(2);
	expect(history.undo()).toBe(true);
	expect(history.undo()).toBe(true);
	expect(encodeProject(p).content.timeline.tracks).toEqual(original.content.timeline.tracks);
});
it('rejects unsafe paths, locked or missing targets, invalid links and hidden canonical changes', async () => {
	const p = await alignedProject();
	const track = p.content.timeline.getRecitationTrack();
	const target = 'clip:' + track.clips[0].id;
	for (const path of [
		'/text',
		'/id',
		'/parts',
		'/alignmentMetadata/words/0/start',
		'/wordLinks',
		'/translations/French/__proto__',
		'/translations/French/inlineStyleRuns/constructor',
		'/translations/French/manuallyEdited'
	]) {
		expect(() =>
			prepare(p, {
				summary: 'unsafe',
				changes: [{ target, key: 'patch', value: [{ op: 'add', path, value: [4] }] }]
			})
		).toThrow();
	}
	const changes = [
		{ target, key: 'patch', value: [{ op: 'add', path: '/wordLinks', value: [1] }] }
	];
	track.locked = true;
	expect(() => prepare(p, { summary: 'test', changes })).toThrow();
	track.locked = false;
	expect(() =>
		prepare(p, { summary: 'test', changes: [{ ...changes[0], target: 'clip:99' }] })
	).toThrow();
});
it('detects changes to the editor catalogue used by the API', () => {
	const data = Object.fromEntries(
		(['global', 'subtitle'] as const).map((f) => [
			f,
			Object.fromEntries(
				loadStyleCategoryDefinitions(f)
					.flatMap((c) => c.styles ?? [])
					.map((s) => [s.id, [s.valueType, s.valueMin, s.valueMax, s.options]])
			)
		])
	);
	const catalogue = JSON.stringify({
		...data,
		screens: screenCatalogue,
		animations: animationVariantCounts,
		cameraControls,
		cameraLayouts,
		movements,
		environments,
		presets3d: Object.keys(cameraCombinations),
		media: clipParameters,
		custom: Object.fromEntries(
			[
				...(loadCustomStyleCategoryDefinition().styles ?? []),
				...loadCompositeStyleDefinitions()
			].map((s) => [s.id, [s.valueType, s.valueMin, s.valueMax, s.options]])
		),
		transitions: transitionCatalog
	});
	expect(
		createHash('sha256').update(catalogue).digest('hex'),
		'Review the editor changes and sync the API snapshot in src/aiCatalogue.ts before updating both catalogue tests.'
	).toBe('44e786eb8013d2b49cc450a9970461387f4a3e3ff0a6a901179db2971034fefe');
});
it('applies and restores a reading scene with independent camera, environment and screen changes', async () => {
	const p = await fixture();
	const before = encodeProject(p);
	const changes = [
		{
			target: 'arabic',
			key: 'animation-13',
			value: { variant: 10, camera: { rhythm: 2, travel: 730, blur: 1.4 } }
		},
		{
			target: 'global',
			key: 'camera:zoomIn',
			value: { target: 'text', layer: 'English', intensity: 32 }
		},
		{ target: 'global', key: 'environment', value: { kind: 'andalusianPalace', light: 80 } },
		{ target: 'global', key: 'screen:rain', value: { intensity: 17 } }
	];
	const plan = await prepareEditor(p, { summary: '3D', changes }, []);
	expect(encodeProject(p)).toEqual(before);
	await plan.apply();
	const saved = decodeProject(encodeProject(p));
	expect(saved.content.environment).toMatchObject({ kind: 'andalusianPalace', light: 80 });
	expect(saved.content.cameraMotion[0]).toMatchObject({
		kind: 'zoomIn',
		layer: 'English',
		intensity: 32
	});
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
	const key = 'animation-13';
	for (const variant of [2, 10, 2]) {
		const value = { variant, camera: variant === 2 ? { fov: 66 } : { travel: 230 } };
		await prepare(saved, { summary: 'edit', changes: [{ target: 'arabic', key, value }] }).apply();
	}
	const reading = JSON.parse(
		String(saved.content.videoStyle.getStylesOfTarget('arabic').findStyle(key)?.value)
	);
	expect(reading).toMatchObject({
		variant: 2,
		camera: { fov: 66 },
		views: { 10: { travel: 230, blur: 1.4 } }
	});
	saved.content.cameraMotion[0].locked = true;
	for (const change of [
		{ target: 'global', key: 'camera:zoomIn:0', value: null },
		{ target: 'global', key: 'camera:spin', value: { locked: false } },
		{ target: 'global', key: 'environment', value: { pilot: 'missing' } },
		{ target: 'arabic', key, value: { camera: { fov: 110 } } }
	])
		expect(() => prepare(saved, { summary: 'invalid', changes: [change] })).toThrow();
	saved.content.cameraMotion[0].locked = false;
	await prepare(saved, {
		summary: 'remove',
		changes: [{ target: 'global', key: 'camera:zoomIn:0', value: null }]
	}).apply();
	expect(saved.content.cameraMotion).toHaveLength(0);
});
it('supports the native 3D presets and every movement and environment', async () => {
	const p = await fixture();
	for (const kind of movements)
		await prepare(p, {
			summary: kind,
			changes: [{ target: 'global', key: 'camera:' + kind, value: {} }]
		}).apply();
	expect(p.content.cameraMotion.map((x) => x.kind)).toEqual(movements);
	for (const kind of environments) {
		await prepare(p, {
			summary: kind,
			changes: [{ target: 'global', key: 'environment', value: { kind } }]
		}).apply();
		expect(p.content.environment.kind).toBe(kind);
	}
	for (const [value, combo] of Object.entries(cameraCombinations)) {
		await prepare(p, {
			summary: value,
			changes: [{ target: 'arabic', key: 'preset3d', value }]
		}).apply();
		expect(p.content.environment.kind).toBe(combo.camera?.environment?.kind);
		expect(p.content.cameraMotion).toHaveLength(movements.length);
	}
});
it('applies Quran and composition settings together and restores them on undo', async () => {
	const p = await fixture();
	const history = getProjectSession(p).history;
	const before = encodeProject(p);
	const changes = [
		{ target: 'global', key: 'video-dimension', value: { width: 1080, height: 1920 } },
		{ target: 'global', key: 'overlay-enable', value: true },
		{ target: 'global', key: 'background-overlay-mode', value: 'fade-left' },
		{ target: 'global', key: 'overlay-custom-css', value: 'opacity: 0.82;' },
		{ target: 'arabic', key: 'mushaf-style', value: 'Tajweed' },
		{ target: 'arabic', key: 'word-phonetics', value: true },
		{ target: 'arabic', key: 'word-translation', value: true }
	];
	const plan = await prepareEditor(p, { summary: 'styles', changes }, []);
	expect(encodeProject(p)).toEqual(before);
	await plan.apply();
	const saved = decodeProject(encodeProject(p));
	for (const { target, key, value } of changes)
		expect(
			saved.content.videoStyle
				.getStylesOfTarget(target)
				.findStyle(key as import('$lib/classes/styles/types').StyleName)?.value
		).toEqual(value);
	expect(saved.content.videoStyle.getStylesOfTarget('arabic').findStyle('font-family')?.value).toBe(
		'QPC2'
	);
	expect(history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
	await prepare(p, {
		summary: 'lecture',
		changes: [{ target: 'arabic', key: 'riwayah', value: 'Warsh' }]
	}).apply();
	expect(p.content.videoStyle.getStylesOfTarget('arabic').findStyle('riwayah')?.value).toBe(
		'Warsh'
	);
	for (const change of [
		{ target: 'French', key: 'riwayah', value: 'Warsh' },
		{
			target: 'global',
			key: 'overlay-custom-css',
			value: 'background:url(https://example.invalid)'
		}
	])
		expect(() => prepare(p, { summary: 'invalid', changes: [change] })).toThrow();
});
it('keeps an existing fade, creates one transaction and reopens both editions and rain', async () => {
	const p = await fixture();
	const fr = p.content.videoStyle.getStylesOfTarget('French');
	const fade = {
		variant: 0,
		duration: 500,
		delay: 250,
		sync: 'fixed',
		easing: 'easeOut',
		wholeAyah: true,
		enabled: true
	};
	fr.setStyle('animation-0', JSON.stringify(fade));
	const before = encodeProject(p);
	const h = getProjectSession(p).history;
	const proposal = {
		summary: 'test',
		changes: [
			{ target: 'arabic', key: 'font-size', value: 96 },
			{ target: 'French', key: 'text-color', value: '#ffffee' },
			{ target: 'French', key: 'shadow-enable', value: true },
			{ target: 'English', key: 'text-color', value: '#00ff00' },
			{ target: 'English', key: 'hidden', value: true },
			{
				target: 'global',
				key: 'screen:rain',
				value: {
					protect: true,
					behind: true,
					intensity: 20,
					controls: screenCatalogue.rain.controls,
					tint: screenCatalogue.rain.tint
				}
			},
			{ target: 'French', key: 'fade', value: 750 }
		]
	};
	const plan = prepare(p, proposal);
	expect(plan.diffs.find((d) => d.key === 'screen:rain')?.after).toEqual({
		protect: true,
		behind: true,
		intensity: 20
	});
	expect(plan.diffs.at(-1)).toMatchObject({ before: '500 ms', after: '750 ms' });
	expect(encodeProject(p)).toEqual(before);
	plan.apply();
	expect(JSON.parse(String(fr.findStyle('animation-0')?.value))).toEqual({
		...fade,
		duration: 750
	});
	expect(p.content.timeline.translations.English.hidden).toBe(true);
	const order = getOverlayLayerOrder(p.content);
	expect(order.indexOf(Object.keys(p.content.screenEffects)[0])).toBeLessThan(
		order.indexOf('arabic')
	);
	const after = encodeProject(p);
	expect(encodeProject(decodeProject(after))).toEqual(after);
	expect(h.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
	expect(h.redo()).toBe(true);
	expect(encodeProject(p)).toEqual(after);
});
it('checks locks and rejects writes outside the catalogue before mutating', async () => {
	const p = await fixture();
	p.content.timeline.translations.French = { locked: true };
	expect(targets(p)).not.toContain('arabic');
	for (const key of ['riwayah', 'custom-css', '__proto__', 'bad']) {
		expect(() =>
			prepare(p, {
				summary: 'test',
				changes: [
					{ target: 'English', key: 'font-size', value: 20 },
					{ target: 'English', key, value: 'x' }
				]
			})
		).toThrow();
	}
	expect(p.content.videoStyle.getStylesOfTarget('English').findStyle('font-size')?.value).toBe(60);
});
it('accepts each screen family and refuses out-of-range controls', async () => {
	const p = await fixture();
	for (const kind of screenKinds) {
		const change = { target: 'global', key: 'screen:' + kind, value: { intensity: 12 } };
		prepare(p, { summary: 'test', changes: [change] }).apply();
		expect(() =>
			prepare(p, { summary: 'test', changes: [{ ...change, value: { intensity: 101 } }] })
		).toThrow();
	}
	expect(Object.values(p.content.screenEffects).every(validScreen)).toBe(true);
});

it('defaults to the entire track and isolates selections and individual subtitles', async () => {
	const p = await fixture();
	const tr = p.content.timeline.getSubtitleTrack();
	const rows = Array.from(
		{ length: 4 },
		(_, i) => new SubtitleClip(i * 2000, 2000 + i * 2000, 1, 1, 0, 3, '', [], true, true)
	);
	tr.clips.push(...rows);
	const selected = rows.slice(0, 3).map((c) => c.id);
	const style = p.content.videoStyle.getStylesOfTarget('arabic');
	const change = { target: 'arabic', key: 'font-size', value: 105 };
	prepare(p, { summary: 'global', selection: selected, changes: [change] }).apply();
	expect(style.getEffectiveValue('font-size', rows[3].id)).toBe(105);
	prepare(p, {
		summary: 'local',
		selection: selected,
		changes: [{ ...change, value: 125, scope: 'selection' }]
	}).apply();
	prepare(p, {
		summary: 'one',
		changes: [{ ...change, value: 150, scope: ('clip:' + rows[1].id) as `clip:${number}` }]
	}).apply();
	expect(rows.map((c) => style.getEffectiveValue('font-size', c.id))).toEqual([125, 150, 125, 105]);
	expect(() =>
		prepare(p, { summary: 'none', changes: [{ ...change, scope: 'selection' }] })
	).toThrow();
	expect(() =>
		prepare(p, { summary: 'none', changes: [{ ...change, scope: 'clip:42' }] })
	).toThrow();
});
it('rolls back earlier writes if the second mutation fails', async () => {
	const p = await fixture();
	const before = encodeProject(p);
	const plan = prepare(p, {
		summary: 'test',
		changes: [
			{ target: 'French', key: 'font-size', value: 88 },
			{ target: 'English', key: 'font-size', value: 120, time: 0 }
		]
	});
	vi.spyOn(p.content.videoStyle.getStylesOfTarget('English'), 'setKeyframe').mockImplementationOnce(
		() => {
			throw Error('interrupted');
		}
	);
	expect(() => plan.apply()).toThrow('interrupted');
	expect(encodeProject(p)).toEqual(before);
});
it('previews speech translation edits by part, respects locks and restores the original with undo', async () => {
	const p = new Project(
		new ProjectDetail('Dotty', '', undefined, undefined, null, null, 'speech'),
		await ProjectContent.getDefaultProjectContent('speech')
	);
	const clip = new SpeechClip(0, 2000, 'Original');
	const edition = new Edition('ur', 'ur', 'Urdu', 'Urdu', 'rtl', '', '', '', '1');
	p.content.projectTranslation.addedTranslationEditions.push(edition);
	p.content.videoStyle.styles.push(await VideoStyleFactory.createTranslationStyles(edition.name));
	const track = p.content.timeline.getSubtitleTrack();
	track.clips.push(clip);
	const id = clip.parts[0].id;
	const translation = new SpeechTranslation(clip.parts);
	translation.textPart(id).text = '»';
	clip.translations[edition.name] = translation;
	const path = '/translations/' + edition.name + '/parts/' + id + '/text';
	const changes = [
		{ target: 'clip:' + clip.id, key: 'patch', value: [{ op: 'replace', path, value: '”' }] }
	];
	track.locked = true;
	expect(() => prepareDocument(p, changes)).toThrow();
	track.locked = false;
	const before = encodeProject(p);
	const plan = prepareDocument(p, changes);
	expect(plan.diffs[0]).toMatchObject({ target: edition.name, before: '»', after: '”' });
	const scene = plan.previewCopy();
	const copy = scene.content.timeline.getSubtitleTrack().clips[0] as SpeechClip;
	expect(copy.translations[edition.name].textPart(id).text).toBe('”');
	expect(encodeProject(p)).toEqual(before);
	plan.apply();
	expect(clip.translations[edition.name].textPart(id).text).toBe('”');
	expect(clip.text).toBe('Original');
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
});

it('keeps speech identities and uses the native timeline plan', async () => {
	const p = new Project(
		new ProjectDetail('Dotty', '', undefined, undefined, null, null, 'speech'),
		await ProjectContent.getDefaultProjectContent('speech')
	);
	const tr = p.content.timeline.getSubtitleTrack();
	const clip = new SpeechClip(0, 2000, 'Bonjour');
	tr.clips.push(clip);
	const id = clip.parts[0].id;
	const target = 'clip:' + clip.id;
	prepare(p, {
		summary: 'test',
		changes: [{ target, key: 'part:' + id, value: 'Bonsoir' }]
	}).apply();
	expect(clip.parts[0]).toMatchObject({ id, text: 'Bonsoir' });
	const move = prepare(p, { summary: 'test', changes: [{ target, key: 'move', value: 300 }] });
	expect(clip.startTime).toBe(0);
	await move.apply();
	expect(tr.clips.find((c) => c.id === clip.id)?.startTime).toBe(300);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(tr.clips.find((c) => c.id === clip.id)?.startTime).toBe(0);
});

it('keeps custom lettering local, protects notes, rejects code and checks time ranges', async () => {
	const p = await fixture();
	const c = new CustomTextClip(VideoStyleFactory.createCustomCategory());
	p.content.timeline.getCustomClipTrack()!.clips.push(c);
	const target = 'custom:' + c.id;
	const before = encodeProject(p);
	const plan = prepare(p, {
		summary: 'test',
		changes: [
			{ target, key: 'text', value: 'Bonsoir' },
			{ target, key: 'font-size', value: 75 },
			{
				target: 'global',
				key: 'reciter-name-time-ranges',
				value: [{ startTime: 100, endTime: 800 }]
			}
		]
	});
	expect(() =>
		prepare(p, { summary: 'test', changes: [{ target, key: 'text', value: '<script>' }] })
	).toThrow();
	expect(() =>
		prepare(p, {
			summary: 'test',
			changes: [{ target: 'global', key: 'overlay-custom-css', value: 'color:red' }]
		})
	).toThrow();
	expect(() =>
		prepare(p, {
			summary: 'test',
			changes: [
				{
					target: 'global',
					key: 'reciter-name-time-ranges',
					value: [{ startTime: 900, endTime: 800 }]
				}
			]
		})
	).toThrow();
	await plan.apply();
	expect(c.getText()).toBe('Bonsoir');
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
	c.translationNote = { edition: 'French', source: 10, original: 'Note' };
	expect(targets(p)).not.toContain(target);
});

it('prepares an export range without exporting and restores it with the composition', async () => {
	const p = await fixture();
	p.content.timeline
		.getSubtitleTrack()
		.clips.push(new SubtitleClip(0, 2000, 1, 1, 0, 3, '', [], true, true));
	const history = getProjectSession(p).history;
	const state = p.projectEditorState.export;
	const before = encodeProject(p);
	const change = {
		target: 'export',
		key: 'settings',
		value: { videoStartTime: 100, videoEndTime: 1800, fps: 24, videoCodec: 'h264' }
	};
	const plan = prepare(
		p,
		{
			summary: 'test',
			changes: [
				{ target: 'global', key: 'video-dimension', value: { width: 1080, height: 1920 } },
				change
			]
		},
		state
	);
	expect(encodeProject(p)).toEqual(before);
	await plan.apply();
	expect(state.videoStartTime).toBe(100);
	expect(state.fps).toBe(24);
	expect(history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
	expect(() =>
		prepare(p, { summary: 'invalid', changes: [{ ...change, value: { publish: true } }] }, state)
	).toThrow();
});

it('adds an installed translation with a mapped local style as one undoable edit', async () => {
	const p = await fixture();
	p.content.timeline
		.getSubtitleTrack()
		.clips.push(new SubtitleClip(0, 2000, 1, 1, 0, 3, '', [], true, true));
	const { videoStyle, projectTranslation } = p.content;
	videoStyle.getStylesOfTarget('English').setStyle('text-color', '#998877');
	const data = VideoStylePresetSerializer.serialize(videoStyle, new Set(), p.content);
	const presets = [
		{
			id: 7,
			name: 'Sun',
			data,
			createdAt: '',
			updatedAt: '',
			resolution: { width: 1080, height: 1920 }
		}
	];
	const edition = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '1');
	catalog.translationCatalog.availableTranslations.French = {
		...catalog.translationCatalog.getTranslationMetadata('French'),
		translations: [edition]
	};
	catalog.library.installed.fr = {
		bytes: 1,
		item: {
			id: 'fr',
			version: '1',
			size: 1,
			fonts: 0,
			title: '',
			author: 'Test',
			language: 'fr',
			direction: 'ltr',
			source: '',
			description: '',
			sha256: '',
			file: 'private'
		}
	};
	const read = vi.spyOn(catalog, 'previewEdition').mockResolvedValue({
		version: '1',
		verses: [{ sura: 1, aya: 1, translation: 'Test', footnotes: '' }]
	});
	try {
		expect(JSON.stringify(translationResources(p, presets))).not.toContain('private');
		const proposal = {
			summary: 'test',
			changes: [
				{
					target: 'translations',
					key: 'add',
					value: { edition: 'fr', preset: 7, source: 'English' }
				}
			]
		};
		const history = getProjectSession(p).history;
		const before = encodeProject(p);
		const plan = await prepareEditor(p, proposal, presets);
		expect(encodeProject(p)).toEqual(before);
		expect(plan.diffs.some((d) => d.after === '#998877')).toBe(true);
		await plan.apply();
		expect(projectTranslation.versesTranslations.fr['1:1']).toBe('Test');
		expect(videoStyle.getStylesOfTarget('fr').findStyle('text-color')?.value).toBe('#998877');
		await expect(plan.apply()).rejects.toThrow();
		const after = encodeProject(p);
		expect(encodeProject(decodeProject(after))).toEqual(after);
		expect(history.undo()).toBe(true);
		expect(encodeProject(p)).toEqual(before);
		expect(history.redo()).toBe(true);
		expect(encodeProject(p)).toEqual(after);
		p.content.timeline.getSubtitleTrack().locked = true;
		await expect(prepareEditor(p, proposal, presets)).rejects.toThrow();
	} finally {
		read.mockRestore();
		delete catalog.library.installed.fr;
		delete catalog.translationCatalog.availableTranslations.French;
	}
});

it('uses native split and visual groups on the requested adjacent Speech clips', async () => {
	const p = new Project(
		new ProjectDetail('Dotty', '', undefined, undefined, null, null, 'speech'),
		await ProjectContent.getDefaultProjectContent('speech')
	);
	const tr = p.content.timeline.getSubtitleTrack();
	const clip = new SpeechClip(0, 2000, 'Bonjour');
	tr.clips.push(clip);
	const history = getProjectSession(p).history;
	const target = 'clip:' + clip.id;
	const before = encodeProject(p);
	const split = await prepareEditor(
		p,
		{ summary: 'test', changes: [{ target, key: 'splitKeep', value: 1000 }] },
		[]
	);
	expect(encodeProject(p)).toEqual(before);
	await split.apply();
	expect(tr.clips).toHaveLength(2);
	const value = { next: tr.clips[1].id, track: 'arabic' };
	for (const key of ['mergeVisual', 'unmergeVisual']) {
		await prepare(p, { summary: 'test', changes: [{ target, key, value }] }).apply();
		expect(tr.linked(0, 'arabic')).toBe(key === 'mergeVisual');
	}
	for (let i = 0; i < 3; i++) expect(history.undo()).toBe(true);
	expect(encodeProject(p)).toEqual(before);
});
it('checks the limits of every clip parameter before applying a Dotty edit', async () => {
	const p = await fixture();
	const clip = new AssetClip(0, 2000, 1);
	p.content.timeline.tracks.find((t) => t.type === 'Video')!.clips.push(clip);
	const target = 'clip:' + clip.id;
	for (const [key, [, min, max]] of Object.entries(clipParameters)) {
		for (const value of [min, max]) {
			const changes = [{ target, key, value, time: 500 }];
			expect(() => prepare(p, { summary: 'test', changes }), key).not.toThrow();
		}
		for (const value of [min - 1, max + 1]) {
			const changes = [{ target, key, value, time: 500 }];
			expect(() => prepare(p, { summary: 'test', changes }), key).toThrow();
		}
	}
});

it('refuses colliding copies and allows separate media cuts', async () => {
	const p = await fixture();
	const track = p.content.timeline.tracks.find((t) => t.type === 'Video')!;
	const asset = new Asset();
	asset.id = 1;
	asset.type = AssetType.Video;
	asset.filePath = 'fixture.mp4';
	asset.duration = new Duration(5000);
	p.content.assets.push(asset);
	const clip = new AssetClip(0, 2000, 1);
	track.clips.push(clip);
	const history = getProjectSession(p).history;
	const target = 'clip:' + clip.id;
	expect(() =>
		prepare(p, { summary: 'test', changes: [{ target, key: 'duplicate', value: 500 }] })
	).toThrow();
	for (const [key, value] of [
		['duplicate', 2500],
		['split', 1000]
	] as const) {
		await prepare(p, { summary: 'test', changes: [{ target, key, value }] }).apply();
		expect(track.clips).toHaveLength(2);
		expect(history.undo()).toBe(true);
		expect(track.clips).toHaveLength(1);
	}
});

it('uses native transitions at adjacent cuts and rejects locked, invalid or oversized edits', async () => {
	const p = await fixture();
	const track = p.content.timeline.tracks.find((t) => t.type === 'Video')!;
	const asset = new Asset();
	asset.id = 1;
	asset.type = AssetType.Video;
	asset.duration = new Duration(5000);
	asset.filePath = 'fixture.mp4';
	p.content.assets.push(asset);
	const first = new AssetClip(0, 2000, 1),
		next = new AssetClip(2000, 4000, 1);
	next.sourceStartTime = 1000;
	track.clips.push(first, next);
	const value = { next: next.id, effect: 'cross-dissolve', duration: 500, alignment: 'center' };
	/** @param {unknown} data Réglages. @returns {ReturnType<typeof prepare>} Plan de transition. */
	const change = (data: unknown) =>
		prepare(p, {
			summary: 'test',
			changes: [{ target: 'clip:' + first.id, key: 'transition', value: data }]
		});
	track.locked = true;
	expect(() => change(value)).toThrow();
	track.locked = false;
	expect(() => change({ ...value, duration: 10000 })).toThrow();
	expect(() => change({ ...value, effect: 'cross-fade-0db' })).toThrow();
	for (const [effect, definition] of Object.entries(transitionCatalog)) {
		if (definition.kind === 'video') expect(change({ ...value, effect }).diffs).toHaveLength(1);
	}
	await change(value).apply();
	expect(track.transitions[0]).toMatchObject({ duration: 500, effect: value.effect });
	await change({ ...value, duration: 350 }).apply();
	expect(track.transitions[0].duration).toBe(350);
	await change({ next: next.id, remove: true }).apply();
	expect(track.transitions).toHaveLength(0);
	expect(getProjectSession(p).history.undo()).toBe(true);
	expect(track.transitions[0].duration).toBe(350);
});
it('validates catalogue limits, family controls and every native animation variant', async () => {
	for (const category of [
		...loadStyleCategoryDefinitions('global'),
		...loadStyleCategoryDefinitions('subtitle'),
		loadCustomStyleCategoryDefinition()
	]) {
		for (const definition of category.styles ?? []) {
			if (excluded.includes(definition.id)) continue;
			if (definition.valueType === 'number') {
				const low = definition.valueMin ?? -540,
					high = definition.valueMax ?? 540;
				for (const n of [low, high]) expect(scalar(n, definition), definition.id).toBe(true);
				for (const n of [low - 1, high + 1, NaN])
					expect(scalar(n, definition), definition.id).toBe(false);
			} else if (definition.valueType === 'select') {
				for (const option of definition.options ?? [])
					expect(scalar(option, definition)).toBe(true);
				expect(scalar('__invalid__', definition)).toBe(false);
			}
		}
	}
	for (const { controls } of Object.values(screenCatalogue))
		for (const id of Object.keys(controls)) {
			for (const n of [0, 100, -1, 101])
				expect(screenPatch({ controls: { [id]: n } }, controls)).toBe(n >= 0 && n <= 100);
		}
	const p = await fixture();
	for (const [family, count] of animationVariantCounts.entries()) {
		const key = 'animation-' + family;
		for (let variant = 0; variant < count; variant++) {
			const changes = [{ target: 'French', key, value: { variant } }];
			expect(
				() => prepare(p, { summary: 'test', changes }),
				key + ' variant ' + variant
			).not.toThrow();
		}
		expect(() =>
			prepare(p, {
				summary: 'test',
				changes: [{ target: 'French', key, value: { variant: count } }]
			})
		).toThrow();
	}
});
