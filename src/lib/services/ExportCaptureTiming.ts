import { wordTimeMs, timelineMsToSeconds } from '$lib/core/time';
import type { SubtitleClip } from '$lib/classes/Clip.svelte';
import type { SegmentationWordTimestamp } from '$lib/services/AutoSegmentation';
import { getTimedOverlayRanges, type TimedOverlayRange } from './TimedOverlayRanges';

/**
 * Calcule une capture à la fin de chaque sous-titre intersectant la plage d'images.
 * @param {readonly { startTime: number; endTime: number }[]} clips Sous-titres à exporter, hors silences.
 * @param {number} rangeStart Début inclus de la plage en millisecondes.
 * @param {number} rangeEnd Fin exclue de la plage en millisecondes.
 * @returns {number[]} Instants de capture ordonnés, à la fin de chaque sous-titre moins 1 ms.
 */
export function getSubtitleImageCaptureTimings(
	clips: readonly { startTime: number; endTime: number }[],
	rangeStart: number,
	rangeEnd: number
): number[] {
	if (!(rangeEnd > rangeStart)) return [];
	return clips
		.filter(
			(clip) =>
				clip.endTime > rangeStart && clip.startTime < rangeEnd && clip.endTime > clip.startTime
		)
		.sort((a, b) => a.startTime - b.startTime)
		.map((clip) => Math.max(clip.startTime, clip.endTime - 1));
}

/**
 * Calcule les instants d'overlay à matérialiser pendant l'export vidéo.
 *
 * L'export ne capture pas chaque frame de la vidéo. Il capture seulement des timings clés
 * (`uniqueSorted`), puis FFmpeg réutilise les PNG numérotés pour composer les fades.
 *
 * Pour le WBW, un clip de sous-titre peut contribuer à plusieurs captures si son groupe de merge
 * visuel arabe contient plusieurs segments. Le texte reste affiché une seule fois, mais chaque
 * mot conserve toutes ses occurrences temporelles pour que l'export capture le bon highlight au
 * bon instant, y compris sur les mots partagés entre deux segments merged.
 *
 * Règle importante pour les blanks:
 * - une frame blank est une frame sans sous-titre affiché, mais elle peut encore contenir des
 *   overlays visibles: custom text, nom de sourate, nom du récitant, etc.;
 * - chaque blank nécessaire doit rester dans `uniqueSorted`, même si elle est duplicable, parce que
 *   la boucle d'export doit créer physiquement le PNG numéroté attendu par FFmpeg;
 * - `imgWithNothingShown` contient la première blank source capturée pour un état visuel donné;
 * - `blankImgs` contient les timings numérotés qui doivent être créés par copie depuis cette source;
 * - l'état visuel d'une blank est identifié par `surah + overlays temporisés visibles`.
 *
 * Conséquence: deux blanks peuvent être dupliquées uniquement si elles ont exactement le même état
 * visuel. Une blank avec nom de sourate, nom du récitant ou custom text visible ne doit pas servir
 * de source à une blank où ces éléments sont absents, et inversement.
 */
export type ExportSubtitleCaptureClip = {
	startTime: number;
	endTime: number;
	kind: 'subtitle' | 'silence' | 'predefined';
	surah?: number;
	verse?: number;
	displayVerse?: number | string;
	id?: number;
	visualMergeGroupId?: string | null;
	visualMergeMode?: 'arabic' | 'translation' | 'both' | null;
	/**
	 * Timings WBW absolus à capturer pour ce clip.
	 *
	 * Quand le sous-titre appartient à un merge visuel arabe, cette liste peut agréger les
	 * timestamps de plusieurs clips du groupe. Le texte reste rendu une seule fois, mais chaque
	 * mot partagé conserve ses propres occurrences temporelles pour que l'export capture le bon
	 * highlight au bon moment.
	 */
	wbwHighlightTimings?: number[];
	wbwHiddenArabicTimings?: number[];
};

export type ExportSubtitleWbwSourceClip = Pick<
	SubtitleClip,
	'id' | 'startTime' | 'endTime' | 'visualMergeGroupId' | 'visualMergeMode'
> & {
	alignmentMetadata?: {
		timeFrom?: number;
		words: SegmentationWordTimestamp[];
	} | null;
};

export type ExportSubtitleWbwTimingOptions = {
	clip: ExportSubtitleWbwSourceClip;
	subtitleClips: ExportSubtitleWbwSourceClip[];
	isWbwEnabledForClipId: (clipId: number) => boolean;
	isShowCurrentWordOnlyEnabledForClipId?: (clipId: number) => boolean;
};

export type ExportTimedOverlayCaptureClip = {
	id: number | string;
	ranges?: TimedOverlayRange[] | null;
	startTime?: number | null;
	endTime?: number | null;
	alwaysShow: boolean;
	captureBoundariesWhenAlwaysShow?: boolean;
	preventBlankReuse?: boolean;
	isVisibleAt?: (timing: number) => boolean;
};

