<script lang="ts">
	import PanelRails from '../../PanelRails.svelte';
	import { workspaceWidths, previewSplit } from '$lib/constants/projectEditor';
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Divider from '../../ResizableDivider.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import { timelineMemory } from '../../timeline/timelineView.svelte';
	import ExportVideo from './ExportVideo.svelte';
	import ExportSettings from './ExportSettings.svelte';
	import ExportImages from './ExportImages.svelte';
	import ExportProjectData from './ExportProjectData.svelte';
	import ExportSubtitles from './ExportSubtitles.svelte';
	import ExportYtbChapters from './ExportYtbChapters.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	const opts = $derived(globalState.getExportState);
	const choice = $derived(opts.selectedChoice);
	// Toutes les destinations partagent le curseur, même celles sans timeline.
	$effect(() => {
		const project = globalState.currentProject;
		if (project?.kind !== 'speech') return;
		return () => {
			const { timeline, videoPreview } = project.projectEditorState;
			timelineMemory(project, false).preview = {
				cursor: timeline.cursorPosition,
				playing: videoPreview.isPlaying
			};
		};
	});
	let panel = $state<'range' | 'output' | null>(null);
	const output = $derived(panel === 'output');
	const expanded = $derived(panel !== null);
	const temporal = $derived(choice === 'video' || choice === 'images');
	let height = $state(0);
	const landscape = $derived(display.compact && display.orientation === 'landscape');
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const split = $derived(previewSplit(layout[splitKey], display.width, height));
	const sheetKey = $derived(landscape ? 'exportLandscapeSheet' : 'exportSheet');
	const sheet = $derived(Math.min(70, Math.max(24, layout[sheetKey] || 46)));

	$effect(() => {
		void choice;
		panel = null;
		if (
			(isAndroid && choice === 'images') ||
			(globalState.currentProject?.kind === 'speech' &&
				(choice === 'thumbnail' || choice === 'chapters'))
		)
			opts.selectedChoice = 'video';
	});

	$effect(() => {
		const panelRequest = globalState.uiState.searchPanel;
		if (display.compact && (panelRequest === 'range' || panelRequest === 'output'))
			panel = panelRequest;
	});
</script>

<div
	class="export-desk"
	class:output
	class:timeline-layout={temporal && !display.compact}
	class:temporal
	class:expanded
	bind:clientHeight={height}
	style:--split={split + '%'}
	style:--sheet={sheet + '%'}
	style:--left={grid.left + 'px'}
	style:--right={grid.right + 'px'}
	use:androidBackButton={() => {
		if (display.compact && expanded) panel = null;
		else document.getElementById('export-mode')?.click();
	}}
