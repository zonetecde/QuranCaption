<script lang="ts">
	import {
		ExportKind,
		ExportState as E,
		type default as Exportation
	} from '$lib/classes/export/Exportation.svelte';
	import ExportControls from './ExportControls.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { promptLabels } from '$lib/i18n/promptLabels';
	import QuranReflectLogo from '../reflection/QuranReflectLogo.svelte';
	import Icon from '../shared/Icon.svelte';
	import Progress from '../shared/Progress.svelte';
	import ExportThumb from './ExportThumb.svelte';
	import {
		labels as t,
		renderClock,
		status,
		format,
		elapsed,
		time,
		percent,
		openExportedFile,
		reason
	} from './monitor';
	let {
		job,
		open,
		select,
		write,
		context,
		cancel
	}: {
		job: Exportation;
		context: (event: MouseEvent, job: Exportation) => void;
		open: boolean;
		select: () => void;
		write?: (job: Exportation) => void;
		cancel: () => void;
	} = $props();
	const pending = $derived(job.currentState === E.WaitingForRecord),
		active = $derived(job.isOnGoing()),
		hero = $derived(active && !pending),
		done = $derived(job.currentState === E.Exported),
		failed = $derived(job.currentState === E.Error),
		paused = $derived(job.pausedAt != null),
		video = $derived(job.exportKind === ExportKind.Video);

	const progress = $derived(percent(job.percentageProgress));
	const date = $derived(new Date(job.date));
	let now = $state(Date.now());
	$effect(() => {
		if (!hero || paused) return;
		return renderClock.subscribe((value) => {
			now = value;
		});
	});
	const duration = $derived(elapsed(job, now));
	const phaseTime = $derived(
		job.currentState === E.CreatingVideo && job.videoPhaseStart != null
			? now - job.pausedMs - job.videoPhaseStart
			: duration
	);
	const eta = $derived(
		!paused &&
			phaseTime != null &&
			phaseTime >= 3000 &&
			progress >= 1 &&
			progress < 100 &&
			job.currentState === E.CreatingVideo
			? (phaseTime * (100 - progress)) / progress
			: null
	);
	const canOpen = $derived(done && format(job) !== 'QC');
	let reflectionSpace = $state(0);
	let reflectionWidth = $state(0);
</script>

<article
	oncontextmenu={(event) => context(event, job)}
	class:hero
	class:job={!hero}
	class:paused
	class:chosen={open}
	class:done
	class:failed
