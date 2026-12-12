import {
	type SpeechPart,
	type QuranPart,
	referenceKey,
	speechText,
	textPart,
	withTextSlots
} from '$lib/core/speechParts';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import { ClipWithTranslation, SubtitleClip } from './Clip.svelte';
import { VerseTranslation, Translation } from './Translation.svelte';
import { SerializableBase } from './misc/SerializableBase';
import { normalizeTranscriptWordTimings } from '$lib/services/TranscriptTiming';
import type { TranscriptAlignmentMetadata, VisualMergeMode } from '$lib/types/transcription';

export class SpeechClip extends ClipWithTranslation {
	static override __ignoredProperties = ['text', 'arabicInlineStyleRuns'];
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
	 * @param {(edition:string,translation:VerseTranslation,part:QuranPart)=>string} [resolve] Texte officiel lors d'une conversion en texte libre.
	 * @returns {void}
	 */
	setParts(
		parts: readonly SpeechPart[],
		resolve?: (edition: string, translation: VerseTranslation, part: QuranPart) => string
	): void {
		const next = withTextSlots(parts);
		const previous = new Map(this.parts.map((p) => [p.id, p]));
		const current = new Map(next.map((p) => [p.id, p]));
		for (const [edition, translation] of Object.entries(this.translations)) {
			if (!(translation instanceof VerseTranslation)) continue;
			for (const [id, old] of previous) {
				const part = current.get(id);
				const segment = translation.quranSegments[id];
				if (!part) {
					delete translation.partTexts[id];
					delete translation.quranSegments[id];
					delete translation.partStyles[id];
					delete translation.partWbwRanges[id];
					continue;
				}
				if (old.type === 'quran' && part.type !== 'quran') {
					translation.partTexts[id] =
						resolve?.(edition, translation, old) ??
						(segment?.isBruteForce ? segment.manualText : '');
					delete translation.quranSegments[id];
				} else if (old.type !== 'quran' && part.type === 'quran') {
					const text = translation.partTexts[id];
					if (text)
						translation.quranSegments[id] = {
							reference: referenceKey(part.reference),
							isBruteForce: true,
							manualText: text,
							startUnitIndex: 0,
							endUnitIndex: Number.MAX_SAFE_INTEGER
						};
					delete translation.partTexts[id];
				} else if (
					old.type === 'quran' &&
					part.type === 'quran' &&
					referenceKey(old.reference) !== referenceKey(part.reference)
				) {
					// Les bornes d'une édition ne s'appliquent pas à un autre verset.
					if (
						old.reference.surah !== part.reference.surah ||
						old.reference.verse !== part.reference.verse
					) {
						delete translation.quranSegments[id];
						delete translation.partStyles[id];
					} else if (segment) segment.reference = referenceKey(part.reference);
				}
				if (
					old.type === 'quran'
						? part.type !== 'quran' || referenceKey(old.reference) !== referenceKey(part.reference)
						: part.type === 'quran' || part.text !== old.text
				)
					delete translation.partWbwRanges[id];
			}
		}
		this.parts = next;
	}

	wbwTimestampsManuallyEdited: boolean = $state(false);
	alignmentMetadata: TranscriptAlignmentMetadata | null = $state(null);
	visualMergeGroupId: string | null = $state(null);
	visualMergeMode: VisualMergeMode | null = $state(null);

