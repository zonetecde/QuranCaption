import {
	ANALYSIS_BATCH_SIZES,
	TRANSLATION_BATCH_SIZES,
	normalizeAiBatchSize
} from '$lib/services/ai/AiBatchSettings';
import { isAIReasoningMode, type AIReasoningMode } from '$lib/services/ai/AIReasoning';
import { baseLocale, isLocale } from '$lib/i18n/i18n-util';
import { SerializableBase } from '../serialization/SerializableBase';
import { writeTextFile, readTextFile, exists, copyFile, mkdir } from '@tauri-apps/plugin-fs';
import { appDataDir, join } from '@tauri-apps/api/path';
import { globalState } from '$lib/runes/globalState.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import type { VideoStyleFileData } from '../styles';
import { DEFAULT_EXPORT_FILE_NAME_FORMAT } from '$lib/constants/export';
import type { ExplorerSelection, HomeSortProperty } from '$lib/components/home/homeExplorer';
import {
	WBW_TRANSLATION_LANGUAGES,
	type WbwTranslationLanguageCode
} from '$lib/services/translations/WbwTranslationService';
import {
	DEFAULT_PROJECT_EDITOR_LAYOUT,
	type ProjectEditorLayout
} from '$lib/constants/projectEditor';
import { restoreShortcuts } from '$lib/services/shortcuts/shortcutKeys';
import { desktopShortcuts } from '$lib/platform/capabilities';
import { PROJECT_TYPE_OPTIONS } from '$lib/classes/project/projectType';

import type { TransitionAlignment, TransitionLook } from '$lib/core/transitions';

export type TransitionPreset = TransitionLook & {
	id: string;
	name: string;
	duration: number;
	alignment: TransitionAlignment;
};

type TransitionSettings = {
	durationSeconds: number;
	video: string;
	audio: string;
	favorites: string[];
	presets: TransitionPreset[];
};

export type AutoSegmentationSettings = {
	mode: 'api' | 'local';
	localAsrMode: 'legacy_whisper' | 'multi_aligner' | 'quran_word_timing';
	minSilenceMs: number;
	minSpeechMs: number;
	padMs: number;
	padLeftMs?: number;
	padRightMs?: number;
	legacyWhisperModel: 'tiny' | 'base' | 'medium' | 'large';
	multiAlignerModel: 'Base' | 'Large';
	cloudModel: 'Base' | 'Large';
	device: 'GPU' | 'CPU';
	riwayah?: 'hafs' | 'warsh' | 'qalun' | 'shuba';
	hfToken: string;
	includeWbwTimestamps: boolean;
};

export type StockMediaSettings = {
	pexelsApiKey: string;
	pixabayApiKey: string;
};

export type SpeechToTextSettings = {
	provider: 'groq' | 'elevenlabs';
	groqApiKey: string;
	elevenLabsApiKey: string;
	groqModel: string;
	elevenLabsModel: string;
	language: string;
	containsArabicTerms: boolean;
	transcribeInBatches: boolean;
	transcriptionBatchSeconds: number;
	maxWords: number;
	maxDuration: number;
	paddingBeforeMs: number;
	paddingAfterMs: number;
};

export type PerformanceProfile = 'balanced' | 'max_quality';

export type IslamicTermTranslationMode = 'translated' | 'both' | 'transliterated';

export type AITranslationSettings = {
	analysisBatchSize: number;
	projectTranslationReasoningMode: AIReasoningMode;
	projectTranslationBatchWords: number;
	projectTranslationIslamicTerms: IslamicTermTranslationMode;
	openAiApiKey: string;
	textAiApiEndpoint: string;
	advancedTrimModel: string;
	advancedTrimReasoningEffort: 'none' | 'low' | 'medium' | 'high';
	advancedAlsoAskReviewed: boolean;
	aiBoldCustomNote: string;
	aiWbwTranslationCustomNote: string;
	activeModalTab: 'advanced' | 'manual';
};

