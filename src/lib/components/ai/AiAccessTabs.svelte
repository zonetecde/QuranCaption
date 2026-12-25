<script lang="ts">
	import CommunityBalance from './CommunityBalance.svelte';
	import CommunityFeedback from './CommunityFeedback.svelte';
	import type { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { consentKey, type AccessMethod } from '$lib/services/ai/community';
	let {
		session,
		batch,
		disabled = false,
		onchange
	}: {
		session: ManualAiSession;
		batch?: { action: string; personalLabel: string };
		disabled?: boolean;
		onchange?: () => void;
	} = $props();
	const copy = $derived($LL.editor.manualAi);
	const methods: AccessMethod[] = $derived(
		batch ? ['community', 'personal'] : ['community', 'personal', 'manual']
	);
	let previous: AccessMethod = 'personal';
	/** @param {AccessMethod} value Méthode sélectionnée. @returns {void} */
	function select(value: AccessMethod) {
		const changed = session.method !== value;
		if (value === 'community' && changed) previous = session.method;
		session.selectMethod(value);
		if (changed) onchange?.();
	}
</script>

<div class="ai-access shrink-0 border-b border-color py-3 {batch ? '' : 'px-5 max-sm:px-2'}">
	<div class="flex gap-1 rounded-xl bg-primary p-1" role="tablist" aria-label={copy.method()}>
		{#each methods as value, i (value)}
			<button
				type="button"
				role="tab"
				aria-selected={session.method === value}
				tabindex={session.method === value ? 0 : -1}
				onkeydown={(event) => {
					if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || disabled) return;
					event.preventDefault();
					const right =
						(event.key === 'ArrowRight') !==
						(getComputedStyle(event.currentTarget).direction === 'rtl');
					const count = methods.length;
					const next =
						event.key === 'Home'
							? 0
							: event.key === 'End'
								? count - 1
								: (i + count + (right ? 1 : -1)) % count;
					select(methods[next]);
					event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
				}}
				{disabled}
				onclick={() => select(value)}
				class="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-1 py-2 text-sm max-sm:text-xs font-medium disabled:opacity-50 {session.method ===
				value
					? 'bg-accent text-primary'
					: 'text-secondary hover:text-primary'}"
			>
				{#if !batch}<span class="material-icons text-lg max-sm:hidden" aria-hidden="true"
						>{['chat_bubble_outline', 'key', 'content_paste'][i]}</span
					>{/if}
				{[copy.community(), batch?.personalLabel ?? copy.withApi(), copy.withoutApi()][i]}</button
			>
		{/each}
	</div>
	{#if session.method === 'community'}
		{#if !session.needsConsent && (batch || session.action)}
			<CommunityBalance action={batch?.action ?? session.action} />
		{/if}
		<CommunityFeedback task="tool" />
	{/if}
	{#if session.needsConsent}
		<div class="consent max-h-[36dvh] overflow-auto p-3 text-sm text-secondary">
			<p>{copy.privacy()}</p>
			<button
				class="btn-accent px-3 py-2 mt-3"
				onclick={() => {
					localStorage.setItem(consentKey, '1');
					select('community');
				}}>{copy.accept()}</button
			>
			<button class="btn px-3 py-2" onclick={() => select(previous)}>{$LL.common.cancel()}</button>
		</div>
	{/if}
</div>

<style>
	@media (width < 64rem) {
		:global(.platform-android) .ai-access {
			padding: 0;
		}
		:global(.platform-android) [role='tablist'] {
			gap: 0;
			padding: 0;
			border-radius: 0;
			background: transparent;
		}
		:global(.platform-android) [role='tab'] {
			border-radius: 0;
			border-bottom: 2px solid transparent;
			min-height: 48px;
			font-size: 13px;
			text-wrap: balance;
			overflow-wrap: anywhere;
		}
		:global(.platform-android) [role='tab'] .material-icons {
			display: none;
		}
		:global(.platform-android) [role='tab'][aria-selected='true'] {
			color: var(--accent-primary);
			background: var(--bg-accent);
			border-color: currentColor;
		}
		:global(.platform-android) .consent {
			max-height: none;
			padding: 14px 16px;
			border-top: 1px solid var(--border-color);
			font-size: 13px;
		}
		:global(.platform-android) .consent button {
			min-height: 40px;
			margin-inline-end: 8px;
		}
	}
</style>
