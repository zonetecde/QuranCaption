<script lang="ts">
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import {
		getTranscriptReferenceInlineStyledSegments,
		getTranscriptReferenceRenderParts,
		toggleSpeechInlineStyles
	} from '$lib/render/transcriptReferences';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		getInlineStyleCss,
		getInlineStyleFlagsForWordIndex,
		tokenizeTranslationText
	} from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import TranslationWordSelector from './translation/TranslationWordSelector.svelte';

	let {
		subtitle,
		isPlaying = false,
		onPlaybackToggle
	}: {
		subtitle: SpeechClip;
		isPlaying?: boolean;
		onPlaybackToggle?: () => void;
	} = $props();
	const project = globalState.currentProject!;
	const translationsEditorState = $derived(project.projectEditorState.translationsEditor);
	let renderVersion = $state(0);
	const renderParts = $derived.by(() => {
		void renderVersion;
		const mushafStyle = String(
			globalState.getStyle('arabic-quran', 'mushaf-style')?.value ?? 'Uthmani'
		);
		const fontFamily = String(globalState.getStyle('arabic-quran', 'font-family')?.value ?? 'QPC2');
		return getTranscriptReferenceRenderParts(subtitle.parts, mushafStyle, fontFamily);
	});
	$effect(() => {
		for (const part of renderParts) if (part.font) QPCFontProvider.loadEditorPages(part.font);
	});
	const styledWords = $derived.by(() => {
		let wordIndex = 0;
		return renderParts.flatMap((part) => {
			const tokens = part.isQuran
				? [{ text: part.text, wordIndex: 0 }]
				: tokenizeTranslationText(part.text);
			return tokens.flatMap((token) => {
				if (token.wordIndex === null) return [];
				const flags = getInlineStyleFlagsForWordIndex(part.inlineStyleRuns ?? [], token.wordIndex);
				return [
					{
						text: token.text,
						wordIndex: wordIndex++,
						lineBreak: flags.lineBreak,
						style: part.extraCss + ' ' + getInlineStyleCss(flags)
					}
				];
			});
		});
	});

	/**
	 * Applique les styles actifs à une plage de mots arabes avec historique.
	 * @param {number} start Index du premier mot sélectionné.
	 * @param {number} end Index du dernier mot sélectionné.
	 * @returns {void}
	 */
	function applyInlineStyles(start: number, end: number): void {
		const state = translationsEditorState;
		getProjectSession(project).history.track('style arabic words', () => {
			const byId = new Map(subtitle.parts.map((part) => [part.id, part]));
			toggleSpeechInlineStyles(
				renderParts,
				start,
				end,
				{
					bold: state.inlineStyleBoldEnabled,
					italic: state.inlineStyleItalicEnabled,
					underline: state.inlineStyleUnderlineEnabled,
					lineBreak: state.inlineStyleLineBreakEnabled,
					color: state.inlineStyleColorEnabled ? state.inlineStyleColorValue : null,
					glow: state.inlineStyleGlowEnabled ? state.inlineStyleGlowColorValue : null
				},
				(id, runs) => {
					byId.get(id)!.inlineStyleRuns = runs;
				}
			);
		});
		globalState.updateVideoPreviewUI();
	}

	$effect(() => {
		if (!subtitle.parts.some((part) => part.type === 'quran')) return;
		void prefetchTranscriptReferences([subtitle.parts])
			.then(() => {
				// Les glyphes QPC sont chargés après le verset et ne sont pas réactifs.
				renderVersion += 1;
			})
			.catch((reason) => console.error(reason));
	});
</script>

<div class="relative rounded-xl border border-color bg-accent/70 p-2 sm:p-4">
	<div
		class="noto-sans-arabic text-start leading-[1.9] text-primary"
		dir="auto"
		style="font-size:calc(1.5rem * var(--reading-scale,1));padding-inline:2.25rem"
	>
		{#if translationsEditorState.isInlineStyleMode}
			<TranslationWordSelector
				words={styledWords}
				direction="auto"
				onSelection={applyInlineStyles}
			/>
		{:else}
			{#each renderParts as part (part.id)}
				<span
					class={part.isQuran
						? 'rounded-md bg-emerald-500/10 px-1 text-emerald-100'
						: part.isCitation
							? 'rounded-md bg-amber-500/10 px-1 text-amber-100'
							: ''}
					style={part.extraCss}
					dir={part.isQuran ? 'rtl' : 'auto'}
				>
					{#each getTranscriptReferenceInlineStyledSegments(part) as segment, segmentIndex (segmentIndex)}
						<span style={getInlineStyleCss(segment)}>{segment.text}</span>
					{/each}
				</span>
			{/each}
		{/if}
	</div>
	{#if onPlaybackToggle}
		<button
			type="button"
			class="absolute end-1 top-1 flex size-10 items-center justify-center rounded-full bg-accent text-primary opacity-70 transition-opacity hover:opacity-100"
			aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
			data-translation-playback-clip-id={subtitle.id}
			onclick={onPlaybackToggle}
		>
			<span class="material-icons text-lg">{isPlaying ? 'pause' : 'play_arrow'}</span>
		</button>
	{/if}
</div>

<style>
	.noto-sans-arabic {
		font-family: 'Noto Sans Arabic', sans-serif;
	}

	.noto-sans-arabic :global(.translation-style-flow),
	.noto-sans-arabic :global(.translation-word-style) {
		font-size: inherit;
		line-height: inherit;
	}
</style>