export type ExportSettings = {
	batchSizeMode: 'auto' | 'fixed';
	batchSize: number;
	parallelCaptureWorkers: number;
	videoCodec: 'h264' | 'h265';
	performanceProfile: PerformanceProfile;
	randomBackgroundFolder: string;
	includeQuranCaptionPromotion: boolean;
	quranCaptionPromotionPosition: 'start' | 'end';
};

export type DefaultValuesSettings = {
	exportFileNameFormat: string;
	youtubeVideoTitle: string;
	youtubeVideoDescription: string;
	projectCategories: string[];
	showTimelineVideoThumbnails: boolean;
};

export type SubtitleExportSettings = {
	subtitleFormat: 'SRT' | 'VTT';
	includedTarget: Record<string, boolean>;
	exportVerseNumbers: Record<string, boolean>;
	exportArabicAyahParentheses?: boolean;
	arabicTextFormat: 'Plain' | 'V1' | 'V2';
	customFileName: string;
};

export type SavedVideoStylePreset = {
	id: number;
	communityPresetId?: string;
	name: string;
	createdAt: string;
	updatedAt: string;
	resolution: { width: number; height: number };
	data: VideoStyleFileData;
};

const DEFAULT_TEXT_AI_ENDPOINT = 'https://api.openai.com/v1/responses';
const DEFAULT_HOME_EXPLORER_SELECTION: ExplorerSelection = { kind: 'all' };

export default class Settings extends SerializableBase {
	private static pendingSave = Promise.resolve();
	private static settingsFile: string = 'settings.json';
	private static readonly DEFAULT_EXPORT_SETTINGS: ExportSettings = {
		batchSizeMode: 'auto',
		batchSize: 64,
		parallelCaptureWorkers: 4,
		videoCodec: 'h264',
		performanceProfile: 'balanced',
		randomBackgroundFolder: '',
		includeQuranCaptionPromotion: false,
		quranCaptionPromotionPosition: 'end'
	};

	// État UI persistant
	persistentUiState = $state({
		// Indique si on affiche le moniteur d'exportation
		projectCardView: 'grid' as 'grid' | 'list',
		homeSortProperty: 'updatedAt' as HomeSortProperty,
		homeSortAscending: false,
		homeExplorerSelection: DEFAULT_HOME_EXPLORER_SELECTION as ExplorerSelection,
		homeExplorerVisible: true,
		showWaveforms: true,
		previewSnapping: true,
		transcriptFontSize: 16,
		lastClosedUpdateModal: new Date(0).toISOString(),
		lastClosedDonationPromptModal: new Date(0).toISOString(),
		lastClosedDonationBanner: new Date(0).toISOString(),
		dismissedHomepageMessageFingerprint: '',
		donationPromptImpressions: 0,
		videoExportFolder: '',
		wbwTranslationLanguage: 'en' as WbwTranslationLanguageCode,
		styleLibraryDeviceId: '',
		showTimelineWheelHints: true,
		showAntiCollisionNotice: true,
		subtitlesPlaybackControlsCollapsed: false,
		projectEditorLayout: { ...DEFAULT_PROJECT_EDITOR_LAYOUT } as ProjectEditorLayout,
		desktopNotificationsEnabled: true,
		hideReflectionPromptAfterExport: false,
		themeIntensity: 100,
		dimmedModalBackdrop: false,
		hasSeenTour: false,
		editorPanelScalePercent: -15,
		hasSelectedLanguage: false,
		showFirstVideoGuide: true,
		language: baseLocale,
		theme: 'default' as
			| 'default'
			| 'emerald-forest'
			| 'polar-ice'
			| 'desert-gold'
			| 'vintage-paper'
			| 'oled-stealth'
			| 'ethereal-glass'
			| 'minimal-zen'
			| 'inverted-minimal-zen'
	});

