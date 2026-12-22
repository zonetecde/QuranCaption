<script module lang="ts">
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
		const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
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
	import DonationButtons from '../shared/DonationButtons.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import PromptCard from '../shared/PromptCard.svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { onMount } from 'svelte';
	let {
		inline = false,
		close = () => {},
		seen
	}: { inline?: boolean; close?: () => void; seen?: () => void } = $props();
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
	let currentAmount = $state(0);
	let goal = $state(250);
	let isLoading = $state(true);
	let isVisible = $state(true);

	let percentage = $derived(Math.min((currentAmount / goal) * 100, 100));
	let isComplete = $derived(currentAmount >= goal);

	/** Nom du mois en cours, localisé. */
	let monthName = $derived.by(() => {
		const lang = language;
		return new Intl.DateTimeFormat(lang, { month: 'long' }).format(now);
	});

	/** @returns {Promise<void>} Charge la progression partagée sans masquer les liens de soutien. */
	async function loadProgress(month: Date) {
		try {
			const data = await donationProgress();
			if (month !== now) return;
			currentAmount = data.currentAmount;
			goal = data.goal;
		} catch {
			if (month === now) isVisible = false;
		} finally {
			if (month === now) isLoading = false;
		}
	}

	onMount(() => {
		let timer: number;
		/** Actualise au prochain changement de mois. @returns {void} */
		function refresh() {
			now = new Date();
			isVisible = true;
			isLoading = true;
			void loadProgress(now);
			timer = window.setTimeout(
				refresh,
				Math.min(
					2147483647,
					new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime() - Date.now() + 1
				)
			);
		}
		refresh();
		return () => clearTimeout(timer);
	});
</script>

{#snippet progress()}
	<div class="flex justify-between gap-2 text-xs mt-2 mb-1">
		<span><b>{currency.format(currentAmount)}</b> / {currency.format(goal)}</span>
		<b>{new Intl.NumberFormat(language, { style: 'percent' }).format(percentage / 100)}</b>
	</div>
	<progress
		class="block h-2 w-full"
		aria-label={$LL.donation.monthlyGoal()}
		value={percentage}
		max="100"
	></progress>
{/snippet}
{#if isVisible && !isLoading}
	{#if inline}<strong>{$LL.donation.monthlyGoal()}</strong>{@render progress()}
	{:else}
		<PromptCard
			label={$t.goal() + ' · ' + monthName}
			icon="favorite_border"
			color="#f49bc4"
			{close}
			{seen}
		>
			<div class="flex flex-col sm:flex-row sm:items-center gap-x-6 gap-y-3">
				<div class="flex-1 min-w-0">
					<h3 class="prompt-title">{isComplete ? $t.thanks() : $LL.donation.supportFuture()}</h3>
					{#if !isComplete}<p class="text-secondary">{$LL.donation.donationsSupport()}</p>{/if}
					{@render progress()}
				</div>
				<DonationButtons />
			</div>
		</PromptCard>
	{/if}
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
