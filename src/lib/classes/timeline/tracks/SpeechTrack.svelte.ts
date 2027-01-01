import {
	wordTimeMs,
	timelineMsToSeconds,
	durationMs,
	toSeconds,
	durationBetween,
	timelineMs
} from '$lib/core/time';
import { projectTask } from '$lib/services/providers/projectTask';
import { type SpeechPart, speechText, textPart, withTextSlots } from '$lib/core/speechParts';
import { TrackType } from '../../enums';
import type { Clip } from '../clips/Clip.svelte';
import { SpeechClip } from '../clips/SpeechClip.svelte';
import { SubtitleVisualMergeTrack } from './SubtitleVisualMergeTrack.svelte';
import { canSplit, splitClip } from '$lib/core/tracks';
import { WordTiming, type WordBoundarySplitCandidate } from '$lib/core/WordTiming';
import type { AITranscriptionResult } from '$lib/services/speech/transcription';
import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
import {
	retainedSpeechTimings,
	splitTranscriptTextAtWordBoundary,
	splitSpeechContent,
	joinSpeechContent,
	duplicateSpeechContent
} from '$lib/services/subtitles/transcript';
import { getProjectSession, projectOf, projectChanged } from '$lib/editor/session/projectSession';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';

/** Piste de transcription. Les versets y sont des portions du texte du segment. */
export class SpeechTrack extends SubtitleVisualMergeTrack<SpeechClip> {
	// Étapes de transcription déjà exécutées dans ce projet.
	completedAiSteps = $state({ correction: false, rearrangement: false, references: false });

	rawTranscription: AITranscriptionResult | null = $state(null);

	/** Crée la piste de segments parlés. */
	constructor() {
		super(TrackType.Subtitle);
	}

	/** @param {Clip} clip Segment à identifier. @returns {boolean} Segment de discours. */
	protected isSegment(clip: Clip): clip is SpeechClip {
		return clip instanceof SpeechClip;
	}

	/** @returns {Project | null} Projet auquel appartient la piste. */
	private owningProject() {
		const project = projectOf(this);
		return project?.kind === 'speech' && getSpeechTrack(project) === this ? project : null;
	}

	/**
	 * Une portion collée depuis un autre segment doit devenir une copie indépendante.
	 * @param {readonly SpeechPart[]} parts Brouillon fourni par le compositeur.
	 * @param {SpeechClip} [target] Segment dont les identités sont conservées.
	 * @returns {SpeechPart[]} Contenu sans identité partagée avec un voisin.
	 */
	private prepareParts(parts: readonly SpeechPart[], target?: SpeechClip): SpeechPart[] {
		const next = withTextSlots(parts);
		const incoming = new Map(next.map((part, i) => [part.id, i]));
		for (const part of target?.parts ?? []) incoming.delete(part.id);
		if (!incoming.size) return next;
		for (const clip of this.clips) {
			if (!(clip instanceof SpeechClip) || clip === target) continue;
			for (const part of clip.parts) {
				const index = incoming.get(part.id);
				if (index !== undefined)
					next[index] = { ...$state.snapshot(next[index]), id: crypto.randomUUID() };
			}
		}
		return next;
	}

	/**
	 * Détermine le trou contenant le curseur, jusqu'au curseur s'il n'a pas de voisin à droite.
	 * @param {number} time Curseur en millisecondes.
	 * @returns {{start: number; end: number} | null} Plage libre insérable.
	 */
	getTranscriptGap(time: number): { start: number; end: number } | null {
		if (!Number.isFinite(time) || time < 0 || this.getCurrentClip(time)) return null;
		const start = this.getDefaultSubtitleStart(time);
		const after = this.clips.find((clip) => clip.startTime > time);
		const end = after?.startTime ?? time;
		return end > start ? { start, end } : null;
	}

