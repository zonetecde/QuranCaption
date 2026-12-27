<script lang="ts">
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import AiBatchSummary from '$lib/components/ai/AiBatchSummary.svelte';
	import { onDestroy, untrack } from 'svelte';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { getSpeechTrack } from '$lib/editor/subtitles/speech';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		rearrangeProjectSubtitles,
		type SubtitleRearrangementPlan
	} from '$lib/services/subtitles/SubtitleRearrangementService';
	import TranslationsEditorModalShell from '$lib/components/projectEditor/tabs/translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';

	let { close }: { close: () => void } = $props();
	const project = untrack(() => globalState.currentProject!);
	$effect(() => {
		if (!task.active && !task.minimized && globalState.currentProject !== project) dismiss();
	});
	const manualSession = new ManualAiSession('community', 'rearrange_subtitle_words');
	const manualMode = $derived(manualSession.method !== 'personal');
	const manualCopy = $derived($LL.editor.manualAi);
	let maxWords = $state(untrack(() => globalState.settings!.speechToTextSettings.maxWords));
	let maxDuration = $state(untrack(() => globalState.settings!.speechToTextSettings.maxDuration));
	let additionalPreferences = $state('');
	let busy = $state(false);
	let progress = $state(0);
	let errorMessage = $state('');
	let plan = $state<SubtitleRearrangementPlan | null>(null);
	const previewSides = ['before', 'after'] as const;
	const controller = new AbortController();
	const copy = $derived($LL.editor.speechToText);
	const subtitles = $derived(
		getSpeechTrack(project)
			.clips.filter((clip): clip is SpeechClip => clip instanceof SpeechClip)
			.sort((a, b) => a.startTime - b.startTime)
	);
	const hasTextAiKey = $derived(
		Boolean(globalState.settings?.aiTranslationSettings.openAiApiKey.trim())
	);

	const inputClass =
		'w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary';
	onDestroy(() => {
		controller.abort();
		manualSession.cancel();
	});

	/**
	 * Ferme le modal et empêche toute application tardive d'un résultat.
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
	 * Prépare le découpage pour validation sans changer les sous-titres du projet.
	 * @returns {Promise<void>}
	 */
	async function rearrange(): Promise<void> {
		if (busy) return;
		if (
			!task.start({
				operation: 'rearrange_subtitle_words',
				project,
				title: copy.rearrangeTitle(),
				session: manualSession,
				stop: () => controller.abort()
			})
		)
			return;
		busy = true;
		progress = 0;
		errorMessage = '';
		plan = null;
		if (manualMode) manualSession.start();
		try {
			const result = await rearrangeProjectSubtitles(
				project,
				{ ...globalState.settings!.aiTranslationSettings },
				{ maxWords, maxDuration, additionalPreferences },
				controller.signal,
				(value) => {
					progress = Math.round(value * 100);
				},
				manualMode ? manualSession : undefined
			);

			if (!controller.signal.aborted) {
				plan = result;
				if (manualMode) manualSession.finish();
			}
		} catch (error) {
			if (manualMode) manualSession.cancel();
			if (!controller.signal.aborted)
				errorMessage = error instanceof Error ? error.message : copy.rearrangeProviderError();
		} finally {
			busy = false;
			if (task.active && !errorMessage && !task.stopped && plan) task.waiting = true;
			else await task.finish(errorMessage);
		}
	}

	/**
	 * Applique toutes les propositions validées puis ferme la fenêtre.
	 * @returns {void}
	 */
	function apply(): void {
		if (!plan || busy) return;
		errorMessage = '';
		try {
			plan.apply();
			globalState.updateVideoPreviewUI();
			dismiss();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : copy.rearrangeSourceChanged();
		}
	}

	/**
	 * Ouvre les réglages existants du fournisseur d'IA textuelle.
	 * @returns {void}
	 */
	function openTextAiSettings(): void {
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.settingsTab = SettingsTab.AI_KEY;
		globalState.uiState.isSettingsOpen = true;
		dismiss();
	}

	/** Invalide le découpage lorsque ses préférences ou son mode changent. @returns {void} */
	function resetResults(): void {
		plan = null;
		errorMessage = '';
		manualSession.cancel();
	}
</script>

