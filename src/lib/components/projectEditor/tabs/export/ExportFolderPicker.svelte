<script lang="ts">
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
	const id = $props.id();
	const choices = $derived([...new Set(['', ...folders])]);
	const display = $derived(isAndroid && path ? label(path) : path);
	let draft = $state<string>();
	let expanded = $state(false);
	let active = $state(-1);
	let input: HTMLInputElement;

	/** @param {string} folder Chemin local ou URI Android. @returns {string} Nom court du dossier. */
	function label(folder: string): string {
		if (!isAndroid)
			return folder.split(/[/\\]/).filter(Boolean).at(-1) || 'Quran Caption / exports';
		if (folder.startsWith('content://')) return decodeURIComponent(folder.split('/').at(-1)!);
		return folder ? 'Download/' + folder : 'Download';
	}

	/** @param {string} [next] Destination choisie, ou sélecteur système si absente. @returns {Promise<void>} Persistance du choix. */
	async function change(next?: string) {
		draft = undefined;
		expanded = false;
		active = -1;
		input.blur();
		try {
			if (next === undefined) {
				const selected = isAndroid
					? await invoke<string>('pick_android_export_folder')
					: await open({ directory: true, multiple: false, defaultPath: path || undefined });
				if (!selected) return;
				next = selected;
			}
			if (next === path) return;
			settings[key] = next;
			await Settings.save();
		} catch (error) {
			toast.error(String(error));
		}
	}

	/** @returns {void} Valide la saisie sans remplacer une URI Android par son libellé. */
	function commit() {
		if (!expanded) return;
		let next = draft?.trim();
		if (next === undefined || next === display) next = path;
		else if (isAndroid) {
			next = next
				.replace(/^Download\/?$/, '')
				.replace(/^Download\//, '')
				.trim();
			if (/[<>:"/\\|?*]/.test(next) || next === '.' || next === '..') {
				toast.error($LL.home.projectNameInvalidCharacters());
				next = path;
			}
		}
		void change(next);
	}

	/** @param {KeyboardEvent} event Touche du champ. @returns {void} Navigue entre les raccourcis et la saisie libre. */
	function navigate(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			expanded = true;
			active = Math.max(
				-1,
				Math.min(choices.length, active + (event.key === 'ArrowDown' ? 1 : -1))
			);
		} else if (event.key === 'Enter') {
			if (active < 0) commit();
			else void change(choices[active]);
		} else if (event.key === 'Escape') void change(path);
		else return;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

<div class="relative">
	<label>
		{$LL.export.desk.save()}
		<span class="relative flex items-center">
			<span class="absolute start-3 pointer-events-none"><Icon name="FolderOpen" size={16} /></span>
			<input
				bind:this={input}
				type="text"
				role="combobox"
				aria-controls={id}
				aria-expanded={expanded}
				aria-activedescendant={active >= 0 ? id + '-' + active : undefined}
				autocomplete="off"
				spellcheck="false"
				disabled={isIOS}
				title={path || label(path)}
				placeholder={label('')}
				value={draft ?? display}
				onfocus={() => {
					expanded = true;
					input.select();
				}}
				oninput={() => {
					draft = input.value;
					active = -1;
				}}
				onkeydown={navigate}
				onblur={commit}
			/>
			{#if !isIOS}<span class="absolute end-3 pointer-events-none"
					><Icon name="ChevronDown" size={14} /></span
				>{/if}
		</span>
	</label>
	{#if expanded}
		<div
			{id}
			role="listbox"
			class="absolute top-full inset-x-0 mt-1 z-50 rounded-lg border border-color bg-secondary p-1 shadow-xl"
		>
			{#each [...choices, undefined] as folder, index}
				<button
					type="button"
					role="option"
					id={id + '-' + index}
					tabindex="-1"
					aria-selected={folder === path}
					class:active={index === active}
					title={folder}
					onmousedown={(event) => event.preventDefault()}
					onclick={() => change(folder)}
				>
					{#if folder === undefined}
						<Icon name="Plus" size={16} />{$LL.export.desk.folder()}
					{:else}
						<Icon name="FolderOpen" size={16} />
						<span class="flex-1 truncate text-start">{label(folder)}</span>
						{#if folder === path}<Icon name="Check" size={16} />{/if}
					{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	label > span.relative :global(svg),
	[role='listbox'] button[role='option'] :global(svg) {
		color: inherit;
	}
	label input[type='text'] {
		width: 100%;
		padding-inline: 36px !important;
		height: 38px;
	}
	label input:focus {
		border-color: var(--blue);
	}
	[role='listbox'] button[role='option'] {
		color: var(--text-primary);
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 8px;
		width: 100%;
		padding: 8px;
		background: transparent;
		border: none;
	}
	[role='listbox'] button[role='option']:is(.active, :hover) {
		background: var(--bg-accent);
	}
	[role='listbox'] button[role='option'][aria-selected='true'] {
		color: var(--blue);
	}
	[role='listbox'] button[role='option']:last-child {
		border-top: 1px solid var(--line);
	}
</style>
