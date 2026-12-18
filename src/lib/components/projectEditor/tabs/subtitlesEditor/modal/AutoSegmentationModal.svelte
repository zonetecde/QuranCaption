<script lang="ts">
	import { onMount } from 'svelte';
	import { listen } from '@tauri-apps/api/event';
	import { androidBackButton } from '$lib/platform/android/back';
	import { capabilities } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import HuggingFaceAccountSettings from '$lib/components/settings/HuggingFaceAccountSettings.svelte';
	import { TrackType } from '$lib/classes/enums';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { isClipPendingVerification, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { runAutoSegmentation } from '$lib/services/segmentation/run-segmentation';
	import { runAutoSegmentationFromImportedJson } from '$lib/services/segmentation/run-imported';
	import { normalizeSegmentationRiwayah } from '$lib/services/segmentation/riwayah';
	import { checkLocalSegmentationStatus, recitationPlan } from '$lib/services/segmentation/audio';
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
	let cloudReading = $state(
		normalizeSegmentationRiwayah(
			project.content.videoStyle.getStylesOfTarget('arabic').findStyle('riwayah')?.value
		) ?? 'hafs'
	);
	const reading = $derived(mode === 'local' ? 'hafs' : cloudReading);
	let application = $state<SubtitleApplicationMode>(existing ? 'align' : 'replace');
	let left = $state(saved.padLeftMs ?? 100),
		right = $state(saved.padRightMs ?? 200);
	let split = $state(false),
		maxWords = $state(10),
		stop = $state(false);
	let json = $state(''),
		importing = $state(false);
	const mix = $derived(recitationPlan(project, trackId).audios);
	const duration = $derived(mix.reduce((end, c) => Math.max(end, c.end), 0));
	const copy = $derived($LL.editor.recitationAI);
	let ready = $state(false),
		preparing = $state(false),
		download = $state(0);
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
	/** Vérifie le cache sans bloquer la configuration cloud. @returns {Promise<void>} Disponibilité. */
	async function prepare() {
		preparing = true;
		ready = (await checkLocalSegmentationStatus()).ready;
		preparing = false;
	}
	/** Abandonne le brouillon ou referme la configuration. @returns {void} */
	function back() {
		if (draft) {
			decide?.(false);
			return;
		}
		controller?.abort();
		close();
	}
	onMount(() => {
		globalState.shared.autoSegmentationOpen = true;
		const listeners = [
			listen<number>('qrtt-progress', (e) => (download = e.payload)),
			listen<{ step: string; progress: number; batchId?: string }>(
				'segmentation-status',
				({ payload }) => {
					if (!running || payload.batchId) return;
					stage = payload.step;
					percent = payload.progress;
				}
			)
		];
		if (capabilities.localSegmentation) void prepare();
		return () => {
			globalState.shared.autoSegmentationOpen = false;
			controller?.abort();
			decide?.(false);
			for (const off of listeners) void off.then((f) => f());
		};
	});
	/** Attend une décision explicite avant la transaction du projet. @returns {Promise<void>} Fin du traitement. */
	async function analyse() {
		if (running) return;
		controller = new AbortController();
		const signal = controller.signal;
		running = true;
		verify = false;
		error = '';
		warning = '';
		stage = '';
		elapsed = 0;
		percent = undefined;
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
							maxWords: mode === 'api' && split && application !== 'align' ? maxWords : undefined,
							requireStopSign: stop,
							onWarning: (message) => (warning = message)
						},
						mode
					);
			if (signal.aborted) return;
			if (result?.status === 'completed') {
				close();
				if (verify) startReview();
			} else if (result?.status === 'failed') error = result.message;
		} catch (e) {
			error = String(e);
		} finally {
			clearInterval(timer);
			draft = undefined;
			running = false;
			decide = undefined;
		}
	}
</script>

<section
	use:androidBackButton={back}
	class="panel bg-secondary text-primary border border-color shadow-2xl"
	aria-label={$LL.editor.aiSegmentationHeading()}
