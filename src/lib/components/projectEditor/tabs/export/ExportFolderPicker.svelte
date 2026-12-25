<script lang="ts">
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { isAndroid, isIOS, isMobile } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount } from 'svelte';
	import { open } from '@tauri-apps/plugin-dialog';
	import { videoDir, downloadDir, desktopDir } from '@tauri-apps/api/path';
	import { invoke } from '@tauri-apps/api/core';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import toast from 'svelte-5-french-toast';
	const settings = $derived(globalState.settings!.persistentUiState);
	const key = isAndroid ? 'androidExportFolder' : 'videoExportFolder';
	const path = $derived(isIOS ? '' : settings[key] || '');
	let folders = $state<string[]>(isAndroid ? ['', 'Quran Caption', 'Video'] : ['']);
	onMount(() => {
		if (!isMobile)
			void Promise.allSettled([videoDir(), downloadDir(), desktopDir()]).then(
				(results) => (folders = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
			);
	});
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	const choices = $derived([...new Set(['', ...folders, path])]);
	/** @param {string} folder Chemin local ou URI Android. @returns {string} Nom court du dossier. */
	function label(folder: string): string {
		if (!isAndroid)
			return folder.split(/[/\\]/).filter(Boolean).at(-1) || 'Quran Caption / exports';
		if (folders.includes(folder)) return folder ? 'Download/' + folder : 'Download';
		return decodeURIComponent(folder.split('/').at(-1)!);
	}
	/** @param {string} next Destination choisie. @returns {Promise<void>} Persistance après validation. */
	async function change(next: string) {
		try {
			if (next === 'pick') {
				const selected = isAndroid
					? await invoke<string>('pick_android_export_folder')
					: await open({ directory: true, multiple: false, defaultPath: path || undefined });
				if (!selected) return;
				next = selected;
			}
			settings[key] = next;
			await Settings.save();
		} catch (error) {
			toast.error(String(error));
		}
	}
</script>

<label>
	{$LL.export.desk.save()}
	<button
		class="destination"
		disabled={isIOS}
		title={path || label(path)}
		aria-haspopup="menu"
		aria-expanded="false"
		onclick={(event) => menu?.show(event)}
	>
		<Icon name="FolderOpen" size={16} /><span class="flex-1 truncate text-start">{label(path)}</span
		>{#if !isIOS}<Icon name="ChevronDown" size={14} />{/if}
	</button>
</label>
<ContextMenu bind:this={menu}>
	{#each choices as folder}
		<Item title={folder || label(folder)} onclick={() => change(folder)}>
			<Icon name="FolderOpen" size={16} />
			<span class="flex-1 truncate">{label(folder)}</span>
			{#if folder === path}<Icon name="Check" size={16} />{/if}
		</Item>
	{/each}
	<li role="separator" class="my-1 border-t border-color"></li>
	<Item onclick={() => change('pick')}
		><Icon name="Plus" size={16} />{$LL.export.desk.folder()}</Item
	>
</ContextMenu>

<style>
	label button.destination {
		background: var(--bg-primary);
		border: 1px solid var(--line);
		padding-inline: 10px;
		height: 38px;
		color: var(--text-primary);
	}
	label button.destination:hover,
	label button.destination:global([aria-expanded='true']) {
		border-color: var(--blue);
	}
</style>
