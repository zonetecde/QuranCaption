<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { fetchCommunitySplits } from '$lib/services/translations/communitySplits';
	import { annotatedVerse, type EditionNotes } from '$lib/services/translations/footnotes';
	import { tick, onDestroy } from 'svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import { setupMobileModalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import {
		editionText,
		library,
		syncLibrary,
		translationCatalog
	} from '$lib/services/translations/translationCatalog.svelte';
	import { languageOrder, type Verses } from '$lib/services/translations/editionImport';
	import type { Edition } from '$lib/classes/translations/Edition';
	import ModalManager from '$lib/components/modals/ModalManager';
	import toast from 'svelte-5-french-toast';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { labels as l } from './labels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import Preview from './Preview.svelte';
	import Personal from './Personal.svelte';
	import Request from './Request.svelte';
	import './catalog.css';
	import { labels as desk } from '../labels';
	import { reviewAfterTrim, type Navigation } from '../navigation.svelte';
	let community = $state(true);
	let { close, nav }: { close: () => void; nav?: Navigation } = $props();
	const project = globalState.currentProject!,
		translations = project.content.projectTranslation;
	const speech = project.kind === 'speech';
	const mobile = $derived(display.width < 1100);
	let sheet: HTMLElement;
	$effect(() => {
		if (isAndroid && mobile) return setupMobileModalSheet(sheet, close);
	});
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	import { workspaceWidths } from '$lib/constants/projectEditor';
	import Divider from '../../../ResizableDivider.svelte';
	import CollapsedPanel from '../../../CollapsedPanel.svelte';
	let hidePreview = $state(false);
	const maxPreview = $derived(Math.max(320, display.width - grid.left - 400));
	const previewWidth = $derived(
		Math.min(
			maxPreview,
			Math.max(320, layout.catalogPreview || Math.round((display.width - grid.left) * 0.4375))
		)
	);
	let trigger: HTMLElement | undefined;
	const opener = document.activeElement;
	onDestroy(() => {
		if (opener instanceof HTMLElement)
			void tick().then(() => opener.focus({ preventScroll: true }));
	});

	const refs = $derived(translations.projectRefs(project));
	const groups = $derived(translationCatalog.availableTranslations);
	const codes = $derived(
		Object.fromEntries(
			Object.entries(groups).map(([name, g]) => [name, g.translations[0]?.languageCode ?? ''])
		)
	);
	const order = $derived(languageOrder(Object.keys(groups), navigator.language, $locale, codes));
	const filters = ['all', 'recent', 'installed', 'mine'] as const;
	const icons = ['BookOpen', 'RotateCcwClock', 'CircleCheck', 'Inbox'];
	type Page = 'list' | 'blank' | 'json' | 'request';
	let page = $state<Page>('list'),
		detail = $state(false),
		queue = $state(false),
		query = $state(''),
		language = $state(''),
		focus = $state(''),
		busy = $state(false),
		error = $state('');
	let selected = $state<Edition[]>([]),
		expanded = $state<Record<string, boolean>>({}),
		filter = $state<(typeof filters)[number]>(navigator.onLine === false ? 'installed' : 'all');
	const splitsInFooter = $derived(isAndroid && mobile && !speech);
	const controller = new AbortController();
	onDestroy(() => controller.abort());
	let recent = $state<string[]>([]);
	try {
		const saved = JSON.parse(localStorage.getItem('qc-v4-recent-editions') ?? '[]');
		if (Array.isArray(saved)) recent = [...new Set(saved)];
	} catch {
		/* Stockage privé désactivé. */
	}
	/** @param {string} value Libellé. @returns {string} Recherche sans diacritiques. */
	function norm(value: string) {
		return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
	}
	/** @param {Edition} e Édition. @returns {boolean} Disponible localement. */
	function installed(e: Edition) {
		return e.personal === 'local' || !!library.installed[e.key]?.item;
	}
	/** @param {string} language Langue cible. @param {string} [except] Sélection courante. @returns {boolean} Doublon Speech. */
	function blocked(language: string, except?: string) {
		return (
			speech &&
			[...translations.addedTranslationEditions, ...selected.filter((e) => e.key !== except)].some(
				(a) => translations.getLanguageKey(a.language) === translations.getLanguageKey(language)
			)
		);
	}
	/** @param {Edition} e Édition proposée. @returns {boolean} Présence dans le projet. */
	function used(e: Edition) {
		return translations.addedTranslationEditions.some((a) =>
			speech ? a.quranEdition?.key === e.key : a.name === e.name
		);
	}
	/** @param {string} code Code ISO. @returns {string} Nom natif. */
	function native(code: string) {
		try {
			return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? '';
		} catch {
			return '';
		}
	}
	const matches = $derived(
		order.ordered
			.map((name) => ({
				name,
				items: groups[name].translations.filter(
					(e) =>
						(filter === 'all' ||
							(filter === 'recent'
								? recent.includes(e.key)
								: filter === 'mine'
									? e.personal === 'local'
									: installed(e))) &&
						(!query ||
							norm(
								[
									e.language,
									order.display[name],
									e.languageCode,
									native(e.languageCode ?? ''),
									e.title,
									e.author,
									e.provider
								].join(' ')
							).includes(norm(query)))
				)
			}))
			.filter((g) => g.items.length)
	);
	const visible = $derived(matches.filter((g) => !language || language === g.name));
	const items = $derived(visible.flatMap((g) => g.items));
	const sections = $derived.by(() => {
		if (filter !== 'all' || language || query || !recent.length) return visible;
		const byKey = new Map(items.map((e) => [e.key, e]));
		const latest = recent.flatMap((key) => byKey.get(key) ?? []).slice(0, 3);
		return latest.length ? [{ name: '', items: latest }, ...visible] : visible;
	});
	let include = $state<Record<string, boolean>>({});
	const inspected = $derived(items.find((e) => e.name === focus));
	const current = $derived(inspected ?? selected[0] ?? items[0]);
	const previews = $derived(
		inspected && !selected.some((e) => e.key === inspected.key)
			? [...selected, inspected]
			: selected.length
				? selected
				: current && installed(current)
					? [current]
					: []
	);
	$effect(() => {
		if (detail && (!mobile || !current)) detail = false;
	});
	const needs = $derived(selected.some((e) => !installed(e)));
	/** @param {Edition} e Édition. @returns {void} Sélection indépendante des filtres. */
	function toggle(e: Edition) {
		if (busy || blocked(e.language, e.key)) return;
		selected = selected.some((a) => a.name === e.name)
			? selected.filter((a) => a.name !== e.name)
			: [...selected, e];
		focus = selected.some((a) => a.name === e.name) ? e.name : '';
	}
	/** @returns {void} Dépile la vue active. */
	function back() {
		if (busy) {
			close();
			return;
		}
		if (queue) queue = false;
		else if (detail) detail = false;
		else if (page !== 'list') {
			page = 'list';
			error = '';
		} else close();
		void tick().then(() => trigger?.focus({ preventScroll: true }));
	}
	/** @param {Edition} e Édition. @returns {Promise<void>} Télécharge sans changer le montage. */
	async function install(e: Edition) {
		try {
			await editionText(e);
		} catch {
			if (!controller.signal.aborted) toast.error($l.failed());
		}
	}
	/** @param {Edition[]} choices Sélection. @param {Verses} [values] Texte privé. @returns {Promise<void>} Prépare les éditions avant une commande commune. */
	async function add(choices: Edition[], values?: Verses) {
		if (busy || !choices.length) return;
		const { signal } = controller,
			currentTask = projectTask(project);
		const notes: Record<string, EditionNotes> = {};
		const texts: Record<string, Verses> = {},
			editions: Edition[] = [];
		busy = true;
		error = '';
		try {
			for (const choice of choices) {
				if (
					used(choice) &&
					!(await ModalManager.confirmModal(
						$LL.translations.translationAdded({ author: choice.author })
					))
				)
					continue;
				if (signal.aborted || !currentTask()) return;
				const e = { ...choice };
				const source: Verses = {};
				if (!values) {
					const resource = await editionText(e);
					if (signal.aborted || !currentTask()) return;
					Object.assign(e, translationCatalog.getEdition(e.key) ?? e);
					e.includeNotes = !speech && !!include[e.key];
					const relevant = new Set(refs);
					for (const row of resource.verses) {
						const ref = row.sura + ':' + row.aya;
						if (!relevant.has(ref)) continue;
						const entry = annotatedVerse(row, e.includeNotes);
						source[ref] = entry.text;
						if (entry.notes.length) (notes[e.name] ??= {})[ref] = entry.notes;
					}
				}
				texts[e.name] = values
					? Object.fromEntries(refs.filter((k) => values[k]).map((k) => [k, values[k]]))
					: source;
				editions.push(e);
			}
			if (!editions.length || signal.aborted || !currentTask()) return;
			const lock = translationLock(
				project,
				editions.map((e) => (speech ? translations.getLanguageKey(e.language) : e.name))
			);
			if (lock) {
				error = lock;
				return;
			}
			const added = speech
				? await translations.addLanguages(project, editions, texts, signal)
				: await translations.addEditions(project, editions, texts, true, false, signal, notes);
			if (!added.length) throw Error();
			if (community && !speech && !signal.aborted) {
				let filled = 0;
				for (const edition of added) {
					if (signal.aborted) break;
					try {
						filled += await fetchCommunitySplits(project, edition);
					} catch {
						if (!signal.aborted) toast.error($LL.editor.failedToFetchTranslations());
						break;
					}
				}
				if (filled && !signal.aborted) {
					if (nav) reviewAfterTrim(project, added[0], nav);
					toast.success($desk.filled() + ' · ' + filled);
				}
			}
			for (const e of added)
				if (e.provider)
					AnalyticsService.trackTranslationAdded(
						e.provider === 'QuranEnc.com' ? 'quranenc' : 'quran_caption',
						e.language,
						e.key
					);
			try {
				localStorage.setItem(
					'qc-v4-recent-editions',
					JSON.stringify(
						[
							...new Set([
								...added.filter((e) => e.provider || e.personal === 'local').map((e) => e.key),
								...recent
							])
						].slice(0, 20)
					)
				);
			} catch {
				/* Facultatif. */
			}
			if (!signal.aborted) {
				toast.success(added.map((e) => e.author).join(' '));
				close();
			}
		} catch {
			if (!signal.aborted) error = $LL.translations.failedToAddTranslations();
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && !busy) {
			e.preventDefault();
			back();
		}
	}}
