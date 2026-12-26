<script lang="ts">
	import { onMount } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import Confirm from '$lib/components/modals/Confirm.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import {
		actionDescription,
		actionLabel,
		categoryLabel,
		contextLabel,
		formatKey,
		shortcutText
	} from '$lib/i18n/shortcutKey';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		captureKey,
		conflicts,
		isWheelAction,
		normalizeKey,
		restoreShortcuts
	} from '$lib/services/shortcuts/shortcutKeys';
	import type { ShortcutActionsMap } from '$lib/services/shortcuts/shortcutTypes';

	const defaults: ShortcutActionsMap = restoreShortcuts();
	const shortcuts: ShortcutActionsMap = $derived(globalState.settings?.shortcuts ?? {});
	let dialog: HTMLDialogElement;
	let prompt = $state<{ text: string; resolve: (accepted: boolean) => void }>();
	let query = $state('');
	let recorded = $state('');
	let category = $state('');
	let filter = $state('');
	$effect(() => {
		if (globalState.uiState.searchPanel === 'preferences') query = category = filter = '';
	});
	let recording = $state<'search' | { row: Row; index: number } | null>(null);

	const rows = $derived(
		Object.entries(shortcuts).flatMap(([group, actions]) =>
			Object.entries(actions).map(([id, action]) => {
				const description = actionDescription(id);
				const original = defaults[group][id].keys;
				const keys = action.keys.map(normalizeKey);
				const customized =
					keys.length !== original.length ||
					keys.some((key, index) => key !== normalizeKey(original[index]));
				return {
					group,
					id,
					action,
					original,
					keys,
					customized,
					description,
					label: actionLabel(id),
					context: contextLabel(id)
				};
			})
		)
	);
	type Row = (typeof rows)[number];

	const helpId = $props.id();
	let tooltip: HTMLElement | null = null;

	/** Close the current hint when its trigger moves or loses focus. @returns {void} */
	function hideHelp(): void {
		if (tooltip?.matches(':popover-open')) tooltip.hidePopover();
		tooltip = null;
	}

	/**
	 * Place the hint above or below the icon, outside the scrolling table.
	 * @param {HTMLButtonElement} trigger Information button.
	 * @returns {void}
	 */
	function showHelp(trigger: HTMLButtonElement): void {
		hideHelp();
		tooltip = document.getElementById(trigger.getAttribute('aria-describedby')!);
		if (!tooltip) return;
		tooltip.showPopover();
		const anchor = trigger.getBoundingClientRect();
		const { width, height } = tooltip.getBoundingClientRect();
		const left = anchor.left + (anchor.width - width) / 2;
		const top = anchor.top - height - 8;
		tooltip.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
		tooltip.style.top = `${top >= 8 ? top : Math.min(anchor.bottom + 8, window.innerHeight - height - 8)}px`;
	}

	/**
	 * Find other commands sharing a binding in an overlapping context.
	 * @param {Row} row Command being edited.
	 * @param {string[]} keys Normalized shortcuts.
	 * @returns {string} Conflicting commands and their contexts.
	 */
	function collisions(row: Row, keys: string[]): string {
		return rows
			.filter(
				(other) =>
					other.id !== row.id &&
					other.keys.some((key) => keys.includes(key)) &&
					conflicts(row.id, other.id)
			)
			.map((other) => other.label + ' · ' + other.context)
			.join(', ');
	}

	const commands = $derived(rows.map((row) => ({ ...row, warning: collisions(row, row.keys) })));
	const term = $derived(
		query
			.trim()
			.toLowerCase()
			.replace(/\s*\+\s*/g, '+')
	);
	const visible = $derived(
		commands.filter((row) => {
			if (category && row.group !== category) return false;
			if (filter === 'customized' && !row.customized) return false;
			if (filter === 'unassigned' && row.keys.length) return false;
			if (filter === 'conflicts' && !row.warning) return false;
			if (recorded) return row.keys.includes(recorded);
			if (!term) return true;
			return [
				row.label,
				row.description,
				row.context,
				categoryLabel(row.group),
				...row.keys,
				...row.keys.map(formatKey)
			].some((text) =>
				text
					.toLowerCase()
					.replace(/\s*\+\s*/g, '+')
					.includes(term)
			);
		})
	);

	/**
	 * Save a binding edit without replacing the command referenced by the editor.
	 * @param {Row} row Updated command.
	 * @param {string[]} keys New assignments, or an empty array to disable.
	 * @returns {void}
	 */
	function update(row: Row, keys: string[]): void {
		row.action.keys = [...new Set(keys)];
		void Settings.save();
	}

	/**
	 * Show the existing confirmation above the settings modal.
	 * @param {string} text Localized warning.
	 * @returns {Promise<boolean>} Whether the user explicitly accepted the change.
	 */
	function confirmChange(text: string): Promise<boolean> {
		return new Promise((resolve) => {
			prompt = { text, resolve };
			dialog.returnValue = '';
			dialog.showModal();
		});
	}

	/**
	 * Restore all defaults or one entire category, including filtered rows.
	 * @param {string} [group] Optional category identifier.
	 * @returns {Promise<void>} Resolves after confirmation and save.
	 */
	async function reset(group?: string): Promise<void> {
		const title = group
			? shortcutText('resetCategory') + ' · ' + categoryLabel(group)
			: shortcutText('resetAll');
		if (!(await confirmChange(title + '\n' + $LL.editor.actionCannotBeUndone()))) return;
		for (const row of rows) {
			if (!group || row.group === group) row.action.keys = [...row.original];
		}
		await Settings.save();
	}

	/** Stop recording when focus leaves the recorder. @returns {void} */
	function cancel(): void {
		recording = null;
	}

	/**
	 * Record a single shortcut for exact search or assignment.
	 * @param {KeyboardEvent | WheelEvent} event Input to capture.
	 * @returns {Promise<void>} Resolves after any conflict prompt.
	 */
	async function record(event: KeyboardEvent | WheelEvent): Promise<void> {
		if (!recording) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const key = captureKey(event);
		if (!key) return;
		if (recording === 'search') {
			recorded = key;
			query = formatKey(key);
			return cancel();
		}
		const { row, index } = recording;
		const wheel = event instanceof WheelEvent;
		if (isWheelAction(row.id) !== wheel) return;
		cancel();
		if (row.keys.includes(key)) return;
		const warning = collisions(row, [key]);
		if (warning) {
			const message = `${row.label} · ${row.context} — ${formatKey(key)}\n${shortcutText('conflictWith')} ${warning}\n\n${shortcutText('assign')}`;
			if (!(await confirmChange(message))) return;
		}
		const keys = [...row.keys];
		keys[index] = key;
		update(row, keys);
	}

	$effect(() => {
		if (!recording) return;
		window.addEventListener('keydown', record, true);
		window.addEventListener('wheel', record, { capture: true, passive: false });
		window.addEventListener('blur', cancel);
		window.addEventListener('click', cancel, true);
		return () => {
			window.removeEventListener('keydown', record, true);
			window.removeEventListener('wheel', record, true);
			window.removeEventListener('blur', cancel);
			window.removeEventListener('click', cancel, true);
		};
	});

	onMount(() => {
		void Settings.load();
	});
