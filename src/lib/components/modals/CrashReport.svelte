<script module lang="ts">
	import { writable, derived, get } from 'svelte/store';
	const key = 'qc-send-crash-reports';
	export const automaticReports = writable(false);
	export const automaticAttachments = writable(true);
	if (typeof window !== 'undefined') {
		try {
			const saved = localStorage.getItem(key);
			automaticAttachments.set(saved !== 'summary');
			automaticReports.set(saved === 'yes' || saved === 'summary');
			derived([automaticReports, automaticAttachments], ([enabled, files]) =>
				enabled ? (files ? 'yes' : 'summary') : ''
			).subscribe((value) => {
				try {
					if (value) localStorage.setItem(key, value);
					else localStorage.removeItem(key);
				} catch {
					/* Stockage indisponible dans cette fenêtre. */
				}
			});
		} catch {
			/* Demander le consentement par défaut. */
		}
	}
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { preferences as t } from '$lib/i18n/preferences';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { renderDiagnostics } from '$lib/services/app/analyticsDiagnostics';
	import { isAndroid } from '$lib/platform/capabilities';

	type Report = {
		id: string;
		version: string;
		time: number;
		size: number;
		component?: string;
		anr?: boolean;
	};
	let reports = $state<Report[]>([]);
	let dialog: HTMLDialogElement;
	let attach = $state(get(automaticAttachments));
	let busy = $state(false);
	let failed = $state(false);
	let report = $derived(reports[0]);
	let hasAttachment = $derived(!!report && report.size > 0 && !report.anr);
	let recovery = $state(0);
	let background = $state(false);
	let notice = $derived(recovery === 2 ? $t.previewFullNotice() : $t.previewLightNotice());

	/** @param {boolean} send Accord pour le rapport affiché. @returns {Promise<void>} Traite le rapport sans bloquer le démarrage. */
	async function resolve(send: boolean): Promise<void> {
		if (!report || busy) return;
		busy = true;
		failed = false;
		try {
			// Le journal local est déjà filtré. Ne joindre que les dix minutes précédant ce crash.
			const logs = send
				? $renderDiagnostics
						.split('\n')
						.filter((line) => {
							const age = report.time - Date.parse(line.split(' ')[0]);
							return age >= 0 && age <= 600000;
						})
						.map((line) => line.slice(0, 512))
				: [];
			await invoke('resolve_crash', {
				id: report.id,
				send,
				attach: send && attach && hasAttachment,
				...(logs.length ? { logs } : {})
			});
			reports.shift();
		} catch {
			if (send) failed = true;
			else reports.shift();
		} finally {
			busy = false;
		}
		if (!background && !reports.length) dialog?.close();
	}

	onMount(async () => {
		reports = await invoke<Report[]>('pending_crashes').catch(() => []);
		if (isAndroid)
			recovery = await invoke<number>('android_preview_mode', { notice: true }).catch(() => 0);
		// Montrer la récupération sans attendre l'envoi automatique du diagnostic.
		background = $automaticReports;
		await tick();
		if (((report && !background) || recovery) && dialog?.isConnected) dialog.showModal();
		if (background) {
			while (reports.length && $automaticReports && !failed) await resolve(true);
		}
	});
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="crash-title"
	aria-describedby="crash-help"
	oncancel={(event) => {
		event.preventDefault();
		if (report && !background) void resolve(false);
		else dialog.close();
	}}