export type ExportCustomTextCaptureClip = ExportTimedOverlayCaptureClip;

export type BlankTimingMatch = {
	hasIt: boolean;
	key: string | null;
	surah: number | null;
};

/**
 * Indique si un overlay temporisé est visible à un instant donné.
 * - Un clip `alwaysShow` est ignoré par défaut car il n'introduit pas de variation temporelle
 *   utile pour l'optimisation des captures.
 * - Le clip doit avoir un intervalle valide (`startTime`/`endTime`) et le temps demandé
 *   doit être inclus dans cet intervalle.
 * - Si `isVisibleAt` est fourni, il agit comme garde-fou final (ex: dépendance au sous-titre actif).
 */
function isTimedOverlayVisibleAt(
	clip: ExportTimedOverlayCaptureClip,
	timing: number,
	ignoreAlwaysShow: boolean = true
): boolean {
	if (ignoreAlwaysShow && clip.alwaysShow) return false;
	const ranges = getTimedOverlayRanges(clip.ranges, clip.startTime, clip.endTime);
	if (!ranges.some((range) => timing >= range.startTime && timing <= range.endTime)) return false;
	if (clip.isVisibleAt && !clip.isVisibleAt(timing)) return false;
	return true;
}

/**
 * Indique si un overlay visible interdit la réutilisation d'une frame blank.
 * @param {number} timing Timing à tester.
 * @param {ExportTimedOverlayCaptureClip[]} timedOverlayClips Overlays temporisés.
 * @returns {boolean} `true` si la blank doit être capturée normalement.
 */
function hasBlankReuseBlockingOverlayAt(
	timing: number,
	timedOverlayClips: ExportTimedOverlayCaptureClip[]
): boolean {
	return timedOverlayClips.some(
		(clip) => clip.preventBlankReuse && isTimedOverlayVisibleAt(clip, timing, false)
	);
}

function isArabicVisualMergeClip(clip: ExportSubtitleWbwSourceClip): boolean {
	return clip.visualMergeMode === 'arabic' || clip.visualMergeMode === 'both';
}

function getSubtitleMergeGroupClips(
	clip: ExportSubtitleWbwSourceClip,
	subtitleClips: ExportSubtitleWbwSourceClip[]
): ExportSubtitleWbwSourceClip[] {
	if (!clip.visualMergeGroupId || !isArabicVisualMergeClip(clip)) {
		return [clip];
	}

	const mergedClips = subtitleClips.filter(
		(candidate) =>
			candidate.visualMergeGroupId === clip.visualMergeGroupId &&
			candidate.visualMergeMode === clip.visualMergeMode
	);

	return mergedClips.length > 0 ? mergedClips : [clip];
}

/**
 * Retourne les timings WBW d'un sous-titre pour l'export.
 *
 * Si le clip appartient à un merge visuel arabe, on agrège les timestamps WBW de tous les clips
 * du groupe au lieu de ne garder que le clip courant. Cela permet d'exporter une capture à chaque
 * changement de mot pertinent, y compris pour les mots partagés entre deux sous-titres merged.
 *
 * Le clip de référence sert uniquement à vérifier si le WBW est activé pour le groupe.
 *
 * @param {ExportSubtitleWbwTimingOptions} options Options de résolution des timings WBW.
 * @returns {number[] | undefined} Timings absolus en millisecondes, ou `undefined` si inactif.
 */
export function getExportWordByWordHighlightTimings({
	clip,
	subtitleClips,
	isWbwEnabledForClipId,
	isShowCurrentWordOnlyEnabledForClipId = () => false
}: ExportSubtitleWbwTimingOptions): number[] | undefined {
	if ((clip.alignmentMetadata?.words.length ?? 0) === 0) return undefined;

	const mergedClips = getSubtitleMergeGroupClips(clip, subtitleClips);
	if (!mergedClips.some((sourceClip) => isWbwEnabledForClipId(sourceClip.id))) return undefined;

	const timings = mergedClips.flatMap((sourceClip) => {
		if ((sourceClip.alignmentMetadata?.words.length ?? 0) === 0) return [];
		if (!isWbwEnabledForClipId(sourceClip.id)) return [];

		const baseTimeS =
			sourceClip.alignmentMetadata?.timeFrom ?? timelineMsToSeconds(sourceClip.startTime);
		const words = sourceClip.alignmentMetadata?.words ?? [];
		const wordStartTimings = words
			.map((word: SegmentationWordTimestamp) => Math.round(wordTimeMs(baseTimeS, word.start)))
			.filter((timing: number) => timing >= sourceClip.startTime && timing <= sourceClip.endTime);

		if (!isShowCurrentWordOnlyEnabledForClipId(sourceClip.id)) return wordStartTimings;

		return [
			...wordStartTimings,
			...getExportWordByWordHiddenArabicTimings({
				clip: sourceClip,
				subtitleClips: [sourceClip],
				isWbwEnabledForClipId,
				isShowCurrentWordOnlyEnabledForClipId
			})
		];
	});

	return timings.length > 0
		? Array.from(new Set<number>(timings)).sort((a, b) => a - b)
		: undefined;
}

