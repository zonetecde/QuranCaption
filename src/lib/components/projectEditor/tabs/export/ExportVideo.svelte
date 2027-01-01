<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import { inputHistory } from '../../inputHistory';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { videoFileExtension } from '$lib/constants/export';
	import { androidVideoFormats, videoEncoding } from '$lib/services/export/videoEncoding';
	import { onMount } from 'svelte';
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { isAndroid, isWindows } from '$lib/platform/capabilities';
	import { frameRate } from '$lib/core/time';
	import Exporter from '$lib/services/export/Exporter';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import ModalManager from '$lib/components/modals/ModalManager';
	import type { ToolTask } from '$lib/components/modals/background.svelte';
	import Settings, { SettingsTab } from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import TimeInput from './TimeInput.svelte';

	import ExportFolderPicker from './ExportFolderPicker.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { open } from '@tauri-apps/plugin-dialog';
	import { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
	import { presets } from '../../selection/SubtitlePresetPicker.svelte';
	import VerseRangeSlider from './VerseRangeSlider.svelte';
	import {
		exportVerseOptions,
		getVerseRangeSliderIndexes,
		splitVideoRanges
	} from './VerseRangeSlider';
	import {
		buildMeaningExportPrompts,
		buildMeaningExportVerses,
		validateMeaningExportRanges,
		type MeaningExportRange,
		type MeaningExportRangeValidationResult
	} from '$lib/services/export/MeaningExportRangeService';
	import {
		buildTextAIRequestBody,
		extractTextFromResponse,
		parseAiJsonResponse
	} from '$lib/services/ai/TextAIRequest';

	import { display } from '$lib/runes/display.svelte';

	const project = $derived(globalState.currentProject!);
	const opts = $derived(globalState.getExportState);
	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const speechCopy = $derived($LL.export.meaning);

	type ExportRangeMode = 'time' | 'verse' | 'meaning';
	let split = $state<'verse' | 'subtitle' | null>(null);
	let verseStartIndex = $state(0);
	let verseEndIndex = $state(0);
	let skipCopy = $derived(
		$LL.export as unknown as {
			addSkip: () => string;
			skip: () => string;
			setSkipStartToCursor: () => string;
			setSkipEndToCursor: () => string;
			removeSkip: () => string;
		}
	);
	let rangeCopy = $derived(
		$LL.export as unknown as {
			timeRangeMode: () => string;
			verseRangeMode: () => string;
			selectVerseRange: () => string;
			oneVideoPerVerse: () => string;
			oneVideoPerSubtitle: () => string;
			selectedVerseRange: (args: { start: string; end: string }) => string;
		}
	);
	type MeaningExportCopy = {
		meaningRangeMode: () => string;
		meaningRangeDescription: () => string;
		maxDuration: () => string;
		includeAllMeaningVerses: () => string;
		includeAllMeaningVersesDescription: () => string;
		generateMeaningRanges: () => string;
		meaningRangesEmpty: () => string;
		noMeaningVerses: () => string;
		meaningRangesGenerationFailed: () => string;
		meaningRangesSkipped: (args: { count: number }) => string;
		meaningRangesMissingVerses: (args: { count: number }) => string;
		meaningRangeOverLimit: () => string;
		exportAll: () => string;
	};
	let meaningCopy = $derived($LL.export as unknown as MeaningExportCopy);
	type RandomBackgroundCopy = {
		addRandomBackground: () => string;
		addRandomBackgroundDescription: () => string;
		selectRandomBackgroundFolder: () => string;
		randomBackgroundFolderDescription: () => string;
	};
	let randomBackgroundCopy = $derived($LL.export as unknown as RandomBackgroundCopy);
	type ExportReviewCopy = {
		exportLowConfidenceReviewWarning: (args: { count: number }) => string;
		exportMissingWordsReviewWarning: (args: { count: number }) => string;
		exportTranslationReviewWarning: (args: { count: number }) => string;
		exportReviewAcknowledgement: () => string;
	};
	let reviewCopy = $derived($LL.export as unknown as ExportReviewCopy);
	import { meaningSource } from '$lib/services/export/SpeechMeaningExportService';
	const exportVerses = $derived.by(() => {
		if (speech) return [];
		if (opts.exportRangeMode === 'meaning') return exportVerseOptions(globalState.getSubtitleClips);
		const units = exportVerseOptions(globalState.getSubtitleTrack.clips);
		for (const unit of units) {
			if (unit.surah) continue;
			const preset = presets.find((p) => p.label === unit.key);
			unit.key = preset
				? $LL.editor.captionDesk.phraseNames[preset.action]()
				: $LL.editor.predefinedLabel();
		}
		return units;
	});
	const stale = $derived(
		!!opts.meaningRanges.length && opts.meaningSource !== meaningSource(project)
	);
	const meaningRanges = $derived(
		stale
			? []
			: opts.meaningRanges.map((range) => {
					const adjustment = opts.meaningAdjustments[range.id];
					if (!adjustment) return range;
					const { startTime, endTime } = adjustment;
					if ('title' in range)
						return { ...range, startTime, endTime, durationMs: endTime - startTime };
					const { start, end } = getVerseRangeSliderIndexes(exportVerses, startTime, endTime);
					return {
						...range,
						startTime,
						endTime,
						startKey: exportVerses[start].key,
						endKey: exportVerses[end].key,
						durationMs: endTime - startTime,
						exceedsMaxDuration: endTime - startTime > opts.meaningMaxDurationSeconds * 1000
					};
				})
	);
	let selectedMeaningRangeIds = $derived(opts.selectedMeaningRangeIds ?? []);
	const selectedRanges = $derived(
		meaningRanges.filter((range) => selectedMeaningRangeIds.includes(range.id))
	);
	const activeMeaning = $derived(
		opts.exportRangeMode === 'meaning'
			? selectedRanges.find((range) => range.id === selectedMeaningRangeIds.at(-1))
			: undefined
	);
	let meaningSkippedRangeCount = $state(0);
	let meaningMissingVerseCount = $state(0);
	let isGeneratingMeaningRanges = $state(false);
	let meaningSession = $state.raw(new ManualAiSession('community', 'meaning_export'));
	let maxDuration = $state(60);
	let includeAll = $state(false);
	let exportReviewAcknowledged = $state(false);
	const diagnostics = $derived.by(() => {
		const visibleTranslationEditions =
			globalState.getProjectTranslation.addedTranslationEditions.filter(
				(edition) =>
					globalState.getVideoStyle.getStylesOfTarget(edition.name).findStyle('show-subtitles')
						?.value === true
			);

		const issues = [];
		for (const clip of globalState.getSubtitleTrack.clips) {
			if (!(clip instanceof ClipWithTranslation)) continue;
			const lowConfidence = !clip.hasBeenVerified && clip.needsReview;
			const missingWords = !clip.hasBeenVerified && clip.needsCoverageReview;
			let translations = 0;
			for (const edition of visibleTranslationEditions) {
				const translation = clip.translations[edition.name];
				if (
					!translation?.isStatusComplete() ||
					(clip instanceof SpeechClip &&
						translation instanceof SpeechTranslation &&
						!globalState.getProjectTranslation.hasSpeechTranslation(edition, clip, translation))
				) {
					translations++;
				}
			}
			if (lowConfidence || missingWords || translations)
				issues.push({
					start: clip.startTime,
					end: clip.endTime,
					lowConfidence,
					missingWords,
					translations
				});
		}
		return issues.sort((a, b) => a.start - b.start);
	});
	const exportReviewCounts = $derived.by(() => {
		const counts = {
			lowConfidence: 0,
			missingWords: 0,
			translations: 0,
			firstTranslation: -1,
			firstSubtitle: -1
		};
		const intervals = [...kept].sort((a, b) => a.start - b.start);
		let i = 0;
		for (const issue of diagnostics) {
			while (i < intervals.length && intervals[i].end <= issue.start) i++;
			if (!intervals[i]) break;
			if (intervals[i].start >= issue.end) continue;
			if (issue.lowConfidence) counts.lowConfidence++;
			if (issue.missingWords) counts.missingWords++;
			counts.translations += issue.translations;
			if (counts.firstSubtitle < 0 && (issue.lowConfidence || issue.missingWords))
				counts.firstSubtitle = issue.start;
			if (counts.firstTranslation < 0 && issue.translations) counts.firstTranslation = issue.start;
		}
		return counts;
	});
	let hasExportReviewIssues = $derived(
		exportReviewCounts.lowConfidence > 0 ||
			exportReviewCounts.missingWords > 0 ||
			exportReviewCounts.translations > 0
	);

	/** @returns {{start: number; end: number}} Bornes de la sélection courante. */
	function getVerseIndexesFromTime() {
		return getVerseRangeSliderIndexes(exportVerses, opts.videoStartTime, opts.videoEndTime);
	}

	/**
	 * Change le mode de sélection de la plage et aligne les temps sur les versets si nécessaire.
	 * @param {ExportRangeMode} mode Nouveau mode de sélection.
	 * @returns {void}
	 */
	function setExportRangeMode(mode: ExportRangeMode): void {
		ProjectHistoryManager.track('set export range mode', () => {
			globalState.getExportState.exportRangeMode = mode;
			if (mode !== 'meaning') opts.selectedMeaningRangeIds = [];
			if (mode === 'verse' && exportVerses.length) alignVerseRange();
		});
	}

	/**
	 * Demande à l'IA de générer des plages sémantiques à partir des versets de la vidéo.
	 * @returns {Promise<void>} Promesse terminée après la génération ou l'affichage de l'erreur.
	 */
	async function generateMeaningRanges(): Promise<void> {
		if (isGeneratingMeaningRanges) return;
		if (speech) {
			await ModalManager.meaningExportModal();
			return;
		}

		const exportCopy = get(LL).export as unknown as MeaningExportCopy;
		const manualCopy = get(LL).editor.manualAi;
		const aiSettings = globalState.settings?.aiTranslationSettings;
		if (!globalState.currentProject) return;
		const sourceProject = globalState.currentProject;
		const { history } = getProjectSession(sourceProject);
		const source = meaningSource(sourceProject);
		const session = new ManualAiSession(meaningSession.method, meaningSession.action);
		meaningSession = session;
		const clips = globalState.getSubtitleClips;
		const initialDuration = opts.meaningMaxDurationSeconds;
		const initialIncludeAll = opts.includeAllMeaningVerses;
		maxDuration = initialDuration;
		includeAll = initialIncludeAll;
		isGeneratingMeaningRanges = true;

		/**
		 * Prépare et applique les plages sur le projet d'origine.
		 * @param {ToolTask} task Traitement de la fenêtre.
		 * @param {(message: string) => void} fallback Passage au copier-coller en cas d'échec de la clé.
		 * @returns {Promise<void>} Application des plages.
		 */
		async function run(task: ToolTask, fallback: (message: string) => void): Promise<void> {
			const verses = await buildMeaningExportVerses(clips);
			task.signal.throwIfAborted();
			if (verses.length === 0) throw new Error(exportCopy.noMeaningVerses());

			const { systemPrompt, userPrompt } = buildMeaningExportPrompts(
				verses,
				maxDuration,
				includeAll
			);
			/**
			 * Contrôle les mêmes plages pour les réponses API et manuelles, sans mutation.
			 * @param {unknown} parsed Réponse JSON décodée.
			 * @returns {MeaningExportRangeValidationResult} Plages et avertissements validés.
			 */
			function validateResponse(parsed: unknown): MeaningExportRangeValidationResult {
				assertSourceUnchanged();
				const validation = validateMeaningExportRanges(parsed, verses, maxDuration, includeAll);
				if (!validation.ranges.length) throw new Error(exportCopy.meaningRangesEmpty());
				return validation;
			}

			/** Refuse toute réponse arrivée après une modification de la source. @returns {void} */
			function assertSourceUnchanged(): void {
				task.signal.throwIfAborted();
				const settings = sourceProject.projectEditorState.export;
				if (
					meaningSource(sourceProject) !== source ||
					settings.meaningMaxDurationSeconds !== initialDuration ||
					settings.includeAllMeaningVerses !== initialIncludeAll
				)
					throw new Error(manualCopy.sourceChanged());
			}

			let validation: MeaningExportRangeValidationResult | undefined;
			if (session.method === 'community') {
				session.start();
				validation = await session.request('meaning_export', {}, validateResponse, userPrompt);
				await session.confirm();
				session.finish();
			} else if (session.method === 'personal' && aiSettings) {
				let httpStatus: number | undefined;
				try {
					const response = await fetch(aiSettings.textAiApiEndpoint, {
						method: 'POST',
						signal: task.signal,
						headers: {
							'Content-Type': 'application/json',
							Authorization: `Bearer ${aiSettings.openAiApiKey}`
						},
						body: JSON.stringify(
							buildTextAIRequestBody(
								aiSettings.textAiApiEndpoint,
								aiSettings.advancedTrimModel || 'gpt-4o-mini',
								systemPrompt,
								userPrompt
							)
						)
					});
					httpStatus = response.status;
					if (!response.ok)
						throw new Error(get(LL).common.aiApiError({ status: String(response.status) }));
					const text = extractTextFromResponse(await response.json());
					if (!text) throw new Error(get(LL).common.aiEmptyResponse());
					validation = validateResponse(parseAiJsonResponse<unknown>(text));
				} catch (error) {
					assertSourceUnchanged();
					const invalidResponse = httpStatus !== undefined && httpStatus < 300;
					if (!task.signal.aborted)
						AnalyticsService.diagnose(
							'meaning_export',
							invalidResponse ? 'validate' : 'request',
							error,
							{
								mode: 'personal',
								httpStatus,
								code: invalidResponse ? 'invalid_response' : undefined
							}
						);
					console.error('[ExportVideo] Failed to generate meaning ranges via API:', error);
					fallback(exportCopy.meaningRangesGenerationFailed());
				}
			}
			if (!validation && session.method !== 'community') {
				session.start();
				validation = await session.request(
					'local',
					{},
					validateResponse,
					`${systemPrompt}\n\n${userPrompt}`
				);
			}
			if (!validation) throw new Error(manualCopy.invalid());
			assertSourceUnchanged();
			history.track('generate meaning export ranges', () => {
				sourceProject.projectEditorState.export.meaningMaxDurationSeconds = maxDuration;
				sourceProject.projectEditorState.export.includeAllMeaningVerses = includeAll;
				sourceProject.projectEditorState.export.selectedMeaningRangeIds = [];
				sourceProject.projectEditorState.export.meaningAdjustments = {};
				sourceProject.projectEditorState.export.meaningRanges = validation.ranges;
				sourceProject.projectEditorState.export.meaningSource = meaningSource(sourceProject);
			});
			meaningSkippedRangeCount = validation.skippedCount;
			meaningMissingVerseCount = validation.missingVerseKeys.length;
		}

		try {
			await ModalManager.manualAiPrompt({
				project: sourceProject,
				title: exportCopy.generateMeaningRanges(),
				session,
				configure: meaningOptions,
				run
			});
		} finally {
			isGeneratingMeaningRanges = false;
		}
	}

	/**
	 * Sélectionne une ou plusieurs plages sémantiques avec Ctrl/Cmd et applique la plage active.
	 * @param {MeaningExportRange} range Plage générée par l'IA.
	 * @param {MouseEvent} event Événement de clic de la carte.
	 * @returns {void}
	 */
	function selectMeaningRange(range: MeaningExportRange, event: MouseEvent): void {
		const isMultiSelect =
			event.ctrlKey ||
			event.metaKey ||
			display.compact ||
			(event instanceof PointerEvent && event.pointerType === 'touch');
		const isSelected = selectedMeaningRangeIds.includes(range.id);

		const nextSelectedIds = !isMultiSelect
			? [range.id]
			: isSelected
				? selectedMeaningRangeIds.filter((id) => id !== range.id)
				: [...selectedMeaningRangeIds, range.id];
		const activeRange = meaningRanges.find((candidate) => candidate.id === nextSelectedIds.at(-1));
		ProjectHistoryManager.track('select meaning export range', () => {
			opts.selectedMeaningRangeIds = nextSelectedIds;
			if (!activeRange) return;
			opts.videoStartTime = activeRange.startTime;
			opts.videoEndTime = activeRange.endTime;
		});
		if (!activeRange) return;
		globalState.getTimelineState.movePreviewTo = activeRange.startTime;
	}

	/**
	 * Exporte la plage active ou toutes les plages sémantiques sélectionnées.
	 * @returns {Promise<void>} Promesse résolue après la mise en file des exports.
	 */
	async function startVideoExport(): Promise<void> {
		if (!valid) return;
		if (split || outputs.length > 1) {
			await Exporter.queueVideoRanges(
				project,
				outputs.map((output) => output.range),
				!!split
			);
		} else {
			await Exporter.exportVideo(project);
		}
	}

	/** Mémorise le réglage de la carte sans modifier la proposition générée. @returns {void} */
	function saveMeaningAdjustment(): void {
		if (!activeMeaning) return;
		opts.meaningAdjustments[activeMeaning.id] = {
			startTime: opts.videoStartTime,
			endTime: opts.videoEndTime
		};
	}

	/**
	 * Déplace la borne de début de la plage de versets.
	 * @param {number} index Index du verset choisi.
	 * @returns {void}
	 */
	function handleVerseStartInput(index: number): void {
		const nextIndex = Math.min(index, verseEndIndex);
		const verse = exportVerses[nextIndex];
		if (!verse) return;

		ProjectHistoryManager.track('set export verse range start', () => {
			verseStartIndex = nextIndex;
			opts.videoStartTime = verse.startTime;
			saveMeaningAdjustment();
		});
	}

	/**
	 * Déplace la borne de fin de la plage de versets.
	 * @param {number} index Index du verset choisi.
	 * @returns {void}
	 */
	function handleVerseEndInput(index: number): void {
		const nextIndex = Math.max(index, verseStartIndex);
		const verse = exportVerses[nextIndex];
		if (!verse) return;

		ProjectHistoryManager.track('set export verse range end', () => {
			verseEndIndex = nextIndex;
			opts.videoEndTime = verse.endTime;
			saveMeaningAdjustment();
		});
	}

	/**
	 * Regroupe le déplacement continu d'une poignée dans l'historique du projet.
	 * @returns {void}
	 */
	function beginVerseRangeChange(): void {
		ProjectHistoryManager.begin('set export verse range');
	}

	/**
	 * Valide le déplacement continu d'une poignée dans l'historique du projet.
	 * @returns {void}
	 */
	function commitVerseRangeChange(): void {
		ProjectHistoryManager.commit();
	}

	/**
	 * Centre la nouvelle exclusion dans la plage disponible.
	 * @returns {void}
	 */
	function addSkipRange(): void {
		// Après la première exclusion, centrer les suivantes dans le plus grand espace libre.
		const free = excludeTimeRanges(
			[{ start: opts.videoStartTime, end: Math.min(duration, opts.videoEndTime) }],
			opts.skipRanges.map(({ startTime, endTime }) => ({ start: startTime, end: endTime }))
		).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
		if (!free || free.end - free.start < 2) return;
		const length = Math.min(1000, Math.floor((free.end - free.start) / 2));
		const startTime = Math.floor((free.start + free.end - length) / 2);
		ProjectHistoryManager.track('add export skip range', () => {
			opts.skipRanges.push({ startTime, endTime: startTime + length });
		});
	}

	/**
	 * Supprime une zone ignorée de l'export.
	 * @param {number} index Index de la zone à supprimer.
	 * @returns {void}
	 */
	function removeSkipRange(index: number): void {
		ProjectHistoryManager.track('remove export skip range', () => {
			globalState.getExportState.skipRanges.splice(index, 1);
		});
	}

	/** Demande le dossier avant d'activer le remplacement des vidéos.
	 * @param {HTMLInputElement} input Case de l'option.
	 * @returns {Promise<void>} Fin du choix du dossier.
	 */
	async function setAddRandomBackground(input: HTMLInputElement): Promise<void> {
		const enabled = input.checked;
		const source = project;
		if (enabled && !pref.randomBackgroundFolder.trim()) {
			input.checked = false;
			await selectRandomBackgroundFolder();
			if (source !== project || !pref.randomBackgroundFolder.trim()) return;
		}
		ProjectHistoryManager.track('toggle random export background', () => {
			opts.addRandomBackground = enabled;
		});
	}

	/**
	 * Ouvre le sélecteur et sauvegarde le dossier global de la pool d'arrière-plans.
	 * @returns {Promise<void>} Promesse terminée après la sauvegarde du réglage.
	 */
	async function selectRandomBackgroundFolder(): Promise<void> {
		if (!globalState.settings) return;

		const selected = isAndroid
			? await invoke<string>('pick_android_background_folder')
			: await open({
					directory: true,
					multiple: false,
					defaultPath: globalState.settings.exportSettings.randomBackgroundFolder || undefined
				});
		if (typeof selected !== 'string' || !selected.trim()) return;

		globalState.settings.exportSettings.randomBackgroundFolder = selected;
		await Settings.save();
	}

	/**
	 * Active ou désactive l'export limité à la récitation avec prise en charge de l'annulation.
	 * @param {boolean} enabled Nouvel état de l'option.
	 * @returns {void}
	 */
	function setExportOnlyRecitation(enabled: boolean): void {
		ProjectHistoryManager.track('toggle recitation-only export', () => {
			globalState.getExportState.exportOnlyRecitation = enabled;
		});
	}

	/**
	 * Sauvegarde l'activation globale de la carte promotionnelle Quran Caption.
	 * @param {boolean} enabled Nouvel état de l'option.
	 * @returns {Promise<void>} Promesse terminée après la sauvegarde du réglage.
	 */
	async function setQuranCaptionPromotionEnabled(enabled: boolean): Promise<void> {
		if (!globalState.settings) return;
		globalState.settings.exportSettings.includeQuranCaptionPromotion = enabled;
		await Settings.save();
	}

	/**
	 * Sauvegarde la position globale de la carte promotionnelle dans les vidéos exportées.
	 * @param {'start' | 'end'} position Nouvelle position.
	 * @returns {Promise<void>} Promesse terminée après la sauvegarde du réglage.
	 */
	async function setQuranCaptionPromotionPosition(position: 'start' | 'end'): Promise<void> {
		if (!globalState.settings) return;
		globalState.settings.exportSettings.quranCaptionPromotionPosition = position;
		await Settings.save();
	}

	/**
	 * Modifie la marge conservée autour des coupures de récitation.
	 * @param {number} marginMs Marge en millisecondes.
	 * @returns {void}
	 */
	function setRecitationCutMargin(marginMs: number): void {
		ProjectHistoryManager.track('set recitation export cut margin', () => {
			globalState.getExportState.recitationCutMarginMs = Math.max(0, Math.round(marginMs || 0));
		});
	}

	/**
	 * Modifie la durée minimale de silence qui déclenche une coupure.
	 * @param {number} durationMs Durée en millisecondes.
	 * @returns {void}
	 */
	function setRecitationMinimumSilence(durationMs: number): void {
		ProjectHistoryManager.track('set recitation export minimum silence', () => {
			globalState.getExportState.recitationMinimumSilenceMs = Math.max(
				0,
				Math.round(durationMs || 0)
			);
		});
	}

	/** @returns {void} Aligne la plage sur les limites des versets sélectionnés. */
	function alignVerseRange(): void {
		const indexes = getVerseIndexesFromTime();
		opts.videoStartTime = exportVerses[indexes.start].startTime;
		opts.videoEndTime = exportVerses[indexes.end].endTime;
	}

	onMount(() => {
		// Une ancienne fin enregistrée par verset peut dépasser le montage après une coupe.
		if (opts.exportRangeMode === 'verse' && opts.videoEndTime > duration && duration > 0) {
			ProjectHistoryManager.ignore(() => {
				opts.videoEndTime = duration;
			});
		}
		if (activeMeaning) {
			const range = activeMeaning;
			ProjectHistoryManager.ignore(() => {
				opts.videoStartTime = range.startTime;
				opts.videoEndTime = range.endTime;
			});
		}
		if (opts.rangeInitialized) return;
		ProjectHistoryManager.ignore(() => {
			opts.rangeInitialized = true;
			if (exportVerses.length && opts.exportRangeMode === 'time' && !opts.skipRanges.length) {
				opts.exportRangeMode = 'verse';
				if (opts.videoStartTime || (opts.videoEndTime && opts.videoEndTime !== duration))
					alignVerseRange();
			}
		});
	});

	// Un ancien projet peut avoir conservé l'option sans dossier associé.
	$effect(() => {
		if (opts.addRandomBackground && !pref.randomBackgroundFolder.trim()) {
			ProjectHistoryManager.ignore(() => {
				opts.addRandomBackground = false;
			});
			toast(d.noFolder());
		}
	});
	$effect(() => {
		if (!globalState.getExportState.videoStartTime) {
			globalState.getExportState.videoStartTime = 0;
		}
		if (!globalState.getExportState.videoEndTime && !globalState.getExportState.videoStartTime) {
			const endTime = globalState.currentProject!.content.timeline.getLongestTrackDuration().ms;
			ProjectHistoryManager.ignore(() => {
				opts.videoEndTime = endTime;
			});
		}
	});

	$effect(() => {
		if (opts.exportRangeMode === 'time' || !exportVerses.length) return;
		const indexes = getVerseIndexesFromTime();
		verseStartIndex = indexes.start;
		verseEndIndex = indexes.end;
	});

	/**
	 * Formate une plage sémantique avec une notation courte et sa durée réelle.
	 * @param {MeaningExportRange} range Plage sémantique à afficher.
	 * @returns {string} Libellé de plage accompagné de sa durée en secondes.
	 */
	function formatMeaningRangeLabel(range: MeaningExportRange): string {
		if ('title' in range) return range.title + ' (' + (range.durationMs / 1000).toFixed(1) + 's)';
		const [startSurah] = range.startKey.split(':');
		const [endSurah, endVerse] = range.endKey.split(':');
		const rangeLabel =
			startSurah === endSurah
				? `${range.startKey}-${endVerse}`
				: `${range.startKey}-${range.endKey}`;
		const durationSeconds = Math.max(0, range.durationMs) / 1000;
		const durationLabel = `${durationSeconds.toFixed(durationSeconds >= 10 ? 1 : 2)}s`;
		return `${rangeLabel} (${durationLabel})`;
	}

	import ExportPreview from './ExportPreview.svelte';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
	import { clock } from '../subtitlesEditor/desk';
	import {
		excludeTimeRanges,
		validVideoRange,
		retainedRanges,
		promotionDuration,
		outputDimensions
	} from '$lib/services/export/exportRanges';
	import Icon from '$lib/components/shared/Icon.svelte';
	import card from '../../../../../../src-tauri/resources/qc-promotion.svg.in?raw';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	const pref = $derived(globalState.settings!.exportSettings);
	const d = $derived(
		$LL.export.desk as typeof $LL.export.desk & {
			invalidValue: () => string;
			autoGpu: () => string;
			hardwareEncoder: () => string;
			cpuEncoder: () => string;
			noRecitation: () => string;
		}
	);
	const duration = $derived(project.content.timeline.getLongestTrackDuration().ms);
	const dim = $derived(
		project.content.videoStyle ? outputDimensions(project) : { width: 1920, height: 1080 }
	);
	const ratio = $derived.by(() => {
		let a = dim.width,
			b = dim.height;
		while (b) [a, b] = [b, a % b];
		return dim.width / a + ':' + dim.height / a;
	});
	const extension = $derived(videoFileExtension(opts));
	const codec = $derived(
		extension === 'mp4'
			? (opts.videoCodec ?? pref.videoCodec) === 'h264'
				? 'H.264'
				: 'H.265'
			: extension === 'mov'
				? 'ProRes 4444'
				: 'VP9'
	);
	const selection = $derived(
		opts.exportRangeMode === 'meaning'
			? selectedRanges
			: [{ startTime: opts.videoStartTime, endTime: opts.videoEndTime }]
	);
	const outputs = $derived.by(() => {
		const ranges = split
			? splitVideoRanges(globalState.getSubtitleTrack.clips, selection, split)
			: selection;
		return ranges
			.map((range) => ({
				range,
				kept: retainedRanges(project, range.startTime, range.endTime)
			}))
			.filter((output) => !split || output.kept.length);
	});
	const groups = $derived(outputs.map((output) => output.kept));
	const kept = $derived(groups.flat());
	const fileStarts = $derived(split ? groups.slice(1).map((group) => group[0].start) : []);
	const marked = $derived(selection.reduce((n, r) => n + r.endTime - r.startTime, 0));
	const net = $derived(kept.reduce((n, r) => n + r.end - r.start, 0));
	const promo = $derived(!opts.exportWithoutBackground && pref.includeQuranCaptionPromotion);
	const total = $derived(
		net +
			(promo
				? groups.reduce(
						(n, g) => n + promotionDuration(g.reduce((m, r) => m + r.end - r.start, 0)),
						0
					)
				: 0)
	);
	const invalid = $derived(videoEncoding(opts, opts.videoCodec ?? pref.videoCodec).invalid);
	let formats = $state.raw<string[]>();
	let probing = $state(false);
	let gpu = $state<string>();
	const requiresGpu = $derived(isWindows && extension === 'mp4' && opts.encoder === 'hardware');
	const checking = $derived(probing && (isAndroid || requiresGpu));
	const autoLabel = $derived(gpu ? d.autoGpu() : 'Auto');
	const cpuLabel = $derived(isWindows ? d.cpuEncoder() : d.software());
	/** Enregistre le choix validé dans l'historique de la révision par lots.
	 * @param {() => void} change Modification du réglage d'export.
	 * @returns {void}
	 */
	function changeExportSetting(change: () => void): void {
		if (globalState.shared.batchReview.active)
			ProjectHistoryManager.track('batch export settings', change);
		else change();
	}
	const encoderValue = $derived(
		opts.encoder !== 'hardware' ? opts.encoder : !isWindows ? 'auto' : gpu ? 'hardware' : ''
	);
	$effect(() => {
		if (!isAndroid && !isWindows) return;
		gpu = undefined;
		probing = false;
		if (isWindows && opts.exportWithoutBackground) return;
		const { width, height } = dim;
		const fps = opts.fps;
		const bitrate = isAndroid ? opts.bitrate : 0;
		const selectedCodec = isWindows ? (opts.videoCodec ?? pref.videoCodec) : undefined;
		formats = undefined;
		if (!(fps >= 1 && fps <= 120)) return;
		let cancelled = false;
		probing = true;
		const timer = setTimeout(async () => {
			try {
				if (isWindows) {
					const name = await invoke<string | null>('windows_video_encoder', {
						codec: selectedCodec,
						width,
						height,
						rate: frameRate(fps)
					});
					if (!cancelled && name) {
						const labels: Record<string, string> = {
							nvenc: 'NVIDIA NVENC',
							qsv: 'Intel Quick Sync',
							amf: 'AMD AMF'
						};
						gpu = labels[name.split('_')[1]] ?? name;
					}
					return;
				}
				const result = await androidVideoFormats(width, height, fps, bitrate || 0);
				if (!cancelled) formats = result;
			} catch (error) {
				// En cas d'échec de la sonde, l'export vérifie à nouveau le codec.
				console.warn(error);
			} finally {
				if (!cancelled) probing = false;
			}
		}, 350);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	});
	const unavailable = $derived(
		requiresGpu
			? !probing && !gpu
			: !!formats &&
					!formats.includes(
						opts.exportWithoutBackground
							? opts.transparentExportFormat
							: (opts.videoCodec ?? pref.videoCodec)
					)
	);
	const valid = $derived(
		!checking &&
			!unavailable &&
			groups.length > 0 &&
			groups.every((g) => g.length) &&
			selection.every((r) => validVideoRange(r.startTime, r.endTime, duration)) &&
			!invalid &&
			(opts.exportRangeMode === 'verse' ||
				opts.skipRanges.every((r) => r.endTime > r.startTime && r.startTime >= 0))
	);
	let advancedPanel: HTMLDetailsElement;
	let miscPanel = $state<HTMLDetailsElement>();
	// Laisser le navigateur gérer l’ouverture manuelle, y compris depuis la recherche.
	$effect(() => {
		if (unavailable || (invalid && invalid !== 'fps') || opts.addRandomBackground)
			advancedPanel.open = true;
	});
	$effect(() => {
		if (opts.addRandomBackground && miscPanel) miscPanel.open = true;
	});
	let busy = $state(false);
	const art = $derived.by(() => {
		const k = Math.max(1200 / dim.width, 800 / dim.height);
		const w = dim.width * k,
			h = dim.height * k;
		return (
			'data:image/svg+xml;charset=utf-8,' +
			encodeURIComponent(
				card
					.replaceAll('{width}', String(w))
					.replaceAll('{height}', String(h))
					.replaceAll('{left}', String(-w / 2))
					.replaceAll('{top}', String(-h / 2))
			)
		);
	});
	$effect(() => {
		if (!exportVerses.length && opts.exportRangeMode === 'verse') opts.exportRangeMode = 'time';
		if (speech) opts.exportOnlyRecitation = false;
	});
</script>

{#snippet meaningOptions(start: () => void, close: () => void)}
	{@const personal = meaningSession.method === 'personal'}
	{@const ai = globalState.settings?.aiTranslationSettings}
	{@const missingKey = personal && (!ai?.openAiApiKey.trim() || !ai.textAiApiEndpoint.trim())}
	<div class="space-y-5 p-5 max-sm:p-4">
		{#if personal}
			<button
				type="button"
				class="flex items-center gap-2 text-sm text-accent underline"
				onclick={() => {
					globalState.uiState.openSettingsSectionDirectly = true;
					globalState.uiState.settingsTab = SettingsTab.AI_KEY;
					globalState.uiState.isSettingsOpen = true;
					close();
				}}
			>
				<span class="material-icons text-lg" aria-hidden="true">settings</span>
				{$LL.editor.speechToText.textAiSettings()}
			</button>
		{/if}
		<div class="rounded-xl border border-color bg-primary px-4 text-sm">
			<div class="flex items-center justify-between gap-3 py-4">
				<label for="meaning-max-duration" class="font-medium text-primary"
					>{meaningCopy.maxDuration()}</label
				>
				<input
					id="meaning-max-duration"
					type="number"
					min="1"
					step="1"
					required
					class="input text-center tabular-nums"
					style="width: 6rem"
					bind:value={maxDuration}
				/>
			</div>
			<div class="border-t border-color py-4">
				<div class="flex items-center justify-between gap-3">
					<label class="cursor-pointer font-medium text-primary" for="meaning-include-all"
						>{meaningCopy.includeAllMeaningVerses()}</label
					>
					<StyleToggle
						id="meaning-include-all"
						label={meaningCopy.includeAllMeaningVerses()}
						checked={includeAll}
						mixed={false}
						onChange={(value) => (includeAll = value)}
					/>
				</div>
				<p class="mt-1 text-xs leading-relaxed text-thirdly">
					{meaningCopy.includeAllMeaningVersesDescription()}
				</p>
			</div>
		</div>
		<div class="flex flex-wrap justify-end gap-2">
			<button type="button" class="btn px-4 py-2.5" onclick={close}>{$LL.common.cancel()}</button>
			<button
				type="button"
				class="btn-accent px-5 py-2.5 font-semibold disabled:opacity-50"
				disabled={meaningSession.needsConsent ||
					missingKey ||
					!Number.isInteger(maxDuration) ||
					maxDuration < 1}
				onclick={start}
				>{meaningSession.method === 'manual'
					? $LL.editor.manualAi.prepare()
					: meaningCopy.generateMeaningRanges()}</button
			>
		</div>
	</div>
{/snippet}

<aside class="left">
	<h2>
		<Icon name="Scissors" />{$LL.export.exportRange()}<button
			class="ms-auto"
			onclick={() => {
				setExportRangeMode(exportVerses.length ? 'verse' : 'time');
				opts.videoStartTime = 0;
				opts.videoEndTime = duration;
				opts.skipRanges = [];
			}}>{d.reset()}</button
		>
	</h2>
	<section>
		<div class="seg" use:choiceKeys>
			{#each !exportVerses.length ? ['time', 'meaning'] : ['verse', 'time', 'meaning'] as mode}<button
					aria-pressed={opts.exportRangeMode === mode}
					onclick={() => setExportRangeMode(mode as ExportRangeMode)}
					>{mode === 'time'
						? rangeCopy.timeRangeMode()
						: mode === 'verse'
							? rangeCopy.verseRangeMode()
							: speech
								? speechCopy.mode()
								: meaningCopy.meaningRangeMode()}</button
				>{/each}
		</div>
		{#if opts.exportRangeMode === 'time'}
			<div class="pair">
				<TimeInput boundary="start" label={d.start()} bind:value={opts.videoStartTime} /><TimeInput
					boundary="end"
					label={d.end()}
					bind:value={opts.videoEndTime}
				/>
			</div>
		{:else if globalState.getExportState.exportRangeMode === 'meaning'}
			{#if speech}
				<p class="mb-4 text-sm text-thirdly">{speechCopy.description()}</p>
				<button
					type="button"
					class="primary"
					disabled={!globalState.getSpeechClips.length}
					onclick={() => void generateMeaningRanges()}>{speechCopy.generate()}</button
				>
				{#if meaningRanges.length && !display.compact}<p class="mt-2 text-xs text-thirdly">
						{speechCopy.selectionHint()}
					</p>{/if}
			{:else}
				<p>{meaningCopy.meaningRangeDescription()}</p>
				<button
					type="button"
					class="primary"
					disabled={isGeneratingMeaningRanges || !globalState.getSubtitleClips.length}
					onclick={() => void generateMeaningRanges()}
				>
					<span class="material-icons text-lg" aria-hidden="true">auto_awesome</span>
					{meaningCopy.generateMeaningRanges()}
				</button>
			{/if}
			{#if meaningRanges.length > 0}
				<div class="mt-4 grid grid-cols-1 gap-2">
					{#each meaningRanges as range (range.id)}
						<button
							type="button"
							class="flex-col rounded-md border px-2 py-2 text-xs font-medium transition-colors {range.exceedsMaxDuration
								? 'border-red-500 bg-red-500/10 text-red-300 hover:bg-red-500/20'
								: 'border-color bg-secondary text-secondary hover:border-accent-primary hover:text-primary'} {selectedMeaningRangeIds.includes(
								range.id
							)
								? 'ring-2 ring-accent-primary ring-offset-1 ring-offset-secondary'
								: ''}"
							aria-pressed={selectedMeaningRangeIds.includes(range.id)}
							title={range.exceedsMaxDuration ? meaningCopy.meaningRangeOverLimit() : undefined}
							onclick={(event) => selectMeaningRange(range, event)}
						>
							{formatMeaningRangeLabel(range)}<bdi class="block"
								>{clock(range.startTime)} → {clock(range.endTime)}</bdi
							>
							{#if 'context' in range}<span class="block text-thirdly">{range.context}</span>{/if}
						</button>
					{/each}
				</div>
			{:else if stale || speech || !globalState.getSubtitleClips.length}
				<p>
					{stale
						? speechCopy.sourceChanged()
						: speech
							? speechCopy.empty()
							: meaningCopy.noMeaningVerses()}
				</p>
			{/if}

			{#if meaningSkippedRangeCount > 0}
				<p class="mt-2 text-xs text-thirdly">
					{meaningCopy.meaningRangesSkipped({ count: meaningSkippedRangeCount })}
				</p>
			{/if}
			{#if meaningMissingVerseCount > 0}
				<p class="mt-2 text-xs text-red-300">
					{meaningCopy.meaningRangesMissingVerses({ count: meaningMissingVerseCount })}
				</p>
			{/if}
		{:else if exportVerses.length > 0}
			{#if !display.compact}<p class="text-thirdly text-sm mb-4">
					{rangeCopy.selectVerseRange()}
				</p>{/if}
			<div
				class={display.compact
					? 'px-2 pb-2'
					: 'rounded-lg border border-color bg-secondary px-4 py-5'}
			>
				<VerseRangeSlider
					editRangeLabel
					verses={exportVerses}
					startIndex={verseStartIndex}
					endIndex={verseEndIndex}
					startLabel={$LL.export.startTime()}
					endLabel={$LL.export.endTime()}
					onStartInput={handleVerseStartInput}
					onEndInput={handleVerseEndInput}
					onDragStart={beginVerseRangeChange}
					onDragEnd={commitVerseRangeChange}
				/>
			</div>
		{:else}
			<p class="text-thirdly text-sm">{$LL.editor.noSubtitleFallback()}</p>
		{/if}

		{#if opts.exportRangeMode === 'meaning' && selectedRanges.length === 1 && exportVerses.length > 0}
			<div class="mt-3 rounded-lg border border-color bg-secondary px-4 py-5">
				<div class="mb-5 text-center font-mono text-sm font-medium text-accent-primary">
					{rangeCopy.selectedVerseRange({
						start: exportVerses[verseStartIndex].key,
						end: exportVerses[verseEndIndex].key
					})}
				</div>
				<VerseRangeSlider
					verses={exportVerses}
					startIndex={verseStartIndex}
					endIndex={verseEndIndex}
					startLabel={$LL.export.startTime()}
					endLabel={$LL.export.endTime()}
					onStartInput={handleVerseStartInput}
					onEndInput={handleVerseEndInput}
					onDragStart={beginVerseRangeChange}
					onDragEnd={commitVerseRangeChange}
				/>
			</div>
		{/if}
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
	{#if opts.exportRangeMode === 'time' || activeMeaning}<section>
			<strong class="flex items-center gap-2"
				><Icon name="Scissors" />{d.skip()}<small class="ms-auto">{opts.skipRanges.length}</small
				></strong
			>
			{#each opts.skipRanges as range, i}<div class="pair">
					<TimeInput
						compact
						boundary="start"
						label={d.start() + ' ' + (i + 1)}
						bind:value={range.startTime}
					/><TimeInput
						compact
						boundary="end"
						label={d.end() + ' ' + (i + 1)}
						bind:value={range.endTime}
					/><button title={skipCopy.removeSkip()} onclick={() => removeSkipRange(i)}>✕</button>
				</div>{/each}
			<button class="add" onclick={addSkipRange}>＋ {skipCopy.addSkip()}</button>
		</section>{/if}
	{#if !speech}<section>
			<label class="pair"
				><strong class="flex items-center gap-2"
					><Icon name="AudioLines" />{$LL.export.exportOnlyRecitation()}</strong
				><input
					type="checkbox"
					role="switch"
					checked={opts.exportOnlyRecitation}
					onchange={(event) => setExportOnlyRecitation(event.currentTarget.checked)}
				/></label
			>
			<p>{$LL.export.exportOnlyRecitationDescription()}</p>
			{#if opts.exportOnlyRecitation}<label
					>{$LL.export.recitationMinimumSilence()}<input
						type="number"
						min="0"
						value={opts.recitationMinimumSilenceMs}
						onchange={(ev) => setRecitationMinimumSilence(ev.currentTarget.valueAsNumber)}
					/></label
				><label
					>{$LL.export.recitationCutMargin()}<input
						type="number"
						min="0"
						value={opts.recitationCutMarginMs}
						onchange={(ev) => setRecitationCutMargin(ev.currentTarget.valueAsNumber)}
					/></label
				>{/if}
		</section>{/if}
	<section>
		<label class="pair"
			><strong class="flex items-center gap-2"><Icon name="Image" />{d.card()}</strong><input
				type="checkbox"
				role="switch"
				aria-label={$LL.export.addQuranCaptionPromotion()}
				disabled={opts.exportWithoutBackground}
				checked={promo}
				onchange={(ev) => setQuranCaptionPromotionEnabled(ev.currentTarget.checked)}
			/></label
		>
		<p>
			{opts.exportWithoutBackground
				? $LL.export.rendersOnlyOverlay()
				: $LL.export.quranCaptionPromotionDescription()}
		</p>
		{#if promo}<label
				>{$LL.export.quranCaptionPromotionPosition()}<Select
					class="w-full"
					value={pref.quranCaptionPromotionPosition}
					onChange={setQuranCaptionPromotionPosition}
					options={[
						{ value: 'start', label: $LL.export.quranCaptionPromotionAtStart() },
						{ value: 'end', label: $LL.export.quranCaptionPromotionAtEnd() }
					] as const}
				/></label
			>
			<img class="max-h-48 w-full rounded-md object-contain" src={art} alt={d.card()} />
		{/if}
	</section>
	<section>
		<strong>{d.selection()}</strong>
		<div class="pair"><small>{d.marked()}</small><bdi>{clock(marked)}</bdi></div>
		{#if marked > net}
			<div class="pair danger-color">
				<span>{d.removed()}</span><bdi dir="ltr">−{clock(marked - net)}</bdi>
			</div>
		{/if}
		<div class="pair"><small>{d.output()}</small><bdi>{clock(total)}</bdi></div>
	</section>
</aside>
{#if project.content.videoStyle}
	<ExportPreview
		ranges={kept}
		{fileStarts}
		verses={exportVerses}
		{removeSkipRange}
		onTrim={activeMeaning ? saveMeaningAdjustment : undefined}
	/>
{/if}
{#snippet outputSettings()}
	<aside class="right">
		<h2><Icon name="SlidersHorizontal" />{d.settings()}</h2>
		<section>
			<label
				>{$LL.export.exportFileName()}<span class="relative"
					><input
						placeholder={speech && activeMeaning
							? project.detail.generateExportFileName(opts, [])
							: globalState.generateExportFileName()}
						bind:value={opts.customFileName}
						onchange={() =>
							(opts.customFileName = opts.customFileName.replace(/\.(mp4|mov|webm)$/i, ''))}
					/><small class="absolute end-3 top-2.5">.{extension}</small></span
				></label
			>
			<ExportFolderPicker />
		</section>
		<section class="quality">
			<label
				>{d.resolution()}<Select
					class="w-full"
					value={opts.outputSize}
					onChange={(value) => changeExportSetting(() => (opts.outputSize = value))}
					options={[
						{ value: 0, label: d.projectResolution() },
						...[360, 480, 720, 1080, 1440, 2160].map((value) => ({
							value,
							label: value + 'p' + (value === 1080 ? ' Full HD' : value === 2160 ? ' 4K' : '')
						}))
					]}
				/></label
			>
			<div class="pair">
				<small>{dim.width} × {dim.height} px</small><small>{ratio} {d.ratio()}</small>
			</div>
			<label class:pair={!display.compact}
				>{d.fps()}<input
					type="number"
					min="1"
					max="120"
					step="any"
					use:inputHistory={'batch export settings'}
					bind:value={opts.fps}
				/></label
			>{#if invalid === 'fps'}<small role="alert" class="danger-color"
					>{d.invalidValue()} 1–120</small
				>{/if}
		</section>
		<section>
			<details class="advanced" bind:this={advancedPanel}>
				<summary>{$LL.export.advancedSettings()}<Icon name="ChevronDown" size={16} /></summary>
				<div class="export-options">
					<label class="pair"
						>{$LL.export.exportWithoutBackground()}<input
							type="checkbox"
							role="switch"
							disabled={!opts.exportWithoutBackground &&
								!!formats &&
								!formats.includes('mov_prores_4444') &&
								!formats.includes('webm_vp9_alpha')}
							bind:checked={opts.exportWithoutBackground}
						/></label
					>
					{#if opts.exportWithoutBackground}
						<p>{$LL.export.rendersOnlyOverlay()}</p>
					{/if}
					{#if !speech}
						<label class="pair">
							{rangeCopy.oneVideoPerVerse()}
							<input
								type="checkbox"
								role="switch"
								checked={split === 'verse'}
								onchange={(event) => (split = event.currentTarget.checked ? 'verse' : null)}
							/>
						</label>
					{/if}
					<label class="pair">
						{rangeCopy.oneVideoPerSubtitle()}
						<input
							type="checkbox"
							role="switch"
							checked={split === 'subtitle'}
							onchange={(event) => (split = event.currentTarget.checked ? 'subtitle' : null)}
						/>
					</label>
				</div>
				{#if opts.exportWithoutBackground}
					<label
						>{$LL.export.transparentExportFormat()}<Select
							class="w-full"
							bind:value={opts.transparentExportFormat}
							options={[
								{
									value: 'mov_prores_4444',
									label: $LL.export.movQtrleRecommended(),
									disabled: !!formats && !formats.includes('mov_prores_4444')
								},
								{
									value: 'webm_vp9_alpha',
									label: $LL.export.webmVp9(),
									disabled: !!formats && !formats.includes('webm_vp9_alpha')
								}
							] as const}
						/></label
					>{#if invalid === 'format'}<small role="alert" class="danger-color"
							>{d.invalidValue()}
						</small>{/if}
				{:else}
					<label
						>{$LL.export.videoCodec()}<Select
							class="w-full"
							value={opts.videoCodec ?? pref.videoCodec}
							onChange={(codec) =>
								changeExportSetting(() => {
									if (globalState.shared.batchReview.active || opts.videoCodec)
										opts.videoCodec = codec;
									else {
										pref.videoCodec = codec;
										void Settings.save();
									}
								})}
							options={[
								{
									value: 'h264',
									label: 'H.264 / AVC MP4',
									disabled: !!formats && !formats.includes('h264')
								},
								{
									value: 'h265',
									label: 'H.265 / HEVC MP4',
									disabled: !!formats && !formats.includes('h265')
								}
							] as const}
						/></label
					>{#if invalid === 'format'}<small role="alert" class="danger-color"
							>{d.invalidValue()}
						</small>{/if}
					{#if !isAndroid}<label
							>{d.encoder()}<Select
								placeholder={checking ? $LL.common.loading() : $LL.editor.notAvailableLabel()}
								class="w-full"
								value={encoderValue}
								onChange={(value) => changeExportSetting(() => (opts.encoder = value))}
								options={[
									{ value: 'auto', label: autoLabel },
									...(gpu ? [{ value: 'hardware', label: d.hardwareEncoder() + ' ' + gpu }] : []),
									{ value: 'software', label: cpuLabel }
								]}
							/></label
						>{#if invalid === 'encoder'}<small role="alert" class="danger-color"
								>{d.invalidValue()}
							</small>{/if}{/if}
					<label class="pair"
						>{d.rate()}<input
							min="0"
							max="200"
							step="0.1"
							type="number"
							use:inputHistory={'batch export settings'}
							bind:value={opts.bitrate}
						/></label
					>{#if invalid === 'bitrate'}<small role="alert" class="danger-color"
							>{d.invalidValue()} 0 / 0.1–200</small
						>{/if}<small>0 = Auto</small>
					{#if opts.encoder === 'software' && !isAndroid}
						{#if !opts.bitrate}<label class="pair"
								>CRF<input
									type="number"
									min="0"
									max="51"
									use:inputHistory={'batch export settings'}
									bind:value={opts.crf}
								/></label
							>{#if invalid === 'crf'}<small role="alert" class="danger-color"
									>{d.invalidValue()} 0, 1, … 51</small
								>{/if}{/if}
						<label
							>{d.speed()}<Select
								class="w-full"
								value={opts.preset}
								onChange={(value) => changeExportSetting(() => (opts.preset = value))}
								options={['veryfast', 'fast', 'medium', 'slow'].map((value) => ({
									value,
									label: value
								}))}
							/></label
						>{#if invalid === 'preset'}<small role="alert" class="danger-color"
								>{d.invalidValue()}
							</small>{/if}{/if}
					<label class="pair"
						>{d.keyframes()}<input
							type="number"
							min="0"
							max="60"
							use:inputHistory={'batch export settings'}
							bind:value={opts.keyframes}
						/></label
					>{#if invalid === 'keyframes'}<small role="alert" class="danger-color"
							>{d.invalidValue()} 0, 1, … 60</small
						>{/if}
				{/if}
				<label
					>Audio (kbps)<Select
						class="w-full"
						value={opts.audioKbps}
						onChange={(value) => changeExportSetting(() => (opts.audioKbps = value))}
						options={[96, 128, 192, 256, 320].map((value) => ({ value, label: String(value) }))}
					/></label
				>{#if invalid === 'audio'}<small role="alert" class="danger-color"
						>{d.invalidValue()} kbps</small
					>{/if}
				{#if !opts.exportWithoutBackground}<details bind:this={miscPanel}>
						<summary>{d.misc()}<Icon name="ChevronDown" size={16} /></summary>
						<label class="pair"
							>{randomBackgroundCopy.addRandomBackground()}<input
								type="checkbox"
								role="switch"
								checked={opts.addRandomBackground}
								onchange={(ev) =>
									setAddRandomBackground(ev.currentTarget).catch((err) => toast.error(String(err)))}
							/></label
						>
						{#if opts.addRandomBackground}<p>
								{randomBackgroundCopy.addRandomBackgroundDescription()}
							</p>
							<button class="break-all" onclick={selectRandomBackgroundFolder}
								>{pref.randomBackgroundFolder ||
									randomBackgroundCopy.selectRandomBackgroundFolder()}</button
							>{/if}
					</details>{/if}
			</details>
			<small
				>{extension.toUpperCase()}
				{codec}
				{extension !== 'mp4'
					? d.software()
					: opts.encoder === 'software'
						? cpuLabel
						: requiresGpu
							? (gpu ?? '')
							: 'Auto'}
				{encoderValue === 'auto' && gpu ? gpu : ''}</small
			>
		</section>
		<section>
			<strong>{d.summary()}</strong>
			<div class="pair"><small>{$LL.export.videoExportOption()}</small>{codec} {opts.fps} fps</div>
			<div class="pair">
				<small>Audio</small>{extension === 'webm' ? 'Opus' : 'AAC'}
				{opts.audioKbps} kbps
			</div>
			<div class="pair"><small>{d.files()}</small>{groups.length} × {extension.toUpperCase()}</div>
		</section>
	</aside>
{/snippet}
<div class="contents output-stack">
	{#if !display.compact}{@render outputSettings()}{/if}
	<footer>
		{#if checking}<p role="status">{$LL.export.videoCodec()} · {$LL.common.loading()}</p>
		{:else if unavailable}<p role="alert">
				{requiresGpu ? d.hardwareEncoder() : ''}
				{codec} · {$LL.editor.notAvailableLabel()} · {dim.width} × {dim.height} · {opts.fps} fps
			</p>
		{:else if !valid && !invalid}<p role="alert">
				{groups.some((group) => !group.length) && marked > 0
					? opts.exportOnlyRecitation
						? d.noRecitation()
						: $LL.export.noContentAfterSkips()
					: d.empty()}
			</p>{/if}
		{#if hasExportReviewIssues}
			<div class="warning" role="alert">
				<details open class="group">
					<summary class="flex items-center gap-1">
						{$LL.common.review()}
						<bdi
							>{exportReviewCounts.lowConfidence +
								exportReviewCounts.missingWords +
								exportReviewCounts.translations}</bdi
						>
						<span class="ms-auto group-open:rotate-180"><Icon name="ChevronDown" size={16} /></span>
					</summary>
					{#if exportReviewCounts.firstSubtitle >= 0}
						<div class="pair">
							<div>
								{#if exportReviewCounts.lowConfidence}<div>
										{reviewCopy.exportLowConfidenceReviewWarning({
											count: exportReviewCounts.lowConfidence
										})}
									</div>{/if}
								{#if exportReviewCounts.missingWords}<div>
										{reviewCopy.exportMissingWordsReviewWarning({
											count: exportReviewCounts.missingWords
										})}
									</div>{/if}
							</div>
							<button
								onclick={() => {
									globalState.getTimelineState.movePreviewTo = exportReviewCounts.firstSubtitle;
									project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
								}}>{$LL.common.review()} →</button
							>
						</div>
					{/if}
					{#if exportReviewCounts.translations}
						<div class="pair">
							<span
								>{reviewCopy.exportTranslationReviewWarning({
									count: exportReviewCounts.translations
								})}</span
							>
							<button
								onclick={() => {
									globalState.getTimelineState.movePreviewTo = exportReviewCounts.firstTranslation;
									project.projectEditorState.currentTab = ProjectEditorTabs.Translations;
								}}>{$LL.common.review()} →</button
							>
						</div>
					{/if}
				</details>
				<label class="flex cursor-pointer items-center gap-2 py-1 text-start">
					<input type="checkbox" class="h-4 w-4 shrink-0" bind:checked={exportReviewAcknowledged} />
					{reviewCopy.exportReviewAcknowledgement()}
				</label>
			</div>
		{/if}
		<div class="action">
			<div class="pair"><small>{d.duration()}</small><bdi>{clock(total)}</bdi></div>
			<button
				class="primary"
				aria-busy={busy}
				disabled={!valid || busy || (hasExportReviewIssues && !exportReviewAcknowledged)}
				onclick={async () => {
					busy = true;
					try {
						await startVideoExport();
					} catch (err) {
						AnalyticsService.diagnose('video_export', 'prepare', err);
						toast.error(String(err));
					} finally {
						busy = false;
					}
				}}
				><Icon name="Upload" />{groups.length > 1
					? speech && !split
						? speechCopy.exportSelected()
						: meaningCopy.exportAll()
					: $LL.export.exportButton()}</button
			>
		</div>
	</footer>
</div>

<style>
	@media (width < 64rem) {
		.right {
			display: flex;
			flex-direction: column;
		}
		.right h2 {
			order: -2;
		}
		.quality div.pair,
		.quality > small {
			grid-column: 1 / -1;
			grid-row: 2;
		}
		.quality > small {
			grid-row: 3;
		}
	}
	details[open] {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	summary {
		font-weight: 600;
		cursor: pointer;
		list-style: none;
		padding-block: 6px;
	}
	.advanced summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.advanced[open] > summary :global(svg),
	.advanced details[open] > summary :global(svg) {
		transform: rotate(180deg);
	}
	.advanced[open]::details-content {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.export-options {
		border-bottom: 1px solid var(--line);
		padding-bottom: 8px;
	}
	.export-options label {
		min-height: 34px;
		margin-inline: -6px;
		padding: 4px 6px;
		border-radius: var(--ui-radius);
		cursor: pointer;
	}
	.export-options label:hover {
		background: var(--bg-accent);
	}
	.export-options label:has(input:checked) {
		color: var(--blue);
	}
	@media (any-pointer: coarse) {
		.export-options label {
			min-height: 44px;
		}
	}
	.add {
		background: var(--active);
		min-height: 36px !important;
	}
	.warning {
		background: #ffb74720;
		border: 1px solid #ffb74750;
		border-radius: 8px;
		padding: 4px 10px;
		font-size: var(--ui-label);
	}
	.warning details {
		gap: 0;
	}
	.warning .pair {
		color: var(--text-primary);
	}
	.warning button {
		padding-inline: 5px;
		white-space: nowrap;
	}
	.action {
		display: grid;
		gap: 10px;
	}
	@media (width<64rem) {
		.action {
			grid-template-columns: 1fr 1.4fr;
			align-items: center;
		}
		.action .pair {
			display: grid;
			gap: 1px;
		}
	}
</style>