	/**
	 * Insère un sous-titre borné par le trou existant, sans déplacer ses voisins.
	 * @param {string | readonly SpeechPart[]} text Texte ou portions du compositeur.
	 * @param {number} end Fin en millisecondes.
	 * @param {number} [start] Début explicite à respecter après la saisie.
	 * @returns {boolean} Segment inséré.
	 */
	addTranscript(text: string | readonly SpeechPart[], end: number, start?: number): boolean {
		const parts = typeof text === 'string' ? [textPart(text.trim())] : this.prepareParts(text);
		const project = this.owningProject();
		if (!project || this.isLocked() || !speechText(parts).trim()) return false;
		const from = start ?? this.getDefaultSubtitleStart(end);
		if (
			!Number.isFinite(end) ||
			!Number.isFinite(from) ||
			from < 0 ||
			end <= from ||
			this.clips.some((clip) => clip.startTime < end && from < clip.endTime)
		)
			return false;
		const translations =
			project.content.projectTranslation.createTranslationsForSubtitleText(parts);
		getProjectSession(project).history.track('add transcript', () => {
			const clip = new SpeechClip(from, end, parts, translations);
			project.content.timeline.bindNewSubtitles([clip]);
			const after = this.clips.findIndex((neighbor) => neighbor.startTime >= end);
			this.clips.splice(after === -1 ? this.clips.length : after, 0, clip);
			project.detail.updateVideoDetailAttributes(project.content.timeline);
		});
		return true;
	}

	/** @param {SpeechClip} clip Segment ciblé. @param {string | readonly SpeechPart[]} text Texte simple ou portions identifiées. @returns {boolean} Mise à jour réussie. */
	editTranscript(clip: SpeechClip, text: string | readonly SpeechPart[]): boolean {
		const project = this.owningProject();
		if (!project || this.isLocked() || !this.clips.includes(clip)) return false;
		// Une chaîne littérale ne peut remplacer les portions d'un montage structuré.
		if (typeof text === 'string' && (clip.parts.length !== 1 || clip.parts[0].type !== 'text'))
			return false;
		const next =
			typeof text === 'string'
				? [{ ...clip.parts[0], type: 'text' as const, text: text.trim() }]
				: this.prepareParts(text, clip);
		if (!speechText(next).trim()) return false;
		if (JSON.stringify(next) === JSON.stringify(clip.parts)) return true;
		getProjectSession(project).history.track('edit transcript', () => {
			for (const key of Object.values(clip.visualMerges)) this.clearVisualGroup(key);
			const retained = retainedSpeechTimings(clip, next);
			clip.wordLinks = retained?.wordLinks;
			const words = retained?.words ?? [];
			const catalog = project.content.projectTranslation;
			clip.setParts(next, (edition, tr, part) => catalog.resolveSpeechQuranText(edition, tr, part));
			if (!words.length) {
				clip.wbwTimestampsManuallyEdited = false;
			}
			if (clip.alignmentMetadata)
				clip.alignmentMetadata = {
					...clip.alignmentMetadata,
					matchedText: clip.text,
					words
				};
			clip.markAsManualEdit();
		});
		return true;
	}
	/**
	 * Cherche la limite de mot la plus proche du curseur.
	 *
	 * @param {SpeechClip} clip Segment de transcription a couper.
	 * @param {number} splitTimeMs Position actuelle du curseur.
	 * @returns {WordBoundarySplitCandidate | null} Limite retenue, ou `null` sans timestamps mot par mot.
	 */
	private getNearestWordBoundarySplitCandidate(
		clip: SpeechClip,
		splitTimeMs: number
	): WordBoundarySplitCandidate | null {
		const metadata = clip.alignmentMetadata;
		if (!metadata || metadata.words.length < 2) return null;

		let bestCandidate: WordBoundarySplitCandidate | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;

		for (let index = 0; index < metadata.words.length - 1; index += 1) {
			const word = metadata.words[index];
			const nextWord = metadata.words[index + 1];
			const boundaryOffsetS = Math.max(
				word.end,
				Math.min(nextWord.start, (word.end + nextWord.start) / 2)
			);
			const candidate: WordBoundarySplitCandidate = {
				leftEndWordIndex: index,
				splitTimeMs: Math.round(wordTimeMs(metadata.timeFrom, boundaryOffsetS))
			};
			const distance = Math.abs(candidate.splitTimeMs - splitTimeMs);
			if (distance < bestDistance) {
				bestDistance = distance;
				bestCandidate = candidate;
			}
		}

		return bestCandidate;
	}

