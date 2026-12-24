import { applyTask } from '$lib/editor/session/taskLocks';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import {
	wordOffsetSeconds,
	timelineMsToSeconds,
	timelineSecondsToMs,
	durationSeconds,
	toSeconds,
	toMs,
	durationBetween,
	timelineMs
} from '$lib/core/time';
import { speechText } from '$lib/core/speechParts';
import {
	type SpeechContent as Content,
	joinSpeechContent,
	splitSpeechContent,
	splitTranscriptTextAtWordBoundary
} from './transcript';
import { requestSpeech } from '../providers/speech';
import { toolTask } from '../providers/projectTask';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { AITranslationSettings } from '$lib/classes/settings/Settings.svelte';
import { resolveAIReasoning } from '../ai/AIReasoning';
import { getAiBatchEnd, getAiBatchLimits } from '../ai/AiBatchSettings';
import type { ManualAiSession } from '../ai/ManualAiSession.svelte';
import {
	buildSpeechSubtitles,
	extendShortSubtitlesIntoSilence,
	getSpeechToTextCopy,
	normalizeArabicSubtitlePunctuation,
	validateSpeechBoundaries
} from '../speech/SpeechToTextService';
import { buildTranscriptBandWords, type TranscriptBandWord } from '../speech/TranscriptBandService';
import {
	getTranscriptReferenceLogicalParts,
	loadReferencedVerse
} from '../speech/TranscriptReferenceService';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';

export type RearrangementPreferences = {
	maxWords: number;
	maxDuration: number;
	additionalPreferences: string;
};
export type SubtitleRearrangementPlan = {
	before: SpeechClip[];
	after: SpeechClip[];
	skipped: number;
	apply: () => { count: number; skipped: number };
};
type SpeechBlock = { type: 'speech'; id: number; words: TranscriptBandWord[] };
type TimelineEntry =
	| SpeechBlock
	| { type: 'silence' | 'protected'; start: number; end: number; text?: string };

/**
 * Prépare une réorganisation des mots existants sans modifier les sous-titres du projet.
 * @param {Project} project Projet capturé à l'ouverture du modal.
 * @param {AITranslationSettings} providerSettings Paramètres IA au lancement.
 * @param {RearrangementPreferences} preferences Limites et indications sémantiques.
 * @param {AbortSignal} signal Annulation empêchant toute application tardive.
 * @param {(progress: number) => void} onProgress Progression entre les requêtes bornées.
 * @param {ManualAiSession} [manual] Parcours copier-coller optionnel, sans fournisseur API.
 * @returns {Promise<SubtitleRearrangementPlan>} Aperçu des changements et application différée.
 */
