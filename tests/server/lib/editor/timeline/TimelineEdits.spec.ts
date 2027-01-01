import { layerFlags, placeLayer, toggleLayer } from '$lib/services/styles/OverlayLayerService';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip, CustomTextClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Category, Style } from '$lib/classes/styles';
import { Duration } from '$lib/classes/timeline/Duration';
import { Edition } from '$lib/classes/translations/Edition';
import { AssetType, TrackType } from '$lib/classes/enums';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { citationPart, quranPart, textPart } from '$lib/core/speechParts';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import {
	selectPreviewLayer,
	textSelection,
	textStyle
} from '$lib/editor/selection/textSelection.svelte';
import { resetTextOverride } from '$lib/editor/styles/textTrackStyles';
import { StylesData } from '$lib/classes/styles/StylesData.svelte';
import { nativeMedia } from '$lib/render/nativeProject';
import { buildTranscriptBandWords } from '$lib/services/speech/TranscriptBandService';
import { bindAnalyzedSubtitles } from '$lib/editor/subtitles/subtitleBindings';
import {
	applyTimelineEdit,
	bindTimelineSubtitles,
	closeTimelineGap,
	copyTimelineClips,
	deleteTimelineClips,
	deleteTimelineTrack,
	duplicateTimelineClips,
	linkTimelineClips,
	pasteTimelineClips,
	planTimelineDrop,
	planTimelineMove,
	planTimelineTrim,
	projectedTransitions,
	splitTimelineClips,
	timelineSnapPoints,
	unbindTimelineSubtitles
} from '$lib/editor/timeline/timelineEdits';

import type { TransitionLook } from '$lib/core/transitions';
import { planTransition, transitionCuts } from '$lib/editor/timeline/transitionPlan';
import { setTransition } from '$lib/editor/timeline/timelineTransitions';

const videoTransition: TransitionLook = {
	effect: 'cross-dissolve',
	curve: [1 / 3, 2 / 3],
	settings: {}
};

beforeEach(initializeClassRegistry);
afterEach(() => vi.restoreAllMocks());

/**
 * Prépare un média de test sans lancer de sonde native.
 * @param {number} id Identité du média.
 * @param {AssetType} type Type du fichier.
 * @param {number} duration Durée en millisecondes.
 * @returns {Asset} Média utilisable par le planificateur.
 */
function asset(id: number, type: AssetType, duration: number): Asset {
	const result = new Asset();
	result.id = id;
	result.filePath = `fixture-${id}.${type === AssetType.Audio ? 'wav' : 'mp4'}`;
	result.type = type;
	result.duration = new Duration(duration);
	return result;
}

/** @returns {object} Projet avec deux pistes vidéo et deux pistes audio. */
function fixture() {
	const v2 = new AssetTrack(TrackType.Video);
	const v1 = new AssetTrack(TrackType.Video);
	const a1 = new AssetTrack(TrackType.Audio);
	const a2 = new AssetTrack(TrackType.Audio);
	const subtitles = new SpeechTrack();
	const timeline = new Timeline([subtitles, new CustomTextTrack(), v2, v1, a1, a2]);
	const movie = asset(101, AssetType.Video, 8_000);
	const sound = asset(102, AssetType.Audio, 12_000);
	const project = new Project(
		new ProjectDetail('Discours', 'Intervenant', undefined, undefined, null, null, 'speech'),
		new ProjectContent(timeline, [movie, sound])
	);
	return { project, timeline, subtitles, v2, v1, a1, a2, movie, sound };
}

/** @returns {object} Deux segments liés à la même voix, suivis d'un segment indépendant. */
function transcribedVoice() {
	const { project, a1, subtitles, sound } = fixture();
	const recording = new AssetClip(0, 2000, sound.id);
	a1.clips.push(recording);
	const cues = ['un', 'deux', 'autre'].map((word, i) => {
		const cue = new SpeechClip(i * 1000, (i + 1) * 1000, word, {}, true, 0.9, {
			source: 'api',
			timeFrom: i,
			timeTo: i + 1,
			words: [{ word, start: 0, end: 1 }]
		});
		if (i < 2) cue.audioClipId = recording.id;
		return cue;
	});
	subtitles.clips.push(...cues);
	subtitles.rawTranscription = {
		language: 'fr',
		device: 'api',
		model: 'test',
		wordTimestampsAvailable: true,
		segments: cues.map(({ id, text }, start) => ({
			clipId: id,
			text,
			start,
			end: start + 1,
			words: [{ word: text, start, end: start + 1 }]
		}))
	};
	return { project, sound, recording, subtitles, cues };
}