	/**
	 * Choisit la repartition des mots quand on force un split a la position exacte du curseur.
	 *
	 * @param {SpeechClip} clip Segment de transcription a couper.
	 * @param {number} splitTimeMs Position actuelle du curseur.
	 * @returns {number | null} Index du dernier mot a garder a gauche, ou `null` si aucun choix fiable n'est possible.
	 */
	private getExactCursorSplitWordIndex(clip: SpeechClip, splitTimeMs: number): number | null {
		const metadata = clip.alignmentMetadata;
		if (!metadata || metadata.words.length < 2) return null;

		const splitOffsetS = timelineMsToSeconds(splitTimeMs) - metadata.timeFrom;
		let leftEndWordIndex = -1;

		for (let index = 0; index < metadata.words.length; index += 1) {
			const word = metadata.words[index];
			if (splitOffsetS <= word.start) {
				leftEndWordIndex = index - 1;
				break;
			}
			if (splitOffsetS >= word.end) {
				leftEndWordIndex = index;
				continue;
			}

			const midpoint = word.start + (word.end - word.start) / 2;
			leftEndWordIndex = splitOffsetS >= midpoint ? index : index - 1;
			break;
		}

		return Math.max(0, Math.min(metadata.words.length - 2, leftEndWordIndex));
	}