	/**
	 * Crée un segment de discours à partir du texte et des timings fournis par le moteur.
	 * @param {number} startTime Début en millisecondes.
	 * @param {number} endTime Fin en millisecondes.
	 * @param {string | readonly SpeechPart[]} content Texte littéral ou portions identifiées.
	 * @param {Record<string, Translation>} translations Traductions initialisées par le projet appelant.
	 * @param {boolean} comeFromIA Origine automatique du sous-titre.
	 * @param {number | null} confidence Confiance du moteur.
	 * @param {TranscriptAlignmentMetadata | null} alignmentMetadata Alignement mot par mot.
	 */
	constructor(
		startTime = 0,
		endTime = 0,
		content: string | readonly SpeechPart[] = '',
		translations: Record<string, Translation> = {},
		comeFromIA = false,
		confidence: number | null = null,
		alignmentMetadata: TranscriptAlignmentMetadata | null = null
	) {
		super('', startTime, endTime, 'Subtitle', translations, comeFromIA, confidence);
		this.parts = typeof content === 'string' ? [textPart(content)] : withTextSlots(content);
		this.alignmentMetadata = alignmentMetadata;
		if (this.alignmentMetadata) {
			this.alignmentMetadata = {
				...this.alignmentMetadata,
				timeFrom: startTime / 1000,
				timeTo: endTime / 1000,
				words: normalizeTranscriptWordTimings(
					this.alignmentMetadata.words,
					Math.max(0, (endTime - startTime) / 1000)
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
		if (clip instanceof SpeechClip && clip.translations instanceof Translation) {
			// Une instance de classe ne rend pas réactif le remplacement des traductions par langue.
			clip.translations = Object.fromEntries(
				Object.entries(clip.translations).filter(
					([, translation]) => translation instanceof Translation
				)
			);
		}
		if (clip instanceof SpeechClip && clip.alignmentMetadata) {
			clip.alignmentMetadata = {
				...clip.alignmentMetadata,
				timeFrom: clip.startTime / 1000,
				timeTo: clip.endTime / 1000,
				words: normalizeTranscriptWordTimings(
					clip.alignmentMetadata.words,
					Math.max(0, (clip.endTime - clip.startTime) / 1000)
				)
			};
		}
		return clip;
	}

	/** @param {string} groupId Identifiant du groupe. @param {VisualMergeMode} mode Cibles fusionnées. @returns {void} */
	setVisualMerge(groupId: string, mode: VisualMergeMode): void {
		this.visualMergeGroupId = groupId;
		this.visualMergeMode = mode;
	}

	/** @returns {void} Retire la fusion de ce segment. */
	clearVisualMerge(): void {
		this.visualMergeGroupId = null;
		this.visualMergeMode = null;
	}

	/** @returns {boolean} Appartenance à un groupe visuel. */
	isVisuallyMerged(): boolean {
		return !!this.visualMergeGroupId && !!this.visualMergeMode;
	}

	/** @param {number} previousStartTime Ancienne borne en ms. @returns {void} */
	private retimeAlignmentAfterStartChange(previousStartTime: number): void {
		if (!this.alignmentMetadata) return;

		const clipDurationSeconds = Math.max(0, (this.endTime - this.startTime) / 1000);
		const offsetSeconds = (previousStartTime - this.startTime) / 1000;
		const shiftedWords = this.alignmentMetadata.words.map((word, index) => ({
			...word,
			start: index === 0 ? 0 : word.start + offsetSeconds,
			end: word.end + offsetSeconds
		}));

		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: this.startTime / 1000,
			timeTo: this.endTime / 1000,
			words: normalizeTranscriptWordTimings(shiftedWords, clipDurationSeconds)
		};
	}

	/** @returns {void} Recale les mots sur la nouvelle durée. */
	private retimeAlignmentAfterEndChange(): void {
		if (!this.alignmentMetadata) return;

		const clipDurationSeconds = Math.max(0, (this.endTime - this.startTime) / 1000);
		this.alignmentMetadata = {
			...this.alignmentMetadata,
			timeFrom: this.startTime / 1000,
			timeTo: this.endTime / 1000,
			words: normalizeTranscriptWordTimings(this.alignmentMetadata.words, clipDurationSeconds)
		};
	}

	/**
	 * Modifie les timings et leur alignement dans la même opération annulable.
	 * @param {number} newEndTime Nouvelle borne en millisecondes.
	 * @returns {boolean} Vrai si les bornes et leur alignement ont été modifiés.
	 */
	override setEndTime(newEndTime: number): boolean {
		return ProjectHistoryManager.track('set subtitle end', () => {
			super.setEndTime(newEndTime);
			if (this.endTime === newEndTime) {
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
		return ProjectHistoryManager.track('set subtitle start', () => {
			const previousStartTime = this.startTime;
			super.setStartTime(newStartTime);
			if (this.startTime === newStartTime) {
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
		this.startTime = newStartTime;
		this.duration = this.endTime - newStartTime;
		this.retimeAlignmentAfterStartChange(previousStartTime);
	}

	/**
	 * Recale la fin sans ouvrir d'historique pour les copies préparées hors de l'éditeur.
	 * @param {number} newEndTime Fin en millisecondes.
	 * @returns {void}
	 */
	setEndTimeSilently(newEndTime: number): void {
		if (!Number.isFinite(newEndTime) || newEndTime < this.startTime) return;
		this.endTime = newEndTime;
		this.duration = newEndTime - this.startTime;
		this.retimeAlignmentAfterEndChange();
	}

	/**
	 * Copie les éditions communes sans dépendre de l'énumérabilité des propriétés réactives Svelte.
	 * @param {SpeechClip} clonedClip Destination déjà construite avec ses timings et traductions.
	 * @returns {void}
	 */
	protected copyEditingStateTo(clonedClip: SpeechClip): void {
		clonedClip.associatedImagePath = this.associatedImagePath;
		clonedClip.needsLongReview = this.needsLongReview;
		clonedClip.needsReview = this.needsReview;
		clonedClip.needsCoverageReview = this.needsCoverageReview;
		clonedClip.needsWbwTimestampReview = this.needsWbwTimestampReview;
		clonedClip.hasBeenVerified = this.hasBeenVerified;
		clonedClip.wbwTimestampsManuallyEdited = this.wbwTimestampsManuallyEdited;
		clonedClip.visualMergeGroupId = this.visualMergeGroupId;
		clonedClip.visualMergeMode = this.visualMergeMode;
	}

	/** @param {number} newStartTime Début en ms. @param {number} newEndTime Fin en ms. @returns {SpeechClip} Copie indépendante. */
	cloneWithTimes(newStartTime: number, newEndTime: number): SpeechClip {
		const clonedClip = new SpeechClip(
			newStartTime,
			newEndTime,
			JSON.parse(JSON.stringify(this.parts)),
			Object.fromEntries(
				Object.entries(this.translations).map(([key, translation]) => [
					key,
					typeof translation.clone === 'function'
						? translation.clone()
						: JSON.parse(JSON.stringify(translation))
				])
			),
			this.comeFromIA,
			this.confidence,
			this.alignmentMetadata ? JSON.parse(JSON.stringify(this.alignmentMetadata)) : null
		);

		this.copyEditingStateTo(clonedClip);
		return clonedClip;
	}
}

SerializableBase.registerChildClass(SpeechClip, 'translations', Translation);

/**
 * Reconnaît les segments éditables sans inclure les silences ni les formules prédéfinies.
 * @param {unknown} clip Élément de piste.
 * @returns {boolean} Si le clip porte un texte éditable et des timings par mot.
 */
export function isTimedSubtitle(clip: unknown): clip is SubtitleClip | SpeechClip {
	return clip instanceof SubtitleClip || clip instanceof SpeechClip;
}
