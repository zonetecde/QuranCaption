import { sourceMs, timelineMs, toMs, toSeconds, durationMs } from '$lib/core/time';
import { capabilities } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import type { Project } from '$lib/classes/project/Project';
import { TrackType } from '$lib/classes/enums';
import type {
	AutoSegmentationAudioClip,
	AutoSegmentationAudioInfo,
	LocalSegmentationStatus,
	SegmentationMode
} from './types';
import { normalizeSegmentationRiwayah } from './riwayah';
import { getTimelineClipLayout } from '$lib/core/timelineClipLayout';

/**
 * Retourne le nombre de sous-pistes audio déduites des chevauchements du projet.
 * @param {Project | null} project Projet à analyser.
 * @param {number} [trackId] Piste à analyser en présence de plusieurs pistes audio.
 * @returns {number} Nombre de sous-pistes audio.
 */
export function getAutoSegmentationAudioLaneCount(
	project: Project | null,
	trackId?: number
): number {
	if (!project) return 0;
	const audioTrack = project.content.timeline.getMediaTrack(TrackType.Audio, trackId);
	return getTimelineClipLayout(
		audioTrack.clips,
		(clip) => clip.startTime,
		(clip) => clip.endTime
	).laneCount;
}

/**
 * Extrait les clips audio présents sur la timeline du projet.
 *
 * @param {Project | null} project Projet à analyser.
 * @param {number} [laneIndex=0] Index de la sous-piste audio sélectionnée.
 * @param {number} [trackId] Piste audio, distincte du rang de chevauchement.
 * @returns {AutoSegmentationAudioClip[]} Liste des clips audio de la sous-piste, triés par temps de début.
 */
export function getAutoSegmentationAudioClips(
	project: Project | null,
	laneIndex: number = 0,
	trackId?: number
): AutoSegmentationAudioClip[] {
	if (!project) return [];
	const audioTrack = project.content.timeline.getMediaTrack(TrackType.Audio, trackId);
	const laneClips = getTimelineClipLayout(
		audioTrack.clips,
		(clip) => clip.startTime,
		(clip) => clip.endTime
	).clips.filter((positionedClip) => positionedClip.laneIndex === laneIndex);

	const clips: AutoSegmentationAudioClip[] = [];

	for (const { clip } of laneClips) {
		if (!clip || typeof clip !== 'object') continue;

		const assetId = (clip as { assetId?: unknown }).assetId;
		if (typeof assetId !== 'number') continue;

		const startTime = (clip as { startTime?: unknown }).startTime;
		const endTime = (clip as { endTime?: unknown }).endTime;
		if (typeof startTime !== 'number' || typeof endTime !== 'number') continue;
		const sourceStartTime = (clip as { sourceStartTime?: unknown }).sourceStartTime;

		const audioAsset = project.content.getAssetById(assetId);
		const filePath: string | undefined = audioAsset?.filePath;
		if (!filePath) continue;

		const fileName: string = filePath.split(/[/\\]/).pop() || filePath;
		const quaMetadata = audioAsset?.metadata?.quranicUniversalAudio;
		const riwayah = normalizeSegmentationRiwayah(
			typeof quaMetadata === 'object' && quaMetadata !== null && 'riwayah' in quaMetadata
				? quaMetadata.riwayah
				: null
		);
		clips.push({
			clipId: clip.id,
			filePath,
			fileName,
			startMs: Math.max(0, Math.round(toMs(timelineMs(startTime)))),
			endMs: Math.max(0, Math.round(toMs(timelineMs(endTime)))),
			sourceStartMs:
				typeof sourceStartTime === 'number'
					? Math.max(0, Math.round(toMs(sourceMs(sourceStartTime))))
					: 0,
			...(riwayah ? { riwayah } : {})
		});
	}

	return clips.sort((a, b) => a.startMs - b.startMs);
}

