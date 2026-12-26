import { planFor } from '$lib/components/ai/batch';
import { screenDefaults } from '$lib/core/screenEffects';
import { addScreens, editScreen } from '$lib/editor/styles/screenEffects';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { insertText } from '$lib/components/projectEditor/timeline/timelineLanes';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import {
	Batch,
	createDefaultBatchTranslationState,
	type BatchVariant
} from '$lib/classes/project/Batch';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { BatchService } from '$lib/services/batch/BatchService';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { encodeProject, decodeProject } from '$lib/editor/session/projectFile';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	bindEdits,
	clearEdits,
	collective,
	flushEdits,
	previousEdit,
	recipients
} from '$lib/services/batch/collective.svelte';
import { importImageClips, getImageClips } from '$lib/services/styles/imageClips';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
vi.mock('@tauri-apps/plugin-fs', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-fs')>()),
	exists: vi.fn(async () => false),
	mkdir: vi.fn(async () => {}),
	copyFile: vi.fn(async () => {})
}));
vi.mock('@tauri-apps/api/path', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/path')>()),
	join: async (...parts: string[]) => parts.join('/')
}));
beforeEach(() => {
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
});
afterEach(() => {
	clearEdits();
	globalState.shared.batchReview.active = false;
	globalState.currentProject = null;
	vi.restoreAllMocks();
});
/** @param {'recitation'|'speech'} kind Type de lot. @param {number} count Nombre de projets. @returns {Promise<object>} Documents persistés avec le codec réel. */
async function setup(kind: 'recitation' | 'speech', count = 3) {
	const batch = new Batch('Lot');
	batch.kind = kind;
	const docs = new Map<number, ReturnType<typeof encodeProject>>();
	const members: number[] = [];
	for (let i = 1; i <= count; i++) {
		const p = new Project(
			new ProjectDetail('P' + i, 'Ali', undefined, undefined, batch.id, i, kind),
			await ProjectContent.getDefaultProjectContent(kind)
		);
		const id = p.detail.id;
		members.push(id);
		batch.projects.push(
			Batch.fromJSON<Batch>({
				version: 1,
				id: batch.id,
				name: 'Lot',
				projects: [
					{
						projectId: id,
						order: i,
						projectName: 'P' + i,
						source: { kind: 'file', value: 'a.mp3' }
					}
				]
			}).projects[0]
		);
		p.projectEditorState.export.fps = 24 + i;
		docs.set(id, encodeProject(p));
	}
	vi.spyOn(ProjectService, 'load').mockImplementation(async (id) => decodeProject(docs.get(id)));
	vi.spyOn(ProjectService, 'saveAndIndex').mockImplementation(async (p) => {
		docs.set(p.detail.id, encodeProject(p));
	});
	vi.spyOn(ProjectService, 'getAssetFolderForProject').mockResolvedValue('assets');
	vi.spyOn(BatchService, 'load').mockResolvedValue(batch);
	vi.spyOn(BatchService, 'save').mockResolvedValue();
	const [a, b, c] = members;
	const p = (globalState.currentProject = await ProjectService.load(a));
	const ctx = globalState.shared.batchReview;
	Object.assign(ctx, {
		active: true,
		isNavigating: false,
		batchId: batch.id,
		currentProjectId: a,
		writeScope: 'onlyHere',
		selection: [a, b],
		members
	});
	bindEdits(p);
	return { p, b, c, batch, ctx, h: getProjectSession(p).history };
}
it.each(['speech', 'recitation'] as const)(
	'freezes the selection for %s and replays only the intended export setting',
	async (kind) => {
		const { p, b, c, ctx, h } = await setup(kind);
		expect(recipients(p)).toEqual([]);
		ctx.writeScope = 'selectedScope';
		h.track('batch export settings', () => {
			p.projectEditorState.export.videoCodec = 'h265';
			p.projectEditorState.export.fps = 50;
			ctx.writeScope = 'entireScope';
		});
		await flushEdits();
		expect(collective.report[0]).toMatch(/^✓/);
		expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(50);
		expect((await ProjectService.load(c)).projectEditorState.export.fps).toBe(27);
		h.undo();
		await flushEdits();
		expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(26);
		expect((await ProjectService.load(b)).projectEditorState.export.videoCodec).toBeUndefined();
		h.redo();
		await flushEdits();
		expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(50);
		ctx.writeScope = 'selectedScope';
		ctx.selection = [c];
		expect(recipients(p)).toEqual([]);
		ctx.selection = [];
		expect(recipients(p)).toEqual([]);
		h.track('correct subtitle', () => {
			p.projectEditorState.export.fps = 30;
		});
		await flushEdits();
		expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(50);
	}
);
it('shares a timeline text drop on a decoration track and keeps free subtitles local', async () => {
	const { p, b, c, ctx } = await setup('recitation');
	ctx.writeScope = 'entireScope';
	const track = p.content.timeline.getCustomClipTrack()!;
	const template = { kind: 'basic', name: 'Essai', icon: 'title' } as const;
	insertText(p, track, 0, template);
	await flushEdits();
	for (const id of [b, c]) {
		const other = await ProjectService.load(id);
		expect(other.content.timeline.getCustomClipTrack()?.clips).toHaveLength(1);
	}
	track.freeSubtitle = true;
	insertText(p, track, 4000, template);
	await flushEdits();
	expect(track.clips).toHaveLength(2);
	expect((await ProjectService.load(b)).content.timeline.getCustomClipTrack()?.clips).toHaveLength(
		1
	);
});

