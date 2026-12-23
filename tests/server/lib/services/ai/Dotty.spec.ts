import { CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { it, expect, vi, beforeAll } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { prepare, targets } from '$lib/services/ai/assistant';
import {
	loadCustomStyleCategoryDefinition,
	loadCompositeStyleDefinitions,
	loadStyleCategoryDefinitions
} from '$lib/services/styles/StyleDefinitionCatalog';
import { screenCatalogue, screenKinds, validScreen } from '$lib/core/screenEffects';
import { clipParameters } from '$lib/core/clipParameters';
import { animationVariantCounts } from '$lib/classes/styles/definitions/animations';
import { createHash } from 'node:crypto';

vi.mock('$lib/platform/appData', () => ({ v4Path: async (...parts: string[]) => parts.join('/') }));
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
		media: clipParameters,
		custom: Object.fromEntries(
			[
				...(loadCustomStyleCategoryDefinition().styles ?? []),
				...loadCompositeStyleDefinitions()
			].map((s) => [s.id, [s.valueType, s.valueMin, s.valueMax, s.options]])
		)
	});
	expect(createHash('sha256').update(catalogue).digest('hex')).toBe(
		'3cd23ed84e48a5f6a68472b9941f5d78ca83cd69233aece7ba3dfc050c3d34e7'
	);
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
				value: { protect: true, behind: true, intensity: 20 }
			},
			{ target: 'French', key: 'fade', value: 750 }
		]
	};
	const plan = prepare(p, proposal);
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
