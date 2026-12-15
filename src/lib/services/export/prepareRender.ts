import {
	frameRate,
	normalizeTimeMs,
	rangesDuration,
	timelineSecondsToMs,
	toMs
} from '$lib/core/time';
import IndopakQuranProvider from '$lib/services/quran/IndopakQuranProvider';
import {
	excludeTimeRanges,
	getRecitationRangesForExport
} from '$lib/services/styles/OverlayBlurSegmentation';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import SpeakersManager from '$lib/classes/project/Speaker';
import {
	prefetchTranscriptReferences,
	validateTranscriptQuranReferences
} from '$lib/services/speech/TranscriptReferenceService';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { nativeMedia } from '$lib/render/nativeProject';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import { installResource } from '$lib/services/translations/translationCatalog.svelte';
import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { getSubtitleImageCaptureTimings } from '$lib/services/export/ExportCaptureTiming';
import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import { type default as Exportation, ExportKind } from '$lib/classes/export/Exportation.svelte';

/**
 * Prépare les ressources de la composition sur une copie du projet.
 * @param {Project} project Révision isolée de l'éditeur.
 * @param {AbortSignal} [signal] Interruption d'une génération de vignette.
 * @returns {Promise<void>} Références, polices et textes prêts à projeter.
 */
export async function prepareRenderResources(
	project: Project,
	signal?: AbortSignal
): Promise<void> {
	const speech = project.kind === 'speech';
	const subtitles = project.content.timeline.getSubtitleTrack();
	if (speech) {
		const segments = subtitles.clips
			.filter((clip): clip is SpeechClip => clip instanceof SpeechClip)
			.map((clip) => clip.parts);
		const catalog = project.content.projectTranslation;
		await Promise.all([
			SpeakersManager.loadSpeakers(),
			prefetchTranscriptReferences(segments),
			catalog.prepareSpeechReferences(project, catalog.addedTranslationEditions, { signal })
		]);
		// Vérifier les passages avant l'encodage pour éviter un export incomplet.
		for (const parts of segments) {
			const error = await validateTranscriptQuranReferences(parts);
			if (error) throw new Error(error);
		}
	}
	const arabicStyles = project.content.videoStyle.getStylesOfTarget(
		speech ? 'arabic-quran' : 'arabic'
	);
	/**
	 * Inclut les variantes activées après le début du rendu.
	 * @param {'riwayah'|'mushaf-style'|'font-family'} id Style à précharger.
	 * @returns {Set<unknown>} Valeurs de base, locales et animées.
	 */
	function variants(id: 'riwayah' | 'mushaf-style' | 'font-family'): Set<unknown> {
		const style = arabicStyles.findStyle(id);
		return new Set([
			style?.value,
			...(style?.keyframes ?? []).map((frame) => frame.value),
			...Object.values(arabicStyles.overrides).map((override) => override[id]),
			...Object.values(arabicStyles.overrideKeyframes).flatMap((values) =>
				(values[id] ?? []).map((frame) => frame.value)
			)
		]);
	}
	const riwayat = variants('riwayah');
	await Promise.all(
		[...riwayat].filter(isNonHafsRiwayah).map((riwayah) => RiwayahProvider.prefetch(riwayah))
	);
	const mushafs = variants('mushaf-style');
	const fonts = variants('font-family');
	if (fonts.has('QPC1')) await QPCFontProvider.loadLayout('1');
	if (fonts.has('QPC2') || mushafs.has('Tajweed')) await QPCFontProvider.loadLayout('2');
	if (mushafs.has('Tajweed')) await installResource('qpc4');
	if (mushafs.has('Indopak')) {
		await IndopakQuranProvider.prefetch(
			subtitles.clips
				.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
				.map((clip) => clip.surah)
		);
	}
	if (mushafs.has('Minimal Quran')) {
		await MinimalQuranProvider.prefetch();
	}
}

/** Résout les références de la révision et prépare une requête commune aux deux hôtes.
 * @param {Project} project Révision isolée.
 * @param {Exportation} exportData Options enregistrées au moment de la demande.
 * @param {string} destination Chemin desktop ou nom Android.
 * @returns {Promise<object>} Composition et durée de référence de la progression.
 */
export async function prepareRender(
	project: Project,
	exportData: Exportation,
	destination: string
) {
	const state = project.projectEditorState.export;
	const subtitles = project.content.timeline.getSubtitleTrack();
	await prepareRenderResources(project);
	const fps = exportData.fps || 30;
	const media = nativeMedia(project, fps);
	const exportStart = normalizeTimeMs(exportData.videoStartTime || 0);
	const exportEnd =
		exportData.videoEndTime > exportStart
			? normalizeTimeMs(exportData.videoEndTime)
			: timelineSecondsToMs(media.duration);
	const recitationRanges = state.exportOnlyRecitation
		? getRecitationRangesForExport(
				subtitles.clips,
				exportStart,
				exportEnd,
				state.recitationMinimumSilenceMs ?? 3000,
				state.recitationCutMarginMs ?? 350
			)
		: [{ start: exportStart, end: exportEnd }];
	if (recitationRanges.length === 0) {
		throw new Error(get(LL).export.noRecitationInExportRange());
	}
	const exportRanges = excludeTimeRanges(
		recitationRanges,
		(state.skipRanges ?? []).map((range) => ({
			start: range.startTime,
			end: range.endTime
		}))
	);
	if (exportRanges.length === 0) {
		const exportCopy = get(LL).export;
		throw new Error(exportCopy.noContentAfterSkips());
	}
	let totalDuration = toMs(rangesDuration(exportRanges));
	const preferences = exportData.preferences;
	const captions = nativeCaptions(project, fps, undefined, {
		startTime: exportStart,
		endTime: exportEnd
	});
	const images =
		exportData.exportKind === ExportKind.Image
			? getSubtitleImageCaptureTimings(
					subtitles.clips.filter(
						(c) =>
							c instanceof SpeechClip ||
							c instanceof SubtitleClip ||
							c instanceof PredefinedSubtitleClip
					),
					exportStart,
					exportEnd
				)
			: null;
	if (images && !images.length) throw new Error(get(LL).editor.noSubtitlesInTimeline());

	const output = {
		path: destination,
		...frameRate(fps),
		ranges: exportRanges,
		images,
		alpha: !images && state.exportWithoutBackground,
		overwrite: exportData.allowOverwrite ?? false,
		promotion:
			!images && !state.exportWithoutBackground && preferences?.includeQuranCaptionPromotion
				? preferences.quranCaptionPromotionPosition
				: null,
		profile: preferences?.performanceProfile ?? 'balanced',
		codec: preferences?.videoCodec ?? 'h264'
	};
	if (output.promotion) totalDuration += 3500 - Math.min(400, totalDuration / 2);

	return { media, captions, output, totalDuration };
}
