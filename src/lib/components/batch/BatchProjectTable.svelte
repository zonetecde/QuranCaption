<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import Icon from '../shared/Icon.svelte';
	import type { BatchProjectItem } from '$lib/classes/project/Batch';
	import { readThumbnail } from '$lib/services/project/projectThumbnail';
	import {
		batchMessage as msg,
		getBatchMediaActivityLabel,
		getBatchSegmentationActivityLabel,
		getBatchTranslationStatusLabel
	} from './batchProjectPresentation';
	import type { BatchMediaActivity } from '$lib/services/batch/BatchMediaService';
	import type {
		BatchSegmentationActivity,
		BatchSegmentationLiveStatus
	} from '$lib/services/batch/BatchSegmentationService';
	import BatchProjectStageCell from './BatchProjectStageCell.svelte';
	let {
		projects,
		editions,
		speech,
		selectedIds,
		operationActive,
		selectionLocked,
		canOpen,
		mediaActivities,
		segmentationActivities,
		segmentationLive,
		onToggleProject,
		onOpenProject,
		onReview,
		onMenu,
		onMove,
		sorted,
		scroll = $bindable(0)
	}: {
		projects: BatchProjectItem[];
		editions: string[];
		speech: boolean;
		selectedIds: Set<number>;
		operationActive: boolean;
		selectionLocked: boolean;
		canOpen: (id: number) => boolean;
		mediaActivities: Map<number, BatchMediaActivity>;
		segmentationActivities: Map<number, BatchSegmentationActivity>;
		segmentationLive: Map<number, BatchSegmentationLiveStatus>;
		onToggleProject: (id: number) => void;
		onOpenProject: (id: number) => void;
		onReview: (id: number, edition?: string) => void;
		onMenu: (p: BatchProjectItem) => void;
		onMove: (p: BatchProjectItem) => void;
		sorted: boolean;
		scroll: number;
	} = $props();
	let width = $state(1200),
		height = $state(600),
		detail = $state<BatchProjectItem>();
	let compact = $derived(width < 600),
		size = $derived(compact ? 136 : 70);
	let start = $derived(Math.max(0, Math.min(projects.length - 1, Math.floor(scroll / size)) - 4));
	let end = $derived(Math.min(projects.length, start + Math.ceil(height / size) + 9));
	let list = $state<HTMLDivElement>();
	let labels = $derived.by(() => {
		const map = new Map<string, string>();
		for (const p of projects)
			for (const e of Object.values(p.translations))
				if (!map.has(e.editionName))
					map.set(e.editionName, editionLabel(e.editionLanguage, e.editionAuthor) || e.editionName);
		return map;
	});
	let thumbs = new Map<number, ReturnType<typeof readThumbnail>>();
	/** @param {number} id Projet visible. @returns {ReturnType<typeof readThumbnail>} Aperçu léger. */
	function thumbnail(id: number): ReturnType<typeof readThumbnail> {
		if (!thumbs.has(id)) {
			if (thumbs.size >= 64) thumbs.delete(thumbs.keys().next().value!);
			thumbs.set(id, readThumbnail(id));
		}
		return thumbs.get(id)!;
	}
	import { onMount } from 'svelte';
	onMount(() => {
		if (list) list.scrollTop = scroll;
	});
</script>

<div
	class="list"
	data-list
	bind:this={list}
	bind:clientWidth={width}
	bind:clientHeight={height}
	onscroll={(e) => (scroll = e.currentTarget.scrollTop)}
