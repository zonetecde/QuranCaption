<script lang="ts">
	import { ProjectService } from '$lib/services/ProjectService';
	import { getProjectSession } from '$lib/editor/projectSession';
	import { preferences } from '$lib/editor/projectFile';
	import { onMount, tick, untrack } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import Navigator from './Navigator.svelte';
	import ProjectSearchOverlay from './ProjectSearchOverlay.svelte';
	import { globalState } from '$lib/runes/main.svelte';
	import { ProjectEditorTabs } from '$lib/classes';
	import { goToAdjacentSubtitleFromCursor } from '$lib/services/SubtitleNavigation';
	import VideoEditor from './tabs/videoEditor/VideoEditor.svelte';
	import SpeechSubtitlesEditor from './tabs/speechSubtitles/SubtitlesEditor.svelte';
	import SubtitlesEditor from './tabs/subtitlesEditor/SubtitlesEditor.svelte';
	import TranslationsEditor from './tabs/translationsEditor/TranslationsEditor.svelte';
	import StyleEditor from './tabs/styleEditor/StyleEditor.svelte';
	import Export from './tabs/export/Export.svelte';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import { AnalyticsService } from '$lib/services/AnalyticsService';
	import EditorJourneyGuide from './EditorJourneyGuide.svelte';
	import {
		editTimelineAsset,
		pasteTimelineAsset,
		timelineAssetSelection
	} from './timeline/timelineAssetClipboard.svelte';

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
	const handledMediaDeleteKeys = new Set<string>();
	let searchOverlay: { focusInput: () => Promise<void>; containsFocus: () => boolean } | null =
		$state(null);

	function isTypingTarget(target: EventTarget | null): boolean {
		return (
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			target instanceof HTMLSelectElement ||
			(target instanceof HTMLElement && target.isContentEditable)
		);
	}

	/**
	 * Navigation sous-titres via ArrowUp / ArrowDown
	 * active seulement dans Video editor, Style et Export.
	 */
	function handleSubtitleNavigationShortcut(event: KeyboardEvent): void {
		const tab = globalState.currentProject?.projectEditorState.currentTab;
		const isTabAllowed =
			tab === ProjectEditorTabs.VideoEditor ||
			tab === ProjectEditorTabs.Style ||
			tab === ProjectEditorTabs.Export;
		if (
			!isTabAllowed ||
			(event.target instanceof Element && event.target.closest('.track-left-part'))
		)
			return;
		if (isTypingTarget(event.target)) return;

		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

		event.preventDefault();
		goToAdjacentSubtitleFromCursor(event.key === 'ArrowUp' ? 'next' : 'previous');
	}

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

	/**
	 * Gère le raccourci Ctrl/Cmd+F du projet.
	 * @param {KeyboardEvent} event Événement clavier.
	 * @returns {void}
	 */
	function handleProjectSearchShortcut(event: KeyboardEvent): void {
		if (event.key === 'Escape' && searchOverlayVisible) {
			event.preventDefault();
			closeProjectSearch();
			return;
		}

		if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return;

		if (searchOverlayVisible && searchOverlay?.containsFocus()) {
			return;
		}

		if (isTypingTarget(event.target)) return;

		event.preventDefault();
		void openProjectSearch();
	}

	/**
	 * Gère les raccourcis undo/redo du projet courant.
	 * @param {KeyboardEvent} event Événement clavier.
	 * @returns {void}
	 */
	function handleProjectHistoryShortcut(event: KeyboardEvent): void {
		if (!(event.ctrlKey || event.metaKey)) return;
		if (isTypingTarget(event.target)) return;

		const key = event.key.toLowerCase();
		const isUndo = key === 'z' && !event.shiftKey;
		const isRedo = (key === 'z' && event.shiftKey) || key === 'y';
		if (!isUndo && !isRedo) return;

		event.preventDefault();
		if (isUndo) {
			ProjectHistoryManager.undo();
			return;
		}

		ProjectHistoryManager.redo();
	}

	/**
	 * Gère les raccourcis de presse-papiers et de suppression des clips multimédias.
	 * @param {KeyboardEvent} event Événement clavier.
	 * @returns {void}
	 */
	function handleTimelineAssetShortcut(event: KeyboardEvent): void {
		if (event.target instanceof Element && event.target.closest('.track-left-part')) return;
		if (
			globalState.currentProject?.projectEditorState.currentTab !== ProjectEditorTabs.VideoEditor &&
			timelineAssetSelection.current?.trackType === 'Subtitle'
		)
			return;
		if (
			!globalState.currentProject ||
			isTypingTarget(event.target) ||
			document.querySelector('.modal-wrapper, [role="dialog"]')
		)
			return;
		const key = event.key.toLowerCase();
		const hasCommand = event.ctrlKey || event.metaKey;
		if (key === 'delete' || key === 'backspace') {
			if (!event.repeat) {
				handledMediaDeleteKeys.delete(key);
				if (!hasCommand && !event.shiftKey && !event.altKey && editTimelineAsset('delete')) {
					handledMediaDeleteKeys.add(key);
				}
			}
			if (handledMediaDeleteKeys.has(key)) {
				event.preventDefault();
				event.stopPropagation();
			}
			return;
		}
		if (!hasCommand || event.shiftKey || event.altKey || event.repeat) return;
		if (key === 'v') {
			if (pasteTimelineAsset()) event.preventDefault();
		} else if ((key === 'c' || key === 'x') && window.getSelection()?.isCollapsed !== false) {
			if (editTimelineAsset(key === 'x' ? 'cut' : 'copy')) event.preventDefault();
		}
	}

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

		// Fermer les menus contextuels lors d'un clic en dehors
		const handleGlobalClick = (e: MouseEvent) => {
			const portal = document.getElementById('context-menu-portal');
			if (portal && portal.contains(e.target as Node)) {
				return;
			}
			if (
				e.button === 0 &&
				e.target instanceof Element &&
				e.target.closest('.tracks-content') &&
				!e.target.closest('[data-timeline-selectable-clip], .track-left-part')
			)
				timelineAssetSelection.current = null;
			globalState.closeAllMenus();
		};
		window.addEventListener('mousedown', handleGlobalClick, true);
		window.addEventListener('keydown', handleProjectSearchShortcut, true);
		window.addEventListener('keydown', handleSubtitleNavigationShortcut, true);
		window.addEventListener('keydown', handleProjectHistoryShortcut, true);
		window.addEventListener('keydown', handleTimelineAssetShortcut, true);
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
			window.removeEventListener('keydown', handleProjectSearchShortcut, true);
			window.removeEventListener('keydown', handleSubtitleNavigationShortcut, true);
			window.removeEventListener('keydown', handleProjectHistoryShortcut, true);
			window.removeEventListener('keydown', handleTimelineAssetShortcut, true);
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
	{:else if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Style}
		<StyleEditor />
	{:else if globalState.currentProject!.projectEditorState.currentTab === ProjectEditorTabs.Export}
		<Export />
	{/if}

	{#if searchOverlayVisible}
		<ProjectSearchOverlay bind:this={searchOverlay} onClose={closeProjectSearch} />
	{/if}
</div>
