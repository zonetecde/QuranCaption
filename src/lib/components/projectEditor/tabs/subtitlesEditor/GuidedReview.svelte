<script lang="ts">
	import { onDestroy } from 'svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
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
	const ui = $derived(globalState.settings!.persistentUiState);
	const loopEnabled = $derived(ui.guidedReviewLoop !== false);
	let loop = $state<{ id: number; started: boolean }>();
	let saving = $state(false);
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
		if (!clip || !loopEnabled) {
			if (!saving) loop = undefined;
			return;
		}
		if (clip.id !== loop?.id) return playPassage();
		// Le lecteur natif confirme le démarrage de façon asynchrone et s'arrête en fin de montage.
		if (preview.isPlaying) loop.started = true;
		if (!loop.started) return;
		if (timeline.cursorPosition >= clip.endTime || timeline.cursorPosition < clip.startTime) {
			playPassage();
		} else if (!preview.isPlaying) loop.started = false;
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
	/** Mémorise le choix de boucle pour les prochaines vérifications. @returns {void} */
	function toggleLoop() {
		ui.guidedReviewLoop = !loopEnabled;
		if (!ui.guidedReviewLoop && preview.isPlaying) preview.togglePlayPause();
		void Settings.save();
	}
	/** Valide explicitement un passage ou confie la correction à la commande d’édition.
	 * @returns {Promise<void>} Fin de la validation.
	 */
	export async function confirm() {
		const project = globalState.currentProject;
		const current = clip;
		if (saving || !project) return;
		if (!current || globalState.shared.wbwEdit.active) return save();
		if (globalState.getRecitationTrack.isLocked()) return;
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

{#if clip && !globalState.shared.wbwEdit.active}
	<div class="guided-review">
		<strong class="sr-only">{$LL.editor.segmentsRemaining({ count: pending.length })}</strong>
		{#each issues as issue (issue)}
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
		<button aria-pressed={loopEnabled} class="flex items-center gap-1" onclick={toggleLoop}
			><span class="material-icons">{loopEnabled ? 'pause' : 'repeat'}</span>{copy.loop()}</button
		>
		<button class="ms-auto" disabled={saving} onclick={() => clip && startReview(clip.startTime)}
			>{copy.skip()}</button
		>
		<button
			class="btn-accent px-2 py-1 rounded"
			disabled={saving || globalState.getRecitationTrack.isLocked()}
			onclick={confirm}
			>{!changed && issues.length > 1
				? copy.acceptIssue({ issue: labels[selected] })
				: copy.confirm()}</button
		>
	</div>
{/if}

<style>
	.guided-review {
		display: flex;
		align-items: center;
		width: 100%;
		gap: 6px;
		overflow-x: auto;
	}
	button {
		color: var(--text-secondary);
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 7px;
		min-height: 34px;
		cursor: pointer;
		white-space: nowrap;
		border-radius: 6px;
	}
	button:hover {
		background: var(--bg-accent);
	}
	button[aria-pressed='true'] {
		color: #ffbf59;
	}
	button.btn-accent {
		background: #62afff;
		color: #081526;
		font-weight: 600;
	}
	@media (width<64rem) {
		.guided-review {
			font-size: 12px;
			gap: 3px;
		}
		button {
			padding: 5px;
		}
		.guided-review button:disabled[aria-pressed] {
			display: none;
		}
	}
</style>
