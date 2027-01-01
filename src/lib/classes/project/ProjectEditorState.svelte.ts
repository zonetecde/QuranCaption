import type { SpeechClip } from '../timeline/clips/SpeechClip.svelte';
import type {
	AssetClip,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from '../timeline/clips/Clip.svelte';
import { ProjectEditorTabs } from '../enums';
import { SerializableBase } from '../serialization/SerializableBase';
import type { TimeRange } from '$lib/services/export/exportRanges';
import type { MeaningExportRange } from '$lib/services/export/MeaningExportRangeService';

/**
 * État de l'éditeur de projet, utilisé pour gérer l'interface utilisateur et les interactions
 * dans l'éditeur de projet.
 */
export class ProjectEditorState extends SerializableBase {
	// L'onglet actuellement sélectionné dans l'éditeur de projet
	currentTab: ProjectEditorTabs = $state(ProjectEditorTabs.VideoEditor);

	// Indique si on montre ou non l'indication "Drop your files here"
	showDropScreen: boolean = $state(false);

	// Indique si l'utilisateur a déjà répondu à la proposition d'adapter les dimensions au média.
	hasAnsweredVideoDimensionPrompt: boolean = $state(false);

	// Indique quelle(s) section(s) de l'éditeur sont étendues
	sections: {
		[name: string]: {
			extended: boolean;
		};
	} = $state({});

	// Navigation de la bibliothèque vidéo et des sources de médias.
	assetFilter = $state('');
	showTextLibrary = $state(false);
	browseMedia = $state(false);
	mediaSource = $state<'project' | 'stock' | 'recitation' | 'link'>('project');
	stockSource = $state<'pinterest' | 'pexels' | 'pixabay'>('pinterest');
	listen2Quran = $state(false);

	// Timeline
	timeline: TimelineState = $state(new TimelineState());

	// Video preview
	videoPreview: VideoPreviewState = $state(new VideoPreviewState());

	// Subtitles editor
	subtitlesEditor: SubtitlesEditorState = $state(new SubtitlesEditorState());

	// Translations editor
	translationsEditor: TranslationsEditorState = $state(new TranslationsEditorState());

	// Styles editor
	stylesEditor: StylesEditorState = $state(new StylesEditorState());

	// Export
	export: ExportState = $state(new ExportState());
}

export class StylesEditorState extends SerializableBase {
	libraryTab = $state<'presets' | 'effects' | 'elements'>('effects');
	effectCategory = $state('');
	wordList = $state(false);
	compactWordList = $state(false);
	compactStyleInspector = $state(false);
	compactStyleTimeline = $state(false);
	compactAnimationTimeline = $state(false);
	compactAnimationInspector = $state(false);
	animationTab = $state<'presets' | 'timing' | 'animation' | 'camera' | 'cameraMotion'>('timing');
	environmentTab = $state(false);
	cameraIndex = $state(-1);
	// Le choix d'ajout reste local à la session. Chaque mouvement conserve sa propre cible.
	static __ignoredProperties = ['cameraTarget'];
	cameraTarget = $state<'background' | 'composition' | 'text'>('composition');
	screenMode = $state(false);
	screenId = $state('');
	animationTiming = $state(0);
	animationEffect = $state(3);
	applyAnimationAppearance = $state(true);

	// Paramètres persistants du workflow AI Bold
	aiBoldCustomNote: string = $state('');
	aiBoldStartTimeMs: number = $state(0);
	aiBoldEndTimeMs: number = $state(0);
	aiBoldIncludeAlreadyBolded: boolean = $state(true);
	aiBoldEditionName: string = $state('');
	// Indique la position du scroll dans l'éditeur de styles
	scrollPosition: number = $state(0);

	// Indique quel est la sélection actuelle dans l'éditeur de styles (global/arabic/translation)
	currentSelection: 'global' | 'arabic' | 'translation' = $state('global');

	// Indique quelle traduction est actuellement sélectionnée dans l'éditeur de styles
	currentSelectionTranslation: string = $state('');
	currentSelectionTranslationContent: 'normal' | 'quran' | 'citation' = $state('normal');
	currentSelectionArabic: 'arabic' | 'arabic-quran' | 'arabic-citation' = $state('arabic');

	// Indique la requête de recherche actuelle dans l'éditeur de styles
	searchQuery: string = $state('');

	// Indique le panneau actuellement affiché dans l'éditeur de styles
	currentPanel: string = $state('');

	// Indique la catégorie active dans chaque panneau de l'éditeur de styles
	activePanelCategoryIds: Record<string, string> = $state({});

	// Preset local appliqué à ce projet, conservé lors des changements d'onglet.
	activeLocalPresetId: number | null = $state(null);

	// Indique les sous-titres actuellement sélectionnés dans l'éditeur de styles
	selectedSubtitles: Array<SubtitleClip | PredefinedSubtitleClip | SpeechClip> = $state([]);

	// Indique les clips vidéo actuellement sélectionnés dans l'éditeur de styles
	selectedVideos: Array<AssetClip> = $state([]);

	// Indique la catégorie sur laquelle on doit scroll et highlight quelque seconde
	scrollAndHighlight: string | null = $state(null);

	getCurrentSelection(): 'global' | 'arabic' | string {
		if (this.currentSelection === 'global') return this.currentSelection;
		if (this.currentSelection === 'arabic') return this.currentSelectionArabic;
		return this.currentSelectionTranslationContent === 'normal'
			? this.currentSelectionTranslation
			: `${this.currentSelectionTranslation}-${this.currentSelectionTranslationContent}`;
	}

	isSelected(id: number) {
		return this.selectedSubtitles.some((subtitle) => subtitle.id === id);
	}

	isSelectedVideo(id: number) {
		return this.selectedVideos.some((clip) => clip.id === id);
	}
}

/**
 * État de la timeline dans l'éditeur de projet.
 */
export class TimelineState extends SerializableBase {
	// Niveau de zoom de la timeline
	zoom: number = $state(29.25);

	// Position du curseur dans la timeline
	cursorPosition: number = $state(0);

	// Indique si on doit afficher ou non le curseur de la timeline
	showCursor: boolean = $state(true);

	// Demande de déplacement en attente de lecture par l’aperçu.
	movePreviewTo = $state<number>();

	// Token non temporel pour forcer un rafraîchissement de la preview sans bouger le curseur
	previewRefreshToken: number = $state(0);

	// Position du scroll
	scrollX: number = $state(0);

	// Indique si le curseur a été déplacé par un drag (pour éviter la sélection de clip au mouseup)
	wasCursorDragged: boolean = $state(false);
}

/**
 * État de la prévisualisation vidéo dans l'éditeur de projet.
 */
export class VideoPreviewState extends SerializableBase {
	showLayers = $state(false);
	layersNow = $state(false);

	// Indique si la prévisualisation vidéo est en pause
	isPlaying: boolean = $state(false);

	// Vitesse de lecture globale de la prévisualisation
	playbackSpeed: number = $state(1.0);

	// Indique si la prévisualisation vidéo est en plein écran
	isFullscreen: boolean = $state(false);

	// Indique si la grille d'alignement doit être affichée dans l'onglet Style
	showAlignmentGrid: boolean = $state(false);

	// Indique si la maquette TikTok doit être affichée dans la preview portrait
	showTikTokOverlay: boolean = $state(false);

	// Affiche temporairement la grille pendant un drag d'élément dans la preview
	showAlignmentGridWhileDragging: boolean = $state(false);

	// Indique si on doit mute la vidéo
	showVideosAndAudios: boolean = $state(false);

	// Fonction pour toggle play/pause, sera définie par le composant VideoPreview
	togglePlayPause: () => void = () => {};
	// Une commande explicite permet de réécouter deux fois le même passage.
	playFrom: (positionMs: number) => void = () => {};
	pauseAt: (positionMs: number) => void = () => {};
	toggleExportPlayback?: (positionMs: number) => void;
	playRange: (startMs: number, endMs: number, skips?: TimeRange[]) => void = () => {};
	// Activation temporaire pendant la saisie dans le compositeur de transcription.
	setTemporaryPlaybackSpeed: (enabled: boolean) => void = () => {};

	// Fonction pour scroll la timeline à la position du curseur, sera définie par le composant Timeline
	scrollTimelineToCursor: (time?: number) => void = () => {};
}

export class SubtitlesEditorState extends SerializableBase {
	listMode = $state<'all' | 'marked' | 'review'>('all');
	showTools = $state(false);
	tool = $state<'length' | 'wbw' | 'rules' | null>(null);
	workflowChosen = $state(false);
	showListTranslations = $state(false);

	// Indique la sourate actuellement sélectionnée dans l'éditeur de sous-titres
	selectedSurah: number = $state(1);

	// Indique le numéro du verset actuellement sélectionné dans l'éditeur de sous-titres
	selectedVerse: number = $state(1);

	// Indique l'index du premier mot actuellement sélectionné dans l'éditeur de sous-titres
	startWordIndex: number = $state(0);

	// Indique l'index du dernier mot actuellement sélectionné dans l'éditeur de sous-titres
	endWordIndex: number = $state(0);

	// Playback speed
	playbackSpeed: number = $state(1.0);

	// Affiche la traduction des mots
	showWordTranslation: boolean = $state(true);

	// Affiche la translittération des mots
	showWordTransliteration: boolean = $state(false);

	// Indique le sous-titre à éditer dans l'éditeur de sous-titres (null si aucun)
	editSubtitle: SubtitleClip | PredefinedSubtitleClip | ClipWithTranslation | null = $state(null);

	// Si défini, passe automatiquement au clip suivant après la prochaine validation d'édition.
	pendingSplitEditNextId: number | null = $state(null);

	// Début saisi au curseur pour le prochain sous-titre.
	markedSubtitleStart: number | null = $state(null);

	// Filtre par nombre de mots minimum dans la liste des sous-titres
	minWordCount: number = $state(0);

	// Seuil utilisé pour marquer les segments trop longs.
	longSegmentMinWords: number = $state(12);
	longSegmentMaxWords: number = $state(999);

	// Paramètres du panneau de subdivision des segments longs.
	subdivideMaxVersesPerSegment: number = $state(1);
	subdivideMaxWordsPerSegment: number = $state(30);
	subdivideMaxDurationPerSegment: number = $state(30);
	subdivideOnlySplitAtStopSigns: boolean = $state(true);
	aiSemanticSplitMaxWords: number = $state(10);
}

export class TranslationsEditorState extends SerializableBase {
	focus = $state(false);
	focusByVerse = $state(true);
	centerText = $state(false);
	showMeanings = $state(true);
	editionFilter = $state('');
	rangeFilter = $state<'split' | 'partial' | 'manual' | 'issues' | 'gap' | 'duplicate' | ''>('');
	playOnSelection = $state(false);
	hideList = $state(false);
	hideSettings = $state(false);

	isTranslationWbwMappingMode: boolean = $state(false);

	aiWbwTranslationStartTimeMs: number = $state(0);
	aiWbwTranslationEndTimeMs: number = $state(0);
	aiWbwTranslationEditionName: string = $state('');

	// Dernier sous-titre lu dans l'éditeur de traductions pour reprendre là où on s'est arrêté
	lastReadClipId: number | null = $state(null);

	// Indique le filtre actuellement appliqué dans l'éditeur de traductions
	filters: { [statut: string]: boolean } = $state({
		'to translate': true,
		'to review': true,
		'ai error': true,
		error: true,
		'ai trimmed': true,
		'automatically trimmed': true,
		community: true,
		fetched: true,
		reviewed: true,
		'completed by default': true,
		undefined: true
	});

	searchQuery: string = $state('');
	onlyShowOverlappingSubtitles: boolean = $state(false);

	checkOnlyFilters(list: string[]) {
		this.rangeFilter = '';
		for (const key of list) {
			if (!(key in this.filters)) this.filters[key] = false;
		}
		for (const key in this.filters) {
			if (list.includes(key)) {
				this.filters[key] = true;
			} else {
				this.filters[key] = false;
			}
		}
	}
}

export const DEFAULT_RECITATION_CUT_MARGIN_MS = 350;
export const DEFAULT_RECITATION_MINIMUM_SILENCE_MS = 3000;

export interface ExportSkipRange {
	startTime: number;
	endTime: number;
}

export class ExportState extends SerializableBase {
	// Indique le type d'export choisie
	selectedChoice: 'video' | 'subtitles' | 'chapters' | 'project' | 'thumbnail' | 'images' =
		$state('video');

	/*
	 * ============================================
	 * SUBTITLES EXPORT STATES
	 * ============================================
	 */

	// Le format de sous-titre choisi
	subtitleFormat: 'SRT' | 'VTT' = $state('SRT');

	// Indique les cibles incluses dans l'export
	includedTarget: { [target: string]: boolean } = $state({});

	// Indique si on exporte les numéros de verset ou pas
	exportVerseNumbers: { [target: string]: boolean } = $state({});

	// Indique le format du texte arabe
	arabicTextFormat: 'Plain' | 'V1' | 'V2' = $state('Plain');

	// Indique la sélection d'exportation des chapitres YouTube
	ytbChaptersChoice: 'Each Surah' | 'Each Verse' | 'Each Hizb' | 'Each Juz' | 'Each Rub' =
		$state('Each Surah');
	ytbChaptersFormat: string = $state('<timestamp> Surah <surah-number>, Verse <verse-number>');
	ytbChaptersTranslationEditionName: string = $state('');

	// Indique la partie de la vidéo à exporter
	rangeInitialized = $state(false);
	exportRangeMode: 'time' | 'verse' | 'meaning' = $state('time');
	meaningMaxDurationSeconds: number = $state(60);
	includeAllMeaningVerses: boolean = $state(false);
	meaningRanges: MeaningExportRange[] = $state([]);
	meaningAdjustments = $state<Record<string, ExportSkipRange>>({});
	meaningSource: string = $state('');
	selectedMeaningRangeIds: string[] = $state([]);
	videoStartTime: number = $state(0);
	videoEndTime: number = $state(0);
	skipRanges: ExportSkipRange[] = $state([]);
	fps: number = $state(30);
	videoCodec = $state<'h264' | 'h265' | undefined>();
	exportOnlyRecitation: boolean = $state(false);
	recitationCutMarginMs: number = $state(DEFAULT_RECITATION_CUT_MARGIN_MS);
	recitationMinimumSilenceMs: number = $state(DEFAULT_RECITATION_MINIMUM_SILENCE_MS);
	exportWithoutBackground: boolean = $state(false);
	addRandomBackground: boolean = $state(false);
	transparentExportFormat: 'mov_prores_4444' | 'webm_vp9_alpha' = $state('mov_prores_4444');
	customFileName: string = $state('');
	outputSize = $state(0);
	encoder = $state('auto');
	bitrate = $state(0);
	keyframes = $state(0);
	audioKbps = $state(256);
	crf = $state(16);
	preset = $state('veryfast');
}

SerializableBase.registerChildClass(ProjectEditorState, 'timeline', TimelineState);
SerializableBase.registerChildClass(
	ProjectEditorState,
	'translationsEditor',
	TranslationsEditorState
);
SerializableBase.registerChildClass(ProjectEditorState, 'videoPreview', VideoPreviewState);
SerializableBase.registerChildClass(ProjectEditorState, 'subtitlesEditor', SubtitlesEditorState);
SerializableBase.registerChildClass(ProjectEditorState, 'stylesEditor', StylesEditorState);
SerializableBase.registerChildClass(ProjectEditorState, 'export', ExportState);
