<script lang="ts">
	import { onMount } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import {
		toolRestriction,
		notices,
		storedNotices,
		type CommunityDenied
	} from '$lib/services/ai/community';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	let { task, denial }: { task: 'chat' | 'tool'; denial?: CommunityDenied } = $props();
	const copy = $derived($LL.editor.manualAi);
	const restriction = $derived(task === 'chat' ? denial?.restriction : $toolRestriction);
	const update = $derived(VersionService.latestUpdate);
	const date = $derived(
		new Intl.DateTimeFormat($locale, { dateStyle: 'medium', timeStyle: 'long' })
	);
	let now = $state(Date.now());
	const remaining = $derived(Math.max(0, Math.ceil(((restriction?.expires ?? 0) - now) / 1000)));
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

{#if restriction && restriction.error !== 'limit' && (task === 'chat' || restriction.expires || restriction.error === 'provider' || restriction.error === 'update')}
	<div
		class="my-2 rounded-lg border p-3 text-sm break-words"
		class:border-accent={task === 'tool'}
		class:chat-alert={task === 'chat'}
	>
		{#if task === 'chat'}
			<p role="alert" dir="auto">
				<span class="material-icons align-middle text-base" aria-hidden="true">error_outline</span>
				{restriction.message}
			</p>
		{/if}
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

<style>
	.chat-alert {
		border-color: color-mix(in srgb, var(--danger-color) 45%, transparent);
		background: color-mix(in srgb, var(--danger-color) 9%, transparent);
	}
</style>
