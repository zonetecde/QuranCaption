import {
	durationBetweenMs,
	durationMs,
	normalizeTimeMs,
	relativeTo,
	shiftWord,
	timelineMs,
	timelineMsToSeconds,
	toSeconds
} from '$lib/core/time';
import {
	sliceWordLinks,
	sliceWordRuns,
	type SpeechPart,
	type QuranPart,
	referenceKey,
	speechText,
	textPart,
	withTextSlots
} from '$lib/core/speechParts';
import { getVerseWordCount } from '$lib/core/quran';
import { editDocument } from '$lib/editor/session/projectSession';
import { ClipWithTranslation, SubtitleClip } from './Clip.svelte';
import type { SpeechTranslation } from '../../translations/Translation.svelte';
import type { SerializableBase } from '../../serialization/SerializableBase';
import { normalizeTranscriptWordTimings } from '$lib/services/speech/TranscriptTiming';
import { sameSpeechPartWords, distributeBandTranslation } from '$lib/services/subtitles/transcript';
import { bandFragmentOrigins } from '$lib/services/speech/TranscriptBandService';
import type { TranscriptAlignmentMetadata } from '$lib/services/speech/transcription';

export class SpeechClip extends ClipWithTranslation<SpeechTranslation> {
	static override __ignoredProperties = ['text', 'arabicInlineStyleRuns', 'timelineShift'];
	// Déplacements entiers annulables depuis l'ouverture, sans les changements de borne.
	timelineShift = 0;
	parts = $state<SpeechPart[]>([]);

	/** @returns {string} Projection de lecture, indépendante du format de sauvegarde. */
	override get text(): string {
		return speechText(this.parts);
	}
	/** @param {string} _value Une mise à jour doit préciser les identités à préserver. */
	override set text(_value: string) {
		throw new TypeError('Use setParts to edit a speech clip');
	}

	/**
	 * Conserve les liens par identité, même pour deux portions de contenu identique.
	 * @param {readonly SpeechPart[]} parts Nouvelle séquence validée par l'éditeur.
	 * @param {(edition:string,translation:SpeechTranslation,part:QuranPart)=>string} [resolve] Texte officiel lors d'une conversion en texte libre.
	 * @returns {void}
	 */
	setParts(
		parts: readonly SpeechPart[],
		resolve?: (edition: string, translation: SpeechTranslation, part: QuranPart) => string
	): void {
		const next = withTextSlots(parts);
		const previous = new Map(this.parts.map((p) => [p.id, p]));
		const current = new Map(next.map((p) => [p.id, p]));
		const fragments = new Map<string, QuranPart[]>();
		for (const part of next) {
			const origin = bandFragmentOrigins.get(part);
			if (origin && part.type === 'quran' && !previous.has(part.id)) {
				if (!fragments.has(origin)) fragments.set(origin, []);
				fragments.get(origin)!.push(part);
			}
		}
		for (const [id, old] of previous) {
			const part = current.get(id);
			if (old.type !== 'quran') continue;
			if (
				part?.type !== 'quran' ||
				old.reference.surah !== part.reference.surah ||
				old.reference.verse !== part.reference.verse
			) {
				for (const layer of Object.values(this.verseNumberStyles)) delete layer[id];
				if (part?.type === 'quran') delete part.inlineStyleRuns;
				continue;
			}
			const extra = fragments.get(id);
			const unchanged = referenceKey(old.reference) === referenceKey(part.reference);
			if (!extra && unchanged) continue;
			const start = old.reference.startWord ?? 1;
			const offset = (part.reference.startWord ?? 1) - start;
			const end =
				(part.reference.endWord ?? getVerseWordCount(part.reference.surah, part.reference.verse)) -
				start +
				1;
			if (old.inlineStyleRuns)
				part.inlineStyleRuns = sliceWordRuns(old.inlineStyleRuns, offset, end);
			for (const [edition, tr] of Object.entries(this.translations)) {
				const translated = tr.parts[id];
				if (
					extra &&
					translated?.wbwRanges?.length &&
					resolve &&
					distributeBandTranslation(tr, old, [part, ...extra], resolve(edition, tr, old))
				)
					continue;
				if (unchanged) continue;
				// Une sélection officielle sans personnalisation peut reprendre le verset entier.
				if (
					part.reference.startWord === null &&
					translated?.type === 'quran' &&
					translated.selection &&
					!translated.selection.isBruteForce &&
					!translated.selection.manualText &&
					!translated.inlineStyleRuns?.length &&
					!translated.wbwRanges?.length &&
					resolve?.(edition, tr, part)
				)
					delete translated.selection;
				if (translated?.wbwRanges)
					translated.wbwRanges = sliceWordLinks(translated.wbwRanges, offset, end);
			}
		}
		for (const [edition, translation] of Object.entries(this.translations)) {
			for (const [id, old] of previous) {
				const part = current.get(id);
				const translated = translation.parts[id];
				if (!part) {
					delete translation.parts[id];
					continue;
				}
				if (old.type === 'quran' && part.type !== 'quran') {
					const selection = translation.quranPart(id).selection;
					const text =
						resolve?.(edition, translation, old) ??
						(selection?.isBruteForce ? selection.manualText : '');
					translation.parts[id] = {
						type: part.type,
						text,
						inlineStyleRuns: translated.inlineStyleRuns
					};
				} else if (old.type !== 'quran' && part.type === 'quran') {
					const { text, inlineStyleRuns } = translation.textPart(id);
					translation.parts[id] = { type: 'quran', inlineStyleRuns };
					if (text) {
						const selection = translation.getOrCreateQuranSegment(id, Number.MAX_SAFE_INTEGER);
						selection.isBruteForce = true;
						selection.manualText = text;
					}
				} else if (old.type === 'quran' && part.type === 'quran') {
					if (
						old.reference.surah !== part.reference.surah ||
						old.reference.verse !== part.reference.verse
					)
						translation.parts[id] = { type: 'quran' };
				} else if (old.type !== 'quran' && part.type !== 'quran') {
					translation.textPart(id).type = part.type;
				}
				if (translated.wbwRanges && (old.type !== 'quran' || part.type !== 'quran')) {
					if (sameSpeechPartWords(old, part))
						translation.parts[id].wbwRanges = translated.wbwRanges;
					else delete translation.parts[id].wbwRanges;
				}
			}
			translation.ensureParts(next);
		}
		this.parts = next;
	}

