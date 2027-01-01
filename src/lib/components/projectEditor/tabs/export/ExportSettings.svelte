<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import toast from 'svelte-5-french-toast';
	import { invoke } from '@tauri-apps/api/core';

	const thumbnailCopy = $derived($LL.export);
	let thumbnailTemplates = $state<{ hash: string; name: string; preview: string }[]>([]);
	let thumbnailTemplate = $state('');
	const selected = $derived(thumbnailTemplates.find((t) => t.hash === thumbnailTemplate));
	let thumbnailTemplatesStatus = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let thumbnailSurah = $derived(globalState.currentProject!.detail.getProminentSurah());
	let thumbnailReciter = $derived(globalState.currentProject!.detail.reciter);
	let thumbnailLanguage = $derived(
		globalState.getProjectTranslation.addedTranslationEditions[0]?.language || 'English'
	);
	let thumbnailUrl = $derived.by(() => {
		const url = new URL('https://quranthumbnails.com/editor');
		if (thumbnailSurah) url.searchParams.set('surah', String(thumbnailSurah));
		if (thumbnailReciter && thumbnailReciter !== 'not set') {
			url.searchParams.set('reciter', thumbnailReciter);
		}
		url.searchParams.set('translationLanguage', thumbnailLanguage);
		url.hash = thumbnailTemplate;
		return url.toString();
	});

	$effect(() => {
		if (thumbnailTemplatesStatus === 'idle') {
			void loadThumbnailTemplates();
		}
	});

	/**
	 * Lit les modèles proposés dans la galerie publique de Quran Thumbnails.
	 * @returns {Promise<void>} Promesse résolue après la mise à jour des modèles ou de l'erreur.
	 */
	async function loadThumbnailTemplates(): Promise<void> {
		thumbnailTemplatesStatus = 'loading';
		try {
			const templates = await invoke<typeof thumbnailTemplates>('get_thumbnail_templates');
			if (templates.length === 0) throw new Error('No thumbnail templates found');
			thumbnailTemplates = templates;
			// Le canevas vierge est une capture du bouton du site, pas une miniature.
			thumbnailTemplate = (
				templates.find((t) => !t.preview.startsWith('data:image/svg')) ?? templates[0]
			).hash;
			thumbnailTemplatesStatus = 'ready';
		} catch (error) {
			console.error('Failed to load thumbnail templates:', error);
			thumbnailTemplatesStatus = 'error';
		}
	}

	/**
	 * Ouvre le créateur de miniatures avec les informations du projet.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture ou l'affichage d'une erreur.
	 */
	async function openThumbnailEditor(): Promise<void> {
		try {
			await openUrl(thumbnailUrl);
		} catch (error) {
			console.error('Failed to open thumbnail editor:', error);
			toast.error(thumbnailCopy.thumbnailOpenError());
		}
	}
</script>