describe('timeline multipiste', () => {
	it('colle une voix et son sous-titre à la microseconde près avant le suivant', () => {
		const { project, a1, subtitles, sound } = fixture();
		const audio = new AssetClip(0, 100.001, sound.id);
		const cue = new SpeechClip(0, 100.001, [textPart('un')]);
		cue.audioClipId = audio.id;
		a1.clips.push(audio);
		subtitles.clips.push(cue, new SpeechClip(300.003, 1000, [textPart('deux')]));
		expect(duplicateTimelineClips(project, [audio.id], 200.003)).toBeNull();
		expect(duplicateTimelineClips(project, [audio.id], 200.002)).toHaveLength(2);
		expect(subtitles.clips[1].endTime).toBe(300.003);
	});

	it('garde le texte masqué après une coupe puis un couper-coller', async () => {
		const { project, timeline } = fixture();
		const track = timeline.getCustomClipTrack()!;
		const clip = track.addCustomClip(new Category(), 0, 2000);
		toggleLayer(project.content, 'custom:' + clip.id, 'hidden');
		expect(await splitTimelineClips(project, [clip.id], 1000)).toBe(true);
		const right = track.clips[1];
		expect(layerFlags(project.content, 'custom:' + right.id).hidden).toBe(true);
		const clipboard = copyTimelineClips(project, [right.id])!;
		expect(deleteTimelineClips(project, [right.id])).toBe(true);
		const [copy] = pasteTimelineClips(project, clipboard, 3000)!;
		expect(layerFlags(project.content, 'custom:' + copy).hidden).toBe(true);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(project.content.layerFlags['custom:' + copy]).toBeUndefined();
	});

	it('refuse de fermer un espace vidéo qui détruirait un autre enregistrement', async () => {
		const { project, v1, a1, sound, movie } = fixture();
		const video = new AssetClip(3000, 5000, movie.id);
		const audio = new AssetClip(3000, 5000, sound.id);
		video.linkId = audio.linkId = 123;
		const voice = new AssetClip(500, 2000, sound.id);
		a1.clips.push(voice, audio);
		v1.clips.push(video);
		const { history } = getProjectSession(project);
		expect(await closeTimelineGap(project, v1, 1500)).toBe(false);
		expect(history.undo()).toBe(false);
		expect(a1.clips).toEqual([voice, audio]);
		expect(await closeTimelineGap(project, a1, 2500)).toBe(true);
		expect([video.startTime, audio.startTime]).toEqual([2000, 2000]);
		expect(history.undo()).toBe(true);
		expect([video.startTime, audio.startTime]).toEqual([3000, 3000]);
	});

	it('laisse en place les clips liés de part et d’autre de l’espace à fermer', async () => {
		const { project, v1, movie } = fixture();
		const left = new AssetClip(1000, 2000, movie.id);
		const right = new AssetClip(3000, 4000, movie.id);
		v1.clips.push(left, right);
		expect(linkTimelineClips(project, [left.id, right.id])).toBe(true);
		expect(await closeTimelineGap(project, v1, 2500)).toBe(false);
		expect([left.startTime, right.startTime]).toEqual([1000, 3000]);
		expect(await closeTimelineGap(project, v1, 500)).toBe(true);
		expect([left.startTime, right.startTime]).toEqual([0, 2000]);
	});

	it('rétablit les clés de piste dans chaque fragment après coupe et rognage du texte', async () => {
		const { project, timeline } = fixture();
		const track = timeline.getCustomClipTrack()!;
		const size = new Style({
			id: 'font-size',
			valueType: 'number',
			keyframes: [
				{ time: 1000, value: 10 },
				{ time: 3000, value: 30 }
			]
		});
		const text = track.addCustomClip(new Category({ styles: [size] }), 1000, 3000);
		const { history } = getProjectSession(project);
		selectPreviewLayer(project, 'custom:' + text.id, 1000);
		textSelection(project).localText = true;
		history.track('local size', () => {
			size.keyframes = [];
		});
		expect(text.inheritedStyles).toHaveLength(1);
		expect(await splitTimelineClips(project, [text.id], 2000)).toBe(true);
		const right = track.clips[1];
		const trim = planTimelineTrim(project, right.id, [], 'start', 2500);
		expect(await applyTimelineEdit(project, trim)).toBe(true);
		for (const clip of track.clips as CustomTextClip[]) {
			const local = textStyle(project, 'custom:' + clip.id, 'font-size')!;
			history.track('reset size', () => resetTextOverride(clip, local));
			expect(local.keyframes).toEqual([
				{ time: clip.startTime, value: clip.startTime / 100 },
				{ time: clip.endTime, value: clip.endTime / 100 }
			]);
			expect(history.undo()).toBe(true);
			expect(local.keyframes).toEqual([]);
			expect(history.redo()).toBe(true);
		}
	});

	it('retrouve les mots bruts après coupe et collages successifs d’un audio transcrit', async () => {
		const { project, a1, subtitles, sound } = fixture();
		const first = new AssetClip(0, 1000, sound.id);
		const second = new AssetClip(1000, 2000, sound.id);
		a1.clips.push(first, second);
		const cues = [first, second].map((audio, index) => {
			const cue = new SpeechClip(audio.startTime, audio.endTime, [textPart(index ? 'deux' : 'un')]);
			cue.audioClipId = audio.id;
			return cue;
		});
		subtitles.clips.push(...cues);
		subtitles.rawTranscription = {
			language: 'fr',
			device: 'api',
			model: 'test',
			wordTimestampsAvailable: true,
			segments: cues.map(({ id, text }, start) => ({
				clipId: id,
				text,
				start,
				end: start + 1,
				words: [{ word: text, start, end: start + 1 }]
			}))
		};
		const clipboard = copyTimelineClips(project, [second.id])!;
		expect(deleteTimelineClips(project, [second.id])).toBe(true);
		const inserted = pasteTimelineClips(project, clipboard, 3000)!;
		const band = await buildTranscriptBandWords(
			subtitles.clips as SpeechClip[],
			subtitles.rawTranscription
		);
		expect(band.map(({ text, startMs }) => [text, startMs])).toEqual([
			['un', 0],
			['deux', 3000]
		]);
		const repeated = pasteTimelineClips(project, clipboard, 1000)!;
		expect(subtitles.rawTranscription.segments.map(({ clipId }) => clipId)).toEqual([
			cues[0].id,
			repeated[1],
			inserted[1]
		]);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(subtitles.rawTranscription.segments).toHaveLength(2);
		expect(history.redo()).toBe(true);
		expect(subtitles.rawTranscription.segments).toHaveLength(3);
		expect(duplicateTimelineClips(project, [cues[0].id], 5000)).toHaveLength(1);
		expect(subtitles.rawTranscription.segments).toHaveLength(3);
		subtitles.rawTranscription = null;
		expect(pasteTimelineClips(project, clipboard, 6000)).toHaveLength(2);
		expect(subtitles.rawTranscription).toBeNull();
	});

	it('recale les deux mots bruts après fusion définitive et couper-coller de la voix', async () => {
		const { project, recording, subtitles, cues } = transcribedVoice();
		expect(subtitles.mergeSubtitlesPermanently(cues.slice(0, 2))).toBe(true);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(subtitles.rawTranscription!.segments.map((s) => s.clipId)).toEqual(
			cues.map((c) => c.id)
		);
		expect(history.redo()).toBe(true);
		const reopened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
		const track = reopened.content.timeline.getSubtitleTrack() as SpeechTrack;
		const clipboard = copyTimelineClips(reopened, [recording.id])!;
		expect(deleteTimelineClips(reopened, [recording.id])).toBe(true);
		const inserted = pasteTimelineClips(reopened, clipboard, 3000)!;
		const band = await buildTranscriptBandWords(
			track.clips as SpeechClip[],
			track.rawTranscription
		);
		expect(band.map(({ text, startMs }) => [text, startMs])).toEqual([
			['autre', 2000],
			['un', 3000],
			['deux', 4000]
		]);
		expect(track.rawTranscription!.segments.map((s) => s.clipId)).toEqual([
			cues[2].id,
			inserted[1],
			inserted[1]
		]);
		const duplicate = duplicateTimelineClips(reopened, [inserted[0]], 6000)!;
		expect(duplicate).toHaveLength(2);
		expect(await splitTimelineClips(reopened, [inserted[0]], 4000)).toBe(true);
		expect(track.rawTranscription!.segments.map((s) => [s.text, s.start, s.clipId])).toEqual([
			['autre', 2, cues[2].id],
			['un', 3, inserted[1]],
			['deux', 4, track.clips[2].id],
			['un', 6, duplicate[1]],
			['deux', 7, duplicate[1]]
		]);
	});

	it.each([true, false])(
		'déplace le second mot brut après coupe du texte puis de son audio (fusion %s)',
		async (merged) => {
			const { project, recording, subtitles, cues } = transcribedVoice();
			if (merged) expect(subtitles.mergeSubtitlesPermanently(cues.slice(0, 2))).toBe(true);
			else {
				const words = ['un', 'deux'].map((word, start) => ({ word, start, end: start + 1 }));
				const cue = new SpeechClip(0, 2000, 'un deux', {}, true, 0.9, {
					source: 'api',
					timeFrom: 0,
					timeTo: 2,
					words
				});
				cue.audioClipId = recording.id;
				cue.id = cues[0].id;
				subtitles.clips.splice(0, 2, cue);
				subtitles.rawTranscription!.segments.splice(0, 2, {
					clipId: cue.id,
					text: cue.text,
					start: 0,
					end: 2,
					words: structuredClone(words)
				});
			}
			expect(await subtitles.splitSubtitle(cues[0].id, 1000)).toBe(true);
			const right = subtitles.clips[1];
			const before = encodeProject(project);
			expect(await splitTimelineClips(project, [recording.id], 1000)).toBe(true);
			const { history } = getProjectSession(project);
			expect(history.undo()).toBe(true);
			expect(encodeProject(project)).toEqual(before);
			expect(history.redo()).toBe(true);
			const reopened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
			const track = reopened.content.timeline.getSubtitleTrack() as SpeechTrack;
			const audio = track.clips[1].audioClipId!;
			expect(await applyTimelineEdit(reopened, planTimelineMove(reopened, audio, [], 4000))).toBe(
				true
			);
			expect(track.rawTranscription!.segments.map((s) => [s.text, s.start, s.clipId])).toEqual([
				['un', 0, cues[0].id],
				['autre', 2, cues[2].id],
				['deux', 4, right.id]
			]);
		}
	);

	it.each([1000, 300.001])(
		'répartit les trois mots bruts sans doublon aux coupes successives de %s ms',
		async (step) => {
			const { project, a1, sound, subtitles } = fixture();
			const names = ['un', 'deux', 'trois'];
			const words = names.map((word, i) => ({
				word,
				start: (i * step) / 1000,
				end: ((i + 1) * step) / 1000
			}));
			const audio = new AssetClip(0, step * 3, sound.id);
			a1.clips.push(audio);
			const cue = new SpeechClip(0, step * 3, names.join(' '), {}, true, 0.9, {
				source: 'api',
				timeFrom: 0,
				timeTo: words[2].end,
				words
			});
			cue.audioClipId = audio.id;
			subtitles.clips.push(cue);
			subtitles.rawTranscription = {
				language: 'fr',
				device: 'api',
				model: 'test',
				wordTimestampsAvailable: true,
				segments: [
					{
						clipId: cue.id,
						text: cue.text,
						start: 0,
						end: words[2].end,
						words: structuredClone(words)
					}
				]
			};
			for (const at of [step, 2 * step])
				expect(
					await subtitles.splitSubtitle(subtitles.clips.at(-1)!.id, at, { forceExactCursor: true })
				).toBe(true);
			for (const at of [step, 2 * step])
				expect(await splitTimelineClips(project, [a1.clips.at(-1)!.id], at)).toBe(true);
			const reopened = decodeProject(encodeProject(project));
			const track = reopened.content.timeline.getSubtitleTrack() as SpeechTrack;
			expect(
				await applyTimelineEdit(
					reopened,
					planTimelineMove(reopened, track.clips[2].audioClipId!, [], 4000)
				)
			).toBe(true);
			expect(track.rawTranscription!.segments.map((s) => s.words.map((word) => word.word))).toEqual(
				[['un'], ['deux'], ['trois']]
			);
			const band = await buildTranscriptBandWords(
				track.clips as SpeechClip[],
				track.rawTranscription
			);
			expect(band.map((word) => [word.text, word.startMs])).toEqual([
				['un', 0],
				['deux', Math.round(step)],
				['trois', 4000]
			]);
		}
	);

	it('retire les deux mots bruts après fusion définitive et suppression du média', () => {
		const { project, sound, subtitles, cues } = transcribedVoice();
		const independent = JSON.parse(JSON.stringify(subtitles.rawTranscription!.segments[2]));
		expect(subtitles.mergeSubtitlesPermanently(cues.slice(0, 2))).toBe(true);
		expect(project.content.removeAsset(sound)).toBe(true);
		expect(subtitles.clips).toEqual([cues[2]]);
		expect(subtitles.rawTranscription!.segments).toEqual([independent]);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(subtitles.rawTranscription!.segments.map((s) => s.clipId)).toEqual([
			cues[0].id,
			cues[0].id,
			cues[2].id
		]);
	});

	it('conserve le fond visible quand un second plan est déposé après lui', async () => {
		const { project, v1, a1, sound, movie } = fixture();
		const image = asset(103, AssetType.Image, 0);
		project.content.assets.push(image);
		const background = new AssetClip(0, 0, image.id);
		v1.clips.push(background);
		a1.clips.push(new AssetClip(0, 12000, sound.id));
		const { history } = getProjectSession(project);
		expect(nativeMedia(project).videos[0]).toMatchObject({ id: background.id, end: 12 });
		const plan = planTimelineDrop(project, movie, 12000, v1);
		expect(await applyTimelineEdit(project, plan)).toBe(true);
		expect(nativeMedia(project).videos[0]).toMatchObject({ id: background.id, end: 12 });
		expect(history.undo()).toBe(true);
		expect(background.endTime).toBe(0);
		expect(history.redo()).toBe(true);
		expect(nativeMedia(decodeProject(encodeProject(project))).videos[0].end).toBe(12);
	});

	it.each([6000, 12000])('colle une image de fond sur ses %i ms visibles', (end) => {
		const { project, v1, a1, sound } = fixture();
		const image = asset(103, AssetType.Image, 0);
		project.content.assets.push(image);
		const background = new AssetClip(0, 0, image.id);
		v1.clips.push(background);
		a1.clips.push(new AssetClip(0, end, sound.id));
		const clipboard = copyTimelineClips(project, [background.id])!;
		expect(deleteTimelineClips(project, [background.id])).toBe(true);
		expect(pasteTimelineClips(project, clipboard, 1000, v1)).toHaveLength(1);
		expect(v1.clips[0]).toMatchObject({ startTime: 1000, endTime: 1000 + end });
	});

	it('préserve exactement 100 ms au début d’un clip écrasé entre deux images', async () => {
		const { project, v1, movie } = fixture();
		const clip = new AssetClip(100.003, 1000, movie.id);
		v1.clips.push(clip);
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 200.003, v1))).toBe(
			true
		);
		expect(v1.clips[0]).toMatchObject({ id: clip.id, duration: 100 });
	});

	it('accepte une coupe à 100 ms exactement malgré un départ fractionnaire', async () => {
		const { project, v1, movie } = fixture();
		const clip = new AssetClip(100.003, 1000, movie.id);
		v1.clips.push(clip);
		expect(await splitTimelineClips(project, [clip.id], 200.002)).toBe(false);
		expect(await splitTimelineClips(project, [clip.id], 200.003)).toBe(true);
		expect(v1.clips[0].duration).toBe(100);
	});

	it('refuse sans exception un curseur hors des bornes du montage', async () => {
		const { project, v1, movie } = fixture();
		const clip = new AssetClip(0, 1000, movie.id);
		v1.clips.push(clip);
		await expect(splitTimelineClips(project, [clip.id], Number.MAX_SAFE_INTEGER)).resolves.toBe(
			false
		);
	});

	it('prolonge la boucle vidéo sans toucher au son de la paire dupliquée', async () => {
		const { project, v1, a1, movie } = fixture();
		movie.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 8000 },
			{ type: 'audio', startMs: 0, durationMs: 8000 }
		];
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 0, v1))).toBe(true);
		(v1.clips[0] as AssetClip).loopToClipEnd = true;
		const ids = duplicateTimelineClips(project, [v1.clips[0].id], 8000)!;
		const plan = planTimelineTrim(project, ids[0], ids, 'end', 20000);
		expect(await applyTimelineEdit(project, plan)).toBe(true);
		expect(v1.clips[1].endTime).toBe(20000);
		expect(a1.clips[1].endTime).toBe(16000);
	});

	it('covers frame zero for a 1 ms video gap without moving later cuts or the source offset', () => {
		const { project, v1, v2, movie } = fixture();
		const clip = new AssetClip(1, 79_066, movie.id);
		clip.loopToClipEnd = true;
		clip.sourceStartTime = 500;
		v1.clips = [clip];
		v2.clips = [new AssetClip(2, 4000, movie.id)];

		expect(nativeMedia(project, 30).videos).toMatchObject([
			{ start: 0, end: 79.066, offset: 0.5, repeat: true },
			{ start: 0.002, end: 4 }
		]);
		expect(clip.startTime).toBe(1);
		expect(timelineSnapPoints(project, clip.id, [])).toContain(0);
	});

	it('loops only inside the edited video bounds and keeps the original frames aligned', async () => {
		const { project, timeline, v1, a1, movie, sound } = fixture();
		const video = new AssetClip(4000, 12000, movie.id);
		const audio = new AssetClip(4000, 12000, sound.id);
		video.linkId = audio.linkId = 123;
		v1.clips = [video];
		a1.clips = [audio];
		expect(planTimelineTrim(project, video.id, [], 'end', 25000)).toBeNull();
		video.loopToClipEnd = true;
		expect(timeline.getLongestTrackDuration().ms).toBe(12000);
		for (const [edge, time] of [
			['end', 25000],
			['start', 1000]
		] as const) {
			const plan = planTimelineTrim(project, video.id, [], edge, time);
			expect(await applyTimelineEdit(project, plan)).toBe(true);
		}
		expect(timeline.getLongestTrackDuration().ms).toBe(25000);
		expect(a1.clips[0]).toMatchObject({ startTime: 4000, endTime: 12000 });
		a1.clips.push(new AssetClip(26000, 30000, sound.id));
		const reopened = decodeProject(encodeProject(project));
		expect(nativeMedia(reopened).videos[0]).toMatchObject({
			start: 1,
			end: 25,
			offset: 5,
			repeat: true
		});
	});

	it('keeps animated texts independent across cuts, tracks, copies and undo', async () => {
		const { project, timeline } = fixture();
		const track = timeline.getCustomClipTrack()!;
		const category = new Category({
			id: 'custom-text-1',
			styles: [
				new Style({ id: 'text', value: 'Title' }),
				new Style({
					id: 'custom-text-composite-1',
					valueType: 'composite',
					value: [
						new Style({
							id: 'font-size',
							valueType: 'number',
							keyframes: [
								{ time: 1000, value: 10 },
								{ time: 3000, value: 30 }
							]
						})
					]
				})
			]
		});
		const text = track.addCustomClip(category, 1000, 3000);
		expect(text.duration).toBe(2000);
		expect(track.getCurrentClips(999)).toEqual([]);
		expect(track.getCurrentClips(1000)).toEqual([text]);
		expect(await splitTimelineClips(project, [text.id], 2000)).toBe(true);
		const [left, right] = track.clips as CustomTextClip[];
		expect(track.getCurrentClips(2000)).toEqual([right]);
		expect(left.category?.id).not.toBe(right.category?.id);
		expect(left.category?.getAllKeyframeTimes()).toEqual([1000, 2000]);
		expect(right.category?.getAllKeyframeTimes()).toEqual([2000, 3000]);
		const moved = planTimelineMove(project, right.id, [], 500, {
			type: TrackType.CustomClip,
			edge: 'above'
		});
		expect(await applyTimelineEdit(project, moved)).toBe(true);
		const target = moved!.targetTrack!;
		expect(target.clips).toEqual([right]);
		expect(right.category?.getAllKeyframeTimes()).toEqual([500, 1500]);
		expect(
			await applyTimelineEdit(project, planTimelineTrim(project, right.id, [], 'start', 1000))
		).toBe(true);
		const [copyId] = duplicateTimelineClips(project, [right.id], 4000, track)!;
		const copy = track.getClipById(copyId) as CustomTextClip;
		expect(copy).toMatchObject({ startTime: 4000, endTime: 4500, duration: 500 });
		const [size] = copy.category!.getCompositeStyle()!.value as Style[];
		expect(size.keyframes).toEqual([
			{ time: 4000, value: 25 },
			{ time: 4500, value: 30 }
		]);
		expect(deleteTimelineClips(project, [copy.id])).toBe(true);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(track.getClipById(copyId)).toBe(copy);
		expect(history.redo()).toBe(true);
		expect(track.clips).toEqual([left]);
	});

	it('honours both locks without copying the parent lock into the text layer', () => {
		const { project, timeline } = fixture();
		const track = timeline.getCustomClipTrack()!;
		const clip = track.addCustomClip(new Category(), 0, 1000);
		const id = 'custom:' + clip.id;
		const { content } = project;
		track.locked = true;
		expect(layerFlags(content, id).locked).toBe(true);
		placeLayer(content, id, 'overlay', false);
		expect(content.overlayLayerOrder).toEqual([]);
		toggleLayer(content, id, 'hidden');
		toggleLayer(content, id, 'locked');
		track.locked = false;
		expect(layerFlags(content, id)).toEqual({ hidden: true });
		toggleLayer(content, id, 'locked');
		expect(duplicateTimelineClips(project, [clip.id], 2000, track)).toBeNull();
		expect(planTimelineTrim(project, clip.id, [], 'end', 800)).toBeNull();
		expect(deleteTimelineClips(project, [clip.id])).toBe(false);
		expect(track.clips).toEqual([clip]);
	});

	it('moves unbound text across lanes but preserves audio bindings and the decoration track', async () => {
		const { project, timeline, a1, sound } = fixture();
		const text = timeline.getCustomClipTrack()!;
		const free = new CustomTextTrack();
		free.freeSubtitle = true;
		timeline.tracks.push(free);
		const clip = text.addCustomClip(new Category(), 0, 1000);
		const audio = new AssetClip(0, 5000, sound.id);
		a1.clips.push(audio);
		expect(
			await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], 500, free))
		).toBe(true);
		expect(free.clips).toEqual([clip]);
		expect(bindTimelineSubtitles(project, [clip.id, audio.id])).toBe(true);
		expect(planTimelineMove(project, clip.id, [], 1000, text)).toBeNull();
		expect(clip.audioClipId).toBe(audio.id);
		expect(unbindTimelineSubtitles(project, clip.id)).toBe(true);
		text.locked = true;
		expect(planTimelineMove(project, clip.id, [], 1000, text)).toBeNull();
		text.locked = false;
		expect(
			await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], 1000, text))
		).toBe(true);
		expect(text.clips).toEqual([clip]);
		expect(deleteTimelineTrack(project, text)).toBe(false);
		expect(deleteTimelineTrack(project, free)).toBe(true);
		expect(timeline.getCustomClipTrack()).toBe(text);
	});

	it.each(['timeline', 'subtitle'])(
		'samples local text and translation keys on %s splits',
		async (command) => {
			const { project, subtitles } = fixture();
			const cue = new SpeechClip(1000, 3000, [textPart('Hello')]);
			subtitles.clips.push(cue);
			const targets = ['arabic', 'en'].map((target) => {
				const style = new Style({ id: 'font-size', valueType: 'number', value: 12 });
				const styles = new StylesData(target, [new Category({ styles: [style] })]);
				styles.setKeyframe('font-size', 1000, 10, [cue.id]);
				styles.setKeyframe('font-size', 3000, 30, [cue.id]);
				return styles;
			});
			project.content.videoStyle.styles = targets;
			const { history } = getProjectSession(project);
			expect(
				command === 'timeline'
					? await splitTimelineClips(project, [cue.id], 2000)
					: await subtitles.splitSubtitle(cue.id, 2000)
			).toBe(true);
			const [left, right] = subtitles.clips;
			for (const target of targets) {
				expect(target.overrideKeyframes[left.id]['font-size']).toEqual([
					{ time: 1000, value: 10 },
					{ time: 2000, value: 20 }
				]);
				expect(target.overrideKeyframes[right.id]['font-size']).toEqual([
					{ time: 2000, value: 20 },
					{ time: 3000, value: 30 }
				]);
			}
			expect(subtitles.shiftAllClips(300, 2000)).toBe(true);
			for (const target of targets)
				expect(target.getKeyframeTimes('font-size', [right.id])).toEqual([2300, 3300]);
			expect(history.undo()).toBe(true);
			expect(history.undo()).toBe(true);
			for (const target of targets) {
				expect(target.getKeyframeTimes('font-size', [cue.id])).toEqual([1000, 3000]);
				expect(target.overrideKeyframes[right.id]).toBeUndefined();
			}
		}
	);

	it('preserves independent fade shapes and volume points through save and native composition', () => {
		const { project, v1, a1, movie, sound } = fixture();
		const audio = new AssetClip(0, 4000, sound.id);
		const video = new AssetClip(0, 4000, movie.id);
		video.adjustments = { fadeIn: 1000, fadeInCurve: -50 };
		audio.adjustments = { fadeOut: 500, fadeOutCurve: 80 };
		audio.curves.volumePercent = [
			{ time: 500, value: 100 },
			{ time: 2000, value: 40 }
		];
		v1.clips = [video];
		a1.clips = [audio];
		const file = encodeProject(project);
		const media = nativeMedia(decodeProject(file));
		expect(media.videos[0].appearance).toMatchObject(video.adjustments);
		expect(media.audios[0].appearance).toMatchObject({
			...audio.adjustments,
			volume: audio.curves.volumePercent
		});
		video.adjustments.fadeInCurve = 101;
		expect(() => decodeProject(encodeProject(project))).toThrow();
	});

	it('conserve les intervalles vides lors de la suppression d’une occurrence', () => {
		const { project, v1, movie } = fixture();
		const left = new AssetClip(1000, 3000, movie.id);
		const middle = new AssetClip(4000, 5000, movie.id);
		const right = new AssetClip(7000, 8000, movie.id);
		v1.clips = [left, middle, right];
		const { history } = getProjectSession(project);

		v1.removeClip(middle.id);

		expect(v1.clips).toEqual([left, right]);
		expect(v1.getCurrentClip(500)).toBeNull();
		expect(v1.getCurrentClip(4500)).toBeNull();
		expect(v1.getCurrentClip(8500)).toBeNull();
		expect([right.startTime, right.endTime]).toEqual([7000, 8000]);
		expect(history.undo()).toBe(true);
		expect(v1.clips).toEqual([left, middle, right]);
	});

	it('prévisualise les fichiers externes sans les importer ni rendre le plan applicable', async () => {
		const { project, a1, v1 } = fixture();
		for (const type of [AssetType.Audio, AssetType.Video, AssetType.Image]) {
			const file = asset(201, type, 8000);
			const preferred = type === AssetType.Audio ? a1 : v1;
			const plan = planTimelineDrop(project, file, 1500, { preferred, preview: true });
			const placement = plan?.clips.get(preferred)?.[0];
			expect(placement?.previewAsset).toBe(file);
			expect(placement?.startTime).toBe(1500);
			if (type !== AssetType.Image) expect(placement?.endTime).toBe(9500);
			expect(await applyTimelineEdit(project, plan)).toBe(false);
			expect(planTimelineDrop(project, file, 1500)).toBeNull();
			expect(preferred.clips).toHaveLength(0);
			expect(project.content.assets).not.toContain(file);
		}
	});

	it('privilégie la piste de dépôt externe sans écraser un clip existant', async () => {
		const { project, v1, v2, movie } = fixture();
		const first = planTimelineDrop(project, movie, 1500, { preferred: v2 });
		expect(await applyTimelineEdit(project, first)).toBe(true);
		expect(v2.clips[0].startTime).toBe(1500);
		const second = planTimelineDrop(project, movie, 2500, { preferred: v2 });
		expect(await applyTimelineEdit(project, second)).toBe(true);
		expect(v1.clips[0].startTime).toBe(2500);
		expect(v2.clips).toHaveLength(1);
		expect(v2.clips[0].endTime).toBe(9500);
	});

	it('dépose les flux proportionnellement à leur offset et annule la piste audio ajoutée', async () => {
		const { project, timeline, v2, a1, a2, movie, sound } = fixture();
		a1.clips.push(new AssetClip(0, 9000, sound.id));
		a2.clips.push(new AssetClip(0, 9000, sound.id));
		movie.metadata.timelineStreams = [
			{ type: 'video', startMs: 200, durationMs: 7500 },
			{ type: 'audio', startMs: 400, sourceStartMs: 400, durationMs: 7000 }
		];
		const plan = planTimelineDrop(project, movie, 1000, v2);
		expect(plan).not.toBeNull();
		const audio = plan!.tracks.at(-1)!;
		expect(audio.type).toBe(TrackType.Audio);
		expect(timeline.tracks).not.toContain(audio);
		expect(plan!.clips.get(v2)![0].startTime).toBe(1200);
		expect(plan!.clips.get(audio)![0].startTime).toBe(1400);

		expect(await applyTimelineEdit(project, plan)).toBe(true);
		const videoClip = v2.clips[0] as AssetClip;
		const audioClip = audio.clips[0] as AssetClip;
		expect(audioClip.sourceStartTime).toBe(400);
		expect(audioClip.linkId).toBe(videoClip.linkId);
		expect(audioClip.linkId).not.toBeNull();
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(timeline.tracks).not.toContain(audio);
		expect(v2.clips).toHaveLength(0);
		expect(history.redo()).toBe(true);
		expect(timeline.tracks.at(-1)).toBe(audio);
		expect(v2.clips[0]).toBe(videoClip);
		expect(audio.clips[0]).toBe(audioClip);
	});

	it('rouvre le paysage et le sujet détouré après déplacement et rognage des flux décalés', async () => {
		const { project, v1, v2, a1, a2, subtitles, movie, sound } = fixture();
		const landscape = asset(103, AssetType.Video, 8000);
		project.content.assets.push(landscape);
		project.content.videoStyle.styles.push(new StylesData('global'));
		v1.clips.push(new AssetClip(0, 8000, landscape.id));
		const voice = new AssetClip(0, 8000, sound.id);
		a1.clips.push(voice);
		const cue = new SpeechClip(500, 3500, [textPart('Paroles')]);
		subtitles.clips.push(cue);
		bindAnalyzedSubtitles([cue], [voice]);
		movie.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 4000 },
			{ type: 'audio', startMs: 80, sourceStartMs: 80, durationMs: 3920 }
		];
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 1000, v2))).toBe(true);
		const subject = v2.clips[0] as AssetClip;
		subject.adjustments = { chroma: true, color: '#00ff00', tolerance: 30, spill: 40 };
		subject.curves.x = [
			{ time: 0, value: 0 },
			{ time: 1000, value: 80 }
		];
		expect(
			await applyTimelineEdit(project, planTimelineMove(project, subject.id, [], 2000, v2))
		).toBe(true);
		expect(
			await applyTimelineEdit(project, planTimelineTrim(project, subject.id, [], 'start', 2500))
		).toBe(true);
		const reopened = decodeProject(encodeProject(project));
		const tracks = reopened.content.timeline.tracks;
		expect(tracks.map((track) => track.id)).toEqual(
			project.content.timeline.tracks.map((track) => track.id)
		);
		const restored = tracks.find((track) => track.id === v2.id)!.clips[0] as AssetClip;
		expect(restored.adjustments).toEqual(subject.adjustments);
		expect(restored.curves.x).toEqual([
			{ time: -500, value: 0 },
			{ time: 500, value: 80 }
		]);
		expect(subject.curves.x?.[0].time).toBe(0);
		expect(restored.linkId).not.toBeNull();
		expect(tracks.find((track) => track.id === a2.id)!.clips[0]).toMatchObject({
			linkId: restored.linkId,
			sourceStartTime: 580
		});
		expect(reopened.content.timeline.getSubtitleTrack().clips[0]).toMatchObject({
			audioClipId: voice.id,
			startTime: 500,
			endTime: 3500
		});
		const media = nativeMedia(reopened);
		expect(media).toEqual(nativeMedia(project));
		expect(media.videos).toMatchObject([
			{
				track: 0,
				path: landscape.filePath,
				start: 0,
				end: 8,
				appearance: { settings: { chroma: false } }
			},
			{
				track: 1,
				path: movie.filePath,
				start: 2.5,
				end: 6,
				offset: 0.5,
				appearance: { settings: { chroma: true } }
			}
		]);
		expect(media.audios).toMatchObject([
			{ track: 0, path: sound.filePath, start: 0, end: 8 },
			{ track: 1, path: movie.filePath, start: 2.58, end: 6, offset: 0.58 }
		]);
	});

	it('recalcule les clés après accélération sans doubler une position temporelle', () => {
		const clip = new AssetClip(0, 1000, 1);
		clip.curves.balance = [
			{ time: 0, value: 0 },
			{ time: 0.001, value: -50 },
			{ time: 750, value: 100 }
		];
		clip.retimeKeys(0, 3);
		expect(clip.curves.balance).toEqual([
			{ time: 0, value: -50 },
			{ time: 250, value: 100 }
		]);
	});

	it('préserve les trous de la sélection en écrasant les deux seules plages déposées', async () => {
		const { project, v2, v1, movie } = fixture();
		const first = new AssetClip(2000, 3000, movie.id);
		const second = new AssetClip(5000, 6000, movie.id);
		const underlay = new AssetClip(0, 8000, movie.id);
		v1.clips.push(first, second);
		v2.clips.push(underlay);

		const plan = planTimelineMove(project, first.id, [first.id, second.id], 1000, v2);
		expect(plan!.clips.get(v2)!.map(({ startTime, endTime }) => [startTime, endTime])).toEqual([
			[0, 1000],
			[1000, 2000],
			[2000, 4000],
			[4000, 5000],
			[5000, 8000]
		]);
		expect(await applyTimelineEdit(project, plan)).toBe(true);
		expect(v2.clips.map((clip) => (clip as AssetClip).sourceStartTime)).toEqual([
			0, 0, 2000, 0, 5000
		]);
		expect(v2.clips[1]).toBe(first);
		expect(v2.clips[3]).toBe(second);
		expect(v1.clips).toHaveLength(0);
	});

	it('conserve les identités de prévisualisation et relie les fragments A/V superposés', async () => {
		const { project, a1, v1, movie } = fixture();
		movie.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 8000 },
			{ type: 'audio', startMs: 0, durationMs: 8000 }
		];
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 0, v1))).toBe(true);
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 9000, v1))).toBe(true);
		const moving = v1.clips.at(-1)!;
		expect(
			await applyTimelineEdit(project, planTimelineTrim(project, moving.id, [], 'end', 12000))
		).toBe(true);
		const first = planTimelineMove(project, moving.id, [], 2000, v1)!;
		const second = planTimelineMove(project, moving.id, [], 2500, v1)!;
		expect(second.clips.get(v1)!.map(({ id }) => id)).toEqual(
			first.clips.get(v1)!.map(({ id }) => id)
		);
		expect(await applyTimelineEdit(project, first)).toBe(true);
		const trailingVideo = v1.clips.at(-1)! as AssetClip;
		const trailingAudio = a1.clips.at(-1)! as AssetClip;
		expect(trailingVideo.startTime).toBe(5000);
		expect(trailingVideo.sourceStartTime).toBe(5000);
		expect(trailingAudio.sourceStartTime).toBe(5000);
		expect(trailingVideo.linkId).toBe(trailingAudio.linkId);
		expect(trailingVideo.linkId).not.toBe(v1.clips[0].linkId);
	});

	it('reprend la coupe QC V4 des mots coraniques et conserve la traduction manuelle à relire', async () => {
		const audio = new AssetTrack(TrackType.Audio);
		const source = new SubtitleTrack();
		const sound = asset(101, AssetType.Audio, 8000);
		const project = new Project(
			new ProjectDetail('Récitation', 'Récitateur'),
			new ProjectContent(
				new Timeline([source, new CustomTextTrack(), new AssetTrack(TrackType.Video), audio]),
				[sound]
			)
		);
		const recitation = new AssetClip(0, 8000, sound.id);
		audio.clips.push(recitation);

		const verse = new Verse(
			1,
			['بسم', 'الله', 'الرحمن', 'الرحيم'].map((word) => new Word(word, word, word))
		);
		vi.spyOn(Quran, 'getVerse').mockResolvedValue(verse);
		const manual = new VerseTranslation('Ma traduction manuelle', 'reviewed');
		manual.isBruteForce = true;
		manual.wbwRanges = [{ arabicWordIndex: 2, startUnitIndex: 1, endUnitIndex: 1 }];
		const cue = new SubtitleClip(
			1000,
			5000,
			1,
			1,
			0,
			3,
			verse.getArabicTextBetweenTwoIndexes(0, 3),
			verse.getWordByWordTranslationBetweenTwoIndexes(0, 3),
			true,
			true,
			{ fr: manual }
		);
		cue.audioClipId = recitation.id;
		cue.alignmentMetadata = {
			source: 'api',
			segment: 1,
			refFrom: '1:1:1',
			refTo: '1:1:4',
			matchedText: cue.text,
			timeFrom: 1,
			timeTo: 5,
			words: verse.words.map((word, i) => ({
				location: `1:1:${i + 1}`,
				start: i,
				end: i + 1,
				word: word.arabic
			}))
		};
		source.clips.push(cue);

		expect(await splitTimelineClips(project, [recitation.id], 3200)).toBe(true);
		const [left, right] = source.clips as SubtitleClip[];
		expect([left.endTime, right.startTime]).toEqual([3200, 3200]);
		expect([
			left.startWordIndex,
			left.endWordIndex,
			right.startWordIndex,
			right.endWordIndex
		]).toEqual([0, 1, 2, 3]);
		expect(right.alignmentMetadata?.words.map(({ location }) => location)).toEqual([
			'1:1:3',
			'1:1:4'
		]);
		expect(right.alignmentMetadata?.words[0].start).toBe(0);
		expect(right.translations.fr.text).toBe('Ma traduction manuelle');
		expect(right.translations.fr.status).toBe('to review');
		expect((right.translations.fr as VerseTranslation).wbwRanges[0].arabicWordIndex).toBe(0);
		expect(project.content.segmentationContext.alignedSegments.map(({ clipId }) => clipId)).toEqual(
			[left.id, right.id]
		);
		expect(right.audioClipId).toBe(audio.clips[1].id);
	});

	it('conserve les écarts de temps et de piste en collant une sélection discontinue', () => {
		const { project, timeline, v1, v2, movie } = fixture();
		const v3 = new AssetTrack(TrackType.Video);
		timeline.tracks.splice(timeline.tracks.indexOf(v2), 0, v3);
		const first = new AssetClip(1000, 2000, movie.id);
		const second = new AssetClip(3000, 4000, movie.id);
		v3.clips.push(first, new AssetClip(11500, 13500, movie.id));
		v1.clips.push(second);
		const duplicated = duplicateTimelineClips(project, [first.id, second.id], 12_000)!;
		expect(duplicated).toHaveLength(2);
		const [upper, lower] = duplicated.map(
			(id) => timeline.tracks.find((track) => track.clips.some((clip) => clip.id === id))!
		);
		expect(timeline.tracks.indexOf(lower) - timeline.tracks.indexOf(upper)).toBe(2);
		expect(
			lower.getClipById(duplicated[1]).startTime - upper.getClipById(duplicated[0]).startTime
		).toBe(2000);
		expect(v3.clips.some((clip) => clip.startTime === 11500 && clip.endTime === 13500)).toBe(true);
	});

	it('réinitialise les pistes choisies après suppression et rétablit les choix avec Undo', async () => {
		const { project, timeline, a1, v1, movie, subtitles } = fixture();
		movie.metadata.timelineStreams = [
			{ type: 'video', startMs: 0, durationMs: 8000 },
			{ type: 'audio', startMs: 0, durationMs: 8000 }
		];
		expect(await applyTimelineEdit(project, planTimelineDrop(project, movie, 0, v1))).toBe(true);
		timeline.analysisTrackId = a1.id;
		timeline.videoTrackId = v1.id;
		const video = v1.clips[0];
		const cue = new SpeechClip(1200, 3800, [textPart('un texte')]);
		cue.audioClipId = a1.clips[0].id;
		subtitles.clips.push(cue);

		const { history } = getProjectSession(project);
		expect(deleteTimelineTrack(project, a1)).toBe(true);
		expect(timeline.analysisTrackId).toBeNull();
		expect(timeline.videoTrackId).toBe(v1.id);
		expect(video.linkId).toBeNull();
		expect(subtitles.clips).toHaveLength(0);
		expect(history.undo()).toBe(true);
		expect(timeline.analysisTrackId).toBe(a1.id);
		expect(subtitles.clips[0]).toBe(cue);
		expect(video.linkId).toBe(a1.clips[0].linkId);
		expect(deleteTimelineTrack(project, v1)).toBe(true);
		expect(timeline.videoTrackId).toBeNull();
		expect(timeline.analysisTrackId).toBe(a1.id);
		expect(a1.clips[0].linkId).toBeNull();
		expect(cue.audioClipId).toBe(a1.clips[0].id);
	});

	it('bloque un écrasement ou une suppression qui toucherait un sous-titre verrouillé', async () => {
		const { project, a1, subtitles, sound } = fixture();
		const audio = new AssetClip(0, 8000, sound.id);
		const cue = new SpeechClip(1200, 3800, [textPart('un texte')]);
		cue.audioClipId = audio.id;
		a1.clips.push(audio);
		subtitles.clips.push(cue);
		subtitles.locked = true;
		const { history } = getProjectSession(project);
		const revision = history.revision;
		expect(planTimelineDrop(project, sound, 1000, a1)).toBeNull();
		expect(deleteTimelineClips(project, [audio.id])).toBe(false);
		expect(history.revision).toBe(revision);
		expect(a1.clips).toEqual([audio]);
		expect(subtitles.clips).toEqual([cue]);
	});

	it('déplace, rogne, coupe et détache les seuls sous-titres liés au même extrait audio', async () => {
		const { project, a1, a2, subtitles, sound } = fixture();
		const voice = new AssetClip(0, 8000, sound.id);
		const ambiance = new AssetClip(0, 12000, sound.id);
		a1.clips.push(voice);
		a2.clips.push(ambiance);

		const quote = citationPart('citation');
		const verse = quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 1 });
		const words = [textPart('phrase'), quote, verse];
		const first = new SpeechClip(1000, 4000, words, {}, true, 0.9, {
			source: 'api',
			timeFrom: 1,
			timeTo: 4,
			words: ['phrase', 'citation', 'بسم'].map((word, i) => ({ word, start: i, end: i + 1 }))
		});
		const second = new SpeechClip(4300, 6300, [textPart('autre phrase')]);
		subtitles.clips.push(first, second);
		subtitles.rawTranscription = {
			language: 'fr',
			device: 'api',
			model: 'test',
			wordTimestampsAvailable: true,
			segments: [
				{
					clipId: first.id,
					start: 1,
					end: 4,
					text: first.text,
					words: ['phrase', 'citation', 'بسم'].map((word, i) => ({
						word,
						start: 1 + i,
						end: 2 + i
					}))
				}
			]
		};
		const french = project.content.projectTranslation.createTranslationForText(first.parts);
		french.textPart(quote.id).text = 'la citation';
		const english = project.content.projectTranslation.createTranslationForText(first.parts);
		english.textPart(quote.id).text = 'the quotation';
		first.translations.fr = french;
		first.translations.en = english;
		const translation = project.content.projectTranslation;
		translation.addedTranslationEditions = [
			new Edition('fr', 'fr', 'Français', 'fr', 'ltr', '', '', '', ''),
			new Edition('en', 'en', 'English', 'en', 'ltr', '', '', '', '')
		];
		second.translations.fr = translation.createTranslationForText(second.parts);
		second.translations.en = translation.createTranslationForText(second.parts);
		bindAnalyzedSubtitles([first, second], [voice]);

		expect(
			await applyTimelineEdit(project, planTimelineMove(project, voice.id, [], 2000, a1))
		).toBe(true);
		expect(first.startTime).toBe(3000);
		expect(first.alignmentMetadata?.timeFrom).toBe(3);
		expect(subtitles.rawTranscription?.segments[0].words[0].start).toBe(3);
		expect(ambiance.startTime).toBe(0);
		expect(
			await applyTimelineEdit(project, planTimelineTrim(project, voice.id, [], 'start', 3500))
		).toBe(true);
		expect(subtitles.clips[0].startTime).toBe(3500);
		expect(await splitTimelineClips(project, [voice.id], 5000)).toBe(true);
		const [leftAudio, rightAudio] = a1.clips as AssetClip[];
		const [leftCue, rightCue, last] = subtitles.clips as SpeechClip[];
		expect([leftCue.endTime, rightCue.startTime, rightCue.endTime]).toEqual([5000, 5000, 6000]);
		expect(leftCue.audioClipId).toBe(leftAudio.id);
		expect(rightCue.audioClipId).toBe(rightAudio.id);
		expect(last.audioClipId).toBe(rightAudio.id);
		expect(leftCue.translations.fr.textPart(quote.id).text).toBe('la citation');
		expect(leftCue.translations.en.textPart(quote.id).text).toBe('the quotation');
		expect(rightCue.parts.some((part) => part.type === 'quran')).toBe(true);
		expect(subtitles.rawTranscription?.segments.map(({ clipId }) => clipId)).toEqual([
			leftCue.id,
			rightCue.id
		]);

		expect(unbindTimelineSubtitles(project, rightCue.id)).toBe(true);
		expect(leftCue.audioClipId).toBe(leftAudio.id);
		expect(rightCue.audioClipId).toBeNull();
		expect(last.audioClipId).toBeNull();
		expect(bindTimelineSubtitles(project, [rightAudio.id, rightCue.id, last.id])).toBe(true);
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		expect(rightCue.audioClipId).toBeNull();
		expect(history.redo()).toBe(true);

		const reopened = decodeProject(encodeProject(project));
		expect(
			reopened.content.timeline.getSubtitleTrack().clips.map(({ audioClipId }) => audioClipId)
		).toEqual([leftAudio.id, rightAudio.id, rightAudio.id]);
		const clipboard = copyTimelineClips(project, [rightAudio.id])!;
		const other = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
		expect(other.detail.id).toBe(project.detail.id);
		expect(pasteTimelineClips(other, clipboard, 15_000)).toBeNull();
		expect(getProjectSession(other).history.undo()).toBe(false);
		const copies = pasteTimelineClips(project, clipboard, 15_000)!;
		expect(copies).toHaveLength(3);
		expect(
			subtitles.clips
				.filter((clip) => copies.includes(clip.id))
				.map(({ audioClipId }) => audioClipId)
		).toEqual([copies[0], copies[0]]);
	});
});

