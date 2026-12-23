<script lang="ts">
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getReflectionSubmissionScopes } from '$lib/services/quran/QuranReflectionService';
	import LL from '$lib/i18n/i18n-svelte';

	import { preferences } from '$lib/i18n/preferences';

	let { compact = false }: { compact?: boolean } = $props();
	const publicState = $derived(quranAuthService.publicState);
	const displayName = $derived(
		publicState.user?.name ||
			publicState.user?.preferredUsername ||
			publicState.user?.email ||
			publicState.user?.sub ||
			''
	);
	const expiresLabel = $derived(
		publicState.expiresAt ? new Date(publicState.expiresAt).toLocaleString() : null
	);

	async function connect(): Promise<void> {
		await quranAuthService.beginLogin(getReflectionSubmissionScopes('public'));
	}

	async function disconnect(): Promise<void> {
		await quranAuthService.disconnect();
	}
</script>

{#if compact}
	<button
		class="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
		style="background: var(--bg-accent); color: var(--text-secondary);"
		onclick={publicState.status === 'connected' ? disconnect : connect}
		disabled={publicState.status === 'connecting'}
	>
		<span class="material-icons text-base">account_circle</span>
		{publicState.status === 'connected'
			? $LL.settings.disconnect()
			: publicState.status === 'connecting'
				? $LL.settings.waitingForLogin()
				: $LL.settings.connectWithQuranCom()}
	</button>
{:else}
	<h3 class="pref-heading">Quran.com</h3>
	<p class="pref-desc">{$LL.settings.quranFoundationIntegrationDescription()}</p>
	<div class="pref-row">
		<img src="/ui/icons/qdc-icon-gold.svg" alt="" width="19" height="19" class="shrink-0" />
		<div>
			<p class="font-medium">
				{publicState.status === 'connected'
					? $LL.settings.connected()
					: publicState.status === 'connecting'
						? $LL.settings.connecting()
						: publicState.status === 'error'
							? $LL.settings.connectionError()
							: $LL.settings.notConnected()}
			</p>
			{#if publicState.status === 'connected'}
				{#if displayName}<p class="pref-sub">
						{$LL.settings.signedInAs({ name: displayName })}
					</p>{/if}
				{#if publicState.user?.sub}<p class="pref-sub">
						{$LL.settings.subjectLabel({ id: publicState.user.sub })}
					</p>{/if}
				{#if expiresLabel}<p class="pref-sub">
						{$LL.settings.accessTokenExpires({ date: expiresLabel })}
					</p>{/if}
			{:else if publicState.status === 'connecting'}
				<p class="pref-sub">{$LL.settings.finishLoginBrowser()}</p>
			{:else if publicState.status === 'error' && publicState.errorMessage}
				<p class="text-xs text-red-400" role="alert">{publicState.errorMessage}</p>
			{/if}
		</div>
		{#if publicState.status === 'connected'}
			<button class="pref-action" onclick={disconnect}>{$LL.settings.disconnect()}</button>
		{:else}
			<button
				class="pref-action primary"
				onclick={connect}
				disabled={publicState.status === 'connecting'}
			>
				{$preferences.signIn()}
			</button>
		{/if}
	</div>
	{#if globalState.settings}
		{@const ui = globalState.settings.persistentUiState}
		<label class="pref-row cursor-pointer">
			<div>
				<p class="font-medium">{$preferences.reflect()}</p>
				<p class="pref-sub">{$preferences.reflectHelp()}</p>
			</div>
			<input
				type="checkbox"
				role="switch"
				aria-label={$preferences.reflect()}
				checked={!ui.hideReflectionPromptAfterExport}
				onchange={(e) => {
					ui.hideReflectionPromptAfterExport = !e.currentTarget.checked;
					void Settings.save();
				}}
			/>
		</label>
	{/if}
{/if}
