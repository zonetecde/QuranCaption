<script lang="ts">
	import type { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import { readThumbnail, thumbnailChanges } from '$lib/services/project/projectThumbnail';
	import Icon from '../shared/Icon.svelte';

	let { detail, featured = false }: { detail: ProjectDetail; featured?: boolean } = $props();
	let preview = $state.raw<Awaited<ReturnType<typeof readThumbnail>>>();
	const surah = $derived(detail.getProminentSurah());

	$effect(() => {
		const id = detail.id;
		const key = String(id);
		preview = undefined;
		let request = 0;
		/** Recharge cette carte lorsqu'une composition se termine après la fermeture.
		 * @returns {Promise<void>} Fin de lecture de l'aperçu. */
		async function load() {
			const current = ++request;
			const data = await readThumbnail(id);
			if (current === request) preview = data;
		}
		void load();
		thumbnailChanges.addEventListener(key, load);
		return () => {
			request++;
			thumbnailChanges.removeEventListener(key, load);
		};
	});
</script>

<div class="preview" aria-hidden="true">
	{#if preview?.jpeg}
		{#if featured}
			<img src={preview.jpeg} alt="" draggable="false" class="backdrop" />
		{/if}
		<img
			src={preview.jpeg}
			alt=""
			draggable="false"
			class="size-full object-contain"
			class:featured
		/>
	{:else}
		{#if surah && detail.kind === 'recitation'}
			<span class="surahs-font">{String(surah).padStart(3, '0')}</span>
		{:else if detail.kind === 'speech'}
			<strong dir="auto">{detail.name}</strong>
		{:else}
			<Icon name={preview?.peaks ? 'AudioLines' : 'BookOpen'} size={28} />
		{/if}
		{#if preview?.peaks}
			<svg viewBox="0 0 288 44" preserveAspectRatio="none">
				{#each preview.peaks as peak, i (i)}
					{@const height = Math.max(2, Math.min(42, peak * 0.42))}
					<rect x={i * 3} y={22 - height / 2} width="1.5" {height} rx=".7" fill="#74c0ff" />
				{/each}
			</svg>
		{/if}
	{/if}
</div>

<style>
	.preview {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6%;
		color: #e1efff;
		overflow: hidden;
		background:
			radial-gradient(ellipse at 70% 0, #223350, transparent 72%),
			linear-gradient(125deg, #102337, #121a2d);
		container-type: size;
		box-shadow: inset 0 0 0 1px #ffffff12;
	}
	.backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		filter: blur(26px) saturate(1.25);
		transform: scale(1.18);
	}
	img.featured {
		position: relative;
		width: auto;
		height: clamp(100%, 56.25cqw, 130%);
		max-width: none;
		flex: none;
		mask-image: linear-gradient(90deg, transparent, black 18%, black 82%, transparent);
	}
	.surahs-font {
		font-size: min(19.2cqw, 38cqh);
		letter-spacing: normal;
		font-variant-ligatures: normal;
		line-height: 1;
	}
	strong {
		font-size: 12cqh;
		text-align: center;
		max-width: 80%;
		overflow-wrap: anywhere;
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	svg {
		width: 95%;
		height: 27%;
		mask-image: linear-gradient(90deg, transparent, black 18%, black 82%, transparent);
	}
</style>