it.each(['recitation', 'speech'] as const)(
	'freezes the %s multitrack scene across edits and reopening',
	(kind) => {
		const video = new AssetTrack(TrackType.Video);
		const audio = new AssetTrack(TrackType.Audio);
		const hidden = new AssetTrack(TrackType.Video);
		hidden.hidden = true;
		const source = kind === 'speech' ? new SpeechTrack() : new SubtitleTrack();
		const movie = asset(101, AssetType.Video, 8000);
		const sound = asset(102, AssetType.Audio, 8000);
		const timeline = new Timeline([source, new CustomTextTrack(), hidden, video, audio]);
		const project = new Project(
			new ProjectDetail('Scene', 'Voice', undefined, undefined, null, null, kind),
			new ProjectContent(timeline, [movie, sound])
		);
		timeline.analysisTrackId = audio.id;
		timeline.videoTrackId = video.id;
		hidden.clips = [new AssetClip(0, 4000, movie.id)];
		for (const [track, media] of [
			[video, movie],
			[audio, sound]
		] as const) {
			const left = new AssetClip(0, 2000, media.id);
			const right = new AssetClip(2000, 4000, media.id);
			right.sourceStartTime = 1000;
			track.clips = [left, right];
			track.transitions = [
				{
					...videoTransition,
					effect: track === audio ? 'cross-fade-0db' : 'cross-dissolve',
					outgoingId: left.id,
					incomingId: right.id,
					duration: 500,
					alignment: 'center'
				}
			];
		}
		const preview = nativeMedia(project, 29.97);
		expect(preview).toMatchObject({
			fps: 30000,
			fpsDenominator: 1001,
			videos: [
				{ start: 0, end: 2 },
				{ start: 2, end: 4, offset: 1 }
			],
			transitions: [{ startMs: 1750, endMs: 2250, effect: 'cross-dissolve' }],
			audios: [
				{ start: 0, end: 2.25, audioTransitions: [{ incoming: false }] },
				{ start: 1.75, end: 4, offset: 0.75, audioTransitions: [{ incoming: true }] }
			]
		});
		const snapshot = JSON.stringify(encodeProject(project));
		const { history } = getProjectSession(project);
		history.track('hide video', () => {
			video.hidden = true;
		});
		expect(nativeMedia(project).transitions).toEqual([]);
		const reopened = decodeProject(JSON.parse(snapshot));
		expect(reopened.kind).toBe(kind);
		expect(reopened.content.timeline).toMatchObject({
			analysisTrackId: audio.id,
			videoTrackId: video.id
		});
		expect(nativeMedia(reopened, 29.97)).toEqual(preview);
		expect(history.undo()).toBe(true);
		expect(nativeMedia(project, 29.97)).toEqual(preview);
	}
);

