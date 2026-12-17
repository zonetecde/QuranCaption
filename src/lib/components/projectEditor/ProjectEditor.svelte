<script lang="ts">
	import { textSelection } from '$lib/editor/selection/textSelection.svelte';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { preferences } from '$lib/editor/session/projectFile';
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
	import EditorJourneyGuide from './EditorJourneyGuide.svelte';
	import {
		canPasteTimelineAsset,
		inspectedTransition,
		selectedClipIds,
		editTimelineAsset,
		pasteTimelineAsset,
		timelineAssetSelection
	} from './timeline/timelineAssetClipboard.svelte';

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
	const AUTOSAVE_CHECK_INTERVAL_MS = 15000;
	const AUTOSAVE_RETRY_DELAY_MS = 3000;

	let mountedProject: typeof globalState.currentProject = null;
	let saveInterval: ReturnType<typeof setInterval> | undefined;
	let saveRetryTimeout: ReturnType<typeof setTimeout> | undefined;
	let saveIdleHandle: number | undefined;
	let savedPreferences = '';
	let savedMutation = 0;
	let isAutosaveScheduled = false;
	let isAutosaving = false;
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
			tab === ProjectEditorTabs.VideoEditor ||
				timelineAssetSelection.current?.trackType !== 'Subtitle'
		);

		/** @returns {boolean} Une sélection de texte reste prioritaire sur les clips. */
		function canCopy(): boolean {
			return canEdit && selectedClipIds().length > 0 && !window.getSelection()?.toString();
		}

		return ShortcutService.registerShortcuts([
			{ key: editor.UNDO, onKeyDown: () => ProjectHistoryManager.undo(), repeat: true },
			{ key: editor.REDO, onKeyDown: () => ProjectHistoryManager.redo(), repeat: true },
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

	/**
	 * Marque le projet comme potentiellement modifié et planifie une sauvegarde idle.
	 * @returns {void}
	 */
	function markDirty(): void {
		scheduleSave();
	}

	/**
	 * Planifie la prochaine tentative d'autosave hors du hot path UI.
	 * @returns {void}
	 */
	function scheduleSave(): void {
		if (!mountedProject || mountedProject !== globalState.currentProject || isAutosaveScheduled)
			return;
		isAutosaveScheduled = true;

		if ('requestIdleCallback' in window) {
			saveIdleHandle = window.requestIdleCallback(() => void flush(), {
				timeout: AUTOSAVE_RETRY_DELAY_MS
			});
			return;
		}

		saveRetryTimeout = setTimeout(() => void flush(), 0);
	}

	/**
	 * Annule une tentative d'autosave déjà planifiée.
	 * @returns {void}
	 */
	function clearScheduledSave(): void {
		if (saveIdleHandle !== undefined && 'cancelIdleCallback' in window) {
			window.cancelIdleCallback(saveIdleHandle);
			saveIdleHandle = undefined;
		}

		if (saveRetryTimeout !== undefined) {
			clearTimeout(saveRetryTimeout);
			saveRetryTimeout = undefined;
		}

		isAutosaveScheduled = false;
	}

	/**
	 * Exécute l'autosave si le projet a changé depuis la dernière sauvegarde.
	 * @returns {Promise<void>} Promesse résolue après la tentative de sauvegarde.
	 */
	async function flush(): Promise<void> {
		saveIdleHandle = undefined;
		saveRetryTimeout = undefined;
		isAutosaveScheduled = false;

		const project = globalState.currentProject;
		if (!project || project !== mountedProject || isAutosaving) return;

		// Différer la sauvegarde si la lecture est en cours ou si une modale est ouverte
		const isModalOpen =
			typeof document !== 'undefined' &&
			document.querySelector('.modal-wrapper, [role="dialog"]') !== null;
		const { history } = getProjectSession(project);
		if (history.inTransaction || globalState.getVideoPreviewState.isPlaying || isModalOpen) {
			saveRetryTimeout = setTimeout(markDirty, AUTOSAVE_RETRY_DELAY_MS);
			return;
		}

		const snapshot = JSON.stringify(preferences(project.projectEditorState));
		if (history.mutation === savedMutation && snapshot === savedPreferences) return;

		isAutosaving = true;
		try {
			const saving = ProjectService.saveAndIndex(project);
			const mutation = history.mutation;
			await saving;
			savedMutation = mutation;
			savedPreferences = snapshot;
		} catch (error) {
			console.error('Autosave failed', error);
			if (project !== mountedProject || project !== globalState.currentProject) return;
			saveRetryTimeout = setTimeout(markDirty, AUTOSAVE_RETRY_DELAY_MS);
		} finally {
			isAutosaving = false;
		}
	}

	onMount(() => {
		const project = globalState.currentProject!;
		mountedProject = project;
		let editingSessionActiveStartedAt: number | null = document.hidden ? null : Date.now();
		let editingSessionDurationMs = 0;
		/**
		 * Synchronise la durée active de la session avec la visibilité de l'application.
		 * @returns {void}
		 */
		const handleEditingSessionVisibilityChange = (): void => {
			if (document.hidden) {
				if (editingSessionActiveStartedAt !== null) {
					editingSessionDurationMs += Date.now() - editingSessionActiveStartedAt;
					editingSessionActiveStartedAt = null;
				}
			} else if (editingSessionActiveStartedAt === null) {
				editingSessionActiveStartedAt = Date.now();
			}
		};
		AnalyticsService.trackProjectOpened(
			project.detail.projectType,
			project.detail.batchId !== null
		);
		ProjectHistoryManager.resetForCurrentProject();
		savedPreferences = JSON.stringify(preferences(project.projectEditorState));
		savedMutation = getProjectSession(project).history.mutation;

		// Sauvegarde automatique espacée et différée hors lecture.
		saveInterval = setInterval(markDirty, AUTOSAVE_CHECK_INTERVAL_MS);

		// Désélectionner les clips lors d'un clic dans une zone vide.
		const handleGlobalClick = (e: MouseEvent) => {
			if (
				e.button === 0 &&
				e.target instanceof Element &&
				e.target.closest('.tracks-content') &&
				!e.target.closest('[data-timeline-selectable-clip], .track-left-part')
			) {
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
				project_type: project.detail.projectType,
				is_batch_project: project.detail.batchId !== null,
				asset_count: project.content.assets.length
			});
			mountedProject = null;
			ProjectHistoryManager.clear(project);
			if (saveInterval !== undefined) {
				clearInterval(saveInterval);
			}
			clearScheduledSave();
			window.removeEventListener('mousedown', handleGlobalClick, true);
			document.removeEventListener('visibilitychange', handleEditingSessionVisibilityChange);
		};
	});
	const showGuide = $derived(
		globalState.currentProject!.kind !== 'speech' &&
			!globalState.currentProject!.projectEditorState.onboardingGuideDismissed &&
			globalState.settings?.persistentUiState.showFirstVideoGuide !== false
	);
</script>

<div class="flex flex-col h-full bg-secondary min-h-0 overflow-hidden">
	<div class="shrink-0 max-lg:order-last max-lg:border-t max-lg:border-color max-lg:bg-primary">
		{#if showGuide}
			<EditorJourneyGuide />
		{/if}
		{#if !showGuide || display.compact}
			<Navigator />
		{/if}
	</div>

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

	<div class="contents" bind:this={viewer}>
		<VideoPreviewWorkspace showControls={preview.showControls} />
	</div>

	{#if searchOverlayVisible}
		<ProjectSearchOverlay bind:this={searchOverlay} onClose={closeProjectSearch} />
	{/if}
</div>
