import assert from 'node:assert/strict';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import { Project, type ProjectKind } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import { Duration } from '$lib/classes/timeline/Duration';
import { Utilities } from '$lib/core/Utilities';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip, isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { citationPart, quranPart, textPart } from '$lib/core/speechParts';
import {
	cameraDefaults,
	cameraKinds,
	environmentDefaults,
	environments
} from '$lib/core/cameraMotion';
import { insertMedia } from '$lib/editor/media/mediaInsertion';
import {
	clearSelection,
	selectAllSubtitles,
	selectSubtitle
} from '$lib/editor/selection/selection';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { animationScope, applyCombination, combinations } from '$lib/editor/styles/animations';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import type { TimelineClipboard } from '$lib/editor/timeline/timelineClipboard';
import {
	applyTimelineEdit,
	bindTimelineSubtitles,
	copyTimelineClips,
	deleteTimelineClips,
	duplicateTimelineClips,
	linkTimelineClips,
	pasteTimelineClips,
	planTimelineMove,
	planTimelineTrim,
	splitTimelineClips,
	unlinkTimelineClips
} from '$lib/editor/timeline/timelineEdits';
import { reviewTranslation } from '$lib/editor/translations/translationEdits';
import { nativeMedia } from '$lib/render/nativeProject';
import { globalState } from '$lib/runes/globalState.svelte';
import { generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import { applyManualWordTimings } from '$lib/services/segmentation/review';
import { applyCameraPreset } from '$lib/services/styles/OverlayLayerService';
import { readText } from '$lib/classes/styles/styleDocument';
import tutorial from '../fixtures/projects/1774428451900961.json';

const local = new Edition('fr', 'fr', 'Français', 'French', 'ltr', '', '', '', '');
const media = [
	'insert',
	'move',
	'trim',
	'slice',
	'duplicate',
	'delete',
	'copy',
	'cut',
	'paste',
	'pair',
	'bind',
	'remove'
];
const text = [
	'add',
	'overwrite',
	'edit',
	'split',
	'merge',
	'translate',
	'edition',
	'timing',
	'linkWords',
	'select',
	'copy',
	'paste'
];
const styles = ['title', 'style', 'key', 'camera', 'animation', 'select'];
const edits = [...media, ...text, ...styles, 'export', 'cancel', 'switch', 'marker'];
export const profiles = {
	cycle: ['marker', 'add', 'title', 'insert'],
	mixed: [...edits, 'undo', 'redo', 'reopen'],
	media: [...media, 'insert', 'image', 'audio', 'undo', 'redo', 'reopen'],
	subtitles: [...text, 'undo', 'redo', 'reopen'],
	styles: [...styles, 'trim', 'move', 'split', 'delete', 'undo', 'redo', 'reopen'],
	history: [...edits, 'undo', 'redo', 'undo', 'redo', 'undo'],
	persistence: edits.filter((op) => !['cut', 'copy', 'paste', 'select'].includes(op)),
	async: ['switch', 'cancel', 'edition', 'move', 'undo', 'redo', 'reopen', 'saveEdit', 'add']
};
export type Step = { op: string; pick: number; value: number };
export type State = { project: Project; clipboard?: TimelineClipboard };

/** @param {ProjectKind} kind Nature du document. @param {number} size Nombre de blocs initiaux.
 * @returns {Promise<Project>} Projet sans média physique ni accès aux services distants. */
export async function fixture(kind: ProjectKind, size: number): Promise<Project> {
	const project =
		kind === 'recitation' && size
			? decodeProject(tutorial)
			: new Project(
					new ProjectDetail('Simulation', 'Test', undefined, undefined, null, null, kind),
					await ProjectContent.getDefaultProjectContent(kind)
				);
	if (!size) return project;
	const { projectTranslation: catalog, timeline } = project.content;
	if (kind === 'speech') {
		await catalog.addLanguage(project, 'French', local);
		const track = getSpeechTrack(project);
		track.addTranscript('un deux trois quatre', 2400);
		track.addTranscript(
			[
				textPart('A'),
				citationPart('B C'),
				quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 })
			],
			5000,
			2400
		);
	} else {
		const first = timeline.getRecitationTrack().clips[0] as SubtitleClip;
		const name = catalog.addedTranslationEditions[0].name;
		catalog.versesTranslations[name]['1:1'] = first.translations[name].text;
	}
	for (const edition of catalog.addedTranslationEditions)
		catalog.updateProjectPercentage(project, edition);
	project.detail.updateVideoDetailAttributes(timeline);
	const ids = timeline.getSubtitleTrack().clips.map((c) => c.id);
	for (let i = 1; i < size; i++) assert.ok(duplicateTimelineClips(project, ids, i * 50000));
	return project;
}

/** @param {State} state Projet et presse-papiers de la séquence. @param {Step} step Choix déterministes.
 * @returns {Promise<void>} Fin de la commande, y compris les résultats différés. */