it('keeps distinct links for repeated logos and preserves a local opacity after navigation', async () => {
	const { p, b, c, ctx, h, batch } = await setup('recitation');
	ctx.writeScope = 'entireScope';
	for (let i = 0; i < 2; i++)
		h.track('append media', () =>
			importImageClips(p.content, [
				{
					filePath: 'logo.png',
					startTime: 0,
					endTime: 5000,
					adjustments: { opacity: 60 },
					curves: {}
				}
			])
		);
	await flushEdits();
	expect(collective.report.join()).not.toContain('Error');
	expect(Object.keys(batch.sharedElements)).toHaveLength(2);
	h.track('edit timeline', () => getImageClips(p.content)[0].setEndTime(3000));
	await flushEdits();
	expect(
		getImageClips((await ProjectService.load(b)).content).map((clip) => clip.duration)
	).toEqual([3000, 5000]);
	h.undo();
	await flushEdits();
	expect(getImageClips((await ProjectService.load(b)).content)[0].duration).toBe(5000);
	await ProjectService.saveAndIndex(p);
	const other = (globalState.currentProject = await ProjectService.load(b));
	ctx.currentProjectId = b;
	bindEdits(other);
	const local = getImageClips(other.content)[0];
	ctx.writeScope = 'onlyHere';
	getProjectSession(other).history.track('clip opacity', () => (local.adjustments.opacity = 30));
	ctx.writeScope = 'entireScope';
	getProjectSession(other).history.track('drag shared image', () => {
		for (let x = 0; x <= 50; x++) local.adjustments.x = x;
	});
	await flushEdits();
	expect(local.adjustments.opacity).toBe(30);
	expect(
		getImageClips((await ProjectService.load(c)).content).map((clip) => clip.adjustments.x)
	).toEqual([50, undefined]);
	await ProjectService.saveAndIndex(other);
	const last = (globalState.currentProject = await ProjectService.load(c));
	ctx.currentProjectId = c;
	bindEdits(last);
	expect(previousEdit(true, true)).toBe(true);
	await flushEdits();
	expect(getImageClips(last.content)[0].adjustments.x).toBeUndefined();
	expect(getImageClips((await ProjectService.load(b)).content)[0].adjustments.opacity).toBe(30);
	expect(previousEdit(false, true)).toBe(true);
	await flushEdits();
	expect(getImageClips(last.content)[0].adjustments.x).toBe(50);
});

import { Edition } from '$lib/classes/translations/Edition';
import {
	issues,
	overlay,
	assignments,
	variantName,
	applyAppearance
} from '$lib/services/batch/batchAppearance';

