<script lang="ts">
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import type { StockMediaResult } from './stockMediaTypes';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import type { DownloadProgress } from '$lib/services/media/DownloadWithProgress';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		result,
		favorite,
		onFavorite,
		onDownload,
		isDownloading = false,
		downloadDisabled = false,
		progress = null
	}: {
		result: StockMediaResult;
		favorite: boolean;
		onFavorite: () => void;
		onDownload: (result: StockMediaResult) => void;
		isDownloading?: boolean;
		downloadDisabled?: boolean;
		progress?: DownloadProgress | null;
	} = $props();

	let isHovering = $state(false);
	let touchPreview = $state(false);
	const previewing = $derived(isHovering || (display.touchControls && touchPreview));
	let videoEl: HTMLVideoElement | undefined = $state();
	const percent = $derived(
		progress?.total && progress.total > 0
			? Math.min(100, Math.max(0, (progress.downloaded / progress.total) * 100))
			: null
	);

	$effect(() => {
		if (!videoEl) return;
		if (previewing && result.previewVideoUrl) {
			videoEl.currentTime = 0;
			videoEl.play().catch(() => {});
		} else if (!previewing && videoEl) {
			videoEl.pause();
			videoEl.currentTime = 0;
		}
	});

	/**
	 * Formate une duree en secondes vers un affichage mm:ss ou m:ss.
	 * @param seconds Duree en secondes.
	 * @returns Chaine formatee.
	 */
	function formatDuration(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = Math.floor(seconds % 60);
		return `${m}:${s.toString().padStart(2, '0')}`;
	}
</script>

<div class="relative group mb-[9px] break-inside-avoid">
	<button
		class="block w-full text-start rounded-lg bg-primary/30 overflow-hidden hover:border-[var(--accent-primary)]/50 transition-colors group"
		type="button"
		onclick={() => onDownload(result)}
		disabled={isDownloading || downloadDisabled}
		aria-busy={isDownloading}
		onpointerenter={(event) => (isHovering = event.pointerType === 'mouse')}
		onpointerleave={() => (isHovering = false)}
	>
		<div
			class="relative bg-black overflow-hidden"
			style:aspect-ratio={Math.max(0.7, Math.min(1.5, result.width / Math.max(1, result.height)))}
		>
			{#if result.previewVideoUrl && previewing}
				<video
					bind:this={videoEl}
					src={result.previewVideoUrl}
					muted
					loop
					playsinline
					class="w-full h-full object-cover"
				></video>
			{:else}
				<img
					src={result.thumbnailUrl || result.previewUrl}
					alt=""
					class="w-full h-full object-cover"
					loading="lazy"
				/>
			{/if}

			{#if result.type === 'video'}
				<div
					class="absolute bottom-1 end-1 bg-black/70 text-white text-[10px] px-1 py-0.5 rounded flex items-center gap-1"
				>
					<span class="material-icons text-[10px]">videocam</span>
					{#if result.duration}
						<span>{formatDuration(result.duration)}</span>
					{/if}
				</div>
			{/if}

			{#if isDownloading}
				<div class="absolute inset-0 bg-black/50 flex items-center justify-center">
					<span class="material-icons animate-spin text-white text-lg">download</span>
					<div
						class="absolute bottom-0 inset-x-0 h-1 bg-white/20 overflow-hidden"
						role="progressbar"
						aria-label={$LL.editor.downloadingMediaAsset()}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={percent ?? undefined}
					>
						<div
							class="h-full bg-accent-primary transition-[width] {percent === null
								? 'animate-pulse'
								: ''}"
							style="width: {percent ?? 100}%"
						></div>
					</div>
				</div>
			{/if}
		</div>
		<div
			class="absolute inset-x-0 bottom-0 flex gap-1 p-1 bg-black/70 opacity-0 group-hover:opacity-100 pointer-events-none"
		>
			<p class="text-[10px] text-white truncate min-w-0">
				{result.authorName}
			</p>
			<span class="text-[10px] text-white whitespace-nowrap shrink-0"
				>{result.width}×{result.height}</span
			>
		</div>
	</button>

	<button
		type="button"
		class="absolute top-1 end-1 bg-black/65 hover:bg-black/80 text-white rounded size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
		class:visible-action={display.touchControls}
		onclick={() => openUrl(result.pageUrl)}
		title={result.authorName}
		aria-label={result.authorName}
	>
		<span class="material-icons text-sm!">open_in_new</span>
	</button>
	<button
		class="absolute bottom-1 start-1 bg-black/60 text-white rounded size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
		class:visible-action={display.touchControls || favorite}
		aria-pressed={favorite}
		title={$transitionLabels.favorite()}
		onclick={onFavorite}
	>
		<span class="material-icons text-sm!">{favorite ? 'bookmark' : 'bookmark_border'}</span>
	</button>
	{#if display.touchControls && result.previewVideoUrl}
		<button
			type="button"
			class="absolute top-1 start-1 visible-action bg-black/65 text-white rounded"
			aria-pressed={touchPreview}
			aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
			onclick={() => (touchPreview = !touchPreview)}
		>
			<span class="material-icons">{touchPreview ? 'pause' : 'play_arrow'}</span>
		</button>
	{/if}
</div>

<style>
	.visible-action {
		opacity: 1;
		width: 36px;
		height: 36px;
	}
</style>
