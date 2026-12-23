import { durationSeconds, toMs } from '$lib/core/time';
import { requestSpeech } from '../providers/speech';
import { projectTask } from '../providers/projectTask';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { get } from 'svelte/store';

import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type exportCopy from '$lib/i18n/en/export';
import LL, { locale } from '$lib/i18n/i18n-svelte';
import type { AITranslationSettings } from '$lib/classes/settings/Settings.svelte';
import { resolveAIReasoning } from '../ai/AIReasoning';
import type { ManualAiSession } from '../ai/ManualAiSession.svelte';
import { formatTranscriptReferencesForExport } from '../speech/TranscriptReferenceService';

export type MeaningExportRange = {
	id: string;
	startTime: number;
	endTime: number;
	title: string;
	context: string;
};
/** Identifie le texte et les bornes analysés sans conserver de seconde transcription.
 * @param {Project} project Projet analysé.
 * @returns {string} Empreinte des segments de la piste.
 */
export function meaningSource(project: Project): string {
	const source = JSON.stringify(
		project.content.timeline
			.getSubtitleTrack()
			.clips.map((c) => [
				c.id,
				c.startTime,
				c.endTime,
				c instanceof SpeechClip
					? c.text
					: c instanceof SubtitleClip
						? [c.getVerseKey(), c.text]
						: ''
			])
	);
	let hash = 2166136261;
	for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
	return String(hash);
}

export type MeaningExportSegment = { id: number; start: number; end: number; text: string };
export type MeaningExportCopy = { [K in keyof typeof exportCopy.meaning]: () => string };

/** Résout les textes de l'assistant dans la langue active. @returns {MeaningExportCopy} Libellés. */
export function getMeaningExportCopy(): MeaningExportCopy {
	return get(LL).export.meaning;
}

/**
 * Valide les bornes chronologiques et la durée réelle sans accepter de timestamps inventés.
 * @param {unknown} response Réponse JSON du fournisseur ou du parcours manuel.
 * @param {readonly MeaningExportSegment[]} segments Transcript chronologique indexé.
 * @param {number} maxDuration Durée maximale en secondes, silences compris.
 * @returns {MeaningExportRange[]} Extraits complets proposés, dans l'ordre du discours.
 */
export function validateMeaningExportRanges(
	response: unknown,
	segments: readonly MeaningExportSegment[],
	maxDuration: number
): MeaningExportRange[] {
	const copy = getMeaningExportCopy();
	const ranges = (response as { ranges?: unknown } | null)?.ranges;
	if (!Array.isArray(ranges) || !Number.isFinite(maxDuration) || maxDuration <= 0)
		throw new Error(copy.invalidResponse());
	const result: MeaningExportRange[] = [];
	let previousEnd = -1;
	for (const range of ranges) {
		if (
			!range ||
			!Number.isInteger(range.from) ||
			!Number.isInteger(range.to) ||
			range.to < range.from ||
			typeof range.title !== 'string' ||
			!range.title.trim() ||
			typeof range.context !== 'string' ||
			!range.context.trim()
		)
			throw new Error(copy.invalidResponse());
		const start = segments.find((segment) => segment.id === range.from);
		const end = segments.find((segment) => segment.id === range.to);
		if (
			!start ||
			!end ||
			!Number.isFinite(start.start) ||
			!Number.isFinite(end.end) ||
			start.start < 0 ||
			start.start < previousEnd ||
			end.end <= start.start ||
			end.end - start.start > toMs(durationSeconds(maxDuration))
		)
			throw new Error(copy.invalidResponse());
		result.push({
			id: `${range.from}-${range.to}`,
			startTime: start.start,
			endTime: end.end,
			title: range.title.trim(),
			context: range.context.trim()
		});
		previousEnd = end.end;
	}
	return result;
}

/**
 * Analyse tout le discours sans le modifier et refuse les réponses devenues obsolètes.
 * @param {Project} project Projet capturé à l'ouverture de la modale.
 * @param {AITranslationSettings} providerSettings Paramètres IA au lancement.
 * @param {number} maxDuration Durée maximale d'un extrait en secondes.
 * @param {AbortSignal} signal Annulation empêchant tout résultat tardif.
 * @param {ManualAiSession} [manual] Session copier-coller facultative.
 * @param {string} [additionalPreferences=''] Consignes éditoriales facultatives.
 * @returns {Promise<{ranges: MeaningExportRange[]; assertCurrent: () => void}>} Propositions et contrôle avant application.
 */
export async function generateMeaningExportRanges(
	project: Project,
	providerSettings: AITranslationSettings,
	maxDuration: number,
	signal: AbortSignal,
	manual?: ManualAiSession,
	additionalPreferences = ''
): Promise<{ ranges: MeaningExportRange[]; assertCurrent: () => void }> {
	const copy = getMeaningExportCopy();
	if (!Number.isFinite(maxDuration) || maxDuration < 1) throw new Error(copy.invalidDuration());
	const track = getSpeechTrack(project);
	const isCurrent = projectTask(project);
	/** Refuse une réponse après édition du discours ou annulation. @returns {void} */
	function assertCurrent(): void {
		signal.throwIfAborted();
		if (!isCurrent() || getSpeechTrack(project) !== track) throw new Error(copy.sourceChanged());
	}
	assertCurrent();
	const clips = track.clips
		.filter((clip): clip is SpeechClip => clip instanceof SpeechClip && !!clip.text.trim())
		.sort((a, b) => a.startTime - b.startTime);
	const segments: MeaningExportSegment[] = [];
	for (const [index, clip] of clips.entries()) {
		signal.throwIfAborted();
		const text = await formatTranscriptReferencesForExport(clip.parts, 'Plain', false, false);
		segments.push({ id: index + 1, start: clip.startTime, end: clip.endTime, text });
	}
	if (!segments.length) throw new Error(copy.noTranscript());
	assertCurrent();
	const batch = {
		language: get(locale),
		maxDurationSeconds: maxDuration,
		additionalPreferences: additionalPreferences.trim(),
		segments
	};
	/** Valide une réponse complète avant de l'afficher. @param {unknown} value Réponse IA. @returns {MeaningExportRange[]} Extraits valides. */
	function validate(value: unknown): MeaningExportRange[] {
		assertCurrent();
		return validateMeaningExportRanges(value, segments, maxDuration);
	}
	let ranges: MeaningExportRange[];
	if (manual) {
		ranges = await manual.request('suggest_meaning_export_ranges', { batch }, validate);
	} else {
		const settings = providerSettings;
		const reasoning = resolveAIReasoning(
			settings.textAiApiEndpoint,
			settings.advancedTrimModel,
			settings.projectTranslationReasoningMode
		);
		let response: unknown;
		try {
			response = await requestSpeech(
				'suggest_meaning_export_ranges',
				{
					request: {
						apiKey: settings.openAiApiKey,
						endpoint: settings.textAiApiEndpoint,
						model: settings.advancedTrimModel,
						reasoningEffort: reasoning.effort,
						thinkingEnabled: reasoning.thinkingEnabled,
						batch
					}
				},
				{ signal, isCurrent }
			);
		} catch {
			assertCurrent();
			signal.throwIfAborted();
			throw new Error(copy.requestError());
		}
		ranges = validate(response);
	}
	assertCurrent();
	return { ranges, assertCurrent };
}
