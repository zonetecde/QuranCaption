import { projectTask } from '../providers/projectTask';
import { projectChanged } from '$lib/editor/session/projectSession';
import type { Project } from '$lib/classes/project/Project';
import RiwayahProvider, {
	isNonHafsRiwayah,
	isRiwayah,
	type Riwayah
} from '$lib/services/quran/RiwayahProvider';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import type { SegmentationResponse, SegmentationRiwayah, SegmentationWordTimestamp } from './types';
import { compareVerseRefs, parseWordLocation } from '$lib/core/quran';

export const PROJECT_RIWAYAH: Record<SegmentationRiwayah, Riwayah> = {
	hafs: 'Hafs',
	warsh: 'Warsh',
	qalun: 'Qaloon',
	shuba: 'Shouba'
};

/** Lecture de la piste ou du sous-titre, sans assimiler une lecture inconnue à Hafs.
 * @param {Project} project Projet de récitation.
 * @param {{id:number,startTime:number}} [clip] Passage à vérifier.
 * @returns {Riwayah|null} Lecture effective, y compris celles sans identifiant QUD.
 */
export function projectReading(
	project: Project,
	clip?: { id: number; startTime: number }
): Riwayah | null {
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	if (!styles.findStyle('riwayah')) return 'Hafs';
	const reading = styles.getEffectiveValue('riwayah', clip?.id, clip?.startTime);
	return isRiwayah(reading) ? reading : null;
}

/** @param {Project} project Projet de récitation.
 * @param {{id:number,startTime:number}} [clip] Passage à vérifier.
 * @returns {SegmentationRiwayah|null} Lecture reconnue par QUD.
 */
export function segmentationReading(
	project: Project,
	clip?: { id: number; startTime: number }
): SegmentationRiwayah | null {
	const reading = projectReading(project, clip);
	return (
		(Object.keys(PROJECT_RIWAYAH) as SegmentationRiwayah[]).find(
			(key) => PROJECT_RIWAYAH[key] === reading
		) ?? null
	);
}

/** Normalizes QUA catalogue and API spellings to the aligner's supported values. */
export function normalizeSegmentationRiwayah(value: unknown): SegmentationRiwayah | null {
	if (typeof value !== 'string') return null;
	const normalized = value
		.toLowerCase()
		.replace(/[’']/g, '')
		.replace(/[^a-z]/g, '');
	if (normalized.includes('warsh')) return 'warsh';
	if (normalized.includes('qaloon') || normalized.includes('qalon') || normalized.includes('qalun'))
		return 'qalun';
	if (
		normalized.includes('shobah') ||
		normalized.includes('shubah') ||
		normalized.includes('shuba') ||
		normalized.includes('shouba')
	)
		return 'shuba';
	if (normalized.includes('hafs')) return 'hafs';
	return null;
}

/**
 * Converts native aligner references to internal Hafs coordinates without shifting audio timings.
 * @param {SegmentationResponse} response Native segmentation and word timings.
 * @param {SegmentationRiwayah | null | undefined} riwayah Reading used by the aligner.
 * @returns {Promise<SegmentationResponse>} Segmentation indexed by internal Hafs references.
 */
export async function normalizeRiwayahSegmentationResponse(
	response: SegmentationResponse,
	riwayah?: SegmentationRiwayah | null
): Promise<SegmentationResponse> {
	const reading = riwayah ? PROJECT_RIWAYAH[riwayah] : 'Hafs';
	if (!isNonHafsRiwayah(reading) || !Array.isArray(response.segments) || !response.segments.length)
		return response;
	await RiwayahProvider.prefetch(reading);

	/**
	 * Resolves a native word while preserving non-Quran subtitle references.
	 * @param {string | undefined} reference Native word reference or special subtitle type.
	 * @returns {{ locations: string[]; text?: string }} Internal word references and reading text.
	 */
	const resolveWord = (reference?: string): { locations: string[]; text?: string } => {
		const ref = parseWordLocation(reference);
		if (!ref) return { locations: reference == null ? [] : [reference] };
		const mapping = RiwayahProvider.getHafsWordMapping(reading, ref.surah, ref.verse, ref.word);
		// Never reuse an unmapped native coordinate as Hafs. The shared validator
		// rejects an empty endpoint or drops just the timings for an empty word reference.
		return mapping ?? { locations: [''] };
	};

	return {
		...response,
		segments: response.segments.map((segment) => {
			if (!segment || segment.error) return segment;
			const start = resolveWord(segment.ref_from);
			const end = resolveWord(segment.ref_to);
			const words: SegmentationWordTimestamp[] = [];
			let previousRef: ReturnType<typeof parseWordLocation> = null;
			let shared = false;
			for (const word of Array.isArray(segment.words) ? segment.words : []) {
				const ref = parseWordLocation(word?.location);
				const mapping = resolveWord(word?.location ?? '');
				shared ||= mapping.locations.length > 1;
				for (const location of mapping.locations) {
					const previous = words.at(-1);
					// A split reading word shares one Hafs position; actual repetitions stay separate.
					if (
						previous?.location === location &&
						ref &&
						previous.end <= word.start + 0.001 &&
						previousRef &&
						compareVerseRefs(previousRef, ref) < 0
					) {
						previous.start = Math.min(previous.start, word.start);
						previous.end = Math.max(previous.end, word.end);
						previous.word = `${previous.word ?? ''} ${mapping.text ?? word.word ?? ''}`.trim();
					} else {
						words.push({ ...word, location, word: mapping.text ?? word?.word });
					}
				}
				previousRef = ref;
			}
			return {
				...segment,
				ref_from: start.locations[0],
				ref_to: end.locations.at(-1),
				...(Array.isArray(segment.words) ? { words } : {}),
				...(shared ? { mappedReading: reading } : {})
			};
		})
	};
}

/** Applies the aligner's riwayah to Quran text rendering and its matching font. */
export async function applySegmentationRiwayahToProject(
	project: Project,
	riwayah: SegmentationRiwayah
): Promise<void> {
	const valid = projectTask(project);
	const reading = PROJECT_RIWAYAH[riwayah];
	if (isNonHafsRiwayah(reading)) await RiwayahProvider.prefetch(reading);
	if (valid()) applyLoadedRiwayah(project, riwayah);
}

/**
 * Applies a loaded reading and its matching font in the current transaction.
 * @param {Project} project Destination project.
 * @param {SegmentationRiwayah | Riwayah} riwayah Aligner identifier or project reading.
 * @returns {void}
 */
export function applyLoadedRiwayah(project: Project, riwayah: SegmentationRiwayah | Riwayah): void {
	const projectRiwayah = isRiwayah(riwayah) ? riwayah : PROJECT_RIWAYAH[riwayah];

	const arabicStyles = project.content.videoStyle.getStylesOfTarget('arabic');
	const style = arabicStyles.findStyle('riwayah');
	if (!style || style.value === projectRiwayah) return;
	const result = applyStyleMutation({
		videoStyle: project.content.videoStyle,
		style,
		target: 'arabic',
		clipIds: [],
		value: projectRiwayah,
		applyBaseValue: (value) => {
			style.value = value;
		}
	});
	if (result.refreshPreview) projectChanged(project, 'style');
}