>
	{#if !display.compact}<PanelRails />{/if}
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
			onMinimize={() => (inspector.libraryOpen = false)}
			min={220}
			max={grid.leftMax}
			bind:value={() => grid.left, (value) => grid.setLeft(value)}
			dataTestId="export-panel-resizer"
		/>
	</div>
	<div class="split b">
		<Divider
			orientation="vertical"
			onMinimize={() => (inspector.open = false)}
			reverse
			min={250}
			max={grid.rightMax}
			bind:value={() => grid.right, (value) => grid.setRight(value)}
		/>
	</div>
	{#if display.compact && temporal}
		<Divider
			orientation={landscape ? 'vertical' : 'horizontal'}
			unit="percent"
			bind:value={layout[splitKey]}
			displayedValue={split}
			min={28}
			max={65}
			class="preview-divider"
		/>
		{#if expanded}
			<Divider
				orientation="horizontal"
				reverse
				unit="percent"
				bind:value={layout[sheetKey]}
				displayedValue={sheet}
				min={24}
				max={70}
				class="sheet-divider"
			/>
		{/if}
	{/if}
	<div class="panels">
		<button
			aria-pressed={temporal ? panel === 'range' : !output}
			onclick={() => {
				panel = temporal && panel !== 'range' ? 'range' : null;
			}}
			><Icon name={choice === 'thumbnail' ? 'Image' : 'Scissors'} />{choice === 'thumbnail'
				? $LL.export.thumbnailTemplates()
				: choice === 'video' || choice === 'images'
					? $LL.export.desk.range()
					: $LL.export.contentSelection()}</button
		><button
			aria-pressed={output}
			onclick={() => {
				panel = temporal && output ? null : 'output';
			}}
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
		--workspace-columns: var(--start-columns, var(--left) 1px) minmax(0, 1fr)
			var(--end-columns, 1px var(--right));
		&:where(:not(.timeline-layout)) {
			grid-template-columns: var(--workspace-columns);
			grid-template-rows: minmax(0, 1fr) auto;
			grid-template-areas: 'l a c b r' 'l a c b f';
		}
		height: 100%;
		min-height: 0;
		background: var(--bg-primary);
		font-size: var(--ui-label);
		color: var(--text-primary);
	}
	.export-desk:has(> :global(button.panel-start)) {
		--start-columns: auto 0px;
	}
	.export-desk:has(> :global(button.panel-end)) {
		--end-columns: 0px auto;
	}
	.export-desk > :global(button.panel-start) {
		grid-area: l;
	}
	.export-desk > :global(button.panel-end) {
		grid-area: r;
	}
	.export-desk:has(> :global(button.panel-start)) > :global(aside.left),
	.export-desk:has(> :global(button.panel-start)) > .a,
	.export-desk:has(> :global(button.panel-end)) > :global(:is(aside.right, .output-stack, footer)),
	.export-desk:has(> :global(button.panel-end)) > .b {
		display: none !important;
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
		max-height: min(36dvh, 220px);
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
		min-height: var(--panel-header);
		border-bottom: 1px solid var(--line);
	}
	.export-desk :global(aside svg) {
		color: var(--blue);
	}
	.export-desk :global(aside p),
	.export-desk :global(small) {
		color: var(--text-thirdly);
		font-size: var(--ui-meta);
		line-height: 1.55;
	}
	.export-desk :global(:is(aside, footer) button),
	.panels button {
		cursor: pointer;
		min-height: 32px;
		font-size: var(--ui-label);
		border-radius: var(--ui-radius);
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		color: var(--blue);
	}
	.export-desk :global(:is(aside, footer) button:enabled:hover) {
		background: var(--bg-accent);
		color: var(--text-primary);
	}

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
		opacity: 0.38;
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
		font-size: var(--ui-label);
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
		border-radius: var(--ui-radius);
		padding: 0 10px;
		width: 100%;
		min-width: 0;
		height: var(--control-height);
		color: var(--text-primary);
		font-size: var(--ui-label);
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
		.export-desk :global(aside h2:not(:has(button))) {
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

	@media (width>=64rem) {
		.temporal :global(aside h2) {
			padding-inline: clamp(8px, 12% - 17px, 18px);
			gap: 6px;
		}
		.temporal :global(.output-stack) {
			grid-area: r;
			display: flex;
			flex-direction: column;
			min-height: 0;
		}
		.temporal :global(aside.right) {
			flex: 1;
		}
		.temporal :global(footer) {
			flex: none;
		}
	}
	@media (width<64rem) {
		.temporal {
			position: relative;
			grid-template-areas: 'c' 'd' 't' 'p' 'f';
			grid-template-rows: var(--split) 1px minmax(0, 1fr) 40px auto;
		}
		.temporal :global(.preview-divider) {
			grid-area: d;
		}
		.temporal :global(aside) {
			display: none;
		}
		.temporal.expanded:not(.output) :global(aside.left),
		.temporal.expanded.output :global(aside.right) {
			display: block;
			position: absolute;
			grid-area: 1/1/5/-1;
			inset: auto 0 40px;
			height: var(--sheet);
			z-index: 42;
			border-radius: 16px 16px 0 0;
			box-shadow: 0 -8px 24px #0004;
		}
		.temporal :global(.sheet-divider) {
			position: absolute;
			grid-area: 1/1/5/-1;
			inset: auto 0 calc(var(--sheet) + 40px);
			z-index: 43;
		}
		.temporal :global(.sheet-divider::after) {
			content: '';
			position: absolute;
			top: 3px;
			left: 45%;
			width: 10%;
			height: 4px;
			background: var(--text-thirdly);
			border-radius: 8px;
		}
		.temporal :global(footer) {
			max-height: 20dvh;
			padding: 6px 12px;
		}
		.temporal :global(footer .action) {
			display: flex;
			gap: 12px;
			align-items: center;
		}
		.temporal :global(footer .action .pair) {
			flex: none;
		}
	}
	@media (width<64rem) and (orientation: landscape) {
		.temporal {
			grid-template-columns: var(--split) 1px minmax(0, 1fr);
			grid-template-areas: 'c d t' 'c d p' 'c d f';
			grid-template-rows: minmax(0, 1fr) 38px auto;
		}
		.temporal.expanded:not(.output) :global(aside.left),
		.temporal.expanded.output :global(aside.right),
		.temporal :global(.sheet-divider) {
			grid-area: 1/3/3/4;
		}
	}
</style>
