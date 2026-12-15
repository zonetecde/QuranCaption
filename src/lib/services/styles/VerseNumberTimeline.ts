import type { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { projectOf } from '$lib/editor/session/projectSession';
import { isNonHafsRiwayah, RiwayahProvider } from '$lib/services/quran/RiwayahProvider';

/**
 * Résout le numéro ou la plage de versets selon la riwayah effective du clip.
 * @param {SubtitleClip} subtitle Sous-titre à résoudre.
 * @param {number} [time] Temps média en millisecondes, ou curseur courant.
 * @returns {number | string} Numéro affiché, ou une chaîne vide sans numéro disponible.
 */
export function getDisplayedVerseNumber(
	subtitle: SubtitleClip,
	time?: number,
	video = projectOf(subtitle)?.content.videoStyle,
	fade?: number
): number | string {
	const riwayah = video
		?.getStylesOfTarget('arabic')
		.getEffectiveValue('riwayah', subtitle.id, time, fade);
	if (isNonHafsRiwayah(riwayah)) {
		const slice = RiwayahProvider.getVerseSlice(
			riwayah,
			subtitle.surah,
			subtitle.verse,
			subtitle.startWordIndex,
			subtitle.endWordIndex,
			false
		);
		return slice?.targetAyahs.join('-') ?? '';
	}
	return subtitle.verse;
}
