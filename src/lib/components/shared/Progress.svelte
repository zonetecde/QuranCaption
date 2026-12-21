<script lang="ts">
	let {
		progress,
		indeterminate = false,
		label
	}: { progress: number; indeterminate?: boolean; label?: string } = $props();
</script>

<progress
	max="100"
	value={indeterminate ? undefined : Math.max(0, Math.min(100, progress))}
	aria-label={label}
	aria-hidden={!label}
></progress>

<style>
	progress {
		display: block;
		appearance: none;
		width: 100%;
		height: 5px;
		border-radius: 4px;
		overflow: hidden;
		margin-bottom: 6px;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
	}
	progress::-webkit-progress-value {
		background: var(--accent-primary);
		transition: width 0.25s;
	}
</style>