	autoSegmentationSettings = $state<AutoSegmentationSettings>({
		mode: 'api',
		localAsrMode: 'quran_word_timing',
		minSilenceMs: 200,
		minSpeechMs: 1000,
		padMs: 100,
		padLeftMs: 100,
		padRightMs: 200,
		legacyWhisperModel: 'base',
		multiAlignerModel: 'Base',
		cloudModel: 'Base',
		device: 'GPU',
		riwayah: 'hafs',
		hfToken: '',
		includeWbwTimestamps: false
	});

	aiTranslationSettings = $state<AITranslationSettings>({
		openAiApiKey: '',
		textAiApiEndpoint: DEFAULT_TEXT_AI_ENDPOINT,
		advancedTrimModel: 'gpt-5.4',
		advancedTrimReasoningEffort: 'none',
		projectTranslationReasoningMode: 'auto',
		analysisBatchSize: 100,
		projectTranslationBatchWords: 650,
		projectTranslationIslamicTerms: 'both',
		advancedAlsoAskReviewed: false,
		aiBoldCustomNote: '',
		aiWbwTranslationCustomNote: '',
		activeModalTab: 'advanced'
	});

	stockMediaSettings = $state<StockMediaSettings>({
		pexelsApiKey: '',
		pixabayApiKey: ''
	});

	speechToTextSettings = $state<SpeechToTextSettings>({
		provider: 'groq',
		groqApiKey: '',
		elevenLabsApiKey: '',
		groqModel: 'whisper-large-v3',
		elevenLabsModel: 'scribe_v2',
		language: 'ar',
		containsArabicTerms: false,
		transcribeInBatches: false,
		transcriptionBatchSeconds: 300,
		maxWords: 8,
		maxDuration: 6,
		paddingBeforeMs: 500,
		paddingAfterMs: 500
	});

	exportSettings = $state<ExportSettings>({ ...Settings.DEFAULT_EXPORT_SETTINGS });
	transitionSettings = $state<TransitionSettings>({
		durationSeconds: 2,
		video: 'cross-dissolve',
		audio: 'cross-fade-0db',
		favorites: [],
		presets: []
	});

	defaultValuesSettings = $state<DefaultValuesSettings>({
		exportFileNameFormat: DEFAULT_EXPORT_FILE_NAME_FORMAT,
		youtubeVideoTitle: '',
		youtubeVideoDescription: '',
		projectCategories: [...PROJECT_TYPE_OPTIONS],
		showTimelineVideoThumbnails: true
	});

	subtitleExportSettings = $state<SubtitleExportSettings>({
		subtitleFormat: 'SRT',
		includedTarget: { arabic: true },
		exportVerseNumbers: { arabic: true },
		arabicTextFormat: 'Plain',
		customFileName: ''
	});

	savedVideoStylePresets = $state<SavedVideoStylePreset[]>([]);

	static override __ignoredProperties = desktopShortcuts
		? ['shortcutCategories']
		: ['shortcutCategories', 'shortcuts'];
	shortcuts = $state(restoreShortcuts());

	// Version du logiciel
	appVersion: string = $state('0.0.0');

	constructor() {
		super();
	}

	/**
	 * Sauvegarde les paramètres de l'application.
	 */
	static async save() {
		const contents = JSON.stringify((globalState.settings ?? new Settings()).toJSON(), null, 2);
		// Empêche une écriture plus lente de rétablir les raccourcis précédents.
		const save = this.pendingSave.then(async () => {
			const filePath = await join(await appDataDir(), this.settingsFile);
			await writeTextFile(filePath, contents);
		});
		this.pendingSave = save.catch(() => {});
		return save;
	}

