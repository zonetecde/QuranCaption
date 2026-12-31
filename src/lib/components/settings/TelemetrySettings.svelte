<script lang="ts">
	import { invoke, isTauri } from '@tauri-apps/api/core';
	import { onMount } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { preferences as t } from '$lib/i18n/preferences';
	import { isAndroid, isIOS } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { automaticReports, automaticAttachments } from '../modals/CrashReport.svelte';

	let sharing = $state<boolean>();
	let saving = $state(false);
	let error = $state(false);

	/** @param {boolean} [share] Nouveau choix, omis pour une simple lecture.
	 * @returns {Promise<void>} Affiche uniquement le choix confirmé par Android. */
	async function stability(share?: boolean): Promise<void> {
		if (saving) return;
		saving = true;
		error = false;
		try {
			const status = await invoke<{ sharing: boolean }>('android_compatibility', { share });
			sharing = status.sharing;
		} catch {
			error = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		if (isAndroid) void stability();
	});
</script>

{#if isAndroid}
	<label class="pref-row" data-setting="device-stability">
		<span class="flex-1">
			{$t.deviceStability()}
			<small class="pref-sub block" id="stability-help">{$t.deviceStabilityHelp()}</small>
			{#if error}<small class="mt-1 block" role="alert">{$t.deviceStabilityError()}</small>{/if}
		</span>
		<input
			type="checkbox"
			role="switch"
			aria-label={$t.deviceStability()}
			aria-describedby="stability-help"
			disabled={saving || sharing === undefined}
			checked={sharing ?? false}
			onchange={({ currentTarget }) => {
				const share = currentTarget.checked;
				currentTarget.checked = sharing ?? false;
				void stability(share);
			}}
		/>
	</label>
{/if}

{#if globalState.settings}
	{@const pref = globalState.settings.exportSettings}
	<label class="pref-row" data-setting="translation-splits">
		<span class="flex-1">
			{$LL.export.shareTranslationSplits()}
			<small class="pref-sub block" id="splits-help"
				>{$LL.export.shareTranslationSplitsHelp()}</small
			>
		</span>
		<input
			type="checkbox"
			role="switch"
			aria-label={$LL.export.shareTranslationSplits()}
			aria-describedby="splits-help"
			checked={pref.shareTranslationSplits !== false}
			onchange={({ currentTarget }) => {
				pref.shareTranslationSplits = currentTarget.checked;
				void Settings.save();
			}}
		/>
	</label>
{/if}

{#if !isIOS && isTauri()}
	<div data-setting="automatic-crashes">
		<label class="pref-row">
			<span class="flex-1">
				{isAndroid ? $t.androidCrashAuto() : $t.crashAuto()}
				<small class="pref-sub block" id="crash-privacy">
					{$t.crashSummary()}
					{#if isAndroid}{$t.androidCrashSummary()}{/if}
					{$t.crashPrivacy()}
				</small>
			</span>
			<input
				type="checkbox"
				role="switch"
				aria-label={isAndroid ? $t.androidCrashAuto() : $t.crashAuto()}
				aria-describedby="crash-privacy"
				bind:checked={$automaticReports}
			/>
		</label>
		{#if $automaticReports}
			<label class="pref-row ps-4">
				<span class="flex-1">{$t.crashAttach()}</span>
				<input type="checkbox" role="switch" bind:checked={$automaticAttachments} />
			</label>
		{/if}
	</div>
{/if}

<style>
	label {
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	input {
		color: var(--accent-primary);
		width: 20px;
		height: 20px;
		flex: none;
		accent-color: var(--accent-primary);
	}
</style>
