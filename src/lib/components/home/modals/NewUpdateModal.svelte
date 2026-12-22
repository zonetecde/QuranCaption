<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import MarkdownIt from 'markdown-it';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import CloseButton from '$lib/components/shared/CloseButton.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { updateLabels as t } from '$lib/i18n/updateLabels';
	import { isAndroid } from '$lib/platform/capabilities';
	import { VersionService, type ReleaseEntry } from '$lib/services/app/VersionService.svelte';

	let {
		entry,
		mode,
		resolve
	}: {
		entry?: ReleaseEntry;
		mode: 'history' | 'check' | 'install';
		resolve: () => void;
	} = $props();

	let panel: HTMLElement;
	let navigated = false;
	let selectedId = $state(untrack(() => entry?.id ?? VersionService.latestUpdate?.id));
	const active = $derived(VersionService.latestUpdate);
	const checkState = $derived(VersionService.checkState);
	const installState = $derived(VersionService.updateState);
	const busy = $derived(installState !== 'idle' && installState !== 'error');
	const releases = $derived(
		active && !VersionService.history.some((item) => item.id === active.id)
			? [active, ...VersionService.history]
			: VersionService.history
	);
	const selected = $derived(releases.find((item) => item.id === selectedId) ?? releases[0]);
	const markdown = new MarkdownIt({ html: false });
	markdown.validateLink = (url) => {
		try {
			const parsed = new URL(url);
			return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
		} catch {
			return false;
		}
	};
	markdown.renderer.rules.image = (tokens, index) =>
		markdown.utils.escapeHtml(tokens[index].content);
	const notes = $derived(markdown.render(selected?.markdown ?? ''));

	onMount(() => {
		const opener = document.activeElement;
		panel.focus();
		if (mode === 'install' && entry) void VersionService.startUpdate(entry);
		else {
			void VersionService.checkForUpdates(mode === 'history').then((result) => {
				if (!result || navigated || !panel?.isConnected) return;
				const opened =
					result.update ??
					result.history.find((item) => item.id === entry?.id) ??
					result.history[0];
				if (opened) {
					selectedId = opened.id;
					VersionService.track('notes_opened', opened);
				}
			});
		}
		return () => {
			if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
		};
	});

	/** @returns {void} Closes the dialog when the updater has released control. */
	function close(): void {
		if (!busy) resolve();
	}

	/**
	 * Keeps keyboard navigation in the active update dialog and lets Escape close it.
	 * @param {KeyboardEvent} event Keyboard event.
	 * @returns {void}
	 */
	function handleKey(event: KeyboardEvent): void {
		const dialogs = Array.from(document.querySelectorAll('.modal-wrapper'));
		if (event.defaultPrevented || (dialogs.length && panel.parentElement !== dialogs.at(-1)))
			return;
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		}
		if (event.key !== 'Tab') return;
		const items = Array.from(
			panel.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), a[href]')
		).filter((element) => element.getClientRects().length);
		const first = items[0] ?? panel;
		const last = items.at(-1) ?? panel;
		if (
			!panel.contains(document.activeElement) ||
			document.activeElement === panel ||
			document.activeElement === (event.shiftKey ? first : last)
		) {
			event.preventDefault();
			(event.shiftKey ? last : first).focus();
		}
	}

	/**
	 * Opens vetted editorial links outside the app.
	 * @param {MouseEvent} event Notes click.
	 * @returns {void}
	 */
	function openLink(event: MouseEvent): void {
		const link = event.target instanceof Element && event.target.closest('a');
		if (link instanceof HTMLAnchorElement) {
			event.preventDefault();
			void openUrl(link.href).catch(console.error);
		}
	}

	/**
	 * Selects release notes and records a deliberate navigation.
	 * @param {string} id Selected release identifier.
	 * @returns {void}
	 */
	function selectRelease(id: string): void {
		if (selected?.id === id) return;
		const next = releases.find((item) => item.id === id);
		if (!next) return;
		navigated = true;
		selectedId = next.id;
		VersionService.track('notes_opened', next);
	}
</script>

<svelte:window onkeydown={handleKey} />
<div
	role="dialog"
	tabindex="-1"
	aria-modal="true"
	aria-labelledby="update-heading"
	bind:this={panel}
	use:modalSheet={close}
	class="release-modal bg-secondary border border-color rounded-2xl flex flex-col"