describe('editor transitions', () => {
	it('keeps projected cuts independent of insertion order, hover and muted lanes', () => {
		const { project, v1, a1, movie, sound } = fixture();
		for (const [track, media] of [
			[v1, movie],
			[a1, sound]
		] as const) {
			track.clips = [0, 1000, 2000, 3000].map((start) => {
				const clip = new AssetClip(start, start + 1000, media.id);
				clip.sourceStartTime = 2000;
				return clip;
			});
			track.transitions = transitionCuts(project, track)
				.reverse()
				.map(({ outgoingId, incomingId }) => ({
					...videoTransition,
					effect: track === v1 ? 'cross-dissolve' : 'cross-fade-0db',
					outgoingId,
					incomingId,
					duration: 600,
					alignment: 'center'
				}));
		}
		const base = nativeMedia(project);
		expect(base.transitions.map(({ startMs }) => startMs)).toEqual([2700, 1700, 700]);
		expect(base.audios[1]).toMatchObject({
			audioTransitions: [
				{ startMs: 1700, incoming: false },
				{ startMs: 700, incoming: true }
			]
		});
		const hover = nativeMedia(project, 30, {
			trackId: v1.id,
			transition: { ...v1.transitions[1], duration: 3000 }
		});
		expect(hover.transitions.at(-1)).toMatchObject({ startMs: 1300, endMs: 2700 });
		expect(nativeMedia(project)).toEqual(base);
		v1.hidden = true;
		a1.hidden = true;
		expect(nativeMedia(project)).toMatchObject({ transitions: [], audios: [], videos: [] });
	});

	it('respects a distant transition extending past a trimmed intermediate clip', () => {
		const { project, v1, movie } = fixture();
		v1.clips = [0, 1000, 2000, 3000].map((start) => {
			const clip = new AssetClip(start, start + 1000, movie.id);
			clip.sourceStartTime = 2000;
			return clip;
		});
		const [first, middle, last] = transitionCuts(project, v1);
		v1.transitions = [
			{ ...videoTransition, ...first, alignment: 'start', duration: 1750 },
			{ ...videoTransition, ...middle, alignment: 'center', duration: 100 },
			{ ...videoTransition, ...last, alignment: 'center', duration: 800 }
		];
		expect(planTransition(project, v1, last, videoTransition, 800, 'center')).toMatchObject({
			start: 2750,
			end: 3250,
			maximum: 500
		});
		expect(nativeMedia(project).transitions.at(-1)).toMatchObject({ startMs: 2750, endMs: 3250 });
	});

	it('requires the two clips of a transition to touch', () => {
		const { project, v1, movie } = fixture();
		v1.clips = [new AssetClip(0, 1000, movie.id), new AssetClip(1001, 1501, movie.id)];
		expect(transitionCuts(project, v1)).toEqual([]);
	});

	it('rejects a crossfade when explicit media metadata has no audio stream', () => {
		const { project, a1, movie } = fixture();
		movie.metadata.timelineStreams = [{ type: 'video', startMs: 0, durationMs: 8_000 }];
		const outgoing = new AssetClip(0, 1_000, movie.id);
		const incoming = new AssetClip(1_000, 2_000, movie.id);
		incoming.sourceStartTime = 2_000;
		a1.clips = [outgoing, incoming];
		const [cut] = transitionCuts(project, a1);
		const look = { ...videoTransition, effect: 'cross-fade-0db' } as const;
		expect(planTransition(project, a1, cut, look, 2_000, 'center', true)).toBeUndefined();
	});

	it('uses real source handles and only falls back when the requested alignment cannot fit', () => {
		const { project, v1, movie } = fixture();
		const left = new AssetClip(0, 4_000, movie.id);
		const right = new AssetClip(4_000, 6_000, movie.id);
		v1.clips = [left, right];
		const [cut] = transitionCuts(project, v1);

		expect(planTransition(project, v1, cut, videoTransition, 2_000, 'center')).toBeUndefined();
		expect(planTransition(project, v1, cut, videoTransition, 3_000, 'center', true)).toMatchObject({
			start: 4_000,
			end: 6_000,
			maximum: 2_000,
			transition: { alignment: 'start', duration: 2_000 }
		});

		left.sourceStartTime = 4_000;
		expect(
			planTransition(project, v1, cut, videoTransition, 2_000, 'center', true)
		).toBeUndefined();
	});

	it('preserves clip timing and projects one audio envelope per side of a cut', () => {
		const { project, a1, sound } = fixture();
		const outgoing = new AssetClip(0, 3_000, sound.id);
		const incoming = new AssetClip(3_000, 5_000, sound.id);
		incoming.sourceStartTime = 2_000;
		a1.clips = [outgoing, incoming];
		const [cut] = transitionCuts(project, a1);
		const look = { ...videoTransition, effect: 'cross-fade-0db' } as const;
		const plan = planTransition(project, a1, cut, look, 2_000, 'center')!;
		expect(setTransition(project, a1, plan.transition)).toBe(true);
		expect(nativeMedia(project).audios).toMatchObject([
			{
				start: 0,
				end: 4,
				offset: 0,
				editStart: 0,
				editEnd: 3,
				audioTransitions: [{ startMs: 2000, endMs: 4000, incoming: false }]
			},
			{
				start: 2,
				end: 5,
				offset: 1,
				editStart: 3,
				editEnd: 5,
				audioTransitions: [{ startMs: 2000, endMs: 4000, incoming: true }]
			}
		]);
		expect([outgoing.endTime, incoming.startTime]).toEqual([3_000, 3_000]);
		expect(
			decodeProject(encodeProject(project)).content.timeline.tracks.find(({ id }) => id === a1.id)
				?.transitions
		).toEqual([plan.transition]);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(a1.transitions).toHaveLength(0);
		expect(getProjectSession(project).history.redo()).toBe(true);
		expect(a1.transitions).toHaveLength(1);
	});

	it('moves and duplicates only a complete pair and keeps a hover preview out of history', async () => {
		const { project, v1, v2 } = fixture();
		const still = asset(103, AssetType.Image, 0);
		project.content.assets.push(still);
		const outgoing = new AssetClip(0, 3_000, still.id);
		const incoming = new AssetClip(3_000, 6_000, still.id);
		incoming.adjustments = { fadeIn: 500, fadeInCurve: 100 };
		v1.clips = [outgoing, incoming];
		const [cut] = transitionCuts(project, v1);
		const preview = planTransition(project, v1, cut, videoTransition, 2_000, 'center')!;
		const projected = nativeMedia(project, 30, { trackId: v1.id, transition: preview.transition });
		expect(projected.transitions).toMatchObject([{ startMs: 2_000, endMs: 4_000 }]);
		expect(nativeMedia(project).transitions).toEqual([]);
		expect(projected.videos.find((c) => c.id === incoming.id)?.appearance).toMatchObject(
			incoming.adjustments
		);

		expect(
			setTransition(project, v1, {
				...preview.transition,
				...{ name: 'Temporary preset description' }
			})
		).toBe(true);
		expect(v1.transitions[0]).toEqual(preview.transition);
		const { history } = getProjectSession(project);
		const revision = history.revision;
		expect(setTransition(project, v1, preview.transition)).toBe(true);
		expect(history.revision).toBe(revision);

		const ids = [outgoing.id, incoming.id];
		const move = planTimelineMove(project, outgoing.id, ids, 4_000, v2)!;
		const draft = projectedTransitions(move);
		expect(draft.get(v1)).toEqual([]);
		expect(draft.get(v2)).toEqual([{ ...cut, time: 7_000, item: preview.transition }]);
		const horizontal = planTimelineMove(project, outgoing.id, ids, 2_000)!;
		expect(projectedTransitions(horizontal).get(v1)).toMatchObject([{ time: 5_000 }]);
		const single = planTimelineMove(project, incoming.id, [incoming.id], 8_000)!;
		expect(projectedTransitions(single).get(v1)).toEqual([]);
		expect(v1.transitions).toEqual([preview.transition]);
		expect(history.revision).toBe(revision);
		expect(await applyTimelineEdit(project, move)).toBe(true);
		expect(v1.transitions).toHaveLength(0);
		expect(v2.transitions).toEqual([preview.transition]);
		expect(nativeMedia(project).transitions).toMatchObject([{ startMs: 6_000, endMs: 8_000 }]);
		const [copyOut, copyIn] = duplicateTimelineClips(project, ids, 12_000)!;
		expect(v2.transitions).toMatchObject([
			{ outgoingId: outgoing.id, incomingId: incoming.id },
			{ outgoingId: copyOut, incomingId: copyIn }
		]);
		expect(history.undo()).toBe(true);
		expect(v2.transitions).toEqual([preview.transition]);
		expect(history.undo()).toBe(true);
		expect(v2.transitions).toHaveLength(0);
		expect(v1.transitions).toEqual([preview.transition]);
	});

	it('rejects invalid V4 transitions and accepts projects without transitions', () => {
		const { project, v1, movie } = fixture();
		const outgoing = new AssetClip(0, 3_000, movie.id);
		const incoming = new AssetClip(3_000, 6_000, movie.id);
		v1.clips = [outgoing, incoming];
		const file = encodeProject(project);
		const track = file.content.timeline.tracks.find(({ id }) => id === v1.id)!;
		expect(track.transitions).toBeUndefined();
		expect(
			decodeProject(file).content.timeline.tracks.find(({ id }) => id === v1.id)?.transitions
		).toEqual([]);
		track.transitions = [
			{
				...videoTransition,
				outgoingId: incoming.id,
				incomingId: outgoing.id,
				duration: 2_000,
				alignment: 'center'
			}
		];
		expect(() => decodeProject(file)).toThrow('Invalid transition cut');
	});

	it('caps neighboring transitions and reconciles the surviving cut on split and delete', async () => {
		const { project, v1, movie } = fixture();
		const first = new AssetClip(0, 2_000, movie.id);
		const middle = new AssetClip(2_000, 3_000, movie.id);
		const last = new AssetClip(3_000, 5_000, movie.id);
		middle.sourceStartTime = 2_000;
		last.sourceStartTime = 2_000;
		v1.clips = [first, middle, last];
		const [left, right] = transitionCuts(project, v1);
		expect(
			setTransition(
				project,
				v1,
				planTransition(project, v1, left, videoTransition, 1_500, 'center')!.transition
			)
		).toBe(true);
		expect(planTransition(project, v1, right, videoTransition, 2_000, 'center')).toMatchObject({
			start: 2_750,
			end: 3_250,
			maximum: 500
		});
		expect(await splitTimelineClips(project, [first.id], 1_500)).toBe(true);
		expect(v1.transitions).toMatchObject([
			{ outgoingId: v1.clips[1].id, incomingId: middle.id, duration: 1_000 }
		]);
		expect(deleteTimelineClips(project, [middle.id])).toBe(true);
		expect(v1.transitions).toHaveLength(0);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(v1.transitions).toHaveLength(1);
	});
});

