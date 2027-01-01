<script lang="ts">
	import PanelRails from '../../PanelRails.svelte';
	import { workspaceWidths } from '$lib/constants/projectEditor';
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
	const temporal = $derived(choice === 'video' || choice === 'images');
	let height = $state(0);
	const landscape = $derived(display.compact && display.orientation === 'landscape');
	const splitKey = $derived(landscape ? 'videoPreviewWidthPercent' : 'videoPreviewHeightPercent');
	const sheetKey = $derived(landscape ? 'exportLandscapeSheet' : 'exportSheet');
	// Réserver la place des deux poignées et des commandes de la timeline.
	const timelineMin = $derived(
		Math.min(
			landscape ? 66 : 42,
			Math.max(20, ((landscape ? 162 : 188) * 100) / Math.max(1, height))
		)
	);
	const minSheet = 32;
	const maxSplit = $derived(landscape ? 60 : 100 - timelineMin - minSheet);
	const split = $derived(
		Math.min(maxSplit, Math.max(landscape ? 32 : 24, layout[splitKey] || (landscape ? 44 : 31)))
	);
	const maxSheet = $derived(100 - timelineMin - (landscape ? 0 : split));
	const sheet = $derived(
		Math.min(maxSheet, Math.max(minSheet, layout[sheetKey] || (landscape ? 40 : 45)))
	);

	$effect(() => {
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
	class:timeline-layout={temporal && !display.compact}
	class:temporal
	bind:clientHeight={height}
	style:--split={split + '%'}
	style:--sheet={sheet + '%'}
	style:--left={grid.left + 'px'}
	style:--right={grid.right + 'px'}
	use:androidBackButton={() => document.getElementById('export-mode')?.click()}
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
			min={landscape ? 32 : 24}
			max={maxSplit}
			class="preview-divider"
			dataTestId="export-preview-resizer"
		/>
		<Divider
			orientation="horizontal"
			reverse
			unit="percent"
			bind:value={layout[sheetKey]}
			displayedValue={sheet}
			min={minSheet}
			max={maxSheet}
			class="sheet-divider"
			dataTestId="export-settings-resizer"
		/>
	{/if}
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
	.export-desk :global(:is(aside, footer) button) {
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

	.export-desk :global(button[aria-pressed='true']) {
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
		.export-desk {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'c' 'l' 'f';
			grid-template-rows: 36% minmax(0, 1fr) auto;
		}
		.split {
			display: none;
		}
		.temporal {
			grid-template-areas: 'c' 'd' 't' 's' 'l' 'f';
			grid-template-rows:
				var(--split) 14px calc(100% - var(--split) - var(--sheet) - 28px)
				14px minmax(0, 1fr) auto;
		}
		.temporal :global(.preview-divider) {
			grid-area: d;
		}
		.temporal :global(.sheet-divider) {
			grid-area: s;
		}
		.temporal > :global(.resizable-divider) {
			display: grid;
			place-items: center;
			width: 100%;
			height: 100%;
			background: var(--bg-primary);
			border-block: 1px solid var(--line);
		}
		.temporal > :global(.resizable-divider::after) {
			content: '';
			width: 48px;
			height: 5px;
			border-radius: 8px;
			background: var(--text-thirdly);
		}
		.temporal > :global(.resizable-divider:is(.active, :focus-visible)::after) {
			background: var(--blue);
		}
		.export-desk :global(aside.left) {
			overscroll-behavior: contain;
		}
		.export-desk :global(aside.right) {
			overflow: visible;
		}
		.export-desk :global(aside h2) {
			min-height: 36px;
			padding-inline: 14px;
			gap: 8px;
			border: 0;
		}
		.export-desk :global(:is(aside, .center.copy) section),
		.export-desk :global(.center.copy) {
			padding: 10px 14px;
			gap: 10px;
		}
		.export-desk :global(aside.right section.quality) {
			order: -1;
			display: grid;
			grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
			align-items: end;
		}
		.export-desk :global(aside.left > h2 + section:first-of-type),
		.export-desk :global(aside.right section.quality) {
			padding-top: 0;
		}
		.export-desk :global(footer) {
			max-height: 20dvh;
			padding: 7px 12px;
		}
		.export-desk :global(footer:has(> button.primary)) {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr);
			align-items: center;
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
		.export-desk {
			grid-template-columns: minmax(0, 1fr) 52%;
			grid-template-areas: 'c l' 'c f';
			grid-template-rows: minmax(0, 1fr) auto;
		}
		.temporal {
			grid-template-columns: var(--split) 14px minmax(0, 1fr);
			grid-template-areas: 'c d t' 'c d s' 'c d l' 'f d l';
			grid-template-rows: calc(100% - var(--sheet) - 14px) 14px minmax(0, 1fr) auto;
		}
		.temporal :global(footer .action small) {
			display: none;
		}
		.temporal :global(.export-timeline) {
			--toolbar-height: 38px;
		}
		.temporal > :global(.preview-divider) {
			border: 0;
			border-inline: 1px solid var(--line);
		}
		.temporal > :global(.preview-divider::after) {
			width: 5px;
			height: 40px;
		}
	}
</style>