	wbwTimestampsManuallyEdited: boolean = $state(false);
	alignmentMetadata: TranscriptAlignmentMetadata | null = $state(null);
	visualMerges: Record<string, string> = $state({});

	/**
	 * Crée un segment de discours à partir du texte et des timings fournis par le moteur.
	 * @param {number} startTime Début en millisecondes.
	 * @param {number} endTime Fin en millisecondes.
	 * @param {string | readonly SpeechPart[]} content Texte littéral ou portions identifiées.
	 * @param {Record<string, SpeechTranslation>} translations Traductions initialisées par le projet appelant.
	 * @param {boolean} comeFromIA Origine automatique du sous-titre.
	 * @param {number | null} confidence Confiance du moteur.
	 * @param {TranscriptAlignmentMetadata | null} alignmentMetadata Alignement mot par mot.
	 */
	constructor(
		startTime = 0,
		endTime = 0,
		content: string | readonly SpeechPart[] = '',
		translations: Record<string, SpeechTranslation> = {},
		comeFromIA = false,
		confidence: number | null = null,
		alignmentMetadata: TranscriptAlignmentMetadata | null = null
	) {
		super('', startTime, endTime, 'Subtitle', translations, comeFromIA, confidence);
		this.parts = typeof content === 'string' ? [textPart(content)] : withTextSlots(content);
		for (const translation of Object.values(translations)) translation.ensureParts(this.parts);
		this.alignmentMetadata = alignmentMetadata;
		if (this.alignmentMetadata) {
			this.alignmentMetadata = {
				...this.alignmentMetadata,
				timeFrom: timelineMsToSeconds(startTime),
				timeTo: timelineMsToSeconds(endTime),
				words: normalizeTranscriptWordTimings(
					this.alignmentMetadata.words,
					toSeconds(durationMs(this.duration)),
					this.alignmentMetadata.source === 'manual'
				)
			};
		}
	}