<aside class="left">
	<h2><Icon name="Image" />{thumbnailCopy.thumbnailTemplates()}</h2>
	<section>
		{#if thumbnailTemplatesStatus === 'error'}
			<p role="alert">{thumbnailCopy.thumbnailTemplatesError()}</p>
			<button class="btn-secondary" onclick={loadThumbnailTemplates}>{$LL.common.retry()}</button>
		{:else if thumbnailTemplatesStatus === 'ready'}
			<div class="gallery">
				{#each thumbnailTemplates as template (template.hash)}
					{@const blank = template.preview.startsWith('data:image/svg')}
					<button
						class="thumbnail-choice"
						class:blank
						aria-pressed={selected === template}
						onclick={() => (thumbnailTemplate = template.hash)}
					>
						{#if blank}
							<Icon name="Plus" />{thumbnailCopy.blankCanvas()}
						{:else}
							<img src={template.preview} alt="" loading="lazy" />
							<span class="caption">{template.name}</span>
						{/if}
						{#if selected === template}<span class="selected right-2 rtl:right-auto rtl:left-2"
								><Icon name="Check" size={14} /></span
							>{/if}
					</button>
				{/each}
			</div>
		{:else}
			<p role="status">{$LL.common.loading()}</p>
		{/if}
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
</aside>
<div class="center showcase">
	{#if selected}
		{@const blank = selected.preview.startsWith('data:image/svg')}
		<button class="open" onclick={openThumbnailEditor} aria-label={thumbnailCopy.thumbnailOpen()}>
			<strong>{blank ? thumbnailCopy.blankCanvas() : selected.name}</strong>
			{#if blank}
				<span class="canvas"><Icon name="Plus" size={32} /></span>
			{:else}
				<img src={selected.preview} alt={selected.name} />
			{/if}
			<span class="action">{thumbnailCopy.thumbnailOpen()} <span aria-hidden="true">↗</span></span>
		</button>
	{:else if thumbnailTemplatesStatus === 'error'}
		<button class="open" onclick={openThumbnailEditor}>
			<Icon name="Image" size={40} />
			<span class="action">{thumbnailCopy.thumbnailOpen()} <span aria-hidden="true">↗</span></span>
		</button>
	{:else}
		<p role="status">{$LL.common.loading()}</p>
	{/if}
</div>
{#snippet outputSettings()}
	<aside class="right">
		<h2>{thumbnailCopy.thumbnailSummary()}</h2>
		<section>
			<dl class="space-y-3 rounded-lg border border-color bg-accent p-4 text-sm">
				<div>
					<dt class="text-thirdly">{$LL.editor.surah()}</dt>
					<dd class="text-primary">
						{thumbnailSurah
							? `${thumbnailSurah} ${Quran.surahs[thumbnailSurah - 1]?.name ?? ''}`
							: $LL.editor.notSet()}
					</dd>
				</div>
				<div>
					<dt class="text-thirdly">{$LL.home.reciter()}</dt>
					<dd class="break-words text-primary">
						{thumbnailReciter && thumbnailReciter !== 'not set'
							? thumbnailReciter
							: $LL.editor.notSet()}
					</dd>
				</div>
				<div>
					<dt class="text-thirdly">{thumbnailCopy.thumbnailTranslationLanguage()}</dt>
					<dd class="text-primary">{thumbnailLanguage}</dd>
				</div>
			</dl>
			<p>{thumbnailCopy.thumbnailDescription()}</p>
		</section>
	</aside>
{/snippet}
{#if !display.compact}{@render outputSettings()}{/if}

<style>
	.gallery {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr));
		gap: 12px;
	}
	.gallery .thumbnail-choice {
		min-width: 0;
		position: relative;
		flex-direction: column;
		justify-content: flex-start;
		gap: 0;
		background: var(--bg-primary);
		border: 1px solid var(--line);
		overflow: hidden;
	}
	.gallery .blank {
		grid-column: 1 / -1;
		flex-direction: row;
		justify-content: center;
		min-height: 42px;
		padding: 6px 30px;
		gap: 7px;
		border-style: dashed;
	}
	.gallery button:hover,
	.gallery [aria-pressed='true'] {
		border-color: var(--blue);
		border-style: solid;
	}
	.gallery img {
		width: 100%;
		aspect-ratio: 16/9;
		object-fit: cover;
	}
	.caption {
		color: var(--text-primary);
		padding: 8px 6px;
		font-size: var(--ui-meta);
		overflow-wrap: anywhere;
	}
	.selected {
		position: absolute;
		top: 6px;
		background: var(--bg-primary);
		border-radius: 50%;
		padding: 3px;
	}
	.blank .selected {
		top: calc(50% - 10px);
	}
	.showcase {
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		padding: clamp(14px, 3vw, 48px);
	}
	.open {
		cursor: pointer;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 20px;
		width: min(100%, 900px);
		min-width: 0;
		max-height: 100%;
		min-height: 0;
	}
	.open strong {
		font-size: 15px;
	}
	.open img,
	.canvas {
		border-radius: 10px;
		width: 100%;
		min-height: 0;
		aspect-ratio: 16/9;
		object-fit: contain;
	}
	.canvas {
		display: grid;
		place-items: center;
		width: min(100%, 480px);
		border: 1px dashed var(--blue);
		color: var(--blue);
		background: var(--bg-secondary);
	}
	.action {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--blue);
		color: var(--text-on-accent);
		font-weight: 600;
		padding: 11px 20px;
		border-radius: 7px;
	}
	.open:hover .action {
		filter: brightness(1.1);
	}
	@media (width < 64rem) {
		.showcase {
			padding: 10px;
		}
		.open {
			gap: 10px;
			height: 100%;
			justify-content: center;
		}
		.open strong {
			display: none;
		}
		.action {
			font-size: var(--ui-label);
			padding: 9px 16px;
		}
	}
</style>
