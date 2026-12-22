<script module lang="ts">
	let lookup: Promise<HomepageMessage | null> | undefined;
	const viewedUpdates = new Set<string>();
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { updateLabels } from '$lib/i18n/updateLabels';
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import {
		getHomepageMessage,
		type HomepageMessage
	} from '$lib/services/styles/StylePresetLibraryService';
	import { announcement } from '$lib/services/app/announcement';
	import { homePrompts } from '$lib/services/app/SupportPromptService';
	import { promptSession } from '$lib/services/app/promptSession.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import ModalManager from '../modals/ModalManager';
	import PromptCard from '../shared/PromptCard.svelte';
	import DonationProgressBar from './DonationProgressBar.svelte';
	import HomepageMessageBanner from './HomepageMessageBanner.svelte';

	const prefs = $derived(globalState.settings?.persistentUiState);
	let raw = $state<HomepageMessage | null>(null);
	let donationClosed = $state(false);
	let now = $state(Date.now());
	let presented = $state(false);
	const update = $derived(VersionService.latestUpdate);
	const updateKey = $derived(update && visibleUpdateKey(update.version));
	const message = $derived(
		announcement(
			raw,
			$locale,
			import.meta.env.TAURI_ENV_PLATFORM || 'windows',
			VersionService.currentVersion,
			now
		)
	);
	const cards = $derived(
		prefs &&
			homePrompts(
				prefs,
				{
					announcement:
						!!message &&
						prefs.dismissedHomepageMessageFingerprint !== message.fingerprint &&
						!prefs.dismissedCampaigns?.includes(message.fingerprint),
					version: updateKey ?? undefined,
					donation: !promptSession.supportSeen
				},
				now
			)
	);
	onMount(() => {
		let active = true;
		/** @returns {void} Rafraîchit les offres visibles, sans requête lorsque la vue est cachée. */
		const refresh = () => {
			if (!document.hidden) {
				now = Date.now();
				void VersionService.init();
			}
		};
		const timer = setInterval(refresh, 60_000);
		window.addEventListener('focus', refresh);
		const unsubscribe = locale.subscribe(refresh);
		// Partager uniquement la requête en cours, jamais le contenu d’une visite précédente.
		lookup ??= getHomepageMessage()
			.catch(() => null)
			.finally(() => {
				lookup = undefined;
			});
		void lookup.then((value) => {
			if (!active) return;
			now = Date.now();
			raw = value;
		});
		return () => {
			active = false;
			clearInterval(timer);
			window.removeEventListener('focus', refresh);
			unsubscribe();
		};
	});
	$effect(() => {
		const end = Date.parse(raw?.campaign?.expiresAt || '');
		if (message && end > now) {
			const timer = setTimeout(
				() => {
					now = Date.now();
				},
				Math.min(2147483647, end - Date.now())
			);
			return () => clearTimeout(timer);
		}
	});

	/**
	 * Limite les décisions à la version et à la plateforme locales.
	 * @param {string} version Numéro de version publié.
	 * @returns {string} Clé persistante du rappel.
	 */
	function visibleUpdateKey(version: string): string {
		return (import.meta.env.TAURI_ENV_PLATFORM || 'windows') + ':' + version;
	}

	/** Enregistre la décision pour cette visite et cette campagne.
	 * @param {'donation' | 'update' | 'announcement'} card Carte fermée.
	 * @param {boolean} later Reporter la mise à jour.
	 * @returns {void}
	 */
	function dismiss(card: 'donation' | 'update' | 'announcement', later = false) {
		if (!prefs) return;
		if (card === 'announcement' && message) {
			prefs.dismissedHomepageMessageFingerprint = message.fingerprint;
			(prefs.dismissedCampaigns ??= []).push(message.fingerprint);
		} else if (card === 'update' && update && updateKey) {
			prefs.lastClosedUpdateModal = new Date().toISOString();
			if (later) prefs.delayedVersion = updateKey;
			else prefs.ignoredVersion = updateKey;
			VersionService.track(later ? 'postponed' : 'dismissed', update);
		} else if (card === 'donation') {
			donationClosed = true;
			prefs.lastClosedDonationBanner = new Date().toISOString();
		}
		void Settings.save().catch(console.error);
	}
</script>

{#if !donationClosed && (presented || cards?.donation) && !globalState.uiState.showExportMonitor}
	<DonationProgressBar
		close={() => dismiss('donation')}
		seen={() => {
			if (!prefs || presented) return;
			presented = true;
			promptSession.supportSeen = true;
			prefs.supportSeenAt = Date.now();
			void Settings.save().catch(console.error);
		}}
	/>
{/if}

{#if cards?.announcement || cards?.update}
	<div class="news">
		{#if cards?.announcement && message}
			<HomepageMessageBanner {message} ondismiss={() => dismiss('announcement')} />
		{/if}
		{#if cards?.update && update}
			{#key update.id}
				<PromptCard
					label={update.level === 'critical'
						? $updateLabels.criticalUpdate()
						: update.level === 'important'
							? $updateLabels.importantUpdate()
							: $LL.home.updateAvailableTitle()}
					icon="system_update_alt"
					color={update.level === 'critical'
						? '#f87171'
						: update.level === 'important'
							? '#facc51'
							: undefined}
					close={() => dismiss('update')}
					seen={() => {
						if (viewedUpdates.has(update.id)) return;
						viewedUpdates.add(update.id);
						VersionService.track('card_viewed', update);
					}}
				>
					<h3 class="prompt-title">Quran Caption <bdi>{update.version}</bdi></h3>
					{#if update.summary}<p dir="auto" class="text-secondary line-clamp-2">
							{update.summary}
						</p>{/if}
					<div class="prompt-actions">
						<button type="button" onclick={() => ModalManager.newUpdateModal('install', update)}>
							{isAndroid ? $updateLabels.openGooglePlay() : $LL.home.updateNow()}
						</button>
						<button type="button" onclick={() => ModalManager.newUpdateModal('history', update)}>
							{$LL.home.whatsNew()}
						</button>
						<button type="button" onclick={() => dismiss('update', true)}>{$t.later()}</button>
					</div>
				</PromptCard>
			{/key}
		{/if}
	</div>
{/if}

<style>
	.news {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
		column-gap: 14px;
	}
</style>
