import {
	durationBetween,
	relativeSeconds,
	relativeTo,
	sourceAt,
	sourceMs,
	timelineMs,
	timelineMsToSeconds,
	timelineSeconds,
	timelineSecondsToMs,
	toSeconds
} from '$lib/core/time';
import { textPart } from '$lib/core/speechParts';
import { requestSpeech } from './providers/speech';
import { projectTask } from './providers/projectTask';
import { getSpeechTrack } from '$lib/editor/speech';
import { get } from 'svelte/store';
import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
import { AssetClip, SilenceClip, type Clip } from '$lib/classes/Clip.svelte';
import { TrackType } from '$lib/classes/enums';
import type { Project } from '$lib/classes/Project';
import type { SpeechToTextSettings } from '$lib/classes/Settings.svelte';
import type editor from '$lib/i18n/en/editor';
import LL from '$lib/i18n/i18n-svelte';

import { getProjectSession, projectChanged } from '$lib/editor/projectSession';

const AUDIO_TOO_LARGE_ERROR = /STT_SIZE|STT_HTTP_413/u;

export type SpeechToTextCopy = {
	[K in keyof typeof editor.speechToText]: () => string;
};
export type SpeechWord = { word: string; start: number; end: number };
export type SpeechSubtitle = { text: string; start: number; end: number; words: SpeechWord[] };

/**
 * Lit le code ou le nom anglais renvoyé en détection automatique.
 * @param {unknown} response Réponse de Groq ou ElevenLabs.
 * @returns {string} Langue reconnue ou chaîne vide si elle est absente.
 */
function detectedLanguage(response: unknown): string {
	if (!response || typeof response !== 'object') return '';
	const raw = Reflect.get(response, 'language_code') ?? Reflect.get(response, 'language');
	if (typeof raw !== 'string') return '';
	const language = raw.trim().toLowerCase();
	if (/^[a-z]{2,3}$/.test(language)) return language;
	const names: Record<string, string> = {
		arabic: 'ar',
		english: 'en',
		french: 'fr',
		german: 'de',
		spanish: 'es',
		urdu: 'ur',
		indonesian: 'id',
		turkish: 'tr',
		chinese: 'zh'
	};
	return Object.hasOwn(names, language) ? names[language] : '';
}

/**
 * Résout les textes de transcription depuis la langue active.
 * @returns {SpeechToTextCopy} Textes de transcription dans la langue active.
 */
export function getSpeechToTextCopy(): SpeechToTextCopy {
	return get(LL).editor.speechToText;
}

/**
 * Normalise les réponses Groq et ElevenLabs en conservant les mots et leurs temps réels.
 * @param {unknown} response Réponse du fournisseur.
 * @param {number} offset Début de la portion dans la timeline, en secondes.
 * @param {number} duration Durée de la portion envoyée, en secondes.
 * @returns {SpeechWord[]} Mots horodatés dans la timeline.
 */
export function normalizeSpeechWords(
	response: unknown,
	offset: number,
	duration: number
): SpeechWord[] {
	const raw = (response as { words?: unknown } | null)?.words;
	if (!Array.isArray(raw)) throw new Error(getSpeechToTextCopy().invalidTimings());
	return raw
		.filter((value) => {
			if (!value || typeof value !== 'object')
				throw new Error(getSpeechToTextCopy().invalidTimings());
			return !value.type || value.type === 'word';
		})
		.flatMap((value) => {
			const word = value.word ?? value.text;
			const { start, end } = value;
			if (
				typeof word !== 'string' ||
				!word.trim() ||
				!Number.isFinite(start) ||
				!Number.isFinite(end) ||
				start < 0 ||
				end < start ||
				end > duration + 1
			) {
				throw new Error(getSpeechToTextCopy().invalidTimings());
			}
			// Dans la marge tolérée, un mot entièrement hors du lot n'a pas de plage audio.
			if (start >= duration) return [];
			return [
				{
					word: word.trim(),
					start: offset + start,
					end: offset + Math.min(duration, Math.max(start + 0.001, end))
				}
			];
		});
}

