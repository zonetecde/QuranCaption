import type {
	BatchSegmentationReviewCounts,
	BatchSegmentationStatus
} from '$lib/classes/project/Batch';
import type { Project } from '$lib/classes/project/Project';
import {
	type ClipWithTranslation,
	hasClipReviewIssue,
	isClipPendingVerification
} from '$lib/classes/timeline/clips/Clip.svelte';

/**
 * Calcule les compteurs de revue depuis les vrais clips du projet.
 * @param {Project} project Projet chargé à inspecter.
 * @returns {BatchSegmentationReviewCounts} Compteurs canoniques de revue.
 */
export function getBatchSegmentationReviewCounts(project: Project): BatchSegmentationReviewCounts {
	const clips =
		project.kind === 'speech'
			? (project.content.timeline.getSubtitleTrack().clips as ClipWithTranslation[])
			: (project.content.timeline
					.getRecitationTrack()
					.clips.filter(
						(clip) => clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle'
					) as ClipWithTranslation[]);
	const review: BatchSegmentationReviewCounts = {
		total: 0,
		pending: 0,
		lowConfidence: 0,
		coverage: 0,
		long: 0
	};
	for (const clip of clips) {
		if (
			project.kind === 'speech' &&
			!clip.hasBeenVerified &&
			Reflect.get(clip, 'parts')?.some((part: { type: string }) => part.type !== 'text')
		) {
			review.pending++;
			review.total++;
			review.coverage++;
			continue;
		}
		if (hasClipReviewIssue(clip)) review.total += 1;
		if (!isClipPendingVerification(clip)) continue;
		review.pending += 1;
		if (clip.needsCoverageReview) review.coverage++;
		if (clip.needsReview) review.lowConfidence++;
		if (clip.needsLongReview) review.long++;
	}
	return review;
}

/**
 * Détermine le statut persistant après segmentation ou réconciliation.
 * @param {BatchSegmentationStatus} previousStatus Statut avant le calcul.
 * @param {BatchSegmentationReviewCounts} review Compteurs actuels.
 * @returns {BatchSegmentationStatus} Statut vérifié résultant.
 */
export function classifyBatchSegmentationStatus(
	previousStatus: BatchSegmentationStatus,
	review: BatchSegmentationReviewCounts
): BatchSegmentationStatus {
	if (previousStatus === 'needs_review' || previousStatus === 'manually_verified') {
		if (review.lowConfidence > 0 || review.coverage > 0) return 'needs_review';
		return 'manually_verified';
	}
	if (review.pending > 0) return 'needs_review';
	return 'auto_verified';
}
