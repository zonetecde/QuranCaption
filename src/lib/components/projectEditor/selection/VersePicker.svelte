<script lang="ts">
	import { Quran } from '$lib/classes/quran/Quran';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import AutocompleteInput from '$lib/components/shared/AutocompleteInput.svelte';
	import {
		actionDescription,
		actionLabel,
		shortcutLabel,
		shortcutTitle
	} from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		compact = false,
		previous,
		next,
		controlHelpOpen = false,
		onHelpChange = () => {}
	}: {
		compact?: boolean;
		previous?: () => void;
		next?: () => void;
		controlHelpOpen?: boolean;
		onHelpChange?: (isOpen: boolean) => void;
	} = $props();
	let commandHelpTranslations = $derived(
		$LL.editor as unknown as {
			showCommandDescriptions: () => string;
			hideCommandDescriptions: () => string;
		}
	);

	let subtitlesEditorState = $derived(() => globalState.getSubtitlesEditorState);

	// Create suggestions array for autocomplete
	let surahSuggestions = $derived(() => {
		return Quran.getSurahsNames().map((surah) => `${surah.id}. ${surah.transliteration}`);
	});

	// Current search value for surah
	let surahSearchValue = $state('');
	let isSurahSearchInitialized = $state(false);

	// Get current surah name for display
	let currentSurahName = $derived(() => {
		const surahId = globalState.getSubtitlesEditorState.selectedSurah;
		const surah = Quran.getSurahsNames().find((s) => s.id === surahId);
		return surah ? `${surah.id}. ${surah.transliteration}` : '';
	});

	let lastSelectedSurahId = $state(globalState.getSubtitlesEditorState.selectedSurah);

	function handleSurahSelection(selectedValue: string) {
		// Extract ID from the selected value (format: "1. Al-Fatihah")
		const match = selectedValue.match(/^(\d+)\./);
		if (match) {
			const surahId = parseInt(match[1]);
			if (globalState.getSubtitlesEditorState.selectedSurah !== surahId) {
				globalState.getSubtitlesEditorState.selectedSurah = surahId;
				lastSelectedSurahId = surahId; // update local tracking
				subtitlesEditorState().selectedVerse = 1;
				subtitlesEditorState().startWordIndex = 0;
				subtitlesEditorState().endWordIndex = 0;
			}
		}
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	}

	// Update search value ONLY when current surah changes EXTERNALLY
	$effect(() => {
		const currentId = globalState.getSubtitlesEditorState.selectedSurah;
		if (!isSurahSearchInitialized || currentId !== lastSelectedSurahId) {
			lastSelectedSurahId = currentId;
			surahSearchValue = currentSurahName();
			isSurahSearchInitialized = true;
		}
	});
	/** Valide le numéro complet avant de changer de verset.
	 * @param {HTMLInputElement} input Champ numérique en cours d'édition.
	 * @returns {void}
	 */
	function commitVerse(input: HTMLInputElement): void {
		const editor = subtitlesEditorState();
		const max = Quran.getVerseCount(editor.selectedSurah);
		const verse = Math.max(
			1,
			Math.min(max, Math.trunc(input.valueAsNumber) || editor.selectedVerse)
		);
		input.value = String(verse);
		if (verse === editor.selectedVerse) return;
		editor.selectedVerse = verse;
		editor.startWordIndex = editor.endWordIndex = 0;
	}
</script>

<section
	class:compact
	inert={compact && globalState.shared.wbwEdit.active}
	class="w-full min-w-0 flex gap-3 items-center px-3 bg-secondary border border-color rounded-lg py-2"