/**
 * Retourne les timings WBW ou seul le texte arabe doit être masqué pendant l'export.
 *
 * Ces timings correspondent à la fin exacte d'un mot quand un trou existe avant le mot suivant.
 *
 * @param {ExportSubtitleWbwTimingOptions} options Options de résolution des timings WBW.
 * @returns {number[]} Timings absolus en millisecondes.
 */
export function getExportWordByWordHiddenArabicTimings({
	clip,
	subtitleClips,
	isWbwEnabledForClipId,
	isShowCurrentWordOnlyEnabledForClipId = () => false
}: ExportSubtitleWbwTimingOptions): number[] {
	if ((clip.alignmentMetadata?.words.length ?? 0) === 0) return [];

	const mergedClips = getSubtitleMergeGroupClips(clip, subtitleClips);
	const timings = mergedClips.flatMap((sourceClip) => {
		if ((sourceClip.alignmentMetadata?.words.length ?? 0) === 0) return [];
		if (!isWbwEnabledForClipId(sourceClip.id)) return [];
		if (!isShowCurrentWordOnlyEnabledForClipId(sourceClip.id)) return [];

		const baseTimeS =
			sourceClip.alignmentMetadata?.timeFrom ?? timelineMsToSeconds(sourceClip.startTime);
		const words = sourceClip.alignmentMetadata?.words ?? [];

		return words
			.slice(0, -1)
			.map((word, index) => {
				const timing = wordTimeMs(baseTimeS, word.end);
				const nextWordStartMs = wordTimeMs(baseTimeS, words[index + 1].start);
				return timing <= nextWordStartMs ? timing : null;
			})
			.filter(
				(timing): timing is number =>
					timing !== null && timing >= sourceClip.startTime && timing <= sourceClip.endTime
			);
	});

	return Array.from(new Set<number>(timings)).sort((a, b) => a - b);
}

/**
 * Construit une signature d'état déterministe des overlays temporisés visibles à un instant donné.
 *
 * Cette signature sert à comparer deux instants pendant un même sous-titre:
 * si la signature est identique, la frame peut être dupliquée; sinon une nouvelle capture est requise.
 */
export function getTimedOverlayStateAt(
	timing: number,
	timedOverlayClips: ExportTimedOverlayCaptureClip[],
	ignoreAlwaysShow: boolean = true
): string {
	// Analyse l'état des overlays temporisés à un instant donné.
	// Retourne une signature stable basée sur les overlays visibles.
	const visibleTimedOverlays: string[] = [];

	for (const clip of timedOverlayClips) {
		if (!isTimedOverlayVisibleAt(clip, timing, ignoreAlwaysShow)) continue;
		// Cle unique basée sur l'ID du clip et sa fenêtre temporelle.
		const ranges = getTimedOverlayRanges(clip.ranges, clip.startTime, clip.endTime);
		for (const range of ranges) {
			if (timing >= range.startTime && timing <= range.endTime) {
				visibleTimedOverlays.push(`${clip.id}-${range.startTime}-${range.endTime}`);
			}
		}
	}

	// Signature triée pour rester déterministe quel que soit l'ordre d'entrée.
	return visibleTimedOverlays.sort().join('|');
}

export function getCustomClipStateAt(
	timing: number,
	customTextClips: ExportCustomTextCaptureClip[]
): string {
	return getTimedOverlayStateAt(timing, customTextClips);
}

export function getBlankVisualStateKey(
	surah: number,
	timing: number,
	timedOverlayClips: ExportTimedOverlayCaptureClip[]
): string {
	const timedOverlayState = getTimedOverlayStateAt(timing, timedOverlayClips, false);
	return `surah:${surah}|overlays:${timedOverlayState}`;
}

/**
 * Génère une empreinte courte et déterministe pour une signature visuelle de blank.
 * @param {string} value Signature visuelle complète à condenser.
 * @returns {string} Empreinte FNV-1a 64 bits encodée en base 36.
 */
function hashBlankVisualStateKey(value: string): string {
	let hash = 14695981039346656037n;
	for (let index = 0; index < value.length; index++) {
		hash ^= BigInt(value.charCodeAt(index));
		hash = BigInt.asUintN(64, hash * 1099511628211n);
	}
	return hash.toString(36).padStart(13, '0');
}

