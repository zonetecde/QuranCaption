<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { consentKey, type AccessMethod } from '$lib/services/ai/community';
	let {
		method = $bindable<AccessMethod>('personal'),
		disabled = false,
		onchange
	}: { method?: AccessMethod; disabled?: boolean; onchange?: () => void } = $props();
	const copy = $derived($LL.editor.manualAi);
	const methods: AccessMethod[] = ['community', 'personal', 'manual'];
	let consent = $state(false);
	/** @param {AccessMethod} value Méthode sélectionnée. @returns {void} */
	function select(value: AccessMethod) {
		consent = value === 'community' && !localStorage.getItem(consentKey);
		if (!consent && method !== value) {
			method = value;
			onchange?.();
		}
	}
</script>

<div class="shrink-0 border-b border-color px-5 py-3 max-sm:px-2">
	<div class="flex gap-1 rounded-xl bg-primary p-1" role="tablist" aria-label={copy.method()}>
		{#each methods as value, i (value)}
			<button
				type="button"
				role="tab"
				aria-selected={method === value}
				tabindex={method === value ? 0 : -1}
				onkeydown={(event) => {
					if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || disabled) return;
					event.preventDefault();
					const right =
						(event.key === 'ArrowRight') !==
						(getComputedStyle(event.currentTarget).direction === 'rtl');
					const next =
						event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (i + (right ? 1 : 2)) % 3;
					select(methods[next]);
					event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
				}}
				{disabled}
				onclick={() => select(value)}
				class="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-1 py-2 text-sm max-sm:text-xs font-medium disabled:opacity-50 {method ===
				value
					? 'bg-accent text-primary'
					: 'text-secondary hover:text-primary'}"
			>
				<span class="material-icons text-lg max-sm:hidden" aria-hidden="true"
					>{['chat_bubble_outline', 'key', 'content_paste'][i]}</span
				>
				{[copy.community(), copy.withApi(), copy.withoutApi()][i]}</button
			>
		{/each}
	</div>
	{#if consent}
		<div class="max-h-[36dvh] overflow-auto p-3 text-sm text-secondary">
			<p>{copy.privacy()}</p>
			<button
				class="btn-accent px-3 py-2 mt-3"
				onclick={() => {
					localStorage.setItem(consentKey, '1');
					select('community');
				}}>{copy.accept()}</button
			>
			<button class="btn px-3 py-2" onclick={() => (consent = false)}>{$LL.common.cancel()}</button>
		</div>
	{/if}
</div>
