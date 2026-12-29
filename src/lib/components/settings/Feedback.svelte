<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { preferences as t } from '$lib/i18n/preferences';
	import type { Project } from '$lib/classes/project/Project';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { renderDiagnostics } from '$lib/services/app/analyticsDiagnostics';
	import { copyExportText } from '../export/monitor';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import {
		attach,
		attachPaths,
		validEmail,
		createDraft,
		deliver,
		type Draft,
		type FeedbackType
	} from '$lib/services/app/feedback';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import { isTauri } from '@tauri-apps/api/core';
	import { open } from '@tauri-apps/plugin-dialog';
	import { capabilities, isIOS } from '$lib/platform/capabilities';
	import { automaticReports, automaticAttachments } from '../modals/CrashReport.svelte';
	import { onMount, tick } from 'svelte';
	let {
		type,
		draft = $bindable(),
		owner,
		source
	}: {
		type: FeedbackType;
		draft: Draft;
		owner: Project | null;
		source: typeof globalState.uiState.feedbackSource;
	} = $props();
	let title = $state<HTMLInputElement>();
	let picker = $state<HTMLInputElement>();
	const homeProject = $derived(
		type === 'bug' && !owner && globalState.currentPage === 'home'
			? globalState.lastOpenedProject
			: undefined
	);
	const attached = $derived(owner?.detail ?? homeProject);
	const fields = $derived(
		type === 'bug'
			? (['title', 'observed', 'expected', 'steps'] as const)
			: type === 'idea'
				? (['title', 'situation', 'desired'] as const)
				: (['comment'] as const)
	);
	const invalid = $derived(!validEmail(draft.values.email) || draft.field === 'email');
	onMount(() => {
		if (type !== 'bug' || !capabilities.fileDrop || !isTauri()) return;
		const stop = getCurrentWebview().onDragDropEvent((e) => {
			if (e.payload.type === 'drop') void attachPaths(draft, e.payload.paths);
		});
		return () => void stop.then((fn) => fn());
	});
	/** @returns {Promise<void>} Sélection explicite de documents, y compris les URI Android. */
	async function choose() {
		if (!isTauri()) {
			picker?.click();
			return;
		}
		try {
			const paths = await open({ multiple: true, directory: false });
			if (paths) await attachPaths(draft, paths);
		} catch {
			draft.error = 'prepare';
		}
	}
	/** @returns {Promise<void>} Démarre un nouvel envoi sans toucher aux autres brouillons. */
	async function startAnother() {
		Object.assign(draft, createDraft());
		await tick();
		title?.focus();
	}
	/** @param {SubmitEvent} event Soumission explicite. @returns {Promise<void>} */
	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (draft.busy || draft.sent) return;
		const form = event.currentTarget as HTMLFormElement;
		draft.checked = true;
		draft.field = '';
		if (
			invalid ||
			fields.some((k) => !draft.values[k]?.trim()) ||
			(type === 'review' && !draft.rating)
		) {
			await tick();
			form
				.querySelector<HTMLElement>(
					'.stars[data-invalid=true] button, input[aria-invalid=true], textarea[aria-invalid=true]'
				)
				?.focus();
			return;
		}
		if (draft.error === 'conflict') {
			draft.id = crypto.randomUUID();
			draft.pending = null;
			draft.error = '';
		}
		await deliver(
			type,
			draft,
			source,
			owner,
			() => globalState.currentProject,
			globalState.settings,
			homeProject?.id
		);
		if (!draft.sent) {
			await tick();
			form
				.querySelector<HTMLElement>(
					'.stars[data-invalid=true] button, [aria-invalid=true], .drop[data-invalid=true] button, .submit'
				)
				?.focus();
			return;
		}
		if (type === 'review') {
			AnalyticsService.trackReview(draft.rating, source);
			if (globalState.settings) {
				globalState.settings.persistentUiState.reviewSent = true;
				void Settings.save().catch(console.error);
			}
		} else AnalyticsService.trackSupportFeedback(type === 'bug' ? 'bug' : 'feature', source);
	}
</script>

