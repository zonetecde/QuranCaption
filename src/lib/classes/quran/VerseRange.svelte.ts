import { SerializableBase } from '../serialization/SerializableBase';
import { Quran } from './Quran';
import type { ExportState } from '../project/ProjectEditorState.svelte';
import type { SubtitleClip } from '../timeline/clips/Clip.svelte';

export type VideoVerseSelection = Pick<ExportState, 'videoStartTime' | 'videoEndTime'> &
	Partial<Pick<ExportState, 'exportRangeMode' | 'skipRanges'>>;

type VersePart = {
	surah: number;
	verseStart: number;
	verseEnd: number;
};

export class VerseRange extends SerializableBase {
	// Ex:
	// [ { surah: 1, verseStart: 1, verseEnd: 7 }, { surah: 2, verseStart: 1, verseEnd: 255 } ]
	parts: VersePart[] = $state([]);

	constructor(parts: VersePart[] = []) {
		super();
		this.parts = parts;
	}

	/**
	 * Calcule une plage de versets depuis des clips explicites.
	 * @param {SubtitleClip[]} subtitleClips Clips Quran du projet concerné.
	 * @param {number} startTime Début du segment.
	 * @param {number} endTime Fin du segment.
	 * @returns {VerseRange} Plage calculée sans lire le projet global.
	 */
	static getVerseRangeFromClips(
		subtitleClips: SubtitleClip[],
		startTime: number,
		endTime: number
	): VerseRange {
		const parts: VersePart[] = [];

		for (const subtitleClip of subtitleClips) {
			// Vérifie que le sous-titre est dans les limites du segment
			// Laisse une marge de 1 seconde pour considérer le sous-titre comme sélectionné
			if (!(subtitleClip.startTime >= startTime - 1000 && subtitleClip.endTime <= endTime + 1000)) {
				continue;
			}

			// Ajoute le sous-titre à la liste des parties
			const existingPart = parts.find((p) => p.surah === subtitleClip.surah);
			if (existingPart) {
				if (existingPart.verseEnd < subtitleClip.verse) {
					existingPart.verseEnd = subtitleClip.verse;
				}
				if (existingPart.verseStart > subtitleClip.verse) {
					existingPart.verseStart = subtitleClip.verse;
				}
			} else {
				parts.push({
					surah: subtitleClip.surah,
					verseStart: subtitleClip.verse,
					verseEnd: subtitleClip.verse
				});
			}
		}

		// Trie les parties par numéro de sourate
		parts.sort((a, b) => a.surah - b.surah);

		return new VerseRange(parts);
	}

	/**
	 * Regroupe uniquement les numéros consécutifs retenus pour le nom et le suivi de la vidéo.
	 * @param {SubtitleClip[]} clips Sous-titres coraniques du projet.
	 * @param {VideoVerseSelection} state Sélection vidéo et coupes éventuelles.
	 * @returns {VerseRange} Plages disjointes sans doublons de sous-titres.
	 */
	static forVideo(clips: SubtitleClip[], state: VideoVerseSelection): VerseRange {
		const skips = (state.exportRangeMode ?? 'time') === 'time' ? state.skipRanges : [];
		// Sans sélection enregistrée, l'export par lot couvre le projet entier.
		const end = state.videoEndTime || Infinity;
		const parts: VersePart[] = [];
		const retained = clips.filter((clip) => {
			if (clip.endTime <= state.videoStartTime || clip.startTime >= end) return false;
			// Une reprise au milieu d'un sous-titre coupé ne réintroduit pas sa fin isolée.
			const start = Math.max(clip.startTime, state.videoStartTime);
			return !skips?.some((skip) => skip.startTime <= start && start < skip.endTime);
		});
		retained.sort((a, b) => a.surah - b.surah || a.verse - b.verse);
		for (const { surah, verse } of retained) {
			const last = parts.at(-1);
			if (last?.surah === surah && verse <= last.verseEnd + 1) last.verseEnd = verse;
			else parts.push({ surah, verseStart: verse, verseEnd: verse });
		}
		return new VerseRange(parts);
	}

	public toString(): string {
		if (this.parts.length === 0) {
			return 'none';
		}

		return this.parts
			.map((part, i) => {
				const range =
					part.verseStart + (part.verseEnd !== part.verseStart ? '-' + part.verseEnd : '');
				if (this.parts[i - 1]?.surah === part.surah) return range;
				return `Surah ${Quran.getSurahsNames()[part.surah - 1].transliteration}: ${range}`;
			})
			.join(', ');
	}

	public toStringForExportFile(): string {
		return this.toString().replaceAll(':', '').replaceAll('Surah ', '');
	}

	public getRangeForSurah(surahNumber: number): { verseStart: number; verseEnd: number } {
		const part = this.parts.find((p) => p.surah === surahNumber);
		if (!part) return { verseStart: 1, verseEnd: Quran.getVerseCount(surahNumber) };

		// Une coupe peut séparer les versets retenus en plusieurs parties pour la même sourate.
		const last = this.parts.findLast((p) => p.surah === surahNumber)!;
		return { verseStart: part.verseStart, verseEnd: last.verseEnd };
	}
}
