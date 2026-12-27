import { cameraDefaults, environmentDefaults } from '$lib/core/cameraMotion';
import { textDefaults } from '$lib/classes/styles/textProperties';
import { presetScene } from '$lib/services/styles/presetScene';
import { prune } from '$lib/services/styles/presetFiles';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { importStylePreset } from '$lib/services/styles/StylePresetApplicationService';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';

import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import { CustomTextTrack } from '$lib/classes/timeline/tracks';
import {
	autoMatch,
	presetInterval,
	applyStylePresetToProject,
	getPresetTranslationTargets
} from '$lib/services/styles/StylePresetApplicationService';
import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
vi.mock('$lib/services/export/prepareRender', () => ({ prepareRenderResources: vi.fn() }));

describe('StylePresetApplicationService', () => {
	beforeEach(() => initializeClassRegistry());

	it('preserves unrelated video and text slots and locked styles when applying presets', async () => {
		const content = await ProjectContent.getDefaultProjectContent();
		const video = new AssetTrack(TrackType.Video);
		content.timeline.addTrack(video);
		const text = content.timeline
			.getCustomClipTrack()!
			.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 2000);
		const top = 'track:' + video.id;
		content.overlayLayerOrder = ['overlay', 'custom:' + text.id, 'arabic', top, 'video-frame'];
		const before = getOverlayLayerOrder(content);
		const data = content.videoStyle.exportStylesData(new Set(), content);
		expect(data.overlayLayerOrder).not.toContain(top);
		applyStylePresetToProject({ projectContent: content, data });
		expect(getOverlayLayerOrder(content)).toEqual(before);
		content.timeline.getSubtitleTrack().locked = true;
		const arabic = content.videoStyle.getStylesOfTarget('arabic');
		arabic.setStyle('font-size', 76);
		data.overlayLayerOrder!.reverse();
		applyStylePresetToProject({ projectContent: content, data });
		const after = getOverlayLayerOrder(content);
		for (const id of [top, 'custom:' + text.id, 'arabic'])
			expect(after.indexOf(id)).toBe(before.indexOf(id));
		expect(after.indexOf('video-frame')).toBeLessThan(after.indexOf('overlay'));
		expect(content.videoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value).toBe(76);
	});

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

		const customClip = new CustomTextClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
		const sourceTrack = new CustomTextTrack();
		sourceTrack.clips.push(customClip);
		const origin = new ProjectContent(new Timeline([sourceTrack]));
		origin.projectTranslation.addedTranslationEditions = [{ name: 'source-edition' } as Edition];
		const data = source.exportStylesData(new Set([customClip.id]), origin);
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
		applyStylePresetToProject({ projectContent: content, data });
		expect(getCustomStyleClips(content).map((c) => c.id)).toEqual([importedClipId]);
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

import { packPreset, validatePreset } from '$lib/services/styles/presetFiles';
import { VideoStylePresetSerializer } from '$lib/classes/styles/VideoStylePresetSerializer';

it.each(['speech', 'recitation'] as const)(
	'round trips the current %s manifest without riwayah',
	async (kind) => {
		initializeClassRegistry();
		const content = await ProjectContent.getDefaultProjectContent(kind);
		const raw = VideoStylePresetSerializer.serialize(content.videoStyle, new Set(), content);
		const { data } = await packPreset(raw);
		expect(JSON.stringify(data)).not.toContain('riwayah');
		validatePreset(data);
		expect(data.product).toBe(kind === 'speech' ? 'minbar-caption-v4' : 'quran-caption-v4');
		const other = await ProjectContent.getDefaultProjectContent(
			kind === 'speech' ? 'recitation' : 'speech'
		);
		expect(() => applyStylePresetToProject({ projectContent: other, data })).toThrow();
		applyStylePresetToProject({ projectContent: content, data });
	}
);

it('preserves current and future text tags when sharing a preset', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const format =
		'Surah <transliteration>, Ayah <min-range> - <max-range><br><translation-fr> <future-tag_2>';
	content.videoStyle.getStylesOfTarget('global').setStyle('surah-name-format', format);
	const { data } = await packPreset(content.videoStyle.exportStylesData(new Set(), content));
	validatePreset(data);
	const target = await ProjectContent.getDefaultProjectContent();
	applyStylePresetToProject({ projectContent: target, data });
	expect(target.videoStyle.getStylesOfTarget('global').getEffectiveValue('surah-name-format')).toBe(
		format
	);
});

