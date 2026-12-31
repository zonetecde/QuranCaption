import { isAndroid } from '$lib/platform/capabilities';
import * as notifications from '$lib/platform/android/exportNotifications';
import { invoke } from '@tauri-apps/api/core';
import ExportService, { applyExportProgress, type ExportProgress } from './ExportService';
import {
	type default as Exportation,
	ExportKind,
	ExportState
} from '$lib/classes/export/Exportation.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import { normalizeAnalyticsLanguage } from '$lib/services/app/AnalyticsService';
import { prepareRender } from './prepareRender';

/** Prépare la copie figée et lance le rendu natif sans modifier le projet ouvert.
 * @param {Exportation} exportData Demande du moniteur propriétaire.
 * @returns {Promise<void>} Fin du nettoyage de cette révision.
 */
export async function runExport(exportData: Exportation): Promise<void> {
	const id = exportData.exportId;
	const exportId = String(id);
	let timer: number | undefined;
	let finished = false;

	/** @param {ExportProgress} payload Progression du moteur. @returns {void} */
	function report(payload: ExportProgress): void {
		if (isAndroid) notifications.update(payload.progress, payload.currentState);
		applyExportProgress(payload);
	}

	try {
		await Quran.load();
		if (!exportData.isOnGoing()) return;
		const project = await ExportService.loadProject(id);
		if (!exportData.isOnGoing()) return;
		if (isAndroid) {
			await notifications.start(exportId, exportData.finalFileName);
			if (!exportData.isOnGoing()) return;
		}
		const { media, captions, output, totalDuration } = await prepareRender(
			project,
			exportData,
			isAndroid && exportData.exportKind === ExportKind.Video
				? exportData.finalFileName
				: exportData.finalFilePath
		);

		if (!exportData.isOnGoing()) return;
		if (isAndroid) {
			await notifications.backgroundReady();
			if (notifications.cancellationRequested) throw new Error('EXPORT_CANCELLED');
			if (!exportData.isOnGoing()) return;
		}
		const currentState = ExportState.CreatingVideo;
		// Mesure la composition finale sans transférer les noms des pistes.
		const metrics: Record<string, unknown> = {
			promotion: !!output.promotion,
			transparent: !!output.alpha,
			item_count: output.images?.length
		};
		try {
			const active = (start: number, end: number) =>
				output.ranges.some((r) => start < r.end && end > r.start);
			const animations = new Set<string>(),
				languages = new Set<string>();
			const editions = new Map(
				project.content.projectTranslation.addedTranslationEditions.map((e) => [e.name, e.language])
			);
			for (const scene of captions) {
				if (!active(scene.start, scene.end)) continue;
				for (const row of scene.rows) {
					if (row.subtitle && row.runs.length && editions.has(row.id))
						languages.add(normalizeAnalyticsLanguage(editions.get(row.id)));
					for (const k of Object.keys(row.styles))
						if (/^animation-[0-9]+$/.test(k)) animations.add(k.slice(10));
				}
			}
			const effects = media.screen.filter(
				(e) =>
					(typeof e.opacity === 'number' ? e.opacity > 0 : e.opacity.some((k) => k.value > 0)) &&
					active(e.start, e.end)
			);
			Object.assign(metrics, {
				animated: animations.size > 0,
				animation_types: [...animations].sort().join(','),
				translated: languages.size > 0,
				languages: [...languages].sort().join(','),
				effects: effects.length > 0,
				effect_types: [...new Set(effects.map((e) => e.code))].sort().join(','),
				green: media.videos.some(
					(v) => v.appearance.settings?.chroma && active(v.start * 1000, v.end * 1000)
				)
			});
		} catch {
			/* Une mesure manquante ne doit pas empêcher le rendu. */
		}
		report({
			exportId: id,
			currentState,
			progress: 0,
			currentTime: 0,
			metrics,
			videoLength: totalDuration
		});
		let polling = false;
		timer = window.setInterval(async () => {
			if (polling || finished) return;
			polling = true;
			try {
				const progress = (await invoke<number>('render_progress', { exportId })) / 10;
				if (!finished && progress > 0)
					report({
						exportId: id,
						currentState,
						progress,
						currentTime: (progress * totalDuration) / 100
					});
			} catch (error) {
				console.warn(error);
			} finally {
				polling = false;
			}
		}, 300);
		const result = await invoke<string>('render_project', { exportId, media, captions, output });
		finished = true;
		report({
			exportId: id,
			currentState: ExportState.Exported,
			progress: 100,
			currentTime: totalDuration,
			...(isAndroid && {
				finalFilePath: result,
				finalFileName: result.startsWith('content://')
					? await invoke<string>('android_export_name', { uri: result }).catch(
							() => exportData.finalFileName
						)
					: result.split('/').at(-1)
			})
		});
	} catch (e) {
		finished = true;
		report({
			exportId: id,
			currentState:
				notifications.cancellationRequested || /^(?:Error: )?EXPORT_CANCELLED$/.test(String(e))
					? ExportState.Canceled
					: ExportState.Error,
			progress: 100,
			currentTime: 0,
			errorLog: String(e)
		});
	} finally {
		window.clearInterval(timer);
		try {
			await ExportService.cleanup(id);
		} finally {
			if (isAndroid) await notifications.stop();
		}
	}
}