it.runIf(Reflect.get(globalThis, 'process').env.QC_BENCH === '1')(
	'profiles native media projection by transition density',
	() => {
		for (const count of [10, 100, 1000]) {
			const { project, v1, movie } = fixture();
			v1.clips = Array.from({ length: count }, (_, index) => {
				const clip = new AssetClip(index * 1000, (index + 1) * 1000, movie.id);
				clip.id = index + 1;
				clip.sourceStartTime = 1000;
				return clip;
			});
			const cuts = transitionCuts(project, v1);
			for (const stride of [0, 10, 1]) {
				v1.transitions = cuts.flatMap(({ outgoingId, incomingId }, index) =>
					stride && index % stride === 0
						? [
								{
									...videoTransition,
									outgoingId,
									incomingId,
									duration: 400,
									alignment: 'center' as const
								}
							]
						: []
				);
				for (let i = 0; i < 3; i++)
					expect(nativeMedia(project).transitions).toHaveLength(v1.transitions.length);
				const samples = Array.from({ length: 20 }, () => {
					const start = performance.now();
					nativeMedia(project);
					return performance.now() - start;
				}).sort((a, b) => a - b);
				console.log({
					count,
					transitions: v1.transitions.length,
					median: (samples[9] + samples[10]) / 2,
					p95: samples[18]
				});
			}
		}
	},
	600_000
);
