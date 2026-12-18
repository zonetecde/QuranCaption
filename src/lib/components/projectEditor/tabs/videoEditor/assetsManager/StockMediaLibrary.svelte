<script lang="ts">
	import './mediaSources.css';
	import { buildApiUrl } from '$lib/services/styles/StylePresetLibraryService';
	import { importAsset } from './importAsset';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { v4Path } from '$lib/platform/appData';
	import { join } from '@tauri-apps/api/path';
	import { get } from 'svelte/store';
	import LL from '$lib/i18n/i18n-svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { workspaceMedia, transitionLabels } from '$lib/i18n/touchTimeline';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { onDestroy, untrack } from 'svelte';
	import StockMediaCard from './StockMediaCard.svelte';
	import { stockMediaRatio, type StockMediaResult, type StockMediaSource } from './stockMediaTypes';
	import { Asset } from '$lib/classes/media/Asset.svelte';
	import { SourceType } from '$lib/classes/enums';
	import toast from 'svelte-5-french-toast';
	import {
		downloadFileWithProgress,
		type DownloadProgress
	} from '$lib/services/media/DownloadWithProgress';

	let { active }: { active: boolean } = $props();
	const lib = $derived(globalState.stockMediaLibrary);
	let filters = $state(false);
	let info = $state(false);
	let saved = $state(false);
	const favorites = $derived(globalState.settings!.persistentUiState.stockFavorites ?? []);
	const results = $derived(
		saved ? favorites.filter((item) => item.source === lib.source) : lib.results
	);
	const columns = $derived.by(() => {
		const lists: StockMediaResult[][] = [[], []];
		const heights = [0, 0];
		// Chaque placement dépend uniquement des médias précédents pour stabiliser la pagination.
		for (const result of results) {
			const index = heights[0] <= heights[1] ? 0 : 1;
			lists[index].push(result);
			heights[index] += 1 / stockMediaRatio(result);
		}
		return lists;
	});

	/** Ajoute ou retire un résultat des favoris du fournisseur. @param {StockMediaResult} item Média affiché. @returns {void} */
	function bookmark(item: StockMediaResult): void {
		const remaining = favorites.filter(
			(entry) => entry.source !== item.source || entry.id !== item.id
		);
		globalState.settings!.persistentUiState.stockFavorites =
			remaining.length === favorites.length ? [item, ...remaining] : remaining;
		void Settings.save();
	}

	let searchQuery = $derived(lib.searchQuery);
	type SearchResponse = {
		results: StockMediaResult[];
		hasMore: boolean;
		pinterestBookmarks?: [string | null, string | null];
	};

	const pageSize = 30;
	const cacheLifetime = 5 * 60 * 1000;
	const cacheLimit = 100;
	const pageCache = new Map<string, { expiresAt: number; response: Promise<SearchResponse> }>();
	let orientation = $state('all');
	let duration = $state('all');
	let resolution = $state(0);
	let searchRequest = 0;
	let pendingResults: StockMediaResult[] = [];
	let seenResults = new Set<string>();
	let hasMorePages = false;
	let pinterestBookmarks: SearchResponse['pinterestBookmarks'];
	const sources = ['pinterest', 'pexels', 'pixabay'] as const;
	const sourceTypes = {
		pexels: SourceType.Pexels,
		pixabay: SourceType.Pixabay,
		pinterest: SourceType.Pinterest
	};

	let downloadProgress = $state<DownloadProgress | null>(null);

	// Charger les medias populaires des l'ouverture de la librairie
	let hasLoadedPopular = $state(false);
	$effect(() => {
		if (active && !hasLoadedPopular) {
			hasLoadedPopular = true;
			untrack(() => void doSearch());
		}
	});

	/**
	 * Applique les filtres aux dimensions et a la duree du resultat.
	 * @param {StockMediaResult} result Media a filtrer.
	 * @returns {boolean} Indique si le media satisfait les filtres actifs.
	 */
	function matchesFilters(result: StockMediaResult): boolean {
		const { width, height } = result;
		if (resolution && Math.min(width, height) < resolution) return false;
		if (orientation !== 'all') {
			if (!width || !height) return false;
			const shape = width === height ? 'square' : width > height ? 'landscape' : 'portrait';
			if (shape !== orientation) return false;
		}
		if (duration === 'all' || lib.mediaType === 'photo') return true;
		const seconds = result.duration;
		if (result.type !== 'video' || !seconds) return false;
		if (duration === 'short') return seconds < 15;
		if (duration === 'medium') return seconds >= 15 && seconds < 30;
		return seconds >= 30;
	}

	/** Recherche une page sans transmettre de clé utilisateur.
	 * @param {StockMediaSource} source Fournisseur de médias.
	 * @param {string} query Termes recherchés.
	 * @param {string} mediaType Type de média.
	 * @param {number} page Numéro de page.
	 * @returns {Promise<SearchResponse>} Liens directs et pagination.
	 */
	async function searchStock(
		source: StockMediaSource,
		query: string,
		mediaType: string,
		page: number
	): Promise<SearchResponse> {
		const url = buildApiUrl('/stock-media/search');
		url.search = new URLSearchParams({ source, query, mediaType, page: String(page) }).toString();
		const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
		if (!response.ok) throw new Error(get(LL).editor.stockMediaUnavailable());
		return response.json();
	}

	/**
	 * Reutilise une page brute pour une meme recherche, independamment des filtres locaux.
	 * @param {number} page Numero de la page du fournisseur.
	 * @returns {Promise<SearchResponse>} Page brute et curseurs de la source.
	 */
	function fetchPage(page: number): Promise<SearchResponse> {
		const args = {
			query: lib.searchQuery || (lib.source === 'pinterest' ? '' : 'mountain landscape'),
			source: lib.source,
			mediaType: lib.mediaType,
			page,
			perPage: pageSize,
			pinterestBookmarks
		};
		const key = JSON.stringify(args);
		const now = Date.now();
		const cached = pageCache.get(key);
		if (cached && cached.expiresAt > now) return cached.response;

		pageCache.delete(key);
		if (pageCache.size >= cacheLimit) {
			const oldest = pageCache.keys().next();
			if (!oldest.done) pageCache.delete(oldest.value);
		}
		const request =
			args.source === 'pinterest'
				? invoke<SearchResponse>('search_stock_media', args)
				: searchStock(args.source, args.query, args.mediaType, page);
		const response = request.catch((error) => {
			if (pageCache.get(key)?.response === response) pageCache.delete(key);
			throw error;
		});
		pageCache.set(key, { expiresAt: now + cacheLifetime, response });
		return response;
	}

	/**
	 * Relance la recherche avec les filtres courants.
	 * @returns {Promise<void>} Promesse resolue apres le premier lot.
	 */
	async function doSearch() {
		searchRequest++;
		scrollContainer?.scrollTo(0, 0);
		lib.searchQuery = searchQuery.trim();
		lib.page = 0;
		lib.error = null;
		lib.results = [];
		lib.isLoading = false;
		hasMorePages = true;
		lib.hasMore = hasMorePages;
		pinterestBookmarks = undefined;
		pendingResults = [];
		seenResults = new Set();
		await loadMore();
	}

	async function loadMore() {
		if (lib.isLoading || !lib.hasMore) return;

		const request = searchRequest;
		lib.isLoading = true;
		lib.error = null;

		try {
			let remaining = pageSize;
			while (remaining > 0) {
				if (pendingResults.length) {
					const results = pendingResults.splice(0, remaining);
					lib.results = [...lib.results, ...results];
					remaining -= results.length;
				}
				if (!remaining || !hasMorePages) break;

				const response = await fetchPage(lib.page + 1);
				if (request !== searchRequest) return;
				for (const result of response.results) {
					if (seenResults.has(result.id) || !matchesFilters(result)) continue;
					seenResults.add(result.id);
					pendingResults.push(result);
				}
				lib.page++;
				hasMorePages = response.hasMore;
				pinterestBookmarks = response.pinterestBookmarks;
			}
		} catch (e) {
			if (request === searchRequest) lib.error = e instanceof Error ? e.message : String(e);
		} finally {
			if (request === searchRequest) {
				lib.hasMore = hasMorePages || pendingResults.length > 0;
				lib.isLoading = false;
			}
		}
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Enter') doSearch();
	}

	function setSource(source: StockMediaSource) {
		if (lib.source === source) return;
		globalState.stockMediaLibrary.source = source;
		doSearch();
	}

	function setMediaType(type: 'all' | 'photo' | 'video') {
		if (lib.mediaType === type) return;
		globalState.stockMediaLibrary.mediaType = type;
		doSearch();
	}

	/**
	 * Télécharge le média dans la bibliothèque du projet courant.
	 * @param {StockMediaResult} result Média sélectionné.
	 * @returns {Promise<void>} Promesse résolue après l'import.
	 */
	async function downloadAsset(result: StockMediaResult): Promise<void> {
		const project = globalState.currentProject;
		if (!project || lib.downloadingId !== null) return;
		const sourceType = sourceTypes[result.source];
		try {
			globalState.stockMediaLibrary.downloadingId = result.id;
			downloadProgress = null;

			const pinterestExtension =
				result.source === 'pinterest'
					? new URL(result.downloadUrl).pathname.split('.').pop()?.toLowerCase()
					: undefined;
			let fullPath: string;
			if (pinterestExtension === 'm3u8') {
				fullPath = await invoke<string>('download_pinterest_hls', {
					url: result.downloadUrl,
					id: result.id,
					expectedDuration: result.duration
				});
			} else {
				const downloadDir = await v4Path('downloads', 'stock-media');
				const ext = result.type === 'video' ? 'mp4' : (pinterestExtension ?? 'jpg');
				fullPath = await join(downloadDir, `${result.id}.${ext}`);
				await downloadFileWithProgress(result.downloadUrl, fullPath, (progress) => {
					downloadProgress = progress;
				});
			}

			if (globalState.currentProject !== project) return;
			const prepared = new Asset(fullPath, result.pageUrl, sourceType, {
				authorName: result.authorName,
				authorUrl: result.authorUrl
			});
			if (result.type === 'video') await prepared.ensureDurationLoaded();
			if (globalState.currentProject !== project) return;
			if (importAsset(project.content, prepared))
				toast.success(get(LL).editor.downloadSuccessful());
		} catch (e) {
			toast.error(get(LL).editor.stockMediaDownloadError({ error: String(e) }));
		} finally {
			globalState.stockMediaLibrary.downloadingId = null;
			downloadProgress = null;
		}
	}

	let scrollContainer: HTMLDivElement | undefined = $state();

	let previousScrollTop = 0;
	let headerOffset = $state(0);

	function handleScroll() {
		if (!scrollContainer) return;
		const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
		const top = Math.max(0, Math.min(scrollTop, scrollHeight - clientHeight));
		if (top !== previousScrollTop) {
			headerOffset = top > previousScrollTop ? top : 0;
			previousScrollTop = top;
		}
		if (!active || saved || lib.error) return;
		if (scrollHeight - scrollTop - clientHeight < 200) {
			loadMore();
		}
	}

	let searchDebounce: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		const query = searchQuery.trim();
		if (query === lib.searchQuery) return;
		clearTimeout(searchDebounce);
		searchDebounce = setTimeout(() => {
			if (hasLoadedPopular) doSearch();
		}, 400);
		return () => clearTimeout(searchDebounce);
	});

	onDestroy(() => {
		searchRequest++;
		lib.isLoading = false;
		lib.hasMore = false;
		globalState.stockMediaLibrary.results = [];
		globalState.stockMediaLibrary.error = null;
	});
