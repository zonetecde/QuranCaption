import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { Quran } from '$lib/classes/quran/Quran';
import { validQuranAlignment } from '$lib/core/quran';
import { parseVerseRef } from './verse-ref';
import { invokeSegmentation } from './operation';
import type { SegmentationResponse, SegmentationSegment } from './types';
import { invalidTimings } from './quality';
import { normalizeMfaSegments } from './parsing';
/**
 * Récupère les timestamps MFA pour une session cloud existante.
 *
 * @param {string} audioId Identifiant de session cloud.
 * @param {SegmentationSegment[]} segments Segments à enrichir.
 * @param {AbortSignal} [signal] Annulation de la tâche.
 * @returns {Promise<SegmentationResponse>} Réponse MFA normalisée.
 */
export async function getSegmentationMfaTimestampsSession(
	audioId: string,
	segments: SegmentationSegment[],
	signal?: AbortSignal
): Promise<SegmentationResponse> {
	return (await invokeSegmentation('get_segmentation_mfa_timestamps_session', signal, {
		audioId,
		segments,
		granularity: 'words'
	})) as SegmentationResponse;
}

/** Complète les seuls repères défectueux dans la session QUD sans renvoyer le montage.
 * @param {SegmentationResponse} response Segments de reconnaissance ou de correction.
 * @param {AbortSignal} [signal] Annulation de la tâche.
 * @returns {Promise<SegmentationResponse>} Réponse conservée en cas d’expiration ou d’ambiguïté.
 */
export async function enrichSegmentationResponseWithWordTimestamps(
	response: SegmentationResponse,
	signal?: AbortSignal
): Promise<SegmentationResponse> {
	const segments = response.segments ?? [];
	if (response.error || !response.audio_id || !Array.isArray(segments)) return response;
	const missing = segments.filter((s) => {
		// Une occurrence sans plage valide ne doit pas faire refuser la requête entière.
		if (
			!s ||
			!Number.isFinite(s.time_from) ||
			!Number.isFinite(s.time_to) ||
			s.time_from! < 0 ||
			s.time_to! <= s.time_from! ||
			!invalidTimings(s)
		)
			return false;
		if (!s.error) return true;
		// Un minutage peut être recalculé. Une reconnaissance incertaine reste exclue.
		return (
			typeof s.error === 'string' &&
			/^word[ _-](?:timestamps?|timings?)[ _-](?:failed|error|unavailable)\.?$/i.test(
				s.error.trim()
			) &&
			validQuranAlignment(s.ref_from, s.ref_to, [])
		);
	});
	if (!missing.length) return response;
	// Les numéros de requête sont uniques, y compris pour les versets répétés.
	const sent = missing.map((s, i) => ({ ...s, segment: i + 1, words: [], error: null }));
	try {
		const result = await getSegmentationMfaTimestampsSession(response.audio_id, sent, signal);
		if (result.error) return response;
		const received = normalizeMfaSegments(
			result.segments?.filter((s) => Number.isInteger(s?.segment)),
			sent
		);
		const verseLoads = new Map<string, ReturnType<typeof Quran.getVerse>>();
		for (const segment of received) {
			signal?.throwIfAborted();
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

		const byId = new Map<number, SegmentationSegment | null>();
		for (const s of received) if (s.segment) byId.set(s.segment, byId.has(s.segment) ? null : s);
		const updates = new Map<SegmentationSegment, SegmentationSegment>();
		missing.forEach((s, i) => {
			const candidate = byId.get(i + 1);
			if (
				!candidate ||
				candidate.error ||
				candidate.ref_from !== (s.ref_from ?? '') ||
				candidate.ref_to !== (s.ref_to ?? '') ||
				candidate.time_from !== s.time_from ||
				candidate.time_to !== s.time_to ||
				invalidTimings(candidate)
			)
				return;
			updates.set(s, { ...s, error: null, words: candidate.words });
		});
		return { ...response, segments: segments.map((s) => updates.get(s) ?? s) };
	} catch (error) {
		signal?.throwIfAborted();
		AnalyticsService.diagnose('word_timing', 'response', error, {
			mode: 'cloud',
			outcome: 'partial'
		});
		return { ...response, warning: [response.warning, String(error)].filter(Boolean).join(' · ') };
	}
}
