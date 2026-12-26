<script lang="ts">
	import { tick } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { featureSearchLabels, formatKey, shortcutTitle } from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import type { Destination } from './catalogue';

	const t = $derived(featureSearchLabels($LL));
	const binding = $derived(globalState.settings?.shortcuts.EDITOR.FIND_FEATURE);
	const recentKey = 'qc-feature-search';
	let dialog = $state<HTMLDialogElement>();
	let input = $state<HTMLInputElement>();
	let visible = $state(false);
	let query = $state('');
	let active = $state(0);
	let recent = $state<string[]>([]);
	let search = $state.raw<typeof import('./navigate')>();
	const project = $derived(globalState.currentProject);
	const context = $derived(
		project?.projectEditorState.currentTab ??
			(globalState.currentPage === 'home' ? 'home' : 'batch')
	);
	const data = $derived(
		visible && search ? search.prepare($locale, display.compact, project?.kind === 'speech') : null
	);
	const results = $derived.by(() => {
		if (!data || !search) return [];
		if (query.trim()) return search.rank(query, data.entries, data.index, context);
		const ids = [...new Set([...recent, ...search.suggestions(context, project?.kind)])];
		return ids.flatMap((id) => data.entries.find((entry) => entry.id === id) ?? []).slice(0, 9);
	});

	$effect(() => {
		if (!desktopShortcuts || !binding) return;
		return ShortcutService.registerShortcut({
			key: binding,
			allowInInput: true,
			overlay: true,
			priority: 40,
			onKeyDown: open
		});
	});

	/** @returns {Promise<void>} Donne le focus avant le premier chargement du catalogue. */
	async function open() {
		if (visible) return;
		globalState.closeAllMenus();
		query = '';
		active = 0;
		try {
			const ids: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
			if (Array.isArray(ids)) recent = ids.filter((id) => typeof id === 'string').slice(0, 4);
		} catch {
			/* Stockage local indisponible. */
		}
		visible = true;
		await tick();
		dialog?.showModal();
		input?.focus();
		search ??= await import('./navigate');
	}

	/** @returns {void} Rend le focus à la fenêtre précédente. */
	function close() {
		dialog?.close();
		visible = false;
	}
	/** @param {Destination} item Résultat validé. @returns {Promise<void>} Mémorise uniquement la destination. */
	async function pick(item: Destination) {
		if (!search || search.requirement(item)) return;
		close();
		await tick();
		if (!(await search.reveal(item))) return;
		recent = [item.id, ...recent.filter((id) => id !== item.id)].slice(0, 4);
		try {
			localStorage.setItem(recentKey, JSON.stringify(recent));
		} catch {
			/* Historique en mémoire. */
		}
	}
	/** @param {KeyboardEvent} event Touche dans la palette. @returns {void} Isole les raccourcis de l’éditeur. */
	function keys(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.isComposing) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'Enter' && event.target === input) {
			event.preventDefault();
			if (results[active]) void pick(results[active]);
		} else if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			event.preventDefault();
			active = (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
			dialog?.querySelector('#feature-' + active)?.scrollIntoView({ block: 'nearest' });
		}
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (!desktopShortcuts && event.key === 'F1') {
			event.preventDefault();
			void open();
		}
	}}
/>
<button
	type="button"
	class="icon-button find"
	id="qc-find"
	aria-label={t.title()}
	title={shortcutTitle(t.title(), desktopShortcuts ? binding?.keys : undefined)}
	aria-haspopup="dialog"
	onclick={open}
