<script lang="ts">
	import { taskMessages } from '$lib/i18n/tasks';

	import { background } from '$lib/components/modals/background.svelte';
	import { TrackType } from '$lib/classes/enums';
	const task = background();
	const origin = globalState.currentProject!;
	import { reviewAfterTrim, type Navigation } from '../navigation.svelte';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { projectTask } from '$lib/services/providers/projectTask';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { Project } from '$lib/classes/project/Project';
	import AiActivityLogCard from './shared/AiActivityLogCard.svelte';
	import AiBatchOverviewCard from './shared/AiBatchOverviewCard.svelte';
	import AiRunStatusCard from './shared/AiRunStatusCard.svelte';
	import AiStreamingWorkerGrid from './shared/AiStreamingWorkerGrid.svelte';
	import VerseRangeSlider from '$lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte';
	import { buildVerseRangeSliderOptions } from '$lib/components/projectEditor/tabs/export/VerseRangeSlider';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		applyAdvancedTrimValidationSuccess,
		buildAdvancedTrimBatches,
		buildAdvancedTrimVerseCandidates,
		estimateAdvancedTrimCost,
		formatUsd,
		runAdvancedTrimBatchStreaming,
		type AdvancedTrimBatch,
		type AdvancedTrimCostEstimate,
		type AdvancedTrimUsage,
		type AdvancedTrimVerseCandidate,
		validateAdvancedTrimBatchResult
	} from '$lib/services/ai/AdvancedAITrimming';

	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { notifyLongTaskCompletion } from '$lib/services/app/UserAttentionService';
	import {
		AiStreamChunkBuffer,
		runAiWorkerPool,
		type AiStreamChunkUpdate,
		type AiStreamWorker
	} from '$lib/services/ai/AiWorkerPool';
	import LL from '$lib/i18n/i18n-svelte';
	import { listen, type UnlistenFn } from '@tauri-apps/api/event';
	import { onDestroy, onMount, untrack } from 'svelte';
	import toast from 'svelte-5-french-toast';

	type ActivityTone = 'info' | 'success' | 'error';
	type ActivityEntry = {
		id: string;
		batchId: string;
		step: string;
		message: string;
		tone: ActivityTone;
	};
	type StatusEventPayload = {
		batchId: string;
		step: string;
		message: string;
	};
	type ChunkEventPayload = {
		batchId: string;
		delta: string;
		kind?: 'reasoning' | 'response';
	};
	type CompleteEventPayload = {
		batchId: string;
		rawText: string;
		usage?: AdvancedTrimUsage;
	};
	type LatestRunStats = {
		totalBatches: number;
		successfulBatches: number;
		failedBatches: number;
		aiSetSegments: number;
		aiErrorSegments: number;
		cleanVerses: number;
		versesWithIssues: number;
		rejectedVerses: number;
	};

	const AI_TRANSLATION_WORKER_COUNT = 3;

	let {
		edition,
		nav,
		includeReviewed = $bindable(false),
		isRunning = $bindable(false)
	}: {
		nav?: Navigation;
		edition: Edition;
		includeReviewed: boolean;
		isRunning?: boolean;
	} = $props();

	let advancedCandidates: AdvancedTrimVerseCandidate[] = $state([]);
	let advancedBatches: AdvancedTrimBatch[] = $state([]);
	let advancedEstimate: AdvancedTrimCostEstimate = $state({
		batches: [],
		totalVerses: 0,
		totalWords: 0,
		totalEstimatedInputTokens: 0,
		totalEstimatedOutputTokens: 0,
		totalEstimatedCostUsd: 0,
		reasoningNote: 'promptEstimate'
	});

	let selectedStartTimeMs: number = $state(0);
	let selectedEndTimeMs: number = $state(0);
	let maxBatchWords: number = $state(500);

	let completedBatches: number = $state(0);
	let successfulVerses: number = $state(0);
	let failedVerses: number = $state(0);
	let successfulBatches: number = $state(0);
	let failedBatches: number = $state(0);
	let workers: AiStreamWorker[] = $state(createIdleWorkers());
	let latestSummary: string = $state('');
	let latestRunStats: LatestRunStats | null = $state(null);
	let activityLog: ActivityEntry[] = $state([]);
	let batchUsageById: Record<string, AdvancedTrimUsage> = $state({});

	let unlistenFns: UnlistenFn[] = [];
	let activityCounter = 0;
	let activeBatchIds = new Set<string>();
	const chunkBuffer = new AiStreamChunkBuffer(applyBufferedChunks);

	/**
	 * Crée les trois emplacements de workers affichés pendant le run.
	 *
	 * @returns {AiStreamWorker[]} Workers initialisés au repos.
	 */
	function createIdleWorkers(): AiStreamWorker[] {
		return Array.from({ length: AI_TRANSLATION_WORKER_COUNT }, (_, index) => ({
			workerId: index + 1,
			batchId: '',
			batchLabel: '',
			step: 'idle',
			reasoning: '',
			response: '',
			detail: ''
		}));
	}

	function aiSettings() {
		return globalState.settings!.aiTranslationSettings;
	}

	function addActivity(
		step: string,
		message: string,
		tone: ActivityTone = 'info',
		batchId: string = ''
	): void {
		activityCounter += 1;
		activityLog = [
			{
				id: `activity-${activityCounter}`,
				batchId,
				step,
				message,
				tone
			},
			...activityLog
		].slice(0, 80);
	}

	function getSelectionMaxDurationMs(): number {
		return (
			origin.content.timeline.getMediaTrack(TrackType.Audio)?.getDuration().ms ||
			origin.content.timeline.getSubtitleTrack()?.getDuration().ms ||
			0
		);
	}

	function syncSelectionWindow(resetToFullRange: boolean = false): void {
		const maxDuration = getSelectionMaxDurationMs();
		if (resetToFullRange || selectedEndTimeMs <= 0 || selectedEndTimeMs > maxDuration) {
			selectedStartTimeMs = 0;
			selectedEndTimeMs = maxDuration;
			return;
		}

		selectedStartTimeMs = Math.max(0, Math.min(selectedStartTimeMs, maxDuration));
		selectedEndTimeMs = Math.max(selectedStartTimeMs, Math.min(selectedEndTimeMs, maxDuration));
	}

	function getSelectedVerseCount(): number {
		return advancedCandidates.filter(
			(candidate) =>
				candidate.startTime <= selectedEndTimeMs && candidate.endTime >= selectedStartTimeMs
		).length;
	}

	function refreshBatchPreview(): void {
		advancedBatches = buildAdvancedTrimBatches(
			advancedCandidates,
			aiSettings().advancedTrimModel,
			aiSettings().advancedTrimReasoningEffort,
			selectedStartTimeMs,
			selectedEndTimeMs,
			maxBatchWords
		);
		advancedEstimate = estimateAdvancedTrimCost(
			advancedBatches,
			aiSettings().advancedTrimReasoningEffort
		);
	}

	function refreshCandidates(resetRange: boolean, project: Project): void {
		advancedCandidates = buildAdvancedTrimVerseCandidates(edition, includeReviewed, project);
		syncSelectionWindow(resetRange);
		refreshBatchPreview();
	}

	$effect(() => {
		const project = origin;
		if (!project) return;
		void includeReviewed;
		untrack(() => refreshCandidates(true, project));
	});

	function isBlockingError(message: string): boolean {
		return /\b(401|402|403|429|500|502|503|504)\b/.test(message);
	}

	function resetRunState(): void {
		chunkBuffer.clear();
		completedBatches = 0;
		successfulVerses = 0;
		failedVerses = 0;
		successfulBatches = 0;
		failedBatches = 0;
		workers = createIdleWorkers();
		latestSummary = '';
		latestRunStats = null;
		activityLog = [];
		batchUsageById = {};
		activeBatchIds = new Set<string>();
	}

	/**
	 * Ajoute les deltas regroupés aux workers correspondants.
	 *
	 * @param {AiStreamChunkUpdate[]} chunks Deltas regroupés par batch.
	 * @returns {void}
	 */
	function applyBufferedChunks(chunks: AiStreamChunkUpdate[]): void {
		for (const chunk of chunks) {
			const worker = workers.find((item) => item.batchId === chunk.batchId);
			if (!worker) continue;
			worker.reasoning += chunk.reasoning;
			worker.response += chunk.response;
		}
	}

	function handleStatusEvent(event: { payload: StatusEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;

		const worker = workers.find((item) => item.batchId === payload.batchId);
		if (worker) worker.step = payload.step;
		const tone: ActivityTone = payload.step === 'failed' ? 'error' : 'info';
		addActivity(payload.step, payload.message, tone, payload.batchId);
	}

	function handleChunkEvent(event: { payload: ChunkEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		chunkBuffer.push(payload.batchId, payload.kind ?? 'response', payload.delta);
	}

	function handleCompleteEvent(event: { payload: CompleteEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		chunkBuffer.flush();
		const worker = workers.find((item) => item.batchId === payload.batchId);
		if (worker) worker.response = payload.rawText;
		if (payload.usage) {
			batchUsageById = {
				...batchUsageById,
				[payload.batchId]: payload.usage
			};
		}
	}

	function getTotalVerses(): number {
		return advancedCandidates.length;
	}

	function getProgressPercent(): number {
		if (advancedBatches.length === 0) return 0;
		return Math.round((completedBatches / advancedBatches.length) * 100);
	}

	function getActualUsageSummary(): string {
		const usageList = Object.values(batchUsageById);
		if (usageList.length === 0) return $LL.editor.usageUnavailable();

		const input = usageList.reduce((total, item) => total + (item.inputTokens ?? 0), 0);
		const output = usageList.reduce((total, item) => total + (item.outputTokens ?? 0), 0);
		const total = usageList.reduce((sum, item) => sum + (item.totalTokens ?? 0), 0);

		return $LL.editor.tokenUsageSummary({ input, output, total });
	}

	async function runAdvancedTrimming(): Promise<void> {
		if (isRunning) return;

		const apiKey = aiSettings().openAiApiKey.trim();
		if (!apiKey) {
			toast.error($LL.translations.configureAiKeyFirst());
			return;
		}

		const endpoint = aiSettings().textAiApiEndpoint.trim();
		if (!endpoint) {
			toast.error($LL.translations.configureTextAiFirst());
			return;
		}
		const batches = [...advancedBatches].map((batch) => ({
			...batch,
			batchId: crypto.randomUUID()
		}));
		if (batches.length === 0) {
			toast.error($LL.translations.noEligibleVerseBatch());
			return;
		}
		const analyticsWorkflow = AnalyticsService.trackTranslationStarted({
			translation_mode: 'advanced',
			mode: 'personal',
			model: aiSettings().advancedTrimModel,
			reasoning_effort: aiSettings().advancedTrimReasoningEffort,
			total_batches: batches.length,
			total_verses: advancedEstimate.totalVerses,
			edition_key: edition.key,
			edition_language: edition.language
		});

		resetRunState();
		const sourceProject = origin;
		if (!sourceProject) return;
		const tracks = [edition.name];
		const lock = translationLock(sourceProject, tracks);
		if (lock) {
			toast.error(lock);
			return;
		}
		if (
			!task.start({
				project: sourceProject,
				title:
					taskMessages($LL.editor).taskTrim() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: tracks,
				reveal: (current) =>
					reviewAfterTrim(
						current,
						current.content.projectTranslation.addedTranslationEditions.find(
							(e) => e.name === edition.name
						) ?? edition
					)
			})
		)
			return;
		try {
			let valid = task.active ? () => !task.stopped : projectTask(sourceProject);
			/** @returns {boolean} Session et pistes encore modifiables. */
			const isCurrent = () => valid() && !translationLock(sourceProject, tracks);
			isRunning = true;
			activeBatchIds = new Set<string>(batches.map((batch) => batch.batchId));
			addActivity(
				'queued',
				$LL.translations.trimStarting({
					verses: advancedEstimate.totalVerses,
					batches: batches.length
				})
			);

			const reportLines: string[] = [];
			let blockingFailure = false;
			let totalAiSetSegments = 0;
			let totalAlignedSegments = 0;
			let totalAiErrorSegments = 0;
			let totalRejectedVerses = 0;

			await runAiWorkerPool(
				batches,
				AI_TRANSLATION_WORKER_COUNT,
				async (batch, batchIndex, workerIndex) => {
					const worker = workers[workerIndex];
					const batchLabel = $LL.editor.batchProgress({
						current: batchIndex + 1,
						total: batches.length
					});
					const verseKeys = batch.verses.map((verse) => verse.verseKey).join(', ');
					worker.batchId = batch.batchId;
					worker.batchLabel = batchLabel;
					worker.step = 'queued';
					worker.reasoning = '';
					worker.response = '';
					worker.detail = verseKeys;

					addActivity(
						'queued',
						$LL.translations.trimBatchQueued({
							label: batchLabel,
							verses: batch.verses.length,
							words: batch.wordCount
						}),
						'info',
						batch.batchId
					);

					try {
						const response = await runAdvancedTrimBatchStreaming(
							{
								apiKey,
								endpoint,
								model: aiSettings().advancedTrimModel,
								reasoningEffort: aiSettings().advancedTrimReasoningEffort,
								batchId: batch.batchId,
								batch: batch.request
							},
							undefined,
							{ signal: task.signal }
						);

						chunkBuffer.flush();
						worker.response = response.rawText;
						worker.step = 'validating';
						addActivity(
							'validating',
							$LL.editor.validatingBatch({ label: batchLabel }),
							'info',
							batch.batchId
						);

						const validation = validateAdvancedTrimBatchResult(batch, response.parsed);
						if (!isCurrent()) return;
						const applyReport = applyAdvancedTrimValidationSuccess(
							edition,
							validation.validVerses,
							sourceProject
						);
						valid = task.active ? () => !task.stopped : projectTask(sourceProject);
						const validationFailedVerses = batch.verses.length - validation.validVerses.length;

						if (validationFailedVerses === 0 && applyReport.erroredVerses === 0) {
							successfulBatches++;
							worker.step = 'completed';
						} else {
							failedBatches++;
							worker.step = 'failed';
						}

						successfulVerses += applyReport.alignedVerses;
						failedVerses += validationFailedVerses + applyReport.erroredVerses;
						totalAiSetSegments += applyReport.appliedSegments;
						totalAlignedSegments += applyReport.alignedSegments;
						totalAiErrorSegments += applyReport.erroredSegments;
						totalRejectedVerses += validationFailedVerses;

						if (applyReport.alignedVerses > 0) {
							addActivity(
								'applied',
								$LL.translations.trimAligned({
									applied: applyReport.alignedVerses,
									total: batch.verses.length,
									segments: applyReport.alignedSegments
								}),
								'success',
								batch.batchId
							);
						}

						if (validation.validVerses.length === 0) {
							addActivity('failed', $LL.translations.trimBatchRejected(), 'error', batch.batchId);
						}

						if (applyReport.erroredSegments > 0) {
							addActivity(
								'failed',
								$LL.translations.trimRemappingFailed({ count: applyReport.erroredSegments }),
								'error',
								batch.batchId
							);
						}

						if (validation.errors.length > 0) {
							reportLines.push(`${batchLabel} (${verseKeys})`, ...validation.errors);
							for (const error of validation.errors) {
								addActivity('failed', error, 'error', batch.batchId);
							}
						}

						if (applyReport.errors.length > 0) {
							reportLines.push(...applyReport.errors);
							for (const error of applyReport.errors) {
								addActivity('failed', error, 'error', batch.batchId);
							}
						}
					} catch (error) {
						failedBatches++;
						failedVerses += batch.verses.length;
						worker.step = 'failed';
						const message = error instanceof Error ? error.message : String(error);
						reportLines.push(`${batchLabel} (${verseKeys})`, message);
						addActivity('failed', message, 'error', batch.batchId);
						if (isBlockingError(message)) {
							blockingFailure = true;
						}
					} finally {
						chunkBuffer.flush();
						completedBatches++;
					}
				},
				() => blockingFailure || !isCurrent()
			);

			isRunning = false;
			activeBatchIds = new Set<string>();
			const blocked = translationLock(sourceProject, tracks);
			if (blocked) toast.error(blocked);
			if (!isCurrent()) return;
			if (!task.minimized && (totalAlignedSegments || totalAiErrorSegments))
				reviewAfterTrim(sourceProject, edition, nav);
			latestRunStats = {
				totalBatches: batches.length,
				successfulBatches,
				failedBatches,
				aiSetSegments: totalAiSetSegments,
				aiErrorSegments: totalAiErrorSegments,
				cleanVerses: successfulVerses,
				versesWithIssues: failedVerses,
				rejectedVerses: totalRejectedVerses
			};
			latestSummary = $LL.translations.trimSummary({
				successful: successfulBatches,
				total: batches.length,
				segments: totalAiSetSegments,
				errors: totalAiErrorSegments,
				failed: failedVerses
			});

			AnalyticsService.trackTranslationUsage(
				analyticsWorkflow,
				totalAlignedSegments === 0 ? 'failed' : failedVerses > 0 ? 'partial' : 'completed',
				{
					translation_mode: 'advanced',
					mode: 'advanced_trim',
					model: aiSettings().advancedTrimModel,
					reasoning_effort: aiSettings().advancedTrimReasoningEffort,
					total_batches: batches.length,
					completed_batches: completedBatches,
					successful_batches: successfulBatches,
					failed_batches: failedBatches,
					total_verses: advancedEstimate.totalVerses,
					successful_verses: successfulVerses,
					failed_verses: failedVerses,
					estimated_cost_usd: advancedEstimate.totalEstimatedCostUsd,
					edition_key: edition.key,
					edition_language: edition.language
				}
			);

			if (reportLines.length === 0) {
				if (!task.minimized) toast.success(`${latestSummary} ${getActualUsageSummary()}.`);
				await notifyLongTaskCompletion({
					title: $LL.editor.aiTrimmingFinished(),
					body: latestSummary,
					level: 'success'
				});
			} else {
				toast(`${latestSummary} ${$LL.editor.checkActivityLog()}`, {
					duration: 6000
				});
				await notifyLongTaskCompletion({
					title: $LL.editor.aiTrimmingFinishedWithErrors(),
					body: latestSummary,
					level: 'error'
				});
			}
		} catch (cause) {
			task.error = String(cause);
			if (!task.active) throw cause;
		} finally {
			await task.finish(
				failedVerses && !successfulVerses ? taskMessages($LL.editor).taskFailed() : '',
				!!failedVerses && !!successfulVerses
			);
		}
	}

	onMount(async () => {
		unlistenFns.push(
			await listen('advanced-ai-trim-status', handleStatusEvent),
			await listen('advanced-ai-trim-chunk', handleChunkEvent),
			await listen('advanced-ai-trim-complete', handleCompleteEvent)
		);
	});

	onDestroy(() => {
		chunkBuffer.clear();
		for (const unlisten of unlistenFns) {
			unlisten();
		}
	});
</script>

<div class="space-y-6">
	<label class="flex items-center gap-3 text-sm text-secondary"
		><input
			type="checkbox"
			disabled={isRunning}
			bind:checked={includeReviewed}
		/>{$LL.editor.manualAi.includeReviewed()}</label
	>
	{#if getTotalVerses() === 1}<p class="text-sm text-secondary">
			{$LL.editor.eligibleVerses()} <bdi>{advancedCandidates[0].verseKey}</bdi>
		</p>{/if}
	{#if getTotalVerses() === 0}
		<div class="flex flex-col items-center justify-center py-16 text-center">
			<div class="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-500/20">
				<span class="material-icons text-2xl text-green-500">task_alt</span>
			</div>
			<h3 class="mb-2 text-xl font-semibold text-primary">
				{$LL.translations.noEligibleVersesTitle()}
			</h3>
			<p class="text-secondary">
				{$LL.translations.trimAlreadyComplete()}
			</p>
		</div>
	{:else}
		<div class="space-y-4">
			{#if latestRunStats}
				<div class="rounded-xl border border-[var(--accent-primary)]/35 bg-accent p-4">
					<div class="flex items-center gap-2">
						<span class="material-icons text-accent-primary">summarize</span>
						<h3 class="text-lg font-semibold text-primary">{$LL.translations.latestRunRecap()}</h3>
					</div>
					<div class="mt-2 text-sm text-secondary">{latestSummary}</div>

					<div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
						<div class="rounded-lg border border-color bg-secondary p-3">
							<div class="text-xs uppercase tracking-wide text-thirdly">
								{$LL.translations.fullySuccessfulBatches()}
							</div>
							<div class="mt-1 text-xl font-semibold text-primary">
								{latestRunStats.successfulBatches}/{latestRunStats.totalBatches}
							</div>
						</div>
						<div class="rounded-lg border border-color bg-secondary p-3">
							<div class="text-xs uppercase tracking-wide text-thirdly">
								{$LL.translations.aiSetSegments()}
							</div>
							<div class="mt-1 text-xl font-semibold text-primary">
								{latestRunStats.aiSetSegments}
							</div>
						</div>
						<div class="rounded-lg border border-color bg-secondary p-3">
							<div class="text-xs uppercase tracking-wide text-thirdly">
								{$LL.translations.aiErrorSegments()}
							</div>
							<div class="mt-1 text-xl font-semibold text-red-200">
								{latestRunStats.aiErrorSegments}
							</div>
						</div>
						<div class="rounded-lg border border-color bg-secondary p-3">
							<div class="text-xs uppercase tracking-wide text-thirdly">
								{$LL.translations.rejectedVerses()}
							</div>
							<div class="mt-1 text-xl font-semibold text-primary">
								{latestRunStats.rejectedVerses}
							</div>
						</div>
					</div>

					<div class="mt-3 grid gap-3 md:grid-cols-2">
						<div class="rounded-lg border border-color bg-secondary p-3 text-sm text-secondary">
							{$LL.translations.cleanVersesHint({ count: latestRunStats.cleanVerses })}
						</div>
						<div class="rounded-lg border border-color bg-secondary p-3 text-sm text-secondary">
							{$LL.translations.problemVersesHint({ count: latestRunStats.versesWithIssues })}
						</div>
					</div>
				</div>
			{/if}

			<div class="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
				<div class="space-y-4">
					{#if getTotalVerses() > 1}
						<VerseRangeSlider
							verses={buildVerseRangeSliderOptions(advancedCandidates)}
							totalItems={getTotalVerses()}
							selectedItems={getSelectedVerseCount()}
							bind:startTimeMs={selectedStartTimeMs}
							bind:endTimeMs={selectedEndTimeMs}
							title={$LL.tools.selectAyahRange()}
							totalLabel={$LL.editor.eligibleVerses()}
							selectionLabel={$LL.tools.selectAyahRangeHint()}
							showRangeLabel
							onRangeChange={refreshBatchPreview}
						/>
					{/if}

					<div class="rounded-xl border border-color bg-secondary p-4">
						<div class="mb-3 flex items-center justify-between gap-3">
							<div class="flex items-center gap-2">
								<span class="material-icons text-accent-primary">tune</span>
								<span class="text-sm font-semibold text-primary">{$LL.editor.maxWords()}</span>
							</div>
							<span class="text-sm font-medium text-primary">
								{maxBatchWords}
								{$LL.editor.words()}
							</span>
						</div>
						<input
							type="range"
							min="100"
							max="1000"
							step="50"
							value={maxBatchWords}
							aria-label={$LL.editor.maxWords()}
							disabled={isRunning}
							oninput={(event) => {
								maxBatchWords = Number((event.currentTarget as HTMLInputElement).value);
								refreshBatchPreview();
							}}
							class="w-full accent-[var(--accent-primary)] disabled:opacity-50"
						/>
					</div>

					<AiBatchOverviewCard
						title={$LL.editor.batchPreview()}
						icon="analytics"
						metrics={[
							{ label: $LL.export.versesColumn(), value: advancedEstimate.totalVerses },
							{ label: $LL.editor.words(), value: advancedEstimate.totalWords },
							{ label: $LL.editor.batches(), value: advancedBatches.length }
						]}
						estimatedCostLabel={formatUsd(advancedEstimate.totalEstimatedCostUsd)}
						tokenSummary={$LL.editor.estimatedTokenSummary({
							input: advancedEstimate.totalEstimatedInputTokens,
							output: advancedEstimate.totalEstimatedOutputTokens
						})}
						reasoningNote={advancedEstimate.reasoningNote}
						columnsClass="md:grid-cols-3"
					/>

					<div class="rounded-xl border border-color bg-secondary px-4 py-4">
						<div class="flex items-start gap-3">
							<div class="flex h-10 w-10 items-center justify-center rounded-full bg-accent">
								<span class="material-icons text-accent-primary">settings</span>
							</div>
							<div class="space-y-1">
								<div class="text-sm font-semibold text-primary">{$LL.editor.aiProvider()}</div>
								<p class="text-sm leading-relaxed text-thirdly">
									{$LL.editor.aiProviderConfigHint()}
								</p>
								<div class="text-xs text-thirdly">
									{$LL.editor.currentModel()}:
									<span class="font-medium text-primary">
										{aiSettings().advancedTrimModel || $LL.editor.notSet()}
									</span>
								</div>
								<div class="text-xs text-thirdly break-all">
									{$LL.editor.endpoint()}:
									<span class="font-medium text-primary">
										{aiSettings().textAiApiEndpoint || $LL.editor.notSet()}
									</span>
								</div>
							</div>
						</div>
					</div>
				</div>

				<div class="space-y-4">
					<div class="rounded-xl border border-color bg-accent p-4">
						<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
							<div class="flex items-center gap-2">
								<span class="material-icons text-accent-secondary">auto_awesome</span>
								<h3 class="text-lg font-semibold text-primary">{$LL.editor.run()}</h3>
							</div>
							<button
								class="btn-accent grow px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
								onclick={runAdvancedTrimming}
								disabled={isRunning || advancedBatches.length === 0}
							>
								{isRunning ? $LL.translations.running() : $LL.translations.runAdvancedAiTrimming()}
							</button>
						</div>

						<AiRunStatusCard
							title={$LL.editor.currentRun()}
							subtitle={$LL.editor.batchProgress({
								current: completedBatches,
								total: advancedBatches.length
							})}
							progressPercent={getProgressPercent()}
							metrics={[
								{
									label: $LL.editor.progress(),
									value: `${completedBatches}/${advancedBatches.length}`
								},
								{ label: $LL.editor.usage(), value: getActualUsageSummary() }
							]}
							progressTrackClass="bg-secondary"
							progressBarClass="bg-accent-secondary"
							containerClass="space-y-3"
							metricCardClass="rounded-lg border border-color bg-secondary p-3"
						/>
					</div>

					<AiStreamingWorkerGrid {workers} columnsClass="grid-cols-1" textareaClass="h-20" />
				</div>
			</div>

			<div class="rounded-xl border border-color bg-accent p-4">
				<AiActivityLogCard
					{activityLog}
					title={$LL.editor.recentActivity()}
					maxHeightClass="max-h-72"
					containerClass=""
				/>
			</div>
		</div>
	{/if}
</div>