import { layerFlags } from '$lib/services/styles/OverlayLayerService';
/** @param {string} id Nom. @param {string} language Langue. @returns {Edition} Traduction privée vide. */
function edition(id: string, language: string): Edition {
	const e = new Edition(id, id, id, language, 'ltr', '', '', '', '');
	e.personal = 'blank';
	return e;
}
it('protects another edit and ignores a missing or locked logo', async () => {
	const { p, b, c, ctx, h } = await setup('recitation');
	ctx.writeScope = 'entireScope';
	h.track('append media', () =>
		importImageClips(p.content, [
			{
				filePath: 'logo.png',
				startTime: 0,
				endTime: 5000,
				adjustments: { opacity: 60 },
				curves: {}
			}
		])
	);
	await flushEdits();
	const one = await ProjectService.load(b),
		two = await ProjectService.load(c);
	const local = getImageClips(one.content)[0];
	one.content.timeline.tracks.find((t) => t.clips.includes(local))!.locked = true;
	two.content.timeline.tracks.find((t) => t.clips.length)!.clips = [];
	await ProjectService.saveAndIndex(one);
	await ProjectService.saveAndIndex(two);
	h.track('clip opacity', () => (getImageClips(p.content)[0].adjustments.opacity = 22));
	await flushEdits();
	expect(collective.report.filter((r) => r.includes('LOCKED'))).toHaveLength(2);
	expect(getImageClips((await ProjectService.load(b)).content)[0].adjustments.opacity).toBe(60);
	expect(getImageClips((await ProjectService.load(c)).content)).toHaveLength(0);
	h.track('batch export settings', () => (p.projectEditorState.export.fps = 50));
	await flushEdits();
	const conflict = await ProjectService.load(b);
	conflict.projectEditorState.export.fps = 40;
	await ProjectService.saveAndIndex(conflict);
	h.undo();
	await flushEdits();
	expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(40);
	expect(collective.report.join()).toContain('CONFLICT');
});
it('propagates only global style deltas and respects a locked subtitle track', async () => {
	const { p, b, c, ctx, h } = await setup('recitation');
	ctx.writeScope = 'entireScope';
	const other = await ProjectService.load(b),
		locked = await ProjectService.load(c);
	other.content.videoStyle.getStylesOfTarget('arabic').setStyle('font-size', 42);
	locked.content.timeline.getSubtitleTrack().locked = true;
	await ProjectService.saveAndIndex(other);
	await ProjectService.saveAndIndex(locked);
	h.track('set style value', () =>
		p.content.videoStyle.getStylesOfTarget('arabic').setStyle('font-size', 77)
	);
	await flushEdits();
	expect(
		(await ProjectService.load(b)).content.videoStyle
			.getStylesOfTarget('arabic')
			.findStyle('font-size')?.value
	).toBe(77);
	expect(
		(await ProjectService.load(c)).content.videoStyle
			.getStylesOfTarget('arabic')
			.findStyle('font-size')?.value
	).not.toBe(77);
	h.undo();
	await flushEdits();
	expect(
		(await ProjectService.load(b)).content.videoStyle
			.getStylesOfTarget('arabic')
			.findStyle('font-size')?.value
	).toBe(42);
});
it.each(['recitation', 'speech'] as const)(
	'adds and restores editions without copying corrected text for %s',
	async (kind) => {
		const { p, b, c, ctx, h } = await setup(kind);
		ctx.writeScope = 'selectedScope';
		const pt = p.content.projectTranslation;
		const e = edition('fr.1', 'French');
		if (kind === 'speech') await pt.addLanguages(p, [e], {}, new AbortController().signal);
		else await pt.addEditions(p, [e], { 'fr.1': { '1:1': 'Local' } });
		await flushEdits();
		expect(collective.report.join()).not.toContain('Error');
		const other = (await ProjectService.load(b)).content.projectTranslation;
		expect(other.addedTranslationEditions).toHaveLength(1);
		expect(JSON.stringify(other.versesTranslations)).not.toContain('Local');
		expect(
			(await ProjectService.load(c)).content.projectTranslation.addedTranslationEditions
		).toHaveLength(0);
		h.undo();
		await flushEdits();
		expect(
			(await ProjectService.load(b)).content.projectTranslation.addedTranslationEditions
		).toHaveLength(0);
		h.redo();
		await flushEdits();
		expect(
			(await ProjectService.load(b)).content.projectTranslation.addedTranslationEditions
		).toHaveLength(1);
		pt.removeTranslation(p, pt.addedTranslationEditions[0]);
		await flushEdits();
		expect(
			(await ProjectService.load(b)).content.projectTranslation.addedTranslationEditions
		).toHaveLength(0);
		h.undo();
		await flushEdits();
		expect(
			(await ProjectService.load(b)).content.projectTranslation.addedTranslationEditions
		).toHaveLength(1);
	}
);
it('maps English to French and supports repeated language choices without importing the source edition', async () => {
	const { p, b } = await setup('recitation');
	const ref = await ProjectService.load(b);
	await ref.content.projectTranslation.addEditions(
		ref,
		[edition('en.1', 'English')],
		{},
		false,
		true
	);
	ref.content.videoStyle.getStylesOfTarget('en.1').setStyle('font-size', 56);
	const reference = JSON.stringify(encodeProject(ref));
	const data = ref.content.videoStyle.exportStylesData(new Set(), ref.content);
	await p.content.projectTranslation.addEditions(
		p,
		[edition('fr.1', 'French'), edition('fr.2', 'French')],
		{}
	);
	expect(assignments(p, data, { mode: 'matchAuto', choices: {} })).toEqual({
		'fr.1': 'en.1',
		'fr.2': ''
	});
	const choices = { 'fr.1': '', 'fr.2': 'en.1' };
	expect(assignments(p, data, { mode: 'matchCustom', choices })).toEqual(choices);
	expect(assignments(p, data, { mode: 'matchKeep', choices })).toEqual({ 'fr.1': '', 'fr.2': '' });
	p.content.videoStyle.getStylesOfTarget('fr.2').setStyle('text-direction', true);
	await applyAppearance(p, data, { mode: 'matchCustom', choices });
	expect(p.content.videoStyle.getStylesOfTarget('fr.2').getEffectiveValue('text-direction')).toBe(
		true
	);
	expect(p.content.videoStyle.getStylesOfTarget('fr.2').findStyle('font-size')?.value).toBe(56);
	expect(p.content.projectTranslation.addedTranslationEditions.map((e) => e.name)).toEqual([
		'fr.1',
		'fr.2'
	]);
	expect(JSON.stringify(encodeProject(ref))).toBe(reference);
});
it.each(['speech', 'recitation'] as const)(
	'copies only requested groups for %s and preserves the reference',
	async (kind) => {
		const { p, b } = await setup(kind);
		const ref = await ProjectService.load(b);
		const source = ref.content.videoStyle.getStylesOfTarget('arabic');
		source.setStyle('font-size', 57);
		source.setStyle('animation-0', '{"variant":1,"duration":500}');
		const original = JSON.stringify(encodeProject(ref));
		const data = ref.content.videoStyle.exportStylesData(new Set(), ref.content);
		const match = { mode: 'matchKeep' as const, choices: {} };
		const dest = p.content.videoStyle;
		const size = dest.getStylesOfTarget('arabic').findStyle('font-size')!.value;
		await applyAppearance(p, { ...data, groups: ['animations'] }, match);
		expect(dest.getStylesOfTarget('arabic').findStyle('font-size')!.value).toBe(size);
		const anim = dest.getStylesOfTarget('arabic').findStyle('animation-0')!.value;
		expect(anim).toEqual(source.findStyle('animation-0')!.value);
		await applyAppearance(p, { ...data, groups: ['source'] }, match);
		expect(dest.getStylesOfTarget('arabic').findStyle('font-size')!.value).toBe(57);
		expect(dest.getStylesOfTarget('arabic').findStyle('animation-0')!.value).toEqual(anim);
		expect(JSON.stringify(encodeProject(ref))).toBe(original);
	}
);
it('plans 60 unique names, isolates EN warnings and keeps the stored document untouched', async () => {
	const { p, batch } = await setup('recitation');
	const pt = p.content.projectTranslation;
	await pt.addEditions(p, [edition('fr', 'French'), edition('en', 'English')], {});
	const stored = encodeProject(p);
	const before = JSON.stringify(stored);
	const names = new Set<string>();
	const item = batch.projects[0];
	item.segmentation.status = 'auto_verified';
	for (const id of ['fr', 'en']) {
		const v: BatchVariant = {
			name: 'YouTube ' + id,
			editions: ['arabic', id],
			id: 1,
			presetId: null,
			folder: 'out',
			pattern: '{n} - {variant}',
			fps: 50,
			matching: { mode: 'matchAuto', choices: {} },
			outputs: {}
		};
		for (let i = 1; i <= 30; i++) names.add(variantName({ ...item, order: i }, v));
		const project = decodeProject(stored);
		await overlay(project, v);
		expect(!!layerFlags(project.content, 'en').hidden).toBe(id === 'fr');
		expect(project.projectEditorState.export.fps).toBe(50);
	}
	expect(names.size).toBe(60);
	expect(JSON.stringify(stored)).toBe(before);
	expect(p.projectEditorState.export.fps).toBe(25);
	for (const id of ['fr', 'en'])
		item.translations[id] = {
			...createDefaultBatchTranslationState({
				editionName: id,
				editionAuthor: id,
				editionLanguage: id
			}),
			status: id === 'fr' ? 'auto_verified' : 'needs_review'
		};
	expect(issues(item, ['fr'])).toEqual([]);
	expect(issues(item, ['en'])).toEqual(['en']);
});

