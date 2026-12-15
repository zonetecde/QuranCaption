import { invoke } from '@tauri-apps/api/core';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { Duration } from '$lib/classes/timeline/Duration';
import type { Asset } from '$lib/classes/media/Asset.svelte';
import type { Project } from '$lib/classes/project/Project';
import { TrackType } from '$lib/classes/enums';
import { WaveformService } from '$lib/services/media/WaveformService.svelte';

/**
 * Re-timing audio "transparent" déclenché par l'auto-segmentation.
 *
 * Contexte : certains médias annoncent une durée (PTS) plus longue que leur
 * contenu audio réel. Les moteurs d'alignement (cloud, local, Whisper, import
 * JSON) travaillent sur l'audio décodé (temps réel du contenu),
 * tandis que la lecture/export de QC suit les PTS du conteneur. Les sous-titres
 * alignés dérivent donc progressivement. On régénère ici des PTS contigus sur
 * l'asset audio (sans toucher à la vidéo) pour que les deux horloges coïncident.
 *
 * Le travail tourne EN PARALLÈLE de la segmentation ; un point d'attente unique
 * sur la promesse de ce projet garantit qu'il est terminé avant l'application des
 * clips à la timeline.
 */

/** Écart minimal (ms) au-delà duquel on considère l'audio comme "étiré". */
const RETIME_THRESHOLD_MS = 500;

/** État réactif minimal pour l'UI (message "Preparing audio…"). */
export const audioNormalizationStatus = $state<{ active: boolean }>({ active: false });

const normalizations = new WeakMap<Asset, Promise<void>>();
let pending = 0;

/**
 * Collecte les assets audio uniques référencés par la piste audio du projet.
 *
 * @param {Project} project Projet dont les assets doivent être normalisés.
 * @param {number} [trackId] Piste utilisée pour cette analyse.
 * @returns {Asset[]} Assets audio distincts présents sur la timeline.
 */
function collectAudioAssets(project: Project, trackId?: number): Asset[] {
	const audioTrack = project.content.timeline.getMediaTrack(TrackType.Audio, trackId);

	const seen = new Set<number>();
	const assets: Asset[] = [];
	for (const clip of audioTrack.clips) {
		const assetId = (clip as { assetId?: unknown }).assetId;
		if (typeof assetId !== 'number' || seen.has(assetId)) continue;
		const asset = project.content.getAssetById(assetId);
		if (!asset?.filePath) continue;
		seen.add(assetId);
		assets.push(asset);
	}
	return assets;
}

/**
 * S'assure qu'un asset audio a des timestamps corrects, en le re-timant si besoin.
 * Idempotent : un asset déjà corrigé (`audioRetimeDone`) est ignoré.
 *
 * @param {Project} project Propriétaire de l'asset.
 * @param {Asset} asset Asset audio à vérifier.
 * @returns {Promise<void>} Fin de la vérification.
 */
async function ensureAssetRetimed(project: Project, asset: Asset): Promise<void> {
	const { history } = getProjectSession(project);
	const { filePath, mediaReloadToken, metadata } = asset;
	const md = metadata as Record<string, unknown>;
	const valid = () =>
		project.content.getAssetById(asset.id) === asset &&
		asset.filePath === filePath &&
		asset.mediaReloadToken === mediaReloadToken &&
		asset.metadata === metadata;
	try {
		if (md.audioRetimeDone || !valid()) return;
		if (typeof md.audioRetimeNeeded !== 'boolean') {
			const stretchMs = await invoke<number>('audio_timestamp_stretch_ms', { filePath });
			if (!valid()) return;
			history.ignore(() => {
				md.audioRetimeNeeded = stretchMs > RETIME_THRESHOLD_MS;
			});
		}
		if (!md.audioRetimeNeeded) return;
		await invoke('normalize_audio_timestamps', { filePath });
		WaveformService.clearCache(filePath);
		if (!valid()) return;
		// Ces indicateurs décrivent le fichier sur disque, indépendamment du montage annulable.
		history.ignore(() => {
			md.audioRetimeDone = true;
			md.audioRetimeNeeded = false;
		});
		const durationMs = await invoke<number>('get_duration', { filePath });
		if (durationMs > 0 && valid())
			history.ignore(() => {
				asset.duration = new Duration(durationMs);
			});
	} catch (error) {
		console.warn('Audio timestamp normalization failed:', error);
	}
}

/**
 * Mutualise uniquement les lectures du même média. Chaque appel attend ses propres assets.
 * @param {Project} project Projet dont la segmentation attend le recalage.
 * @param {number} [trackId] Piste utilisée pour cette analyse.
 * @returns {Promise<void>} Fin du recalage des fichiers du projet.
 */
export async function normalizeAudioForProject(project: Project, trackId?: number): Promise<void> {
	getProjectSession(project);
	const assets = collectAudioAssets(project, trackId);
	if (!assets.length) return;
	pending++;
	audioNormalizationStatus.active = true;
	try {
		for (const asset of assets) {
			let task = normalizations.get(asset);
			if (!task) {
				task = ensureAssetRetimed(project, asset).finally(() => normalizations.delete(asset));
				normalizations.set(asset, task);
			}
			await task;
		}
	} finally {
		audioNormalizationStatus.active = --pending > 0;
	}
}