</script>

{#snippet tool(icon: string, label: string, run: () => void, disabled = false)}
	<button
		class="inline-flex items-center justify-center size-6 rounded text-secondary hover:bg-accent disabled:opacity-25"
		title={label}
		aria-label={label}
		onclick={run}
		{disabled}
	>
		<span aria-hidden="true" class="material-icons text-[16px]!">{icon}</span>
	</button>
{/snippet}

{#if !globalState.settings}
	<div class="p-4 text-secondary">{$LL.editor.loadingShortcuts()}</div>
{:else}
	<div class="flex flex-col gap-2 h-full text-xs text-primary" data-shortcut-capture>
		<div
			class="flex items-center gap-2 rounded-lg border border-color bg-primary px-2 focus-within:border-[var(--accent-primary)]!"
		>
			<span class="material-icons text-lg! text-thirdly" aria-hidden="true">search</span>
			<input
				type="search"
				class="min-w-0 flex-1 bg-transparent border-none! p-0 h-9 text-sm focus:ring-0 focus:outline-none!"
				aria-label={shortcutText('search')}
				placeholder={shortcutText('search')}
				value={recording === 'search' ? shortcutText('listen') : query}
				oninput={(event) => {
					query = event.currentTarget.value;
					recorded = '';
				}}
			/>
			{#if recording === 'search'}
				{@render tool('close', $LL.common.cancel(), cancel)}
			{:else}
				{@render tool('keyboard', shortcutText('record'), () => (recording = 'search'))}
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<select
				class="flex-1 min-w-0 bg-primary border border-color rounded-md px-2 py-1 text-xs"
				aria-label={shortcutText('contexts')}
				bind:value={category}
			>
				<option value="">{shortcutText('contexts')}</option>
				{#each Object.keys(shortcuts) as group (group)}
					<option value={group}>{categoryLabel(group)}</option>
				{/each}
			</select>
			<select
				class="flex-1 min-w-0 bg-primary border border-color rounded-md px-2 py-1 text-xs"
				aria-label={$LL.common.filter()}
				bind:value={filter}
			>
				<option value="">{$LL.common.all()}</option>
				{#each ['customized', 'unassigned', 'conflicts'] as status (status)}
					<option value={status}>{shortcutText(status)}</option>
				{/each}
			</select>
			<button
				class="inline-flex gap-1 items-center px-2 py-1 rounded-md text-secondary hover:bg-accent disabled:opacity-40"
				disabled={!rows.some((row) => row.customized)}
				onclick={() => reset()}
			>
				<span class="material-icons text-base!" aria-hidden="true">restart_alt</span>
				{shortcutText('resetAll')}
			</button>
		</div>
		<div class="min-h-0 flex-1 overflow-auto rounded-lg border border-color" onscroll={hideHelp}>
			<table class="w-full text-start" aria-label={$LL.settings.shortcuts()}>
				<tbody>
					{#each visible as row, i (row.id)}
						{#if row.group !== visible[i - 1]?.group}
							<tr>
								<th colspan="3" class="sticky top-0 bg-primary text-accent px-2 py-1">
									<div class="flex items-center justify-between gap-2">
										{categoryLabel(row.group)}
										{@render tool(
											'restart_alt',
											shortcutText('resetCategory') + ' · ' + categoryLabel(row.group),
											() => reset(row.group),
											!rows.some((item) => item.group === row.group && item.customized)
										)}
									</div>
								</th>
							</tr>
						{/if}
						<tr data-shortcut={row.id} class="border-t border-color hover:bg-accent">
							<th scope="row" class="text-start font-normal ps-2 py-1 w-1/2">
								<div class="flex items-center gap-1 font-medium">
									<span>{row.label}</span>
									<button
										type="button"
										class="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-thirdly hover:text-accent focus-visible:text-accent"
										aria-label={$LL.common.details() + ' · ' + row.label}
										aria-describedby={helpId + row.id}
										onpointerenter={(event) => showHelp(event.currentTarget)}
										onpointerleave={hideHelp}
										onfocus={(event) => showHelp(event.currentTarget)}
										onblur={hideHelp}
										onclick={(event) => {
											if (!tooltip) showHelp(event.currentTarget);
										}}
										onkeydown={(event) => {
											if (event.key === 'Escape' && tooltip) {
												event.stopPropagation();
												hideHelp();
											}
										}}
									>
										<span aria-hidden="true" class="material-icons-outlined text-[15px]!">info</span
										>
									</button>
									<div
										id={helpId + row.id}
										role="tooltip"
										popover="manual"
										class="pointer-events-none fixed inset-auto m-0 w-72 max-w-[calc(100vw-16px)] rounded-lg border border-color bg-primary px-3 py-2 text-start text-xs leading-relaxed font-normal text-[var(--text-primary)] shadow-lg"
									>
										<p>{row.description}</p>
										<p class="mt-1 border-t border-color pt-1 text-secondary">
											<span class="block font-medium text-accent">{shortcutText('scope')}</span>
											{row.context}
										</p>
									</div>
									{#if row.customized}
										<span class="text-accent" title={shortcutText('customized')}>•</span>
									{/if}
								</div>
								{#if row.warning}
									<div class="danger-color text-[11px]">
										{shortcutText('conflictWith')}
										{row.warning}
									</div>
								{/if}
							</th>
							<td class="px-2 py-1">
								{#if recording && recording !== 'search' && recording.row.id === row.id}
									<span class="text-accent" role="status">
										{isWheelAction(row.id) ? $LL.settings.scroll() : $LL.settings.pressAKey()}
										{@render tool('close', $LL.common.cancel(), cancel)}
									</span>
								{/if}
								<div class="flex flex-wrap gap-1">
									{#each row.keys as key, index (key)}
										<div class="inline-flex items-center rounded-md border border-color bg-primary">
											<button
												dir="ltr"
												class="px-1.5 py-1 font-mono hover:underline"
												title={$LL.settings.clickToSetKey()}
												onclick={() => (recording = { row, index })}>{formatKey(key)}</button
											>
											{@render tool('close', $LL.common.remove() + ' ' + formatKey(key), () =>
												update(
													row,
													row.keys.filter((k) => k !== key)
												)
											)}
										</div>
									{:else}
										<button
											class="text-thirdly hover:underline"
											onclick={() => (recording = { row, index: 0 })}
											>{shortcutText('unassigned')}</button
										>
									{/each}
								</div>
							</td>
							<td class="pe-2 w-px">
								<div class="flex">
									{@render tool(
										'add',
										shortcutText('add'),
										() => (recording = { row, index: row.keys.length })
									)}
									{@render tool(
										'block',
										shortcutText('disable'),
										() => update(row, []),
										!row.keys.length
									)}
									{@render tool(
										'undo',
										$LL.common.reset(),
										() => update(row, row.original),
										!row.customized
									)}
								</div>
							</td>
						</tr>
					{:else}
						<tr><td class="text-center p-8 text-secondary">{shortcutText('empty')}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
{/if}
<dialog
	bind:this={dialog}
	class="m-auto rounded-2xl border-0 bg-transparent text-[var(--text-primary)] shadow-2xl focus:outline-1 focus:outline-[var(--border-color)] backdrop:bg-black/40"
	aria-label={$LL.common.confirmation()}
	onclose={() => {
		prompt?.resolve(dialog.returnValue === 'ok');
		prompt = undefined;
	}}
>
	{#if prompt}
		<Confirm text={prompt.text} resolve={(accepted) => dialog.close(accepted ? 'ok' : '')} />
	{/if}
</dialog>
