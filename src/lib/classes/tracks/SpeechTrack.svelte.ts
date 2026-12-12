import { type SpeechPart, speechText, textPart, withTextSlots } from '$lib/core/speechParts';
import { TrackType } from '../enums';
import { type Clip, SilenceClip } from '../Clip.svelte';
import { SpeechClip } from '../SpeechClip.svelte';
import { SubtitleVisualMergeTrack } from './SubtitleVisualMergeTrack.svelte';
import { canSplit, splitClip } from '$lib/core/tracks';
import type { WordBoundarySplitCandidate } from '$lib/core/WordTiming';
import type { AITranscriptionResult } from '$lib/types/transcription';
import { normalizeTranscriptWordTimings } from '$lib/services/TranscriptTiming';
import {
	retainedSpeechTimings,
	splitTranscriptTextAtWordBoundary,
	splitSpeechContent,
	joinSpeechContent,
	duplicateSpeechContent
} from '$lib/services/subtitleEditing/transcript';
import { globalState } from '$lib/runes/main.svelte';
import { getProjectSession } from '$lib/editor/projectSession';
import { getSpeechTrack } from '$lib/editor/speech';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

/** Piste de transcription. Les versets y sont des portions du texte du segment. */
export class SpeechTrack extends SubtitleVisualMergeTrack<SpeechClip> {
	rawTranscription: AITranscriptionResult | null = $state(null);

	/** Crée la piste de segments parlés et de silences. */
	constructor() {
		super(TrackType.Subtitle);
	}

	/** @param {Clip} clip Segment à identifier. @returns {boolean} Segment de discours. */
	protected isSegment(clip: Clip): clip is SpeechClip {
		return clip instanceof SpeechClip;
	}

