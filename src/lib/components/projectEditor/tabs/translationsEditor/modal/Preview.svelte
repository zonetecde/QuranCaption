<script lang="ts">
	import { untrack } from 'svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import {
		previewEdition,
		translationCatalog,
		type Verse
	} from '$lib/services/translations/translationCatalog.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import type { Verses } from '$lib/services/translations/editionImport';
	import { annotatedVerse } from '$lib/services/translations/footnotes';
	import { labels as l } from './labels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';

	let {
		speech = false,
		editions,
		refs,
		values,
		languages,
		include = $bindable({})
	}: {
		speech?: boolean;
		editions: Edition[];
		refs: string[];
		values?: Verses;
		languages: Record<string, string>;
		include?: Record<string, boolean>;
	} = $props();
	type Source = { lines: Map<string, Verse>; notes: boolean };
	let sources = $state.raw<Record<string, Source | null>>({});
	const requests = new Map<string, Promise<Source>>();
	let limit = $state(24);
	const sample = $derived(refs.slice(0, limit));
	let panel: HTMLElement;
	$effect(() => {
		void refs;
		limit = 24;
		panel.scrollTop = 0;
	});
	/** @param {HTMLElement} node Sentinelle après la dernière ligne. @returns {object} Libère l'observateur. */
	function more(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0].isIntersecting) limit += 24;
			},
			{ rootMargin: '500px' }
		);
		observer.observe(node);
		return { destroy: () => observer.disconnect() };
	}
	/** @param {Edition} e Édition choisie. @returns {void} Ignore les réponses des lignes retirées. */
	function load(e: Edition) {
		const task = previewEdition(e).then((resource) => ({
			lines: new Map(resource.verses.map((v) => [v.sura + ':' + v.aya, v])),
			notes: resource.verses.some((v) => !!v.footnotes?.trim())
		}));
		requests.set(e.key, task);
		task
			.catch(() => null)
			.then((source) => {
				if (requests.get(e.key) === task) sources = { ...sources, [e.key]: source };
			});
	}
	$effect(() => {
		if (values) return;
		const keys = new Set(editions.map((e) => e.key));
		for (const key of requests.keys())
			if (!keys.has(key)) {
				requests.delete(key);
				const copy = { ...untrack(() => sources) };
				delete copy[key];
				sources = copy;
			}
		for (const e of editions) if (!requests.has(e.key)) load(e);
	});
	/** @param {number} s Sourate. @returns {string} Plage ou références distinctes de la sourate. */
	function range(s: number) {
		const numbers = refs
			.filter((ref) => ref.startsWith(s + ':'))
			.map((ref) => Number(ref.split(':')[1]));
		return numbers.length > 1 && numbers.every((n, i) => n === numbers[0] + i)
			? numbers[0] + ' – ' + numbers.at(-1)
			: new Intl.ListFormat($locale).format(numbers.map(String));
	}
	/** @param {string} ref Référence canonique. @returns {Promise<string>} Texte arabe local. */
	async function arabic(ref: string) {
		const [s, v] = ref.split(':').map(Number);
		return (await Quran.getVerse(s, v))?.words.map((w) => w.arabic).join(' ') ?? '';
	}
</script>

<aside class="right" bind:this={panel}>
	<div class="phead"><Icon name="BookOpen" /><strong>{$l.preview()}</strong></div>
	{#snippet hero(s: number)}
		<div class="hero">
			<div>
				<strong>{Quran.surahs[s - 1]?.name ?? s}</strong><small
					>{$l.verses()} <b dir="ltr">{range(s)}</b></small
				>
			</div>
			<span class="surahs-font" dir="ltr">{String(s).padStart(3, '0')}</span>
		</div>
	{/snippet}
	{#if refs.length}{@render hero(Number(refs[0].split(':')[0]))}{/if}
	<div class="edition-options">
		{#each editions as e (e.key)}
			{@const data = sources[e.key]}
			<section>
				<div class="edition-title">
					<h2 dir="auto">{e.author}</h2>
					{#if e.comments || e.version || e.source || (e.title && e.title !== e.author)}
						<div class="info">
							<button
								aria-label={$l.more()}
								type="button"
								onclick={(ev) => ev.currentTarget.focus()}>ⓘ</button
							>
							<div role="tooltip">
								<strong>{e.title} {e.version}</strong>
								<p dir="auto">{e.comments}</p>
								<p dir="auto">{e.source}</p>
							</div>
						</div>
					{/if}
				</div>
				<div class="by">
					<img src={translationCatalog.getTranslationMetadata(e.language).flag} alt="" />{languages[
						e.language
					] ?? e.language}
					{e.provider ?? $l.mine()}
				</div>
				{#if !speech && data?.notes}<label class="note-option"
						><input type="checkbox" bind:checked={include[e.key]} />{$l.includeNotes()}</label
					>{/if}
				{#if !values && !data}
					{#if data === null}<button
							onclick={() => {
								const copy = { ...sources };
								delete copy[e.key];
								sources = copy;
								load(e);
							}}>{$l.failed()} {$LL.common.retry()}</button
						>
					{:else}<small>{$LL.common.loading()}</small>{/if}
				{/if}
			</section>
		{/each}
	</div>
	{#if !refs.length}<p>{$l.emptyProject()}</p>{/if}
	{#each sample as ref, i (ref)}
		{@const s = Number(ref.split(':')[0])}
		{#if i && s !== Number(sample[i - 1].split(':')[0])}{@render hero(s)}{/if}
		<div class="verse">
			<div>
				<span dir="ltr">{ref}</span>
				<div lang="ar" dir="rtl">{#await arabic(ref) then text}{text}{:catch}—{/await}</div>
			</div>
			{#each editions as e (e.key)}
				{@const line = sources[e.key]?.lines.get(ref)}
				{#if line || values}
					{#if editions.length > 1}<b dir="auto">{e.author}</b>{/if}
					<p dir="auto">
						{line
							? annotatedVerse(line, !speech && !!include[e.key]).text
							: (values?.[ref] ?? $l.manual())}
					</p>
					{#if !speech && line?.footnotes && include[e.key]}{#each annotatedVerse(line, true).notes as note}<small
								dir="auto">{note.text}</small
							>{/each}{/if}
				{/if}
			{/each}
		</div>
	{/each}
	{#if limit < refs.length}{#key limit}<div use:more></div>{/key}{/if}
</aside>
