<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import { taskMessages } from '$lib/i18n/tasks';
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import AiBatchSummary from '$lib/components/ai/AiBatchSummary.svelte';
	import { onDestroy, untrack } from 'svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { projectTask } from '$lib/services/providers/projectTask';
	import type { Edition } from '$lib/classes/translations/Edition';

	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import Settings, {
		SettingsTab,
		type IslamicTermTranslationMode
	} from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		applyAIProjectTranslationResults,
		buildAIProjectTranslationBatches,
		getEligibleAIProjectTranslationSubtitles,
		runAIProjectTranslationBatchStreaming,
		validateAIProjectTranslationBatch,
		resolveAIProjectTranslationSuccessContext,
		type AIProjectTranslationOptions,
		type AIProjectTranslationCandidate,
		type AIProjectTranslationSuccess
	} from '$lib/services/ai/AIProjectTranslationService';
	import { resolveAIReasoning } from '$lib/services/ai/AIReasoning';
	import TranslationsEditorModalShell from '$lib/components/projectEditor/tabs/translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';
	const PROJECT_TRANSLATION_CONCURRENCY = 3;
	let { close, edition }: { close: () => void; edition: Edition } = $props();
	const copy = $derived($LL.translations);
	const manualCopy = $derived($LL.editor.manualAi);
	const manualSession = new ManualAiSession('community', 'project_translation');
	const manualMode = $derived(manualSession.method !== 'personal');
	let manualSuccesses: AIProjectTranslationSuccess[] = [];
	let manualFailures: AIProjectTranslationCandidate[] = [];
	let manualOptions: AIProjectTranslationOptions;
	const project = untrack(() => globalState.currentProject!);
	let manualValid: (() => boolean) | undefined;
	const controller = new AbortController();
	$effect(() => {
		if (!task.active && !task.minimized && globalState.currentProject !== project) close();
	});

	/** Affiche les traductions à relire après application du lot. @returns {void} */
	function revealReviews(): void {
		if (globalState.currentProject !== project) return;
		const pendingReviews = globalState.getSpeechClips.filter(
			(clip) => clip.translations[edition.name]?.status === 'to review'
		);
		if (pendingReviews.length) {
			globalState.shared.translationScrollTargetClipId = pendingReviews[0].id;
		}

		globalState.updateVideoPreviewUI();
	}

	let scope = $state('missing');
	let overwriteManualQuran = $state(false);
	let additionalPreferences = $state('');
	let useSalawatSymbol = $state(true);
	let stopRequested = $state(false);
	let disposed = false;
	const options = $derived<AIProjectTranslationOptions>({
		retryErrors: true,
		overwriteAiTranslated: scope !== 'missing',
		overwriteReviewed: scope === 'all',
		overwriteManualQuran
	});
	let isRunning = $state(false);
	let hasFinished = $state(false);
	let completedBatches = $state(0);
	let totalBatches = $state(0);
	let translatedSubtitles = $state(0);
	let reviewSubtitles = $state(0);
	let failedSubtitles = $state(0);
	let errors = $state<string[]>([]);
	let currentMessage = $state('');
	let previews = $state<
		Array<{
			index: number;
			status: 'pending' | 'running' | 'completed' | 'failed';
			texts: string[];
		}>
	>([]);
	const settings = $derived(() => globalState.settings!.aiTranslationSettings);
	const providerConfigured = $derived(() =>
		Boolean(
			settings().openAiApiKey.trim() &&
				settings().textAiApiEndpoint.trim() &&
				settings().advancedTrimModel.trim()
		)
	);
	const eligibleCount = $derived(
		() => getEligibleAIProjectTranslationSubtitles(project, edition, options).length
	);
	const progressPercent = $derived(() =>
		totalBatches > 0 ? Math.round((completedBatches / totalBatches) * 100) : 0
	);

	/** Ferme le modal et annule les réponses manuelles en attente. @returns {void} */
	function closeSafely(): void {
		if (task.active) {
			task.hide();
			return;
		}
		if (!isRunning || manualMode) {
			manualSession.cancel();
			close();
		}
	}

	/** Réinitialise les résultats affichés lors d'un changement de mode. @returns {void} */
	function resetMode(): void {
		manualSession.cancel();
		manualSuccesses = [];
		manualFailures = [];
		hasFinished = false;
		previews = [];
		errors = [];
		currentMessage = '';
		totalBatches = 0;
		completedBatches = 0;
		translatedSubtitles = 0;
		reviewSubtitles = 0;
		failedSubtitles = 0;
	}

	/** Vérifie les réponses manuelles puis applique les traductions après le dernier lot. @returns {Promise<void>} */
	async function prepareManualTranslation(): Promise<void> {
		if (isRunning) return;
		if (
			!task.start({
				operation: 'project_translation',
				project,
				title:
					taskMessages($LL.editor).taskTranslate() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: [edition.name],
				session: manualSession,
				stop: () => controller.abort(),
				reveal: revealReviews
			})
		)
			return;
		try {
			manualSession.start();
			isRunning = true;
			hasFinished = false;
			errors = [];
			previews = [];
			currentMessage = '';
			completedBatches = 0;
			translatedSubtitles = 0;
			reviewSubtitles = 0;
			failedSubtitles = 0;
			manualSuccesses = [];
			manualFailures = [];
			manualOptions = { ...options };
			manualValid = task.active ? () => !task.stopped : projectTask(project);
			const provider = { ...settings() };
			const preferences = additionalPreferences;
			const salawat = useSalawatSymbol;
			try {
				const batches = await buildAIProjectTranslationBatches(
					project,
					provider,
					edition,
					manualOptions,
					{ signal: controller.signal, isCurrent: manualValid }
				);
				if (!batches.length) throw new Error(copy.aiTranslationNoEligible());
				totalBatches = batches.length;
				for (const [index, batch] of batches.entries()) {
					if (disposed || !manualValid?.())
						throw new Error(
							translationLock(project, [edition.name]) || copy.aiTranslationSourceChanged()
						);
					/**
					 * Vérifie le format du lot et conserve les erreurs de traduction individuelles.
					 * @param {unknown} response Réponse du chat.
					 * @returns {ReturnType<typeof validateAIProjectTranslationBatch>} Traductions vérifiées et erreurs.
					 */
					function validate(
						response: unknown
					): ReturnType<typeof validateAIProjectTranslationBatch> {
						if (disposed || !manualValid?.())
							throw new Error(
								translationLock(project, [edition.name]) || copy.aiTranslationSourceChanged()
							);
						if (!response || !Array.isArray((response as { i?: unknown }).i))
							throw new Error(manualCopy.invalidJson());
						return validateAIProjectTranslationBatch(batch, response);
					}
					const validation = await manualSession.requestNext(
						'project_translation',
						{
							batch: batch.request,
							targetLanguage: edition.language,
							islamicTermMode: provider.projectTranslationIslamicTerms,
							additionalPreferences: preferences,
							useSalawatSymbol: salawat
						},
						validate
					);
					if (!validation) break;
					const successes = validation.validItems;
					manualSuccesses.push(...successes);
					manualFailures.push(
						...batch.candidates.filter(
							(candidate) => !successes.some((item) => item.candidate === candidate)
						)
					);
					errors.push(...validation.errors);
					failedSubtitles = manualFailures.length;
					completedBatches += 1;
					previews.push({
						index: index + 1,
						status: validation.errors.length ? 'failed' : 'completed',
						texts: successes.map((success) =>
							success.reviewReason
								? `${$LL.status.toReview()}: ${success.reviewReason}`
								: resolveAIProjectTranslationSuccessContext(project, edition, success)
						)
					});
				}
				await manualSession.confirm();
				manualSession.finish();
			} catch (error) {
				manualSession.cancel();
				if (!disposed && error instanceof Error && error.message) errors = [error.message];
			} finally {
				isRunning = false;
			}
			if (manualSession.ready && !disposed) await applyManualTranslation();
		} catch (cause) {
			task.error = String(cause);
			if (!task.active) throw cause;
		} finally {
			await task.finish(errors[0], !!translatedSubtitles && !!failedSubtitles);
		}
	}

	/** Applique toutes les traductions manuelles vérifiées en une action annulable. @returns {Promise<void>} */
	async function applyManualTranslation(): Promise<void> {
		if (isRunning || !manualSession.ready || hasFinished) return;
		try {
			if (!manualValid?.())
				throw new Error(
					translationLock(project, [edition.name]) || copy.aiTranslationSourceChanged()
				);
			const report = applyAIProjectTranslationResults(
				project,
				edition,
				manualSuccesses,
				manualOptions,
				manualFailures
			);
			translatedSubtitles = report.appliedSubtitles;
			reviewSubtitles = report.reviewSubtitles;
			hasFinished = true;
			currentMessage = copy.aiTranslationCompleted({ count: translatedSubtitles });
			if (!task.minimized) revealReviews();
			if (!task.active) await ProjectService.save(project);
		} catch (error) {
			errors = [error instanceof Error ? error.message : String(error)];
		}
	}

	/**
	 * Sauvegarde la présentation des termes islamiques.
	 * @param {IslamicTermTranslationMode} value Mode choisi.
	 * @returns {void}
	 */
	function updateIslamicTermMode(value: IslamicTermTranslationMode): void {
		settings().projectTranslationIslamicTerms = value;
		void Settings.save();
	}

	/** Demande l'arrêt après les requêtes déjà envoyées. @returns {void} */
	function stop(): void {
		stopRequested = true;
		currentMessage = copy.aiTranslationStopping();
	}

	/** Ouvre les réglages du fournisseur texte. @returns {void} */
	function openSettings(): void {
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.settingsTab = SettingsTab.AI_KEY;
		globalState.uiState.isSettingsOpen = true;
		close();
	}

	onDestroy(() => {
		disposed = true;
		controller.abort();
		stopRequested = true;
		manualSession.cancel();
	});

	/** Traduit les passages en parallèle puis applique les résultats validés. @returns {Promise<void>} */
	async function translateVideo(): Promise<void> {
		if (isRunning || !providerConfigured()) return;
		if (
			!task.start({
				operation: 'project_translation',
				project,
				title:
					taskMessages($LL.editor).taskTranslate() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: [edition.name],
				session: manualSession,
				stop: () => controller.abort(),
				reveal: revealReviews
			})
		)
			return;
		try {
			const valid = task.active ? () => !task.stopped : projectTask(project);
			/** @returns {boolean} Session inchangée et pistes disponibles. */
			const isCurrent = () => valid() && !translationLock(project, [edition.name]);
			const runOptions = { ...options };
			const provider = { ...settings() };
			isRunning = true;
			hasFinished = false;
			stopRequested = false;
			completedBatches = 0;
			totalBatches = 0;
			translatedSubtitles = 0;
			reviewSubtitles = 0;
			failedSubtitles = 0;
			errors = [];
			previews = [];
			currentMessage = copy.aiTranslationPreparing();
			try {
				const batches = await buildAIProjectTranslationBatches(
					project,
					provider,
					edition,
					runOptions,
					{ signal: controller.signal, isCurrent }
				);
				if (disposed) return;
				if (!isCurrent()) throw new Error(copy.aiTranslationSourceChanged());
				totalBatches = batches.length;
				previews = batches.map((_, index) => ({ index: index + 1, status: 'pending', texts: [] }));
				if (batches.length === 0) {
					currentMessage = copy.aiTranslationNoEligible();
					return;
				}
				const batchSuccesses: AIProjectTranslationSuccess[][] = batches.map(() => []);
				const batchErrors: string[][] = batches.map(() => []);
				const batchFailures = batches.map(() => 0);
				let nextBatchIndex = 0;
				const reasoning = resolveAIReasoning(
					provider.textAiApiEndpoint,
					provider.advancedTrimModel,
					provider.projectTranslationReasoningMode
				);

				/** Consomme la file tant qu'aucun arrêt n'est demandé. @returns {Promise<void>} */
				async function runTranslationWorker(): Promise<void> {
					while (!stopRequested && isCurrent() && nextBatchIndex < batches.length) {
						const batchIndex = nextBatchIndex++;
						const batch = batches[batchIndex];
						previews[batchIndex].status = 'running';
						currentMessage = copy.aiTranslationBatchProgress({
							current: batchIndex + 1,
							total: batches.length
						});
						try {
							const response = await runAIProjectTranslationBatchStreaming(
								{
									apiKey: provider.openAiApiKey,
									endpoint: provider.textAiApiEndpoint,
									model: provider.advancedTrimModel,
									reasoningEffort: reasoning.effort,
									thinkingEnabled: reasoning.thinkingEnabled,
									targetLanguage: edition.language,
									islamicTermMode: provider.projectTranslationIslamicTerms,
									additionalPreferences,
									useSalawatSymbol,
									batch
								},
								{ isCurrent, signal: controller.signal }
							);
							if (disposed) return;
							const validation = validateAIProjectTranslationBatch(batch, response.parsed);
							if (validation.errors.length)
								AnalyticsService.diagnose('project_translation', 'validate', undefined, {
									mode: 'personal',
									code: 'invalid_response'
								});
							previews[batchIndex].status = validation.errors.length ? 'failed' : 'completed';
							previews[batchIndex].texts = validation.validItems.map((success) =>
								success.reviewReason
									? `${$LL.status.toReview()}: ${success.reviewReason}`
									: resolveAIProjectTranslationSuccessContext(project, edition, success)
							);
							batchSuccesses[batchIndex] = validation.validItems;
							batchErrors[batchIndex] = validation.errors;
							batchFailures[batchIndex] = batch.candidates.length - validation.validItems.length;
						} catch (error) {
							if (disposed) return;
							previews[batchIndex].status = 'failed';
							batchFailures[batchIndex] = batch.candidates.length;
							batchErrors[batchIndex] = [error instanceof Error ? error.message : String(error)];
						}
						completedBatches += 1;
					}
				}
				await Promise.all(
					Array.from({ length: Math.min(PROJECT_TRANSLATION_CONCURRENCY, batches.length) }, () =>
						runTranslationWorker()
					)
				);
				if (disposed) return;
				const successes = batchSuccesses.flat();
				errors = batchErrors.flat();
				failedSubtitles = batchFailures.reduce((total, count) => total + count, 0);
				if (!isCurrent()) throw new Error(copy.aiTranslationSourceChanged());
				if (successes.length > 0) {
					const report = applyAIProjectTranslationResults(project, edition, successes, runOptions);
					translatedSubtitles = report.appliedSubtitles;
					reviewSubtitles = report.reviewSubtitles;
					if (!task.minimized) revealReviews();
					if (!task.active) await ProjectService.save(project);
				}
				currentMessage = stopRequested
					? copy.aiTranslationStopped()
					: copy.aiTranslationCompleted({ count: translatedSubtitles });
			} catch (error) {
				if (disposed) return;
				failedSubtitles = Math.max(failedSubtitles, eligibleCount() - translatedSubtitles);
				errors = [...errors, error instanceof Error ? error.message : String(error)];
				currentMessage = copy.aiTranslationFailed({ count: failedSubtitles });
			} finally {
				isRunning = false;
				hasFinished = true;
			}
		} catch (cause) {
			task.error = String(cause);
			if (!task.active) throw cause;
		} finally {
			await task.finish(errors[0], !!translatedSubtitles && !!failedSubtitles);
		}
	}
