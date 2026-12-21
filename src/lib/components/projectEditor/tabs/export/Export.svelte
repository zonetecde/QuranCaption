<script lang="ts">
	import { isAndroid } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Divider from '../../ResizableDivider.svelte';
	import ExportVideo from './ExportVideo.svelte';
	import ExportSettings from './ExportSettings.svelte';
	import ExportImages from './ExportImages.svelte';
	import ExportProjectData from './ExportProjectData.svelte';
	import ExportSubtitles from './ExportSubtitles.svelte';
	import ExportYtbChapters from './ExportYtbChapters.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const opts = $derived(globalState.getExportState);
	const choice = $derived(opts.selectedChoice);
	let output = $state(false);
	let width = $state(1440);
	const left = $derived(
		Math.min(width * 0.32, layout.exportLeft || Math.max(298, Math.min(366, width * 0.21)))
	);
	const right = $derived(
		Math.min(width * 0.32, layout.exportRight || Math.max(306, Math.min(384, width * 0.215)))
	);
	$effect(() => {
		void choice;
		output = false;
		if (
			(isAndroid && choice === 'images') ||
			(globalState.currentProject?.kind === 'speech' &&
				(choice === 'thumbnail' || choice === 'chapters'))
		)
			opts.selectedChoice = 'video';
	});
</script>

<div
	class="export-desk"
	class:output
	bind:clientWidth={width}
	style:--left={left + 'px'}
	style:--right={right + 'px'}
	use:androidBackButton={() => {
		if (output) output = false;
		else document.getElementById('export-mode')?.click();
	}}
