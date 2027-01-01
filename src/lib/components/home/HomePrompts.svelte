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
	import { homePrompts, REMINDER_DELAY } from '$lib/services/app/SupportPromptService';
	import { isAndroid } from '$lib/platform/capabilities';
	import ModalManager from '../modals/ModalManager';
	import PromptCard from '../shared/PromptCard.svelte';
	import DonationProgressBar from './DonationProgressBar.svelte';
	import HomepageMessageBanner from './HomepageMessageBanner.svelte';

	const prefs = $derived(globalState.settings?.persistentUiState);
	let raw = $state<HomepageMessage | null>(null);
	let now = $state(Date.now());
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
					campaign: message?.fingerprint,
					version: updateKey ?? undefined
				},
				now
			)
	);
	onMount(() => {
		let active = true;
		let nextLookup = 0;
		let timer: ReturnType<typeof setTimeout>;
		/** @returns {void} Actualise les offres visibles et conserve la dernière campagne en cas de panne. */
		function refresh() {
			if (document.hidden) return;
			now = Date.now();
			void VersionService.init();
			if (now < nextLookup) return;
			const interval = 5 * 60_000;
			nextLookup = now + interval;
			clearTimeout(timer);
			timer = setTimeout(refresh, interval);
			lookup ??= getHomepageMessage()
				.catch(() => null)
				.finally(() => {
					lookup = undefined;
				});
			void lookup.then((value) => {
				if (!active || !value) return;
				now = Date.now();
				raw = value;
			});
		}
		window.addEventListener('focus', refresh);
		document.addEventListener('visibilitychange', refresh);
		const unsubscribe = locale.subscribe(refresh);
		return () => {
			active = false;
			clearTimeout(timer);
			window.removeEventListener('focus', refresh);
			document.removeEventListener('visibilitychange', refresh);
			unsubscribe();
		};
	});
	$effect(() => {
		const campaign = raw?.campaign;
		const next = Math.min(
			cards?.nextChange ?? Infinity,
			...[campaign?.startsAt, campaign?.expiresAt]
				.map((date) => Date.parse(date ?? ''))
				.filter((time) => time > now)
		);
		if (!Number.isFinite(next)) return;
		const timer = setTimeout(
			() => {
				now = Date.now();
			},
			Math.min(2147483647, next - Date.now())
		);
		return () => clearTimeout(timer);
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
		now = Date.now();
		if (card === 'announcement' && message) {
			prefs.dismissedCampaigns.push(message.fingerprint);
		} else if (card === 'update' && update && updateKey) {
			prefs.updateReminder = { version: updateKey, until: now + REMINDER_DELAY };
			VersionService.track(later ? 'postponed' : 'dismissed', update);
		} else if (card === 'donation') {
			prefs.donationClosedAt = now;
		}
		void Settings.save().catch(console.error);
	}
</script>

{#if cards?.donation}
	<DonationProgressBar close={() => dismiss('donation')} />
{/if}

{#if cards?.announcement || cards?.update}
	<div class="news">
		{#if cards?.announcement && message}
			{#key message.fingerprint}<HomepageMessageBanner
					{message}
					ondismiss={() => dismiss('announcement')}
				/>{/key}
		{/if}
		{#if cards?.update && update}
			{@const count = VersionService.updatesBehind}
			{@const title =
				update.level === 'critical'
					? $updateLabels.criticalUpdate()
					: update.level === 'important'
						? $updateLabels.importantUpdate()
						: $LL.home.updateAvailableTitle()}
			{#key update.id}
				<PromptCard
					label={count >= 2 ? title + ' (' + $updateLabels.versionsBehind({ count }) + ')' : title}
					icon="system_update_alt"
					color={VersionService.updateLevel === 'critical'
						? '#f87171'
						: VersionService.updateLevel === 'important'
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
