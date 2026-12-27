<script lang="ts">
	import 'material-icons/iconfont/material-icons.css';
	import PromptCard from '../shared/PromptCard.svelte';
	import { promptLabels as t } from '$lib/i18n/promptLabels';
	import { display } from '$lib/runes/display.svelte';
	let expanded = $state(false);
	let viewer = $state<HTMLDialogElement>();
	import LL from '$lib/i18n/i18n-svelte';
	import type { HomepageMessage } from '$lib/services/styles/StylePresetLibraryService';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import QRCode from 'qrcode';

	let {
		message,
		ondismiss
	}: {
		message: HomepageMessage & { button?: string };
		ondismiss: () => void;
	} = $props();

	let qrCodeDataUrl = $state('');
	let expandedImageUrl = $state<string | null>(null);
	const url = $derived(message.playStoreUrl || message.qrCodeUrl);
	const kind = $derived(message.campaign?.type);
	$effect(() => {
		let cancelled = false;
		qrCodeDataUrl = '';
		if (!message.qrCodeUrl) return;

		void QRCode.toDataURL(message.qrCodeUrl, {
			width: 220,
			margin: 1,
			color: { dark: '#111827', light: '#ffffff' }
		})
			.then((dataUrl) => {
				if (!cancelled) qrCodeDataUrl = dataUrl;
			})
			.catch((error) => console.error('Failed to generate homepage message QR code:', error));

		return () => {
			cancelled = true;
		};
	});
</script>

<PromptCard
	label={kind === 'feature'
		? $t.feature()
		: kind === 'warning'
			? $t.warning()
			: kind === 'maintenance'
				? $t.maintenance()
				: $t.announcement()}
	icon={kind === 'warning'
		? 'warning'
		: kind === 'maintenance'
			? 'build'
			: kind === 'feature'
				? 'auto_awesome'
				: 'info'}
	color={kind === 'warning' ? '#facc51' : kind === 'feature' ? '#c6a5ff' : undefined}
	close={ondismiss}
>
	{#if qrCodeDataUrl && (!display.compact || (message.playStoreUrl && message.qrCodeUrl !== message.playStoreUrl))}
		<img class="float-end ms-3 me-7 rounded-lg w-20" src={qrCodeDataUrl} alt={message.title} />
	{/if}
	<h3 class="prompt-title" dir="auto">{message.title}</h3>
	<p
		class="text-secondary whitespace-pre-line"
		dir="auto"
		class:line-clamp-3={!expanded && message.description.length > 140}
	>
		{message.description}
	</p>
	{#if message.description.length > 140}<button
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
			>{expanded ? $LL.common.close() : $LL.export.reflectionReadMore()}</button
		>{/if}
	{#if message.imageUrls.length}
		<div class="flex gap-2 overflow-x-auto mt-2">
			{#each message.imageUrls as image}
				<button
					class="shrink-0"
					onclick={() => {
						expandedImageUrl = image;
						viewer?.showModal();
					}}
					><img
						class="h-16 max-w-36 object-contain rounded-md"
						src={image}
						alt={message.title}
					/></button
				>
			{/each}
		</div>
		<dialog
			bind:this={viewer}
			class="h-full w-full max-h-none max-w-none bg-transparent p-0 backdrop:bg-black/80"
			onclose={() => (expandedImageUrl = null)}
		>
			<button
				class="flex h-full w-full cursor-zoom-out items-center justify-center"
				onclick={() => viewer?.close()}
				aria-label={$LL.common.close()}
				>{#if expandedImageUrl}<img
						class="max-h-[85dvh] max-w-[95vw] object-contain"
						src={expandedImageUrl}
						alt={message.title}
					/>{/if}</button
			>
		</dialog>
	{/if}
	<div class="prompt-actions clear-both">
		{#if url}<button onclick={() => openUrl(url!)}>{message.button || new URL(url).hostname}</button
			>{/if}
		<button onclick={ondismiss}>{$LL.common.dismiss()}</button>
	</div>
</PromptCard>
