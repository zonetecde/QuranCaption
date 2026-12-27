<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { onDestroy, untrack } from 'svelte';
	import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { TrackType } from '$lib/classes/enums';
	import Settings, { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { transcribeProjectAudio } from '$lib/services/speech/SpeechToTextService';
	import toast from 'svelte-5-french-toast';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { getSpeechTrack } from '$lib/editor/subtitles/speech';

	const panelAction = isAndroid ? modalSheet : androidBackButton;
	let { close }: { close: () => void } = $props();
	const project = untrack(() => globalState.currentProject!);
	$effect(() => {
		if (!task.active && !task.minimized && globalState.currentProject !== project) dismiss();
	});
	const languages = [
		['ar', 'arabic'],
		['en', 'english'],
		['fr', 'french'],
		['es', 'spanish'],
		['de', 'german'],
		['id', 'indonesian'],
		['ur', 'urdu']
	] as const;
	let settings = $state(
		untrack(() => ({
			...globalState.settings!.speechToTextSettings,
			language: globalState.settings!.speechToTextSettings.language ?? 'ar',
			containsArabicTerms: globalState.settings!.speechToTextSettings.containsArabicTerms ?? false,
			transcribeInBatches: globalState.settings!.speechToTextSettings.transcribeInBatches ?? false,
			transcriptionBatchSeconds:
				globalState.settings!.speechToTextSettings.transcriptionBatchSeconds ?? 300
		}))
	);
	let selectedLanguage = $state(
		untrack(() =>
			languages.some(([code]) => code === settings.language) ? settings.language : 'custom'
		)
	);
	let selectedClipId = $state(0);
	let busy = $state(false);
	let errorMessage = $state('');
	let phase = $state<'transcribing' | 'waiting' | 'segmenting'>('transcribing');
	let progress = $state(0);
	const controller = new AbortController();
	const copy = $derived($LL.editor.speechToText);
	const audioOptions = $derived(
		project.content.timeline.tracks
			.filter((track) => track.type === TrackType.Audio)
			.flatMap((track, index) =>
				track.clips
					.filter((clip): clip is AssetClip => clip instanceof AssetClip)
					.map((clip) => ({
						clip,
						trackLabel: track.name || 'A' + (index + 1),
						asset: project.content.getAssetById(clip.assetId)
					}))
			)
			.filter((option) => option.asset)
	);
	const key = $derived(
		settings.provider === 'groq'
			? globalState.settings!.speechToTextSettings.groqApiKey
			: globalState.settings!.speechToTextSettings.elevenLabsApiKey
	);
	const inputClass =
		'w-full rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary';

	$effect(() => {
		if (!audioOptions.some((option) => option.clip.id === selectedClipId))
			selectedClipId = audioOptions[0]?.clip.id ?? 0;
	});
	onDestroy(() => controller.abort());

	/**
	 * Enregistre uniquement les réglages personnels de transcription.
	 * @param {boolean} notify Affiche une confirmation après sauvegarde.
	 * @returns {Promise<boolean>} Vrai si la sauvegarde a réussi.
	 */
	async function saveSettings(notify: boolean): Promise<boolean> {
		try {
			const current = globalState.settings!.speechToTextSettings;
			globalState.settings!.speechToTextSettings = {
				...settings,
				groqApiKey: current.groqApiKey,
				elevenLabsApiKey: current.elevenLabsApiKey
			};
			await Settings.save();
			if (notify) toast.success(copy.saved());
			return true;
		} catch {
			errorMessage = copy.saveError();
			return false;
		}
	}

	/**
	 * Annule les prochaines requêtes et empêche l'ajout d'un résultat après fermeture.
	 * @returns {void}
	 */
	function dismiss(): void {
		if (task.active) {
			task.hide();
			return;
		}
		controller.abort();
		close();
	}

	/**
	 * Ouvre l'onglet dédié aux clés de transcription dans les paramètres.
	 * @returns {void}
	 */
	function openTranscriptKeys(): void {
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.settingsTab = SettingsTab.TRANSCRIPT_KEY;
		globalState.uiState.isSettingsOpen = true;
		dismiss();
	}

	/**
	 * Transcrit la portion audio sélectionnée et applique un résultat validé au projet.
	 * @returns {Promise<void>}
	 */
	async function transcribe(): Promise<void> {
		if (busy) return;
		errorMessage = '';
		busy = true;
		try {
			const isCurrent = projectTask(project);
			const overwrite = getSpeechTrack(project).clips.length > 0;
			if (overwrite && !(await ModalManager.confirmModal(copy.overwriteConfirm()))) return;
			if (controller.signal.aborted || globalState.currentProject !== project) return;
			if (!(await saveSettings(false))) return;
			if (controller.signal.aborted) return;
			if (!isCurrent()) throw new Error(copy.sourceChanged());
			if (
				!task.start({
					operation: 'transcribe_audio_chunk',
					project,
					title: copy.title(),
					audio: true,
					progress: () => progress,
					stop: () => controller.abort()
				})
			)
				return;
			await transcribeProjectAudio(
				project,
				selectedClipId,
				{ ...globalState.settings!.speechToTextSettings },
				controller.signal,
				(nextPhase, value) => {
					phase = nextPhase;
					progress = Math.round(
						(nextPhase === 'segmenting' ? 0.8 + value * 0.2 : value * 0.8) * 100
					);
				},
				overwrite
			);
			if (controller.signal.aborted) return;
			if (globalState.currentProject === project) globalState.updateVideoPreviewUI();
			if (!task.minimized) toast.success(copy.complete());
			close();
		} catch (error) {
			if (!controller.signal.aborted)
				errorMessage = error instanceof Error ? error.message : String(error);
		} finally {
			busy = false;
			await task.finish(errorMessage);
		}
	}
</script>

<div
	role="dialog"
	use:panelAction={dismiss}
	tabindex="-1"
	aria-modal="true"
	aria-labelledby="speech-to-text-title"
	class:transcription-sheet={isAndroid}
	class="modal-surface flex max-h-[90dvh] max-sm:max-h-full max-sm:max-w-full w-[600px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden"
>
	<ModalHeader
		icon="mic"
		title={copy.title()}
		titleId="speech-to-text-title"
		subtitle={copy.description()}
		close={dismiss}
	/>
	<form
		class="flex min-h-0 flex-col"
		onsubmit={(event) => {
			event.preventDefault();
			void transcribe();
		}}
	>
		<div class="space-y-4 overflow-y-auto p-5">
			<fieldset disabled={busy} class="space-y-4 disabled:opacity-60">
				<label class="block space-y-1 text-sm text-secondary">
					<span>{copy.selectAudio()}</span>
					<Select
						disabled={!audioOptions.length}
						class="w-full"
						bind:value={selectedClipId}
						options={audioOptions.map((option) => ({
							value: option.clip.id,
							label:
								option.trackLabel +
								' ' +
								option.asset!.fileName +
								' (' +
								(option.clip.startTime / 1000).toFixed(1) +
								'–' +
								(option.clip.endTime / 1000).toFixed(1) +
								' s)'
						}))}
					/>
				</label>
				{#if !audioOptions.length}<p class="text-sm text-amber-400">{copy.noAudio()}</p>{/if}
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="space-y-1 text-sm text-secondary"
						><span>{copy.provider()}</span>
						<Select
							class="w-full"
							bind:value={settings.provider}
							options={[
								{ value: 'groq', label: 'Groq' },
								{ value: 'elevenlabs', label: 'ElevenLabs' }
							] as const}
						/>
					</label>
					<label class="space-y-1 text-sm text-secondary"
						><span>{copy.model()}</span>
						{#if settings.provider === 'groq'}
							<Select
								class="w-full"
								bind:value={settings.groqModel}
								options={[
									{ value: 'whisper-large-v3', label: 'Whisper Large V3' },
									{ value: 'whisper-large-v3-turbo', label: 'Whisper Large V3 Turbo' }
								] as const}
							/>
						{:else}
							<Select
								class="w-full"
								bind:value={settings.elevenLabsModel}
								options={[
									{ value: 'scribe_v2', label: 'Scribe v2' },
									{ value: 'scribe_v1', label: 'Scribe v1' }
								] as const}
							/>
						{/if}
					</label>
				</div>
				<div class="space-y-2">
					<button
						type="button"
						onclick={openTranscriptKeys}
						class="cursor-pointer text-sm text-accent underline underline-offset-4"
						>{copy.transcriptKeySettings()}</button
					>
					{#if !key.trim()}<p class="text-xs text-amber-400">{copy.keyRequired()}</p>{/if}
				</div>
				<div class="space-y-1 text-sm text-secondary">
					<label class="block space-y-1">
						<span>{$LL.common.language()}</span>
						<Select
							class="w-full"
							value={selectedLanguage}
							onChange={(value) => {
								selectedLanguage = value;
								settings.language = value === 'custom' ? '' : value;
							}}
							options={[
								...languages.map(([value, name]) => ({
									value,
									label:
										(value === 'ar' ? $LL.editor.arabic() : $LL.common[name]()) + ' (' + value + ')'
								})),
								{ value: 'custom', label: $LL.common.custom() }
							]}
						/>
					</label>
					{#if selectedLanguage === 'custom'}
						<input
							bind:value={settings.language}
							aria-label={$LL.common.language()}
							maxlength="3"
							class={inputClass}
						/>
						<p class="text-xs text-thirdly">{copy.languageHint()}</p>
					{/if}
					{#if settings.language.trim() && settings.language.trim() !== 'ar'}
						<label class="flex cursor-pointer items-center gap-2">
							<input type="checkbox" bind:checked={settings.containsArabicTerms} />
							<span>{copy.containsArabicTerms()}</span>
						</label>
					{/if}
				</div>
				<div class="space-y-2">
					<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
						<label class="flex cursor-pointer items-center gap-2">
							<input type="checkbox" bind:checked={settings.transcribeInBatches} />
							<span>{copy.transcribeInBatches()}</span>
						</label>
						<p class="text-xs text-thirdly">{copy.batchesHint()}</p>
					</div>
					{#if settings.transcribeInBatches}
						<label class="block space-y-1 text-sm text-secondary">
							<span>{copy.batchDuration()}</span>
							<input
								type="number"
								min="30"
								max="600"
								step="1"
								required
								bind:value={settings.transcriptionBatchSeconds}
								class={inputClass}
							/>
						</label>
					{/if}
				</div>
				<h3 class="pt-2 text-sm font-semibold text-primary">{copy.preferences()}</h3>
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="space-y-1 text-sm text-secondary"
						><span>{$LL.editor.maxWordsPerSegment()}</span>
						<input
							type="number"
							min="1"
							max="50"
							step="1"
							required
							bind:value={settings.maxWords}
							class={inputClass}
						/>
					</label>
					<label class="space-y-1 text-sm text-secondary"
						><span>{copy.maxDuration()}</span>
						<input
							type="number"
							min="1"
							max="30"
							step="0.5"
							required
							bind:value={settings.maxDuration}
							class={inputClass}
						/>
					</label>
				</div>
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="space-y-1 text-sm text-secondary">
						<span>{copy.paddingBefore()}</span>
						<input
							type="number"
							min="0"
							step="1"
							required
							bind:value={settings.paddingBeforeMs}
							class={inputClass}
						/>
					</label>
					<label class="space-y-1 text-sm text-secondary">
						<span>{copy.paddingAfter()}</span>
						<input
							type="number"
							min="0"
							step="1"
							required
							bind:value={settings.paddingAfterMs}
							class={inputClass}
						/>
					</label>
				</div>
				<p class="text-xs text-thirdly">{copy.paddingHint()}</p>
			</fieldset>
			{#if busy}
				<div role="status" class="space-y-2 text-sm text-secondary">
					<p>{copy[phase]()} {progress}%</p>
					<progress max="100" value={progress} aria-label={copy[phase]()} class="w-full"></progress>
					<p class="text-xs text-thirdly">{copy.cancelHint()}</p>
				</div>
			{/if}
			{#if errorMessage}<p role="alert" class="rounded-lg bg-red-500/10 p-3 text-sm text-red-400">
					{errorMessage}
				</p>{/if}
		</div>
		<footer class="flex flex-wrap justify-end gap-2 modal-footer">
			<button type="button" onclick={dismiss} class="btn px-3 py-2">{$LL.common.cancel()}</button>
			<button type="button" disabled={busy} onclick={() => saveSettings(true)} class="btn px-3 py-2"
				>{$LL.common.save()}</button
			>
			<button
				type="submit"
				disabled={busy || !selectedClipId || !key.trim()}
				class="btn-accent px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
				>{copy.start()}</button
			>
		</footer>
	</form>
</div>

<style>
	.transcription-sheet:global(.compact-sheet-panel) form {
		flex: 1;
	}
	.transcription-sheet:global(.compact-sheet-panel) footer {
		display: grid;
		grid-template-columns: 1fr 1fr;
		margin-top: auto;
	}
	.transcription-sheet:global(.compact-sheet-panel) button[type='submit'] {
		grid-column: 1 / -1;
	}
</style>