	/** @returns {Project | null} Propriétaire de la commande d'interface tant que la piste est ouverte. */
	private editorProject() {
		const project = globalState.currentProject;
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

	/** @param {string | readonly SpeechPart[]} text Texte littéral ou portions du compositeur. @returns {boolean} Segment inséré. */
	addTranscript(text: string | readonly SpeechPart[]): boolean {
		const parts = typeof text === 'string' ? [textPart(text.trim())] : this.prepareParts(text);
		const project = this.editorProject();
		if (!project || !speechText(parts).trim()) return false;
		const start = this.getDuration().ms + 1;
		const end = project.projectEditorState.timeline.cursorPosition;
		if (!Number.isFinite(end) || end <= start) {
			toast.error(get(LL).editor.endTimeMustBeGreater());
			return false;
		}
		const translations =
			project.content.projectTranslation.createTranslationsForSubtitleText(parts);
		getProjectSession(project).history.track('add transcript', () => {
			this.clips.push(new SpeechClip(start, end, parts, translations));
			project.detail.updateVideoDetailAttributes(project.content.timeline);
		});
		return true;
	}

	/** @param {SpeechClip} clip Segment ciblé. @param {string | readonly SpeechPart[]} text Texte simple ou portions identifiées. @returns {boolean} Mise à jour réussie. */
	editTranscript(clip: SpeechClip, text: string | readonly SpeechPart[]): boolean {
		const project = this.editorProject();
		if (!project || !this.clips.includes(clip)) return false;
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
			if (clip.visualMergeGroupId) this.clearVisualGroup(clip.visualMergeGroupId);
			const words = retainedSpeechTimings(clip, next);
			clip.setParts(next, (edition, tr, part) =>
				project.content.projectTranslation.resolveSpeechQuranText(edition, tr, part)
			);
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
				splitTimeMs: Math.round((metadata.timeFrom + boundaryOffsetS) * 1000)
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

		const splitOffsetS = splitTimeMs / 1000 - metadata.timeFrom;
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
	 * @param {{forceExactCursor?:boolean,duplicateText?:boolean}} options Curseur exact ou duplication du texte.
	 * @returns {Promise<boolean>} Coupe appliquée sur la même révision.
	 */
	async splitSubtitle(
		clipId: number,
		options: { forceExactCursor?: boolean; duplicateText?: boolean } = {}
	): Promise<boolean> {
		const project = this.editorProject();
		const index = this.clips.findIndex((clip) => clip.id === clipId);
		const clip = this.clips[index];
		if (!project || !(clip instanceof SpeechClip || clip instanceof SilenceClip)) return false;
		const { history } = getProjectSession(project);
		const valid = history.checkpoint();
		const cursor = project.projectEditorState.timeline.cursorPosition;
		const source = clip instanceof SpeechClip && !options.duplicateText ? clip : null;
		const metadata = source?.alignmentMetadata;
		const nearest =
			source && !options.forceExactCursor
				? this.getNearestWordBoundarySplitCandidate(source, cursor)
				: null;
		const at = nearest?.splitTimeMs ?? cursor;
		if (!canSplit(clip, cursor) || !canSplit(clip, at)) {
			toast.error(get(LL).editor.clipsTooShort());
			return false;
		}
		const last =
			nearest?.leftEndWordIndex ?? (source && this.getExactCursorSplitWordIndex(source, cursor));
		const parts =
			metadata && last !== null
				? await splitTranscriptTextAtWordBoundary(
						clip instanceof SpeechClip ? clip.parts : [],
						last + 1,
						metadata.words.length
					)
				: null;
		// Une référence non résolue ne doit jamais être remplacée par une simple suite de mots.
		if (
			(metadata && last !== null && !parts) ||
			!valid() ||
			this.editorProject() !== project ||
			this.clips[index] !== clip
		)
			return false;
		return history.track('split transcript', () => {
			if (clip instanceof SpeechClip && clip.visualMergeGroupId)
				this.clearVisualGroup(clip.visualMergeGroupId);
			const right =
				clip instanceof SpeechClip
					? clip.cloneWithTimes(at, clip.endTime)
					: new SilenceClip(at, clip.endTime);
			splitClip(this.clips, index, right);
			if (clip instanceof SpeechClip && right instanceof SpeechClip) {
				if (parts && last !== null && metadata) {
					const cut = last + 1;
					const offset = at / 1000 - metadata.timeFrom;
					const contents = splitSpeechContent(clip, parts);
					for (const [side, target] of [clip, right].entries()) {
						Object.assign(target, contents[side]);
						const from = side ? cut : 0;
						const to = side ? metadata.words.length : cut;

						const words = metadata.words.slice(from, to).map((word) => ({
							...word,
							start: word.start - (side ? offset : 0),
							end: word.end - (side ? offset : 0)
						}));
						target.alignmentMetadata = {
							...metadata,
							timeFrom: target.startTime / 1000,
							timeTo: target.endTime / 1000,
							matchedText: target.text,
							words: normalizeTranscriptWordTimings(words, target.duration / 1000)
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
			}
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
		const project = this.editorProject();
		if (!project) return null;
		const { history } = getProjectSession(project);
		const index = this.clips.findIndex((clip) => clip.id === clipId);
		if (index === -1) return null;
		const left = this.clips[edge === 'start' ? index - 1 : index];
		const right = this.clips[edge === 'start' ? index : index + 1];
		if (
			!(left instanceof SpeechClip) ||
			!(right instanceof SpeechClip) ||
			!left.alignmentMetadata?.words.length ||
			!right.alignmentMetadata?.words.length
		)
			return null;

		// Les instantanés gardent les timestamps d'origine lors des allers-retours de la souris.
		const originals = [left, right].map((clip) => ({
			parts: clip.parts,
			translations: clip.translations,
			startTime: clip.startTime,
			alignmentMetadata: clip.alignmentMetadata
		}));
		const candidates = [{ time: left.endTime, offset: 0 }];
		for (const [side, original] of originals.entries()) {
			const metadata = original.alignmentMetadata;
			if (!metadata) continue;
			for (let i = 0; i < metadata.words.length - 1; i++) {
				const time = Math.round((metadata.timeFrom + metadata.words[i].end) * 1000) - 1;
				if (time - left.startTime < 100 || right.endTime - time - 1 < 100) continue;
				candidates.push({
					time,
					offset: side === 0 ? i + 1 - metadata.words.length : i + 1
				});
			}
		}
		let revision = 0;
		let appliedOffset = 0;
		// La référence du geste reste valide tant que les seules modifications viennent de ce transfert.
		let valid = history.checkpoint(true);

		/**
		 * Applique la frontière la plus proche en conservant les mots et leurs timestamps.
		 * @param {number | null} timeMs Position du bord, ou null pour annuler une mise à jour en attente.
		 * @returns {Promise<boolean>} Vrai si la répartition a changé.
		 */
		return async (timeMs: number | null): Promise<boolean> => {
			const currentRevision = ++revision;
			if (!valid()) return false;
			if (timeMs === null || !Number.isFinite(timeMs)) return false;
			const target = timeMs - (edge === 'start' ? 1 : 0);
			const candidate = candidates.reduce((best, item) =>
				Math.abs(item.time - target) < Math.abs(best.time - target) ? item : best
			);
			if (candidate.offset === appliedOffset) return false;

			let contents = originals.map(({ parts, translations }) => ({ parts, translations }));
			const wordGroups = originals.map((original) => original.alignmentMetadata?.words ?? []);
			const absoluteWords = wordGroups.map((words, side) =>
				words.map((word) => ({
					...word,
					start: word.start + originals[side].startTime / 1000,
					end: word.end + originals[side].startTime / 1000
				}))
			);
			if (candidate.offset !== 0) {
				const donor = candidate.offset > 0 ? 1 : 0;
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
				!valid() ||
				project !== this.editorProject() ||
				currentRevision !== revision ||
				this.clips[index] !== (edge === 'start' ? right : left)
			)
				return false;

			history.track('resize subtitle with words', () => {
				left.setEndTimeSilently(candidate.time);
				right.setStartTimeSilently(
					candidate.offset === 0 ? originals[1].startTime : candidate.time + 1
				);
				for (const [side, clip] of [left, right].entries()) {
					Object.assign(clip, contents[side]);
					const metadata = originals[side].alignmentMetadata;
					clip.alignmentMetadata = metadata
						? {
								...metadata,
								matchedText: clip.text,
								timeFrom: clip.startTime / 1000,
								timeTo: clip.endTime / 1000,
								refFrom: absoluteWords[side][0]?.location,
								refTo: absoluteWords[side].at(-1)?.location,
								words: normalizeTranscriptWordTimings(
									absoluteWords[side].map((word) => ({
										...word,
										start: word.start - clip.startTime / 1000,
										end: word.end - clip.startTime / 1000
									})),
									clip.duration / 1000
								)
							}
						: null;

					clip.markAsManualEdit();
				}
				appliedOffset = candidate.offset;
			});
			valid = history.checkpoint(true);
			globalState.updateVideoPreviewUI();
			return true;
		};
	}

	/**
	 * Remplace des sous-titres consecutifs par un seul segment avec leurs textes et timings.
	 * @param {SpeechClip[]} selection Sous-titres a reunir definitivement.
	 * @returns {boolean} `true` si les sous-titres ont ete remplaces.
	 */
	mergeSubtitlesPermanently(selection: SpeechClip[]): boolean {
		const project = this.editorProject();
		if (!project) return false;
		const selected = this.getVisualMergeSelection(selection);
		if (!selected) return false;

		return getProjectSession(project).history.track('merge subtitles permanently', () => {
			const clips = selected.clips;
			const content = joinSpeechContent(clips);
			const startTime = Math.min(...clips.map((clip) => clip.startTime));
			const endTime = Math.max(...clips.map((clip) => clip.endTime));
			const merged = new SpeechClip(startTime, endTime, content.parts, content.translations);

			merged.id = clips[0].id;
			merged.associatedImagePath = clips[0].associatedImagePath;

			if (clips.every((clip) => clip.alignmentMetadata?.words.length)) {
				merged.alignmentMetadata = {
					source: 'manual',
					matchedText: merged.text,
					timeFrom: startTime / 1000,
					timeTo: endTime / 1000,
					words: normalizeTranscriptWordTimings(
						clips.flatMap((clip) => {
							const metadata = clip.alignmentMetadata!;
							const offset = metadata.timeFrom - startTime / 1000;
							return metadata.words.map((word) => ({
								...word,
								start: word.start + offset,
								end: word.end + offset
							}));
						}),
						(endTime - startTime) / 1000
					)
				};
				merged.wbwTimestampsManuallyEdited = clips.some((clip) => clip.wbwTimestampsManuallyEdited);
			}

			for (const clip of clips) {
				if (clip.visualMergeGroupId) this.clearVisualGroup(clip.visualMergeGroupId);
			}
			this.clips.splice(selected.startIndex, clips.length, merged);
			if (globalState.currentProject) {
				const ids = new Set(clips.map((clip) => clip.id));
				const styles = globalState.getStylesState;
				if (styles.selectedSubtitles.some((clip) => ids.has(clip.id))) {
					styles.selectedSubtitles = [
						...styles.selectedSubtitles.filter((clip) => !ids.has(clip.id)),
						merged
					];
				}
				const editor = globalState.getSubtitlesEditorState;
				if (editor.editSubtitle && ids.has(editor.editSubtitle.id)) {
					editor.editSubtitle = null;
					editor.pendingSplitEditNextId = null;
				}
			}
			project.detail.updateVideoDetailAttributes(project.content.timeline);
			globalState.updateVideoPreviewUI();
			return true;
		});
	}
}
