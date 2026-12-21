<script lang="ts">
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import type { ProjectEditorLayout } from '$lib/constants/projectEditor';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';

	let {
		field,
		startOpen,
		endOpen
	}: { field?: keyof ProjectEditorLayout; startOpen: boolean; endOpen: boolean } = $props();
	let menu: ReturnType<typeof ContextMenu>;
	let end = $state(false);
	const editor = $derived(globalState.currentProject!.projectEditorState);
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const keys = $derived(globalState.settings!.shortcuts.EDITING);
	const extended = $derived(!!(field && layout[field] & (end ? 2 : 1)));
	const studio = $derived(
		isStyleWorkspace(editor.currentTab) || editor.currentTab === ProjectEditorTabs.VideoEditor
	);
	const locked = $derived(
		editor.currentTab === ProjectEditorTabs.Style && globalState.presetLibrary.publishMode
	);

	/**
	 * Laisse les menus spécialisés et les champs de saisie prioritaires.
	 * @param {MouseEvent} event Clic droit ou touche de menu contextuel.
	 * @returns {void}
	 */
	export function show(event: MouseEvent): void {
		if (event.defaultPrevented || !(event.target instanceof Element)) return;
		if (
			event.target.closest(
				'input,textarea,select,[contenteditable=true],dialog,[role=dialog],.modal-wrapper,button.rail'
			)
		)
			return;
		if (event.target.closest('button,a') && !event.target.closest('header,nav,h2,.heading')) return;
		const panel = event.target.closest(
			'.panel-start,.panel-end,.export-desk > aside,.export-desk > .output-stack'
		);
		if (!panel) return;
		end = panel.matches('.panel-end,.right,.output-stack');
		menu.show(event);
	}

	/** @param {boolean} right Volet de fin de ligne. @returns {void} */
	function toggle(right: boolean): void {
		if (!field) return;
		layout[field] ^= right ? 2 : 1;
		void Settings.save();
	}
	/** Ferme le volet avec le mécanisme de son espace. @returns {void} */
	function collapse(): void {
		if (editor.currentTab === ProjectEditorTabs.Translations) {
			if (end) editor.translationsEditor.hideSettings = true;
			else editor.translationsEditor.hideList = true;
		} else if (end) inspector.open = false;
		else inspector.libraryOpen = false;
	}

	$effect(() => {
		if (!desktopShortcuts || !field) return;
		return ShortcutService.registerShortcuts([
			{
				key: keys.TOGGLE_START_EXTENSION,
				enabled: () => startOpen,
				onKeyDown: () => toggle(false)
			},
			{ key: keys.TOGGLE_END_EXTENSION, enabled: () => endOpen, onKeyDown: () => toggle(true) }
		]);
	});
</script>

<ContextMenu bind:this={menu}>
	{#if field}
		<Item
			onclick={() => toggle(end)}
			shortcut={(end ? keys.TOGGLE_END_EXTENSION : keys.TOGGLE_START_EXTENSION).keys}
		>
			<span class="material-icons-outlined" aria-hidden="true"
				>{extended ? 'vertical_align_top' : 'vertical_align_bottom'}</span
			>
			{extended ? $workspaceMedia.restorePanel() : $workspaceMedia.extendPanel()}
		</Item>
	{/if}
	{#if !end || !locked}
		<Item
			onclick={collapse}
			shortcut={studio
				? (end ? keys.TOGGLE_STYLE_INSPECTOR : keys.TOGGLE_STYLE_LIBRARY).keys
				: undefined}
		>
			<span class="material-icons-outlined" aria-hidden="true">close</span>
			{$LL.common.close()} · {end ? $workspaceMedia.right() : $workspaceMedia.left()}
		</Item>
	{/if}
</ContextMenu>
