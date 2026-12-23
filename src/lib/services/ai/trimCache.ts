import type { Edition } from '$lib/classes/translations/Edition';
import {
	sliceTranslationTrimUnits,
	type VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { comparableRange, rangeProblems } from '$lib/editor/translations/coverage';
import type {
	AdvancedTrimBatch,
	AdvancedTrimVerseCandidate,
	AdvancedTrimValidationSuccess
} from './AdvancedAITrimming';
import {
	consentKey,
	installation,
	communityResponse,
	communityContext,
	CommunityDenied
} from './community';

/** @param {Edition} edition Édition active. @param {AdvancedTrimVerseCandidate} v Occurrence entière.
 * @returns {object|null} Identité commune sans projet, minutage, texte personnel ou identifiant local. */
export function trimIdentity(edition: Edition, v: AdvancedTrimVerseCandidate) {
	if (
		edition.personal ||
		v.partialRecitation ||
		v.segments.length < 2 ||
		!v.sourceTranslation ||
		v.segments.some((s) => !s.needsAi || s.lockedRange)
	)
		return null;
	return {
		edition: {
			key: String(edition.key || edition.name),
			name: edition.name,
			language: edition.languageCode || edition.language,
			provider: edition.provider ?? '',
			version: String(edition.version ?? ''),
			notes: !!edition.includeNotes
		},
		verseKey: v.verseKey,
		source: v.sourceTranslation,
		parts: v.segments.map((s) => ({
			start: s.subtitle.startWordIndex,
			end: s.subtitle.endWordIndex,
			arabic: s.arabic
		}))
	};
}

/** @param {'lookup'|'confirm'} action Opération de cache. @param {object} data Charge validée. @param {AbortSignal} [signal] Arrêt. @param {boolean} standalone Consultation indépendante de l’IA.
 * @returns {Promise<unknown>} Un cache indisponible ne bloque pas la demande. */
async function cache(
	action: 'lookup' | 'confirm',
	data: object,
	signal?: AbortSignal,
	standalone = false
): Promise<unknown> {
	if (!standalone && !localStorage.getItem(consentKey)) return;
	try {
		const response = await fetch('https://api.qurancaption.com/community/trim/' + action, {
			method: 'POST',
			headers: { Authorization: 'Bearer ' + installation(), 'Content-Type': 'application/json' },
			body: JSON.stringify({
				consent: true,
				...data,
				context: action === 'lookup' ? await communityContext() : undefined
			}),
			signal: signal
				? AbortSignal.any([signal, AbortSignal.timeout(6000)])
				: AbortSignal.timeout(6000)
		});
		if (action === 'lookup') {
			const result = await communityResponse('tool', response);
			return result.hits ?? result;
		}
	} catch (error) {
		if (standalone || error instanceof CommunityDenied) throw error;
		signal?.throwIfAborted();
	}
}

/** @param {AdvancedTrimVerseCandidate} candidate Occurrence locale. @param {unknown} ranges Bornes provenant du serveur.
 * @returns {AdvancedTrimValidationSuccess|null} Reconstitue les textes à partir de la seule traduction locale. */
export function cachedTrim(
	candidate: AdvancedTrimVerseCandidate,
	ranges: unknown
): AdvancedTrimValidationSuccess | null {
	if (!Array.isArray(ranges) || ranges.length !== candidate.segments.length) return null;
	const { sourceTranslation: source, subtitles, wordCount } = candidate;
	const translations: VerseTranslation[] = [];
	for (const pair of ranges) {
		if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isSafeInteger)) return null;
		const [startWordIndex, endWordIndex] = pair;
		const text = sliceTranslationTrimUnits(source, startWordIndex, endWordIndex);
		const t = { startWordIndex, endWordIndex, text, isBruteForce: false } as VerseTranslation;
		if (!text || !comparableRange(t, source, wordCount)) return null;
		translations.push(t);
	}
	if (rangeProblems(subtitles, translations, wordCount).length) return null;
	return {
		fromCommunity: true,
		candidate,
		result: {
			verseKey: candidate.verseKey,
			segments: translations.map((t, i) => ({ i, start: t.startWordIndex, text: t.text }))
		}
	};
}

/** @param {Edition} edition Édition active. @param {Pick<AdvancedTrimBatch, 'verses'>[]} batches Lots sélectionnés. @param {AbortSignal} signal Annulation.
 * @param {boolean} standalone Consultation explicite du cache hors IA.
 * @returns {Promise<Map<number,AdvancedTrimValidationSuccess>>} Occurrences entièrement réutilisables. */
export async function lookupTrims(
	edition: Edition,
	batches: Pick<AdvancedTrimBatch, 'verses'>[],
	signal: AbortSignal,
	standalone = false
) {
	const found = new Map<number, AdvancedTrimValidationSuccess>();
	const eligible = batches.flatMap((b) => b.verses).filter((v) => trimIdentity(edition, v));
	for (let start = 0; start < eligible.length; start += 100) {
		const group = eligible.slice(start, start + 100);
		const reply = await cache(
			'lookup',
			{ verses: group.map((v) => trimIdentity(edition, v)) },
			signal,
			standalone
		);
		signal.throwIfAborted();
		if (!Array.isArray(reply) || reply.length !== group.length) {
			if (standalone) throw new Error('Invalid cache response');
			continue;
		}
		group.forEach((v, i) => {
			const hit = cachedTrim(v, reply[i]);
			if (hit) found.set(v.index, hit);
		});
	}
	return found;
}

/** @param {Edition} edition Édition appliquée. @param {string} id Requête Luna. @param {AdvancedTrimValidationSuccess[]} verses Résultats effectivement appliqués.
 * @returns {Promise<void>} Confirme les seuls versets passés par le post-traitement, sans envoyer de texte modifié. */
export async function confirmTrims(
	edition: Edition,
	id: string,
	verses: AdvancedTrimValidationSuccess[]
) {
	const approved: string[] = [];
	for (const { candidate, result } of verses) {
		if (!trimIdentity(edition, candidate)) continue;
		const tracks = candidate.subtitles.map((s) => s.translations[edition.name] as VerseTranslation);
		if (
			tracks.every(
				(t, i) =>
					t?.status === 'ai trimmed' &&
					t.text === result.segments[i]?.text &&
					comparableRange(t, candidate.sourceTranslation, candidate.wordCount)
			) &&
			!rangeProblems(candidate.subtitles, tracks, candidate.wordCount).length
		)
			approved.push(candidate.verseKey);
	}
	if (approved.length) await cache('confirm', { id, approved });
}
