<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { wordsLocked, wordGesture, wordEditor } from '$lib/editor/styles/wordStyles.svelte';
	import {
		EMPTY_INLINE_STYLE_FLAGS,
		getInlineStyleCss
	} from '$lib/classes/translations/Translation.svelte';
	import { corpusRevision } from '$lib/classes/quran/Quran';
	import QPC from '$lib/services/styles/FontProvider';
	import { listCaptionRuns } from '$lib/render/nativeCaptions';
	import { speechReferences } from '$lib/render/speechCaptions';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { wordLabels as copy } from './wordLabels';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';
	const project = globalState.currentProject!;
	const editor = wordEditor(project);
	const track = $derived(project.content.timeline.getSubtitleTrack());
	let count = $state(60);
	let revision = $state(0);
	const clips = $derived(
		track.clips
			.filter(
				(c) =>
					c instanceof SubtitleClip ||
					c instanceof SpeechClip ||
					c instanceof PredefinedSubtitleClip
			)
			.slice(0, count)
	);
	const bounds = $derived(globalState.exportVerseRange);
	const references = $derived(
		project.kind === 'speech'
			? speechReferences(track.clips.filter((c): c is SpeechClip => c instanceof SpeechClip))
			: undefined
	);
	/** @param {SubtitleClip | PredefinedSubtitleClip | SpeechClip} clip Occurrence.
	 * @param {string} layer Calque. @returns {ReturnType<typeof listCaptionRuns>} Fragments avec leurs polices de page. */
	function listWords(clip: SubtitleClip | PredefinedSubtitleClip | SpeechClip, layer: string) {
		const runs = listCaptionRuns(project, clip, layer, references, bounds);
		for (const font of new Set(runs.map((run) => run.font))) if (font) QPC.loadEditorPages(font);
		return runs;
	}
	const layers = $derived([
		{ name: 'arabic', author: '' },
		...project.content.projectTranslation.addedTranslationEditions,
		{ name: 'verse-number', author: getStyleName('verse-number', $LL) }
	]);
	$effect(() => {
		const speech = clips.filter((c) => c instanceof SpeechClip);
		if (speech.length)
			void prefetchTranscriptReferences(speech.map((c) => c.parts))
				.then(() => revision++)
				.catch(console.error);
	});
</script>

<div class="min-h-0 h-full overflow-y-auto p-3 bg-primary text-primary" data-word-list>
	{#each clips as clip, i (clip.id)}
		<article class="rounded-xl border border-color p-3 mb-2 bg-secondary">
			<header class="text-xs text-secondary mb-2 tabular-nums">
				#{i + 1}
				{#if clip instanceof SubtitleClip}<bdi
						class="ms-2 rounded bg-primary px-1.5 py-0.5"
						dir="ltr">{clip.surah}:{clip.verse}</bdi
					>{/if}
			</header>
			{#each layers as edition (edition.name)}
				{@const locked = wordsLocked(project, edition.name)}
				{#key revision + $corpusRevision}
					{@const runs = listWords(clip, edition.name)}
					{#if runs.some((run) => run.edit)}
						{#if edition.name !== 'arabic'}
							<div class="text-xs text-secondary mt-2">{edition.author || edition.name}</div>
						{/if}
						<div
							class="flex flex-wrap items-baseline"
							dir={edition.name === 'arabic' && project.kind !== 'speech' ? 'rtl' : 'auto'}
							class:arabic={edition.name === 'arabic'}
						>
							{#each runs as run}
								{@const key = run.edit}
								{#if run.text.startsWith('\n')}<span class="basis-full"></span>{/if}
								{#if key}
									{@const flags = { ...EMPTY_INLINE_STYLE_FLAGS, ...run }}
									<button
										type="button"
										data-word={key}
										disabled={locked}
										aria-pressed={editor.selected.includes(key)}
										onclick={(e) => {
											if (e.detail === 0)
												wordGesture(
													project,
													[key],
													editor.multiple || e.ctrlKey || e.metaKey || e.shiftKey
												);
										}}
									>
										<span
											style={getInlineStyleCss(flags)}
											style:font-family={run.font ? run.font + ', Hafs' : undefined}
											>{run.text}</span
										>
									</button>
									{#if flags.lineBreak}<span class="basis-full"></span>{/if}
								{:else if run.text.trim()}
									<span style:font-family={run.font ? run.font + ', Hafs' : undefined}
										>{run.text}</span
									>
								{/if}
								{#if run.text.endsWith('\n') && run.text.length > 1}<span class="basis-full"
									></span>{/if}
							{/each}
						</div>
					{/if}
				{/key}
			{/each}
		</article>
	{:else}<p class="text-secondary text-center text-sm py-4">—</p>
	{/each}
	{#if clips.length === count}<button
			type="button"
			class="btn w-full py-3"
			onclick={() => (count += 60)}>{$copy.more()}</button
		>{/if}
</div>

<style>
	article {
		content-visibility: auto;
		contain-intrinsic-size: auto 100px;
	}
	button[data-word] {
		touch-action: none;
		user-select: none;
		border: 1px solid transparent;
		border-radius: 5px;
		padding: 1px;
		font-size: 1.125rem;
		line-height: 1.55;
		overflow-wrap: anywhere;
	}
	button[data-word]:enabled:hover {
		border-color: var(--accent-primary);
	}
	button[aria-pressed='true'] {
		border-color: var(--accent-primary);
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.55;
	}
	.arabic button {
		padding-inline: 2px;
		font-size: 2rem;
		line-height: 1.7;
	}
</style>