</script>

<TranslationsEditorModalShell
	close={closeSafely}
	title={copy.aiTranslationTitle()}
	icon="auto_awesome"
	shellClass="w-[720px] max-w-[94vw] max-h-[88dvh]"
	bodyClass="min-h-0 overflow-y-auto"
>
	{#snippet subtitle()}{copy.aiTranslationSubtitle({ language: edition.language })}{/snippet}
	{#snippet afterHeader()}<AiAccessTabs
			session={manualSession}
			disabled={isRunning}
			onchange={resetMode}
		/>{/snippet}
	<div class="space-y-5 p-5">
		{#if manualSession.method !== 'community'}
			<AiBatchSummary
				subtitles={getEligibleAIProjectTranslationSubtitles(project, edition, options)}
				feature="translation"
				total={totalBatches > 0 ? totalBatches : null}
			/>
		{/if}
		<fieldset
			disabled={isRunning}
			class={manualMode && (isRunning || manualSession.ready) ? 'hidden' : 'space-y-5'}
		>
			<div>
				<label class="text-sm font-medium text-primary" for="ai-translation-scope"
					>{copy.aiTranslationScope()}</label
				>
				<Select
					id="ai-translation-scope"
					disabled={isRunning}
					class="mt-2 w-full"
					bind:value={scope}
					options={[
						{ value: 'missing', label: copy.aiTranslationScopeMissing() },
						{ value: 'ai', label: copy.aiTranslationScopeAi() },
						{ value: 'all', label: copy.aiTranslationScopeAll() }
					] as const}
				/>
			</div>
			<div>
				<label class="text-sm font-medium text-primary" for="ai-translation-islamic-terms"
					>{copy.aiTranslationIslamicTerms()}</label
				>
				<p class="mt-1 text-xs text-secondary">{copy.aiTranslationIslamicTermsDescription()}</p>
				<Select
					id="ai-translation-islamic-terms"
					disabled={isRunning}
					class="mt-2 w-full"
					value={settings().projectTranslationIslamicTerms}
					onChange={updateIslamicTermMode}
					options={[
						{ value: 'translated', label: copy.aiTranslationTermsTranslated() },
						{ value: 'both', label: copy.aiTranslationTermsBoth() },
						{ value: 'transliterated', label: copy.aiTranslationTermsTransliterated() }
					] as const}
				/>
			</div>
			<div>
				<label class="text-sm font-medium text-primary" for="ai-translation-preferences"
					>{copy.aiTranslationPreferences()}</label
				>
				<textarea
					id="ai-translation-preferences"
					class="mt-2 min-h-24 w-full rounded-md border border-color bg-secondary px-3 py-2 text-sm text-primary"
					bind:value={additionalPreferences}
					disabled={isRunning}
					placeholder={copy.aiTranslationPreferencesHint()}
				></textarea>
			</div>
			<div>
				<label class="flex cursor-pointer items-center gap-2 text-sm text-primary">
					<input type="checkbox" bind:checked={useSalawatSymbol} disabled={isRunning} />
					{copy.aiTranslationSalawatSymbol()}
				</label>
				<p class="mt-1 text-xs text-secondary">{copy.aiTranslationSalawatSymbolHint()}</p>
			</div>
			<details class="rounded-lg border border-color p-3">
				<summary class="cursor-pointer text-sm text-secondary"
					>{copy.aiTranslationAdvanced()}</summary
				>
				<label class="mt-3 flex items-center gap-2 text-sm text-secondary">
					<input type="checkbox" bind:checked={overwriteManualQuran} disabled={isRunning} />
					{copy.aiTranslationOverwriteManualQuran()}
				</label>
			</details>
			<p class="text-sm text-secondary">
				{copy.aiTranslationEligibleCount({ count: eligibleCount() })}
			</p>
		</fieldset>
		{#if !manualMode && !providerConfigured()}
			<div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
				<p>{copy.aiTranslationProviderMissing()}</p>
				<button class="mt-2 underline" onclick={openSettings}
					>{copy.aiTranslationOpenSettings()}</button
				>
			</div>
		{/if}
		{#if manualMode && !hasFinished}<ManualAiWorkflow
				session={manualSession}
				progress={progressPercent()}
				total={totalBatches > 0 ? totalBatches : null}
			/>{/if}
		{#if currentMessage}
			<div class="rounded-lg border border-color bg-accent p-4" role="status">
				<div class="flex items-center justify-between gap-3 text-sm text-primary">
					<span>{currentMessage}</span>
					{#if totalBatches > 0}<span>{progressPercent()}%</span>{/if}
				</div>
				{#if totalBatches > 0}
					<div class="mt-3 h-2 overflow-hidden rounded-full bg-[var(--border-color)]">
						<div
							class="h-full rounded-full bg-[var(--accent-primary)] transition-all"
							style={`width: ${progressPercent()}%;`}
						></div>
					</div>
				{/if}
				{#if translatedSubtitles > 0}<p class="mt-2 text-xs text-secondary">
						{copy.aiTranslationCompleted({ count: translatedSubtitles })}
					</p>{/if}
				{#if failedSubtitles > 0}<p class="mt-2 text-xs text-red-300">
						{copy.aiTranslationFailed({ count: failedSubtitles })}
					</p>{/if}
				{#if reviewSubtitles > 0}<p class="mt-2 text-sm text-yellow-300">
						{copy.aiTranslationNeedsReview()} ({reviewSubtitles})
					</p>{/if}
				{#if stopRequested}<p class="mt-2 text-xs text-secondary">
						{copy.aiTranslationStopHint()}
					</p>{/if}
			</div>
		{/if}
		{#if previews.length > 0 && (!manualMode || manualSession.ready)}
			<details class="rounded-lg border border-color p-3" open>
				<summary class="cursor-pointer text-sm font-medium text-primary"
					>{copy.aiTranslationPreview()}</summary
				>
				<div class="mt-3 max-h-60 space-y-3 overflow-y-auto">
					{#each previews as preview (preview.index)}
						<div class="rounded-md bg-accent p-3">
							{#if manualSession.method !== 'community'}
								<p class="flex items-center gap-2 text-xs text-secondary">
									<span
										class="material-icons text-sm"
										class:animate-spin={preview.status === 'running'}
										>{preview.status === 'completed'
											? 'check_circle'
											: preview.status === 'failed'
												? 'error'
												: preview.status === 'running'
													? 'sync'
													: 'schedule'}</span
									>
									{$LL.editor.streamedBatchLabel({ current: preview.index, total: totalBatches })}
								</p>
							{/if}
							{#each preview.texts as text, index (index)}<p
									class="mt-2 text-sm text-primary"
									dir="auto"
								>
									{text}
								</p>{/each}
							{#if preview.status === 'running'}<p class="mt-2 text-xs text-secondary">
									{copy.aiTranslationWaiting()}
								</p>{/if}
						</div>
					{/each}
				</div>
			</details>
		{/if}
		{#if errors.length > 0}
			<div class="max-h-36 overflow-y-auto rounded-lg border border-red-500/30 bg-red-500/10 p-3">
				{#each errors as error, index (`${index}-${error}`)}<p class="text-xs text-red-200">
						{error}
					</p>{/each}
			</div>
		{/if}
		<div class="flex flex-wrap justify-end gap-3 border-t border-color pt-4">
			<button class="btn px-4 py-2" onclick={closeSafely} disabled={isRunning && !manualMode}
				>{$LL.common.close()}</button
			>
			{#if manualMode}
				{#if !isRunning && !hasFinished && !manualSession.ready}
					<button
						class="btn-accent px-4 py-2"
						onclick={prepareManualTranslation}
						disabled={manualSession.needsConsent || eligibleCount() === 0}
						>{manualSession.method === 'community'
							? manualCopy.send()
							: manualCopy.prepare()}</button
					>
				{/if}
			{:else if isRunning}
				<button class="btn px-4 py-2" onclick={stop} disabled={stopRequested}
					>{copy.aiTranslationStop()}</button
				>
			{:else if !hasFinished}
				<button
					class="btn-accent px-5 py-2"
					onclick={() => void translateVideo()}
					disabled={!providerConfigured() || eligibleCount() === 0}
					>{copy.aiTranslationStart()}</button
				>
			{/if}
		</div>
	</div>
</TranslationsEditorModalShell>
