import type { TranscriptWordTiming } from '$lib/services/speech/transcription';

/**
 * Borne les timestamps mot par mot. Seuls les alignements automatiques sont étendus
 * du début à la fin du segment, sans silence entre les mots.
 * @param {TranscriptWordTiming[]} words Timings relatifs reçus du moteur.
 * @param {number} clipDurationSeconds Durée du clip en secondes.
 * @param {boolean} [manual] Préserve les silences saisis manuellement.
 * @returns {TranscriptWordTiming[]} Timings bornés, continus pour les alignements automatiques.
 */
export function normalizeTranscriptWordTimings(
	words: TranscriptWordTiming[],
	clipDurationSeconds: number,
	manual = false
): TranscriptWordTiming[] {
	const duration = Number.isFinite(clipDurationSeconds) ? Math.max(0, clipDurationSeconds) : 0;
	if (words.length === 0) return [];

	const sanitized = words.map((word) => {
		const rawStart = Number.isFinite(word.start) ? word.start : 0;
		const rawEnd = Number.isFinite(word.end) ? word.end : rawStart;
		const start = Math.max(0, Math.min(duration, rawStart));
		const end = Math.max(start, Math.min(duration, rawEnd));
		return { ...word, start, end };
	});

	if (manual) return sanitized;
	let sharedBoundary = 0;
	return sanitized.map((word, index) => {
		const isLastWord = index === sanitized.length - 1;
		const nextWord = sanitized[index + 1];
		const boundaryCandidate = nextWord ? nextWord.start : duration;
		const end = isLastWord
			? duration
			: Math.max(sharedBoundary, Math.min(duration, boundaryCandidate));
		const normalized = { ...word, start: sharedBoundary, end };
		sharedBoundary = end;
		return normalized;
	});
}