</script>

<div class="flex h-full min-h-0 flex-col">
	<div
		class="min-h-0 flex-1 overflow-y-auto px-[var(--panel-pad)] pb-[var(--panel-pad)] space-y-[11px]"
		bind:this={scrollContainer}
		onscroll={handleScroll}
	>
		<div
			class="sticky top-0 z-10 space-y-[11px] bg-secondary pt-[var(--panel-pad)] pb-[8px] mb-[3px]! motion-safe:transition-transform motion-safe:duration-150"
			style:transform={`translateY(max(-100%, -${headerOffset}px))`}
			onfocusin={() => (headerOffset = 0)}
		>
			<div class="media-sources">
				{#each sources as source (source)}
					<button aria-pressed={lib.source === source} onclick={() => setSource(source)}>
						<b class={source}>{source === 'pinterest' ? '℗' : source === 'pexels' ? 'P' : 'px'}</b>
						{$LL.editor[`${source}Source`]()}
					</button>
				{/each}
			</div>
			<div class="flex items-center gap-1">
				<div class="relative min-w-0 flex-1">
					<span class="absolute start-2 top-1/2 -translate-y-1/2 text-thirdly"
						><Icon name="Search" size={15} /></span
					>
					<input
						bind:value={searchQuery}
						onkeydown={handleKeyDown}
						class="w-full ps-8 pe-8"
						type="search"
						placeholder={$LL.editor.searchStockMedia()}
					/>
					<button
						class="icon-button absolute end-0 top-1/2 -translate-y-1/2"
						title={$LL.common.type()}
						aria-pressed={filters}
						onclick={() => {
							scrollContainer?.scrollTo(0, 0);
							filters = !filters;
						}}><Icon name="SlidersHorizontal" size={16} /></button
					>
				</div>
				<button
					class="icon-button"
					title={$transitionLabels.favorites()}
					aria-pressed={saved}
					onclick={() => {
						scrollContainer?.scrollTo(0, 0);
						saved = !saved;
					}}><Icon name="Bookmark" size={16} /></button
				>
				<button
					class="icon-button"
					title={$workspaceMedia.terms()}
					aria-expanded={info}
					onclick={() => {
						scrollContainer?.scrollTo(0, 0);
						info = !info;
					}}><Icon name="Ellipsis" /></button
				>
			</div>
		</div>
		{#if info}
			<div class="text-xs text-secondary space-y-2 bg-primary rounded-lg p-3">
				<strong>{$workspaceMedia.terms()}</strong>
				<p>
					{lib.source === 'pinterest'
						? $LL.editor.pinterestUsageDisclaimer()
						: $LL.editor.freeMediaUsage({ source: $LL.editor[`${lib.source}Source`]() })}
				</p>
				<div class="flex flex-wrap gap-3 text-accent">
					{#each sources as source (source)}
						<button
							onclick={() =>
								openUrl(
									{
										pinterest: 'https://policy.pinterest.com/terms-of-service',
										pexels: 'https://www.pexels.com/license/',
										pixabay: 'https://pixabay.com/service/license-summary/'
									}[source]
								)}>{$LL.editor[`${source}Source`]()}</button
						>
					{/each}
				</div>
			</div>
		{/if}
		{#if filters}
			<div class="grid grid-cols-2 gap-2 rounded-lg bg-primary p-2.5">
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.common.type()}
					<select
						class="btn min-w-0 p-1.5 text-xs"
						value={lib.mediaType}
						onchange={(event) => setMediaType(event.currentTarget.value as typeof lib.mediaType)}
					>
						<option value="video">{$LL.editor.videos()}</option>
						<option value="photo">{$LL.editor.images()}</option>
						<option value="all">{$LL.editor.allMedia()}</option>
					</select>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.export.orientation()}
					<select
						class="btn min-w-0 p-1.5 text-xs"
						bind:value={orientation}
						onchange={() => queueMicrotask(doSearch)}
					>
						<option value="all">{$LL.common.all()}</option>
						<option value="portrait">{$LL.style.orientationPortrait()}</option>
						<option value="landscape">{$LL.style.orientationLandscape()}</option>
						<option value="square">{$LL.style.orientationSquare()}</option>
					</select>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.home.duration()}
					<select
						class="btn min-w-0 p-1.5 text-xs"
						bind:value={duration}
						onchange={() => queueMicrotask(doSearch)}
						disabled={lib.mediaType === 'photo'}
					>
						<option value="all">{$LL.common.all()}</option>
						<option value="short">&lt; 0:15</option>
						<option value="medium">0:15 &ndash; &lt; 0:30</option>
						<option value="long">&ge; 0:30</option>
					</select>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.common.resolutionLabel()}
					<select
						class="btn min-w-0 p-1.5 text-xs"
						bind:value={resolution}
						onchange={() => queueMicrotask(doSearch)}
					>
						<option value={0}>{$LL.common.all()}</option>
						<option value={720}>&ge; 720p</option>
						<option value={1080}>&ge; 1080p</option>
						<option value={2160}>&ge; 2160p</option>
					</select>
				</label>
			</div>
		{/if}
		<!-- Message d'erreur -->
		{#if !saved && lib.error}
			<div class="rounded-lg border border-red-400/35 bg-red-500/10 px-3 py-3 text-sm text-red-100">
				<div class="flex items-start gap-2">
					<span class="material-icons-outlined text-base">error</span>
					<div class="min-w-0 flex-1">
						<p class="font-medium">{$LL.editor.stockMediaError()}</p>
						<p class="mt-0.5 text-xs text-red-100/80">{lib.error}</p>
					</div>
					<button class="btn px-2 py-1 text-xs" type="button" onclick={loadMore}>
						{$LL.common.retry()}
					</button>
				</div>
			</div>
		{/if}

		<!-- Résultats -->
		{#if !saved && lib.isLoading && lib.results.length === 0}
			<div class="grid grid-cols-2 gap-3">
				{#each Array(6) as _, i (i)}
					<div class="h-32 animate-pulse rounded-lg border border-color bg-primary/50"></div>
				{/each}
			</div>
		{:else if (saved && !results.length) || (!saved && !lib.error && !lib.isLoading && lib.results.length === 0 && (lib.source === 'pinterest' || searchQuery.trim().length > 0 || orientation !== 'all' || duration !== 'all' || resolution > 0))}
			<div
				class="flex flex-col items-center justify-center gap-2 rounded-lg border border-color bg-primary/40 px-4 py-10 text-center"
			>
				<span class="material-icons-outlined text-2xl text-thirdly">image_not_supported</span>
				<p class="text-sm font-medium text-primary">{$LL.editor.noStockMediaResults()}</p>
				<p class="text-xs text-thirdly">{$LL.editor.noStockMediaResultsMessage()}</p>
			</div>
		{:else}
			<div class="grid grid-cols-2 items-start gap-[9px]">
				{#each columns as column, index (index)}
					<div>
						{#each column as result (result.id)}
							<StockMediaCard
								{result}
								onDownload={downloadAsset}
								favorite={favorites.some(
									(item) => item.source === result.source && item.id === result.id
								)}
								onFavorite={() => bookmark(result)}
								isDownloading={lib.downloadingId === result.id}
								downloadDisabled={lib.downloadingId !== null}
								progress={lib.downloadingId === result.id ? downloadProgress : null}
							/>
						{/each}
					</div>
				{/each}
			</div>

			{#if !saved && lib.hasMore}
				<button
					class="btn w-full py-2 text-xs"
					type="button"
					onclick={loadMore}
					disabled={lib.isLoading}
				>
					{lib.isLoading ? $LL.common.loading() : $LL.common.next()}
				</button>
			{:else if !saved && !lib.isLoading && !lib.error && lib.results.length > 0}
				<p class="border-t border-color py-2 text-center text-xs text-thirdly">
					{$LL.editor.stockMediaEndOfResults()}
				</p>
			{/if}
		{/if}
	</div>
</div>

<style>
	b {
		font-size: 12px;
		line-height: 15px;
		width: 15px;
		color: white;
	}
	.pinterest {
		background: #e60023;
		border-radius: 50%;
	}
	.pexels {
		background: #00a788;
		border-radius: 3px;
	}
	@container (width<300px) {
		b {
			display: none;
		}
	}
</style>
