import { durationMs, relativeMs, toSeconds } from '$lib/core/time';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';
import { TrackType } from '$lib/classes/enums';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Asset } from '$lib/classes/media/Asset.svelte';
import { normalizeSegmentationRiwayah, normalizeRiwayahSegmentationResponse } from './riwayah';
import { parseImportedSegmentationJson } from './parsing';
import { applySegmentationResponseToProject } from './apply-segmentation';
import { getAutoSegmentationAudioClips } from './audio';
import { padSegmentBoundaries } from './padding';
import { normalizeAudioForProject } from './audio-normalize.svelte';
import type { Project } from '$lib/classes/project/Project';
import type {
	AutoSegmentationOptions,
	AutoSegmentationResult,
	SegmentationDraft,
	SegmentationRiwayah
} from './types';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/segmentation/AutoSegmentationExecutionCoordinator';

export type PreloadData = {
	segments: unknown[];
	timeOffsetMs: number;
	padLeftMs: number;
	padRightMs: number;
};

/**
 * Applique les sous-titres préchargés depuis Quranic Universal Audio ou Listen2Quran.
 *
 * Identique au flux d'import JSON ({@link runAutoSegmentationFromImportedJson}) — même
 * parsing, même application/timeline, donc aucune logique de timing/clock réimplémentée —
 * MAIS on saute volontairement l'étape d'enrichissement MFA : le Preload embarque déjà
 * des timestamps mot à mot révisés à la main, et un appel MFA live serait lancé dès qu'un
 * segment n'a pas de mots (segments spéciaux). On consomme donc les timestamps tels quels.
 *
 * L'audio (mp3 du chapitre complet) doit déjà avoir été ajouté à la piste audio.
 *
 * @param {Project} project Document cible.
 * @param {string | unknown} payload Réponse `preload_segments` (objet ou JSON).
 * @param {ApplyPreloadOptions} options Marges de segmentation et confirmation.
 * @returns {Promise<AutoSegmentationResult | null>} Résumé du résultat ou null.
 */
/** Options du flux Preload : options de segmentation + décalage temporel optionnel. */
export type ApplyPreloadOptions = Pick<AutoSegmentationOptions, 'padLeftMs' | 'padRightMs'> & {
	/**
	 * Décalage (ms) ajouté à TOUS les timestamps de segments/mots avant application.
	 * Les timestamps Preload sont relatifs au début de la fenêtre de clip demandée
	 * (0 = `start_ms`). Quand on télécharge une fenêtre audio qui commence plus tôt
	 * (ex. depuis 0 pour garder l'isti'adha/basmala quand le verset 1 est inclus),
	 * ce décalage (`start_ms − audioStart`) réaligne les sous-titres sur l'audio.
	 */
	timeOffsetMs?: number;
	audioTrackId: number;
	audioClipId: number;
	confirmOverwrite: (count: number) => Promise<boolean>;
};

/**
 * Décale (en place) les bornes de segment `time_from`/`time_to` de `offsetMs`.
 * No-op si 0. Les timestamps de MOTS ne sont PAS touchés : ils sont relatifs au
 * début de leur segment (voir apply-segmentation `segmentStartMsRaw + word.start`),
 * donc ils suivent automatiquement le segment décalé — les décaler aussi
 * doublerait l'offset et les pousserait hors de leur clip.
 */
function shiftSegmentTimestamps(response: { segments?: unknown[] }, offsetMs: number): void {
	if (!offsetMs) return;
	const offsetS = toSeconds(relativeMs(offsetMs));
	for (const segment of (response.segments ?? []) as Array<{
		time_from?: number;
		time_to?: number;
	}>) {
		if (typeof segment.time_from === 'number') segment.time_from += offsetS;
		if (typeof segment.time_to === 'number') segment.time_to += offsetS;
	}
}

async function applyPreloadSegmentsToProjectCore(
	project: Project,
	payload: string | unknown,
	options: ApplyPreloadOptions
): Promise<AutoSegmentationResult | null> {
	const signal = editorSignal(project);
	const { history } = getProjectSession(project);
	const timeline = project.content.timeline;
	const audio = timeline.getMediaTrack(TrackType.Audio, options.audioTrackId);
	const source = audio.clips.find((clip) => clip.id === options.audioClipId);

	const audioInfo = getAutoSegmentationAudioClips(project, 0, options.audioTrackId).find(
		(clip) => clip.clipId === options.audioClipId
	);
	if (!audioInfo || !(source instanceof AssetClip)) {
		return { status: 'failed', message: 'No audio clip found in the project.' };
	}
	const { startTime, endTime, sourceStartTime, assetId } = source;
	const subtitles = timeline.getRecitationTrack();
	const before = subtitles.clips.map((clip) => ({
		clip,
		start: clip.startTime,
		end: clip.endTime
	}));
	let unchanged = history.checkpoint();
	/** @returns {boolean} Ignore les modifications sans effet sur la récitation insérée. */
	const isCurrent = (): boolean => {
		if (signal?.aborted || history.inTransaction) return false;
		if (unchanged()) return true;
		if (
			project.content.timeline !== timeline ||
			!timeline.tracks.includes(audio) ||
			!audio.clips.includes(source) ||
			source.assetId !== assetId ||
			source.startTime !== startTime ||
			source.endTime !== endTime ||
			source.sourceStartTime !== sourceStartTime ||
			timeline.getRecitationTrack() !== subtitles ||
			subtitles.clips.length !== before.length ||
			before.some(
				({ clip, start, end }, i) =>
					subtitles.clips[i] !== clip || clip.startTime !== start || clip.endTime !== end
			)
		)
			return false;
		unchanged = history.checkpoint();
		return true;
	};

	// Re-timing audio en parallèle (point d'attente : apply).
	const audioNormalizationPromise = normalizeAudioForProject(project, options.audioTrackId);

	return preparePreload(project, payload, options, audioInfo, isCurrent, audioNormalizationPromise);
}

