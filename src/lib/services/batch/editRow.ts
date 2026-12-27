import {
	createDefaultBatchTranslationState,
	type Batch,
	type BatchProjectItem
} from '$lib/classes/project/Batch';
import { Edition } from '$lib/classes/translations/Edition';
import { getProjectTranslationReviewCounts } from '../translations/TranslationFetchService';
import { runNativeSegmentation } from '../segmentation/run-native';
import { runAutoSegmentationFromImportedJsonForProject } from '../segmentation/run-imported';
import {
	getBatchSegmentationReviewCounts,
	classifyBatchSegmentationStatus
} from './BatchSegmentationReview';
import {
	detectProjectReferences,
	applyReferenceAnnotations
} from '../speech/ReferenceDetectionService';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import { subdivideLongSubtitleSegments } from '../segmentation/split';
import {
	SUBDIVIDE_MAX_DURATION_DISABLED,
	SUBDIVIDE_MAX_WORDS_DISABLED
} from '../segmentation/types';
import { refreshEditions } from './batchEditions';
import Exporter from '../export/Exporter';

import { Status } from '$lib/classes/project/Status';
import { TrackType } from '$lib/classes/enums';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { layerFlags, toggleLayer } from '../styles/OverlayLayerService';
import { ProjectService } from '../project/ProjectService';
import { BatchService } from './BatchService';
import { Utilities } from '$lib/core/Utilities';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { transcribeProjectAudio } from '../speech/SpeechToTextService';
import type { Project } from '$lib/classes/project/Project';
import type Settings from '$lib/classes/settings/Settings.svelte';
import { CommunityLimit } from '../ai/community';
import { ManualAiSession } from '../ai/ManualAiSession.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

export type RowOptions = {
	community?: boolean;
	split?: { min: number; max: number; onlyStopSigns: boolean };
	value: string;
	edition: string;
	visible: boolean;
	status: number;
	reference?: Project;
	settings: Settings;
	personalId: string;
	texts?: Record<string, string>;
	json?: string;
	language: string;
};
/** @param {Batch} batch Lot propriétaire. @param {BatchProjectItem} item Projet choisi.
 * @param {string} action Commande. @param {RowOptions} options Valeurs confirmées.
 * @returns {Promise<void | number | 'missingTimings'>} Nombre de coupes ou absence de minutage pour le découpage manuel.
 */
