<script lang="ts">
	import {
		frameRate,
		normalizeTimeMs,
		rangesDuration,
		timelineSecondsToMs,
		toMs
	} from '$lib/core/time';
	import { isAndroid } from '$lib/platform/capabilities';
	import * as notifications from '$lib/platform/android/exportNotifications';
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import IndopakQuranProvider from '$lib/services/IndopakQuranProvider';
	import ExportService, { type ExportProgress } from '$lib/services/ExportService';
	import { type default as Exportation, ExportState } from '$lib/classes/Exportation.svelte';
	import {
		excludeTimeRanges,
		getRecitationRangesForExport
	} from '$lib/services/OverlayBlurSegmentation';
	import { SpeechClip } from '$lib/classes/SpeechClip.svelte';
	import SpeakersManager from '$lib/classes/Speaker';
	import {
		prefetchTranscriptReferences,
		validateTranscriptQuranReferences
	} from '$lib/services/TranscriptReferenceService';
	import { nativeCaptions } from '$lib/render/nativeCaptions';
	import { nativeMedia, nativeSettings } from '$lib/render/nativeProject';
	import QPCFontProvider from '$lib/services/FontProvider';
	import { installResource } from '$lib/services/translationCatalog.svelte';
	import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/RiwayahProvider';
	import MinimalQuranProvider from '$lib/services/MinimalQuranProvider';
	import { Quran } from '$lib/classes/Quran';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	const params = new URLSearchParams(location.search);
	const exportId = params.get('id') ?? '';
	const id = Number(exportId);
	let exportData: Exportation | undefined;

	import { emitTo } from '@tauri-apps/api/event';
	import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
	import { getSubtitleImageCaptureTimings } from '$lib/services/ExportCaptureTiming';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/Clip.svelte';
	/** Informe le moniteur de la fenêtre propriétaire.
	 * @param {ExportProgress} payload Avancement et état de l'export.
	 * @returns {Promise<void>} Transmission au moniteur.
	 */
	async function report(payload: ExportProgress): Promise<void> {
		if (isAndroid) {
			notifications.update(payload.progress, payload.currentState);
			window.parent.postMessage({ type: 'export-progress', payload }, location.origin);
			return;
		}
		await emitTo(params.get('owner') ?? 'main', 'export-progress-main', payload);
	}
	/** Charge une copie sérialisée avec ses polices et ses surcharges, sans monter l'éditeur.
	 * @returns {Promise<void>} Traitement de toute la composition.
	 */
	async function render(): Promise<void> {
		if (!id) return;
		let timer: number | undefined;
		let finished = false;
		try {
			await Promise.all([ExportService.loadExports(), Quran.load()]);
			exportData = ExportService.findExportById(id);
			if (!exportData) throw new Error('EXPORT_MISSING');
			const project = await ExportService.loadProject(id);
			const state = project.projectEditorState.export;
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
					catalog.prepareSpeechReferences(project, catalog.addedTranslationEditions)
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

			if (isAndroid) await notifications.start(exportId, exportData.finalFileName);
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
				const exportCopy = get(LL).export as unknown as { noContentAfterSkips: () => string };
				throw new Error(exportCopy.noContentAfterSkips());
			}
			let totalDuration = toMs(rangesDuration(exportRanges));
			const preferences = exportData.preferences;
			const settings = nativeSettings(project);
			const captions = nativeCaptions(project, fps, undefined, {
				startTime: exportStart,
				endTime: exportEnd
			});
			const images =
				params.get('mode') === 'images'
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
				path: isAndroid ? exportData.finalFileName : exportData.finalFilePath,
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

			if (isAndroid) {
				await notifications.backgroundReady();
				if (notifications.cancellationRequested) throw new Error('EXPORT_CANCELLED');
			}
			const currentState = ExportState.CreatingVideo;
			await report({
				exportId: id,
				currentState,
				progress: 0,
				currentTime: 0,
				videoLength: totalDuration
			});
			let polling = false;
			timer = window.setInterval(async () => {
				if (polling || finished) return;
				polling = true;
				try {
					const progress = (await invoke<number>('render_progress', { exportId })) / 10;
					if (!finished && progress > 0)
						await report({
							exportId: id,
							currentState,
							progress,
							currentTime: (progress * totalDuration) / 100
						});
				} finally {
					polling = false;
				}
			}, 300);
			const request = { exportId, media, settings, captions, output };
			// Le canal postMessage ne peut pas cloner les proxies Svelte.
			const result = await invoke<string>(
				'render_project',
				isAndroid ? $state.snapshot(request) : request
			);
			finished = true;
			await report({
				exportId: id,
				currentState: ExportState.Exported,
				progress: 100,
				currentTime: totalDuration,
				...(isAndroid && { finalFilePath: result })
			});
		} catch (e) {
			finished = true;
			await report({
				exportId: id,
				currentState:
					notifications.cancellationRequested || String(e).includes('EXPORT_CANCELLED')
						? ExportState.Canceled
						: ExportState.Error,
				progress: 100,
				currentTime: 0,
				errorLog: String(e)
			});
		} finally {
			window.clearInterval(timer);
			await ExportService.deleteProjectFile(id).catch(console.error);
			if (isAndroid) {
				await notifications.stop();
				window.parent.postMessage({ type: 'export-finished', exportId }, location.origin);
			} else await getCurrentWebviewWindow().destroy();
		}
	}
	onMount(() => {
		void render();
	});
</script>
