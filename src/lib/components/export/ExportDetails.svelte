<script lang="ts">
	import {
		ExportKind,
		ExportState as E,
		type default as Exportation
	} from '$lib/classes/export/Exportation.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { formatTimelineError, touchTimeline } from '$lib/i18n/touchTimeline';
	import { promptLabels } from '$lib/i18n/promptLabels';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ExportService from '$lib/services/export/ExportService';
	import { openProject } from '$lib/editor/session/openProject';
	import { saveForLeave } from '$lib/editor/session/saveBeforeLeave';
	import { getFfmpegUpdateCommands } from '$lib/services/media/FfmpegUpdateHelp';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { stat } from '@tauri-apps/plugin-fs';
	import toast from 'svelte-5-french-toast';
	import Icon from '../shared/Icon.svelte';
	import QuranReflectLogo from '../reflection/QuranReflectLogo.svelte';
	import ExportControls from './ExportControls.svelte';
	import ExportThumb from './ExportThumb.svelte';
	import {
		labels as t,
		renderClock,
		states,
		format,
		elapsed,
		time,
		status,
		openExportedFile,
		copyExportText,
		reason,
		type Publication
	} from './monitor';
	let {
		job,
		large,
		cancel,
		remove,
		deleteFile,
		write,
		publish,
		publication
	}: {
		job: Exportation;
		large: boolean;
		cancel: () => void;
		remove?: (job: Exportation) => void;
		deleteFile?: () => void;
		write?: (job: Exportation) => void;
		publish: (job: Exportation) => void;
		publication?: Publication;
	} = $props();
	const video = $derived(job.exportKind === ExportKind.Video),
		done = $derived(job.currentState === E.Exported),
		failed = $derived(job.currentState === E.Error),
		ext = $derived(format(job)),
		active = $derived(job.isOnGoing());
	const source = $derived(
		globalState.userProjectsDetails.find((p) => p.id === job.sourceProjectId)
	);
	let bytes = $state<number | null>(null);
	let now = $state(Date.now());
	$effect(() => {
		if (!active || job.pausedAt != null) return;
		return renderClock.subscribe((value) => {
			now = value;
		});
	});
	const duration = $derived(elapsed(job, now));
	$effect(() => {
		bytes = job.fileBytes;
		if (!done || job.fileBytes != null || isAndroid || job.exportKind === ExportKind.Image) return;
		let current = true;
		void stat(job.finalFilePath)
			.then((info) => {
				if (current) bytes = info.size;
			})
			.catch(() => {});
		return () => {
			current = false;
		};
	});
	const log = $derived.by(() => {
		let text = job.errorLog || '';
		try {
			const parsed = JSON.parse(text);
			if (typeof parsed === 'string') text = parsed;
		} catch {
			/* Le moteur fournit aussi du texte brut. */
		}
		return text.replaceAll('\\r\\n', '\n').replaceAll('\\n', '\n').replaceAll('\\t', '\t');
	});
	const commands = $derived(getFfmpegUpdateCommands(log, navigator.userAgent));
	const help = $derived(commands ? $t.ffmpegUpdateHelp() + '\n' + commands : '');
	/** Ouvre le projet seul après sauvegarde de la session visible.
	 * @returns {Promise<void>} Fin du changement de projet.
	 */
	async function openSource() {
		const id = job.sourceProjectId;
		const current = globalState.currentProject;
		if (id == null || !source) return;
		if (current?.detail.id !== id) {
			if (current && !(await saveForLeave(current))?.()) return;
			if (!(await openProject(id))) return;
		}
		globalState.uiState.showExportMonitor = false;
	}
</script>