it('restores two logo placements without changing the track count', async () => {
	const { p, ctx, b, h } = await setup('recitation');
	ctx.writeScope = 'selectedScope';
	const before = (await ProjectService.load(b)).content.timeline.tracks.length;
	h.track('append media', () =>
		importImageClips(p.content, [
			{ filePath: 'logo.png', startTime: 0, endTime: 0, adjustments: {}, curves: {} }
		])
	);
	await flushEdits();
	h.undo();
	await flushEdits();
	expect((await ProjectService.load(b)).content.timeline.tracks.length).toBe(before);
	h.redo();
	await flushEdits();
	expect(getImageClips((await ProjectService.load(b)).content)).toHaveLength(1);
	h.undo();
	await flushEdits();
	expect(getImageClips((await ProjectService.load(b)).content)).toHaveLength(0);
});
it('keeps variant visibility and links across a manifest round-trip', async () => {
	const { p, batch, ctx } = await setup('recitation');
	ctx.writeScope = 'entireScope';
	const e = edition('fr', 'fr');
	await p.content.projectTranslation.addEditions(p, [e], {});
	await flushEdits();
	p.content.timeline.translations.fr = { hidden: true };
	const preset = p.content.videoStyle.exportStylesData(new Set(), p.content);
	batch.sharedElements['image:1:87'] = { 1: 87, 2: 92 };
	batch.variants = [
		{
			name: 'Clip',
			editions: null,
			id: 1,
			presetId: 4,
			preset,
			folder: 'out',
			pattern: '{n}',
			fps: 0,
			matching: { mode: 'matchAuto', choices: {} },
			outputs: {}
		}
	];
	const loaded = Batch.fromJSON<Batch>(JSON.parse(JSON.stringify(batch.toJSON())));
	expect(loaded.sharedElements).toEqual(batch.sharedElements);
	const v = loaded.variants[0];
	p.content.timeline.translations.fr.hidden = false;
	await overlay(p, v);
	expect(layerFlags(p.content, 'fr').hidden).toBe(true);
	v.editions = ['fr'];
	await overlay(p, v);
	expect(layerFlags(p.content, 'fr').hidden).toBe(false);
	v.editions = ['en'];
	await expect(overlay(p, v)).rejects.toThrow('MISSING_EDITION');
});

