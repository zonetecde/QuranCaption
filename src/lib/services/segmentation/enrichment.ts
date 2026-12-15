import type { Project } from '$lib/classes/project/Project';
import { invoke } from '@tauri-apps/api/core';
import type {
	RealignWindow,
	SegmentationInput,
	SegmentationResponse,
	SegmentationRiwayah,
	SegmentationSegment
} from './types';
import { getAutoSegmentationAudioInfo, getAutoSegmentationAudioClips } from './audio';
import { normalizeMfaSegments } from './parsing';
import { Quran } from '$lib/classes/quran/Quran';
import { parseVerseRef } from './verse-ref';

type AudioSource = Project | Pick<SegmentationInput, 'audioPath' | 'audioClips'>;

/**
 * Récupère les timestamps MFA pour une session cloud existante.
 *
 * @param {string} audioId Identifiant de session cloud.
 * @param {SegmentationSegment[]} segments Segments à enrichir.
 * @returns {Promise<SegmentationResponse>} Réponse MFA normalisée.
 */
export async function getSegmentationMfaTimestampsSession(
	audioId: string,
	segments: SegmentationSegment[]
): Promise<SegmentationResponse> {
	return (await invoke('get_segmentation_mfa_timestamps_session', {
		audioId,
		segments,
		granularity: 'words'
	})) as SegmentationResponse;
}

/**
 * Récupère les timestamps MFA à partir de l'audio courant du projet.
 *
 * @param {SegmentationSegment[]} segments Segments à enrichir.
 * @param {RealignWindow} [window] Fenêtre temporelle à traiter.
 * @param {number} [audioLaneIndex=0] Index de la sous-piste audio sélectionnée.
 * @param {SegmentationRiwayah} [riwayah] Lecture sélectionnée.
 * @param {AudioSource} source Projet ou sélection audio capturée.
 * @returns {Promise<SegmentationResponse>} Réponse MFA normalisée.
 */
export async function getSegmentationMfaTimestampsDirect(
	segments: SegmentationSegment[],
	window: RealignWindow | undefined,
	audioLaneIndex: number = 0,
	riwayah: SegmentationRiwayah | undefined,
	source: AudioSource
): Promise<SegmentationResponse> {
	const audio =
		'audioPath' in source
			? source
			: {
					audioPath: getAutoSegmentationAudioInfo(source, audioLaneIndex)?.filePath,
					audioClips: getAutoSegmentationAudioClips(source, audioLaneIndex).map((clip) => ({
						path: clip.filePath,
						startMs: clip.startMs,
						endMs: clip.endMs,
						sourceStartMs: clip.sourceStartMs
					}))
				};
	if (!audio.audioPath || !audio.audioClips.length) {
		throw new Error('No audio clip found in the project.');
	}
	return (await invoke('get_segmentation_mfa_timestamps_direct', {
		audioPath: audio.audioPath,
		audioClips: audio.audioClips,
		segments,
		granularity: 'words',
		riwayah,
		windowStartMs: window?.startMs,
		windowEndMs: window?.endMs
	})) as SegmentationResponse;
}

/**
 * Enrichit une réponse de segmentation avec des timestamps MFA quand ils sont absents.
 *
 * @param {SegmentationResponse} response Réponse brute ou partiellement enrichie.
 * @param {RealignWindow} [window] Fenêtre temporelle à traiter.
 * @param {number} [audioLaneIndex=0] Index de la sous-piste audio sélectionnée.
 * @param {SegmentationRiwayah} [riwayah] Lecture sélectionnée.
 * @param {AudioSource} source Projet ou sélection audio capturée.
 * @param {() => boolean} [isCurrent] Validité de la tâche en cas de réessai.
 * @returns {Promise<SegmentationResponse>} Réponse avec mots MFA si disponibles.
 */
