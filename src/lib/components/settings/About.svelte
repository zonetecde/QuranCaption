<script lang="ts">
	import { VersionService, playStoreUrl } from '$lib/services/app/VersionService.svelte';
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { updateLabels } from '$lib/i18n/updateLabels';
	import { isAndroid } from '$lib/platform/capabilities';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import ModalManager from '../modals/ModalManager';

	import { preferences as t } from '$lib/i18n/preferences';
	import Icon from '../shared/Icon.svelte';
	import { openDiscord } from './Support.svelte';

	let { go }: { go: (id: 'bug' | 'idea' | 'review' | 'support') => void } = $props();
	const entries = [
		['Discord', 'discord'],
		['Bug', 'bug'],
		['Bulb', 'idea'],
		['Star', 'review'],
		['Heart', 'support']
	] as const;
	let version = $state('');
	onMount(async () => {
		version = await VersionService.getAppVersion();
	});
</script>

<div class="flex items-center gap-[15px] mb-[26px]">
	<img src="favicon.png" alt="" width="50" height="50" />
	<div>
		<h3 class="text-[15px] font-semibold tracking-tight">Quran Caption</h3>
		<p class="text-xs text-secondary">{$LL.settings.versionLabel({ version })}</p>
	</div>
</div>
<p class="pref-desc">{$LL.settings.aboutDescription()}</p>
<button type="button" class="pref-entry" onclick={() => ModalManager.newUpdateModal('check')}>
	<span class="material-icons-outlined" aria-hidden="true">system_update</span>
	<span>{$updateLabels.checkForUpdates()}</span>
	<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
</button>
<button type="button" class="pref-entry" onclick={() => ModalManager.newUpdateModal('history')}>
	<span class="material-icons-outlined" aria-hidden="true">history</span>
	<span>{$updateLabels.updateHistory()}</span>
	<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
</button>
{#if isAndroid}
	<button
		type="button"
		class="pref-entry"
		onclick={() => openUrl(playStoreUrl).catch(console.error)}
	>
		<span class="material-icons-outlined" aria-hidden="true">shop</span>
		<span>{$updateLabels.openGooglePlay()}</span>
		<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
	</button>
{/if}
{#each entries as [icon, id]}
	<button class="pref-entry" onclick={() => (id === 'discord' ? openDiscord() : go(id))}>
		<svg width="18" height="18" aria-hidden="true"
			><use href={'/ui/icons/settings-icons.svg#' + icon} /></svg
		>
		<span>{id === 'discord' ? $LL.settings.joinDiscord() : $t[id]()}</span>
		<div class="rtl-mirror text-secondary"><Icon name="ChevronRight" size={15} /></div>
	</button>
{/each}