export function getBlankImageFileName(blankVisualStateKey: string): string {
	return `blank_${hashBlankVisualStateKey(blankVisualStateKey)}`;
}

function getSurahFromBlankVisualStateKey(blankVisualStateKey: string): number | null {
	const match = /^surah:(-?\d+)\|/.exec(blankVisualStateKey);
	return match ? Number(match[1]) : null;
}

export function resolveCurrentSurahFromClips(
	clips: Array<Pick<ExportSubtitleCaptureClip, 'startTime' | 'endTime' | 'surah'>>,
	cursorPos: number
): number {
	const currentClip =
		clips.find((clip) => cursorPos >= clip.startTime && cursorPos <= clip.endTime) ?? null;

	if (typeof currentClip?.surah === 'number') {
		return currentClip.surah;
	}

	if (currentClip !== null) {
		// Prend d'abord le clip de sous-titre precedent autour du curseur.
		const currentIndex = clips.indexOf(currentClip);

		for (let i = currentIndex - 1; i >= 0; i--) {
			const clip = clips[i];
			if (typeof clip.surah === 'number') {
				return clip.surah;
			}
		}

		for (let i = currentIndex + 1; i < clips.length; i++) {
			const clip = clips[i];
			if (typeof clip.surah === 'number') {
				return clip.surah;
			}
		}
	} else {
		// Si on est dans un petit trou entre deux clips (souvent causé par des timings décimaux),
		// prendre d'abord le dernier sous-titre avant le curseur, sinon le prochain.
		const indexAfter = clips.findIndex((clip) => cursorPos < clip.startTime);

		if (indexAfter === -1) {
			for (let i = clips.length - 1; i >= 0; i--) {
				const clip = clips[i];
				if (typeof clip.surah === 'number') {
					return clip.surah;
				}
			}
		} else {
			for (let i = indexAfter - 1; i >= 0; i--) {
				const clip = clips[i];
				if (typeof clip.surah === 'number') {
					return clip.surah;
				}
			}

			for (let i = indexAfter; i < clips.length; i++) {
				const clip = clips[i];
				if (typeof clip.surah === 'number') {
					return clip.surah;
				}
			}
		}
	}

	return -1;
}

export function hasTiming(
	blankImgs: { [blankVisualStateKey: string]: number[] },
	t: number
): BlankTimingMatch {
	for (const [blankVisualStateKey, timings] of Object.entries(blankImgs)) {
		if (timings.includes(t)) {
			return {
				hasIt: true,
				key: blankVisualStateKey,
				surah: getSurahFromBlankVisualStateKey(blankVisualStateKey)
			};
		}
	}

	return { hasIt: false, key: null, surah: null };
}

export function hasBlankImg(
	imgWithNothingShown: { [blankVisualStateKey: string]: number },
	blankVisualStateKey: string | number
): boolean {
	if (typeof blankVisualStateKey === 'number') {
		return Object.keys(imgWithNothingShown).some(
			(key) => getSurahFromBlankVisualStateKey(key) === blankVisualStateKey
		);
	}

	return imgWithNothingShown[blankVisualStateKey] !== undefined;
}

/**
 * Indique si la fin du clip courant correspond a une transition interne d'un merge visuel.
 *
 * Dans ce cas, la frame de fin ne doit jamais etre traitee comme un `blank` reutilisable,
 * car une partie du contenu fusionne peut encore rester visible pendant la transition.
 *
 * @param {ExportSubtitleCaptureClip[]} clips Liste ordonnee des clips de capture.
 * @param {number} clipIndex Index du clip courant.
 * @returns {boolean} `true` si la fin du clip est une transition interne de merge visuel.
 */
function isInternalVisualMergeTransition(
	clips: ExportSubtitleCaptureClip[],
	clipIndex: number
): boolean {
	const currentClip = clips[clipIndex];
	const nextClip = clips[clipIndex + 1];

	if (currentClip?.kind !== 'subtitle' || nextClip?.kind !== 'subtitle') return false;
	if (
		!currentClip.visualMergeGroupId ||
		currentClip.visualMergeGroupId !== nextClip.visualMergeGroupId
	)
		return false;
	if (!currentClip.visualMergeMode || currentClip.visualMergeMode !== nextClip.visualMergeMode)
		return false;

	return nextClip.startTime <= currentClip.endTime + 1;
}

type CalculateCaptureTimingParams = {
	rangeStart: number;
	rangeEnd: number;
	fadeDuration: number;
	subtitleClips: ExportSubtitleCaptureClip[];
	timedOverlayClips: ExportTimedOverlayCaptureClip[];
	styleKeyframeTimings?: number[];
	videoClipChangeTimings?: number[];
	getCurrentSurah: (time: number) => number;
	showVerseNumber?: boolean;
};

