<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { onMount, untrack } from 'svelte';
	import MarkdownIt from 'markdown-it';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import toast from 'svelte-5-french-toast';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import Progress from '$lib/components/shared/Progress.svelte';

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
	const failure = $derived(
		!isAndroid &&
			installState === 'error' &&
			(!active || active.version === VersionService.desktopFailure?.version || mode === 'install')
			? VersionService.desktopFailure
			: null
	);
	const retryInstall = $derived(failure && active?.version === failure.version ? active : null);
	const retryRestart = $derived(VersionService.updateError === 'restart');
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
	// GitHub pastes screenshots as HTML. Read only image attributes, keeping raw HTML disabled.
	markdown.inline.ruler.before('html_inline', 'github_image', (state, silent) => {
		if (!state.src.startsWith('<img ', state.pos)) return false;
		const tag = /^<img(?:\s+(?:width|height|alt|src)="[^"<>]*")+\s*\/?>/.exec(
			state.src.slice(state.pos)
		)?.[0];
		if (!tag) return false;
		const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
		if (!src) return false;
		if (!silent) {
			const image = state.push('image', 'img', 0);
			image.attrSet('src', src);
			image.content = /\salt="([^"]*)"/.exec(tag)?.[1] ?? '';
		}
		state.pos += tag.length;
		return true;
	});
	markdown.renderer.rules.image = (tokens, index) => {
		const src = tokens[index].attrGet('src') ?? '';
		const alt = markdown.utils.escapeHtml(tokens[index].content);
		if (
			!/^https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
				src
			)
		)
			return alt;
		return `<img src="${src}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`;
	};
	const notes = $derived(markdown.render(selected?.markdown ?? ''));

	onMount(() => {
		const opener = document.activeElement;
		panel.focus();
		if (mode === 'install' && entry) void VersionService.startUpdate(entry);
		else if (mode === 'check' && entry) VersionService.track('notes_opened', entry);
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

	/** @returns {Promise<void>} Copies the filtered diagnostic without loading the export monitor. */
	async function copyFailure(): Promise<void> {
		if (!failure) return;
		try {
			await navigator.clipboard.writeText(failure.detail);
			toast.success($LL.exporterMonitor.errorCopiedToClipboard());
		} catch {
			toast.error($LL.exporterMonitor.failedToCopyError());
		}
	}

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
			panel.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')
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
	class:empty={!releases.length}
	class="modal-surface release-modal flex flex-col"
>
	<ModalHeader
		icon="new_releases"
		title={mode === 'history' && !entry ? $t.updateHistory() : $LL.home.whatsNew()}
		titleId="update-heading"
		close={busy ? undefined : close}
	/>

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
				<Select
					value={selected?.id}
					onChange={selectRelease}
					options={releases.map((release) => ({ value: release.id, label: release.version }))}
				/>
			</label>
			{#if selected}
				{#key selected.id}
					<div class="release-content" dir="auto">
						<h3 class="font-semibold text-lg">{selected.title || selected.version}</h3>
						{#if selected.summary}<p class="mt-2 text-secondary">{selected.summary}</p>{/if}
						{#if notes}
							<!-- HTML stays disabled. Only GitHub attachment images are rendered. -->
							<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
							<div class="release-notes" onclick={openLink}>{@html notes}</div>
						{:else if !selected.summary}
							<p class="text-secondary">{$t.noReleaseNotes()}</p>
						{/if}
					</div>
				{/key}
			{/if}
		</div>
	{/if}

	<div class="mt-auto modal-footer">
		<div aria-live="polite">
			{#if installState === 'downloading'}
				{@const total = VersionService.totalBytes}
				{@const downloaded = VersionService.downloadedBytes}
				{@const percent = total ? Math.min(100, (downloaded / total) * 100) : 0}
				<div class="download tabular-nums">
					<div class="flex items-center gap-3 mb-3">
						<span class="download-icon text-accent"><Icon name="Download" size={20} /></span>
						<div class="flex-1 text-sm font-semibold">
							{$LL.home.downloadingUpdate()}
							<div class="text-secondary text-xs font-normal mt-0.5">
								<bdi dir="ltr">
									{VersionService.formatBytes(downloaded)}
									{#if total}
										/ {VersionService.formatBytes(total)}{/if}
								</bdi>
							</div>
						</div>
						{#if total}
							<strong class="text-accent text-xl">{Math.floor(percent)}%</strong>
						{/if}
					</div>
					{#if total}
						<Progress progress={percent} label={$LL.home.downloadingUpdate()} />
					{:else}
						<div
							class="indeterminate"
							role="progressbar"
							aria-label={$LL.home.downloadingUpdate()}
						></div>
					{/if}
				</div>
			{:else if installState === 'installing'}
				<p>{$LL.home.installing()}</p>
			{:else if installState === 'done'}
				<p>{$LL.home.restartingApp()}</p>
			{:else if failure}
				<p class="font-semibold text-red-500">
					{$LL.home.updateFailedTitle()} <bdi>{failure.version}</bdi>
				</p>
				<p class="mt-1 text-sm">{$LL.home.updateFailedMessage()}</p>
				<div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
					<code dir="ltr" class="select-text break-words">{failure.detail}</code>
					<button type="button" class="underline" onclick={copyFailure}>
						{$LL.export.copyErrorButton()}
					</button>
				</div>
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
				{#if failure}
					<button
						type="button"
						class="btn px-4 py-2 min-h-11 max-sm:w-full"
						disabled={checkState === 'checking'}
						onclick={() => openUrl(failure.url).catch(console.error)}
					>
						{$LL.home.downloadManually()} ↗
					</button>
				{/if}
				<button
					type="button"
					class="{failure ? 'btn-accent' : 'btn'} px-4 py-2 min-h-11 max-sm:w-full"
					disabled={checkState === 'checking'}
					onclick={() =>
						retryRestart
							? VersionService.retryRestart()
							: retryInstall
								? VersionService.startUpdate(retryInstall)
								: VersionService.checkForUpdates(mode === 'history')}
				>
					{retryRestart
						? $t.restartUpdate()
						: retryInstall
							? $LL.common.retry()
							: $t.checkForUpdates()}
				</button>
				{#if active && !failure}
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
	}
	.release-modal:not(.empty) {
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
		padding: 20px;
		overflow-wrap: anywhere;
		font-size: 15px;
		line-height: 1.6;
	}
	.release-notes :global(:is(p, ul, ol, pre, blockquote, table)) {
		margin-block: 0.85em;
	}
	.release-notes :global(:is(h1, h2, h3, h4, h5, h6)),
	.release-notes :global(p > strong:only-child) {
		font-weight: 650;
		line-height: 1.35;
	}
	.release-notes :global(:is(h1, h2, h3, h4, h5, h6)) {
		margin-block: 1.25em 0.6em;
	}
	.release-notes :global(h1) {
		font-size: 1.55em;
	}
	.release-notes :global(h2) {
		font-size: 1.3em;
	}
	.release-notes :global(h3) {
		font-size: 1.15em;
	}
	.release-notes :global(:is(ul, ol)) {
		padding-inline-start: 1.5em;
		list-style: revert;
	}
	.release-notes :global(li + li) {
		margin-block-start: 0.35em;
	}
	.release-notes :global(a) {
		color: var(--accent-primary);
		text-decoration: underline;
	}
	.release-notes :global(hr) {
		margin-block: 1.4em;
		border-color: var(--border-color);
	}
	.release-notes :global(img) {
		display: block;
		max-width: 100%;
		height: auto;
		margin: 1em auto;
		border: 1px solid var(--border-color);
		border-radius: 8px;
	}
	.release-notes :global(blockquote) {
		border-inline-start: 4px solid var(--border-color);
		padding-inline-start: 1em;
		color: var(--text-secondary);
	}
	.release-notes :global(:not(pre) > code),
	.release-notes :global(pre) {
		padding: 0.15em 0.35em;
		font-size: 0.9em;
		border-radius: 6px;
		background: var(--bg-accent);
	}
	.release-notes :global(pre),
	.release-notes :global(table) {
		display: block;
		overflow: auto;
	}
	.release-notes :global(pre) {
		padding: 12px;
	}
	.release-notes :global(:is(th, td)) {
		border: 1px solid var(--border-color);
		padding: 6px 12px;
	}
	.release-notes :global(th) {
		background: var(--bg-accent);
	}

	.download-icon {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}

	.download :global(progress) {
		height: 8px;
		margin: 0;
	}

	.download :global(progress::-webkit-progress-value) {
		border-radius: 4px;
	}

	.indeterminate {
		height: 8px;
		border-radius: 4px;
		overflow: hidden;
		background: var(--border-color);
	}

	.indeterminate::before {
		content: '';
		display: block;
		height: 100%;
		width: 30%;
		border-radius: inherit;
		background: var(--accent-primary);
	}

	@media (prefers-reduced-motion: no-preference) {
		.indeterminate::before {
			animation: downloading 1.4s ease-in-out infinite alternate;
		}
	}

	@keyframes downloading {
		to {
			margin-inline-start: 70%;
		}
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
