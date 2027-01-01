<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { classifyFailure } from '$lib/services/app/analyticsDiagnostics';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { onMount } from 'svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { listen } from '@tauri-apps/api/event';
	import { getAppVersion, getUpdateTarget, isAndroid } from '$lib/platform/capabilities';
	import { invoke } from '@tauri-apps/api/core';
	import {
		cloudSegmentationFailure,
		segmentationDiagnostic
	} from '$lib/services/segmentation/diagnostics';
	import type segmentation from '$lib/i18n/en/editor/segmentation';
	import { copyExportText } from '$lib/components/export/monitor';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import LocalEngineStatus from '$lib/components/LocalEngineStatus.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import HuggingFaceAccountSettings from '$lib/components/settings/HuggingFaceAccountSettings.svelte';
	import { TrackType } from '$lib/classes/enums';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { isClipPendingVerification, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { runAutoSegmentation } from '$lib/services/segmentation/run-segmentation';
	import { runAutoSegmentationFromImportedJson } from '$lib/services/segmentation/run-imported';
	import { segmentationReading, PROJECT_RIWAYAH } from '$lib/services/segmentation/riwayah';
	import { supportsLocalSegmentation } from '$lib/services/segmentation/local-word-timing';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import { recitationPlan } from '$lib/services/segmentation/audio';
	import {
		localModels,
		type LocalSegmentationStatus,
		type SegmentationDraft,
		type SubtitleApplicationMode
	} from '$lib/services/segmentation/types';
	import { startReview } from '../guidedReview';

	let { close }: { close: () => void } = $props();
	const mobile = $derived(isAndroid && display.compact);
	const project = globalState.currentProject!;
	const saved = globalState.settings!.autoSegmentationSettings;
	const existing = project.content.timeline.getRecitationTrack().clips.length > 0;
	const tracks = $derived(
		project.content.timeline.tracks.filter((t) => t.type === TrackType.Audio)
	);
	let trackId = $state<number>();
	let mode = $state(saved.mode);
	let model = $state(saved.cloudModel);
	let localModel = $state(saved.localModel ?? 'QuranReciteToText');
	const tilawa = $derived(localModel === 'Tilawa');
	let device = $state(saved.device);
	let cloudReading = $state(segmentationReading(project));
	let application = $state<SubtitleApplicationMode>('replace');
	const localSupported = $derived(supportsLocalSegmentation(project, application === 'align'));
	const reading = $derived(mode === 'local' ? 'hafs' : cloudReading);
	let left = $state(saved.padLeftMs ?? 100),
		right = $state(saved.padRightMs ?? 200);
	let fillSilenceGaps = $state(false);
	let split = $state(false),
		maxWords = $state(10),
		stop = $state(false);
	let json = $state(''),
		importing = $state(false);
	const mix = $derived(recitationPlan(project, trackId).audios);
	const duration = $derived(mix.reduce((end, c) => Math.max(end, c.end), 0));
	const copy = $derived(
		$LL.editor.recitationAI as typeof $LL.editor.recitationAI & {
			reading: () => string;
			existing: () => string;
			showAdvanced: () => string;
			hideAdvanced: () => string;
			fillSilenceGaps: () => string;
			fillSilenceGapsHint: () => string;
		}
	);
	let advanced = $state(false);
	let ready = $state(false);
	let cancelling = $state(false);
	let mounted = false;
	let running = $state(false),
		error = $state(''),
		warning = $state(''),
		stage = $state(''),
		percent = $state<number>();
	let elapsed = $state(0);
	let diagnostic = $state('');
	let failure = $state<ReturnType<typeof cloudSegmentationFailure>>();
	const messages = $derived(
		(
			$LL.editor as typeof $LL.editor & {
				cloudFailure: Record<keyof typeof segmentation.cloudFailure, () => string>;
			}
		).cloudFailure
	);
	const failureTitle = $derived(
		failure?.reason === 'service'
			? $LL.editor.cloudAlignerUnavailable()
			: failure && messages[failure.reason]()
	);

	/** Revient aux réglages sans lancer une nouvelle analyse ni modifier le projet.
	 * @param {boolean} local Sélectionne le moteur local si demandé.
	 * @returns {void}
	 */
	function configure(local = false): void {
		if (local) mode = 'local';
		failure = undefined;
		error = warning = '';
	}
	let system = import.meta.env.TAURI_ENV_PLATFORM ?? 'unknown';
	let trace: string[] = [];
	let started = 0;
	/** Note les changements d’étape et la dernière progression de chacune.
	 * @returns {void}
	 */
	function recordStage(): void {
		const name = Object.hasOwn(phases, stage) ? stage : 'processing';
		const seconds = ((performance.now() - started) / 1000).toFixed(1);
		const line =
			name + ' @ ' + seconds + 's' + (percent == null ? '' : ' (' + percent.toFixed(1) + '%)');
		if (trace.at(-1)?.startsWith(name + ' @')) trace.pop();
		trace.push(line);
		if (trace.length > 40) trace.shift();
	}
	let draft = $state.raw<SegmentationDraft>();
	const issues = $derived(draft?.clips.filter(isClipPendingVerification) ?? []);
	const missingTimings = $derived(
		draft?.clips.filter(
			(clip) => clip.needsWbwTimestampReview && !clip.alignmentMetadata?.words.length
		) ?? []
	);
	let decide: ((apply: boolean) => void) | undefined;
	let verify = false;
	let controller: AbortController | undefined;
	const step = $derived(draft ? 2 : running || failure ? 1 : 0);
	/** Signale la vérification des sous-titres après l’analyse. @returns {void} */
	function onApplying(): void {
		stage = 'reviewing';
		percent = undefined;
		recordStage();
	}

	const labels = $derived($LL.editor.alignmentStage);
	const phases = $derived({
		checking: labels.checking(),
		preparing: labels.preparing(),
		uploading: labels.uploading(),
		uploaded: labels.waitingServer(),
		queued_alignment: $LL.batch.segmentationStageQueuedAlignment(),
		queued_gpu: labels.queued_gpu(),
		queued_cpu: labels.queued_cpu(),
		segmenting: labels.segmenting(),
		vad: copy.detect(),
		transcribing: labels.transcribing(),
		matching: labels.matching(),
		recovering: copy.match(),
		alignment_complete: $LL.batch.segmentationStageAlignmentComplete(),
		queued_timing: $LL.batch.segmentationStageQueuedTiming(),
		aligning: copy.timing(),
		timing: labels.timing_words(),
		timing_words: labels.timing_words(),
		splitting: labels.splitting(),
		building: labels.building(),
		reviewing: copy.check()
	});
	const phase = $derived(Reflect.get(phases, stage) ?? labels.processing());
	/** Rend les réglages dépliés visibles dans la zone défilante du modal.
	 * @param {HTMLElement} element Groupe de réglages nouvellement affiché.
	 * @returns {void}
	 */
	function revealOptions(element: HTMLElement): void {
		element.closest('fieldset')?.scrollIntoView({ block: 'nearest' });
	}
	/** Abandonne le brouillon ou referme la configuration. @returns {void} */
	function back() {
		if (draft) {
			decide?.(false);
			return;
		}
		if (task.active) task.stop();
		else controller?.abort();
		if (!running) close();
		else cancelling = true;
	}
	onMount(() => {
		void Promise.all([getAppVersion().catch(() => '?'), getUpdateTarget().catch(() => null)]).then(
			([version, target]) => {
				system = version + ' / ' + (target ? target.platform + ' ' + target.arch : system);
			}
		);
		globalState.shared.autoSegmentationOpen = true;
		const listeners = [
			listen<{ step: string; progress?: number | null; batchId?: string }>(
				'segmentation-status',
				({ payload }) => {
					if (task.queued || !running || importing || payload.batchId || !payload.step) return;
					const { step, progress } = payload;
					stage = step === 'uploading' && progress === 100 ? 'uploaded' : step;
					percent =
						stage === 'uploaded' || stage.startsWith('queued_') || progress == null
							? undefined
							: Math.max(0, Math.min(100, progress));
					recordStage();
				}
			)
		];
		mounted = true;
		return () => {
			mounted = false;
			globalState.shared.autoSegmentationOpen = false;
			controller?.abort();
			decide?.(false);
			for (const off of listeners) void off.then((f) => f());
		};
	});
	/** Attend une décision explicite avant la transaction du projet. @returns {Promise<void>} Fin du traitement. */
	async function analyse() {
		if (running || !reading || (mode === 'local' && !localSupported)) return;
		controller = new AbortController();
		const signal = controller.signal;
		if (
			!task.start({
				operation: 'segmentation',
				project,
				title: application === 'align' ? copy.align() : $LL.editor.aiSegmentationHeading(),
				audio: true,
				progress: () => percent,
				reveal: () => {
					if (verify) startReview();
				},
				stop: () => {
					controller?.abort();
					decide?.(false);
				}
			})
		)
			return;
		globalState.shared.autoSegmentationOpen = false;
		running = true;
		failure = undefined;
		verify = false;
		error = '';
		diagnostic = '';
		warning = '';
		stage = importing ? 'import' : mode === 'api' ? 'checking' : 'preparing';
		elapsed = 0;
		percent = undefined;
		started = performance.now();
		trace = [];
		recordStage();
		const context = [
			importing
				? 'JSON'
				: mode === 'api'
					? 'Cloud / ' + model + ' / ' + device
					: 'Local / ' + localModel,
			reading + ' / ' + application,
			'Audio: ' + duration.toFixed(2) + 's / clips: ' + mix.length,
			'Padding (ms): ' + left + ' / ' + right
		];
		const workflow = AnalyticsService.trackSegmentationStarted({
			mode: importing ? 'imported' : mode === 'api' ? 'cloud' : 'local'
		});
		let outcome: 'completed' | 'canceled' | 'failed' | 'partial' = 'canceled';
		let diagnostics: string[] = [];
		let resultFields;
		const timer = setInterval(() => elapsed++, 1000);
		try {
			if (!(await task.nativeSlot())) return;
			const options = {
				signal,
				confirmDraft: (value: SegmentationDraft) =>
					new Promise<boolean>((resolve) => {
						draft = value;
						task.waiting = true;
						decide = (accepted) => {
							task.waiting = false;
							resolve(accepted);
						};
					}),
				audioTrackId: trackId,
				fillSilenceGaps,
				subtitleApplicationMode: application
			};
			if (!importing) {
				Object.assign(saved, {
					mode,
					localModel,
					cloudModel: model,
					device,
					riwayah: reading,
					padLeftMs: left,
					padRightMs: right
				});
				void Settings.save();
			}
			const result = importing
				? await runAutoSegmentationFromImportedJson(project, json, { ...options, onApplying })
				: await runAutoSegmentation(
						project,
						{
							...options,
							localModel,
							cloudModel: model,
							device,
							riwayah: reading,
							padLeftMs: left,
							padRightMs: right,
							signal,
							maxWords: split && application !== 'align' ? maxWords : undefined,
							requireStopSign: stop,
							onWarning: (message) => (warning = message)
						},
						mode,
						onApplying
					);
			if (signal.aborted) return;
			if (result && result.status !== 'cancelled') diagnostics = result.diagnostics ?? [];
			if (result?.status === 'failed') outcome = 'failed';
			if (result?.status === 'completed') {
				// Ouvrir la vérification ne change pas la qualité du résultat.
				outcome = diagnostics.length ? 'partial' : 'completed';
				const cause = diagnostics.includes('segment_error') ? 'segment_error' : diagnostics[0];
				const cloudError = workflow.mode === 'cloud' && cause === 'segment_error';
				resultFields = {
					completed_count: result.segmentsApplied,
					failed_count: draft?.rejected.length ?? 0,
					needs_review_count: issues.length,
					diagnostic_code: cause,
					diagnostic_step: cause ? (cloudError ? 'response' : 'apply') : undefined,
					provider: cloudError ? 'hugging_face' : undefined
				};
				for (const code of diagnostics) {
					const fromCloud = cloudError && code === 'segment_error';
					AnalyticsService.diagnose('segmentation', fromCloud ? 'response' : 'apply', undefined, {
						...workflow,
						provider: fromCloud ? 'hugging_face' : undefined,
						outcome,
						code
					});
				}
				if (verify && !task.minimized && globalState.currentProject === project) startReview();
				close();
			} else if (result?.status === 'failed') error = result.message;
		} catch (e) {
			if (!signal.aborted) {
				outcome = 'failed';
				error = String(e);
			}
		} finally {
			if (outcome === 'failed' && !signal.aborted) {
				const phase =
					stage === 'checking' || stage === 'preparing'
						? 'prepare'
						: stage === 'uploading'
							? 'upload'
							: stage.startsWith('queued_')
								? 'wait'
								: stage === 'reviewing'
									? 'apply'
									: importing
										? 'import'
										: 'request';
				const detail = segmentationDiagnostic(error || $LL.editor.segmentationFailed());
				if (mode === 'api' && !importing && stage !== 'reviewing')
					failure = cloudSegmentationFailure(detail);
				const cloudError = workflow.mode === 'cloud' && diagnostics[0] === 'segment_error';
				const provider =
					failure || cloudError
						? 'hugging_face'
						: workflow.mode === 'local' && !tilawa
							? 'qrtt'
							: undefined;
				const report = { ...workflow, outcome, provider, httpStatus: failure?.status };
				const reason =
					failure?.reason === 'service'
						? 'service_unavailable'
						: failure?.reason === 'quota'
							? 'rate_limit'
							: undefined;
				for (const code of diagnostics.length ? diagnostics : [reason]) {
					AnalyticsService.diagnose(
						'segmentation',
						workflow.mode === 'cloud' && code === 'segment_error' ? 'response' : phase,
						detail,
						{ ...report, code }
					);
				}
				// Le diagnostic est dédupliqué. Garder la cause sur chaque échec, sans texte libre.
				const cause = classifyFailure(detail, { ...report, code: diagnostics[0] ?? reason });
				resultFields = {
					provider,
					diagnostic_step: cloudError ? 'response' : phase,
					diagnostic_code: cause?.diagnostic_code,
					http_status: cause?.http_status,
					os_code: cause?.os_code
				};
				diagnostic = [
					'Quran Caption / ' + system,
					new Date().toISOString(),
					...context,
					...trace,
					'Failed @ ' + ((performance.now() - started) / 1000).toFixed(1) + 's',
					detail
				].join('\n');
				error =
					failureTitle || detail.split('\n')[0].slice(0, 240) || $LL.editor.segmentationFailed();
			}
			clearInterval(timer);
			draft = undefined;
			running = false;
			decide = undefined;
			cancelling = false;
			if (outcome === 'canceled') task.stopped = true;
			if (signal.aborted && mounted) close();
			await task.finish(error);
			AnalyticsService.trackSegmentationUsage(
				workflow,
				task.error && outcome !== 'canceled' ? 'failed' : outcome,
				resultFields
			);
		}
	}
</script>

{#snippet advancedToggle()}
	<button
		class="advanced-toggle me-auto text-accent"
		aria-expanded={advanced}
		onclick={() => (advanced = !advanced)}
	>
		<span class="material-icons text-[18px]!" aria-hidden="true">tune</span>
		{advanced ? copy.hideAdvanced() : copy.showAdvanced()}
	</button>
{/snippet}

<section
	use:modalSheet={() => (task.active ? task.hide() : back())}
	class="modal-surface panel text-primary"
	class:mobile
	class:modal-tool={!!failure}
	aria-label={$LL.editor.aiSegmentationHeading()}
>
	<ModalHeader
		icon="graphic_eq"
		title={$LL.editor.aiSegmentationHeading()}
		close={() => (task.active ? task.hide() : back())}
	/>
	<nav>
		{#each [copy.config(), copy.analysis(), copy.summary()] as name, i (i)}<span
				class:active={step === i}
				class:done={i < step}><b>{i < step ? '✓' : i + 1}</b> {name}</span
			>{/each}
	</nav>
	<main>
		{#if draft}
			<div class="flex items-center justify-between gap-2">
				<h3>{$LL.editor.detectedSegments({ count: draft.clips.length })}</h3>
				<span class="text-yellow-400">{$LL.editor.segmentsRemaining({ count: issues.length })}</span
				>
			</div>
			<div class="strip">
				{#each draft.clips as clip (clip.id)}<span
						class:alert={isClipPendingVerification(clip)}
						class:coverage={clip.needsCoverageReview}
						style:flex={clip.endTime - clip.startTime}
						>{clip instanceof SubtitleClip ? clip.surah + ':' + clip.verse : '·'}</span
					>{/each}
			</div>
			{#each issues as clip (clip.id)}
				<div class="issue border-color">
					<strong
						>{clip instanceof SubtitleClip
							? clip.surah + ':' + clip.verse
							: clip.predefinedSubtitleType}</strong
					>
					<span class="grow"
						>{[
							clip.needsReview && $LL.editor.lowConfidence(),
							clip.needsCoverageReview && $LL.editor.coverageIssues(),
							clip.needsLongReview && $LL.editor.tooLong()
						]
							.filter(Boolean)
							.join(' ')}</span
					>
					<time>{new Duration(clip.startTime).getFormattedTime(false)}</time>
				</div>
			{/each}
			{#if missingTimings.length}
				<p role="status" class="text-yellow-400">
					{$LL.editor.wbwTimestampsMissing({ count: missingTimings.length })}
					{missingTimings
						.map((clip) => new Duration(clip.startTime).getFormattedTime(false))
						.join(', ')}
				</p>
			{/if}
			{#each draft.rejected as rejected, i (i)}<p class="text-yellow-400">
					{copy.rejected()}
					{rejected.time_from == null
						? '#' + (rejected.segment ?? i + 1)
						: new Duration(rejected.time_from * 1000).getFormattedTime(false)}
					{rejected.error ?? ''}
				</p>{/each}
			{#if draft.warning}<p role="status">{draft.warning}</p>{/if}
			{#if existing}<p>
					{application === 'align'
						? copy.align()
						: application === 'append'
							? copy.append()
							: copy.replace()}
				</p>{/if}
		{:else if running}
			<div class="analysis">
				<div class="flex items-center justify-between gap-3">
					<h3 aria-live="polite">{cancelling ? copy.cancelling() : phase}</h3>
					{#if percent !== undefined}
						<strong class="text-accent tabular-nums">{Math.floor(percent)}%</strong>
					{/if}
				</div>
				<div class="meter" role="progressbar" aria-label={phase} aria-valuenow={percent}>
					<span
						class:pending={percent === undefined}
						style:width={percent === undefined ? undefined : percent + '%'}
					></span>
				</div>
				<div class="flex items-center justify-between gap-3 text-secondary">
					<p>
						{importing ? 'JSON' : mode === 'api' ? 'QUD Technologies' : localModel}
						{#if reading}
							· {PROJECT_RIWAYAH[reading]}{/if}
					</p>
					<time class="flex items-center gap-1 tabular-nums" dir="ltr">
						<span class="material-icons-outlined text-[16px]!" aria-hidden="true">timer</span>
						{new Duration(elapsed * 1000).getFormattedTime(false)}
					</time>
				</div>
			</div>
		{:else if failure}
			<div class="flex items-start gap-3" role="alert">
				<span class="failure-icon material-icons" aria-hidden="true"
					>{failure.reason === 'auth'
						? 'lock'
						: failure.reason === 'quota'
							? 'schedule'
							: 'cloud_off'}</span
				>
				<div class="min-w-0">
					<h3>{failureTitle}</h3>
					<p class="text-secondary mt-1">
						{failure.reason === 'service'
							? $LL.editor.cloudAlignerUnavailableDetails()
							: messages[`${failure.reason}Details`]()}
					</p>
				</div>
			</div>
			{#if localSupported && reading === 'hafs'}
				{#await invoke<LocalSegmentationStatus>(tilawa ? 'tilawa_status' : 'recitation_engine_status').catch(() => null) then status}
					{#if status && !['platform', 'architecture', 'module', 'invalid'].includes(status.state)}
						<button
							class="card local-option flex items-center gap-3"
							disabled={task.active}
							onclick={() => configure(true)}
						>
							<span class="material-icons text-teal-400" aria-hidden="true">devices</span>
							<span class="grow">
								{messages.useLocal()}
								<small class="text-secondary"
									>{status.state === 'ready'
										? $LL.editor.cloudAlignerUnavailableAdvice()
										: copy[status.state === 'downloading' ? 'prepare' : status.state]()}</small
								>
							</span>
							<span class="material-icons rtl:rotate-180 text-secondary" aria-hidden="true"
								>chevron_right</span
							>
						</button>
					{/if}
				{/await}
			{/if}
		{:else}
			<div class="source bg-primary rounded-xl">
				<span class="material-icons text-teal-400">multitrack_audio</span>
				<div class="picker grow">
					<Select
						label={copy.tracks()}
						class="w-full"
						bind:value={trackId}
						options={[
							{ value: undefined, label: copy.tracks() },
							...tracks.map((track, i) => ({
								value: track.id,
								disabled: track.hidden,
								label: 'A' + (i + 1) + (track.hidden ? ' ' + copy.muted() : '')
							}))
						]}
					/>
				</div>
				<time>{new Duration(duration * 1000).getFormattedTime(false)}</time>
			</div>
			{#if !mix.length}<p>
					{$LL.editor.noAudioDetectedWarning()}
				</p>{:else if tracks.some((t) => t.hidden)}<p>{copy.muted()}</p>{/if}
			{#if importing}
				<label
					>{$LL.editor.browseJsonFile()}<input
						type="file"
						accept=".json"
						onchange={async (e) => (json = (await e.currentTarget.files?.[0]?.text()) ?? '')}
					/></label
				>
				<textarea
					rows="6"
					class="bg-primary p-3 rounded-lg"
					bind:value={json}
					placeholder={$LL.editor.pasteJsonContentPlaceholder()}
				></textarea>
			{:else}
				<h3>{copy.where()}</h3>
				<div class="columns">
					<button class="card" aria-pressed={mode === 'api'} onclick={() => (mode = 'api')}
						><span class="flex items-center gap-1.5"
							><span aria-hidden="true" class="material-icons text-accent">cloud</span
							>{copy.cloud()}</span
						><small>{copy.upload()}</small></button
					>
					<button class="card" aria-pressed={mode === 'local'} onclick={() => (mode = 'local')}
						><span class="flex items-center gap-1.5"
							><span aria-hidden="true" class="material-icons text-teal-400">devices</span
							>{copy.local()}</span
						><small>{copy.private()}</small></button
					>
				</div>
				{#if mode === 'api'}
					<div class="grid grid-cols-3 gap-2">
						<div class="picker">
							<span class="field-label">{copy.reading()}</span>
							<Select
								label={copy.reading()}
								placeholder={copy.reading()}
								class="w-full"
								bind:value={cloudReading}
								options={Object.entries(PROJECT_RIWAYAH).map(([value, label]) => ({
									value,
									label
								}))}
							/>
						</div>
						<div class="picker">
							<span class="field-label">{$LL.editor.modelLabel()}</span>
							<Select
								label={$LL.editor.modelLabel()}
								class="w-full"
								bind:value={model}
								options={['Base', 'Large'].map((value) => ({ value, label: value }))}
							/>
						</div>
						<div class="picker">
							<span class="field-label">{$LL.editor.deviceLabel()}</span>
							<Select
								label={$LL.editor.deviceLabel()}
								class="w-full"
								bind:value={device}
								options={['GPU', 'CPU'].map((value) => ({ value, label: value }))}
							/>
						</div>
						<p class="col-span-3 text-secondary">{$LL.editor.runtimeDescription()}</p>
					</div>
				{/if}
			{/if}
			{#if existing}
				<div class="picker">
					<span class="field-label">{copy.existing()}</span>
					<Select
						label={copy.existing()}
						class="w-full"
						bind:value={application}
						options={[
							{ value: 'align', label: copy.align() },
							{ value: 'replace', label: copy.replace() },
							...(importing ? [{ value: 'append', label: copy.append() }] : [])
						]}
					/>
				</div>
			{/if}
			{#if !importing}
				{#if mode === 'api'}
					<HuggingFaceAccountSettings badge />
					<small>
						QUD Technologies&ensp;Quranic Universal Aligner
						<button
							type="button"
							class="text-accent-primary hover:underline"
							onclick={() => openUrl('https://qud.dev')}>qud.dev</button
						>

						<button
							type="button"
							class="text-accent-primary hover:underline"
							onclick={() =>
								openUrl(
									'https://huggingface.co/spaces/QUD-Technologies/quranic-universal-aligner/discussions'
								)}>{$LL.donation.leaveFeedback()}</button
						>
					</small>
				{:else}
					<div class="picker">
						<span class="field-label">{$LL.editor.modelLabel()}</span>
						<Select
							label={$LL.editor.modelLabel()}
							class="w-full"
							bind:value={localModel}
							options={localModels}
						/>
					</div>
					{#if localSupported}{#key localModel}<LocalEngineStatus
								{tilawa}
								bind:ready
							/>{/key}{:else}<p class="text-yellow-300">
							{$localTimingLabels.localTimingReading()}
						</p>{/if}
					{#if !tilawa}<p class="privacy">{copy.notice()}</p>{/if}
					<small class={mobile ? 'repositories' : 'flex! flex-wrap items-center gap-x-2'}>
						<span>GitHub</span>
						{#each tilawa ? ['yazinsai/tilawa'] : ['Iam-Muslim/QuranReciteToText', 'hussein12347/qrtt-rust'] as repo (repo)}
							<button
								type="button"
								class="text-accent-primary hover:underline"
								onclick={() => openUrl('https://github.com/' + repo)}>{repo}</button
							>
						{/each}
					</small>
				{/if}
			{/if}
			{#if mode === 'api'}
				<button
					class="text-accent text-start"
					onclick={() => {
						importing = !importing;
						if (application === 'append') application = 'replace';
					}}>{importing ? $LL.common.back() : $LL.editor.importHuggingFaceJson()}</button
				>
			{/if}
			{#if mobile}{@render advancedToggle()}{/if}
			{#if advanced}
				<fieldset
					class="advanced border border-color rounded-xl"
					aria-label={copy.advanced()}
					use:revealOptions
				>
					{#if !importing}
						<div class="columns">
							<label
								>{copy.before()}<input type="number" min="0" max="1000" bind:value={left} /></label
							>
							<label
								>{copy.after()}<input type="number" min="0" max="1000" bind:value={right} /></label
							>
						</div>
						{#if application !== 'align'}
							<div class="columns split-options border-color">
								<div class="flex items-center justify-between gap-2">
									<label><input type="checkbox" bind:checked={split} />{copy.split()}</label>
									{#if split}
										<input type="number" aria-label={copy.split()} min="1" bind:value={maxWords} />
									{/if}
								</div>
								{#if split}
									<label use:revealOptions
										><input type="checkbox" bind:checked={stop} />{copy.stop()}</label
									>
								{/if}
							</div>
						{/if}
					{/if}
					<label class="cursor-pointer border-color" class:split-options={!importing}>
						<input type="checkbox" bind:checked={fillSilenceGaps} />
						<span
							>{copy.fillSilenceGaps()}<small class="block text-secondary"
								>{copy.fillSilenceGapsHint()}</small
							></span
						>
					</label>
				</fieldset>
			{/if}
		{/if}
		{#if warning}<p role="status">{warning}</p>{/if}
		{#if error}
			{#if !failure}<p role="alert" class="text-red-400 break-words">{error}</p>{/if}
			<details class="min-w-0">
				<summary class="cursor-pointer text-secondary text-sm">
					{failure ? messages.technicalDetails() : $LL.common.details()}
					{#if failure?.status}<span class="code" dir="ltr">HTTP {failure.status}</span>{/if}
				</summary>
				<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
					<span class="text-xs text-secondary"
						>{phase}{percent == null ? '' : ' ' + Math.floor(percent) + '%'} · {new Duration(
							elapsed * 1000
						).getFormattedTime(false)}</span
					>
					<button
						class="btn flex items-center gap-2"
						onclick={() => copyExportText(diagnostic, true)}
					>
						<Icon name="Copy" />{$LL.export.copyErrorButton()}
					</button>
				</div>
				<pre
					dir="ltr"
					class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all select-text text-xs">{diagnostic}</pre>
			</details>
		{/if}
	</main>
	<footer class="modal-footer">
		{#if failure}
			<button class="btn me-auto" disabled={task.active} onclick={() => configure()}
				>{$LL.common.back()}</button
			>
			<button
				class="btn-accent flex items-center justify-center gap-2"
				disabled={task.active || !mix.length}
				onclick={analyse}
			>
				<span class="material-icons text-[18px]!" aria-hidden="true">refresh</span>
				{$LL.editor.retrySegmentation()}
			</button>
		{:else}
			<button class:me-auto={draft || running} disabled={cancelling} onclick={back}
				>{cancelling ? copy.cancelling() : draft ? $LL.common.back() : $LL.common.cancel()}</button
			>
		{/if}
		{#if draft}
			<button class="btn" onclick={() => decide?.(true)}
				>{issues.length ? copy.accept() : $LL.common.apply()}</button
			>
			{#if issues.length}<button
					class="btn-accent"
					onclick={() => {
						verify = true;
						decide?.(true);
					}}>{copy.review()}</button
				>{/if}
		{:else if !running && !failure}
			{#if !mobile}{@render advancedToggle()}{/if}
			<button
				class="btn-accent start"
				disabled={!reading ||
					(mode === 'local' && !localSupported) ||
					!mix.length ||
					(importing
						? !json.trim()
						: (mode === 'local' && !ready) ||
							!Number.isInteger(left) ||
							!Number.isInteger(right) ||
							left < 0 ||
							left > 1000 ||
							right < 0 ||
							right > 1000 ||
							(application !== 'align' && split && (!Number.isInteger(maxWords) || maxWords < 1)))}
				onclick={analyse}
				>{importing ? $LL.editor.applySegments() : $LL.editor.startSegmentation()}</button
			>
		{/if}
	</footer>
</section>

<style>
	.panel {
		width: min(756px, 96vw);
		max-height: 94dvh;

		display: flex;
		flex-direction: column;
		overflow: hidden;
		font-size: 14px;
	}
	nav,
	footer,
	.source,
	.issue {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	nav,
	main {
		padding: 16px 24px;
	}
	nav {
		padding-block: 12px;
		justify-content: space-between;
		font-size: 13px;
	}
	b {
		display: inline-grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: #73849c33;
	}
	.active {
		color: var(--accent-primary);
	}
	.active b {
		background: var(--accent-primary);
		color: #101822;
	}
	.done {
		color: #60d8bb;
	}
	main {
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 14px;
		border-top: 1px solid var(--border-color);
	}
	main > * {
		flex-shrink: 0;
	}
	h3 {
		font-weight: 600;
		font-size: 16px;
	}
	.source,
	.card {
		padding: 14px;
	}
	.columns {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.card,
	input[type='number'] {
		border: 1px solid #8798b44d;
		border-radius: 10px;
		text-align: start;
	}
	.card {
		font-size: 16px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.failure-icon {
		padding: 10px;
		border-radius: 12px;
		color: color-mix(in srgb, #f8ad42 80%, var(--text-primary));
		background: #f8ad421a;
	}
	.local-option {
		background: var(--bg-primary);
		font-size: 14px;
	}
	.local-option small {
		margin-top: 2px;
	}
	.local-option:hover {
		border-color: var(--accent-primary);
	}
	.code {
		margin-inline-start: 6px;
		padding: 3px 6px;
		border-radius: 5px;
		background: var(--bg-accent);
		font: 12px monospace;
	}
	.card[aria-pressed='true'] {
		border-color: var(--accent-primary);
		background: #398ddd24;
	}
	small {
		display: block;
		font-weight: 400;
		margin-top: 6px;
	}
	p,
	small,
	label {
		font-size: 13px;
		line-height: 1.55;
	}

	input[type='number'] {
		min-width: 0;
		padding: 9px;
		background: var(--bg-primary, #131c29);
		color: var(--text-primary, #eee);
	}
	.field-label {
		display: block;
		font-size: 13px;
		color: var(--text-secondary);
		margin-bottom: 4px;
	}
	.picker {
		position: relative;
		min-width: 0;
	}

	.advanced {
		padding: 14px;
		background: var(--bg-accent);
		scroll-margin-block: 12px;
	}
	.advanced .columns {
		column-gap: 24px;
	}
	.advanced label,
	.advanced-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.advanced input[type='number'] {
		width: 80px;
		margin-inline-start: auto;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.split-options {
		border-top-width: 1px;
		margin-top: 12px;
		padding-top: 12px;
	}
	.split-options label {
		min-height: 36px;
		cursor: pointer;
	}
	.split-options input {
		flex-shrink: 0;
	}
	.advanced-toggle {
		font-size: 13px;
	}
	.advanced-toggle:hover,
	.advanced-toggle[aria-expanded='true'] {
		background: color-mix(in srgb, var(--accent-primary) 10%, transparent);
	}
	footer {
		flex-wrap: wrap;
		gap: 8px;
	}
	footer button {
		padding: 10px;
		border-radius: 9px;
		font-weight: 600;
	}
	.analysis {
		display: grid;
		gap: 16px;
		padding: 16px;
		border: 1px solid var(--border-color);
		border-radius: 12px;
		background: var(--bg-primary);
	}
	.meter {
		height: 7px;
		overflow: hidden;
		background: var(--bg-accent);
		border-radius: 8px;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--accent-primary);
		border-radius: inherit;
	}
	.pending {
		width: 36%;
		margin-inline: auto;
	}
	@media (prefers-reduced-motion: no-preference) {
		.pending {
			animation: waiting 1.15s ease-in-out infinite alternate;
		}
	}
	@keyframes waiting {
		from {
			transform: translateX(-88%);
		}
		to {
			transform: translateX(88%);
		}
	}
	.strip {
		display: flex;
		overflow-x: auto;
		gap: 2px;
	}
	.strip span {
		background: #33567d;
		border-radius: 5px;
		text-align: center;
		direction: ltr;
		min-width: max-content;
		padding: 7px 5px;
	}
	.strip .alert {
		background: #624a20;
		color: #ffdd83;
	}
	.strip .alert.coverage {
		background: #752c32;
		color: #ffcece;
	}
	.issue {
		padding-block: 8px;
		border-bottom-width: 1px;
	}
	@media (max-width: 640px) {
		nav,
		main,
		footer {
			padding: 12px;
		}
		.card {
			padding: 9px;
		}
		.advanced {
			padding: 10px;
		}
		.advanced .columns {
			column-gap: 10px;
		}
		.advanced .columns:first-child label {
			display: grid;
			align-content: space-between;
		}
		.advanced .columns:first-child input {
			width: 100%;
		}
		.split-options {
			grid-template-columns: 1fr;
			row-gap: 4px;
		}
		.start {
			width: 100%;
			min-height: 44px;
			font-size: 14px;
		}
		.advanced-toggle {
			font-size: 12px;
			gap: 4px;
		}
		nav,
		footer {
			font-size: 12px;
			gap: 4px;
		}
		.panel {
			width: 100vw;
			max-height: 98dvh;
		}
	}
	.mobile main {
		scrollbar-width: none;
		flex: 1;
		min-height: 0;
		padding: 16px;
	}
	.mobile .card small,
	.mobile .privacy,
	.mobile .repositories {
		color: var(--text-secondary);
	}
	.mobile main > :global(div[role='status']) {
		border-radius: 10px;
		background: var(--bg-primary);
		padding: 12px;
		font-size: 14px;
	}
	.mobile .repositories {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 6px 12px;
		margin: 0;
	}
	.mobile .repositories button {
		grid-column: 2;
		text-align: start;
		overflow-wrap: anywhere;
	}
	.mobile .advanced-toggle {
		padding-inline: 8px;
		width: 100%;
		min-height: 44px;
		border-block-start: 1px solid var(--border-color);
		font-size: 14px;
	}
	.mobile footer {
		gap: 10px;
		font-size: 14px;
	}
	.mobile footer button {
		min-height: 44px;
	}
	.mobile footer .start:disabled {
		background: var(--bg-accent);
		color: var(--text-secondary);
		opacity: 1;
	}
	.mobile footer .start {
		flex: 1;
		width: auto;
	}
</style>
