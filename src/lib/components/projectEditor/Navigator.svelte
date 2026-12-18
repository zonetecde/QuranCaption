<script lang="ts">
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

	function setActiveTab(tabValue: ProjectEditorTabs) {
		clearSelection(globalState.currentProject!);
		if (globalState.shared.quickTimelineEditor.active) {
			globalState.closeQuickTimelineEditor();
		}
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
</script>

<nav data-tauri-drag-region>
	{#each tabs as tab (tab.value)}
		<button
			title={tab.name}
			aria-current={globalState.currentProject!.projectEditorState.currentTab === tab.value
				? 'page'
				: undefined}
			type="button"
			onclick={() => setActiveTab(tab.value)}
			data-tour-id={tab.value === ProjectEditorTabs.SubtitlesEditor
				? 'nav-tab-subtitles'
				: tab.value === ProjectEditorTabs.Translations
					? 'nav-tab-translations'
					: tab.value === ProjectEditorTabs.Style
						? 'nav-tab-style'
						: undefined}
		>
			<Icon name={tab.icon} size={display.compact ? 19 : 17} /><span>{tab.name}</span></button
		>
	{/each}
</nav>

<style>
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
</style>
