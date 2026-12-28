<script lang="ts">
	import { isAndroid } from '$lib/platform/capabilities';
	import * as notifications from '$lib/platform/android/exportNotifications';
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import ExportService, { type ExportProgress } from '$lib/services/export/ExportService';
	import {
		type default as Exportation,
		ExportKind,
		ExportState
	} from '$lib/classes/export/Exportation.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import { normalizeAnalyticsLanguage } from '$lib/services/app/AnalyticsService';
	import { prepareRender } from '$lib/services/export/prepareRender';
	const params = new URLSearchParams(location.search);
	const exportId = params.get('id') ?? '';
	const id = Number(exportId);
	let exportData: Exportation | undefined;

	import { emitTo } from '@tauri-apps/api/event';
	import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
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
			if (isAndroid) await notifications.start(exportId, exportData.finalFileName);
			const { media, captions, output, totalDuration } = await prepareRender(
				project,
				exportData,
				isAndroid && exportData.exportKind === ExportKind.Video
					? exportData.finalFileName
					: exportData.finalFilePath
			);

			if (isAndroid) {
				await notifications.backgroundReady();
				if (notifications.cancellationRequested) throw new Error('EXPORT_CANCELLED');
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
					project.content.projectTranslation.addedTranslationEditions.map((e) => [
						e.name,
						e.language
					])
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
				const effects = media.screen.filter((e) => e.opacity > 0 && active(e.start, e.end));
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
			await report({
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
						await report({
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
			const request = { exportId, media, captions, output };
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
				...(isAndroid && {
					finalFilePath: result,
					finalFileName: result.startsWith('content://')
						? await invoke<string>('android_export_name', { uri: result }).catch(
								() => exportData?.finalFileName
							)
						: result.split('/').at(-1)
				})
			});
		} catch (e) {
			finished = true;
			await report({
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
			await ExportService.cleanup(id);
			if (isAndroid) {
				await notifications.stop().catch(console.error);
				window.parent.postMessage({ type: 'export-finished', exportId }, location.origin);
			} else await getCurrentWebviewWindow().destroy();
		}
	}
	onMount(() => {
		void render().catch(console.error);
	});
</script>