/**
 * Valide une couverture complète et ordonnée sans permettre à l'IA de modifier le texte.
 * @param {unknown} response Réponse contenant uniquement des indices de fin exclusifs.
 * @param {number} wordCount Nombre de mots fournis.
 * @returns {number[]} Frontières validées.
 */
export function validateSpeechBoundaries(response: unknown, wordCount: number): number[] {
	const ends = (response as { ends?: unknown } | null)?.ends;
	if (
		!Array.isArray(ends) ||
		!ends.length ||
		ends[ends.length - 1] !== wordCount ||
		ends.some((end, i) => !Number.isInteger(end) || end <= (ends[i - 1] ?? 0) || end > wordCount)
	) {
		throw new Error(getSpeechToTextCopy().invalidBoundaries());
	}
	return ends;
}

/**
 * Remplace les points d'interrogation latins des sous-titres entièrement en écriture arabe.
 * @param {string} text Texte final du sous-titre.
 * @returns {string} Texte avec la ponctuation arabe, ou texte original pour les autres langues.
 */
export function normalizeArabicSubtitlePunctuation(text: string): string {
	if (!text.includes('?')) return text;
	const letters = text.match(/\p{L}/gu);
	return letters?.length && letters.every((letter) => /\p{Script_Extensions=Arabic}/u.test(letter))
		? text.replace(/\?/gu, '؟')
		: text;
}

/**
 * Applique les frontières sémantiques et les limites sans couper un mot prolongé.
 * @param {SpeechWord[]} words Mots originaux horodatés.
 * @param {number[]} ends Frontières sémantiques exclusives.
 * @param {number} maxWords Nombre maximal de mots.
 * @param {number} maxDuration Durée maximale en secondes.
 * @returns {SpeechSubtitle[]} Sous-titres conservant tous les mots dans leur ordre.
 */
export function buildSpeechSubtitles(
	words: SpeechWord[],
	ends: number[],
	maxWords: number,
	maxDuration: number
): SpeechSubtitle[] {
	validateSpeechBoundaries({ ends }, words.length);
	if (
		!Number.isInteger(maxWords) ||
		maxWords < 1 ||
		!Number.isFinite(maxDuration) ||
		maxDuration <= 0
	) {
		throw new Error(getSpeechToTextCopy().invalidLimits());
	}
	const subtitles: SpeechSubtitle[] = [];
	let start = 0;
	for (const end of ends) {
		while (start < end) {
			let cut = start + 1;
			while (
				cut < end &&
				cut - start < maxWords &&
				words[cut].end - words[start].start <= maxDuration &&
				words[cut].start - words[cut - 1].end < 1.2
			)
				cut++;
			if (cut < end) {
				let bestScore = 0;
				const limit = cut;
				for (let i = start + 1; i <= limit; i++) {
					const gap = Math.max(0, (words[i]?.start ?? words[i - 1].end) - words[i - 1].end);
					const punctuation = /[.!?؟،,;؛:…]$/u.test(words[i - 1].word) ? 2 : 0;
					const score = punctuation + (gap >= 0.25 ? Math.min(1.5, gap) : 0);
					if (score > bestScore) {
						bestScore = score;
						cut = i;
					}
				}
			}
			const part = words.slice(start, cut);
			const originalText = part.map((word) => word.word).join(' ');
			const text = normalizeArabicSubtitlePunctuation(originalText);
			subtitles.push({
				text,
				start: part[0].start,
				end: part[part.length - 1].end,
				words:
					text === originalText
						? part
						: part.map((word) => ({ ...word, word: word.word.replace(/\?/gu, '؟') }))
			});
			start = cut;
		}
	}
	return subtitles;
}

/**
 * Étend les sous-titres courts dans le silence sans modifier les clips sources.
 * Répartit la durée manquante des deux côtés et reporte le manque sur le côté disponible.
 * @param {Clip[]} clips Clips de la piste, silences et voisins protégés compris.
 * @param {ReadonlySet<SpeechClip>} editable Sous-titres issus du traitement automatique.
 * @param {number} rangeEnd Fin disponible en millisecondes.
 * @returns {Clip[]} Clips étendus et silences raccourcis, dans l'ordre chronologique.
 */
