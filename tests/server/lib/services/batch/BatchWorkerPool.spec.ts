import { describe, expect, it, vi } from 'vitest';
import { runBatchWorkerPool } from '$lib/services/batch/BatchWorkerPool';

describe('runBatchWorkerPool', () => {
	it('attend les écritures en cours avant de signaler la défaillance d’un worker', async () => {
		let finish!: () => void;
		const writing = new Promise<void>((resolve) => (finish = resolve));
		const failed = vi.fn();
		const result = runBatchWorkerPool([1, 2], 2, async (id) => {
			if (id === 1) throw new Error('write failed');
			await writing;
		}).catch(failed);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(failed).not.toHaveBeenCalled();
		finish();
		await result;
		expect(failed).toHaveBeenCalledWith(new Error('write failed'));
	});

	it('borne la concurrence et conserve l’ordre de prise en charge', async () => {
		let active = 0;
		let maximumActive = 0;
		const started: number[] = [];
		const releases: Array<() => void> = [];

		const execution = runBatchWorkerPool([1, 2, 3], 2, async (item) => {
			started.push(item);
			active++;
			maximumActive = Math.max(maximumActive, active);
			await new Promise<void>((resolve) => releases.push(resolve));
			active--;
		});

		await vi.waitFor(() => expect(started).toEqual([1, 2]));
		releases.shift()?.();
		await vi.waitFor(() => expect(started).toEqual([1, 2, 3]));
		releases.splice(0).forEach((release) => release());
		await execution;

		expect(maximumActive).toBe(2);
	});
});
