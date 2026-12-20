<script lang="ts">
	let { name, size = 16 }: { name: string; size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} style="flex:none"
	><use href={'/edition-icons.svg#' + name} /></svg
>
