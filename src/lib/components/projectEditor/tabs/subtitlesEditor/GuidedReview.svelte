<script lang="ts">
	import { onDestroy } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	import { getProjectSession } from '$lib/editor/session/projectSession';
	import {
		SubtitleClip,
		acceptReviewIssue,
		reviewIssues,
		isClipPendingVerification,
		type ReviewIssueCategory
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import { pendingReview, startReview } from './guidedReview';
	let { save }: { save: () => Promise<void> } = $props();
	const copy = $derived($LL.editor.recitationAI);
	const pending = $derived(pendingReview());
	const editor = $derived(globalState.getSubtitlesEditorState);
	const clip = $derived(
		pending.find((c) => c.id === globalState.shared.guidedReviewId && editor.editSubtitle === c)
	);
	const issues = $derived(clip ? reviewIssues(clip) : []);
	let choice = $state<{ id: number; issue: ReviewIssueCategory }>();
	const selected = $derived(
		choice && choice.id === clip?.id && issues.includes(choice.issue) ? choice.issue : issues[0]
	);
	const labels = $derived({
		coverage: $LL.editor.coverageIssues(),
		'low-confidence': $LL.editor.lowConfidence(),
		long: $LL.editor.tooLong(),
		'wbw-timestamps': $LL.editor.missingWbwTimestampsShort()
	});
	const preview = $derived(globalState.getVideoPreviewState);
	const timeline = $derived(globalState.getTimelineState);
	let loop = $state(false);
	let saving = $state(false);
	const verse = $derived(
		clip ? Quran.getVerse(editor.selectedSurah, editor.selectedVerse) : undefined
	);
	const changed = $derived(
		clip instanceof SubtitleClip &&
			(clip.surah !== editor.selectedSurah ||
				clip.verse !== editor.selectedVerse ||
				clip.startWordIndex !== editor.startWordIndex ||
				clip.endWordIndex !== editor.endWordIndex)
	);
	$effect(() => {
		if (!clip || !loop || !preview.isPlaying) return;
		if (timeline.cursorPosition >= clip.endTime || timeline.cursorPosition < clip.startTime) {
			timeline.cursorPosition = clip.startTime;
			timeline.movePreviewTo = clip.startTime;
		}
	});
	onDestroy(() => {
		globalState.shared.guidedReviewId = null;
	});
	/** Bascule l’écoute du seul passage affiché. @returns {void} */
	function toggleLoop() {
		if (!clip) return;
		loop = !preview.isPlaying || !loop;
		if (loop) {
			timeline.cursorPosition = clip.startTime;
			timeline.movePreviewTo = clip.startTime;
		}
		if (loop !== preview.isPlaying) preview.togglePlayPause();
	}
	/** Valide explicitement un passage ou confie la correction à la commande d’édition.
	 * @returns {Promise<void>} Fin de la validation.
	 */
	async function confirm() {
		const project = globalState.currentProject;
		const current = clip;
		if (!current || !project || saving || globalState.getRecitationTrack.locked) return;
		saving = true;
		try {
			if (changed) {
				await save();
				if (project !== globalState.currentProject || editor.editSubtitle === current) return;
			} else {
				const issue = selected;
				if (!issue) return;
				getProjectSession(project).history.track('verify subtitle', () =>
					acceptReviewIssue(current, issue)
				);
				if (isClipPendingVerification(current)) return;
			}
			startReview(current.startTime);
		} finally {
			saving = false;
		}
	}
</script>

{#if pending.length && !globalState.shared.wbwEdit.active}
	<div
		class="shrink-0 rounded-lg border border-yellow-500/30 bg-yellow-500/10 text-yellow-300 p-2 text-xs flex items-center gap-2 flex-wrap"
	>
		<strong>{$LL.editor.segmentsRemaining({ count: pending.length })}</strong>
		{#if clip}
			{#each issues as issue}
				<button
					type="button"
					class="rounded px-2 py-1"
					class:underline={issue === selected}
					aria-pressed={issue === selected}
					disabled={issues.length === 1 || saving || changed}
					onclick={() => {
						if (clip) choice = { id: clip.id, issue };
					}}
					>{labels[issue]}
					{#if issue === 'low-confidence' && clip.confidence != null && clip.confidence >= 0 && clip.confidence <= 0.75}{Math.round(
							clip.confidence * 100
						)}%{/if}
				</button>
			{/each}
			<button class="ms-auto" onclick={() => startReview(null)}>{copy.later()}</button>
			<div class="w-full truncate text-center text-lg text-primary" lang="ar" dir="rtl">
				{#if clip instanceof SubtitleClip}
					{#await verse then value}{value?.words
							.slice(editor.startWordIndex, editor.endWordIndex + 1)
							.map((w) => w.arabic)
							.join(' ') ?? ''}{/await}
				{:else}{clip.text}{/if}
			</div>
			<button
				aria-pressed={loop && preview.isPlaying}
				class="flex items-center gap-1"
				onclick={toggleLoop}
				><span class="material-icons">{loop && preview.isPlaying ? 'pause' : 'repeat'}</span
				>{copy.loop()}</button
			>
			<button class="ms-auto" disabled={saving} onclick={() => clip && startReview(clip.startTime)}
				>{copy.skip()}</button
			>
			<button
				class="btn-accent px-2 py-1 rounded"
				disabled={saving || globalState.getRecitationTrack.locked}
				onclick={confirm}
				>{!changed && (issues.length > 1 || selected === 'wbw-timestamps')
					? copy.acceptIssue({ issue: labels[selected] })
					: copy.confirm()}</button
			>
		{:else}<button class="ms-auto" onclick={() => startReview()}>{copy.resume()} →</button>{/if}
	</div>
{/if}