>
	{#key globalState.currentProject}
		{#if choice === 'subtitles'}<ExportSubtitles />
		{:else if choice === 'chapters' && globalState.currentProject?.kind !== 'speech'}<ExportYtbChapters
			/>
		{:else if choice === 'project'}<ExportProjectData />
		{:else if choice === 'images' && !isAndroid}<ExportImages />
		{:else if choice === 'thumbnail' && globalState.currentProject?.kind !== 'speech'}<ExportSettings
			/>
		{:else}<ExportVideo />{/if}
	{/key}
	<div class="split a">
		<Divider
			orientation="vertical"
			min={260}
			max={Math.min(width * 0.32, 550)}
			displayedValue={left}
			bind:value={layout.exportLeft}
			dataTestId="export-panel-resizer"
		/>
	</div>
	<div class="split b">
		<Divider
			orientation="vertical"
			reverse
			min={260}
			max={Math.min(width * 0.32, 550)}
			displayedValue={right}
			bind:value={layout.exportRight}
		/>
	</div>
	<div class="panels">
		<button aria-pressed={!output} onclick={() => (output = false)}
			><Icon name={choice === 'thumbnail' ? 'Image' : 'Scissors'} />{choice === 'thumbnail'
				? $LL.export.thumbnailTemplates()
				: choice === 'video' || choice === 'images'
					? $LL.export.desk.range()
					: $LL.export.contentSelection()}</button
		><button aria-pressed={output} onclick={() => (output = true)}
			><Icon name="SlidersHorizontal" />{choice === 'thumbnail'
				? $LL.export.thumbnailSummary()
				: $LL.export.desk.output()}</button
		>
	</div>
</div>

<style>
	.export-desk {
		--line: var(--border-color);
		--blue: var(--accent-primary);
		--active: color-mix(in srgb, var(--blue) 16%, var(--bg-secondary));
		display: grid;
		grid-template-columns: var(--left) 1px minmax(0, 1fr) 1px var(--right);
		grid-template-rows: minmax(0, 1fr) auto;
		grid-template-areas: 'l a c b r' 'l a c b f';
		height: 100%;
		min-height: 0;
		background: var(--bg-primary);
		font-size: 13px;
		color: var(--text-primary);
	}
	.split {
		display: flex;
		justify-content: center;
		z-index: 2;
		background: var(--line);
	}
	.a {
		grid-area: a;
	}
	.b {
		grid-area: b;
	}
	.panels {
		display: none;
	}
	.export-desk :global(.left) {
		grid-area: l;
	}
	.export-desk :global(.right) {
		grid-area: r;
	}
	.export-desk :global(.center) {
		grid-area: c;
		overflow: auto;
		min-width: 0;
		min-height: 0;
		background: color-mix(in srgb, var(--bg-primary) 88%, black);
	}
	.export-desk :global(aside) {
		background: var(--bg-secondary);
		min-height: 0;
		overflow: auto;
	}
	.export-desk :global(:is(aside, .center.copy) section),
	.export-desk :global(footer) {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 18px;
		border-bottom: 1px solid var(--line);
		min-width: 0;
	}
	.export-desk :global(footer) {
		background: var(--bg-secondary);
		grid-area: f;
		padding-block: 14px;
		border-top: 1px solid var(--line);
		max-height: 40dvh;
		overflow: auto;
		gap: 10px;
	}
	.export-desk :global(aside h2) {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 18px;
		font-size: 14px;
		font-weight: 600;
		min-height: 51px;
		border-bottom: 1px solid var(--line);
	}
	.export-desk :global(aside svg) {
		color: var(--blue);
	}
	.export-desk :global(aside p),
	.export-desk :global(small) {
		color: var(--text-thirdly);
		font-size: 12px;
		line-height: 1.55;
	}
	.export-desk :global(:is(aside, footer) button),
	.panels button {
		cursor: pointer;
		min-height: 32px;
		font-size: 12.5px;
		border-radius: 6px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		color: var(--blue);
	}
	.export-desk :global(:is(aside, footer) button:hover),
	.export-desk :global(button[aria-pressed='true']),
	.panels button[aria-pressed='true'] {
		background: var(--active);
		color: var(--blue);
	}
	.export-desk :global(:is(aside, footer) button.primary) {
		min-height: 40px;
		background: var(--blue);
		color: var(--text-on-accent);
		font-weight: 600;
		width: 100%;
	}
	.export-desk :global(:is(aside, footer) button:disabled) {
		opacity: 0.5;
		cursor: default;
	}
	.export-desk :global(.pair) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-width: 0;
	}
	.export-desk :global(aside label) {
		display: flex;
		flex-direction: column;
		gap: 7px;
		min-width: 0;
		font-size: 12.5px;
		color: var(--text-secondary);
	}
	.export-desk :global(aside label.pair) {
		flex-direction: row;
	}
	.export-desk
		:global(
			:is(
				aside input:not([type='checkbox'], [type='radio'], [type='range']),
				aside select,
				aside textarea,
				.center.copy textarea
			)
		) {
		background: var(--bg-primary);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 0 10px;
		width: 100%;
		min-width: 0;
		height: 38px;
		color: var(--text-primary);
		font-size: 13px;
	}
	.export-desk :global(aside select) {
		appearance: auto;
		cursor: pointer;
	}
	.export-desk :global(aside textarea) {
		height: 88px;
		padding: 8px;
	}
	.export-desk :global(aside .pair > input[type='number']) {
		width: 44%;
	}
	.export-desk :global(aside input[type='checkbox']) {
		appearance: none;
		flex: none;
		width: 34px;
		height: 19px;
		border-radius: 20px;
		background: var(--bg-accent);
		border: 1px solid var(--line);
		padding: 2px;
		cursor: pointer;
	}
	.export-desk :global(aside input[type='checkbox']::before) {
		display: block;
		content: '';
		height: 13px;
		width: 13px;
		border-radius: 50%;
		background: var(--text-primary);
	}
	.export-desk :global(aside input:checked) {
		background: var(--blue);
	}
	.export-desk :global(aside input:checked::before) {
		margin-inline-start: auto;
	}
	.export-desk :global(.seg) {
		display: flex;
		background: var(--bg-primary);
		border-radius: 8px;
		padding: 3px;
		gap: 2px;
	}
	.export-desk :global(.seg button) {
		flex: 1;
		padding: 2px;
		color: var(--text-secondary);
	}
	.export-desk :global(.seg button[aria-pressed='true']) {
		color: var(--blue);
	}
	.export-desk :global(.center.copy) {
		padding: 22px 30px;
	}
	@media (width<64rem) {
		.export-desk {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'c' 'p' 'l' 'f';
			grid-template-rows: 40% 40px minmax(0, 1fr) auto;
		}
		.split,
		.export-desk :global(.right),
		.output :global(.left) {
			display: none;
		}
		.output :global(.right) {
			display: block;
			grid-area: l;
		}
		.panels {
			grid-area: p;
			display: flex;
			border-block: 1px solid var(--line);
		}
		.panels button {
			flex: 1;
		}
		.export-desk :global(aside h2) {
			display: none;
		}
		.export-desk :global(aside section),
		.export-desk :global(footer),
		.export-desk :global(.center.copy) {
			padding: 12px;
			gap: 10px;
		}
		.export-desk :global(footer) {
			max-height: 27dvh;
			padding-bottom: max(10px, env(safe-area-inset-bottom));
		}
	}
	@media (width<64rem) and (orientation: landscape) {
		.export-desk {
			grid-template-columns: 1fr 44%;
			grid-template-areas: 'c p' 'c l' 'c f';
			grid-template-rows: 36px 1fr auto;
		}
	}
</style>