>
	<div class="info row">
		<ExportThumb {job} />
		<div class="main">
			<button
				class="name"
				title={job.finalFileName}
				onclick={() => (canOpen ? openExportedFile(job) : select())}
				><bdi>{job.finalFileName}</bdi></button
			>
			<button class="meta row" aria-label={$t.details()} aria-expanded={open} onclick={select}>
				{#if hero}
					<span dir="ltr">{job.videoDimensions.width} × {job.videoDimensions.height}</span>
					{#if video}<span>{job.fps} {$t.fps()}</span><span dir="ltr">{time(job.videoLength)}</span
						>{/if}
				{:else}
					<b
						><Icon name={done ? 'CircleCheck' : pending ? 'Clock' : 'X'} size={13} />{status(
							job
						)}</b
					>
					{#if duration != null}<span dir="ltr">{time(duration)}</span>{/if}
					{#if failed && reason(job.errorLog) !== 'unknown'}<span class="truncate"
							>{$t[reason(job.errorLog)]()}</span
						>{/if}
					{#if !pending && Number.isFinite(date.getTime())}<bdi
							>{date.toDateString() === new Date().toDateString()
								? date.toLocaleTimeString($locale, { hour: '2-digit', minute: '2-digit' })
								: date.toLocaleDateString($locale, { month: 'short', day: 'numeric' })}</bdi
						>{/if}
				{/if}
			</button>
			{#if write && done && video && job.reflectionContext}
				<div class="reflection-slot" bind:clientWidth={reflectionSpace}>
					<button
						class="reflection-link"
						bind:offsetWidth={reflectionWidth}
						class:invisible={!reflectionWidth || reflectionWidth > reflectionSpace}
						onclick={() => write?.(job)}
					>
						<QuranReflectLogo compact />{$promptLabels.write()}
					</button>
				</div>
			{/if}
			{#if job.batch?.variant}<div class="truncate text-secondary text-xs" dir="auto">
					{job.batch.variant}
				</div>{/if}
		</div>
		<div class="tools row">
			{#if active}<ExportControls {job} {cancel} />{:else if done}
				{#if isAndroid}
					{#if canOpen}<button
							class="ico"
							aria-label={$t.openFile()}
							onclick={() => openExportedFile(job)}
							><Icon name={video ? 'Play' : 'FolderOpen'} /></button
						>{/if}
					<button
						class="ico"
						aria-label={$t.shareFile()}
						onclick={() => openExportedFile(job, 'share')}
						><span class="material-icons-outlined" aria-hidden="true">share</span></button
					>
				{:else}
					<button
						class="ico"
						title={job.finalFilePath}
						aria-label={$t.reveal()}
						onclick={() => openExportedFile(job, 'reveal')}><Icon name="FolderOpen" /></button
					>
				{/if}
			{/if}
			{#if !hero}<button
					class="ico"
					title={$t.details()}
					aria-label={$t.details()}
					aria-expanded={open}
					onclick={select}><Icon name={open ? 'ChevronUp' : 'ChevronDown'} /></button
				>{/if}
		</div>
	</div>
	{#if hero}
		<div class="progressHead row">
			<button onclick={select} aria-expanded={open}
				><Icon name={paused ? 'Pause' : 'Clapperboard'} size={15} />{status(job)}<Icon
					name={open ? 'ChevronUp' : 'ChevronDown'}
					size={15}
				/></button
			><strong dir="ltr">{Math.round(progress)} %</strong>
		</div>
		<Progress {progress} label={$LL.export.progressLabel()} />
		<div class="time">
			{#if video}<span
					>{$t.video()}
					<bdi dir="ltr"
						><b>{time(Math.min(job.videoLength, Math.max(0, job.currentTreatedTime)))}</b> / {time(
							job.videoLength
						)}</bdi
					></span
				>{/if}
			{#if duration != null}<span class="elapsed"
					>{$t.elapsed()} <b dir="ltr">{time(duration)}</b></span
				>{/if}
			{#if eta != null}<span class="row"
					><Icon name="Clock" size={13} />{$t.remaining()} <bdi dir="ltr">≈ {time(eta)}</bdi></span
				>{/if}
		</div>
	{/if}
</article>

<style>
	article {
		border-bottom: 1px solid var(--border-color);
		--tone: var(--text-secondary);
	}
	.job {
		padding: 11px 13px 11px 17px;
	}
	.job:hover {
		background: var(--soft);
	}
	.chosen {
		box-shadow: inset 3px 0 var(--accent-primary);
		background: var(--soft);
	}
	.chosen:dir(rtl) {
		box-shadow: inset -3px 0 var(--accent-primary);
	}
	.done {
		--tone: var(--ok);
	}
	.failed {
		--tone: var(--bad);
	}
	.info {
		gap: 11px;
	}
	.main {
		flex: 1;
		min-width: 0;
	}
	.main button {
		padding: 0;
		text-align: start;
		width: 100%;
		min-height: 0;
		justify-content: start;
		background: none;
	}
	.main .name {
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 600;
		font-size: 13px;
		line-height: 1.5;
		color: var(--text-primary);
	}
	.name:hover {
		text-decoration: underline;
	}
	.main:has(.reflection-link) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
	}
	.main:has(.reflection-link) .meta {
		width: auto;
		max-width: 100%;
	}
	.reflection-slot {
		flex: 1 0 0;
		min-width: 0;
		overflow: clip;
	}
	.main .reflection-link {
		width: max-content;
		padding-inline-start: 12px;
		margin-top: 3px;
		gap: 5px;
		font-size: 11.5px;
		color: var(--ok);
	}
	.reflection-link :global(svg) {
		width: 13px;
		height: 17px;
	}
	.reflection-link:hover {
		text-decoration: underline;
	}
	.main .meta {
		font-weight: 400;
		font-size: 11.5px;
		gap: 10px;
		margin-top: 3px;
		line-height: 1.45;
		white-space: nowrap;
		overflow: hidden;
	}
	.meta b {
		display: flex;
		gap: 4px;
		align-items: center;
		font-weight: 530;
		color: var(--tone);
	}
	.hero {
		padding: 18px 17px 16px;
		background: linear-gradient(105deg, var(--soft), transparent);
	}
	.hero .main .name {
		font-size: 14px;
	}
	.hero .meta span + span {
		border-inline-start: 1px solid var(--border-color);
		padding-inline-start: 9px;
	}
	.hero .tools {
		gap: 5px;
	}
	.hero :global(.ico) {
		border: 1px solid var(--border-color);
		background: var(--soft);
		color: var(--text-primary);
	}
	.hero :global(.ico:hover) {
		background: var(--bg-accent);
	}
	.tools :global(.stop) {
		color: var(--bad);
	}
	.tools :global(.stop:hover) {
		background: color-mix(in srgb, var(--bad) 15%, transparent);
	}
	.progressHead {
		gap: 7px;
		margin: 15px 0 8px;
		color: var(--accent-primary);
	}
	.progressHead button {
		padding: 0;
		min-height: 0;
		color: inherit;
		font-weight: 600;
		text-align: start;
	}
	.paused .progressHead {
		color: var(--gold);
	}
	.progressHead strong {
		margin-inline-start: auto;
		font-size: 14px;
		white-space: nowrap;
	}
	.hero :global(progress) {
		height: 6px;
		margin: 0;
	}
	.paused :global(progress::-webkit-progress-value) {
		background: var(--gold);
	}
	.time {
		display: flex;
		justify-content: space-between;
		gap: 6px;
		margin-top: 8px;
		color: var(--text-secondary);
		font-size: 11.5px;
	}
	.time b {
		font-weight: 500;
		color: var(--text-primary);
	}
	@media (max-width: 710px) {
		.info {
			gap: 9px;
		}
		.hero .tools {
			gap: 4px;
		}
		.hero {
			padding: 13px;
		}
		.hero .main .name {
			font-size: 13px;
		}
		.main .name {
			font-size: 12.5px;
		}
		.main .meta {
			gap: 7px;
			font-size: 11px;
		}
		.hero .meta span + span {
			padding-inline-start: 6px;
		}
		.hero .meta span:last-child {
			display: none;
		}
		.progressHead {
			margin-top: 11px;
		}
		.time {
			font-size: 11px;
		}
		.time .elapsed {
			display: none;
		}
		.job {
			padding: 9px 9px 9px 13px;
		}
	}
	@media (max-width: 365px) {
		.info {
			gap: 6px;
		}
		.job .meta span {
			display: none;
		}
	}
</style>
