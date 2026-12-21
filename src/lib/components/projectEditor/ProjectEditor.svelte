<script lang="ts">
	import PanelMenu from './PanelMenu.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { inspector, textSelection } from '$lib/editor/selection/textSelection.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { startAutosave } from '$lib/editor/session/saveBeforeLeave';
	import { onMount, setContext, tick, untrack } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import VideoPreviewWorkspace from './videoPreview/VideoPreviewWorkspace.svelte';
	import type { PreviewSlot } from './videoPreview/VideoPreview.svelte';
	import Navigator from './Navigator.svelte';
	import ProjectSearchOverlay from './ProjectSearchOverlay.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectEditorTabs, isStyleWorkspace } from '$lib/classes/enums';
	import { goToAdjacentSubtitleFromCursor } from '$lib/services/subtitles/SubtitleNavigation';
	import VideoEditor from './tabs/videoEditor/VideoEditor.svelte';
	import SpeechSubtitlesEditor from './tabs/speechSubtitles/SubtitlesEditor.svelte';
	import SubtitlesEditor from './tabs/subtitlesEditor/SubtitlesEditor.svelte';
	import TranslationsEditor from './tabs/translationsEditor/TranslationsEditor.svelte';
	import StyleEditor from './tabs/styleEditor/StyleEditor.svelte';
	import Export from './tabs/export/Export.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import {
		canPasteTimelineAsset,
		inspectedTransition,
		clearTransitionSelection,
		selectedClipIds,
		editTimelineAsset,
		pasteTimelineAsset,
		timelineAssetSelection
	} from './timeline/timelineAssetClipboard.svelte';

	const extensionKey = $derived.by(() => {
		const project = globalState.currentProject;
		if (display.compact || !project) return;
		const state = project.projectEditorState;
		switch (state.currentTab) {
			case ProjectEditorTabs.VideoEditor:
				return 'videoExtensions';
			case ProjectEditorTabs.Style:
				return 'styleExtensions';
			case ProjectEditorTabs.Animations:
				return 'animationExtensions';
			case ProjectEditorTabs.SubtitlesEditor:
				if (!globalState.shared.wbwEdit.active)
					return project.kind === 'speech' ? 'speechExtensions' : 'subtitleExtensions';
				break;
			case ProjectEditorTabs.Export:
				if (project.content.videoStyle && ['video', 'images'].includes(state.export.selectedChoice))
					return 'exportExtensions';
		}
	});
	const extensions = $derived(
		extensionKey ? globalState.settings!.persistentUiState.projectEditorLayout[extensionKey] : 0
	);
	let panelMenu = $state<ReturnType<typeof PanelMenu>>();

	const panelKey = $derived.by(() => {
		const tab = globalState.currentProject?.projectEditorState.currentTab;
		if (display.compact) return;
		if (tab === ProjectEditorTabs.Export) return 'exportPanels';
		if (tab === ProjectEditorTabs.SubtitlesEditor && extensionKey)
			return globalState.currentProject?.kind === 'speech' ? 'speechPanels' : 'subtitlePanels';
		if (tab === ProjectEditorTabs.VideoEditor) return 'videoPanels';
		if (tab === ProjectEditorTabs.Style) return 'stylePanels';
		if (tab === ProjectEditorTabs.Animations) return 'animationPanels';
	});
	$effect.pre(() => {
		const key = panelKey;
		const layout = globalState.settings?.persistentUiState.projectEditorLayout;
		if (!layout) return;
		const flags = key ? untrack(() => layout[key]) : 0;
		inspector.libraryOpen = !(flags & 1);
		inspector.open = key ? !(flags & 2) : undefined;
	});
	$effect(() => {
		const key = panelKey;
		const layout = globalState.settings?.persistentUiState.projectEditorLayout;
		if (!key || !layout) return;
		const flags = (inspector.libraryOpen ? 0 : 1) + (inspector.open === false ? 2 : 0);
		if (untrack(() => layout[key]) !== flags) {
			layout[key] = flags;
			void Settings.save();
		}
	});
	const startOpen = $derived(!panelKey || inspector.libraryOpen);
	const endOpen = $derived(
		!panelKey ||
			inspector.open !== false ||
			(panelKey === 'stylePanels' && globalState.presetLibrary.publishMode)
	);
	// Le lecteur natif appartient à l'éditeur. Seul son emplacement change avec l'onglet.
	const preview = $state<PreviewSlot>({ showControls: false });
	setContext(VideoPreviewWorkspace, preview);
	let viewer = $state<HTMLDivElement>();
	$effect(() => {
		if (viewer && preview.anchor) preview.anchor.before(viewer);
	});

	// Les références peuvent être ajoutées depuis la transcription ou un outil IA, même hors de l'onglet traductions.
	$effect(() => {
		const project = globalState.currentProject;
		if (project?.kind !== 'speech') return;
		const catalog = project.content.projectTranslation;
		const editions = [...catalog.addedTranslationEditions];
		const references = globalState.getSpeechClips.flatMap((clip) =>
			clip.parts.filter((part) => part.type === 'quran')
		);
		if (!editions.length || !references.length) return;
		const controller = new AbortController();
		untrack(
			() =>
				void catalog
					.prepareSpeechReferences(project, editions, {
						signal: controller.signal,
						isCurrent: () => globalState.currentProject === project
					})
					.catch((error) => {
						if (!controller.signal.aborted) console.warn(error);
					})
		);
		return () => controller.abort();
	});
	let searchOverlayVisible = $state(false);
	let searchOverlay: { focusInput: () => Promise<void>; containsFocus: () => boolean } | null =
		$state(null);

	/**
	 * Ouvre la recherche projet et focalise son champ.
	 * @returns {Promise<void>} Promesse résolue après la mise au focus.
	 */
	async function openProjectSearch(): Promise<void> {
		searchOverlayVisible = true;
		await tick();
		await searchOverlay?.focusInput();
	}

	/**
	 * Ferme la recherche projet.
	 * @returns {void}
	 */
	function closeProjectSearch(): void {
		searchOverlayVisible = false;
	}

	$effect(() => {
		const openRequest = globalState.shared.projectSearch.openRequest;
		if (openRequest === 0) return;

		globalState.shared.projectSearch.openRequest = 0;
		void openProjectSearch();
	});

	$effect(() => {
		if (!desktopShortcuts || !globalState.settings) return;
		const { EDITOR: editor, MONTAGE: montage } = globalState.settings.shortcuts;
		const tab = globalState.currentProject?.projectEditorState.currentTab;
		const navigate =
			tab === ProjectEditorTabs.VideoEditor ||
			isStyleWorkspace(tab) ||
			tab === ProjectEditorTabs.Export;

		const canEdit = $derived(
			tab !== ProjectEditorTabs.Export &&
				(tab === ProjectEditorTabs.VideoEditor ||
					timelineAssetSelection.current?.trackType !== 'Subtitle')
		);

		/** @returns {boolean} Une sélection de texte reste prioritaire sur les clips. */
		function canCopy(): boolean {
			return canEdit && selectedClipIds().length > 0 && !window.getSelection()?.toString();
		}

		return ShortcutService.registerShortcuts([
			{
				key: editor.UNDO,
				enabled: () => tab !== ProjectEditorTabs.Export,
				onKeyDown: () => ProjectHistoryManager.undo(),
				repeat: true
			},
			{
				key: editor.REDO,
				enabled: () => tab !== ProjectEditorTabs.Export,
				onKeyDown: () => ProjectHistoryManager.redo(),
				repeat: true
			},
			{
				key: editor.SEARCH,
				enabled: () => !searchOverlayVisible || !searchOverlay?.containsFocus(),
				onKeyDown: openProjectSearch
			},
			{
				key: editor.CLOSE_SEARCH,
				enabled: () => searchOverlayVisible,
				allowInInput: true,
				priority: 30,
				onKeyDown: closeProjectSearch
			},
			{
				key: editor.NEXT_SUBTITLE,
				enabled: () => navigate,
				repeat: true,
				onKeyDown: () => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'next')
			},
			{
				key: editor.PREVIOUS_SUBTITLE,
				enabled: () => navigate,
				repeat: true,
				onKeyDown: () => goToAdjacentSubtitleFromCursor(globalState.currentProject!, 'previous')
			},
			{ key: montage.COPY, enabled: canCopy, onKeyDown: () => editTimelineAsset('copy') },
			{ key: montage.CUT, enabled: canCopy, onKeyDown: () => editTimelineAsset('cut') },
			{
				key: montage.PASTE,
				enabled: () => canEdit && canPasteTimelineAsset(),
				onKeyDown: () => pasteTimelineAsset()
			},
			{
				key: montage.DELETE_SELECTION,
				enabled: (event) =>
					canEdit &&
					!(event.target instanceof Element && event.target.closest('.track-left-part')) &&
					(!!inspectedTransition() || selectedClipIds().length > 0),
				priority: 20,
				onKeyDown: () => editTimelineAsset('delete')
			}
		]);
	});

	onMount(() => {
		const project = globalState.currentProject!;
		let editingSessionActiveStartedAt: number | null = document.hidden ? null : Date.now();
		let editingSessionDurationMs = 0;
		/**
		 * Synchronise la durée active de la session avec la visibilité de l'application.
		 * @returns {void}
		 */
		const handleEditingSessionVisibilityChange = (): void => {
			if (document.hidden) {
				void autosave.flush();
				if (editingSessionActiveStartedAt !== null) {
					editingSessionDurationMs += Date.now() - editingSessionActiveStartedAt;
					editingSessionActiveStartedAt = null;
				}
			} else if (editingSessionActiveStartedAt === null) {
				editingSessionActiveStartedAt = Date.now();
			}
		};
		if (project.detail.batchId === null && globalState.settings) {
			globalState.settings.persistentUiState.homeResumeId = project.detail.id;
			void Settings.save();
		}
		AnalyticsService.trackProjectOpened(project.kind, project.detail.batchId !== null);
		ProjectHistoryManager.resetForCurrentProject();
		const autosave = startAutosave(project);
		window.addEventListener('blur', autosave.flush);
		window.addEventListener('pagehide', autosave.flush);

		// Désélectionner les clips lors d'un clic dans une zone vide.
		const handleGlobalClick = (e: MouseEvent) => {
			if (
				project.projectEditorState.currentTab !== ProjectEditorTabs.Export &&
				e.button === 0 &&
				e.target instanceof Element &&
				e.target.closest('.tracks-content') &&
				!e.target.closest('[data-timeline-selectable-clip], .track-left-part')
			) {
				clearTransitionSelection();
				timelineAssetSelection.current = null;
				textSelection(project).layer = undefined;
			}
		};
		window.addEventListener('mousedown', handleGlobalClick, true);
		document.addEventListener('visibilitychange', handleEditingSessionVisibilityChange);

		return () => {
			if (editingSessionActiveStartedAt !== null) {
				editingSessionDurationMs += Date.now() - editingSessionActiveStartedAt;
			}
			AnalyticsService.trackProjectEditingSessionCompleted(editingSessionDurationMs, {
				project_type: project.kind,
				is_batch_project: project.detail.batchId !== null,
				asset_count: project.content.assets.length
			});
			window.removeEventListener('blur', autosave.flush);
			window.removeEventListener('pagehide', autosave.flush);
			autosave.stop();
			ProjectHistoryManager.clear(project);
			window.removeEventListener('mousedown', handleGlobalClick, true);
			document.removeEventListener('visibilitychange', handleEditingSessionVisibilityChange);
		};
	});