/**
 * Récupère les informations du premier clip audio du projet.
 *
 * @param {Project | null} project Projet à analyser.
 * @param {number} [laneIndex=0] Index de la sous-piste audio sélectionnée.
 * @param {number} [trackId] Piste audio, distincte du rang de chevauchement.
 * @returns {AutoSegmentationAudioInfo | null} Infos du premier clip, ou null si aucun clip audio.
 */
export function getAutoSegmentationAudioInfo(
	project: Project | null,
	laneIndex: number = 0,
	trackId?: number
): AutoSegmentationAudioInfo | null {
	const clips = getAutoSegmentationAudioClips(project, laneIndex, trackId);
	if (clips.length === 0) return null;

	const first = clips[0];
	const riwayah = clips.every((clip) => clip.riwayah === first.riwayah) ? first.riwayah : undefined;
	return {
		filePath: first.filePath,
		fileName: first.fileName,
		clipCount: clips.length,
		...(riwayah ? { riwayah } : {})
	};
}

/**
 * Calcule la durée totale des clips audio en secondes.
 *
 * @param {Project | null} project Projet à analyser.
 * @param {number} [laneIndex=0] Index de la sous-piste audio sélectionnée.
 * @param {number} [trackId] Piste audio, distincte du rang de chevauchement.
 * @returns {number} Durée audio totale en secondes.
 */
export function getAutoSegmentationAudioDurationS(
	project: Project | null,
	laneIndex: number = 0,
	trackId?: number
): number {
	const clips = getAutoSegmentationAudioClips(project, laneIndex, trackId);
	if (clips.length === 0) return 0;
	const totalMs = clips.reduce((sum, clip) => sum + Math.max(0, clip.endMs - clip.startMs), 0);
	return toSeconds(durationMs(totalMs));
}

/**
 * Vérifie si la segmentation locale est disponible et prête.
 *
 * @param {string} [hfToken] Token Hugging Face optionnel.
 * @returns {Promise<LocalSegmentationStatus>} Statut détaillé des moteurs locaux.
 */
export async function checkLocalSegmentationStatus(
	hfToken?: string
): Promise<LocalSegmentationStatus> {
	try {
		const result = await invoke('check_local_segmentation_ready', {
			hfToken: hfToken && hfToken.trim().length > 0 ? hfToken : undefined
		});
		return result as LocalSegmentationStatus;
	} catch (error) {
		console.error('Failed to check local segmentation status:', error);
		return {
			ready: false,
			pythonInstalled: false,
			packagesInstalled: false,
			message: 'Failed to check local segmentation status',
			engines: {
				legacy: {
					ready: false,
					venvExists: false,
					packagesInstalled: false,
					usable: false,
					message: 'Status check failed'
				},
				multi: {
					ready: false,
					venvExists: false,
					packagesInstalled: false,
					usable: false,
					tokenRequired: true,
					tokenProvided: false,
					message: 'Status check failed'
				}
			}
		};
	}
}

/**
 * Installe les dépendances pour la segmentation locale.
 *
 * @param {'legacy' | 'multi' | 'quran_word_timing'} engine Moteur cible.
 * @param {string} [hfToken] Token Hugging Face optionnel.
 * @returns {Promise<void>}
 */
export async function installLocalSegmentationDeps(
	engine: 'legacy' | 'multi' | 'quran_word_timing',
	hfToken?: string
): Promise<void> {
	try {
		await invoke('install_local_segmentation_deps', {
			engine,
			hfToken: hfToken && hfToken.trim().length > 0 ? hfToken : undefined
		});
	} catch (error) {
		console.error('Failed to install local segmentation deps:', error);
		throw error;
	}
}

/**
 * Récupère le mode de segmentation préféré.
 * Retourne 'local' si prêt, sinon 'api'.
 *
 * @returns {Promise<SegmentationMode>} Mode de segmentation préféré.
 */
export async function getPreferredSegmentationMode(): Promise<SegmentationMode> {
	if (!capabilities.localSegmentation) return 'api';
	const status = await checkLocalSegmentationStatus();
	return status.ready ? 'local' : 'api';
}
