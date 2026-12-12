<script lang="ts">
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { globalState } from '$lib/runes/main.svelte';
	import ExportService, { type ExportProgress } from '$lib/services/ExportService';
	import type Exportation from '$lib/classes/Exportation.svelte';
	import { ExportState } from '$lib/classes/Exportation.svelte';
	import {
		excludeTimeRanges,
		getRecitationRangesForExport
	} from '$lib/services/OverlayBlurSegmentation';
	import { nativeCaptions } from '$lib/components/projectEditor/videoPreview/nativeCaptions';
	import {
		nativeMedia,
		nativeSettings
	} from '$lib/components/projectEditor/videoPreview/nativeProject';
	import QPCFontProvider from '$lib/services/FontProvider';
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
			await Promise.all([
				ExportService.loadExports(),
				Quran.load(),
				QPCFontProvider.loadQPC2Data()
			]);
			exportData = ExportService.findExportById(id);
			if (!exportData) throw new Error('EXPORT_MISSING');
			globalState.currentProject = await ExportService.loadProject(id);
			const arabicStyles = globalState.getVideoStyle.getStylesOfTarget('arabic');
			const riwayat = new Set([
				arabicStyles.findStyle('riwayah')?.value,
				...Object.values(arabicStyles.overrides).map((override) => override.riwayah)
			]);
			await Promise.all(
				[...riwayat].filter(isNonHafsRiwayah).map((riwayah) => RiwayahProvider.prefetch(riwayah))
			);
			if (globalState.getStyle('arabic', 'mushaf-style')?.value === 'Minimal Quran') {
				await MinimalQuranProvider.prefetch();
			}

			const media = nativeMedia();
			const exportStart = Math.round(exportData.videoStartTime || 0);
			const exportEnd = Math.round(
				exportData.videoEndTime > exportStart ? exportData.videoEndTime : media.duration * 1000
			);
			const recitationRanges = globalState.getExportState.exportOnlyRecitation
				? getRecitationRangesForExport(
						globalState.getSubtitleTrack.clips,
						exportStart,
						exportEnd,
						globalState.getExportState.recitationMinimumSilenceMs ?? 3000,
						globalState.getExportState.recitationCutMarginMs ?? 350
					)
				: [{ start: exportStart, end: exportEnd }];
			if (recitationRanges.length === 0) {
				throw new Error(get(LL).export.noRecitationInExportRange());
			}
			const exportRanges = excludeTimeRanges(
				recitationRanges,
				(globalState.getExportState.skipRanges ?? []).map((range) => ({
					start: range.startTime,
					end: range.endTime
				}))
			);
			if (exportRanges.length === 0) {
				const exportCopy = get(LL).export as unknown as { noContentAfterSkips: () => string };
				throw new Error(exportCopy.noContentAfterSkips());
			}
			let totalDuration = exportRanges.reduce(
				(duration, range) => duration + range.end - range.start,
				0
			);

			const fps = Math.round(exportData.fps || 30);
			const preferences = globalState.settings?.exportSettings;
			const settings = nativeSettings();
			const captions = nativeCaptions(fps);
			const images =
				params.get('mode') === 'images'
					? getSubtitleImageCaptureTimings(
							globalState.getSubtitleTrack.clips.filter(
								(c) => c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip
							),
							exportStart,
							exportEnd
						)
					: null;
			if (images && !images.length) throw new Error(get(LL).editor.noSubtitlesInTimeline());

			const output = {
				path: exportData.finalFilePath,
				fps,
				ranges: exportRanges,
				images,
				alpha: !images && globalState.getExportState.exportWithoutBackground,
				overwrite: exportData.allowOverwrite ?? false,
				promotion:
					!images &&
					!globalState.getExportState.exportWithoutBackground &&
					preferences?.includeQuranCaptionPromotion
						? preferences.quranCaptionPromotionPosition
						: null,
				profile: preferences?.performanceProfile ?? 'balanced',
				codec: preferences?.videoCodec ?? 'h264'
			};
			if (output.promotion) totalDuration += 3500 - Math.min(400, totalDuration / 2);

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
			await invoke<string>('render_project', { exportId, media, settings, captions, output });
			finished = true;
			await report({
				exportId: id,
				currentState: ExportState.Exported,
				progress: 100,
				currentTime: totalDuration
			});
		} catch (e) {
			finished = true;
			await report({
				exportId: id,
				currentState: String(e).includes('EXPORT_CANCELLED')
					? ExportState.Canceled
					: ExportState.Error,
				progress: 100,
				currentTime: 0,
				errorLog: String(e)
			});
		} finally {
			window.clearInterval(timer);
			await ExportService.deleteProjectFile(id).catch(console.error);
			await getCurrentWebviewWindow().destroy();
		}
	}
	onMount(() => {
		void render();
	});
</script>
