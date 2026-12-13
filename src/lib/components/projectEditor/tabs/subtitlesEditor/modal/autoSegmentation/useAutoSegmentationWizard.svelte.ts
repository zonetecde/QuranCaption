import toast from 'svelte-5-french-toast';
import { projectTask } from '$lib/services/providers/projectTask';
import { capabilities } from '$lib/platform/capabilities';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AutoSegmentationSettings } from '$lib/classes/Settings.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import { globalState } from '$lib/runes/main.svelte';
import {
	checkLocalSegmentationStatus,
	getAutoSegmentationAudioInfo,
	getAutoSegmentationAudioLaneCount,
	installLocalSegmentationDeps,
	parseImportedSegmentationJson,
	runAutoSegmentation,
	runAutoSegmentationFromImportedJson,
	type AutoSegmentationResult,
	type LegacyWhisperModelSize,
	type LocalSegmentationStatus,
	type MultiAlignerModel,
	type SegmentationDevice,
	type SegmentationRiwayah,
	type SegmentationMode
} from '$lib/services/AutoSegmentation';
import { notifyLongTaskCompletion } from '$lib/services/UserAttentionService';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import {
	getSegmentationAnalyticsModel,
	startSegmentationRun,
	trackInstallFailure,
	trackSegmentationRun,
	type SegmentationAnalyticsParams
} from './helpers/analytics';
import {
	buildAudioLabel,
	formatVerseRange,
	getDeviceLabel,
	getSelectedModelLabel
} from './helpers/format';
import { deriveSelectionState, persistSettingsPatch } from './helpers/persist';
import { getWizardSteps } from './constants';
import { PredefinedSubtitleClip, SubtitleClip, TrackType } from '$lib/classes';
import type {
	AiVersion,
	SegmentationPreset,
	SubtitleApplicationMode,
	WizardRuntime,
	WizardSelectionState
} from './types';

const WORD_TIMING_READY_STORAGE_KEY = 'qc_quran_word_timing_ready';
let cachedLocalStatus: LocalSegmentationStatus | null = null;
let statusCheckPromise: Promise<void> | null = null;

