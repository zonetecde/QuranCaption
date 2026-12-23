import { invokeSegmentation } from '$lib/services/segmentation/operation';
import { it, expect, vi } from 'vitest';
import { invalidTimings } from '$lib/services/segmentation/quality';
import { enrichSegmentationResponseWithWordTimestamps } from '$lib/services/segmentation/enrichment';
import { invoke } from '@tauri-apps/api/core';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const words = [1, 2, 3].map((i) => ({ location: '1:1:' + i, start: i - 1, end: i, word: 'test' }));
const sample = {
	segment: 1,
	time_from: 4,
	time_to: 7,
	ref_from: '1:1:1',
	ref_to: '1:1:3',
	confidence: 0.99,
	has_missing_words: false,
	words
};
it('checks internal gaps, repeated references and relative boundaries despite a high average', () => {
	expect(invalidTimings(sample)).toBe(false);
	for (const replacement of [
		[words[0], words[2]],
		[words[0], words[0], words[2]],
		...[NaN, 4, 0].map((end) => [words[0], { ...words[1], end }, words[2]])
	])
		expect(invalidTimings({ ...sample, words: replacement })).toBe(true);
});
it('matches reordered session results to each occurrence and never retries a failed session by upload', async () => {
	const segments = [
		{ ...sample, words: [] },
		{ ...sample, time_from: 10, time_to: 13, words: [] }
	];
	const response = { audio_id: 'test', segments };
	vi.mocked(invoke)
		.mockResolvedValueOnce({
			segments: [
				{ segment: 2, words },
				{ segment: 1, words: [{ ...words[0], start: 0.1 }, ...words.slice(1)] }
			]
		})
		.mockRejectedValueOnce('404 session_not_found');
	const result = await enrichSegmentationResponseWithWordTimestamps(response);
	expect(result.segments?.map((s) => s.words?.[0]?.start)).toEqual([0.1, 0]);
	expect((await enrichSegmentationResponseWithWordTimestamps(response)).warning).toContain('404');
	expect(vi.mocked(invoke).mock.calls.map((c) => c[0])).toEqual([
		'get_segmentation_mfa_timestamps_session',
		'get_segmentation_mfa_timestamps_session'
	]);
});

it('cancels the reserved native operation once, waits for cleanup and permits immediate reuse', async () => {
	const controller = new AbortController();
	const ipc = vi.mocked(invoke);
	ipc
		.mockReset()
		.mockResolvedValueOnce(12)
		.mockImplementationOnce(async () => {
			controller.abort();
			return {};
		})
		.mockResolvedValueOnce(undefined);
	await expect(
		invokeSegmentation('segment_quran_audio_local', controller.signal)
	).rejects.toMatchObject({ name: 'AbortError' });
	expect(ipc.mock.calls).toEqual([
		['begin_segmentation_operation'],
		['segment_quran_audio_local', { operationId: 12 }],
		['cancel_segmentation_operation', { operationId: 12 }]
	]);
	ipc.mockResolvedValueOnce(13).mockResolvedValueOnce('ok').mockResolvedValueOnce(undefined);
	await expect(
		invokeSegmentation('segment_quran_audio', new AbortController().signal)
	).resolves.toBe('ok');
	expect(ipc).toHaveBeenLastCalledWith('cancel_segmentation_operation', { operationId: 13 });
});
it('does not send the mix when cancelled during registration', async () => {
	const controller = new AbortController();
	const ipc = vi.mocked(invoke);
	ipc
		.mockReset()
		.mockImplementationOnce(async () => {
			controller.abort();
			return 5;
		})
		.mockResolvedValueOnce(undefined);
	await expect(invokeSegmentation('segment_quran_audio', controller.signal)).rejects.toMatchObject({
		name: 'AbortError'
	});
	expect(ipc.mock.calls).toEqual([
		['begin_segmentation_operation'],
		['cancel_segmentation_operation', { operationId: 5 }]
	]);
});
