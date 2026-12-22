<script lang="ts">
	import { untrack } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Settings, { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { DAY } from '$lib/services/app/SupportPromptService';
	import { promptSession } from '$lib/services/app/promptSession.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { openSupportLink } from '../settings/Support.svelte';
	import PromptCard from '../shared/PromptCard.svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { preferences } from '$lib/i18n/preferences';
	import LL from '$lib/i18n/i18n-svelte';
	let { presented, hide }: { presented: () => void; hide: () => void } = $props();
	const prefs = globalState.settings!.persistentUiState;
	const index = untrack(() => (prefs.donationPromptImpressions || 0) % 3);
	const source = 'post_export';
	/** Compte la citation à sa première présentation. @returns {void} */
	function seen() {
		if (promptSession.supportSeen) return;
		presented();
		promptSession.supportSeen = true;
		prefs.supportSeenAt = Date.now();
		prefs.donationPromptImpressions = (prefs.donationPromptImpressions || 0) + 1;
		AnalyticsService.trackSupportPanelImpression(source, index);
		void Settings.save().catch(console.error);
	}
	/** Applique le délai propre au choix. @param {number} days Délai en jours. @returns {void} */
	function dismiss(days: number) {
		hide();
		promptSession.supportSeen = true;
		prefs.supportSeenAt = Date.now();
		prefs.lastClosedDonationPromptModal = new Date().toISOString();
		prefs.testimonialUntil = Date.now() + days * DAY;
		AnalyticsService.trackSupportPanelDismissed(source, days === 14 ? 'remind_later' : 'close');
		void Settings.save().catch(console.error);
	}
	/** Ouvre le formulaire ou la boutique native. @param {boolean} review Demande d'avis. @returns {void} */
	function open(review: boolean) {
		AnalyticsService.trackSupportPanelCtaClicked(source, review ? 'feedback' : 'donate');
		dismiss(14);
		if (review && isAndroid) {
			void openSupportLink(
				'https://play.google.com/store/apps/details?id=com.qurancaption',
				$preferences.review()
			);
			return;
		}
		const ui = globalState.uiState;
		ui.showExportMonitor = false;
		if (review) ui.feedbackSource = 'donation_post_export';
		ui.settingsTab = review ? 'review' : SettingsTab.SUPPORT;
		ui.openSettingsSectionDirectly = true;
		ui.isSettingsOpen = true;
	}
</script>

<div class="community">
	<PromptCard
		label={$t.community()}
		color="#c6a5ff"
		icon="format_quote"
		close={() => dismiss(30)}
		{seen}
	>
		<blockquote>
			« {[
				$LL.donation.testimonialYahya(),
				$LL.donation.testimonialAhmad(),
				$LL.donation.testimonialSarmad()
			][index]} »
		</blockquote>
		<small class="text-secondary">— {['Yahya', 'Ahmad', 'Sarmad'][index]}</small>
		<div class="prompt-actions">
			<button onclick={() => open(false)}>{$t.support()}</button>
			{#if !prefs.reviewSent}<button class="border border-color" onclick={() => open(true)}
					>{$preferences.review()}</button
				>{/if}
			<button onclick={() => dismiss(14)}>{$t.later()}</button>
		</div>
	</PromptCard>
</div>

<style>
	.community {
		padding: 10px 14px;
	}
	.community :global(.prompt) {
		padding: 11px 12px;
		border-radius: 8px;
		margin: 0;
		background: color-mix(in srgb, #7c46aa 14%, var(--bg-secondary));
	}
	.community :global(.tag) {
		text-transform: none;
		letter-spacing: 0;
		font-size: 12px;
		margin-bottom: 4px;
	}
	.community blockquote {
		display: inline;
	}
	.community :global(.prompt-actions) {
		margin-top: 7px;
		gap: 5px;
	}
	.community :global(.prompt-actions button) {
		font-size: 12px;
		padding: 5px 9px;
	}
	.community :global(.dismiss) {
		inset-block-start: 1px;
	}
	@media (max-width: 710px) {
		.community {
			padding: 10px 12px;
		}
		.community :global(.prompt) {
			padding: 9px 8px;
		}
		.community :global(.prompt-actions button) {
			min-height: 38px;
		}
	}
</style>
