<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { isAndroid } from '$lib/platform/capabilities';
	import ExportFolderPicker from '../projectEditor/tabs/export/ExportFolderPicker.svelte';
	import ExportService from '$lib/services/export/ExportService';
	import LocalEngineStatus from '$lib/components/LocalEngineStatus.svelte';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { materializeSelectedFile, withSelectedFile } from '$lib/platform/files';
	import { AssetType } from '$lib/classes/enums';
	import {
		isBatchProjectSegmentationVerified,
		canAddBatchEdition,
		type BatchMediaMode,
		type BatchProjectItem,
		type BatchVariant
	} from '$lib/classes/project/Batch';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import {
		localModels,
		SUBDIVIDE_MAX_WORDS_DISABLED as wordLimit
	} from '$lib/services/segmentation/types';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		BatchMediaService,
		type BatchMediaActivity,
		type BatchMediaQueueProgress
	} from '$lib/services/batch/BatchMediaService';
	import { BatchService } from '$lib/services/batch/BatchService';
	import {
		BatchSegmentationService,
		inspectBatchSegmentationEligibility,
		type BatchSegmentationActivity,
		type BatchSegmentationEligibility,
		type BatchSegmentationLiveStatus,
		type BatchSegmentationQueueProgress
	} from '$lib/services/batch/BatchSegmentationService';
	import {
		buildBatchSegmentationRunConfiguration,
		type BatchSegmentationRunConfiguration
	} from '$lib/services/batch/BatchSegmentationSettings';
	import { discordService } from '$lib/services/app/DiscordService';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { notifyLongTaskCompletion } from '$lib/services/app/UserAttentionService';
	import {
		openBatchReviewProject,
		openBatchTranslationReviewProject,
		startBatchReview
	} from '$lib/services/batch/BatchReviewNavigationService';
	import {
		BatchTranslationService,
		type BatchTranslationQueueProgress
	} from '$lib/services/batch/BatchTranslationService';

	import { get } from 'svelte/store';
	import { onMount, onDestroy } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
	import {
		BatchStyleService,
		setBatchBackground,
		type BatchStyleProgress
	} from '$lib/services/batch/BatchStyleService';
	import {
		BatchExportService,
		inspectBatchExportEligibility,
		type BatchExportEligibility,
		type BatchExportOperation,
		type BatchExportProgress
	} from '$lib/services/batch/BatchExportService';
	import { open } from '@tauri-apps/plugin-dialog';
	import ModalManager from '$lib/components/modals/ModalManager';
	import Icon from '../shared/Icon.svelte';
	import BatchProgressCard from './BatchProgressCard.svelte';
	import BatchProjectTable from './BatchProjectTable.svelte';
	import { openProject as openEditorProject } from '$lib/editor/session/openProject';
	import {
		BatchWorkspaceWorkflow,
		type BatchWorkspaceOperation,
		flagged,
		targets,
		type Scope
	} from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
	import { openBatchWorkspace } from '$lib/services/batch/BatchWorkspaceOpeningService';
	import { batchMessage, getBatchSegmentationError } from './batchProjectPresentation';
	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import { batchPositions, CommunityDenied } from '$lib/services/ai/community';
	import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import {
		AnalyticsService,
		reconcileBatchStageTerminalCounts,
		type BatchAnalyticsStage
	} from '$lib/services/app/AnalyticsService';

	const workflow = new BatchWorkspaceWorkflow();
	let batch = $derived(workflow.batch);
	let error = $state('');
	let queueError = $state('');
	let opening = $state(false);
	let selectionSaveQueue = Promise.resolve();
	let selectedIds = $derived(workflow.selectedProjectIds);
	let showMediaModal = $state(false);
	let selectedMode = $state<BatchMediaMode>('audio_only');
	let queueActive = $derived(workflow.isActive('media'));
	let segmentationQueueActive = $derived(workflow.isActive('segmentation'));
	let translationProgress = $state<Record<string, BatchTranslationQueueProgress>>({});
	let pendingEditions = $state<string[]>([]);

	let showFetchTranslationsModal = $state(false);
	let showReviewEditionModal = $state(false);

	const view = batchView(globalState.currentBatchId);
	let selectedTranslationEditionNames = $derived(view.editions);
	let skipExistingTranslations = $state(true);
	let activeTranslationEditionName = $state<string | null>(
		globalState.shared.batchTranslationEditionName
	);
	let revision = $state(0);

	let activities = $state<Map<number, BatchMediaActivity>>(new Map());
	let queueProgress = $state<BatchMediaQueueProgress>({
		active: 0,
		completed: 0,
		failed: 0,
		remaining: 0,
		progress: 0
	});
	let showSegmentationModal = $state(false);
	let segmentationModalLoading = $state(false);
	let localReady = $state(false);
	let batchPermission = $state(false);
	let segmentationRuntimeError = $state<string | null>(null);
	let segmentationInspection = $state<BatchSegmentationEligibility[]>([]);
	let replaceExistingSubtitles = $state(false);
	let alignExisting = $state(false);
	let localModel = $derived(
		globalState.settings?.autoSegmentationSettings.localModel ?? 'QuranReciteToText'
	);
	let segmentationMode = $derived(globalState.settings?.autoSegmentationSettings.mode ?? 'api');
	let segmentationActivities = $state<Map<number, BatchSegmentationActivity>>(new Map());
	let segmentationLive = $state<Map<number, BatchSegmentationLiveStatus>>(new Map());
	let segmentationProgress = $state<BatchSegmentationQueueProgress>({
		active: 0,
		completed: 0,
		needsReview: 0,
		failed: 0,
		remaining: 0,
		progress: 0,
		total: 0
	});
	let segmentationPipelineDetail = $derived.by(() => {
		let aligning = 0;
		let timing = 0;
		let waitingTiming = 0;
		for (const live of segmentationLive.values()) {
			if (live.resumeAt)
				return batchMessage('cloudResume', { time: new Date(live.resumeAt).toLocaleTimeString() });
			if (live.message === 'queued_timing' || live.message === 'alignment_complete')
				waitingTiming++;
			else if (live.message === 'timing' || live.message === 'splitting') timing++;
			else if (live.message) aligning++;
		}
		const parts = [];
		if (aligning) parts.push(batchMessage('segmentationPipelineAligning', { count: aligning }));
		if (timing) parts.push(batchMessage('segmentationPipelineTiming', { count: timing }));
		if (waitingTiming)
			parts.push(batchMessage('segmentationPipelineWaitingTiming', { count: waitingTiming }));
		return parts.join(' ');
	});
	let showStyleModal = $state(false);
	let showBackgroundModal = $state(false);
	import { applyAppearance, type Matching } from '$lib/services/batch/batchAppearance';
	let selectedStylePreset = $state<SavedVideoStylePreset | null>(null);
	let matching = $state<Matching>({ mode: 'matchAuto', choices: {} });
	let presetBusy = $state(false),
		reference = $state<number>(),
		rendering = $state(false);
	let styleOverwriteConfirmed = $state(false);
	let styleQueueActive = $derived(workflow.isActive('style'));
	let styleProgress = $state<BatchStyleProgress>({
		active: 0,
		completed: 0,
		failed: 0,
		remaining: 0,
		total: 0
	});
	let showExportModal = $state(false);
	let exportModalLoading = $state(false);
	// Les écritures du service doivent atteindre les lignes du manifeste sans proxy intermédiaire.
	let exportInspection = $state.raw<BatchExportEligibility[]>([]);
	let exportOutputFolder = $state('');
	let exportNonReadyProjects = $state(false);
	let exportOnlyRecitation = $state(false);
	let exportModalTab = $state<'video' | 'youtube' | 'subtitles'>('video');
	let youtubeChaptersChoice = $state<
		'Each Surah' | 'Each Verse' | 'Each Hizb' | 'Each Juz' | 'Each Rub'
	>('Each Surah');
	let exportQueueActive = $derived(workflow.isActive('export'));
	let exportProgress = $state<BatchExportProgress>({
		activeProjectName: null,
		completed: 0,
		failed: 0,
		remaining: 0,
		total: 0
	});

	let projects = $derived.by(() => {
		void revision;
		void globalState.currentProject;
		return batch ? [...batch.projects] : [];
	});

	import { editRow } from '$lib/services/batch/editRow';
	import { Status } from '$lib/classes/project/Status';
	import { getStatusLabel } from '$lib/i18n/statusMapper';
	import { androidBackButton } from '$lib/platform/android/back';
	import ResizableDivider from '../projectEditor/ResizableDivider.svelte';
	import CollapsedPanel from '../projectEditor/CollapsedPanel.svelte';
	import BatchImportPage from './BatchImportPage.svelte';
	import BatchVariants from './BatchVariants.svelte';
	import BatchPreset from './BatchPreset.svelte';

	import { presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
	import { batchActionGroups, batchView } from './batchView.svelte';

	const m = batchMessage;
	let variantDraft = $state<BatchVariant[]>();
	let variantEditor = $state<BatchVariants>();
	let scope = $state<Scope>(view.scope),
		adding = $state(false),
		variants = $state(false),
		drawer = $state(''),
		hideCatalog = $state(false),
		hideSettings = $state(false),
		left = $state(252),
		right = $state(312),
		catalog = $state('');
	let action = $derived(view.action);
	const aiSession = new ManualAiSession('personal');
	const aiAction = $derived(
		action === 'aiSplitLongSubtitles'
			? 'subtitle_split'
			: action === 'aiTrimTranslations'
				? 'translation_trim'
				: action === 'detectRefs'
					? 'detect_subtitle_references'
					: ''
	);
	$effect(() => {
		view.scope = scope;
	});
	let speech = $derived(batch?.kind === 'speech');
	let filtered = $derived.by(() => {
		const rows = projects.filter(
			(p) =>
				(!view.alerts || flagged(p)) &&
				(p.projectName + ' ' + p.reciter + ' ' + p.source.value)
					.toLowerCase()
					.includes(view.query.toLowerCase())
		);
		return view.sort ? rows.sort((a, b) => a.projectName.localeCompare(b.projectName)) : rows;
	});
	let selectedProjects = $derived(targets(projects, filtered, selectedIds, scope));
	let hiddenCount = $derived(
		selectedIds.size - filtered.filter((p) => selectedIds.has(p.projectId)).length
	);
	let reviewable = $derived(selectedProjects.filter((p) => canOpen(p.projectId)));
	let firstSeg = $derived(reviewable.find((p) => p.segmentation.status === 'needs_review'));
	let queryRows = $derived(reviewable.filter(flagged));
	const groups = $derived(batchActionGroups(speech));
	$effect(() => {
		const panel = globalState.uiState.searchPanel;
		if (adding || globalState.currentProject || opening || workflow.isGlobalOperationActive())
			return;
		if (panel === 'variants') variants = true;
		if (panel === 'catalog') {
			variants = false;
			hideCatalog = false;
			catalog = '';
			drawer = 'catalog';
		}
	});
	import { parseEdition } from '$lib/services/translations/editionImport';

	import { readTextFile } from '@tauri-apps/plugin-fs';
	let language = $state('');
	let minWords = $state(1),
		maxWords = $state(10),
		onlyStopSigns = $state(false);
	let invalidSplit = $derived(
		action === 'manualSplit' &&
			(!Number.isInteger(minWords) ||
				!Number.isInteger(maxWords) ||
				minWords < 1 ||
				minWords > maxWords ||
				maxWords > wordLimit)
	);
	let reports = $state<Record<string, string[]>>({});
	let results = $derived(reports[action] ?? []);
	let status = $state(0),
		visible = $state(true),
		referenceId = $state<number>();
	let ready = $derived.by(() => {
		switch (action) {
			case 'addEdition':
				return selectedProjects.filter(
					(p) =>
						(canAddBatchEdition(p) || workflow.createsSubtitles(p.projectId)) &&
						[...selectedTranslationEditionNames].some(
							(name) =>
								!skipExistingTranslations ||
								!p.translations[name] ||
								['failed', 'not_added'].includes(p.translations[name].status)
						)
				);
			case 'importMedia':
				return eligibleSelected;
			case 'aiSegmentation':
				return segmentationSelected;
			case 'timingRows':
				return segmentationSelected.filter((p) => p.catalog && !p.segmentation.segmentsApplied);
			case 'transcribe':
			case 'importSeg':
				return segmentationSelected.filter((p) => !p.segmentation.segmentsApplied);
			case 'manualSplit':
			case 'detectRefs':
			case 'emptyEdition':
			case 'importEdition':
				return selectedProjects.filter(
					(p) =>
						p.segmentation.segmentsApplied > 0 ||
						isBatchProjectSegmentationVerified(p) ||
						workflow.createsSubtitles(p.projectId)
				);
			case 'reviewEditor':
				return queryRows;
			case 'reviewTranslationProjects':
				return reviewable.filter((p) =>
					Object.values(p.translations).some((e) => e.status === 'needs_review')
				);
			case 'moveEdition':
			case 'removeEdition':
			case 'visibility':
			case 'syncEditor':
			case 'fetchTranslationsFromProjects':
			case 'aiTrimTranslations':
				return fetchEligibleProjects;
			case 'syncFilters':
				return selectedProjects.filter((p) => p.projectId !== referenceId);
			default:
				return selectedProjects;
		}
	});
	let ignored = $derived.by(() => {
		const ids = new Set(ready.map((p) => p.projectId));
		return selectedProjects.filter((p) => !ids.has(p.projectId));
	});
	/** @param {BatchProjectItem} item Ligne. @param {number} i Position. @returns {string} Valeur finale. */
	function rowName(item: BatchProjectItem, i: number): string {
		return view.value.replaceAll('{n}', String(i + 1)).replaceAll('{name}', item.projectName);
	}
	/** @param {string} key Action à configurer. @returns {void} */
	function chooseAction(key: string): void {
		if (actionBlocked(key)) return;
		if (key === 'newRows') {
			drawer = '';
			adding = true;
			return;
		}
		if (key === 'variantsTab') {
			drawer = '';
			variants = true;
			return;
		}
		view.action = key;
		drawer = 'settings';
		view.value =
			key === 'resolutionRows' ? '1920x1080' : key === 'renameRows' ? '{n} - {name}' : '';
	}
	/** @returns {void} Ferme le dernier panneau. */
	function back(): void {
		if (globalState.currentProject) return;
		if (adding) adding = false;
		else if (showMediaModal) showMediaModal = false;
		else if (showStyleModal) showStyleModal = false;
		else if (showExportModal) showExportModal = false;
		else if (showBackgroundModal) showBackgroundModal = false;
		else if (showSegmentationModal) showSegmentationModal = false;
		else if (showFetchTranslationsModal) showFetchTranslationsModal = false;
		else if (showReviewEditionModal) showReviewEditionModal = false;
		else if (drawer) drawer = drawer === 'settings' ? 'catalog' : '';
		else if (variants) variants = false;
		else if (!incompatibleQueueActive) backToHome();
	}
	/** @param {BatchProjectItem} item Ligne à remonter. @returns {Promise<void>} Ordre enregistré, indépendant du tri visuel. */
	async function moveUp(item: BatchProjectItem): Promise<void> {
		if (!batch || view.sort || incompatibleQueueActive) return;
		const i = batch.projects.indexOf(item);
		if (i < 1 || !workflow.begin('delete')) return;
		const prev = batch.projects[i - 1];
		try {
			const a = await ProjectService.load(item.projectId),
				b = await ProjectService.load(prev.projectId);
			if (a.detail.batchId !== batch.id || b.detail.batchId !== batch.id)
				throw Error('INVALID_BATCH_MEMBER');
			a.detail.batchOrder = prev.order;
			b.detail.batchOrder = item.order;
			await ProjectService.save(a);
			try {
				await ProjectService.save(b);
			} catch (e) {
				a.detail.batchOrder = item.order;
				await ProjectService.save(a);
				throw e;
			}
			[prev.order, item.order] = [item.order, prev.order];
			batch.projects.splice(i - 1, 2, item, prev);
			revision++;
			await BatchService.save(batch);
		} catch (e) {
			queueError = String(e);
		} finally {
			workflow.finish('delete');
		}
	}
	/** @param {BatchProjectItem} item Ligne incomplète. @returns {Promise<void>} Source choisie. */
	async function relink(item: BatchProjectItem): Promise<void> {
		const file = await open();
		if (!batch || typeof file !== 'string' || item.media.status === 'completed') return;
		item.catalog = undefined;
		item.source = { kind: 'file', value: await materializeSelectedFile(file, item.projectId) };
		item.media.status = 'pending';
		item.media.error = null;
		await BatchService.save(batch);
		refreshProjectRow(item);
	}
	/** @returns {Promise<void>} Exécute la commande sur une liste figée. */
	async function launch(): Promise<void> {
		if (!batch || !ready.length || invalidSplit || actionBlocked(action)) return;
		if (aiAction && aiSession.needsConsent) return;
		const community = !!aiAction && aiSession.method === 'community';
		if (aiAction && !community) {
			const settings = globalState.settings!.aiTranslationSettings;
			if (!settings.openAiApiKey.trim() || !settings.textAiApiEndpoint.trim()) {
				toast.error(
					!settings.openAiApiKey.trim()
						? get(LL).translations.configureAiKeyFirst()
						: get(LL).translations.configureTextAiFirst()
				);
				return;
			}
		}
		reports[action] = [];
		const items = [...ready],
			key = action;
		const split =
			key === 'manualSplit' ? { min: minWords, max: maxWords, onlyStopSigns } : undefined;
		drawer = '';
		// Garder la portée et les réglages stables pendant la sauvegarde de la sélection.
		opening = true;
		try {
			await flushSelection();
		} finally {
			opening = false;
		}
		switch (key) {
			case 'importMedia':
				return openMediaModal();
			case 'setBackground':
				return openBackgroundModal();
			case 'aiSegmentation':
				return openSegmentationModal();
			case 'aiSplitLongSubtitles':
				return startBatchAiSubtitleSplit(community);
			case 'aiTrimTranslations':
				return startBatchAiTranslationTrim(community);
			case 'fetchTranslationsFromProjects':
				return openFetchTranslationsModal();
			case 'reviewEditor':
			case 'reviewTranslationProjects':
				showReviewEditionModal = true;
				return;
			case 'addEdition':
				if (
					!skipExistingTranslations &&
					!(await ModalManager.confirmModal(m('translationReplaceWarning')))
				)
					return;
				return startAddingTranslations();
			case 'presetAction':
			case 'copyAction':
				return openStyleModal();
			case 'exportBatch':
				return openExportModal();
			case 'deleteSelectedProjects':
				return deleteSelectedProjects();
		}
		const operation = operationFor(key);
		const source = key === 'syncFilters' ? referenceId : undefined;
		const ids = idsOf(items);
		if (source !== undefined) ids.push(source);
		if (!workflow.begin(operation, operation === 'delete' ? undefined : ids)) return;
		const report = reports[key];
		const values = new Map(items.map((item, index) => [item.projectId, rowName(item, index)]));
		drawer = 'settings';
		try {
			if (
				['removeEdition', 'transcribe', 'detectRefs', 'duplicateRow'].includes(key) &&
				!(await ModalManager.confirmModal(
					m(key) + ' (' + items.length + ')\n' + items.map((p) => p.projectName).join('\n')
				))
			)
				return;
			let json: string | undefined;
			if (key === 'importEdition' || key === 'importSeg') {
				const file = await open({ filters: [{ name: 'JSON', extensions: ['json'] }] });
				if (typeof file !== 'string') return;
				if (
					key === 'importSeg' &&
					items.length > 1 &&
					!(await ModalManager.confirmModal(
						m('confirmSharedSeg') +
							' (' +
							items.length +
							')\n' +
							items.map((p) => p.projectName).join('\n')
					))
				)
					return;
				json = await withSelectedFile(file, readTextFile);
			}
			if (source !== undefined) await workflow.waitFor(operation, source);
			const options = {
				split,
				community,
				personalId: 'private-' + crypto.randomUUID(),
				language,
				json,
				texts: key === 'importEdition' ? parseEdition(json!) : undefined,
				edition: activeTranslationEditionName ?? '',
				visible,
				status,
				settings: globalState.settings!,
				reference: source !== undefined ? await ProjectService.load(source) : undefined
			};
			if (source !== undefined) workflow.release(operation, source);
			const remaining = [...items];
			while (remaining.length) {
				const item = await workflow.takeReady(operation, remaining);
				try {
					const cuts = await editRow(batch, item, key, {
						...options,
						value: values.get(item.projectId)!
					});
					if (key === 'detachRows')
						workflow.replaceSelection([...selectedIds].filter((id) => id !== item.projectId));
					if (cuts === 'missingTimings')
						report.push(item.projectName + ' · ' + $LL.editor.atLeastOneWbwRequired());
					else if (cuts === 0)
						report.push(item.projectName + ' · ' + $LL.editor.noSubtitlesMatchSplitRules());
					else
						report.push(
							'✓ ' +
								item.projectName +
								(cuts ? ' · ' + $LL.editor.splitApplied({ count: cuts }) : '')
						);
				} catch (e) {
					report.push(item.projectName + ' · ' + String(e));
					if (e instanceof CommunityDenied) {
						queueError = e.message;
						break;
					}
				}
				workflow.release(operation, item.projectId);
				refreshProjectRow(item);
			}
			await BatchService.save(batch);
		} catch (e) {
			queueError = String(e);
		} finally {
			workflow.finish(operation);
		}
	}

	let savedSegmentationSettings = $derived(globalState.settings?.autoSegmentationSettings ?? null);
	let segmentationConfiguration = $derived(
		savedSegmentationSettings
			? buildBatchSegmentationRunConfiguration({
					...savedSegmentationSettings,
					localModel,
					mode: segmentationMode
				})
			: null
	);
	let eligibleSelected = $derived(
		selectedProjects.filter((project) => project.media.status !== 'completed')
	);
	let completedSelected = $derived(
		selectedProjects.filter((project) => project.media.status === 'completed')
	);
	let segmentationSelected = $derived(
		selectedProjects.filter(
			(project) =>
				(project.media.status === 'completed' || workflow.has('media', project.projectId)) &&
				project.segmentation.status !== 'queued' &&
				project.segmentation.status !== 'processing'
		)
	);
	let segmentationModalEligible = $derived(
		segmentationInspection.filter(
			(result) =>
				(!alignExisting && result.reason === null) ||
				((replaceExistingSubtitles || (alignExisting && result.hasExistingSubtitles)) &&
					(result.reason === 'EXISTING_SUBTITLES' || result.reason === 'ALREADY_VALIDATED'))
		)
	);
	let needsBatchPermission = $derived(
		segmentationConfiguration?.mode === 'local' && segmentationModalEligible.length > 1
	);
	let localBlocked = $derived(
		(segmentationConfiguration?.mode === 'local' && !localReady) ||
			(needsBatchPermission && !batchPermission)
	);
	let segmentationModalIgnored = $derived(
		segmentationInspection.filter((result) => !segmentationModalEligible.includes(result))
	);
	let translationEditionNames = $derived(
		Array.from(
			new Set([
				...projects.flatMap((project) => Object.keys(project.translations)),
				...pendingEditions
			])
		)
	);
	let translationEditionsNeedingReview = $derived(
		translationEditionNames.filter((editionName) =>
			reviewable.some((project) => project.translations[editionName]?.status === 'needs_review')
		)
	);
	let allAvailableEditions = $derived.by(() => {
		const editions = [
			...Object.values(translationCatalog.availableTranslations).flatMap(
				(group) => group.translations
			)
		];
		return Array.from(new Map(editions.map((edition) => [edition.name, edition])).values());
	});
	let filteredAvailableEditions = $derived(
		allAvailableEditions.filter((edition) =>
			`${edition.author} ${edition.language}`.toLowerCase().includes(view.search.toLowerCase())
		)
	);
	let fetchEligibleProjects = $derived(
		activeTranslationEditionName
			? selectedProjects.filter(
					(project) =>
						!!project.translations[activeTranslationEditionName!] ||
						(workflow.has('addEdition', project.projectId) &&
							pendingEditions.includes(activeTranslationEditionName!))
				)
			: []
	);
	let fetchPendingCount = $derived(
		activeTranslationEditionName
			? fetchEligibleProjects.reduce(
					(total, project) =>
						total + (project.translations[activeTranslationEditionName!]?.review.pending ?? 0),
					0
				)
			: 0
	);
	let incompatibleQueueActive = $derived(opening || workflow.activeOperation !== null);

	/** @param {BatchProjectItem[]} items Cibles de l'opération. @returns {number[]} Identifiants à réserver. */
	function idsOf(items: BatchProjectItem[]): number[] {
		return items.map((item) => item.projectId);
	}

	/** @param {number} id Projet à consulter. @returns {boolean} Projet disponible pour la relecture. */
	function canOpen(id: number): boolean {
		return !opening && workflow.canOpen(id);
	}

	/** @param {string} key Commande du catalogue. @returns {BatchWorkspaceOperation} File utilisée par son service. */
	function operationFor(key: string): BatchWorkspaceOperation {
		switch (key) {
			case 'newRows':
			case 'detachRows':
			case 'duplicateRow':
			case 'deleteSelectedProjects':
				return 'delete';
			case 'importMedia':
				return 'media';
			case 'aiSegmentation':
				return 'segmentation';
			case 'setBackground':
				return 'background';
			case 'copyAction':
			case 'presetAction':
				return 'style';
			case 'exportBatch':
				return 'export';
			case 'variantsTab':
				return 'variants';
			case 'fetchTranslationsFromProjects':
				return 'translation';
			case 'aiSplitLongSubtitles':
			case 'aiTrimTranslations':
			case 'addEdition':
				return key;
			default:
				return `edit:${key}`;
		}
	}

	/** @param {string} key Commande à configurer. @returns {boolean} Ressource indisponible. */
	function actionBlocked(key: string): boolean {
		return opening || !workflow.canBegin(operationFor(key));
	}

	let styleGlobalProgress = $derived(
		Math.round(
			((styleProgress.completed + styleProgress.failed) * 100) / Math.max(styleProgress.total, 1)
		)
	);
	let exportGlobalProgress = $derived(
		Math.round(
			((exportProgress.completed + exportProgress.failed) * 100 +
				(projects.find((p) => p.export.status === 'processing')?.export.progress ?? 0)) /
				Math.max(exportProgress.total, 1)
		)
	);
	let savedStylePresets = $derived(
		globalState.settings?.savedVideoStylePresets.filter(
			(p) => p.data.product === presetProduct(batch?.kind ?? 'recitation')
		) ?? []
	);
	let readyExports = $derived(
		exportInspection.filter(
			(result) => result.reason === null && result.deferredBatchId === undefined
		)
	);
	let deferredExports = $derived(
		exportInspection.filter((result) => result.deferredBatchId !== undefined)
	);
	let ignoredExports = $derived(exportInspection.filter((result) => result.reason !== null));
	let exportCandidates = $derived(
		exportInspection.filter(
			(result) =>
				result.reason === null || (exportNonReadyProjects && result.reason === 'SUBTITLES_MISSING')
		)
	);
	let skippedExports = $derived(
		exportInspection.filter((result) => !exportCandidates.includes(result))
	);
	let chapterExportCandidates = $derived(
		exportInspection.filter(
			(result) =>
				result.deferredBatchId !== undefined ||
				(result.summary?.hasSubtitles ??
					result.project?.content.timeline
						.getSubtitleTrack()
						.clips.some((clip) => clip instanceof SubtitleClip))
		)
	);
	let subtitleExportCandidates = $derived(
		speech
			? exportInspection.filter(
					(r) =>
						r.deferredBatchId !== undefined ||
						(r.summary?.hasSubtitles ?? r.project?.content.timeline.getSubtitleTrack().clips.length)
				)
			: chapterExportCandidates
	);
	let allSelected = $derived(workflow.areAllProjectsSelected(filtered));

	/**
	 * Ouvre la sélection du preset pour les projets cochés.
	 * @returns {void}
	 */
	function openStyleModal(): void {
		if (!batch || selectedProjects.length === 0 || actionBlocked('presetAction')) return;
		presetBusy = false;
		selectedStylePreset = null;
		reference = undefined;
		matching = { mode: 'matchAuto', choices: {} };
		styleOverwriteConfirmed = false;
		showStyleModal = true;
	}

	/**
	 * Ouvre le choix du type de fond pour les projets cochés.
	 * @returns {void}
	 */
	function openBackgroundModal(): void {
		if (selectedProjects.length === 0 || actionBlocked('setBackground')) return;
		showBackgroundModal = true;
	}

	/**
	 * Sélectionne puis remplace la piste vidéo des projets cochés par le fond choisi.
	 * @param {AssetType.Image | AssetType.Video} type Type de fond à sélectionner.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde des projets.
	 */
	async function setSelectedProjectsBackground(
		type: AssetType.Image | AssetType.Video
	): Promise<void> {
		const targets = [...selectedProjects];
		const selection = await open({
			multiple: false,
			filters: [
				{
					name: batchMessage(type === AssetType.Image ? 'backgroundImage' : 'backgroundVideo'),
					extensions:
						type === AssetType.Image
							? ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp']
							: ['mp4', 'avi', 'mov', 'mkv', 'flv', 'webm']
				}
			]
		});
		if (typeof selection !== 'string') return;
		const filePath = await materializeSelectedFile(selection, 0);

		showBackgroundModal = false;
		if (!workflow.begin('background', idsOf(targets))) return;
		queueError = '';
		let failed = 0;
		try {
			while (targets.length) {
				const { projectId: id } = await workflow.takeReady('background', targets);
				try {
					const project = await ProjectService.load(id);
					if (await setBatchBackground(project, filePath, type))
						await ProjectService.saveAndIndex(project);
					else failed++;
				} catch {
					failed++;
				} finally {
					workflow.release('background', id);
				}
			}
			if (failed > 0) {
				toast.error(batchMessage('backgroundSetWithFailures', { failed }));
			} else {
				toast.success(batchMessage('backgroundSet'));
			}
		} finally {
			workflow.finish('background');
		}
	}

	/**
	 * Applique le preset confirmé aux projets cochés.
	 * @returns {Promise<void>} Promesse résolue après les projets sélectionnés.
	 */
	async function applyStyleToBatch(): Promise<void> {
		if (!batch || !selectedStylePreset || !styleOverwriteConfirmed || actionBlocked('presetAction'))
			return;
		showStyleModal = false;
		const destinations = selectedProjects.filter((p) => p.projectId !== reference);
		if (!workflow.begin('style', idsOf(destinations))) return;
		const analyticsItemCount = destinations.length;
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			'style_apply',
			analyticsItemCount
		);
		let analyticsThrew = false;
		styleProgress = {
			active: 0,
			completed: 0,
			failed: 0,
			remaining: selectedProjects.length,
			total: selectedProjects.length
		};
		try {
			const service = new BatchStyleService({
				applyPreset: async (project, preset) => {
					if (project.detail.batchId !== batch?.id) throw new Error('INVALID_BATCH_MEMBER');
					await applyAppearance(project, preset.data, matching);
				},
				onUpdate: (item, progress) => {
					styleProgress = progress;
					refreshProjectRow(item);
				}
			});
			const result = await service.run(
				batch,
				destinations,
				selectedStylePreset as SavedVideoStylePreset
			);
			styleProgress = result;
			if (result.failed > 0) {
				toast.error(batchMessage('styleAppliedWithFailures', { failed: result.failed }));
			} else {
				toast.success(batchMessage('styleApplied'));
			}
		} catch (styleError) {
			analyticsThrew = true;
			queueError = String(styleError);
		} finally {
			const terminal = reconcileBatchStageTerminalCounts({
				total: analyticsItemCount,
				completed: styleProgress.completed,
				failed: styleProgress.failed,
				skipped: 0,
				needsReview: 0,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				'style_apply',
				terminal.outcome,
				{
					item_count: analyticsItemCount,
					completed_count: styleProgress.completed,
					failed_count: terminal.failed
				}
			);
			workflow.finish('style');
		}
	}

	/**
	 * Inspecte les projets cochés avant d'afficher la confirmation d'export.
	 * @returns {Promise<void>} Promesse résolue lorsque les incompatibilités sont connues.
	 */
	async function openExportModal(): Promise<void> {
		if (!batch || selectedProjects.length === 0 || actionBlocked('exportBatch')) return;
		showExportModal = true;
		exportModalLoading = true;
		exportInspection = [];
		exportOutputFolder = '';
		exportNonReadyProjects = false;
		exportOnlyRecitation = false;
		exportModalTab = 'video';
		youtubeChaptersChoice = 'Each Surah';
		try {
			if (isAndroid) exportOutputFolder = await ExportService.getExportFolder();
			const items = [...selectedProjects];
			const deferredBatchId = batch.id;
			const deferred = items.filter((item) => !workflow.canOpen(item.projectId));
			const available = items.filter((item) => workflow.canOpen(item.projectId));
			exportInspection = [
				...(await inspectBatchExportEligibility(available, true)),
				...deferred.map((item) => ({ item, project: null, reason: null, deferredBatchId }))
			].sort((a, b) => a.item.order - b.item.order);
		} finally {
			exportModalLoading = false;
		}
	}

	/**
	 * Sélectionne le dossier commun sans modifier le réglage d'export global.
	 * @returns {Promise<void>} Promesse résolue après la boîte de dialogue native.
	 */
	async function selectBatchExportFolder(): Promise<void> {
		const selected = await open({ directory: true, multiple: false });
		if (typeof selected === 'string') exportOutputFolder = selected;
	}

	/**
	 * Exécute le format actif avec un cycle commun de progression et de résultat.
	 * @returns {Promise<void>} Promesse résolue après les exports sélectionnés.
	 */
	async function exportSelectedFormat(): Promise<void> {
		if (!batch || !exportOutputFolder || actionBlocked('exportBatch')) return;
		const candidates =
			exportModalTab === 'video'
				? exportCandidates
				: exportModalTab === 'youtube'
					? chapterExportCandidates
					: subtitleExportCandidates;
		if (
			candidates.length === 0 ||
			!workflow.begin(
				'export',
				candidates.map((c) => c.item.projectId)
			)
		)
			return;
		const operation: BatchExportOperation =
			exportModalTab === 'video'
				? {
						kind: 'video',
						batch,
						inspection: exportInspection,
						outputFolder: exportOutputFolder,
						includeNotReady: exportNonReadyProjects,
						exportOnlyRecitation
					}
				: exportModalTab === 'youtube'
					? {
							kind: 'youtube',
							inspection: chapterExportCandidates,
							outputFolder: exportOutputFolder,
							choice: youtubeChaptersChoice,
							exportOnlyRecitation
						}
					: {
							kind: 'subtitles',
							inspection: subtitleExportCandidates,
							outputFolder: exportOutputFolder
						};
		const analyticsStage: BatchAnalyticsStage =
			exportModalTab === 'video'
				? 'video_export'
				: exportModalTab === 'youtube'
					? 'youtube_chapters_export'
					: 'subtitle_json_export';
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			analyticsStage,
			exportInspection.length
		);
		const skippedCount =
			exportModalTab === 'video'
				? skippedExports.length
				: exportInspection.length - candidates.length;
		let analyticsThrew = false;
		showExportModal = false;
		exportProgress = {
			activeProjectName: null,
			completed: 0,
			failed: 0,
			remaining: candidates.length,
			total: candidates.length
		};
		try {
			const service = new BatchExportService({
				onUpdate: (item, progress) => {
					exportProgress = progress;
					if (
						operation.kind === 'video'
							? item.export.status === 'completed' || item.export.status === 'failed'
							: progress.activeProjectName === null
					)
						workflow.release('export', item.projectId);
					if (operation.kind === 'video') refreshProjectRow(item);
				}
			});
			const result = await service.runOperation(operation);
			exportProgress = result;
			if (result.failed > 0 || skippedCount > 0) {
				toast.error(batchMessage('someProjectsCouldNotBeExported'));
			} else {
				toast.success(batchMessage('allEligibleProjectsExported'));
			}
		} catch (exportError) {
			analyticsThrew = true;
			queueError = String(exportError);
		} finally {
			const terminal = reconcileBatchStageTerminalCounts({
				total: exportInspection.length,
				completed: exportProgress.completed,
				failed: exportProgress.failed,
				skipped: skippedCount,
				needsReview: 0,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				analyticsStage,
				terminal.outcome,
				{
					item_count: exportInspection.length,
					completed_count: exportProgress.completed,
					failed_count: terminal.failed,
					skipped_count: skippedCount
				}
			);
			workflow.finish('export');
		}
	}

	/**
	 * Retourne à la homepage en fermant le workspace actif.
	 * @returns {void}
	 */
	async function backToHome(): Promise<void> {
		await flushSelection();
		globalState.currentBatchId = null;
		globalState.currentPage = 'home';
	}

	/**
	 * Rafraîchit le tableau sans remplacer la ligne encore mutée par le service.
	 * @param {BatchProjectItem} project Projet dont l'état vient de changer.
	 * @returns {void}
	 */
	function refreshProjectRow(project: BatchProjectItem): void {
		void project;
		revision++;
	}

	/**
	 * Sauvegarde la sélection courante dans le manifeste du Batch.
	 * @returns {void}
	 */
	function persistProjectSelection(): void {
		if (!batch) return;
		batch.selectedProjectIds = [...selectedIds];
		clearTimeout(timer);
		timer = setTimeout(() => void flushSelection().catch(() => {}), 220);
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** @returns {Promise<void>} Attend le dernier enregistrement avant de quitter. */
	async function flushSelection(): Promise<void> {
		if (timer && batch) {
			clearTimeout(timer);
			timer = undefined;
			const current = batch;
			selectionSaveQueue = selectionSaveQueue
				.catch(() => {})
				.then(() => BatchService.save(current));
		}
		try {
			await selectionSaveQueue;
		} catch (e) {
			queueError = String(e);
			throw e;
		}
	}
	onDestroy(() => {
		if (timer) void flushSelection().catch(() => {});
	});

	/**
	 * Traduit une raison technique d'inéligibilité au lancement.
	 * @param {BatchSegmentationEligibility['reason']} reason Code stable.
	 * @returns {string} Explication localisée.
	 */
	function getEligibilityReason(reason: BatchSegmentationEligibility['reason']): string {
		if (!reason) return '';
		return batchMessage(`segmentationReason${reason}`);
	}

	/**
	 * Rend active l'édition choisie dans le tableau et pour un éventuel retour de revue.
	 * @param {string} editionName Nom de l'édition.
	 * @returns {void} */
	function selectActiveTranslationEdition(editionName: string): void {
		activeTranslationEditionName = editionName;
		globalState.shared.batchTranslationEditionName = editionName;
	}
	/**
	 * Ajoute ou retire une édition de la sélection du modal Batch.
	 * @param {string} editionName Nom technique de l'édition.
	 * @returns {void}
	 */
	function toggleTranslationEdition(editionName: string): void {
		const next = new Set(selectedTranslationEditionNames);
		if (next.has(editionName)) next.delete(editionName);
		else next.add(editionName);
		view.editions = next;
	}

	/** @returns {Promise<void>} Ajout des éditions aux projets éligibles. */
	async function startAddingTranslations(): Promise<void> {
		if (!batch || ready.length === 0 || selectedTranslationEditionNames.size === 0) return;
		const editions = allAvailableEditions.filter((edition) =>
			selectedTranslationEditionNames.has(edition.name)
		);
		if (editions.length === 0) return;

		const items = [...ready];
		if (!workflow.begin('addEdition', idsOf(items))) return;
		pendingEditions = editions.map((e) => e.name);
		const analyticsItemCount = items.length * editions.length;
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			'translation_add',
			analyticsItemCount
		);
		let analyticsResult = { completed: 0, failed: 0, skipped: 0 };
		let analyticsThrew = false;
		translationProgress.addEdition = {
			active: 0,
			completed: 0,
			failed: 0,
			skipped: 0,
			remaining: analyticsItemCount,
			progress: 0,
			total: analyticsItemCount
		};
		queueError = '';
		selectActiveTranslationEdition(editions.at(-1)!.name);
		const service = new BatchTranslationService({
			onUpdate: refreshProjectRow,
			onProgress: (progress) => (translationProgress.addEdition = progress)
		});
		try {
			analyticsResult = await service.addEditions(batch, items, editions, skipExistingTranslations);
			workflow.batch = await BatchService.load(batch.id);
			reports.addEdition = items.flatMap((item) =>
				editions.map(
					(e) =>
						item.projectName +
						' · ' +
						e.author +
						' · ' +
						(item.translations[e.name]?.error ??
							m(item.translations[e.name]?.status ? 'completed' : 'blockedRows'))
				)
			);
			if (action === 'addEdition' && !globalState.currentProject && !drawer) drawer = 'settings';
		} catch (translationError) {
			analyticsThrew = true;
			queueError = String(translationError);
		} finally {
			const observed = analyticsThrew ? translationProgress.addEdition : analyticsResult;
			const terminal = reconcileBatchStageTerminalCounts({
				total: analyticsItemCount,
				completed: observed.completed,
				failed: observed.failed,
				skipped: observed.skipped,
				needsReview: 0,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				'translation_add',
				terminal.outcome,
				{
					item_count: analyticsItemCount,
					edition_count: editions.length,
					completed_count: observed.completed,
					failed_count: terminal.failed,
					skipped_count: observed.skipped
				}
			);
			pendingEditions = [];
			delete translationProgress.addEdition;
			workflow.finish('addEdition');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Ouvre la confirmation du Fetch pour l'édition active uniquement.
	 * @returns {void}
	 */
	function openFetchTranslationsModal(): void {
		if (
			!activeTranslationEditionName ||
			selectedProjects.length === 0 ||
			actionBlocked('fetchTranslationsFromProjects')
		)
			return;
		showFetchTranslationsModal = true;
	}

	/**
	 * Lance le Fetch borné pour l'édition active et les projets éligibles.
	 * @returns {Promise<void>} Résolution lorsque tous les workers sont terminés.
	 */
	async function startFetchingTranslations(): Promise<void> {
		if (!batch || !activeTranslationEditionName || fetchEligibleProjects.length === 0) return;
		showFetchTranslationsModal = false;
		if (!workflow.begin('translation', idsOf(fetchEligibleProjects))) return;
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			'translation_fetch',
			fetchEligibleProjects.length
		);
		let analyticsResult = { completed: 0, failed: 0, skipped: 0 };
		let analyticsThrew = false;
		queueError = '';
		const editionName = activeTranslationEditionName;
		const items = [...fetchEligibleProjects];
		translationProgress.fetchTranslationsFromProjects = {
			active: 0,
			completed: 0,
			failed: 0,
			skipped: 0,
			remaining: items.length,
			progress: 0,
			total: items.length
		};
		selectActiveTranslationEdition(editionName);
		const service = new BatchTranslationService({
			onUpdate: (item) => {
				refreshProjectRow(item);
			},
			onProgress: (progress) => (translationProgress.fetchTranslationsFromProjects = progress)
		});
		try {
			analyticsResult = await service.fetchEdition(batch, items, editionName);
			workflow.batch = await BatchService.load(batch.id);
		} catch (translationError) {
			analyticsThrew = true;
			queueError = String(translationError);
		} finally {
			const observed = analyticsThrew
				? translationProgress.fetchTranslationsFromProjects
				: analyticsResult;
			const terminal = reconcileBatchStageTerminalCounts({
				total: items.length,
				completed: observed.completed,
				failed: observed.failed,
				skipped: observed.skipped,
				needsReview: 0,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				'translation_fetch',
				terminal.outcome,
				{
					item_count: items.length,
					completed_count: observed.completed,
					failed_count: terminal.failed,
					skipped_count: observed.skipped
				}
			);
			delete translationProgress.fetchTranslationsFromProjects;
			workflow.finish('translation');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Demande la limite de mots puis découpe par IA les sous-titres longs de tout le Batch.
	 * @param {boolean} community Utiliser l'IA communautaire pour tout le lot.
	 * @returns {Promise<void>} Résolution lorsque tous les projets ont été traités.
	 */
	async function startBatchAiSubtitleSplit(community: boolean): Promise<void> {
		if (!batch || selectedProjects.length === 0 || actionBlocked('aiSplitLongSubtitles')) return;
		const aiSettings = globalState.settings!.aiTranslationSettings;
		const input = await ModalManager.inputModal(batchMessage('aiSplitMaxWordsPrompt'), '', 2, '10');
		if (!input) return;
		const maxWords = Number(input);
		if (!Number.isInteger(maxWords) || maxWords < 1 || maxWords > 30) {
			toast.error(batchMessage('aiSplitMaxWordsInvalid'));
			return;
		}
		if (
			actionBlocked('aiSplitLongSubtitles') ||
			!workflow.begin('aiSplitLongSubtitles', idsOf(selectedProjects))
		)
			return;
		const items = [...selectedProjects];
		queueError = '';
		translationProgress.aiSplitLongSubtitles = {
			active: 0,
			completed: 0,
			failed: 0,
			skipped: 0,
			remaining: items.length,
			progress: 0,
			total: items.length
		};
		const service = new BatchTranslationService({
			onUpdate: (item) => refreshProjectRow(item),
			onProgress: (progress) => (translationProgress.aiSplitLongSubtitles = progress)
		});
		const tracking = AnalyticsService.trackBatchStageStarted('ai_split', items.length);
		const mode = community ? 'community' : 'personal';
		try {
			const result = await service.aiSplitLongSubtitles(
				batch,
				items,
				maxWords,
				aiSettings,
				community
			);
			const terminal = reconcileBatchStageTerminalCounts({
				total: items.length,
				...result,
				needsReview: 0,
				threw: !!result.interruption
			});
			AnalyticsService.trackBatchStageCompleted(tracking, 'ai_split', terminal.outcome, {
				mode,
				item_count: items.length,
				completed_count: result.completed,
				skipped_count: result.skipped,
				failed_count: terminal.failed
			});
			workflow.batch = await BatchService.load(batch.id);
			if (result.interruption) queueError = result.interruption;
			const message = batchMessage('aiBatchOperationSummary', {
				completed: result.completed,
				skipped: result.skipped,
				failed: result.failed
			});
			if (result.failed > 0) toast.error(message);
			else toast.success(message);
		} catch (splitError) {
			AnalyticsService.diagnose('batch_translation', 'finish', splitError, { ...tracking, mode });
			AnalyticsService.trackBatchStageCompleted(tracking, 'ai_split', 'failed', {
				mode,
				item_count: items.length
			});
			queueError = String(splitError);
		} finally {
			delete translationProgress.aiSplitLongSubtitles;
			workflow.finish('aiSplitLongSubtitles');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Lance le trimmer IA pour l'édition active sur tout le Batch.
	 * @param {boolean} community Utiliser l'IA communautaire pour tout le lot.
	 * @returns {Promise<void>} Résolution lorsque tous les projets ont été traités.
	 */
	async function startBatchAiTranslationTrim(community: boolean): Promise<void> {
		if (
			!batch ||
			!activeTranslationEditionName ||
			selectedProjects.length === 0 ||
			actionBlocked('aiTrimTranslations')
		)
			return;
		const aiSettings = globalState.settings!.aiTranslationSettings;
		const items = [...fetchEligibleProjects];
		if (!items.length || !workflow.begin('aiTrimTranslations', idsOf(items))) return;
		const editionName = activeTranslationEditionName;
		queueError = '';
		translationProgress.aiTrimTranslations = {
			active: 0,
			completed: 0,
			failed: 0,
			skipped: 0,
			remaining: items.length,
			progress: 0,
			total: items.length
		};
		const service = new BatchTranslationService({
			onUpdate: (item) => refreshProjectRow(item),
			onProgress: (progress) => (translationProgress.aiTrimTranslations = progress)
		});
		const tracking = AnalyticsService.trackBatchStageStarted('ai_trim', items.length);
		const mode = community ? 'community' : 'personal';
		try {
			const result = await service.aiTrimEdition(batch, items, editionName, aiSettings, community);
			const terminal = reconcileBatchStageTerminalCounts({
				total: items.length,
				...result,
				needsReview: 0,
				threw: !!result.interruption
			});
			AnalyticsService.trackBatchStageCompleted(tracking, 'ai_trim', terminal.outcome, {
				mode,
				item_count: items.length,
				completed_count: result.completed,
				skipped_count: result.skipped,
				failed_count: terminal.failed
			});
			workflow.batch = await BatchService.load(batch.id);
			if (result.interruption) queueError = result.interruption;
			const message = batchMessage('aiBatchOperationSummary', {
				completed: result.completed,
				skipped: result.skipped,
				failed: result.failed
			});
			if (result.failed > 0) toast.error(message);
			else toast.success(message);
		} catch (trimError) {
			AnalyticsService.diagnose('batch_translation', 'finish', trimError, { ...tracking, mode });
			AnalyticsService.trackBatchStageCompleted(tracking, 'ai_trim', 'failed', {
				mode,
				item_count: items.length
			});
			queueError = String(trimError);
		} finally {
			delete translationProgress.aiTrimTranslations;
			workflow.finish('aiTrimTranslations');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Ajoute ou retire un projet de la sélection UI.
	 * @param {number} projectId Identifiant du projet.
	 * @returns {void}
	 */
	function toggleProject(projectId: number): void {
		workflow.toggleProject(projectId);
		persistProjectSelection();
	}

	/**
	 * Sélectionne ou désélectionne toutes les lignes consultables.
	 * @returns {void}
	 */
	function toggleAll(): void {
		workflow.toggleAllProjects(filtered);
		persistProjectSelection();
	}

	/**
	 * Supprime définitivement les projets sélectionnés après confirmation.
	 * @returns {Promise<void>} Promesse résolue après la mise à jour du batch.
	 */
	async function deleteSelectedProjects(): Promise<void> {
		if (!batch || selectedProjects.length === 0 || incompatibleQueueActive) return;
		const projectIds = selectedProjects.map((project) => project.projectId);
		const confirmed = await ModalManager.confirmModal(
			batchMessage('deleteSelectedProjectsConfirm', { count: projectIds.length }) +
				'\n' +
				selectedProjects.map((p) => p.projectName).join('\n')
		);
		if (!confirmed) return;
		if (!workflow.begin('delete')) return;
		queueError = '';
		try {
			await BatchService.deleteProjects(batch, projectIds);
			workflow.replaceSelection(batch.selectedProjectIds ?? []);
			revision++;
		} catch (deleteError) {
			queueError = String(deleteError);
		} finally {
			workflow.finish('delete');
		}
	}

	/**
	 * Ouvre le choix de mode pour les projets éligibles sélectionnés.
	 * @returns {void}
	 */
	function openMediaModal(): void {
		if (eligibleSelected.length === 0 || queueActive) return;
		selectedMode = eligibleSelected[0]?.preferredMode ?? 'audio_only';
		showMediaModal = true;
	}

	/**
	 * Valide le moteur et les projets avant d'afficher le résumé de segmentation.
	 * @returns {Promise<void>} Promesse résolue après l'inspection des projets.
	 */
	async function openSegmentationModal(): Promise<void> {
		if (segmentationSelected.length === 0 || actionBlocked('aiSegmentation')) return;
		showSegmentationModal = true;
		segmentationModalLoading = true;
		localReady = false;
		batchPermission = false;
		segmentationRuntimeError = null;
		replaceExistingSubtitles = false;
		alignExisting = false;
		const settings = savedSegmentationSettings;
		if (!settings) {
			segmentationRuntimeError = 'SETTINGS_UNAVAILABLE';
			segmentationModalLoading = false;
			return;
		}
		try {
			const items = [...segmentationSelected];
			const importing = new Set(
				items.filter((p) => workflow.has('media', p.projectId)).map((p) => p.projectId)
			);
			segmentationInspection = (await inspectBatchSegmentationEligibility(items)).map((result) =>
				result.reason === 'MEDIA_NOT_READY' && importing.has(result.item.projectId)
					? { ...result, reason: null }
					: result
			);
		} catch (inspectionError) {
			segmentationRuntimeError = String(inspectionError);
			segmentationInspection = [];
		} finally {
			segmentationModalLoading = false;
		}
	}

	/**
	 * Lance la queue de segmentation avec le snapshot confirmé.
	 * @returns {Promise<void>} Promesse résolue lorsque toutes les tâches sont terminales.
	 */
	async function startSegmentation(): Promise<void> {
		if (
			!batch ||
			segmentationRuntimeError ||
			localBlocked ||
			segmentationModalEligible.length === 0
		)
			return;
		const base = segmentationConfiguration;
		if (!base) return;
		const configuration: BatchSegmentationRunConfiguration = alignExisting
			? { ...base, options: { ...base.options, subtitleApplicationMode: 'align' } }
			: base;
		showSegmentationModal = false;
		queueError = '';
		segmentationProgress = {
			active: 0,
			completed: 0,
			needsReview: 0,
			failed: 0,
			remaining: segmentationModalEligible.length,
			progress: 0,
			total: segmentationModalEligible.length
		};
		const eligibleProjectIds = new Set(
			segmentationModalEligible.map((result) => result.item.projectId)
		);
		if (!workflow.begin('segmentation', eligibleProjectIds)) return;
		const eligibleProjects = batch.projects.filter((project) =>
			eligibleProjectIds.has(project.projectId)
		);
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			'segmentation',
			eligibleProjects.length
		);
		let analyticsThrew = false;
		const service = new BatchSegmentationService({
			onUpdate: (project, activity, progress, live) => {
				segmentationActivities = new Map(segmentationActivities).set(project.projectId, activity);
				segmentationLive = new Map(segmentationLive).set(project.projectId, live);
				segmentationProgress = progress;
				if (activity === 'completed' || activity === 'failed')
					workflow.release('segmentation', project.projectId);
				refreshProjectRow(project);
			}
		});
		try {
			await service.run(
				batch,
				eligibleProjects,
				configuration,
				replaceExistingSubtitles || alignExisting
			);
			await notifyLongTaskCompletion({
				task: 'segmentation',
				title: batchMessage('segmentationCompletedTitle'),
				body: batchMessage('segmentationCompletedBody', {
					completed: segmentationProgress.completed,
					needsReview: segmentationProgress.needsReview,
					failed: segmentationProgress.failed
				}),
				level: segmentationProgress.failed > 0 ? 'error' : 'success'
			});
		} catch (segmentationError) {
			analyticsThrew = true;
			queueError = getBatchSegmentationError(String(segmentationError).replace(/^Error:\s*/, ''));
		} finally {
			const terminal = reconcileBatchStageTerminalCounts({
				total: eligibleProjects.length,
				completed: segmentationProgress.completed,
				failed: segmentationProgress.failed,
				skipped: 0,
				needsReview: segmentationProgress.needsReview,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				'segmentation',
				terminal.outcome,
				{
					mode: configuration.mode === 'api' ? 'cloud' : 'local',
					item_count: eligibleProjects.length,
					completed_count: segmentationProgress.completed,
					needs_review_count: segmentationProgress.needsReview,
					failed_count: terminal.failed
				}
			);
			workflow.finish('segmentation');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Lance le pool média puis rafraîchit les détails légers de la homepage.
	 * @returns {Promise<void>} Promesse résolue lorsque les trois workers sont arrêtés.
	 */
	async function startMediaImport(): Promise<void> {
		if (!batch || eligibleSelected.length === 0) return;
		showMediaModal = false;
		if (!workflow.begin('media', idsOf(eligibleSelected))) return;
		const analyticsItemCount = eligibleSelected.length;
		const analyticsWorkflow = AnalyticsService.trackBatchStageStarted(
			'media_import',
			analyticsItemCount
		);
		let analyticsThrew = false;
		queueError = '';
		queueProgress = {
			active: 0,
			completed: 0,
			failed: 0,
			remaining: eligibleSelected.length,
			progress: 0
		};
		const service = new BatchMediaService({
			onUpdate: (project, activity, progress) => {
				activities = new Map(activities).set(project.projectId, activity);
				queueProgress = progress;
				refreshProjectRow(project);
			}
		});
		try {
			await service.run(batch, [...eligibleSelected], selectedMode);
		} catch (importError) {
			analyticsThrew = true;
			queueError = String(importError);
		} finally {
			const terminal = reconcileBatchStageTerminalCounts({
				total: analyticsItemCount,
				completed: queueProgress.completed,
				failed: queueProgress.failed,
				skipped: 0,
				needsReview: 0,
				threw: analyticsThrew
			});
			AnalyticsService.trackBatchStageCompleted(
				analyticsWorkflow,
				'media_import',
				terminal.outcome,
				{
					item_count: analyticsItemCount,
					completed_count: queueProgress.completed,
					failed_count: terminal.failed,
					media_mode: selectedMode
				}
			);
			workflow.finish('media');
			revision++;
			await BatchService.loadUserBatchesDetails();
		}
	}

	/**
	 * Charge un projet enfant sans perdre l'identifiant du batch actif.
	 * @param {number} projectId Identifiant du projet à ouvrir.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture.
	 */
	async function openProject(projectId: number): Promise<void> {
		if (!batch || !canOpen(projectId)) return;
		opening = true;
		try {
			await flushSelection();
			if (await openEditorProject(projectId)) {
				startBatchReview(batch.id, projectId, 'segmentation', null, 'batch');
				discordService.setEditingState();
			}
		} finally {
			opening = false;
		}
	}
	/** @param {number} id Projet à relire. @param {string} [edition] Édition précise. @returns {Promise<void>} Revue ciblée. */
	async function review(id: number, edition?: string): Promise<void> {
		if (!batch || !canOpen(id)) return;
		showReviewEditionModal = false;
		opening = true;
		try {
			await flushSelection();
			const ids = selectedProjects.some((p) => p.projectId === id) ? idsOf(selectedProjects) : [id];
			if (edition) selectActiveTranslationEdition(edition);
			if (
				edition
					? await openBatchTranslationReviewProject(batch.id, id, edition, ids)
					: await openBatchReviewProject(batch.id, id, ids)
			)
				discordService.setEditingState();
		} finally {
			opening = false;
		}
	}
	onMount(async () => {
		if (globalState.currentBatchId === null) {
			error = get(LL).batch.noBatchSelected();
			return;
		}
		try {
			const loadedBatch = await openBatchWorkspace(
				globalState.currentBatchId,
				batchMessage('mediaInterrupted')
			);
			workflow.batch = loadedBatch;
			const editionNames = Array.from(
				new Set(loadedBatch.projects.flatMap((project) => Object.keys(project.translations)))
			);
			if (!loadedBatch.projects.length && view.action === 'addEdition') {
				view.category = 'projectsTab';
				view.action = 'newRows';
			} else if (speech && view.action === 'addEdition') {
				view.action = 'importMedia';
				view.category = 'media';
			}
			selectActiveTranslationEdition(
				editionNames.find((name) => name === activeTranslationEditionName) ?? editionNames[0] ?? ''
			);
			workflow.replaceSelection(
				loadedBatch.selectedProjectIds ?? loadedBatch.projects.map((p) => p.projectId)
			);
			revision++;
		} catch (loadError) {
			error = get(LL).batch.loadFailed({ error: String(loadError) });
		}
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (
			e.key === 'Escape' &&
			(drawer ||
				adding ||
				showStyleModal ||
				showExportModal ||
				showMediaModal ||
				showBackgroundModal ||
				showSegmentationModal ||
				showFetchTranslationsModal ||
				showReviewEditionModal)
		)
			back();
	}}
/>

<div class="workspace relative overflow-hidden" use:androidBackButton={back} inert={opening}>
	{#if error}<div class="m-auto text-center" role="alert">
			<p>{error}</p>
			<button class="btn mt-4" onclick={backToHome}>{$LL.common.close()}</button>
		</div>{:else if !batch}<p>{$LL.batch.loadingBatch()}</p>{:else}
		{#snippet chooseScope()}
			<label
				>{m('scopeLabel')}<Select
					class="w-full"
					bind:value={scope}
					options={[
						{ value: 'selection', label: m('selectedScope') + ' (' + selectedIds.size + ')' },
						{ value: 'filtered', label: m('filteredScope') + ' (' + filtered.length + ')' },
						{ value: 'all', label: m('entireScope') + ' (' + projects.length + ')' }
					] as const}
				/></label
			>
		{/snippet}
		<nav inert={adding}>
			<button
				class="home"
				aria-label={batch.name}
				onclick={backToHome}
				disabled={incompatibleQueueActive}
				><Icon name="ChevronLeft" /><span>{batch.name}</span></button
			>
			<button aria-pressed={!variants} onclick={() => (variants = false)}
				><Icon name="List" />{m('projectsTab')}</button
			><button
				aria-pressed={variants}
				disabled={opening || workflow.isGlobalOperationActive()}
				onclick={() => (variants = true)}><Icon name="Grid3x3" />{m('variantsTab')}</button
			>
			<button
				class="btn-accent"
				disabled={variants ? rendering : actionBlocked('exportBatch')}
				onclick={() => {
					if (variants) void variantEditor?.run();
					else chooseAction('exportBatch');
				}}
				><Icon name="Download" />{m('exportGroup')}{#if !variants}<span
						>{selectedProjects.length}</span
					>{/if}</button
			>
		</nav>
		{#if variants || rendering}<div class:contents={variants} hidden={!variants}>
				<BatchVariants
					{workflow}
					bind:this={variantEditor}
					bind:draft={variantDraft}
					{chooseScope}
					bind:running={rendering}
					{batch}
					items={selectedProjects}
					editions={translationEditionNames}
					{savedStylePresets}
				/>
			</div>
		{/if}
		{#if !variants}
			<div class="body" class:hideCatalog class:hideSettings inert={adding}>
				{#if hideCatalog}
					<CollapsedPanel
						icon="dashboard"
						label={m('bulk')}
						onclick={() => (hideCatalog = false)}
					/>
				{/if}
				<aside class:open={drawer === 'catalog'} style:width={left + 'px'}>
					<h3>
						<Icon name="LayoutGrid" />{m('bulk')}<button
							class="mobile"
							aria-label={$LL.common.close()}
							onclick={back}><Icon name="X" /></button
						>
					</h3>
					<input type="search" bind:value={catalog} placeholder={m('findAction')} />
					{#each groups as group, i (group[0])}
						{@const keys = group
							.slice(1)
							.filter(
								(k) =>
									m(k).toLowerCase().includes(catalog.toLowerCase()) ||
									m(group[0]).toLowerCase().includes(catalog.toLowerCase())
							)}
						{#if keys.length}<button
								class="group"
								data-group={group[0]}
								aria-expanded={view.category === group[0] || !!catalog}
								onclick={() => (view.category = view.category === group[0] ? '' : group[0])}
								><Icon
									name={[
										'Library',
										'FolderOpen',
										'Subtitles',
										'Languages',
										'WandSparkles',
										'Download'
									][i]}
								/>{m(group[0])}<span class="ms-auto"
									><Icon
										name={view.category === group[0] || catalog ? 'ChevronUp' : 'ChevronDown'}
										size={15}
									/></span
								></button
							>
							{#if view.category === group[0] || catalog}<div class="choices">
									{#each keys as key (key)}<button
											disabled={actionBlocked(key)}
											data-command={key}
											aria-pressed={action === key}
											onclick={() => chooseAction(key)}>{m(key)}</button
										>{/each}
								</div>{/if}{/if}
					{/each}
				</aside>
				<div class="divider">
					<ResizableDivider
						orientation="vertical"
						onMinimize={() => (hideCatalog = true)}
						min={190}
						max={350}
						bind:value={left}
						persist={false}
					/>
				</div>
				<section class="center">
					<header>
						<div class="pair">
							<div class="min-w-0">
								<small>{m(speech ? 'speechBatch' : 'recitationBatch')}</small>
								<h2 class="truncate">{batch.name} <small>{projects.length}</small></h2>
							</div>
							{#if projects.length}<button
									class="soft"
									disabled={incompatibleQueueActive}
									onclick={() => chooseAction('newRows')}><Icon name="Plus" />{m('newRows')}</button
								>
							{/if}
						</div>
						{#if projects.length}<div class="pair">
								<button
									aria-pressed={!view.alerts}
									onclick={() => {
										view.alerts = false;
										view.scroll = 0;
									}}>{m('allRows')}</button
								><button
									aria-pressed={view.alerts}
									onclick={() => {
										view.alerts = true;
										view.scroll = 0;
									}}
									><Icon name="Flag" size={14} />{m('reviewRows')}
									{projects.filter(flagged).length}</button
								><button
									title={m('sortName')}
									aria-pressed={view.sort}
									onclick={() => (view.sort = !view.sort)}><Icon name="List" size={16} /></button
								>
								<input
									type="search"
									placeholder={m('findRow')}
									bind:value={view.query}
									oninput={() => (view.scroll = 0)}
								/>
							</div>
						{/if}
					</header>
					{#if projects.length}<div class="bar">
							<input
								type="checkbox"
								aria-label={m('checkRows')}
								title={m('checkRows')}
								disabled={workflow.isGlobalOperationActive() || !filtered.length}
								checked={allSelected}
								onchange={toggleAll}
							/>{m('selectedProjects', { count: selectedIds.size })}{#if hiddenCount > 0}<small
									>{m('outsideFilter')} {hiddenCount}</small
								>{/if}
							<button
								class="ms-auto"
								disabled={!queryRows.length}
								onclick={() => (showReviewEditionModal = true)}>{m('reviewEditor')}</button
							>
						</div>{/if}
					{#if queueError}
						<p class="rounded-xl border border-red-400/40 bg-red-400/10 p-4 text-red-300">
							{queueError}
						</p>
					{/if}
					<div class="progress-list">
						{#each workflow.pending as [operation, ids] (operation)}
							{#if ids?.size && (operation.startsWith('edit:') || operation === 'background' || operation === 'variants')}
								<p role="status" class="text-sm text-accent-primary">
									{m(
										operation === 'background'
											? 'setBackground'
											: operation === 'variants'
												? 'variantsTab'
												: operation.slice(5)
									)}
									{m('queued')}
									{ids.size}
								</p>
							{/if}
						{/each}
						{#if styleQueueActive}
							<BatchProgressCard
								summary={batchMessage('applyingStyleProgress', {
									completed: styleProgress.completed,
									total: styleProgress.total,
									failed: styleProgress.failed
								})}
								progress={styleGlobalProgress}
							/>
						{/if}
						{#if exportQueueActive}
							<BatchProgressCard
								summary={batchMessage('exportingProjectsProgress', {
									completed: exportProgress.completed,
									total: exportProgress.total,
									failed: exportProgress.failed
								})}
								progress={exportGlobalProgress}
								detail={exportProgress.activeProjectName
									? batchMessage('currentExportProject', {
											project: exportProgress.activeProjectName
										})
									: null}
							/>
						{/if}
						{#if queueActive}
							<BatchProgressCard
								summary={batchMessage('queueSummary', {
									active: queueProgress.active,
									completed: queueProgress.completed,
									failed: queueProgress.failed,
									remaining: queueProgress.remaining
								})}
								progress={queueProgress.progress}
							/>
						{/if}
						{#if segmentationQueueActive}
							<BatchProgressCard
								summary={batchMessage('segmentationQueueSummary', {
									active: segmentationProgress.active,
									completed: segmentationProgress.completed,
									needsReview: segmentationProgress.needsReview,
									failed: segmentationProgress.failed,
									remaining: segmentationProgress.remaining
								})}
								progress={segmentationProgress.progress}
								detail={segmentationPipelineDetail || null}
							/>
						{/if}
						{#if $batchPositions.size && (Object.keys(translationProgress).length || segmentationQueueActive)}
							<p role="status" class="text-sm text-accent-primary">
								{$LL.editor.manualAi.queuePosition({
									position: [...$batchPositions.values()].sort((a, b) => a - b).join(', ')
								})}
							</p>
						{/if}
						{#each Object.entries(translationProgress) as [key, progress] (key)}
							<BatchProgressCard
								summary={m(key) +
									'\u2003' +
									batchMessage('translationQueueSummary', {
										completed: progress.completed + progress.failed + progress.skipped,
										total: progress.total
									})}
								progress={progress.progress}
							/>
						{/each}
					</div>
					{#if !filtered.length}
						<div class="empty">
							<Icon name={projects.length ? 'Search' : 'Library'} size={34} />
							<strong>{m(projects.length ? 'noMatches' : 'emptyBatch')}</strong>
							{#if projects.length}
								<button
									class="soft"
									onclick={() => {
										view.query = '';
										view.alerts = false;
										view.scroll = 0;
									}}>{m('allRows')}</button
								>
							{:else}<p>{m('addHint')}</p>
								<button
									class="btn-accent"
									disabled={incompatibleQueueActive}
									onclick={() => chooseAction('newRows')}><Icon name="Plus" />{m('newRows')}</button
								>{/if}
						</div>
					{:else}
						<BatchProjectTable
							projects={filtered}
							editions={translationEditionNames}
							{speech}
							{selectedIds}
							operationActive={incompatibleQueueActive}
							selectionLocked={workflow.isGlobalOperationActive()}
							{canOpen}
							mediaActivities={activities}
							{segmentationActivities}
							{segmentationLive}
							onToggleProject={toggleProject}
							onOpenProject={openProject}
							onReview={review}
							onMenu={relink}
							onMove={moveUp}
							sorted={view.sort}
							bind:scroll={view.scroll}
						/>{/if}
					<button class="mobile btn-accent" disabled={opening} onclick={() => (drawer = 'catalog')}
						>{m('bulk')} ({selectedIds.size})</button
					>
				</section>
				{#if action !== 'newRows'}
					{#if hideSettings}
						<CollapsedPanel
							right
							icon="tune"
							label={m(action)}
							onclick={() => (hideSettings = false)}
						/>
					{/if}
					<div class="divider">
						<ResizableDivider
							orientation="vertical"
							onMinimize={() => (hideSettings = true)}
							min={260}
							max={450}
							bind:value={right}
							reverse
							persist={false}
						/>
					</div>
					<aside class="settings" class:open={drawer === 'settings'} style:width={right + 'px'}>
						<h3>
							<button class="mobile" aria-label={m('bulk')} onclick={back}>
								<Icon name="ChevronLeft" />
							</button>{m(action)}<button
								class="mobile"
								aria-label={$LL.common.close()}
								onclick={() => (drawer = '')}><Icon name="X" /></button
							>
						</h3>
						<div class="settings-scroll">
							<fieldset disabled={actionBlocked(action)}>
								{@render chooseScope()}
								{#if action === 'aiSegmentation'}
									{@render segmentationSource()}
								{:else if action === 'manualSplit'}
									<div class="grid grid-cols-2 gap-3">
										<label
											>{$LL.editor.minWords()}<input
												type="number"
												inputmode="numeric"
												min="1"
												max={maxWords}
												bind:value={minWords}
												class="mt-1 w-full"
											/></label
										>
										<label
											>{$LL.editor.maxWords()}<input
												type="number"
												inputmode="numeric"
												min={minWords}
												max={wordLimit}
												bind:value={maxWords}
												class="mt-1 w-full"
											/></label
										>
									</div>
									{#if invalidSplit}<p role="alert" class="text-red-400">
											1 ≤ {$LL.editor.minWords()} ≤ {$LL.editor.maxWords()} ≤ {wordLimit}
										</p>{/if}
									<label
										><input type="checkbox" bind:checked={onlyStopSigns} />
										{$LL.editor.onlySplitAtStopSigns()}</label
									>
									<p class="text-xs text-thirdly">{$LL.editor.atLeastOneWbwRequired()}</p>
								{:else if action === 'addEdition'}
									<input
										type="search"
										bind:value={view.search}
										placeholder={m('translationSearchEditions')}
									/>
									<div class="editions">
										{#each filteredAvailableEditions as e (e.name)}<label
												class:chosen={selectedTranslationEditionNames.has(e.name)}
												><input
													type="checkbox"
													checked={selectedTranslationEditionNames.has(e.name)}
													onchange={() => toggleTranslationEdition(e.name)}
												/><span>{e.author}<small>{editionLabel(e.language, e.name)}</small></span
												></label
											>{:else}<small>{m('missingEdition')}</small>{/each}
									</div>
									<label
										><input type="checkbox" bind:checked={skipExistingTranslations} />
										{m('translationSkipExisting')}</label
									>
								{:else if ['renameRows', 'reciter', 'personSpeech', 'resolutionRows'].includes(action)}
									<input aria-label={m(action)} bind:value={view.value} />
								{:else if action === 'emptyEdition' || action === 'importEdition'}<input
										placeholder={m('languageName')}
										bind:value={language}
									/><input placeholder={m('translationEdition')} bind:value={view.value} />
								{:else if action === 'statusRows'}
									<Select
										label={m(action)}
										class="w-full"
										bind:value={status}
										options={Status.getAllStatuses().map((s, value) => ({
											value,
											label: getStatusLabel(s, $LL)
										}))}
									/>
								{:else if action === 'syncFilters'}
									<Select
										label={m('project')}
										class="w-full"
										bind:value={referenceId}
										options={projects.map((p) => ({ value: p.projectId, label: p.projectName }))}
									/>
								{:else if ['moveEdition', 'removeEdition', 'visibility', 'syncEditor', 'fetchTranslationsFromProjects', 'aiTrimTranslations'].includes(action)}
									<Select
										label={m('translationEdition')}
										class="w-full"
										value={activeTranslationEditionName}
										onChange={selectActiveTranslationEdition}
										options={translationEditionNames.map((value) => {
											const edition = projects.find((p) => p.translations[value])?.translations[
												value
											];
											return {
												value,
												label:
													editionLabel(edition?.editionLanguage, edition?.editionAuthor) || value
											};
										})}
									/>
									{#if action === 'visibility'}<label
											><input type="checkbox" bind:checked={visible} /> {m('visibleTexts')}</label
										>{/if}
								{/if}
								{#if aiAction}
									<AiAccessTabs
										session={aiSession}
										batch={{ action: aiAction, personalLabel: m('personalApiKey') }}
										disabled={actionBlocked(action)}
									/>
								{/if}
								<h3>{m('summaryRows')}</h3>
								{#if action === 'addEdition' && !selectedTranslationEditionNames.size}<p>
										{m('noEditionChosen')}
									</p>{:else}
									<details class="ready" open={ready.length <= 8}>
										<summary>{m('readyRows')} · {ready.length}</summary
										>{#each ready.slice(0, 100) as p, i (p.projectId)}<p>
												{workflow.isWaiting(operationFor(action), p.projectId) ? m('queued') : '✓'}
												{p.projectName}
												{action === 'renameRows' ? '→ ' + rowName(p, i) : ''}
											</p>{/each}
									</details>
									{#if action === 'addEdition'}
										{#each [true, false] as existing (existing)}
											{@const rows = ignored.filter(
												(p) =>
													(canAddBatchEdition(p) || workflow.createsSubtitles(p.projectId)) ===
													existing
											)}
											{#if rows.length}<details>
													<summary
														>{m(existing ? 'existingEdition' : 'translationReasonSegmentation')} · {rows.length}</summary
													>{#each rows as p (p.projectId)}<p>{p.projectName}</p>{/each}
												</details>{/if}
										{/each}
									{:else if ignored.length}<details>
											<summary>{m('translationIgnoredProjects')} · {ignored.length}</summary
											>{#each ignored as p (p.projectId)}<p>
													{p.projectName} · {m(
														action === 'addEdition'
															? canAddBatchEdition(p)
																? 'existingEdition'
																: 'translationReasonSegmentation'
															: action === 'importMedia'
																? 'completed'
																: 'blockedRows'
													)}
												</p>{/each}
										</details>{/if}
								{/if}{#if results.length}<details open>
										<summary>{m('resultRows')}</summary>{#each results as result, index (index)}<p>
												{result}
											</p>{/each}
									</details>{/if}
							</fieldset>
						</div>
						<button
							class="btn-accent run"
							onclick={launch}
							disabled={actionBlocked(action) ||
								(!!aiAction && aiSession.needsConsent) ||
								!ready.length ||
								invalidSplit ||
								(action === 'syncFilters' && !referenceId)}
							>{action === 'addEdition'
								? m('addToRows', { count: ready.length })
								: m(action) + ' (' + ready.length + ')'}</button
						>
					</aside>{/if}
			</div>
		{/if}
		{#if adding}<div
				class="modal-backdrop add-layer absolute inset-0 z-[105] grid place-items-center bg-black/55 p-3"
			>
				<BatchImportPage
					existing={batch}
					close={() => {
						adding = false;
						revision++;
						void BatchService.load(batch!.id).then((data) => {
							workflow.batch = data;
							workflow.replaceSelection(
								data.selectedProjectIds ?? data.projects.map((p) => p.projectId)
							);
							selectActiveTranslationEdition(
								activeTranslationEditionName ||
									Object.keys(
										data.projects.find((p) => Object.keys(p.translations).length)?.translations ??
											{}
									)[0] ||
									''
							);
						});
					}}
				/>
			</div>{/if}
	{/if}
</div>
{#if showBackgroundModal}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-lg modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-background-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="image"
					titleId="batch-background-title"
					title={batchMessage('setBackground')}
					close={() => (showBackgroundModal = false)}
				/>
			</div>
			<p class="mt-2 text-sm text-[var(--text-secondary)]">
				{batchMessage('setBackgroundScope', { count: selectedProjects.length })}
			</p>
			<div class="mt-5 grid gap-3 sm:grid-cols-2">
				<button
					class="btn btn-icon inline-flex min-h-20 items-center justify-center gap-3 px-4"
					type="button"
					onclick={() => setSelectedProjectsBackground(AssetType.Image)}
				>
					<span class="material-icons-outlined">image</span>
					<span>{batchMessage('chooseBackgroundImage')}</span>
				</button>
				<button
					class="btn btn-icon inline-flex min-h-20 items-center justify-center gap-3 px-4"
					type="button"
					onclick={() => setSelectedProjectsBackground(AssetType.Video)}
				>
					<span class="material-icons-outlined">movie</span>
					<span>{batchMessage('chooseBackgroundVideo')}</span>
				</button>
			</div>
			<div class="mt-6 flex justify-end">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showBackgroundModal = false)}
				>
					{$LL.common.cancel()}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showStyleModal && batch}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-xl modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-style-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="palette"
					titleId="batch-style-title"
					title={action === 'copyAction'
						? m('copyAction')
						: batchMessage('applyStyleToSelectedProjects')}
					close={() => (showStyleModal = false)}
				/>
			</div>
			{#if action !== 'copyAction'}<p class="mt-2 text-sm text-[var(--text-secondary)]">
					{batchMessage('selectSavedPreset')}
				</p>{/if}
			<BatchPreset
				{batch}
				items={selectedProjects}
				local={savedStylePresets}
				copy={action === 'copyAction'}
				bind:preset={selectedStylePreset}
				bind:reference
				bind:matching
				bind:busy={presetBusy}
			/>
			<p class="mt-4 rounded-lg bg-[var(--bg-accent)] p-3 text-sm text-[var(--text-secondary)]">
				{batchMessage('styleSelectedProjectsScope', { count: selectedProjects.length })}
			</p>
			<label class="mt-4 flex gap-3 text-sm text-[var(--text-secondary)]">
				<input type="checkbox" bind:checked={styleOverwriteConfirmed} />
				<span>{batchMessage('existingStylesReplaced')}</span>
			</label>
			<div class="mt-6 flex justify-end gap-3">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showStyleModal = false)}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="btn-accent h-10 px-4"
					type="button"
					disabled={presetBusy ||
						!selectedStylePreset?.data.groups.length ||
						!styleOverwriteConfirmed ||
						!selectedProjects.some((p) => p.projectId !== reference)}
					onclick={applyStyleToBatch}
				>
					{batchMessage('applyStyle')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showExportModal && batch}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-2xl modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-export-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="file_download"
					titleId="batch-export-title"
					title={batchMessage('exportSelectedProjects', { count: selectedProjects.length })}
					close={() => (showExportModal = false)}
				/>
			</div>
			<div class="export-tabs mt-5 grid rounded-lg bg-[var(--bg-accent)] p-1">
				<button
					class:btn-accent={exportModalTab === 'video'}
					class="h-10 rounded-md px-4 text-sm"
					type="button"
					onclick={() => (exportModalTab = 'video')}
				>
					{$LL.export.videoExportOption()}
				</button>
				<button
					hidden={speech}
					class:btn-accent={exportModalTab === 'youtube'}
					class="h-10 rounded-md px-4 text-sm"
					type="button"
					onclick={() => (exportModalTab = 'youtube')}
				>
					{$LL.export.youtubeChaptersOption()}
				</button>
				<button
					class:btn-accent={exportModalTab === 'subtitles'}
					class="h-10 rounded-md px-4 text-sm"
					type="button"
					onclick={() => (exportModalTab = 'subtitles')}
				>
					{$LL.export.subtitlesExportOption()}
				</button>
			</div>
			{#if exportModalTab === 'video'}
				<p class="mt-3 text-sm text-[var(--text-secondary)]">
					{batchMessage('usingEachProjectSavedSettings')}
				</p>
			{/if}
			{#if exportModalLoading}
				<p class="mt-5 rounded-lg bg-[var(--bg-accent)] p-4 text-[var(--text-secondary)]">
					{batchMessage('inspectingExportProjects')}
				</p>
			{:else if exportModalTab === 'video'}
				<div class="mt-5 grid grid-cols-2 gap-3">
					<p class="rounded-lg bg-[var(--bg-accent)] p-3 text-sm text-[var(--text-secondary)]">
						{batchMessage('readyToExport', { count: readyExports.length })}
					</p>
					<p class="rounded-lg bg-[var(--bg-accent)] p-3 text-sm text-[var(--text-secondary)]">
						{batchMessage('notReadyToExport', { count: ignoredExports.length })}
					</p>
				</div>
				{#if deferredExports.length}<p>{m('queued')} {deferredExports.length}</p>{/if}
				{#if ignoredExports.length > 0}
					<ul class="mt-3 max-h-44 space-y-1 overflow-y-auto text-sm text-[var(--text-secondary)]">
						{#each ignoredExports as result (result.item.projectId)}
							<li>
								{result.item.projectName} — {batchMessage(`exportReason${result.reason}`)}
							</li>
						{/each}
					</ul>
					<label class="mt-4 flex gap-3 text-sm text-[var(--text-secondary)]">
						<input
							type="checkbox"
							bind:checked={exportNonReadyProjects}
							disabled={!ignoredExports.some((result) => result.reason === 'SUBTITLES_MISSING')}
						/>
						<span>
							<span class="block font-medium text-[var(--text-primary)]">
								{batchMessage('exportNonReadyProjects')}
							</span>
							<span class="mt-1 block text-xs text-[var(--text-thirdly)]">
								{batchMessage('exportNonReadyWarning')}
							</span>
						</span>
					</label>
				{/if}
			{:else if exportModalTab === 'youtube'}
				<div class="mt-5 space-y-3">
					<label
						class="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-accent)] p-4"
					>
						<input
							type="radio"
							name="batch-youtube-chapters"
							value="Each Surah"
							bind:group={youtubeChaptersChoice}
						/>
						<span>
							<span class="block font-medium text-[var(--text-primary)]">
								{$LL.export.chapterPerSurah()}
							</span>
							<span class="mt-1 block text-xs text-[var(--text-thirdly)]">
								{$LL.export.chapterPerSurahDescription()}
							</span>
						</span>
					</label>
					<label
						class="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-accent)] p-4"
					>
						<input
							type="radio"
							name="batch-youtube-chapters"
							value="Each Verse"
							bind:group={youtubeChaptersChoice}
						/>
						<span>
							<span class="block font-medium text-[var(--text-primary)]">
								{$LL.export.chapterPerVerse()}
							</span>
							<span class="mt-1 block text-xs text-[var(--text-thirdly)]">
								{$LL.export.chapterPerVerseDescription()}
							</span>
						</span>
					</label>
					{#each [{ value: 'Each Hizb', title: $LL.export.chapterPerHizb(), description: $LL.export.chapterPerHizbDescription() }, { value: 'Each Juz', title: $LL.export.chapterPerJuz(), description: $LL.export.chapterPerJuzDescription() }, { value: 'Each Rub', title: $LL.export.chapterPerRub(), description: $LL.export.chapterPerRubDescription() }] as option (option.value)}
						<label
							class="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-accent)] p-4"
						>
							<input
								type="radio"
								name="batch-youtube-chapters"
								value={option.value}
								bind:group={youtubeChaptersChoice}
							/>
							<span>
								<span class="block font-medium text-[var(--text-primary)]">{option.title}</span>
								<span class="mt-1 block text-xs text-[var(--text-thirdly)]"
									>{option.description}</span
								>
							</span>
						</label>
					{/each}
				</div>
			{:else}
				<p class="mt-5 rounded-lg bg-[var(--bg-accent)] p-4 text-sm text-[var(--text-secondary)]">
					{$LL.export.exportSubtitlesJsonButtonDescription()}
				</p>
			{/if}
			{#if !exportModalLoading}
				{#if !speech && exportModalTab !== 'subtitles'}
					<label class="mt-4 flex gap-3 text-sm text-[var(--text-secondary)]">
						<input type="checkbox" bind:checked={exportOnlyRecitation} />
						<span>
							<span class="block font-medium text-[var(--text-primary)]">
								{$LL.export.exportOnlyRecitation()}
							</span>
							<span class="mt-1 block text-xs text-[var(--text-thirdly)]">
								{$LL.export.exportOnlyRecitationDescription()}
							</span>
						</span>
					</label>
				{/if}
				<div class="mt-5">
					{#if isAndroid}<ExportFolderPicker />{:else}<p
							class="mb-2 text-sm text-[var(--text-secondary)]"
						>
							{batchMessage('selectOutputFolder')}
						</p>
						<button class="btn btn-icon h-10 px-4" type="button" onclick={selectBatchExportFolder}>
							<span class="material-icons-outlined me-2 text-base">folder_open</span>
							{batchMessage('selectOutputFolder')}
						</button>
						{#if exportOutputFolder}
							<p class="mt-2 break-all text-xs text-[var(--text-thirdly)]">{exportOutputFolder}</p>
						{/if}{/if}
				</div>
			{/if}
			<div class="mt-6 flex justify-end gap-3">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showExportModal = false)}
				>
					{$LL.common.cancel()}
				</button>
				{#if exportModalTab === 'video'}
					<button
						class="btn-accent h-10 px-4"
						type="button"
						disabled={exportModalLoading || exportCandidates.length === 0 || !exportOutputFolder}
						onclick={exportSelectedFormat}
					>
						{batchMessage(
							exportNonReadyProjects ? 'exportSelectedProjects' : 'exportReadyProjects',
							{ count: exportCandidates.length }
						)}
					</button>
				{:else if exportModalTab === 'youtube'}
					<button
						class="btn-accent h-10 px-4"
						type="button"
						disabled={exportModalLoading ||
							chapterExportCandidates.length === 0 ||
							!exportOutputFolder}
						onclick={exportSelectedFormat}
					>
						{$LL.export.exportYoutubeChapters()}
					</button>
				{:else}
					<button
						class="btn-accent h-10 px-4"
						type="button"
						disabled={exportModalLoading ||
							subtitleExportCandidates.length === 0 ||
							!exportOutputFolder}
						onclick={exportSelectedFormat}
					>
						{$LL.export.exportSubtitlesJsonButton()}
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}

{#if showMediaModal}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-xl modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-media-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="video_library"
					titleId="batch-media-title"
					title={batchMessage('importMediaTitle')}
					close={() => (showMediaModal = false)}
				/>
			</div>
			<p class="mt-2 text-sm text-[var(--text-secondary)]">
				{batchMessage('selectedForImport', { count: eligibleSelected.length })}
			</p>
			{#if completedSelected.length > 0}
				<p class="mt-1 text-sm text-[var(--text-thirdly)]">
					{batchMessage('completedIgnored', { count: completedSelected.length })}
				</p>
			{/if}

			<div class="mt-5 space-y-3">
				<label
					class="flex cursor-pointer gap-3 rounded-xl border border-[var(--border-color)] p-4 hover:border-[var(--accent-primary)]"
				>
					<input
						type="radio"
						name="batch-media-mode"
						value="audio_only"
						bind:group={selectedMode}
						onchange={() => {
							for (const item of eligibleSelected) item.preferredMode = undefined;
							revision++;
						}}
					/>
					<span>
						<span class="font-medium text-[var(--text-primary)]">{batchMessage('audioOnly')}</span>
						<span class="mt-1 block text-sm text-[var(--text-secondary)]">
							{batchMessage('audioOnlyDescription')}
						</span>
					</span>
				</label>
				<label
					class="flex cursor-pointer gap-3 rounded-xl border border-[var(--border-color)] p-4 hover:border-[var(--accent-primary)]"
				>
					<input
						type="radio"
						name="batch-media-mode"
						value="audio_video"
						bind:group={selectedMode}
						onchange={() => {
							for (const item of eligibleSelected) item.preferredMode = undefined;
							revision++;
						}}
					/>
					<span>
						<span class="font-medium text-[var(--text-primary)]">{batchMessage('audioVideo')}</span>
						<span class="mt-1 block text-sm text-[var(--text-secondary)]">
							{batchMessage('audioVideoDescription')}
						</span>
					</span>
				</label>
			</div>

			<p class="mt-4 rounded-lg bg-[var(--bg-accent)] p-3 text-sm text-[var(--text-secondary)]">
				{batchMessage(selectedMode === 'audio_only' ? 'audioOnlySummary' : 'audioVideoSummary')}
			</p>
			<details>
				<summary>{m('commonMode')}</summary>
				{#each eligibleSelected.map( (item) => ({ item, mode: item.preferredMode }) ) as { item, mode } (item.projectId)}<label
						class="flex flex-wrap justify-between"
						>{item.projectName}<Select
							class="w-full"
							value={mode}
							onChange={(value) => {
								item.preferredMode = value;
								revision++;
							}}
							options={[
								{ value: undefined, label: m('commonMode') },
								{ value: 'audio_only', label: m('audioOnly') },
								{ value: 'audio_video', label: m('audioVideo') }
							] as const}
						/></label
					>{/each}
			</details>
			<div class="mt-6 flex justify-end gap-3">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showMediaModal = false)}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="btn-accent h-10 px-5"
					type="button"
					disabled={queueActive}
					onclick={startMediaImport}
				>
					<span class="material-icons-outlined me-2">download</span>
					{batchMessage('startImport')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showFetchTranslationsModal && activeTranslationEditionName}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-xl modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-fetch-translations-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="translate"
					titleId="batch-fetch-translations-title"
					title={batchMessage('fetchTranslationsFromProjects')}
					close={() => (showFetchTranslationsModal = false)}
				/>
			</div>
			<label class="mt-5 block text-sm text-[var(--text-secondary)]">
				<span>{batchMessage('translationEdition')}</span>
				<Select
					class="mt-2 w-full"
					value={activeTranslationEditionName}
					onChange={selectActiveTranslationEdition}
					options={translationEditionNames.map((value) => ({
						value,
						label:
							projects.find((p) => p.translations[value])?.translations[value]?.editionAuthor ??
							value
					}))}
				/>
			</label>
			<div
				class="mt-5 space-y-2 rounded-xl bg-[var(--bg-accent)] p-4 text-sm text-[var(--text-secondary)]"
			>
				<p>{batchMessage('translationSelectedProjects', { count: selectedProjects.length })}</p>
				<p>
					{batchMessage('translationEligibleProjects', { count: fetchEligibleProjects.length })}
				</p>
				<p>{batchMessage('translationPendingCount', { count: fetchPendingCount })}</p>
				<p>
					{batchMessage('translationMissingEditionCount', {
						count: selectedProjects.length - fetchEligibleProjects.length
					})}
				</p>
			</div>
			{#if selectedProjects.length > fetchEligibleProjects.length}
				<ul class="mt-3 space-y-1 text-sm text-[var(--text-thirdly)]">
					{#each selectedProjects.filter((project) => !fetchEligibleProjects.includes(project)) as project (project.projectId)}
						<li>{project.projectName}</li>
					{/each}
				</ul>
			{/if}
			<div class="mt-6 flex justify-end gap-3">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showFetchTranslationsModal = false)}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="btn-accent h-10 px-5"
					type="button"
					disabled={fetchEligibleProjects.length === 0}
					onclick={startFetchingTranslations}
				>
					{batchMessage('translationFetch')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showSegmentationModal}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4 py-6"
	>
		<div
			class="max-h-full w-full max-w-2xl overflow-y-auto modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-segmentation-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="graphic_eq"
					titleId="batch-segmentation-title"
					title={batchMessage('aiSegmentation')}
					close={() => (showSegmentationModal = false)}
				/>
			</div>
			{#if segmentationModalLoading}
				<p class="mt-4 text-sm text-[var(--text-secondary)]">
					{batchMessage('segmentationInspecting')}
				</p>
			{:else}
				<div class="mt-4 grid gap-3 sm:grid-cols-2">
					<div class="rounded-xl bg-[var(--bg-accent)] p-4">
						<p class="text-sm text-[var(--text-secondary)]">
							{batchMessage('segmentationSelectedCount', {
								count: segmentationInspection.length
							})}
						</p>
						<p class="mt-1 font-semibold text-[var(--text-primary)]">
							{batchMessage('segmentationEligibleCount', {
								count: segmentationModalEligible.length
							})}
						</p>
					</div>
					<div class="rounded-xl bg-[var(--bg-accent)] p-4 text-sm text-[var(--text-secondary)]">
						{@render segmentationSource()}
						<p>
							{batchMessage('segmentationModel', {
								value: segmentationConfiguration?.snapshot.model ?? ''
							})}
						</p>
						<p>
							{batchMessage('segmentationDevice', {
								value: segmentationConfiguration?.snapshot.device ?? batchMessage('notApplicable')
							})}
						</p>
					</div>
				</div>

				{#if segmentationConfiguration}
					<div
						class="mt-4 grid gap-x-5 gap-y-2 rounded-xl border border-[var(--border-color)] p-4 text-sm text-[var(--text-secondary)] sm:grid-cols-2"
					>
						<p>
							{batchMessage('segmentationWbw', {
								value: batchMessage(
									segmentationConfiguration.snapshot.includeWbwTimestamps ? 'enabled' : 'disabled'
								)
							})}
						</p>
						{#if segmentationConfiguration.mode === 'api'}
							<p>
								{batchMessage('segmentationRiwayah', {
									value: segmentationConfiguration.snapshot.riwayah ?? 'hafs'
								})}
							</p>
							<p>
								{batchMessage('segmentationPaddingSides', {
									left: segmentationConfiguration.snapshot.padLeftMs ?? 100,
									right: segmentationConfiguration.snapshot.padRightMs ?? 200
								})}
							</p>
						{/if}
					</div>
				{/if}

				<p class="mt-4 rounded-lg bg-[var(--bg-accent)] p-3 text-sm text-[var(--text-secondary)]">
					{batchMessage('segmentationSameSettings')}
					{#if segmentationConfiguration?.mode === 'api'}
						{batchMessage('segmentationCloudSpacing')}
					{/if}
				</p>

				{#if segmentationConfiguration?.mode === 'local'}
					<Select
						class="my-2 w-full"
						label={$LL.editor.selectModel()}
						options={localModels}
						bind:value={localModel}
					/>
					{#key localModel}<LocalEngineStatus
							tilawa={localModel === 'Tilawa'}
							bind:ready={localReady}
						/>{/key}
					{#if needsBatchPermission}
						<label class="mt-3 flex items-center gap-2 text-sm">
							<input type="checkbox" bind:checked={batchPermission} />
							{batchMessage('segmentationSequential')}
						</label>
					{/if}
				{/if}
				{#if segmentationRuntimeError}
					<p
						class="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-300"
					>
						{batchMessage(`segmentationError${segmentationRuntimeError}`)}
					</p>
				{/if}

				{#if segmentationInspection.some((result) => result.hasExistingSubtitles)}
					<div class="mt-4 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4">
						<p class="text-sm text-amber-200">
							{batchMessage('segmentationExistingCount', {
								count: segmentationInspection.filter((result) => result.hasExistingSubtitles).length
							})}
						</p>
						<label class="mt-3 flex items-start gap-3 text-sm text-[var(--text-primary)]">
							<input
								type="checkbox"
								class="mt-0.5"
								bind:checked={alignExisting}
								onchange={() => (replaceExistingSubtitles = false)}
							/>
							<span>{$LL.editor.recitationAI.align()}</span></label
						>
						<label class="mt-3 flex items-start gap-3 text-sm text-[var(--text-primary)]">
							<input
								type="checkbox"
								class="mt-0.5"
								bind:checked={replaceExistingSubtitles}
								onchange={() => (alignExisting = false)}
							/>
							<span>{batchMessage('segmentationReplaceExisting')}</span>
						</label>
					</div>
				{/if}

				{#if segmentationModalIgnored.length > 0}
					<div class="mt-4 rounded-xl border border-[var(--border-color)] p-4">
						<p class="font-medium text-[var(--text-primary)]">
							{batchMessage('segmentationIgnoredProjects')}
						</p>
						<ul class="mt-2 space-y-1 text-sm text-[var(--text-secondary)]">
							{#each segmentationModalIgnored as result (result.item.projectId)}
								<li>{result.item.projectName} — {getEligibilityReason(result.reason)}</li>
							{/each}
						</ul>
					</div>
				{/if}
			{/if}

			<div class="mt-6 flex justify-end gap-3">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					disabled={segmentationQueueActive}
					onclick={() => (showSegmentationModal = false)}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="btn-accent h-10 px-5"
					type="button"
					disabled={segmentationModalLoading ||
						!!segmentationRuntimeError ||
						localBlocked ||
						segmentationModalEligible.length === 0}
					onclick={startSegmentation}
				>
					<span class="material-icons-outlined me-2">auto_fix_high</span>
					{batchMessage('startSegmentation')}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showReviewEditionModal}
	<div
		class="modal-backdrop dialog-layer absolute inset-0 z-[120] flex items-center justify-center bg-black/55 px-4"
	>
		<div
			class="w-full max-w-md modal-surface"
			role="dialog"
			aria-modal="true"
			aria-labelledby="batch-review-edition-title"
		>
			<div class="dialog-heading">
				<ModalHeader
					icon="fact_check"
					titleId="batch-review-edition-title"
					title={m('reviewEditor')}
					close={() => (showReviewEditionModal = false)}
				/>
			</div>
			<div class="mt-4 space-y-2">
				{#if firstSeg}<button
						class="btn flex w-full items-center justify-between px-4 py-3 text-start"
						onclick={() => {
							showReviewEditionModal = false;
							void review(firstSeg!.projectId);
						}}
						>{m(speech ? 'transcribe' : 'aiSegmentation')}<span class="text-xs"
							>{reviewable.filter((p) => p.segmentation.status === 'needs_review').length}</span
						></button
					>{/if}
				{#each translationEditionsNeedingReview as editionName (editionName)}
					<button
						class="btn flex w-full items-center justify-between px-4 py-3 text-start"
						type="button"
						onclick={async () => {
							selectActiveTranslationEdition(editionName);
							showReviewEditionModal = false;
							const first = reviewable.find(
								(project) => project.translations[editionName]?.status === 'needs_review'
							);
							if (first) await review(first.projectId, editionName);
						}}
					>
						<span>
							{projects.find((project) => project.translations[editionName])?.translations[
								editionName
							]?.editionAuthor ?? editionName}
						</span>
						<span class="text-xs text-[var(--text-thirdly)]">
							{reviewable.filter(
								(project) => project.translations[editionName]?.status === 'needs_review'
							).length}
						</span>
					</button>
				{/each}
			</div>
			<div class="mt-6 flex justify-end">
				<button
					class="btn btn-icon h-10 px-4"
					type="button"
					onclick={() => (showReviewEditionModal = false)}
				>
					{$LL.common.cancel()}
				</button>
			</div>
		</div>
	</div>
{/if}

{#snippet segmentationSource()}
	<label class="block mb-2">
		{$LL.editor.selectRuntime()}
		<Select
			class="mt-1 w-full"
			value={segmentationMode}
			onChange={(value) => {
				segmentationMode = value;
				localReady = false;
				batchPermission = false;
			}}
			options={[
				{ value: 'api', label: batchMessage('segmentationRuntimeCloud') },
				{ value: 'local', label: batchMessage('segmentationRuntimeLocal') }
			] as const}
		/>
	</label>
{/snippet}

<style>
	.workspace {
		display: flex;
		flex-direction: column;
		height: 100%;
		max-height: 100dvh;
		min-width: 0;
		background: var(--bg-primary);
		color: var(--text-primary);
		font-size: 13px;
		--line: 1px solid var(--border-color);
		--blue: var(--accent-primary);
		--wash: color-mix(in srgb, var(--blue) 14%, var(--bg-secondary));
	}
	.body,
	.bar,
	.pair,
	nav,
	.workspace h3,
	.group,
	.editions label {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.body {
		flex: 1;
		align-items: stretch;
		min-height: 0;
		gap: 0;
	}
	.progress-list {
		max-height: 30%;
		overflow-y: auto;
	}
	.center {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.workspace button {
		padding: 7px;
		border-radius: 8px;
		text-align: start;
	}
	.workspace button:not(:disabled, .btn-accent):hover,
	.workspace button[aria-pressed='true'],
	.soft,
	.chosen {
		background: var(--wash);
		color: var(--blue);
	}
	nav {
		padding: 6px 14px;
		min-height: 44px;
		background: var(--bg-secondary);
		border-bottom: var(--line);
	}
	nav button {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 35px;
	}
	nav button[aria-pressed='true'] {
		border-bottom: 2px solid currentColor;
		border-radius: 0;
		background: transparent;
	}
	.ready {
		color: var(--success-color, #22cba6);
	}
	.workspace h3 :global(svg),
	.group :global(svg) {
		color: var(--blue);
	}
	nav .home span {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	nav .home {
		margin-inline-end: auto;
		max-width: 28%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	nav .btn-accent,
	.pair input {
		margin-inline-start: auto;
	}
	aside {
		padding: 12px 16px;
		overflow: auto;
		background: var(--bg-secondary);
	}
	.workspace h3 {
		font-weight: 600;
		font-size: 14px;
		padding-block: 8px;
	}
	.workspace :is(input:not([type='checkbox']), :global(.panel-select)) {
		width: 100%;
		min-width: 0;
		padding: 8px;
		background-color: var(--bg-primary);
		border: var(--line);
		border-radius: 8px;
		margin-block: 6px;
		max-width: 100%;
	}
	.workspace .pair input {
		width: min(210px, 40%);
	}
	.workspace .group {
		width: 100%;
		min-height: 44px;
		font-weight: 600;
	}
	.choices {
		margin-inline-start: 13px;
		padding-inline-start: 10px;
		border-inline-start: var(--line);
	}
	.choices button {
		display: block;
		width: 100%;
		font-size: 12px;
		min-height: 36px;
		line-height: 1.4;
	}
	header {
		padding: 22px 18px 9px;
	}
	h2 {
		font-size: 21px;
		font-weight: 600;
	}
	small {
		display: block;
		color: var(--text-secondary);
		font-size: 11px;
	}
	h2 small {
		display: inline;
	}
	.pair:first-child {
		justify-content: space-between;
		margin-bottom: 12px;
	}
	.pair button {
		flex: none;
	}
	.bar {
		min-height: 43px;
		background: var(--wash);
		padding-inline: 14px;
		border-block: var(--line);
	}
	.bar button {
		color: var(--blue);
	}
	.settings fieldset {
		min-width: 0;
	}
	.settings label,
	.settings details,
	.settings p {
		display: block;
		margin-block: 10px;
	}
	.settings label {
		font-size: 12px;
	}
	.settings h3,
	fieldset {
		border-bottom: var(--line);
	}
	.settings .editions {
		max-height: 28vh;
		overflow: auto;
	}
	.editions label {
		display: flex;
		cursor: pointer;
		border: var(--line);
		padding: 8px;
		border-radius: 6px;
	}
	.settings summary {
		cursor: pointer;
	}
	.workspace .run,
	.workspace .mobile.btn-accent {
		position: sticky;
		bottom: 0;
		text-align: center;
		width: 100%;
		min-height: 40px;
		margin-block: 10px;
	}
	.divider {
		display: flex;
		width: 5px;
	}
	.mobile {
		display: none;
	}
	.workspace button:disabled {
		opacity: 0.5;
	}
	.workspace :is(aside, fieldset) {
		overflow-wrap: anywhere;
	}
	:global([aria-labelledby^='batch-'][role='dialog']) {
		max-height: 100%;
		min-width: 0;
		overflow-wrap: anywhere;
		overflow: auto;
	}
	@media (width > 1000px) {
		.hideCatalog > aside:not(.settings),
		.hideCatalog > aside + .divider,
		.hideSettings > .divider:has(+ .settings),
		.body.hideSettings > .settings {
			display: none;
		}
	}
	@media (max-width: 1000px) {
		.body > :global(button.rail),
		aside,
		.divider {
			display: none;
		}
		.workspace .mobile {
			display: block;
		}
		aside.open {
			display: block;
			position: absolute;
			inset: auto 0 0;
			z-index: 101;
			width: 100% !important;
			max-height: 94%;
			box-shadow: 0 0 0 100vh #0008;
			padding-bottom: max(12px, env(safe-area-inset-bottom));
			border-radius: 14px 14px 0 0;
		}
		.workspace h3 {
			justify-content: space-between;
			text-align: center;
		}
		:global([dir='rtl']) .workspace :is(nav .home, .settings > h3 button:first-child) :global(svg) {
			transform: scaleX(-1);
		}
		.workspace .mobile.btn-accent {
			width: calc(100% - 24px);
			margin: 10px 12px max(10px, env(safe-area-inset-bottom));
		}
		.workspace {
			font-size: 12px;
		}
		.workspace .home span {
			display: none;
		}
		.workspace .home {
			margin: 0;
		}
		nav button {
			gap: 3px;
		}
		.workspace nav button {
			padding: 5px;
		}
		nav button:not(.home) :global(svg) {
			display: none;
		}
		nav {
			justify-content: space-evenly;
			gap: 3px;
			padding: 4px;
		}
		nav .btn-accent {
			margin: 0;
		}
		header {
			padding: 12px 10px 4px;
		}
		h2 {
			font-size: 16px;
		}
		.pair {
			gap: 2px;
		}
		.bar {
			font-size: 11px;
			padding-inline: 10px;
		}
		.workspace .pair button {
			padding: 6px;
		}
		.pair:first-child {
			margin-bottom: 5px;
		}
		.workspace .pair input {
			max-width: 36%;
		}
	}

	.empty {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		text-align: center;
		padding: 24px;
		gap: 12px;
		overflow: auto;
		min-height: 0;
	}
	.empty :global(svg) {
		color: var(--blue);
	}
	.empty strong {
		font-size: 19px;
	}
	.empty p {
		max-width: 38ch;
		color: var(--text-secondary);
		line-height: 1.6;
	}
	.workspace .empty button,
	.pair button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		justify-content: center;
	}
	.workspace .empty button {
		padding: 10px 16px;
		min-height: 42px;
	}
	.empty button :global(svg) {
		color: inherit;
	}
	.workspace .settings {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		padding-block-end: 0;
	}
	.settings-scroll {
		overflow: auto;
		min-height: 0;
		padding: 6px 2px 12px;
	}
	.workspace .settings .run {
		flex: none;
		margin-block: 14px;
		position: static;
	}
	.settings .ready p {
		color: var(--text-secondary);
		padding-inline-start: 8px;
	}
	.settings details {
		padding: 10px;
		background: var(--bg-primary);
		border-radius: 8px;
	}
	.workspace .group[aria-expanded='true'] {
		color: var(--blue);
	}
	.workspace .choices button[aria-pressed='true'] {
		font-weight: 600;
	}
	.bar {
		flex-wrap: wrap;
		gap: 6px;
	}
	.bar button {
		max-width: 100%;
	}
	.dialog-layer {
		padding-block: 14px;
	}
	.dialog-layer :global(button.destination),
	.workspace :global(button.destination) {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 44px;
		margin-top: 6px;
		border-radius: 8px;
		border: 1px solid var(--border-color);
	}
	.dialog-layer [role='dialog'] {
		font-size: 14px;
		--inset: 24px;
		padding: var(--inset);
		max-height: 100%;
		overflow-y: auto;
	}
	.dialog-heading {
		margin: calc(-1 * var(--inset)) calc(-1 * var(--inset)) 16px;
	}
	.dialog-layer [role='dialog'] > div:last-child:has(> button) {
		position: sticky;
		bottom: -1.5rem;
		background: var(--bg-secondary);
		padding-block: 12px;
		margin-bottom: -12px;
		border-top: var(--line, 1px solid var(--border-color));
		flex-wrap: wrap;
	}
	.dialog-layer [role='dialog'] button {
		min-height: 40px;
		height: auto;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.dialog-layer [role='dialog'] details {
		margin-block: 12px;
	}
	.dialog-layer [role='dialog'] summary {
		cursor: pointer;
		padding: 8px 0;
	}
	.dialog-layer label:has(input[type='radio']:checked) {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 9%, transparent);
	}
	.export-tabs {
		grid-template-columns: repeat(auto-fit, minmax(90px, 1fr));
		gap: 4px;
	}
	.export-tabs button {
		padding: 6px;
		font-size: 13px;
	}
	@media (max-width: 1000px) {
		.workspace .settings:not(.open) {
			display: none;
		}
		.workspace .settings.open {
			display: flex;
		}
		.workspace aside.open {
			padding: 12px 16px;
		}
		.workspace aside.open h3 {
			margin: 0;
			position: sticky;
			top: -12px;
			z-index: 2;
			background: var(--bg-secondary);
		}
		.workspace aside.open .choices button,
		.workspace aside.open .group {
			min-height: 44px;
			font-size: 14px;
		}
		.workspace .mobile.btn-accent {
			min-height: 44px;
		}
		.workspace aside.open .mobile {
			min-height: 40px;
			min-width: 40px;
		}
	}
	@media (max-width: 600px) {
		.workspace .add-layer {
			padding: 0;
		}
		.dialog-layer {
			padding: 6px;
		}
		.dialog-layer :global(button.destination),
		.workspace :global(button.destination) {
			display: flex;
			align-items: center;
			gap: 8px;
			width: 100%;
			min-height: 44px;
			margin-top: 6px;
			border-radius: 8px;
			border: 1px solid var(--border-color);
		}
		.dialog-layer [role='dialog'] {
			--inset: 16px;
		}
		.dialog-layer [role='dialog'] > div:last-child:has(> button) {
			bottom: -16px;
			gap: 8px;
		}
		.dialog-layer [role='dialog'] > div:last-child > button {
			padding-inline: 10px;
			flex: auto;
			justify-content: center;
		}
		.dialog-layer [role='dialog'] :is(:global(.panel-select), input) {
			max-width: 100%;
			min-width: 0;
		}
		.dialog-layer [role='dialog'] .grid-cols-2:not(.export-tabs) {
			grid-template-columns: 1fr;
		}
		.workspace .pair button {
			min-height: 36px;
		}
	}
</style>
