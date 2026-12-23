<script lang="ts">
	import { getContext } from 'svelte';
	import { ExportKind, type default as Exportation } from '$lib/classes/export/Exportation.svelte';
	import { readThumbnail } from '$lib/services/project/projectThumbnail';
	import Icon from '../shared/Icon.svelte';
	import { format, labels as t } from './monitor';
	let {
		job,
		projectId,
		large = false
	}: { job?: Exportation; projectId?: number; large?: boolean } = $props();
	const video = $derived(!job || job.exportKind === ExportKind.Video);
	const cache = getContext<Map<number, ReturnType<typeof readThumbnail>>>('export-previews');
	let preview = $state.raw<Awaited<ReturnType<typeof readThumbnail>>>();
	$effect(() => {
		const id = job?.sourceProjectId ?? projectId;
		preview = undefined;
		if (!video || id == null) return;
		let current = true;
		if (!cache.has(id)) cache.set(id, readThumbnail(id));
		void cache.get(id)?.then((data) => {
			if (current) preview = data;
		});
		return () => {
			current = false;
		};
	});
</script>

<div class="thumb" class:large title={!job || video ? $t.preview() : format(job)}>
	{#if preview?.jpeg}<img src={preview.jpeg} alt={$t.preview()} />
	{:else if preview?.peaks}<svg viewBox="0 0 288 48" aria-hidden="true"
			>{#each preview.peaks as p, i (i)}<rect
					x={i * 3}
					y={24 - p * 0.22}
					width="2"
					height={Math.max(1, p * 0.44)}
					fill="currentColor"
				/>{/each}</svg
		>
	{:else}<Icon
			name={video
				? 'Clapperboard'
				: job?.exportKind === ExportKind.Image
					? 'Images'
					: job && format(job) === 'JSON'
						? 'FileBraces'
						: 'Subtitles'}
			size={large ? 42 : 19}
		/>{/if}
	{#if job}<small dir="ltr">{format(job)}</small>{/if}
</div>

<style>
	.thumb {
		width: 68px;
		height: 42px;
		position: relative;
		overflow: hidden;
		border-radius: 5px;
		flex: none;
		background: color-mix(in srgb, var(--accent-primary) 15%, var(--bg-secondary));
		display: grid;
		place-items: center;
		color: var(--accent-primary);
	}
	img {
		width: 100%;
		height: 100%;
		position: absolute;
		object-fit: cover;
	}
	small {
		position: absolute;
		bottom: 2px;
		inset-inline-end: 2px;
		padding: 1px 4px;
		background: #0a101acf;
		color: #f5f8fc;
		font-size: 9px;
		border-radius: 3px;
		line-height: 1.5;
	}
	:global(.hero) .thumb {
		width: 86px;
		height: 51px;
	}
	.large {
		width: 100%;
		height: auto;
		aspect-ratio: 16/8.4;
		margin: 13px 0;
	}
	.large small {
		bottom: 7px;
		inset-inline-end: 7px;
		font-size: 11px;
	}
	@media (max-width: 710px) {
		.thumb:not(.large) {
			width: 56px;
			height: 39px;
		}
		.large {
			aspect-ratio: 16/7;
		}
	}
	@media (max-width: 365px) {
		:global(.hero) .thumb {
			display: none;
		}
		.thumb:not(.large) {
			width: 43px;
		}
	}
</style>
