<script lang="ts">
	import { type BatchRun } from '$lib/services/export/batchRuns';
	import {
		ExportState as E,
		type default as Exportation
	} from '$lib/classes/export/Exportation.svelte';
	import { labels as t, states } from './monitor';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '../shared/Icon.svelte';
	import ExportThumb from './ExportThumb.svelte';
	import Progress from '../shared/Progress.svelte';
	let {
		run,
		jobs,
		context,
		select
	}: {
		run: BatchRun;
		jobs: Exportation[];
		context: (event: MouseEvent, job: Exportation) => void;
		select: (job: Exportation) => void;
	} = $props();
	let expanded = $state(false);
	const submitted = $derived(
		new Map(jobs.filter((j) => j.batch?.runId === run.id).map((j) => [j.batch!.order, j]))
	);
	const files = $derived([...submitted.values()]);
	const completed = $derived(files.filter((j) => j.currentState === E.Exported));
	const failed = $derived(
		files.filter((j) => j.currentState === E.Error).length +
			[...run.failures.keys()].filter((i) => !submitted.has(i)).length
	);
	const canceled = $derived(files.filter((j) => j.currentState === E.Canceled).length);
	const planned = $derived(
		run.outputs.filter((o) => !submitted.has(o.order) && !run.failures.has(o.order))
	);
	const variants = $derived(
		new Map(run.outputs.filter((o) => o.variantId != null).map((o) => [o.variantId, o.variant]))
	);
</script>

<section>
	<button class="group" aria-expanded={expanded} onclick={() => (expanded = !expanded)}
		><Icon name="Library" /><bdi class="truncate">{run.name}</bdi><span class="ms-auto text-accent"
			>{$t.done()} <bdi>{completed.length} / {run.outputs.length}</bdi></span
		><Icon name={expanded ? 'ChevronUp' : 'ChevronDown'} /></button
	>
	<div class="row">
		<div class="flex-1">
			<Progress progress={(100 * completed.length) / run.outputs.length} label={$t.planned()} />
		</div>
		<span>{$t.statePending()} {planned.length}</span>
		{#if failed}<span class="failed">{$t.failed()} {failed}</span>{/if}
		{#if canceled}<span>{$t.cancelled()} {canceled}</span>{/if}
	</div>
	{#if expanded}
		<div class="grid grid-cols-2 gap-x-3 gap-y-1 px-4 pb-3 text-secondary tabular-nums">
			<span>{$t.submitted()} {files.length}</span>
			<span
				>{$LL.export.inProgressCount({
					count: files.filter(
						(j) => j.isOnGoing() && j.pausedAt == null && j.currentState !== E.WaitingForRecord
					).length
				})}</span
			>
			<span>{$t.skipped()} {run.skipped}</span>
			<span>{$t.blocked()} {run.blocked}</span>
		</div>
		{#each variants as [id, name] (id)}
			<div class="row">
				<bdi>{name}</bdi>
				<bdi
					>{completed.filter((j) => j.batch?.variantId === id).length} / {run.outputs.filter(
						(o) => o.variantId === id
					).length}</bdi
				>
			</div>
		{/each}
	{/if}
	{#if !expanded && planned.length}
		<h3>{$t.planned()} ({planned.length})</h3>
		{#each planned.slice(0, 3) as output, i (output.order)}
			<div class="next">
				<ExportThumb projectId={output.projectId} />
				<div class="min-w-0">
					<bdi class="truncate block">{output.project}</bdi>
					<div class="position">
						<span class="rounded bg-primary px-1.5 tabular-nums">{i + 1}</span>
						{$t.statePending()}
						{#if output.variant}<bdi class="truncate rounded bg-accent px-1.5">{output.variant}</bdi
							>{/if}
					</div>
				</div>
			</div>
		{/each}
		{#if planned.length > 3}<button class="all" onclick={() => (expanded = true)}
				>{$t.all()} ({planned.length})</button
			>{/if}
	{:else if expanded}
		{#each run.outputs as output (output.order)}
			{@const job = submitted.get(output.order)}
			{@const failure = run.failures.get(output.order)}
			<button
				class="output"
				oncontextmenu={(event) => job && context(event, job)}
				disabled={!job}
				title={failure ?? output.project}
				onclick={() => job && select(job)}
			>
				<bdi class="truncate">{output.project}</bdi>{#if output.variant}<bdi>{output.variant}</bdi
					>{/if}
				<span class="ms-auto" class:failed={failure}
					>{job
						? job.isOnGoing() && job.pausedAt != null
							? $t.paused()
							: $states[job.currentState]
						: failure
							? $t.failed()
							: $t.planned()}</span
				>
			</button>
		{/each}{/if}
</section>

<style>
	.next,
	h3 {
		background: var(--bg-secondary);
		padding: 11px 16px;
	}
	h3 {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.8px;
		font-weight: 650;
		color: var(--text-secondary);
		padding-bottom: 5px;
	}
	.next {
		display: flex;
		align-items: center;
		gap: 11px;
		border-bottom: 1px solid var(--border-color);
		font-size: 13px;
		font-weight: 600;
	}
	.position {
		display: flex;
		align-items: center;
		gap: 5px;
		font-weight: 400;
		font-size: 11.5px;
		color: var(--text-secondary);
		margin-top: 3px;
	}
	section .all {
		width: 100%;
		min-height: 40px;
		color: var(--accent-primary);
		background: var(--bg-secondary);
	}
	@media (max-width: 710px) {
		.next {
			padding: 9px 13px;
			font-size: 12.5px;
		}
	}

	section {
		border-bottom: 1px solid var(--border-color);
		background: var(--soft);
		font-size: 12px;
	}
	section .group,
	.output {
		width: 100%;
		padding: 12px 16px;
		justify-content: start;
		text-align: start;
		color: var(--text-primary);
	}
	.row {
		padding: 0 15px 12px;
		color: var(--text-secondary);
		flex-wrap: wrap;
	}
	.row :global(progress) {
		height: 4px;
		margin: 0;
	}
	.output {
		padding: 6px 16px;
		background: var(--bg-secondary);
		border-top: 1px solid var(--border-color);
	}
	.output:disabled {
		opacity: 1;
		color: var(--text-secondary);
	}
	.failed {
		color: var(--bad);
	}
	span {
		flex: none;
	}
</style>