	/**
	 * Charge les paramètres de l'application.
	 */
	static async load() {
		if (globalState.settings) {
			// Déjà chargé
			return;
		}

		// Construis le chemin d'accès vers le fichier de paramètres
		const directory = await appDataDir();
		const filePath = await join(directory, this.settingsFile);

		// Vérifie que le fichier existe
		if (!(await exists(filePath))) {
			await mkdir(directory, { recursive: true });
			// Créer des paramètres par défaut
			globalState.settings = new Settings();

			// Signifie que c'est la première ouverture
			globalState.settings.appVersion = await VersionService.getAppVersion();

			// Telemetry
			AnalyticsService.trackAppInstalled(globalState.settings.appVersion || '0.0.0');

			await this.save();
			return;
		}

		// Lit le fichier JSON
		const fileContent = await readTextFile(filePath);
		let settingsData: Record<string, unknown>;
		try {
			settingsData = JSON.parse(fileContent);
		} catch {
			const backupPath = `${filePath}.corrupt-${Date.now()}`;
			await copyFile(filePath, backupPath);
			console.warn('Invalid settings JSON backed up to', backupPath);

			const settings = new Settings();
			settings.appVersion = await VersionService.getAppVersion();
			globalState.settings = settings;
			await this.save();
			return;
		}

		const settings = Settings.fromJSON(settingsData) as Settings;
		const previousVersion = settings.appVersion;
		let shouldSave = false;

		// Répare la mise en page avant de l'exposer aux composants et aux migrations.
		if (
			!settings.persistentUiState ||
			typeof settings.persistentUiState !== 'object' ||
			Array.isArray(settings.persistentUiState)
		) {
			settings.persistentUiState = new Settings().persistentUiState;
			shouldSave = true;
		}

		const projectEditorLayout = settings.persistentUiState.projectEditorLayout as
			| Partial<ProjectEditorLayout>
			| undefined;
		if (
			!projectEditorLayout ||
			typeof projectEditorLayout !== 'object' ||
			Array.isArray(projectEditorLayout)
		) {
			settings.persistentUiState.projectEditorLayout = { ...DEFAULT_PROJECT_EDITOR_LAYOUT };
			shouldSave = true;
		} else {
			// Migre les proportions du premier layout mobile vers la zone de styles agrandie.
			if (
				projectEditorLayout.stylePreviewHeight === 34 &&
				projectEditorLayout.styleTimelineHeight === 18
			) {
				projectEditorLayout.stylePreviewHeight = DEFAULT_PROJECT_EDITOR_LAYOUT.stylePreviewHeight;
				projectEditorLayout.styleTimelineHeight = DEFAULT_PROJECT_EDITOR_LAYOUT.styleTimelineHeight;
				shouldSave = true;
			} else if (
				projectEditorLayout.stylePreviewHeight === 28 &&
				projectEditorLayout.styleTimelineHeight === 11
			) {
				projectEditorLayout.styleTimelineHeight = DEFAULT_PROJECT_EDITOR_LAYOUT.styleTimelineHeight;
				shouldSave = true;
			}

			const usesPreviousDefaults =
				projectEditorLayout.upperSectionHeight === 68 &&
				projectEditorLayout.videoEditorPanelWidth === 300 &&
				projectEditorLayout.stylePanelWidth === 438 &&
				projectEditorLayout.subtitlesEditorLeftPanelWidth === 225 &&
				projectEditorLayout.subtitlesEditorRightPanelWidth === 200 &&
				projectEditorLayout.translationsEditorLeftPanelWidth === 230 &&
				projectEditorLayout.translationsEditorRightPanelWidth === 330 &&
				projectEditorLayout.exportPanelWidth === 350;

			if (usesPreviousDefaults) {
				settings.persistentUiState.projectEditorLayout = { ...DEFAULT_PROJECT_EDITOR_LAYOUT };
				shouldSave = true;
			} else {
				for (const key of Object.keys(DEFAULT_PROJECT_EDITOR_LAYOUT) as Array<
					keyof ProjectEditorLayout
				>) {
					if (
						typeof projectEditorLayout[key] !== 'number' ||
						!Number.isFinite(projectEditorLayout[key])
					) {
						projectEditorLayout[key] = DEFAULT_PROJECT_EDITOR_LAYOUT[key];
						shouldSave = true;
					}
				}
			}
		}
		// Évite une pause asynchrone entre la publication des paramètres et la synchronisation des raccourcis.
		const latestVersion = await VersionService.getAppVersion();
		globalState.settings = settings;

		const defaults = new Settings();
		if (desktopShortcuts) {
			const shortcuts = restoreShortcuts(settings.shortcuts);
			// Le constructeur préremplit la section même si elle manque dans le fichier.
			if (JSON.stringify(shortcuts) !== JSON.stringify(settingsData.shortcuts)) shouldSave = true;
			settings.shortcuts = shortcuts;
		}

		// Complète les paramètres sans importer les outils de classement et d'import V2.
		if (!settings.aiTranslationSettings || typeof settings.aiTranslationSettings !== 'object') {
			settings.aiTranslationSettings = defaults.aiTranslationSettings;
			shouldSave = true;
		}
		if (
			!settings.autoSegmentationSettings ||
			typeof settings.autoSegmentationSettings !== 'object'
		) {
			settings.autoSegmentationSettings = defaults.autoSegmentationSettings;
			shouldSave = true;
		}
		const segmentation = settings.autoSegmentationSettings;
		if (
			'whisperModel' in segmentation &&
			typeof segmentation.whisperModel === 'string' &&
			!segmentation.legacyWhisperModel
		) {
			segmentation.legacyWhisperModel =
				segmentation.whisperModel as AutoSegmentationSettings['legacyWhisperModel'];
		}
		for (const key of ['includeWordByWord', 'whisperModel', 'surahSplitterSurah'] as const) {
			if (key in segmentation) {
				Reflect.deleteProperty(segmentation, key);
				shouldSave = true;
			}
		}
		if (
			[
				'open_multi_aligner',
				'legacy_whisper',
				'muaalem_local',
				'surah_splitter',
				'quran_word_timing_old'
			].includes(segmentation.localAsrMode)
		) {
			segmentation.localAsrMode = 'quran_word_timing';
			segmentation.multiAlignerModel = 'Base';
			segmentation.includeWbwTimestamps = true;
			shouldSave = true;
		}
		for (const [key, value] of Object.entries(defaults.autoSegmentationSettings)) {
			const stored = segmentation[key as keyof AutoSegmentationSettings];
			if (typeof stored !== typeof value || (typeof stored === 'string' && !stored && value)) {
				Object.assign(segmentation, { [key]: value });
				shouldSave = true;
			}
		}
		if (!settings.exportSettings || typeof settings.exportSettings !== 'object') {
			settings.exportSettings = {} as ExportSettings;
			shouldSave = true;
		}
		if (!settings.defaultValuesSettings || typeof settings.defaultValuesSettings !== 'object') {
			settings.defaultValuesSettings = {
				exportFileNameFormat: DEFAULT_EXPORT_FILE_NAME_FORMAT,
				youtubeVideoTitle: '',
				youtubeVideoDescription: '',
				projectCategories: [...PROJECT_TYPE_OPTIONS],
				showTimelineVideoThumbnails: true
			};
			shouldSave = true;
		} else {
			if (!settings.defaultValuesSettings.exportFileNameFormat?.trim()) {
				settings.defaultValuesSettings.exportFileNameFormat = DEFAULT_EXPORT_FILE_NAME_FORMAT;
				shouldSave = true;
			}
			if (typeof settings.defaultValuesSettings.youtubeVideoTitle !== 'string') {
				settings.defaultValuesSettings.youtubeVideoTitle = '';
				shouldSave = true;
			}
			if (typeof settings.defaultValuesSettings.youtubeVideoDescription !== 'string') {
				settings.defaultValuesSettings.youtubeVideoDescription = '';
				shouldSave = true;
			}
			if (
				!Array.isArray(settings.defaultValuesSettings.projectCategories) ||
				settings.defaultValuesSettings.projectCategories.length === 0 ||
				settings.defaultValuesSettings.projectCategories.some(
					(category) => typeof category !== 'string' || !category.trim()
				)
			) {
				settings.defaultValuesSettings.projectCategories = [...PROJECT_TYPE_OPTIONS];
				shouldSave = true;
			}
			if (typeof settings.defaultValuesSettings.showTimelineVideoThumbnails !== 'boolean') {
				settings.defaultValuesSettings.showTimelineVideoThumbnails = true;
				shouldSave = true;
			}
		}
		if (!settings.subtitleExportSettings || typeof settings.subtitleExportSettings !== 'object') {
			settings.subtitleExportSettings = {
				subtitleFormat: 'SRT',
				includedTarget: { arabic: true },
				exportVerseNumbers: { arabic: true },
				arabicTextFormat: 'Plain',
				customFileName: ''
			};
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.showFirstVideoGuide !== 'boolean') {
			settings.persistentUiState.showFirstVideoGuide = true;
			shouldSave = true;
		}

		if (typeof settings.persistentUiState.showTimelineWheelHints !== 'boolean') {
			settings.persistentUiState.showTimelineWheelHints = true;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.previewSnapping !== 'boolean') {
			settings.persistentUiState.previewSnapping = true;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.showAntiCollisionNotice !== 'boolean') {
			settings.persistentUiState.showAntiCollisionNotice = true;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.subtitlesPlaybackControlsCollapsed !== 'boolean') {
			settings.persistentUiState.subtitlesPlaybackControlsCollapsed = false;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.dimmedModalBackdrop !== 'boolean') {
			settings.persistentUiState.dimmedModalBackdrop = false;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.desktopNotificationsEnabled !== 'boolean') {
			settings.persistentUiState.desktopNotificationsEnabled = true;
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.hideReflectionPromptAfterExport !== 'boolean') {
			settings.persistentUiState.hideReflectionPromptAfterExport = false;
			shouldSave = true;
		}
		if (
			!WBW_TRANSLATION_LANGUAGES.some(
				(language) => language.code === settings.persistentUiState.wbwTranslationLanguage
			)
		) {
			settings.persistentUiState.wbwTranslationLanguage = 'en';
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.styleLibraryDeviceId !== 'string') {
			settings.persistentUiState.styleLibraryDeviceId = '';
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.dismissedHomepageMessageFingerprint !== 'string') {
			settings.persistentUiState.dismissedHomepageMessageFingerprint = '';
			shouldSave = true;
		}
		if (typeof settings.persistentUiState.hasSelectedLanguage !== 'boolean') {
			settings.persistentUiState.hasSelectedLanguage = true;
			shouldSave = true;
		}
		const scale = settings.persistentUiState.editorPanelScalePercent;
		if (!Number.isInteger(scale) || scale < -60 || scale > 0 || scale % 5 !== 0) {
			settings.persistentUiState.editorPanelScalePercent = -15;
			shouldSave = true;
		}
		if (!isLocale(settings.persistentUiState.language)) {
			settings.persistentUiState.language = baseLocale;
			shouldSave = true;
		}
		const speechDefaults = defaults.speechToTextSettings;
		settings.speechToTextSettings = { ...speechDefaults, ...settings.speechToTextSettings };
		for (const key of ['paddingBeforeMs', 'paddingAfterMs'] as const) {
			if (
				!Number.isSafeInteger(settings.speechToTextSettings[key]) ||
				settings.speechToTextSettings[key] < 0
			) {
				settings.speechToTextSettings[key] = speechDefaults[key];
				shouldSave = true;
			}
		}
		const { transcriptFontSize } = settings.persistentUiState;
		if (
			!Number.isFinite(transcriptFontSize) ||
			transcriptFontSize < 12 ||
			transcriptFontSize > 32
		) {
			settings.persistentUiState.transcriptFontSize = 16;
			shouldSave = true;
		}
		if (!isAIReasoningMode(settings.aiTranslationSettings.projectTranslationReasoningMode)) {
			settings.aiTranslationSettings.projectTranslationReasoningMode = 'auto';
			shouldSave = true;
		}
		for (const [key, sizes, fallback] of [
			['analysisBatchSize', ANALYSIS_BATCH_SIZES, 100],
			['projectTranslationBatchWords', TRANSLATION_BATCH_SIZES, 650]
		] as const) {
			const value = settings.aiTranslationSettings[key];
			const normalized = normalizeAiBatchSize(value, sizes, fallback);
			if (value !== normalized) {
				settings.aiTranslationSettings[key] = normalized;
				shouldSave = true;
			}
		}
		if (
			!['translated', 'both', 'transliterated'].includes(
				settings.aiTranslationSettings.projectTranslationIslamicTerms
			)
		) {
			settings.aiTranslationSettings.projectTranslationIslamicTerms = 'both';
			shouldSave = true;
		}
		if (!settings.aiTranslationSettings.textAiApiEndpoint?.trim()) {
			settings.aiTranslationSettings.textAiApiEndpoint = DEFAULT_TEXT_AI_ENDPOINT;
			shouldSave = true;
		}
		if (!['advanced', 'manual'].includes(settings.aiTranslationSettings.activeModalTab)) {
			settings.aiTranslationSettings.activeModalTab = 'advanced';
			shouldSave = true;
		}
		if (typeof settings.aiTranslationSettings.aiWbwTranslationCustomNote !== 'string') {
			settings.aiTranslationSettings.aiWbwTranslationCustomNote = '';
			shouldSave = true;
		}
		if (!settings.stockMediaSettings || typeof settings.stockMediaSettings !== 'object') {
			settings.stockMediaSettings = {
				pexelsApiKey: '',
				pixabayApiKey: ''
			};
			shouldSave = true;
		}
		// ==========================

		// Regarde la version des settings. Si c'est pas la même, ça veut dire
		// que l'utilisateur vient de mettre à jour
		if (settings.appVersion !== latestVersion) {
			// Telemetry
			AnalyticsService.trackAppUpdated(settings.appVersion || 'unknown', latestVersion || '0.0.0');

			// Met à jour la version
			settings.appVersion = latestVersion || '0.0.0';

			shouldSave = true;
		}

		if (
			previousVersion === '3.6.14' &&
			settings.persistentUiState.projectEditorLayout.videoEditorPanelWidth === 300
		) {
			settings.persistentUiState.projectEditorLayout.videoEditorPanelWidth =
				DEFAULT_PROJECT_EDITOR_LAYOUT.videoEditorPanelWidth;
			shouldSave = true;
		}
		if ('chunkSize' in settings.exportSettings) {
			delete settings.exportSettings.chunkSize;
			shouldSave = true;
		}

		if (
			typeof settings.exportSettings.batchSize !== 'number' ||
			Number.isNaN(settings.exportSettings.batchSize)
		) {
			settings.exportSettings.batchSize = Settings.DEFAULT_EXPORT_SETTINGS.batchSize;
			shouldSave = true;
		}

		if (
			settings.exportSettings.batchSizeMode === 'auto' &&
			settings.exportSettings.batchSize === 12
		) {
			settings.exportSettings.batchSize = Settings.DEFAULT_EXPORT_SETTINGS.batchSize;
			shouldSave = true;
		}

		if (
			settings.exportSettings.batchSizeMode !== 'auto' &&
			settings.exportSettings.batchSizeMode !== 'fixed'
		) {
			settings.exportSettings.batchSizeMode = Settings.DEFAULT_EXPORT_SETTINGS.batchSizeMode;
			shouldSave = true;
		}

		if (
			typeof settings.exportSettings.parallelCaptureWorkers !== 'number' ||
			Number.isNaN(settings.exportSettings.parallelCaptureWorkers)
		) {
			settings.exportSettings.parallelCaptureWorkers =
				Settings.DEFAULT_EXPORT_SETTINGS.parallelCaptureWorkers;
			shouldSave = true;
		} else {
			const normalizedParallelCaptureWorkers = Math.max(
				1,
				Math.min(8, Math.round(settings.exportSettings.parallelCaptureWorkers))
			);
			if (settings.exportSettings.parallelCaptureWorkers !== normalizedParallelCaptureWorkers) {
				settings.exportSettings.parallelCaptureWorkers = normalizedParallelCaptureWorkers;
				shouldSave = true;
			}
		}

		if (
			settings.exportSettings.videoCodec !== 'h264' &&
			settings.exportSettings.videoCodec !== 'h265'
		) {
			settings.exportSettings.videoCodec = Settings.DEFAULT_EXPORT_SETTINGS.videoCodec;
			shouldSave = true;
		}

		const performanceProfile = settings.exportSettings.performanceProfile as string;
		if (performanceProfile === 'fastest') {
			settings.exportSettings.performanceProfile = 'balanced';
			shouldSave = true;
		} else if (performanceProfile === 'low_cpu') {
			settings.exportSettings.performanceProfile = 'max_quality';
			shouldSave = true;
		} else if (performanceProfile !== 'balanced' && performanceProfile !== 'max_quality') {
			settings.exportSettings.performanceProfile =
				Settings.DEFAULT_EXPORT_SETTINGS.performanceProfile;
			shouldSave = true;
		}

		if (typeof settings.exportSettings.randomBackgroundFolder !== 'string') {
			settings.exportSettings.randomBackgroundFolder =
				Settings.DEFAULT_EXPORT_SETTINGS.randomBackgroundFolder;
			shouldSave = true;
		}

		if (typeof settings.exportSettings.includeQuranCaptionPromotion !== 'boolean') {
			settings.exportSettings.includeQuranCaptionPromotion =
				Settings.DEFAULT_EXPORT_SETTINGS.includeQuranCaptionPromotion;
			shouldSave = true;
		}
		if (
			settings.exportSettings.quranCaptionPromotionPosition !== 'start' &&
			settings.exportSettings.quranCaptionPromotionPosition !== 'end'
		) {
			settings.exportSettings.quranCaptionPromotionPosition =
				Settings.DEFAULT_EXPORT_SETTINGS.quranCaptionPromotionPosition;
			shouldSave = true;
		}

		if ('chunkSize' in (settings.exportSettings as Record<string, unknown>)) {
			delete (settings.exportSettings as Record<string, unknown>).chunkSize;
			shouldSave = true;
		}

		if (
			settings.subtitleExportSettings.subtitleFormat !== 'SRT' &&
			settings.subtitleExportSettings.subtitleFormat !== 'VTT'
		) {
			settings.subtitleExportSettings.subtitleFormat = 'SRT';
			shouldSave = true;
		}
		if (!settings.subtitleExportSettings.includedTarget) {
			settings.subtitleExportSettings.includedTarget = {};
			shouldSave = true;
		}
		if (!settings.subtitleExportSettings.exportVerseNumbers) {
			settings.subtitleExportSettings.exportVerseNumbers = {};
			shouldSave = true;
		}
		if (
			settings.subtitleExportSettings.arabicTextFormat !== 'Plain' &&
			settings.subtitleExportSettings.arabicTextFormat !== 'V1' &&
			settings.subtitleExportSettings.arabicTextFormat !== 'V2'
		) {
			settings.subtitleExportSettings.arabicTextFormat = 'Plain';
			shouldSave = true;
		}
		if (typeof settings.subtitleExportSettings.customFileName !== 'string') {
			settings.subtitleExportSettings.customFileName = '';
			shouldSave = true;
		}

		if (shouldSave) {
			await this.save();
		}
	}
}

export enum SettingsTab {
	USER_INTERFACE = 'user-interface',
	SHORTCUTS = 'shortcuts',
	THEME = 'theme',
	NOTIFICATIONS = 'notifications',
	AI_KEY = 'ai-key',
	AI_BATCHES = 'ai-batches',
	TRANSCRIPT_KEY = 'transcript-key',
	QURAN_FOUNDATION = 'quran-foundation',
	DEFAULT_VALUES = 'default-values',
	BACKUP = 'backup',
	RESOURCES = 'resources',
	MEDIA_DEPENDENCIES = 'media-dependencies',
	SUPPORT = 'support',
	CONTACT = 'contact',
	ABOUT = 'about'
}