it('keeps portable CSS in selected layers, reports omissions and rejects unsafe imports', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const arabic = content.videoStyle.getStylesOfTarget('arabic');
	const safe = 'color: #ffeeba; text-shadow: 0 2px 6px rgba(0,0,0,.8); left: 10px; top: 20%';
	arabic.setStyle(
		'custom-css',
		safe + '; background-image: url(https://example.com); display: grid'
	);
	arabic.setStyle('background-css', 'border: 2px solid #fff; border-radius: 6px');
	arabic.setStyle(
		'animation-11',
		JSON.stringify({ variant: 12, appearance: { css: 'color: red; filter: blur(1px)' } })
	);
	content.videoStyle.getStylesOfTarget('global').setStyle('overlay-custom-css', 'opacity: 40%');
	const omitted = new Set<string>();
	const data = prune(content.videoStyle.exportStylesData(new Set(), content), omitted);
	expect(omitted).toEqual(new Set(['background-image', 'display', 'filter']));
	const result = await packPreset(data);
	validatePreset(result.data);
	arabic.setStyle('custom-css', '');
	applyStylePresetToProject({ projectContent: content, data: result.data });
	const applied = content.videoStyle.getStylesOfTarget('arabic');
	expect(applied.findStyle('custom-css')?.value).toBe(safe);
	expect(applied.findStyle('background-css')?.value).toBe(
		'border: 2px solid #fff; border-radius: 6px'
	);
	expect(JSON.parse(String(applied.findStyle('animation-11')?.value)).appearance.css).toBe(
		'color: red'
	);
	expect(
		content.videoStyle.getStylesOfTarget('global').findStyle('overlay-custom-css')?.value
	).toBe('opacity: 40%');
	expect(JSON.stringify(prune({ ...structuredClone(data), groups: ['source'] }))).not.toContain(
		safe
	);
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	rows.find((r) => r.target === 'arabic')!.values['custom-css'] =
		'background: url(https://example.com)';
	expect(() => validatePreset(data)).toThrow();
});

it.each(['speech', 'recitation'] as const)(
	'keeps the destination reading direction when applying a %s preset',
	async (kind) => {
		initializeClassRegistry();
		const content = await ProjectContent.getDefaultProjectContent(kind);
		const edition = { name: 'urd-muhammadjunagar', direction: 'rtl' } as Edition;
		content.projectTranslation.addedTranslationEditions = [edition];
		await content.videoStyle.addStylesForEdition(edition);
		const data = content.videoStyle.exportStylesData(new Set(), content);
		expect(JSON.stringify(data.videoStyle)).not.toContain('text-direction');
		const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
		const row = rows.find((r) => r.target === edition.name)!;
		for (const rtl of [true, false]) {
			content.videoStyle.getStylesOfTarget(edition.name).setStyle('text-direction', rtl);
			row.values['text-direction'] = !rtl;
			applyStylePresetToProject({ projectContent: content, data });
			const applied = content.videoStyle.getStylesOfTarget(edition.name);
			expect(applied.getEffectiveValue('text-direction')).toBe(rtl);
		}
		expect(JSON.stringify(prune(data).videoStyle)).not.toContain('text-direction');
	}
);

