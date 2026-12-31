<script lang="ts">
	import Icon from '../shared/Icon.svelte';
	import { bindEdits, collective } from '$lib/services/batch/collective.svelte';
	$effect(() => {
		const project = globalState.currentProject;
		if (project && context.active && context.currentProjectId === project.detail.id)
			bindEdits(project, (key, n) =>
				ModalManager.confirmModal(reviewMessage(key) + ' (' + n + ')')
			);
	});

	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import type { Batch } from '$lib/classes/project/Batch';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
	import { BatchService } from '$lib/services/batch/BatchService';
	import { getBatchSegmentationReviewCounts } from '$lib/services/batch/BatchSegmentationReview';
	import { getProjectTranslationReviewCounts } from '$lib/services/translations/TranslationFetchService';
	import {
		orderedReview,
		deleteCurrentBatchReviewProject,
		leaveBatchReview,
		navigateBatchReview,
		type BatchReviewDirection
	} from '$lib/services/batch/BatchReviewNavigationService';
	import { get } from 'svelte/store';
	import { onMount } from 'svelte';

	let batch = $state<Batch | null>(null);
	let currentId = $derived(globalState.shared.batchReview.currentProjectId);
	let reviewKind = $derived(globalState.shared.batchReview.kind);
	let reviewScope = $derived(globalState.shared.batchReview.scope);
	let editionName = $derived(globalState.shared.batchReview.editionName);
	let context = $derived(globalState.shared.batchReview);
	let busy = $derived(
		context.batchId !== null && BatchWorkspaceWorkflow.running.has(context.batchId)
	);
	let ordered = $derived(batch ? orderedReview(batch) : []);
	let navigationProjects = $derived(
		reviewScope === 'batch'
			? ordered
			: (ordered.filter((project) =>
					reviewKind === 'translation' && editionName
						? project.translations[editionName]?.status === 'needs_review'
						: project.segmentation.status === 'needs_review'
				) ?? [])
	);
	let navigationIndex = $derived(
		navigationProjects.findIndex((project) => project.projectId === currentId)
	);
	let hasPrevious = $derived(navigationIndex > 0);
	let hasNext = $derived(navigationIndex >= 0 && navigationIndex < navigationProjects.length - 1);
	let currentReviewResolved = $derived(
		globalState.currentProject && reviewScope === 'flagged'
			? reviewKind === 'translation' && editionName
				? getProjectTranslationReviewCounts(globalState.currentProject!, editionName).pending === 0
				: (() => {
						const review = getBatchSegmentationReviewCounts(globalState.currentProject!);
						return review.lowConfidence === 0 && review.coverage === 0;
					})()
			: false
	);
	let canNavigateNext = $derived(
		reviewScope === 'batch' ? hasNext : hasNext || currentReviewResolved
	);

	/**
	 * Résout une traduction Batch avant la génération automatique des types.
	 * @param {string} key Clé de traduction.
	 * @param {Record<string, string | number>} params Paramètres du message.
	 * @returns {string} Texte localisé.
	 */
	function reviewMessage(key: string, params: Record<string, string | number> = {}): string {
		const translator = Reflect.get(get(LL).batch, key) as
			| ((values?: Record<string, string | number>) => string)
			| undefined;
		return translator?.(params) ?? key;
	}

	/**
	 * Recharge le manifeste le plus récent pour les limites et la position.
	 * @returns {Promise<void>}
	 */
	async function refreshBatch(): Promise<void> {
		const batchId = globalState.shared.batchReview.batchId;
		if (batchId === null) return;
		batch = await BatchService.load(batchId);
		context.selection = [...(batch.selectedProjectIds ?? batch.projects.map((p) => p.projectId))];
		context.members = batch.projects.map((p) => p.projectId);
	}

	/**
	 * Lance une navigation puis actualise le manifeste affiché.
	 * @param {BatchReviewDirection} direction Sens demandé.
	 * @returns {Promise<void>}
	 */
	async function navigate(direction: BatchReviewDirection): Promise<void> {
		await navigateBatchReview(direction);
		if (globalState.shared.batchReview.active) await refreshBatch();
	}

	/**
	 * Confirme la suppression du projet courant avant de poursuivre la revue.
	 * @returns {Promise<void>}
	 */
	async function deleteCurrentProject(): Promise<void> {
		const confirmed = await ModalManager.confirmModal(
			reviewMessage('reviewDeleteProjectConfirm') +
				' (1) ' +
				globalState.currentProject?.detail.name
		);
		if (!confirmed) return;
		await deleteCurrentBatchReviewProject();
		if (globalState.shared.batchReview.active) await refreshBatch();
	}

	$effect(() => {
		const keys = globalState.settings?.shortcuts.BATCH;
		if (!keys) return;
		return ShortcutService.registerShortcuts([
			{
				key: keys.PREVIOUS_PROJECT,
				priority: 100,
				enabled: () => hasPrevious && !globalState.shared.batchReview.isNavigating,
				onKeyDown: () => void navigate('previous')
			},
			{
				key: keys.NEXT_PROJECT,
				priority: 100,
				enabled: () => canNavigateNext && !globalState.shared.batchReview.isNavigating,
				onKeyDown: () => void navigate('next')
			}
		]);
	});

	onMount(refreshBatch);
