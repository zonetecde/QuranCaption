import { get } from 'svelte/store';
import type { Project } from '$lib/classes/project/Project';
import type { AITranslationSettings } from '$lib/classes/settings/Settings.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { CitationPart, TextPart } from '$lib/core/speechParts';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { applyTask } from '$lib/editor/session/taskLocks';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import LL from '$lib/i18n/i18n-svelte';
import { resolveAIReasoning } from '../ai/AIReasoning';
import { getAiBatchEnd, getAiBatchLimits } from '../ai/AiBatchSettings';
import type { ManualAiSession } from '../ai/ManualAiSession.svelte';
import { toolTask } from '../providers/projectTask';
import { requestSpeech } from '../providers/speech';

type Fragment = { clip: SpeechClip; part: TextPart | CitationPart; text: string };
const arabicLetter = /(?=\p{Script=Arabic})\p{Letter}/u;

/** @param {Project} project Discours source. @returns {Fragment[]} Portions arabes hors versets, dans l'ordre de lecture. */
export function tashkeelFragments(project: Project): Fragment[] {
	const fragments: Fragment[] = [];
	for (const clip of getSpeechTrack(project).clips) {
		if (!(clip instanceof SpeechClip)) continue;
		for (const part of clip.parts) {
			if (part.type !== 'quran' && arabicLetter.test(part.text))
				fragments.push({ clip, part, text: part.text });
		}
	}
	return fragments;
}

/**
 * @param {string} before Texte original.
 * @param {string} after Proposition de l'IA.
 * @returns {boolean} Seuls des signes de vocalisation peuvent compléter une lettre arabe.
 */
function onlyAddsTashkeel(before: string, after: string): boolean {
	const groups = /.[\u064b-\u0652\u0670]*/gsu;
	const source = before.match(groups) ?? [];
	const result = after.match(groups) ?? [];
	return (
		source.length === result.length &&
		source.every((original, i) => {
			const value = result[i];
			if (value === original) return true;
			if (!arabicLetter.test(original[0]) || original[0] !== value[0]) return false;
			const marks = value.slice(1);
			return (
				new Set(marks).size === marks.length &&
				(marks.match(/[\u064b-\u0650\u0652]/gu) ?? []).length <= 1 &&
				[...original.slice(1)].every((mark) => marks.includes(mark))
			);
		})
	);
}

/**
 * @param {Project} project Projet propriétaire.
 * @param {AITranslationSettings} settings Paramètres de l'IA texte au lancement.
 * @param {ManualAiSession} session Mode d'accès choisi dans la modale.
 * @param {AbortSignal} signal Annulation de la tâche.
 * @returns {Promise<void>} Applique les lots validés en une seule opération annulable.
 */
export async function addSpeechTashkeel(
	project: Project,
	settings: AITranslationSettings,
	session: ManualAiSession,
	signal: AbortSignal
): Promise<void> {
	const copy = get(LL).editor;
	assertTranslationsUnlocked(project);
	const fragments = tashkeelFragments(project);
	if (!fragments.length) throw new Error(copy.subtitleCorrection.noText());
	const isCurrent = toolTask(project);
	const personal = session.method === 'personal';
	if (personal && !settings.openAiApiKey.trim()) throw new Error(copy.speechToText.tashkeelKey());
	const reasoning = resolveAIReasoning(
		settings.textAiApiEndpoint,
		settings.advancedTrimModel,
		settings.projectTranslationReasoningMode
	);
	const limits = getAiBatchLimits(settings);
	const batches: Fragment[][] = [];
	for (let offset = 0; offset < fragments.length; ) {
		const end = getAiBatchEnd(fragments, offset, limits.items, limits.characters);
		batches.push(fragments.slice(offset, end));
		offset = end;
	}
	session.start();
	session.totalSteps = batches.length;
	const results: string[] = [];
	for (const entries of batches) {
		signal.throwIfAborted();
		if (!isCurrent()) throw new Error(copy.manualAi.sourceChanged());
		const subtitles = entries.map(({ text }, i) => ({ id: i + 1, text }));
		const batch = { subtitles };
		/** @param {unknown} response Lot reçu. @returns {string[]} Textes vérifiés dans l'ordre des portions. */
		function validate(response: unknown): string[] {
			const rows = (response as { subtitles?: unknown } | null)?.subtitles;
			if (
				!Array.isArray(rows) ||
				rows.length !== subtitles.length ||
				subtitles.some(
					({ id, text }, i) =>
						rows[i]?.id !== id ||
						typeof rows[i].text !== 'string' ||
						!onlyAddsTashkeel(text, rows[i].text)
				)
			)
				throw new Error(copy.speechToText.tashkeelInvalid());
			return rows.map((row) => row.text);
		}
		if (!personal) {
			const response = await session.requestNext('add_speech_tashkeel', { batch }, validate);
			if (!response) break;
			results.push(...response);
		} else {
			const response = await requestSpeech(
				'add_speech_tashkeel',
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
			).catch(() => {
				signal.throwIfAborted();
				if (!isCurrent()) throw new Error(copy.manualAi.sourceChanged());
				throw new Error(copy.subtitleCorrection.requestError());
			});
			results.push(...validate(response));
		}
	}
	await session.confirm(results);
	signal.throwIfAborted();
	assertTranslationsUnlocked(project);
	const current = tashkeelFragments(project);
	if (
		!isCurrent() ||
		current.length !== fragments.length ||
		fragments.some(
			({ clip, part, text }, i) =>
				current[i].clip !== clip || current[i].part !== part || current[i].text !== text
		)
	)
		throw new Error(copy.manualAi.sourceChanged());
	session.finish();
	const changes = new Map<TextPart | CitationPart, string>();
	const clips = new Set<SpeechClip>();
	results.forEach((value, i) => {
		const { clip, part, text } = fragments[i];
		if (value === text) return;
		changes.set(part, value);
		clips.add(clip);
	});
	if (!clips.size) return;
	applyTask(project, () =>
		getProjectSession(project).history.track(copy.speechToText.tashkeelTitle(), () => {
			for (const clip of clips) {
				// Les mots gardent leurs indices. setParts effacerait les liens de traduction mot à mot.
				clip.parts = clip.parts.map((part) =>
					part.type !== 'quran' && changes.has(part) ? { ...part, text: changes.get(part)! } : part
				);
				if (clip.alignmentMetadata) clip.alignmentMetadata.matchedText = clip.text;
			}
		})
	);
}
