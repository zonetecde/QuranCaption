<script lang="ts">
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import AiBatchSummary from '$lib/components/ai/AiBatchSummary.svelte';
	import { onDestroy, untrack } from 'svelte';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { getSpeechTrack } from '$lib/editor/subtitles/speech';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		detectProjectReferences,
		applyReferenceAnnotations,
		type ReferenceDetectionPlan
	} from '$lib/services/speech/ReferenceDetectionService';
	import TranslationsEditorModalShell from '$lib/components/projectEditor/tabs/translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';

	let { close }: { close: () => void } = $props();
	const project = untrack(() => globalState.currentProject!);
	$effect(() => {
		if (!task.active && !task.minimized && globalState.currentProject !== project) dismiss();
	});
	const manualSession = new ManualAiSession('community', 'detect_subtitle_references');
	const manualMode = $derived(manualSession.method !== 'personal');
	const manualCopy = $derived($LL.editor.manualAi);
	const controller = new AbortController();
	let detectQuran = $state(true);
	let detectCitations = $state(true);
	let additionalPreferences = $state('');
	let busy = $state(false);
	let progress = $state(0);
	let errorMessage = $state('');
	let appliedCount = $state<number | null>(null);
	let plan = $state<ReferenceDetectionPlan | null>(null);
	let selectedIds = $state<number[]>([]);
	const copy = $derived($LL.editor.referenceDetection);
	const speechCopy = $derived($LL.editor.speechToText);
	const hasKey = $derived(Boolean(globalState.settings?.aiTranslationSettings.openAiApiKey.trim()));
	const proposals = $derived(
		plan?.proposals.filter(
			(proposal) => proposal.kind !== 'none' && proposal.status !== 'rejected'
		) ?? []
	);
	const confirmedIds = $derived(
		proposals.filter((proposal) => proposal.status === 'confirmed').map((proposal) => proposal.id)
	);
	const subtitles = $derived(
		getSpeechTrack(project).clips.filter((clip): clip is SpeechClip => clip instanceof SpeechClip)
	);
	const inputClass =
		'w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary';
	onDestroy(() => {
		controller.abort();
		manualSession.cancel();
	});

	/**
	 * Ferme le modal et empêche les résultats d'une requête tardive.
	 * @returns {void}
	 */
	function dismiss(): void {
		if (task.active && !task.waiting) {
			task.hide();
			return;
		}
		controller.abort();
		manualSession.cancel();
		close();
	}

	/**
	 * Invalide l'aperçu quand les préférences changent.
	 * @returns {void}
	 */
	function resetResults(): void {
		manualSession.cancel();
		plan = null;
		selectedIds = [];
		appliedCount = null;
		errorMessage = '';
	}

	/**
	 * Produit des propositions sans modifier le projet.
	 * @returns {Promise<void>}
	 */
	async function detect(): Promise<void> {
		if (busy) return;
		resetResults();
		if (
			!task.start({
				operation: 'detect_subtitle_references',
				project,
				title: copy.title(),
				session: manualSession,
				stop: () => controller.abort()
			})
		)
			return;
		busy = true;
		progress = 0;
		if (manualMode) manualSession.start();
		try {
			const result = await detectProjectReferences(
				project,
				{ ...globalState.settings!.aiTranslationSettings },
				{ detectQuran, detectCitations, additionalPreferences },
				controller.signal,
				(value) => {
					progress = Math.round(value * 100);
				},
				manualMode ? manualSession : undefined
			);

			if (controller.signal.aborted) return;
			plan = result;
			if (manualMode) manualSession.finish();
			selectedIds = confirmedIds;
		} catch (error) {
			if (manualMode) manualSession.cancel();
			if (!controller.signal.aborted)
				errorMessage = error instanceof Error ? error.message : copy.requestError();
		} finally {
			busy = false;
			if (task.active && !errorMessage && !task.stopped && plan) task.waiting = true;
			else await task.finish(errorMessage);
		}
	}

	/**
	 * Applique uniquement les propositions choisies dans l'aperçu.
	 * @param {number[]} ids Propositions sélectionnées ou totalité des annotations confirmées.
	 * @returns {void}
	 */
	function apply(ids: number[]): void {
		if (!plan || busy || !ids.length) return;
		errorMessage = '';
		try {
			appliedCount = applyReferenceAnnotations(project, plan, ids);
			globalState.updateVideoPreviewUI();
			plan = null;
			selectedIds = [];
			dismiss();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : copy.sourceChanged();
		}
	}

	/**
	 * Ouvre les réglages existants du fournisseur Text AI.
	 * @returns {void}
	 */
	function openSettings(): void {
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.settingsTab = SettingsTab.AI_KEY;
		globalState.uiState.isSettingsOpen = true;
		dismiss();
	}
</script>