export function extendShortSubtitlesIntoSilence(
	clips: Clip[],
	editable: ReadonlySet<SpeechClip>,
	rangeEnd: number
): Clip[] {
	const ordered = [...clips].sort((a, b) => a.startTime - b.startTime);
	const speech = ordered.filter((clip) => !(clip instanceof SilenceClip));
	const needs = speech.map((clip) =>
		clip instanceof SpeechClip && editable.has(clip)
			? Math.max(0, 1500 - (clip.endTime - clip.startTime))
			: 0
	);
	const requiredBefore = [...needs];
	// Réserve le silence nécessaire aux voisins suivants pour ne pas avantager le premier clip.
	for (let index = speech.length - 1; index >= 0; index--) {
		const after = Math.max(
			0,
			Math.min(speech[index + 1]?.startTime ?? rangeEnd, rangeEnd) - speech[index].endTime
		);
		requiredBefore[index] = Math.max(
			0,
			needs[index] - Math.max(0, after - (requiredBefore[index + 1] ?? 0))
		);
	}
	for (let index = 0; index < speech.length; index++) {
		const clip = speech[index];
		if (!(clip instanceof SpeechClip) || !editable.has(clip)) continue;
		const missing = needs[index];
		if (missing <= 0) continue;
		const availableBefore = Math.max(0, clip.startTime - (speech[index - 1]?.endTime ?? 0));
		let availableAfter = Math.max(
			0,
			Math.min(speech[index + 1]?.startTime ?? rangeEnd, rangeEnd) - clip.endTime
		);
		const neededAfter = Math.max(0, missing - availableBefore);
		const nextNeeds = requiredBefore[index + 1] ?? 0;
		if (nextNeeds > 0) {
			availableAfter =
				neededAfter + nextNeeds > availableAfter
					? Math.floor((availableAfter * neededAfter) / (neededAfter + nextNeeds))
					: availableAfter - nextNeeds;
		}
		const extension = Math.min(missing, availableBefore + availableAfter);
		let before = Math.min(availableBefore, Math.ceil(extension / 2));
		const after = Math.min(availableAfter, extension - before);
		before = Math.min(availableBefore, extension - after);
		if (!extension) continue;
		const extended = clip.cloneWithTimes(clip.startTime, clip.endTime);
		// L'aperçu reste détaché du projet ; son application conserve l'action undo/redo du traitement.

		extended.setStartTimeSilently(clip.startTime - before);
		extended.setEndTimeSilently(clip.endTime + after);
		speech[index] = extended;
	}
	let index = 0;
	return ordered.flatMap((clip) => {
		if (!(clip instanceof SilenceClip)) return [speech[index++]];
		const start = Math.max(clip.startTime, speech[index - 1] ? speech[index - 1].endTime + 1 : 0);
		const end = Math.min(clip.endTime, speech[index] ? speech[index].startTime - 1 : clip.endTime);
		if (end <= start) return [];
		return start === clip.startTime && end === clip.endTime
			? [clip]
			: [new SilenceClip(start, end)];
	});
}

/**
 * Traduit les erreurs réseau de transcription sans afficher de données d'authentification.
 * @param {unknown} error Erreur IPC du fournisseur.
 * @returns {Error} Message destiné à l'utilisateur.
 */
function speechRequestError(error: unknown): Error {
	const copy = getSpeechToTextCopy();
	const code = String(error);
	if (code.includes('STT_HTTP_429')) return new Error(copy.rateLimit());
	if (/STT_HTTP_40[13]/u.test(code)) return new Error(copy.invalidKey());
	if (AUDIO_TOO_LARGE_ERROR.test(code)) return new Error(copy.audioTooLarge());
	if (code.includes('STT_AUDIO')) return new Error(copy.audioError());
	if (code.includes('STT_RESPONSE')) return new Error(copy.invalidTimings());
	return new Error(copy.providerError());
}

/**
 * Attend une reprise sans bloquer l'annulation ni conserver d'écouteur après le délai.
 * @param {number} milliseconds Délai avant la prochaine tentative.
 * @param {AbortSignal} signal Annulation du traitement.
 * @returns {Promise<void>} Résolution à la fin du délai, rejet en cas d'annulation.
 */
