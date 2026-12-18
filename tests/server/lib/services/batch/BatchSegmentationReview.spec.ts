import { describe, expect, it } from 'vitest';
import type { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import {
	classifyBatchSegmentationStatus,
	getBatchSegmentationReviewCounts
} from '$lib/services/batch/BatchSegmentationReview';

/**
 * Construit un projet minimal dont la piste de sous-titres contient les clips fournis.
 * @param {Partial<ClipWithTranslation>[]} clips Flags de revue à tester.
 * @returns {Project} Projet structurel minimal.
 */
function createProject(clips: Partial<ClipWithTranslation>[]): Project {
	return {
		content: {
			timeline: {
				getRecitationTrack: () => ({
					clips: clips.map((clip) => ({ type: 'Subtitle', ...clip }))
				})
			}
		}
	} as unknown as Project;
}

describe('Batch segmentation review classification', () => {
	it('automatically verifies projects without review flags', () => {
		const review = getBatchSegmentationReviewCounts(createProject([{}]));
		expect(review.pending).toBe(0);
		expect(classifyBatchSegmentationStatus('processing', review)).toBe('auto_verified');
	});

	it('counts a passage once but includes all of its outstanding issues', () => {
		expect(
			getBatchSegmentationReviewCounts(
				createProject([
					{
						needsReview: true,
						needsWbwTimestampReview: true,
						needsLongReview: true,
						needsCoverageReview: true
					}
				])
			)
		).toEqual({ total: 1, pending: 1, lowConfidence: 1, coverage: 1, long: 1, wbwTimestamps: 1 });
	});

	it('counts canonical pending categories', () => {
		const review = getBatchSegmentationReviewCounts(
			createProject([
				{ needsReview: true },
				{ needsCoverageReview: true },
				{ needsLongReview: true },
				{ needsWbwTimestampReview: true }
			])
		);
		expect(review).toEqual({
			total: 4,
			pending: 4,
			lowConfidence: 1,
			coverage: 1,
			long: 1,
			wbwTimestamps: 1
		});
		expect(classifyBatchSegmentationStatus('processing', review)).toBe('needs_review');
	});

	it('marks a previously reviewed project as manually verified once nothing is pending', () => {
		const verifiedFlags = getBatchSegmentationReviewCounts(
			createProject([{ needsReview: true, hasBeenVerified: true }])
		);
		const correctedFlags = getBatchSegmentationReviewCounts(createProject([{}]));
		expect(classifyBatchSegmentationStatus('needs_review', verifiedFlags)).toBe(
			'manually_verified'
		);
		expect(classifyBatchSegmentationStatus('needs_review', correctedFlags)).toBe(
			'manually_verified'
		);
		expect(classifyBatchSegmentationStatus('auto_verified', correctedFlags)).toBe('auto_verified');
	});

	it('keeps needs_review until low-confidence and missing-word segments are verified', () => {
		const stillPending = getBatchSegmentationReviewCounts(
			createProject([
				{ needsReview: true, hasBeenVerified: false },
				{ needsCoverageReview: true, hasBeenVerified: true }
			])
		);
		const allVerified = getBatchSegmentationReviewCounts(
			createProject([
				{ needsReview: true, hasBeenVerified: true },
				{ needsCoverageReview: true, hasBeenVerified: true }
			])
		);

		expect(classifyBatchSegmentationStatus('needs_review', stillPending)).toBe('needs_review');
		expect(classifyBatchSegmentationStatus('needs_review', allVerified)).toBe('manually_verified');
	});

	it('does not block manual verification on non-critical review categories', () => {
		const informationalFlags = getBatchSegmentationReviewCounts(
			createProject([{ needsLongReview: true }, { needsWbwTimestampReview: true }])
		);

		expect(informationalFlags.pending).toBe(2);
		expect(classifyBatchSegmentationStatus('needs_review', informationalFlags)).toBe(
			'manually_verified'
		);
	});
});