>
	{#if !compact}<div class="flex shrink-0 gap-2 items-center">
			<div class="subtitle-help flex gap-2 items-center group relative">
				<span class="material-icons text-2xl!">help</span>
				<div
					class="group transition-opacity text-sm text-[var(--text-secondary)] absolute top-4.5 start-3.5 bg-primary px-3 w-[400px] py-3 border-2 border-[var(--border-color)]/90 rounded-lg max-h-[400px] overflow-auto z-[950] opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto"
				>
					<button
						type="button"
						class="btn-accent flex w-full items-center justify-center gap-2 rounded-lg border border-color bg-accent px-4 py-3 text-sm font-semibold text-primary transition-colors hover:border-accent-primary"
						class:border-accent-primary={controlHelpOpen}
						aria-pressed={controlHelpOpen}
						onclick={() => onHelpChange(!controlHelpOpen)}
					>
						<span class="material-icons text-lg!">
							{controlHelpOpen ? 'visibility_off' : 'visibility'}
						</span>
						{controlHelpOpen
							? commandHelpTranslations.hideCommandDescriptions()
							: commandHelpTranslations.showCommandDescriptions()}
					</button>

					<div class="border-t border-color my-3"></div>

					<div class="space-y-2 mb-3">
						<div class="text-secondary text-sm font-semibold">
							{$LL.editor.needVisualWalkthrough()}
						</div>
						<p class="text-xs text-thirdly">
							{$LL.editor.walkthroughDescription()}
						</p>
						<div class="relative w-full overflow-hidden rounded-md border border-color">
							<iframe
								class="w-full aspect-video"
								src="https://www.youtube.com/embed/vCRUjzATRDk?start=35"
								title={$LL.editor.subtitlesEditorWalkthrough()}
								allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
								allowfullscreen
							></iframe>
						</div>
					</div>

					{#if desktopShortcuts}
						<div class="border-t border-color my-3"></div>
						<!-- list of shortcuts -->
						{#each Object.entries(globalState.settings!.shortcuts.SUBTITLES_EDITOR)
							.concat(Object.entries(globalState.settings!.shortcuts.PREDEFINED_SUBTITLES || {}))
							.concat(Object.entries(globalState.settings!.shortcuts.VIDEO_PREVIEW)) as [action, shortcut] (action)}
							<div
								class="flex items-center justify-between py-1 border-b border-color last:border-0"
							>
								<div class="flex flex-col">
									<span class="text-sm font-medium text-secondary">{actionLabel(action)}</span>
									<span class="text-xs italic font-medium text-secondary">
										{actionDescription(action)}
									</span>
								</div>
								<span class="font-mono bg-accent px-1 rounded-sm"
									>{shortcutLabel(shortcut.keys) || $LL.common.none()}</span
								>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		</div>
	{/if}
	<!-- Surah Selector with Autocomplete -->
	<div class="flex min-w-0 items-center gap-2 ms-auto" class:flex-1={compact}>
		<span class:sr-only={compact} class="shrink-0 text-sm font-medium text-secondary"
			>{$LL.editor.surahLabel()}</span
		>
		<div
			class="min-w-0 w-[200px]"
			class:flex-1={compact}
			onfocusout={() => (surahSearchValue = currentSurahName())}
		>
			<AutocompleteInput
				showEverything
				clearOnFocus
				bind:value={surahSearchValue}
				suggestions={surahSuggestions()}
				placeholder={$LL.editor.searchSurah()}
				icon=""
				onSelect={(val) => handleSurahSelection(val)}
			/>
		</div>
	</div>

	{#if !compact}
		<div class="flex shrink-0 items-center">
			<span class="text-lg font-bold text-accent mx-2">:</span>
		</div>
	{/if}
	<div class="flex shrink-0 items-center gap-2">
		{#if compact}
			<button
				type="button"
				class="grid place-items-center rtl-mirror"
				aria-label={$LL.common.back() + ' · ' + $LL.editor.verseLabel()}
				title={shortcutTitle(
					actionLabel('PREVIOUS_VERSE'),
					globalState.settings?.shortcuts.SUBTITLES_EDITOR.PREVIOUS_VERSE.keys
				)}
				onclick={previous}><Icon name="ChevronLeft" size={16} /></button
			>
		{:else}<span class="text-sm font-medium text-secondary">{$LL.editor.verseLabel()}</span>{/if}
		<input
			type="number"
			min="1"
			placeholder="1"
			class="bg-accent border border-color text-primary rounded-lg px-3 py-2 text-sm font-medium text-center w-20"
			max={Quran.getVerseCount(subtitlesEditorState().selectedSurah)}
			aria-label={$LL.editor.verseLabel()}
			inputmode="numeric"
			value={subtitlesEditorState().selectedVerse}
			onfocus={(event) => event.currentTarget.select()}
			onkeydown={(event) => {
				if (event.key === 'Enter') event.currentTarget.blur();
			}}
			oninput={(event) => {
				if (event.currentTarget.validity.valid && event.currentTarget.value)
					commitVerse(event.currentTarget);
			}}
			onchange={(event) => commitVerse(event.currentTarget)}
		/>
		{#if compact}<button
				type="button"
				class="grid place-items-center rtl-mirror"
				aria-label={$LL.common.next() + ' · ' + $LL.editor.verseLabel()}
				title={shortcutTitle(
					actionLabel('NEXT_VERSE'),
					globalState.settings?.shortcuts.SUBTITLES_EDITOR.NEXT_VERSE.keys
				)}
				onclick={next}><Icon name="ChevronRight" size={16} /></button
			>{/if}
	</div>
</section>

<style>
	.compact {
		gap: 0.25rem;
		padding: 0;
		border: 0;
		background: transparent;
	}
	.compact > div {
		gap: 0;
	}
	.compact button {
		width: 2.5rem;
		height: 2.75rem;
		color: var(--text-primary);
	}
	.compact input {
		width: 3.1rem;
		padding: 0.25rem;
	}
	.compact :global(input) {
		height: 2.6rem;
		font-size: 1rem;
	}
	.compact :global(.autocomplete-dropdown) {
		min-width: min(16rem, 70vw);
		max-height: min(15rem, max(5rem, calc(var(--visible-height, 100dvh) * 0.6 - 8rem)));
		z-index: 60;
	}
</style>