	/**
	 * Restaure le dictionnaire réactif des traductions et les timings relatifs sans consulter le projet actif.
	 * @param {Record<string, unknown>} data Données sérialisées du sous-titre.
	 * @returns {T} Sous-titre restauré.
	 */
	static override fromJSON<T extends SerializableBase>(data: Record<string, unknown>): T {
		const clip = super.fromJSON<T>(data);
		if (clip instanceof SpeechClip && clip.alignmentMetadata) {
			clip.alignmentMetadata = {
				...clip.alignmentMetadata,
				timeFrom: timelineMsToSeconds(clip.startTime),
				timeTo: timelineMsToSeconds(clip.endTime),
				words: normalizeTranscriptWordTimings(
					clip.alignmentMetadata.words,
					toSeconds(durationMs(clip.duration)),
					clip.alignmentMetadata.source === 'manual'
				)
			};
		}
		return clip;
	}

	/** @param {string} groupId Identifiant du groupe. @param {string} target Calque. @returns {void} */
	setVisualMerge(groupId: string, target: string): void {
		this.visualMerges[target] = groupId;
	}

	/** @returns {void} Retire la fusion de ce segment. */
	clearVisualMerge(): void {
		this.visualMerges = {};
	}

	/** @returns {boolean} Appartenance à un groupe visuel. */
	isVisuallyMerged(): boolean {
		return Object.keys(this.visualMerges).length > 0;
	}

	/**
	 * @param {Pick<SpeechClip, 'alignmentMetadata' | 'startTime' | 'timelineShift'>} initial Calage avant la saisie.
	 * @returns {void} Recale les mots du texte initial sur les bornes conservées par le montage.
	 */
	restoreTranscriptAlignment(
		initial: Pick<SpeechClip, 'alignmentMetadata' | 'startTime' | 'timelineShift'>
	): void {
		if (this.alignmentMetadata === initial.alignmentMetadata) return;
		// Un calage indépendant validé sur le texte restauré reste prioritaire.
		if (this.alignmentMetadata?.matchedText === this.text && this.alignmentMetadata.words.length)
			return;
		this.alignmentMetadata = initial.alignmentMetadata;
		// Deux rognages peuvent conserver la durée sans déplacer le son.
		this.retimeAlignmentAfterStartChange(
			initial.startTime + this.timelineShift - initial.timelineShift
		);
	}

