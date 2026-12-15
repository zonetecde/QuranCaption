<script lang="ts">
	import type { Snippet } from 'svelte';
	import { currentMenu } from '$lib/components/shared/contextMenu';
	import { shortcutLabel } from '$lib/i18n/shortcutKey';

	let {
		children,
		onclick,
		shortcut,
		autoclose = true,
		disabled,
		title
	}: {
		children: Snippet;
		onclick: (event: MouseEvent) => void;
		shortcut?: string | string[];
		autoclose?: boolean;
		disabled?: boolean;
		title?: string;
	} = $props();

	const label = $derived(shortcutLabel(shortcut));
</script>

<li role="presentation">
	<button
		type="button"
		role="menuitem"
		tabindex="-1"
		class="context-menu-item"
		{disabled}
		{title}
		onclick={(event) => {
			if (autoclose) currentMenu.set(null);
			onclick(event);
		}}
	>
		{@render children()}
		{#if label}<kbd dir="ltr">{label}</kbd>{/if}
	</button>
</li>
