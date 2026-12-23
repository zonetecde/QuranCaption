<script lang="ts">
	let { name, size = 17 }: { name: string; size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} class="shrink-0 pointer-events-none"
	><use href={'/ui/icons/editor-icons.svg#' + name} /></svg
>
