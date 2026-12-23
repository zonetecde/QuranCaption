import { continuesVerse } from '$lib/core/quran';
import { Clip, SubtitleClip } from '../../clips/Clip.svelte.js';

import type { SpeechClip } from '../../clips/SpeechClip.svelte';
export type TimedSubtitle = SubtitleClip | SpeechClip;
export type VisualMergeSelection<T extends TimedSubtitle = SubtitleClip> = {
	clips: T[];
	startIndex: number;
	endIndex: number;
};

export type VisualMergeGroup<T extends TimedSubtitle = SubtitleClip> = {
	groupId: string;
	target: string;
	clips: T[];
	firstClip: T;
	lastClip: T;
	startTime: number;
	endTime: number;
};

/** Centralise les règles de lecture propres aux groupes de fusion visuelle. */
export class SubtitleVisualMergeService {
	/**
	 * Normalise une sélection selon l'ordre de la timeline et vérifie sa continuité.
	 * @param {Clip[]} trackClips Clips présents sur la piste.
	 * @param {T[]} selection Sélection à contrôler.
	 * @returns {VisualMergeSelection | null} Sélection normalisée ou `null` lorsqu'elle est invalide.
	 */
	static getSelection<T extends TimedSubtitle>(
		trackClips: Clip[],
		selection: T[]
	): VisualMergeSelection<T> | null {
		if (selection.length <= 1) {
			return null;
		}

		const selected = new Set<Clip>(selection);
		if (selected.size !== selection.length) return null;
		const startIndex = trackClips.findIndex((clip) => selected.has(clip));
		if (startIndex < 0) return null;
		const endIndex = startIndex + selection.length - 1;
		if (endIndex >= trackClips.length) return null;
		for (let index = startIndex + 1; index <= endIndex; index++) {
			if (
				!selected.has(trackClips[index]) ||
				!this.sharesBoundary(trackClips[index - 1], trackClips[index])
			)
				return null;
		}
		return { clips: trackClips.slice(startIndex, endIndex + 1) as T[], startIndex, endIndex };
	}

	/**
	 * Vérifie qu'une suite de clips conserve une continuité logique de mots coraniques.
	 * @param {SubtitleClip[]} clips Clips triés dans l'ordre de la timeline.
	 * @returns {boolean} `true` lorsque la fusion arabe est autorisée.
	 */
	static canUseArabicMerge(clips: SubtitleClip[]): boolean {
		for (let index = 1; index < clips.length; index++) {
			if (!this.areArabicRangesContinuous(clips[index - 1], clips[index])) return false;
		}

		return true;
	}

	/**
	 * Vérifie la continuité temporelle avec la convention des bornes inclusives.
	 * @param {Clip} previous Clip à gauche.
	 * @param {Clip} next Clip à droite.
	 * @returns {boolean} Les deux clips partagent une frontière.
	 */
	static sharesBoundary(previous: Clip, next: Clip): boolean {
		return next.startTime - previous.endTime <= 1;
	}

	/**
	 * Vérifie la continuité entre deux plages de mots coraniques adjacentes.
	 * @param {SubtitleClip} previousClip Plage précédente.
	 * @param {SubtitleClip} currentClip Plage suivante.
	 * @returns {boolean} `true` lorsqu'aucun mot ni verset n'est sauté.
	 */
	private static areArabicRangesContinuous(
		previousClip: SubtitleClip,
		currentClip: SubtitleClip
	): boolean {
		if (previousClip.surah === currentClip.surah && previousClip.verse === currentClip.verse) {
			return (
				continuesVerse(previousClip, currentClip, currentClip.startTime - previousClip.endTime) &&
				currentClip.startWordIndex <= previousClip.endWordIndex + 1
			);
		}

		const startsNextVerse =
			previousClip.surah === currentClip.surah && currentClip.verse === previousClip.verse + 1;
		return startsNextVerse && previousClip.isLastWordsOfVerse && currentClip.startWordIndex === 0;
	}
}
