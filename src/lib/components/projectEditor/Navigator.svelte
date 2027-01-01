<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { clearSelection } from '$lib/editor/selection/selection';
	import { ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import { tick } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { animationLabels } from './tabs/animations/animationLabels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';

	let { onReselect }: { onReselect?: () => void } = $props();

	const ANALYTICS_SECTION_NAMES: Record<ProjectEditorTabs, string> = {
		[ProjectEditorTabs.VideoEditor]: 'video',
		[ProjectEditorTabs.SubtitlesEditor]: 'subtitles',
		[ProjectEditorTabs.Translations]: 'translations',
		[ProjectEditorTabs.Style]: 'style',
		[ProjectEditorTabs.Animations]: 'animations',
		[ProjectEditorTabs.Export]: 'export'
	};

	const mobile = $derived(isMobile && display.compact);
	const tabs = $derived([
		{
			name: display.compact ? $workspaceMedia.editor() : $LL.status.videoEditor(),
			icon: 'Clapperboard',
			value: ProjectEditorTabs.VideoEditor
		},
		{
			name: $workspaceMedia.subtitles(),
			icon: 'Subtitles',
			value: ProjectEditorTabs.SubtitlesEditor
		},
		{ name: $LL.status.translations(), icon: 'Languages', value: ProjectEditorTabs.Translations },
		{ name: $LL.status.style(), icon: 'WandSparkles', value: ProjectEditorTabs.Style },
		{ name: $animationLabels.title(), icon: 'RotateCcw', value: ProjectEditorTabs.Animations },
		...(mobile
			? [{ name: $LL.status.export(), icon: 'Upload', value: ProjectEditorTabs.Export }]
			: [])
	]);

	let previousTab: ProjectEditorTabs = ProjectEditorTabs.VideoEditor;
	let swipeStart = $state<Touch>();
	let moved = false;
	let barWidth = $state(1);
	let drag = $state(0);
	let side = $state(1);

	$effect(() => {
		const currentSection = globalState.currentProject!.projectEditorState.currentTab;
		if (currentSection !== ProjectEditorTabs.Export) previousTab = currentSection;
		AnalyticsService.checkpoint(ANALYTICS_SECTION_NAMES[currentSection]);
	});

	async function setActiveTab(tabValue: ProjectEditorTabs) {
		const project = globalState.currentProject;
		if (!project) return;
		if (project.projectEditorState.currentTab === tabValue) return onReselect?.();
		if (
			globalState.shared.wbwEdit.requestClose &&
			!(await globalState.shared.wbwEdit.requestClose())
		)
			return;
		if (globalState.currentProject !== project) return;
		if (tabValue === ProjectEditorTabs.Export)
			project.projectEditorState.export.selectedChoice = 'video';
		else if (
			!display.compact ||
			!isStyleWorkspace(project.projectEditorState.currentTab) ||
			!isStyleWorkspace(tabValue)
		)
			clearSelection(project);
		project.projectEditorState.currentTab = tabValue;
		if (display.compact && isStyleWorkspace(tabValue)) {
			// Attendre le montage du nouvel onglet avant de revenir à son catalogue.
			await tick();
			onReselect?.();
		}
	}

	import { isAndroid, isMobile } from '$lib/platform/capabilities';
	type ExportChoiceId = 'video' | 'subtitles' | 'chapters' | 'project' | 'thumbnail' | 'images';

	const choices: { id: ExportChoiceId; label: () => string; icon: string; hint: () => string }[] =
		$derived([
			{
				id: 'video',
				label: () => $LL.export.videoExportOption(),
				icon: 'Video',
				hint: () => $LL.export.videoExportDescription()
			},
			{
				id: 'subtitles',
				label: () => $LL.export.subtitlesExportOption(),
				icon: 'Type',
				hint: () => $LL.export.subtitlesExportDescription()
			},
			{
				id: 'chapters',
				label: () => $LL.export.youtubeChaptersOption(),
				icon: 'Bookmark',
				hint: () => $LL.export.youtubeChaptersDescription()
			},
			{
				id: 'project',
				label: () => $LL.export.projectDataOption(),
				icon: 'FileBraces',
				hint: () => $LL.export.projectDataDescription()
			},
			{
				id: 'images',
				label: () => $LL.export.imageExportOption(),
				icon: 'Images',
				hint: () => $LL.export.imageExportDescription()
			},
			{
				id: 'thumbnail',
				label: () => $LL.export.desk.thumbnail(),
				icon: 'Image',
				hint: () => $LL.export.thumbnailOpen()
			}
		]);

	const shortTabs = $derived(
		($LL.export as unknown as { shortTabs: Record<'chapters' | 'project', () => string> }).shortTabs
	);
	const availableChoices = $derived(
		choices.filter(
			({ id }) =>
				(!isAndroid || id !== 'images') &&
				(globalState.currentProject?.kind !== 'speech' || (id !== 'chapters' && id !== 'thumbnail'))
		)
	);
	const selectedChoice = $derived(
		!availableChoices.some((choice) => choice.id === globalState.getExportState.selectedChoice)
			? 'video'
			: globalState.getExportState.selectedChoice
	);
	/** @param {ExportChoiceId} id Destination disponible. @returns {void} */
	function select(id: ExportChoiceId) {
		globalState.getExportState.selectedChoice = id;
	}

	/** @returns {void} Rétablit l’onglet actif avant l’ouverture de l’export mobile. */
	function leaveExport(): void {
		if (exporting && globalState.currentProject)
			globalState.currentProject.projectEditorState.currentTab = previousTab;
	}

	const exporting = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Export
	);
