import { prepareCalligraphy } from '$lib/render/calligraphy';
import { videoEncoding } from './videoEncoding';
import {
	frameRate,
	normalizeTimeMs,
	rangesDuration,
	timelineSecondsToMs,
	toMs
} from '$lib/core/time';
import IndopakQuranProvider from '$lib/services/quran/IndopakQuranProvider';
import {
	retainedRanges,
	promotionDuration,
	outputDimensions,
	getSubtitleImageCaptureTimings
} from './exportRanges';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import SpeakersManager from '$lib/classes/project/Speaker';
import {
	prefetchTranscriptReferences,
	validateTranscriptQuranReferences
} from '$lib/services/speech/TranscriptReferenceService';
import { nativeCaptions, resolveWordGuides } from '$lib/render/nativeCaptions';
import { nativeMedia, resolveVisualizer } from '$lib/render/nativeProject';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import {
	installResource,
	library,
	localLibrary
} from '$lib/services/translations/translationCatalog.svelte';
import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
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
	if (mushafs.has('Tajweed')) {
		await QPCFontProvider.loadLayout('2');
		await installResource('qpc4');
	} else if (fonts.has('QPC2') && !QPCFontProvider.qpc2Glyphs) {
		// La fenêtre d’export possède son propre inventaire. Sans tables locales, garder Hafs comme dans l’aperçu.
		try {
			await localLibrary();
			if (library.installed.qpc2?.item) await QPCFontProvider.loadLayout('2', true);
		} catch (error) {
			library.failures.qpc2 = true;
			console.warn('QPC2', error);
		}
	}
	if (mushafs.has('Indopak')) {
		await IndopakQuranProvider.prefetch(
			subtitles.clips
				.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
				.map((clip) => clip.surah)
		);
	}
	if (mushafs.has('Minimal Quran') || fonts.has('Lifta Black')) {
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
	const imageJob = exportData.exportKind === ExportKind.Image;
	const fps = imageJob ? 30 : exportData.fps;
	const encoding = videoEncoding(state, exportData.preferences?.videoCodec, fps);
	if (!imageJob && encoding.invalid) throw new Error(encoding.invalid);
	const media = nativeMedia(
		project,
		fps,
		undefined,
		undefined,
		undefined,
		imageJob ? 0 : exportData.videoEndTime
	);
	const exportStart = normalizeTimeMs(exportData.videoStartTime || 0);
	const exportEnd = normalizeTimeMs(exportData.videoEndTime || timelineSecondsToMs(media.duration));
	const exportRanges =
		imageJob && exportEnd > exportStart
			? [{ start: exportStart, end: exportEnd }]
			: retainedRanges(project, exportStart, exportEnd);
	if (exportRanges.length === 0) {
		const exportCopy = get(LL).export;
		throw new Error(exportCopy.noContentAfterSkips());
	}
	let totalDuration = toMs(rangesDuration(exportRanges));
	const preferences = exportData.preferences;
	const captions = nativeCaptions(project, fps, undefined, {
		startTime: exportStart,
		endTime: imageJob ? timelineSecondsToMs(media.duration) : exportEnd,
		cameraRanges: imageJob ? undefined : exportRanges,
		skipRanges: !imageJob && state.exportRangeMode !== 'verse' ? state.skipRanges : undefined
	});
	await Promise.all([resolveWordGuides(captions), resolveVisualizer(media)]);
	// À la dernière milliseconde, le fondu de sortie masquerait le sous-titre du PNG.
	if (imageJob) {
		for (const caption of captions) {
			for (const row of caption.rows) {
				if (!row.subtitle) continue;
				delete row.styles['animation-0'];
				delete row.styles['animation-1'];
			}
		}
	}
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
	if (
		prepareCalligraphy(
			captions,
			images
				? [...images].sort((a, b) => a - b).map((time) => ({ start: time, end: time + 0.001 }))
				: exportRanges
		)
	)
		await installResource('calligraphy');

	const { width, height } = outputDimensions(project);
	const output = {
		...(!images
			? {
					dimensions: [width, height],
					...encoding.options
				}
			: {}),
		path: destination,
		...(exportData.androidFolder ? { folder: exportData.androidFolder } : {}),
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
		renderer: preferences?.renderer ?? 'auto',
		codec: state.exportWithoutBackground ? 'h264' : (preferences?.videoCodec ?? 'h264')
	};
	if (output.promotion) totalDuration += promotionDuration(totalDuration);

	return { media, captions, output, totalDuration };
}
