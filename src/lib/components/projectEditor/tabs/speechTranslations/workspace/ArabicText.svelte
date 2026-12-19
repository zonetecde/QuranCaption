<script lang="ts">
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { getTranscriptReferenceRenderParts } from '$lib/render/transcriptReferences';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';

	let {
		subtitle,
		isPlaying = false,
		onPlaybackToggle
	}: {
		subtitle: SpeechClip;
		isPlaying?: boolean;
		onPlaybackToggle?: () => void;
	} = $props();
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
				{part.text}
			</span>
		{/each}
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
