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
	/** @returns {Promise<void>} Ouvre le serveur communautaire. */
	export function openDiscord() {
		return openSupportLink('https://discord.gg/Hxfqq2QA2J', 'Discord');
	}
</script>

<script lang="ts">
	import DonationProgressBar from '../home/DonationProgressBar.svelte';
	import { preferences as t } from '$lib/i18n/preferences';
	import Icon from '../shared/Icon.svelte';
	import { DONATION_WALLETS } from '$lib/constants/donation';
	/**
	 * Copie une adresse de portefeuille dans le presse-papiers.
	 * @param {string} address Adresse à copier.
	 * @param {string} label Libellé affiché dans le toast.
	 * @returns {Promise<void>} Promesse résolue après la tentative de copie.
	 */
	async function copyWalletAddress(address: string, label: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(address);
			toast.success(get(LL).donation.walletAddressCopied({ label }));
		} catch (error) {
			console.error(`Failed to copy ${label} address:`, error);
			toast.error(get(LL).donation.unableToCopyWallet());
		}
	}
	let {
		go,
		brief = false
	}: { go: (page: 'review' | 'idea' | 'bug' | 'support') => void; brief?: boolean } = $props();
</script>

<div class="hero">
	<h2>{$t.heading()}</h2>
	<p>{$t.donate()}</p>
	<div class="actions">
		<button onclick={() => openSupportLink('https://www.paypal.me/rayanestaszewski', 'PayPal')}
			><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#PayPal" /></svg> PayPal ↗</button
		>
		<button onclick={() => openSupportLink('https://ko-fi.com/vzero', 'Ko-fi')}
			><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#Coffee" /></svg> Ko-fi ↗</button
		>
	</div>
</div>
<DonationProgressBar inline />
{#if brief}<button class="more" onclick={() => go('support')}
		><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#Heart" /></svg>{$t.crypto()} · {$t.other()}<span
			class="ms-auto rtl-mirror">›</span
		></button
	>
{:else}
	<div class="row" data-setting="wallets">
		<strong>{$t.crypto()}</strong><small>{$LL.donation.tapWalletToCopy()}</small>
	</div>
	{#each DONATION_WALLETS as wallet}
		<button
			class="wallet"
			title={wallet.address}
			onclick={() => copyWalletAddress(wallet.address, wallet.label)}
		>
			<svg aria-hidden="true"><use href={'/ui/icons/settings-icons.svg#' + wallet.label} /></svg>
			<span><b>{wallet.label}</b><small>{wallet.network}</small></span><code dir="ltr"
				>{wallet.address.slice(0, 10)}…{wallet.address.slice(-8)}</code
			><Icon name="Copy" size={15} /></button
		>
	{/each}
	<div class="actions foot" data-setting="community">
		<b>{$t.other()}</b><button onclick={() => go('review')}>☆ {$t.review()}</button><button
			onclick={() => go('idea')}>{$t.idea()}</button
		><button onclick={openDiscord}
			><svg aria-hidden="true"><use href="/ui/icons/settings-icons.svg#Discord" /></svg
			>Discord</button
		>
	</div>
{/if}

<style>
	.hero {
		background: #12233e url('/ui/support.webp') right center/cover no-repeat;
		border-radius: 9px;
		padding: 27px 26px;
		color: white;
		box-shadow: inset 0 0 0 1px #ffffff12;
	}
	.hero:dir(rtl) {
		background-image: linear-gradient(to left, #0f213dfa, #10244588), url('/ui/support.webp');
	}
	h2 {
		font-size: 23px;
		letter-spacing: -0.03em;
		line-height: 1.25;
		font-weight: 660;
	}
	p {
		max-width: 340px;
		margin: 10px 0 21px;
		line-height: 1.62;
		font-size: 13px;
		color: #d3dfee;
	}
	.actions,
	.row,
	.wallet,
	button {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}
	button {
		font-size: 12.5px;
		cursor: pointer;
	}
	.hero button {
		min-height: 38px;
		border-radius: 6px;
		padding: 0 16px;
		font-weight: 630;
		gap: 8px;
		background: #ffffff12;
		box-shadow: inset 0 0 0 1px #ffffff4a;
	}
	.hero button:first-child {
		background: white;
		color: #0b2551;
	}
	button:hover {
		filter: brightness(0.9);
	}
	svg {
		width: 18px;
		height: 18px;
	}
	.row {
		margin: 23px 0 8px;
		justify-content: space-between;
		font-size: 15px;
	}
	small,
	.foot b {
		display: block;
		color: var(--text-thirdly);
		font-size: 12px;
	}
	.wallet {
		width: 100%;
		text-align: start;
		padding: 11px 8px;
		gap: 14px;
		font-size: 13px;
	}
	.wallet + .wallet {
		border-top: 1px solid var(--border-color);
	}
	.wallet svg {
		border-radius: 50%;
		padding: 5px;
		background: #1a9c83;
	}
	.wallet:has(use[href$='ETH']) svg {
		background: #586fc3;
	}
	.wallet:has(use[href$='BTC']) svg {
		background: #f79820;
	}
	.wallet:has(use[href$='SOL']) svg {
		background: #090c15;
	}
	.wallet svg {
		width: 31px;
		height: 31px;
	}
	.wallet:hover {
		background: var(--bg-accent);
	}
	code {
		margin-inline-start: auto;
		font-size: 11px;
		color: var(--text-secondary);
	}
	.foot,
	.more {
		border-top: 1px solid var(--border-color);
		margin-top: 24px;
		padding-top: 18px;
		color: var(--accent-primary);
		gap: 18px;
	}
	.foot b {
		margin-inline-end: auto;
	}
	@media (width<64rem) {
		.hero {
			background-image:
				linear-gradient(90deg, #0f213dfa, #102445c2 48%, #11244503 84%), url('/ui/support.webp');
			padding: 18px 15px;
		}
		h2 {
			font-size: 18px;
		}
		p {
			max-width: 65%;
			font-size: 12px;
			margin: 8px 0 15px;
		}
		.hero button {
			padding: 0 11px;
		}
		.wallet {
			padding-inline: 1px;
			gap: 7px;
		}
		.wallet small {
			font-size: 10px;
		}
		.more {
			display: flex;
			width: 100%;
			gap: 8px;
			align-items: center;
			margin-top: 8px;
			padding-block: 10px;
			border-top: none;
			border-bottom: 1px solid var(--border-color);
			color: color-mix(in srgb, #ff83ae 80%, var(--text-primary));
		}
		.foot {
			gap: 12px;
		}
	}
</style>
