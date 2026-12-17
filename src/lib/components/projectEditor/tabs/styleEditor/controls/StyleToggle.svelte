<script lang="ts">
	let {
		label,
		id,
		checked,
		mixed,
		disabled = false,
		onChange
	}: {
		label: string;
		id?: string;
		checked: boolean;
		mixed: boolean;
		disabled?: boolean;
		onChange: (value: boolean) => void;
	} = $props();
</script>

<label
	class="inline-flex origin-right scale-75 cursor-pointer select-none items-center"
	title={label}
>
	<input
		type="checkbox"
		{id}
		class="peer sr-only"
		aria-label={label}
		{checked}
		indeterminate={mixed}
		{disabled}
		onchange={(event) => onChange(event.currentTarget.checked)}
	/>
	<div
		class="relative h-6 w-11 rounded-full border border-color bg-[var(--bg-accent)]
					transition-colors duration-150 peer-focus-visible:ring-2 peer-checked:bg-[var(--accent-primary)]
					peer-indeterminate:bg-fuchsia-500 peer-checked:[&>span]:translate-x-5
					peer-indeterminate:[&>span]:translate-x-2.5 rtl:peer-checked:[&>span]:-translate-x-5
					rtl:peer-indeterminate:[&>span]:-translate-x-2.5"
	>
		<span
			class="absolute start-1 top-0.75 h-4 w-4 rounded-full bg-white shadow transition-transform duration-150"
		></span>
	</div>
</label>
