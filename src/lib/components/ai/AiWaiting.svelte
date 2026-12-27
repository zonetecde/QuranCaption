<script module lang="ts">
	/** @param {string} [summary] Résumé public, éventuellement incomplet.
	 * @returns {string | undefined} Texte sans les marqueurs Markdown du flux. */
	export function summaryText(summary?: string) {
		return summary
			?.replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+)/gm, '')
			.replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
			.replace(/[*\x60]|~~|(?<!\w)_{1,2}|_{1,2}(?!\w)/g, '')
			.trim();
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import type { CommunityProgress } from '$lib/services/ai/community';

	let { startedAt, activity }: { startedAt: number; activity?: CommunityProgress } = $props();
	const copy = $derived($LL.editor.manualAi);
	const plainSummary = $derived(summaryText(activity?.summary));
	let now = $state(Date.now());
	const elapsed = $derived(Math.max(0, Math.floor((now - startedAt) / 1000)));
	let summary = $state<HTMLParagraphElement>();
	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	$effect(() => {
		if (plainSummary && summary) summary.scrollTop = summary.scrollHeight;
	});
</script>

<div class="min-w-0 space-y-2 text-sm" aria-live="off">
	<div class="flex items-center gap-2">
		<span
			class="size-4 shrink-0 rounded-full border-2 border-accent-primary border-t-transparent! motion-safe:animate-spin"
			aria-hidden="true"
		></span>
		<span role="status" class="font-medium text-primary"
			>{activity?.position
				? copy.queuePosition({ position: String(activity.position) })
				: activity?.phase === 'writing'
					? copy.writingReply()
					: activity?.phase === 'thinking'
						? copy.thinking()
						: copy.waiting()}</span
		>
		<span class="ms-auto text-xs tabular-nums text-secondary" dir="ltr" role="timer"
			>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span
		>
	</div>
	<p class="text-xs text-secondary">{copy.waitHint()}</p>
	{#if plainSummary}
		<div class="border-s-2 border-accent-primary ps-3">
			<p class="text-xs font-medium text-secondary">{copy.reasoningSummary()}</p>
			<p
				bind:this={summary}
				dir="auto"
				class="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed text-primary"
			>
				{plainSummary}
			</p>
		</div>
	{/if}
</div>
