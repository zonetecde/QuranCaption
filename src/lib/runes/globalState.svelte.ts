import { getOverlayLayerOrder } from '$lib/services/styles/OverlayLayerService';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import {
	getProjectSession,
	attachEditor,
	detachEditor,
	type ProjectChange
} from '$lib/editor/session/projectSession';
import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { TrackType } from '$lib/classes/enums';
import type {
	SubtitleClip,
	PredefinedSubtitleClip,
	CustomClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import type { BatchDetail } from '$lib/classes/project/Batch';
import type { ProjectTranslation } from '$lib/classes/translations/ProjectTranslation.svelte';
import { currentMenu } from '$lib/components/shared/contextMenu';
import type Exportation from '$lib/classes/export/Exportation.svelte';
import type Settings from '$lib/classes/settings/Settings.svelte';
import { Status } from '$lib/classes/project/Status';
import type { Style, StyleName } from '$lib/classes/styles';
import { reconcileSelection, styleSubtitles, styleVideos } from '$lib/editor/selection/selection';
import type { ManualWordByWordDraftWord } from '$lib/services/translations/WbwHelper';
import type { PresetLibraryState } from '$lib/components/projectEditor/tabs/styleEditor/presets/types';
import type { StockMediaLibraryState } from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/stockMediaTypes';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';

export type QuickTimelineEditorMode = 'translation' | 'wbw' | 'subtitle' | 'wbwTimestamp';

export type AppPage = 'home' | 'batch-import' | 'batch-workspace';

export interface BatchReviewSessionState {
	active: boolean;
	kind: 'segmentation' | 'translation' | null;
	scope: 'flagged' | 'batch';
	batchId: number | null;
	currentProjectId: number | null;
	editionName: string | null;
	isNavigating: boolean;
}

class GlobalState {
	// Style dont la contrainte est temporairement visualisée dans la preview.
	hoveredStylePreviewHelper: StyleName | null = $state(null);

	// Liste des détails des projets de l'utilisateur
	userProjectsDetails: ProjectDetail[] = $state([]);

	// Liste des métadonnées légères des batches de l'utilisateur
	userBatchDetails: BatchDetail[] = $state([]);

	// Batch actuellement ouvert dans le workspace
	currentBatchId: number | null = $state(null);

	// Projet actuellement sélectionné
	#currentProject: Project | null = $state(null);

	/** @returns {Project | null} Projet affiché dans cette fenêtre. */
	get currentProject(): Project | null {
		return this.#currentProject;
	}

	/** @param {Project | null} project Nouveau document affiché. */
	set currentProject(project: Project | null) {
		if (this.#currentProject === project) return;
		if (this.#currentProject) {
			if (this.shared.quickTimelineEditor.active) this.closeQuickTimelineEditor();
			const zoom = this.shared.wbwEdit.previousTimelineZoom;
			if (zoom !== null) this.getTimelineState.zoom = zoom;
			this.shared.wbwEdit = emptyWbwEdit();
			this.shared.translationScrollTargetClipId = null;
			// Les requêtes encore en vol restent liées à la bibliothèque du projet quitté.
			this.presetLibrary = {
				...this.presetLibrary,
				communityPresets: [],
				popularTags: [],
				selectedTag: '',
				communityError: null,
				isLoadingCommunity: false,
				downloadingPresetId: null,
				likingPresetId: null,
				isPublishing: false
			};
			detachEditor(this.#currentProject);
		}
		this.#currentProject = project;
		if (this.#currentProject) attachEditor(this.#currentProject, reflectChange);
	}

	// Current app page (when no project is open)
	currentPage: AppPage = $state('home');

	// Etat complet de la librairie de presets communautaires
	presetLibrary: PresetLibraryState = $state({
		tab: 'effects',
		publishMode: false,

		communitySearchQuery: '',
		selectedTag: '',
		selectedOrientation: 'all',
		selectedSort: 'most_downloaded',
		communityPresets: [],
		popularTags: [],
		isLoadingCommunity: false,
		communityError: null,
		downloadingPresetId: null,
		likingPresetId: null,
		likedPresetIds: new Set<string>(),

		publishName: '',
		publishAuthorName: '',
		publishDescription: '',
		publishTags: '',
		publishPreviewBlob: null,
		publishPreviewUrl: '',
		publishError: null,
		isGeneratingPreview: false,
		isPublishing: false,
		lastPreviewClipId: null,
		includedCustomClipIds: new Set<number>(),
		lastCapturedInclusion: null,

		localSearchQuery: '',
		modalMode: null
	});

	// Etat complet de la librairie de medias stock (Pexels / Pixabay)
	stockMediaLibrary: StockMediaLibraryState = $state({
		libraryOpen: false,
		searchQuery: '',
		source: 'pinterest',
		mediaType: 'video',
		results: [],
		isLoading: false,
		error: null,
		page: 1,
		hasMore: false,
		downloadingId: null
	});

	// Contient tout les exports (en cours ou accomplis)
	exportations: Exportation[] = $state([]);

	settings: Settings | undefined = $state(undefined);

	uiState = $state({
		showVideoPreview: true,
		// Indique si on affiche le moniteur d'exportation
		showExportMonitor: false,
		activeExportId: null as string | null,
		showReflectionPrompt: false,
		isSettingsOpen: false,
		selectedStatuses: Status.getAllStatuses(),
		showProjects: true,
		showBatches: true,
		filteredProjects: [] as ProjectDetail[],
		searchQuery: '',
		openSettingsSectionDirectly: false,
		settingsTab: 'support' as
			| 'user-interface'
			| 'shortcuts'
			| 'theme'
			| 'notifications'
			| 'ai-key'
			| 'ai-batches'
			| 'transcript-key'
			| 'quran-foundation'
			| 'default-values'
			| 'backup'
			| 'resources'
			| 'media-dependencies'
			| 'support'
			| 'contact'
			| 'about',
		isTourActive: false
	});

	shared = $state({
		autoSegmentationOpen: false,
		guidedReviewId: null as number | null,
		batchReview: {
			active: false,
			kind: null,
			scope: 'flagged',
			batchId: null,
			currentProjectId: null,
			editionName: null,
			isNavigating: false
		} as BatchReviewSessionState,
		batchTranslationEditionName: null as string | null,
		projectSearch: {
			openRequest: 0
		},
		quickTimelineEditor: {
			active: false,
			clipId: null as number | null,
			mode: null as QuickTimelineEditorMode | null,
			previousInlineStyleMode: null as boolean | null,
			previousEditSubtitleId: null as number | null,
			previousPendingSplitEditNextId: null as number | null
		},
		translationScrollTargetClipId: null as number | null,
		wbwEdit: emptyWbwEdit()
	});

	/**
	 * Génère le nom proposé dans les panneaux d'export de l'éditeur actif.
	 * @returns {string} Nom sans extension, vide hors projet.
	 */
	generateExportFileName(): string {
		return (
			this.currentProject?.detail.generateExportFileName(
				this.getExportState,
				this.getSubtitleClips,
				this.settings?.defaultValuesSettings.exportFileNameFormat
			) ?? ''
		);
	}

	/** @returns {import('$lib/classes/timeline/tracks').SubtitleTrack} Piste réservée aux outils de récitation. */
	get getRecitationTrack() {
		return this.currentProject!.content.timeline.getRecitationTrack();
	}

	get getSubtitleTrack() {
		return this.currentProject!.content.timeline.getSubtitleTrack();
	}

	/** @returns {import('$lib/classes/timeline/tracks/SpeechTrack.svelte').SpeechTrack} Piste de l'éditeur de transcription. */
	get getSpeechTrack() {
		return getSpeechTrack(this.currentProject!);
	}

	/** @returns {SpeechClip[]} Segments parlés sans les silences. */
	get getSpeechClips(): SpeechClip[] {
		return this.getSpeechTrack.clips.filter((clip): clip is SpeechClip => clip.type === 'Subtitle');
	}

	get getAudioTrack() {
		return this.currentProject!.content.timeline.getMediaTrack(TrackType.Audio);
	}

	get getVideoTrack() {
		return this.currentProject!.content.timeline.getMediaTrack(TrackType.Video);
	}

	get getCustomClipTrack() {
		return this.currentProject!.content.timeline.getCustomClipTrack()!;
	}

	/** @returns {string[]} Ordre des calques de l’aperçu affiché. */
	get overlayOrder(): string[] {
		return this.currentProject ? getOverlayLayerOrder(this.currentProject.content) : [];
	}

	/** @returns {VerseRange} Versets inclus dans la sélection d'export affichée. */
	get exportVerseRange(): VerseRange {
		return VerseRange.getVerseRangeFromClips(
			this.getSubtitleClips,
			this.getExportState.videoStartTime,
			this.getExportState.videoEndTime || Infinity
		);
	}

	get getSubtitleClips(): SubtitleClip[] {
		if (this.currentProject?.kind === 'speech') return [];
		const clips = this.getSubtitleTrack.clips;
		return clips.filter((clip) => clip.type === 'Subtitle') as SubtitleClip[];
	}

	get getPredefinedSubtitleClips(): PredefinedSubtitleClip[] {
		const clips = this.getSubtitleTrack.clips;
		return clips.filter((clip) => clip.type === 'Pre-defined Subtitle') as PredefinedSubtitleClip[];
	}

	get getProjectTranslation(): ProjectTranslation {
		return this.currentProject!.content.projectTranslation;
	}

	get getTranslationsState() {
		return this.currentProject!.projectEditorState.translationsEditor;
	}

	get getExportState() {
		return this.currentProject!.projectEditorState.export;
	}

	get getVideoStyle() {
		return this.currentProject!.content.videoStyle;
	}

	get getSectionsState() {
		if (this.currentProject) return this.currentProject!.projectEditorState.sections;
		return {}; // Sections des paramètres par exemple alors qu'aucun projet n'est ouvert
	}

	/** @returns {ReturnType<typeof styleSubtitles>} Active subtitle selection. */
	get selectedStyleSubtitles() {
		return styleSubtitles(this.currentProject!);
	}
	/** @returns {ReturnType<typeof styleVideos>} Active overlay selection. */
	get selectedStyleVideos() {
		return styleVideos(this.currentProject!);
	}

	get getStylesState() {
		return this.currentProject!.projectEditorState.stylesEditor;
	}

	get getSubtitlesEditorState() {
		return this.currentProject!.projectEditorState.subtitlesEditor;
	}

	get getVideoPreviewState() {
		return this.currentProject!.projectEditorState.videoPreview;
	}

	get getTimelineState() {
		return this.currentProject!.projectEditorState.timeline;
	}

	getStyle(t: 'arabic' | 'translation' | string, s: StyleName): Style {
		if (this.currentProject) {
			const style = this.getVideoStyle.getStylesOfTarget(t).findStyle(s);
			if (style) return style;
			return { value: '' } as unknown as Style;
		}
		return { value: '' } as unknown as Style;
	}

	/**
	 * Collecte les temps uniques de toutes les images clés du projet.
	 * @returns {number[]} Positions triées en millisecondes.
	 */
	getAllStyleKeyframeTimes(): number[] {
		const content = this.currentProject?.content;
		if (!content) return [];
		const videoStyleTimes = content.videoStyle.getAllKeyframeTimes();
		const customTimes = content.timeline.tracks
			.filter((track) => track.type === TrackType.CustomClip)
			.flatMap((track) =>
				(track.clips as CustomClip[]).flatMap((clip) => clip.category?.getAllKeyframeTimes() ?? [])
			);
		return Array.from(new Set([...videoStyleTimes, ...customTimes])).sort((a, b) => a - b);
	}

	/**
	 * Résout la valeur d'un style à la position courante de la timeline.
	 * @param {'arabic' | 'translation' | string} target Cible du style.
	 * @param {StyleName} styleId Identifiant du style.
	 * @param {number | undefined} clipId Clip portant un éventuel override local.
	 * @returns {Style['value']} Valeur effective au curseur.
	 */
	getStyleValue(
		target: 'arabic' | 'translation' | string,
		styleId: StyleName,
		clipId?: number
	): Style['value'] {
		if (!this.currentProject) return '';
		return this.getVideoStyle.getStylesOfTarget(target).getEffectiveValue(styleId, clipId);
	}

	updateVideoPreviewUI() {
		globalState.getTimelineState.previewRefreshToken++;
	}

	/**
	 * Ouvre l'éditeur rapide superposé à la timeline pour un clip donné.
	 * @param {number} clipId ID du clip à éditer.
	 * @param {QuickTimelineEditorMode} mode Mode de l'éditeur rapide.
	 * @returns {void}
	 */
	openQuickTimelineEditor(clipId: number, mode: QuickTimelineEditorMode): void {
		if (!this.currentProject) return;

		const translationsState = this.getTranslationsState;
		const subtitlesEditorState = this.getSubtitlesEditorState;
		if (!this.shared.quickTimelineEditor.active) {
			AnalyticsService.trackQuickTimelineEditorUsed(mode);
			this.shared.quickTimelineEditor.previousInlineStyleMode = translationsState.isInlineStyleMode;
			this.shared.quickTimelineEditor.previousEditSubtitleId =
				subtitlesEditorState.editSubtitle?.id ?? null;
			this.shared.quickTimelineEditor.previousPendingSplitEditNextId =
				subtitlesEditorState.pendingSplitEditNextId;
		}

		this.shared.quickTimelineEditor.active = true;
		this.shared.quickTimelineEditor.clipId = clipId;
		this.shared.quickTimelineEditor.mode = mode;
		if (mode === 'wbw') {
			const hasWbwMode =
				translationsState.isInlineStyleMode || translationsState.isTranslationWbwMappingMode;
			translationsState.isInlineStyleMode = hasWbwMode ? translationsState.isInlineStyleMode : true;
			translationsState.isTranslationWbwMappingMode = hasWbwMode
				? translationsState.isTranslationWbwMappingMode
				: false;
		} else {
			translationsState.isInlineStyleMode = false;
		}

		if (mode === 'subtitle' || mode === 'wbwTimestamp') {
			subtitlesEditorState.editSubtitle = this.getSubtitleTrack.getClipById(clipId) as
				| SubtitleClip
				| PredefinedSubtitleClip
				| null;
			subtitlesEditorState.pendingSplitEditNextId = null;
		}
	}

	/**
	 * Ferme l'éditeur rapide de la timeline et restaure le mode inline précédent.
	 * @returns {void}
	 */
	closeQuickTimelineEditor(): void {
		const previousInlineStyleMode = this.shared.quickTimelineEditor.previousInlineStyleMode;
		if (this.currentProject && previousInlineStyleMode !== null) {
			this.getTranslationsState.isInlineStyleMode = previousInlineStyleMode;
			this.getSubtitlesEditorState.editSubtitle = (
				this.shared.quickTimelineEditor.previousEditSubtitleId !== null
					? (this.getSubtitleTrack.getClipById(
							this.shared.quickTimelineEditor.previousEditSubtitleId
						) ?? null)
					: null
			) as SubtitleClip | PredefinedSubtitleClip | null;
			this.getSubtitlesEditorState.pendingSplitEditNextId =
				this.shared.quickTimelineEditor.previousPendingSplitEditNextId;
		}

		this.shared.quickTimelineEditor.active = false;
		this.shared.quickTimelineEditor.clipId = null;
		this.shared.quickTimelineEditor.mode = null;
		this.shared.quickTimelineEditor.previousInlineStyleMode = null;
		this.shared.quickTimelineEditor.previousEditSubtitleId = null;
		this.shared.quickTimelineEditor.previousPendingSplitEditNextId = null;
	}

	closeAllMenus() {
		currentMenu.set(null);
	}
}

/**
 * @param {Project} project Projet affiché.
 * @param {ProjectChange} change Modification à refléter dans les panneaux ouverts.
 * @returns {void}
 */
function reflectChange(project: Project, change: ProjectChange): void {
	if (change === 'translation-review') {
		const { history } = getProjectSession(project);
		const state = project.projectEditorState.translationsEditor;
		history.assign(state, 'filters', {
			'to translate': false,
			'to review': true,
			'ai translated': false,
			reviewed: false
		});
		history.assign(state, 'searchQuery', '');
		return;
	}
	if (change !== 'style') reconcileSelection(project, change === 'replaced');
	globalState.updateVideoPreviewUI();
}

/** @returns {object} Brouillon de saisie propre à l'ouverture du projet. */
function emptyWbwEdit() {
	return {
		active: false,
		clipId: null as number | null,
		currentWordIndex: 0,
		draftWords: [] as ManualWordByWordDraftWord[],
		dragBoundaryIndex: null as number | null,
		previousTimelineZoom: null as number | null
	};
}

export const globalState = new GlobalState();