export async function execute(state: State, { op, pick, value }: Step): Promise<void> {
	const { project } = state;
	const { history } = getProjectSession(project);
	const { timeline, projectTranslation: catalog, videoStyle } = project.content;
	const source = timeline.getSubtitleTrack();
	const cues = source.clips.filter(isTimedSubtitle);
	const clips = timeline.tracks.flatMap((t) => t.clips);
	const assets = clips.filter((c): c is AssetClip => c instanceof AssetClip);
	const cue = cues[pick % cues.length];
	const clip = clips[pick % clips.length];
	const end = timeline.getLongestTrackDuration().ms;
	const after = source.clips.at(-1)?.endTime ?? 0;
	const at = [0, end, after, value % 15000, 100.003][value % 5];
	const style = videoStyle.getStylesOfTarget('arabic');
	const ids = cue ? [cue.id] : [];
	const selection = project.projectEditorState.stylesEditor.selectedSubtitles;
	const group =
		selection.length && selection.length <= 12 && value % 2
			? selection.map((c) => c.id)
			: clip
				? [clip.id]
				: [];
	const edition = catalog.addedTranslationEditions[pick % catalog.addedTranslationEditions.length];
	switch (op) {
		case 'saveEdit':
		case 'marker':
			history.track('marker', () => timeline.markers.push({ time: at, name: 'M' + value }));
			break;
		case 'image':
		case 'audio':
		case 'insert': {
			const asset = new Asset();
			asset.id = Utilities.randomId();
			asset.filePath =
				'fixture-' + value + (op === 'image' ? '.jpg' : op === 'audio' ? '.wav' : '.mp4');
			asset.type =
				op === 'image' ? AssetType.Image : op === 'audio' ? AssetType.Audio : AssetType.Video;
			asset.duration = new Duration(op === 'image' ? 0 : 500 + (value % 9000));
			history.track('import', () => {
				project.content.addAsset(asset);
				const streams = {
					asset,
					asVideo: op !== 'audio',
					asAudio: op === 'audio' || (op === 'insert' && !!(pick % 2))
				};
				assert.ok(
					insertMedia(project, [streams], op === 'image' && pick % 2 ? {} : { time: at })?.length
				);
			});
			break;
		}
		case 'remove':
			if (assets.length)
				project.content.removeAsset(
					project.content.getAssetById(assets[pick % assets.length].assetId)
				);
			break;
		case 'move':
			if (clip) await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], at));
			break;
		case 'trim':
			if (clip)
				await applyTimelineEdit(
					project,
					planTimelineTrim(
						project,
						clip.id,
						[],
						value % 2 ? 'start' : 'end',
						clip.startTime + [99, 100, 101, clip.duration / 2, clip.duration + 100][pick % 5]
					)
				);
			break;
		case 'slice':
			if (clip) await splitTimelineClips(project, [clip.id], clip.startTime + clip.duration / 2);
			break;
		case 'delete':
			if (clip) deleteTimelineClips(project, [clip.id]);
			break;
		case 'duplicate':
			if (clip) duplicateTimelineClips(project, group, end);
			break;
		case 'copy':
		case 'cut':
			if (clip) {
				const copied = copyTimelineClips(project, group);
				if (copied && (op === 'copy' || deleteTimelineClips(project, group)))
					state.clipboard = copied;
			}
			break;
		case 'paste':
			if (state.clipboard) pasteTimelineClips(project, state.clipboard, end);
			break;
		case 'pair':
			if (assets.length > 1) {
				const a = assets[pick % assets.length];
				if (a.linkId != null) unlinkTimelineClips(project, [a.id]);
				else linkTimelineClips(project, [a.id, assets[(pick + 1) % assets.length].id]);
			}
			break;
		case 'bind': {
			const audio = timeline.getMediaTrack(TrackType.Audio).clips[0];
			if (cue && audio) bindTimelineSubtitles(project, [audio.id, cue.id]);
			break;
		}
		case 'add':
			if (project.kind === 'speech')
				getSpeechTrack(project).addTranscript(
					[textPart('un deux'), citationPart('trois quatre')],
					after + 2000,
					after
				);
			else if (pick % 3)
				await timeline
					.getRecitationTrack()
					.addSubtitle(Quran.surahs[0].verses[0], 0, 3, 1, after + 2500, after);
			else timeline.getRecitationTrack().addPredefinedSubtitle('Amin', after + 1100, after);
			break;
		case 'overwrite':
			if (cue instanceof SubtitleClip) {
				const start = cue.startTime + (value % 2 ? cue.duration / 3 : 0);
				timeline.getRecitationTrack().addPredefinedSubtitle('Basmala', cue.endTime, start);
			}
			break;
		case 'edit':
			if (cue instanceof SpeechClip)
				getSpeechTrack(project).editTranscript(cue, [...cue.parts, textPart(' mot ' + value)]);
			if (cue instanceof SubtitleClip)
				await timeline
					.getRecitationTrack()
					.editSubtitle(cue, Quran.surahs[0].verses[0], 0, value % 4, 1);
			break;
		case 'split':
			if (cue && cue.duration >= 200)
				await source.splitSubtitle(cue.id, cue.startTime + cue.duration / 2);
			break;
		case 'merge': {
			const pair = cues.slice(pick % cues.length, (pick % cues.length) + 2);
			if (pair.length === 2 && pair.every((c) => c instanceof SpeechClip) && value % 2)
				getSpeechTrack(project).mergeSubtitlesPermanently(pair);
			else if (pair.length === 2) source.applyVisualMerge(pair, '*');
			break;
		}
		case 'timing':
			if (cue) {
				const words =
					cue instanceof SubtitleClip
						? cue.alignmentMetadata?.words
						: cue.parts.every((p) => p.type !== 'quran')
							? cue.text
									.trim()
									.split(/\s+/)
									.map((word, i) => ({ word, location: String(i) }))
							: undefined;
				if (words?.length)
					applyManualWordTimings(
						project,
						cue,
						words.map((w, i) => ({
							...w,
							start: (i * cue.duration) / words.length / 1000,
							end: ((i + 1) * cue.duration) / words.length / 1000
						}))
					);
			}
			break;
		case 'linkWords':
			if (cue) source.toggleWordLink(cue, 1);
			break;
		case 'translate':
			if (cue && edition)
				history.track('review', () => {
					const translation = cue.translations[edition.name];
					if (translation instanceof VerseTranslation) {
						translation.setTextAndClearInlineStyles('Texte ' + value);
						translation.isBruteForce = true;
					} else if (cue instanceof SpeechClip) {
						const part = cue.parts.find((p) => p.type !== 'quran');
						if (part) cue.translations[edition.name].textPart(part.id).text = 'Texte ' + value;
					}
					translation.manuallyEdited = true;
					reviewTranslation(project, cue, edition);
				});
			break;
		case 'edition':
			if (edition && (value % 2 || catalog.addedTranslationEditions.length > 1))
				catalog.removeTranslation(project, edition);
			else if (project.kind === 'speech')
				await catalog.addLanguage(project, edition?.language === 'French' ? 'English' : 'French', {
					...local,
					personal: 'blank'
				});
			else
				await catalog.addTranslationToProject(
					project,
					{ ...local, personal: 'blank' },
					{ '1:1': 'Première ligne' }
				);
			break;
		case 'select':
			if (value % 3 === 0) selectAllSubtitles(project);
			else if (cue) selectSubtitle(project, cue, !!(value % 2));
			else clearSelection(project);
			break;
		case 'title':
			history.track('text', () =>
				timeline.getCustomClipTrack()!.addCustomClip(readText({ values: {} }, true), at, at + 2000)
			);
			break;
		case 'style':
			if (cue && value % 2) style.setStyleForClips(ids, 'font-size', 30 + (value % 60));
			else style.setStyle('font-size', 30 + (value % 60));
			break;
		case 'key':
			history.track('key', () =>
				style.setKeyframe('font-size', cue?.startTime ?? at, 20 + (value % 70), ids)
			);
			break;
		case 'camera':
			history.track('camera', () =>
				applyCameraPreset(project.content, {
					environment: environmentDefaults(environments[pick % environments.length]),
					cameraMotion: [cameraDefaults(cameraKinds[value % cameraKinds.length], at)]
				})
			);
			break;
		case 'animation':
			applyCombination(
				animationScope(project, 'arabic'),
				combinations[pick % combinations.length],
				!!(value % 2)
			);
			break;
		case 'export': {
			nativeMedia(project);
			const output = generateSubtitlesJson(project);
			const { segments } = JSON.parse(output.content);
			assert.equal(output.segmentCount, cues.length);
			assert.equal(segments.length, cues.length);
			for (const [i, cue] of cues.entries()) {
				const segment = segments[i];
				assert.equal(segment.id, cue.id, 'export order');
				assert.equal(segment.startTimeMs, cue.startTime, 'export start');
				assert.equal(segment.endTimeMs, cue.endTime, 'export end');
				assert.equal(segment.arabicText, cue.text, 'export source');
				assert.deepEqual(
					Object.keys(segment.translations).sort(),
					Object.keys(cue.translations).sort(),
					'export editions'
				);
				if (cue instanceof SpeechClip)
					assert.deepEqual(segment.parts, JSON.parse(JSON.stringify(cue.parts)), 'export parts');
			}
			break;
		}
		case 'cancel':
			history.begin('drag');
			style.setStyle('font-size', 20 + (value % 90));
			history.cancel();
			break;
		case 'switch': {
			const pending = applyTimelineEdit(
				project,
				clip ? planTimelineMove(project, clip.id, [], end + 100) : null
			);
			const other = decodeProject(encodeProject(project));
			globalState.currentProject = other;
			const before = encodeProject(other);
			assert.equal(await pending, false, 'stale timeline edit');
			assert.deepEqual(encodeProject(other), before, 'other project changed');
			globalState.currentProject = project;
			break;
		}
		default:
			throw Error('Unknown command: ' + op);
	}
}