it('keeps the visible project intact if the second field of a batch undo conflicts', async () => {
	const { p, b, ctx, h } = await setup('recitation');
	ctx.writeScope = 'selectedScope';
	p.projectEditorState.export.videoCodec = 'h264';
	h.track('batch export settings', () => {
		p.projectEditorState.export.videoCodec = 'h265';
		p.projectEditorState.export.fps = 50;
	});
	await flushEdits();
	await ProjectService.saveAndIndex(p);
	const local = await ProjectService.load(b);
	expect(local.projectEditorState.export.fps).toBe(50);
	expect(local.projectEditorState.export.videoCodec).toBe('h265');
	local.projectEditorState.export.videoCodec = 'h264';
	await ProjectService.saveAndIndex(local);
	const visible = (globalState.currentProject = await ProjectService.load(b));
	ctx.currentProjectId = b;
	bindEdits(visible);
	expect(previousEdit(true, true)).toBe(true);
	await flushEdits();
	expect(collective.report.join()).toContain('CONFLICT');
	const persisted = await ProjectService.load(b);
	for (const target of [persisted, visible]) {
		expect(target.projectEditorState.export.videoCodec).toBe('h264');
		expect(target.projectEditorState.export.fps).toBe(50);
	}
	visible.projectEditorState.export.videoCodec = 'h265';
	const stamp = visible.detail.updatedAt.getTime();
	vi.mocked(ProjectService.saveAndIndex).mockRejectedValueOnce(new Error('disk'));
	expect(previousEdit(true, true)).toBe(true);
	await flushEdits();
	expect(collective.report.join()).toContain('disk');
	expect(visible.projectEditorState.export.fps).toBe(50);
	expect(visible.detail.updatedAt.getTime()).toBe(stamp);
	expect(getProjectSession(visible).history.canUndo).toBe(false);
	expect(previousEdit(true, true)).toBe(true);
	await flushEdits();
	expect(visible.projectEditorState.export.fps).toBe(26);
	expect((await ProjectService.load(b)).projectEditorState.export.fps).toBe(26);
	expect(previousEdit(false, true)).toBe(true);
	await flushEdits();
	expect(visible.projectEditorState.export.fps).toBe(50);
	expect((await ProjectService.load(p.detail.id)).projectEditorState.export.fps).toBe(50);
});