it('uses the visible legacy translation in preview and on apply without changing manual choices', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const en = 'eng-mustafakhattaba';
	const fr = 'qc-fr-hamidullah';
	const visible = 'fra-muhammadhameedu';
	const source = await ProjectContent.getDefaultProjectContent();
	for (const name of [en, 'qdc-translation-31', visible]) {
		const style = await VideoStyleFactory.createTranslationStyles(name);
		style.setStyle('show-subtitles', name === visible);
		source.videoStyle.styles.push(style);
	}
	const data = source.videoStyle.exportStylesData(new Set());
	data.camera = {
		environment: { ...environmentDefaults('goldenHall'), pilot: visible },
		cameraMotion: [{ ...cameraDefaults('shake'), target: 'text', layer: visible }]
	};
	content.projectTranslation.addedTranslationEditions = [en, fr].map(
		(name) => ({ name, direction: 'ltr' }) as Edition
	);
	for (const name of [en, fr])
		content.videoStyle.styles.push(await VideoStyleFactory.createTranslationStyles(name));
	expect(autoMatch(content, data)).toEqual({ [en]: en, [fr]: visible });
	const project = new Project(new ProjectDetail('Preset', ''), content);
	const { project: preview } = await presetScene(project, data, {}, new AbortController().signal);
	await importStylePreset(project, data);
	for (const scene of [preview, project]) {
		const video = scene.content.videoStyle;
		expect(scene.content.environment).toMatchObject({ kind: 'goldenHall', pilot: fr });
		expect(scene.content.cameraMotion).toMatchObject([{ kind: 'shake', layer: fr }]);
		expect(video.getStylesOfTarget(fr).findStyle('show-subtitles')?.value).toBe(true);
		expect(video.getStylesOfTarget(en).findStyle('show-subtitles')?.value).toBe(false);
	}
	applyStylePresetToProject({
		projectContent: content,
		data,
		translationAssignments: { [fr]: 'qdc-translation-31' }
	});
	expect(content.videoStyle.getStylesOfTarget(fr).findStyle('show-subtitles')?.value).toBe(false);
	content.timeline.translations[fr] = { hidden: true, locked: false };
	expect(autoMatch(content, data)[en]).toBe(visible);
	content.timeline.translations[en] = { hidden: false, locked: true };
	expect(autoMatch(content, data)[en]).toBe(en);
});

it('reserves exact matches before language and keeps all variants when explicitly skipped', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent('speech');
	const editions = ['one', 'two'].map(
		(name) => ({ name, language: 'en', direction: 'ltr' }) as Edition
	);
	content.projectTranslation.addedTranslationEditions = editions;
	for (const e of editions)
		content.videoStyle.styles.push(...(await VideoStyleFactory.speechStyles(e.name, false)));
	const data = content.videoStyle.exportStylesData(new Set(), content);
	data.translations.shift();
	expect(autoMatch(content, data)).toEqual({ one: '', two: 'two' });
	for (const suffix of ['', '-quran', '-citation'])
		content.videoStyle.getStylesOfTarget('two' + suffix).setStyle('font-size', 123);
	applyStylePresetToProject({
		projectContent: content,
		data,
		translationAssignments: { one: 'two', two: '' }
	});
	for (const suffix of ['', '-quran', '-citation'])
		expect(content.videoStyle.getStylesOfTarget('two' + suffix).findStyle('font-size')?.value).toBe(
			123
		);
});

it('keeps the project reading and its compatible font while applying the mandatory square format', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const arabic = content.videoStyle.getStylesOfTarget('arabic');
	arabic.setStyle('font-family', 'QPC1');
	const data = content.videoStyle.exportStylesData(new Set(), content);
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	rows.find((r) => r.target === 'global')!.values['video-dimension'] = { width: 998, height: 998 };
	rows.find((r) => r.target === 'arabic')!.values.riwayah = 'Hafs';
	arabic.setStyle('riwayah', 'Warsh');
	arabic.setStyle('font-family', 'warsh10');
	applyStylePresetToProject({ projectContent: content, data });
	const applied = content.videoStyle.getStylesOfTarget('arabic');
	expect(applied.findStyle('riwayah')?.value).toBe('Warsh');
	expect(applied.findStyle('font-family')?.value).toBe('warsh10');
	expect(
		content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')?.value
	).toEqual({ width: 998, height: 998 });
});
it('limits intervals to the destination and retains the source time on empty timelines', () => {
	const raw = { startTime: 200, endTime: 900, timing: 'original' };
	expect(presetInterval(raw, 1000, 500)).toEqual([200, 500]);
	expect(presetInterval(raw, 1000, 0)).toEqual([200, 900]);
	expect(presetInterval({ ...raw, timing: 'relative' }, 1000, 2000)).toEqual([400, 1800]);
	expect(presetInterval({ ...raw, timing: 'entire' }, 1000, 3000)).toEqual([0, 3000]);
});

