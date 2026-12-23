<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { reviewAfterTrim, type Navigation } from '../navigation.svelte';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { onDestroy, untrack } from 'svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { Project } from '$lib/classes/project/Project';
	import type { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import VerseRangeSlider from '$lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte';
	import { buildVerseRangeSliderOptions } from '$lib/components/projectEditor/tabs/export/VerseRangeSlider';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		applyAdvancedTrimValidationSuccess,
		buildAdvancedTrimBatches,
		buildAdvancedTrimVerseCandidates,
		validateAdvancedTrimBatchResult,
		type AdvancedTrimVerseCandidate,
		type AdvancedTrimValidationSuccess
	} from '$lib/services/ai/AdvancedAITrimming';
	import { lookupTrims, trimIdentity, confirmTrims } from '$lib/services/ai/trimCache';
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
	const session = new ManualAiSession('community');
	const manualMode = $derived(session.method !== 'personal');
	const maxBatchWords = $derived(session.method === 'community' ? 500 : customBatchWords);
	let sourceProject: Project | null = null;
	let sourceSnapshot = '';
	let sourceSubtitles: SubtitleClip[] = [];
	let disposed = false;
	// Les horaires peuvent se chevaucher : le slider et les lots suivent les mêmes versets.
	const rangeVerses = $derived(
		buildVerseRangeSliderOptions(candidates).map(({ key, surah }) => ({ key, surah }))
	);
	const selectedVerseKeys = $derived(
		new Set(rangeVerses.slice(selectedStartIndex, selectedEndIndex + 1).map((verse) => verse.key))
	);
	const batches = $derived(
		buildAdvancedTrimBatches(
			candidates.filter((candidate) => selectedVerseKeys.has(candidate.verseKey)),
			'',
			'none',
			-Infinity,
			Infinity,
			maxBatchWords
		)
	);

	$effect(() => {
		const project = globalState.currentProject;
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
		if (apiRunning || applying) return;
		session.cancel();
		close();
	}

	/**
	 * Capture les données utiles sans inclure les états de lecture et de vérification automatique.
	 * @param {AdvancedTrimVerseCandidate[]} verses Versets de l'édition choisie.
	 * @returns {string} Empreinte des textes, bornes et traductions.
	 */
	function snapshot(verses: AdvancedTrimVerseCandidate[]): string {
		return JSON.stringify(
			verses.map((verse) => [
				verse.verseKey,
				verse.sourceTranslation,
				verse.partialRecitation,
				verse.subtitles.map((subtitle) => [
					subtitle.id,
					subtitle.startTime,
					subtitle.endTime,
					subtitle.startWordIndex,
					subtitle.endWordIndex,
					subtitle.text,
					subtitle.wbwTranslation,
					subtitle.translations[edition.name]?.toJSON()
				])
			])
		);
	}

	/** Vérifie que les réponses concernent toujours les mêmes sous-titres. @returns {void} */
	function assertSourceUnchanged(): void {
		const lock = sourceProject && translationLock(sourceProject, [edition.name]);
		if (lock) throw new Error(lock);
		if (
			globalState.currentProject !== sourceProject ||
			!sourceProject ||
			sourceSnapshot !==
				snapshot(buildAdvancedTrimVerseCandidates(edition, includeReviewed, sourceProject)) ||
			sourceSubtitles.some((subtitle) => !globalState.getSubtitleClips.includes(subtitle))
		) {
			throw new Error(copy.sourceChanged());
		}
	}

	/** Prépare les lots puis applique les traductions après validation de toutes les réponses. @returns {Promise<void>} */
	async function preparePrompts(): Promise<void> {
		if (preparing || applying || !globalState.currentProject) return;
		sourceProject = globalState.currentProject;
		error = translationLock(sourceProject, [edition.name]);
		if (error) return;
		candidates = buildAdvancedTrimVerseCandidates(edition, includeReviewed, sourceProject);
		const runBatches = [...batches];
		if (!runBatches.length) {
			error = $LL.translations.noEligibleVerseBatch();
			return;
		}
		sourceSnapshot = snapshot(candidates);
		sourceSubtitles = candidates.flatMap((candidate) => candidate.subtitles);
		error = '';
		preparing = true;
		const workflow = AnalyticsService.trackTranslationStarted({ mode: session.method });
		session.start();
		session.totalSteps = runBatches.length;
		try {
			const community = session.method === 'community';
			const cached = community
				? await lookupTrims(edition, runBatches, session.signal)
				: new Map<number, AdvancedTrimValidationSuccess>();
			assertSourceUnchanged();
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
					 * @returns {AdvancedTrimValidationSuccess[]} Traductions validées pour le lot.
					 */
					validate: (parsed: unknown) => {
						assertSourceUnchanged();
						const validation = validateAdvancedTrimBatchResult(batch, parsed);
						if (validation.errors.length || validation.validVerses.length !== batch.verses.length) {
							throw new Error(validation.errors.join('\n') || copy.invalidJson());
						}
						return validation.validVerses;
					}
				}))
			);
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
			assertSourceUnchanged();
			session.finish();
			await applyTranslations(all);
			AnalyticsService.trackTranslationUsage(workflow, 'completed', {
				item_count: all.length,
				completed_count: all.length
			});
			if (community)
				await Promise.all(
					validated.map((verses, i) => confirmTrims(edition, session.jobs[i], verses))
				);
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
	}

	/**
	 * Applique tous les lots validés dans l'historique existant.
	 * @param {AdvancedTrimValidationSuccess[]} results Traductions validées.
	 * @returns {Promise<void>}
	 */
	async function applyTranslations(results: AdvancedTrimValidationSuccess[]): Promise<void> {
		if (!session.ready || applying) throw new DOMException('', 'AbortError');
		applying = true;
		try {
			assertSourceUnchanged();
			const report = applyAdvancedTrimValidationSuccess(edition, results, sourceProject!);
			reviewAfterTrim(sourceProject!, edition, nav);
			await ProjectService.saveAndIndex(sourceProject!, false);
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
					selectedItems={selectedVerseKeys.size}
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
			<AdvancedAITrimmingTab {edition} {nav} bind:includeReviewed bind:isRunning={apiRunning} />
		</div>
	{/if}
</TranslationsEditorModalShell>
