<script lang="ts">
	let { label, enabled, onclick }: { label: string; enabled: boolean; onclick: () => void } =
		$props();
</script>

<button
	type="button"
	class="grid size-[26px] place-items-center cursor-pointer bg-transparent text-white aria-pressed:text-[var(--accent-primary)]"
	title={label}
	aria-label={label}
	aria-pressed={enabled}
	{onclick}
>
	<span class="material-icons-outlined text-[18px]!" aria-hidden="true"
		>{enabled ? 'visibility' : 'visibility_off'}</span
	>
</button>