it.each(['speech', 'recitation'] as const)(
	'does not duplicate a %s overlay after undo, redo and reopening',
	async (kind) => {
		initializeClassRegistry();
		const source = await ProjectContent.getDefaultProjectContent(kind);
		const clip = source.timeline
			.getCustomClipTrack()!
			.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1500);
		const preset = source.videoStyle.exportStylesData(new Set([clip.id]), source);
		const target = await ProjectContent.getDefaultProjectContent(kind);
		const project = new Project(
			new ProjectDetail('Preset', '', undefined, undefined, null, null, kind),
			target
		);
		const { history } = getProjectSession(project);
		await importStylePreset(project, preset);
		expect(getCustomStyleClips(target)).toHaveLength(1);
		expect(history.undo()).toBe(true);
		expect(getCustomStyleClips(target)).toHaveLength(0);
		expect(history.redo()).toBe(true);
		const file = encodeProject(project);
		const restored = decodeProject(JSON.parse(JSON.stringify(file)));
		expect(encodeProject(restored).content.videoStyle).toEqual(file.content.videoStyle);
		await importStylePreset(restored, preset);
		expect(getCustomStyleClips(restored.content)).toHaveLength(1);
	}
);

it('separates entry animations, word effects and layout even when they share one category', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const arabic = content.videoStyle.getStylesOfTarget('arabic');
	const word = '{"variant":1,"sync":"word"}';
	arabic.setStyle('animation-11', word);
	const data = content.videoStyle.exportStylesData(new Set(), content);
	data.groups = ['words'];
	arabic.setStyle('animation-11', '');
	arabic.setStyle('animation-0', '{"variant":0,"duration":250}');
	arabic.setStyle('vertical-position', 204);
	applyStylePresetToProject({ projectContent: content, data: prune(data) });
	const result = content.videoStyle.getStylesOfTarget('arabic');
	expect(result.findStyle('animation-11')?.value).toBe(word);
	expect(result.findStyle('animation-0')?.value).toBe('{"variant":0,"duration":250}');
	expect(result.findStyle('vertical-position')?.value).toBe(204);
});

it('resets missing Quran guides on hover and apply without changing the source project on hover', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const arabic = content.videoStyle.getStylesOfTarget('arabic');
	arabic.setStyle('font-family', 'Hafs');
	const data = content.videoStyle.exportStylesData(new Set(), content);
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	const values = rows.find((row) => row.target === 'arabic')!.values;
	for (const id of Object.keys(values))
		if (/^word-(phonetics|translation)/.test(id)) delete values[id];
	arabic.setStyle('word-translation', true);
	arabic.setStyle('word-translation-language', 'Français');
	arabic.setStyleForClips([42], 'word-phonetics', true);
	arabic.setKeyframe('word-translation-opacity', 0, 37, [42]);
	arabic.setStyleForClips([42], 'riwayah', 'Warsh');
	arabic.setStyleForClips([42], 'font-family', 'warsh10');
	const project = new Project(new ProjectDetail('Preset', ''), content);
	const { project: preview } = await presetScene(project, data, {}, new AbortController().signal);
	expect(arabic.getEffectiveValue('word-phonetics', 42)).toBe(true);
	expect(arabic.getEffectiveValue('word-translation')).toBe(true);
	await importStylePreset(project, data);
	for (const scene of [preview, project]) {
		const applied = scene.content.videoStyle.getStylesOfTarget('arabic');
		expect(applied.getEffectiveValue('word-phonetics', 42)).toBe(false);
		expect(applied.getEffectiveValue('word-translation')).toBe(false);
		expect(applied.getEffectiveValue('word-translation-language')).toBe('English');
		expect(applied.getEffectiveValue('word-translation-opacity', 42, 0)).toBe(100);
		expect(applied.getEffectiveValue('riwayah', 42)).toBe('Warsh');
		expect(applied.getEffectiveValue('font-family', 42)).toBe('warsh10');
	}
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(
		content.videoStyle.getStylesOfTarget('arabic').getEffectiveValue('word-phonetics', 42)
	).toBe(true);
	expect(
		content.videoStyle
			.getStylesOfTarget('arabic')
			.getEffectiveValue('word-translation-opacity', 42, 0)
	).toBe(37);
});

