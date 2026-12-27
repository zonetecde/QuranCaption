<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount, untrack } from 'svelte';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readFile, stat } from '@tauri-apps/plugin-fs';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import { withSelectedFile } from '$lib/platform/files';
	import ExportFileService from '$lib/services/export/ExportFileService';
	import { Edition } from '$lib/classes/translations/Edition';
	import {
		installPersonal,
		translationCatalog
	} from '$lib/services/translations/translationCatalog.svelte';
	import {
		parseEdition,
		coverage,
		allRefs,
		template,
		type ImportIssue,
		type Verses,
		type languageOrder
	} from '$lib/services/translations/editionImport';
	import { labels as l } from './labels';
	import LL from '$lib/i18n/i18n-svelte';
	import Preview from './Preview.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import toast from 'svelte-5-french-toast';
	let {
		blocked,
		languageKey,
		json,
		refs,
		busy,
		order,
		codes,
		initial,
		back,
		installed,
		add
	}: {
		blocked: (language: string) => boolean;
		languageKey: (name: string) => string;
		json: boolean;
		refs: string[];
		busy: boolean;
		order: ReturnType<typeof languageOrder>;
		codes: Record<string, string>;
		initial?: string;
		back: () => void;
		installed: (e: Edition) => void;
		add: (e: Edition[], v: Verses) => Promise<void>;
	} = $props();
	let custom = $state(''),
		direction = $state<'ltr' | 'rtl'>('ltr'),
		choice = $state(untrack(() => initial ?? '')),
		title = $state(''),
		full = $state(false),
		agree = $state(false),
		name = $state(''),
		values = $state<Verses>(),
		error = $state(''),
		loading = $state(false);
	const typed = $derived(custom.trim().normalize('NFC').replace(/\s+/g, ' '));
	const known = $derived(
		choice ||
			order.ordered.find((n) =>
				[n, order.display[n], codes[n]].some((v) => v && languageKey(v) === languageKey(typed))
			)
	);
	const language = $derived(known || typed);
	const validName = $derived(
		/\p{L}/u.test(language) &&
			!(language in Object.prototype) &&
			!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(language)
	);
	const duplicate = $derived(!full && blocked(language));
	const corpus = allRefs();
	const targets = $derived(full ? corpus : refs);
	const report = $derived(coverage(targets, values ?? {}));
	const complete = $derived(!!values && Object.keys(values).length === corpus.length);
	const ready = $derived(
		!loading &&
			!busy &&
			validName &&
			!duplicate &&
			(!json ||
				(!!values &&
					(full
						? complete && !!title.trim()
						: !!report.matched && (!report.missing.length || agree))))
	);
	const id = crypto.randomUUID();
	const edition = $derived.by(() => {
		const key = (full ? 'local-' : 'private-') + id;
		const author = title.trim() || $l.own() + ' · ' + (order.display[language] ?? language);
		const items = translationCatalog.availableTranslations[language]?.translations ?? [];
		let label = author,
			i = 2;
		while (items.some((e) => e.author.toLowerCase() === label.toLowerCase()))
			label = author + ' (' + i++ + ')';
		const e = new Edition(
			key,
			key,
			label,
			language,
			items[0]?.direction ?? direction,
			'',
			'',
			label,
			''
		);
		e.languageCode = codes[language];
		e.personal = full ? 'local' : json ? 'project' : 'blank';
		return e;
	});
	let generation = 0;
	/** @param {string|File} file Chemin Tauri ou dépôt navigateur. @returns {Promise<void>} Validation complète avant confirmation. */
	async function load(file: string | File) {
		const revision = ++generation;
		loading = true;
		values = undefined;
		agree = false;
		error = '';
		name = typeof file === 'string' ? file.split(/[\\/]/).pop()! : file.name;
		try {
			if (
				!name.toLowerCase().endsWith('.json') &&
				!name.startsWith('content:') &&
				!(typeof file === 'string' && file.startsWith('content:'))
			)
				throw Error('format');
			if (typeof file !== 'string' && file.size > 16 * 1024 ** 2) throw Error('format');
			const bytes =
				typeof file === 'string'
					? await withSelectedFile(file, async (path) => {
							if ((await stat(path)).size > 16 * 1024 ** 2) throw Error('format');
							return readFile(path);
						})
					: new Uint8Array(await file.arrayBuffer());
			if (revision !== generation) return;
			values = parseEdition(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
		} catch (e) {
			if (revision !== generation) return;
			const [key, ...info] = String(e instanceof Error ? e.message : 'format').split(' ');
			error = ['format', 'entry', 'reference', 'duplicate', 'empty'].includes(key)
				? $l[key as ImportIssue]() + ' ' + info.join(' ')
				: $l.format();
		} finally {
			if (revision === generation) loading = false;
		}
	}
	onMount(() => {
		if (!json || !('__TAURI_INTERNALS__' in window)) return;
		const stop = getCurrentWebview().onDragDropEvent((e) => {
			if (!globalState.uiState.isSettingsOpen && e.payload.type === 'drop' && e.payload.paths[0])
				void load(e.payload.paths[0]);
		});
		return () => {
			generation++;
			void stop.then((fn) => fn());
		};
	});
	/** @returns {Promise<void>} Dialogue natif compatible avec les URI Android. */
	async function pick() {
		try {
			const file = await open({
				multiple: false,
				directory: false,
				filters: [{ name: 'JSON', extensions: ['json'] }]
			});
			if (file) await load(file);
		} catch {
			error = $l.invalid();
		}
	}
	/** @returns {Promise<void>} Installation indépendante ou ajout au projet. */
	async function confirm() {
		if (!ready) return;
		if (full && values) {
			const entry = edition;
			loading = true;
			try {
				await installPersonal(entry, values);
				installed(entry);
				toast.success($l.installed());
			} catch {
				error = $l.invalid();
			} finally {
				loading = false;
			}
		} else await add([edition], values ?? {});
	}
</script>

<div class="personal">
	<div class="fields">
		{#if json}
			<div class="switch">
				<button
					class:active={!full}
					onclick={() => {
						full = false;
						agree = false;
					}}>{$l.project()}</button
				><button
					class:active={full}
					onclick={() => {
						full = true;
						agree = false;
					}}>{$l.full()}</button
				>
			</div>
			<p>{full ? $l.fullHelp() : refs.length ? $l.projectHelp() : $l.emptyProject()}</p>
			<button
				class="drop"
				onclick={pick}
				ondragover={(e) => e.preventDefault()}
				ondrop={(e) => {
					e.preventDefault();
					if (e.dataTransfer?.files[0]) load(e.dataTransfer.files[0]);
				}}><Icon name="Upload" size={23} />{name || $l.pick()}<small>{$l.drop()}</small></button
			>
			<button
				class="install"
				disabled={!targets.length}
				onclick={() =>
					ExportFileService.saveTextFile('translation.json', template(targets), 'JSON')
						.then((path) => toast.success(path))
						.catch(() => (error = $l.invalid()))}><Icon name="Download" />{$l.template()}</button
			>
			<details>
				<summary>JSON</summary>
				<pre dir="ltr">{template(targets.slice(0, 1))}</pre>
			</details>
			{#if values}
				<p>{$l.matched()} {report.matched} / {targets.length} {$l.extra()} {report.extra}</p>
				{#if report.missing.length}<details>
						<summary>{$l.missing()} {report.missing.length}</summary>
						<p dir="ltr">{report.missing.join(', ')}</p>
					</details>
					{#if !full && report.matched}<label class="accept"
							><input type="checkbox" bind:checked={agree} />{$l.agree()}</label
						>{/if}{/if}
				{#if !full && complete}<button onclick={() => (full = true)}
						>{$l.install()} {$l.full()}</button
					>{/if}
			{/if}
		{:else}<h2>{$l.write()}</h2>
			<p>{$l.hint()}</p>{/if}
		<label
			>{$l.language()}<Select
				class="w-full"
				bind:value={choice}
				options={[
					...order.ordered.map((value) => {
						const disabled = !full && blocked(value);
						return {
							value,
							disabled,
							label: order.display[value] + (disabled ? ' ' + $l.languageUsed() : '')
						};
					}),
					{ value: '', label: $l.otherLanguage() }
				]}
			/></label
		>
		{#if !choice}
			<label>{$l.otherLanguage()}<input bind:value={custom} dir="auto" maxlength="80" /></label>
			{#if !known}<label
					>{$l.direction()}<Select
						class="w-full"
						bind:value={direction}
						options={[
							{ value: 'ltr', label: 'LTR' },
							{ value: 'rtl', label: 'RTL' }
						] as const}
					/></label
				>{/if}
		{/if}
		{#if duplicate}<div class="notice" role="status">
				{$l.languageUsed()}
			</div>{:else if language && !validName}<div class="notice">{$l.invalid()}</div>{/if}
		<label
			>{$l.name()}
			{full ? '' : ' ' + $l.optional()}<input
				maxlength="120"
				bind:value={title}
				placeholder={$l.own()}
				dir="auto"
			/></label
		>
		{#if error}<div class="notice" role="alert">{error}</div>{/if}
	</div>
	<Preview
		editions={[edition]}
		refs={full ? corpus : refs}
		values={values ?? {}}
		languages={order.display}
	/>
</div>
<footer>
	<button onclick={back}>{$LL.common.cancel()}</button><button
		class="primary"
		disabled={!ready}
		onclick={confirm}>{full ? $l.install() : $l.add()}</button
	>
</footer>
