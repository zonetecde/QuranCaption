<script lang="ts">
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import { stockMediaRatio, type StockMediaResult } from './stockMediaTypes';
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
	const sourceLabel = $derived(
		`${$LL.common.open()} ${$LL.editor[`${result.source}Source`]()} ${result.authorName}`.trim()
	);
	const previewing = $derived(isHovering || (display.touchControls && touchPreview));
	// Les pins HLS exposent une piste vidéo MP4 fragmentée et, sur les anciens pins, un MP4 classique.
	const previewSources = $derived.by(() => {
		if (result.previewVideoUrl) return [result.previewVideoUrl];
		if (result.source !== 'pinterest' || result.type !== 'video' || !result.downloadUrl) return [];
		const url = result.downloadUrl;
		if (!/\.m3u8(?:\?|$)/i.test(url)) return [url];
		return [
			url.replace(/\.m3u8(?=\?|$)/i, '_240w.cmfv'),
			url.replace('/hls/', '/720p/').replace(/\.m3u8(?=\?|$)/i, '.mp4'),
			url
		];
	});
	let videoEl: HTMLVideoElement | undefined = $state();
	const percent = $derived(
		progress?.total && progress.total > 0
			? Math.min(100, Math.max(0, (progress.downloaded / progress.total) * 100))
			: null
	);

	$effect(() => {
		const video = videoEl;
		if (!video) return;
		video.play().catch(() => {});
		return () => video.pause();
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

<div
	class="relative group mb-[9px]"
	onpointerenter={(event) => (isHovering = event.pointerType === 'mouse')}
	onpointerleave={() => (isHovering = false)}
>
	<button
		class="block w-full text-start rounded-lg bg-primary/30 overflow-hidden hover:border-[var(--accent-primary)]/50 transition-colors group"
		type="button"
		onclick={() => onDownload(result)}
		disabled={isDownloading || downloadDisabled}
		aria-busy={isDownloading}
	>
		<div
			class="relative bg-black overflow-hidden"
			class:min-h-24={display.touchControls && previewSources.length > 0}
			style:aspect-ratio={stockMediaRatio(result)}
		>
			{#if previewSources.length && previewing}
				<video
					bind:this={videoEl}
					poster={result.thumbnailUrl || result.previewUrl}
					muted
					loop
					playsinline
					class="w-full h-full object-cover"
					>{#each previewSources as src (src)}<source {src} />{/each}</video
				>
			{:else}
				<img
					src={result.thumbnailUrl || result.previewUrl}
					alt=""
					class="w-full h-full object-cover"
					loading="lazy"
				/>
			{/if}

			<div
				class="absolute bottom-1 inset-x-1 flex items-end justify-end gap-1 pointer-events-none text-white text-[10px]"
			>
				{#if isHovering && !isDownloading}
					<div class="min-w-0 flex-1 rounded bg-black/70 px-1 py-0.5">
						{#if result.authorName}<p class="truncate">{result.authorName}</p>{/if}
						<p class="truncate">{result.width}×{result.height}</p>
					</div>
				{/if}
				{#if result.type === 'video'}
					<div class="flex shrink-0 items-center gap-1 rounded bg-black/70 px-1 py-0.5">
						<span class="material-icons text-sm!">videocam</span>
						{#if result.duration}<span>{formatDuration(result.duration)}</span>{/if}
					</div>
				{/if}
			</div>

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
	</button>

	<button
		type="button"
		class="absolute top-1 end-1 bg-black/65 hover:bg-black/80 text-white rounded size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
		class:visible-action={display.touchControls}
		onclick={() => openUrl(result.pageUrl)}
		title={sourceLabel}
		aria-label={sourceLabel}
	>
		<span class="material-icons text-sm!" aria-hidden="true">open_in_new</span>
	</button>
	<button
		class="absolute {display.touchControls
			? 'bottom-1'
			: 'top-1'} start-1 bg-black/60 text-white rounded size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
		class:visible-action={display.touchControls}
		class:favorite
		aria-pressed={favorite}
		aria-label={$transitionLabels.favorite()}
		title={$transitionLabels.favorite()}
		onclick={onFavorite}
	>
		<span class="material-icons text-sm!" aria-hidden="true"
			>{favorite ? 'bookmark' : 'bookmark_border'}</span
		>
	</button>
	{#if display.touchControls && previewSources.length}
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
	.favorite {
		opacity: 1;
	}
	.visible-action {
		opacity: 1;
		width: 44px;
		height: 44px;
	}
</style>
