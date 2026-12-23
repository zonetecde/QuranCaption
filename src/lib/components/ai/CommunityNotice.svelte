<script lang="ts">
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { incoming } from '$lib/services/ai/community';

	const copy = $derived($LL.editor.manualAi);
	const notice = $derived($incoming[0]);
	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (dialog && !dialog.open) dialog.showModal();
	});
</script>

{#key notice}
	{#if notice}
		<dialog
			bind:this={dialog}
			class="modal-surface ph-no-capture p-5"
			aria-labelledby="community-notice-title"
			aria-describedby={notice.limit ? undefined : 'community-notice-message'}
			oncancel={(event) => event.preventDefault()}
			use:androidBackButton={() => dialog?.querySelector('button')?.focus()}
		>
			<h2 id="community-notice-title" class="font-semibold mb-4">
				{notice.limit ? copy.individualLimit() : copy.adminMessage()}
			</h2>
			{#if !notice.limit}
				<div id="community-notice-message" class="my-4 space-y-3">
					{#if notice.expires !== undefined}
						<p class="text-sm text-secondary">
							{notice.expires ? copy.suspended() : copy.banned()}
							{#if notice.expires}
								{new Date(notice.expires).toLocaleString($locale)}
							{/if}
						</p>
					{/if}
					<p dir="auto" class="whitespace-pre-wrap break-words">{notice.reason}</p>
				</div>
			{/if}
			<button
				type="button"
				class="btn-accent w-full px-3 py-3 font-medium"
				onclick={() => incoming.update((queue) => queue.slice(1))}
			>
				{notice.limit ? copy.understood() : copy.acknowledge()}
			</button>
		</dialog>
	{/if}
{/key}

<style>
	dialog {
		margin: auto;
		width: min(92vw, 26rem);
		max-height: 85dvh;
		overflow-y: auto;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 55%);
	}
</style>