export type ExportCaptureTimingResult = {
	uniqueSorted: number[];
	imgWithNothingShown: { [blankVisualStateKey: string]: number };
	blankImgs: { [blankVisualStateKey: string]: number[] };
	duplicableTimings: Map<number, number>;
	exactCaptureTimings: Set<number>;
	exactCaptureTimingValues: Map<number, number>;
	hiddenArabicTextTimings?: Set<number>;
	hiddenArabicTextTimingValues?: Map<number, number>;
	styleKeyframeTimings: Set<number>;
	videoClipChangeTimings?: Set<number>;
	verseNumberSilenceTimings?: Set<number>;
};

export type ExportFrameCaptureJob = {
	kind: 'capture';
	timing: number;
	captureTiming: number;
	imageIndex: number;
	fileName: string;
	isBlankImage: boolean;
	reusableBlankFileName: string | null;
	hideArabicText: boolean;
};

export type ExportFrameCopyJob = {
	kind: 'copy';
	timing: number;
	sourceFileName: string;
	targetFileName: number;
	reason: 'duplicable' | 'blank';
};

export type ExportBlankSourceJob = {
	kind: 'blankSource';
	timing: number;
	captureTiming: number;
	fileName: string;
	blankVisualStateKey: string;
};

export type ExportCaptureJobPlan = {
	blankSourceJobs: ExportBlankSourceJob[];
	captureJobs: ExportFrameCaptureJob[];
	copyJobs: ExportFrameCopyJob[];
	workerBuckets: ExportFrameCaptureJob[][];
	blankImageIndexes: number[];
	totalJobs: number;
};

type BuildExportCaptureJobPlanParams = {
	timings: ExportCaptureTimingResult;
	rangeStart: number;
	rangeEnd: number;
	fadeDuration: number;
	workerCount: number;
	isBlankCaptureTiming: (timing: number) => boolean;
	getReusableBlankFileName: (timing: number) => string | null;
	getBlankSourceCaptureTiming?: (timing: number) => number;
};

/**
 * Repere les transitions contigues qui affichent le meme numero de verset.
 * @param {ExportSubtitleCaptureClip[]} clips Clips de la piste dans leur ordre temporel.
 * @returns {{ boundaries: Set<number>; silences: Set<number> }} Index des fins et silences avec numero.
 */
function getVerseNumberContinuity(clips: ExportSubtitleCaptureClip[]) {
	const boundaries = new Set<number>();
	const silences = new Set<number>();
	let previous = -1;
	for (let index = 0; index < clips.length; index++) {
		const clip = clips[index];
		if (index > 0 && clip.startTime > clips[index - 1].endTime + 1) previous = -1;
		if (clip.kind === 'silence') continue;
		const verse = clip.displayVerse ?? clip.verse;
		if (clip.kind === 'subtitle' && clip.surah && verse !== undefined && verse !== '') {
			const left = clips[previous];
			if (left?.surah === clip.surah && (left.displayVerse ?? left.verse) === verse) {
				boundaries.add(previous);
				for (let silence = previous + 1; silence < index; silence++) silences.add(silence);
			}
			previous = index;
		} else {
			previous = -1;
		}
	}
	return { boundaries, silences };
}

