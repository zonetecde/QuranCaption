<script lang="ts">
	import { onMount } from 'svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import type Exportation from '$lib/classes/export/Exportation.svelte';
	import ContextMenu from '../shared/ContextMenu.svelte';
	import MenuItem from '../shared/MenuItem.svelte';
	import { labels as monitor } from '../export/monitor';
	import PromptCard from '../shared/PromptCard.svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { DAY } from '$lib/services/app/SupportPromptService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	import {
		createPrivateReflectionNote,
		getCuratedReflections,
		getReflectionSubmissionScopes,
		hasReflectionSubmissionScopes,
		parsePendingQuranReflection,
		publishReflectionNote,
		type QuranReflectionContext,
		type PendingQuranReflection,
		type QuranReflectionPreview,
		type ReflectionSubmissionMode
	} from '$lib/services/quran/QuranReflectionService';

	type ReflectionMode = ReflectionSubmissionMode;
	type ReflectionStage = 'composer' | 'auth' | 'success';
	type ReflectionSelectionMode = 'whole' | 'range' | 'single';
	type ReflectionCopy = Record<string, (args?: Record<string, string | number>) => string>;

	let {
		job,
		writing,
		write,
		close,
		seen
	}: {
		job: Exportation;
		writing: boolean;
		write: () => void;
		close: () => void;
		seen: () => void;
	} = $props();
	const PENDING_REFLECTION_KEY = $derived('v4/reflection/' + job.exportId);
	let menu = $state<ContextMenu>()!;
	let showExamples = $state(false);
	let ready = $state(false);
	let context = $state<QuranReflectionContext | null>(null);
	let selectedSurahNumber = $state(0);
	let selectedSpanIndex = $state(0);
	let selectedFrom = $state(1);
	let selectedTo = $state(1);
	let selectionMode = $state<ReflectionSelectionMode>('range');
	let stage = $state<ReflectionStage>('composer');
	let draft = $state('');
	let pendingAction = $state<ReflectionMode | null>(null);
	let pendingNoteId = $state<string | null>(null);
	let examples = $state<QuranReflectionPreview[]>([]);
	let examplesLoading = $state(false);
	let examplesFailed = $state(false);
	let isSubmitting = $state(false);
	let submitFailed = $state(false);
	let successMode = $state<ReflectionMode | null>(null);
	let successUrl = $state<string | null>(null);
	let copy = $derived($LL.export as unknown as ReflectionCopy);
	let selectedSurah = $derived(context?.surahs.find((item) => item.surah === selectedSurahNumber));
	let selectedSpan = $derived(selectedSurah?.ranges[selectedSpanIndex]);
	let selectedSurahName = $derived(
		Quran.surahs.find((surah) => surah.id === selectedSurahNumber)?.name ?? selectedSurahNumber
	);
	let selectedSurahVerseCount = $derived(Quran.getVerseCount(selectedSurahNumber) || 1);
	let reflectionPlaceholder = $derived(
		selectionMode === 'whole'
			? copy.reflectionWholePlaceholder({ surah: selectedSurahName })
			: selectionMode === 'single'
				? copy.reflectionSinglePlaceholder({
						surah: selectedSurahName,
						verse: selectedFrom
					})
				: copy.reflectionRangePlaceholder({
						surah: selectedSurahName,
						from: selectedFrom,
						to: selectedTo
					})
	);

	/** Construit les seules propriétés analytiques non personnelles de la sélection. */
	function analyticsProperties(mode?: ReflectionMode): Record<string, string | number | boolean> {
		return {
			surah: selectedSurahNumber,
			selected_verse_count: selectedTo - selectedFrom + 1,
			whole_surah: selectionMode === 'whole',
			multi_surah_export: Boolean(context?.multiSurah),
			...(mode ? { mode } : {})
		};
	}

	/** Initialise la sélection avec le premier passage valide du contexte. */
	function openPrompt(nextContext: QuranReflectionContext): void {
		context = nextContext;
		selectedSurahNumber = nextContext.surahs[0].surah;
		selectedSpanIndex = 0;
		selectionMode = nextContext.surahs[0].wholeSurah
			? 'whole'
			: nextContext.surahs[0].ranges[0].from === nextContext.surahs[0].ranges[0].to
				? 'single'
				: 'range';
		selectedFrom = selectionMode === 'whole' ? 1 : nextContext.surahs[0].ranges[0].from;
		selectedTo =
			selectionMode === 'whole'
				? Quran.getVerseCount(selectedSurahNumber)
				: nextContext.surahs[0].ranges[0].to;
		stage = 'composer';
		draft = '';
		pendingAction = null;
		pendingNoteId = null;
		successUrl = null;
		submitFailed = false;
		examplesFailed = false;
	}
	/** Ferme l'invitation sans supprimer le texte. @param {boolean} disable Désactivation durable. @returns {void} */
	function dismissPrompt(disable = false) {
		if (isSubmitting) return;
		if (!writing && globalState.settings) {
			const ui = globalState.settings.persistentUiState;
			if (disable) ui.hideReflectionPromptAfterExport = true;
			else ui.reflectionUntil = Date.now() + 7 * DAY;
			void Settings.save().catch(console.error);
		}
		AnalyticsService.track('reflection_prompt_dismissed', analyticsProperties());
		close();
	}
	/** Sélectionne une sourate exportée sans modifier le brouillon. */
	function selectSurah(surah: number): void {
		const item = context?.surahs.find((candidate) => candidate.surah === surah);
		if (!item) return;
		if (!item.wholeSurah && selectionMode === 'whole') selectionMode = 'range';
		selectedSurahNumber = surah;
		selectedSpanIndex = 0;
		selectedFrom = selectionMode === 'whole' ? 1 : item.ranges[0].from;
		selectedTo =
			selectionMode === 'whole'
				? Quran.getVerseCount(surah)
				: selectionMode === 'single'
					? selectedFrom
					: item.ranges[0].to;
		trackRangeChange();
	}

	/** Bascule entre la sourate entière et une plage de versets. */
	function selectReflectionMode(mode: ReflectionSelectionMode): void {
		selectionMode = mode;
		selectedFrom = mode === 'whole' ? 1 : (selectedSpan?.from ?? 1);
		selectedTo =
			mode === 'whole'
				? selectedSurahVerseCount
				: mode === 'single'
					? selectedFrom
					: (selectedSpan?.to ?? 1);
		trackRangeChange();
	}

	/**
	 * Sélectionne une seule ayah et maintient une plage composée de ce verset uniquement.
	 * @param {number} value Numéro de l'ayah sélectionnée.
	 * @returns {void}
	 */
	function selectSingleVerse(value: number): void {
		selectedFrom = value;
		selectedTo = value;
		trackRangeChange();
	}

	/** Ajuste la première ayah tout en maintenant une plage valide. */
	function selectFrom(value: number): void {
		selectedFrom = value;
		if (selectedTo < value) selectedTo = value;
		trackRangeChange();
	}

	/** Ajuste la dernière ayah tout en maintenant une plage valide. */
	function selectTo(value: number): void {
		selectedTo = value;
		if (selectedFrom > value) selectedFrom = value;
		trackRangeChange();
	}

	/** Enregistre un changement de plage sans inclure le texte du brouillon. */
	function trackRangeChange(): void {
		pendingNoteId = null;
		AnalyticsService.track('reflection_range_changed', analyticsProperties());
		persistPending();
	}

	/**
	 * Ouvre une réflexion complète sur QuranReflect sans exposer son contenu aux analytics.
	 * @param {QuranReflectionPreview} example Réflexion sélectionnée.
	 * @returns {void}
	 */
	function openReflectionExample(example: QuranReflectionPreview): void {
		if (!example.url) return;
		AnalyticsService.track('reflection_example_opened', analyticsProperties());
		void openUrl(example.url);
	}

	/** Persiste la sélection et le brouillon nécessaires à un retour OAuth. */
	function persistPending(): void {
		if (!context) return;
		if (!draft && !pendingNoteId) {
			localStorage.removeItem(PENDING_REFLECTION_KEY);
			return;
		}
		const pending: PendingQuranReflection = {
			context,
			surah: selectedSurahNumber,
			spanIndex: selectedSpanIndex,
			from: selectedFrom,
			to: selectedTo,
			draft,
			action: null,
			noteId: pendingNoteId,
			selectionMode
		};
		localStorage.setItem(PENDING_REFLECTION_KEY, JSON.stringify(pending));
	}

	/** Restaure un brouillon interrompu par OAuth ou un redémarrage. */
	function restorePending(): void {
		const stored = localStorage.getItem(PENDING_REFLECTION_KEY);
		if (!stored) return;
		try {
			const pending = parsePendingQuranReflection(stored);
			if (!pending) throw new Error('INVALID_PENDING_REFLECTION');
			context = pending.context;
			selectedSurahNumber = pending.surah;
			selectedSpanIndex = pending.spanIndex;
			selectedFrom = pending.from;
			selectedTo = pending.to;
			selectionMode = pending.selectionMode ?? 'range';
			draft = pending.draft;
			pendingAction = null;
			pendingNoteId = pending.noteId;
			stage = 'composer';
			write();
		} catch {
			localStorage.removeItem(PENDING_REFLECTION_KEY);
		}
	}

	/** Prépare une soumission privée ou publique et déclenche OAuth si nécessaire. */
	async function requestSubmission(mode: ReflectionMode): Promise<void> {
		if (!draft.trim()) {
			toast.error(copy.reflectionRequired());
			return;
		}
		if (draft.trim().length < 6) {
			toast.error(copy.reflectionMinimum());
			return;
		}
		if (mode === 'public' && !window.confirm($t.confirm())) return;
		pendingAction = mode;
		submitFailed = false;
		persistPending();
		if (!hasRequiredScopes(mode)) {
			stage = 'auth';
			AnalyticsService.track('reflection_auth_requested', {
				...analyticsProperties(mode),
				authenticated_before_action: quranAuthService.status === 'connected'
			});
			return;
		}
		await submitReflection();
	}

	/** Vérifie les permissions Notes strictement nécessaires à l'action choisie. */
	function hasRequiredScopes(mode: ReflectionMode): boolean {
		return (
			quranAuthService.status === 'connected' &&
			hasReflectionSubmissionScopes(quranAuthService.grantedScopes, mode)
		);
	}

	/** Lance ou relance l'autorisation Quran.com avec les scopes enfants approuvés en production. */
	async function connectQuranAccount(): Promise<void> {
		persistPending();
		await quranAuthService.beginLogin(getReflectionSubmissionScopes(pendingAction ?? 'private'));
	}

	/** Exécute l'action en attente et conserve le brouillon si l'API échoue. */
	async function submitReflection(): Promise<void> {
		if (!pendingAction || isSubmitting || !hasRequiredScopes(pendingAction)) return;
		isSubmitting = true;
		submitFailed = false;
		const mode = pendingAction;
		try {
			const accessToken = await quranAuthService.getAccessToken();
			if (!pendingNoteId) {
				const note = await createPrivateReflectionNote(
					accessToken,
					draft.trim(),
					selectedSurahNumber,
					selectedFrom,
					selectedTo
				);
				pendingNoteId = note.data.id;
				persistPending();
			}
			if (mode === 'public') {
				const publication = await publishReflectionNote(
					accessToken,
					pendingNoteId,
					draft.trim(),
					selectedSurahNumber,
					selectedFrom,
					selectedTo,
					selectionMode === 'whole'
				);
				successUrl = publication.data.postId
					? `https://quranreflect.com/posts/${publication.data.postId}`
					: null;
			} else {
				successUrl = 'https://quran.com/my-quran';
			}
			successMode = mode;
			stage = 'success';
			pendingAction = null;
			localStorage.removeItem(PENDING_REFLECTION_KEY);
			AnalyticsService.track('reflection_finished', { outcome: 'completed' });
		} catch {
			AnalyticsService.track('reflection_finished', { outcome: 'failed' });
			submitFailed = true;
			stage = 'composer';
			pendingAction = null;
			persistPending();
		} finally {
			isSubmitting = false;
		}
	}

	/** Réinitialise le formulaire pour écrire une nouvelle réflexion sur la sélection actuelle. */
	function startAnotherReflection(): void {
		stage = 'composer';
		draft = '';
		pendingAction = null;
		pendingNoteId = null;
		successMode = null;
		successUrl = null;
		submitFailed = false;
	}

	/** Supprime uniquement le brouillon de cet export. @returns {void} */
	function discard() {
		if (isSubmitting || !window.confirm($t.discard() + ' ?')) return;
		localStorage.removeItem(PENDING_REFLECTION_KEY);
		close();
	}
	onMount(() => {
		openPrompt(job.reflectionContext!);
		restorePending();
		ready = true;
	});
	$effect(() => {
		if (ready && writing && stage !== 'success') persistPending();
	});
	$effect(() => {
		if (!writing || !showExamples || !selectedSurah) return;
		const controller = new AbortController();
		examplesLoading = true;
		examplesFailed = false;
		examples = [];
		void getCuratedReflections(
			selectedSurahNumber,
			selectedFrom,
			selectedTo,
			globalState.settings?.persistentUiState.language ?? 'en',
			controller.signal
		)
			.then((items) => {
				if (!controller.signal.aborted) examples = items;
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					examples = [];
					examplesFailed = true;
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) {
					examplesLoading = false;
				}
			});
		return () => controller.abort();
	});

	$effect(() => {
		void quranAuthService.status;
		void quranAuthService.grantedScopes;
		if (stage === 'auth' && pendingAction && hasRequiredScopes(pendingAction))
			void submitReflection();
	});