/** Creates modal state and actions for the auto-segmentation wizard. */
export function useAutoSegmentationWizard() {
	const persisted = globalState.settings?.autoSegmentationSettings as
		| AutoSegmentationSettings
		| undefined;
	const initialSelection = deriveSelectionState(persisted);
	const initialAudioRiwayah = getAutoSegmentationAudioInfo(globalState.currentProject)?.riwayah;
	if (initialAudioRiwayah) initialSelection.riwayah = initialAudioRiwayah;
	const selection = $state<WizardSelectionState>(initialSelection);
	let minSilenceMs = $state(persisted?.minSilenceMs ?? 200);
	let minSpeechMs = $state(persisted?.minSpeechMs ?? 1000);
	let padMs = $state(persisted?.padMs ?? 100);
	let padLeftMs = $state(persisted?.padLeftMs ?? 100);
	let padRightMs = $state(persisted?.padRightMs ?? 200);
	let includeWbwTimestamps = $state(persisted?.includeWbwTimestamps ?? false);
	let subtitleApplicationMode = $state<SubtitleApplicationMode | null>('replace');
	let fillBySilence = $state(persisted?.fillBySilence ?? true);
	let extendBeforeSilence = $state(persisted?.extendBeforeSilence ?? false);
	let extendBeforeSilenceMs = $state(persisted?.extendBeforeSilenceMs ?? 50);
	let activeStepKey = $state<string>('version');
	let isRunning = $state(false);
	let result = $state<AutoSegmentationResult | null>(null);
	let localStatus = $state<LocalSegmentationStatus | null>(cachedLocalStatus);
	let isCheckingStatus = $state(false);
	let isInstallingDeps = $state(false);
	let installingEngine = $state<'legacy' | 'multi' | 'quran_word_timing' | null>(null);
	let installStatus = $state('');
	let installStatusProgress = $state<number | null>(null);
	let installStatusMessage = $state('');
	let currentStatus = $state('');
	let currentStatusProgress = $state<number | null>(null);
	let errorMessage = $state<string | null>(null);
	let warningMessage = $state<string | null>(null);
	let cloudCpuFallbackMessage = $state<string | null>(null);
	let importedJsonRaw = $state('');
	let importedJsonFileName = $state('');
	let importedJsonSegmentCount = $state(0);
	let importedJsonParseError = $state<string | null>(null);
	let selectedAudioLaneIndex = $state(0);
	const audioTracks = $derived(
		globalState.currentProject?.content.timeline.tracks.filter(
			(track) => track.type === TrackType.Audio
		) ?? []
	);
	let selectedAudioTrackId = $state(
		globalState.currentProject?.content.timeline.getMediaTrack(TrackType.Audio).id
	);
	const audioTrackId = $derived(audioTracks.find((track) => track.id === selectedAudioTrackId)?.id);

	/**
	 * Checks if WordTiming engine dependencies and models are already ready.
	 * Consults live engine status first, falling back to cache or local storage.
	 *
	 * @returns {boolean} Whether WordTiming setup is complete.
	 */
	const isWordTimingReadyFromCache = (): boolean => {
		if (cachedLocalStatus?.engines?.quranwordtiming?.usable) return true;
		if (cachedLocalStatus?.engines?.quranwordtiming?.ready) return true;
		if (typeof localStorage !== 'undefined') {
			return localStorage.getItem(WORD_TIMING_READY_STORAGE_KEY) === '1';
		}
		return false;
	};

	const selectedLocalEngineStatus = $derived(() => {
		if (selection.localAsrMode === 'legacy_whisper') return localStatus?.engines?.legacy ?? null;
		if (selection.localAsrMode === 'quran_word_timing')
			return localStatus?.engines?.quranwordtiming ?? null;
		return localStatus?.engines?.multi ?? null;
	});

	const isSetupReady = $derived(() => {
		if (selection.aiVersion === 'quran_word_timing') {
			if (selectedLocalEngineStatus()) {
				return Boolean(selectedLocalEngineStatus()?.usable);
			}
			return selection.aiVersion === 'quran_word_timing' && isWordTimingReadyFromCache();
		}
		return false;
	});

	const showExistingSubtitlesStep = $derived(
		(minimumCount = 3) =>
			globalState.getSubtitleTrack.clips.filter(
				(clip) => clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip
			).length >= minimumCount
	);
	const steps = $derived(() =>
		getWizardSteps(
			selection.aiVersion,
			selection.runtime,
			showExistingSubtitlesStep(),
			isSetupReady() && activeStepKey !== 'setup'
		)
	);
	const maxStep = $derived(() => Math.max(0, steps().length - 1));
	const currentStep = $derived(() => {
		const list = steps();
		const idx = list.findIndex((s) => s.key === activeStepKey);
		return idx >= 0 ? idx : Math.max(0, list.length - 1);
	});
	const currentStepKey = $derived(() => steps()[currentStep()]?.key ?? 'review');
	const supportsWbwTimestamps = () =>
		selection.aiVersion === 'multi_v2' ||
		selection.aiVersion === 'multi_v2_local' ||
		selection.aiVersion === 'quran_word_timing';
	const audioLaneCount = () =>
		getAutoSegmentationAudioLaneCount(globalState.currentProject, audioTrackId);
	const audioInfo = () =>
		getAutoSegmentationAudioInfo(globalState.currentProject, selectedAudioLaneIndex, audioTrackId);
	const hasAudio = () => !!audioInfo();
	const audioLabel = () => buildAudioLabel(audioInfo()?.fileName, audioInfo()?.clipCount);
	const runtimeLabel = () =>
		selection.runtime === 'cloud'
			? 'Cloud'
			: selection.runtime === 'local'
				? 'Local'
				: 'Hugging Face JSON import';
	const selectedModel = () =>
		selection.runtime === 'hf_json'
			? 'From imported JSON'
			: getSelectedModelLabel(
					selection.aiVersion,
					selection.mode,
					selection.legacyModel,
					selection.multiModel,
					selection.cloudModel
				);
	const selectedDevice = () =>
		selection.runtime === 'hf_json'
			? 'N/A'
			: getDeviceLabel(selection.aiVersion, selection.mode, selection.device);
	const effectiveDeviceLabel = () => {
		if (selection.runtime === 'hf_json') return 'N/A';
		if (result?.status === 'completed' && result.cloudGpuFallbackToCpu) return 'CPU';
		return selectedDevice();
	};
	const verseRange = () => formatVerseRange(result);
	const canStart = () => {
		if (showExistingSubtitlesStep() && subtitleApplicationMode === null) return false;
		if (selection.runtime === 'hf_json')
			return hasAudio() && importedJsonRaw.trim().length > 0 && !isRunning;
		if (selection.aiVersion === 'quran_word_timing' && !selectedLocalEngineStatus()?.usable)
			return false;
		return hasAudio() && !isRunning;
	};
	const canGoNext = () => {
		if (isRunning) return false;
		if (currentStepKey() === 'setup' && selection.mode === 'local') {
			return Boolean(selectedLocalEngineStatus()?.usable);
		}
		if (currentStepKey() === 'existing-subtitles') return subtitleApplicationMode !== null;
		return true;
	};
	const helperText = () =>
		result?.status === 'completed'
			? 'Segmentation completed. You can close and review the subtitles.'
			: currentStepKey() === 'setup' &&
				  selection.mode === 'local' &&
				  !selectedLocalEngineStatus()?.usable
				? 'Install the required local packages first.'
				: selection.mode === 'local'
					? "Local mode uses your computer's resources."
					: 'Cloud mode uses the Quranic Universal Aligner.';
	/** Persists a partial settings update. */
	function persistPatch(patch: Partial<AutoSegmentationSettings>): void {
		void persistSettingsPatch(patch);
	}

	/** Loads local engine readiness without blocking run action. */
	async function refreshLocalStatus(): Promise<void> {
		if (!capabilities.localSegmentation) return;
		isCheckingStatus = true;
		const promise = (async () => {
			try {
				localStatus = await checkLocalSegmentationStatus(selection.hfToken);
				cachedLocalStatus = localStatus;
				if (typeof localStorage !== 'undefined') {
					const ready = Boolean(
						localStatus?.engines?.quranwordtiming?.usable ??
							localStatus?.engines?.quranwordtiming?.ready
					);
					localStorage.setItem(WORD_TIMING_READY_STORAGE_KEY, ready ? '1' : '0');
				}
			} catch {
				localStatus = null;
			} finally {
				isCheckingStatus = false;
				statusCheckPromise = null;
			}
		})();
		statusCheckPromise = promise;
		await promise;
	}

	/** Changes AI family and applies runtime constraints. */
	function onVersionChange(aiVersion: AiVersion): void {
		if (!capabilities.localSegmentation && aiVersion !== 'multi_v2') return;
		selection.aiVersion = aiVersion;
		if (aiVersion === 'legacy_v1') {
			selection.mode = 'local';
			selection.runtime = 'local';
			selection.localAsrMode = 'legacy_whisper';
			if (includeWbwTimestamps) {
				includeWbwTimestamps = false;
				persistPatch({ includeWbwTimestamps: false });
			}
		} else if (aiVersion === 'multi_v2_local') {
			selection.mode = 'local';
			selection.runtime = 'local';
			selection.localAsrMode = 'multi_aligner';
			if (selection.multiModel !== 'Base' && selection.multiModel !== 'Large') {
				selection.multiModel = 'Base';
				persistPatch({ multiAlignerModel: selection.multiModel });
			}
		} else if (aiVersion === 'quran_word_timing') {
			selection.mode = 'local';
			selection.runtime = 'local';
			selection.localAsrMode = aiVersion;
			if (!includeWbwTimestamps) {
				includeWbwTimestamps = true;
				persistPatch({ includeWbwTimestamps: true });
			}
		} else {
			selection.mode = 'api';
			selection.runtime = 'cloud';
			selection.localAsrMode = 'multi_aligner';
			if (selection.multiModel !== 'Base' && selection.multiModel !== 'Large') {
				selection.multiModel = 'Base';
				persistPatch({ multiAlignerModel: selection.multiModel });
			}
		}
		goToStep(currentStep());
		persistPatch({ mode: selection.mode, localAsrMode: selection.localAsrMode });
		if (selection.mode === 'local') void refreshLocalStatus();
	}

	/** Updates runtime while preserving legacy local-only behavior. */
	function onModeChange(mode: SegmentationMode): void {
		if (!capabilities.localSegmentation && mode === 'local') return;
		selection.mode = selection.aiVersion === 'multi_v2' ? mode : 'local';
		selection.runtime = selection.mode === 'local' ? 'local' : 'cloud';
		if (selection.mode === 'local' && selection.aiVersion === 'multi_v2')
			selection.localAsrMode = 'multi_aligner';
		persistPatch({ mode: selection.mode, localAsrMode: selection.localAsrMode });
		if (selection.mode === 'local') void refreshLocalStatus();
	}

	/** Updates runtime for V2 while preserving persisted mode compatibility. */
	function setRuntime(runtime: WizardRuntime): void {
		if (selection.aiVersion !== 'multi_v2') {
			onModeChange('local');
			return;
		}
		onModeChange(runtime === 'cloud' ? 'api' : 'local');
	}

	/** Sets raw JSON import text and resets parsed state. */
	function setImportedJsonRaw(value: string): void {
		importedJsonRaw = value;
		importedJsonParseError = null;
		importedJsonSegmentCount = 0;
	}

	/** Loads a dropped/browsed JSON file for parsing. */
	async function loadImportedJsonFile(file: File): Promise<void> {
		importedJsonFileName = file.name;
		setImportedJsonRaw(await file.text());
	}

	/** Loads a JSON payload from a dropped desktop file path. */
	async function loadImportedJsonPath(filePath: string, fileContent: string): Promise<void> {
		importedJsonFileName = filePath.split(/[/\\]/).pop() ?? filePath;
		setImportedJsonRaw(fileContent);
	}

	/** Clears import payload and parse state. */
	function clearImportedJson(): void {
		importedJsonRaw = '';
		importedJsonFileName = '';
		importedJsonSegmentCount = 0;
		importedJsonParseError = null;
	}

	/** Prompts and stores the Hugging Face token for local V2. */
	async function promptHFToken(): Promise<void> {
		try {
			const token = await ModalManager.inputModal(
				'Enter your Hugging Face token',
				selection.hfToken,
				256,
				'hf_xxxxxxxxxxxxxxxxx'
			);
			selection.hfToken = token.trim();
			persistPatch({ hfToken: selection.hfToken });
			await refreshLocalStatus();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			errorMessage = `Token prompt failed: ${message}`;
		}
	}

	/** Clears token and refreshes local readiness. */
	async function clearHFToken(): Promise<void> {
		selection.hfToken = '';
		persistPatch({ hfToken: '' });
		await refreshLocalStatus();
	}

	/** Installs local dependencies for one engine with streamed status text. */
	async function installEngine(engine: 'legacy' | 'multi' | 'quran_word_timing'): Promise<void> {
		if (isInstallingDeps) return;
		isInstallingDeps = true;
		installingEngine = engine;
		installStatus = '';
		installStatusProgress = null;
		installStatusMessage = '';
		const unlisten = await listen<{ message: string; progress?: number }>(
			'install-status',
			(event) => {
				installStatusMessage = event.payload.message;
				if (typeof event.payload.progress === 'number') {
					installStatusProgress = Math.max(0, Math.min(100, event.payload.progress));
				}
				const payload = {
					step: 'install',
					message: event.payload.message
				};
				installStatus = `[segmentation][local][status][${engine}] STATUS:${JSON.stringify(payload)}`;
			}
		);
		try {
			await installLocalSegmentationDeps(
				engine,
				engine === 'multi' ? selection.hfToken : undefined
			);
			await refreshLocalStatus();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			errorMessage = `Failed to install ${engine} dependencies: ${message}`;
			trackInstallFailure(engine, localStatus);
		} finally {
			unlisten();
			isInstallingDeps = false;
			installingEngine = null;
			installStatus = '';
			installStatusProgress = null;
			installStatusMessage = '';
		}
	}

	/** Returns a segmentation status listener for both local and cloud runs. */
	async function listenSegmentationStatus(): Promise<UnlistenFn | null> {
		return listen<{ step?: string; message?: string; progress?: number }>(
			'segmentation-status',
			(event) => {
				const stages = (
					get(LL).editor as unknown as {
						alignmentStage: Record<string, () => string>;
					}
				).alignmentStage;
				const stageLabel = event.payload.step ? stages?.[event.payload.step]?.() : undefined;
				currentStatus = stageLabel ?? event.payload.message ?? get(LL).editor.processingAudio();
				if (typeof event.payload.progress === 'number') {
					currentStatusProgress = Math.max(0, Math.min(100, event.payload.progress));
				} else {
					currentStatusProgress = null;
				}
			}
		);
	}

	/** Stores response metadata for result/error panels. */
	function applySegmentationResponse(response: AutoSegmentationResult | null): void {
		if (!response) errorMessage = 'Segmentation failed. Please inspect logs.';
		else if (response.status === 'failed') errorMessage = response.message;
		else if (response.status === 'cancelled') errorMessage = 'Segmentation cancelled.';
		else {
			result = response;
			cloudCpuFallbackMessage = response.cloudGpuFallbackToCpu
				? 'GPU was unavailable for this run, so processing continued on Cloud CPU automatically.'
				: null;
			warningMessage = response.warning ?? null;
			if (response.warning) toast(response.warning);
		}
	}

	/**
	 * Signale la fin d'une segmentation IA standard à l'utilisateur.
	 *
	 * @param {AutoSegmentationResult | null} response Résultat final de la segmentation.
	 * @returns {Promise<void>} Promise résolue après l'envoi du signal.
	 */
	async function notifySegmentationCompletion(
		response: AutoSegmentationResult | null
	): Promise<void> {
		if (!response || response.status === 'cancelled') return;

		if (response.status === 'failed') {
			await notifyLongTaskCompletion({
				title: get(LL).editor.aiSegmentationFailed(),
				body: response.message,
				level: 'error'
			});
			return;
		}

		await notifyLongTaskCompletion({
			title: get(LL).editor.aiSegmentationFinished(),
			body: `Applied ${response.segmentsApplied} subtitle(s).`,
			level: 'success'
		});
	}

	/** Applies subtitles from the separate Hugging Face JSON import flow. */
	async function startImportedJsonSegmentation(): Promise<void> {
		if (!hasAudio() || importedJsonRaw.trim().length === 0) {
			importedJsonParseError =
				'Please provide a Hugging Face JSON payload before adding subtitles.';
			return;
		}
		const analyticsParams: SegmentationAnalyticsParams = {
			requestedMode: 'api',
			runtime: 'hf_json',
			version: selection.aiVersion,
			model: 'imported_json',
			device: 'not_applicable',
			minSilenceMs,
			minSpeechMs,
			padMs,
			includeWordByWord: includeWbwTimestamps,
			fillBySilence,
			extendBeforeSilence,
			extendBeforeSilenceMs
		};
		const analyticsWorkflow = startSegmentationRun(analyticsParams);

		isRunning = true;
		result = null;
		errorMessage = null;
		warningMessage = null;
		cloudCpuFallbackMessage = null;
		currentStatus = '';
		currentStatusProgress = null;

		let response: AutoSegmentationResult | null = null;
		try {
			const parsed = parseImportedSegmentationJson(importedJsonRaw);
			importedJsonSegmentCount = parsed.segmentCount;
			importedJsonParseError = null;
			response = await runAutoSegmentationFromImportedJson(
				globalState.currentProject!,
				parsed.response,
				{
					audioLaneIndex: selectedAudioLaneIndex,
					audioTrackId,
					fillBySilence,
					extendBeforeSilence,
					extendBeforeSilenceMs,
					subtitleApplicationMode: showExistingSubtitlesStep(1)
						? (subtitleApplicationMode ?? 'replace')
						: 'replace'
				}
			);
			applySegmentationResponse(response);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			importedJsonParseError = message;
			response = { status: 'failed', message };
			applySegmentationResponse(response);
		} finally {
			isRunning = false;
			currentStatus = '';
			currentStatusProgress = null;
			trackSegmentationRun(analyticsWorkflow, response, analyticsParams);
		}
	}

	/** Executes segmentation while preserving fallback and analytics behavior. */
	async function startSegmentation(): Promise<void> {
		const sourceProject = globalState.currentProject;
		if (!canStart() || !sourceProject) return;
		const isCurrent = projectTask(sourceProject);
		if (
			selection.mode === 'local' &&
			selection.localAsrMode === 'multi_aligner' &&
			!selection.hfToken.trim()
		) {
			errorMessage =
				'Private Local Quranic Universal Aligner requires a Hugging Face token with access to private models (hetchyy/r15_95m, hetchyy/r7).';
			return;
		}
		const extendBeforeSilenceEffective =
			selection.aiVersion === 'multi_v2' ? false : extendBeforeSilence;
		// The cloud aligner always returns word timings with each segment.
		const includeWbwTimestampsEffective =
			subtitleApplicationMode === 'align' ||
			selection.aiVersion === 'multi_v2' ||
			(includeWbwTimestamps && supportsWbwTimestamps());
		const analyticsParams: SegmentationAnalyticsParams = {
			requestedMode: selection.mode,
			runtime: selection.runtime,
			version: selection.aiVersion,
			model: getSegmentationAnalyticsModel(selection.aiVersion, selectedModel()),
			device: selectedDevice(),
			minSilenceMs,
			minSpeechMs,
			padMs,
			includeWordByWord: includeWbwTimestampsEffective,
			fillBySilence,
			extendBeforeSilence: extendBeforeSilenceEffective,
			extendBeforeSilenceMs
		};
		const analyticsWorkflow = startSegmentationRun(analyticsParams);
		isRunning = true;
		result = null;
		errorMessage = null;
		warningMessage = null;
		cloudCpuFallbackMessage = null;
		currentStatus = '';
		currentStatusProgress = null;
		const unlisten = await listenSegmentationStatus();
		let response: AutoSegmentationResult | null = null;
		try {
			if (!isCurrent()) return;
			response = await runAutoSegmentation(
				sourceProject,
				{
					onWarning: (message) => toast(message, { icon: '⚠️', duration: 10000 }),
					audioLaneIndex: selectedAudioLaneIndex,
					audioTrackId,
					minSilenceMs,
					minSpeechMs,
					padMs,
					padLeftMs,
					padRightMs,
					localAsrMode: selection.localAsrMode,
					legacyWhisperModel: selection.legacyModel,
					multiAlignerModel: selection.multiModel,
					cloudModel: selection.cloudModel,
					device: selection.device,
					riwayah: selection.riwayah,
					hfToken: selection.hfToken,
					includeWbwTimestamps: includeWbwTimestampsEffective,
					subtitleApplicationMode: showExistingSubtitlesStep()
						? (subtitleApplicationMode ?? 'replace')
						: 'replace',
					fillBySilence,
					extendBeforeSilence: extendBeforeSilenceEffective,
					extendBeforeSilenceMs
				},
				selection.mode
			);
			applySegmentationResponse(response);
			await notifySegmentationCompletion(response);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			response = { status: 'failed', message };
			applySegmentationResponse(response);
			await notifySegmentationCompletion(response);
		} finally {
			unlisten?.();
			isRunning = false;
			currentStatus = '';
			currentStatusProgress = null;
			trackSegmentationRun(analyticsWorkflow, response, analyticsParams);
		}
	}

	/** Applies preset timings and persists the timing trio. */
	function applyPreset(preset: SegmentationPreset): void {
		minSilenceMs = preset.minSilenceMs;
		padMs = preset.padMs;
		if (selection.aiVersion !== 'quran_word_timing') minSpeechMs = preset.minSpeechMs;
		persistPatch({ minSilenceMs, minSpeechMs, padMs });
	}

	/** Checks if a preset matches current timings. */
	function isPresetActive(preset: SegmentationPreset): boolean {
		return (
			minSilenceMs === preset.minSilenceMs &&
			(selection.aiVersion === 'quran_word_timing' || minSpeechMs === preset.minSpeechMs) &&
			padMs === preset.padMs
		);
	}

	/** Sets local legacy model and persists the choice. */
	function setLegacyModel(value: LegacyWhisperModelSize): void {
		selection.legacyModel = value;
		persistPatch({ legacyWhisperModel: value });
	}
	/** Sets local multi-aligner model and persists the choice. */
	function setMultiModel(value: MultiAlignerModel): void {
		selection.multiModel = value;
		persistPatch({ multiAlignerModel: value });
	}
	/** Sets cloud model and persists the choice. */
	function setCloudModel(value: 'Base' | 'Large'): void {
		selection.cloudModel = value;
		persistPatch({ cloudModel: value });
	}
	/** Sets preferred device and persists the choice. */
	function setDevice(value: SegmentationDevice): void {
		selection.device = value;
		persistPatch({ device: value });
	}
	/** Sets the reference riwayah used by the cloud aligner. */
	function setRiwayah(value: SegmentationRiwayah): void {
		selection.riwayah = value;
		persistPatch({ riwayah: value });
	}
	/** Sets min silence and persists it. */
	function setMinSilence(value: number): void {
		minSilenceMs = value;
		persistPatch({ minSilenceMs: value });
	}
	/** Sets min speech and persists it. */
	function setMinSpeech(value: number): void {
		minSpeechMs = value;
		persistPatch({ minSpeechMs: value });
	}
	/** Sets pad and persists it. */
	function setPad(value: number): void {
		padMs = value;
		persistPatch({ padMs: value });
	}
	function setPadLeft(value: number): void {
		padLeftMs = Math.max(0, Math.min(1000, value));
		persistPatch({ padLeftMs });
	}
	function setPadRight(value: number): void {
		padRightMs = Math.max(0, Math.min(1000, value));
		persistPatch({ padRightMs });
	}
	/** Active ou non la récupération des timestamps mot à mot. */
	function setIncludeWbwTimestamps(value: boolean): void {
		const nextValue = supportsWbwTimestamps() ? value : false;
		includeWbwTimestamps = nextValue;
		persistPatch({ includeWbwTimestamps: nextValue });
	}
	/**
	 * Définit comment appliquer les résultats quand des sous-titres existent déjà.
	 * @param {SubtitleApplicationMode} value Mode d'application sélectionné.
	 * @returns {void}
	 */
	function setSubtitleApplicationMode(value: SubtitleApplicationMode): void {
		subtitleApplicationMode = value;
	}
	/** Sets fill-by-silence and persists it. */
	function setFillBySilence(value: boolean): void {
		fillBySilence = value;
		persistPatch({ fillBySilence: value });
	}
	/** Sets extend-before-silence and persists it. */
	function setExtendBeforeSilence(value: boolean): void {
		extendBeforeSilence = value;
		persistPatch({ extendBeforeSilence: value });
	}
	/** Sets extension ms and persists it. */
	function setExtendBeforeSilenceMs(value: number): void {
		extendBeforeSilenceMs = value;
		persistPatch({ extendBeforeSilenceMs: value });
	}
	/**
	 * Définit la sous-piste audio utilisée par la segmentation.
	 * @param {number} value Index de la sous-piste sélectionnée.
	 * @returns {void}
	 */
	function setSelectedAudioLaneIndex(value: number): void {
		selectedAudioLaneIndex = Math.max(0, Math.min(audioLaneCount() - 1, value));
		const laneRiwayah = audioInfo()?.riwayah;
		if (laneRiwayah) selection.riwayah = laneRiwayah;
	}
	/**
	 * Change la piste analysée pour cette exécution puis sélectionne sa première sous-piste.
	 * @param {number} id Identifiant stable de la piste audio.
	 * @returns {void}
	 */
	function setAudioTrack(id: number): void {
		selectedAudioTrackId = id;
		setSelectedAudioLaneIndex(0);
	}

	/** Goes to any wizard step within bounds. */
	function goToStep(step: number): void {
		const targetStep = steps()[Math.max(0, Math.min(maxStep(), step))];
		if (targetStep) activeStepKey = targetStep.key;
	}
	/** Moves to the next wizard step. */
	async function goNext(): Promise<void> {
		if (currentStepKey() === 'setup' && isCheckingStatus && statusCheckPromise) {
			await statusCheckPromise;
		}
		if (!canGoNext()) {
			errorMessage = 'Install the required local packages before continuing.';
			return;
		}
		goToStep(currentStep() + 1);
	}
	/** Moves to the previous wizard step. */
	function goBack(): void {
		goToStep(currentStep() - 1);
	}

	return {
		get selection() {
			return selection;
		},
		get steps() {
			return steps();
		},
		get maxStep() {
			return maxStep();
		},
		get currentStepKey() {
			return currentStepKey();
		},
		get minSilenceMs() {
			return minSilenceMs;
		},
		get minSpeechMs() {
			return minSpeechMs;
		},
		get padMs() {
			return padMs;
		},
		get padLeftMs() {
			return padLeftMs;
		},
		get padRightMs() {
			return padRightMs;
		},
		get includeWbwTimestamps() {
			return includeWbwTimestamps;
		},
		get subtitleApplicationMode() {
			return showExistingSubtitlesStep(1) ? subtitleApplicationMode : 'replace';
		},
		/** @returns {boolean} Whether the JSON import can keep existing subtitles. */
		get hasExistingSubtitles() {
			return showExistingSubtitlesStep(1);
		},
		get showExistingSubtitlesStep() {
			return showExistingSubtitlesStep();
		},
		get fillBySilence() {
			return fillBySilence;
		},
		get extendBeforeSilence() {
			return extendBeforeSilence;
		},
		get extendBeforeSilenceMs() {
			return extendBeforeSilenceMs;
		},
		get currentStep() {
			return currentStep();
		},
		get isRunning() {
			return isRunning;
		},
		get result() {
			return result;
		},
		get localStatus() {
			return localStatus;
		},
		get isCheckingStatus() {
			return isCheckingStatus;
		},
		get isInstallingDeps() {
			return isInstallingDeps;
		},
		get installingEngine() {
			return installingEngine;
		},
		get installStatus() {
			return installStatus;
		},
		get installStatusProgress() {
			return installStatusProgress;
		},
		get installStatusMessage() {
			return installStatusMessage;
		},
		get currentStatus() {
			return currentStatus;
		},
		get currentStatusProgress() {
			return currentStatusProgress;
		},
		get errorMessage() {
			return errorMessage;
		},
		get warningMessage() {
			return warningMessage;
		},
		get cloudCpuFallbackMessage() {
			return cloudCpuFallbackMessage;
		},
		get importedJsonRaw() {
			return importedJsonRaw;
		},
		get importedJsonFileName() {
			return importedJsonFileName;
		},
		get importedJsonSegmentCount() {
			return importedJsonSegmentCount;
		},
		get importedJsonParseError() {
			return importedJsonParseError;
		},
		get audioTracks() {
			return audioTracks;
		},
		get audioTrackId() {
			return audioTrackId;
		},
		setAudioTrack,
		get audioLaneCount() {
			return audioLaneCount();
		},
		get selectedAudioLaneIndex() {
			return selectedAudioLaneIndex;
		},
		hasAudio,
		audioLabel,
		runtimeLabel,
		selectedModel,
		selectedDevice,
		effectiveDeviceLabel,
		verseRange,
		supportsWbwTimestamps,
		canStart,
		canGoNext,
		helperText,
		refreshLocalStatus,
		onVersionChange,
		onModeChange,
		setRuntime,
		startImportedJsonSegmentation,
		promptHFToken,
		clearHFToken,
		setImportedJsonRaw,
		loadImportedJsonFile,
		loadImportedJsonPath,
		clearImportedJson,
		installEngine,
		startSegmentation,
		applyPreset,
		isPresetActive,
		setLegacyModel,
		setMultiModel,
		setCloudModel,
		setDevice,
		setRiwayah,
		setMinSilence,
		setMinSpeech,
		setPad,
		setPadLeft,
		setPadRight,
		setIncludeWbwTimestamps,
		setSubtitleApplicationMode,
		setFillBySilence,
		setExtendBeforeSilence,
		setExtendBeforeSilenceMs,
		setSelectedAudioLaneIndex,
		goToStep,
		goNext,
		goBack
	};
}

export type AutoSegmentationWizard = ReturnType<typeof useAutoSegmentationWizard>;
