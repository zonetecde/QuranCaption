<script module lang="ts">
	import { nextMonth } from '$lib/services/app/SupportPromptService';
	const DONATION_API_URL = 'https://api.qurancaption.com/donation/progress';
	const CACHE_MS = 5 * 60 * 1000;

	type DonationData = {
		currentAmount: number;
		goal: number;
		updatedAt: string;
	};

	const goals = new Map<string, { request: Promise<DonationData>; expires: number }>();

	/** @param {string} product Objectif du produit. @returns {Promise<DonationData>} Progression partagée pendant cinq minutes après réception. */
	export function donationProgress(
		product: 'quran-caption' | 'minbar-caption' = 'quran-caption'
	): Promise<DonationData> {
		const date = new Date();
		const monthEnd = nextMonth(date.getTime());
		const cached = goals.get(product);
		if (cached && Date.now() < cached.expires) return cached.request;
		const request = fetch(DONATION_API_URL + '?product=' + product, {
			signal: AbortSignal.timeout(5000)
		})
			.then(async (response) => {
				if (!response.ok) throw new Error('HTTP ' + response.status);
				const data: DonationData = await response.json();
				if (
					!Number.isFinite(data.currentAmount) ||
					!Number.isFinite(data.goal) ||
					data.currentAmount < 0 ||
					data.goal <= 0 ||
					Date.now() >= monthEnd ||
					!(
						Date.parse(data.updatedAt) >= new Date(date.getFullYear(), date.getMonth(), 1).getTime()
					)
				)
					throw Error();
				goals.set(product, { request, expires: Math.min(monthEnd, Date.now() + CACHE_MS) });
				return data;
			})
			.catch((error) => {
				if (goals.get(product)?.request === request) goals.delete(product);
				throw error;
			});
		goals.set(product, { request, expires: monthEnd });
		return request;
	}
</script>

<script lang="ts">
	import 'material-icons/iconfont/material-icons.css';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import DonationButtons from '../shared/DonationButtons.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import PromptCard from '../shared/PromptCard.svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { onMount } from 'svelte';
	let { inline = false, close = () => {} }: { inline?: boolean; close?: () => void } = $props();
	const language = $derived($locale);
	const currency = $derived(
		new Intl.NumberFormat(language, {
			style: 'currency',
			currency: 'USD',
			maximumFractionDigits: 2,
			minimumFractionDigits: 0
		})
	);
	let now = $state(new Date());
	let progressData = $state<DonationData | null>(null);
	let ratio = $derived(progressData ? progressData.currentAmount / progressData.goal : 0);

	/** Nom du mois en cours, localisé. */
	let monthName = $derived.by(() => {
		const lang = language;
		return new Intl.DateTimeFormat(lang, { month: 'long' }).format(now);
	});

	onMount(() => {
		let timer: ReturnType<typeof setTimeout>;
		let active = true;
		/** Réessaie après une panne et renouvelle la campagne au changement de mois.
		 * @returns {void}
		 */
		function refresh() {
			const time = Date.now();
			if (time >= nextMonth(now.getTime())) progressData = null;
			now = new Date(time);
			const end = nextMonth(time);
			timer = setTimeout(refresh, Math.min(CACHE_MS, end - time));
			if (document.hidden) return;
			void donationProgress()
				.then((data) => {
					if (active && Date.now() < end) progressData = data;
				})
				.catch(() => {});
		}
		/** @returns {void} Actualise la progression au retour sur la fenêtre. */
		function resume() {
			if (document.hidden) return;
			clearTimeout(timer);
			refresh();
		}
		refresh();
		document.addEventListener('visibilitychange', resume);
		return () => {
			active = false;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', resume);
		};
	});
</script>

{#snippet progress()}
	{#if progressData}
		<div class="flex justify-between gap-2 text-xs mb-1" class:mt-2={inline || !display.compact}>
			<span
				><b>{currency.format(progressData.currentAmount)}</b> / {currency.format(
					progressData.goal
				)}</span
			>
			<b>{new Intl.NumberFormat(language, { style: 'percent' }).format(ratio)}</b>
		</div>
		<progress
			class="block h-2 w-full"
			aria-label={$LL.donation.monthlyGoal()}
			value={Math.min(ratio * 100, 100)}
			max="100"
		></progress>
	{/if}
{/snippet}
{#if inline}
	{#if progressData}<strong>{$LL.donation.monthlyGoal()}</strong>{@render progress()}{/if}
{:else}
	<PromptCard
		label={display.compact ? $LL.donation.supportFuture() : $t.goal() + ' (' + monthName + ')'}
		icon="favorite_border"
		color="#f49bc4"
		{close}
	>
		<div class="flex flex-col lg:flex-row lg:items-center gap-x-6 gap-y-3">
			{#if !display.compact || progressData}
				<div class="flex-1 min-w-0">
					{#if !display.compact}
						<h3 class="prompt-title">{$LL.donation.supportFuture()}</h3>
						<p class="text-secondary">{$LL.donation.donationsSupport()}</p>
					{/if}
					{@render progress()}
				</div>
			{/if}
			<DonationButtons
				compact={display.compact}
				onCrypto={() => {
					globalState.uiState.settingsTab = 'support';
					globalState.uiState.openSettingsSectionDirectly = true;
					globalState.uiState.isSettingsOpen = true;
				}}
			/>
		</div>
	</PromptCard>
{/if}

<style>
	progress {
		appearance: none;
		border: 0;
		border-radius: 8px;
		overflow: hidden;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
	}
	progress::-webkit-progress-value {
		background: var(--tint, var(--accent-primary));
		border-radius: 8px;
	}
</style>
