<script module lang="ts">
	const DONATION_API_URL = 'https://api.qurancaption.com/donation/progress';
	const CACHE_MS = 5 * 60 * 1000;
	const BANNER_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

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
		const cached = goals.get(product);
		if (cached && Date.now() < cached.expires) return cached.request;
		const request = fetch(DONATION_API_URL + '?product=' + product)
			.then(async (response) => {
				if (!response.ok) throw new Error('HTTP ' + response.status);
				const data: DonationData = await response.json();
				if (!Number.isFinite(data.currentAmount) || !Number.isFinite(data.goal) || data.goal <= 0)
					throw Error();
				goals.set(product, { request, expires: Date.now() + CACHE_MS });
				return data;
			})
			.catch((error) => {
				goals.delete(product);
				throw error;
			});
		goals.set(product, { request, expires: Infinity });
		return request;
	}
</script>

<script lang="ts">
	import 'material-icons/iconfont/material-icons.css';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Settings, { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';

	let { suppressed = false, inline = false }: { suppressed?: boolean; inline?: boolean } = $props();

	let currentAmount = $state(0);
	let goal = $state(250);
	let isLoading = $state(true);
	let isVisible = $state(true);

	let percentage = $derived(Math.min((currentAmount / goal) * 100, 100));
	let isComplete = $derived(currentAmount >= goal);

	/** Nom du mois en cours, localisé. */
	let monthName = $derived.by(() => {
		const lang = globalState.settings?.persistentUiState.language ?? 'en';
		return new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date());
	});

	/** @returns {Promise<void>} Charge la progression partagée sans masquer les liens de soutien. */
	async function loadProgress() {
		try {
			const data = await donationProgress();
			currentAmount = data.currentAmount;
			goal = data.goal;
		} catch {
			isVisible = false;
		} finally {
			isLoading = false;
		}
	}

	function shouldShowBanner(): boolean {
		const settings = globalState.settings;
		if (!settings) return true;
		const lastClosed = settings.persistentUiState.lastClosedDonationBanner;
		if (!lastClosed) return true;
		return Date.now() - new Date(lastClosed).getTime() >= BANNER_COOLDOWN_MS;
	}

	async function dismissBanner() {
		isVisible = false;
		const settings = globalState.settings;
		if (!settings) return;
		settings.persistentUiState.lastClosedDonationBanner = new Date().toISOString();
		try {
			await Settings.save();
		} catch (error) {
			console.error('Failed to persist banner dismissal:', error);
			toast.error(get(LL).donation.failedToSavePreference());
		}
	}

	function handleDonateClick() {
		globalState.uiState.settingsTab = SettingsTab.SUPPORT;
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.isSettingsOpen = true;
	}

	$effect(() => {
		if (inline || shouldShowBanner()) {
			void loadProgress();
		} else {
			isVisible = false;
		}
	});
</script>

