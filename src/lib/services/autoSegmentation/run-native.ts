import { getVerseWordCount, getVerseCount, parseVerseKey } from '$lib/core/quran';
import { TrackType } from '$lib/classes/enums';
import { timelineAtSource, timelineMs, sourceMs, toMs } from '$lib/core/time';
import { projectTask } from '../providers/projectTask';
import { bindAnalyzedSubtitles } from '$lib/editor/subtitleBindings';
import { getProjectSession, projectChanged } from '$lib/editor/projectSession';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { Quran } from '$lib/classes/Quran';
import { AssetClip, PredefinedSubtitleClip, SilenceClip, SubtitleClip } from '$lib/classes';
import type { Project } from '$lib/classes/Project';
import { VerseRange } from '$lib/classes/VerseRange.svelte';
import { Mp3QuranService } from '$lib/services/Mp3QuranService';
import { QdcRecitationService } from '$lib/services/QdcRecitationService';
import type { AutoSegmentationResult } from './types';
import { closeSmallSubtitleGaps, insertSilenceClips } from './timeline';
import { normalizeAudioForProject } from './audio-normalize.svelte';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/AutoSegmentationExecutionCoordinator';

type NativeTimingOptions = {
	confirmOverwrite?: () => Promise<boolean>;
	onLoading?: (message: string) => void;
};

/**
 * Gère le flux de segmentation "Native" en utilisant les données de timing
 * de Mp3Quran ou Quran.com.
 *
 * @param {Project} project Document cible.
 * @param {NativeTimingOptions} options Politique de remplacement et progression.
 * @param {number} [targetAssetId] ID de l'asset audio cible (optionnel).
 * @returns {Promise<AutoSegmentationResult | null>} Résultat ou null.
 */
