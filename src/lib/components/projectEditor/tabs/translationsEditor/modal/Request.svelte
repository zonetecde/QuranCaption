<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { buildApiUrl } from '$lib/services/styles/StylePresetLibraryService';
	import { labels as l } from './labels';
	import LL from '$lib/i18n/i18n-svelte';
	import Glyph from './Glyph.svelte';
	let {
		initial,
		language: preselect,
		close
	}: { initial: string; language: string; close: () => void } = $props();
	let language = $state(untrack(() => preselect)),
		title = $state(untrack(() => initial)),
		email = $state(''),
		url = $state(''),
		app = $state(''),
		details = $state(''),
		without = $state(false);
	const types = ['link', 'app', 'file'] as const;
	let type = $state<(typeof types)[number]>('link'),
		attachment = $state<File>(),
		busy = $state(false),
		sent = $state(false),
		error = $state('');
	const controller = new AbortController();
	onDestroy(() => controller.abort());
	/** @param {SubmitEvent} event Soumission explicite. @returns {Promise<void>} Transmet uniquement la source visible. */
	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		error = '';
		try {
			let source: object;
			if (without) source = { type: 'none', acknowledged: true };
			else if (type === 'file') {
				if (
					!attachment ||
					!/[.](txt|json)$/i.test(attachment.name) ||
					attachment.size > 5 * 1024 ** 2
				) {
					error = $l.invalid();
					return;
				}
				const content = new TextDecoder('utf-8', { fatal: true }).decode(
					await attachment.arrayBuffer()
				);
				source = { type, extension: attachment.name.split('.').pop()!.toLowerCase(), content };
			} else source = type === 'link' ? { type, value: url } : { type, value: app, details };
			const res = await fetch(buildApiUrl('/translation-requests'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ language, title, email: email.trim() || undefined, source }),
				signal: controller.signal
			});
			if (res.status === 201 && (await res.json()).ok === true) sent = true;
			else error = res.status === 429 ? $l.slow() : res.status >= 500 ? $l.failed() : $l.invalid();
		} catch {
			error = $l.failed();
		} finally {
			busy = false;
		}
	}
</script>

{#if sent}<div class="nothing">
		<h2>{$l.sent()}</h2>
		<p>{$l.privacy()}</p>
		<button class="primary" onclick={close}>{$LL.common.close()}</button>
	</div>
{:else}
	<form onsubmit={submit} class="request">
		<fieldset disabled={busy}>
			<label
				>{$l.language()}<input required maxlength="200" bind:value={language} dir="auto" /></label
			>
			<label
				>{$l.translator()}<input required maxlength="200" dir="auto" bind:value={title} /></label
			>
			<h3>{$l.digital()}</h3>
			<p>{$l.help()}</p>
			{#if !without}
				<div class="switch">
					{#each types as id}<button
							type="button"
							class:active={type === id}
							onclick={() => (type = id)}>{$l[id]()}</button
						>{/each}
				</div>
				{#if type === 'link'}<label
						>{$l.url()}<input
							type="url"
							required
							pattern="https?://.+"
							maxlength="1600"
							bind:value={url}
							dir="ltr"
						/></label
					>
				{:else if type === 'app'}<label
						>{$l.appName()}<input required maxlength="200" bind:value={app} /></label
					><label>{$l.details()}<textarea maxlength="800" bind:value={details}></textarea></label>
				{:else}<label
						>TXT / JSON · 5 MB<input
							type="file"
							accept=".txt,.json"
							onchange={(e) => (attachment = e.currentTarget.files?.[0])}
						/>{attachment?.name ?? ''}</label
					>{/if}
			{/if}
			<label class="accept"><input type="checkbox" bind:checked={without} />{$l.without()}</label>
			<label
				>{$l.email()} · {$l.optional()}<input
					type="email"
					dir="ltr"
					maxlength="254"
					bind:value={email}
				/></label
			>
			<p>{$l.privacy()}</p>
			{#if error}<div class="notice" role="alert">{error}</div>{/if}
		</fieldset>
		<footer>
			<button type="button" onclick={close}>{$LL.common.cancel()}</button><button
				class="primary"
				disabled={busy ||
					!language.trim() ||
					!title.trim() ||
					(!without && type === 'file' && !attachment)}
				><Glyph name="send" />{busy ? $LL.common.loading() : $l.send()}</button
			>
		</footer>
	</form>
{/if}