export function calculateCaptureTimingsForRange({
	rangeStart,
	rangeEnd,
	fadeDuration,
	subtitleClips,
	timedOverlayClips,
	styleKeyframeTimings = [],
	videoClipChangeTimings = [],
	getCurrentSurah,
	showVerseNumber = false
}: CalculateCaptureTimingParams): ExportCaptureTimingResult {
	const timingsToTakeScreenshots: number[] = [rangeStart, rangeEnd];
	const verseContinuity = showVerseNumber ? getVerseNumberContinuity(subtitleClips) : null;
	const imgWithNothingShown: { [blankVisualStateKey: string]: number } = {}; // Timing ou rien n'est affiche (pour dupliquer)
	const blankImgs: { [blankVisualStateKey: string]: number[] } = {};
	// Map des timings duplicables: target -> source.
	const duplicableTimings: Map<number, number> = new Map();
	// Timings qui doivent etre captures sans avancer le curseur,
	// sinon on tombe dans le trou entre deux clips merges.
	const exactCaptureTimings: Set<number> = new Set();
	const exactCaptureTimingValues: Map<number, number> = new Map();
	const hiddenArabicTextTimings: Set<number> = new Set();
	const hiddenArabicTextTimingValues: Map<number, number> = new Map();
	const capturedStyleKeyframeTimings: Set<number> = new Set();
	const capturedVideoClipChangeTimings: Set<number> = new Set();

	function add(t: number | undefined | null) {
		if (t == null) return;
		if (t < rangeStart || t > rangeEnd) return;
		timingsToTakeScreenshots.push(Math.round(t));
	}

	function registerBlankTiming(timing: number, surah: number, visualStateTiming: number = timing) {
		const roundedTiming = Math.round(timing);
		if (hasBlankReuseBlockingOverlayAt(visualStateTiming, timedOverlayClips)) {
			add(roundedTiming);
			return;
		}

		const blankVisualStateKey = getBlankVisualStateKey(surah, visualStateTiming, timedOverlayClips);

		if (imgWithNothingShown[blankVisualStateKey] === undefined) {
			imgWithNothingShown[blankVisualStateKey] = roundedTiming;
		} else if (imgWithNothingShown[blankVisualStateKey] !== roundedTiming) {
			if (!blankImgs[blankVisualStateKey]) blankImgs[blankVisualStateKey] = [];
			if (!blankImgs[blankVisualStateKey].includes(roundedTiming)) {
				blankImgs[blankVisualStateKey].push(roundedTiming);
			}
		}

		add(roundedTiming);
	}

	// --- Sous-titres ---
	for (let clipIndex = 0; clipIndex < subtitleClips.length; clipIndex++) {
		const clip = subtitleClips[clipIndex];
		const { startTime, endTime } = clip;
		if (endTime < rangeStart || startTime > rangeEnd) continue;

		const duration = endTime - startTime;
		if (duration <= 0) continue;
		const nextClip = subtitleClips[clipIndex + 1];
		const endsInsideVisualMerge = isInternalVisualMergeTransition(subtitleClips, clipIndex);
		const endsInsideFullVisualMerge = endsInsideVisualMerge && clip.visualMergeMode === 'both';
		const keepsVerseNumberVisibleAtBoundary = verseContinuity?.boundaries.has(clipIndex);
		if (endsInsideVisualMerge && !endsInsideFullVisualMerge) {
			const roundedEndTime = Math.round(endTime);
			exactCaptureTimings.add(roundedEndTime);
			exactCaptureTimingValues.set(roundedEndTime, endTime);
		}
		if (keepsVerseNumberVisibleAtBoundary && !endsInsideFullVisualMerge) {
			// Capture le numéro seul à la frontière au lieu de copier une blank générique.
			const roundedEndTime = Math.round(endTime);
			exactCaptureTimings.add(roundedEndTime);
			exactCaptureTimingValues.set(roundedEndTime, endTime);
		}

		if (clip.kind !== 'silence') {
			const fadeInEnd = Math.min(startTime + fadeDuration, endTime);
			const fadeOutStart = endTime - fadeDuration;
			const wbwHighlightTimings = (clip.wbwHighlightTimings ?? []).filter(
				(timing) => timing >= startTime && timing <= endTime
			);
			const wbwHiddenArabicTimings = (clip.wbwHiddenArabicTimings ?? []).filter(
				(timing) => timing >= startTime && timing <= endTime
			);
			const hasWbwHighlightTimings = wbwHighlightTimings.length > 0;
			const hasStyleKeyframeBetweenFadeCaptures = styleKeyframeTimings.some(
				(timing) => timing > fadeInEnd && timing <= fadeOutStart
			);

			for (const timing of wbwHighlightTimings) {
				add(timing);
			}
			for (const timing of wbwHiddenArabicTimings) {
				const roundedTiming = Math.round(timing);
				add(timing);
				hiddenArabicTextTimings.add(roundedTiming);
				hiddenArabicTextTimingValues.set(roundedTiming, timing);
			}

			// Vérifier si on peut optimiser les captures pour ce sous-titre
			// L'idée : si les custom clips visibles sont identiques entre fadeInEnd et fadeOutStart,
			// on peut prendre une seule capture et la dupliquer, économisant du temps
			if (
				!hasWbwHighlightTimings &&
				!hasStyleKeyframeBetweenFadeCaptures &&
				Math.round(fadeOutStart) !== Math.round(endTime) &&
				fadeOutStart > startTime &&
				fadeInEnd !== fadeOutStart
			) {
				// Compare l'état des overlays temporels aux deux bornes utiles du sous-titre.
				const timedOverlayStateAtFadeInEnd = getTimedOverlayStateAt(fadeInEnd, timedOverlayClips);
				const timedOverlayStateAtFadeOutStart = getTimedOverlayStateAt(
					fadeOutStart,
					timedOverlayClips
				);

				// Si l'état est identique, une seule capture suffit.
				if (timedOverlayStateAtFadeInEnd === timedOverlayStateAtFadeOutStart) {
					add(fadeInEnd);
					// Ajoute la relation de duplication (target -> source).
					duplicableTimings.set(Math.round(fadeOutStart), Math.round(fadeInEnd));
				} else {
					// États différents, il faut capturer les deux timings.
					add(fadeInEnd);
					add(fadeOutStart);
				}
			} else {
				add(fadeInEnd);
				if (fadeOutStart > startTime) add(fadeOutStart);
			}

			if (!endsInsideFullVisualMerge) add(endTime);
		} else if (verseContinuity?.silences.has(clipIndex)) {
			add(startTime);
			add(endTime);
		} else {
			// Clip de silence: pas de bornes fade-in/fade-out à ajouter.
			const surah = getCurrentSurah(clip.startTime);
			registerBlankTiming(endTime, surah);
		}

		const endsIntoNextVisibleClip =
			nextClip && nextClip.kind !== 'silence' && nextClip.startTime <= endTime + 1;
		const startsAtNextVisibleClipBoundary =
			nextClip &&
			nextClip.kind !== 'silence' &&
			nextClip.startTime >= endTime &&
			nextClip.startTime <= endTime + 1;
		const shouldRegisterEndingBlank =
			clip.kind !== 'silence' &&
			!endsInsideVisualMerge &&
			!keepsVerseNumberVisibleAtBoundary &&
			(!endsIntoNextVisibleClip || (fadeDuration > 0 && startsAtNextVisibleClipBoundary));
		if (shouldRegisterEndingBlank) {
			const surah = getCurrentSurah(clip.startTime);
			registerBlankTiming(endTime, surah, endTime + 1);
		}
	}

	// --- Overlays temporisés (custom text + overlays globaux) ---
	for (const clip of timedOverlayClips) {
		const { alwaysShow } = clip;
		const ranges = getTimedOverlayRanges(clip.ranges, clip.startTime, clip.endTime);
		if (ranges.length === 0) continue;

		if (alwaysShow) {
			if (clip.captureBoundariesWhenAlwaysShow) {
				for (const range of ranges) {
					add(range.startTime);
					add(range.endTime);
				}
			}
			continue;
		}

		for (const range of ranges) {
			if (range.endTime < rangeStart || range.startTime > rangeEnd) continue;

			const fadeInEnd = Math.min(range.startTime + fadeDuration, range.endTime);
			add(fadeInEnd);

			const fadeOutStart = range.endTime - fadeDuration;
			if (fadeOutStart > range.startTime) add(fadeOutStart);

			add(range.endTime);
		}
	}

	for (const timing of styleKeyframeTimings) {
		if (timing < rangeStart || timing > rangeEnd) continue;
		const roundedTiming = Math.round(timing);
		capturedStyleKeyframeTimings.add(roundedTiming);
		add(roundedTiming);
	}

	for (const timing of videoClipChangeTimings) {
		if (timing < rangeStart || timing > rangeEnd) continue;
		const roundedTiming = Math.round(timing);
		capturedVideoClipChangeTimings.add(roundedTiming);
		add(roundedTiming);
	}

	const uniqueSorted = Array.from(new Set(timingsToTakeScreenshots))
		.filter((t) => t >= rangeStart && t <= rangeEnd)
		.sort((a, b) => a - b);

	const verseNumberSilenceTimings = new Set<number>();
	if (verseContinuity) {
		const silences = Array.from(verseContinuity.silences, (index) => subtitleClips[index]);
		let index = 0;
		for (const timing of uniqueSorted) {
			while (silences[index] && Math.round(silences[index].endTime) < timing) index++;
			const silence = silences[index];
			if (!silence || Math.round(silence.startTime) > timing) continue;
			verseNumberSilenceTimings.add(timing);
			exactCaptureTimingValues.set(
				timing,
				Math.max(silence.startTime, Math.min(timing, silence.endTime))
			);
		}
	}

	return {
		uniqueSorted,
		verseNumberSilenceTimings,
		imgWithNothingShown,
		blankImgs,
		duplicableTimings,
		exactCaptureTimings,
		exactCaptureTimingValues,
		hiddenArabicTextTimings,
		hiddenArabicTextTimingValues,
		styleKeyframeTimings: capturedStyleKeyframeTimings,
		videoClipChangeTimings: capturedVideoClipChangeTimings
	};
}