export async function enrichSegmentationResponseWithWordTimestamps(
	response: SegmentationResponse,
	window: RealignWindow | undefined,
	audioLaneIndex: number = 0,
	riwayah: SegmentationRiwayah | undefined,
	source: AudioSource,
	isCurrent?: () => boolean
): Promise<SegmentationResponse> {
	const segments = response.segments ?? [];
	if (segments.length === 0) return response;
	if (segments.every((segment) => (segment.words?.length ?? 0) > 0)) return response;

	try {
		let mfaSource: 'session' | 'direct';
		let mfaResponse: SegmentationResponse;
		if (response.audio_id) {
			try {
				mfaSource = 'session';
				mfaResponse = await getSegmentationMfaTimestampsSession(response.audio_id, segments);
			} catch (error) {
				console.warn(
					'[AutoSegmentation] MFA session enrichment failed, falling back to direct MFA:',
					error
				);
				if (isCurrent && !isCurrent()) return response;
				mfaSource = 'direct';
				mfaResponse = await getSegmentationMfaTimestampsDirect(
					segments,
					window,
					audioLaneIndex,
					riwayah,
					source
				);
			}
		} else {
			if (isCurrent && !isCurrent()) return response;
			mfaSource = 'direct';
			mfaResponse = await getSegmentationMfaTimestampsDirect(
				segments,
				window,
				audioLaneIndex,
				riwayah,
				source
			);
		}

		const mfaSegments = normalizeMfaSegments(mfaResponse.segments ?? [], segments);
		const verseLoads = new Map<string, ReturnType<typeof Quran.getVerse>>();
		for (const segment of mfaSegments) {
			for (const word of segment.words ?? []) {
				if (word.word?.trim() && !parseVerseRef(word.word.trim())) continue;
				const ref = parseVerseRef(word.location);
				if (!ref) continue;
				const key = `${ref.surah}:${ref.verse}`;
				if (!verseLoads.has(key)) {
					verseLoads.set(
						key,
						Quran.getVerse(ref.surah, ref.verse).catch(() => undefined)
					);
				}
				const verse = await verseLoads.get(key);
				word.word = verse?.words[ref.word - 1]?.arabic ?? word.word;
			}
		}
		console.log('[AutoSegmentation] MFA timings payload:', {
			source: mfaSource,
			audioId: response.audio_id ?? mfaResponse.audio_id ?? null,
			segments: mfaSegments.map((segment) => ({
				segment: segment.segment,
				refFrom: segment.ref_from ?? null,
				refTo: segment.ref_to ?? null,
				words: (segment.words ?? []).map((word) => ({
					location: word.location,
					start: word.start,
					end: word.end,
					word: word.word ?? null
				}))
			}))
		});
		if (mfaSegments.length === 0) {
			console.warn('[AutoSegmentation] MFA enrichment returned no segments.', {
				source: mfaSource,
				audioId: response.audio_id ?? mfaResponse.audio_id ?? null
			});
			return response;
		}

		const mfaBySegment = new Map<number, SegmentationSegment>();
		for (const segment of mfaSegments) {
			if (segment.segment !== undefined) {
				mfaBySegment.set(segment.segment, segment);
			}
		}

		const enrichedResponse = {
			...response,
			audio_id: response.audio_id ?? mfaResponse.audio_id,
			segments: segments.map((segment, index) => {
				const segmentIndex = segment.segment;
				const mfaSegmentByIndex = mfaSegments[index];
				const mfaSegment =
					mfaSegmentByIndex ??
					(segmentIndex !== undefined ? mfaBySegment.get(segmentIndex) : undefined);
				if (!mfaSegment) return segment;
				return {
					...segment,
					words: mfaSegment.words ?? segment.words ?? []
				};
			})
		};

		const segmentsWithoutWords = (enrichedResponse.segments ?? [])
			.filter((segment) => (segment.words?.length ?? 0) === 0)
			.map((segment) => ({
				segment: segment.segment,
				refFrom: segment.ref_from ?? null,
				refTo: segment.ref_to ?? null
			}));
		if (segmentsWithoutWords.length > 0) {
			console.warn('[AutoSegmentation] Some segments still have no MFA word timestamps.', {
				source: mfaSource,
				segmentsWithoutWords
			});
		}

		return enrichedResponse;
	} catch (error) {
		console.warn('[AutoSegmentation] Failed to enrich segmentation with MFA timestamps:', error);
		return response;
	}
}
