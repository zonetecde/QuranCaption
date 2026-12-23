<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { clock } from '../subtitlesEditor/desk';
	let {
		label,
		boundary,
		value = $bindable(),
		compact = false
	}: { label: string; boundary: 'start' | 'end'; value: number; compact?: boolean } = $props();
	/** @param {number} ms Temps saisi ou lu au curseur. @returns {void} */
	function apply(ms: number) {
		if (Number.isFinite(ms) && ms >= 0)
			ProjectHistoryManager.track('set export ' + boundary, () => {
				value = Math.round(ms);
			});
	}
</script>

<label
	>{#if !compact}{label}{/if}<span class="relative">
		<input
			dir="ltr"
			aria-label={label}
			value={clock(value)}
			onchange={(event) => {
				const input = event.currentTarget;
				if (/^\d+(?::\d{1,2}){0,2}([.,]\d{1,3})?$/.test(input.value))
					apply(
						input.value
							.replace(',', '.')
							.split(':')
							.reduce((n, t) => n * 60 + Number(t), 0) * 1000
					);
				input.value = clock(value);
			}}
			onkeydown={(e) => {
				if (e.key === 'Enter') e.currentTarget.blur();
			}}
		/>
		<button
			type="button"
			class="absolute end-0 top-0 h-full w-7"
			title={$LL.export.cursorTimeTitle()}
			onclick={() => apply(globalState.getTimelineState.cursorPosition)}
			><span class="material-icons-outlined text-sm!">my_location</span></button
		>
	</span></label
>

<style>
	input {
		padding-inline: 6px 26px !important;
		font-size: var(--ui-meta) !important;
		font-variant-numeric: tabular-nums;
	}
</style>
