<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		SubtitleClip,
		PredefinedSubtitleClip,
		isClipPendingVerification
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { removeSubtitles, splitSubtitle } from '$lib/services/subtitles/SubtitleActions';
	import { openManualWordByWordEdit } from '$lib/services/translations/WbwHelper';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { insertNativeTimings } from '$lib/editor/subtitles/nativeSegmentation';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		getSubtitleClipsWithoutWbwTimestamps,
		isWbwTimestampClip
	} from '$lib/services/segmentation/review';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { desk, hasNativeTiming, clock } from './desk';
	import { pendingReview, startReview } from './guidedReview';
	import { readingFont } from '../../selection/reading';
	import SegmentsToReview from './SegmentsToReview.svelte';
	import MarkLongSubtitles from './MarkLongSubtitles.svelte';
	import SplitLongSubtitles from './SplitLongSubtitles.svelte';
	import WordTimingActions from './WordTimingActions.svelte';
	let {
		compact,
		tools = $bindable(false),
		onDone,
		segment,
		intro,
		guide
	}: {
		compact: boolean;
		tools: boolean;
		onDone: () => void;
		segment: () => void;
		intro: () => void;
		guide: () => void;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const track = $derived(globalState.getRecitationTrack);
	const editor = $derived(globalState.getSubtitlesEditorState);
	const clip = $derived(editor.editSubtitle);
	const cursor = $derived(globalState.getTimelineState.cursorPosition);
	const pending = $derived(pendingReview());
	const reading = $derived(
		globalState.getVideoStyle
			.getStylesOfTarget('arabic')
			.getEffectiveValue('riwayah', clip?.id, cursor) || 'Hafs'
	);
	let more = $state(false);
	let tool = $state<'length' | 'wbw' | 'rules' | null>(null);
	const missing = $derived(getSubtitleClipsWithoutWbwTimestamps(project).length);
	const timed = $derived(track.hasWordByWordTimestamps());
	const canSplit = $derived(!track.locked && timed);
	$effect(() => {
		if (!tools) tool = null;
	});
	$effect(() => {
		void clip;
		more = false;
	});
	/** @param {'start'|'end'} edge Borne du passage sélectionné. @param {number} time Temps demandé. @returns {void} */
	function resize(edge: 'start' | 'end', time: number): void {
		if (
			clip &&
			!track.locked &&
			Number.isFinite(time) &&
			time >= 0 &&
			track.resizeBoundary(clip, edge, time, 'cursor')
		)
			globalState.updateVideoPreviewUI();
	}
	/** @param {HTMLInputElement} input Champ de temps. @param {'start'|'end'} edge Borne modifiée. @returns {void} */
	function commit(input: HTMLInputElement, edge: 'start' | 'end'): void {
		if (!clip) return;
		const value = input.value.trim().replace(',', '.');
		if (/^(?:\d+:){0,2}\d+(?:\.\d{1,3})?$/.test(value))
			resize(edge, Math.round(value.split(':').reduce((n, x) => 60 * n + Number(x), 0) * 1000));
		input.value = clock(edge === 'start' ? clip.startTime : clip.endTime);
	}
	/** @returns {void} Épingle un passage sans modifier ses alertes. */
	function mark(): void {
		const current = clip;
		if (current && !track.locked)
			getProjectSession(project).history.track('bookmark subtitle', () => {
				current.bookmarked = !current.bookmarked;
			});
	}
</script>

{#snippet action(icon: string, title: string, hint: string, run: () => void, disabled = false)}
	<button class="action" onclick={run} {disabled}>
		<span class="icon"><Icon name={icon} size={19} /></span>
		<span
			>{title}{#if hint}<small>{hint}</small>{/if}</span
		>
		<span class="ms-auto rtl-mirror text-secondary"><Icon name="ChevronRight" size={14} /></span>
	</button>
{/snippet}
{#snippet segmentTools()}
	{#if hasNativeTiming()}{@render action(
			'Clock',
			$LL.editor.nativeTiming(),
			$LL.editor.loadSubtitlesNativeTiming(),
			() => {
				onDone();
				void insertNativeTimings(project);
			}
		)}{/if}
	{@render action('WandSparkles', $LL.editor.autoSegment(), $desk.aiHint(), segment)}
	{@render action('Start', $desk.introTitle(), $desk.introHint(), intro)}
{/snippet}
<div class="inspector">
	<nav>
		<button class:chosen={!tools} onclick={() => (tools = false)}
			><Icon name="SlidersHorizontal" />{$desk.inspector()}</button
		><button
			class:chosen={tools}
			onclick={() => {
				tools = true;
				tool = null;
			}}><Icon name="Settings2" />{$desk.tools()}</button
		>
		{#if compact}<button class="close" aria-label={$LL.common.close()} onclick={onDone}
				><Icon name="X" /></button
			>{/if}
	</nav>
	{#key tools && tool}
		<div class="body">
			{#if tools && tool}
				<section>
					<button class="back" onclick={() => (tool = null)}
						><span class="rtl-mirror"><Icon name="ChevronLeft" /></span>{$desk.tools()}</button
					>
					{#if tool === 'wbw'}
						<strong>{$desk.wbw()}</strong>
						<WordTimingActions disabled={track.locked} />
					{:else if tool === 'length'}
						<MarkLongSubtitles />
					{:else}
						<SplitLongSubtitles />
					{/if}
				</section>
			{:else if tools}
				<section class="group">
					<h3>{$desk.segmentation()}</h3>
					{@render segmentTools()}
				</section>
				<section class="group">
					<h3>{$desk.check()}</h3>
					{@render action(
						'ListChecks',
						$desk.guided(),
						pending.length ? pending.length + ' ' + $desk.attention() : $desk.noAlerts(),
						() => {
							if (globalState.shared.guidedReviewId === null) startReview();
							tools = false;
							onDone();
						},
						!pending.length
					)}
					{@render action(
						'Flag',
						$desk.byLength(),
						$desk.lengthHint(),
						() => (tool = 'length'),
						track.locked || !globalState.getSubtitleClips.length
					)}
					{@render action(
						'Clock',
						$desk.wbw(),
						missing
							? missing + ' ' + $desk.missingCount() + ' · ' + $LL.editor.computeTimestamps()
							: $desk.allTimed(),
						() => (tool = 'wbw')
					)}
				</section>
				<section class="group">
					<h3>{$desk.split()}</h3>
					{@render action(
						'Scissors',
						$desk.rules(),
						$desk.rulesHint(),
						() => (tool = 'rules'),
						!canSplit
					)}
					{@render action(
						'WandSparkles',
						$desk.semantic(),
						$desk.semanticHint(),
						() => {
							onDone();
							void ModalManager.aiSubtitleSplitModal();
						},
						!canSplit
					)}
					{#if !timed}<small>{$LL.editor.atLeastOneWbwRequired()}</small>{/if}
				</section>
				<section class="group">{@render action('Play', $desk.watch(), '', guide)}</section>
			{:else if clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip}
				<section>
					<div class="row">
						<strong
							>{$LL.editor.subtitles()}
							{#if clip instanceof SubtitleClip}<b dir="ltr">{clip.surah}:{clip.verse}</b
								>{/if}</strong
						>
						<button
							class="ms-auto"
							aria-pressed={clip.bookmarked}
							title={$desk.mark()}
							onclick={mark}
							disabled={track.locked}><span class="material-icons-outlined">flag</span></button
						>
						<button aria-label={$LL.common.actions()} onclick={() => (more = !more)}
							><Icon name="Ellipsis" /></button
						>
					</div>
					{#if more}
						<button
							class="chip"
							disabled={track.locked || cursor <= clip.startTime || cursor >= clip.endTime}
							onclick={() => {
								if (clip)
									void splitSubtitle(clip, {
										forceExactCursor: true,
										editParts: clip instanceof SubtitleClip
									});
								onDone();
							}}>{$LL.editor.touchTimeline.exactSplit()}</button
						>
						<button
							class="chip"
							disabled={track.locked}
							onclick={() => {
								if (clip) removeSubtitles(project, clip);
								onDone();
							}}><Icon name="Trash2" />{$LL.common.delete()}</button
						>
						<button
							class="chip"
							onclick={() => {
								editor.editSubtitle = null;
								onDone();
							}}>{$LL.editor.exitSubtitleEditing()}</button
						>
					{/if}
					<p class="text" dir="rtl" style:font-family={readingFont(reading)}>
						{clip.getArabicRenderParts('editor', clip.startTime).text || clip.text}
					</p>
					<div class="row muted">
						{clip instanceof SubtitleClip
							? clip.endWordIndex - clip.startWordIndex + 1
							: clip.text.split(' ').length}
						{$LL.editor.words()}<span class="ms-auto">{reading}</span>
					</div>
					{#if isClipPendingVerification(clip)}
						<button
							class="alert"
							onclick={() => {
								if (clip && globalState.shared.guidedReviewId !== clip.id)
									startReview(clip.startTime - 1);
								onDone();
							}}
							><span class="material-icons-outlined">error_outline</span>{clip.needsCoverageReview
								? $desk.possibleGap()
								: clip.needsReview
									? $LL.editor.lowConfidence()
									: $LL.editor.tooLong()}<span class="ms-auto">{$desk.review()} ›</span></button
						>
					{/if}
				</section>
				<section>
					<div class="row">
						<strong>{$desk.timing()}</strong><b class="text-accent ms-auto" dir="ltr"
							>{((clip.endTime - clip.startTime) / 1000).toFixed(2)} s</b
						>
					</div>
					<div class="row">
						{#each ['start', 'end'] as side}
							{@const edge = side === 'start' ? 'start' : 'end'}
							<div class="field">
								<label
									>{edge === 'start' ? $desk.from() : $desk.to()}<input
										disabled={track.locked}
										dir="ltr"
										value={clock(edge === 'start' ? clip.startTime : clip.endTime)}
										onchange={(e) => commit(e.currentTarget, edge)}
										onkeydown={(e) => {
											if (e.key === 'Enter') e.currentTarget.blur();
										}}
									/></label
								>
								<button
									class="chip"
									disabled={track.locked ||
										(edge === 'start' ? cursor >= clip.endTime : cursor <= clip.startTime)}
									onclick={() => resize(edge, cursor)}
									><Icon name={edge === 'start' ? 'StepBack' : 'StepForward'} size={15} />{edge ===
									'start'
										? $desk.start()
										: $desk.end()}</button
								>
							</div>
						{/each}
					</div>
				</section>
				{#if isWbwTimestampClip(clip)}
					<section>
						<div class="row">
							<strong>{$desk.wbw()}</strong><small
								class="ms-auto"
								class:warn={!clip.alignmentMetadata?.words.length || clip.needsWbwTimestampReview}
								>{!clip.alignmentMetadata?.words.length || clip.needsWbwTimestampReview
									? $desk.missing()
									: $desk.ready()}</small
							>
						</div>
						{#if clip instanceof SubtitleClip}<button
								class="chip"
								disabled={track.locked}
								onclick={async () => {
									if (clip instanceof SubtitleClip) await openManualWordByWordEdit(clip);
									if (globalState.shared.wbwEdit.active) onDone();
								}}><Icon name="AudioLines" />{$desk.editWords()}</button
							>{/if}
						<WordTimingActions {clip} disabled={track.locked} />
					</section>
				{/if}
				{#if pending.length && globalState.shared.guidedReviewId !== null}
					<section><SegmentsToReview onNavigate={onDone} /></section>
				{/if}
			{:else}
				<section>
					<strong>{$desk.manual()}</strong>
					<p class="muted">{$desk.manualHint()}</p>
				</section>
				<section>{@render segmentTools()}</section>
			{/if}
		</div>
	{/key}
</div>

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--bg-secondary);
		font-size: 13px;
		color: var(--text-primary);
	}
	nav,
	.row,
	button {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	nav {
		flex: none;
		padding: 0 10px;
		border-bottom: 1px solid var(--border-color);
		height: 48px;
		gap: 0;
	}
	button {
		cursor: pointer;
		justify-content: center;
		min-height: 32px;
		padding: 4px 6px;
		border-radius: 6px;
		color: var(--text-secondary);
	}
	button:hover:not(:disabled) {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.42;
	}
	nav button {
		font-size: 14px;
		flex: 1;
		height: 100%;
		font-weight: 550;
		border-bottom: 2px solid transparent;
		border-radius: 0;
	}
	nav .close {
		flex: 0;
	}
	.chosen,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: currentColor;
	}
	.body {
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}
	section {
		padding: 14px 16px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		border-bottom: 1px solid var(--border-color);
	}
	strong {
		font-size: 14px;
	}
	small,
	.muted,
	label {
		font-size: 12px;
		color: var(--text-secondary);
		line-height: 1.55;
	}
	small,
	label {
		display: block;
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	.text {
		font-size: 24px;
		letter-spacing: normal;
		line-height: 1.65;
	}
	.field {
		flex: 1;
		min-width: 0;
	}
	input,
	.chip,
	.alert {
		width: 100%;
		border-radius: 6px;
		min-height: 35px;
		font-size: 13px;
		text-align: center;
	}
	input {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
		margin: 5px 0;
	}
	.chip {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	.alert {
		color: #ffbf59;
		background: #ffb2321c;
		padding: 8px;
		min-height: 44px;
	}
	.warn {
		color: #ffbf59;
	}
	.group {
		padding: 17px 20px;
		gap: 0;
	}
	.back {
		justify-self: start;
		color: var(--accent-primary);
	}
	.action {
		color: var(--text-primary);
		text-align: start;
		justify-content: start;
		padding: 12px 0;
		gap: 12px;
		font-size: 14px;
		line-height: 20px;
		font-weight: 600;
	}
	.action .icon {
		color: color-mix(in srgb, var(--accent-primary) 80%, white);
	}
	.action:hover:not(:disabled) {
		box-shadow: 0 0 0 6px var(--bg-accent);
	}
	.action small {
		margin-top: 3px;
		line-height: 18px;
		font-size: 13px;
		font-weight: 400;
	}
	h3 {
		font-size: 11px;
		letter-spacing: 1px;
		line-height: 16px;
		color: var(--text-secondary);
		text-transform: uppercase;
		font-weight: 600;
	}
	@media (width<64rem) {
		.chip,
		input,
		button {
			min-height: 38px;
		}
		section,
		.group {
			padding: 16px;
		}
	}
</style>
