import { isAndroid } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import ExportService from './ExportService';
import { globalState } from '$lib/runes/globalState.svelte';
import Exportation, { ExportKind, ExportState } from '$lib/classes/export/Exportation.svelte';
import { Utilities } from '$lib/core/Utilities';
import type { Project } from '$lib/classes/project/Project';

export default class ExportFileService {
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
			});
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
		await invoke('save_file', { location: filePath, content });
		if (!trackInExportMonitor) return filePath;
		return this.trackExportedFile(
			filePath,
			exportLabel,
			undefined,
			new TextEncoder().encode(content).length
		);
	}
}
