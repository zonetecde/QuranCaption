<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { taskMessages } from '$lib/i18n/tasks';

	import { background } from '$lib/components/modals/background.svelte';
	import { TrackType } from '$lib/classes/enums';
	const task = background();
	const origin = globalState.currentProject!;
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { listen, type UnlistenFn } from '@tauri-apps/api/event';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import type {
		ActivityTone,
		AiWbwTranslationCandidate,
		WbwTranslationActivityEntry,
		WbwTranslationChunkEventPayload,
		WbwTranslationCompleteEventPayload,
		WbwTranslationStatusEventPayload
	} from '$lib/services/ai/AiWbwTranslationMappingTypes';
	import AiBatchOverviewCard from './shared/AiBatchOverviewCard.svelte';
	import AiStreamingWorkerGrid from './shared/AiStreamingWorkerGrid.svelte';
	import TranslationsEditorModalShell from './shared/TranslationsEditorModalShell.svelte';
	import VerseRangeSlider from '$lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte';
	import { buildVerseRangeSliderOptions } from '$lib/components/projectEditor/tabs/export/VerseRangeSlider';
	import {
		applyAiWbwTranslationValidationSuccess,
		buildAiWbwTranslationBatches,
		buildAiWbwTranslationCandidates,
		estimateAiWbwTranslationCost,
		excludeLinkedAiWbwTranslationCandidates,
		runAiWbwTranslationBatchStreaming,
		validateAiWbwTranslationBatchResult
	} from '$lib/services/ai/AiWbwTranslationMappingService';
	import { formatUsd, type AdvancedTrimUsage } from '$lib/services/ai/AdvancedAITrimming';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onDestroy, onMount } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import {
		AiStreamChunkBuffer,
		runAiWorkerPool,
		type AiStreamChunkUpdate,
		type AiStreamWorker
	} from '$lib/services/ai/AiWorkerPool';

	type ActivityEntry = WbwTranslationActivityEntry;
	type StatusEventPayload = WbwTranslationStatusEventPayload;
	type ChunkEventPayload = WbwTranslationChunkEventPayload;
	type CompleteEventPayload = WbwTranslationCompleteEventPayload;
	const AI_TRANSLATION_WORKER_COUNT = 3;

	let { close }: { close: () => void } = $props();

	const translationsEditorState = $derived(() => origin!.projectEditorState.translationsEditor);

	const visibleEditions = $derived(() =>
		origin!.content.projectTranslation.addedTranslationEditions.filter(
			(edition) => edition.showInTranslationsEditor
		)
	);

	const selectedAiWbwTranslationEdition = $derived(
		() =>
			visibleEditions().find(
				(edition) => edition.name === translationsEditorState().aiWbwTranslationEditionName
			) ?? visibleEditions()[0]
	);

	const totalDurationMs = $derived(
		Math.max(
			origin.content.timeline.getMediaTrack(TrackType.Audio)?.getDuration().ms ||
				origin.content.timeline.getSubtitleTrack()?.getDuration().ms ||
				0,
			1
		)
	);

	let aiWbwTranslationCandidates: AiWbwTranslationCandidate[] = $state([]);
	let isLoadingCandidates = $state(false);
	let candidatesRequestId = 0;

	const eligibleCandidates = $derived(() => {
		const edition = selectedAiWbwTranslationEdition();
		return !edition || translationsEditorState().aiWbwTranslationIncludeLinked
			? aiWbwTranslationCandidates
			: excludeLinkedAiWbwTranslationCandidates(aiWbwTranslationCandidates, edition);
	});

	const aiWbwTranslationBatches = $derived(() =>
		buildAiWbwTranslationBatches(
			eligibleCandidates(),
			globalState.settings!.aiTranslationSettings.advancedTrimModel,
			globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
			translationsEditorState().aiWbwTranslationStartTimeMs,
			translationsEditorState().aiWbwTranslationEndTimeMs
		)
	);

	const aiWbwTranslationEstimate = $derived(() =>
		estimateAiWbwTranslationCost(
			aiWbwTranslationBatches(),
			globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort
		)
	);

	let isRunning = $state(false);
	const session = new ManualAiSession('community', 'translation_wbw');
	const manualMode = $derived(session.method !== 'personal');
	let aiWbwTranslationStartTimeMs = $state(0);
	let aiWbwTranslationEndTimeMs = $state(0);
	let totalBatches = $state(0);
	let completedBatches = $state(0);
	let successfulBatches = $state(0);
	let failedBatches = $state(0);
	let successfulSegments = $state(0);
	let failedSegments = $state(0);
	let workers: AiStreamWorker[] = $state(createIdleWorkers());
	let latestSummary = $state('');
	let activityLog: ActivityEntry[] = $state([]);
	let batchUsageById: Record<string, AdvancedTrimUsage> = $state({});
	let unlistenFns: UnlistenFn[] = [];
	let activityCounter = 0;
	let activeBatchIds = new Set<string>();
	let aiWbwTranslationNoteSaveTimeoutId: number | null = null;
	const chunkBuffer = new AiStreamChunkBuffer(applyBufferedChunks);

	/**
	 * Crée les trois emplacements de workers affichés dans le modal.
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
			response: ''
		}));
	}

	/**
	 * Synchronise la plage sélectionnée avec la durée disponible.
	 *
	 * @param {boolean} resetToFullRange Force la sélection de toute la timeline.
	 * @returns {void}
	 */
	function syncSelectionWindow(resetToFullRange: boolean = false): void {
		if (
			resetToFullRange ||
			aiWbwTranslationEndTimeMs <= 0 ||
			aiWbwTranslationEndTimeMs > totalDurationMs
		) {
			aiWbwTranslationStartTimeMs = 0;
			aiWbwTranslationEndTimeMs = totalDurationMs;
			return;
		}

		aiWbwTranslationStartTimeMs = Math.max(
			0,
			Math.min(aiWbwTranslationStartTimeMs, totalDurationMs)
		);
		aiWbwTranslationEndTimeMs = Math.max(
			aiWbwTranslationStartTimeMs,
			Math.min(aiWbwTranslationEndTimeMs, totalDurationMs)
		);
	}

	/**
	 * Persiste la plage temporelle du modal dans l'état projet.
	 *
	 * @returns {void}
	 */
	function persistAiWbwTranslationRange(): void {
		translationsEditorState().aiWbwTranslationStartTimeMs = aiWbwTranslationStartTimeMs;
		translationsEditorState().aiWbwTranslationEndTimeMs = aiWbwTranslationEndTimeMs;
	}

	/**
	 * Programme une sauvegarde différée de la note IA globale.
	 *
	 * @returns {void}
	 */
	function queueAiWbwTranslationNoteSave(): void {
		if (aiWbwTranslationNoteSaveTimeoutId !== null) {
			window.clearTimeout(aiWbwTranslationNoteSaveTimeoutId);
		}

		aiWbwTranslationNoteSaveTimeoutId = window.setTimeout(() => {
			aiWbwTranslationNoteSaveTimeoutId = null;
			void Settings.save();
		}, 250);
	}

	/**
	 * Met à jour la note personnalisée utilisée par l'assistant WBW traduction.
	 *
	 * @param {string} value Nouvelle note utilisateur.
	 * @returns {void}
	 */
	function updateAiWbwTranslationCustomNote(value: string): void {
		globalState.settings!.aiTranslationSettings.aiWbwTranslationCustomNote = value;
		queueAiWbwTranslationNoteSave();
	}

	/**
	 * Ajoute une entrée au journal d'activité du run courant.
	 *
	 * @param {string} step Étape technique.
	 * @param {string} message Message affiché.
	 * @param {ActivityTone} tone Niveau visuel du message.
	 * @param {string} batchId Identifiant du batch concerné.
	 * @returns {void}
	 */
	function addActivity(
		step: string,
		message: string,
		tone: ActivityTone = 'info',
		batchId: string = ''
	): void {
		activityCounter += 1;
		activityLog = [
			{
				id: `ai-wbw-translation-activity-${activityCounter}`,
				batchId,
				step,
				message,
				tone
			},
			...activityLog
		].slice(0, 80);
	}

	/**
	 * Détecte les erreurs provider qui doivent interrompre les batches suivants.
	 *
	 * @param {string} message Message d'erreur reçu.
	 * @returns {boolean} `true` si l'erreur est bloquante.
	 */
	function isBlockingError(message: string): boolean {
		return /\b(401|402|403|429|500|502|503|504)\b/.test(message);
	}

	/**
	 * Réinitialise l'état local avant un nouveau run IA.
	 *
	 * @returns {void}
	 */
	function resetRunState(): void {
		chunkBuffer.clear();
		totalBatches = 0;
		completedBatches = 0;
		successfulBatches = 0;
		failedBatches = 0;
		successfulSegments = 0;
		failedSegments = 0;
		workers = createIdleWorkers();
		latestSummary = '';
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

	/**
	 * Traite les événements de statut Tauri pour les batches actifs.
	 *
	 * @param {{ payload: StatusEventPayload }} event Événement Tauri.
	 * @returns {void}
	 */
	function handleStatusEvent(event: { payload: StatusEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		const worker = workers.find((item) => item.batchId === payload.batchId);
		if (worker) worker.step = payload.step;
		addActivity(
			payload.step,
			payload.message,
			payload.step === 'failed' ? 'error' : 'info',
			payload.batchId
		);
	}

	/**
	 * Met à jour la réponse streamée affichée dans le modal.
	 *
	 * @param {{ payload: ChunkEventPayload }} event Événement Tauri.
	 * @returns {void}
	 */
	function handleChunkEvent(event: { payload: ChunkEventPayload }): void {
		const payload = event.payload;
		if (!activeBatchIds.has(payload.batchId)) return;
		chunkBuffer.push(payload.batchId, payload.kind ?? 'response', payload.delta);
	}

	/**
	 * Capture la réponse finale et l'usage d'un batch terminé.
	 *
	 * @param {{ payload: CompleteEventPayload }} event Événement Tauri.
	 * @returns {void}
	 */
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

	/**
	 * Calcule la progression globale du run.
	 *
	 * @returns {number} Pourcentage de progression.
	 */
	function getProgressPercent(): number {
		if (totalBatches === 0) return 0;
		return Math.round((completedBatches / totalBatches) * 100);
	}

	/**
	 * Résume l'usage tokens réellement retourné par le provider.
	 *
	 * @returns {string} Résumé localisé de l'usage.
	 */
	function getActualUsageSummary(): string {
		const usageList = Object.values(batchUsageById);
		if (usageList.length === 0) return get(LL).editor.usageUnavailable();

		const input = usageList.reduce((total, item) => total + (item.inputTokens ?? 0), 0);
		const output = usageList.reduce((total, item) => total + (item.outputTokens ?? 0), 0);
		const total = usageList.reduce((sum, item) => sum + (item.totalTokens ?? 0), 0);

		return get(LL).editor.tokenUsageSummary({ input, output, total });
	}

	/**
	 * Lance l'assistant IA et applique les mappings WBW traduction validés.
	 *
	 * @returns {Promise<void>} Promesse résolue après la fin du run.
	 */
	async function runAiWbwTranslation(): Promise<void> {
		if (isRunning) return;

		const edition = selectedAiWbwTranslationEdition();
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

		const batches = aiWbwTranslationBatches().map((batch) => ({
			...batch,
			batchId: crypto.randomUUID()
		}));
		if (batches.length === 0) {
			toast.error(get(LL).editor.noEligibleTranslatedSegments());
			return;
		}
		// Les segments traités peuvent quitter la sélection pendant le run.
		const estimate = aiWbwTranslationEstimate();
		const analyticsWorkflow = AnalyticsService.trackAiWbwTranslationStarted({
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
		const tracks = [edition.name];
		const lock = translationLock(sourceProject, tracks);
		if (lock) {
			toast.error(lock);
			return;
		}
		if (
			!task.start({
				operation: 'translation_wbw',
				project: sourceProject,
				title:
					taskMessages($LL.editor).taskWbw() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: tracks,
				session
			})
		)
			return;
		try {
			let valid = task.active ? () => !task.stopped : projectTask(sourceProject);
			/** @returns {boolean} Session et pistes encore modifiables. */
			const isCurrent = () => valid() && !translationLock(sourceProject, tracks);
			totalBatches = batches.length;
			isRunning = true;

			let manualResponses: Awaited<ReturnType<ManualAiSession['prepareBatches']>> | undefined;
			if (manualMode) {
				try {
					manualResponses = await session.prepareBatches(
						'translation_wbw',
						batches,
						validateAiWbwTranslationBatchResult,
						/** @returns {string} Validité de la révision de départ. */
						() => String(isCurrent()),
						globalState.settings!.aiTranslationSettings.aiWbwTranslationCustomNote
					);
				} catch (error) {
					AnalyticsService.trackAiWbwTranslationUsage(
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
				get(LL).editor.aiWbwTranslationStarting({
					segments: estimate.totalSegments,
					batches: batches.length
				})
			);

			const reportLines: string[] = [];
			let blockingFailure = false;

			await runAiWorkerPool(
				batches,
				AI_TRANSLATION_WORKER_COUNT,
				async (batch, batchIndex, workerIndex) => {
					const worker = workers[workerIndex];
					const batchLabel = get(LL).editor.batchProgress({
						current: batchIndex + 1,
						total: batches.length
					});
					worker.batchId = batch.batchId;
					worker.batchLabel = batchLabel;
					worker.step = 'queued';
					worker.reasoning = '';
					worker.response = '';

					addActivity(
						'queued',
						get(LL).editor.aiWbwTranslationBatchQueued({
							label: batchLabel,
							segments: batch.segments.length,
							words: batch.wordCount
						}),
						'info',
						batch.batchId
					);

					try {
						const response = manualResponses
							? manualResponses.get(batch.batchId)!
							: await runAiWbwTranslationBatchStreaming(
									{
										apiKey,
										endpoint,
										model: globalState.settings!.aiTranslationSettings.advancedTrimModel,
										reasoningEffort:
											globalState.settings!.aiTranslationSettings.advancedTrimReasoningEffort,
										batchId: batch.batchId,
										customPromptNote:
											globalState.settings!.aiTranslationSettings.aiWbwTranslationCustomNote,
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
							get(LL).editor.validatingBatch({ label: batchLabel }),
							'info',
							batch.batchId
						);

						const validation = validateAiWbwTranslationBatchResult(batch, response.parsed);
						if (!isCurrent()) return;
						const applyReport = applyAiWbwTranslationValidationSuccess(
							sourceProject,
							edition,
							validation.validSegments
						);
						valid = task.active ? () => !task.stopped : projectTask(sourceProject);
						const validationFailedSegments =
							batch.segments.length - validation.validSegments.length;

						if (validationFailedSegments === 0 && applyReport.erroredSegments === 0) {
							successfulBatches++;
							worker.step = 'completed';
						} else {
							failedBatches++;
							worker.step = 'failed';
						}

						successfulSegments += applyReport.appliedSegments;
						failedSegments += validationFailedSegments + applyReport.erroredSegments;

						if (applyReport.appliedSegments > 0) {
							addActivity(
								'applied',
								get(LL).editor.aiWbwTranslationAppliedSegments({
									applied: applyReport.appliedSegments,
									total: batch.segments.length
								}),
								'success',
								batch.batchId
							);
						}

						if (validation.errors.length > 0) {
							AnalyticsService.diagnose('translation_wbw', 'validate', undefined, {
								...analyticsWorkflow,
								code: 'invalid_response'
							});
							reportLines.push(batchLabel, ...validation.errors);
							for (const error of validation.errors) {
								addActivity('failed', error, 'error', batch.batchId);
							}
						}

						if (applyReport.errors.length > 0) {
							AnalyticsService.diagnose(
								'translation_wbw',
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
						worker.step = 'failed';
						const message = error instanceof Error ? error.message : String(error);
						reportLines.push(batchLabel, message);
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
			latestSummary = get(LL).editor.aiWbwTranslationRunSummary({
				successful: successfulSegments,
				total: estimate.totalSegments,
				failed: failedSegments
			});

			AnalyticsService.trackAiWbwTranslationUsage(
				analyticsWorkflow,
				successfulSegments === 0 ? 'failed' : failedSegments > 0 ? 'partial' : 'completed',
				{
					mode: 'advanced_wbw_translation',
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
					custom_note_length:
						globalState.settings!.aiTranslationSettings.aiWbwTranslationCustomNote.trim().length,
					edition_key: edition.key,
					edition_language: edition.language
				}
			);

			if (reportLines.length > 0) {
				toast.error(get(LL).editor.aiWbwTranslationCompletedWithIssues());
			} else {
				if (!task.minimized) toast.success(get(LL).editor.aiWbwTranslationApplied());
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
		aiWbwTranslationStartTimeMs = translationsEditorState().aiWbwTranslationStartTimeMs;
		aiWbwTranslationEndTimeMs = translationsEditorState().aiWbwTranslationEndTimeMs;
		syncSelectionWindow(true);
		persistAiWbwTranslationRange();

		unlistenFns = [
			await listen('advanced-ai-wbw-translation-status', handleStatusEvent),
			await listen('advanced-ai-wbw-translation-chunk', handleChunkEvent),
			await listen('advanced-ai-wbw-translation-complete', handleCompleteEvent)
		];
	});

	onDestroy(() => {
		session.cancel();
		chunkBuffer.clear();
		if (aiWbwTranslationNoteSaveTimeoutId !== null) {
			window.clearTimeout(aiWbwTranslationNoteSaveTimeoutId);
			aiWbwTranslationNoteSaveTimeoutId = null;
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
		if (
			!visible.some(
				(edition) => edition.name === translationsEditorState().aiWbwTranslationEditionName
			)
		) {
			translationsEditorState().aiWbwTranslationEditionName = visible[0].name;
		}
	});

	$effect(() => {
		const edition = selectedAiWbwTranslationEdition();
		const helperLanguage = globalState.settings?.persistentUiState.wbwTranslationLanguage ?? 'en';
		const requestId = ++candidatesRequestId;
		const project = origin;
		aiWbwTranslationCandidates = [];
		if (!edition || !project) {
			isLoadingCandidates = false;
			return;
		}

		isLoadingCandidates = true;
		const valid = projectTask(project);
		void buildAiWbwTranslationCandidates(project, edition, helperLanguage)
			.then((candidates) => {
				if (requestId !== candidatesRequestId || !valid()) return;
				aiWbwTranslationCandidates = candidates;
			})
			.catch((error) => {
				if (requestId !== candidatesRequestId || !valid()) return;
				aiWbwTranslationCandidates = [];
				addActivity(
					'failed',
					error instanceof Error ? error.message : String(error),
					'error',
					'candidate-build'
				);
			})
			.finally(() => {
				if (requestId === candidatesRequestId) {
					isLoadingCandidates = false;
				}
			});
	});

	$effect(() => {
		syncSelectionWindow();
		persistAiWbwTranslationRange();
	});
</script>

<TranslationsEditorModalShell
	manualSession={session}
	manual={manualMode}
	busy={isRunning}
	{close}
	title={$LL.editor.aiWbwTranslationAssistant()}
	icon="auto_fix_high"
	shellClass="h-[92vh] xl:h-[84vh] w-[clamp(1180px,94vw,1500px)] max-w-[94vw] xl:max-w-[82vw]"
	bodyClass="flex-1 min-h-0 overflow-hidden grid grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)]"
	workspace={{
		configuration: {
			title: $LL.editor.configuration(),
			description: $LL.editor.aiWbwTranslationConfigDescription(),
			icon: 'link'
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
			description: $LL.editor.aiWbwTranslationRunDescription(),
			buttonLabel: isRunning
				? $LL.editor.runningAiWbwTranslation()
				: isLoadingCandidates
					? $LL.editor.loadingSegments()
					: $LL.editor.runAiWbwTranslation(),
			disabled:
				isRunning ||
				isLoadingCandidates ||
				aiWbwTranslationBatches().length === 0 ||
				visibleEditions().length === 0,
			onclick: runAiWbwTranslation
		},
		status: {
			title: isRunning
				? $LL.editor.aiWbwTranslationInProgress()
				: $LL.editor.latestAiWbwTranslationRun(),
			subtitle: isRunning
				? $LL.editor.batchProgress({
						current: completedBatches,
						total: totalBatches
					})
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
		{$LL.editor.aiWbwTranslationSubtitle()}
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
					value={translationsEditorState().aiWbwTranslationEditionName}
					onChange={(value) => (translationsEditorState().aiWbwTranslationEditionName = value)}
					options={visibleEditions().map((e) => ({
						value: e.name,
						label: e.language + ' - ' + e.author
					}))}
				/>
			</label>
		{/if}

		<VerseRangeSlider
			verses={buildVerseRangeSliderOptions(eligibleCandidates())}
			totalItems={eligibleCandidates().length}
			selectedItems={aiWbwTranslationEstimate().totalSegments}
			title={$LL.editor.aiWbwTranslationRange()}
			totalLabel={$LL.editor.eligibleSegments()}
			selectionLabel={$LL.tools.selectAyahRangeHint()}
			bind:startTimeMs={aiWbwTranslationStartTimeMs}
			bind:endTimeMs={aiWbwTranslationEndTimeMs}
			showRangeLabel
			onRangeChange={persistAiWbwTranslationRange}
		/>

		<label class="block space-y-2">
			<span class="text-sm font-medium text-secondary">{$LL.editor.customNote()}</span>
			<textarea
				value={globalState.settings!.aiTranslationSettings.aiWbwTranslationCustomNote}
				oninput={(event) =>
					updateAiWbwTranslationCustomNote((event.target as HTMLTextAreaElement).value)}
				onblur={() => void Settings.save()}
				rows="4"
				placeholder={$LL.editor.aiWbwTranslationCustomNotePlaceholder()}
				class="w-full resize-y rounded-lg border border-color bg-secondary px-3 py-2 text-sm text-primary"
			></textarea>
			<span class="text-xs text-thirdly">
				{$LL.editor.aiWbwTranslationCustomNoteHint()}
			</span>
		</label>

		<label
			class="flex cursor-pointer items-center gap-3 rounded-lg border border-color bg-secondary px-3 py-3"
		>
			<input
				type="checkbox"
				checked={translationsEditorState().aiWbwTranslationIncludeLinked}
				onchange={(event) =>
					(translationsEditorState().aiWbwTranslationIncludeLinked = event.currentTarget.checked)}
				disabled={isRunning}
				class="h-4 w-4 rounded"
			/>
			<div>
				<div class="text-sm font-medium text-primary">{$LL.editor.includeLinkedSegments()}</div>
				<div class="text-xs text-thirdly">{$LL.editor.includeLinkedSegmentsHint()}</div>
			</div>
		</label>
	{/snippet}

	{#snippet configurationSummary()}
		<AiBatchOverviewCard
			title={$LL.editor.batchPreview()}
			icon="analytics"
			metrics={[
				{ label: $LL.editor.segments(), value: aiWbwTranslationEstimate().totalSegments },
				{ label: $LL.editor.words(), value: aiWbwTranslationEstimate().totalWords },
				{ label: $LL.editor.batches(), value: aiWbwTranslationBatches().length },
				{
					label: $LL.editor.estimatedCostShort(),
					value: formatUsd(aiWbwTranslationEstimate().totalEstimatedCostUsd)
				}
			]}
			estimatedCostLabel={formatUsd(aiWbwTranslationEstimate().totalEstimatedCostUsd)}
			tokenSummary={$LL.editor.estimatedTokenSummary({
				input: aiWbwTranslationEstimate().totalEstimatedInputTokens,
				output: aiWbwTranslationEstimate().totalEstimatedOutputTokens
			})}
			reasoningNote={aiWbwTranslationEstimate().reasoningNote}
			columnsClass="grid-cols-2"
		/>

		<div class="rounded-lg border border-color bg-secondary px-3 py-3 text-xs text-thirdly">
			{$LL.editor.targetingEdition({
				author: selectedAiWbwTranslationEdition()?.author ?? '',
				language: selectedAiWbwTranslationEdition()?.language ?? ''
			})}
		</div>
	{/snippet}

	{#snippet afterStatus()}
		<AiStreamingWorkerGrid {workers} />
	{/snippet}
</TranslationsEditorModalShell>
