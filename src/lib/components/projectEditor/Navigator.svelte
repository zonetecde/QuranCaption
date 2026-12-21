<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { clearSelection } from '$lib/editor/selection/selection';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { animationLabels } from './tabs/animations/animationLabels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import { onMount } from 'svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';

	const ANALYTICS_SECTION_NAMES: Record<ProjectEditorTabs, string> = {
		[ProjectEditorTabs.VideoEditor]: 'video',
		[ProjectEditorTabs.SubtitlesEditor]: 'subtitles',
		[ProjectEditorTabs.Translations]: 'translations',
		[ProjectEditorTabs.Style]: 'style',
		[ProjectEditorTabs.Animations]: 'animations',
		[ProjectEditorTabs.Export]: 'export'
	};

	let activeAnalyticsSection = globalState.currentProject!.projectEditorState.currentTab;
	let analyticsSectionActiveStartedAt: number | null = null;
	let analyticsSectionDurationMs = 0;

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
		{ name: $animationLabels.title(), icon: 'RotateCcw', value: ProjectEditorTabs.Animations }
	]);

	$effect(() => {
		const currentSection = globalState.currentProject!.projectEditorState.currentTab;
		if (currentSection === activeAnalyticsSection) return;
		trackActiveSection();
		activeAnalyticsSection = currentSection;
		resumeActiveSection();
	});

	async function setActiveTab(tabValue: ProjectEditorTabs) {
		if (globalState.currentProject?.projectEditorState.currentTab === tabValue) return;
		if (
			globalState.shared.wbwEdit.requestClose &&
			!(await globalState.shared.wbwEdit.requestClose())
		)
			return;
		clearSelection(globalState.currentProject!);
		globalState.currentProject!.projectEditorState.currentTab = tabValue;
	}

	/**
	 * Suspend le chronometre de la section active.
	 * @returns {void}
	 */
	function pauseActiveSection(): void {
		if (analyticsSectionActiveStartedAt === null) return;
		analyticsSectionDurationMs += Date.now() - analyticsSectionActiveStartedAt;
		analyticsSectionActiveStartedAt = null;
	}

	/**
	 * Reprend le chronometre lorsque l'application est visible.
	 * @returns {void}
	 */
	function resumeActiveSection(): void {
		if (document.hidden || analyticsSectionActiveStartedAt !== null) return;
		analyticsSectionActiveStartedAt = Date.now();
	}

	/**
	 * Emet la duree active de consultation de la section courante.
	 * @returns {void}
	 */
	function trackActiveSection(): void {
		pauseActiveSection();
		AnalyticsService.trackEditorSectionViewed(
			ANALYTICS_SECTION_NAMES[activeAnalyticsSection],
			analyticsSectionDurationMs
		);
		analyticsSectionDurationMs = 0;
	}

	/**
	 * Synchronise le chronometre avec la visibilite de l'application.
	 * @returns {void}
	 */
	function handleVisibilityChange(): void {
		if (document.hidden) pauseActiveSection();
		else resumeActiveSection();
	}

	onMount(() => {
		resumeActiveSection();
		document.addEventListener('visibilitychange', handleVisibilityChange);
		return () => {
			document.removeEventListener('visibilitychange', handleVisibilityChange);
			trackActiveSection();
		};
	});
	import { isAndroid } from '$lib/platform/capabilities';
	type ExportChoiceId = 'video' | 'subtitles' | 'chapters' | 'project' | 'thumbnail' | 'images';

	const choices: { id: ExportChoiceId; label: () => string; icon: string; hint: () => string }[] =
		$derived([
			{
				id: 'video',
				label: () => $LL.export.videoExportOption(),
				icon: 'Clapperboard',
				hint: () => $LL.export.videoExportDescription()
			},
			{
				id: 'subtitles',
				label: () => $LL.export.subtitlesExportOption(),
				icon: 'Subtitles',
				hint: () => $LL.export.subtitlesExportDescription()
			},
			{
				id: 'chapters',
				label: () => $LL.export.youtubeChaptersOption(),
				icon: 'List',
				hint: () => $LL.export.youtubeChaptersDescription()
			},
			{
				id: 'project',
				label: () => $LL.export.projectDataOption(),
				icon: 'FolderOpen',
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

	const exporting = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Export
	);
</script>

<nav use:choiceKeys class:exporting data-tauri-drag-region>
	{#if exporting}
		{#if display.compact}<select
				aria-label={$LL.export.exportType()}
				value={selectedChoice}
				onchange={(event) => select(event.currentTarget.value as ExportChoiceId)}
				>{#each availableChoices as c}<option value={c.id}>{c.label()}</option>{/each}</select
			>
		{:else}{#each availableChoices as c}<button
					type="button"
					data-choice={c.id}
					title={c.label()}
					aria-current={selectedChoice === c.id ? 'page' : undefined}
					onclick={() => select(c.id)}
					><Icon name={c.icon} size={16} /><span>{c.label()}</span></button
				>{/each}{/if}
	{:else}{#each tabs as tab (tab.value)}
			<button
				data-tab
				title={tab.name}
				aria-current={globalState.currentProject!.projectEditorState.currentTab === tab.value
					? 'page'
					: undefined}
				type="button"
				onclick={() => setActiveTab(tab.value)}
			>
				<Icon name={tab.icon} size={display.compact ? 19 : 17} /><span>{tab.name}</span></button
			>
		{/each}{/if}
</nav>

<style>
	select {
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
		color: var(--accent-primary);
	}
	select {
		appearance: auto;
		cursor: pointer;
		margin: auto;
		padding: 5px 16px;
		border-radius: 6px;
		font-size: 13px;
	}
	option {
		background: var(--bg-secondary);
	}
	@media (width<64rem) {
		nav.exporting {
			height: var(--mobile-nav-height, 56px);
			border-bottom: 1px solid var(--border-color);
		}
	}

	nav {
		display: flex;
		align-items: stretch;
		gap: 3px;
		height: 100%;
		min-width: 0;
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
	button:hover {
		color: var(--text-primary);
		background: var(--bg-accent);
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
			inset: -1px 26% auto;
			border-radius: 0 0 3px 3px;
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
			.exporting button :global(svg) {
				display: none;
			}
		}
		@container (width < 450px) {
			button :global(svg) {
				display: none;
			}
		}
	}
	@keyframes reveal {
		from {
			opacity: 0;
		}
	}
</style>