</script>

<nav
	aria-label={exporting ? $LL.export.exportType() : undefined}
	class:mobile
	class:exporting
	class:dragging={!!swipeStart}
	style:--drag={(drag * 100) / barWidth + '%'}
	style:--side={side * 100 + '%'}
	data-tauri-drag-region
	ontouchstart={(event) => {
		if (!mobile) return;
		moved = false;
		drag = 0;
		swipeStart = event.touches.length === 1 ? event.touches[0] : undefined;
		barWidth = event.currentTarget.getBoundingClientRect().width;
		side = event.currentTarget.matches(':dir(rtl)') ? -1 : 1;
	}}
	ontouchmove={(event) => {
		if (!swipeStart) return;
		const dx = event.touches[0].clientX - swipeStart.clientX;
		const dy = event.touches[0].clientY - swipeStart.clientY;
		if (Math.hypot(dx, dy) > 8) moved = true;
		if (Math.abs(dx) <= Math.abs(dy) * 1.5) {
			drag = 0;
			return;
		}
		// Placer la barre masquée du côté que le doigt découvre, dans les deux sens.
		side = exporting ? Math.sign(dx) : -Math.sign(dx);
		drag = dx;
	}}
	ontouchend={(event) => {
		if (!swipeStart) return;
		const distance = Math.abs(drag);
		swipeStart = undefined;
		drag = 0;
		if (event.cancelable) {
			// Après un balayage, Chromium peut ignorer le clic synthétique suivant.
			event.preventDefault();
			if (!moved && event.target instanceof Element) event.target.closest('button')?.click();
		}
		if (distance < 40) return;
		if (exporting) leaveExport();
		else void setActiveTab(ProjectEditorTabs.Export);
	}}
	ontouchcancel={() => {
		swipeStart = undefined;
		drag = 0;
	}}