it('preserves an existing French edition while adding English and undoing only English', async () => {
	const { p, b, ctx, h } = await setup('recitation');
	const target = await ProjectService.load(b);
	await target.content.projectTranslation.addEditions(
		target,
		[edition('fr.1', 'French')],
		{},
		false,
		true
	);
	target.content.videoStyle.getStylesOfTarget('fr.1').setStyle('font-size', 56);
	await ProjectService.saveAndIndex(target);
	ctx.writeScope = 'selectedScope';
	await p.content.projectTranslation.addEditions(
		p,
		[edition('fr.1', 'French'), edition('en.1', 'English')],
		{}
	);
	await flushEdits();
	/** @param {Project} doc Projet. @returns {string[]} Éditions présentes. */
	const names = (doc: Project) =>
		doc.content.projectTranslation.addedTranslationEditions.map((e) => e.name).sort();
	const changed = await ProjectService.load(b);
	expect(names(changed)).toEqual(['en.1', 'fr.1']);
	expect(changed.content.videoStyle.getStylesOfTarget('fr.1').findStyle('font-size')?.value).toBe(
		56
	);
	h.undo();
	await flushEdits();
	expect(names(await ProjectService.load(b))).toEqual(['fr.1']);
});

it('shares a preset imported on the bound project only with the selected members', async () => {
	const { importStylePreset } = await import('$lib/services/styles/StylePresetApplicationService');
	const { p, b, c, ctx } = await setup('recitation');
	const reference = await ProjectService.load(c);
	/** @param {Project} doc Projet. @returns {unknown} Taille du texte arabe. */
	const size = (doc: Project) =>
		doc.content.videoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value;
	const target = await ProjectService.load(b);
	await target.content.projectTranslation.addEditions(
		target,
		[edition('fr.1', 'French')],
		{},
		false,
		true
	);
	target.content.videoStyle.getStylesOfTarget('fr.1').setStyle('font-size', 42);
	await ProjectService.saveAndIndex(target);
	await reference.content.projectTranslation.addEditions(
		reference,
		[edition('en.1', 'English')],
		{},
		false,
		true
	);
	reference.content.videoStyle.getStylesOfTarget('en.1').setStyle('font-size', 56);
	const original = size(reference);
	const next = original === 77 ? 79 : 77;
	reference.content.videoStyle.getStylesOfTarget('arabic').setStyle('font-size', next);
	reference.content.videoStyle
		.getStylesOfTarget('global')
		.setStyle('video-dimension', { width: 720, height: 1280 });
	const track = reference.content.timeline.getCustomClipTrack()!;
	insertText(reference, track, 0, { kind: 'basic', name: 'Test', icon: 'title' });
	const data = reference.content.videoStyle.exportStylesData(
		new Set([track.clips[0].id]),
		reference.content
	);
	ctx.writeScope = 'selectedScope';
	// Use the common service, without the UI-only preset ID or a live editor signal.
	expect(await importStylePreset(p, data)).toBe(true);
	await flushEdits();
	expect(size(p)).toBe(next);
	expect(size(await ProjectService.load(c))).toBe(original);
	const changed = await ProjectService.load(b);
	expect(size(changed)).toBe(next);
	expect(
		changed.content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')?.value
	).toEqual({ width: 720, height: 1280 });
	const origin = changed.content.timeline.getCustomClipTrack()?.clips[0]?.presetOrigin;
	expect(origin).toBeTruthy();
	expect(changed.content.videoStyle.getStylesOfTarget('fr.1').findStyle('font-size')?.value).toBe(
		56
	);
	getProjectSession(p).history.undo();
	await flushEdits();
	const restored = await ProjectService.load(b);
	expect(size(restored)).toBe(original);
	expect(
		restored.content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')?.value
	).toEqual({ width: 1920, height: 1080 });
	expect(restored.content.timeline.getCustomClipTrack()?.clips).toHaveLength(0);
	getProjectSession(p).history.redo();
	await flushEdits();
	expect(
		(await ProjectService.load(b)).content.timeline.getCustomClipTrack()?.clips[0]?.presetOrigin
	).toBe(origin);
	expect(restored.content.videoStyle.getStylesOfTarget('fr.1').findStyle('font-size')?.value).toBe(
		42
	);
});