{#snippet field(label: string, value: string)}
	<div><small>{label}</small><bdi>{value}</bdi></div>
{/snippet}
{#if large && active}<div class="row"><ExportControls {job} {cancel} /></div>{/if}
{#if large}<ExportThumb {job} large />{/if}
<h3 dir="auto">{job.finalFileName}</h3>
<div
	class="state"
	class:failed
	class:done
	class:active
	class:paused={active && job.pausedAt != null}
>
	{status(job)}{#if failed && job.failureStage}
		<span class="block text-secondary font-normal">{$states[job.failureStage]}</span>{/if}
</div>
{#if failed}
	<div class="errorCard">
		<strong
			>{formatTimelineError(log, $touchTimeline) !== log
				? formatTimelineError(log, $touchTimeline)
				: $t[reason(log)]()}</strong
		>
		{#if help}<pre>{help}</pre>{/if}
		{#if job.recoveryPath}
			<p>{$t.recovered()}</p>
			<pre dir="ltr">{job.recoveryPath}</pre>
			<button onclick={() => openExportedFile(job, isAndroid ? 'share' : 'reveal')}
				><Icon name={isAndroid ? 'Upload' : 'FolderOpen'} />{isAndroid
					? $t.shareFile()
					: $t.reveal()}</button
			>
		{/if}
		{#if log}<details>
				<summary>{$t.log()}</summary>
				<pre dir="ltr">{log}</pre>
				<button
					onclick={() =>
						ExportService.openExportLogs(job.exportId).catch(() =>
							toast.error($t.failedToOpenExportLogs())
						)}>{$t.openExportLogs()}</button
				>
			</details>
			<button onclick={() => copyExportText([log, help].filter(Boolean).join('\n\n'), true)}
				><Icon name="Copy" />{$LL.export.copyErrorButton()}</button
			>{/if}
	</div>
{/if}
<div class="tech">
	{#if Number.isFinite(Date.parse(job.date))}{@render field(
			$t.created(),
			new Date(job.date).toLocaleString($locale)
		)}{/if}
	{@render field($LL.export.formatColumn(), ext)}
	{#if job.exportKind === ExportKind.Text}{@render field(
			$LL.export.typeColumn(),
			job.exportLabel || $LL.export.textExport()
		)}
	{:else}
		{@render field(
			$LL.export.dimensionsColumn(),
			job.videoDimensions.width + ' × ' + job.videoDimensions.height
		)}
		{#if video}
			{@render field($t.fps(), String(job.fps))}
			{#if job.outputCodec}{@render field($t.video(), job.outputCodec)}{/if}
			{#if job.audioKbps}{@render field(
					$t.audio(),
					(ext === 'WEBM' ? 'Opus' : 'AAC') + ' ' + job.audioKbps + ' ' + $t.kbps()
				)}{/if}
			{@render field($LL.export.durationColumn(), time(job.videoLength))}
		{/if}
		{#if duration != null}{@render field($t.elapsed(), time(duration))}{/if}
		{#if video && done && duration && duration > 0 && job.videoLength > 0 && Number.isFinite(job.videoLength / duration)}
			{@render field(
				$t.speed(),
				(job.videoLength / duration).toLocaleString($locale, { maximumFractionDigits: 2 }) + '×'
			)}
		{/if}
		{#if job.verseRange && job.verseRange !== 'none'}{@render field(
				$LL.export.versesColumn(),
				job.verseRange
			)}{/if}
	{/if}
	{#if bytes != null}{@render field(
			$t.size(),
			new Intl.NumberFormat($locale, {
				style: 'unit',
				unit: bytes >= 1000000 ? 'megabyte' : 'kilobyte',
				maximumFractionDigits: 2
			}).format(bytes / (bytes >= 1000000 ? 1000000 : 1000))
		)}{/if}
	{#if job.sourceName || source}{@render field(
			$t.source(),
			job.sourceName || source?.name || ''
		)}{/if}
	{#if job.batch}<div>
			<small>{$t.batch()}</small><bdi class="flex! flex-wrap justify-between gap-x-2"
				>{job.batch.name}<span dir="ltr" class="text-secondary tabular-nums"
					>{job.batch.order + 1}/{job.batch.total}</span
				></bdi
			>
		</div>
		{#if job.batch.variant}{@render field($t.variant(), job.batch.variant)}{/if}{/if}
</div>
<div class="row">
	<small>{$t.destination()}</small><button
		class="ico ms-auto"
		aria-label={$t.copy()}
		title={$t.copy()}
		onclick={() => copyExportText(job.finalFilePath)}><Icon name="Copy" /></button
	>
</div>
<pre dir="ltr">{job.finalFilePath}</pre>
<div class="more">
	{#if done}
		{#if ext !== 'QC'}<button class="primary" onclick={() => openExportedFile(job)}
				><Icon name={video ? 'Play' : 'FolderOpen'} />{$t.openFile()}</button
			>{/if}
		<button onclick={() => openExportedFile(job, isAndroid ? 'share' : 'reveal')}
			><Icon name={isAndroid ? 'Upload' : 'FolderOpen'} />{isAndroid
				? $t.shareFile()
				: $t.reveal()}</button
		>
		{#if video && !isAndroid}
			{#if publication?.status === 'uploading'}<span
					>{$t.youtubePublishing()} {publication.progress}%</span
				>
			{:else if publication?.status === 'published'}<button
					onclick={() => publication?.url && openUrl(publication.url)}
					>{$t.youtubePublished()}</button
				>
			{:else}<button onclick={() => publish(job)}
					><Icon name="Upload" />{publication?.status === 'failed'
						? $t.youtubeRetry()
						: $t.youtubePublish()}</button
				>{/if}
			{#if publication?.error}<p>{publication.error}</p>{/if}
		{/if}
	{/if}
	{#if write && video && job.reflectionContext && (done || active)}<button
			onclick={() => write?.(job)}><QuranReflectLogo compact />{$promptLabels.write()}</button
		>{/if}
	{#if job.sourceProjectId != null}
		{#if source}<button onclick={openSource}>{$LL.home.openProject()}</button>{:else}<small
				>{$t.unavailable()}</small
			>{/if}
	{/if}
	{#if !active}<button disabled={!remove} onclick={() => remove?.(job)}
			><Icon name="Minus" />{$t.removeHistory()}</button
		>{/if}
	{#if deleteFile}
		<button onclick={deleteFile}><Icon name="Trash2" />{$t.deleteFile()}</button>
	{/if}
</div>

<style>
	h3 {
		margin: 8px 0;
		font-size: 15px;
		font-weight: 650;
		overflow-wrap: anywhere;
	}
	.state {
		font-weight: 550;
		font-size: 12px;
		color: var(--text-secondary);
	}
	.active {
		color: var(--accent-primary);
	}
	.paused {
		color: var(--gold);
	}
	.done {
		color: var(--ok);
	}
	.failed,
	.errorCard {
		color: var(--bad);
	}
	.errorCard {
		margin-top: 12px;
		padding: 13px;
		border-radius: 7px;
		background: color-mix(in srgb, var(--bad) 12%, transparent);
		overflow-wrap: anywhere;
	}
	details {
		margin: 7px 0;
		font-size: 12px;
	}
	summary {
		cursor: pointer;
	}
	.tech {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 13px 10px;
		margin: 15px 0;
	}
	small,
	bdi {
		display: block;
		font-size: 12px;
		color: var(--text-secondary);
	}
	bdi {
		font-size: 13px;
		font-weight: 510;
		margin-top: 3px;
		color: var(--text-primary);
		overflow-wrap: anywhere;
	}
	pre {
		font:
			11.5px/1.6 Consolas,
			monospace;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		padding: 10px;
		border-radius: 6px;
		margin: 7px 0;
		max-height: 160px;
		overflow: auto;
		user-select: text;
	}
	.more {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		margin-top: 13px;
		overflow-wrap: anywhere;
	}
	.more button,
	.errorCard button {
		background: var(--soft);
		color: var(--text-primary);
	}
	.more .primary {
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
</style>