<div role="dialog" tabindex="-1" aria-modal="true" aria-label={copy.rearrangeTitle()}>
	<TranslationsEditorModalShell
		close={dismiss}
		title={copy.rearrangeTitle()}
		icon="reorder"
		speechWorkspace
	>
		{#snippet subtitle()}{copy.rearrangeDescription()}{/snippet}
		{#snippet afterHeader()}<AiAccessTabs
				session={manualSession}
				disabled={busy}
				onchange={resetResults}
			/>{/snippet}
		<section class="flex min-h-0 flex-col border-b border-color md:border-b-0 md:border-e">
			{#if manualMode && plan}<ManualAiWorkflow session={manualSession} {progress} />{/if}
			{#if manualMode && !plan}
				<div class="min-h-0 overflow-y-auto">
					<ManualAiWorkflow session={manualSession} {progress} />
				</div>
			{:else if plan}
				<div class="border-b border-color px-5 py-4">
					<h3 class="text-sm font-semibold text-primary">
						{$LL.editor.referenceDetection.preview()}
					</h3>
					<p class="mt-1 text-xs text-secondary">{copy.rearrangePreviewDescription()}</p>
				</div>
				{#if !plan.before.length && !plan.after.length}
					<p role="status" class="p-5 text-sm text-secondary">{copy.rearrangeNoChanges()}</p>
				{:else}
					<div class="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto sm:grid-cols-2">
						{#each previewSides as side (side)}
							<section
								class="p-4 {side === 'before'
									? 'border-b border-color sm:border-b-0 sm:border-e'
									: 'bg-accent/20'}"
							>
								<h4
									class="mb-3 text-xs font-semibold {side === 'after'
										? 'text-accent'
										: 'text-secondary'}"
								>
									{$LL.editor.referenceDetection[side]()} ({plan[side].length})
								</h4>
								<ol class="space-y-3">
									{#each plan[side] as subtitle (subtitle.id)}
										<li class="space-y-2 rounded-xl border border-color bg-primary p-3">
											<p class="monospaced text-xs text-thirdly">
												{new Duration(subtitle.startTime).getFormattedTime(false, true)} – {new Duration(
													subtitle.endTime
												).getFormattedTime(false, true)}
											</p>
											<p
												dir="auto"
												class="whitespace-pre-wrap break-words text-sm leading-relaxed {side ===
												'after'
													? 'text-primary'
													: 'text-secondary'}"
											>
												{subtitle.text}
											</p>
										</li>
									{/each}
								</ol>
							</section>
						{/each}
					</div>
				{/if}
			{:else}
				<h3
					class="flex shrink-0 items-center justify-between border-b border-color px-5 py-3 text-sm font-semibold text-primary"
				>
					{$LL.editor.transcriptSegments()} <span class="text-secondary">{subtitles.length}</span>
				</h3>
				{#if !subtitles.length}
					<div
						class="grid flex-1 place-content-center justify-items-center gap-3 px-5 py-8 text-secondary"
					>
						<span class="material-icons text-accent-primary" aria-hidden="true">subtitles</span>
						<p class="text-sm">{$LL.editor.noSubtitlesInTimeline()}</p>
					</div>
				{:else}
					<ol class="min-h-40 space-y-3 overflow-y-auto p-4 md:min-h-0">
						{#each subtitles as subtitle, index (subtitle.id)}
							<li class="space-y-2 rounded-lg border border-color bg-primary p-3">
								<div class="flex items-center justify-between gap-3 text-xs text-thirdly">
									<span>{index + 1}</span>
									<span class="monospaced"
										>{new Duration(subtitle.startTime).getFormattedTime(false, true)} – {new Duration(
											subtitle.endTime
										).getFormattedTime(false, true)}</span
									>
								</div>
								<p
									dir="auto"
									class="whitespace-pre-wrap break-words text-sm leading-relaxed text-primary"
								>
									{subtitle.text}
								</p>
							</li>
						{/each}
					</ol>
				{/if}
			{/if}
		</section>
		<section class="space-y-5 overflow-y-auto p-5">
			{#if manualSession.method !== 'community'}
				<AiBatchSummary {subtitles} feature="rearrangement" />
			{/if}
			<fieldset disabled={busy} oninput={resetResults} class="space-y-5 disabled:opacity-60">
				<h3 class="text-sm font-semibold text-primary">{copy.preferences()}</h3>
				<label class="block space-y-1 text-sm text-secondary">
					<span>{$LL.editor.maxWordsPerSegment()}</span>
					<input type="number" min="1" max="50" step="1" bind:value={maxWords} class={inputClass} />
				</label>
				<label class="block space-y-1 text-sm text-secondary">
					<span>{copy.maxDuration()}</span>
					<input
						type="number"
						min="1"
						max="30"
						step="0.5"
						bind:value={maxDuration}
						class={inputClass}
					/>
				</label>
				<label class="block space-y-1 text-sm text-secondary">
					<span>{copy.additionalPreferences()}</span>
					<textarea
						rows="4"
						bind:value={additionalPreferences}
						class={inputClass}
						placeholder={copy.additionalPreferencesHint()}
					></textarea>
				</label>
				{#if !manualMode}<button
						type="button"
						onclick={openTextAiSettings}
						class="cursor-pointer text-sm text-accent underline">{copy.textAiSettings()}</button
					>{/if}
				{#if !manualMode && !hasTextAiKey}<p class="text-xs text-thirdly">
						{copy.rearrangeKeyRequired()}
					</p>{/if}
			</fieldset>
			<p class="text-xs text-thirdly">{copy.rearrangeNotice()}</p>
			{#if plan}
				<button
					type="button"
					onclick={apply}
					disabled={busy}
					class="btn-accent w-full px-3 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
					>{copy.rearrangeApplyAll()}</button
				>
			{/if}
			{#if !manualMode || !plan}
				<button
					type="button"
					disabled={busy ||
						manualSession.needsConsent ||
						(!manualMode && !hasTextAiKey) ||
						!subtitles.length}
					onclick={rearrange}
					class="{plan
						? 'btn'
						: 'btn-accent'} w-full px-3 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
				>
					{manualMode
						? manualSession.method === 'community'
							? manualCopy.send()
							: manualCopy.prepare()
						: copy.rearrangeAction()}
				</button>
			{/if}
			{#if busy && !manualMode}
				<p role="status" class="text-sm text-secondary">{copy.rearranging()} ({progress}%)</p>
				<p class="text-xs text-thirdly">{copy.cancelHint()}</p>
				<button
					type="button"
					onclick={dismiss}
					class="w-full cursor-pointer rounded-lg border border-color px-3 py-2 text-sm text-primary"
					>{$LL.common.cancel()}</button
				>
			{/if}
			{#if plan?.skipped}<p class="text-sm text-amber-400">
					{copy.rearrangeSkipped()} ({plan.skipped})
				</p>{/if}
			{#if errorMessage}<p role="alert" class="text-sm text-red-400">{errorMessage}</p>{/if}
		</section>
	</TranslationsEditorModalShell>
</div>
