<script lang="ts">
	import { taskMessages } from '$lib/i18n/tasks';

	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	const origin = globalState.currentProject!;
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { listen, type UnlistenFn } from '@tauri-apps/api/event';
	import { onDestroy, onMount } from 'svelte';
	import toast from 'svelte-5-french-toast';

	import AiMetricsGrid from '../../translationsEditor/modal/shared/AiMetricsGrid.svelte';
	import TranslationsEditorModalShell from '../../translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';
	import type { AdvancedTrimUsage } from '$lib/services/ai/AdvancedAITrimming';
	import {
		applyAiSubtitleSplitValidationSuccess,
		buildAiSubtitleSplitBatches,
		buildAiSubtitleSplitCandidates,
		runAiSubtitleSplitBatchStreaming,
		validateAiSubtitleSplitBatchResult,
		type AiSubtitleSplitCandidate
	} from '$lib/services/ai/AiSubtitleSplittingService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { getSubtitleClipWordCount } from '$lib/services/segmentation/review';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	type ActivityEntry = {
		id: string;
		step: string;
		message: string;
		tone: 'info' | 'success' | 'error';
	};
	type StatusEventPayload = {
		batchId: string;
		step: string;
		message: string;
	};
	type ChunkEventPayload = {
		batchId: string;
		delta: string;
		kind: string;
	};
	type CompleteEventPayload = {
		batchId: string;
		rawText: string;
		usage?: AdvancedTrimUsage;
	};

	let { close }: { close: () => void } = $props();

	const AI_SPLIT_MIN_WORDS = 1;
	const AI_SPLIT_MAX_WORDS = 30;
	const sourceProject = origin!;
	const controller = new AbortController();
	/** @returns {boolean} La modale appartient toujours au projet qui l'a ouverte. */
	const isOpen = () => !controller.signal.aborted && origin === sourceProject;
	let maxWords = $derived(sourceProject.projectEditorState.subtitlesEditor.aiSemanticSplitMaxWords);

	let eligibleCandidates = $state.raw<AiSubtitleSplitCandidate[]>([]);
	let isLoadingCandidates = $state(true);
	let isRunning = $state(false);
	const session = new ManualAiSession('community', 'subtitle_split');
	const manualMode = $derived(session.method !== 'personal');
	let completedBatches = $state(0);
	let successfulBatches = $state(0);
	let successfulSegments = $state(0);
	let failedSegments = $state(0);
	let appliedSplits = $state(0);
	let currentBatchId = $state('');
	let streamedResponse = $state('');
	let latestSummary = $state('');
	let activityLog: ActivityEntry[] = $state([]);
	let batchUsageById: Record<string, AdvancedTrimUsage> = $state({});
	let unlistenFns: UnlistenFn[] = [];
	let activeBatchIds = new Set<string>();
	let activityCounter = 0;

	// Réindexer après filtrage pour que chaque réponse IA cible le bon sous-titre.
	const candidates = $derived(
		eligibleCandidates
			.filter(({ wordCount }) => wordCount > maxWords)
			.map((candidate, segmentIndex) => ({ ...candidate, segmentIndex, maxWords }))
	);
	const batches = $derived(buildAiSubtitleSplitBatches(candidates));
	const totalWords = $derived(
		candidates.reduce((total, candidate) => total + candidate.wordCount, 0)
	);
	const resultingChunks = $derived(
		candidates.reduce(
			(total, candidate) => total + Math.ceil(candidate.wordCount / candidate.maxWords),
			0
		)
	);
	const missingWbwCount = $derived(
		sourceProject.content.timeline
			.getRecitationTrack()
			.clips.filter(
				(subtitle) =>
					subtitle instanceof SubtitleClip &&
					getSubtitleClipWordCount(subtitle) > maxWords &&
					!subtitle.alignmentMetadata
			).length
	);

	/**
	 * Ajoute une entrée au journal d'activité.
	 *
	 * @param {string} step Étape concernée.
	 * @param {string} message Message à afficher.
	 * @param {'info' | 'success' | 'error'} tone Ton visuel.
	 * @returns {void}
	 */
	function addActivity(
		step: string,
		message: string,
		tone: 'info' | 'success' | 'error' = 'info'
	): void {
		activityCounter++;
		activityLog = [
			{ id: `ai-subtitle-split-activity-${activityCounter}`, step, message, tone },
			...activityLog
		].slice(0, 80);
	}

	/**
	 * Réinitialise les compteurs avant une nouvelle exécution.
	 *
	 * @returns {void}
	 */
	function resetRunState(): void {
		completedBatches = 0;
		successfulBatches = 0;
		successfulSegments = 0;
		failedSegments = 0;
		appliedSplits = 0;
		currentBatchId = '';
		streamedResponse = '';
		latestSummary = '';
		activityLog = [];
		batchUsageById = {};
		activeBatchIds = new Set<string>();
	}

	/**
	 * Reçoit les changements d'état du streaming actif.
	 *
	 * @param {{payload: StatusEventPayload}} event Événement Tauri.
	 * @returns {void}
	 */
	function handleStatusEvent(event: { payload: StatusEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		addActivity(payload.step, payload.message, payload.step === 'failed' ? 'error' : 'info');
	}

	/**
	 * Accumule uniquement les fragments JSON de la réponse active.
	 *
	 * @param {{payload: ChunkEventPayload}} event Événement Tauri.
	 * @returns {void}
	 */
	function handleChunkEvent(event: { payload: ChunkEventPayload }): void {
		const payload = event.payload;
		if (
			!activeBatchIds.has(payload.batchId) ||
			payload.batchId !== currentBatchId ||
			payload.kind !== 'response'
		) {
			return;
		}
		streamedResponse += payload.delta;
	}

	/**
	 * Enregistre le JSON final et l'usage du lot terminé.
	 *
	 * @param {{payload: CompleteEventPayload}} event Événement Tauri.
	 * @returns {void}
	 */
	function handleCompleteEvent(event: { payload: CompleteEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		if (payload.batchId === currentBatchId) streamedResponse = payload.rawText;
		if (payload.usage) {
			batchUsageById = { ...batchUsageById, [payload.batchId]: payload.usage };
		}
	}

	/**
	 * Calcule le pourcentage de lots terminés.
	 *
	 * @returns {number} Progression arrondie entre 0 et 100.
	 */
	function getProgressPercent(): number {
		return batches.length === 0 ? 0 : Math.round((completedBatches / batches.length) * 100);
	}

	/**
	 * Résume les tokens réellement déclarés par le fournisseur.
	 *
	 * @returns {string} Résumé localisé de l'usage.
	 */
	function getActualUsageSummary(): string {
		const usageList = Object.values(batchUsageById);
		if (usageList.length === 0) return get(LL).editor.usageUnavailable();
		return get(LL).editor.tokenUsageSummary({
			input: usageList.reduce((total, item) => total + (item.inputTokens ?? 0), 0),
			output: usageList.reduce((total, item) => total + (item.outputTokens ?? 0), 0),
			total: usageList.reduce((total, item) => total + (item.totalTokens ?? 0), 0)
		});
	}

	/**
	 * Met à jour la limite de mots propre au découpage IA.
	 *
	 * @param {number} value Nouvelle limite demandée.
	 * @returns {void}
	 */
	function updateMaxWords(value: number): void {
		if (!isOpen()) return;
		sourceProject.projectEditorState.subtitlesEditor.aiSemanticSplitMaxWords = Math.min(
			AI_SPLIT_MAX_WORDS,
			Math.max(AI_SPLIT_MIN_WORDS, Number.isFinite(value) ? Math.round(value) : 5)
		);
	}

	/**
	 * Charge les sous-titres éligibles et leurs mots Quran indexés.
	 *
	 * @returns {Promise<void>} Résolution une fois la liste prête.
	 */
	async function loadCandidates(): Promise<void> {
		if (!isOpen()) return;
		isLoadingCandidates = true;
		eligibleCandidates = [];
		try {
			const loadedCandidates = await buildAiSubtitleSplitCandidates(
				AI_SPLIT_MIN_WORDS,
				sourceProject
			);
			if (isOpen()) eligibleCandidates = loadedCandidates;
		} catch (error) {
			if (!isOpen()) return;
			addActivity('failed', error instanceof Error ? error.message : String(error), 'error');
		} finally {
			if (isOpen()) isLoadingCandidates = false;
		}
	}

	/**
	 * Exécute les lots IA, valide leurs limites puis applique les coupes sûres.
	 *
	 * @returns {Promise<void>} Résolution une fois tous les lots traités.
	 */
	async function runAiSubtitleSplit(): Promise<void> {
		if (isRunning || !isOpen()) return;
		const apiKey = globalState.settings!.aiTranslationSettings.openAiApiKey.trim();
		if (!manualMode && !apiKey) {
			toast.error(get(LL).translations.configureAiKeyFirst());
			return;
		}
		const endpoint = globalState.settings!.aiTranslationSettings.textAiApiEndpoint.trim();
		if (!manualMode && !endpoint) {
			toast.error(get(LL).translations.configureTextAiFirst());
			return;
		}
		if (batches.length === 0) {
			toast.error(get(LL).editor.noSubtitlesMatchSplitRules());
			return;
		}

		const runBatches = [...batches].map((batch) => ({ ...batch, batchId: crypto.randomUUID() }));
		resetRunState();
		const lock = translationLock(sourceProject);
		if (lock) {
			toast.error(lock);
			return;
		}
		if (
			!task.start({
				operation: 'subtitle_split',
				project: sourceProject,
				title: $LL.editor.aiSemanticSplitAssistant(),
				session,
				stop: () => controller.abort()
			})
		)
			return;
		try {
			let valid = task.active ? () => !task.stopped : projectTask(sourceProject);
			/** @returns {boolean} Le lot peut encore être appliqué dans la session d'origine. */
			const isCurrent = () => isOpen() && valid() && !translationLock(sourceProject);
			const analyticsWorkflow = AnalyticsService.trackSegmentationStarted({ mode: session.method });
			isRunning = true;

			let manualResponses: Awaited<ReturnType<ManualAiSession['prepareBatches']>> | undefined;
			if (manualMode) {
				try {
					manualResponses = await session.prepareBatches(
						'subtitle_split',
						runBatches,
						validateAiSubtitleSplitBatchResult,
						/** @returns {string} Validité de la révision de départ. */
						() => String(isCurrent())
					);
				} catch (error) {
					AnalyticsService.trackSegmentationUsage(
						analyticsWorkflow,
						error instanceof DOMException && error.name === 'AbortError' ? 'canceled' : 'failed'
					);
					isRunning = false;
					if (isCurrent() && !(error instanceof DOMException && error.name === 'AbortError')) {
						task.error = error instanceof Error ? error.message : String(error);
						if (!task.minimized) toast.error(task.error);
					}
					return;
				}
			}
			activeBatchIds = new Set(runBatches.map((batch) => batch.batchId));
			addActivity(
				'queued',
				get(LL).editor.aiSemanticSplitStarting({
					segments: candidates.length,
					batches: runBatches.length
				})
			);

			for (let batchIndex = 0; batchIndex < runBatches.length; batchIndex++) {
				if (!isCurrent()) break;
				const batch = runBatches[batchIndex];
				currentBatchId = batch.batchId;
				streamedResponse = '';
				const label = get(LL).editor.batchProgress({
					current: batchIndex + 1,
					total: runBatches.length
				});
				addActivity(
					'queued',
					get(LL).editor.aiSemanticSplitBatchQueued({
						label,
						segments: batch.segments.length,
						words: batch.wordCount
					})
				);

				try {
					const response = manualResponses
						? manualResponses.get(batch.batchId)!
						: await runAiSubtitleSplitBatchStreaming(
								{
									apiKey,
									endpoint,
									model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
									reasoningEffort:
										globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
									batchId: batch.batchId,
									batch: batch.request
								},
								undefined,
								{ signal: controller.signal, isCurrent }
							);
					if (!isCurrent()) break;
					streamedResponse = response.rawText;
					addActivity('validating', get(LL).editor.validatingBatch({ label }));

					const validation = validateAiSubtitleSplitBatchResult(batch, response.parsed);
					const applyReport = await applyAiSubtitleSplitValidationSuccess(
						validation.validSegments,
						sourceProject,
						isCurrent
					);
					if (!isOpen()) break;
					if (applyReport.appliedSplits > 0)
						valid = task.active ? () => !task.stopped : projectTask(sourceProject);
					if (!isCurrent()) break;
					const validationFailures = batch.segments.length - validation.validSegments.length;
					const batchFailures = validationFailures + applyReport.erroredSegments;
					if (validationFailures)
						AnalyticsService.diagnose('subtitle_split', 'validate', undefined, {
							...analyticsWorkflow,
							code: 'invalid_response'
						});
					if (applyReport.erroredSegments)
						AnalyticsService.diagnose('subtitle_split', 'apply', undefined, analyticsWorkflow);
					successfulSegments += applyReport.appliedSegments;
					failedSegments += batchFailures;
					appliedSplits += applyReport.appliedSplits;
					if (batchFailures === 0) successfulBatches++;

					if (applyReport.appliedSegments > 0) {
						addActivity(
							'applied',
							get(LL).editor.aiSemanticSplitAppliedSegments({
								applied: applyReport.appliedSegments,
								total: batch.segments.length
							}),
							'success'
						);
					}
					for (const error of [...validation.errors, ...applyReport.errors]) {
						addActivity('failed', error, 'error');
					}
				} catch (error) {
					if (!isCurrent()) break;
					failedSegments += batch.segments.length;
					addActivity('failed', error instanceof Error ? error.message : String(error), 'error');
				}
				completedBatches = batchIndex + 1;
			}

			AnalyticsService.trackSegmentationUsage(
				analyticsWorkflow,
				successfulSegments === 0 ? 'failed' : failedSegments ? 'partial' : 'completed',
				{ completed_count: successfulSegments, failed_count: failedSegments }
			);
			isRunning = false;
			activeBatchIds = new Set<string>();
			const blocked = translationLock(sourceProject);
			if (blocked) toast.error(blocked);
			if (!isCurrent()) return;
			latestSummary = get(LL).editor.aiSemanticSplitRunSummary({
				successful: successfulSegments,
				total: candidates.length,
				failed: failedSegments,
				splits: appliedSplits
			});
			if (failedSegments > 0) toast.error(get(LL).editor.aiSemanticSplitCompletedWithIssues());
			else if (!task.minimized)
				toast.success(get(LL).editor.aiSemanticSplitApplied({ count: appliedSplits }));
			if (manualMode && !task.active) close();
			else if (appliedSplits > 0) void loadCandidates();
		} catch (cause) {
			task.error = String(cause);
			if (!task.active) throw cause;
		} finally {
			await task.finish(
				failedSegments && !successfulSegments ? taskMessages($LL.editor).taskFailed() : '',
				!!failedSegments && !!successfulSegments
			);
		}
	}

	onMount(async () => {
		void loadCandidates();
		const listeners = [
			await listen('advanced-ai-subtitle-split-status', handleStatusEvent),
			await listen('advanced-ai-subtitle-split-chunk', handleChunkEvent),
			await listen('advanced-ai-subtitle-split-complete', handleCompleteEvent)
		];
		if (controller.signal.aborted) {
			for (const unlisten of listeners) unlisten();
		} else unlistenFns = listeners;
	});

	onDestroy(() => {
		controller.abort();
		session.cancel();
		for (const unlisten of unlistenFns) unlisten();
		unlistenFns = [];
	});
</script>

<TranslationsEditorModalShell
	manualSession={session}
	manual={manualMode}
	busy={isRunning}
	{close}
	title={$LL.editor.aiSemanticSplitAssistant()}
	icon="call_split"
	shellClass="h-[92vh] xl:h-[84vh] w-[clamp(1000px,90vw,1400px)] max-w-[94vw] xl:max-w-[82vw]"
	bodyClass="flex-1 min-h-0 overflow-hidden grid grid-cols-[minmax(0,0.9fr)_minmax(360px,1.1fr)]"
	workspace={{
		configuration: {
			title: $LL.editor.configuration(),
			description: $LL.editor.aiSemanticSplitExplanation(),
			icon: 'auto_fix_high'
		},
		provider: {
			title: $LL.editor.aiProvider(),
			description: $LL.editor.aiProviderConfigHint(),
			currentModelLabel: $LL.editor.currentModel(),
			model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
			endpointLabel: $LL.editor.endpoint(),
			endpoint: globalState.settings!.aiTranslationSettings.textAiApiEndpoint,
			notSetLabel: $LL.editor.notSet()
		},
		run: {
			title: $LL.editor.run(),
			description: $LL.editor.aiSemanticSplitRunDescription(),
			buttonLabel: isRunning
				? $LL.editor.runningAiSemanticSplit()
				: isLoadingCandidates
					? $LL.editor.loadingSegments()
					: $LL.editor.runAiSemanticSplit(),
			disabled: isRunning || isLoadingCandidates || batches.length === 0,
			onclick: runAiSubtitleSplit
		},
		status: {
			title: isRunning
				? $LL.editor.aiSemanticSplitInProgress()
				: $LL.editor.latestAiSemanticSplitRun(),
			subtitle: isRunning
				? $LL.editor.batchProgress({ current: completedBatches, total: batches.length })
				: latestSummary || $LL.editor.noSummaryYet(),
			progressPercent: getProgressPercent(),
			metrics: [
				{ label: $LL.editor.successfulSegments(), value: successfulSegments },
				{ label: $LL.editor.failedSegments(), value: failedSegments },
				{ label: $LL.editor.successfulBatches(), value: successfulBatches },
				{ label: $LL.editor.usage(), value: getActualUsageSummary() }
			]
		},
		activityLog,
		activityTitle: $LL.editor.recentActivity(),
		activityMaxHeightClass: 'max-h-[360px]'
	}}
>
	{#snippet subtitle()}
		{$LL.editor.aiSemanticSplitDescription()}
	{/snippet}

	{#snippet configurationFields()}
		<div class="rounded-xl border border-color bg-secondary p-4">
			{#if session.method !== 'community'}
				<div class="mb-4 flex items-center gap-2">
					<span class="material-icons text-accent-primary">analytics</span>
					<h3 class="text-lg font-semibold text-primary">{$LL.editor.batchPreview()}</h3>
				</div>
			{/if}
			<AiMetricsGrid
				items={[
					{ label: $LL.editor.segments(), value: candidates.length },
					{ label: $LL.editor.words(), value: totalWords },
					...(session.method === 'community'
						? []
						: [{ label: $LL.editor.batches(), value: batches.length }]),
					{ label: $LL.editor.resultingChunks(), value: resultingChunks }
				]}
				columnsClass={session.method === 'community' ? 'grid-cols-3' : 'grid-cols-2'}
			/>
		</div>

		{#if missingWbwCount > 0}
			<div
				class="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
			>
				{$LL.editor.aiSemanticSplitMissingWbw({ count: missingWbwCount })}
			</div>
		{/if}

		<div class="rounded-xl border border-color bg-secondary px-4 py-4 space-y-3">
			<div class="flex items-center justify-between gap-3">
				<label for="ai-split-max-words" class="text-sm font-semibold text-primary">
					{$LL.editor.maxWordsPerSegment()}
				</label>
				<input
					id="ai-split-max-words"
					type="number"
					min={AI_SPLIT_MIN_WORDS}
					max={AI_SPLIT_MAX_WORDS}
					value={maxWords}
					disabled={isRunning}
					onchange={(event) => updateMaxWords(Number((event.target as HTMLInputElement).value))}
					class="w-20 rounded-md border border-color bg-accent px-2 py-1 text-sm text-primary disabled:opacity-50"
				/>
			</div>
			<input
				type="range"
				min={AI_SPLIT_MIN_WORDS}
				max={AI_SPLIT_MAX_WORDS}
				step="1"
				value={maxWords}
				disabled={isRunning}
				oninput={(event) => updateMaxWords(event.currentTarget.valueAsNumber)}
				class="w-full disabled:opacity-50"
			/>
			<div class="flex items-center justify-between text-[10px] text-thirdly">
				<span>{AI_SPLIT_MIN_WORDS}</span>
				<span>{AI_SPLIT_MAX_WORDS}</span>
			</div>
		</div>
	{/snippet}

	{#snippet afterStatus()}
		{#if streamedResponse}
			<div class="rounded-xl border border-color bg-secondary p-4">
				<div class="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-thirdly">
					{$LL.editor.latestStreamedJson()}
				</div>
				<div
					class="max-h-48 overflow-y-auto rounded-lg border border-color bg-accent px-3 py-2 text-[12px] leading-5 [font-family:Consolas,monospace]"
				>
					<pre class="whitespace-pre-wrap break-words text-secondary">{streamedResponse}</pre>
				</div>
			</div>
		{/if}
	{/snippet}
</TranslationsEditorModalShell>
