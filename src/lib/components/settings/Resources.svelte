<script lang="ts">
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		library,
		syncLibrary,
		removeResource,
		installResource,
		resourceInfo
	} from '$lib/services/translationCatalog.svelte';
	import QPCFontProvider from '$lib/services/FontProvider';
	import toast from 'svelte-5-french-toast';

	const copy = $derived($LL.settings.resources);
	const media = $derived($LL.settings.mediaDependencies);
	const names = $derived<Record<string, string>>({
		qpc1: 'QPC V1',
		qpc2: 'QPC V2',
		qpc4: 'QPC V4 Tajweed',
		riwayat: copy.readings(),
		wbw: copy.wbw()
	});
	const ids = $derived([
		...new Set([
			...Object.keys(names),
			...Object.keys(library.installed),
			...Object.keys(library.progress)
		])
	]);
	const providers = { enc: 'QuranEnc.com', qc: 'Quran Caption', packs: 'GitHub' };
	const size = $derived(
		new Intl.NumberFormat($locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 2 })
	);

	/** @param {string} id Ressource. @param {boolean} remove Retrait explicite. @returns {Promise<void>} Mise à jour locale. */
	async function change(id: string, remove = false): Promise<void> {
		try {
			if (remove) {
				if (await ModalManager.confirmModal(copy.confirm())) await removeResource(id);
			} else {
				await installResource(id, true);
				if (id === 'qpc1' || id === 'qpc2')
					await QPCFontProvider.loadLayout(id === 'qpc1' ? '1' : '2');
			}
		} catch {
			toast.error(copy.failure());
		}
	}
</script>

<section class="space-y-4 text-primary">
	<header class="space-y-2">
		<h3 class="text-lg font-semibold">{copy.title()}</h3>
		<div class="space-y-1 text-xs text-secondary">
			{#each Object.entries(providers) as [key, label]}
				{@const catalog = library.catalogs[key as keyof typeof providers]}
				<div>
					<bdi>{label}</bdi> · {key === 'enc'
						? new Set(
								[
									...(catalog?.items ?? []),
									...(library.catalogs.packs?.items.filter((i) => i.language) ?? [])
								].map((i) => i.id)
							).size
						: key === 'packs'
							? (catalog?.items.filter((i) => !i.language).length ?? 0)
							: (catalog?.items.length ?? 0)} · {copy.synced()} · {catalog?.synced
						? new Date(catalog.synced).toLocaleString($locale)
						: '—'}
					{#if library.failures[key]}<span class="text-red-400" role="alert"
							>{media.error.network()}</span
						>{/if}
				</div>
			{/each}
		</div>
		<button
			class="btn-accent px-3 py-1.5 text-sm"
			disabled={library.syncing}
			onclick={() => syncLibrary(true)}
			>{library.syncing ? $LL.common.loading() : copy.sync()}</button
		>
	</header>
	{#each ids as id (id)}
		{@const installed = library.installed[id]}
		{@const item = resourceInfo(id)}
		{@const entry = installed?.item ?? item}
		<article class="space-y-2 rounded-xl border border-color bg-primary p-4">
			<h4 class="font-semibold"><bdi>{names[id] ?? entry?.title ?? id}</bdi></h4>
			{#if entry?.author}<p class="text-xs text-secondary break-words">
					<bdi>{entry.author} · {entry.language} · {entry.source}</bdi>
				</p>{/if}
			<div class="flex flex-wrap gap-2 justify-between items-center text-xs text-secondary">
				<span
					>{installed?.item
						? media.state.installed()
						: installed
							? media.state.incompatible()
							: media.state.missing()} · {size.format((installed?.bytes ?? 0) / 1e6)}
					{#if entry}
						· v{entry.version}{/if}</span
				>
				{#if library.progress[id] !== undefined}
					<span>{library.progress[id]} %</span><progress
						max="100"
						value={library.progress[id]}
						class="w-full accent-accent-primary"
						aria-label={media.phase.downloading()}
					></progress>
				{:else}
					<div class="flex flex-wrap gap-2">
						{#if item}<button class="btn text-sm" onclick={() => change(id)}
								>{installed?.item ? media.repair() : media.install()} · {size.format(
									(item.size + item.fonts) / 1e6
								)}</button
							>{/if}
						{#if installed && id !== 'qpc2'}<button
								class="btn text-sm"
								onclick={() => change(id, true)}>{copy.remove()}</button
							>{/if}
					</div>
				{/if}
			</div>
			{#if library.failures[id]}<p class="text-sm text-red-400" role="alert">
					{copy.failure()}
				</p>{/if}
		</article>
	{/each}
	<p class="text-xs text-secondary">{copy.credit()} {copy.attribution()}</p>
</section>
