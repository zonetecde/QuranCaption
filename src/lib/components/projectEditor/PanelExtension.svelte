<script lang="ts">
	import { getContext } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import type { ProjectEditorLayout } from '$lib/constants/projectEditor';
	import { shortcutTitle, actionLabel } from '$lib/i18n/shortcutKey';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';

	let { end = false, push = false }: { end?: boolean; push?: boolean } = $props();
	const current = getContext<() => keyof ProjectEditorLayout | undefined>('panel-extension');
	const field = $derived(current?.());
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const bit = $derived(end ? 2 : 1);
	const extended = $derived(!!(field && layout[field] & bit));
	const action = $derived(end ? 'TOGGLE_END_EXTENSION' : 'TOGGLE_START_EXTENSION');
	const shortcut = $derived(globalState.settings?.shortcuts.EDITING[action]);
	const label = $derived(extended ? $workspaceMedia.restorePanel() : $workspaceMedia.extendPanel());
	let button = $state<HTMLButtonElement>();

	/** Modifie uniquement la préférence du volet courant. @returns {void} */
	function toggle(): void {
		if (!field) return;
		layout[field] ^= bit;
		void Settings.save();
	}

	$effect(() => {
		if (field && desktopShortcuts && shortcut)
			return ShortcutService.registerShortcut({
				key: shortcut,
				enabled: () => !!button?.offsetWidth && !button.closest('[inert]'),
				onKeyDown: toggle
			});
	});
</script>

{#if field}
	<button
		bind:this={button}
		type="button"
		class="panel-extension"
		class:push
		class:end
		aria-pressed={extended}
		aria-label={actionLabel(action) + ' — ' + label}
		title={shortcutTitle(label, shortcut?.keys)}
		onclick={toggle}
	>
		<svg
			aria-hidden="true"
			width="17"
			height="17"
			viewBox="0 0 20 20"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linejoin="round"
			stroke-linecap="round"
		>
			<rect x="1.5" y="2.5" width="17" height="15" rx="2" />
			<path d={extended ? 'M8 3V17M8 12H18' : 'M8 3V12M2 12H18'} />
			<path d={extended ? 'M3.3 10.5 4.8 9l1.5 1.5' : 'M3.3 7l1.5 1.5L6.3 7'} />
		</svg>
	</button>
{/if}

<style>
	button.panel-extension {
		display: grid;
		place-items: center;
		align-self: center;
		flex: none;
		width: 26px;
		height: 30px;
		padding: 0;
		border-radius: var(--ui-radius);
		color: var(--text-secondary);
	}
	.push {
		margin-inline-start: auto;
	}
	button.panel-extension svg {
		color: inherit;
	}
	.end svg,
	button:dir(rtl):not(.end) svg {
		transform: scaleX(-1);
	}
	.end:dir(rtl) svg {
		transform: none;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	button.panel-extension:hover {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	@media (hover: hover) and (pointer: fine) {
		:global(*:not(:hover, :focus-within)) > button.panel-extension {
			opacity: 0;
		}
	}
</style>