function waitForSpeechRetry(milliseconds: number, signal: AbortSignal): Promise<void> {
	signal.throwIfAborted();
	return new Promise((resolve, reject) => {
		/** Termine immédiatement l'attente lors d'une annulation. @returns {void} */
		function abort(): void {
			clearTimeout(timer);
			reject(signal.reason);
		}
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', abort);
			resolve();
		}, milliseconds);
		signal.addEventListener('abort', abort, { once: true });
	});
}

/**
 * Transcrit un clip audio puis ajoute tous ses sous-titres dans une seule opération annulable.
 * @param {Project} project Projet propriétaire du traitement.
 * @param {number} clipId Clip audio sélectionné.
 * @param {SpeechToTextSettings} options Réglages et clés personnels copiés au lancement.
 * @param {AbortSignal} signal Annulation empêchant toute requête suivante et tout ajout tardif.
 * @param {(phase: 'transcribing' | 'waiting' | 'segmenting', progress: number) => void} onProgress Progression locale.
 * @param {boolean} overwriteExisting Autorise le remplacement de la piste après confirmation utilisateur.
 * @returns {Promise<{ count: number }>} Nombre de sous-titres ajoutés.
 */
export async function transcribeProjectAudio(
	project: Project,
	clipId: number,
	options: SpeechToTextSettings,
	signal: AbortSignal,
	onProgress: (phase: 'transcribing' | 'waiting' | 'segmenting', progress: number) => void,
	overwriteExisting = false
): Promise<{ count: number }> {
	const copy = getSpeechToTextCopy();
	const isCurrent = projectTask(project);
	const audioTrack = project.content.timeline.tracks.find(
		(track) => track.type === TrackType.Audio && track.clips.some((item) => item.id === clipId)
	);
	if (!audioTrack) throw new Error(copy.noAudio());
	const clip = audioTrack.clips.find((item) => item.id === clipId);
	const asset = clip instanceof AssetClip ? project.content.getAssetById(clip.assetId) : undefined;
	if (!(clip instanceof AssetClip) || !asset || clip.endTime <= clip.startTime)
		throw new Error(copy.noAudio());
	const source = {
		assetId: clip.assetId,
		path: asset.filePath,
		start: clip.startTime,
		end: clip.endTime,
		offset: clip.sourceStartTime
	};
	const track = getSpeechTrack(project);
	if (track.locked) throw new Error(copy.sourceChanged());
	const apiKey = options.provider === 'groq' ? options.groqApiKey : options.elevenLabsApiKey;
	if (!apiKey.trim()) throw new Error(copy.invalidKey());
	const beforePadding = options.paddingBeforeMs ?? 500;
	const afterPadding = options.paddingAfterMs ?? 500;
	if (![beforePadding, afterPadding].every((value) => Number.isSafeInteger(value) && value >= 0))
		throw new Error(copy.invalidPadding());
	if (
		!Number.isInteger(options.maxWords) ||
		options.maxWords < 1 ||
		options.maxWords > 50 ||
		!Number.isFinite(options.maxDuration) ||
		options.maxDuration < 1 ||
		options.maxDuration > 30
	)
		throw new Error(copy.invalidLimits());
	const defaultBatchSeconds = 300;
	const batchSeconds = options.transcriptionBatchSeconds ?? defaultBatchSeconds;
	if (
		options.transcribeInBatches &&
		(!Number.isInteger(batchSeconds) || batchSeconds < 30 || batchSeconds > 600)
	)
		throw new Error(copy.invalidBatchDuration());

	/**
	 * Empêche d'appliquer un résultat à un clip modifié, un autre projet ou une plage déjà sous-titrée.
	 * @returns {void}
	 */
	function assertCurrentSource(): void {
		signal.throwIfAborted();
		if (
			!isCurrent() ||
			!audioTrack!.clips.includes(clip as AssetClip) ||
			clip!.startTime !== source.start ||
			clip!.endTime !== source.end ||
			(clip as AssetClip).assetId !== source.assetId ||
			(clip as AssetClip).sourceStartTime !== source.offset ||
			project.content.getAssetById(source.assetId) !== asset ||
			asset!.filePath !== source.path ||
			!project.content.timeline.tracks.includes(audioTrack!) ||
			getSpeechTrack(project) !== track
		)
			throw new Error(copy.sourceChanged());
		if (
			!overwriteExisting &&
			track.clips.some((item) => item.startTime < source.end && item.endTime > source.start)
		) {
			throw new Error(copy.overlap());
		}
	}
	assertCurrentSource();
	const duration = toSeconds(durationBetween(timelineMs(source.start), timelineMs(source.end)));
	const overlapSeconds = 1.5;
	let chunkSeconds = options.transcribeInBatches ? batchSeconds : null;
	const words: SpeechWord[] = [];
	let language = options.language.trim().toLowerCase();
	chunks: for (let start = 0; start < duration; ) {
		assertCurrentSource();
		const coreEnd = Math.min(duration, start + (chunkSeconds ?? duration));
		const from = Math.max(0, start - overlapSeconds);
		const to = Math.min(duration, coreEnd + overlapSeconds);
		let response: unknown;
		for (let attempt = 0; ; attempt++) {
			assertCurrentSource();
			onProgress('transcribing', start / duration);
			try {
				response = await requestSpeech(
					'transcribe_audio_chunk',
					{
						request: {
							sourcePath: asset.filePath,
							startSeconds: toSeconds(sourceAt(sourceMs(source.offset), relativeSeconds(from))),
							durationSeconds: to - from,
							provider: options.provider,
							apiKey,
							language:
								options.language.trim() !== 'ar' && options.containsArabicTerms
									? ''
									: options.language.trim(),
							model: options.provider === 'groq' ? options.groqModel : options.elevenLabsModel
						}
					},
					{ signal, isCurrent }
				);
				break;
			} catch (error) {
				assertCurrentSource();
				const code = String(error);
				if (
					chunkSeconds === null &&
					duration > 2 * overlapSeconds &&
					AUDIO_TOO_LARGE_ERROR.test(code)
				) {
					// Repart au même point avec un premier lot plus court, même avec le chevauchement.
					chunkSeconds =
						duration > defaultBatchSeconds + overlapSeconds ? defaultBatchSeconds : duration / 2;
					continue chunks;
				}
				const rateLimit = code.match(/STT_HTTP_429(?::([\d.]+))?/u);
				const waitSeconds = Math.max(Number(rateLimit?.[1]) || 0, 30 * 2 ** attempt);
				if (chunkSeconds === null || !rateLimit || attempt >= 3 || waitSeconds > 300)
					throw speechRequestError(error);
				onProgress('waiting', start / duration);
				await waitForSpeechRetry(waitSeconds * 1000, signal);
			}
		}
		assertCurrentSource();
		language ||= detectedLanguage(response);
		const timelineStart = timelineMsToSeconds(source.start);
		words.push(
			...normalizeSpeechWords(response, timelineStart + from, to - from).filter((word) => {
				const midpoint = (word.start + word.end) / 2 - timelineStart;
				return midpoint >= start && midpoint < coreEnd;
			})
		);
		start = coreEnd;
	}
	if (!words.length) throw new Error(copy.noSpeech());
	// Certains fournisseurs font légèrement se chevaucher les mots; conserve des bornes monotones.
	for (let i = 1; i < words.length; i++) {
		words[i].start = Math.max(words[i].start, words[i - 1].end);
		words[i].end = Math.max(words[i].start + 0.001, words[i].end);
	}
	onProgress('segmenting', 0);
	const subtitles = buildSpeechSubtitles(
		words,
		[words.length],
		options.maxWords,
		options.maxDuration
	);
	assertCurrentSource();
	// Le seuil de 2 ms correspond aux clips de silence créés ci-dessous.
	const starts = subtitles.map((segment) => timelineSecondsToMs(segment.start));
	const ends = subtitles.map((segment) => timelineSecondsToMs(segment.end));
	const firstLimit = overwriteExisting
		? 0
		: track.clips.reduce(
				(limit, existing) =>
					existing.endTime <= starts[0] ? Math.max(limit, existing.endTime) : limit,
				0
			);
	if (starts[0] - firstLimit > 2) starts[0] = Math.max(firstLimit, starts[0] - beforePadding);
	for (let index = 1; index < subtitles.length; index++) {
		const silence = starts[index] - ends[index - 1];
		if (silence <= 2) continue;
		// Répartit un silence trop court entre les deux marges sans chevauchement.
		const scale = Math.min(1, silence / Math.max(1, beforePadding + afterPadding));
		ends[index - 1] += Math.floor(afterPadding * scale);
		starts[index] -= Math.floor(beforePadding * scale);
	}
	const last = ends.length - 1;
	if (source.end - ends[last] > 2) ends[last] = Math.min(source.end, ends[last] + afterPadding);
	const clips = subtitles.map((segment, index) => {
		const parts = [textPart(segment.text)];
		return new SpeechClip(
			starts[index],
			ends[index],
			parts,
			project.content.projectTranslation.createTranslationsForSubtitleText(parts),
			true,
			null,
			{
				source: 'api',
				timeFrom: timelineMsToSeconds(starts[index]),
				timeTo: timelineMsToSeconds(ends[index]),
				matchedText: segment.text,
				words: segment.words.map((word) => ({
					word: word.word,
					start: toSeconds(relativeTo(timelineSeconds(word.start), timelineMs(starts[index]))),
					end: toSeconds(relativeTo(timelineSeconds(word.end), timelineMs(starts[index]))),
					spokenDuration: word.end - word.start
				}))
			}
		);
	});
	const existingClips = overwriteExisting ? [] : track.clips;
	const output = extendShortSubtitlesIntoSilence(
		[...existingClips, ...clips],
		new Set(clips),
		source.end
	);
	const imported = output.filter(
		(item) => item instanceof SpeechClip && !existingClips.includes(item)
	);
	for (const subtitle of imported) subtitle.audioClipId = clip.id;
	getProjectSession(project).history.track(copy.title(), () => {
		project.detail.audioLanguage = language || 'und';
		// Sans code exploitable, la première lettre déterminante donne le sens de lecture.
		const script =
			/^[a-z]{2,3}$/.test(language) && language !== 'und'
				? new Intl.Locale(language).maximize().script
				: /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(
							words
								.map((word) => word.word)
								.join('')
								.match(/\p{L}/u)?.[0] ?? ''
					  )
					? 'Arab'
					: 'Latn';
		project.content.videoStyle
			.getStylesOfTarget('arabic')
			.setStyle(
				'text-orientation',
				['Arab', 'Hebr', 'Thaa', 'Nkoo', 'Adlm', 'Rohg', 'Syrc', 'Samr', 'Mand'].includes(
					script ?? ''
				)
					? 'rtl'
					: 'ltr'
			);
		track.rawTranscription = {
			language: project.detail.audioLanguage,
			device: options.provider,
			model: options.provider === 'groq' ? options.groqModel : options.elevenLabsModel,
			segments: [
				...(!overwriteExisting ? (track.rawTranscription?.segments ?? []) : []),
				...subtitles.map((segment, index) => ({ ...segment, clipId: imported[index].id }))
			].sort((a, b) => a.start - b.start),
			wordTimestampsAvailable: true
		};
		track.clips = output;
		for (const [index, clip] of imported.entries()) {
			const previous = imported[index - 1];
			if (previous && clip.startTime - previous.endTime > 2) {
				track.clips.push(new SilenceClip(previous.endTime + 1, clip.startTime - 1));
			}
		}
		track.clips.sort((a, b) => a.startTime - b.startTime);
		const first = track.clips[0];
		if (first && first.startTime > 1) track.clips.unshift(new SilenceClip(0, first.startTime - 1));
		project.detail.updateVideoDetailAttributes(project.content.timeline);
		track.completedAiSteps = { correction: false, rearrangement: false, references: false };
		if (overwriteExisting) projectChanged(project, 'replaced');
	});
	return { count: clips.length };
}