	/**
	 * Prépare la coupe du texte sans déplacer les bornes avant le retour de la lecture des versets.
	 * @param {number} clipId Segment ciblé.
	 * @param {number} cursor Position de coupe en ms.
	 * @param {{forceExactCursor?:boolean,duplicateText?:boolean}} options Curseur exact ou duplication du texte.
	 * @returns {Promise<boolean>} Coupe appliquée sur la même révision.
	 */
	async splitSubtitle(
		clipId: number,
		cursor: number,
		options: { forceExactCursor?: boolean; duplicateText?: boolean } = {}
	): Promise<boolean> {
		const project = this.owningProject();
		const index = this.clips.findIndex((clip) => clip.id === clipId);
		const clip = this.clips[index];
		if (!project || this.isLocked() || !(clip instanceof SpeechClip)) return false;
		const { history } = getProjectSession(project);
		const valid = projectTask(project);
		if (!Number.isFinite(cursor)) return false;
		const source = options.duplicateText ? null : clip;
		const metadata = source?.alignmentMetadata;
		const nearest =
			source && !options.forceExactCursor
				? this.getNearestWordBoundarySplitCandidate(source, cursor)
				: null;
		const at = nearest?.splitTimeMs ?? cursor;
		if (!canSplit(clip, cursor) || !canSplit(clip, at)) {
			return false;
		}
		const last =
			nearest?.leftEndWordIndex ?? (source && this.getExactCursorSplitWordIndex(source, cursor));
		const gap =
			nearest && metadata && last !== null
				? WordTiming.splitGap(
						clip,
						cursor,
						metadata.timeFrom,
						metadata.words[last].end,
						metadata.words[last + 1].start
					)
				: null;
		const parts =
			metadata && last !== null
				? await splitTranscriptTextAtWordBoundary(clip.parts, last + 1, metadata.words.length)
				: null;
		// Une référence non résolue ne doit jamais être remplacée par une simple suite de mots.
		if (
			(metadata && last !== null && !parts) ||
			this.isLocked() ||
			!valid() ||
			this.owningProject() !== project ||
			this.clips[index] !== clip
		)
			return false;
		return history.track('split transcript', () => {
			for (const key of Object.values(clip.visualMerges)) this.clearVisualGroup(key);
			const right = clip.cloneWithTimes(gap?.endTime ?? at, clip.endTime);
			right.audioClipId = clip.audioClipId;
			splitClip(this.clips, index, right, gap?.startTime);
			retimeSubtitleStyles(clip, 0, right);
			if (parts && last !== null && metadata) {
				const cut = last + 1;
				const offset = timelineMsToSeconds(right.startTime) - metadata.timeFrom;
				const contents = splitSpeechContent(clip, parts);
				const links = clip.wordLinks;
				for (const [side, target] of [clip, right].entries()) {
					Object.assign(target, contents[side]);
					const from = side ? cut : 0;
					const to = side ? metadata.words.length : cut;
					target.wordLinks = links?.filter((i) => i > from && i < to).map((i) => i - from);

					const words = metadata.words.slice(from, to).map((word) => ({
						...word,
						start: word.start - (side ? offset : 0),
						end: word.end - (side ? offset : 0)
					}));
					target.alignmentMetadata = {
						...metadata,
						timeFrom: timelineMsToSeconds(target.startTime),
						timeTo: timelineMsToSeconds(target.endTime),
						matchedText: target.text,
						words: normalizeTranscriptWordTimings(
							words,
							toSeconds(durationMs(target.duration)),
							metadata.source === 'manual'
						)
					};
				}
			} else {
				// Deux copies du même texte ne peuvent pas partager les anciennes bornes de voix.
				Object.assign(right, duplicateSpeechContent(clip));
				clip.alignmentMetadata = right.alignmentMetadata = null;
				clip.wbwTimestampsManuallyEdited = right.wbwTimestampsManuallyEdited = false;
			}
			clip.markAsManualEdit();
			right.markAsManualEdit();
			return true;
		});
	}
	/**
	 * Prépare le transfert de mots entre les deux voisins d'une frontière déplacée.
	 * @param {number} clipId Sous-titre dont le bord est manipulé.
	 * @param {'start' | 'end'} edge Bord déplacé.
	 * @returns {((timeMs: number | null) => Promise<boolean>) | null} Redimensionnement annulable ; null annule les mises à jour en attente.
	 */
	createWordBoundaryResize(
		clipId: number,
		edge: 'start' | 'end'
	): ((timeMs: number | null) => Promise<boolean>) | null {
		const project = this.owningProject();
		if (!project || this.isLocked()) return null;
		const { history } = getProjectSession(project);
		const dragging = history.inTransaction;
		const index = this.clips.findIndex((clip) => clip.id === clipId);
		if (index === -1) return null;
		const left = this.clips[edge === 'start' ? index - 1 : index];
		const right = this.clips[edge === 'start' ? index : index + 1];
		if (
			!(left instanceof SpeechClip) ||
			!(right instanceof SpeechClip) ||
			right.startTime - left.endTime > 2 ||
			!left.alignmentMetadata?.words.length ||
			!right.alignmentMetadata?.words.length
		)
			return null;

		// Les instantanés gardent les timestamps d'origine lors des allers-retours de la souris.
		const originals = [left, right].map((clip) => ({
			parts: clip.parts,
			verseNumberStyles: clip.verseNumberStyles,
			translations: clip.translations,
			startTime: clip.startTime,
			manual: clip.wbwTimestampsManuallyEdited,
			alignmentMetadata: clip.alignmentMetadata
		}));
		const leftCount = left.alignmentMetadata.words.length;
		const links = [...(left.wordLinks ?? []), ...(right.wordLinks ?? []).map((i) => i + leftCount)];
		const candidates = [{ time: left.endTime, offset: 0 }];
		for (const [side, original] of originals.entries()) {
			const metadata = original.alignmentMetadata;
			if (!metadata) continue;
			for (let i = 0; i < metadata.words.length - 1; i++) {
				const time = Math.round(wordTimeMs(metadata.timeFrom, metadata.words[i].end));
				if (time - left.startTime < 100 || right.endTime - time < 100) continue;
				candidates.push({
					time,
					offset: side === 0 ? i + 1 - metadata.words.length : i + 1
				});
			}
		}
		let revision = 0;
		let appliedOffset = 0;
		// La référence du geste reste valide tant que les seules modifications viennent de ce transfert.
		let valid = projectTask(project, false, true);

		/**
		 * Applique la frontière la plus proche en conservant les mots et leurs timestamps.
		 * @param {number | null} timeMs Position du bord, ou null pour annuler une mise à jour en attente.
		 * @returns {Promise<boolean>} Vrai si la répartition a changé.
		 */
		return async (timeMs: number | null): Promise<boolean> => {
			const currentRevision = ++revision;
			if (this.isLocked() || !valid()) return false;
			if (timeMs === null || !Number.isFinite(timeMs)) return false;
			const target = timeMs;
			const candidate = candidates.reduce((best, item) =>
				Math.abs(item.time - target) < Math.abs(best.time - target) ? item : best
			);
			if (candidate.offset === appliedOffset) return false;

			let contents = originals.map(({ parts, translations, verseNumberStyles }) => ({
				parts,
				translations,
				verseNumberStyles
			}));
			const wordGroups = originals.map((original) => original.alignmentMetadata?.words ?? []);
			const absoluteWords = wordGroups.map((words, side) =>
				words.map((word) => ({
					...word,
					start: word.start + timelineMsToSeconds(originals[side].startTime),
					end: word.end + timelineMsToSeconds(originals[side].startTime)
				}))
			);
			const donor = candidate.offset > 0 ? 1 : 0;
			if (candidate.offset !== 0) {
				const count = donor === 1 ? candidate.offset : wordGroups[0].length + candidate.offset;
				const split = await splitTranscriptTextAtWordBoundary(
					originals[donor].parts,
					count,
					wordGroups[donor].length
				);
				if (!split) return false;
				const [before, after] = splitSpeechContent(originals[donor], split);
				contents =
					donor === 1
						? [joinSpeechContent([contents[0], before]), after]
						: [before, joinSpeechContent([after, contents[1]])];
				const transferred =
					donor === 1 ? absoluteWords[1].splice(0, count) : absoluteWords[0].splice(count);
				if (donor === 1) absoluteWords[0].push(...transferred);
				else absoluteWords[1].unshift(...transferred);
			}
			if (
				this.isLocked() ||
				!valid() ||
				project !== this.owningProject() ||
				currentRevision !== revision ||
				this.clips[index] !== (edge === 'start' ? right : left)
			)
				return false;

			history.track('resize subtitle with words', () => {
				left.setEndTimeSilently(candidate.time);
				right.setStartTimeSilently(
					candidate.offset === 0 ? originals[1].startTime : candidate.time
				);
				for (const [side, clip] of [left, right].entries()) {
					if (!dragging) retimeSubtitleStyles(clip);
					Object.assign(clip, contents[side]);
					const first = side ? absoluteWords[0].length : 0;
					if (links.length)
						clip.wordLinks = links
							.filter((i) => i > first && i < first + absoluteWords[side].length)
							.map((i) => i - first);
					const metadata = originals[side].alignmentMetadata;
					const from = candidate.offset === 0 ? originals[side] : originals[donor];
					clip.wbwTimestampsManuallyEdited = originals[side].manual || from.manual;
					const manual =
						metadata?.source === 'manual' || from.alignmentMetadata?.source === 'manual';
					clip.alignmentMetadata = metadata
						? {
								...metadata,
								source: manual ? 'manual' : metadata.source,
								matchedText: clip.text,
								timeFrom: timelineMsToSeconds(clip.startTime),
								timeTo: timelineMsToSeconds(clip.endTime),
								refFrom: absoluteWords[side][0]?.location,
								refTo: absoluteWords[side].at(-1)?.location,
								words: normalizeTranscriptWordTimings(
									absoluteWords[side].map((word) => ({
										...word,
										start: word.start - timelineMsToSeconds(clip.startTime),
										end: word.end - timelineMsToSeconds(clip.startTime)
									})),
									toSeconds(durationMs(clip.duration)),
									manual
								)
							}
						: null;

					clip.markAsManualEdit();
				}
				appliedOffset = candidate.offset;
			});
			valid = projectTask(project, false, true);
			return true;
		};
	}

