import { getVerseWordCount } from '$lib/core/quran';
import type { SegmentationSegment } from '$lib/services/segmentation/types';
import type { QuaRecitation } from './QuranicUniversalAudioService';

type Reciter = {
	slug: string;
	name_en: string;
	name_ar: string;
	rewayah: string;
	available_surahs: number[];
	stream_available_surahs: number[];
	timing_available_surahs: number[];
};

export type Recitation = Pick<
	QuaRecitation,
	'slug' | 'label' | 'chapters' | 'reciter' | 'riwayah'
> & { m4aChapters?: number[]; timedChapters?: number[] };

/**
 * Charge les sourates disponibles pour chaque récitateur de Listen2Quran.
 * @returns {Promise<Recitation[]>} Catalogue pour le sélecteur de récitations.
 */
export async function getListen2QuranRecitations(): Promise<Recitation[]> {
	const response = await fetch('https://listen2quran.app/api/v1/catalog.json');
	if (!response.ok) throw new Error('Listen2Quran HTTP ' + response.status);
	const { reciters }: { reciters: Reciter[] } = await response.json();
	return reciters
		.filter((item) => /^[a-z0-9-]+$/.test(item.slug) && item.available_surahs.length)
		.map((item) => ({
			slug: item.slug,
			label: item.name_en + ' · ' + item.name_ar,
			reciter: { reciter_id: item.slug, name_en: item.name_en, name_ar: item.name_ar },
			riwayah: item.rewayah,
			chapters: item.available_surahs,
			m4aChapters: item.stream_available_surahs,
			timedChapters: item.timing_available_surahs
		}));
}

/**
 * Regroupe les temps absolus de Listen2Quran par verset. Les mots du format
 * Preload sont exprimés en secondes relatives au début de leur verset.
 * @param {string} slug Identifiant du récitateur.
 * @param {number} surah Sourate demandée.
 * @returns {Promise<SegmentationSegment[]>} Sous-titres prêts pour l’import.
 */
export async function getListen2QuranSegments(
	slug: string,
	surah: number
): Promise<SegmentationSegment[]> {
	const response = await fetch(
		`https://listen2quraan.pages.dev/timing/${slug}/${String(surah).padStart(3, '0')}`
	);
	if (!response.ok) return [];
	const data: { surah: number; words: number[][] } = await response.json();
	if (data.surah !== surah || !Array.isArray(data.words)) return [];
	const segments: SegmentationSegment[] = [];
	for (let i = 0; i < data.words.length; ) {
		const [verse, , start] = data.words[i];
		const count = getVerseWordCount(surah, verse);
		if (!count || !Number.isFinite(start) || start < 0) return [];
		let end = start;
		const words = [];
		let aligned = true;
		while (i < data.words.length && data.words[i][0] === verse) {
			const [, word, from, to] = data.words[i++];
			if (!Number.isFinite(from) || !Number.isFinite(to) || from < start || to <= from) return [];
			end = Math.max(end, to);
			if (!Number.isInteger(word) || word < 1 || word > count) aligned = false;
			words.push({
				location: [surah, verse, word].join(':'),
				start: (from - start) / 1000,
				end: (to - start) / 1000
			});
		}
		// En cas de découpage différent du corpus local, garder le verset entier.
		segments.push({
			ref_from: [surah, verse, 1].join(':'),
			ref_to: [surah, verse, count].join(':'),
			time_from: start / 1000,
			time_to: end / 1000,
			words: aligned ? words : []
		});
	}
	return segments;
}
