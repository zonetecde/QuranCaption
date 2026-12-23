<script module lang="ts">
	import { openUrl } from '@tauri-apps/plugin-opener';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	/** @param {string} url Destination. @param {string} fallbackLabel Nom affiché en cas d'erreur. @returns {Promise<void>} */
	export async function openSupportLink(url: string, fallbackLabel: string) {
		try {
			await openUrl(url);
		} catch (error) {
			console.error(`Failed to open ${fallbackLabel} URL:`, error);
			toast.error(get(LL).settings.unableToOpen({ label: fallbackLabel }));
		}
	}
</script>

<script lang="ts">
	import { preferences as t } from '$lib/i18n/preferences';
	let { onCrypto, compact = false }: { onCrypto: () => void; compact?: boolean } = $props();
</script>

<div class="actions" class:compact>
	<button onclick={() => openSupportLink('https://www.paypal.me/rayanestaszewski', 'PayPal')}
		><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#PayPal" /></svg> PayPal ↗</button
	>
	<button onclick={() => openSupportLink('https://ko-fi.com/vzero', 'Ko-fi')}
		><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#Coffee" /></svg> Ko-fi ↗</button
	>
	<button class="crypto" aria-label={$t.crypto()} onclick={onCrypto}>
		<span aria-hidden="true">
			{#each compact ? ['BTC'] : ['BTC', 'ETH', 'USDT'] as coin}
				<svg><use href={'/ui/icons/settings-icons.svg#' + coin} /></svg>
			{/each}
		</span>
		{compact ? $t.cryptoShort() : $t.crypto()}
	</button>
</div>

<style>
	.actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		width: fit-content;
		max-width: 100%;
		gap: 10px;
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 12.5px;
		cursor: pointer;
		min-height: 38px;
		border-radius: 6px;
		padding: 0 16px;
		font-weight: 630;
		gap: 8px;
		background: #ffffff12;
		box-shadow: inset 0 0 0 1px #ffffff4a;
	}
	button:first-child {
		background: white;
		color: #0b2551;
	}
	.crypto {
		grid-column: 1 / -1;
	}
	.crypto span {
		display: flex;
	}
	.crypto svg {
		width: 21px;
		height: 21px;
		padding: 3px;
		border-radius: 50%;
		background: #f7931a;
		box-shadow: 0 0 0 1.5px #142138;
	}
	.crypto svg + svg {
		margin-inline-start: -4px;
		background: #627eea;
	}
	.crypto svg:last-child:not(:only-child) {
		background: #169e80;
	}
	button:hover {
		filter: brightness(0.9);
	}
	.crypto:hover {
		background: #ffffff24;
		filter: none;
	}
	svg {
		width: 18px;
		height: 18px;
	}

	.compact {
		grid-template-columns: repeat(3, minmax(0, 1fr));
		width: 100%;
		gap: 6px;
	}
	.compact .crypto {
		grid-column: auto;
	}
	.compact button {
		padding-inline: 3px;
		gap: 5px;
		min-height: 40px;
	}
	@media (width<64rem) {
		button {
			padding: 0 11px;
		}
	}
</style>
