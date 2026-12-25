<script lang="ts">
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
</script>

<div class="reduce" role="status">
	<span class="material-icons-outlined" aria-hidden="true">vertical_split</span>
	{$workspaceMedia.minimize()}
</div>

<style>
	.reduce {
		position: absolute;
		inset: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		background: rgb(0 0 0 / 90%);
		color: white;
		font-size: 14px;
		pointer-events: none;
	}
</style>