async function runNativeSegmentationCore(
	project: Project,
	targetAssetId?: number,
	options: NativeTimingOptions = {}
): Promise<AutoSegmentationResult | null> {
	const isCurrent = projectTask(project);
	const audioTrack = project.content.timeline.getMediaTrack(TrackType.Audio);
	let targetClip: AssetClip | null = null;
	let nativeTimingMeta:
		| {
				provider: 'mp3quran';
				reciterId: number;
				surahId: number;
				moshafId?: number;
		  }
		| {
				provider: 'qdc';
				recitationId: number;
				surahId: number;
		  }
		| null = null;
	// 1. Identifier le clip audio valide et ses métadonnées
	for (const clip of audioTrack.clips) {
		if (clip instanceof AssetClip) {
			if (typeof targetAssetId === 'number' && clip.assetId !== targetAssetId) {
				continue;
			}
			const asset = project.content.getAssetById(clip.assetId);
			if (asset?.metadata?.nativeTiming) {
				const meta = asset.metadata.nativeTiming as Partial<{
					provider: 'mp3quran' | 'qdc';
					reciterId: number;
					recitationId: number;
					surahId: number;
					moshafId?: number;
				}>;
				if (meta.provider === 'mp3quran') {
					if (typeof meta.reciterId !== 'number' || typeof meta.surahId !== 'number') continue;
					nativeTimingMeta = {
						provider: 'mp3quran',
						reciterId: meta.reciterId,
						surahId: meta.surahId,
						moshafId: meta.moshafId
					};
				} else if (meta.provider === 'qdc') {
					if (typeof meta.recitationId !== 'number' || typeof meta.surahId !== 'number') continue;
					nativeTimingMeta = {
						provider: 'qdc',
						recitationId: meta.recitationId,
						surahId: meta.surahId
					};
				} else {
					continue;
				}
				targetClip = clip;
				break;
			}
			if (asset?.metadata?.mp3Quran) {
				const meta = asset.metadata.mp3Quran as Partial<{
					reciterId: number;
					surahId: number;
					moshafId?: number;
				}>;
				if (typeof meta.reciterId !== 'number' || typeof meta.surahId !== 'number') continue;
				nativeTimingMeta = {
					provider: 'mp3quran',
					reciterId: meta.reciterId,
					surahId: meta.surahId,
					moshafId: meta.moshafId
				};
				targetClip = clip;
				break;
			}
		}
	}

	if (!targetClip || !nativeTimingMeta || !getVerseCount(nativeTimingMeta.surahId)) {
		return { status: 'failed', message: get(LL).editor.noNativeTimingAudio() };
	}

	// 2. Alerte d'écrasement
	const subtitleTrack = project.content.timeline.getRecitationTrack();
	if (subtitleTrack.locked) return { status: 'cancelled' };
	if (subtitleTrack.clips.length > 0) {
		const confirmOverwrite = await options.confirmOverwrite?.();
		if (!confirmOverwrite || !isCurrent()) return { status: 'cancelled' };
	}

	// Re-timing audio en parallèle de la récupération du timing (point d'attente
	// avant la création des clips ci-dessous).
	const audioNormalizationPromise = normalizeAudioForProject(project);

	const surahId = nativeTimingMeta.surahId;

	try {
		options.onLoading?.(
			nativeTimingMeta.provider === 'qdc'
				? get(LL).editor.fetchingTimingQuranCom()
				: get(LL).editor.fetchingTimingMp3Quran()
		);

		// 3. Récupération des données de timing
		const timingData =
			nativeTimingMeta.provider === 'qdc'
				? ((
						await QdcRecitationService.getChapterAudio(nativeTimingMeta.recitationId, surahId, true)
					)?.timestamps?.map((timestamp) => {
						const ref = parseVerseKey(timestamp.verse_key);
						return {
							ayah: ref?.surah === surahId ? ref.verse : 0,
							start_time: timestamp.timestamp_from,
							end_time: timestamp.timestamp_to
						};
					}) ?? [])
				: await Mp3QuranService.getSurahTiming(
						nativeTimingMeta.moshafId ?? nativeTimingMeta.reciterId,
						surahId
					);

		if (!timingData?.length || timingData.some(({ ayah }) => !getVerseWordCount(surahId, ayah))) {
			return { status: 'failed', message: get(LL).editor.noTimingDataFound() };
		}

		// 4. Chargement des données du Quran
		await Quran.load();

		// Garde : attendre la fin du re-timing audio avant de poser les clips.
		await audioNormalizationPromise;

		// 5. Construction des clips
		const built: SubtitleClip[] = [];
		const translations = project.content.projectTranslation.prepareClipTranslations();
		let segmentsApplied = 0;

		const first = sourceMs(targetClip.sourceStartTime);
		const start = timelineMs(targetClip.startTime);
		for (const verseTiming of timingData) {
			const absStart = Math.max(
				targetClip.startTime,
				toMs(timelineAtSource(sourceMs(verseTiming.start_time), first, start))
			);
			const absEnd = Math.min(
				targetClip.endTime,
				toMs(timelineAtSource(sourceMs(verseTiming.end_time), first, start))
			);
			if (absEnd <= absStart) continue;

			const verse = await Quran.getVerse(surahId, verseTiming.ayah);
			if (!verse) continue;

			const startIndex = 0;
			const endIndex = verse.words.length - 1;

			const arabicText = verse.getArabicTextBetweenTwoIndexes(startIndex, endIndex);
			const wbwTranslation = verse.getWordByWordTranslationBetweenTwoIndexes(startIndex, endIndex);

			const subtitlesProperties = await subtitleTrack.getSubtitlesProperties(
				verse,
				startIndex,
				endIndex,
				surahId,
				translations
			);

			const clip = new SubtitleClip(
				Math.max(0, absStart),
				Math.max(0, absEnd),
				surahId,
				verseTiming.ayah,
				startIndex,
				endIndex,
				arabicText,
				wbwTranslation,
				subtitlesProperties.isFullVerse,
				subtitlesProperties.isLastWordsOfVerse,
				subtitlesProperties.translations,
				true,
				1.0 // Confiance 100%, timing manuel/officiel
			);

			built.push(clip);
			segmentsApplied++;
		}

		if (!isCurrent()) {
			return { status: 'cancelled' };
		}
		if (!built.length) throw new Error(get(LL).editor.segmentationFailed());
		built.sort((a, b) => a.startTime - b.startTime);
		closeSmallSubtitleGaps(built);
		const clips = insertSilenceClips(built);

		// 7. Gestion du silence final
		const audioDuration = audioTrack.getDuration().ms;
		const lastClip = clips[clips.length - 1];
		if (lastClip && lastClip.endTime < audioDuration - 200) {
			const silenceStart = lastClip.endTime + 1;
			const silenceEnd = audioDuration;
			if (silenceEnd > silenceStart) {
				clips.push(new SilenceClip(silenceStart, silenceEnd));
			}
		}

		// 8. Remplacer le premier silence par une basmala si pertinent
		const firstClip = clips[0];
		const secondClip = clips[1];
		if (firstClip && firstClip instanceof SilenceClip && secondClip instanceof SubtitleClip) {
			const basmalaClip = new PredefinedSubtitleClip(
				firstClip.startTime,
				firstClip.endTime,
				secondClip.surah !== 9 ? 'Basmala' : "Isti'adha",
				'',
				false,
				null,
				project.content.projectTranslation
			);
			clips[0] = basmalaClip;
		}

		bindAnalyzedSubtitles(
			clips.filter((clip) => !(clip instanceof SilenceClip)),
			[targetClip]
		);
		getProjectSession(project).history.track('apply native subtitles', () => {
			subtitleTrack.clips = clips;
			translations.applyDownloadedVerses(project);
			project.content.segmentationContext = {
				audioId: null,
				source: null,
				effectiveMode: null,
				modelName: null,
				device: null,
				riwayah: null,
				includeWbwTimestamps: false,
				alignedSegments: []
			};
			project.detail.updateVideoDetailAttributesForTracks(audioTrack, subtitleTrack);
		});
		projectChanged(project, 'replaced');

		return {
			status: 'completed',
			segmentsApplied,
			lowConfidenceSegments: 0,
			coverageGapSegments: 0,
			verseRange: new VerseRange()
		};
	} catch (error) {
		console.error('Native segmentation error:', error);
		return { status: 'failed', message: get(LL).editor.errorTiming({ error: String(error) }) };
	}
}

/**
 * Lance la segmentation native du projet ouvert sous le verrou global partagé.
 * @param {Project} project Document cible.
 * @param {NativeTimingOptions} options Politique de remplacement et progression.
 * @param {number} [targetAssetId] ID de l'asset audio cible.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de la segmentation.
 */
export async function runNativeSegmentation(
	project: Project,
	targetAssetId?: number,
	options: NativeTimingOptions = {}
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) {
		const message = getAutoSegmentationBusyMessage();
		return { status: 'failed', message };
	}
	try {
		return await runNativeSegmentationCore(project, targetAssetId, options);
	} finally {
		release();
	}
}
