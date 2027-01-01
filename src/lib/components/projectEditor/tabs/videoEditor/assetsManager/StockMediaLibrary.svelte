<script module lang="ts">
	type SourceFilters = {
		orientation: string;
		duration: string;
		resolution: number;
		type: 'all' | 'photo' | 'video';
	};
	const sourcesByProject = new WeakMap<object, Map<string, SourceFilters>>();
</script>

<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import './mediaSources.css';
	import { buildApiUrl } from '$lib/services/styles/StylePresetLibraryService';
	import { importAsset } from './importAsset';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { emit } from '@tauri-apps/api/event';
	import { Utilities } from '$lib/core/Utilities';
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

	let { active, onImported }: { active: boolean; onImported?: (asset: Asset) => void } = $props();
	const lib = $derived(globalState.stockMediaLibrary);
	const preferences = $derived(globalState.currentProject?.projectEditorState);
	const provider = $derived(preferences?.stockSource ?? lib.source);
	let filters = $state(false);
	$effect(() => {
		if (globalState.uiState.searchPanel === 'stockFilters') filters = true;
	});
	let info = $state(false);
	let saved = $state(false);
	const favorites = $derived(globalState.settings!.persistentUiState.stockFavorites ?? []);
	const results = $derived(
		saved ? favorites.filter((item) => item.source === provider) : lib.results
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
	const pageCache = new Map<string, { expiresAt: number; response: SearchResponse }>();
	const savedFilters = $derived.by(() => {
		const owner = preferences ?? lib;
		let map = sourcesByProject.get(owner);
		if (!map) {
			map = new Map<string, SourceFilters>();
			sourcesByProject.set(owner, map);
		}
		return map;
	});
	let orientation = $state('all');
	let duration = $state('all');
	let resolution = $state(0);
	/** @param {StockMediaSource} key Fournisseur à afficher. @returns {void} Restaure les critères de cette source. */
	function restoreSource(key: StockMediaSource): void {
		const previous = savedFilters.get(key);
		if (!previous) return;
		({ orientation, duration, resolution } = previous);
		lib.mediaType = previous.type;
	}
	/** @returns {void} Conserve les filtres locaux au projet sans retenir les médias. */
	function rememberSource(): void {
		savedFilters.set(provider, { orientation, duration, resolution, type: lib.mediaType });
	}
	untrack(() => restoreSource(provider));
	const filterCount = $derived(
		[
			lib.mediaType !== 'all',
			orientation !== 'all',
			duration !== 'all' && lib.mediaType !== 'photo',
			resolution > 0
		].filter(Boolean).length
	);
	let searchController = new AbortController();
	let scrollIntent = false;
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

	let needsSearch = $state(true);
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
	 * @param {AbortSignal} signal Annulation de la recherche.
	 * @returns {Promise<SearchResponse>} Liens directs et pagination.
	 */
	async function searchStock(
		source: StockMediaSource,
		query: string,
		mediaType: string,
		page: number,
		signal: AbortSignal
	): Promise<SearchResponse> {
		const url = buildApiUrl('/stock-media/search');
		url.search = new URLSearchParams({ source, query, mediaType, page: String(page) }).toString();
		const response = await fetch(url, {
			signal: AbortSignal.any([signal, AbortSignal.timeout(25000)])
		});
		if (!response.ok) throw new Error(get(LL).editor.stockMediaUnavailable());
		return response.json();
	}

	/**
	 * Reutilise une page brute pour une meme recherche, independamment des filtres locaux.
	 * @param {number} page Numero de la page du fournisseur.
	 * @param {{used: number, limit: number}} budget Requêtes réseau du lot courant.
	 * @param {AbortSignal} signal Annulation de la recherche.
	 * @returns {Promise<SearchResponse | null>} Page brute ou limite du lot atteinte.
	 */
	async function fetchPage(
		page: number,
		budget: { used: number; limit: number },
		signal: AbortSignal
	): Promise<SearchResponse | null> {
		const args = {
			query: lib.searchQuery || (provider === 'pinterest' ? '' : 'mountain landscape'),
			source: provider,
			mediaType: lib.mediaType,
			page,
			perPage: pageSize,
			pinterestBookmarks
		};
		const key = JSON.stringify(args);
		const now = Date.now();
		const cached = pageCache.get(key);
		if (cached && cached.expiresAt > now) return cached.response;

		// Pinterest lance une requête par curseur encore actif (photos et vidéos).
		const cost =
			args.source === 'pinterest' && args.mediaType === 'all'
				? pinterestBookmarks?.filter((cursor) => cursor !== null).length || 2
				: 1;
		if (budget.used + cost > budget.limit) return null;
		budget.used += cost;

		let response: SearchResponse;
		if (args.source === 'pinterest') {
			const requestId = Utilities.randomId();
			/** Interrompt les deux flux natifs de cette page. @returns {void} */
			function cancelPinterest(): void {
				void emit('cancel-stock-' + requestId).catch(console.warn);
			}
			signal.addEventListener('abort', cancelPinterest);
			try {
				response = await invoke<SearchResponse>('search_stock_media', { ...args, requestId });
			} finally {
				signal.removeEventListener('abort', cancelPinterest);
			}
		} else {
			response = await searchStock(args.source, args.query, args.mediaType, page, signal);
		}
		if (signal.aborted) return null;
		pageCache.delete(key);
		if (pageCache.size >= cacheLimit) {
			const oldest = pageCache.keys().next();
			if (!oldest.done) pageCache.delete(oldest.value);
		}
		pageCache.set(key, { expiresAt: now + cacheLifetime, response });
		return response;
	}

	/**
	 * Relance la recherche avec les filtres courants.
	 * @returns {Promise<void>} Promesse resolue apres le premier lot.
	 */
	async function doSearch() {
		cancelSearch();
		needsSearch = !active || saved;
		if (needsSearch) return;
		scrollIntent = false;
		previousScrollTop = 0;
		headerOffset = 0;
		scrollContainer?.scrollTo(0, 0);
		lib.searchQuery = searchQuery.trim();
		lib.page = 0;
		lib.error = null;
		lib.results = [];
		hasMorePages = true;
		lib.hasMore = hasMorePages;
		pinterestBookmarks = undefined;
		pendingResults = [];
		seenResults = new Set();
		await loadMore();
	}

	async function loadMore() {
		if (!active || saved || searchQuery.trim() !== lib.searchQuery || lib.isLoading || !lib.hasMore)
			return;
		searchController = new AbortController();
		const { signal } = searchController;
		scrollIntent = false;
		const budget = { used: 0, limit: 3 };
		lib.isLoading = true;
		lib.error = null;

		try {
			let remaining = pageSize;
			while (remaining > 0) {
				if (pendingResults.length) {
					const results = pendingResults.splice(0, remaining);
					lib.results = [...lib.results, ...results];
					remaining -= results.length;
					// Seul un résultat inédit dans ce lot justifie deux requêtes de plus.
					budget.limit = 5;
				}
				if (!remaining || !hasMorePages) break;

				const response = await fetchPage(lib.page + 1, budget, signal);
				if (!response || signal.aborted) return;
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
			if (!signal.aborted) AnalyticsService.diagnose('stock_media', 'request', e);
			if (!signal.aborted) lib.error = e instanceof Error ? e.message : String(e);
		} finally {
			if (!signal.aborted) {
				lib.hasMore = hasMorePages || pendingResults.length > 0;
				lib.isLoading = false;
			}
		}
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Enter' && (!lib.isLoading || searchQuery.trim() !== lib.searchQuery)) doSearch();
	}

	function setSource(source: StockMediaSource) {
		if (provider === source) return;
		rememberSource();
		restoreSource(source);
		if (preferences) preferences.stockSource = source;
		else lib.source = source;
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
			const asset = importAsset(project.content, prepared);
			if (asset) {
				onImported?.(asset);
				toast.success(get(LL).editor.downloadSuccessful());
			}
		} catch (e) {
			AnalyticsService.diagnose('stock_media', 'download', e);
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
		const down = top > previousScrollTop;
		if (top !== previousScrollTop) {
			headerOffset = top > previousScrollTop ? top : 0;
			previousScrollTop = top;
		}
		if (!active || saved || lib.error) return;
		if (scrollIntent && down && scrollHeight - top - clientHeight < 200) {
			loadMore();
		}
	}

	$effect(() => {
		if (!active || saved) {
			untrack(cancelSearch);
			return;
		}
		if (needsSearch) {
			untrack(() => void doSearch());
			return;
		}
		if (searchQuery.trim() === lib.searchQuery) return;
		untrack(cancelSearch);
		const debounce = setTimeout(doSearch, 400);
		return () => clearTimeout(debounce);
	});

	/** Arrête le lot en cours avant le délai de saisie ou la fermeture du panneau. @returns {void} */
	function cancelSearch(): void {
		searchController.abort();
		lib.isLoading = false;
	}

	onDestroy(() => {
		rememberSource();
		cancelSearch();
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
		onwheel={(event) => (scrollIntent = !lib.isLoading && event.deltaY > 0)}
		onpointerdown={(event) =>
			(scrollIntent =
				!lib.isLoading && (event.pointerType === 'touch' || event.target === scrollContainer))}
		onkeydown={(event) =>
			(scrollIntent = !lib.isLoading && ['ArrowDown', 'PageDown', 'End', ' '].includes(event.key))}
	>
		<div
			class="sticky top-0 z-10 space-y-[11px] bg-secondary pt-[var(--panel-pad)] pb-[8px] mb-[3px]! motion-safe:transition-transform motion-safe:duration-150"
			style:transform={`translateY(max(-100%, -${headerOffset}px))`}
			onfocusin={() => (headerOffset = 0)}
		>
			<div class="media-sources" use:choiceKeys>
				{#each sources as source (source)}
					<button aria-pressed={provider === source} onclick={() => setSource(source)}>
						<b class={source} aria-hidden="true"
							>{source === 'pinterest' ? '℗' : source === 'pexels' ? 'P' : 'px'}</b
						>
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
						class="w-full ps-8 {filterCount ? 'pe-14' : 'pe-8'}"
						type="search"
						placeholder={$LL.editor.searchStockMedia()}
					/>
					<button
						class="icon-button absolute end-0 top-1/2 -translate-y-1/2 gap-1 {filterCount
							? 'w-12!'
							: ''}"
						title={$LL.common.type()}
						aria-label={$LL.common.type()}
						aria-describedby={filterCount ? 'active-stock-filters' : undefined}
						aria-expanded={filters}
						aria-pressed={filters}
						onclick={() => {
							scrollContainer?.scrollTo(0, 0);
							filters = !filters;
						}}
					>
						<Icon name="SlidersHorizontal" size={16} />
						{#if filterCount}<span id="active-stock-filters" class="sr-only"
								>{$LL.common.activeFilters()} {filterCount}</span
							>
							<span
								aria-hidden="true"
								class="grid size-4 place-items-center rounded-full bg-accent-primary text-[var(--text-on-accent)] text-[10px] font-semibold"
								>{filterCount}</span
							>
						{/if}
					</button>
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
					{provider === 'pinterest'
						? $LL.editor.pinterestUsageDisclaimer()
						: $LL.editor.freeMediaUsage({ source: $LL.editor[`${provider}Source`]() })}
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
					<Select
						value={lib.mediaType}
						onChange={setMediaType}
						options={[
							{ value: 'video', label: $LL.editor.videos() },
							{ value: 'photo', label: $LL.editor.images() },
							{ value: 'all', label: $LL.editor.allMedia() }
						] as const}
					/>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.export.orientation()}
					<Select
						value={orientation}
						onChange={(value) => {
							orientation = value;
							queueMicrotask(doSearch);
						}}
						options={[
							{ value: 'all', label: $LL.common.all() },
							{ value: 'portrait', label: $LL.style.orientationPortrait() },
							{ value: 'landscape', label: $LL.style.orientationLandscape() },
							{ value: 'square', label: $LL.style.orientationSquare() }
						] as const}
					/>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.home.duration()}
					<Select
						disabled={lib.mediaType === 'photo'}
						value={duration}
						onChange={(value) => {
							duration = value;
							queueMicrotask(doSearch);
						}}
						options={[
							{ value: 'all', label: $LL.common.all() },
							{ value: 'short', label: '< 0:15' },
							{ value: 'medium', label: '0:15 – < 0:30' },
							{ value: 'long', label: '≥ 0:30' }
						] as const}
					/>
				</label>
				<label class="flex min-w-0 flex-col gap-1 text-xs text-secondary">
					{$LL.common.resolutionLabel()}
					<Select
						value={resolution}
						onChange={(value) => {
							resolution = value;
							queueMicrotask(doSearch);
						}}
						options={[
							{ value: 0, label: $LL.common.all() },
							{ value: 720, label: '≥ 720p' },
							{ value: 1080, label: '≥ 1080p' },
							{ value: 2160, label: '≥ 2160p' }
						] as const}
					/>
				</label>
			</div>
		{/if}
		<!-- Message d'erreur -->
		{#if !saved && lib.error}
			<div
				role="alert"
				class="rounded-lg border border-red-400/35 bg-red-500/10 px-3 py-3 text-sm text-red-100"
			>
				<div class="flex items-start gap-2">
					<span class="material-icons-outlined text-base">error</span>
					<div class="min-w-0 flex-1">
						<p class="font-medium">
							{$LL.editor[`${provider}Source`]()}
							{$LL.editor.stockMediaError()}
						</p>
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
		{:else if (saved && !results.length) || (!saved && !lib.error && !lib.isLoading && !lib.hasMore && lib.results.length === 0)}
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

			{#if !saved && !lib.error && lib.hasMore}
				<button
					class="btn w-full py-2 text-xs"
					type="button"
					onclick={loadMore}
					disabled={lib.isLoading}
				>
					{lib.isLoading
						? $LL.common.loading()
						: lib.results.length
							? $LL.common.next()
							: $LL.home.continue()}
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