export async function rearrangeProjectSubtitles(
	project: Project,
	providerSettings: AITranslationSettings,
	preferences: RearrangementPreferences,
	signal: AbortSignal,
	onProgress: (progress: number) => void,
	manual?: ManualAiSession
): Promise<SubtitleRearrangementPlan> {
	const copy = getSpeechToTextCopy();
	if (
		!Number.isInteger(preferences.maxWords) ||
		preferences.maxWords < 1 ||
		preferences.maxWords > 50 ||
		!Number.isFinite(preferences.maxDuration) ||
		preferences.maxDuration < 1 ||
		preferences.maxDuration > 30
	)
		throw new Error(copy.invalidLimits());
	const settings = { ...providerSettings };
	if (!manual && !settings.openAiApiKey.trim()) throw new Error(copy.rearrangeKeyRequired());
	const track = getSpeechTrack(project);
	const originals = [...track.clips].sort((a, b) => a.startTime - b.startTime);
	const isCurrent = toolTask(project);
	/**
	 * Refuse un résultat après annulation, changement de projet ou édition concurrente.
	 * @returns {void}
	 */
	function assertCurrent(): void {
		signal.throwIfAborted();
		assertTranslationsUnlocked(project);
		if (!isCurrent() || getSpeechTrack(project) !== track)
			throw new Error(copy.rearrangeSourceChanged());
	}
	assertCurrent();
	if (
		originals.some(
			(clip, i) =>
				!Number.isFinite(clip.startTime) ||
				!Number.isFinite(clip.endTime) ||
				clip.endTime <= clip.startTime ||
				clip.startTime < (originals[i - 1]?.endTime ?? 0)
		)
	)
		throw new Error(copy.rearrangeOverlap());
	const timeline: TimelineEntry[] = [];
	const retained: Clip[] = [];
	const eligible = new Map<number, SpeechClip>();
	let wordCount = 0;
	let skipped = 0;
	for (const [index, clip] of originals.entries()) {
		signal.throwIfAborted();
		if ((index + 1) % 50 === 0) {
			// Laisse l'interface répondre sans sérialiser toute la piste pour chaque clip.
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			assertCurrent();
		}
		const gapStart = originals[index - 1]?.endTime ?? 0;
		const gapEnd = clip.startTime;
		if (gapEnd - gapStart > 2) {
			timeline.push({
				type: 'silence',
				start: timelineMsToSeconds(gapStart),
				end: timelineMsToSeconds(gapEnd)
			});
		}
		let words: TranscriptBandWord[] = [];
		if (
			clip instanceof SpeechClip &&
			Object.getPrototypeOf(clip) === SpeechClip.prototype &&
			clip.alignmentMetadata?.words.length &&
			!clip.parts.some((part) => part.inlineStyleRuns?.length) &&
			!clip.isVisuallyMerged() &&
			!clip.wbwTimestampsManuallyEdited
		) {
			const timings = clip.alignmentMetadata.words;
			let parts = getTranscriptReferenceLogicalParts(clip.parts);
			for (const part of parts ?? []) {
				if (part.wordCount === null && part.quranReference)
					await loadReferencedVerse(part.quranReference.surah, part.quranReference.verse);
			}
			parts = getTranscriptReferenceLogicalParts(clip.parts);
			let cursor = 0;
			const tokens = parts
				? parts.flatMap((part) => {
						const count = part.wordCount ?? 0;
						const values =
							part.referenceType === 'quran'
								? timings.slice(cursor, cursor + count).map((word) => word.word ?? '')
								: part.text.trim().split(/\s+/u).filter(Boolean);
						cursor += count;
						return values;
					})
				: clip.text.trim().split(/\s+/u).filter(Boolean);
			if (
				!parts?.some((part) => part.wordCount === null) &&
				tokens.length === timings.length &&
				Math.abs(timelineSecondsToMs(clip.alignmentMetadata.timeFrom) - clip.startTime) <= 1 &&
				tokens.every(Boolean) &&
				timings.every(
					(word, i) =>
						Number.isFinite(word.start) &&
						Number.isFinite(word.end) &&
						word.end > word.start &&
						word.start >= 0 &&
						word.end <=
							toSeconds(durationBetween(timelineMs(clip.startTime), timelineMs(clip.endTime))) +
								0.001 &&
						word.start >= (timings[i - 1]?.end ?? 0) - 0.001 &&
						tokens[i].replace(/[\p{P}\p{S}\p{M}]/gu, '') ===
							word.word?.replace(/[\p{P}\p{S}\p{M}]/gu, '')
				)
			) {
				words = await buildTranscriptBandWords([clip]);
				if (words.length !== tokens.length) words = [];
				words = words.map((word, i) => ({
					...word,
					text: tokens[i],
					globalIndex: wordCount + i,
					endMs:
						Number.isFinite(timings[i].spokenDuration) && timings[i].spokenDuration! > 0
							? Math.min(
									word.endMs,
									word.startMs +
										Math.max(1, Math.round(toMs(durationSeconds(timings[i].spokenDuration!))))
								)
							: word.endMs
				}));
			}
		}
		if (!(clip instanceof SpeechClip) || !words.length) {
			retained.push(clip);
			skipped++;
			timeline.push({
				type: 'protected',
				start: timelineMsToSeconds(clip.startTime),
				end: timelineMsToSeconds(clip.endTime),
				text: clip instanceof SpeechClip ? clip.text : undefined
			});
			continue;
		}
		eligible.set(clip.id, clip);
		wordCount += words.length;
		for (const word of words) {
			let previous = timeline.at(-1);
			if (previous?.type === 'speech') {
				const last = previous.words[previous.words.length - 1];
				if (eligible.get(last.clipId!)?.audioClipId !== clip.audioClipId) previous = undefined;
				if (word.startMs - last.endMs >= 1000) {
					timeline.push({
						type: 'silence',
						start: timelineMsToSeconds(last.endMs),
						end: timelineMsToSeconds(word.startMs)
					});
					previous = timeline[timeline.length - 1];
				}
			}
			if (previous?.type === 'speech') previous.words.push(word);
			else
				timeline.push({
					type: 'speech',
					id: timeline.filter((entry) => entry.type === 'speech').length,
					words: [word]
				});
		}
	}
	assertCurrent();
	if (!wordCount) throw new Error(copy.rearrangeNoTimings());
	const blocks = timeline.filter((entry): entry is SpeechBlock => entry.type === 'speech');
	const output: Clip[] = [...retained];
	// Les blocs sont parcourus dans l'ordre et sans chevauchement. Chaque nouvelle
	// frontière ne découpe que le reste non consommé du sous-titre précédent.
	let remainder: Content | undefined;
	const reasoning = resolveAIReasoning(
		settings.textAiApiEndpoint,
		settings.advancedTrimModel,
		settings.projectTranslationReasoningMode
	);
	const limits = getAiBatchLimits(settings);
	let blockIndex = 0;
	let offset = 0;
	let processed = 0;
	// Une fenêtre peut finir au milieu d’un clip. Ne garder que le dernier préfixe complet.
	let safeLength = output.length;
	let safeEnd = -1;
	while (blockIndex < blocks.length) {
		assertCurrent();
		onProgress(processed / wordCount);
		const selected: SpeechBlock[] = [];
		let size = 0;
		let characters = 0;
		for (let i = blockIndex; i < blocks.length; i++) {
			const words = blocks[i].words.slice(i === blockIndex ? offset : 0);
			if (
				size &&
				(size + words.length > limits.words ||
					characters + words.reduce((sum, word) => sum + word.text.length, 0) > limits.characters)
			)
				break;
			const end = getAiBatchEnd(words, 0, limits.words, limits.characters);
			const part = words.slice(0, end);
			selected.push({ ...blocks[i], words: part });
			size += part.length;
			characters += part.reduce((sum, word) => sum + word.text.length, 0);
			if (end < words.length || size >= limits.words || characters >= limits.characters) break;
		}
		const from = timelineMsToSeconds(selected[0].words[0].startMs);
		const last = selected[selected.length - 1].words;
		const to = timelineMsToSeconds(last[last.length - 1].endMs);
		const batch = {
			preferences,
			contextBefore: blocks[blockIndex].words
				.slice(Math.max(0, offset - 25), offset)
				.map((word) => word.text)
				.join(' '),
			timeline: timeline.flatMap<unknown>((entry) => {
				if (entry.type !== 'speech') return entry.end >= from && entry.start <= to ? [entry] : [];
				const part = selected.find((item) => item.id === entry.id);
				return part
					? [
							{
								type: 'speech',
								id: part.id,
								words: part.words.map((word, i) => ({
									id: i + 1,
									text: word.text,
									start: timelineMsToSeconds(word.startMs),
									end: timelineMsToSeconds(word.endMs),
									kind: word.kind
								}))
							}
						]
					: [];
			})
		};
		/**
		 * Vérifie la couverture complète des mots avant de créer les clips.
		 * @param {unknown} response Réponse de l'IA.
		 * @returns {{id: number; ends: number[]}[]} Frontières vérifiées.
		 */
		function validate(response: unknown): { id: number; ends: number[] }[] {
			assertCurrent();
			const results = (response as { blocks?: { id: number; ends: number[] }[] } | null)?.blocks;
			if (
				!Array.isArray(results) ||
				results.length !== selected.length ||
				new Set(results.map((item) => item?.id)).size !== selected.length
			)
				throw new Error(copy.invalidBoundaries());
			for (const block of selected)
				validateSpeechBoundaries(
					results.find((result) => result?.id === block.id),
					block.words.length
				);
			return results;
		}
		let results: { id: number; ends: number[] }[];
		if (manual) {
			const response = await manual.requestNext('rearrange_subtitle_words', { batch }, validate);
			if (!response) {
				output.length = safeLength;
				for (const clip of eligible.values()) {
					if (clip.endTime <= safeEnd) continue;
					retained.push(clip);
					output.push(clip);
					skipped++;
				}
				break;
			}
			results = response;
		} else {
			let response: unknown;
			try {
				response = await requestSpeech(
					'rearrange_subtitle_words',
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
				throw new Error(copy.rearrangeProviderError());
			}
			results = validate(response);
		}
		for (const block of selected) {
			const ends = validateSpeechBoundaries(
				results.find((result) => result?.id === block.id),
				block.words.length
			);
			const segments = buildSpeechSubtitles(
				block.words.map((word) => ({
					word: word.text,
					start: timelineMsToSeconds(word.startMs),
					end: timelineMsToSeconds(word.endMs)
				})),
				ends,
				preferences.maxWords,
				preferences.maxDuration
			);
			// Une fenêtre partielle laisse sa dernière phrase comme contexte à la requête suivante.
			const partial = offset + block.words.length < blocks[blockIndex].words.length;
			let used = 0;
			for (const segment of segments) {
				if (
					partial &&
					used > 0 &&
					used + segment.words.length > Math.max(1, block.words.length - 50)
				)
					break;
				const words = block.words.slice(used, used + segment.words.length);
				used += words.length;
				const start = Math.round(timelineSecondsToMs(segment.start));
				const source = eligible.get(words[0].clipId!)!;
				const lastWord = words[words.length - 1];
				const lastSource = eligible.get(lastWord.clipId!)!;
				// Conserve la marge de fin du clip source sans étendre les coupures internes.
				const end =
					lastWord.clipWordIndex === lastSource.alignmentMetadata!.words.length - 1
						? lastSource.endTime
						: Math.round(timelineSecondsToMs(segment.end));
				const fragments: Content[] = [];
				for (let from = 0; from < words.length; ) {
					const first = words[from];
					const current = eligible.get(first.clipId!)!;
					let to = from + 1;
					while (to < words.length && words[to].clipId === first.clipId) to++;
					const total = current.alignmentMetadata!.words.length - first.clipWordIndex!;
					let fragment: Content = remainder ?? current;
					remainder = undefined;
					if (to - from < total) {
						const halves = await splitTranscriptTextAtWordBoundary(
							fragment.parts,
							to - from,
							total
						);
						if (!halves) throw new Error(copy.rearrangeNoTimings());
						[fragment, remainder] = splitSpeechContent(fragment, halves);
					}
					fragments.push(fragment);
					from = to;
				}
				if (!remainder) {
					safeLength = output.length + 1;
					safeEnd = lastSource.endTime;
				}
				const originalText = speechText(fragments.flatMap((content) => content.parts));
				const text = normalizeArabicSubtitlePunctuation(originalText);
				if (
					words.every((word) => word.clipId === source.id) &&
					source.alignmentMetadata!.words.length === words.length &&
					start === source.startTime &&
					end === source.endTime &&
					text === source.text
				) {
					output.push(source);
					continue;
				}
				const content = joinSpeechContent(fragments);
				const parts =
					text === originalText
						? content.parts
						: content.parts.map((part) =>
								part.type === 'quran' ? part : { ...part, text: part.text.replace(/\?/gu, '؟') }
							);
				const clip = new SpeechClip(start, end, parts, content.translations, true, null, {
					source: source.alignmentMetadata!.source,
					timeFrom: timelineMsToSeconds(start),
					timeTo: timelineMsToSeconds(end),
					matchedText: text,
					words: words.map((word) => ({
						...eligible.get(word.clipId!)!.alignmentMetadata!.words[word.clipWordIndex],
						word: text === originalText ? word.text : word.text.replace(/\?/gu, '؟'),
						start: wordOffsetSeconds(word.startMs, start),
						end: wordOffsetSeconds(word.endMs, start)
					}))
				});
				clip.verseNumberStyles = content.verseNumberStyles;
				clip.audioClipId = source.audioClipId;
				clip.needsReview = words.some((word) => eligible.get(word.clipId!)!.needsReview);
				clip.needsCoverageReview = words.some(
					(word) => eligible.get(word.clipId!)!.needsCoverageReview
				);
				clip.needsWbwTimestampReview = words.some(
					(word) => eligible.get(word.clipId!)!.needsWbwTimestampReview
				);
				output.push(clip);
			}
			processed += used;
			offset += used;
			if (offset === blocks[blockIndex].words.length) {
				blockIndex++;
				offset = 0;
			}
		}
	}
	assertCurrent();
	output.sort((a, b) => a.startTime - b.startTime);
	const extendedOutput = extendShortSubtitlesIntoSilence(
		output,
		new Set(
			output.filter(
				(clip): clip is SpeechClip => clip instanceof SpeechClip && !retained.includes(clip)
			)
		),
		project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
	);
	let applied = false;
	/**
	 * Applique l'aperçu dans une seule action annulable si ses sources sont toujours valides.
	 * @returns {{count: number; skipped: number}} Nombre de segments et de clips protégés.
	 */
	function apply(): { count: number; skipped: number } {
		if (applied) throw new Error(copy.rearrangeSourceChanged());
		assertCurrent();
		applyTask(project, () =>
			getProjectSession(project).history.track(copy.rearrangeTitle(), () => {
				track.clips = extendedOutput;
				if (!manual?.partial) track.completedAiSteps.rearrangement = true;
				projectChanged(project, 'clips');
				project.detail.updateVideoDetailAttributes(project.content.timeline);
			})
		);
		applied = true;
		return { count: output.filter((clip) => clip instanceof SpeechClip).length, skipped };
	}
	onProgress(1);
	return {
		before: originals.filter(
			(clip): clip is SpeechClip => clip instanceof SpeechClip && !extendedOutput.includes(clip)
		),
		after: extendedOutput.filter(
			(clip): clip is SpeechClip => clip instanceof SpeechClip && !originals.includes(clip)
		),
		skipped,
		apply
	};
}
