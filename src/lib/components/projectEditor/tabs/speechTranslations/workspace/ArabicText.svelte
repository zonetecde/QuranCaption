<script lang="ts">
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { getTranscriptReferenceRenderParts } from '$lib/render/transcriptReferences';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';

	let { subtitle }: { subtitle: SpeechClip } = $props();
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
		style="font-size:calc(1.5rem * var(--reading-scale,1));"
	>
		{#each renderParts as part (part.id)}
			<span
				class={part.isQuran
					? 'rounded-md bg-emerald-500/10 px-1 text-primary'
					: part.isCitation
						? 'rounded-md bg-amber-500/10 px-1 text-primary'
						: ''}
				style={part.extraCss}
				dir={part.isQuran ? 'rtl' : 'auto'}
			>
				{part.text}
			</span>
		{/each}
	</div>
</div>
