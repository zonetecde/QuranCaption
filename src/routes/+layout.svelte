<script lang="ts">
	import '../app.css';
	import { globalState } from '$lib/runes/main.svelte';
	import { browser } from '$app/environment';
	import { library } from '$lib/services/translationCatalog.svelte';
	import LL, { locale, setLocale } from '$lib/i18n/i18n-svelte';
	import { isLocale } from '$lib/i18n/i18n-util';
	import { getLocaleDirection } from '$lib/i18n/direction';

	let { children } = $props();

	const currentTheme = $derived(globalState.settings?.persistentUiState?.theme || 'default');

	// Restaure la locale sauvegardée dès que les settings sont chargés
	$effect(() => {
		if (!browser) return;
		const savedLocale = globalState.settings?.persistentUiState?.language;
		if (savedLocale && isLocale(savedLocale)) {
			setLocale(savedLocale);
		}
	});

	$effect(() => {
		if (!browser) return;
		document.documentElement.lang = $locale;
		document.documentElement.dir = getLocaleDirection($locale);
	});

	$effect(() => {
		if (!browser) return;
		const theme = currentTheme;

		// Remove any existing theme- classes
		const currentClasses = Array.from(document.body.classList);
		currentClasses.forEach((cls) => {
			if (cls.startsWith('theme-')) {
				document.body.classList.remove(cls);
			}
		});

		// Add the new theme class if it's not 'default'
		if (theme !== 'default') {
			document.body.classList.add(`theme-${theme}`);
		}

		// Apply intensity
		const intensity = globalState.settings?.persistentUiState?.themeIntensity ?? 100;
		document.body.style.setProperty('--theme-intensity', `${intensity}%`);
		document.body.classList.toggle(
			'dimmed-modal-backdrop',
			globalState.settings?.persistentUiState.dimmedModalBackdrop ?? false
		);
	});
</script>

{@render children()}

{#if library.progress.qpc2 !== undefined}
	<div
		role="status"
		class="pointer-events-none fixed bottom-4 end-4 z-[9999] max-w-[85vw] rounded-xl border border-color bg-secondary px-4 py-3 text-sm text-primary shadow-xl"
	>
		QPC V2 · {$LL.settings.mediaDependencies.phase.downloading()}
		{library.progress.qpc2} %
		<progress
			class="block h-1 w-full mt-2 accent-accent-primary"
			max="100"
			value={library.progress.qpc2}
			aria-label="QPC V2"
		></progress>
	</div>
{/if}