</script>

{#if context && selectedSurah && selectedSpan}
	<PromptCard
		label="QuranReflect"
		icon="menu_book"
		color="#69dcb4"
		close={() => dismissPrompt()}
		seen={() => {
			if (writing) return;
			seen();
			AnalyticsService.track('reflection_prompt_shown', analyticsProperties());
		}}
	>
		{#if !writing}
			<h3 class="prompt-title">{copy.reflectionComposerLabel()}</h3>
			<p class="text-secondary">
				{selectedSurahName}
				<bdi dir="ltr"
					>{selectedSurah.ranges
						.map((r) => (r.from === r.to ? r.from : r.from + '–' + r.to))
						.join(', ')}</bdi
				>
			</p>
			<div class="prompt-actions">
				<button onclick={write} aria-label={$t.write()}
					><span class="hidden sm:inline">{$t.write()}</span><span class="sm:hidden"
						>{$monitor.writeShort()}</span
					></button
				>
				<button aria-label={$LL.common.actions()} aria-haspopup="menu" onclick={(e) => menu.show(e)}
					><span class="material-icons-outlined" aria-hidden="true">more_horiz</span></button
				>
				<ContextMenu bind:this={menu}>
					<MenuItem onclick={() => dismissPrompt()}>{$monitor.hideWeek()}</MenuItem>
					<MenuItem onclick={() => dismissPrompt(true)}>{copy.reflectionDontShowAgain()}</MenuItem>
				</ContextMenu>
			</div>
		{:else}
			<div class="space-y-3">
				<p class="text-secondary truncate">{job.finalFileName}</p>
				{#if stage === 'auth'}
					<div class="reflection-auth-card rounded-xl p-5">
						<div class="relative z-1 flex flex-col items-center gap-4 sm:flex-row sm:text-start">
							<div
								class="reflection-auth-icon flex size-12 shrink-0 items-center justify-center rounded-2xl"
							>
								<span class="material-icons text-2xl">account_circle</span>
							</div>
							<div class="min-w-0 flex-1 text-center sm:text-start">
								<h3 class="font-semibold text-primary">{copy.reflectionAuthTitle()}</h3>
								<p class="mt-1 text-sm leading-relaxed text-secondary">
									{quranAuthService.status === 'connected'
										? copy.reflectionPermissionDescription()
										: copy.reflectionAuthDescription()}
								</p>
							</div>
							<div class="flex w-full shrink-0 flex-col gap-2 sm:w-auto">
								<button
									type="button"
									class="reflection-primary min-h-11 rounded-xl px-5 text-sm font-semibold disabled:cursor-wait disabled:opacity-60"
									onclick={connectQuranAccount}
									disabled={quranAuthService.status === 'connecting'}
								>
									{copy.reflectionConnect()}
								</button>
								<button
									type="button"
									class="reflection-auth-back min-h-10 rounded-xl px-4 text-sm font-medium text-secondary"
									onclick={() => {
										pendingAction = null;
										stage = 'composer';
									}}
								>
									{copy.reflectionBack()}
								</button>
							</div>
						</div>
					</div>
				{:else if stage === 'success'}
					<div class="rounded-xl px-5 py-6 text-center sm:px-8">
						<span class="material-icons text-4xl text-green-400">check_circle</span>
						<p class="mt-3 text-base font-semibold text-primary">
							{successMode === 'private'
								? copy.reflectionPrivateSuccess()
								: copy.reflectionPublicSuccess()}
						</p>
						<div class="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
							{#if successUrl}
								<button
									type="button"
									class="reflection-primary inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold sm:w-auto"
									onclick={() => void openUrl(successUrl!)}
								>
									{successMode === 'private'
										? copy.reflectionViewPrivateNote()
										: copy.reflectionViewPublicPost()}
									<span class="material-icons text-base">open_in_new</span>
								</button>
							{/if}
							<button
								type="button"
								class="reflection-auth-back min-h-11 w-full rounded-xl px-5 text-sm font-semibold text-secondary sm:w-auto"
								onclick={startAnotherReflection}
							>
								{copy.reflectionWriteAnother()}
							</button>
						</div>
					</div>
				{:else}
					<div>
						{#if context.multiSurah}
							<div class="mb-3 flex flex-wrap gap-2">
								{#each context.surahs as item (item.surah)}
									<button
										type="button"
										class="min-h-10 rounded-full border px-3 text-sm"
										class:border-accent-primary={item.surah === selectedSurahNumber}
										class:bg-accent={item.surah === selectedSurahNumber}
										class:border-color={item.surah !== selectedSurahNumber}
										onclick={() => selectSurah(item.surah)}
									>
										{Quran.surahs.find((surah) => surah.id === item.surah)?.name ?? item.surah}
									</button>
								{/each}
							</div>
						{/if}
						<div class="passage-selector flex flex-wrap items-center gap-2 rounded-xl px-3 py-2">
							<p class="me-auto text-sm font-semibold text-primary">
								{selectedSurahName}
								— {selectionMode === 'whole'
									? copy.reflectionWholeSurah()
									: selectionMode === 'single'
										? copy.reflectionSingleAyah({ verse: selectedFrom })
										: copy.reflectionAyat({ from: selectedFrom, to: selectedTo })}
							</p>
							{#if selectedSurah.ranges.length > 1}
								<select
									class="compact-select"
									aria-label={copy.reflectionRangeChoice()}
									value={selectedSpanIndex}
									onchange={(e) => {
										selectedSpanIndex = Number(e.currentTarget.value);
										selectReflectionMode('range');
									}}
								>
									{#each selectedSurah.ranges as span, i (span)}<option value={i}
											>{span.from}–{span.to}</option
										>{/each}
								</select>
							{/if}
							<div class="mode-selector flex flex-wrap rounded-lg p-0.5">
								<button
									type="button"
									class="rounded-md px-3 py-1.5 text-xs font-semibold"
									disabled={!selectedSurah.wholeSurah}
									class:active={selectionMode === 'whole'}
									onclick={() => selectReflectionMode('whole')}
									>{copy.reflectionWholeChoice()}</button
								>
								<button
									type="button"
									class="rounded-md px-3 py-1.5 text-xs font-semibold"
									class:active={selectionMode === 'range'}
									onclick={() => selectReflectionMode('range')}
									>{copy.reflectionRangeChoice()}</button
								>
								<button
									type="button"
									class="rounded-md px-3 py-1.5 text-xs font-semibold"
									class:active={selectionMode === 'single'}
									onclick={() => selectReflectionMode('single')}
									>{copy.reflectionSingleChoice()}</button
								>
							</div>
							{#if selectionMode === 'range'}
								<div class="flex items-center gap-2">
									<label class="flex items-center gap-1 text-xs text-thirdly"
										>{copy.reflectionFromAyah()}
										<select
											class="compact-select"
											value={selectedFrom}
											onchange={(event) => selectFrom(Number(event.currentTarget.value))}
										>
											{#each Array.from({ length: selectedSpan.to - selectedSpan.from + 1 }, (_, index) => index + selectedSpan!.from) as verse (verse)}
												<option value={verse}>{verse}</option>
											{/each}
										</select>
									</label>
									<label class="flex items-center gap-1 text-xs text-thirdly"
										>{copy.reflectionToAyah()}
										<select
											class="compact-select"
											value={selectedTo}
											onchange={(event) => selectTo(Number(event.currentTarget.value))}
										>
											{#each Array.from({ length: selectedSpan.to - selectedSpan.from + 1 }, (_, index) => index + selectedSpan!.from) as verse (verse)}
												<option value={verse}>{verse}</option>
											{/each}
										</select>
									</label>
								</div>
							{:else if selectionMode === 'single'}
								<label class="flex items-center gap-1 text-xs text-thirdly"
									>{copy.reflectionAyahLabel()}
									<select
										class="compact-select"
										value={selectedFrom}
										onchange={(event) => selectSingleVerse(Number(event.currentTarget.value))}
									>
										{#each Array.from({ length: selectedSpan.to - selectedSpan.from + 1 }, (_, index) => index + selectedSpan!.from) as verse (verse)}
											<option value={verse}>{verse}</option>
										{/each}
									</select>
								</label>
							{/if}
						</div>
					</div>

					<div class="grid min-w-0 gap-3">
						<div class="reflection-editor min-w-0 flex min-h-0 flex-col">
							<label for="quran-reflection-body" class="mb-2 block text-sm font-medium text-primary"
								>{copy.reflectionComposerLabel()}</label
							>
							<textarea
								id="quran-reflection-body"
								class="reflection-textarea min-h-40 w-full resize-y rounded-xl px-3 py-2.5 text-sm text-primary outline-none"
								placeholder={reflectionPlaceholder}
								bind:value={draft}
								disabled={isSubmitting}
								oninput={() => (pendingNoteId = null)}
							></textarea>
							{#if submitFailed}<p class="mt-2 text-sm text-red-400">
									{copy.reflectionSubmitError()}
								</p>{/if}
						</div>

						<details class="min-w-0" bind:open={showExamples}>
							<summary class="cursor-pointer text-secondary"
								>{copy.reflectionExamplesTitle()}</summary
							>
							<div class="reflection-strip flex min-h-40 snap-x gap-2 overflow-x-auto pb-1">
								{#if examplesLoading}
									<div
										class="reflection-card flex min-w-full items-center justify-center px-4 text-center text-sm text-thirdly"
									>
										{copy.reflectionExamplesLoading()}
									</div>
								{:else if examplesFailed}
									<div
										class="reflection-card flex min-w-full items-center justify-center px-4 text-center text-sm text-thirdly"
									>
										{copy.reflectionExamplesError()}
									</div>
								{:else if examples.length === 0}
									<div
										class="reflection-card flex min-w-full items-center justify-center px-4 text-center text-sm text-thirdly"
									>
										{copy.reflectionNoExamples()}
									</div>
								{:else}
									{#each examples as example (example.id)}
										{@const authorName = example.author || copy.reflectionContributor()}
										<article class="reflection-card min-w-[85%] snap-start p-3">
											<div class="mb-2.5 flex items-center gap-2.5">
												{#if example.avatarUrl}
													<img
														src={example.avatarUrl}
														alt={authorName}
														class="size-8 shrink-0 rounded-full object-cover"
													/>
												{:else}
													<span
														class="reflection-avatar flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
														aria-hidden="true"
													>
														{authorName.charAt(0).toUpperCase()}
													</span>
												{/if}
												<span class="truncate text-xs font-semibold text-primary">{authorName}</span
												>
											</div>
											<p
												title={example.body}
												class="line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-secondary"
											>
												{example.body}
											</p>
											<div class="mt-2 flex items-center justify-between gap-2">
												<span class="text-[11px] text-thirdly">
													{#if example.likesCount > 0}{copy.reflectionLikes({
															count: example.likesCount
														})}{/if}
												</span>
												{#if example.url}<button
														type="button"
														class="reflection-read-more flex items-center gap-1 text-[11px] font-medium"
														onclick={() => openReflectionExample(example)}
													>
														{copy.reflectionReadMore()}
														<span class="material-icons text-xs" aria-hidden="true"
															>open_in_new</span
														>
													</button>{/if}
											</div>
										</article>
									{/each}
								{/if}
							</div>
						</details>
					</div>

					<div class="flex flex-col gap-2 sm:flex-row sm:items-stretch">
						<button
							type="button"
							class="reflection-primary flex-1 rounded-xl px-3 py-2 text-start disabled:opacity-45"
							disabled={isSubmitting}
							onclick={() => requestSubmission('private')}
						>
							<span class="block text-sm font-bold">{copy.reflectionPrivate()}</span>
							<span class="block text-[11px] opacity-80">{copy.reflectionPrivateDescription()}</span
							>
						</button>
						<button
							type="button"
							class="reflection-choice flex-1 rounded-xl px-3 py-2 text-start disabled:opacity-45"
							disabled={isSubmitting}
							onclick={() => requestSubmission('public')}
						>
							<span class="block text-sm font-bold">{copy.reflectionPublic()}</span>
							<span class="block text-[11px] opacity-75">{copy.reflectionPublicDescription()}</span>
						</button>
					</div>
					{#if draft && !isSubmitting}<button class="text-secondary underline" onclick={discard}
							>{$t.discard()}</button
						>{/if}
					{#if isSubmitting}<p class="text-center text-xs text-thirdly">
							{copy.reflectionSubmitting()}
						</p>{/if}
				{/if}
			</div>
		{/if}</PromptCard
	>
{/if}

<style>
	.reflection-avatar {
		background: color-mix(in srgb, var(--accent-primary) 18%, var(--bg-secondary));
		color: var(--accent-primary);
	}

	.reflection-auth-card {
		border: 1px solid color-mix(in srgb, var(--accent-primary) 28%, var(--border-color));
		background: color-mix(in srgb, var(--bg-primary) 82%, var(--bg-secondary));
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.08),
			0 10px 28px rgba(0, 0, 0, 0.2);
	}

	.reflection-auth-icon {
		border: 1px solid color-mix(in srgb, var(--accent-primary) 32%, transparent);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
		color: var(--accent-primary);
		box-shadow: 0 0 22px color-mix(in srgb, var(--accent-primary) 22%, transparent);
	}

	.reflection-auth-back {
		border: 1px solid color-mix(in srgb, var(--accent-primary) 16%, var(--border-color));
		background: color-mix(in srgb, var(--bg-secondary) 78%, transparent);
	}

	.reflection-auth-back:hover {
		border-color: color-mix(in srgb, var(--accent-primary) 38%, var(--border-color));
		background: color-mix(in srgb, var(--accent-primary) 10%, var(--bg-secondary));
		color: var(--text-primary);
	}

	.passage-selector,
	.reflection-card,
	.reflection-choice,
	.reflection-textarea {
		border: 1px solid color-mix(in srgb, var(--accent-primary) 18%, var(--border-color));
		background: color-mix(in srgb, var(--bg-primary) 78%, transparent);
	}

	.reflection-textarea:focus {
		border-color: var(--accent-primary);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent-primary) 16%, transparent);
	}

	.reflection-editor .reflection-textarea {
		min-height: 10rem;
		flex: 1;
	}

	.mode-selector {
		background: rgba(255, 255, 255, 0.07);
	}

	.mode-selector button {
		color: var(--text-thirdly);
	}

	.mode-selector button.active {
		background: color-mix(in srgb, var(--accent-primary) 18%, var(--bg-secondary));
		color: var(--text-primary);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-primary) 45%, transparent);
	}

	.compact-select {
		min-width: 3.25rem;
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		background: var(--bg-secondary);
		padding: 0.3rem 0.4rem;
		color: var(--text-primary);
	}

	.reflection-strip {
		scrollbar-width: thin;
		scrollbar-color: color-mix(in srgb, var(--accent-primary) 45%, transparent) transparent;
	}

	.reflection-read-more {
		color: var(--accent-primary);
	}

	.reflection-read-more:hover {
		text-decoration: underline;
	}

	.reflection-primary {
		border: 1px solid rgba(255, 255, 255, 0.2);
		background: var(--accent-primary);
		color: var(--text-on-accent);
		box-shadow:
			0 8px 22px color-mix(in srgb, var(--accent-primary) 22%, transparent),
			inset 0 1px 0 rgba(255, 255, 255, 0.2);
	}
</style>