/>
{#snippet actions()}
	<div class="tools">
		{#each ['blank', 'json', 'request'] as key, i}
			<button
				disabled={busy}
				onclick={(event) => {
					trigger = event.currentTarget;
					page = key as Page;
					error = '';
					queue = false;
				}}
				><Icon name={['FilePenLine', 'FileBraces', 'MessageSquarePlus'][i]} />{key === 'blank'
					? mobile
						? $l.short()
						: $l.blank()
					: key === 'json'
						? $l.json()
						: $l.request()}</button
			>
		{/each}
	</div>
{/snippet}
{#snippet flag(name: string)}<img
		src={groups[name]?.flag ?? '/ui/flags/language.svg'}
		alt=""
	/>{/snippet}
{#snippet preview()}{#if previews.length}<Preview
			{speech}
			editions={previews}
			{refs}
			languages={order.display}
			bind:include
		/>{/if}{/snippet}
<div
	class="edition-page"
	class:mobile
	style:height={mobile && display.visibleHeight ? 'var(--visible-height)' : undefined}
	use:androidBackButton={back}
>
	<section class="sheet" bind:this={sheet}>
		<header>
			{#if page !== 'list' || detail}<button onclick={back} aria-label={$l.back()}
					><Icon name="ArrowLeft" /></button
				>{:else}<span><Icon name="Languages" size={21} /></span>{/if}
			<h1>{detail ? $l.preview() : page === 'list' ? $l.add() : $l[page]()}</h1>
			{#if page === 'list' && !mobile && !detail}{@render actions()}{/if}
			<button aria-label={$LL.common.close()} onclick={close}><Icon name="X" /></button>
		</header>
		{#if error}<div class="notice" role="alert">{error}</div>{/if}
		<div
			style:--start={grid.left + 'px'}
			style:--end={hidePreview ? '32px' : previewWidth + 'px'}
			class="catalog"
			class:empty={!previews.length}
			hidden={page !== 'list' || detail}
		>
			{#if !mobile}<aside class="rail">
					<h3><Icon name="Library" />{$l.library()}</h3>
					{#each filters as id, i}<button
							class:active={filter === id}
							onclick={() => {
								filter = id;
								language = '';
							}}><Icon name={icons[i]} />{$l[id]()}</button
						>{/each}
					{#if matches.length}<h4>{$l.languages()}</h4>
						<button class:active={!language} onclick={() => (language = '')}
							><Icon name="Globe" />{$l.every()}</button
						>
						{#each matches as g}<button
								class:active={language === g.name}
								onclick={() => {
									language = g.name;
									expanded[g.name] = true;
								}}
								>{@render flag(g.name)}<span>{order.display[g.name]}</span><small
									>{g.items.length}</small
								></button
							>{/each}
					{/if}
				</aside>{/if}
			<main>
				<div class="search">
					<label
						><Icon name="Search" size={17} /><input
							type="search"
							placeholder={$l.search()}
							bind:value={query}
							oninput={() => (language = '')}
						/></label
					>
					{#if mobile}<Select
							label={$l.library()}
							bind:value={filter}
							options={filters.map((value) => ({ value, label: $l[value]() }))}
						/>{/if}
				</div>
				{#if mobile}{@render actions()}{/if}
				<div class="rows">
					{#each sections as g, i (g.name)}
						{@const open =
							expanded[g.name] ??
							(order.priority.has(g.name) ||
								!!query ||
								!!language ||
								filter !== 'all' ||
								i === 0 ||
								g === visible[0])}
						{#if i && order.priority.has(sections[i - 1].name) && !order.priority.has(g.name) && !query}<h4
							>
								{$l.other()}
							</h4>{/if}
						<div class="group">
							<button class="lang" aria-expanded={open} onclick={() => (expanded[g.name] = !open)}
								>{#if g.name}{@render flag(g.name)}{order.display[g.name]}{:else}<Icon
										name="RotateCcwClock"
									/>{$l.recent()}{/if}<b>{g.items.length}</b>
								<Icon name={open ? 'ChevronUp' : 'ChevronDown'} /></button
							>
							{#if open}{#each g.items as e (e.key)}
									{@const checked = selected.some((s) => s.name === e.name)}
									<div class="entry" class:viewed={!mobile && current?.key === e.key} class:checked>
										<button
											class="pick"
											aria-pressed={checked}
											disabled={busy || blocked(e.language, e.key)}
											onclick={() => toggle(e)}
										>
											<span class="box"
												>{#if checked || used(e)}<Icon name="Check" size={13} />{/if}</span
											>
											<span
												><strong dir="auto">{e.author || e.title}</strong><small
													>{e.provider ?? $l.mine()}
													{#if !g.name}{@render flag(e.language)}{order.display[e.language]}
													{:else if recent.includes(e.key)}
														<Icon name="RotateCcwClock" size={11} />{$l.recent()}{/if}</small
												>{#if blocked(e.language, e.key)}<small class="language-used"
														>{$l.languageUsed()}</small
													>{/if}</span
											></button
										>
										{#if used(e)}<small>{$l.added()}</small>{:else if installed(e)}<small
												class="ok"
												title={$l.installed()}
												><Icon name="CircleCheck" size={13} />{mobile ? '' : $l.installed()}</small
											>{:else}<button
												class="install"
												disabled={library.progress[e.key] !== undefined}
												onclick={() => install(e)}
												><Icon name="Download" size={13} />{library.progress[e.key] !== undefined
													? library.progress[e.key] + '%'
													: $l.install()}</button
											>{/if}
										<button
											class="eye"
											aria-label={$l.preview() + ' · ' + e.author}
											onclick={(event) => {
												trigger = event.currentTarget;
												focus = e.name;
												detail = mobile;
											}}><Icon name="Eye" /></button
										>
									</div>
								{/each}{/if}
						</div>
					{:else}
						<div class="nothing">
							{#if filter === 'mine'}{query ? $l.none() : $l.emptyMine()}<button
									onclick={() => (page = 'json')}><Icon name="FileBraces" />{$l.json()}</button
								>
							{:else if filter === 'recent'}{query ? $l.none() : $l.emptyRecent()}
							{:else if filter === 'installed'}{query ? $l.none() : $l.emptyInstalled()}
							{:else if library.syncing}{$LL.common.loading()}
							{:else}{$l.none()}
								{#if query.trim()}<button onclick={() => (page = 'request')}>{$l.request()}</button
									>{/if}
								{#if library.failures.enc || library.failures.qc}<button
										onclick={() => syncLibrary(true).catch(() => (error = $l.failed()))}
										>{$LL.common.retry()}</button
									>{/if}
							{/if}
						</div>
					{/each}
				</div>
			</main>
			{#if !mobile && !detail && page === 'list' && hidePreview}
				<div class="col-start-4 flex min-h-0">
					<CollapsedPanel
						right
						icon="visibility"
						label={$l.preview()}
						onclick={() => (hidePreview = false)}
					/>
				</div>
			{:else if !mobile && !detail && page === 'list'}
				<Divider
					orientation="vertical"
					onMinimize={() => (hidePreview = true)}
					reverse
					min={320}
					max={maxPreview}
					displayedValue={previewWidth}
					bind:value={layout.catalogPreview}
				/>
				{#if previews.length}{@render preview()}{:else}<div class="right nothing">
						<Icon name="Eye" size={22} />
						<p class="text-center">{$l.emptyPreview()}</p>
					</div>{/if}
			{/if}
		</div>
		{#if page === 'list'}
			{#if detail}{@render preview()}{/if}
			{#if queue}<div class="queue">
					{#each selected as e}<button onclick={() => toggle(e)}>{e.author}<Icon name="X" /></button
						>{/each}<button onclick={() => (queue = false)}>{$LL.common.close()}</button>
				</div>{/if}
			{#snippet communityOption()}
				{#if !speech && !detail && (!selected.length || selected.some((e) => !e.personal))}
					<div class="community-splits">
						<label class="note-option">
							<input type="checkbox" bind:checked={community} disabled={busy} />
							{$desk.useCommunity()}</label
						>
						<div class="info">
							<button
								type="button"
								aria-label={$l.more()}
								aria-describedby="split-help"
								onclick={(event) => event.currentTarget.focus()}>ⓘ</button
							>
							<span id="split-help" role="tooltip">{$desk.shareSplits()}</span>
						</div>
					</div>
				{/if}
			{/snippet}
			{#if mobile && !splitsInFooter}{@render communityOption()}{/if}
			<footer>
				{#if detail && current}<button
						class="primary"
						disabled={busy || blocked(current.language, current.key)}
						onclick={() => toggle(current)}
						>{selected.some((e) => e.name === current.name) ? '✓' : '+'} {current.author}</button
					>
				{:else}
					{#if !splitsInFooter || selected.length}
						<div class="summary">
							{#if selected.length}<button onclick={() => (queue = !queue)}
									>{selected.length} {$l.selected()} <Icon name="ChevronUp" /></button
								>{#if !mobile}{#each selected.slice(0, 2) as e}<button
											class="chip"
											onclick={() => toggle(e)}
											>{@render flag(e.language)}{e.author}<Icon name="X" /></button
										>{/each}{/if}
							{:else}<Icon name="ListChecks" />{$l.choose()}{/if}
						</div>
					{/if}
					{#if splitsInFooter || !mobile}
						{@render communityOption()}
					{/if}
					{#if !mobile}
						<button onclick={close}>{$LL.common.cancel()}</button>
					{/if}
					<button class="primary" disabled={!selected.length || busy} onclick={() => add(selected)}
						><Icon name={needs ? 'Download' : 'Plus'} />{busy
							? $LL.common.loading()
							: needs
								? $l.both()
								: mobile
									? $LL.translations.add()
									: $l.add()}{selected.length > 1 ? ' (' + selected.length + ')' : ''}</button
					>
				{/if}
			</footer>
		{:else if page === 'request'}<Request
				initial={query}
				language={language || order.device || ''}
				{close}
			/>
		{:else}<Personal
				{blocked}
				languageKey={translations.getLanguageKey}
				json={page === 'json'}
				{refs}
				{busy}
				{order}
				{codes}
				{add}
				initial={language || order.device || order.ordered[0]}
				{back}
				installed={(e) => {
					page = 'list';
					filter = 'mine';
					query = '';
					language = '';
					focus = e.key;
				}}
			/>
		{/if}
	</section>
</div>
