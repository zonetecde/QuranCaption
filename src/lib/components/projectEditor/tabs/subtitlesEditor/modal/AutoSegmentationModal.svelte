<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { onMount } from 'svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { listen } from '@tauri-apps/api/event';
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
	import type {
		SegmentationDraft,
		SubtitleApplicationMode
	} from '$lib/services/segmentation/types';
	import { startReview } from '../guidedReview';

	let { close }: { close: () => void } = $props();
	const project = globalState.currentProject!;
	const saved = globalState.settings!.autoSegmentationSettings;
	const existing = project.content.timeline.getRecitationTrack().clips.length > 0;
	const tracks = $derived(
		project.content.timeline.tracks.filter((t) => t.type === TrackType.Audio)
	);
	let trackId = $state<number>();
	let mode = $state(saved.mode);
	let model = $state(saved.cloudModel);
	let device = $state(saved.device);
	let cloudReading = $state(segmentationReading(project));
	let application = $state<SubtitleApplicationMode>('replace');
	const localSupported = $derived(supportsLocalSegmentation(project, application === 'align'));
	const reading = $derived(mode === 'local' ? 'hafs' : cloudReading);
	let left = $state(saved.padLeftMs ?? 100),
		right = $state(saved.padRightMs ?? 200);
	let split = $state(false),
		maxWords = $state(10),
		stop = $state(false);
	let json = $state(''),
		importing = $state(false);
	const mix = $derived(recitationPlan(project, trackId).audios);
	const duration = $derived(mix.reduce((end, c) => Math.max(end, c.end), 0));
	const copy = $derived(
		$LL.editor.recitationAI as typeof $LL.editor.recitationAI & {
			showAdvanced: () => string;
			hideAdvanced: () => string;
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
	let draft = $state.raw<SegmentationDraft>();
	const issues = $derived(draft?.clips.filter(isClipPendingVerification) ?? []);
	let decide: ((apply: boolean) => void) | undefined;
	let verify = false;
	let controller: AbortController | undefined;
	const step = $derived(draft ? 2 : running ? 1 : 0);
	const phases = $derived({
		queued_gpu: copy.queue(),
		queued_cpu: copy.queue(),
		uploading: copy.sending(),
		segmenting: copy.detect(),
		vad: copy.detect(),
		transcribing: copy.match(),
		matching: copy.match(),
		recovering: copy.match(),
		aligning: copy.timing(),
		timing_words: copy.timing(),
		building: copy.check()
	});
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
		controller?.abort();
		if (!running) close();
		else cancelling = true;
	}
	onMount(() => {
		globalState.shared.autoSegmentationOpen = true;
		const listeners = [
			listen<{ step: string; progress: number; batchId?: string }>(
				'segmentation-status',
				({ payload }) => {
					if (!running || payload.batchId) return;
					stage = payload.step;
					percent = payload.progress;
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
		running = true;
		verify = false;
		error = '';
		warning = '';
		stage = '';
		elapsed = 0;
		percent = undefined;
		const workflow = AnalyticsService.trackSegmentationStarted({
			mode: importing ? 'imported' : mode === 'api' ? 'cloud' : 'local'
		});
		let outcome: 'completed' | 'canceled' | 'failed' | 'partial' = 'canceled';
		const timer = setInterval(() => elapsed++, 1000);
		try {
			const options = {
				signal,
				confirmDraft: (value: SegmentationDraft) =>
					new Promise<boolean>((resolve) => {
						draft = value;
						decide = resolve;
					}),
				audioTrackId: trackId,
				subtitleApplicationMode: application
			};
			if (!importing) {
				Object.assign(saved, {
					mode,
					cloudModel: model,
					device,
					riwayah: reading,
					padLeftMs: left,
					padRightMs: right
				});
				void Settings.save();
			}
			const result = importing
				? await runAutoSegmentationFromImportedJson(project, json, options)
				: await runAutoSegmentation(
						project,
						{
							...options,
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
						mode
					);
			if (signal.aborted) return;
			if (result?.status === 'failed') outcome = 'failed';
			if (result?.status === 'completed') {
				outcome = verify ? 'partial' : 'completed';
				close();
				if (verify) startReview();
			} else if (result?.status === 'failed') error = result.message;
		} catch (e) {
			if (!signal.aborted) {
				outcome = 'failed';
				error = String(e);
			}
		} finally {
			AnalyticsService.trackSegmentationUsage(workflow, outcome);
			clearInterval(timer);
			draft = undefined;
			running = false;
			decide = undefined;
			cancelling = false;
			if (signal.aborted && mounted) close();
		}
	}
</script>

<section
	use:modalSheet={back}
	class="modal-surface panel text-primary"
	aria-label={$LL.editor.aiSegmentationHeading()}
>
	<ModalHeader icon="graphic_eq" title={$LL.editor.aiSegmentationHeading()} close={back} />
	<nav>
		{#each [copy.config(), copy.analysis(), copy.summary()] as name, i}<span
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
				{#each draft.clips as clip}<span
						class:alert={isClipPendingVerification(clip)}
						class:coverage={clip.needsCoverageReview}
						style:flex={clip.endTime - clip.startTime}
						>{clip instanceof SubtitleClip ? clip.surah + ':' + clip.verse : '·'}</span
					>{/each}
			</div>
			{#each issues as clip}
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
			{#each draft.rejected as rejected}<p class="text-yellow-400">
					{copy.rejected()}
					{new Duration((rejected.time_from ?? 0) * 1000).getFormattedTime(false)}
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
			<h3 aria-live="polite">
				{Reflect.get(phases, stage) ?? $LL.editor.processingAudio()}
				{new Duration(elapsed * 1000).getFormattedTime(false)}
			</h3>
			<progress max="100" value={percent ?? undefined}></progress>
			<p>
				{mode === 'api' ? 'QUD Technologies' : 'QuranReciteToText'}
				{reading && PROJECT_RIWAYAH[reading]}
			</p>
		{:else}
			<div class="source bg-primary rounded-xl">
				<span class="material-icons text-teal-400">multitrack_audio</span>
				<div class="picker grow">
					<select aria-label={copy.tracks()} bind:value={trackId}
						><option value={undefined}>{copy.tracks()}</option>{#each tracks as track, i}<option
								value={track.id}
								disabled={track.hidden}>A{i + 1}{track.hidden ? ' ' + copy.muted() : ''}</option
							>{/each}</select
					>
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
						><small>QUD Technologies</small></button
					>
					<button class="card" aria-pressed={mode === 'local'} onclick={() => (mode = 'local')}
						><span class="flex items-center gap-1.5"
							><span aria-hidden="true" class="material-icons text-teal-400">devices</span
							>{copy.local()}</span
						><small>QuranReciteToText</small></button
					>
				</div>
				{#if mode === 'api'}
					<div class="grid grid-cols-3 gap-2">
						<div class="picker">
							<select aria-label={$LL.editor.styleName.riwayah()} bind:value={cloudReading}
								>{#if !cloudReading}<option disabled value={null}
										>{$LL.editor.styleName.riwayah()}</option
									>{/if}{#each Object.entries(PROJECT_RIWAYAH) as [value, name]}<option {value}
										>{name}</option
									>{/each}</select
							>
						</div>
						<div class="picker">
							<select aria-label={$LL.editor.selectModel()} bind:value={model}
								><option>Base</option><option>Large</option></select
							>
						</div>
						<div class="picker">
							<select aria-label={$LL.editor.selectRuntime()} bind:value={device}
								><option>GPU</option><option>CPU</option></select
							>
						</div>
					</div>
				{/if}
			{/if}
			{#if existing}
				<div class="picker">
					<select aria-label={$LL.editor.applySegments()} bind:value={application}
						><option value="align">{copy.align()}</option><option value="replace"
							>{copy.replace()}</option
						>{#if importing}<option value="append">{copy.append()}</option>{/if}</select
					>
				</div>
			{/if}
			{#if !importing}
				{#if mode === 'api'}
					<HuggingFaceAccountSettings badge />
					<small>
						QUD Technologies Quranic Universal Aligner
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
					{#if localSupported}<LocalEngineStatus bind:ready />{:else}<p class="text-yellow-300">
							{$localTimingLabels.localTimingReading()}
						</p>{/if}
					<p>{copy.private()} {copy.notice()}</p>
					<small class="flex! flex-wrap items-center gap-x-2">
						GitHub
						{#each ['Iam-Muslim/QuranReciteToText', 'hussein12347/qrtt-rust'] as repo}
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
			{#if advanced && !importing}
				<fieldset
					class="advanced border border-color rounded-xl"
					aria-label={copy.advanced()}
					use:revealOptions
				>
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
				</fieldset>
			{/if}
		{/if}
		{#if warning}<p role="status">{warning}</p>{/if}
		{#if error}<p role="alert" class="text-red-400">{error}</p>{/if}
	</main>
	<footer class="modal-footer">
		<button class:me-auto={draft || running || importing} disabled={cancelling} onclick={back}
			>{cancelling ? copy.cancelling() : draft ? $LL.common.back() : $LL.common.cancel()}</button
		>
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
		{:else if !running}
			{#if !importing}
				<button
					class="advanced-toggle me-auto text-accent"
					aria-expanded={advanced}
					onclick={() => (advanced = !advanced)}
				>
					<span class="material-icons text-[18px]!" aria-hidden="true">tune</span>
					{advanced ? copy.hideAdvanced() : copy.showAdvanced()}
				</button>
			{/if}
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
	select,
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
	select,
	input[type='number'] {
		min-width: 0;
		padding: 9px;
		background: var(--bg-primary, #131c29);
		color: var(--text-primary, #eee);
	}
	.picker {
		position: relative;
		min-width: 0;
	}
	select {
		appearance: none;
		cursor: pointer;
		width: 100%;
		padding-inline-end: 30px;
		text-overflow: ellipsis;
	}
	.picker::after {
		content: '';
		position: absolute;
		pointer-events: none;
		inset-inline-end: 13px;
		top: calc(50% - 6px);
		width: 8px;
		height: 8px;
		border-block-end: 2px solid;
		border-inline-end: 2px solid;
		transform: rotate(45deg);
		color: var(--text-secondary);
	}
	.picker:dir(rtl)::after {
		transform: rotate(-45deg);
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
	progress {
		width: 100%;
		accent-color: var(--accent-primary);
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
</style>
