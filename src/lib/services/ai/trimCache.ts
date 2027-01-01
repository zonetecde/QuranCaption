import type { Edition } from '$lib/classes/translations/Edition';
import {
	sliceTranslationTrimUnits,
	trimComparisonKey,
	type VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { comparableRange, rangeProblems } from '$lib/editor/translations/coverage';
import type {
	AdvancedTrimBatch,
	AdvancedTrimVerseCandidate,
	AdvancedTrimValidationSuccess
} from './AdvancedAITrimming';
import { consentKey, installation } from './community';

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
	return trimPassage(edition, v);
}

/** @param {Edition} edition Édition publique. @param {AdvancedTrimVerseCandidate} v Occurrence locale.
 * @param {AdvancedTrimVerseCandidate['segments']} segments Extraits demandés. @returns {object} Référence sans données du projet. */
export function trimPassage(
	edition: Edition,
	v: AdvancedTrimVerseCandidate,
	segments = v.segments
) {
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
		parts: segments.map((s) => ({
			start: s.subtitle.startWordIndex,
			end: s.subtitle.endWordIndex,
			arabic: s.arabic
		}))
	};
}

/** @param {object} data Charge validée. @param {AbortSignal} [signal] Arrêt. @param {boolean} standalone Consultation indépendante de l’IA.
 * @param {string} route Opération du cache. @returns {Promise<unknown>} Un cache indisponible ne bloque pas la demande. */
export async function cache(
	data: object,
	signal?: AbortSignal,
	standalone = false,
	route: 'lookup' | 'contribute' | 'segments' = 'lookup'
): Promise<unknown> {
	if (!standalone && !localStorage.getItem(consentKey)) return;
	try {
		const response = await fetch('https://api.qurancaption.com/community/trim/' + route, {
			method: 'POST',
			headers: { Authorization: 'Bearer ' + installation(), 'Content-Type': 'application/json' },
			body: JSON.stringify({
				consent: true,
				...data
			}),
			signal: signal
				? AbortSignal.any([signal, AbortSignal.timeout(6000)])
				: AbortSignal.timeout(6000)
		});
		if (!response.ok) throw new Error('Community splits unavailable');
		return await response.json();
	} catch (error) {
		if (standalone) throw error;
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
			{ reportable: true, verses: group.map((v) => trimIdentity(edition, v)) },
			signal,
			standalone
		);
		signal.throwIfAborted();
		if (!Array.isArray(reply) || reply.length !== group.length) {
			if (standalone) throw new Error('Invalid cache response');
			continue;
		}
		group.forEach((v, i) => {
			const entry = reply[i];
			const hit = cachedTrim(v, entry?.ranges ?? entry);
			if (hit && /^[a-f0-9]{64}$/.test(entry.id) && Number.isSafeInteger(entry.updated)) {
				hit.publication = v.subtitles.map((s, segment) => ({
					id: entry.id,
					updated: entry.updated,
					segment,
					reported: entry.reported?.includes(segment) === true,
					start: entry.ranges[segment][0],
					end: entry.ranges[segment][1],
					arabicStart: s.startWordIndex,
					arabicEnd: s.endWordIndex
				}));
			}
			if (hit) found.set(v.index, hit);
		});
	}
	return found;
}

/** @param {Edition} edition Édition active. @param {AdvancedTrimValidationSuccess[]} results Réponses du service communautaire.
 * @param {AbortSignal} signal Annulation. @returns {Promise<void>} Lie uniquement les réponses effectivement publiées à l'identique. */
export async function linkPublishedTrims(
	edition: Edition,
	results: AdvancedTrimValidationSuccess[],
	signal: AbortSignal
) {
	const hits = await lookupTrims(edition, [{ verses: results.map((r) => r.candidate) }], signal);
	for (const r of results) {
		const match = hits.get(r.candidate.index);
		if (!match || match.result.segments.length !== r.result.segments.length) continue;
		if (
			r.result.segments.every(({ i, text, start }) => {
				const cached = match.result.segments[i];
				return (
					cached &&
					trimComparisonKey(cached.text) === trimComparisonKey(text) &&
					(start === undefined || start === cached.start)
				);
			})
		)
			r.publication = match.publication;
	}
}

/** @param {NonNullable<VerseTranslation['publication']>} ref Référence et version du segment.
 * @param {'flag' | 'edit'} kind Signalement explicite ou modification du découpage.
 * @returns {Promise<number>} Statut du signalement, sans envoyer de données du projet. */
export async function reportTrim(
	{ id, updated, segment }: NonNullable<VerseTranslation['publication']>,
	kind: 'flag' | 'edit' = 'flag'
) {
	const response = await fetch('https://api.qurancaption.com/community/trim/report', {
		method: 'POST',
		headers: { Authorization: 'Bearer ' + installation(), 'Content-Type': 'application/json' },
		body: JSON.stringify({ id, updated, segment, kind: kind === 'edit' ? kind : undefined }),
		signal: AbortSignal.timeout(10000)
	});
	return response.status;
}