</script>

<div
	class="flex flex-col h-full bg-secondary min-h-0 overflow-hidden"
	oncontextmenu={(event) => panelMenu?.show(event)}
	class:extend-start={startOpen && !!(extensions & 1)}
	class:extend-end={endOpen && !!(extensions & 2)}
>
	{#if !display.compact && (panelKey || globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Translations)}
		{#key globalState.currentProject?.projectEditorState.currentTab}
			<PanelMenu bind:this={panelMenu} field={extensionKey} {startOpen} {endOpen} />
		{/key}
	{/if}
	{#if display.compact}
		<div class="shrink-0 max-lg:order-last">
			<Navigator />
		</div>
	{/if}

	{#if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.VideoEditor}
		<VideoEditor />
	{:else if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.SubtitlesEditor}
		{#key globalState.currentProject}
			{#if globalState.currentProject!.kind === 'speech'}
				<SpeechSubtitlesEditor />
			{:else}
				<SubtitlesEditor />
			{/if}
		{/key}
	{:else if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Translations}
		{#key globalState.currentProject}
			<TranslationsEditor />
		{/key}
	{:else if isStyleWorkspace(globalState.currentProject!.projectEditorState.currentTab)}
		<StyleEditor />
	{:else if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Export}
		<Export />
	{/if}

	<!-- Le lecteur reste monté, mais ne prend aucune place si l'onglet n'a pas d'aperçu. -->
	<div class:contents={!!preview.anchor} hidden={!preview.anchor} bind:this={viewer}>
		<VideoPreviewWorkspace showControls={preview.showControls} />
	</div>

	{#if searchOverlayVisible}
		<ProjectSearchOverlay bind:this={searchOverlay} onClose={closeProjectSearch} />
	{/if}
</div>
