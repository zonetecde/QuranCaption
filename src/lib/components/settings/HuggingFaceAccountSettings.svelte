<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { preferences } from '$lib/i18n/preferences';
	import LL from '$lib/i18n/i18n-svelte';
	import StyleInfo from '$lib/components/projectEditor/tabs/styleEditor/StyleInfo.svelte';

	type AccountStatus = {
		configured: boolean;
		valid: boolean;
		username: string | null;
	};

	let { badge = false }: { badge?: boolean } = $props();
	let copy = $derived($LL.settings);
	let token = $state('');
	let status = $state<AccountStatus | null>(null);
	let isLoading = $state(true);
	let error = $state('');
	let isExpanded = $state(false);

	/** Charge l'état du compte Hugging Face depuis le coffre-fort du système. */
	async function refreshStatus(): Promise<void> {
		isLoading = true;
		error = '';
		try {
			status = await invoke<AccountStatus>('hugging_face_account_status');
		} catch (failure) {
			AnalyticsService.diagnose('hugging_face', 'refresh', failure);
			error = copy.huggingFaceValidationFailed();
		} finally {
			isLoading = false;
		}
	}

	/** Valide puis stocke le token Hugging Face dans le coffre-fort du système. */
	async function connect(): Promise<void> {
		if (!token.trim()) return;
		isLoading = true;
		error = '';
		try {
			status = await invoke<AccountStatus>('hugging_face_account_connect', { token });
			token = '';
			isExpanded = false;
		} catch (failure) {
			AnalyticsService.diagnose('hugging_face', 'connect', failure);
			error = copy.huggingFaceInvalidToken();
		} finally {
			isLoading = false;
		}
	}

	/** Supprime le token Hugging Face du coffre-fort du système. */
	async function disconnect(): Promise<void> {
		isLoading = true;
		error = '';
		try {
			await invoke('hugging_face_account_disconnect');
			status = { configured: false, valid: false, username: null };
		} catch (failure) {
			AnalyticsService.diagnose('hugging_face', 'disconnect', failure);
			error = copy.huggingFaceValidationFailed();
		} finally {
			isLoading = false;
		}
	}

	onMount(() => {
		void refreshStatus();
	});
</script>

{#if badge}
	<div
		class="flex flex-wrap items-center gap-2 rounded-xl border border-color bg-primary p-3 text-xs"
	>
		<div class="flex items-center gap-1.5">
			<strong>{copy.huggingFaceAccount()}</strong>
			<StyleInfo description={copy.huggingFaceQuotaDescription()} />
		</div>
		{#if status?.valid}<span class="text-green-400 truncate"
				>@{status.username ?? copy.huggingFaceConfigured()}</span
			>{/if}
		{#if status?.configured}
			<button class="btn ms-auto px-3 py-1.5" disabled={isLoading} onclick={disconnect}
				>{copy.huggingFaceDisconnect()}</button
			>
		{:else}
			<button
				class="btn-accent ms-auto px-3 py-1.5 font-semibold"
				disabled={isLoading}
				aria-expanded={isExpanded}
				onclick={() => (isExpanded = !isExpanded)}>{copy.huggingFaceConfigureBadge()}</button
			>
		{/if}
		{#if isExpanded && !status?.valid}
			<div class="w-full border-t border-color pt-3">
				<ol class="list-decimal space-y-1.5 ps-5 text-secondary">
					<li>
						<button
							class="text-accent font-semibold hover:underline"
							onclick={() => openUrl('https://huggingface.co/settings/tokens/new?tokenType=read')}
							>{copy.huggingFaceCreateToken()}</button
						>
					</li>
					<li>{copy.huggingFaceSignInStep()}</li>
					<li>{copy.huggingFaceNameToken()}</li>
					<li>{copy.huggingFacePasteToken()}</li>
				</ol>
				<div class="mt-3 flex gap-2">
					<input
						type="password"
						aria-label={copy.huggingFacePasteToken()}
						class="min-w-0 flex-1 p-2 rounded-lg bg-secondary"
						placeholder={copy.huggingFaceTokenPlaceholder()}
						bind:value={token}
						disabled={isLoading}
						onkeydown={(e) => e.key === 'Enter' && void connect()}
					/>
					<button class="btn-accent p-2" disabled={isLoading || !token.trim()} onclick={connect}
						>{copy.huggingFaceConnect()}</button
					>
				</div>
			</div>
		{/if}
		{#if error || (status?.configured && !status.valid)}<p class="text-red-400" role="alert">
				{error || copy.huggingFaceInvalidTokenFallback()}
			</p>{/if}
	</div>
{:else}
	<h3 class="pref-heading">Hugging Face</h3>
	<p class="pref-desc">{$preferences.huggingFaceHelp()}</p>
	<div class="pref-row">
		<svg width="19" height="19" aria-hidden="true"
			><use href="/ui/icons/settings-icons.svg#User" /></svg
		>
		<div class="font-medium">
			{#if isLoading}
				{$LL.common.loading()}
			{:else if status?.valid}
				{status.username ? '@' + status.username : copy.connected()}
			{:else}
				{copy.notConnected()}
			{/if}
		</div>
		{#if status?.valid}
			<button class="pref-action" disabled={isLoading} onclick={disconnect}
				>{copy.huggingFaceDisconnect()}</button
			>
		{:else}
			<button
				class="pref-action primary"
				disabled={isLoading}
				aria-expanded={isExpanded}
				onclick={() => (isExpanded = !isExpanded)}>{copy.huggingFaceConfigureBadge()}</button
			>
		{/if}
	</div>
	{#if isExpanded && !status?.valid}
		<div class="mt-3 flex gap-2">
			<input
				type="password"
				aria-label={copy.huggingFacePasteToken()}
				class="min-w-0 flex-1 rounded-lg border border-color bg-primary px-3 py-2 text-sm text-primary"
				placeholder={copy.huggingFaceTokenPlaceholder()}
				bind:value={token}
				disabled={isLoading}
				onkeydown={(event) => event.key === 'Enter' && void connect()}
			/>
			<button class="pref-action primary" disabled={isLoading || !token.trim()} onclick={connect}>
				{copy.huggingFaceConnect()}
			</button>
		</div>
		<div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
			<button
				class="text-accent-primary hover:underline"
				onclick={() => openUrl('https://huggingface.co/settings/tokens/new?tokenType=read')}
				>{copy.huggingFaceCreateToken()}</button
			>
			<button
				class="text-accent-primary hover:underline"
				onclick={() => openUrl('https://huggingface.co/docs/hub/security-tokens')}
				>{copy.huggingFaceTokenGuide()}</button
			>
		</div>
	{/if}
	{#if error || (status?.configured && !status.valid)}
		<p class="mt-2 text-xs text-red-400" role="alert">
			{error || copy.huggingFaceInvalidTokenFallback()}
		</p>
	{/if}
{/if}
