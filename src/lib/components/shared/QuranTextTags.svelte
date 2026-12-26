<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { QURAN_TEXT_TAGS } from '$lib/services/quran/QuranTextTagResolver.svelte';

	let {
		field,
		format = 'text',
		target
	}: {
		field?: HTMLInputElement | HTMLTextAreaElement;
		format?: string;
		target?: string;
	} = $props();

	let expanded = $state(false);
	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const tags = $derived.by(() => {
		switch (format) {
			case 'text':
				return speech ? ['<arabic>', '<br>'] : QURAN_TEXT_TAGS;
			case 'surah-name-format':
				return QURAN_TEXT_TAGS.filter((tag) => tag !== '<verse>' && tag !== '<arabic>');
			case 'reciter-name-format':
				return ['<number>', '<transliteration>', '<arabic>', '<br>'];
			case 'verse-number-format':
				if (target === 'global')
					return ['<surah>', '<verse>', '<number>', '<min-range>', '<max-range>', '<br>'];
				return speech ? ['<surah>', '<number>', '<br>'] : ['<number>', '<br>'];
			default:
				return [];
		}
	});
	const languages = $derived(
		tags.filter((tag) => tag.startsWith('<translation-') && tag !== '<translation-en>')
	);

	/**
	 * Insère la balise à la place de la sélection en conservant la saisie et son historique.
	 * @param {string} tag Balise à insérer.
	 * @returns {void}
	 */
	function insert(tag: string): void {
		if (!field) return;
		field.focus({ preventScroll: true });
		field.setRangeText(tag, field.selectionStart!, field.selectionEnd!, 'end');
		field.dispatchEvent(new Event('input', { bubbles: true }));
		expanded = false;
	}
</script>

{#snippet shortcut(tag: string)}
	<button
		type="button"
		dir="ltr"
		aria-label={tag}
		onmousedown={(e) => e.preventDefault()}
		onclick={() => insert(tag)}><span>&lt;</span>{tag.slice(1, -1)}<span>&gt;</span></button
	>
{/snippet}

{#if tags.length}
	<div class="tags" role="group" aria-label={$LL.export.desk.insert()}>
		{#each tags as tag}
			{#if !tag.startsWith('<translation-')}
				{@render shortcut(tag)}
			{/if}
		{/each}
		{#if languages.length}
			<div class="flex gap-1">
				{@render shortcut('<translation-en>')}
				<button
					type="button"
					class="languages"
					title={$LL.common.language()}
					aria-label={$LL.common.language()}
					aria-expanded={expanded}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => (expanded = !expanded)}
				>
					<span class="material-icons-outlined" aria-hidden="true">language</span>
					<span class="material-icons-outlined" aria-hidden="true"
						>{expanded ? 'expand_less' : 'expand_more'}</span
					>
				</button>
			</div>
			{#if expanded}
				<div class="extra">
					{#each languages as tag}
						{@render shortcut(tag)}
					{/each}
				</div>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.tags,
	.extra {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.tags {
		margin-top: 0.5rem;
	}
	.extra {
		width: 100%;
		margin-top: 0.15rem;
		padding-top: 0.45rem;
		border-top: 1px solid var(--border-color);
	}
	.tags button {
		display: inline-flex;
		align-items: center;
		gap: 0.1rem;
		min-height: 26px;
		padding: 0.125rem 0.45rem;
		border-radius: 0.4rem;
		border: 1px solid var(--border-color);
		background: var(--bg-accent);
		color: var(--text-primary);
		font-size: var(--ui-meta, 12px);
		line-height: 1.2;
		font-weight: 500;
		transition:
			background 120ms,
			border-color 120ms;
	}
	.tags span {
		color: var(--accent-primary);
	}
	.languages span {
		font-size: 1rem;
	}
	.tags button:is(:hover, :focus-visible, [aria-expanded='true']) {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
	}
	@media (pointer: coarse) {
		.tags button {
			min-height: 2.25rem;
		}
	}
</style>
