import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { exists } from '@tauri-apps/plugin-fs';
import ModalManager from '$lib/components/modals/ModalManager';
import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import { isAndroid } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import ExportService from './ExportService';
import { globalState } from '$lib/runes/globalState.svelte';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { Utilities } from '$lib/core/Utilities';
import type { Project } from '$lib/classes/project/Project';

export default class ExportFileService {
	/** Choisit un nom libre et retente si une autre publication gagne la course.
	 * @param {string} path Destination demandée.
	 * @param {boolean} interactive Proposer le remplacement.
	 * @param {Function} [publish] Publication atomique du texte ou du paquet.
	 * @returns {Promise<{path:string,overwrite:boolean}|null>} Destination effective ou annulation.
	 */
	static async destination(
		path: string,
		interactive: boolean,
		publish?: (path: string, overwrite: boolean) => Promise<void>
	) {
		const dot = path.lastIndexOf('.');
		let candidate = path;
		let overwrite = false;
		if (interactive && (await exists(path))) {
			const d = get(LL).export.desk as unknown as Record<string, () => string>;
			let keep = false;
			overwrite = await ModalManager.confirmModal(d.collision() + '\n' + path, false, {
				confirm: d.replaceFile(),
				label: d.keepBoth(),
				choose: () => {
					keep = true;
				}
			});
			if (!overwrite && !keep) return null;
		}
		for (let n = 1; ; n++) {
			if (overwrite || !(await exists(candidate))) {
				try {
					await publish?.(candidate, overwrite);
					return { path: candidate, overwrite };
				} catch (error) {
					if (overwrite || error !== 'EXPORT_EXISTS') {
						AnalyticsService.diagnose('data_export', 'write', error);
						throw error;
					}
				}
			}
			candidate = await ExportService.constrainFilePathLength(
				path.slice(0, dot) + '-' + n + path.slice(dot)
			);
		}
	}

	static sanitizeFileName(value: string): string {
		return value.replace(/[/\\:*?"<>|]/g, '_').trim() || 'export';
	}

	/** @param {Project | null} project Source de l'export. @returns {string} Nom de fichier compatible. */
	static getProjectNameForFile(project: Project | null): string {
		const projectName = project?.detail.name ?? 'project';
		return this.sanitizeFileName(projectName);
	}

	/**
	 * Enregistre un fichier exporté dans le moniteur d'exports.
	 * @param {string} filePath Chemin du fichier exporté.
	 * @param {string} exportLabel Libellé affiché dans le moniteur d'exports.
	 * @param {string | undefined} displayFileName Nom affiché lorsque le chemin est une URI Android.
	 * @param {number | null} fileBytes Taille du texte encodé en UTF-8.
	 * @returns {Promise<string>} Chemin du fichier enregistré.
	 */
	static async trackExportedFile(
		filePath: string,
		exportLabel: string = '',
		displayFileName?: string,
		fileBytes: number | null = null
	): Promise<string> {
		if (isAndroid && filePath.startsWith('content://'))
			displayFileName = await invoke<string>('android_export_name', { uri: filePath }).catch(
				() => displayFileName
			);
		else if (isAndroid) displayFileName = undefined;
		const fileName = displayFileName ?? filePath.split(/[/\\]/).at(-1)!;
		const exportId = Utilities.randomId();
		const item = new Exportation(
			exportId,
			fileName,
			filePath,
			{ width: 0, height: 0 },
			0,
			0,
			'',
			ExportState.Exported,
			0,
			100,
			0,
			'',
			ExportKind.Text,
			exportLabel
		);
		item.fileBytes = fileBytes;
		globalState.exportations.unshift(item);
		globalState.uiState.showExportMonitor = true;
		await ExportService.saveExports();
		return filePath;
	}

	static async saveTextFile(
		fileName: string,
		content: string,
		exportLabel: string = ''
	): Promise<string> {
		const exportFolder = isAndroid ? '' : await ExportService.getExportFolder();
		return this.saveTextFileToFolder(fileName, content, exportFolder, exportLabel);
	}

	/**
	 * Enregistre un export texte dans un dossier explicite.
	 * @param {string} fileName Nom du fichier à créer.
	 * @param {string} content Contenu texte à enregistrer.
	 * @param {string} exportFolder Dossier de destination.
	 * @param {string} exportLabel Libellé affiché dans le moniteur d'export.
	 * @param {boolean} trackInExportMonitor Ajoute le fichier au moniteur d'export.
	 * @param {number | null} fileBytes Taille du texte encodé en UTF-8.
	 * @returns {Promise<string>} Chemin du fichier enregistré.
	 */
	static async saveTextFileToFolder(
		fileName: string,
		content: string,
		exportFolder: string,
		exportLabel: string = '',
		trackInExportMonitor: boolean = true
	): Promise<string> {
		if (isAndroid) {
			const uri = await invoke<string>('save_android_download_file', {
				fileName,
				content,
				folder: globalState.settings?.persistentUiState.androidExportFolder
			}).catch((error) => {
				AnalyticsService.diagnose('data_export', 'write', error);
				throw error;
			});
			if (!uri) return '';
			return trackInExportMonitor
				? this.trackExportedFile(
						uri,
						exportLabel,
						fileName,
						new TextEncoder().encode(content).length
					)
				: uri;
		}

		const filePath = await ExportService.constrainFilePathLength(
			await join(exportFolder, fileName)
		);
		const result = await this.destination(filePath, trackInExportMonitor, (location, overwrite) =>
			invoke<void>('save_export_file', { location, content, overwrite })
		);
		if (!result) return '';
		if (!trackInExportMonitor) return result.path;
		return this.trackExportedFile(
			result.path,
			exportLabel,
			undefined,
			new TextEncoder().encode(content).length
		);
	}
}
