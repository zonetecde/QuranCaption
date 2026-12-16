import { describe, it, expect } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import { textPart } from '$lib/core/speechParts';
import { Edition } from '$lib/classes/translations/Edition';
import { VideoStyle } from '$lib/classes/styles';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';

initializeClassRegistry();

/** @param {'recitation'|'speech'} kind Mode. @param {number} count Segments.
 * @param {number} translations Nombre de traductions. @returns {Promise<Project>} Projet reproductible. */
async function fixture(kind: 'recitation' | 'speech', count: number, translations: number) {
	const content = await ProjectContent.getDefaultProjectContent(kind);
	const editions = Array.from(
		{ length: translations },
		(_, i) => new Edition('en', 'English' + i, 'Author', 'English', 'ltr', '', '', '', '')
	);
	content.projectTranslation.addedTranslationEditions = editions;
	content.videoStyle = await VideoStyle.getDefaultVideoStyle(editions, kind);
	const track = content.timeline.getSubtitleTrack();
	for (let i = 0; i < count; i++) {
		const start = i * 2000;
		const clip =
			kind === 'speech'
				? new SpeechClip(start, start + 2000, [textPart('Bienvenue à cette leçon')], {}, true)
				: new PredefinedSubtitleClip(start, start + 2000, 'Other', 'السلام عليكم');
		if (clip instanceof SpeechClip)
			for (const edition of editions)
				clip.translations[edition.name] = new SpeechTranslation(clip.parts, 'reviewed');
		track.clips.push(clip);
		if (i % 5 === 0)
			content.videoStyle.getStylesOfTarget('arabic').setStyleForClips([clip.id], 'scale', 118);
	}
	content.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 2000);
	return new Project(
		new ProjectDetail('Test', 'Auteur', undefined, undefined, undefined, null, null, kind),
		content
	);
}
describe('style document', () => {
	it.each([
		['recitation', 5, 0],
		['recitation', 300, 3],
		['speech', 120, 2]
	] as const)('round trips %s %i segments %i editions', async (kind, count, editions) => {
		const project = await fixture(kind, count, editions);
		const file = encodeProject(project);
		const json = JSON.stringify(file);
		console.log(kind, count, Buffer.byteLength(json));
		const opened = decodeProject(JSON.parse(json));
		expect(opened.content.videoStyle.getStylesOfTarget('arabic').findStyle('scale')?.valueMax).toBe(
			300
		);
		expect(JSON.stringify(file.content.videoStyle)).not.toContain('valueType');
		expect(JSON.stringify(file.content.timeline.tracks[0])).not.toContain('valueMin');
		expect(encodeProject(opened).content.videoStyle).toEqual(file.content.videoStyle);
	});
	it('edits static and animated clips independently', async () => {
		const p = await fixture('recitation', 2, 0);
		const videoStyle = p.content.videoStyle,
			s = videoStyle.getStylesOfTarget('arabic');
		const [a, b] = p.content.timeline.getSubtitleTrack().clips.map((c) => c.id);
		s.setKeyframe('rotation', 0, 0, [a]);
		applyStyleMutation({
			videoStyle,
			style: s.findStyle('rotation')!,
			target: 'arabic',
			clipIds: [a, b],
			value: 100,
			time: 4000,
			applyBaseValue: () => {}
		});
		expect(s.getKeyframeTimes('rotation', [b])).toEqual([]);
		expect(s.getEffectiveValue('rotation', b, 2000)).toBe(100);
		expect(s.getEffectiveValue('rotation', a, 2000)).toBe(50);
	});
	it('rebuilds obsolete metadata, preserves outliers and upgrades timed text and holds once', async () => {
		const p = await fixture('recitation', 3, 0);
		const file = encodeProject(p);
		const id = p.content.timeline.getSubtitleTrack().clips[0].id;
		const row = {
			target: 'arabic',
			categories: [
				{
					styles: [
						{ id: 'scale', value: 321, valueMax: 400, step: 99, name: 'Old' },
						{ id: 'removed-property', value: 17 },
						{
							id: 'rotation',
							value: 0,
							keyframes: [
								{ time: 0, value: 0 },
								{ time: 4000, value: 100 }
							]
						}
					]
				}
			],
			overrides: { [id]: { 'max-height': 120 } },
			overrideKeyframes: {
				[id]: {
					'max-height': [
						{ time: 0, value: 120 },
						{ time: 3000, value: 0 }
					]
				}
			}
		};
		Object.assign(file.content.videoStyle, {
			styles: [
				{ target: 'global', categories: [{ styles: [{ id: 'fade-duration', value: 500 }] }] },
				row
			]
		});
		const track = file.content.timeline.tracks.find((t) => t.type === 'CustomClip')!;
		track.clips[0].category = {
			id: 'custom-text-old',
			styles: [
				{ id: 'text', value: '<verse>' },
				{
					id: 'time-ranges',
					value: [
						{ startTime: 0, endTime: 1000 },
						{ startTime: 3000, endTime: 5000 }
					]
				}
			]
		};
		const migrated = decodeProject(file);
		const target = migrated.content.videoStyle.getStylesOfTarget('arabic');
		expect(target.findStyle('scale')).toMatchObject({ value: 321, valueMax: 300 });
		expect(target.findStyle('scale')?.step).not.toBe(99);
		expect(target.findStyle('anchor-x')?.value).toBe(50);
		expect(target.getEffectiveValue('rotation', id, 2000)).toBe(0);
		expect(target.getEffectiveValue('rotation', id, 3750)).toBe(50);
		expect(target.getEffectiveValue('fit-text-to-box', id, 0)).toBe(true);
		expect(target.getEffectiveValue('fit-text-to-box', id, 3000)).toBe(false);
		const clips = migrated.content.timeline.getCustomClipTrack()!.clips;
		expect(clips.map((c) => [c.startTime, c.endTime])).toEqual([
			[0, 1000],
			[3000, 5000]
		]);
		expect(new Set(clips.map((c) => c.id)).size).toBe(2);
		const compact = encodeProject(migrated);
		expect(JSON.stringify(compact)).not.toContain('removed-property');
		expect(encodeProject(decodeProject(compact)).content).toEqual(compact.content);
	});
	it('rejects incompatible types without replacing the original with defaults', async () => {
		const file = encodeProject(await fixture('recitation', 1, 0));
		Object.assign(file.content.videoStyle, {
			styles: [{ target: 'arabic', values: { rotation: 'invalid' } }]
		});
		expect(() => decodeProject(file)).toThrow('Invalid style value: rotation');
	});
});
