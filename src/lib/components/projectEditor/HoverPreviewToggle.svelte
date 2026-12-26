<script lang="ts">
	import { libraryPreview, toggleLibraryPreview } from './tabs/cardPreview';
	let { label }: { label: string } = $props();
	const enabled = $derived(libraryPreview().hover);
</script>

<button
	type="button"
	class="grid size-[26px] place-items-center cursor-pointer bg-transparent text-white aria-pressed:text-[var(--accent-primary)]"
	title={label}
	aria-label={label}
	aria-pressed={enabled}
	onclick={toggleLibraryPreview}
>
	<span class="material-icons-outlined text-[18px]!" aria-hidden="true"
		>{enabled ? 'visibility' : 'visibility_off'}</span
	>
</button>
