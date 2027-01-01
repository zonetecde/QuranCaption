<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import Exporter from '$lib/services/export/Exporter';

	import Icon from '$lib/components/shared/Icon.svelte';
	import ExportFolderPicker from './ExportFolderPicker.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	import ExportFileService from '$lib/services/export/ExportFileService';
	import toast from 'svelte-5-french-toast';
	const project = $derived(globalState.currentProject!);
	const labels = $derived($LL.export);
	const formats = $derived([
		labels.exportProjectData(),
		labels.exportProjectPackage(),
		labels.exportSubtitlesJsonButton()
	]);
	const descriptions = $derived([
		labels.exportProjectDataDescription(),
		labels.exportProjectPackageDescription(),
		project.kind === 'speech' ? labels.desk.data() : labels.exportSubtitlesJsonButtonDescription()
	]);
	let mode = $state(0);
	const files = $derived(ProjectService.getProjectPackageFiles(project));
	let busy = $state(false);
	let names = $state(['', '', '']);
	const ext = $derived(mode === 1 ? 'qc' : 'json');
	const fallback = $derived(
		'qurancaption_' +
			(mode === 2 ? 'subtitles_data_' : 'project_') +
			ExportFileService.getProjectNameForFile(project)
	);
</script>

<aside class="left">
	<h2>{labels.projectDataOption()}</h2>
	<section>
		{#each formats as format, i}<button
				class="choice"
				aria-pressed={i === mode}
				onclick={() => (mode = i)}>{format}<small>{descriptions[i]}</small></button
			>{/each}
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
</aside>
<div class="center copy">
	<strong>{names[mode] || fallback}.{ext}</strong>
	{#each mode === 2 ? [descriptions[2]] : [labels.projectSettings(), project.kind === 'speech' ? labels.desk.data() : labels.subtitleData(), labels.customElements()] as row}
		<section><div class="item"><Icon name="Check" />{row}</div></section>
	{/each}
	{#if mode !== 2}
		<section>
			<div class="item" class:danger-color={mode === 0}>
				<Icon name={mode === 1 ? 'Check' : 'X'} />
				{mode === 1 ? labels.projectAssetsIncluded() : labels.mediaFilesNotIncluded()}
			</div>
			{#await files}
				<small>{$LL.common.loading()}</small>
			{:then { assets, linkedImages, fonts }}
				<ul class="mt-2 grid gap-2 text-sm text-secondary">
					{#each [...assets, ...linkedImages, ...fonts] as file}
						<li class="item" title={file.sourcePath}>
							<span class:danger-color={mode === 0} class="shrink-0"
								><Icon name={mode === 1 ? 'Check' : 'X'} size={14} /></span
							>
							<bdi>{file.sourcePath.split(/[\\/]/).pop() || file.fileName}</bdi>
						</li>
					{/each}
				</ul>
			{:catch error}
				<p class="danger-color" role="alert">{String(error)}</p>
			{/await}
		</section>
	{/if}
</div>
{#snippet outputSettings()}
	<aside class="right">
		<h2>{labels.desk.settings()}</h2>
		<section>
			<label
				>{labels.exportFileName()}<input bind:value={names[mode]} placeholder={fallback} /></label
			><ExportFolderPicker />
		</section>
		<section><p>{labels.desk.share()}</p></section>
	</aside>
{/snippet}
{#if !display.compact}{@render outputSettings()}{/if}
<footer>
	<div class="pair">{labels.desk.output()}<strong>.{ext}</strong></div>
	<button
		class="primary"
		disabled={busy}
		onclick={async () => {
			busy = true;
			try {
				await [
					Exporter.exportProjectData,
					Exporter.exportProjectPackage,
					Exporter.exportSubtitlesJson
				][mode](project, names[mode]);
			} catch (error) {
				AnalyticsService.diagnose('data_export', 'write', error);
				toast.error(String(error));
			} finally {
				busy = false;
			}
		}}>{formats[mode]}</button
	>
</footer>

<style>
	.item {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.choice {
		border: 1px solid var(--line);
		padding: 14px;
		flex-direction: column;
		align-items: start !important;
		text-align: start;
	}
	.choice[aria-pressed='true'] {
		border-color: var(--blue);
	}
	.copy {
		overflow-wrap: anywhere;
	}
</style>