export async function editRow(
	batch: Batch,
	item: BatchProjectItem,
	action: string,
	options: RowOptions
): Promise<void | number | 'missingTimings'> {
	const project = await ProjectService.load(item.projectId);
	const { detail, content } = project;
	if (detail.batchId !== batch.id || project.kind !== batch.kind)
		throw new Error('INVALID_BATCH_MEMBER');
	const { value, edition, visible, reference } = options;
	if (action === 'dataRows') return Exporter.exportProjectData(project);
	if (action === 'imageRows') return Exporter.exportImages(project);
	if (action === 'manualSplit') {
		const rules = options.split;
		if (
			project.kind !== 'recitation' ||
			!rules ||
			!Number.isInteger(rules.min) ||
			!Number.isInteger(rules.max) ||
			rules.min < 1 ||
			rules.min > rules.max ||
			rules.max > SUBDIVIDE_MAX_WORDS_DISABLED
		)
			throw Error('INVALID_SPLIT_LIMITS');
		const track = content.timeline.getRecitationTrack();
		if (!track.hasWordByWordTimestamps()) return 'missingTimings';
		assertTranslationsUnlocked(project);
		const cuts = await subdivideLongSubtitleSegments(
			project,
			{
				subdivideMaxWordsPerSegment: rules.max,
				subdivideMaxDurationPerSegment: SUBDIVIDE_MAX_DURATION_DISABLED + 1,
				subdivideOnlySplitAtStopSigns: rules.onlyStopSigns
			},
			{ minWordsPerSegment: rules.min }
		);
		if (!cuts) return 0;
		for (const e of content.projectTranslation.addedTranslationEditions)
			content.projectTranslation.updateProjectPercentage(project, e);
		await ProjectService.saveAndIndex(project);
		const review = getBatchSegmentationReviewCounts(project);
		item.segmentation.review = review;
		item.segmentation.status = classifyBatchSegmentationStatus(item.segmentation.status, review);
		item.segmentation.segmentsApplied = track.clips.filter(
			(clip) => clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'
		).length;
		refreshEditions(project, item);
		return cuts;
	}
	if (action === 'timingRows' || action === 'importSeg') {
		if (project.kind !== 'recitation' || content.timeline.getSubtitleTrack().clips.length)
			throw Error('EXISTING_SUBTITLES');
		const result =
			action === 'timingRows'
				? await runNativeSegmentation(project, item.media.assetId ?? undefined)
				: await runAutoSegmentationFromImportedJsonForProject(project, options.json!, {});
		if (result?.status !== 'completed')
			throw Error(result?.status === 'failed' ? result.message : 'TIMINGS_UNAVAILABLE');
		await ProjectService.saveAndIndex(project);
		const review = getBatchSegmentationReviewCounts(project);
		Object.assign(item.segmentation, {
			status: classifyBatchSegmentationStatus('not_started', review),
			review,
			segmentsApplied: result.segmentsApplied,
			progress: 100,
			completedAt: new Date(),
			startedAt: new Date()
		});
		return;
	}
	if (action === 'detectRefs') {
		const session = options.community ? new ManualAiSession('community') : undefined;
		if (session) session.batchId = crypto.randomUUID();
		session?.start();
		const plan = await detectProjectReferences(
			project,
			options.settings.aiTranslationSettings,
			{ detectQuran: true, detectCitations: true, additionalPreferences: '' },
			session?.signal ?? new AbortController().signal,
			(progress) => (item.segmentation.progress = progress * 100),
			session
		);
		session?.finish();
		if (session?.partial) throw new CommunityLimit(get(LL).editor.manualAi.quota());
		const count = applyReferenceAnnotations(
			project,
			plan,
			plan.proposals.filter((p) => p.status === 'confirmed' && p.kind !== 'none').map((p) => p.id)
		);
		if (count) {
			await ProjectService.saveAndIndex(project);
			item.segmentation.status = 'needs_review';
			item.segmentation.review.pending = count;
		}
		return;
	}
	if (action === 'emptyEdition' || action === 'importEdition') {
		const language = options.language.trim();
		if (!/\p{L}/u.test(language) || language in Object.prototype) throw Error('INVALID_LANGUAGE');
		const name = options.personalId;
		const e = new Edition(
			name,
			name,
			value.trim() || language,
			language,
			/^(ar|fa|he|ur|urd|urdu|اردو|arabic|العربية)$/i.test(language) ? 'rtl' : 'ltr',
			'',
			'',
			value,
			''
		);
		e.personal = options.texts ? 'project' : 'blank';
		const pt = content.projectTranslation;
		const added =
			project.kind === 'speech'
				? await pt.addLanguages(
						project,
						[e],
						{ [name]: options.texts ?? {} },
						new AbortController().signal
					)
				: await pt.addEditions(project, [e], { [name]: options.texts ?? {} }, false, true);
		if (!added.length) throw Error('EDITION_UNAVAILABLE');
		await ProjectService.saveAndIndex(project);
		const id = project.kind === 'speech' ? pt.getLanguageKey(language) : name;
		const state = createDefaultBatchTranslationState({
			editionName: id,
			editionAuthor: e.author,
			editionLanguage: language
		});
		state.review = getProjectTranslationReviewCounts(project, id);
		state.status =
			state.review.pending || project.kind === 'speech' ? 'needs_review' : 'auto_verified';
		item.translations[id] = state;
		return;
	}
	if (action === 'duplicateRow') return BatchService.attach(batch, item.projectId, true);
	if (action === 'transcribe') {
		const audio = content.timeline.tracks
			.filter((t) => t.type === TrackType.Audio)
			.flatMap((t) => t.clips);
		if (audio.length !== 1 || content.timeline.getSubtitleTrack().clips.length)
			throw new Error('AUDIO_OR_TRANSCRIPT_CONFLICT');
		const result = await transcribeProjectAudio(
			project,
			audio[0].id,
			{ ...options.settings.speechToTextSettings },
			new AbortController().signal,
			(_, progress) => (item.segmentation.progress = Math.round(progress * 100)),
			false,
			true
		);
		await ProjectService.saveAndIndex(project);
		Object.assign(item.segmentation, {
			status: 'auto_verified',
			progress: 100,
			segmentsApplied: result.count
		});
		return;
	}
	const history = getProjectSession(project).history;
	history.track(action, () => {
		switch (action) {
			case 'renameRows':
			case 'reciter':
			case 'personSpeech':
				if (
					!value.trim() ||
					Utilities.isPathNotSafe(value) ||
					value.length >
						(action === 'renameRows'
							? ProjectDetail.NAME_MAX_LENGTH
							: project.kind === 'speech'
								? ProjectDetail.SPEAKER_MAX_LENGTH
								: ProjectDetail.RECITER_MAX_LENGTH)
				)
					throw new Error('INVALID_NAME');
				if (action === 'renameRows') detail.name = value.trim();
				else if (detail.reciter !== value.trim()) {
					detail.reciter = value.trim();
					if (project.kind === 'recitation') detail.reciterCalligraphy = null;
				}
				break;
			case 'detachRows':
				detail.batchId = null;
				detail.batchOrder = null;
				break;
			case 'statusRows':
				detail.status = Status.getAllStatuses()[options.status];
				break;
			case 'resolutionRows': {
				const [width, height] = value.split(/[x×]/).map(Number);
				if (![width, height].every((n) => Number.isInteger(n) && n >= 2 && n <= 8192))
					throw new Error('INVALID_DIMENSIONS');
				content.videoStyle
					.getStylesOfTarget('global')
					.setStyle('video-dimension', { width, height });
				break;
			}
			case 'moveEdition':
			case 'removeEdition':
			case 'visibility':
			case 'syncEditor': {
				const editions = content.projectTranslation.addedTranslationEditions;
				if (!editions.some((e) => e.name === edition) || layerFlags(content, edition).locked)
					throw new Error('EDITION_UNAVAILABLE');
				if (action === 'removeEdition')
					content.projectTranslation.removeTranslation(
						project,
						editions.find((e) => e.name === edition)!
					);
				else if (action === 'moveEdition')
					editions.unshift(
						...editions.splice(
							editions.findIndex((e) => e.name === edition),
							1
						)
					);
				else if (action === 'visibility') {
					if (Boolean(layerFlags(content, edition).hidden) === visible)
						toggleLayer(content, edition, 'hidden');
				} else
					for (const e of editions)
						history.assign(e, 'showInTranslationsEditor', e.name === edition);
				break;
			}
			case 'syncFilters': {
				if (!reference || reference.detail.id === detail.id) return;
				const source = reference.projectEditorState.translationsEditor;
				const target = project.projectEditorState.translationsEditor;
				target.filters = { ...source.filters };
				target.searchQuery = source.searchQuery;
				target.onlyShowOverlappingSubtitles = source.onlyShowOverlappingSubtitles;
				target.rangeFilter = source.rangeFilter;
				target.editionFilter = content.projectTranslation.addedTranslationEditions.some(
					(e) => e.name === source.editionFilter
				)
					? source.editionFilter
					: '';
				break;
			}
			default:
				throw new Error('UNKNOWN_COMMAND');
		}
	});
	await ProjectService.saveAndIndex(
		project,
		!['syncEditor', 'syncFilters', 'statusRows', 'detachRows'].includes(action)
	);
	if (action === 'removeEdition') delete item.translations[edition];
	item.projectName = detail.name;
	item.reciter = detail.reciter;
	if (action === 'detachRows') {
		batch.projects = batch.projects.filter((p) => p.projectId !== item.projectId);
		batch.selectedProjectIds =
			batch.selectedProjectIds?.filter((id) => id !== item.projectId) ?? null;
	}
}
