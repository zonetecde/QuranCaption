<script lang="ts">
	import { tick } from 'svelte';
	import {
		hasClipReviewIssue,
		isClipPendingVerification
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import LL from '$lib/i18n/i18n-svelte';

	let { onPick }: { onPick?: () => void } = $props();
	const flagged = $derived(globalState.getSpeechClips.filter(hasClipReviewIssue));
	const pending = $derived(flagged.filter(isClipPendingVerification));
	const segmentsNeedingReview = $derived(pending.length);
	const initialLowConfidenceCount = $derived(flagged.length);
	const reviewedCount = $derived(initialLowConfidenceCount - segmentsNeedingReview);

	/** Rejoint le prochain segment signalé sans valider l'avertissement au passage. @returns {Promise<void>} */
	async function goToNextSegmentToReview(): Promise<void> {
		const project = globalState.currentProject;
		const timeline = globalState.getTimelineState;
		const next = pending.find((clip) => clip.startTime > timeline.cursorPosition) ?? pending[0];
		if (!next) return;
		timeline.cursorPosition = next.startTime;
		timeline.movePreviewTo = next.startTime;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
		onPick?.();
		await tick();
		if (
			project === globalState.currentProject &&
			timeline.cursorPosition === next.startTime &&
			globalState.getSpeechTrack.clips.includes(next)
		) {
			const target =
				document.querySelector<HTMLElement>('[data-transcript-id="' + next.id + '"]') ??
				document.querySelector<HTMLElement>('[data-segment-id="' + next.id + '"]');
			target?.focus({ preventScroll: true });
			target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			ProjectHistoryManager.ignore(() => {
				next.hasBeenVerified = false;
			});
		}
	}
</script>

{#if segmentsNeedingReview > 0}
	<h3 class="text-sm font-medium text-secondary mb-3">{$LL.editor.segmentsToReview()}</h3>

	<div class="bg-accent rounded-lg p-3 space-y-3">
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-1.5">
				<span class="material-icons text-yellow-400 text-sm">warning</span>
				<span class="text-xs text-secondary">{$LL.editor.segmentsToReview()}</span>
			</div>
			<span class="text-xs font-bold text-yellow-400">
				{$LL.editor.segmentsRemaining({ count: segmentsNeedingReview })}
			</span>
		</div>
		<div class="w-full bg-secondary rounded-full h-2 relative overflow-hidden">
			<div
				class="bg-gradient-to-r from-green-500 to-green-400 h-full rounded-full transition-all duration-500 ease-out"
				style="width: {initialLowConfidenceCount > 0
					? (reviewedCount / initialLowConfidenceCount) * 100
					: 0}%"
			></div>
		</div>
		<div class="flex items-center justify-between text-[10px] text-thirdly">
			<span>{$LL.editor.reviewedVerified({ count: reviewedCount })}</span>
			<span>{$LL.editor.totalFlagged({ count: initialLowConfidenceCount })}</span>
		</div>
		{#if segmentsNeedingReview > 0}
			<button
				class="w-full px-2 py-1.5 rounded-md bg-yellow-500/20 border border-yellow-500/40 text-yellow-400 text-xs font-medium flex items-center justify-center gap-1.5 hover:bg-yellow-500/30 transition cursor-pointer"
				type="button"
				onclick={goToNextSegmentToReview}
			>
				<span class="material-icons text-sm">skip_next</span>
				{$LL.editor.nextSegment()}
			</button>
		{/if}
	</div>
{/if}
