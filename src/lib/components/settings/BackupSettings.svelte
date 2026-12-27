<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Icon from '../shared/Icon.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { withSelectedFile } from '$lib/platform/files';
	import { preferences } from '$lib/i18n/preferences';
	import Exporter from '$lib/services/export/Exporter';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { BatchService } from '$lib/services/batch/BatchService';
	import { invoke } from '@tauri-apps/api/core';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readTextFile } from '@tauri-apps/plugin-fs';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	let isExporting = $state(false);
	let isImporting = $state(false);
	let importSummary = $state('');

	async function exportAllProjectsBackup() {
		if (isExporting) return;

		isExporting = true;
		try {
			const result = await Exporter.backupAllProjects();
			if (result === 'saved') toast.success(get(LL).settings.backupExported());
			if (result === 'empty') toast(get(preferences).empty());
		} catch (error) {
			AnalyticsService.diagnose('backup', 'write', error);
			console.error('Failed to export projects backup:', error);
			await ModalManager.errorModal(
				get(LL).settings.backupExportFailed(),
				get(LL).settings.unableToExportProjects(),
				JSON.stringify(error, Object.getOwnPropertyNames(error))
			);
		} finally {
			isExporting = false;
		}
	}

	async function importAllProjectsBackup() {
		if (isImporting) return;

		const file = await open({
			multiple: false,
			directory: false,
			filters: [{ name: 'JSON', extensions: ['json'] }]
		});

		if (!file || Array.isArray(file)) return;

		isImporting = true;
		importSummary = '';

		try {
			const rawContent = await withSelectedFile(file, readTextFile);
			const { projectResult, batchResult } = await BatchService.restoreBackup(
				JSON.parse(rawContent.toString())
			);

			if (projectResult.imported > 0 || batchResult.imported > 0) {
				importSummary = get(LL).settings.backupImportFinished();
			} else if (
				projectResult.skipped + batchResult.skipped > 0 &&
				projectResult.invalid + batchResult.invalid === 0
			) {
				importSummary = get(LL).settings.backupLoadedAllPresent();
			} else {
				toast.error(get(LL).settings.backupFileInvalid());
				return;
			}
			toast.success(importSummary);
		} catch (error) {
			AnalyticsService.diagnose('backup', 'import', error);
			console.error('Failed to import projects backup:', error);
			await ModalManager.errorModal(
				get(LL).settings.backupImportFailed(),
				get(LL).settings.backupFileInvalid(),
				JSON.stringify(error, Object.getOwnPropertyNames(error))
			);
		} finally {
			isImporting = false;
		}
	}

	async function openProjectsDirectory() {
		try {
			const projectsFolder = await ProjectService.getProjectsFolderPath();
			await invoke('open_directory', { directoryPath: projectsFolder });
		} catch (error) {
			console.error('Failed to open projects directory:', error);
			await ModalManager.errorModal(
				get(LL).settings.unableToOpenProjectsFolder(),
				get(LL).settings.couldNotOpenProjectsDir(),
				JSON.stringify(error, Object.getOwnPropertyNames(error))
			);
		}
	}
</script>

<h3 class="pref-heading">{$preferences.projectsAndBatches()}</h3>
<p class="pref-desc">{$LL.settings.backupDescription()}</p>
<div class="pref-row">
	<Icon name="Download" size={19} />
	<div>
		<h4 class="font-medium">{$LL.settings.exportAllProjects()}</h4>
		<p class="pref-sub">{$LL.settings.exportAllProjectsDescription()}</p>
	</div>
	<button
		class="pref-action primary"
		onclick={exportAllProjectsBackup}
		disabled={isExporting || isImporting}
	>
		{isExporting ? $LL.settings.exportingBackup() : $LL.common.export()}
	</button>
</div>
<div class="pref-row">
	<Icon name="Upload" size={19} />
	<div>
		<h4 class="font-medium">{$LL.settings.importBackup()}</h4>
		<p class="pref-sub">{$LL.settings.importBackupDescription()}</p>
	</div>
	<button
		class="pref-action"
		onclick={importAllProjectsBackup}
		disabled={isImporting || isExporting}
	>
		{isImporting ? $LL.settings.importingBackup() : $LL.common.import()}
	</button>
</div>
{#if !isAndroid}
	<button
		class="pref-row text-start font-medium hover:bg-[var(--bg-accent)]"
		onclick={openProjectsDirectory}
	>
		<Icon name="FolderOpen" size={19} />
		<span class="flex-1">{$LL.settings.openProjectsFolder()}</span>
		<span class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></span>
	</button>
{/if}
{#if importSummary}<p class="pref-sub" role="status">{importSummary}</p>{/if}
