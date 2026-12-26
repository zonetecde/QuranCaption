import {
	exportCustomStyleClips,
	importCustomStyleClips
} from '$lib/services/styles/ProjectStyleContentService';
import { describe, it, expect } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { CustomTextClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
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
		new ProjectDetail('Test', 'Auteur', undefined, undefined, null, null, kind),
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
		for (const styles of project.content.videoStyle.styles) {
			if (styles.target === 'global') continue;
			for (const id of ['animation-0', 'animation-1'] as const) {
				expect(styles.getEffectiveValue(id)).toBe(JSON.stringify({ variant: 0, duration: 750 }));
			}
		}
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
	it('round trips fixed text fades independently of the style catalogue and presets', async () => {
		const project = await fixture('recitation', 2, 0);
		const clip = project.content.timeline.getCustomClipTrack()!.clips[0] as CustomTextClip;
		clip.adjustments = { fadeOut: 1800, fadeOutCurve: -100 };
		const opened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
		const saved = opened.content.timeline.getCustomClipTrack()!.clips[0] as CustomTextClip;
		expect(saved.adjustments).toEqual(clip.adjustments);
		const preset = exportCustomStyleClips(project.content, new Set([clip.id]));
		expect(JSON.stringify(preset[0].category)).not.toContain('fade-out');
		const ids = importCustomStyleClips(opened.content, preset);
		const id = Number(ids.get('custom:' + clip.id)![0].slice(7));
		const copy = opened.content.timeline.tracks
			.flatMap((t) => t.clips)
			.find((c) => c.id === id) as CustomTextClip;
		expect(copy.adjustments).toEqual(saved.adjustments);
		expect(() =>
			importCustomStyleClips(opened.content, [
				{ ...preset[0], adjustments: { fadeIn: 100, fadeInCurve: 101 } }
			])
		).toThrow();
	});
	it('keeps Lifta Black and the Madina mushaf independent on individual Hafs clips', async () => {
		const project = await fixture('recitation', 2, 0);
		const { videoStyle, timeline } = project.content;
		const styles = videoStyle.getStylesOfTarget('arabic');
		const [a, b] = timeline.getSubtitleTrack().clips.map((clip) => clip.id);
		styles.setStyleForClips([b], 'riwayah', 'Warsh');
		applyStyleMutation({
			videoStyle,
			style: styles.findStyle('font-family')!,
			target: 'arabic',
			clipIds: [a, b],
			value: 'Lifta Black',
			applyBaseValue: () => {}
		});
		const saved = decodeProject(encodeProject(project)).content.videoStyle.getStylesOfTarget(
			'arabic'
		);
		expect(saved.getEffectiveValue('mushaf-style', a)).toBe('Minimal Quran');
		expect(saved.getEffectiveValue('font-family', b)).not.toBe('Lifta Black');
		expect(saved.getEffectiveValue('mushaf-style')).toBe('Uthmani');
		saved.clearStyleForClips([a], 'font-family');
		expect(saved.getEffectiveValue('mushaf-style', a)).toBe('Uthmani');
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
	it('rejects incompatible types without replacing the original with defaults', async () => {
		const file = encodeProject(await fixture('recitation', 1, 0));
		Object.assign(file.content.videoStyle, {
			styles: [{ target: 'arabic', values: { rotation: 'invalid' } }]
		});
		expect(() => decodeProject(file)).toThrow('Invalid style value: rotation');
	});
});
