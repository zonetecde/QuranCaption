<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import EmptySearch from '../../EmptySearch.svelte';
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { labels, statuses } from '../labels';
	import { clock } from '../../subtitlesEditor/desk';
	import type { Navigation, Criterion } from '../navigation.svelte';
	import Passages from '../Passages.svelte';
	import StyleInfo from '../../styleEditor/StyleInfo.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { display } from '$lib/runes/display.svelte';
	const compact = $derived(display.compact);
	import { onDestroy } from 'svelte';

	let { nav, go, close }: { nav: Navigation; go: (id: number) => void; close: () => void } =
		$props();
	let advanced = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	const editor = $derived(nav.editor);
	const visibleStatuses = $derived(nav.statuses.filter((status) => status !== 'undefined'));
	const criteria = $derived<Criterion[]>(
		nav.speech ? ['manual'] : ['manual', 'split', 'partial', 'gap', 'duplicate', 'issues']
	);
	const hasEditions = $derived(nav.scope.length > 0);
	const filtered = $derived(hasEditions && (!nav.all || !!nav.edition));
	const done = $derived(nav.rows.filter(nav.isComplete).length);
	onDestroy(() => clearTimeout(timer));
</script>

<div class="list">
	<header>
		<div class="heading flex items-center gap-2 font-semibold">
			<span class="text-accent-primary"><Icon name="Subtitles" /></span
			>{$LL.editor.subtitles()}<small title={$LL.common.shownResults()}
				>{nav.filtered.length}{#if nav.filtered.length !== nav.rows.length}
					/ {nav.rows.length}{/if}</small
			>{#if compact}<button class="ms-auto" aria-label={$LL.common.close()} onclick={close}
					><Icon name="X" size={15} /></button
				>{/if}
		</div>
		{#if hasEditions}<div class="mt-2 flex justify-between text-xs text-secondary">
				{$labels.progress()}<b class="text-accent-primary" dir="ltr">{done} / {nav.rows.length}</b>
			</div>
			<progress value={done} max={nav.rows.length || 1}></progress>{/if}
		<div class="search">
			<Icon name="Search" size={16} /><input
				type="search"
				aria-label={$LL.editor.searchTranslationsLabel()}
				placeholder={$labels.search()}
				bind:value={editor.searchQuery}
				oninput={() => {
					nav.pinned = null;
					clearTimeout(timer);
					timer = setTimeout(nav.sync, 250);
				}}
			/>
			{#if hasEditions}<button
					aria-label={$LL.editor.translationFilters()}
					aria-expanded={advanced}
					class:chosen={advanced || filtered}
					onclick={() => (advanced = !advanced)}><Icon name="SlidersHorizontal" size={15} /></button
				>{/if}
		</div>
		{#if hasEditions}<div use:choiceKeys data-sheet-tabs class="flex gap-1 flex-wrap">
				<button
					class:chosen={nav.all && !nav.edition}
					aria-pressed={nav.all && !nav.edition}
					onclick={() => {
						nav.edition = '';
						nav.filter();
						advanced = false;
					}}>{$LL.common.all()}</button
				>
				<button
					class:chosen={nav.reviewing}
					aria-pressed={nav.reviewing}
					onclick={() => nav.filter(nav.pending)}
					><i></i>{$LL.editor.toReview()} {nav.unfinished.size}</button
				>
				{#if !nav.speech}
					<StyleInfo description={$labels.issuesHint()} icon="">
						{#snippet children(id)}
							<button
								class:chosen={nav.checking}
								class:alert={!nav.checking && nav.problems.size > 0}
								aria-pressed={nav.checking}
								aria-describedby={id}
								aria-label={$labels.issues()}
								onclick={() => nav.filter(nav.statuses, 'issues')}
							>
								<span class="material-icons-outlined text-sm! leading-none!" aria-hidden="true"
									>warning_amber</span
								>
								<bdi>{nav.problems.size}</bdi>
							</button>
						{/snippet}
					</StyleInfo>
				{/if}
			</div>
			{#if nav.edition || (!nav.all && !nav.reviewing)}<button
					class="text-xs text-accent-primary max-w-full"
					onclick={() => (advanced = !advanced)}
					><span class="truncate"
						>{[
							nav.edition ? nav.scope[0].language + ' ' + (nav.scope[0].author || nav.edition) : '',
							nav.criterion
								? nav.criterion === 'partial'
									? $LL.editor.showPartialVerses()
									: $labels[nav.criterion]()
								: '',
							editor.onlyShowOverlappingSubtitles ? $labels.arabicOverlap() : '',
							...visibleStatuses
								.filter((s) => editor.filters[s] && !nav.all && !nav.checking && !nav.criterion)
								.map((s) => $statuses[s])
						]
							.filter(Boolean)
							.join(' ')}</span
					></button
				>{/if}
		{/if}
	</header>
	{#if hasEditions && advanced}
		<div class="advanced">
			<div class="relative mb-2">
				<Select
					label={$labels.choose()}
					class="w-full"
					value={nav.edition}
					onChange={(value) => {
						nav.edition = value;
						nav.pinned = null;
					}}
					options={[
						{ value: '', label: $labels.all() },
						...nav.visible.map((e) => ({
							value: e.name,
							label: e.language + ' ' + (e.author || e.name)
						}))
					]}
				/>
			</div>
			<div class="relative mb-2">
				<Select
					label={$LL.editor.translationFilters()}
					class="w-full"
					bind:value={nav.preset}
					options={[
						{ value: '', label: $LL.common.all() },
						...(nav.preset === 'custom'
							? [{ value: 'custom', disabled: true, label: $LL.editor.translationFilters() }]
							: []),
						{ value: 'review', label: $LL.editor.toReview() },
						...(!nav.speech ? [{ value: 'ai', label: $LL.editor.showAiFetched() }] : []),
						...criteria.flatMap((kind) =>
							kind
								? [
										{
											value: kind,
											label: kind === 'partial' ? $LL.editor.showPartialVerses() : $labels[kind]()
										}
									]
								: []
						)
					]}
				/>
			</div>
			{#if !nav.speech}<div class="flex items-center gap-1.5">
					<label
						><input
							type="checkbox"
							checked={editor.onlyShowOverlappingSubtitles}
							onchange={(event) => {
								editor.onlyShowOverlappingSubtitles = event.currentTarget.checked;
								nav.sync();
							}}
						/>{$labels.arabicOverlap()}</label
					><StyleInfo description={$labels.arabicOverlapHint()} />
				</div>{/if}
			{#each visibleStatuses as s (s)}<label
					><input
						type="checkbox"
						checked={editor.filters[s]}
						onchange={(e) => {
							editor.filters[s] = e.currentTarget.checked;
							if (editor.rangeFilter === 'partial') editor.rangeFilter = '';
							nav.sync();
						}}
					/>{$statuses[s]}<span class="ms-auto text-secondary"
						>{nav.rows.filter(({ clip }) =>
							nav.scope.some((e) => {
								const t = clip.translations[e.name];
								return t && nav.status(clip, e) === s;
							})
						).length}</span
					></label
				>{/each}
			<button class="chosen" onclick={() => (advanced = false)}>{$LL.common.close()}</button>
		</div>
	{/if}
	{#if !nav.filtered.length && (editor.searchQuery.trim() || filtered)}
		<EmptySearch
			filters
			clear={() => {
				nav.edition = '';
				editor.searchQuery = '';
				nav.filter();
				advanced = false;
			}}
		/>{/if}
	<Passages {nav} list
		>{#snippet children(row)}
			{@const issues = nav.problems.get(row.clip.id)}
			<button
				class="entry"
				aria-pressed={row.clip.id === nav.current?.clip.id}
				class:chosen={row.clip.id === nav.current?.clip.id}
				onclick={() => go(row.clip.id)}
			>
				<span class="flex w-full items-center gap-1 text-xs"
					><b dir="ltr"
						>{row.reference}{row.group.size > 1 ? ' ' + row.position + '/' + row.group.size : ''}</b
					>
					{#if nav.unfinished.has(row.clip.id)}<i title={$LL.editor.toReview()}></i>{/if}
					{#if issues}
						{@const reasons = new Set([...issues.values()].flatMap((kinds) => [...kinds.values()]))}
						{@const hint = [...reasons]
							.map((kind) => (kind === 'ai error' ? $LL.editor.aiError() : $labels[kind]()))
							.join('\n')}
						<StyleInfo description={hint} icon="">
							<span class="alert material-icons-outlined text-sm! leading-none!" aria-hidden="true"
								>warning_amber</span
							>
						</StyleInfo>
						{#if compact}<span class="alert text-start">{hint}</span>{/if}
					{/if}
					<span class="ms-auto shrink-0 text-[11px] tabular-nums" dir="ltr"
						>{clock(row.clip.startTime)} – {clock(row.clip.endTime)}</span
					></span
				>
				<span
					dir="auto"
					class:arabic={!nav.speech}
					class="block text-start w-full truncate text-primary"
					class:text-xl={!nav.speech}
					>{(row.clip instanceof SubtitleClip && hafsSmartWords('Hafs', row.clip)?.join(' ')) ||
						row.clip.text}</span
				>
			</button>
		{/snippet}</Passages
	>
	{#if hasEditions}<footer>
			<button
				class="chosen w-full"
				disabled={!nav.unfinished.size}
				onclick={() => {
					nav.review();
					close();
				}}><Icon name="ListChecks" />{$labels.review()}</button
			>
		</footer>{/if}
</div>

<style>
	.list {
		height: 100%;
		display: flex;
		flex-direction: column;
		background: var(--bg-secondary);
		color: var(--text-primary);
		font-size: 13px;
	}
	header,
	footer,
	.advanced {
		padding: 10px var(--panel-pad, 14px);
		border-bottom: 1px solid var(--border-color);
	}
	header {
		padding-top: 0;
	}
	.heading {
		height: 52px;
		font-size: 15px;
		letter-spacing: -0.35px;
	}
	footer {
		border-top: 1px solid var(--border-color);
	}
	small {
		padding: 1px 6px;
		background: var(--bg-accent);
		color: var(--text-thirdly);
		font-size: 12px;
		border-radius: 5px;
	}
	button,
	label,
	.search {
		display: flex;
		align-items: center;
		gap: 7px;
		min-height: 30px;
	}
	button {
		color: var(--text-secondary);
		padding: 4px 8px;
		cursor: pointer;
		border-radius: 6px;
		transition: background 0.15s;
	}
	button:enabled:hover:not(.chosen) {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.5;
	}
	.alert {
		color: var(--danger-color);
	}
	.chosen {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 13%, transparent);
	}
	progress {
		appearance: none;
		display: block;
		width: 100%;
		height: 4px;
		margin: 8px 0 10px;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
		border-radius: 6px;
	}
	progress::-webkit-progress-value {
		background: var(--accent-primary);
		border-radius: 6px;
	}
	.search {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 7px;
		padding: 3px 6px;
		padding-inline-start: 10px;
		margin-bottom: 8px;
		color: var(--text-secondary);
		width: 100%;
	}

	.search:last-child {
		margin-bottom: 0;
	}
	.search:focus-within {
		border-color: var(--accent-primary);
	}
	input[type='search'] {
		background: transparent;
		border: 0;
		color: var(--text-primary);
		height: 30px;
		font-size: 13px;
		min-width: 0;
		flex: 1;
		outline: none;
	}
	.advanced {
		overflow-x: hidden;
		overflow-y: auto;
		overflow-wrap: anywhere;
		max-height: 48%;
		background: var(--bg-secondary);
	}
	.entry {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 4px;
		padding: 10px 14px;
		border-radius: 0;
		border-bottom: 1px solid var(--border-color);
		min-height: 76px;
	}
	.entry.chosen {
		border-inline-start: 3px solid currentColor;
		padding-inline-start: 11px;
	}
	i {
		border-radius: 50%;
		background: var(--translation-warning);
		width: 6px;
		height: 6px;
	}
	@media (max-width: 1023px), (pointer: coarse) {
		button,
		label {
			min-height: 39px;
		}
	}
</style>