/**
 * Produit les clips relatifs au début du média sans insérer l’audio ni demander de confirmation.
 * @param {Project} project Projet affiché.
 * @param {Asset} asset Récitation téléchargée.
 * @param {number} duration Durée du flux en millisecondes.
 * @param {AbortSignal} signal Fin du glisser-déposer.
 * @returns {Promise<SegmentationDraft['clips']>} Clips éphémères de la piste Coran.
 */
export async function previewRecitationSubtitles(
	project: Project,
	asset: Asset,
	duration: number,
	signal: AbortSignal
): Promise<SegmentationDraft['clips']> {
	const clips: SegmentationDraft['clips'] = [];
	const data = asset.metadata.recitationSubtitles as PreloadData | undefined;
	if (!data || signal.aborted || project.kind !== 'recitation') return clips;
	const source = asset.metadata.quranicUniversalAudio as { riwayah?: string } | undefined;
	const riwayah = normalizeSegmentationRiwayah(source?.riwayah);
	await preparePreload(
		project,
		{ segments: data.segments },
		data,
		{ startMs: 0, endMs: duration, riwayah },
		() => !signal.aborted,
		undefined,
		clips
	);
	return clips;
}

/**
 * Prépare les mêmes clips pour le survol et le dépôt, dans le repère de l’audio fourni.
 * @param {Project} project Projet ouvert.
 * @param {unknown} payload Segments téléchargés.
 * @param {Partial<ApplyPreloadOptions>} options Marges et décalage de la récitation.
 * @param {object} audioInfo Bornes et lecture de la piste.
 * @param {() => boolean} isCurrent Validité du geste ou de l’import.
 * @param {Promise<void>} [audioNormalizationPromise] Normalisation après dépôt.
 * @param {SegmentationDraft['clips']} [previewClips] Destination temporaire avant dépôt.
 * @returns {Promise<AutoSegmentationResult>} État de l’application au projet.
 */
async function preparePreload(
	project: Project,
	payload: unknown,
	options: Partial<ApplyPreloadOptions>,
	audioInfo: { startMs: number; endMs: number; riwayah?: SegmentationRiwayah | null },
	isCurrent: () => boolean,
	audioNormalizationPromise?: Promise<void>,
	previewClips?: SegmentationDraft['clips']
): Promise<AutoSegmentationResult> {
	try {
		const parsed = parseImportedSegmentationJson(payload);
		// Réaligne les timestamps sur la fenêtre audio réellement téléchargée.
		shiftSegmentTimestamps(parsed.response, options.timeOffsetMs ?? 0);
		padSegmentBoundaries(
			parsed.response.segments ?? [],
			options.padLeftMs ?? 0,
			options.padRightMs ?? 0,
			toSeconds(durationMs(audioInfo.endMs - audioInfo.startMs))
		);
		// Borner les marges dans le clip avant de passer au temps de la timeline.
		shiftSegmentTimestamps(parsed.response, audioInfo.startMs);
		return await applySegmentationResponseToProject({
			response: await normalizeRiwayahSegmentationResponse(parsed.response, audioInfo.riwayah),
			cloudGpuFallbackToCpu: false,
			requestedMode: 'api',
			effectiveMode: 'api',
			segmentationSource: 'import',
			includeWbwTimestamps: (parsed.response.segments ?? []).some(
				(segment) => (segment.words?.length ?? 0) > 0
			),
			modelName: null,
			device: null,
			riwayah: audioInfo.riwayah ?? null,
			applyReading: true,
			project,
			isCurrent,
			audioNormalizationPromise,
			audioTrackId: options.audioTrackId,
			audioClipIds: options.audioClipId === undefined ? [] : [options.audioClipId],
			confirmAudioOverlap: options.confirmOverwrite,
			previewClips
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { status: 'failed', message };
	}
}

/**
 * Applique un payload Preload au projet ouvert sous le verrou global de segmentation.
 * @param {Project} project Document cible.
 * @param {string | unknown} payload Réponse Preload brute.
 * @param {ApplyPreloadOptions} options Marges de segmentation et confirmation.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de l'application.
 */
export async function applyPreloadSegmentsToProject(
	project: Project,
	payload: string | unknown,
	options: ApplyPreloadOptions
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) return { status: 'failed', message: getAutoSegmentationBusyMessage() };
	try {
		return await applyPreloadSegmentsToProjectCore(project, payload, options);
	} finally {
		release();
	}
}