/**
 * Transforme les timings d'export en jobs de capture, copie et blanks partagés.
 *
 * Les index PNG sont les timestamps relatifs à la plage exportée. Les copies attendent que les
 * sources produites par les workers existent.
 *
 * @param {BuildExportCaptureJobPlanParams} params Données de timing et callbacks de contexte.
 * @returns {ExportCaptureJobPlan} Plan de travail prêt à exécuter.
 */
export function buildExportCaptureJobPlan({
	timings,
	rangeStart,
	rangeEnd,
	fadeDuration,
	workerCount,
	isBlankCaptureTiming,
	getReusableBlankFileName,
	getBlankSourceCaptureTiming = (timing) => timing
}: BuildExportCaptureJobPlanParams): ExportCaptureJobPlan {
	const captureJobs: ExportFrameCaptureJob[] = [];
	const copyJobs: ExportFrameCopyJob[] = [];
	const blankImageIndexes = new Set<number>();
	const imageIndexesByTiming = new Map<number, number>();
	const normalizedWorkerCount = Math.max(1, Math.floor(workerCount));
	const workerBuckets: ExportFrameCaptureJob[][] = Array.from(
		{ length: normalizedWorkerCount },
		() => []
	);

	for (let index = 0; index < timings.uniqueSorted.length; index++) {
		const timing = timings.uniqueSorted[index];
		const relativeTiming = Math.max(Math.round(timing - rangeStart), 0);
		let hiddenTextDuration = 0;
		if (timings.hiddenArabicTextTimings?.has(timing)) {
			const availableDuration = (timings.uniqueSorted[index + 1] ?? timing) - timing;
			// Réserve du temps pour le mot visible si le fondu ne tient pas dans l'intervalle.
			hiddenTextDuration =
				availableDuration > fadeDuration ? fadeDuration : Math.floor(availableDuration / 2);
		}
		if (hiddenTextDuration > 0) {
			const job: ExportFrameCaptureJob = {
				kind: 'capture',
				timing,
				captureTiming: timings.hiddenArabicTextTimingValues?.get(timing) ?? timing,
				imageIndex: relativeTiming,
				fileName: `${relativeTiming}`,
				isBlankImage: false,
				reusableBlankFileName: getReusableBlankFileName(timing),
				hideArabicText: true
			};
			captureJobs.push(job);

			const rangeDuration = Math.max(1, rangeEnd - rangeStart);
			const bucketIndex = Math.min(
				normalizedWorkerCount - 1,
				Math.max(0, Math.floor(((timing - rangeStart) / rangeDuration) * normalizedWorkerCount))
			);
			workerBuckets[bucketIndex].push(job);
		}

		const imageIndex = relativeTiming + hiddenTextDuration;
		imageIndexesByTiming.set(timing, imageIndex);
		const blankTimingInfo = hasTiming(timings.blankImgs, timing);
		const isVideoClipChange = timings.videoClipChangeTimings?.has(timing) ?? false;
		const keepsVerseNumber = timings.verseNumberSilenceTimings?.has(timing);
		const isBlankImage = !keepsVerseNumber && !isVideoClipChange && isBlankCaptureTiming(timing);

		if (isBlankImage) {
			blankImageIndexes.add(imageIndex);
		}

		const sourceTimingForDuplication = timings.duplicableTimings.get(timing);
		const sourceIndex =
			sourceTimingForDuplication !== undefined
				? imageIndexesByTiming.get(sourceTimingForDuplication)
				: undefined;
		if (!isVideoClipChange && sourceIndex !== undefined) {
			copyJobs.push({
				kind: 'copy',
				timing,
				sourceFileName: `${sourceIndex}`,
				targetFileName: imageIndex,
				reason: 'duplicable'
			});
		} else if (
			!isVideoClipChange &&
			blankTimingInfo.hasIt &&
			blankTimingInfo.key &&
			hasBlankImg(timings.imgWithNothingShown, blankTimingInfo.key)
		) {
			copyJobs.push({
				kind: 'copy',
				timing,
				sourceFileName: getBlankImageFileName(blankTimingInfo.key),
				targetFileName: imageIndex,
				reason: 'blank'
			});
		} else {
			const captureTiming =
				timings.exactCaptureTimingValues.get(timing) ??
				(isBlankImage || timings.exactCaptureTimings.has(timing) ? timing : timing + 1);
			const job: ExportFrameCaptureJob = {
				kind: 'capture',
				timing,
				captureTiming,
				imageIndex,
				fileName: `${imageIndex}`,
				isBlankImage,
				reusableBlankFileName:
					isBlankImage || isVideoClipChange || keepsVerseNumber
						? null
						: getReusableBlankFileName(timing),
				hideArabicText: false
			};
			captureJobs.push(job);

			const rangeDuration = Math.max(1, rangeEnd - rangeStart);
			const bucketIndex = Math.min(
				normalizedWorkerCount - 1,
				Math.max(0, Math.floor(((timing - rangeStart) / rangeDuration) * normalizedWorkerCount))
			);
			workerBuckets[bucketIndex].push(job);
		}
	}

	const blankSourceJobs = Object.entries(timings.imgWithNothingShown).map(
		([blankVisualStateKey, timing]) => ({
			kind: 'blankSource' as const,
			timing,
			captureTiming: getBlankSourceCaptureTiming(timing),
			fileName: getBlankImageFileName(blankVisualStateKey),
			blankVisualStateKey
		})
	);

	return {
		blankSourceJobs,
		captureJobs,
		copyJobs,
		workerBuckets,
		blankImageIndexes: Array.from(blankImageIndexes).sort((a, b) => a - b),
		totalJobs: blankSourceJobs.length + captureJobs.length + copyJobs.length
	};
}