it.each([false, true])('routes batch reference detection using community=%s', async (community) => {
	const { editRow } = await import('$lib/services/batch/editRow');
	const references = await import('$lib/services/speech/ReferenceDetectionService');
	const { batch } = await setup('speech');
	vi.stubGlobal('localStorage', { getItem: () => '1' });
	const detect = vi
		.spyOn(references, 'detectProjectReferences')
		.mockRejectedValue(new Error('stop'));
	try {
		await expect(
			editRow(batch, batch.projects[0], 'detectRefs', {
				value: '',
				edition: '',
				visible: true,
				status: 0,
				settings: globalState.settings!,
				personalId: '',
				language: '',
				community
			})
		).rejects.toThrow('stop');
		const session = detect.mock.calls[0][5];
		expect(session?.method).toBe(community ? 'community' : undefined);
		if (community) expect(session?.active).toBe(true);
	} finally {
		detect.mockRestore();
		vi.unstubAllGlobals();
	}
});

it('adds an Urdu translation in RTL when the batch uses the language name', async () => {
	const { editRow } = await import('$lib/services/batch/editRow');
	const { batch, b } = await setup('recitation');
	const item = batch.projects.find((row) => row.projectId === b)!;
	await editRow(batch, item, 'emptyEdition', {
		value: '',
		edition: '',
		visible: true,
		status: 0,
		settings: globalState.settings!,
		personalId: 'personal-ur',
		language: 'Urdu'
	});
	const { videoStyle } = (await ProjectService.load(b)).content;
	const urdu = videoStyle.getStylesOfTarget('personal-ur');
	expect(urdu.getEffectiveValue('text-direction')).toBe(true);
});