<div role="dialog" tabindex="-1" aria-modal="true" aria-label={copy.title()}>
	<TranslationsEditorModalShell
		close={dismiss}
		title={copy.title()}
		icon="format_quote"
		speechWorkspace
	>
		{#snippet subtitle()}{copy.description()}{/snippet}
		{#snippet afterHeader()}<AiAccessTabs
				session={manualSession}
				disabled={busy}
				onchange={resetResults}
			/>{/snippet}
		<section
			class="min-h-0 space-y-4 overflow-y-auto border-b border-color p-5 md:border-b-0 md:border-e"
		>
			{#if manualMode && plan}<ManualAiWorkflow session={manualSession} {progress} />{/if}
			{#if manualMode && !plan}
				<div class="min-h-0 overflow-y-auto">
					<ManualAiWorkflow session={manualSession} {progress} />
				</div>
			{:else if plan}
				<h3 class="text-sm font-semibold text-primary">
					{copy.proposals()} ({proposals.length})
				</h3>
				{#if !proposals.length}<p role="status" class="text-sm text-secondary">
						{copy.noResults()}
					</p>{/if}
				<ol class="space-y-3">
					{#each proposals as proposal (proposal.id)}
						<li class="space-y-2 rounded-lg border border-color bg-primary p-3">
							<label class="flex items-start gap-3 text-sm text-primary">
								<input
									type="checkbox"
									value={proposal.id}
									bind:group={selectedIds}
									disabled={proposal.status !== 'confirmed'}
									aria-label={`${copy.selectProposal()} ${proposal.id + 1}`}
									class="mt-1"
								/>
								<span class="min-w-0 flex-1 space-y-2">
									<span
										class="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary"
									>
										<span>{proposal.kind === 'citation' ? copy.citations() : copy.quran()}</span>
										<span class="rounded-full bg-secondary px-2 py-1"
											>{copy[proposal.status]()}</span
										>
									</span>
									<span dir="auto" class="block whitespace-pre-wrap break-words leading-relaxed"
										>{proposal.source}</span
									>
									{#if proposal.reference}<span class="monospaced block text-xs text-accent"
											>{proposal.reference.surah}:{proposal.reference.verse}:{proposal.reference
												.startWord}-{proposal.reference.endWord}</span
										>{/if}
									{#if proposal.canonical}<span dir="auto" class="block text-sm text-secondary"
											>{proposal.canonical}</span
										>{/if}
								</span>
							</label>
							<p dir="auto" class="text-xs text-thirdly">{proposal.reason}</p>
						</li>
					{/each}
				</ol>
				{#if plan.skipped}<p class="text-xs text-amber-400">
						{copy.skipped()} ({plan.skipped})
					</p>{/if}
			{:else}
				<div class="grid min-h-full content-center justify-items-center gap-4 py-6 text-center">
					<span
						class="material-icons rounded-full bg-accent p-4 text-accent-primary"
						aria-hidden="true">format_quote</span
					>
					<h3 class="text-lg font-semibold text-primary">
						{$LL.editor.transcriptSegments()} ({subtitles.length})
					</h3>
					<p class="max-w-md text-sm leading-relaxed text-secondary">
						{subtitles.length ? copy.notice() : $LL.editor.noSubtitlesInTimeline()}
					</p>
				</div>
			{/if}
		</section>
		<section class="space-y-5 overflow-y-auto p-5">
			{#if manualSession.method !== 'community'}
				<AiBatchSummary {subtitles} feature="references" />
			{/if}
			<fieldset disabled={busy} class="space-y-4 disabled:opacity-60">
				<label class="flex items-center gap-2 text-sm text-primary"
					><input
						type="checkbox"
						bind:checked={detectQuran}
						onchange={resetResults}
					/>{copy.quran()}</label
				>
				<label class="flex items-center gap-2 text-sm text-primary"
					><input
						type="checkbox"
						bind:checked={detectCitations}
						onchange={resetResults}
					/>{copy.citations()}</label
				>
				<label class="block space-y-1 text-sm text-secondary"
					><span>{speechCopy.additionalPreferences()}</span><textarea
						rows="4"
						bind:value={additionalPreferences}
						oninput={resetResults}
						class={inputClass}
					></textarea></label
				>
				{#if !manualMode}<button
						type="button"
						onclick={openSettings}
						class="cursor-pointer text-sm text-accent underline"
						>{speechCopy.textAiSettings()}</button
					>{/if}
			</fieldset>
			{#if plan || manualMode || !subtitles.length}<p class="text-xs text-thirdly">
					{copy.notice()}
				</p>{/if}
			<p class="text-xs text-thirdly">{copy.preserved()}</p>
			{#if !manualMode && !hasKey}<p class="text-xs text-amber-400">{copy.keyRequired()}</p>{/if}
			{#if plan}<button
					type="button"
					onclick={() => apply(selectedIds)}
					disabled={busy || !selectedIds.length}
					class="btn-accent w-full px-3 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
					>{copy.apply()} ({selectedIds.length})</button
				>{/if}
			{#if plan}<button
					type="button"
					onclick={() => apply(confirmedIds)}
					disabled={busy || !confirmedIds.length}
					class="btn-accent w-full px-3 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
					>{copy.applyAll()} ({confirmedIds.length})</button
				>{/if}
			{#if !manualMode || !plan}
				<button
					type="button"
					onclick={detect}
					disabled={busy ||
						manualSession.needsConsent ||
						(!manualMode && !hasKey) ||
						!subtitles.length ||
						(!detectQuran && !detectCitations)}
					class="{plan
						? 'btn'
						: 'btn-accent'} w-full px-3 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
					>{manualMode
						? manualSession.method === 'community'
							? manualCopy.send()
							: manualCopy.prepare()
						: copy.start()}</button
				>
			{/if}
			{#if busy && !manualMode}
				<p role="status" class="text-sm text-secondary">{copy.analyzing()} ({progress}%)</p>
				<p class="text-xs text-thirdly">{speechCopy.cancelHint()}</p>
				<button
					type="button"
					onclick={dismiss}
					class="w-full cursor-pointer rounded-lg border border-color px-3 py-2 text-sm text-primary"
					>{$LL.common.cancel()}</button
				>
			{/if}
			{#if appliedCount !== null}<p role="status" class="text-sm text-secondary">
					{copy.complete()} ({appliedCount})
				</p>{/if}
			{#if errorMessage}<p role="alert" class="text-sm text-red-400">{errorMessage}</p>{/if}
		</section>
	</TranslationsEditorModalShell>
</div>
