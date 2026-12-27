<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { taskMessages } from '$lib/i18n/tasks';

	import { background } from '$lib/components/modals/background.svelte';
	import { TrackType } from '$lib/classes/enums';
	const task = background();
	const origin = globalState.currentProject!;
	import { wordsLocked } from '$lib/editor/styles/wordStyles.svelte';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { listen, type UnlistenFn } from '@tauri-apps/api/event';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import AiBatchOverviewCard from '../translationsEditor/modal/shared/AiBatchOverviewCard.svelte';
	import TranslationsEditorModalShell from '../translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';
	import VerseRangeSlider from '$lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte';
	import { buildVerseRangeSliderOptions } from '$lib/components/projectEditor/tabs/export/VerseRangeSlider';
	import {
		buildAiBoldBatches,
		buildAiBoldCandidates,
		estimateAiBoldCost,
		runAiBoldBatchStreaming,
		validateAiBoldBatchResult,
		applyAiBoldValidationSuccess
	} from '$lib/services/ai/AiTranslationBoldingService';
	import { formatUsd, type AdvancedTrimUsage } from '$lib/services/ai/AdvancedAITrimming';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onDestroy, onMount } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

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
	};
	type CompleteEventPayload = {
		batchId: string;
		rawText: string;
		usage?: AdvancedTrimUsage;
	};

	let { close }: { close: () => void } = $props();

	const stylesEditorState = $derived(() => origin!.projectEditorState.stylesEditor);

	const visibleEditions = $derived(() =>
		origin!.content.projectTranslation.addedTranslationEditions.filter(
			(edition) => !wordsLocked(origin!, edition.name)
		)
	);

	const selectedAiBoldEdition = $derived(
		() =>
			visibleEditions().find((edition) => edition.name === stylesEditorState().aiBoldEditionName) ??
			visibleEditions()[0]
	);

	const aiBoldCandidates = $derived(() => {
		const edition = selectedAiBoldEdition();
		const project = origin;
		if (!edition || !project) return [];
		return buildAiBoldCandidates(project, edition, stylesEditorState().aiBoldIncludeAlreadyBolded);
	});

	const totalDurationMs = $derived(
		Math.max(
			origin.content.timeline.getMediaTrack(TrackType.Audio)?.getDuration().ms ||
				origin.content.timeline.getSubtitleTrack()?.getDuration().ms ||
				0,
			1
		)
	);

	const aiBoldBatches = $derived(() =>
		buildAiBoldBatches(
			aiBoldCandidates(),
			globalState.settings!.aiTranslationSettings.advancedTrimModel,
			globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
			stylesEditorState().aiBoldStartTimeMs,
			stylesEditorState().aiBoldEndTimeMs
		)
	);

	const aiBoldEstimate = $derived(() =>
		estimateAiBoldCost(
			aiBoldBatches(),
			globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort
		)
	);

	const selectedAiBoldSegments = $derived(
		() =>
			aiBoldCandidates().filter(
				(candidate) =>
					candidate.startTime <= stylesEditorState().aiBoldEndTimeMs &&
					candidate.endTime >= stylesEditorState().aiBoldStartTimeMs
			).length
	);

	let isRunning = $state(false);
	const session = new ManualAiSession('community', 'translation_bold');
	const manualMode = $derived(session.method !== 'personal');
	let aiBoldStartTimeMs = $state(0);
	let aiBoldEndTimeMs = $state(0);
	let completedBatches = $state(0);
	let successfulBatches = $state(0);
	let failedBatches = $state(0);
	let successfulSegments = $state(0);
	let failedSegments = $state(0);
	let currentBatchId = $state('');
	let currentBatchLabel = $state('');
	let streamedResponse = $state('');
	let latestSummary = $state('');
	let activityLog: ActivityEntry[] = $state([]);
	let batchUsageById: Record<string, AdvancedTrimUsage> = $state({});
	let unlistenFns: UnlistenFn[] = [];
	let activityCounter = 0;
	let activeBatchIds = new Set<string>();
	let aiBoldNoteSaveTimeoutId: number | null = null;

	function syncSelectionWindow(resetToFullRange: boolean = false): void {
		if (resetToFullRange || aiBoldEndTimeMs <= 0 || aiBoldEndTimeMs > totalDurationMs) {
			aiBoldStartTimeMs = 0;
			aiBoldEndTimeMs = totalDurationMs;
			return;
		}

		aiBoldStartTimeMs = Math.max(0, Math.min(aiBoldStartTimeMs, totalDurationMs));
		aiBoldEndTimeMs = Math.max(aiBoldStartTimeMs, Math.min(aiBoldEndTimeMs, totalDurationMs));
	}

	function persistAiBoldRange(): void {
		stylesEditorState().aiBoldStartTimeMs = aiBoldStartTimeMs;
		stylesEditorState().aiBoldEndTimeMs = aiBoldEndTimeMs;
	}

	function queueAiBoldNoteSave(): void {
		if (aiBoldNoteSaveTimeoutId !== null) {
			window.clearTimeout(aiBoldNoteSaveTimeoutId);
		}

		aiBoldNoteSaveTimeoutId = window.setTimeout(() => {
			aiBoldNoteSaveTimeoutId = null;
			void Settings.save();
		}, 250);
	}

	function updateAiBoldCustomNote(value: string): void {
		globalState.settings!.aiTranslationSettings.aiBoldCustomNote = value;
		queueAiBoldNoteSave();
	}

	function addActivity(
		step: string,
		message: string,
		tone: ActivityTone = 'info',
		batchId: string = currentBatchId
	): void {
		activityCounter += 1;
		activityLog = [
			{
				id: `ai-bold-activity-${activityCounter}`,
				batchId,
				step,
				message,
				tone
			},
			...activityLog
		].slice(0, 80);
	}

	function isBlockingError(message: string): boolean {
		return /\b(401|402|403|429|500|502|503|504)\b/.test(message);
	}

	function resetRunState(): void {
		completedBatches = 0;
		successfulBatches = 0;
		failedBatches = 0;
		successfulSegments = 0;
		failedSegments = 0;
		currentBatchId = '';
		currentBatchLabel = '';
		streamedResponse = '';
		latestSummary = '';
		activityLog = [];
		batchUsageById = {};
		activeBatchIds = new Set<string>();
	}

	function handleStatusEvent(event: { payload: StatusEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		currentBatchId = payload.batchId;
		addActivity(
			payload.step,
			payload.message,
			payload.step === 'failed' ? 'error' : 'info',
			payload.batchId
		);
	}

	function handleChunkEvent(event: { payload: ChunkEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		if (payload.batchId !== currentBatchId) return;
		streamedResponse += payload.delta;
	}

	function handleCompleteEvent(event: { payload: CompleteEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		if (payload.batchId === currentBatchId) {
			streamedResponse = payload.rawText;
		}
		if (payload.usage) {
			batchUsageById = {
				...batchUsageById,
				[payload.batchId]: payload.usage
			};
		}
	}

	function getProgressPercent(): number {
		if (activeBatchIds.size === 0) return 0;
		return Math.round((completedBatches / activeBatchIds.size) * 100);
	}

	function getActualUsageSummary(): string {
		const usageList = Object.values(batchUsageById);
		if (usageList.length === 0) return get(LL).editor.usageUnavailable();

		const input = usageList.reduce((total, item) => total + (item.inputTokens ?? 0), 0);
		const output = usageList.reduce((total, item) => total + (item.outputTokens ?? 0), 0);
		const total = usageList.reduce((sum, item) => sum + (item.totalTokens ?? 0), 0);

		return get(LL).editor.tokenUsageSummary({ input, output, total });
	}

	async function runAiBold(): Promise<void> {
		if (isRunning) return;

		const edition = selectedAiBoldEdition();
		if (!edition) {
			toast.error(get(LL).editor.noVisibleTranslation());
			return;
		}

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

		const batches = [...aiBoldBatches()].map((batch) => ({
			...batch,
			batchId: crypto.randomUUID()
		}));
		const estimate = aiBoldEstimate();
		if (batches.length === 0) {
			toast.error(get(LL).editor.noEligibleTranslatedSegments());
			return;
		}
		const analyticsWorkflow = AnalyticsService.trackAiBoldStarted({
			mode: session.method,
			model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
			reasoning_effort: globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
			total_batches: batches.length,
			total_segments: estimate.totalSegments,
			edition_key: edition.key,
			edition_language: edition.language
		});

		resetRunState();
		const sourceProject = origin;
		if (!sourceProject) return;
		if (
			!task.start({
				operation: 'translation_bold',
				project: sourceProject,
				title:
					taskMessages($LL.editor).taskBold() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: [edition.name],
				session
			})
		)
			return;
		try {
			let isCurrent = task.active ? () => !task.stopped : projectTask(sourceProject);
			isRunning = true;

			let manualResponses: Awaited<ReturnType<ManualAiSession['prepareBatches']>> | undefined;
			if (manualMode) {
				try {
					manualResponses = await session.prepareBatches(
						'translation_bold',
						batches,
						validateAiBoldBatchResult,
						/** @returns {string} Validité de la révision de départ. */
						() => String(isCurrent()),
						globalState.settings!.aiTranslationSettings.aiBoldCustomNote
					);
				} catch (error) {
					AnalyticsService.trackAiBoldUsage(
						analyticsWorkflow,
						error instanceof DOMException && error.name === 'AbortError' ? 'canceled' : 'failed'
					);
					isRunning = false;
					if (!(error instanceof DOMException && error.name === 'AbortError')) {
						task.error = error instanceof Error ? error.message : String(error);
						if (!task.minimized) toast.error(task.error);
					}
					return;
				}
			}
			activeBatchIds = new Set<string>(batches.map((batch) => batch.batchId));
			addActivity(
				'queued',
				get(LL).translations.aiBoldStarting({
					segments: estimate.totalSegments,
					batches: batches.length
				})
			);

			const reportLines: string[] = [];

			for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
				if (!isCurrent()) break;
				const batch = batches[batchIndex];
				currentBatchId = batch.batchId;
				currentBatchLabel = get(LL).editor.batchProgress({
					current: batchIndex + 1,
					total: batches.length
				});
				streamedResponse = '';

				addActivity(
					'queued',
					get(LL).editor.aiWbwTranslationBatchQueued({
						label: currentBatchLabel,
						segments: batch.segments.length,
						words: batch.wordCount
					}),
					'info',
					batch.batchId
				);

				try {
					const response = manualResponses
						? manualResponses.get(batch.batchId)!
						: await runAiBoldBatchStreaming(
								{
									apiKey,
									endpoint,
									model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
									reasoningEffort:
										globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
									batchId: batch.batchId,
									customPromptNote: globalState.settings!.aiTranslationSettings.aiBoldCustomNote,
									batch: batch.request
								},
								undefined,
								{ signal: task.signal }
							);

					streamedResponse = response.rawText;
					addActivity(
						'validating',
						get(LL).editor.validatingBatch({ label: currentBatchLabel }),
						'info',
						batch.batchId
					);

					const validation = validateAiBoldBatchResult(batch, response.parsed);
					if (!isCurrent() || wordsLocked(sourceProject, edition.name)) break;
					const applyReport = applyAiBoldValidationSuccess(
						sourceProject,
						edition,
						validation.validSegments
					);
					isCurrent = task.active ? () => !task.stopped : projectTask(sourceProject);
					const validationFailedSegments = batch.segments.length - validation.validSegments.length;

					if (validationFailedSegments === 0 && applyReport.erroredSegments === 0) {
						successfulBatches++;
					} else {
						failedBatches++;
					}

					successfulSegments += applyReport.appliedSegments;
					failedSegments += validationFailedSegments + applyReport.erroredSegments;

					if (applyReport.appliedSegments > 0) {
						addActivity(
							'applied',
							get(LL).translations.aiBoldSegments({
								applied: applyReport.appliedSegments,
								total: batch.segments.length
							}),
							'success',
							batch.batchId
						);
					}

					if (validation.errors.length > 0) {
						AnalyticsService.diagnose('translation_bold', 'validate', undefined, {
							...analyticsWorkflow,
							code: 'invalid_response'
						});
						reportLines.push(`${currentBatchLabel}`, ...validation.errors);
						for (const error of validation.errors) {
							addActivity('failed', error, 'error', batch.batchId);
						}
					}

					if (applyReport.errors.length > 0) {
						AnalyticsService.diagnose(
							'translation_bold',
							'apply',
							applyReport.errors[0],
							analyticsWorkflow
						);
						reportLines.push(...applyReport.errors);
						for (const error of applyReport.errors) {
							addActivity('failed', error, 'error', batch.batchId);
						}
					}
				} catch (error) {
					failedBatches++;
					failedSegments += batch.segments.length;
					const message = error instanceof Error ? error.message : String(error);
					reportLines.push(`${currentBatchLabel}`, message);
					addActivity('failed', message, 'error', batch.batchId);

					if (isBlockingError(message)) {
						completedBatches = batchIndex + 1;
						break;
					}
				}

				completedBatches = batchIndex + 1;
			}

			isRunning = false;
			activeBatchIds = new Set<string>();
			if (!isCurrent()) return;
			latestSummary = get(LL).editor.aiWbwTranslationRunSummary({
				successful: successfulSegments,
				total: estimate.totalSegments,
				failed: failedSegments
			});

			AnalyticsService.trackAiBoldUsage(
				analyticsWorkflow,
				successfulSegments === 0 ? 'failed' : failedSegments > 0 ? 'partial' : 'completed',
				{
					mode: 'advanced_bold',
					model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
					reasoning_effort: globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
					total_batches: batches.length,
					completed_batches: completedBatches,
					successful_batches: successfulBatches,
					failed_batches: failedBatches,
					total_segments: estimate.totalSegments,
					successful_segments: successfulSegments,
					failed_segments: failedSegments,
					estimated_cost_usd: estimate.totalEstimatedCostUsd,
					include_already_bolded: stylesEditorState().aiBoldIncludeAlreadyBolded,
					custom_note_length:
						globalState.settings!.aiTranslationSettings.aiBoldCustomNote.trim().length,
					edition_key: edition.key,
					edition_language: edition.language
				}
			);

			if (reportLines.length > 0) {
				toast.error(get(LL).editor.aiBoldCompletedWithIssues());
			} else {
				if (!task.minimized) toast.success(get(LL).editor.aiBoldApplied());
			}
			if (manualMode && !task.active) close();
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
		if (
			!globalState.settings!.aiTranslationSettings.aiBoldCustomNote.trim() &&
			stylesEditorState().aiBoldCustomNote.trim()
		) {
			globalState.settings!.aiTranslationSettings.aiBoldCustomNote =
				stylesEditorState().aiBoldCustomNote;
			void Settings.save();
		}

		aiBoldStartTimeMs = stylesEditorState().aiBoldStartTimeMs;
		aiBoldEndTimeMs = stylesEditorState().aiBoldEndTimeMs;
		syncSelectionWindow(true);
		persistAiBoldRange();

		unlistenFns = [
			await listen('advanced-ai-bold-status', handleStatusEvent),
			await listen('advanced-ai-bold-chunk', handleChunkEvent),
			await listen('advanced-ai-bold-complete', handleCompleteEvent)
		];
	});

	onDestroy(() => {
		session.cancel();
		if (aiBoldNoteSaveTimeoutId !== null) {
			window.clearTimeout(aiBoldNoteSaveTimeoutId);
			aiBoldNoteSaveTimeoutId = null;
			void Settings.save();
		}

		for (const unlisten of unlistenFns) {
			unlisten();
		}
		unlistenFns = [];
	});

	$effect(() => {
		const visible = visibleEditions();
		if (visible.length === 0) return;
		if (!visible.some((edition) => edition.name === stylesEditorState().aiBoldEditionName)) {
			stylesEditorState().aiBoldEditionName = visible[0].name;
		}
	});

	$effect(() => {
		syncSelectionWindow();
		persistAiBoldRange();
	});
</script>

<TranslationsEditorModalShell
	manualSession={session}
	manual={manualMode}
	busy={isRunning}
	{close}
	title={$LL.editor.aiBoldAssistant()}
	icon="format_bold"
	shellClass="h-[92vh] xl:h-[84vh] w-[clamp(1180px,94vw,1500px)] max-w-[94vw] xl:max-w-[82vw]"
	bodyClass="flex-1 min-h-0 overflow-hidden grid grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)]"
	workspace={{
		configuration: {
			title: $LL.editor.configuration(),
			description: $LL.translations.aiBoldDescription(),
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
			description: $LL.translations.aiBoldRunHint(),
			buttonLabel: isRunning ? $LL.translations.runningAiBold() : $LL.translations.runAiBold(),
			buttonWidthClass: 'w-52',
			disabled: isRunning || aiBoldBatches().length === 0 || visibleEditions().length === 0,
			onclick: runAiBold
		},
		status: {
			title: isRunning ? $LL.translations.aiBoldInProgress() : $LL.translations.latestAiBoldRun(),
			subtitle: isRunning
				? currentBatchLabel || $LL.editor.preparingBatches()
				: latestSummary || $LL.editor.noSummaryYet(),
			progressPercent: getProgressPercent(),
			metrics: [
				{ label: $LL.editor.successfulSegments(), value: successfulSegments },
				{ label: $LL.editor.failedSegments(), value: failedSegments },
				{ label: $LL.editor.successfulBatches(), value: successfulBatches },
				{ label: $LL.editor.usage(), value: getActualUsageSummary() }
			]
		},
		activityLog
	}}
>
	{#snippet subtitle()}
		{$LL.translations.aiBoldSubtitle()}
	{/snippet}

	{#snippet configurationFields()}
		{#if visibleEditions().length === 0}
			<div class="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-4 text-sm text-red-100">
				{$LL.editor.noVisibleTranslation()}
			</div>
		{:else}
			<label class="block space-y-2">
				<span class="text-sm font-medium text-secondary">{$LL.editor.targetEdition()}</span>
				<Select
					class="w-full"
					label={$LL.editor.targetEdition()}
					value={stylesEditorState().aiBoldEditionName}
					options={visibleEditions().map((edition) => ({
						value: edition.name,
						label: edition.language + ' - ' + edition.author
					}))}
					onChange={(value) => (stylesEditorState().aiBoldEditionName = value)}
				/>
			</label>
		{/if}

		<VerseRangeSlider
			verses={buildVerseRangeSliderOptions(aiBoldCandidates())}
			totalItems={aiBoldCandidates().length}
			selectedItems={selectedAiBoldSegments()}
			title={$LL.editor.aiBoldRange()}
			totalLabel={$LL.editor.eligibleSegments()}
			selectionLabel={$LL.tools.selectAyahRangeHint()}
			bind:startTimeMs={aiBoldStartTimeMs}
			bind:endTimeMs={aiBoldEndTimeMs}
			showRangeLabel
			onRangeChange={persistAiBoldRange}
		/>

		<label class="block space-y-2">
			<span class="text-sm font-medium text-secondary">{$LL.editor.customNote()}</span>
			<textarea
				value={globalState.settings!.aiTranslationSettings.aiBoldCustomNote}
				oninput={(event) => updateAiBoldCustomNote((event.target as HTMLTextAreaElement).value)}
				onblur={() => void Settings.save()}
				rows="4"
				placeholder={$LL.editor.customNotePlaceholder()}
				class="w-full resize-y rounded-lg border border-color bg-secondary px-3 py-2 text-sm text-primary"
			></textarea>
			<span class="text-xs text-thirdly">
				{$LL.translations.aiBoldNoteHint()}
			</span>
		</label>

		<label
			class="flex cursor-pointer items-center gap-3 rounded-lg border border-color bg-secondary px-3 py-3"
		>
			<input
				type="checkbox"
				checked={stylesEditorState().aiBoldIncludeAlreadyBolded}
				onchange={(event) =>
					(stylesEditorState().aiBoldIncludeAlreadyBolded = (
						event.target as HTMLInputElement
					).checked)}
				class="h-4 w-4 rounded"
			/>
			<div>
				<div class="text-sm font-medium text-primary">{$LL.translations.includeBoldSegments()}</div>
				<div class="text-xs text-thirdly">
					{$LL.translations.includeBoldSegmentsHint()}
				</div>
			</div>
		</label>
	{/snippet}

	{#snippet configurationSummary()}
		<AiBatchOverviewCard
			title={$LL.editor.batchPreview()}
			icon="analytics"
			metrics={[
				{ label: $LL.editor.segments(), value: aiBoldEstimate().totalSegments },
				{ label: $LL.editor.words(), value: aiBoldEstimate().totalWords },
				{ label: $LL.editor.batches(), value: aiBoldBatches().length },
				{
					label: $LL.editor.estimatedCostShort(),
					value: formatUsd(aiBoldEstimate().totalEstimatedCostUsd)
				}
			]}
			estimatedCostLabel={formatUsd(aiBoldEstimate().totalEstimatedCostUsd)}
			tokenSummary={$LL.editor.estimatedTokenSummary({
				input: aiBoldEstimate().totalEstimatedInputTokens,
				output: aiBoldEstimate().totalEstimatedOutputTokens
			})}
			reasoningNote={aiBoldEstimate().reasoningNote}
			columnsClass="grid-cols-2"
		/>

		<div class="rounded-lg border border-color bg-secondary px-3 py-3 text-xs text-thirdly">
			{$LL.editor.targetingEdition({
				author: selectedAiBoldEdition()?.author ?? '',
				language: selectedAiBoldEdition()?.language ?? ''
			})}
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