>
	<span class="material-icons-outlined" aria-hidden="true">search</span>
	{#if desktopShortcuts && !display.compact && display.width >= 1350 && binding?.keys[0]}<kbd
			>{formatKey(binding.keys[0])}</kbd
		>{/if}
</button>
{#if visible}
	<dialog
		bind:this={dialog}
		aria-label={t.title()}
		use:androidBackButton={close}
		onkeydown={keys}
		oncancel={close}
		onclick={(event) => {
			event.stopPropagation();
			if (event.target === dialog) close();
		}}
	>
		<div class="box">
			<div class="line">
				<span class="material-icons-outlined" aria-hidden="true">search</span>
				<input
					bind:this={input}
					bind:value={query}
					oninput={() => {
						active = 0;
						const list = dialog?.querySelector('.list');
						if (list) list.scrollTop = 0;
					}}
					placeholder={display.compact ? t.title() : t.placeholder()}
					aria-label={t.title()}
					role="combobox"
					aria-expanded="true"
					aria-controls="feature-list"
					aria-autocomplete="list"
					aria-activedescendant={results[active] ? 'feature-' + active : undefined}
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					enterkeyhint="go"
					dir="auto"
				/>
				<button type="button" class="icon-button" aria-label={$LL.common.close()} onclick={close}
					><span class="material-icons-outlined">close</span></button
				>
			</div>
			<div class="list" id="feature-list" role="listbox" aria-label={t.title()}>
				{#each results as item, i (item.id)}
					{@const disabled = search?.requirement(item)}
					{#if !query.trim() && (i === 0 || (recent.includes(results[i - 1].id) && !recent.includes(item.id)))}
						<h3>{recent.includes(item.id) ? t.recent() : t.suggestions()}</h3>
					{/if}
					<button
						type="button"
						role="option"
						aria-selected={active === i}
						aria-disabled={!!disabled}
						tabindex="-1"
						id={'feature-' + i}
						data-destination={item.id}
						class="hit"
						onpointermove={(event) => {
							if (event.pointerType === 'mouse' && (event.movementX || event.movementY)) active = i;
						}}
						onclick={() => {
							active = i;
							void pick(item);
						}}
					>
						<span class="symbol material-icons-outlined" aria-hidden="true">{item.icon}</span>
						<span class="min-w-0 grow"
							><strong>{item.caption ?? item.title}</strong><small
								>{item.path.join($locale === 'ar' ? ' ‹ ' : ' › ')}</small
							>
							{#if disabled}<small class="reason">{disabled}</small>{/if}</span
						>
						{#if !disabled}
							<span class="mark material-icons-outlined" aria-hidden="true">
								{desktopShortcuts ? 'keyboard_return' : 'arrow_forward'}
							</span>
						{/if}
					</button>
				{:else}
					<p class="text-center p-8 text-secondary" role="status">
						{data ? t.empty() : $LL.common.loading()}
					</p>
				{/each}
			</div>
			{#if desktopShortcuts && !display.compact}
				<footer>
					<kbd>↑ ↓</kbd>{t.navigate()}<kbd>↵</kbd>{t.go()}<kbd>{formatKey('escape')}</kbd
					>{$LL.common.close()}
				</footer>
			{/if}
		</div>
	</dialog>
{/if}

<style>
	.find {
		width: auto;
		min-width: var(--control-height);
		padding-inline: 6px;
		gap: 4px;
		flex-shrink: 0;
	}
	.find span {
		color: var(--text-primary);
		font-size: 24px;
	}
	kbd {
		display: inline-flex;
		align-items: center;
		font: inherit;
		font-size: 11px;
		font-weight: 600;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 5px;
		padding: 1px 5px;
	}
	dialog {
		position: fixed;
		inset: 0;
		margin: 0 auto;
		width: min(648px, calc(100% - 24px));
		height: fit-content;
		max-width: none;
		max-height: none;
		top: calc(env(safe-area-inset-top) + min(11vh, 96px));
		padding: 0;
		color: var(--text-primary);
		background: var(--bg-secondary);
		border: 1px solid color-mix(in srgb, var(--text-secondary) 38%, transparent);
		outline: none;
		border-radius: 16px;
		box-shadow:
			0 24px 96px #0007,
			0 6px 24px #0003;
		overflow: hidden;
	}
	dialog::backdrop {
		background: #070b1459;
		backdrop-filter: blur(4px);
	}
	.box {
		max-height: min(
			610px,
			calc(
				var(--visible-height, 100dvh) - min(11vh, 96px) - 30px - env(safe-area-inset-top) -
					env(safe-area-inset-bottom)
			)
		);
		display: flex;
		flex-direction: column;
	}
	.line,
	footer,
	.hit {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.line {
		padding: 10px 16px 10px 20px;
		min-height: 66px;
		color: var(--accent-primary);
		border-bottom: 1px solid var(--border-color);
	}
	input {
		background: none;
		min-width: 0;
		flex: 1;
		font-size: 17px;
		border: none;
		padding: 6px 0;
		color: var(--text-primary);
		box-shadow: none !important;
		outline: none !important;
		caret-color: var(--accent-primary);
	}
	.list {
		min-height: 0;
		padding: 8px;
		overflow: auto;
		overscroll-behavior: contain;
		scroll-padding: 8px;
	}
	h3,
	footer,
	small {
		color: var(--text-secondary);
	}
	h3 {
		font-size: 12px;
		font-weight: 600;
		margin: 9px 14px;
	}
	.hit {
		width: 100%;
		padding: 10px 12px;
		text-align: start;
		border-radius: 10px;
		border: 1px solid transparent;
		cursor: pointer;
	}
	.hit[aria-selected='true'] {
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		border-color: color-mix(in srgb, var(--accent-primary) 35%, transparent);
	}
	.symbol {
		background: var(--bg-primary);
		color: var(--accent-primary);
		border-radius: 9px;
		display: grid;
		place-items: center;
		flex: none;
		width: 36px;
		height: 36px;
		font-size: 20px;
	}
	strong,
	small {
		display: block;
		overflow-wrap: anywhere;
		line-height: 1.4;
	}
	strong {
		font-size: 14px;
		font-weight: 600;
	}
	small {
		font-size: 12px;
		margin-top: 2px;
	}
	.mark,
	.reason {
		color: var(--accent-primary);
	}
	.mark {
		font-size: 17px;
	}
	.hit[aria-selected='false'] .mark {
		visibility: hidden;
	}
	.hit[aria-disabled='true'] {
		cursor: default;
	}
	footer {
		padding: 11px 20px;
		gap: 6px;
		font-size: 12px;
		border-top: 1px solid var(--border-color);
	}
	footer kbd:not(:first-child) {
		margin-inline-start: 10px;
	}
	@media (max-width: 720px), (max-height: 600px) {
		dialog {
			top: calc(env(safe-area-inset-top) + 10px);
		}
		.box {
			max-height: calc(
				var(--visible-height, 100dvh) - 24px - env(safe-area-inset-top) -
					env(safe-area-inset-bottom)
			);
		}
		.line {
			min-height: 54px;
			padding: 6px 12px;
		}
		.hit {
			padding: 8px;
			gap: 9px;
		}
		.list {
			padding: 5px;
		}
	}
</style>
