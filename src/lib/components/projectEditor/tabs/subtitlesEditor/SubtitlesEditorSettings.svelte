<script lang="ts">
	import { insertNativeTimings } from '$lib/editor/subtitles/nativeSegmentation';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { SUBTITLE_PLAYBACK_SPEEDS } from '$lib/constants/projectEditor';
	import { applySubtitlePreset } from '$lib/services/subtitles/SubtitleActions';
	import { AssetClip, PredefinedSubtitleClip, SubtitleClip } from '$lib/classes';
	import { canonicalizePredefinedSubtitleType } from '$lib/classes/timeline/clips/Clip.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		openManualWordByWordEdit,
		exitManualWordByWordEdit
	} from '$lib/services/translations/WbwHelper';
	import AutoSegmentationModal from './modal/AutoSegmentationModal.svelte';
	import RecitationIntroModal from './modal/RecitationIntroModal.svelte';
	import type { RecitationIntroTranslations } from '$lib/services/subtitles/RecitationIntroService';
	import SegmentsToReview from './SegmentsToReview.svelte';
	import MarkLongSubtitles from './MarkLongSubtitles.svelte';
	import MarkMissingWbwTimestamps from './MarkMissingWbwTimestamps.svelte';
	import SplitLongSubtitles from './SplitLongSubtitles.svelte';

	import { fade } from 'svelte/transition';
	import LL from '$lib/i18n/i18n-svelte';
	import { shortcutLabel, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';

	let { compact = false, onDone }: { compact?: boolean; onDone?: () => void } = $props();
	const shortcuts = $derived(globalState.settings!.shortcuts);
	const subtitleKeys = $derived(shortcuts.SUBTITLES_EDITOR);
	const presets = $derived(shortcuts.PREDEFINED_SUBTITLES);
	const wbwInstructions = $derived([
		shortcutTitle($touchTimeline.stampWord(), subtitleKeys.ADD_SUBTITLE.keys),
		shortcutTitle(
			$LL.settings.shortcutAction.SELECT_NEXT_WORD(),
			subtitleKeys.SELECT_NEXT_WORD.keys
		),
		shortcutTitle(
			$LL.settings.shortcutAction.SELECT_PREVIOUS_WORD(),
			subtitleKeys.SELECT_PREVIOUS_WORD.keys
		),
		shortcutTitle($LL.editor.wbwTutorialBoundaries(), [
			...subtitleKeys.SET_LAST_SUBTITLE_START.keys,
			...subtitleKeys.SET_LAST_SUBTITLE_END.keys
		]),
		shortcutTitle($LL.editor.exitSubtitleEditing(), shortcuts.EDITING.EXIT_SUBTITLE_EDITING.keys)
	]);
	let presetChoice: string = $state('');
	let autoSegmentationModalVisible = $state(false);
	let recitationIntroModalVisible = $state(false);
	const introCopy = $derived($LL.editor.recitationIntro as RecitationIntroTranslations);

	type SpecialPreset =
		| 'Basmala'
		| "Isti'adha"
		| 'Amin'
		| 'Takbir'
		| 'Tahmeed'
		| 'Tasleem'
		| 'Sadaqa';

	function isSpecialPreset(value: string): value is SpecialPreset {
		return (
			value === 'Basmala' ||
			value === "Isti'adha" ||
			value === 'Amin' ||
			value === 'Takbir' ||
			value === 'Tahmeed' ||
			value === 'Tasleem' ||
			value === 'Sadaqa'
		);
	}

	function isEditableSubtitle(
		clip: { type?: string } | null
	): clip is SubtitleClip | PredefinedSubtitleClip {
		return clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip;
	}

	$effect(() => {
		const editSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		if (editSubtitle) {
			switch (editSubtitle.type) {
				case 'Pre-defined Subtitle': {
					const predefinedSubtitle = editSubtitle as PredefinedSubtitleClip;
					const normalizedType = canonicalizePredefinedSubtitleType(
						predefinedSubtitle.predefinedSubtitleType
					);
					presetChoice = normalizedType === 'Other' ? '' : normalizedType;
					break;
				}
				case 'Subtitle':
					presetChoice = "Qur'an";
					break;
				default:
					presetChoice = '';
			}
		} else {
			presetChoice = '';
		}
	});

	async function applySubtitleChanges() {
		// Si on veut changer le sous-titre en Qur'an
		if (presetChoice === "Qur'an") {
			// Alors on explique à l'utilisateur qu'il doit sélectionner les mots
			await ModalManager.confirmModal(
				shortcutTitle($LL.editor.makeQuranSubtitleConfirm(), subtitleKeys.ADD_SUBTITLE.keys)
			);
		} else {
			// Sinon on applique le changement de sous-titre
			const editSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
			if (!isSpecialPreset(presetChoice) || !isEditableSubtitle(editSubtitle)) {
				return;
			}
			applySubtitlePreset(editSubtitle, presetChoice);
			onDone?.();
		}
	}

	/**
	 * Ouvre le mode d'edition WBW manuel pour le sous-titre courant.
	 *
	 * @returns {Promise<void>}
	 */
	async function openManualWbwEditMode(): Promise<void> {
		const editSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		if (!(editSubtitle instanceof SubtitleClip)) return;

		await openManualWordByWordEdit(editSubtitle);
		if (globalState.shared.wbwEdit.active) onDone?.();
	}
</script>

<div
	class="bg-secondary h-full min-h-0 overflow-y-auto border border-color rounded-lg py-6 px-3 space-y-6 border-r-0 overflow-x-hidden"
>
	<!-- Header with icon -->
	<div class="flex gap-x-2 items-center justify-center">
		<span class="material-icons text-accent text-xl">subtitles</span>
		<h2 class="text-xl font-bold text-primary">{$LL.editor.subtitlesEditor()}</h2>
	</div>

	{#if globalState.getSubtitlesEditorState.editSubtitle}
		<!-- Subtitle editing mode -->
		<div class="space-y-2">
			<div
				class="rounded-xl border border-[var(--border-color)]/60 bg-gradient-to-br from-secondary to-secondary/60 backdrop-blur-sm p-2 shadow-inner"
			>
				<div class="flex items-start gap-3">
					<div class="xl:space-y-1">
						<h3 class="text-lg font-semibold text-primary tracking-wide flex items-center gap-2">
							{$LL.editor.editingSubtitle()}
							<span
								class="px-2 py-0.5 text-[10px] uppercase rounded-full bg-accent-primary/15 text-accent-primary border border-accent-primary/30"
								>{$LL.editor.editingActive()}</span
							>
						</h3>
						<p class="text-xs leading-relaxed text-secondary">
							{compact || !desktopShortcuts
								? $touchTimeline.wordSelectionHint()
								: shortcutTitle($LL.editor.editingHelpText(), subtitleKeys.ADD_SUBTITLE.keys)}
						</p>
					</div>
				</div>
			</div>

			{#if globalState.getSubtitlesEditorState.editSubtitle instanceof SubtitleClip}
				<div
					class="rounded-lg border border-[var(--border-color)]/60 bg-secondary/40 p-2 space-y-3"
				>
					<p class="text-sm font-semibold text-primary">{$LL.editor.wordByWordEdit()}</p>

					<div class="flex items-center justify-between gap-2 -mt-2">
						<div>
							<p class="text-[11px] text-secondary">
								{$LL.editor.wbwManualDescription()}
							</p>
						</div>

						{#if globalState.shared.wbwEdit.active}
							<button
								class="flex items-center gap-2 px-3 py-2 rounded-md border border-yellow-400/40 text-yellow-200 text-xs hover:bg-yellow-400/10 transition cursor-pointer"
								onclick={() => exitManualWordByWordEdit()}
							>
								<span class="material-icons text-base">close</span>
								{$LL.editor.exit()}
							</button>
						{:else}
							<button
								class="flex items-center gap-2 px-3 py-2 rounded-md border border-yellow-400/30 text-yellow-200 text-xs hover:bg-yellow-400/10 transition cursor-pointer"
								onclick={openManualWbwEditMode}
							>
								<span class="material-icons text-base">timeline</span>
								{$LL.editor.editWbw()}
							</button>
						{/if}
					</div>

					{#if !compact && desktopShortcuts && subtitleKeys.EDIT_LAST_SUBTITLE.keys.length}<p
							class="text-[9px] -mt-1 text-secondary"
						>
							{$LL.editor.wbwShortcutNote({
								shortcut: shortcutLabel(subtitleKeys.EDIT_LAST_SUBTITLE.keys)
							})}
						</p>{/if}

					{#if globalState.shared.wbwEdit.active}
						<div class="rounded-md bg-yellow-400/8 border border-yellow-400/15 p-1 -mx-1 space-y-2">
							<p class="text-[11px] text-yellow-100/90">{$LL.editor.wbwTutorialTitle()}</p>
							<div class="relative w-full overflow-hidden rounded-md" style="padding-top: 56.25%;">
								<iframe
									class="absolute inset-0 h-full w-full"
									loading="lazy"
									src="https://www.youtube.com/embed/HGhMKZjuKFo"
									title={$LL.editor.wbwTutorialIframeTitle()}
									allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
									allowfullscreen
								></iframe>
							</div>
							{#if compact || !desktopShortcuts}
								<p class="text-sm text-secondary">
									{$touchTimeline.wbwHint()}
								</p>
							{:else}
								{#each wbwInstructions as instruction (instruction)}
									<p class="text-[11px] text-yellow-100/90"><strong>{instruction}</strong></p>
								{/each}
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			{#if globalState.shared.wbwEdit.active}
				<!-- Playback Speed Section -->
				<div class="space-y-3 my-5">
					<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.wbwPlaybackSpeed()}</h3>
					<div class="flex items-center justify-center gap-1 2xl:gap-2">
						{#each SUBTITLE_PLAYBACK_SPEEDS.wbw as speed (speed)}
							<button
								class="px-2 py-2 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer hover:scale-105 border {globalState
									.getSubtitlesEditorState.wbwPlaybackSpeed === speed
									? 'bg-accent-primary text-black border-transparent shadow-lg shadow-blue-500/25'
									: 'bg-secondary text-secondary border-color hover:bg-accent hover:text-primary hover:border-[var(--accent-primary)]'}"
								onclick={() => {
									globalState.getSubtitlesEditorState.wbwPlaybackSpeed = speed;
								}}
							>
								{speed}x
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if !globalState.shared.wbwEdit.active}
				<!-- Presets -->
				<div class="max-h-[39vh] xl:max-h-none overflow-y-auto pe-1 pt-1">
					<div class="grid grid-cols-2 gap-3">
						{#each [{ label: "Qur'an", shortcut: subtitleKeys.ADD_SUBTITLE, icon: 'menu_book', gradient: 'from-amber-600 to-amber-700' }, { label: "Isti'adha", shortcut: presets.ADD_ISTIADHAH, icon: 'self_improvement', gradient: 'from-emerald-600 to-emerald-700' }, { label: 'Basmala', shortcut: presets.ADD_BASMALA, icon: 'spa', gradient: 'from-indigo-600 to-indigo-700' }, { label: 'Amin', shortcut: presets.ADD_AMIN, icon: 'front_hand', gradient: 'from-blue-600 to-blue-700' }, { label: 'Takbir', shortcut: presets.ADD_TAKBIR, icon: 'campaign', gradient: 'from-violet-600 to-violet-700' }, { label: 'Tahmeed', shortcut: presets.ADD_TAHMEED, icon: 'record_voice_over', gradient: 'from-rose-600 to-rose-700' }, { label: 'Tasleem', shortcut: presets.ADD_TASLEEM, icon: 'waving_hand', gradient: 'from-teal-600 to-teal-700' }, { label: 'Sadaqa', shortcut: presets.ADD_SADAQA, icon: 'verified', gradient: 'from-orange-600 to-orange-700' }] as preset (preset.label)}
							<button
								class="group relative overflow-hidden rounded-lg border transition-all duration-300 focus:outline-none cursor-pointer {presetChoice ===
								preset.label
									? 'border-accent-primary bg-accent-primary/10 shadow-lg shadow-accent-primary/30'
									: 'border-[var(--border-color)]/50 bg-secondary/70 hover:shadow-lg hover:shadow-accent-primary/20'} focus:ring-2 focus:ring-accent-primary/60"
								onclick={() => {
									presetChoice = preset.label;
								}}
							>
								<div
									class="absolute inset-0 bg-gradient-to-br transition-opacity duration-300 {preset.gradient} {presetChoice ===
									preset.label
										? 'opacity-75'
										: 'opacity-0 group-hover:opacity-90'}"
								></div>
								<div class="relative flex flex-col items-center justify-center py-4 gap-1">
									<span
										class="material-icons text-xl transition-all duration-300 {presetChoice ===
										preset.label
											? 'text-white scale-110'
											: 'text-accent-primary group-hover:scale-110 group-hover:text-white'}"
									>
										{preset.icon}
									</span>
									<span
										class="text-xs font-medium tracking-wide transition-all duration-300 {presetChoice ===
										preset.label
											? 'text-white'
											: 'text-secondary group-hover:text-white'}"
									>
										{preset.label}
									</span>
									{#if desktopShortcuts && preset.shortcut.keys.length}
										<span
											class="text-[9px] opacity-45 uppercase tracking-wide transition-all duration-300 {presetChoice ===
											preset.label
												? 'text-white/90'
												: 'text-secondary/70 group-hover:text-white/90'}"
										>
											{shortcutLabel(preset.shortcut.keys)}
										</span>
									{/if}
								</div>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Actions -->
			<div class="flex items-center justify-center gap-4 pt-2">
				<button
					class="flex items-center gap-2 px-3 py-2 rounded-md bg-accent-primary text-black text-xs font-semibold tracking-wide hover:brightness-110 transition cursor-pointer"
					onclick={applySubtitleChanges}
				>
					<span class="material-icons text-base">done</span>
					{$LL.common.apply()}
				</button>
				<button
					class="flex items-center gap-2 px-3 py-2 rounded-md border border-color text-secondary text-xs hover:bg-secondary/60 transition cursor-pointer"
					onclick={() => {
						globalState.getSubtitlesEditorState.editSubtitle = null;
						globalState.getSubtitlesEditorState.pendingSplitEditNextId = null;
					}}
				>
					<span class="material-icons text-base">close</span>
					{$LL.common.cancel()}
				</button>
			</div>
		</div>
	{:else}
		<!-- Playback Speed Section -->
		<div class="space-y-3">
			<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.playbackSpeed()}</h3>
			<div class="flex items-center justify-center gap-1 2xl:gap-2">
				{#each SUBTITLE_PLAYBACK_SPEEDS.normal as speed (speed)}
					<button
						class="px-2 py-2 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer hover:scale-105 border {globalState
							.currentProject!.projectEditorState.subtitlesEditor.playbackSpeed === speed
							? 'bg-accent-primary text-black border-transparent shadow-lg shadow-blue-500/25'
							: 'bg-secondary text-secondary border-color hover:bg-accent hover:text-primary hover:border-[var(--accent-primary)]'}"
						onclick={() => {
							globalState.getSubtitlesEditorState.playbackSpeed = speed;
						}}
					>
						{speed}x
					</button>
				{/each}
			</div>
		</div>

		<!-- Options Section -->
		<div class="space-y-4">
			<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.displayOptions()}</h3>

			<div class="bg-accent rounded-lg p-4 space-y-4">
				<div class="flex items-center justify-between">
					<label class="text-sm font-medium text-primary cursor-pointer" for="showWordTranslation">
						{$LL.editor.showWordTranslation()}
					</label>
					<input
						id="showWordTranslation"
						type="checkbox"
						bind:checked={globalState.getSubtitlesEditorState.showWordTranslation}
						class="w-5 h-5"
					/>
				</div>

				<div class="flex items-center justify-between">
					<label
						class="text-sm font-medium text-primary cursor-pointer"
						for="showWordTransliteration"
					>
						{$LL.editor.showWordTransliteration()}
					</label>
					<input
						id="showWordTransliteration"
						type="checkbox"
						bind:checked={globalState.getSubtitlesEditorState.showWordTransliteration}
						class="w-5 h-5"
					/>
				</div>
			</div>
		</div>

		<!-- Progress Section -->
		<div class="space-y-3">
			<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.captionProgress()}</h3>
			<div class="bg-accent rounded-lg p-4">
				<div class="flex items-center justify-between mb-2">
					<span class="text-sm text-secondary">{$LL.editor.completion()}</span>
					<span class="text-sm font-bold text-accent">
						{globalState.currentProject!.detail.percentageCaptioned}%
					</span>
				</div>
				<div class="w-full bg-secondary rounded-full h-3 relative overflow-hidden">
					<div
						class="bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-secondary)] h-full rounded-full
					       transition-all duration-500 ease-out relative"
						style="width: {globalState.currentProject!.detail.percentageCaptioned}%"
					>
						<div class="absolute inset-0 bg-white/20 rounded-full animate-pulse"></div>
					</div>
				</div>
			</div>
		</div>

		<div class="space-y-4">
			<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.aiAssistedSegmentation()}</h3>
			<div class="bg-accent rounded-lg p-4 space-y-3">
				<button
					data-tour-id="auto-segment-button"
					class="btn-accent w-full px-3 py-2 rounded-md text-xs flex items-center justify-center gap-2"
					type="button"
					title={$LL.editor.autoSegmentButton()}
					onclick={() => (autoSegmentationModalVisible = true)}
				>
					<span class="material-icons text-base">auto_awesome</span>
					{$LL.editor.autoSegment()}
				</button>
			</div>
		</div>

		<button
			type="button"
			class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 px-3 py-3 text-xs font-medium text-accent-primary transition hover:bg-[var(--accent-primary)]/20"
			onclick={() => (recitationIntroModalVisible = true)}
		>
			<span class="material-icons text-lg" aria-hidden="true">playlist_add</span>
			{introCopy.button()}
		</button>

		{#if (globalState.getAudioTrack?.clips || []).some((c) => c instanceof AssetClip && (globalState.currentProject?.content.getAssetById(c.assetId)?.metadata?.nativeTiming || globalState.currentProject?.content.getAssetById(c.assetId)?.metadata?.mp3Quran))}
			<div class="space-y-4">
				<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.nativeTiming()}</h3>
				<div class="bg-accent rounded-lg p-4 space-y-3">
					<button
						class="w-full px-3 py-2 rounded-md bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] border border-[var(--accent-primary)]/30 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-[var(--accent-primary)]/20 transition cursor-pointer"
						type="button"
						onclick={async () => {
							await insertNativeTimings(globalState.currentProject!);
						}}
					>
						{$LL.editor.loadSubtitlesNativeTiming()}
					</button>
				</div>
			</div>
		{/if}

		<div class="space-y-3">
			<SegmentsToReview onNavigate={onDone} />
			<MarkLongSubtitles />
			<MarkMissingWbwTimestamps />
			<SplitLongSubtitles />
		</div>
	{/if}
</div>

{#if recitationIntroModalVisible}
	<div class="modal-wrapper">
		<RecitationIntroModal close={() => (recitationIntroModalVisible = false)} />
	</div>
{/if}

{#if autoSegmentationModalVisible}
	<div class="modal-wrapper" transition:fade>
		<AutoSegmentationModal close={() => (autoSegmentationModalVisible = false)} />
	</div>
{/if}

<style>
	.animate-pulse {
		animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0;
		}
	}
</style>
