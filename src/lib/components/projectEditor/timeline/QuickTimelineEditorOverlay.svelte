<script lang="ts">
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { androidBackButton } from '$lib/platform/android/back';
	import { display } from '$lib/runes/display.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { moveCursorByFrame, setSubtitleBoundary } from './timelineActions';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import TranscriptComposer from '../tabs/speechSubtitles/TranscriptComposer.svelte';
	import SpeechArabicText from '../tabs/speechTranslations/workspace/ArabicText.svelte';
	import SpeechTranslation from '../tabs/speechTranslations/workspace/translation/Translation.svelte';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		enterManualWordByWordEdit,
		exitManualWordByWordEdit,
		moveManualWordByWordSelection,
		stampManualWordByWordCurrentWordAtCursor
	} from '$lib/services/translations/WbwHelper';
	import { goToSubtitleClip } from '$lib/services/subtitles/SubtitleNavigation';
	import VersePicker from '../selection/VersePicker.svelte';
	import WordsSelector from '../selection/WordsSelector.svelte';
	import TranslationInlineStylePanel from '../tabs/translationsEditor/TranslationInlineStylePanel.svelte';
	import ArabicText from '../tabs/translationsEditor/workspace/ArabicText.svelte';
	import Translation from '../tabs/translationsEditor/workspace/translation/Translation.svelte';
	import { onDestroy } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';

	let { editionName }: { editionName?: string } = $props();
	const quickTimelineEditor = $derived(() => globalState.shared.quickTimelineEditor);
	const clip = $derived(() => {
		const clipId = quickTimelineEditor().clipId;
		if (clipId === null) return null;

		const foundClip = globalState.getSubtitleTrack.getClipById(clipId);
		return isTimedSubtitle(foundClip) ? foundClip : null;
	});

	const clipIndex = $derived(() => {
		const currentClip = clip();
		if (!currentClip) return -1;
		return globalState.getSubtitleTrack.clips.findIndex(
			(trackClip) => trackClip.id === currentClip.id
		);
	});

	const previousSubtitle = $derived(() => {
		if (clipIndex() < 0) return undefined;
		return globalState.getSubtitleTrack.getSubtitleBefore(clipIndex()) ?? undefined;
	});

	const editionsToShow = $derived(() => {
		const editions =
			globalState.currentProject!.content.projectTranslation.addedTranslationEditions;
		const visibleEditions = editions.filter(
			(edition) =>
				!globalState.currentProject!.content.timeline.translations[edition.name]?.locked &&
				(editionName ? edition.name === editionName : edition.showInTranslationsEditor)
		);
		return visibleEditions.length > 0
			? visibleEditions
			: editions.filter(
					(edition) =>
						!editionName &&
						!globalState.currentProject!.content.timeline.translations[edition.name]?.locked
				);
	});

	const speech = $derived(clip() instanceof SpeechClip);
	const isWbwMode = $derived(() => quickTimelineEditor().mode === 'wbw');
	const isSubtitleMode = $derived(() => quickTimelineEditor().mode === 'subtitle');
	const isWbwTimestampMode = $derived(() => quickTimelineEditor().mode === 'wbwTimestamp');

	let words: ReturnType<typeof WordsSelector> | undefined = $state();
	let showCommands = $state(false);
	const commands = $derived($LL.settings.shortcutAction);
	let isOpeningQuickWbwTimestampMode = $state(false);

	$effect(() => {
		if (quickTimelineEditor().active && !clip()) {
			globalState.closeQuickTimelineEditor();
		}
	});

	$effect(() => {
		if (!quickTimelineEditor().active || !isSubtitleMode()) return;

		const editedSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		if (!isTimedSubtitle(editedSubtitle) || editedSubtitle.id !== clip()?.id) {
			globalState.closeQuickTimelineEditor();
		}
	});

	$effect(() => {
		if (!quickTimelineEditor().active || !isWbwTimestampMode() || !clip()) return;
		if (globalState.shared.wbwEdit.active || isOpeningQuickWbwTimestampMode) return;

		const editedSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		// Évite de ré-entrer en mode WBW quand exitManualWordByWordEdit(true) a déjà
		// terminé l'édition et réinitialisé editSubtitle à null.
		if (!isTimedSubtitle(editedSubtitle)) return;

		isOpeningQuickWbwTimestampMode = true;
		void (async () => {
			const requested = clip()!;
			const success = await enterManualWordByWordEdit(requested);
			isOpeningQuickWbwTimestampMode = false;

			if (success || !quickTimelineEditor().active || !isWbwTimestampMode() || clip() !== requested)
				return;

			toast.error(get(LL).editor.cannotEnterWordEditMode());
			globalState.closeQuickTimelineEditor();
		})();
	});

	$effect(() => {
		if (!quickTimelineEditor().active || !isWbwTimestampMode()) return;

		const editedSubtitle = globalState.getSubtitlesEditorState.editSubtitle;
		if (!isTimedSubtitle(editedSubtitle) || editedSubtitle.id !== clip()?.id) {
			globalState.closeQuickTimelineEditor();
		}
	});

	/**
	 * Ferme l'editeur rapide de la timeline.
	 * @returns {void}
	 */
	function closeQuickTimelineEditorOverlay(): void {
		const wasWbwTimestamp = isWbwTimestampMode();

		if (wasWbwTimestamp && globalState.shared.wbwEdit.active) {
			exitManualWordByWordEdit();
		}

		globalState.closeQuickTimelineEditor();

		if (wasWbwTimestamp) {
			setTimeout(() => {
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			}, 0);
		}
	}

	/**
	 * Empêche la timeline sous-jacente d'intercepter la molette quand l'overlay est ouvert.
	 * @param {WheelEvent} event Evenement de molette courant.
	 * @returns {void}
	 */
	function stopTimelineWheelPropagation(event: WheelEvent): void {
		event.stopPropagation();
	}

	/** Ouvre le sous-titre voisin en conservant l'outil actif.
	 * @param {boolean} previous Aller vers le sous-titre précédent.
	 * @returns {void}
	 */
	function navigate(previous: boolean): void {
		const mode = quickTimelineEditor().mode;
		if (!mode || mode === 'wbwTimestamp') return;
		showCommands = false;
		const index = clipIndex();
		if (index < 0) return;

		const targetClip = previous
			? globalState.getSubtitleTrack.getSubtitleBefore(index)
			: globalState.getSubtitleTrack.getSubtitleAfter(index);
		if (!targetClip) return;

		goToSubtitleClip(globalState.currentProject!, targetClip);
		globalState.openQuickTimelineEditor(targetClip.id, mode);
	}

	const keys = $derived(globalState.settings?.shortcuts);
	const quick = $derived(keys?.QUICK);
	$effect(() => {
		if (!desktopShortcuts || !quick) return;
		/** @returns {boolean} La navigation est disponible hors sélection du passage et horodatage. */
		function canNavigate(): boolean {
			return (
				!isWbwTimestampMode() &&
				!globalState.shared.wbwEdit.active &&
				!document.querySelector('[data-quran-passage-selector]')
			);
		}

		return ShortcutService.registerShortcuts([
			{
				key: quick.CLOSE,
				overlay: true,
				allowInInput: true,
				priority: 30,
				enabled: () => !document.querySelector('[data-quran-passage-selector]'),
				onKeyDown: closeQuickTimelineEditorOverlay
			},
			{
				key: quick.PREVIOUS,
				overlay: true,
				repeat: true,
				enabled: canNavigate,
				onKeyDown: () => navigate(true)
			},
			{
				key: quick.NEXT,
				overlay: true,
				repeat: true,
				enabled: canNavigate,
				onKeyDown: () => navigate(false)
			}
		]);
	});

	onDestroy(() => {
		if (quickTimelineEditor().active) {
			closeQuickTimelineEditorOverlay();
		}
	});
