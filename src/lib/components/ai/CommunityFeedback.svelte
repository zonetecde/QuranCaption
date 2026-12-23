<script lang="ts">
	import { onMount } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { restrictions, incoming, notices, storedNotices } from '$lib/services/ai/community';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import toast from 'svelte-5-french-toast';
	let { task }: { task: 'chat' | 'tool' } = $props();
	const copy = $derived($LL.editor.manualAi);
	const restriction = $derived($restrictions[task]);
	const update = $derived(VersionService.latestUpdate);
	const date = $derived(
		new Intl.DateTimeFormat($locale, { dateStyle: 'medium', timeStyle: 'long' })
	);
	let now = $state(Date.now());
	const remaining = $derived(Math.max(0, Math.ceil(((restriction?.expires ?? 0) - now) / 1000)));
	$effect(() => {
		const list = $incoming;
		if (!list.length) return;
		incoming.set([]);
		for (const n of list)
			toast(copy.notices() + ' · ' + n.reason, { id: 'qc-ai-' + n.id, duration: 12000 });
	});
	onMount(() => {
		notices.set(storedNotices());
	});
	$effect(() => {
		if (restriction?.error === 'update') void VersionService.checkForUpdates();
		if (!restriction?.expires) return;
		now = Date.now();
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});
</script>

{#if restriction && (task === 'chat' || restriction.expires || restriction.error === 'provider' || restriction.error === 'update')}
	<div class="my-2 rounded-lg border border-accent p-3 text-sm break-words">
		{#if task === 'chat'}<p role="alert" dir="auto">{restriction.message}</p>{/if}
		{#if restriction.expires}
			{#if remaining}
				<strong dir="ltr"
					>{Math.floor(remaining / 3600)}:{String(Math.floor(remaining / 60) % 60).padStart(
						2,
						'0'
					)}:{String(remaining % 60).padStart(2, '0')}</strong
				>
				<div>{date.format(restriction.expires)}</div>
			{:else}<p>{copy.retryAccess()}</p>{/if}
		{:else if restriction.error === 'provider'}<p>{copy.noReset()}</p>
		{:else if restriction.error === 'update' && update && !restriction.versions?.includes(update.version) && (!restriction.minimum || update.version.localeCompare( restriction.minimum, 'en', { numeric: true } ) >= 0)}
			<button
				type="button"
				class="btn-accent px-3 py-2"
				onclick={async () => (await import('$lib/components/modals/ModalManager')).default.newUpdateModal('history', update)}
				>{$LL.home.updateNow()} · {update.version}</button
			>
		{/if}
	</div>
{/if}
{#if $notices.length}
	<details class="my-2 text-sm text-secondary">
		<summary class="cursor-pointer">{copy.notices()} ({$notices.length})</summary>
		<div class="max-h-40 overflow-auto">
			{#each $notices.slice().reverse() as n (n.id)}
				<small>{date.format(n.created)}</small>
				<p dir="auto" class="whitespace-pre-wrap break-words">{n.reason}</p>
			{/each}
		</div>
	</details>
{/if}
