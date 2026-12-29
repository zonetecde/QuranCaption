<script lang="ts">
	import { taskMessages } from '$lib/i18n/tasks';
	import { background } from '$lib/components/modals/background.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	const task = background();
	const origin = globalState.currentProject!;
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { reviewAfterTrim, type Navigation } from '../navigation.svelte';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { onDestroy, untrack } from 'svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { Project } from '$lib/classes/project/Project';

	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import VerseRangeSlider from '$lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		applyAdvancedTrimValidationSuccess,
		buildAdvancedTrimBatches,
		buildAdvancedTrimVerseCandidates,
		trackTrimSources,
		validateAdvancedTrimBatchResult,
		type AdvancedTrimVerseCandidate,
		type AdvancedTrimValidationSuccess
	} from '$lib/services/ai/AdvancedAITrimming';
	import { linkPublishedTrims, lookupTrims, trimIdentity } from '$lib/services/ai/trimCache';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import toast from 'svelte-5-french-toast';
	import AdvancedAITrimmingTab from './AdvancedAITrimmingTab.svelte';
	import TranslationsEditorModalShell from './shared/TranslationsEditorModalShell.svelte';

	let { close, edition, nav }: { nav?: Navigation; close: () => void; edition: Edition } = $props();
	const copy = $derived($LL.editor.manualAi);
	let apiRunning = $state(false);
	let preparing = $state(false);
	let applying = $state(false);
	let includeReviewed = $state(
		globalState.settings?.aiTranslationSettings.advancedAlsoAskReviewed ?? false
	);
	let candidates = $state<AdvancedTrimVerseCandidate[]>([]);
	let selectedStartIndex = $state(0);
	let selectedEndIndex = $state(0);
	let customBatchWords = $state(500);
	let error = $state('');
	const session = new ManualAiSession('community', 'translation_trim');
	const manualMode = $derived(session.method !== 'personal');
	const maxBatchWords = $derived(session.method === 'community' ? 500 : customBatchWords);
	let sourceProject: Project | null = null;

	let disposed = false;
	// Chaque candidat représente déjà une occurrence, y compris les reprises consécutives.
	const rangeVerses = $derived(
		candidates.map(({ verseKey, subtitles }) => ({ key: verseKey, surah: subtitles[0].surah }))
	);
	const selected = $derived(candidates.slice(selectedStartIndex, selectedEndIndex + 1));
	const batches = $derived(
		buildAdvancedTrimBatches(selected, '', 'none', -Infinity, Infinity, maxBatchWords)
	);

	$effect(() => {
		const project = origin;
		const reviewed = includeReviewed;
		untrack(() => {
			candidates = project ? buildAdvancedTrimVerseCandidates(edition, reviewed, project) : [];
			selectedStartIndex = 0;
			selectedEndIndex = Math.max(0, candidates.length - 1);
		});
	});

	/** Réinitialise les réponses lors d'un changement de méthode. @returns {void} */
	function resetMode(): void {
		session.cancel();
		error = '';
	}

	/** Ferme le modal en annulant toute réponse manuelle attendue. @returns {void} */
	function closeSafely(): void {
		if (task.active) {
			task.hide();
			return;
		}
		if (apiRunning || applying) return;
		session.cancel();
		close();
	}

	/** Prépare les lots puis applique les traductions après validation de toutes les réponses. @returns {Promise<void>} */
	async function preparePrompts(): Promise<void> {
		if (preparing || applying || !origin) return;
		sourceProject = origin;
		error = translationLock(sourceProject, [edition.name]);
		if (error) return;
		// Une occurrence devenue inéligible ne doit pas faire envoyer sa voisine à sa place.
		const ids = new Set(selected.map((verse) => verse.subtitles[0].id));
		const requested = buildAdvancedTrimVerseCandidates(
			edition,
			includeReviewed,
			sourceProject
		).filter((verse) => ids.has(verse.subtitles[0].id));
		if (requested.length !== selected.length) {
			error = copy.sourceChanged();
			return;
		}
		const runBatches = buildAdvancedTrimBatches(
			requested,
			'',
			'none',
			-Infinity,
			Infinity,
			maxBatchWords
		);
		if (!runBatches.length) {
			error = $LL.translations.noEligibleVerseBatch();
			return;
		}
		const community = session.method === 'community';
		const unchanged = trackTrimSources(sourceProject, edition, requested);
		/** @param {AdvancedTrimVerseCandidate[]} [verses] Lot à vérifier. @returns {void} */
		function assertCanApply(verses = requested): void {
			if (disposed || task.stopped || !sourceProject) throw new DOMException('', 'AbortError');
			const lock = translationLock(sourceProject, [edition.name]);
			if (lock) throw new Error(lock);
			if (!community && !unchanged(verses)) throw new Error(copy.sourceChanged());
		}
		error = '';
		if (
			!task.start({
				operation: 'translation_trim',
				project: origin,
				title:
					taskMessages($LL.editor).taskTrim() +
					'  ' +
					(edition.author || edition.title || edition.name),
				editions: [edition.name],
				session,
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
			preparing = true;
			const workflow = AnalyticsService.trackTranslationStarted({ mode: session.method });
			session.start();
			session.totalSteps = runBatches.length;
			try {
				const cached = community
					? await lookupTrims(edition, runBatches, session.signal)
					: new Map<number, AdvancedTrimValidationSuccess>();
				if (community) assertCanApply();
				const pending = cached.size
					? buildAdvancedTrimBatches(
							runBatches.flatMap((b) => b.verses).filter((v) => !cached.has(v.index)),
							'',
							'none',
							-Infinity,
							Infinity,
							maxBatchWords
						)
					: runBatches;
				session.totalSteps = pending.length;
				const validated = await session.requestAll(
					'translation_trim',
					pending.map((batch) => ({
						trims: community
							? batch.verses.map((v) => trimIdentity(edition, v)).filter((v) => v !== null)
							: undefined,
						request: { batch: batch.request },
						/**
						 * Vérifie la réponse avant d'autoriser son application au projet.
						 * @param {unknown} parsed Résultat extrait de la réponse.
						 * @param {(code: string) => void} [onIssue] Motif de rejet communautaire.
						 * @returns {AdvancedTrimValidationSuccess[]} Traductions validées pour le lot.
						 */
						validate: (parsed: unknown, onIssue?: (code: string) => void) => {
							assertCanApply(batch.verses);
							const validation = validateAdvancedTrimBatchResult(batch, parsed, edition, onIssue);
							if (community && validation.validVerses.length) return validation.validVerses;
							if (
								validation.errors.length ||
								validation.validVerses.length !== batch.verses.length
							) {
								throw new Error(validation.errors.join('\n') || copy.invalidJson());
							}
							return validation.validVerses;
						}
					})),
					cached.size > 0
				);
				if (community && validated.length)
					await linkPublishedTrims(edition, validated.flat(), session.signal);
				const all = [...cached.values(), ...validated.flat()].sort(
					(a, b) => a.candidate.index - b.candidate.index
				);
				await session.confirm(
					community
						? all.map(
								({ result }) =>
									result.verseKey + ' — ' + result.segments.map((s) => s.text).join(' / ')
							)
						: undefined
				);
				assertCanApply();
				// Seuls les résultats disponibles sont concernés si la réponse est partielle.
				const overwrite = community && !unchanged(all.map(({ candidate }) => candidate));
				if (overwrite) {
					if (
						!(await ModalManager.confirmModal(copy.trimConflict(), false, {
							confirm: copy.applyAiChanges()
						}))
					)
						throw new DOMException('', 'AbortError');
					assertCanApply();
				}
				session.finish();
				await applyTranslations(all, overwrite);
				AnalyticsService.trackTranslationUsage(workflow, 'completed', {
					item_count: all.length,
					completed_count: all.length
				});
			} catch (cause) {
				AnalyticsService.trackTranslationUsage(
					workflow,
					cause instanceof DOMException && cause.name === 'AbortError' ? 'canceled' : 'failed'
				);
				session.cancel();
				if (!disposed && !(cause instanceof DOMException && cause.name === 'AbortError')) {
					error = cause instanceof Error ? cause.message : copy.prepareError();
				}
			} finally {
				preparing = false;
			}
		} catch (cause) {
			task.error = String(cause);
			if (!task.active) throw cause;
		} finally {
			await task.finish(error, task.partial);
		}
	}

	/**
	 * Applique tous les lots validés dans l'historique existant.
	 * @param {AdvancedTrimValidationSuccess[]} results Traductions validées.
	 * @param {boolean} overwrite L’utilisateur a confirmé le remplacement des modifications.
	 * @returns {Promise<void>}
	 */
	async function applyTranslations(
		results: AdvancedTrimValidationSuccess[],
		overwrite: boolean
	): Promise<void> {
		if (!session.ready || applying) throw new DOMException('', 'AbortError');
		applying = true;
		try {
			const report = applyAdvancedTrimValidationSuccess(
				edition,
				results,
				sourceProject!,
				overwrite
			);
			if (report.erroredSegments) {
				task.partial = report.appliedSegments > 0;
				task.error = report.errors[0] || taskMessages($LL.editor).taskFailed();
			}
			if (!task.minimized) reviewAfterTrim(sourceProject!, edition, nav);
			if (!task.active) await ProjectService.saveAndIndex(sourceProject!, false);
			if (!task.minimized)
				toast.success($LL.translations.aiTrimmedSegments({ count: report.appliedSegments }));
			close();
		} finally {
			applying = false;
		}
	}

	onDestroy(() => {
		disposed = true;
		session.cancel();
	});
</script>

<TranslationsEditorModalShell
	close={closeSafely}
	title={$LL.editor.aiTranslationAssistant()}
	icon="auto_awesome"
	shellClass={manualMode
		? 'w-[720px] max-w-[94vw] max-h-[88vh]'
		: 'h-[84dvh] w-[1160px] max-w-[94vw]'}
	bodyClass="min-h-0 overflow-y-auto"
>
	{#snippet subtitle()}{edition.author || edition.title || edition.name}
		{edition.language}{/snippet}
	{#snippet afterHeader()}
		<AiAccessTabs {session} disabled={apiRunning || preparing || applying} onchange={resetMode} />
	{/snippet}
	{#if manualMode}
		<fieldset
			disabled={preparing || applying}
			class={preparing || session.ready ? 'hidden' : 'space-y-5 p-5 pb-0'}
		>
			{#if candidates.length === 1}<p class="text-sm text-secondary">
					{$LL.editor.eligibleVerses()} <bdi>{candidates[0].verseKey}</bdi>
				</p>{/if}
			{#if candidates.length > 1}
				<VerseRangeSlider
					verses={rangeVerses}
					totalItems={candidates.length}
					selectedItems={selected.length}
					bind:startIndex={selectedStartIndex}
					bind:endIndex={selectedEndIndex}
					title={$LL.tools.selectAyahRange()}
					totalLabel={$LL.editor.eligibleVerses()}
					selectionLabel={$LL.tools.selectAyahRangeHint()}
					showRangeLabel
				/>
			{/if}
			<label class="flex items-center gap-3 text-sm text-secondary">
				<input
					type="checkbox"
					bind:checked={includeReviewed}
					class="accent-[var(--accent-primary)]"
				/>
				{copy.includeReviewed()}
			</label>
			{#if session.method !== 'community'}
				<div class="space-y-2 rounded-xl border border-color bg-primary p-4">
					<label for="manual-ai-batch-size" class="flex justify-between text-sm text-primary">
						<span>{$LL.editor.maxWords()}</span><span>{maxBatchWords} {$LL.editor.words()}</span>
					</label>
					<input
						id="manual-ai-batch-size"
						type="range"
						min="100"
						max="1000"
						step="50"
						bind:value={customBatchWords}
						class="w-full accent-[var(--accent-primary)]"
					/>
					<p class="text-xs text-secondary">{$LL.editor.batches()}: {batches.length}</p>
				</div>
			{/if}
			{#if !batches.length}<p class="text-sm text-secondary">
					{session.method === 'community'
						? $LL.translations.noEligibleVersesTitle()
						: $LL.translations.noEligibleVerseBatch()}
				</p>{/if}
			<button
				type="button"
				class="btn-accent w-full px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
				disabled={session.needsConsent || !batches.length || preparing}
				onclick={preparePrompts}
				>{session.method === 'community' ? copy.send() : copy.prepare()}</button
			>
		</fieldset>
		<ManualAiWorkflow {session} progress={session.progress} parallel />
		{#if error}<p role="alert" class="px-5 pb-4 text-sm text-red-400">{error}</p>{/if}
	{:else}
		<div class="p-5 max-sm:p-3">
			<AdvancedAITrimmingTab
				{origin}
				{edition}
				{nav}
				bind:includeReviewed
				bind:isRunning={apiRunning}
			/>
		</div>
	{/if}
</TranslationsEditorModalShell>
