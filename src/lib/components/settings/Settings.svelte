<script module lang="ts">
	import type { Draft } from '$lib/services/app/feedback';

	// L'accueil utilise l'état d'interface. Un projet fermé peut libérer ses pièces jointes.
	const sessionDrafts = new WeakMap<object, { bug: Draft; idea: Draft }>();
</script>

<script lang="ts">
	import { tick, onDestroy, untrack } from 'svelte';
	import { setupMobileModalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { desktopShortcuts, isWindows, isAndroid } from '$lib/platform/capabilities';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { preferences as t } from '$lib/i18n/preferences';
	import Icon from '../shared/Icon.svelte';
	import LanguageSwitcher from '../shared/LanguageSwitcher.svelte';
	import Support, { openSupportLink } from './Support.svelte';
	import Appearance from './Appearance.svelte';
	import ShortcutsManager from './ShortcutsManager.svelte';
	import DefaultValuesSettings from './DefaultValuesSettings.svelte';
	import AiKeySettings from './AiKeySettings.svelte';
	import TranscriptKeySettings from './TranscriptKeySettings.svelte';
	import AiBatchSettings from './AiBatchSettings.svelte';
	import HuggingFaceAccountSettings from './HuggingFaceAccountSettings.svelte';
	import QuranIntegrationSettings from './QuranIntegrationSettings.svelte';
	import Resources from './Resources.svelte';
	import MediaDependencies from './MediaDependencies.svelte';
	import BackupSettings from './BackupSettings.svelte';
	import About from './About.svelte';
	import LegacyMigration from '../home/LegacyMigration.svelte';
	import type { discover } from '$lib/services/project/migration/transfer';
	import Feedback from './Feedback.svelte';
	import { createDraft } from '$lib/services/app/feedback';

	let { resolve }: { resolve: (result: boolean) => void } = $props();
	type Tab = typeof globalState.uiState.settingsTab;
	const mobile = $derived(display.compact);
	const ui = globalState.uiState;
	const owner = $derived(globalState.currentProject);
	const drafts = $derived.by(() => {
		const project = owner;
		const key = project ?? ui;
		const saved = sessionDrafts.get(key);
		let forms = $state({
			bug: saved?.bug ?? createDraft(),
			idea: saved?.idea ?? createDraft(),
			review: createDraft()
		});
		sessionDrafts.set(key, { bug: forms.bug, idea: forms.idea });
		return { project, forms };
	});
	const source = untrack(() => ui.feedbackSource);
	onDestroy(() => {
		ui.feedbackSource = 'settings_support';
	});
	const ai = ['ai-key', 'transcript-key', 'ai-batches'] as const;
	const accounts = ['hugging-face', 'quran-foundation'] as const;
	const resources: Tab[] = isWindows ? ['media-dependencies', 'resources'] : ['resources'];
	let index = $state(!ui.openSettingsSectionDirectly);
	let query = $state('');
	let migration = $state.raw<Awaited<ReturnType<typeof discover>> | 'previews'>();
	let search: HTMLInputElement;
	let panel: HTMLDivElement;
	let content: HTMLElement;

	$effect(() => {
		if (mobile) return setupMobileModalSheet(panel, () => resolve(false));
	});
	const tab = $derived<Tab>(ui.settingsTab === 'contact' ? 'about' : ui.settingsTab);
	const list = $derived(mobile && index);
	const names = $derived({ ...$t, shortcuts: $LL.settings.shortcuts });
	const sections = $derived([
		{ title: '', items: [['support', 'Heart', 'support']] },
		{
			title: $t.prefs(),
			items: [
				['look', 'Palette', 'theme'],
				['edit', 'Clapperboard', 'default-values'],
				...(desktopShortcuts ? [['shortcuts', 'Keyboard', 'shortcuts']] : [])
			]
		},
		{
			title: $t.tools(),
			items: [
				['ai', 'Spark', ai[0]],
				['account', 'User', accounts[0]],
				['files', 'Download', resources[0]],
				['data', 'Archive', 'backup']
			]
		},
		{
			title: 'Quran Caption',
			items: [
				['bug', 'Bug', 'bug'],
				['idea', 'Bulb', 'idea'],
				['help', 'Help', 'about']
			]
		}
	] as { title: string; items: [keyof typeof names, string, Tab][] }[]);
	const groups = $derived([
		{ ids: ai, labels: [$t.text(), $t.audio(), $t.queries()] },
		{ ids: accounts, labels: ['Hugging Face', 'Quran.com'] },
		{ ids: resources, labels: isWindows ? [$t.media(), $t.quran()] : [$t.quran()] }
	]);
	const group = $derived(groups.find((g) => g.ids.some((id) => id === tab)));
	const root = $derived(
		group?.ids[0] ?? (tab === 'notifications' || tab === 'user-interface' ? 'theme' : tab)
	);
	const heading = $derived(
		sections.flatMap((s) => s.items).find((i) => i[2] === root)?.[0] ?? 'review'
	);
	type Result = [Tab, string, string, string?];
	const targets = $derived([
		['theme', $LL.settings.theme(), 'themes', 'dark light blue green sepia neon'],
		['theme', $LL.common.language(), 'language', 'language langue'],
		['theme', $LL.settings.editorPanelScale(), 'ui-size', 'zoom scale taille'],
		['theme', $LL.settings.intensity(), 'intensity'],
		['theme', $LL.settings.dimmedModalBackdrop(), 'backdrop', 'blur flou'],
		...(!isAndroid ? [['notifications', $LL.settings.notifications(), 'notifications']] : []),
		...(display.compact
			? [['user-interface', $LL.settings.userInterface(), 'density', 'density densité']]
			: []),
		['default-values', $LL.settings.showTimelineVideoThumbnails(), 'thumbnail', 'timeline'],
		['default-values', $t.duration(), 'transition', 'transition fade fondu'],
		['default-values', $LL.settings.defaultExportFileName(), 'filename', 'variables'],
		['default-values', $LL.settings.defaultYouTubeMetadata(), 'youtube'],
		[
			'ai-key',
			$t.text() + ' · ' + $LL.editor.speechToText.provider(),
			'provider',
			'OpenAI Chat Gemini OpenRouter DeepSeek Groq translation traduction'
		],
		['ai-key', $LL.settings.aiApiKeyLabel(), 'api-key', 'API'],
		['ai-key', $LL.settings.textAiEndpoint(), 'endpoint', 'endpoint URL'],
		['ai-key', $LL.settings.modelLabelSpan(), 'model', 'model'],
		['ai-key', $LL.export.advancedSettings() + ' · ' + $LL.settings.reasoningEffort(), 'advanced'],
		['transcript-key', $t.audio() + ' · Groq', 'groq', 'Speech audio API'],
		['transcript-key', $t.audio() + ' · ElevenLabs', 'elevenlabs', 'Speech audio API'],
		['ai-batches', $t.queries(), '', 'batch lots'],
		['hugging-face', 'Hugging Face', '', 'GPU segmentation'],
		['quran-foundation', 'Quran.com', '', 'Reflect'],
		['resources', $t.quran(), '', 'QPC polices fonts riwayat traductions'],
		...(isWindows ? [['media-dependencies', $t.media(), '', 'FFmpeg FFprobe yt-dlp Deno']] : []),
		['support', $t.crypto(), 'wallets', 'Bitcoin BTC Ethereum ETH SOL USDT'],
		['support', 'PayPal · Ko-fi', ''],
		['support', 'Discord', 'community'],
		['backup', $LL.settings.importBackup(), '', 'JSON'],
		['review', $t.review(), '']
	] as Result[]);
	/** @param {string} value Texte recherché. @returns {string} Clé sans accents. */
	function normalize(value: string) {
		return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
	}
	const matches = $derived(
		query.trim()
			? [
					...sections.flatMap((s) =>
						s.items.map(([label, , id]): Result => [id, names[label](), ''])
					),
					...targets
				].filter(([, label, , keywords = '']) =>
					normalize(query)
						.split(/\s+/)
						.every((word) => normalize(label + ' ' + keywords).includes(word))
				)
			: []
	);
	/** @param {Tab} id Destination. @param {string} target Réglage recherché. @returns {Promise<void>} */
	async function go(id: Tab, target = '') {
		if (isAndroid && id === 'review') {
			return openSupportLink(
				'https://play.google.com/store/apps/details?id=com.qurancaption',
				$t.review()
			);
		}
		ui.settingsTab = id;
		index = false;
		query = '';
		await tick();
		if (!content) return;
		content.scrollTop = 0;
		const node = target
			? content.querySelector<HTMLElement>('[data-setting="' + target + '"]')
			: null;
		if (node) {
			if (node instanceof HTMLDetailsElement) node.open = true;
			node.scrollIntoView({ block: 'center' });
			node
				.querySelector<HTMLElement>('input,select,button,textarea')
				?.focus({ preventScroll: true });
		} else content.focus({ preventScroll: true });
	}
	/** @returns {void} Revient à la liste avant de fermer sur téléphone. */
	function back() {
		if (query) query = '';
		else if (mobile && !index) {
			index = true;
			void tick().then(() =>
				document.querySelector<HTMLElement>('.navrow[aria-current="page"]')?.focus()
			);
		} else resolve(false);
	}
	/** @param {KeyboardEvent} event Touche dans les paramètres. @returns {void} */
	function keys(event: KeyboardEvent) {
		if (
			event.defaultPrevented ||
			migration ||
			document.querySelector('[data-update-modal]') ||
			(event.target instanceof Element && event.target.closest('[data-shortcut-capture]'))
		)
			return;
		if (event.key === 'Escape') {
			event.preventDefault();
			back();
		} else if (
			event.key === '/' &&
			!list &&
			!mobile &&
			!(event.target instanceof Element && event.target.closest('input,textarea,[contenteditable]'))
		) {
			event.preventDefault();
			search.focus();
		}
	}
</script>

<svelte:window onkeydown={keys} />
{#snippet navigation()}
	<label class="search"
		><Icon name="Search" size={15} /><input
			bind:this={search}
			bind:value={query}
			type="search"
			placeholder={$t.search()}
			aria-label={$t.search()}
			onkeydown={(e) => {
				if (e.key === 'Enter' && matches[0]) void go(matches[0][0], matches[0][2]);
			}}
		/>{#if !mobile}<kbd>/</kbd>{/if}</label
	>
	<nav>
		{#if query.trim()}
			{#each matches as [id, label, target]}<button class="navrow" onclick={() => go(id, target)}
					>{label}</button
				>{:else}<p>{$t.none()}</p>{/each}
		{:else}
			{#if mobile}<Support brief {go} />{/if}
			{#each sections as section}
				{#if section.title}<h3>{section.title}</h3>{/if}
				{#each section.items as [key, icon, id]}
					{#if !mobile || id !== 'support'}
						<button
							class="navrow"
							class:don={id === 'support'}
							aria-current={id === root ? 'page' : undefined}
							onclick={() => go(id)}
						>
							<svg width="17" height="17" aria-hidden="true"
								><use href={'/ui/icons/settings-icons.svg#' + icon} /></svg
							>{names[key]()}
							{#if mobile}<span class="ms-auto rtl-mirror"><Icon name="ChevronRight" /></span>{/if}
						</button>
					{/if}
				{/each}
			{/each}
		{/if}
	</nav>
	{#if !mobile}<div class="language"><LanguageSwitcher /></div>{/if}
{/snippet}
<div
	class="preferences"
	bind:this={panel}
	inert={!!migration}
	role="dialog"
	aria-modal="true"
	aria-label={$LL.settings.settings()}
	use:androidBackButton={back}
>
	{#if !mobile}<aside>
			<div class="brand"><img src="favicon.png" alt="" width="27" />{$LL.settings.settings()}</div>
			{@render navigation()}
		</aside>{/if}
	<div class="main">
		<header>
			{#if list}<img src="favicon.png" alt="" width="25" />{:else if mobile}<button
					aria-label={$LL.common.back()}
					onclick={back}
					class="rtl-mirror"><Icon name="ArrowLeft" /></button
				>{/if}
			<h2>{list ? $LL.settings.settings() : names[heading]()}</h2>
			{#if list}<div class="language"><LanguageSwitcher /></div>{/if}
			<button aria-label={$LL.common.close()} onclick={() => resolve(false)}
				><Icon name="X" /></button
			>
		</header>
		<div class="body" data-settings-content bind:this={content} tabindex="-1">
			{#if list}{@render navigation()}
			{:else}
				{#if group && group.ids.length > 1}<div class="tabs">
						{#each group.ids as id, i}<button aria-pressed={tab === id} onclick={() => go(id)}
								>{group.labels[i]}</button
							>{/each}
					</div>{/if}
				{#if tab === 'support'}<Support {go} />
				{:else if root === 'theme'}<Appearance />
				{:else if tab === 'default-values'}{#key owner}<DefaultValuesSettings />{/key}
				{:else if tab === 'shortcuts' && desktopShortcuts}{#key $locale}<ShortcutsManager />{/key}
				{:else if tab === 'ai-key'}<AiKeySettings />
				{:else if tab === 'transcript-key'}<TranscriptKeySettings />
				{:else if tab === 'ai-batches'}<AiBatchSettings />
				{:else if tab === 'hugging-face'}<HuggingFaceAccountSettings />
				{:else if tab === 'quran-foundation'}<QuranIntegrationSettings />
				{:else if tab === 'media-dependencies' && isWindows}<MediaDependencies />
				{:else if tab === 'resources'}<Resources />
				{:else if tab === 'backup'}<BackupSettings />
				{:else if tab === 'bug' || tab === 'idea' || tab === 'review'}
					{#key drafts}{#key tab}<Feedback
								type={tab}
								bind:draft={drafts.forms[tab]}
								owner={drafts.project}
								{source}
							/>{/key}{/key}
				{:else}
					<About {go} migrate={(scan) => (migration = scan)} />
				{/if}
			{/if}
		</div>
	</div>
</div>
{#if migration === 'previews'}
	<LegacyMigration automatic={false} previewsOnly close={() => (migration = undefined)} />
{:else if migration}
	<LegacyMigration automatic={false} initial={migration} close={() => resolve(false)} />
{/if}

<style>
	.preferences {
		display: flex;
		width: min(1076px, 96vw);
		height: min(754px, calc(100dvh - var(--titlebar-height) - 24px));
		font-size: 13px;
		border: 1px solid var(--border-color);
		border-radius: 12px;
		background: var(--bg-secondary);
		color: var(--text-primary);
		overflow: hidden;
		box-shadow: 0 24px 70px #0005;
	}
	aside,
	.main {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	aside {
		width: 247px;
		flex: none;
		border-inline-end: 1px solid var(--border-color);
		background: var(--bg-primary);
	}
	.main,
	.body,
	nav {
		flex: 1;
		min-height: 0;
	}
	header,
	.brand {
		display: flex;
		align-items: center;
		height: 63px;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.03em;
		padding-inline: 29px 15px;
		gap: 11px;
		flex: none;
	}
	header {
		border-bottom: 1px solid var(--border-color);
	}
	.brand {
		padding-inline: 22px;
	}
	header button {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		color: var(--text-secondary);
		border-radius: 6px;
	}
	header h2 {
		margin-inline-end: auto;
	}
	.body,
	nav {
		overflow: auto;
		overscroll-behavior: contain;
	}
	.body {
		padding: 24px 29px;
		outline: none;
	}
	.body :global {
		.pref-heading {
			font-size: 15px;
			font-weight: 620;
			letter-spacing: -0.018em;
			padding-bottom: 9px;
		}
		.pref-desc,
		.pref-sub {
			color: var(--text-secondary);
			line-height: 1.55;
		}
		.pref-desc {
			margin: 5px 0 14px;
			max-width: 640px;
		}
		.pref-sub {
			font-size: 12px;
			margin-top: 3px;
			max-width: 395px;
		}
		.pref-row,
		.pref-entry {
			display: flex;
			align-items: center;
			width: 100%;
			gap: 16px;
			padding: 15px 0;
			border-bottom: 1px solid var(--border-color);
		}
		.pref-row:last-child {
			border-bottom: 0;
		}
		.pref-row > div,
		.pref-entry > span {
			flex: 1;
			min-width: 0;
			overflow-wrap: anywhere;
		}
		.pref-row > svg,
		.pref-entry > svg:first-child {
			color: var(--accent-primary);
			flex: none;
		}
		.pref-entry {
			gap: 13px;
			padding: 14px 10px;
			line-height: 1.35;
			font-weight: 540;
			text-align: start;
		}
		.pref-entry:hover {
			background: var(--bg-accent);
		}
		.pref-entry > svg:last-child {
			color: var(--text-secondary);
		}
		.pref-action {
			padding: 8px 13px;
			background: var(--bg-accent);
			color: var(--text-primary);
			border-radius: 6px;
			min-height: 35px;
			font-size: 12.5px;
			font-weight: 540;
			line-height: 1.35;
			max-width: 100%;
			overflow-wrap: anywhere;
		}
		.pref-action.primary {
			background: var(--accent-primary);
			color: var(--text-on-accent);
			font-weight: 620;
		}
		.pref-action:enabled:hover {
			filter: brightness(1.12);
		}
		.pref-action:disabled {
			opacity: 0.6;
		}
		@media (width < 64rem) {
			.pref-row {
				gap: 8px;
				padding-block: 14px;
			}
			.pref-row .pref-sub {
				font-size: 11.5px;
			}
			.pref-action {
				min-height: 42px;
				font-size: 12px;
			}
		}
	}
	.search {
		display: flex;
		align-items: center;
		gap: 9px;
		margin: 2px 15px 15px;
		border-radius: 6px;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		padding: 0 10px;
		height: 36px;
		color: var(--text-thirdly);
		flex: none;
	}
	.search:focus-within {
		border-color: var(--accent-primary);
		box-shadow: 0 0 0 1px var(--accent-primary);
	}
	.search input {
		outline: none;
		box-shadow: none;
		background: none;
		border: none;
		min-width: 0;
		flex: 1;
		padding: 0;
		color: var(--text-primary);
		font-size: 13px;
	}
	kbd {
		border: 1px solid var(--border-color);
		padding: 0 5px;
		border-radius: 4px;
	}
	nav {
		padding: 0 12px 15px;
	}
	.navrow {
		width: 100%;
		text-align: start;
		display: flex;
		align-items: center;
		color: var(--text-secondary);
		gap: 12px;
		padding: 8px 12px;
		min-height: 36px;
		margin-bottom: 2px;
		border-radius: 6px;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.navrow svg {
		flex: none;
	}
	.navrow:hover,
	header button:hover,
	.tabs button[aria-pressed='true'] {
		background: var(--bg-accent);
	}
	.navrow[aria-current] {
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
		color: var(--accent-primary);
		font-weight: 600;
	}
	.don[aria-current] {
		background: #ff96b91e;
		color: color-mix(in srgb, #ff83ae 80%, var(--text-primary));
	}
	h3 {
		text-transform: uppercase;
		letter-spacing: 0.09em;
		font-size: 10px;
		color: var(--text-thirdly);
		font-weight: 700;
		margin: 19px 12px 7px;
	}
	.language {
		padding: 6px 15px;
		border-top: 1px solid var(--border-color);
	}
	.don svg {
		color: #eb78a1;
	}
	.language :global(label) {
		display: none;
	}
	.language :global(select) {
		background: var(--bg-primary);
		border: 0;
	}
	.tabs {
		display: flex;
		margin-block: 0 18px;
		flex-wrap: wrap;
		border-bottom: 1px solid var(--border-color);
		gap: 14px;
	}
	.tabs button {
		padding: 0 4px 12px;
		color: var(--text-secondary);
		border-radius: 6px;
	}
	.tabs button[aria-pressed='true'] {
		border-bottom: 2px solid currentColor;
		border-radius: 0;
		background: none;
		color: var(--accent-primary);
	}
	@media (width<64rem) {
		header {
			height: 64px;
			padding: 12px 12px 0;
			gap: 8px;
			font-size: 16px;
		}
		.body {
			padding: 16px;
			scrollbar-width: none;
		}
		.body::-webkit-scrollbar {
			display: none;
		}
		.search {
			margin: 0 0 14px;
			height: 39px;
			background: var(--bg-primary);
		}
		nav {
			overflow: visible;
			padding: 0;
		}
		.navrow {
			padding-inline: 3px;
			min-height: 46px;
			border-bottom: 1px solid var(--border-color);
			border-radius: 0;
			margin: 0;
		}
		h3 {
			margin-inline: 2px;
		}
		.language {
			border: 0;
			padding: 0;
			color: var(--accent-primary);
		}
		.language :global(select) {
			color: inherit;
			background: var(--bg-secondary);
		}
		.tabs {
			font-size: 12px;
		}
	}
</style>