>
	<div class="gridRows" class:compact style:--n={editions.length + 3}>
		{#if !compact}<div class="line heading">
				<span class="identity">{msg('project')}</span><span
					>{msg(speech ? 'transcribe' : 'aiSegmentation')}</span
				>{#each editions as name (name)}<span title={name}>{labels.get(name) ?? name}</span
					>{/each}<span>{msg('media')}</span><span>{msg('exportGroup')}</span>
			</div>{/if}
		<div style:height={start * size + 'px'}></div>
		{#each projects.slice(start, end) as row, index (row.projectId)}
			<!-- Les services mettent à jour les lignes en place. Relire les résumés visibles à chaque révision. -->
			{@const p = { ...projects[start + index] }}
			{@const seg = p.segmentation.status}
			<div
				data-row
				class="line"
				class:chosen={selectedIds.has(p.projectId)}
				style:height={size + 'px'}
			>
				<div class="identity">
					<input
						type="checkbox"
						checked={selectedIds.has(p.projectId)}
						aria-label={msg('selectProject') + ' ' + p.projectName}
						disabled={selectionLocked}
						onchange={() => onToggleProject(p.projectId)}
					/>
					<button
						class="name"
						disabled={!canOpen(p.projectId)}
						onclick={() => onOpenProject(p.projectId)}
					>
						{#if !speech}<span class="thumb"
								>{#await thumbnail(p.projectId) then preview}{#if preview?.jpeg}<img
											alt=""
											src={preview.jpeg}
										/>{:else}<Icon name="Play" size={16} />{/if}{/await}</span
							>{/if}
						<span
							><strong>{p.projectName}</strong><small
								>{p.durationMs ? new Date(p.durationMs).toISOString().slice(11, 19) : ''}
								{p.reciter}</small
							></span
						></button
					>
					<button
						aria-label={msg('actions')}
						disabled={operationActive}
						onclick={() => (detail = row)}><Icon name="Ellipsis" /></button
					>
				</div>
				<div class="states">
					<button
						disabled={!canOpen(p.projectId)}
						class:ok={seg.endsWith('verified')}
						class:warn={seg === 'needs_review' || seg === 'failed'}
						title={p.segmentation.error ??
							getBatchSegmentationActivityLabel(
								p,
								segmentationActivities.get(p.projectId),
								segmentationLive.get(p.projectId)
							)}
						onclick={() =>
							seg === 'needs_review' ? onReview(p.projectId) : onOpenProject(p.projectId)}
					>
						{#if compact}{msg(speech ? 'transcribe' : 'subtitlesGroup')} ·&nbsp;
						{/if}{seg.endsWith('verified')
							? compact
								? '✓'
								: '✓ ' + msg('valid')
							: seg === 'needs_review'
								? '⚑ ' + msg('reviewRows')
								: getBatchSegmentationActivityLabel(
										p,
										segmentationActivities.get(p.projectId),
										segmentationLive.get(p.projectId)
									)}</button
					>
					{#each editions as name (name)}
						{@const state = p.translations[name] ? { ...p.translations[name] } : undefined}
						<button
							disabled={!canOpen(p.projectId)}
							class:ok={!!state?.status.endsWith('verified')}
							class:warn={state?.status === 'needs_review' || state?.status === 'failed'}
							title={editionLabel(name, state?.editionAuthor)}
							onclick={() =>
								state?.status === 'needs_review'
									? onReview(p.projectId, name)
									: onOpenProject(p.projectId)}
						>
							{#if compact}{state?.editionLanguage || name} ·&nbsp;
							{/if}{!state
								? '—'
								: state.status.endsWith('verified')
									? compact
										? '✓'
										: '✓ ' + msg('valid')
									: state.status === 'needs_review'
										? '⚑ ' + msg('reviewRows')
										: getBatchTranslationStatusLabel(state.status)}</button
						>
					{/each}
				</div>
				<div class="states activity">
					<span
						>{#if compact}{msg('media')} ·&nbsp;{/if}{getBatchMediaActivityLabel(
							p,
							mediaActivities.get(p.projectId)
						)}
						{p.media.status === 'processing' ? p.media.progress + '%' : ''}</span
					>
					<span title={p.export.error ?? p.export.outputPath ?? ''}
						>{#if compact}{msg('exportGroup')} ·&nbsp;{/if}{p.export.status === 'not_started'
							? '—'
							: msg(p.export.status)}
						{p.export.status === 'processing' ? p.export.progress + '%' : ''}</span
					>
				</div>
			</div>
		{/each}
		<div style:height={Math.max(0, projects.length - end) * size + 'px'}></div>
	</div>
</div>
{#if detail}
	{@const p = detail}
	<div
		class="absolute inset-0 z-[110] flex items-center justify-center bg-black/55 modal-backdrop p-3"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-label={p.projectName}
			class="detail w-full max-w-lg max-h-full overflow-auto modal-surface p-5"
		>
			<div class="-m-5 mb-0">
				<ModalHeader title={p.projectName} icon="folder" close={() => (detail = undefined)} />
			</div>
			<p class="break-all text-xs text-secondary py-3">{p.source.value}</p>
			<table>
				<tbody
					>{#each ['media', 'segmentation'] as stage (stage)}<tr
							><BatchProjectStageCell
								project={p}
								stage={stage === 'media' ? 'media' : 'segmentation'}
								mediaActivity={mediaActivities.get(p.projectId)}
								segmentationActivity={segmentationActivities.get(p.projectId)}
								segmentationLive={segmentationLive.get(p.projectId)}
							/></tr
						>{/each}
					{#each Object.values(p.translations) as translationState (translationState.editionName)}<tr
							><td>{translationState.editionName}</td><BatchProjectStageCell
								project={p}
								stage="translation"
								{translationState}
							/></tr
						>{/each}</tbody
				>
			</table>
			<p>
				{p.style.error ?? p.style.presetName ?? ''}
				{p.export.error ?? p.export.outputPath ?? ''}
			</p>
			<button
				class="btn"
				disabled={sorted || p.order === 1}
				onclick={() => {
					detail = undefined;
					onMove(p);
				}}>{msg('moveUp')}</button
			>
			{#if p.media.status !== 'completed'}<button
					class="btn"
					onclick={() => {
						detail = undefined;
						onMenu(p);
					}}>{msg('relinkRows')}</button
				>{/if}
		</div>
	</div>
{/if}

<style>
	.list {
		max-height: 100dvh;
		overflow: auto;
		flex: 1;
		min-height: 0;
		font-size: 12px;
	}
	.gridRows {
		min-width: calc(260px + var(--n) * 112px);
	}
	.line {
		display: grid;
		grid-template-columns: minmax(260px, 1.6fr) repeat(var(--n), minmax(112px, 1fr));
		align-items: center;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-primary);
	}
	.line.chosen {
		background: color-mix(in srgb, var(--accent-primary) 8%, var(--bg-primary));
	}
	.heading {
		position: sticky;
		top: 0;
		z-index: 3;
		height: 40px;
		background: var(--bg-secondary);
	}
	.identity,
	.name {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.identity {
		position: sticky;
		inset-inline-start: 0;
		background: inherit;
		height: 100%;
		padding: 0 12px;
		z-index: 1;
	}
	.name {
		flex: 1;
		text-align: start;
	}
	.line span,
	.line button,
	small,
	strong {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	small,
	strong {
		display: block;
	}
	small {
		font-size: 11px;
		color: var(--text-secondary);
	}
	strong {
		font-size: 13px;
	}
	.thumb {
		display: grid;
		place-items: center;
		flex: none;
		width: 56px;
		height: 38px;
		border-radius: 4px;
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.states {
		display: contents;
		color: var(--text-secondary);
	}
	.states button {
		text-align: start;
		color: var(--accent-primary);
	}
	.states .ok {
		color: var(--success-color, #22cba6);
	}
	.states .warn {
		color: #e99e24;
	}
	.compact {
		min-width: 0;
	}
	.compact .line {
		display: block;
		padding: 4px 0;
	}
	.compact .identity {
		height: 56px;
	}
	.compact .states {
		display: flex;
		gap: 8px;
		align-items: center;
		overflow-x: auto;
		scrollbar-width: thin;
		white-space: nowrap;
		padding: 4px 12px;
		font-size: 12px;
	}
	.compact .states > * {
		flex: none;
	}
	.compact .activity {
		gap: 16px;
		font-size: 11px;
	}

	.heading {
		color: var(--text-secondary);
		font-weight: 600;
	}
	.line:not(.heading):hover {
		background: color-mix(in srgb, var(--accent-primary) 11%, var(--bg-primary));
	}
	.identity > button:last-child,
	.detail button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 36px;
		min-width: 32px;
		padding: 6px;
		border-radius: 8px;
	}
	.identity button:enabled:hover,
	.states button:enabled:hover {
		color: var(--accent-primary);
		text-decoration: underline;
	}
	.states button {
		justify-self: start;
		max-width: 100%;
		padding: 7px 8px;
		border-radius: 7px;
	}
	.states .ok,
	.states .warn {
		background: color-mix(in srgb, currentColor 8%, transparent);
	}
	.line .name strong {
		font-size: 14px;
	}
	.detail table {
		margin-block: 12px;
		width: 100%;
		table-layout: fixed;
		overflow-wrap: anywhere;
	}
	.detail button {
		margin-inline-end: 6px;
		padding-inline: 12px;
	}
	.detail td {
		padding: 10px 0;
		border-top: 1px solid var(--border-color);
	}
	.compact .identity > button {
		min-height: 42px;
	}
	.compact .states button {
		min-height: 36px;
	}
</style>
