<script lang="ts">
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { studioPresets } from '$lib/i18n/studioPresets';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		markerStyles,
		surahStyles,
		surahCalligraphy,
		verseMarker,
		verseMarkerFont
	} from '$lib/classes/quran/calligraphy';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { corpusRevision } from '$lib/classes/quran/Quran';
	import { getVerseWordCount } from '$lib/core/quran';

	let {
		surah,
		value,
		onChange
	}: {
		surah: boolean;
		value: unknown;
		onChange: (choice: string) => void;
	} = $props();

	let status = $state<'loading' | 'ready' | 'failed'>('loading');
	const project = $derived(globalState.currentProject);
	const current = $derived.by(() => {
		const track = project?.content.timeline.getSubtitleTrack();
		return surah && track && 'getCurrentSurah' in track
			? Math.max(1, track.getCurrentSurah(globalState.getTimelineState.cursorPosition))
			: 1;
	});
	const choices = $derived(surah ? Object.keys(surahStyles) : ['default', ...markerStyles]);
	let expanded = $state(false);
	const visible = $derived(
		expanded
			? choices
			: choices.indexOf(String(value)) >= 8
				? [...choices.slice(0, 7), String(value)]
				: choices.slice(0, 8)
	);
	const sample = $derived.by(() => {
		void $corpusRevision;
		const target = project?.kind === 'speech' ? 'arabic-quran' : 'arabic';
		const family =
			!surah &&
			project?.content.videoStyle.getStylesOfTarget(target).findStyle('font-family')?.value;
		if (family === 'QPC1' || family === 'QPC2') {
			const version = family === 'QPC1' ? '1' : '2';
			const text = QPCFontProvider.getQuranVerseNumberGlyph(
				1,
				7,
				getVerseWordCount(1, 7) - 1,
				version
			);
			if (text) return { font: QPCFontProvider.getFontNameForVerse(1, 7, version), text };
		}
		return { font: 'Hafs', text: '٧' };
	});
	$effect(() => {
		if (!surah) QPCFontProvider.loadEditorPages(sample.font);
	});

	/** @returns {Promise<void>} Les choix intégrés restent disponibles en cas d'échec. */
	async function load(): Promise<void> {
		status = 'loading';
		try {
			await QPCFontProvider.loadCalligraphy();
			status = 'ready';
		} catch {
			status = 'failed';
		}
	}
	onMount(() => {
		void load();
		/** @param {Event} event Pack réinstallé. @returns {void} Recharge les aperçus. */
		function reload(event: Event): void {
			if ((event as CustomEvent).detail === 'calligraphy') void load();
		}
		window.addEventListener('qc-resource', reload);
		return () => window.removeEventListener('qc-resource', reload);
	});
</script>

<div class="grid min-w-0 gap-1.5 {surah ? 'grid-cols-2' : 'grid-cols-3'}">
	{#each visible as choice (choice)}
		{@const active = value === choice}
		{@const builtin = surah ? !choice.startsWith('qc-') : choice === 'default'}
		{@const label = surah ? surahStyles[choice] : builtin ? $LL.common.default() : choice}
		{#if builtin || status === 'ready'}
			{@const item = surah
				? surahCalligraphy(choice, current)
				: builtin
					? sample
					: { font: verseMarkerFont(choice), text: verseMarker(choice, 7) }}
			<button
				type="button"
				class="relative flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-lg border px-1 pb-1.5 text-primary transition-colors {choice ===
				'qc-surah-header'
					? 'col-span-2'
					: ''} {active
					? 'border-[var(--accent-primary)] bg-[var(--active-surface)]'
					: 'border-color bg-primary hover:bg-[var(--bg-accent)]'}"
				aria-pressed={active}
				aria-label={label}
				title={label}
				onclick={() => onChange(choice)}
			>
				{#if active}
					<span
						class="material-icons-outlined absolute end-1 top-1 text-[15px]! text-[var(--accent-primary)]"
						aria-hidden="true">check_circle</span
					>
				{/if}
				<svg
					class="h-14 w-full"
					viewBox={choice === 'qc-surah-header' ? '0 0 300 56' : surah ? '0 0 150 56' : '0 0 88 56'}
					aria-hidden="true"
				>
					<text
						class:tracking-normal={surah && builtin}
						x="50%"
						y="52%"
						direction="ltr"
						text-anchor="middle"
						dominant-baseline="central"
						fill="currentColor"
						style:font-family={item.font}
						style:font-size={choice === 'qc-surah-header' ? '84px' : surah ? '32px' : '38px'}
						>{item.text}</text
					>
				</svg>
				<span class="max-w-full text-center text-[11px] leading-4">{label}</span>
			</button>
		{/if}
	{/each}
	{#if status === 'ready' && choices.length > 8}
		<button
			type="button"
			class="col-span-full flex items-center justify-center gap-1 rounded-lg py-1 text-xs text-accent hover:bg-[var(--bg-accent)]"
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
		>
			{expanded ? $LL.home.collapse() : `${$studioPresets.more()} (+${choices.length - 8})`}
			<span class="material-icons-outlined text-[16px]!" aria-hidden="true">
				{expanded ? 'expand_less' : 'expand_more'}
			</span>
		</button>
	{/if}
	{#if status !== 'ready'}
		<div role="status" class="col-span-full text-xs text-secondary">
			{#if status === 'loading'}{$LL.common.loading()}{:else}
				{$LL.settings.resources.failure()}
				<button type="button" class="underline" onclick={load}>{$LL.common.retry()}</button>
			{/if}
		</div>
	{/if}
</div>
