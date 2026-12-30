import { applyTask } from '$lib/editor/session/taskLocks';
import { translationLock } from '$lib/editor/translations/translationEdits';
import { reviewAlignment } from './quality';
import {
	absoluteAt,
	durationBetween,
	relativeMs,
	relativeTo,
	shiftWord,
	timelineMs,
	timelineMsToSeconds,
	timelineSeconds,
	timelineSecondsToMs,
	toMs,
	toSeconds,
	wordTimeMs
} from '$lib/core/time';
import { getVerseWordCount, validQuranAlignment } from '$lib/core/quran';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { Quran } from '$lib/classes/quran/Quran';
import {
	AssetClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { type Translation } from '$lib/classes/translations/Translation.svelte';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import type {
	ApplySegmentationResponseParams,
	AutoSegmentationResult,
	PredefinedType,
	SegmentationClipTemplate,
	SegmentationDiagnosticCode,
	SegmentationSegment,
	SegmentationWordTimestamp,
	StoredAlignedSegment,
	VerseRef
} from './types';
import { detectCoverageGapIndices, parseVerseRef } from './verse-ref';
import { getPredefinedType } from './predefined';
import {
	buildStoredAlignedSegment,
	buildSubtitleAlignmentMetadata,
	closeWordGaps,
	filterWordsForVerse,
	getSegmentWords,
	splitWordsAtReferenceReset
} from './context';
import { resolveSubtitleOverlaps } from './timeline';
import { padLocalDraft } from './padding';
import { splitLocalTemplate } from './split';
import { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { TrackType } from '$lib/classes/enums';
import type { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { alignExistingSubtitles } from './align-existing';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { bindAnalyzedSubtitles } from '$lib/editor/subtitles/subtitleBindings';
import { applyLoadedRiwayah } from './riwayah';

/**
 * Rend la main au moteur de rendu toutes les {@link UI_YIELD_INTERVAL} itérations.
 *
 * Sur une longue sourate (Al-Baqara ≈ 286 versets → un millier de clips), la
 * construction puis la matérialisation des clips tournent en une seule tâche
 * synchrone : le navigateur ne peut jamais repeindre et l'app paraît figée.
 * Un `setTimeout(0)` périodique laisse l'UI respirer sans changer la logique.
 */
const UI_YIELD_INTERVAL = 25;
const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Marque les traductions d'un clip comme "to review".
 *
 * @param {SubtitleClip} clip Clip dont les traductions doivent être marquées.
 */
function markClipTranslationsForReview(clip: SubtitleClip, translations: ProjectTranslation): void {
	const addedEditions = translations.addedTranslationEditions;
	if (!addedEditions) return;

	for (const edition of addedEditions) {
		const translation = clip.translations[edition.name];
		if (translation) translation.status = 'to review';
	}
}

/**
 * Construit et ajoute un template de sous-titre Quran au plan de matérialisation.
 *
 * @param {Object} clipParams Paramètres du clip.
 * @param {SegmentationClipTemplate[]} clipTemplates Tableau de templates à remplir.
 */
async function pushSubtitleTemplate(
	clipParams: {
		segment: SegmentationSegment;
		startMs: number;
		endMs: number;
		surah: number;
		verseNumber: number;
		startIndex: number;
		endIndex: number;
		verse: Awaited<ReturnType<typeof Quran.getVerse>>;
		confidence: number | null;
		isLowConfidence: boolean;
		needsReview: boolean;
		needsCoverageReview: boolean;
	},
	clipTemplates: SegmentationClipTemplate[]
): Promise<void> {
	const {
		segment,
		startMs,
		endMs,
		surah,
		verseNumber,
		startIndex,
		endIndex,
		verse,
		confidence,
		isLowConfidence,
		needsReview,
		needsCoverageReview
	} = clipParams;

	if (!verse) return;
	const segmentWords = filterWordsForVerse(getSegmentWords(segment), surah, verseNumber);
	const wordGroups = splitWordsAtReferenceReset(segmentWords);
	if (wordGroups.length > 1) {
		const originS = segment.time_from ?? timelineMsToSeconds(startMs);
		for (const words of wordGroups) {
			const firstRef = parseVerseRef(words[0].location);
			const lastRef = parseVerseRef(words[words.length - 1].location);
			if (!firstRef || !lastRef) continue;

			const groupStartIndex = Math.max(startIndex, firstRef.word - 1);
			const groupEndIndex = Math.min(endIndex, lastRef.word - 1);
			if (groupStartIndex > groupEndIndex) continue;

			clipTemplates.push({
				kind: 'subtitle',
				segment,
				originalStartMs: Math.max(startMs, wordTimeMs(originS, words[0].start)),
				originalEndMs: Math.min(endMs, wordTimeMs(originS, words[words.length - 1].end)),
				surah,
				verseNumber,
				startIndex: groupStartIndex,
				endIndex: groupEndIndex,
				verse,
				confidence,
				isLowConfidence,
				needsReview,
				needsCoverageReview,
				segmentWords: words
			});
		}
		return;
	}

	clipTemplates.push({
		kind: 'subtitle',
		segment,
		originalStartMs: startMs,
		originalEndMs: endMs,
		surah,
		verseNumber,
		startIndex,
		endIndex,
		verse,
		confidence,
		isLowConfidence,
		needsReview,
		needsCoverageReview,
		segmentWords
	});
}

/**
 * Crée un SubtitleClip ou PredefinedSubtitleClip à partir d'un template
 * et l'ajoute à la timeline.
 *
 * @param {SegmentationClipTemplate} template Template à matérialiser.
 * @param {number} startMs Début effectif du clip.
 * @param {number} endMs Fin effective du clip.
 * @param {number} alignmentStartMs Début pour les métadonnées d'alignement.
 * @param {number} alignmentEndMs Fin pour les métadonnées d'alignement.
 * @param {string} segmentationSource Source de la segmentation.
 * @param {SegmentationSegment} segment Segment source original.
 * @param {number} segmentsApplied Compteur de segments appliqués (muté).
 * @param {number} lowConfidenceSegments Compteur low confidence (muté).
 * @param {number} coverageGapSegments Compteur coverage gap (muté).
 * @param {number} reviewSegments Compteur review (muté).
 * @param {StoredAlignedSegment[]} storedAlignedSegments Tableau de segments alignés (muté).
 */
async function materializeTemplate(
	translations: ProjectTranslation,
	subtitleTrack: SubtitleTrack,
	template: SegmentationClipTemplate,
	startMs: number,
	endMs: number,
	alignmentStartMs: number,
	alignmentEndMs: number,
	segmentationSource: 'api' | 'local' | 'import',
	segmentsApplied: { value: number },
	lowConfidenceSegments: { value: number },
	coverageGapSegments: { value: number },
	reviewSegments: { value: number },
	storedAlignedSegments: StoredAlignedSegment[],
	// Tableau plat de destination (PAS `subtitleTrack.clips` réactif) : on pousse
	// dans un array simple puis on l'assigne une seule fois côté appelant. Pousser
	// 1300+ clips dans le $state proxy déclenche autant de re-renders timeline →
	// c'était 95% du temps d'application.
	targetClips: Array<SubtitleClip | PredefinedSubtitleClip>
): Promise<void> {
	const segmentWords = closeWordGaps(template.segmentWords, segmentationSource);
	const alignmentSegment: SegmentationSegment = {
		...template.segment,
		time_from: timelineMsToSeconds(alignmentStartMs),
		time_to: timelineMsToSeconds(alignmentEndMs)
	};

	if (template.kind === 'predefined') {
		const clip = new PredefinedSubtitleClip(
			startMs,
			endMs,
			template.predefinedType,
			undefined,
			true,
			template.confidence,
			translations
		);
		clip.alignmentMetadata = buildSubtitleAlignmentMetadata(
			segmentationSource,
			alignmentSegment,
			segmentWords
		);
		reviewAlignment(clip, [template.segment]);
		targetClips.push(clip);
		const storedAlignedSegment = buildStoredAlignedSegment(
			clip.id,
			'Pre-defined Subtitle',
			startMs,
			endMs,
			alignmentSegment,
			segmentWords
		);
		if (storedAlignedSegment) {
			storedAlignedSegments.push(storedAlignedSegment);
		}
		segmentsApplied.value += 1;
		if (template.isLowConfidence) lowConfidenceSegments.value += 1;
		if (clip.needsReview) reviewSegments.value += 1;
		return;
	}

	// Subtitle Quran
	const arabicText: string = template.verse.getArabicTextBetweenTwoIndexes(
		template.startIndex,
		template.endIndex
	);
	const wbwTranslation: string[] = template.verse.getWordByWordTranslationBetweenTwoIndexes(
		template.startIndex,
		template.endIndex
	);
	if (
		segmentationSource === 'local' &&
		segmentWords.length < (template.segment.words?.length ?? 0)
	) {
		alignmentSegment.ref_from = `${template.surah}:${template.verseNumber}:${template.startIndex + 1}`;
		alignmentSegment.ref_to = `${template.surah}:${template.verseNumber}:${template.endIndex + 1}`;
		alignmentSegment.matched_text = arabicText;
	}

	const subtitlesProperties: {
		isFullVerse: boolean;
		isLastWordsOfVerse: boolean;
		translations: { [key: string]: Translation };
	} = await subtitleTrack.getSubtitlesProperties(
		template.verse,
		template.startIndex,
		template.endIndex,
		template.surah,
		translations
	);

	const clip: SubtitleClip = new SubtitleClip(
		startMs,
		endMs,
		template.surah,
		template.verseNumber,
		template.startIndex,
		template.endIndex,
		arabicText,
		wbwTranslation,
		subtitlesProperties.isFullVerse,
		subtitlesProperties.isLastWordsOfVerse,
		subtitlesProperties.translations,
		true,
		template.confidence
	);
	const clipDurationS = toSeconds(durationBetween(timelineMs(startMs), timelineMs(endMs)));
	const sourceStartS = template.segment.time_from ?? timelineMsToSeconds(alignmentStartMs);
	// Les mots MFA restent relatifs au segment source, même après découpage par verset.
	const wordOffset = relativeTo(timelineSeconds(sourceStartS), timelineMs(alignmentStartMs));
	const clampedWords =
		segmentWords.length > 0
			? segmentWords.map((word, index, arr) => {
					const localStart = shiftWord(word.start, wordOffset);
					const localEnd = shiftWord(word.end, wordOffset);
					return {
						...word,
						start:
							segmentationSource === 'import' && index === 0
								? 0
								: Math.max(0, Math.min(clipDurationS, localStart)),
						end:
							segmentationSource === 'import' && index === arr.length - 1
								? clipDurationS
								: Math.max(0, Math.min(clipDurationS, localEnd))
					};
				})
			: segmentWords;
	clip.alignmentMetadata = buildSubtitleAlignmentMetadata(
		segmentationSource,
		alignmentSegment,
		clampedWords
	);

	reviewAlignment(clip, [template.segment]);
	clip.needsWbwTimestampReview ||= template.needsReview;
	clip.needsCoverageReview ||= template.needsCoverageReview;
	if (clip.needsReview || clip.needsCoverageReview) {
		markClipTranslationsForReview(clip, translations);
	}

	targetClips.push(clip);
	const storedAlignedSegment = buildStoredAlignedSegment(
		clip.id,
		'Subtitle',
		startMs,
		endMs,
		alignmentSegment,
		segmentationSource === 'local' ? clampedWords : segmentWords
	);
	if (storedAlignedSegment) {
		storedAlignedSegments.push(storedAlignedSegment);
	}
	segmentsApplied.value += 1;
	if (template.isLowConfidence) lowConfidenceSegments.value += 1;
	if (template.needsCoverageReview) coverageGapSegments.value += 1;
	if (clip.needsReview) reviewSegments.value += 1;
}

/**
 * Traite un segment cross-verse en le découpant en plusieurs clips
 * (un par verset), en utilisant ou non les timestamps WBW.
 *
 * @param {Object} params Paramètres du segment à traiter.
 * @param {SegmentationClipTemplate[]} clipTemplates Tableau de templates à remplir.
 * @returns {Promise<void>}
 */
async function processCrossVerseSegment(
	params: {
		segment: SegmentationSegment;
		startMs: number;
		endMs: number;
		startRef: VerseRef;
		endRef: VerseRef;
		confidence: number | null;
		isLowConfidence: boolean;
		needsCoverageReview: boolean;
		segmentationSource: 'api' | 'local' | 'import';
		includeWbwTimestamps: boolean;
		modelName?: string | null;
	},
	clipTemplates: SegmentationClipTemplate[]
): Promise<void> {
	const {
		segment,
		startMs,
		endMs,
		startRef,
		endRef,
		confidence,
		isLowConfidence,
		needsCoverageReview,
		includeWbwTimestamps
	} = params;

	const segmentWords = getSegmentWords(segment);
	const useWbwBoundaries = includeWbwTimestamps && segmentWords.length > 0;
	const originS = segment.time_from ?? 0;

	const splitDefinitions: Array<{
		startMs: number;
		endMs: number;
		surah: number;
		verseNumber: number;
		startIndex: number;
		endIndex: number;
		wordCount: number;
	}> = [];
	let missingWbwBoundaries = false;

	for (let verseNumber = startRef.verse; verseNumber <= endRef.verse; verseNumber += 1) {
		const startIndex = verseNumber === startRef.verse ? startRef.word - 1 : 0;
		const endIndex =
			(verseNumber === endRef.verse
				? endRef.word
				: getVerseWordCount(startRef.surah, verseNumber)) - 1;
		splitDefinitions.push({
			startMs,
			endMs,
			surah: startRef.surah,
			verseNumber,
			startIndex,
			endIndex,
			wordCount: endIndex - startIndex + 1
		});
	}

	const totalWords = splitDefinitions.reduce((sum, def) => sum + def.wordCount, 0);
	if (splitDefinitions.length === 0 || totalWords === 0) return;

	if (useWbwBoundaries) {
		for (const def of splitDefinitions) {
			const verseWords = segmentWords
				.map((word) => ({ word, ref: parseVerseRef(word.location) }))
				.filter(
					(entry): entry is { word: SegmentationWordTimestamp; ref: VerseRef } =>
						entry.ref !== null &&
						entry.ref.surah === def.surah &&
						entry.ref.verse === def.verseNumber
				)
				.sort((left, right) => left.ref.word - right.ref.word);
			const targetStartWord = def.startIndex + 1;
			const targetEndWord = def.endIndex + 1;
			const startWord =
				verseWords.find((entry) => entry.ref.word === targetStartWord) ??
				verseWords.find((entry) => entry.ref.word >= targetStartWord);
			const endWord =
				[...verseWords].reverse().find((entry) => entry.ref.word === targetEndWord) ??
				[...verseWords].reverse().find((entry) => entry.ref.word <= targetEndWord);

			if (!startWord || !endWord) {
				missingWbwBoundaries = true;
				break;
			}

			const computedStartMs = wordTimeMs(originS, startWord.word.start);
			const computedEndMs = wordTimeMs(originS, endWord.word.end);
			def.startMs = Math.max(startMs, computedStartMs);
			def.endMs = Math.max(def.startMs, Math.min(endMs, computedEndMs));
		}
	}

	if (!useWbwBoundaries || missingWbwBoundaries) {
		const totalSpan = endMs - startMs + 1;
		let currentStart = startMs;

		for (let i = 0; i < splitDefinitions.length; i += 1) {
			const def = splitDefinitions[i];
			const remainingParts = splitDefinitions.length - i;
			const remainingSpan = endMs - currentStart + 1;
			const minRemaining = remainingParts - 1;
			let length = remainingSpan;

			if (i < splitDefinitions.length - 1) {
				const rawLength = Math.round((def.wordCount / totalWords) * totalSpan);
				const maxLength = Math.max(1, remainingSpan - minRemaining);
				length = Math.min(Math.max(1, rawLength), maxLength);
			}

			def.startMs = currentStart;
			def.endMs = currentStart + length - 1;
			currentStart = def.endMs + 1;
		}
	}

	for (const def of splitDefinitions) {
		const verse = await Quran.getVerse(def.surah, def.verseNumber);
		if (!verse) continue;
		await pushSubtitleTemplate(
			{
				segment,
				startMs: def.startMs,
				endMs: def.endMs,
				surah: def.surah,
				verseNumber: def.verseNumber,
				startIndex: def.startIndex,
				endIndex: def.endIndex,
				verse,
				confidence,
				isLowConfidence,
				needsReview: missingWbwBoundaries,
				needsCoverageReview
			},
			clipTemplates
		);
	}
}

/**
 * Applique une réponse de segmentation au projet : transforme les segments
 * en sous-titres sur la timeline.
 *
 * @param {ApplySegmentationResponseParams} params Paramètres de la réponse.
 * @returns {Promise<AutoSegmentationResult>} Résultat de l'opération.
 */
export async function applySegmentationResponseToProject(
	params: ApplySegmentationResponseParams
): Promise<AutoSegmentationResult> {
	const { project, isCurrent } = params;
	if (!isCurrent()) return { status: 'cancelled' };
	const headless = params.headless ?? false;
	const {
		response,
		cloudGpuFallbackToCpu,
		requestedMode,
		effectiveMode,
		segmentationSource,
		includeWbwTimestamps,
		modelName,
		device,
		riwayah,
		warningOverride
	} = params;

	if (response.error || (response.segments != null && !Array.isArray(response.segments))) {
		return {
			status: 'failed',
			message: response.error || get(LL).editor.segmentationFailed(),
			diagnostics: ['invalid_response']
		};
	}

	const rejected: SegmentationSegment[] = [];
	const diagnostics = new Set<SegmentationDiagnosticCode>();
	const segments: SegmentationSegment[] = [];
	for (const source of response.segments ?? []) {
		const segment = { ...source };
		if (typeof segment.ref_from !== 'string') segment.ref_from = undefined;
		if (typeof segment.ref_to !== 'string') segment.ref_to = undefined;
		const { time_from: start, time_to: end, ref_from: from, ref_to: to } = segment;
		if (
			segment.error ||
			!Number.isFinite(start) ||
			!Number.isFinite(end) ||
			start! < 0 ||
			Math.round(end! * 1000) <= Math.round(start! * 1000)
		) {
			diagnostics.add(segment.error ? 'segment_error' : 'invalid_segment_timing');
			rejected.push(segment);
			continue;
		}

		// Les phrases prédéfinies n'ont pas nécessairement de références coraniques.
		const predefined = getPredefinedType(from, segment.special_type);
		const words = segment.words ?? [];
		if (!predefined && !validQuranAlignment(from, to, words)) {
			// Seules des bornes invalides empêchent de retrouver le texte du passage.
			if (!validQuranAlignment(from, to, [])) {
				diagnostics.add('invalid_segment_reference');
				segment.error = get(LL).editor.quranReferenceInvalid({ reference: [from, to].join(' – ') });
				rejected.push(segment);
				continue;
			}
			diagnostics.add('invalid_word_reference');
			segment.words = [];
		} else if (
			!Array.isArray(words) ||
			words.some(
				(w) =>
					!Number.isFinite(w?.start) ||
					!Number.isFinite(w.end) ||
					w.start < 0 ||
					w.end <= w.start ||
					w.end > end! - start! + 0.001
			)
		) {
			diagnostics.add('invalid_word_timing');
			segment.words = [];
		}
		segments.push(segment);
	}
	if (!segments.length) {
		return {
			status: 'failed',
			message: rejected[0]?.error || get(LL).editor.segmentationFailed(),
			diagnostics: diagnostics.size ? [...diagnostics] : ['empty_response']
		};
	}
	segments.sort((a, b) => a.time_from! - b.time_from!);

	// Garde : s'assurer que le re-timing audio (lancé en parallèle) est terminé
	// avant de matérialiser les clips, pour que les timestamps coïncident avec
	// l'audio rejoué.
	if (params.audioNormalizationPromise) await params.audioNormalizationPromise;

	if (!isCurrent()) return { status: 'cancelled' };
	const { history } = getProjectSession(project);
	const subtitleTrack = project.content.timeline.getRecitationTrack();
	const lock = translationLock(project);
	if (lock) return { status: 'failed', message: lock, diagnostics: ['conflict'] };
	const audio = project.content.timeline.getMediaTrack(TrackType.Audio, params.audioTrackId);
	const sourceIds = new Set(params.audioClipIds);
	const sources = sourceIds.size
		? project.content.timeline.tracks
				.filter((t) => t.type === TrackType.Audio)
				.flatMap((t) => t.clips)
				.filter((clip): clip is AssetClip => clip instanceof AssetClip && sourceIds.has(clip.id))
		: [];
	await Quran.load();
	if (!isCurrent()) return { status: 'cancelled' };
	const gaps = await detectCoverageGapIndices(segments, {
		getVerseWordCount: async (surah, verse) => getVerseWordCount(surah, verse),
		getVerseCount: (surah) => Quran.getVerseCount(surah),
		getSurahCount: () => Quran.getSurahs().length
	});
	for (const index of gaps) segments[index].has_missing_words = true;
	if (['different', 'needs_confirmation'].includes(response.basmala_voice?.verdict ?? '')) {
		const opening = segments.find((s) => s.special_type === 'Basmala' || s.ref_from === '1:1:1');
		if (opening) opening.potentially_undersegmented = true;
	}
	if (params.subtitleApplicationMode === 'align') {
		const draft = subtitleTrack.clone();
		const alignedResult = alignExistingSubtitles({
			subtitleTrack: draft,
			segments,
			segmentationSource,
			projectTranslation: project.content.projectTranslation
		});
		// Un recalage sans correspondance ne doit pas effacer les anciens repères.
		if (!alignedResult.segmentsApplied && diagnostics.size) {
			return {
				status: 'failed',
				message: get(LL).editor.segmentationFailed(),
				diagnostics: [...diagnostics]
			};
		}
		const clips = draft.clips.filter(
			(c): c is SubtitleClip | PredefinedSubtitleClip =>
				c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip
		);
		padLocalDraft(clips, alignedResult.storedAlignedSegments, params.localOptions);
		if (
			!isCurrent() ||
			(params.confirmDraft &&
				!(await params.confirmDraft({ clips, rejected, warning: response.warning }))) ||
			!isCurrent() ||
			subtitleTrack.locked ||
			project.content.timeline.hasLockedTranslation()
		)
			return { status: 'cancelled' };
		return applyTask(project, () =>
			history.track('align existing subtitles', (): AutoSegmentationResult => {
				if ((segmentationSource === 'api' || params.applyReading) && riwayah)
					applyLoadedRiwayah(project, riwayah);
				subtitleTrack.clips = draft.clips;
				const clipsById = new Map(subtitleTrack.clips.map((clip) => [clip.id, clip]));
				for (const storedAlignedSegment of alignedResult.storedAlignedSegments) {
					const clip = clipsById.get(storedAlignedSegment.clipId);
					if (!clip) continue;
					storedAlignedSegment.startMs = clip.startTime;
					storedAlignedSegment.endMs = clip.endTime;
					if (clip.audioClipId == null) bindAnalyzedSubtitles([clip], sources);
				}
				const verseRange = VerseRange.getVerseRangeFromClips(
					subtitleTrack.clips.filter((clip) => clip instanceof SubtitleClip),
					0,
					subtitleTrack.getDuration().ms
				);
				project.detail.updateVideoDetailAttributesForTracks(audio, subtitleTrack);
				if (!headless) projectChanged(project, 'clips');
				project.content.segmentationContext = {
					mix: params.mix,
					audioId: response.audio_id ?? null,
					source: segmentationSource,
					effectiveMode,
					modelName: modelName ?? null,
					device: device ?? null,
					riwayah: riwayah ?? null,
					includeWbwTimestamps: true,
					alignedSegments: alignedResult.storedAlignedSegments
				};

				return {
					status: 'completed',
					diagnostics: [...diagnostics],
					segmentsApplied: alignedResult.segmentsApplied,
					lowConfidenceSegments: alignedResult.lowConfidenceSegments,
					coverageGapSegments: subtitleTrack.clips.filter(
						(clip) => clip instanceof SubtitleClip && clip.needsCoverageReview
					).length,
					verseRange,
					cloudGpuFallbackToCpu,
					warning: response.warning ?? warningOverride,
					requestedMode,
					effectiveMode
				};
			})
		);
	}
	const append = params.subtitleApplicationMode === 'append';
	let existingClips = append ? [...subtitleTrack.clips] : [];
	const appendOffsetMs = existingClips.length > 0 ? subtitleTrack.getDuration().ms + 1 : 0;
	const previousContext = project.content.segmentationContext;

	const segmentsApplied = { value: 0 };
	const lowConfidenceSegments = { value: 0 };
	let coverageGapSegmentsNum = 0;
	const reviewSegments = { value: 0 };
	const storedAlignedSegments: StoredAlignedSegment[] = [];
	let clipTemplates: SegmentationClipTemplate[] = [];

	const orderedSegments = segments;

	// Parcours des segments pour construire les templates
	for (let segmentIndex = 0; segmentIndex < orderedSegments.length; segmentIndex += 1) {
		if (segmentIndex > 0 && segmentIndex % UI_YIELD_INTERVAL === 0) await yieldToUi();
		if (!isCurrent()) return { status: 'cancelled' };
		const segment = orderedSegments[segmentIndex];
		if (params.localOptions) segment.segment ??= segmentIndex;

		const startMs: number = Math.max(0, timelineSecondsToMs(segment.time_from ?? 0));
		const endMs: number = Math.max(startMs, timelineSecondsToMs(segment.time_to ?? 0));
		const confidence: number | null = segment.confidence ?? null;
		const isLowConfidence: boolean = segment.confidence !== undefined && segment.confidence <= 0.75;
		const needsCoverageReview: boolean =
			segment.has_missing_words === true || segment.potentially_undersegmented === true;

		// Types prédéfinis (Basmala, Isti'adha, etc.)
		const predefinedType: PredefinedType | null = getPredefinedType(
			segment.ref_from,
			segment.special_type
		);
		if (predefinedType) {
			clipTemplates.push({
				kind: 'predefined',
				segment,
				originalStartMs: startMs,
				originalEndMs: endMs,
				predefinedType,
				confidence,
				isLowConfidence,
				segmentWords: getSegmentWords(segment)
			});
			continue;
		}

		const startRef: VerseRef | null = parseVerseRef(segment.ref_from);
		const endRef: VerseRef | null = parseVerseRef(segment.ref_to);
		if (!startRef || !endRef) {
			console.warn('Invalid verse reference:', segment);
			continue;
		}

		// Segment cross-verse (plusieurs versets dans un même segment)
		if (startRef.verse !== endRef.verse) {
			console.warn('Cross-verse segment detected, splitting into multiple clips', {
				segment,
				startRef,
				endRef
			});
			await processCrossVerseSegment(
				{
					segment,
					startMs,
					endMs,
					startRef,
					endRef,
					confidence,
					isLowConfidence,
					needsCoverageReview,
					segmentationSource,
					includeWbwTimestamps,
					modelName
				},
				clipTemplates
			);
			continue;
		}

		// Segment normal (dans un seul verset)
		const verse = await Quran.getVerse(startRef.surah, startRef.verse);
		if (!verse) {
			console.warn('Verse not found for segment:', segment);
			continue;
		}

		await pushSubtitleTemplate(
			{
				segment,
				startMs,
				endMs,
				surah: startRef.surah,
				verseNumber: startRef.verse,
				startIndex: startRef.word - 1,
				endIndex: endRef.word - 1,
				verse,
				confidence,
				isLowConfidence,
				needsReview: false,
				needsCoverageReview
			},
			clipTemplates
		);
	}

	const { maxWords, requireStopSign } = params.localOptions ?? {};
	if (maxWords) {
		clipTemplates = clipTemplates.flatMap((template) =>
			splitLocalTemplate(template, maxWords, !!requireStopSign)
		);
	}

	// Matérialisation dans un tableau plat (non réactif) — voir materializeTemplate.
	const builtClips: Array<SubtitleClip | PredefinedSubtitleClip> = [];
	const translations = params.previewClips
		? new ProjectTranslation()
		: project.content.projectTranslation.prepareClipTranslations();
	for (let templateIndex = 0; templateIndex < clipTemplates.length; templateIndex += 1) {
		if (templateIndex > 0 && templateIndex % UI_YIELD_INTERVAL === 0) await yieldToUi();
		const template = clipTemplates[templateIndex];
		if (!isCurrent()) return { status: 'cancelled' };
		await materializeTemplate(
			translations,
			subtitleTrack,
			template,
			template.originalStartMs,
			template.originalEndMs,
			template.originalStartMs,
			template.originalEndMs,
			segmentationSource,
			segmentsApplied,
			lowConfidenceSegments,
			{ value: coverageGapSegmentsNum },
			reviewSegments,
			storedAlignedSegments,
			builtClips
		);
	}

	// Récupération du compteur coverage gap
	coverageGapSegmentsNum = storedAlignedSegments.length > 0 ? 0 : coverageGapSegmentsNum; // reset - sera recalculé

	// Post-processing sur le tableau plat, puis UNE seule assignation réactive de
	// `subtitleTrack.clips` : la timeline/preview ne se re-render qu'une fois au
	// lieu d'une fois par clip.
	builtClips.sort((a, b) => a.startTime - b.startTime);
	resolveSubtitleOverlaps(builtClips);
	padLocalDraft(builtClips, storedAlignedSegments, params.localOptions);
	if (segmentationSource !== 'import') bindAnalyzedSubtitles(builtClips, sources);
	if (appendOffsetMs > 0) {
		for (const clip of builtClips) {
			const offset = relativeMs(appendOffsetMs);
			clip.startTime = toMs(absoluteAt(timelineMs(clip.startTime), offset));
			clip.endTime = toMs(absoluteAt(timelineMs(clip.endTime), offset));
			if (
				(clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip) &&
				clip.alignmentMetadata
			) {
				// Les mots restent relatifs au clip ; seuls les repères absolus sont décalés.
				const meta = clip.alignmentMetadata;
				meta.timeFrom = toSeconds(absoluteAt(timelineSeconds(meta.timeFrom), offset));
				meta.timeTo = toSeconds(absoluteAt(timelineSeconds(meta.timeTo), offset));
			}
		}
	}
	if (!isCurrent()) return { status: 'cancelled' };
	if (!builtClips.length)
		return {
			status: 'failed',
			message: get(LL).editor.segmentationFailed(),
			diagnostics: [...diagnostics, 'no_usable_clips']
		};
	if (params.previewClips) {
		params.previewClips.push(...builtClips);
		return { status: 'cancelled' };
	}
	if (segmentationSource === 'import') bindAnalyzedSubtitles(builtClips, sources);
	// Les repères de la récitation sont déjà placés au temps du clip audio.
	if (params.confirmAudioOverlap) {
		existingClips = subtitleTrack.clips.filter(
			(old) =>
				!builtClips.some((clip) => old.startTime < clip.endTime && clip.startTime < old.endTime)
		);
		const count = subtitleTrack.clips.length - existingClips.length;
		if (count && !(await params.confirmAudioOverlap(count))) return { status: 'cancelled' };
	}
	if (
		!isCurrent() ||
		(params.confirmDraft &&
			!(await params.confirmDraft({ clips: builtClips, rejected, warning: response.warning }))) ||
		!isCurrent() ||
		subtitleTrack.locked ||
		project.content.timeline.hasLockedTranslation()
	)
		return { status: 'cancelled' };
	return applyTask(project, () =>
		history.track('apply subtitles', (): AutoSegmentationResult => {
			if ((segmentationSource === 'api' || params.applyReading) && riwayah)
				applyLoadedRiwayah(project, riwayah);
			const combined = [...existingClips, ...builtClips];
			if (params.confirmAudioOverlap) combined.sort((a, b) => a.startTime - b.startTime);
			subtitleTrack.clips = combined;
			translations.applyDownloadedVerses(project);

			// Mise à jour des timestamps dans les segments alignés.
			// Index clip-par-id construit une seule fois : `getClipById` fait un scan
			// linéaire, donc le rappeler par segment donnait un coût O(n²) qui bloquait
			// le thread après l'affichage des cartes sur une longue sourate.
			const clipsById = new Map<number, (typeof subtitleTrack.clips)[number]>();
			for (const clip of subtitleTrack.clips) clipsById.set(clip.id, clip);
			for (const storedAlignedSegment of storedAlignedSegments) {
				const clip = clipsById.get(storedAlignedSegment.clipId);
				if (!clip) continue;
				storedAlignedSegment.startMs = clip.startTime;
				storedAlignedSegment.endMs = clip.endTime;
			}

			// Mise à jour de l'UI et du contexte
			const verseRange: VerseRange = VerseRange.getVerseRangeFromClips(
				subtitleTrack.clips.filter((clip) => clip.type === 'Subtitle') as SubtitleClip[],
				0,
				subtitleTrack.getDuration().ms
			);
			project.detail.updateVideoDetailAttributesForTracks(audio, subtitleTrack);
			if (!headless) projectChanged(project, 'clips');
			project.content.segmentationContext = {
				mix: params.mix,
				audioId: existingClips.length > 0 ? null : (response.audio_id ?? null),
				source: segmentationSource,
				effectiveMode,
				modelName: modelName ?? null,
				device: device ?? null,
				riwayah: riwayah ?? null,
				includeWbwTimestamps:
					includeWbwTimestamps ||
					((append || existingClips.length > 0) && previousContext.includeWbwTimestamps),
				alignedSegments: [
					...(append || existingClips.length > 0
						? previousContext.alignedSegments.filter((segment) => clipsById.has(segment.clipId))
						: []),
					...storedAlignedSegments
				]
			};

			// Compter les coverage gaps
			let coverageGapSegmentsResult = 0;
			for (const clip of subtitleTrack.clips) {
				if (clip instanceof SubtitleClip && clip.needsCoverageReview) {
					coverageGapSegmentsResult += 1;
				}
			}

			return {
				status: 'completed',
				diagnostics: [...diagnostics],
				segmentsApplied: segmentsApplied.value,
				lowConfidenceSegments: lowConfidenceSegments.value,
				coverageGapSegments: coverageGapSegmentsResult,
				verseRange,
				cloudGpuFallbackToCpu,
				warning: response.warning ?? warningOverride,
				requestedMode,
				effectiveMode
			};
		})
	);
}
