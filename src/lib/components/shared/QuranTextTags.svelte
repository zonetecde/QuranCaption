<script lang="ts">
	import StyleInfo from '$lib/components/projectEditor/tabs/styleEditor/StyleInfo.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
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

	type TagCopy = { label: () => string; help: () => string };
	const copy = $derived(($LL.editor as unknown as { textTags: Record<string, TagCopy> }).textTags);
	const names = $derived(new Intl.DisplayNames([$locale], { type: 'language' }));
	let expanded = $state(false);
	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const person = $derived(format === 'reciter-name-format');
	// Un même code désigne une valeur différente selon le champ.
	const labels: Record<string, string> = $derived({
		arabic: speech ? 'speakerArabic' : 'arabic',
		verse: format === 'text' ? 'verse' : 'number',
		number: person ? 'id' : 'number',
		transliteration: person ? (speech ? 'speaker' : 'reciter') : 'transliteration'
	});
	const tags = $derived.by(() => {
		switch (format) {
			case 'text':
				return speech ? ['<arabic>', '<br>'] : QURAN_TEXT_TAGS.filter((tag) => tag !== '<number>');
			case 'surah-name-format':
				return QURAN_TEXT_TAGS.filter((tag) => !['<verse>', '<arabic>', '<number>'].includes(tag));
			case 'reciter-name-format':
				return ['<number>', '<transliteration>', '<arabic>', '<br>'];
			case 'verse-number-format':
				if (target === 'global')
					return ['<surah>', '<verse>', '<min-range>', '<max-range>', '<br>'];
				return speech ? ['<surah>', '<number>', '<br>'] : ['<number>', '<br>'];
			default:
				return [];
		}
	});
	const languages = $derived(
		tags.filter(
			(tag) =>
				tag.startsWith('<translation-') &&
				tag !== '<translation-en>' &&
				tag !== '<translation-zh-hant>'
		)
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
	{@const code = tag.slice(1, -1)}
	{@const language = code.startsWith('translation-') ? code.slice(12).replace('_', '-') : ''}
	{@const key = language ? 'language' : (labels[code] ?? code)}
	{@const alias =
		code === 'verse' || (code === 'surah' && format === 'surah-name-format')
			? ' / <number>'
			: language === 'zh-hant'
				? ' / <translation-zh-hant>'
				: ''}
	<div class="chip">
		<StyleInfo description={copy[key].help()} code={tag + alias}>
			{#snippet children(id)}
				<button
					type="button"
					data-tag={tag}
					aria-describedby={id}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => insert(tag)}
				>
					{#if language}<span class="material-icons-outlined" aria-hidden="true">language</span
						>{/if}
					{language ? names.of(language === 'zh' ? 'zh-Hans' : language) : copy[key].label()}
				</button>
			{/snippet}
		</StyleInfo>
	</div>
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
					title={copy.language.label()}
					aria-label={copy.language.label()}
					aria-expanded={expanded}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => (expanded = !expanded)}
				>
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
	.chip,
	.languages {
		display: inline-flex;
		align-items: center;
		border: 1px solid var(--border-color);
		border-radius: 0.45rem;
		background: var(--bg-accent);
		transition:
			background 120ms,
			border-color 120ms;
	}
	.chip {
		padding-inline-end: 0.375rem;
	}
	.tags button {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		min-height: 26px;
		padding: 0.15rem 0.45rem;
		color: var(--text-primary);
		font-size: var(--ui-meta, 12px);
		line-height: 1.2;
		font-weight: 500;
	}
	.chip button {
		padding-inline-end: 0.3rem;
	}
	.tags span {
		color: var(--accent-primary);
		font-size: 1rem;
	}
	.chip:is(:hover, :focus-within),
	.languages:is(:hover, :focus-visible, [aria-expanded='true']) {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
	}
	@media (pointer: coarse) {
		.tags button {
			min-height: 2.25rem;
		}
	}
</style>
