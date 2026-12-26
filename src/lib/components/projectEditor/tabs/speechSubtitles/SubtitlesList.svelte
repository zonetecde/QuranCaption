<script lang="ts">
	import { panelContext } from '../../panelContext.svelte';
	import { meetsMinimum, passageKey } from '../passageList';
	import EmptySearch from '../EmptySearch.svelte';
	import PassageStatus from '../PassageStatus.svelte';
	import { getSubtitlePreviewStart } from '$lib/services/subtitles/SubtitleNavigation';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { Clip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { clock, desk } from '../subtitlesEditor/desk';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { display } from '$lib/runes/display.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { tick, untrack } from 'svelte';
	import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
	import { getTranscriptReferenceRenderParts } from '$lib/render/transcriptReferences';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';

	const TRANSCRIPT_LIST_PAGE_SIZE = 80;
	const AUTO_SCROLL_THROTTLE_MS = 250;

	let listElement: HTMLDivElement | null = $state(null);
	let referenceRenderVersion = $state(0);
	let lastTranscriptId = 0;
	let lastAutoScrollAt = 0;
	let visibleClipCount = $state(TRANSCRIPT_LIST_PAGE_SIZE);
	let currentTranscriptId: number | null = $state(null);

	const allClips = $derived(() => {
		return globalState.getSpeechTrack.clips;
	});

	let searching = $state(false);
	let searchInput = $state<HTMLInputElement>();
	const passageContext = $derived(panelContext(globalState.currentProject!, 'passages'));
	const progress = $derived(globalState.currentProject!.detail.transcriptionProgress);
	const filteredClips = $derived.by(() => {
		const min = globalState.getSubtitlesEditorState.minWordCount;
		const term = passageKey(passageContext.query.trim());
		if (!min && !term) return allClips();
		return allClips().filter((clip) => {
			if (!(clip instanceof SpeechClip)) return false;
			const text = clip.text.trim();
			return (
				meetsMinimum(text ? text.split(/\s+/).length : 0, min) && passageKey(text).includes(term)
			);
		});
	});
	const numbers = $derived(new Map(globalState.getSpeechClips.map((clip, i) => [clip.id, i + 1])));
	const visibleClips = $derived(filteredClips.slice(0, visibleClipCount));

	/**
	 * Résout les versets et citations après le chargement du corpus arabe.
	 * @param {SpeechClip} clip Segment à afficher.
	 * @returns {ReturnType<typeof getTranscriptReferenceRenderParts>} Portions lisibles.
	 */
	function getDisplayedTextParts(
		clip: SpeechClip
	): ReturnType<typeof getTranscriptReferenceRenderParts> {
		void referenceRenderVersion;
		return getTranscriptReferenceRenderParts(clip.parts, 'Uthmani', 'Hafs').map((part) =>
			part.isQuran && part.suffix
				? {
						...part,
						text: part.text.slice(0, -part.suffix.length) + ' ' + part.quranReference!.verse
					}
				: part
		);
	}

	$effect(() => {
		const texts = visibleClips
			.filter((clip): clip is SpeechClip => clip instanceof SpeechClip)
			.map((clip) => clip.parts);
		void prefetchTranscriptReferences(texts)
			.then(() => {
				referenceRenderVersion += 1;
			})
			.catch((error) => console.error('Failed to load transcript references:', error));
	});

	/** Étend la liste visible à la page suivante. @returns {void} */
	function loadMoreVisibleClips(): void {
		visibleClipCount = Math.min(filteredClips.length, visibleClipCount + TRANSCRIPT_LIST_PAGE_SIZE);
	}

	/** Inclut le segment actif dans la fenêtre visible. @param {number} transcriptId Identifiant du segment. @returns {void} */
	function ensureTranscriptRendered(transcriptId: number): void {
		const index = filteredClips.findIndex((clip) => clip.id === transcriptId);
		if (index === -1 || index < visibleClipCount) return;
		visibleClipCount = Math.min(filteredClips.length, index + TRANSCRIPT_LIST_PAGE_SIZE);
	}

	/** Affiche la page suivante près du bas de la liste. @param {Event} event Défilement de la liste. @returns {void} */
	function handleScroll(event: Event): void {
		const list = event.currentTarget as HTMLDivElement;
		if (list.scrollTop + list.clientHeight < list.scrollHeight - 600) return;
		loadMoreVisibleClips();
	}

	/** Ouvre le segment dans le compositeur. @param {Clip} clip Segment choisi. @returns {void} */
	function selectClip(clip: Clip): void {
		const editorState = globalState.getSubtitlesEditorState;
		if (clip instanceof SpeechClip) {
			if (editorState.editSubtitle?.id === clip.id) {
				editorState.editSubtitle = null;
				onPick?.();
				return;
			}
			editorState.editSubtitle = clip;
		} else {
			editorState.editSubtitle = null;
		}

		const seek = getSubtitlePreviewStart(globalState.currentProject!, clip);
		globalState.getTimelineState.cursorPosition = seek;
		globalState.getTimelineState.movePreviewTo = seek;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
		onPick?.();
	}

	$effect(() => {
		const _cursor = globalState.getTimelineState.cursorPosition;
		const _clipCount = allClips().length;
		const current = untrack(() =>
			globalState.getSpeechTrack.getCurrentSubtitleToDisplay(
				globalState.getTimelineState.cursorPosition
			)
		);
		currentTranscriptId = current?.id ?? null;
	});

	$effect(() => {
		const _clipCount = allClips().length;
		const list = listElement;
		if (list) list.scrollTop = passageContext.query || display.compact ? 0 : list.scrollHeight;
	});

	$effect(() => {
		if (!passageContext.follow) {
			lastTranscriptId = 0;
			return;
		}
		const transcriptId =
			globalState.getSubtitlesEditorState.editSubtitle?.id ?? currentTranscriptId;
		if (!transcriptId || !globalState.getVideoPreviewState.isPlaying) return;
		if (transcriptId === lastTranscriptId) return;

		ensureTranscriptRendered(transcriptId);
		const now = Date.now();
		if (now - lastAutoScrollAt < AUTO_SCROLL_THROTTLE_MS) return;
		lastAutoScrollAt = now;
		lastTranscriptId = transcriptId;

		const timer = setTimeout(() => {
			const target = listElement?.querySelector(
				`[data-transcript-id="${transcriptId}"]`
			) as HTMLElement | null;
			target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
		}, 0);
		return () => clearTimeout(timer);
	});
	let { onPick }: { onPick?: () => void } = $props();
</script>

<div class="flex min-h-0 flex-1 flex-col bg-secondary text-primary">
	<header class="shrink-0 space-y-2 border-b border-color px-4 py-2.5">
		<div class="flex items-center gap-2 text-sm">
			<span class="text-accent"><Icon name="Subtitles" size={16} /></span>
			<h3 class="truncate font-semibold">{$LL.editor.subtitles()}</h3>
			<span class="rounded bg-accent px-1.5 text-xs text-secondary">{filteredClips.length}</span>
			{#if display.compact}
				<button class="ms-auto size-9" aria-label={$LL.common.close()} onclick={onPick}
					><Icon name="X" /></button
				>
			{:else}
				<button
					class="ms-auto flex size-8 cursor-pointer items-center justify-center rounded text-secondary hover:bg-accent"
					aria-label={$desk.search()}
					aria-expanded={searching || !!passageContext.query}
					onclick={async () => {
						searching = !searching && !passageContext.query;
						if (!searching) passageContext.query = '';
						await tick();
						searchInput?.focus();
					}}><Icon name="Search" /></button
				>
			{/if}
		</div>
		<div class="flex justify-between gap-2 text-xs text-secondary">
			{$LL.editor.transcriptionProgress()} <b class="text-accent">{progress}%</b>
		</div>
		<div class="h-1 overflow-hidden rounded-full bg-accent">
			<div class="h-full bg-accent-primary" style:width={progress + '%'}></div>
		</div>
		{#if searching || passageContext.query || display.compact}
			<label class="flex items-center gap-2 rounded-md bg-accent px-2 text-secondary">
				<Icon name="Search" size={15} />
				<input
					type="search"
					class="h-9 min-w-0 flex-1 text-sm text-primary outline-none"
					bind:this={searchInput}
					bind:value={passageContext.query}
					placeholder={$desk.search()}
					aria-label={$desk.search()}
				/>
			</label>
		{/if}
		<label class="flex items-center gap-2 text-xs text-secondary">
			{$LL.editor.minWordsLabel()}
			<input
				type="number"
				class="h-7 w-14 rounded bg-accent px-2 text-primary"
				bind:value={globalState.getSubtitlesEditorState.minWordCount}
				min="0"
			/>
		</label>
		{#if !passageContext.follow}<button
				class="text-xs text-accent-primary"
				onclick={() => {
					passageContext.follow = true;
				}}>{$LL.common.followPlayhead()}</button
			>{/if}
	</header>

	<div
		class="flex-1 overflow-y-auto"
		bind:this={listElement}
		onwheel={() => {
			if (globalState.getVideoPreviewState.isPlaying) passageContext.follow = false;
		}}
		ontouchmove={() => {
			if (globalState.getVideoPreviewState.isPlaying) passageContext.follow = false;
		}}
		onscroll={handleScroll}
	>
		{#each visibleClips as clip (clip.id)}
			{@const isTranscript = clip instanceof SpeechClip}
			{@const isSelected = globalState.getSubtitlesEditorState.editSubtitle?.id === clip.id}
			{@const isCurrent = currentTranscriptId === clip.id}
			<div
				data-transcript-id={clip.id}
				role="button"
				tabindex="0"
				class="cursor-pointer border-b border-color px-4 py-2.5 hover:bg-accent"
				class:active={isSelected}
				aria-pressed={isSelected}
				aria-current={isCurrent ? 'time' : undefined}
				onclick={() => selectClip(clip)}
				onkeydown={(event) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						selectClip(clip);
					}
				}}
			>
				<div class="mb-1 flex items-center justify-between gap-2 text-xs">
					<PassageStatus current={isCurrent} /><strong class="me-auto"
						>{isTranscript ? '#' + numbers.get(clip.id) : $LL.editor.predefinedLabel()}</strong
					>
					<bdi dir="ltr" class="text-secondary">{clock(clip.startTime)} – {clock(clip.endTime)}</bdi
					>
				</div>

				{#if clip instanceof SpeechClip}
					{@const parts = getDisplayedTextParts(clip)}
					<p
						dir="auto"
						class="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]"
					>
						{#each parts as part (part.id)}
							<span
								style={part.isQuran
									? 'font-family: Hafs, serif; unicode-bidi: isolate;'
									: part.extraCss}
								class={part.isQuran ? 'text-emerald-200' : part.isCitation ? 'text-amber-200' : ''}
								>{part.isQuran ? `{${part.text}}` : part.text}</span
							>
						{/each}
					</p>

					{#if Object.keys(clip.translations).length > 0}
						<div class="mt-3 flex flex-col gap-2 border-t border-[var(--border-color)] pt-3">
							{#each Object.entries(clip.translations) as [translation, value] (translation)}
								{#if value instanceof SpeechTranslation}
									<div class="flex items-start gap-2">
										<span
											class="monospaced shrink-0 rounded border border-[var(--border-color)] bg-[var(--bg-accent)] px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase text-[var(--text-thirdly)]"
										>
											{translation.slice(0, 3)}
										</span>
										<span dir="auto" class="text-sm leading-relaxed text-[var(--text-secondary)]">
											{globalState.getProjectTranslation.resolveStructuredTranslationText(
												globalState.getProjectTranslation.getEditionFromName(translation),
												clip,
												value,
												true
											)}
										</span>
									</div>
								{/if}
							{/each}
						</div>
					{/if}
				{/if}
			</div>{:else}{#if passageContext.query || globalState.getSubtitlesEditorState.minWordCount}<EmptySearch
					filters
					clear={() => {
						passageContext.query = '';
						globalState.getSubtitlesEditorState.minWordCount = 0;
					}}
				/>{/if}{/each}
	</div>
</div>

<style>
	[data-transcript-id] {
		border-inline-start: 3px solid transparent;
	}
	.active {
		border-inline-start-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
	}
	.active strong {
		color: var(--accent-primary);
	}
</style>
