<script lang="ts">
	import '../app.css';
	import { mushafNames } from '$lib/services/styles/FontProvider';
	import TaskTray from '$lib/components/modals/TaskTray.svelte';
	import CrashReport from '$lib/components/modals/CrashReport.svelte';
	import { invoke, isTauri } from '@tauri-apps/api/core';
	import { isIOS, isMobile } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { browser } from '$app/env';
	import { library } from '$lib/services/translations/translationCatalog.svelte';
	import LL, { locale, setLocale } from '$lib/i18n/i18n-svelte';
	import { isLocale } from '$lib/i18n/i18n-util';
	import { getLocaleDirection } from '$lib/i18n/direction';

	import FirstLaunchSetup from '$lib/components/home/FirstLaunchSetup.svelte';

	let { children } = $props();
	let pointerFocus = false;
	if (
		browser &&
		import.meta.env.TAURI_ENV_PLATFORM === 'ios' &&
		import.meta.env.VITE_IOS_SMOKE === '1' &&
		window === window.parent
	) {
		void import('../../tests/ios/session').then(({ checkSession }) =>
			checkSession(() => (ready = true))
		);
	}
	// Ne pas initialiser les raccourcis, le routeur de projets ni les paramètres avant validation.
	let ready = $state(!browser || window.parent !== window || location.pathname === '/exporter');
	const main =
		browser && window.parent === window && location.pathname !== '/exporter' && isTauri() && !isIOS;
	$effect(() => {
		if (!main || isMobile || !ready) return;
		const tab =
			globalState.currentProject?.projectEditorState.currentTab ??
			(globalState.currentPage === 'batch-workspace' ? 'Batch' : 'Home');
		void invoke('crash_activity', { tab }).catch(() => {});
	});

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
		document.documentElement.classList.toggle('platform-android', isMobile);
		// WebKitGTK décale les signes combinés de Hafs. Garder la police du rendu vidéo intacte.
		if (import.meta.env.TAURI_ENV_PLATFORM === 'linux')
			document.documentElement.style.setProperty(
				'--ui-hafs',
				'HafsSmart, "Scheherazade New", Hafs'
			);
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

<svelte:window
	oncontextmenu={(event) => event.preventDefault()}
	onpointerdowncapture={() => (pointerFocus = true)}
	onkeydowncapture={(event) => {
		// Espace après un clic ne marque pas le début d'une navigation au clavier.
		if (event.key !== ' ') pointerFocus = false;
		document.documentElement.classList.toggle('pointer-space', pointerFocus);
	}}
	onfocusoutcapture={() => document.documentElement.classList.remove('pointer-space')}
/>

{#if ready}
	{@render children()}
	<TaskTray />
	{#if main}<CrashReport />{/if}
{:else}
	<FirstLaunchSetup complete={() => (ready = true)} />
{/if}

<div class="pointer-events-none fixed bottom-4 end-4 z-[9999] max-w-[85vw] space-y-2">
	{#each Object.entries(library.progress) as [id, percent] (id)}
		{#if ready && ['qpc1', 'qpc2', 'qpc4', 'riwayat', 'wbw', 'calligraphy'].includes(id)}
			{@const name =
				id === 'calligraphy'
					? $LL.style.groupArabicCalligraphy()
					: id === 'riwayat'
						? $LL.settings.resources.readings()
						: id === 'wbw'
							? $LL.settings.resources.wbw()
							: id === 'qpc1' || id === 'qpc2'
								? mushafNames[id]
								: 'QPC V4'}
			<div
				role="status"
				class="rounded-xl border border-color bg-secondary px-4 py-3 text-sm text-primary shadow-xl"
			>
				{name} · {$LL.settings.mediaDependencies.phase.downloading()}
				{percent} %
				<progress
					class="block h-1 w-full mt-2 accent-accent-primary"
					max="100"
					value={percent}
					aria-label={name}
				></progress>
			</div>
		{/if}
	{/each}
</div>