>
	{#if exporting || mobile}
		<div class="formats" use:choiceKeys inert={!exporting}>
			{#if mobile}
				<button
					id={exporting ? 'export-mode' : undefined}
					class="back"
					type="button"
					aria-label={$LL.export.desk.back()}
					onclick={leaveExport}
				>
					<Icon name="ChevronLeft" size={24} />
					<Icon name="Clapperboard" size={19} />
					<span>{$workspaceMedia.editor()}</span></button
				>
			{/if}
			{#each availableChoices as c}<button
					type="button"
					data-choice={c.id}
					title={c.label()}
					aria-label={c.label()}
					aria-current={exporting && selectedChoice === c.id ? 'page' : undefined}
					onclick={() => select(c.id)}
				>
					<Icon name={c.icon} size={display.compact ? 19 : 16} />
					{#if c.id === 'chapters' || c.id === 'project'}
						<span class="full">{c.label()}</span>
						<span class="short">{shortTabs[c.id]()}</span>
					{:else}
						<span>{c.label()}</span>
					{/if}
				</button>{/each}
		</div>
	{/if}
	{#if !exporting || mobile}
		<div class="editor" use:choiceKeys inert={exporting}>
			{#each tabs as tab (tab.value)}
				<button
					data-tab
					class:forward={tab.value === ProjectEditorTabs.Export}
					title={tab.name}
					aria-current={globalState.currentProject!.projectEditorState.currentTab === tab.value
						? 'page'
						: undefined}
					type="button"
					onclick={() => setActiveTab(tab.value)}
				>
					{#if tab.value === ProjectEditorTabs.Export}<Icon name="ChevronRight" size={24} />{/if}
					<Icon name={tab.icon} size={display.compact ? 19 : 17} />
					<span>{tab.name}</span></button
				>
			{/each}
		</div>
	{/if}
</nav>

<style>
	nav {
		display: flex;
		align-items: stretch;
		gap: 3px;
		height: 100%;
		min-width: 0;
	}
	.formats,
	.editor {
		display: contents;
	}
	.mobile {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		overflow: clip;
		touch-action: pan-y;
	}
	.mobile > div {
		grid-area: 1 / 1;
		display: flex;
		gap: inherit;
		translate: var(--drag) 0;
	}
	@media (prefers-reduced-motion: no-preference) {
		.mobile:not(.dragging) > div {
			transition: translate 220ms ease-out;
		}
	}
	.formats[inert] {
		translate: calc(var(--drag) + var(--side)) 0;
	}
	.editor[inert] {
		translate: calc(var(--drag) - var(--side)) 0;
	}
	.mobile :is(.back, .forward) {
		display: grid;
		grid-template-rows: 19px auto;
		align-content: center;
		justify-items: center;
		column-gap: 0;
	}
	.back {
		grid-template-columns: 16px minmax(0, 1fr);
		border-inline-end: 1px solid var(--border-color);
	}
	.forward {
		grid-template-columns: minmax(0, 1fr) 16px;
		border-inline-start: 1px solid var(--border-color);
	}
	:is(.back, .forward) > :global(svg:first-child) {
		grid-row: 1 / -1;
	}
	.forward > :global(svg:first-child) {
		grid-column: 2;
	}
	:is(.back, .forward):dir(rtl) > :global(svg:first-child) {
		transform: scaleX(-1);
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		position: relative;
		font-size: 14px;
		font-weight: 500;
		white-space: nowrap;
		padding: 0 clamp(7px, 0.8vw, 14px);
		color: var(--text-thirdly);
		min-width: 0;
	}
	button span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	@media (hover: hover) {
		button:hover {
			color: var(--text-primary);
			background: var(--bg-accent);
		}
	}
	button[aria-current] {
		color: var(--accent-primary);
	}
	button[aria-current]::after {
		content: '';
		position: absolute;
		inset: auto 5px -1px;
		background: currentColor;
		height: 2px;
	}
	@media (max-width: 1510px) {
		nav {
			gap: 1px;
		}
		button {
			padding-inline: 9px;
			font-size: 13px;
			gap: 6px;
		}
	}
	@media (max-width: 1160px) {
		button {
			padding-inline: 6px;
			font-size: 12px;
			gap: 4px;
		}
	}
	@media (width < 64rem) {
		.full {
			display: none;
		}
		nav {
			height: var(--mobile-nav-height, 56px);
			padding: 0 3px;
			border-top: 1px solid var(--border-color);
			background: var(--bg-secondary);
		}
		button {
			flex: 1;
			flex-direction: column;
			gap: 4px;
			font-size: 11px;
			letter-spacing: -0.3px;
			padding: 0;
		}
		button span {
			max-width: 100%;
		}
		button[aria-current]::after {
			inset: auto 26% 0;
			border-radius: 3px 3px 0 0;
		}
	}

	@media (width>=64rem) {
		nav {
			container-type: inline-size;
			flex: 1;
			justify-content: center;
		}
		button {
			flex: 0 1 auto;
		}
		button span {
			animation: reveal 140ms ease-out;
		}
		@container (width < 780px) {
			button {
				padding-inline: 6px;
				gap: 5px;
				font-size: 13px;
			}
		}
		@container (width < 620px) {
			button {
				font-size: 12px;
				padding-inline: clamp(5px, calc(5cqi - 17px), 10px);
				gap: 4px;
			}
		}
		.short {
			display: none;
		}
		@container (width < 720px) {
			button[data-choice] {
				flex: 1 1 auto;
				flex-direction: column;
				gap: 3px;
				padding-inline: 3px;
			}
		}
		@container (width < 500px) {
			button[data-tab] {
				flex: 1 1 auto;
				flex-direction: column;
				gap: 3px;
				padding-inline: 3px;
			}
			.full {
				display: none;
			}
			.short {
				display: inline;
			}
		}
		button span {
			max-width: 100%;
		}
	}
	@keyframes reveal {
		from {
			opacity: 0;
		}
	}
</style>