>
	<header class="flex items-center justify-between gap-4 border-b border-color p-4">
		<h2 id="update-heading" class="text-lg font-semibold">{$LL.home.whatsNew()}</h2>
		{#if !busy}<CloseButton onclick={close} />{/if}
	</header>

	{#if releases.length}
		<div class="release-layout">
			<nav aria-label={$t.updateHistory()}>
				{#each releases as release (release.id)}
					<button
						type="button"
						aria-current={selected?.id === release.id ? 'true' : undefined}
						class:current={selected?.id === release.id}
						onclick={() => selectRelease(release.id)}><bdi>{release.version}</bdi></button
					>
				{/each}
			</nav>
			<label class="release-select text-sm">
				{$t.updateHistory()}
				<select value={selected?.id} onchange={(event) => selectRelease(event.currentTarget.value)}>
					{#each releases as release (release.id)}
						<option value={release.id}>{release.version}</option>
					{/each}
				</select>
			</label>
			{#if selected}
				<div class="release-content" dir="auto">
					<h3 class="font-semibold text-lg">{selected.title || selected.version}</h3>
					{#if selected.summary}<p class="mt-2 text-secondary">{selected.summary}</p>{/if}
					{#if notes}
						<!-- The parser escapes HTML and renders only HTTPS links and plain image labels. -->
						<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
						<div class="release-notes" onclick={openLink}>{@html notes}</div>
					{:else if !selected.summary}
						<p class="text-secondary">{$t.noReleaseNotes()}</p>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	<div class="mt-auto border-t border-color p-4">
		<div aria-live="polite">
			{#if installState === 'downloading'}
				<p>
					{$LL.home.downloadingUpdate()}
					{VersionService.formatBytes(VersionService.downloadedBytes)}
					{#if VersionService.totalBytes}
						/ {VersionService.formatBytes(VersionService.totalBytes)}
					{/if}
				</p>
				<progress
					aria-label={$LL.home.downloadingUpdate()}
					max={VersionService.totalBytes || undefined}
					value={VersionService.totalBytes ? VersionService.downloadedBytes : undefined}
				></progress>
			{:else if installState === 'installing'}
				<p>{$LL.home.installing()}</p>
			{:else if installState === 'done'}
				<p>{$LL.home.restartingApp()}</p>
			{:else if installState === 'error'}
				<p class="text-red-500">
					{VersionService.updateError === 'authorization'
						? $t.checkUnavailable()
						: $LL.home.updateFailed()}
				</p>
			{:else if checkState === 'checking' || installState === 'authorizing'}
				<p>{$LL.common.loading()}</p>
			{:else if checkState === 'unavailable'}
				<p>{$t.checkUnavailable()}</p>
			{:else if checkState === 'playUnavailable'}
				<p>{$t.playUnavailable()}</p>
			{:else if checkState === 'ready' && !active && mode === 'check'}
				<p>{$t.upToDate()}</p>
			{:else if checkState === 'ready' && !releases.length}
				<p>{$t.noReleaseNotes()}</p>
			{/if}
		</div>

		{#if !busy}
			<div class="flex flex-wrap justify-end gap-2 mt-3">
				<button
					type="button"
					class="btn px-4 py-2 min-h-11 max-sm:w-full"
					disabled={checkState === 'checking'}
					onclick={() => VersionService.checkForUpdates(mode === 'history')}
				>
					{$t.checkForUpdates()}
				</button>
				{#if VersionService.updateError === 'restart'}
					<button
						type="button"
						class="btn-accent px-4 py-2 min-h-11 max-sm:w-full"
						onclick={() => VersionService.retryRestart()}
					>
						{$t.restartUpdate()}
					</button>
				{:else if active}
					<button
						type="button"
						class="btn-accent px-4 py-2 min-h-11 max-sm:w-full"
						disabled={checkState === 'checking'}
						onclick={() => VersionService.startUpdate(active)}
					>
						{isAndroid ? $t.openGooglePlay() : $t.updateTo()} <bdi>{active.version}</bdi>
					</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.release-modal {
		width: min(820px, 94vw);
		max-height: 88dvh;
		min-height: min(420px, 78dvh);
	}

	.release-layout {
		display: grid;
		grid-template-columns: minmax(100px, 155px) minmax(0, 1fr);
		min-height: 0;
	}

	nav,
	.release-content {
		overflow: auto;
	}

	nav {
		border-inline-end: 1px solid var(--border-color);
		padding: 12px;
	}

	nav button {
		display: block;
		width: 100%;
		text-align: start;
		padding: 7px 10px;
		border-radius: 6px;
	}

	nav button:hover,
	nav button.current {
		background: var(--bg-accent);
	}

	.release-select {
		display: none;
	}

	.release-content {
		padding: 16px;
		overflow-wrap: anywhere;
	}

	.release-notes :global(p),
	.release-notes :global(ul),
	.release-notes :global(ol),
	.release-notes :global(h1),
	.release-notes :global(h2),
	.release-notes :global(h3),
	.release-notes :global(h4),
	.release-notes :global(pre) {
		margin-block: 0.8em;
	}

	.release-notes :global(h1),
	.release-notes :global(h2),
	.release-notes :global(h3) {
		font-weight: 650;
	}

	.release-notes :global(ul),
	.release-notes :global(ol) {
		padding-inline-start: 1.5em;
		list-style: revert;
	}

	.release-notes :global(a) {
		color: var(--accent-primary);
		text-decoration: underline;
	}

	.release-notes :global(pre) {
		padding: 8px;
		overflow: auto;
		border-radius: 6px;
		background: var(--bg-accent);
	}

	progress {
		width: 100%;
	}

	@media (max-width: 640px) {
		.release-layout {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto minmax(0, 1fr);
		}
		nav {
			display: none;
		}
		.release-select {
			display: flex;
			padding: 12px 16px 0;
			gap: 8px;
			align-items: center;
		}
	}
</style>