{#if inline}
	{#if isVisible && !isLoading}
		<div class="goal">
			<strong>{$LL.donation.monthlyGoal()}</strong><span dir="ltr"
				><b>{currentAmount} $</b> / {goal} $</span
			>
		</div>
		<div class="meter"><div style:width={percentage + '%'}></div></div>
	{/if}
{:else if isVisible && !isLoading && !suppressed && !globalState.uiState.showReflectionPrompt}
	<div class="donation-banner fixed z-[900]">
		<div class="banner-content p-3.5 sm:p-4">
			<div class="flex items-start gap-3">
				<div class="banner-icon shrink-0 w-11 h-11 rounded-2xl flex items-center justify-center">
					<span class="material-icons-outlined text-2xl">volunteer_activism</span>
				</div>

				<div class="min-w-0 flex-1">
					<div class="flex items-center justify-between gap-3">
						<p
							class="flex flex-wrap items-center gap-x-2 text-[11px] font-bold uppercase text-accent-primary"
						>
							{#if !isComplete}<span>{$LL.donation.monthlyGoal()}</span>{/if}
							<span>{monthName}</span>
						</p>
						<span class="progress-badge shrink-0 font-mono text-[12px] font-bold tabular-nums">
							{percentage.toFixed(0)}%
						</span>
					</div>
					<p class="mt-1 text-[15px] sm:text-base font-bold text-primary leading-tight">
						{$LL.donation.supportFuture()}
					</p>
					<p class="mt-1 text-[12px] sm:text-[13px] text-secondary leading-snug">
						{$LL.donation.donationsSupport()}
					</p>
				</div>

				<!-- Fermer -->
				<button
					class="close-btn shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-thirdly hover:text-primary hover:bg-white/10 transition-colors"
					onclick={dismissBanner}
					aria-label={get(LL).common.close()}
					title={get(LL).common.close()}
				>
					<span class="material-icons-outlined text-base">close</span>
				</button>
			</div>

			<div class="mt-3 flex flex-col sm:flex-row sm:items-end gap-3">
				<div class="flex-1 min-w-0">
					<span class="text-[12px] font-mono font-semibold text-primary tracking-tight">
						{currentAmount > goal
							? $LL.donation.donationRaised({ raised: `$${currentAmount.toFixed(0)}` })
							: $LL.donation.donationProgress({
									raised: `$${currentAmount.toFixed(0)}`,
									goal: `$${goal}`
								})}
					</span>
					<div class="progress-track mt-1.5 h-2.5 rounded-full overflow-hidden">
						<div
							class="progress-fill h-full rounded-full transition-all duration-700 ease-out"
							class:complete={isComplete}
							style="width: {percentage}%"
						></div>
					</div>
				</div>

				<!-- Bouton don -->
				<button
					class="donate-btn shrink-0 w-full sm:w-auto flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-200"
					onclick={handleDonateClick}
					aria-label={$LL.donation.donateToHelp()}
				>
					<span class="material-icons-outlined text-lg">favorite</span>
					<span>{$LL.donation.makeDonation()}</span>
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.goal {
		display: flex;
		justify-content: space-between;
		margin: 20px 0 12px;
		font-size: 13px;
	}
	.goal b {
		color: #e55a94;
	}
	.meter {
		height: 5px;
		border-radius: 4px;
		background: var(--bg-accent);
		margin-bottom: 24px;
		overflow: hidden;
	}
	.meter div {
		background: #ff96b9;
		height: 100%;
	}
	.donation-banner {
		bottom: 0;
		left: 50%;
		width: min(calc(100vw - 1rem), 760px);
		transform: translateX(-50%);
		background:
			linear-gradient(
				180deg,
				color-mix(in srgb, var(--accent-primary) 10%, var(--bg-secondary)) 0%,
				var(--bg-secondary) 100%
			),
			var(--bg-secondary);
		border: 1px solid color-mix(in srgb, var(--accent-primary) 24%, var(--border-color));
		border-bottom: 0;
		border-radius: 1.25rem 1.25rem 0 0;
		box-shadow:
			0 -14px 42px rgba(0, 0, 0, 0.36),
			inset 0 1px 0 rgba(255, 255, 255, 0.12);
		overflow: hidden;
		animation: bannerSlideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.donation-banner::before {
		content: '';
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: linear-gradient(
			90deg,
			rgba(255, 255, 255, 0.08),
			transparent 20%,
			transparent 80%,
			rgba(255, 255, 255, 0.05)
		);
	}

	.banner-content {
		position: relative;
	}

	.banner-icon {
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		color: var(--accent-primary);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.12),
			0 0 18px color-mix(in srgb, var(--accent-primary) 24%, transparent);
	}

	.progress-badge {
		padding: 0.25rem 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		color: var(--accent-primary);
	}

	.progress-track {
		background: rgba(255, 255, 255, 0.1);
		border: 1px solid rgba(255, 255, 255, 0.12);
		box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.28);
	}

	.progress-fill {
		background: linear-gradient(
			90deg,
			var(--accent-primary),
			color-mix(in srgb, var(--accent-primary) 55%, #ffffff)
		);
		box-shadow: 0 0 16px color-mix(in srgb, var(--accent-primary) 34%, transparent);
	}

	.progress-fill.complete {
		background: linear-gradient(90deg, #16a34a, #84cc16);
		box-shadow: 0 0 18px rgba(132, 204, 22, 0.45);
	}

	@keyframes bannerSlideUp {
		from {
			opacity: 0;
			transform: translate(-50%, 100%);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	.donate-btn {
		background: var(--accent-primary);
		border: 1px solid rgba(255, 255, 255, 0.22);
		color: var(--text-on-accent);
		box-shadow:
			0 10px 24px color-mix(in srgb, var(--accent-primary) 24%, transparent),
			inset 0 1px 0 rgba(255, 255, 255, 0.22);
	}

	.donate-btn:hover {
		box-shadow:
			0 12px 30px color-mix(in srgb, var(--accent-primary) 34%, transparent),
			inset 0 1px 0 rgba(255, 255, 255, 0.28);
		transform: translateY(-1px);
	}
</style>
