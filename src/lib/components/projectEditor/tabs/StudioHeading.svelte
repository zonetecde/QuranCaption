<script lang="ts">
	import { getContext, type Snippet } from 'svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { display } from '$lib/runes/display.svelte';
	import HoverPreviewToggle from '../HoverPreviewToggle.svelte';
	import { studioLabels as copy } from './styleEditor/studioLabels';
	let {
		title,
		layer,
		name,
		multiple = false,
		preview = true,
		back,
		open,
		children
	}: {
		title: string;
		layer?: string;
		name?: string;
		multiple?: boolean;
		preview?: boolean;
		back?: () => void;
		open?: () => void;
		children?: Snippet;
	} = $props();
	const close = getContext<() => void>('studio-back');
	const project = $derived(globalState.currentProject!);
	const edition = $derived(
		project.content.projectTranslation.addedTranslationEditions.find((e) => e.name === layer)
	);
	const target = $derived(
		!layer || layer === 'global'
			? $LL.status.video()
			: layer === 'arabic'
				? project.kind === 'speech'
					? $copy.textTab()
					: $LL.export.arabicText()
				: edition
					? editionLabel(edition.language, edition.author)
					: $copy.textTab()
	);
	const action = $derived(multiple ? $copy.add() : $copy.change());
</script>

{#snippet label()}
	<span class="flex-1 min-w-0">
		<strong class="block" {title}>{back ? action : title}</strong>
		<small class="block truncate">{back ? name || title : target}</small>
	</span>
{/snippet}

<header class="studio-title">
	{#if display.compact && close && !back}
		<button
			type="button"
			class="back flex items-center gap-2 min-w-0 flex-1 text-start text-primary"
			aria-label={$LL.common.back()}
			onclick={close}
		>
			<span class="material-icons-outlined rtl:rotate-180" aria-hidden="true">arrow_back</span>
			{@render label()}
		</button>
	{:else}
		{#if back}<button
				type="button"
				class="icon-button material-icons-outlined rtl:rotate-180"
				title={$LL.common.back()}
				aria-label={$LL.common.back()}
				onclick={back}>arrow_back</button
			>{/if}
		{@render label()}
	{/if}
	{#if open}
		<button type="button" class="open" data-gallery onclick={open}
			><span class="material-icons-outlined" aria-hidden="true"
				>{multiple ? 'add' : 'grid_view'}</span
			>{action}</button
		>
	{:else}
		{@render children?.()}
		{#if preview && !display.compact}<HoverPreviewToggle label={$copy.hoverPreview()} />{/if}
	{/if}
</header>

<style>
	.studio-title,
	.open {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.studio-title {
		padding-block: 13px 15px;
	}
	.studio-title > span,
	.studio-title > .back {
		min-height: 44px;
	}
	.studio-title > span {
		display: flex;
		flex-direction: column;
		justify-content: center;
	}
	strong {
		font-size: 17px;
		font-weight: 600;
		line-height: 1.25;
		overflow-wrap: anywhere;
	}
	small {
		font-size: 12px;
		color: var(--text-secondary);
		line-height: 17px;
		margin-top: 3px;
	}
	.open {
		font-size: 13px;
		min-height: 32px;
		padding: 0 11px;
		font-weight: 600;
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
		color: var(--accent-primary);
		border-radius: 6px;
		cursor: pointer;
	}
	.open:hover {
		background: var(--bg-accent);
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	@media (width < 64rem), (any-pointer: coarse) {
		.studio-title {
			padding-block: 8px 10px;
		}
		.studio-title button {
			min-height: 38px;
			min-width: 34px;
		}
	}
</style>