</script>

<div class="context shrink-0 grid items-center gap-1 border-b border-color bg-secondary px-2 py-1">
	<button
		class="justify-self-start flex h-9 min-w-9 items-center justify-center gap-1 whitespace-nowrap rounded px-1 text-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35"
		type="button"
		disabled={globalState.shared.batchReview.isNavigating}
		onclick={() => leaveBatchReview('batch')}
		aria-label={reviewMessage('reviewBackToBatch')}
		title={reviewMessage('reviewBackToBatch')}
	>
		<Icon name="List" /><span class="hidden lg:inline">{reviewMessage('reviewBackToBatch')}</span>
	</button>
	<div class="navigation flex min-w-0 items-center justify-center gap-1">
		<button
			class="flex shrink-0 h-9 w-9 items-center justify-center rounded text-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35"
			type="button"
			disabled={!hasPrevious || globalState.shared.batchReview.isNavigating}
			onclick={() => navigate('previous')}
			aria-label={reviewMessage('reviewPreviousProject')}
			title={shortcutTitle(
				reviewMessage('reviewPreviousProject'),
				globalState.settings?.shortcuts.BATCH.PREVIOUS_PROJECT.keys
			)}
		>
			<Icon name="ChevronLeft" />
		</button>
		<span class="min-w-0 max-w-56 truncate px-1 text-sm font-medium text-primary">
			{globalState.currentProject?.detail.name ?? ''}{reviewKind === 'translation' && editionName
				? ` ${batch?.projects.find((project) => project.projectId === currentId)?.translations[editionName]?.editionAuthor ?? editionName}`
				: ''}
		</span>
		<span
			class="ms-1 shrink-0 text-xs text-secondary"
			aria-label={reviewMessage('reviewingProject', {
				current: Math.max(navigationIndex + 1, 1),
				total: navigationProjects.length
			})}
		>
			{Math.max(navigationIndex + 1, 1)} / {navigationProjects.length}
		</span>
		<button
			class="flex shrink-0 h-9 w-9 items-center justify-center rounded text-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35"
			type="button"
			disabled={!canNavigateNext || globalState.shared.batchReview.isNavigating}
			onclick={() => navigate('next')}
			aria-label={reviewMessage('reviewNextProject')}
			title={shortcutTitle(
				reviewMessage('reviewNextProject'),
				globalState.settings?.shortcuts.BATCH.NEXT_PROJECT.keys
			)}
		>
			<Icon name="ChevronRight" />
		</button>
	</div>
	<div class="scope flex items-center gap-2 text-xs" title={reviewMessage('localEdit')}>
		<span class="hidden lg:inline">{reviewMessage('scopeLabel')}</span>
		<div
			class="flex flex-1 gap-1 rounded-md bg-primary p-[3px]"
			role="group"
			aria-label={reviewMessage('scopeLabel')}
		>
			{#each ['onlyHere', 'selectedScope', 'entireScope'] as const as scope (scope)}
				<button
					type="button"
					aria-pressed={(context.writeScope ?? 'onlyHere') === scope}
					disabled={!batch ||
						(busy && scope !== 'onlyHere') ||
						context.isNavigating ||
						(scope === 'selectedScope' && !context.selection?.includes(currentId ?? -1))}
					onclick={() => (context.writeScope = scope)}
				>
					{reviewMessage(scope)}{#if scope !== 'onlyHere'}&nbsp;({(scope === 'selectedScope'
							? context.selection
							: context.members
						)?.length ?? 0}){/if}
				</button>
			{/each}
		</div>
	</div>
	<div class="feedback flex items-center justify-end gap-1 text-xs text-secondary">
		{#if batch && !context.selection?.includes(currentId ?? -1) && context.writeScope !== 'entireScope'}
			<small>{reviewMessage('outside')}</small>
		{:else if context.writeScope && context.writeScope !== 'onlyHere'}
			<small class="hidden 2xl:block">{reviewMessage('localEdit')}</small>
		{/if}
		{#if collective.busy}<span>{reviewMessage('processing')}</span
			>{:else if collective.report.length}<details class="text-xs">
				<summary
					>{reviewMessage('resultRows')} · {collective.report.filter((r) => r.startsWith('✓'))
						.length}/{collective.report.length}</summary
				>
				<div
					class="absolute z-[110] end-0 top-full w-72 max-w-full max-h-60 overflow-auto rounded-lg border border-color bg-secondary p-3 shadow-xl"
				>
					{#each collective.report as line, index (index)}<p>
							{line.replace('Error: INVALID_DURATION', reviewMessage('clipTooLong'))}
						</p>{/each}
				</div>
			</details>{/if}
	</div>
	<button
		class="remove justify-self-end flex h-9 w-9 items-center justify-center rounded text-red-500 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35"
		type="button"
		disabled={busy || globalState.shared.batchReview.isNavigating}
		onclick={deleteCurrentProject}
		aria-label={reviewMessage('reviewDeleteProject')}
		title={reviewMessage('reviewDeleteProject')}
	>
		<Icon name="Trash2" />
	</button>
</div>

<style>
	.context {
		position: relative;
		grid-template-columns: minmax(0, 1fr) minmax(0, auto) auto minmax(0, 1fr);
	}
	.navigation {
		grid-column: 2;
		margin-inline-end: 12px;
	}
	:global([dir='rtl']) .navigation button {
		transform: scaleX(-1);
	}
	.scope button {
		flex: 1 0 auto;
		font-weight: 600;
		min-height: 28px;
		padding-inline: 10px;
		border-radius: 4px;
		color: var(--text-secondary);
	}
	.scope button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.scope button:disabled {
		opacity: 0.5;
	}
	.feedback,
	.remove {
		grid-area: 1 / 4;
	}
	.feedback {
		margin-inline-end: 40px;
	}
	summary {
		cursor: pointer;
		padding: 0.5rem;
	}
	@media (max-width: 899px) {
		.context {
			grid-template-columns: 36px minmax(0, 1fr) 36px;
		}
		.navigation {
			margin: 0;
		}
		.remove {
			grid-column: 3;
		}
		.scope,
		.feedback {
			grid-area: auto / 1 / auto / -1;
			justify-content: center;
			margin: 0;
		}
		.scope button {
			flex: 1 1 auto;
			min-height: 34px;
			padding-inline: 2px;
		}
		.feedback:empty {
			display: none;
		}
	}
</style>