</script>

{#snippet tool(icon: string, label: string, action: () => void, binding?: string[])}
	<button
		type="button"
		class="material-icons-outlined shrink-0 size-10 text-lg!"
		aria-label={label}
		title={shortcutTitle(label, binding)}
		onclick={action}>{icon}</button
	>
{/snippet}

{#if clip()}
	{@const current = clip()!}
	{@const previous = previousSubtitle()}
	<div
		class="absolute inset-0 z-[160] overflow-hidden border-t border-color bg-primary/95 backdrop-blur-sm"
		data-quick-editor
		data-shortcut-overlay
		onwheel={desktopShortcuts ? stopTimelineWheelPropagation : undefined}
	>
		<div class="flex h-full min-h-0 flex-col">
			{#if display.touchControls}
				<div
					class="flex shrink-0 items-center bg-secondary text-primary border-b border-color"
					use:androidBackButton={() =>
						showCommands ? (showCommands = false) : closeQuickTimelineEditorOverlay()}
				>
					{@render tool(
						'close',
						$LL.common.close(),
						closeQuickTimelineEditorOverlay,
						quick?.CLOSE.keys
					)}
					<div class="flex flex-1 items-center overflow-x-auto justify-between">
						{#if isWbwTimestampMode()}
							{@render tool(
								'navigate_before',
								commands.FRAME_BACKWARD(),
								() => moveCursorByFrame(-1),
								keys?.TIMELINE.FRAME_BACKWARD.keys
							)}
							{@render tool(
								'navigate_next',
								commands.FRAME_FORWARD(),
								() => moveCursorByFrame(1),
								keys?.TIMELINE.FRAME_FORWARD.keys
							)}
							{@render tool(
								'first_page',
								commands.SET_LAST_SUBTITLE_START(),
								() => setSubtitleBoundary('start', false),
								keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_START.keys
							)}
							{@render tool(
								'last_page',
								commands.SET_LAST_SUBTITLE_END(),
								() => setSubtitleBoundary('end', false),
								keys?.SUBTITLES_EDITOR.SET_LAST_SUBTITLE_END.keys
							)}
						{:else}
							{@render tool(
								'skip_previous',
								$touchTimeline.previousSubtitle(),
								() => navigate(true),
								keys?.QUICK.PREVIOUS.keys
							)}
							{@render tool(
								'skip_next',
								$touchTimeline.nextSubtitle(),
								() => navigate(false),
								keys?.QUICK.NEXT.keys
							)}
						{/if}
						{#if (!speech && isSubtitleMode()) || isWbwTimestampMode()}
							{@render tool(
								'chevron_left',
								commands.SELECT_PREVIOUS_WORD(),
								() => (speech ? moveManualWordByWordSelection(-1) : words?.selectPreviousWord()),
								speech
									? keys?.EDITING.WBW_PREVIOUS.keys
									: keys?.SUBTITLES_EDITOR.SELECT_PREVIOUS_WORD.keys
							)}
							{@render tool(
								'chevron_right',
								commands.SELECT_NEXT_WORD(),
								() => (speech ? moveManualWordByWordSelection(1) : words?.selectNextWord()),
								speech ? keys?.EDITING.WBW_NEXT.keys : keys?.SUBTITLES_EDITOR.SELECT_NEXT_WORD.keys
							)}
						{/if}
						{#if !speech && isSubtitleMode()}
							{@render tool(
								'more_horiz',
								$LL.common.actions(),
								() => (showCommands = !showCommands)
							)}
						{/if}
					</div>
					{#if (!speech && isSubtitleMode()) || isWbwTimestampMode()}
						<button
							type="button"
							class="flex items-center px-2 min-h-10 shrink-0 text-accent text-sm font-bold"
							onclick={() =>
								speech ? stampManualWordByWordCurrentWordAtCursor() : words?.addSubtitle()}
							title={shortcutTitle(
								isWbwTimestampMode() ? $touchTimeline.stampWord() : $LL.common.apply(),
								speech ? keys?.EDITING.WBW_STAMP.keys : keys?.SUBTITLES_EDITOR.ADD_SUBTITLE.keys
							)}
							disabled={isWbwTimestampMode() && !globalState.shared.wbwEdit.active}
						>
							{isWbwTimestampMode() ? $touchTimeline.stampWord() : $LL.common.apply()}
						</button>
					{/if}
				</div>
				{#if showCommands && isSubtitleMode()}
					<div class="absolute inset-0 top-10 z-10 grid grid-cols-2 overflow-auto bg-secondary">
						{#each words?.quickCommands ?? [] as [action, run] (action)}
							<button
								type="button"
								class="min-h-12 border-b border-color text-start p-2 text-sm text-primary"
								onclick={() => {
									showCommands = false;
									void run();
								}}>{commands[action]()}</button
							>
						{/each}
					</div>
				{/if}
			{:else}
				<button
					type="button"
					class="absolute top-0 left-0 h-6 w-6 shrink-0 items-center justify-center rounded-br-lg border border-color bg-accent text-secondary transition hover:text-primary"
					onclick={closeQuickTimelineEditorOverlay}
					aria-label={$LL.common.close()}
					title={shortcutTitle($LL.common.close(), quick?.CLOSE.keys)}
				>
					<span class="material-icons-outlined text-[13px]!">close</span>
				</button>
			{/if}

			<div
				class={`min-h-0 flex-1 ${
					isWbwMode()
						? 'grid grid-cols-1 grid-rows-2 lg:grid-rows-1 lg:grid-cols-[minmax(0,1fr)_340px]'
						: 'flex flex-col'
				}`}
			>
				{#if speech && (isSubtitleMode() || isWbwTimestampMode())}
					<TranscriptComposer />
				{:else if isWbwTimestampMode()}
					<div class="min-h-0 overflow-y-auto">
						<section
							class="flex flex-col gap-3 rounded-xl border border-yellow-400/30 bg-secondary p-3"
						>
							{#if !display.touchControls}<p>{$LL.editor.wbwTimestampGuide()}</p>{/if}
							<div class="min-h-0">
								<WordsSelector bind:this={words} />
							</div>
						</section>
					</div>
				{:else if isSubtitleMode()}
					<div
						class="min-h-0 flex-1 flex flex-col gap-4 rounded-xl border border-color bg-secondary overflow-hidden"
					>
						<VersePicker />
						<div class="min-h-0 flex-1">
							<WordsSelector bind:this={words} />
						</div>
					</div>
				{:else}
					<div class="min-h-0 overflow-y-auto flex flex-col">
						<section
							class="rounded-xl border border-color bg-secondary p-2 pt-4 text-primary space-y-6 flex-1"
						>
							{#if current instanceof SpeechClip}
								<SpeechArabicText subtitle={current} />
							{:else}
								<ArabicText subtitle={current} />
							{/if}

							{#if editionsToShow().length === 0}
								<p class="text-sm text-thirdly">
									{$LL.editor.noTranslationEditionForClip()}
								</p>
							{:else}
								{#each editionsToShow() as edition (edition.name)}
									{#if current instanceof SpeechClip}
										<SpeechTranslation
											{edition}
											subtitle={current}
											previousSubtitle={previous instanceof SpeechClip ? previous : undefined}
										/>
									{:else}
										<Translation
											{edition}
											subtitle={current}
											previousSubtitle={previous instanceof SubtitleClip ? previous : undefined}
										/>
									{/if}
								{/each}
							{/if}
						</section>
					</div>
				{/if}

				{#if isWbwMode()}
					<div
						class="min-h-0 overflow-y-auto border-t border-color bg-secondary lg:border-t-0 lg:border-l flex flex-col"
					>
						<div class="flex-1">
							<TranslationInlineStylePanel />
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	@media (width < 64rem), (any-pointer: coarse) {
		[data-quick-editor] :global([data-word-index]) {
			min-height: 36px;
			min-width: 24px;
		}
		[data-quick-editor] :global([role='presentation']:has(.translation-word)) {
			opacity: 1;
		}
	}
</style>