{#if draft.sent}
	<p role="status">✓ {$t.sent()}<br /><code>{draft.id}</code></p>
	{#if type !== 'review'}
		<button class="pref-action primary mt-4" onclick={startAnother}>
			{type === 'bug' ? $t.anotherBug() : $t.anotherIdea()}
		</button>
	{/if}
{:else}
	<form onsubmit={submit} novalidate>
		<fieldset disabled={draft.busy}>
			{#if type === 'review'}
				<strong>{$t.rating()}</strong>
				<div
					class="stars"
					role="group"
					aria-label={$t.rating()}
					data-invalid={draft.checked && (!draft.rating || draft.field === 'rating')}
				>
					{#each [1, 2, 3, 4, 5] as n}<button
							type="button"
							aria-label={n + ' / 5'}
							aria-pressed={draft.rating === n}
							class:on={draft.rating >= n}
							onclick={() => {
								draft.rating = n;
								draft.field = '';
							}}>★</button
						>{/each}
				</div>
				{#if draft.checked && (!draft.rating || draft.field === 'rating')}<small role="alert"
						>{$t.required()}</small
					>{/if}
			{:else}<p>ⓘ {type === 'idea' ? $t.ideaHelp() : $t.bugHelp()}</p>{/if}
			{#if type === 'bug'}
				{#if !isIOS && isTauri()}
					<div class="note" data-setting="automatic-crashes">
						<label
							><input type="checkbox" bind:checked={$automaticReports} /> {$t.crashAuto()}</label
						>
						<p>{$t.crashPrivacy()}</p>
						{#if $automaticReports}
							<label
								><input type="checkbox" bind:checked={$automaticAttachments} />
								{$t.crashAttach()}</label
							>
						{/if}
					</div>
				{/if}
				<details class="note" data-setting="render-log">
					<summary class="cursor-pointer font-semibold">{$t.renderLog()}</summary>
					{#if $renderDiagnostics}
						<p>{$t.renderLogHelp()}</p>
						<textarea
							readonly
							dir="ltr"
							rows="5"
							aria-label={$t.renderLog()}
							value={$renderDiagnostics}
						></textarea>
						<button
							type="button"
							class="pref-action"
							onclick={() => copyExportText($renderDiagnostics, true)}
						>
							<span aria-hidden="true" class="material-icons-outlined">content_copy</span
							>{$LL.common.copy()}
						</button>
					{:else}<p>{$t.renderLogEmpty()}</p>{/if}
				</details>
			{/if}
			{#each fields as key}
				{@const missing = draft.checked && (!draft.values[key]?.trim() || draft.field === key)}
				<label class:half={key === 'observed' || key === 'expected'}
					>{key === 'title' && type === 'idea' ? $t.ideaTitle() : $t[key]()}
					{#if key === 'title'}<input
							bind:this={title}
							required
							maxlength="180"
							aria-invalid={missing}
							placeholder={type === 'idea' ? $t.ideaEx() : $t.titleEx()}
							oninput={() => (draft.field = '')}
							bind:value={draft.values[key]}
						/>
					{:else}<textarea
							rows={key === 'steps' ? 3 : 2}
							required
							maxlength="8000"
							aria-invalid={missing}
							placeholder={$t[`${key}Ex`]()}
							oninput={() => (draft.field = '')}
							bind:value={draft.values[key]}
						></textarea>{/if}
					{#if missing}<small role="alert">{$t.required()}</small>{/if}</label
				>
			{/each}
			{#if type === 'bug'}
				<div class="note">
					{#if attached}<input type="checkbox" checked disabled /> <b>{$t.include()}</b>
						<p>{$t.notice()}</p>
						<code>{attached.name}.json</code>{:else}{$t.noProject()}{/if}
				</div>
				<div
					class="drop"
					data-invalid={draft.error === 'fileRejected' || draft.error === 'limit'}
					role="group"
					ondragover={(e) => e.preventDefault()}
					ondrop={(e) => {
						e.preventDefault();
						if (!draft.busy && !isTauri()) attach(draft, Array.from(e.dataTransfer?.files ?? []));
					}}
				>
					<input
						type="file"
						hidden
						multiple
						bind:this={picker}
						onchange={(e) => {
							attach(draft, Array.from(e.currentTarget.files ?? []));
							e.currentTarget.value = '';
						}}
					/>
					<button type="button" onclick={choose}
						><span class="material-icons-outlined">attach_file</span>{$t.attach()}</button
					>
					<p>{$t.attachHelp()}</p>
					{#each draft.files as file, i}<button
							type="button"
							onclick={() => {
								draft.files.splice(i, 1);
								draft.error = '';
							}}>{file.name} · {(file.size / 1048576).toFixed(2)} MiB · {$t.remove()} ×</button
						>{/each}
				</div>
			{/if}
			<label
				>{$t.email()}<input
					type="email"
					placeholder="name@example.com"
					required
					maxlength="254"
					aria-invalid={draft.checked && invalid}
					oninput={() => (draft.field = '')}
					bind:value={draft.values.email}
				/>{#if draft.checked && invalid}<small role="alert">{$t.invalid()}</small>{/if}</label
			>
			{#if draft.error}<small role="alert"
					>{$t[draft.error]()}
					{#if draft.error === 'rate' && draft.retryAfter}{new Intl.NumberFormat($locale, {
							style: 'unit',
							unit: 'second'
						}).format(draft.retryAfter)}{/if}</small
				>{/if}
			<button class="submit" type="submit"
				>{draft.busy
					? '…'
					: draft.error === 'conflict'
						? $t.sendNew()
						: draft.pending || draft.error
							? $t.retrySend()
							: $t.send()}</button
			>
		</fieldset>
	</form>
{/if}

<style>
	form {
		container-type: inline-size;
	}
	fieldset {
		display: grid;
		min-width: 0;
		gap: 14px;
		font-size: 13px;
	}
	p {
		line-height: 1.55;
		color: var(--text-secondary);
	}
	label {
		display: grid;
		gap: 6px;
		font-weight: 600;
		min-width: 0;
	}
	input:not([type='checkbox'], [type='file']),
	textarea {
		width: 100%;
		min-width: 0;
		border: 1px solid var(--border-color);
		border-radius: 6px;
		color: var(--text-primary);
		background: var(--bg-primary);
		font: inherit;
		font-weight: 400;
		padding: 10px;
	}
	.note,
	.drop {
		padding: 13px;
		border-radius: 8px;
		overflow-wrap: anywhere;
	}
	.note {
		background: color-mix(in srgb, var(--accent-primary) 8%, transparent);
	}
	.note label {
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 8px;
		cursor: pointer;
	}
	.note p,
	.drop p {
		margin-block: 5px;
		font-size: 12px;
	}
	code,
	.note input {
		color: var(--accent-primary);
		accent-color: var(--accent-primary);
	}
	.drop {
		border: 1px dashed var(--text-thirdly);
	}
	button {
		cursor: pointer;
		border-radius: 7px;
		min-height: 40px;
		padding: 0 12px;
		font-weight: 600;
	}
	.drop button,
	.submit {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		background: var(--bg-accent);
		width: 100%;
		overflow-wrap: anywhere;
	}
	.submit {
		justify-self: end;
		width: auto;
		min-width: 126px;
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	@container (min-width: 640px) {
		fieldset {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 10px 16px;
			align-items: start;
		}
		fieldset > :not(.half, .submit) {
			grid-column: 1 / -1;
		}
		.note,
		.drop {
			padding: 9px 12px;
		}
		.note p,
		.drop p {
			margin-block: 2px;
		}
		.drop button:first-of-type {
			width: auto;
			min-height: 32px;
		}
		input:not([type='checkbox'], [type='file']),
		textarea {
			padding: 7px 10px;
		}
		.submit {
			grid-column: 2;
		}
	}
	button:hover {
		filter: brightness(1.15);
	}
	.stars button {
		font-size: 26px;
		color: var(--text-thirdly);
	}
	.stars .on {
		color: #f5ae35;
	}
	small {
		color: var(--danger-color);
		font-size: 12px;
	}
</style>