	/**
	 * Remplace des sous-titres consecutifs par un seul segment avec leurs textes et timings.
	 * @param {SpeechClip[]} selection Sous-titres a reunir definitivement.
	 * @returns {boolean} `true` si les sous-titres ont ete remplaces.
	 */
	mergeSubtitlesPermanently(selection: SpeechClip[]): boolean {
		const project = this.owningProject();
		if (!project || this.isLocked()) return false;
		const selected = this.getVisualMergeSelection(selection);
		if (!selected || new Set(selected.clips.map((clip) => clip.audioClipId)).size > 1) return false;

		return getProjectSession(project).history.track('merge subtitles permanently', () => {
			const clips = selected.clips;
			const content = joinSpeechContent(clips);
			const startTime = Math.min(...clips.map((clip) => clip.startTime));
			const endTime = Math.max(...clips.map((clip) => clip.endTime));
			const merged = new SpeechClip(startTime, endTime, content.parts, content.translations);

			merged.verseNumberStyles = content.verseNumberStyles;
			merged.id = clips[0].id;
			merged.audioClipId = clips[0].audioClipId;
			// Le montage retrouve les mots bruts de l'audio par l'identité du sous-titre.
			if (this.rawTranscription) {
				const absorbed = new Set(clips.slice(1).map((clip) => clip.id));
				for (const segment of this.rawTranscription.segments)
					if (segment.clipId != null && absorbed.has(segment.clipId)) segment.clipId = merged.id;
			}

			if (clips.every((clip) => clip.alignmentMetadata?.words.length)) {
				let offset = 0;
				for (const clip of clips) {
					if (clip.wordLinks?.length)
						(merged.wordLinks ??= []).push(...clip.wordLinks.map((i) => i + offset));
					offset += clip.alignmentMetadata!.words.length;
				}
				merged.alignmentMetadata = {
					source: 'manual',
					matchedText: merged.text,
					timeFrom: timelineMsToSeconds(startTime),
					timeTo: timelineMsToSeconds(endTime),
					words: normalizeTranscriptWordTimings(
						clips.flatMap((clip) => {
							const metadata = clip.alignmentMetadata!;
							const offset = metadata.timeFrom - timelineMsToSeconds(startTime);
							return metadata.words.map((word) => ({
								...word,
								start: word.start + offset,
								end: word.end + offset
							}));
						}),
						toSeconds(durationBetween(timelineMs(startTime), timelineMs(endTime))),
						clips.some((clip) => clip.alignmentMetadata?.source === 'manual')
					)
				};
				merged.wbwTimestampsManuallyEdited = clips.some((clip) => clip.wbwTimestampsManuallyEdited);
			}

			for (const clip of clips) {
				for (const key of Object.values(clip.visualMerges)) this.clearVisualGroup(key);
				if (clip.id !== merged.id) this.removeClipStyles(clip.id);
			}
			this.clips.splice(selected.startIndex, clips.length, merged);
			projectChanged(project, 'clips');
			project.detail.updateVideoDetailAttributes(project.content.timeline);
			return true;
		});
	}
}
