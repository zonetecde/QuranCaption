import { Clip, SubtitleClip, type VisualMergeMode } from '../../clips/Clip.svelte.js';

import type { SpeechClip } from '../../clips/SpeechClip.svelte';
export type TimedSubtitle = SubtitleClip | SpeechClip;
export type VisualMergeSelection<T extends TimedSubtitle = SubtitleClip> = {
	clips: T[];
	startIndex: number;
	endIndex: number;
};

export type VisualMergeGroup<T extends TimedSubtitle = SubtitleClip> = {
	groupId: string;
	mode: VisualMergeMode;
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

		const clipsWithIndexes = selection
			.map((clip) => ({
				clip,
				index: trackClips.indexOf(clip)
			}))
			.sort((left, right) => left.index - right.index);

		if (clipsWithIndexes.some(({ index }) => index === -1)) return null;
		if (!this.hasConsecutiveClips(clipsWithIndexes)) return null;

		return {
			clips: clipsWithIndexes.map(({ clip }) => clip),
			startIndex: clipsWithIndexes[0].index,
			endIndex: clipsWithIndexes[clipsWithIndexes.length - 1].index
		};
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
	 * Reconstruit le groupe de fusion visuelle auquel appartient un clip.
	 * @param {Clip[]} trackClips Clips présents sur la piste.
	 * @param {number} clipId Identifiant du clip recherché.
	 * @param {(clip: Clip) => boolean} accepts Type de segment accepté sur cette piste.
	 * @returns {VisualMergeGroup<T> | null} Groupe valide et contigu, ou `null`.
	 */
	static getGroupForClipId<T extends TimedSubtitle>(
		trackClips: Clip[],
		clipId: number,
		accepts: (clip: Clip) => clip is T
	): VisualMergeGroup<T> | null {
		const clip = trackClips.find((trackClip) => trackClip.id === clipId);
		if (!clip || !accepts(clip) || !clip.visualMergeGroupId || !clip.visualMergeMode) {
			return null;
		}

		const mergedClips = trackClips
			.map((trackClip, index) => ({ clip: trackClip, index }))
			.filter(
				(entry): entry is { clip: T; index: number } =>
					accepts(entry.clip) &&
					entry.clip.visualMergeGroupId === clip.visualMergeGroupId &&
					entry.clip.visualMergeMode === clip.visualMergeMode
			);

		if (mergedClips.length <= 1) return null;
		if (!this.hasConsecutiveClips(mergedClips)) return null;

		const firstClip = mergedClips[0].clip;
		const lastClip = mergedClips[mergedClips.length - 1].clip;
		return {
			groupId: clip.visualMergeGroupId,
			mode: clip.visualMergeMode,
			clips: mergedClips.map(({ clip: mergedClip }) => mergedClip),
			firstClip,
			lastClip,
			startTime: firstClip.startTime,
			endTime: lastClip.endTime
		};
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
	 * Vérifie la continuité des positions sur la piste et l'absence de trou entre les clips.
	 * @param {{ index: number; clip: Clip }[]} entries Clips triés sur la piste.
	 * @returns {boolean} Tous les clips se suivent.
	 */
	private static hasConsecutiveClips(entries: { index: number; clip: Clip }[]): boolean {
		return entries.every(({ index, clip }, i) => {
			const previous = entries[i - 1];
			return (
				!previous || (index === previous.index + 1 && this.sharesBoundary(previous.clip, clip))
			);
		});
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
			return currentClip.startWordIndex <= previousClip.endWordIndex + 1;
		}

		const startsNextVerse =
			previousClip.surah === currentClip.surah && currentClip.verse === previousClip.verse + 1;
		return startsNextVerse && previousClip.isLastWordsOfVerse && currentClip.startWordIndex === 0;
	}
}
