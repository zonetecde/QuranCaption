<script lang="ts" generics="T extends string | number | boolean | undefined">
	import LL from '$lib/i18n/i18n-svelte';
	import ContextMenu from './ContextMenu.svelte';
	import Icon from './Icon.svelte';
	import Item from './MenuItem.svelte';

	let {
		value = $bindable(),
		options,
		onChange,
		id,
		label,
		disabled,
		inMenu,
		placeholder,
		fontFamily,
		class: className = ''
	}: {
		value: string | number | boolean | null | undefined;
		options: readonly { value: T; label: string; disabled?: boolean; group?: string }[];
		onChange?: (choice: T) => void;
		id?: string;
		label?: string;
		disabled?: boolean;
		inMenu?: boolean;
		placeholder?: string;
		fontFamily?: string;
		class?: string;
	} = $props();

	let menu: ReturnType<typeof ContextMenu>;
	let trigger: HTMLButtonElement;
	let query = $state('');
	const selected = $derived(options.find((item) => item.value === value));
	const text = $derived(selected?.label ?? placeholder ?? $LL.common.selectOption());
	const filtered = $derived(
		query.trim()
			? options.filter((item) =>
					item.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
				)
			: options
	);
</script>

<button
	bind:this={trigger}
	type="button"
	{id}
	value={value == null ? '' : String(value)}
	{disabled}
	role={inMenu ? 'menuitem' : undefined}
	tabindex={inMenu ? -1 : undefined}
	class="panel-select {className}"
	aria-haspopup="menu"
	aria-expanded="false"
	aria-label={label ? label + ' ' + text : undefined}
	title={label ?? text}
	onclick={(event) => {
		query = '';
		menu.show(event);
	}}
>
	<span class="truncate" style:font-family={fontFamily}>{text}</span>
	<Icon name="ChevronDown" size={16} />
</button>
<ContextMenu bind:this={menu} matchTriggerWidth typeahead>
	{#if options.length > 8}
		<li role="presentation" class="sticky top-0 p-1 bg-secondary">
			<input
				type="search"
				class="w-full min-w-0 rounded-md bg-primary p-2 text-sm"
				aria-label={$LL.common.search()}
				placeholder={$LL.common.search()}
				bind:value={query}
			/>
		</li>
	{/if}
	{#each filtered as option, i (option.value)}
		{#if option.group && option.group !== filtered[i - 1]?.group}<li
				role="presentation"
				class="px-2 py-1 text-xs font-semibold text-secondary"
			>
				{option.group}
			</li>{/if}
		<Item
			autoclose={false}
			disabled={option.disabled}
			onclick={() => {
				menu.close();
				trigger.focus({ preventScroll: true });
				if (value === option.value) return;
				if (onChange) onChange(option.value);
				else value = option.value;
			}}
		>
			<span data-value={String(option.value ?? '')} class="flex-1" style:font-family={fontFamily}
				>{option.label}</span
			>
			{#if option.value === value}<span class="text-accent"><Icon name="Check" size={16} /></span
				>{/if}
		</Item>
	{:else}
		<li class="p-2 text-secondary">{$LL.common.noOptions()}</li>
	{/each}
</ContextMenu>

<style>
	.panel-select {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		min-width: 0;
		min-height: 33px;
		padding: 5px 8px;
		border: 1px solid var(--border-color);
		border-radius: 6px;
		color: var(--text-primary);
		background: var(--bg-primary);
		font-size: 13px;
		text-align: start;
	}
	.panel-select:enabled:hover,
	.panel-select:global([aria-expanded='true']) {
		border-color: var(--accent-primary);
	}
	@media (width < 64rem), (any-pointer: coarse) {
		.panel-select {
			min-height: 44px;
		}
	}
</style>
