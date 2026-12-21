<script lang="ts">
	import PanelExtension from '$lib/components/projectEditor/PanelExtension.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import CloseButton from '$lib/components/shared/CloseButton.svelte';
	import { capabilities } from '$lib/platform/capabilities';
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { workspaceMedia, touchTimeline } from '$lib/i18n/touchTimeline';
	import { actionLabel, shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import type { Snippet } from 'svelte';
	import DownloadFromQuranicUniversalAudioSection from './DownloadFromQuranicUniversalAudioSection.svelte';
	import DownloadFromYouTubeSection from './DownloadFromYouTubeSection.svelte';
	import ProjectAssetSection from './ProjectAssetSection.svelte';
	import StockMediaLibrary from './StockMediaLibrary.svelte';

	type Source = 'project' | 'stock' | 'recitation' | 'link';
	let {
		children,
		browsing = $bindable(),
		editable,
		inspecting,
		visible
	}: {
		children: Snippet;
		browsing: boolean;
		editable: boolean;
		inspecting: boolean;
		visible: boolean;
	} = $props();
	const compact = $derived(display.compact);
	const preferences = $derived(globalState.currentProject!.projectEditorState);
	let menu: ReturnType<typeof ContextMenu>;
	const titles = $derived({
		project: $workspaceMedia.media(),
		stock: compact ? $workspaceMedia.stock() : $LL.editor.stockMedia(),
		recitation: compact ? $workspaceMedia.shortRecitation() : $workspaceMedia.recitation(),
		link: compact ? $workspaceMedia.shortLink() : $workspaceMedia.link()
	});
	const recitationProject = $derived(globalState.currentProject?.kind === 'recitation');
	const tabs = $derived(
		(Object.keys(titles) as Source[]).filter(
			(key) =>
				(key !== 'project' || compact) &&
				(key !== 'recitation' || recitationProject) &&
				(key !== 'link' || capabilities.youtubeDownload)
		)
	);
	const source = $derived(
		tabs.includes(preferences.mediaSource) ? preferences.mediaSource : 'stock'
	);
	let recitationLoaded = $state(false);
	$effect(() => {
		if (source === 'recitation') recitationLoaded = true;
	});
	const context = $derived(!compact && (editable || preferences.videoPreview.showLayers));
	/** Ouvre la même source depuis l’import et depuis le panneau. @param {Source} key Onglet demandé. @returns {void} */
	export function show(key: Source): void {
		preferences.mediaSource = key;
		preferences.videoPreview.showLayers = false;
		browsing = true;
		if (!compact) inspector.open = true;
	}
</script>

<div class="media-dock">
	{#if !compact || !inspecting}
		<nav use:choiceKeys>
			{#if context}
				{#if editable}
					<button
						aria-pressed={inspecting && !preferences.videoPreview.showLayers}
						onclick={() => {
							browsing = false;
							preferences.videoPreview.showLayers = false;
						}}>{$touchTimeline.inspector()}</button
					>
				{/if}
				<button
					aria-pressed={preferences.videoPreview.showLayers}
					title={shortcutTitle(
						actionLabel('TOGGLE_LAYERS'),
						globalState.settings?.shortcuts.VIDEO_PREVIEW.TOGGLE_LAYERS.keys
					)}
					onclick={() => {
						browsing = false;
						preferences.videoPreview.showLayers = true;
					}}>{actionLabel('TOGGLE_LAYERS')}</button
				>
				<div class="flex flex-[1.4] min-w-0">
					<button aria-pressed={!inspecting} onclick={() => show(source)} title={titles[source]}
						><span class="truncate">{titles[source]}</span></button
					>
					<button
						class="chevron"
						aria-label={$LL.common.actions()}
						onclick={(event) => menu.show(event)}><Icon name="ChevronDown" size={14} /></button
					>
				</div>
			{:else}
				{#each tabs as key (key)}
					<button aria-pressed={source === key} onclick={() => show(key)}
						>{#if compact}<Icon
								name={{ project: 'FolderOpen', stock: 'Images', recitation: 'Mic', link: 'Link2' }[
									key
								]}
								size={14}
							/>{/if}{titles[key]}</button
					>
				{/each}
			{/if}
			{#if !display.compact}
				<PanelExtension end />
				<CloseButton
					label={$LL.common.close() + ' ' + $workspaceMedia.right()}
					onclick={() => (inspector.open = false)}
				/>{/if}
		</nav>
	{/if}
	<section hidden={!inspecting}>
		{#if inspecting}{@render children()}{/if}
	</section>
	{#if compact}<section hidden={source !== 'project' || inspecting}>
			<ProjectAssetSection openSource={show} />
		</section>{/if}
	<section hidden={source !== 'stock' || inspecting}>
		<StockMediaLibrary active={visible && !inspecting && source === 'stock'} />
	</section>
	{#if recitationProject && recitationLoaded}
		<section class="form" hidden={source !== 'recitation' || inspecting}>
			<DownloadFromQuranicUniversalAudioSection />
		</section>
	{/if}
	{#if capabilities.youtubeDownload}
		<section class="form" hidden={source !== 'link' || inspecting}>
			<DownloadFromYouTubeSection />
		</section>
	{/if}
</div>
<ContextMenu bind:this={menu}>
	{#each tabs as key (key)}<Item onclick={() => show(key)}>{titles[key]}</Item>{/each}
</ContextMenu>

<style>
	.media-dock {
		height: 100%;
		display: flex;
		flex-direction: column;
		container-type: inline-size;
	}
	nav {
		display: flex;
		min-height: var(--panel-header);
		align-items: center;
		border-bottom: 1px solid var(--border-color);
		padding: 0 6px;
	}
	button {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 5px;
		flex: 1;
		min-width: 0;
		padding: 3px;
		font-size: 12px;
		line-height: 1.15;
		color: var(--text-secondary);
		border-bottom: 2px solid transparent;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	button:hover {
		color: var(--accent-primary);
	}
	.chevron {
		flex: 0 0 23px;
	}
	section {
		flex: 1;
		min-height: 0;
	}
	.form {
		padding: var(--panel-pad);
		overflow: auto;
	}
	@container (width >= 340px) {
		button {
			font-size: 13px;
		}
	}
	@media (max-height: 820px) {
		nav {
			min-height: var(--panel-header);
		}
	}
</style>