it('updates the variant source timestamp in the library after a batch rename', async () => {
	const { editRow } = await import('$lib/services/batch/editRow');
	const { batch, b } = await setup('recitation');
	const item = batch.projects.find((row) => row.projectId === b)!;
	const source = await ProjectService.load(b);
	const stamp = Date.UTC(2025, 0, 1);
	source.detail.updatedAt = new Date(stamp);
	await ProjectService.saveAndIndex(source);
	const previous = globalState.userProjectsDetails;
	try {
		globalState.userProjectsDetails = [source.detail.clone()];
		// Keep the real saveAndIndex and replace only persistence for this test.
		vi.mocked(ProjectService.saveAndIndex).mockRestore();
		vi.spyOn(ProjectService, 'save').mockResolvedValue(undefined);
		await editRow(batch, item, 'renameRows', {
			value: 'New name',
			edition: '',
			visible: true,
			status: 0,
			settings: globalState.settings!,
			personalId: '',
			language: ''
		});
		const indexed = globalState.userProjectsDetails.find((d) => d.id === b)!;
		expect(indexed.name).toBe('New name');
		expect(indexed.updatedAt.getTime()).toBeGreaterThan(stamp);
	} finally {
		globalState.userProjectsDetails = previous;
	}
});

it.each(['speech', 'recitation'] as const)(
	'shares independent screen layers, edits and undo only within the selected %s batch members',
	async (kind) => {
		const { p, b, c, ctx, h } = await setup(kind);
		ctx.writeScope = 'selectedScope';
		const id = addScreens(p.content, [screenDefaults('glass'), screenDefaults('fog')]);
		await flushEdits();
		expect((await ProjectService.load(b)).content.screenEffects).toEqual(p.content.screenEffects);
		expect((await ProjectService.load(c)).content.screenEffects).toEqual({});
		editScreen(p.content, id, { intensity: 17 });
		await flushEdits();
		expect((await ProjectService.load(b)).content.screenEffects[id].intensity).toBe(17);
		h.undo();
		await flushEdits();
		expect((await ProjectService.load(b)).content.screenEffects[id].intensity).toBe(
			screenDefaults('fog').intensity
		);
		h.undo();
		await flushEdits();
		expect((await ProjectService.load(b)).content.screenEffects).toEqual({});
		h.redo();
		await flushEdits();
		expect((await ProjectService.load(b)).content.overlayLayerOrder.at(-1)).toBe(id);
	}
);

it('confines Dotty to two of six projects and uses the collective undo stack', async () => {
	const { p, b, ctx, h, batch } = await setup('recitation', 6);
	ctx.writeScope = 'selectedScope';
	const changes = [{ target: 'arabic', key: 'font-size', value: 105 }];
	const proposal = {
		summary: 'test',
		changes,
		batch: 'selectedScope' as const,
		members: recipients(p)
	};
	const before = encodeProject(p);
	const plan = await planFor(p, proposal);
	expect(plan.diffs.filter((d) => d.key === 'batch' && !d.after)).toHaveLength(4);
	ctx.writeScope = 'entireScope';
	await expect(plan.apply()).rejects.toThrow();
	expect(encodeProject(p)).toEqual(before);
	ctx.writeScope = 'selectedScope';
	await (await planFor(p, proposal)).apply();
	for (const { projectId } of batch.projects) {
		const member = projectId === p.detail.id ? p : await ProjectService.load(projectId);
		expect(
			member.content.videoStyle.getStylesOfTarget('arabic').findStyle('font-size')?.value
		).toBe([p.detail.id, b].includes(projectId) ? 105 : 90);
	}
	h.undo();
	await flushEdits();
	expect(encodeProject(p)).toEqual(before);
	expect(
		(await ProjectService.load(b)).content.videoStyle
			.getStylesOfTarget('arabic')
			.findStyle('font-size')?.value
	).toBe(90);
	h.redo();
	await flushEdits();
	expect(
		(await ProjectService.load(b)).content.videoStyle
			.getStylesOfTarget('arabic')
			.findStyle('font-size')?.value
	).toBe(105);
});