	/** @param {number} previousStartTime Ancienne borne en ms. @returns {void} */
	private retimeAlignmentAfterStartChange(previousStartTime: number): void {
		if (!this.alignmentMetadata) return;

		const clipDurationSeconds = toSeconds(durationMs(this.duration));
		const offset = relativeTo(timelineMs(previousStartTime), timelineMs(this.startTime));
		const shiftedWords = this.alignmentMetadata.words.map((word) => ({
			...word,
			start: shiftWord(word.start, offset),
			end: shiftWord(word.end, offset)
		}));

		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: timelineMsToSeconds(this.startTime),
			timeTo: timelineMsToSeconds(this.endTime),
			words: normalizeTranscriptWordTimings(
				shiftedWords,
				clipDurationSeconds,
				this.alignmentMetadata.source === 'manual'
			)
		};
	}

	/** @returns {void} Recale les mots sur la nouvelle durée. */
	private retimeAlignmentAfterEndChange(): void {
		if (!this.alignmentMetadata) return;

		const clipDurationSeconds = toSeconds(durationMs(this.duration));
		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: timelineMsToSeconds(this.startTime),
			timeTo: timelineMsToSeconds(this.endTime),
			words: normalizeTranscriptWordTimings(
				this.alignmentMetadata.words,
				clipDurationSeconds,
				this.alignmentMetadata.source === 'manual'
			)
		};
	}

	/**
	 * Modifie les timings et leur alignement dans la même opération annulable.
	 * @param {number} newEndTime Nouvelle borne en millisecondes.
	 * @returns {boolean} Vrai si les bornes et leur alignement ont été modifiés.
	 */
	override setEndTime(newEndTime: number): boolean {
		return editDocument(this, 'set subtitle end', () => {
			super.setEndTime(newEndTime);
			if (this.endTime === normalizeTimeMs(newEndTime)) {
				this.retimeAlignmentAfterEndChange();
				super.markAsManualEdit();
				return true;
			}
			return false;
		});
	}

	/**
	 * Modifie les timings et leur alignement dans la même opération annulable.
	 * @param {number} newStartTime Nouvelle borne en millisecondes.
	 * @returns {boolean} Vrai si les bornes et leur alignement ont été modifiés.
	 */
	override setStartTime(newStartTime: number): boolean {
		return editDocument(this, 'set subtitle start', () => {
			const previousStartTime = this.startTime;
			super.setStartTime(newStartTime);
			if (this.startTime === normalizeTimeMs(newStartTime)) {
				this.retimeAlignmentAfterStartChange(previousStartTime);
				super.markAsManualEdit();
				return true;
			}
			return false;
		});
	}

	/**
	 * Recale le départ d'une copie de travail ou d'un clip dans la transaction de sa piste.
	 * @param {number} newStartTime Début en millisecondes.
	 * @returns {void}
	 */
	setStartTimeSilently(newStartTime: number): void {
		if (!Number.isFinite(newStartTime) || newStartTime > this.endTime) return;
		const previousStartTime = this.startTime;
		this.startTime = normalizeTimeMs(newStartTime);
		this.duration = durationBetweenMs(this.startTime, this.endTime);
		this.retimeAlignmentAfterStartChange(previousStartTime);
	}

	/**
	 * Recale la fin sans ouvrir d'historique pour les copies préparées hors de l'éditeur.
	 * @param {number} newEndTime Fin en millisecondes.
	 * @returns {void}
	 */
	setEndTimeSilently(newEndTime: number): void {
		if (!Number.isFinite(newEndTime) || newEndTime < this.startTime) return;
		this.endTime = normalizeTimeMs(newEndTime);
		this.duration = durationBetweenMs(this.startTime, this.endTime);
		this.retimeAlignmentAfterEndChange();
	}

	/**
	 * Copie les éditions communes sans dépendre de l'énumérabilité des propriétés réactives Svelte.
	 * @param {SpeechClip} clonedClip Destination déjà construite avec ses timings et traductions.
	 * @returns {void}
	 */
	protected copyEditingStateTo(clonedClip: SpeechClip): void {
		clonedClip.verseNumberStyles = $state.snapshot(this.verseNumberStyles);
		clonedClip.needsLongReview = this.needsLongReview;
		clonedClip.needsReview = this.needsReview;
		clonedClip.needsCoverageReview = this.needsCoverageReview;
		clonedClip.needsWbwTimestampReview = this.needsWbwTimestampReview;
		clonedClip.hasBeenVerified = this.hasBeenVerified;
		clonedClip.wbwTimestampsManuallyEdited = this.wbwTimestampsManuallyEdited;
		clonedClip.wordLinks = this.wordLinks?.slice();
		clonedClip.visualMerges = { ...this.visualMerges };
	}

	/** @param {number} newStartTime Début en ms. @param {number} newEndTime Fin en ms. @returns {SpeechClip} Copie indépendante. */
	cloneWithTimes(newStartTime: number, newEndTime: number): SpeechClip {
		const clonedClip = new SpeechClip(
			newStartTime,
			newEndTime,
			JSON.parse(JSON.stringify(this.parts)),
			Object.fromEntries(
				Object.entries(this.translations).map(([key, translation]) => [key, translation.clone()])
			),
			this.comeFromIA,
			this.confidence,
			this.alignmentMetadata ? JSON.parse(JSON.stringify(this.alignmentMetadata)) : null
		);

		this.copyEditingStateTo(clonedClip);
		return clonedClip;
	}
}

/**
 * Reconnaît les segments éditables sans inclure les silences ni les formules prédéfinies.
 * @param {unknown} clip Élément de piste.
 * @returns {boolean} Si le clip porte un texte éditable et des timings par mot.
 */
export function isTimedSubtitle(clip: unknown): clip is SubtitleClip | SpeechClip {
	return clip instanceof SubtitleClip || clip instanceof SpeechClip;
}