>
	{#if report && !background}
		<div class="heading">
			<svg
				width="26"
				height="26"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M3 12h4l3-9 4 18 3-9h4" /><path
					d="M5 6a9 9 0 0 1 2-1M17 5a9 9 0 0 1 3 4M4 15a9 9 0 0 0 6 5M18 18l1-1"
				/>
			</svg>
		</div>
		<h2 id="crash-title">
			{#if report.component === 'preview'}
				{report.anr ? $t.previewAnrTitle() : $t.previewCrashTitle()}
			{:else if report.component === 'export'}
				{report.anr ? $t.exportAnrTitle() : $t.exportCrashTitle()}
			{:else}
				{report.anr ? $t.anrTitle() : $t.crashTitle()}
			{/if}
		</h2>
		{#if recovery}
			<p class="recovery">{notice}</p>
		{/if}
		<p id="crash-help">{$t.crashHelp()}</p>
		<section>
			<div class="file">
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.7"
					stroke-linejoin="round"
					aria-hidden="true"><path d="M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h6" /></svg
				>
				<strong
					>{report.anr ? $t.anrReport() : $t.crashReport()}
					{#if reports.length > 1}({reports.length}){/if}</strong
				>
				{#if hasAttachment}<span
						>{(report.size / 1048576).toLocaleString($locale, { maximumFractionDigits: 1 })}
						{$locale === 'fr' ? 'Mo' : 'MB'}</span
					>{/if}
			</div>
			<div class="meta">
				v{report.version} · {new Date(report.time).toLocaleString($locale, {
					dateStyle: 'medium',
					timeStyle: 'short'
				})}
			</div>
			<p>
				{$t.crashSummary()}
				{#if isAndroid}{$t.androidCrashSummary()}{/if}
				{#if hasAttachment}{$t.crashPrivacy()}{/if}
			</p>
			{#if hasAttachment}
				<label
					><input type="checkbox" bind:checked={attach} disabled={busy} />{$t.crashAttach()}</label
				>
			{/if}
		</section>
		<small>{$t.crashSettings()}</small>
		{#if failed}<p role="alert">{$t.crashError()}</p>{/if}
		<button class="send" disabled={busy} onclick={() => resolve(true)}>
			<svg
				width="17"
				height="17"
				fill="none"
				viewBox="0 0 24 24"
				stroke="currentColor"
				stroke-width="2"
				stroke-linejoin="round"
				aria-hidden="true"><path d="m22 2-7 20-4-9-9-4zM11 13 22 2" /></svg
			>
			{busy ? $t.crashSending() : $t.crashSend()}
		</button>
		<button class="skip" disabled={busy} onclick={() => resolve(false)}>{$t.crashSkip()}</button>
	{:else if recovery}
		<h2 id="crash-title">{$t.previewCompatibility()}</h2>
		<p id="crash-help">{notice}</p>
		<button class="send" onclick={() => dialog.close()}>{$LL.common.ok()}</button>
	{/if}
</dialog>

<style>
	dialog {
		color-scheme: dark;
		box-sizing: border-box;
		margin: auto;
		width: min(440px, calc(100vw - 28px));
		max-height: 90dvh;
		overflow: auto;
		background: #171d25;
		color: #f4f7fc;
		border: 1px solid #354050;
		border-radius: 16px;
		padding: 26px 26px 14px;
		box-shadow: 0 18px 64px #0007;
		font:
			14px/1.48 Inter,
			'Segoe UI',
			sans-serif;
		text-align: start;
	}
	dialog::backdrop {
		background: #02060ca8;
		backdrop-filter: blur(3px);
	}
	.heading {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		background: #233951;
		color: #79beff;
		border-radius: 12px;
	}
	h2 {
		font-size: 21px;
		line-height: 1.28;
		letter-spacing: -0.4px;
		margin: 16px 0 8px;
		font-weight: 650;
	}
	p {
		color: #bfcada;
		margin: 0;
	}
	.recovery {
		padding: 10px 12px;
		margin: 12px 0;
		border-radius: 8px;
		background: #233951;
		color: #d3eaff;
	}
	section {
		background: #10151d;
		border: 1px solid #303a47;
		padding: 14px;
		border-radius: 10px;
		margin: 18px 0 16px;
	}
	.file,
	label,
	button {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	.file svg {
		color: #7ebdff;
	}
	.file span {
		margin-inline-start: auto;
	}
	.file span,
	.meta,
	small {
		font-size: 12px;
		color: #aab8ca;
	}
	.meta {
		margin: 3px 0 0 27px;
		margin-inline: 27px 0;
	}
	section p {
		border-top: 1px solid #2c3542;
		padding-top: 10px;
		margin-top: 11px;
		font-size: 13px;
	}
	section label {
		margin-top: 12px;
	}
	label {
		cursor: pointer;
		font-size: 13px;
	}
	input {
		width: 16px;
		height: 16px;
		flex-shrink: 0;
		accent-color: #66b2ff;
		margin: 0;
	}
	small {
		display: block;
		margin: 4px 0;
	}
	button {
		background: transparent;
		cursor: pointer;
		justify-content: center;
		width: 100%;
		border: 0;
		font: inherit;
		border-radius: 8px;
	}
	button:disabled {
		opacity: 0.65;
		cursor: wait;
	}
	.send {
		background: #65b2ff;
		color: #081828;
		min-height: 44px;
		font-weight: 650;
		margin-top: 21px;
	}
	.send:hover {
		background: #8ac6ff;
	}
	.skip {
		color: #bdcada;
		font-size: 13px;
		margin-top: 5px;
		min-height: 36px;
	}
	.skip:hover {
		color: white;
		background: #202936;
	}
	[role='alert'] {
		color: #ffb5ad;
		margin-top: 12px;
		font-size: 13px;
	}
	@media (max-width: 480px) {
		dialog {
			padding: 20px 19px 10px;
		}
		h2 {
			font-size: 20px;
		}
		.skip {
			min-height: 44px;
		}
	}
</style>