it.each(['Tajweed', 'Indopak', 'Minimal Quran'])(
	'applies %s and word guides only from the selected source group',
	async (mushaf) => {
		initializeClassRegistry();
		const source = await ProjectContent.getDefaultProjectContent();
		const arabic = source.videoStyle.getStylesOfTarget('arabic');
		arabic.setStyle('mushaf-style', mushaf);
		arabic.setStyle('word-phonetics', true);
		arabic.setStyle('word-phonetics-gap', 12);
		arabic.setStyle('word-translation', true);
		arabic.setStyle('word-translation-language', 'Français');
		arabic.setStyle('word-translation-size', 38);
		arabic.setStyle('show-verse-number', false);
		const { data } = await packPreset(source.videoStyle.exportStylesData(new Set(), source));
		validatePreset(data);
		const content = await ProjectContent.getDefaultProjectContent();
		applyStylePresetToProject({ projectContent: content, data: { ...data, groups: ['effects'] } });
		expect(
			content.videoStyle.getStylesOfTarget('arabic').getEffectiveValue('word-translation')
		).toBe(false);
		applyStylePresetToProject({ projectContent: content, data });
		const result = content.videoStyle.getStylesOfTarget('arabic');
		expect(result.getEffectiveValue('riwayah')).toBe('Hafs');
		expect(result.getEffectiveValue('mushaf-style')).toBe(mushaf);
		expect(result.getEffectiveValue('word-phonetics')).toBe(true);
		expect(result.getEffectiveValue('word-phonetics-gap')).toBe(12);
		expect(result.getEffectiveValue('word-translation')).toBe(true);
		expect(result.getEffectiveValue('word-translation-language')).toBe('Français');
		expect(result.getEffectiveValue('word-translation-size')).toBe(38);
		expect(result.getEffectiveValue('show-verse-number')).toBe(false);
		result.setStyle('riwayah', 'Warsh');
		result.setStyle('font-family', 'warsh10');
		result.setStyle('mushaf-style', 'Uthmani');
		applyStylePresetToProject({ projectContent: content, data });
		const warsh = content.videoStyle.getStylesOfTarget('arabic');
		expect(warsh.getEffectiveValue('riwayah')).toBe('Warsh');
		expect(warsh.getEffectiveValue('font-family')).toBe('warsh10');
		expect(warsh.getEffectiveValue('mushaf-style')).toBe('Uthmani');
	}
);

it('uses catalogue defaults for missing properties only in selected preset groups', async () => {
	initializeClassRegistry();
	const content = await ProjectContent.getDefaultProjectContent();
	const arabic = content.videoStyle.getStylesOfTarget('arabic');
	const data = content.videoStyle.exportStylesData(new Set(), content);
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	const values = rows.find((row) => row.target === 'arabic')!.values;
	const defaults = { ...values };
	delete values['letter-spacing'];
	delete values['background-enable'];
	delete values['vertical-position'];
	arabic.setStyle('letter-spacing', 8);
	arabic.setStyle('background-enable', true);
	arabic.setStyleForClips([42], 'vertical-position', 204);
	arabic.setKeyframe('letter-spacing', 0, 7, [42]);
	arabic.quickPresets[42] = {
		background: { id: 'smoke' },
		'word-by-word-highlight': { id: 'custom' }
	};
	data.groups = ['source', 'effects'];
	applyStylePresetToProject({ projectContent: content, data });
	const result = content.videoStyle.getStylesOfTarget('arabic');
	expect(result.getEffectiveValue('letter-spacing', 42, 0)).toBe(defaults['letter-spacing']);
	expect(result.getEffectiveValue('background-enable')).toBe(defaults['background-enable']);
	expect(result.getEffectiveValue('vertical-position', 42)).toBe(204);
	expect(result.quickPresets[42]).toEqual({ 'word-by-word-highlight': { id: 'custom' } });
	data.groups = ['layout'];
	applyStylePresetToProject({ projectContent: content, data });
	expect(
		content.videoStyle.getStylesOfTarget('arabic').getEffectiveValue('vertical-position', 42)
	).toBe(textDefaults['vertical-position'].value);
});
