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
		long: $LL.editor.tooLong()
	});
	const preview = $derived(globalState.getVideoPreviewState);
	const timeline = $derived(globalState.getTimelineState);
	let loop = $state<{ id: number; started: boolean }>();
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
		// Échap ou une sélection manuelle peuvent fermer l'édition sans passer par « Plus tard ».
		if (!clip && !saving && globalState.shared.guidedReviewId !== null) {
			globalState.shared.guidedReviewId = null;
			if (loop && preview.isPlaying) preview.togglePlayPause();
		}
		if (!loop) return;
		if (!clip || clip.id !== loop.id) {
			loop = undefined;
			return;
		}
		// Le lecteur natif confirme le démarrage de façon asynchrone et s'arrête en fin de montage.
		if (preview.isPlaying) loop.started = true;
		if (!loop.started) return;
		if (timeline.cursorPosition >= clip.endTime || timeline.cursorPosition < clip.startTime) {
			playPassage();
		} else if (!preview.isPlaying) loop = undefined;
	});
	onDestroy(() => {
		globalState.shared.guidedReviewId = null;
	});
	/** Relance le lecteur même si la position demandée est identique. @returns {void} */
	function playPassage() {
		if (!clip) return;
		loop = { id: clip.id, started: false };
		timeline.cursorPosition = clip.startTime;
		preview.playFrom(clip.startTime);
	}
	/** Bascule l’écoute du seul passage affiché. @returns {void} */
	function toggleLoop() {
		if (!loop) return playPassage();
		loop = undefined;
		if (preview.isPlaying) preview.togglePlayPause();
	}
	/** Valide explicitement un passage ou confie la correction à la commande d’édition.
	 * @returns {Promise<void>} Fin de la validation.
	 */
	export async function confirm() {
		const project = globalState.currentProject;
		const current = clip;
		if (saving || !project) return;
		if (!current || globalState.shared.wbwEdit.active) return save();
		if (globalState.getRecitationTrack.locked) return;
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
		class="guided-review shrink-0 rounded-t-lg border border-yellow-500/30 bg-yellow-500/10 text-yellow-300 p-2 text-xs flex items-center gap-2 flex-wrap"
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
			<button aria-pressed={!!loop} class="flex items-center gap-1" onclick={toggleLoop}
				><span class="material-icons">{loop ? 'pause' : 'repeat'}</span>{copy.loop()}</button
			>
			<button class="ms-auto" disabled={saving} onclick={() => clip && startReview(clip.startTime)}
				>{copy.skip()}</button
			>
			<button
				class="btn-accent px-2 py-1 rounded"
				disabled={saving || globalState.getRecitationTrack.locked}
				onclick={confirm}
				>{!changed && issues.length > 1
					? copy.acceptIssue({ issue: labels[selected] })
					: copy.confirm()}</button
			>
		{:else}<button class="ms-auto" onclick={() => startReview()}>{copy.resume()} →</button>{/if}
	</div>
{/if}
