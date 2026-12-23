<script lang="ts">
	import { VersionService, playStoreUrl } from '$lib/services/app/VersionService.svelte';
	import { discover } from '$lib/services/project/migration/transfer';
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { updateLabels } from '$lib/i18n/updateLabels';
	import { isAndroid } from '$lib/platform/capabilities';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import ModalManager from '../modals/ModalManager';

	import { preferences as t } from '$lib/i18n/preferences';
	import Icon from '../shared/Icon.svelte';
	import { openDiscord } from './Support.svelte';

	let {
		go,
		migrate
	}: {
		migrate: (scan: Awaited<ReturnType<typeof discover>> | 'previews') => void;
		go: (id: 'bug' | 'idea' | 'review' | 'support') => void;
	} = $props();
	const entries = [
		['Discord', 'discord'],
		['Bug', 'bug'],
		['Bulb', 'idea'],
		['Star', 'review'],
		['Heart', 'support']
	] as const;
	let version = $state('');
	let pending = $state.raw<Awaited<ReturnType<typeof discover>>>();
	onMount(() => {
		void VersionService.getAppVersion().then((value) => (version = value));
		if (!localStorage.getItem('migration-v4-complete'))
			void discover(true).then((scan) => {
				pending = scan;
				if (!scan.sources.length && !scan.denied.length)
					localStorage.setItem('migration-v4-complete', '1');
			});
	});

	/** @param {MouseEvent} event Bouton de vérification. @returns {Promise<void>} Affiche uniquement une offre disponible. */
	async function check(event: MouseEvent) {
		const button = event.currentTarget as HTMLButtonElement;
		const result = await VersionService.checkForUpdates();
		if (result?.update && button.isConnected)
			await ModalManager.newUpdateModal('check', result.update);
	}
</script>

<div class="flex items-center gap-[15px] mb-[26px]">
	<img src="favicon.png" alt="" width="50" height="50" />
	<div>
		<h3 class="text-[15px] font-semibold tracking-tight">Quran Caption</h3>
		<p class="text-xs text-secondary">{$LL.settings.versionLabel({ version })}</p>
	</div>
</div>
<p class="pref-desc">{$LL.settings.aboutDescription()}</p>
<button
	type="button"
	class="pref-entry"
	onclick={check}
	disabled={VersionService.checkState === 'checking'}
>
	<Icon name="Download" size={18} />
	<span>{$updateLabels.checkForUpdates()}</span>
	<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
</button>
<button type="button" class="pref-entry" onclick={() => ModalManager.newUpdateModal('history')}>
	<Icon name="Clock" size={18} />
	<span>{$updateLabels.updateHistory()}</span>
	<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
</button>
{#if isAndroid}
	<button
		type="button"
		class="pref-entry"
		onclick={() => openUrl(playStoreUrl).catch(console.error)}
	>
		<Icon name="Play" size={18} />
		<span>{$updateLabels.openGooglePlay()}</span>
		<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
	</button>
{/if}
{#if pending?.sources.length}
	<button type="button" class="pref-entry" onclick={() => migrate(pending!)}>
		<Icon name="Copy" size={18} />
		<span>{$LL.home.migration.entry()}</span>
		<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
	</button>
{/if}
<button type="button" class="pref-entry" onclick={() => migrate('previews')}>
	<Icon name="Images" size={18} />
	<span>{$LL.home.migration.fillPreviews()}</span>
	<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
</button>
{#each entries as [icon, id]}
	<button class="pref-entry" onclick={() => (id === 'discord' ? openDiscord() : go(id))}>
		<svg width="18" height="18" aria-hidden="true"
			><use href={'/ui/icons/settings-icons.svg#' + icon} /></svg
		>
		<span>{id === 'discord' ? $LL.settings.joinDiscord() : $t[id]()}</span>
		<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
	</button>
{/each}