>
	<header>
		<span class="material-icons text-accent">graphic_eq</span>
		<h2 class="grow font-semibold text-xl">{$LL.editor.aiSegmentationHeading()}</h2>
		<button aria-label={$LL.common.close()} onclick={back} class="material-icons">close</button>
	</header>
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
							clip.needsWbwTimestampReview && $LL.editor.missingWbwTimestampsShort(),
							clip.needsLongReview && $LL.editor.segmentsToReview()
						]
							.filter(Boolean)
							.join(' · ')}</span
					>
					<time>{new Duration(clip.startTime).getFormattedTime(false)}</time>
				</div>
			{/each}
			{#each draft.rejected as rejected}<p class="text-yellow-400">
					{copy.rejected()} · {new Duration((rejected.time_from ?? 0) * 1000).getFormattedTime(
						false
					)}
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
				{Reflect.get(phases, stage) ?? $LL.editor.processingAudio()} · {new Duration(
					elapsed * 1000
				).getFormattedTime(false)}
			</h3>
			<progress max="100" value={percent ?? undefined}></progress>
			<p>{mode === 'api' ? 'QUD Technologies' : 'QuranReciteToText'} · {reading}</p>
		{:else}
			<div class="source bg-primary rounded-xl">
				<span class="material-icons text-teal-400">multitrack_audio</span>
				<select aria-label={copy.tracks()} bind:value={trackId}
					><option value={undefined}>{copy.tracks()}</option>{#each tracks as track, i}<option
							value={track.id}
							disabled={track.hidden}>A{i + 1}{track.hidden ? ' · ' + copy.muted() : ''}</option
						>{/each}</select
				>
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
						><span class="material-icons text-accent">cloud</span>
						{copy.cloud()}<small>QUD Technologies</small></button
					>
					<button class="card" aria-pressed={mode === 'local'} onclick={() => (mode = 'local')}
						><span class="material-icons text-teal-400">devices</span>
						{copy.local()}<small>QuranReciteToText</small></button
					>
				</div>
				{#if mode === 'api'}
					<div class="flex gap-2 flex-wrap">
						<select aria-label="Riwayah" bind:value={cloudReading}
							>{#each ['hafs', 'warsh', 'qalun', 'shuba'] as name}<option value={name}
									>{name}</option
								>{/each}</select
						>
						<select aria-label={$LL.editor.selectModel()} bind:value={model}
							><option>Base</option><option>Large</option></select
						><select aria-label={$LL.editor.selectRuntime()} bind:value={device}
							><option>GPU</option><option>CPU</option></select
						>
					</div>
					<HuggingFaceAccountSettings badge />
					<p>{copy.upload()}</p>
					<small>QUD Technologies - Qur'anic Universal Audio (https://qud.dev)</small>
				{:else}
					{#if !capabilities.localSegmentation}<p>{copy.limited()}</p>
					{:else if preparing}<p>{copy.prepare()} · {download}%</p>
						<progress value={download} max="100"></progress>
					{:else if !ready}<button onclick={prepare}>{$LL.editor.retrySegmentation()}</button>
					{:else}<p class="text-teal-400">✓ {$LL.editor.readyToUse()}</p>{/if}
					<p>{copy.private()} {copy.notice()}</p>
				{/if}
			{/if}
			{#if existing}
				<select aria-label={$LL.editor.applySegments()} bind:value={application}
					><option value="align">{copy.align()}</option><option value="replace"
						>{copy.replace()}</option
					>{#if importing}<option value="append">{copy.append()}</option>{/if}</select
				>
			{/if}
			{#if !importing && mode === 'api'}
				<details>
					<summary>{copy.advanced()}</summary>
					<div class="columns">
						<label
							>{copy.before()}<input type="number" min="0" max="1000" bind:value={left} /></label
						>
						<label
							>{copy.after()}<input type="number" min="0" max="1000" bind:value={right} /></label
						>
						{#if application !== 'align'}<label
								><input type="checkbox" bind:checked={split} />
								{copy.split()}
								{#if split}<input type="number" min="1" bind:value={maxWords} />{/if}</label
							>
							{#if split}<label><input type="checkbox" bind:checked={stop} /> {copy.stop()}</label
								>{/if}{/if}
					</div>
				</details>
			{/if}
			<button
				class="text-accent text-start"
				onclick={() => {
					importing = !importing;
					if (!importing && application === 'append') application = 'align';
					if (application === 'append') application = 'replace';
				}}>{importing ? $LL.common.back() : $LL.editor.importHuggingFaceJson()}</button
			>
		{/if}
		{#if warning}<p role="status">{warning}</p>{/if}
		{#if error}<p role="alert" class="text-red-400">{error}</p>{/if}
	</main>
	<footer>
		<button class="me-auto" onclick={back}>{draft ? $LL.common.back() : $LL.common.cancel()}</button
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
			<button
				class="btn-accent"
				disabled={!mix.length ||
					(importing
						? !json.trim()
						: mode === 'local'
							? !ready
							: !Number.isInteger(left) ||
								!Number.isInteger(right) ||
								left < 0 ||
								left > 1000 ||
								right < 0 ||
								right > 1000 ||
								(split && (!Number.isInteger(maxWords) || maxWords < 1)))}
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
		border-radius: 18px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		font-size: 14px;
	}
	header,
	nav,
	footer,
	.source,
	.issue {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	header,
	nav,
	footer,
	main {
		padding: 16px 24px;
	}
	nav {
		padding-top: 0;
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
		color: #69b3ff;
	}
	.active b {
		background: #69b3ff;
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
		border-block: 1px solid #8094af38;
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
		border-color: #69b3ff;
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
		flex: 1;
		min-width: 0;
		padding: 9px;
		background: var(--bg-primary, #131c29);
		color: var(--text-primary, #eee);
	}
	input[type='number'] {
		width: 100%;
		display: block;
	}
	summary {
		cursor: pointer;
		padding-block: 6px;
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
		accent-color: #69b3ff;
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
	.issue {
		padding-block: 8px;
		border-bottom-width: 1px;
	}
	@media (max-width: 640px) {
		header,
		nav,
		main,
		footer {
			padding: 12px;
		}
		.card {
			padding: 9px;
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
