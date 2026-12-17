<script lang="ts">
	import { clearSelection } from '$lib/editor/selection/selection';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { animationLabels } from './tabs/animations/animationLabels';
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
		{ name: $LL.status.videoEditor(), icon: 'edit', value: ProjectEditorTabs.VideoEditor },
		{
			name: $LL.status.subtitlesEditor(),
			icon: 'subtitles',
			value: ProjectEditorTabs.SubtitlesEditor
		},
		{
			name: $LL.status.translations(),
			icon: 'translate',
			value: ProjectEditorTabs.Translations
		},
		{ name: $LL.status.style(), icon: 'auto_fix_high', value: ProjectEditorTabs.Style },
		...(!display.compact
			? [{ name: $animationLabels.title(), icon: 'animation', value: ProjectEditorTabs.Animations }]
			: []),
		{ name: $LL.status.export(), icon: 'upload_file', value: ProjectEditorTabs.Export }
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

<div
	class="w-full grid grid-cols-5 gap-1 px-2 py-1 lg:h-11 lg:flex lg:items-center lg:justify-center lg:p-0 border-color flex-shrink-0"
>
	{#each tabs as tab (tab.value)}
		<button
			class="tab-button ring-0 outline-none flex items-center gap-2 max-lg:flex-col max-lg:justify-center max-lg:gap-1 {globalState
				.currentProject!.projectEditorState.currentTab === tab.value
				? 'active'
				: ''}"
			type="button"
			onclick={() => setActiveTab(tab.value)}
			data-tour-id={tab.value === ProjectEditorTabs.SubtitlesEditor
				? 'nav-tab-subtitles'
				: tab.value === ProjectEditorTabs.Translations
					? 'nav-tab-translations'
					: tab.value === ProjectEditorTabs.Style
						? 'nav-tab-style'
						: tab.value === ProjectEditorTabs.Export
							? 'nav-tab-export'
							: undefined}
		>
			<span class="material-icons tab-icon">{tab.icon}</span><span class="tab-label"
				>{tab.name}</span
			>
		</button>
	{/each}
</div>

<style>
	.tab-button {
		padding: 0.45rem 1rem;
		border-bottom: 2px solid transparent;
		font-size: 0.775rem;
		font-weight: 500;
		color: var(--text-thirdly);
		transition: colors 200ms ease-in-out;
		background: transparent;
		border-left: none;
		border-right: none;
		border-top: none;
		cursor: pointer;
	}
	.tab-button:hover:not(.active) {
		background-color: var(--bg-accent);
		color: var(--text-secondary);
	}
	.tab-button.active {
		border-bottom-color: var(--accent-primary);
		color: var(--accent-primary);
	}
	@media (width < 64rem) {
		.tab-button {
			min-width: 0;
			min-height: 44px;
			padding: 0.25rem 0.1rem;
			border: 1px solid transparent;
			border-radius: 0.85rem;
		}
		.tab-label {
			overflow-wrap: anywhere;
			max-width: 100%;
		}
		.tab-icon {
			font-size: 1.2rem;
			line-height: 1;
		}

		.tab-label {
			font-size: 0.68rem;
			line-height: 1.1;
			text-align: center;
		}

		.tab-button.active {
			border-color: color-mix(in srgb, var(--accent-primary) 30%, transparent);
			background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
			color: var(--accent-primary);
		}
	}
</style>
