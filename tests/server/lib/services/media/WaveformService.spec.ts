import { WaveformService } from '$lib/services/media/WaveformService.svelte';
import { invoke } from '@tauri-apps/api/core';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

beforeEach(() => {
	WaveformService.clearAllCache();
	vi.mocked(invoke).mockReset();
});

it('shares an extraction and keeps peaks when any caller requests caching', async () => {
	vi.mocked(invoke).mockResolvedValueOnce([0.5]);
	const first = WaveformService.getPeaks('a', false);
	const second = WaveformService.getPeaks('a');
	expect(await first).toBe(await second);
	expect(await WaveformService.getPeaks('a')).toBe(await first);
	expect(invoke).toHaveBeenCalledOnce();
});

it.each(['file', 'all'])('ignores obsolete extractions after invalidating %s', async (scope) => {
	vi.mocked(invoke).mockResolvedValueOnce([1]).mockResolvedValueOnce([2]);
	const first = WaveformService.getPeaks('a');
	if (scope === 'file') WaveformService.clearCache('a');
	else WaveformService.clearAllCache();
	const replacement = WaveformService.getPeaks('a');
	expect(await first).toEqual([1]);
	expect(await replacement).toEqual([2]);
	expect(WaveformService.cachedPeaks('a')).toEqual([2]);
	expect(invoke).toHaveBeenCalledTimes(2);
});

it('allows retry after failure and honors uncached requests', async () => {
	vi.mocked(invoke).mockRejectedValueOnce('error').mockResolvedValueOnce([1]);
	await expect(WaveformService.getPeaks('a')).rejects.toBe('error');
	expect(await WaveformService.getPeaks('a', false)).toEqual([1]);
	expect(WaveformService.cachedPeaks('a')).toBeUndefined();
});
