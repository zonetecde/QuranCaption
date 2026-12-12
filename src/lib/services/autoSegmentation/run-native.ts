import { TrackType } from '$lib/classes/enums';
import { ProjectTranslation } from '$lib/classes/ProjectTranslation.svelte';
import { projectTask } from '../providers/projectTask';
import { getProjectSession } from '$lib/editor/projectSession';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { Quran } from '$lib/classes/Quran';
import { AssetClip, PredefinedSubtitleClip, SilenceClip, SubtitleClip } from '$lib/classes';
import { globalState } from '$lib/runes/main.svelte';
import { VerseRange } from '$lib/classes/VerseRange.svelte';
import { Mp3QuranService } from '$lib/services/Mp3QuranService';
import { QdcRecitationService } from '$lib/services/QdcRecitationService';
import ModalManager from '$lib/components/modals/ModalManager';
import type { AutoSegmentationResult } from './types';
import { closeSmallSubtitleGaps, insertSilenceClips } from './timeline';
import { normalizeAudioForProject } from './audio-normalize.svelte';
import {
	AutoSegmentationExecutionCoordinator,
	getAutoSegmentationBusyMessage
} from '$lib/services/AutoSegmentationExecutionCoordinator';

/**
 * Gère le flux de segmentation "Native" en utilisant les données de timing
 * de Mp3Quran ou Quran.com.
 *
 * @param {number} [targetAssetId] ID de l'asset audio cible (optionnel).
 * @returns {Promise<AutoSegmentationResult | null>} Résultat ou null.
 */
async function runNativeSegmentationCore(
	targetAssetId?: number
): Promise<AutoSegmentationResult | null> {
	const project = globalState.currentProject;
	if (!project) return { status: 'cancelled' };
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
	let clipStartTime = 0;
	let clipOffset = 0;

	const getClipOffset = (clip: AssetClip): number => {
		if ('offset' in clip && typeof clip.offset === 'number') {
			return clip.offset;
		}
		return 0;
	};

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
				clipStartTime = clip.startTime;
				clipOffset = getClipOffset(clip);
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
				clipStartTime = clip.startTime;
				clipOffset = getClipOffset(clip);
				break;
			}
		}
	}

	if (!targetClip || !nativeTimingMeta) {
		toast.error(get(LL).editor.noNativeTimingAudio());
		return { status: 'failed', message: 'No native-timing audio found' };
	}

	// 2. Alerte d'écrasement
	const subtitleTrack = project.content.timeline.getRecitationTrack();
	if (subtitleTrack.clips.length > 0) {
		const confirmOverwrite = await ModalManager.confirmModal(
			get(LL).editor.subtitlesAlreadyExistNative(),
			true
		);
		if (!confirmOverwrite || !isCurrent()) return { status: 'cancelled' };
	}

	// Re-timing audio en parallèle de la récupération du timing (point d'attente
	// avant la création des clips ci-dessous).
	const audioNormalizationPromise = normalizeAudioForProject(project);

	const surahId = nativeTimingMeta.surahId;
	let toastId: string | undefined;

	try {
		toastId = toast.loading(
			nativeTimingMeta.provider === 'qdc'
				? get(LL).editor.fetchingTimingQuranCom()
				: get(LL).editor.fetchingTimingMp3Quran()
		);

		// 3. Récupération des données de timing
		const timingData =
			nativeTimingMeta.provider === 'qdc'
				? ((
						await QdcRecitationService.getChapterAudio(nativeTimingMeta.recitationId, surahId, true)
					)?.timestamps?.map((timestamp) => ({
						ayah: Number(timestamp.verse_key.split(':')[1]),
						start_time: timestamp.timestamp_from,
						end_time: timestamp.timestamp_to
					})) ?? [])
				: await Mp3QuranService.getSurahTiming(
						nativeTimingMeta.moshafId ?? nativeTimingMeta.reciterId,
						surahId
					);

		if (!timingData || timingData.length === 0) {
			toast.error(get(LL).editor.noTimingDataFound(), { id: toastId });
			return { status: 'failed', message: 'No timing data returned from API.' };
		}

		// 4. Chargement des données du Quran
		await Quran.load();

		// Garde : attendre la fin du re-timing audio avant de poser les clips.
		await audioNormalizationPromise;

		// 5. Construction des clips
		const built: SubtitleClip[] = [];
		const translations = new ProjectTranslation();
		translations.addedTranslationEditions = [
			...project.content.projectTranslation.addedTranslationEditions
		];
		let segmentsApplied = 0;

		for (const verseTiming of timingData) {
			const timingStart = verseTiming.start_time;
			const timingEnd = verseTiming.end_time;

			if (timingEnd < clipOffset) continue;

			const relativeStart = timingStart - clipOffset;
			const relativeEnd = timingEnd - clipOffset;

			const absStart = clipStartTime + relativeStart;
			const absEnd = clipStartTime + relativeEnd;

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
			toast.dismiss(toastId);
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
				secondClip.surah !== 9 ? 'Basmala' : "Isti'adha"
			);
			clips[0] = basmalaClip;
		}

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
		globalState.updateVideoPreviewUI();
		globalState.getSubtitlesEditorState.initialLowConfidenceCount = 0;

		toast.success(get(LL).editor.appliedSubtitlesFromMp3Quran({ count: segmentsApplied }), {
			id: toastId
		});

		return {
			status: 'completed',
			segmentsApplied,
			lowConfidenceSegments: 0,
			coverageGapSegments: 0,
			verseRange: new VerseRange()
		};
	} catch (error) {
		console.error('Native segmentation error:', error);
		toast.error(get(LL).editor.errorTiming({ error: String(error) }), { id: toastId });
		return { status: 'failed', message: String(error) };
	}
}

/**
 * Lance la segmentation native du projet ouvert sous le verrou global partagé.
 * @param {number} [targetAssetId] ID de l'asset audio cible.
 * @returns {Promise<AutoSegmentationResult | null>} Résultat de la segmentation.
 */
export async function runNativeSegmentation(
	targetAssetId?: number
): Promise<AutoSegmentationResult | null> {
	const release = AutoSegmentationExecutionCoordinator.tryAcquire('manual');
	if (!release) {
		const message = getAutoSegmentationBusyMessage();
		toast.error(message);
		return { status: 'failed', message };
	}
	try {
		return await runNativeSegmentationCore(targetAssetId);
	} finally {
		release();
	}
}
