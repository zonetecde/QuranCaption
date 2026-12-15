import { expect, test, vi } from 'vitest';
import { deriveSelectionState } from '$lib/components/projectEditor/tabs/subtitlesEditor/modal/autoSegmentation/helpers/persist';
import { getPreferredSegmentationMode } from '$lib/services/segmentation/audio';
import { runAutoSegmentationForProject } from '$lib/services/segmentation/run-segmentation';
import Settings from '$lib/classes/settings/Settings.svelte';
import { invoke } from '@tauri-apps/api/core';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

vi.mock('$lib/platform/capabilities', () => ({
	isAndroid: true,
	desktopShortcuts: false,
	capabilities: { localSegmentation: false, fileDrop: false }
}));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));

test('Android offers cloud with the existing riwayah and never probes or runs a local engine', async () => {
	loadLocale('en');
	setLocale('en');
	const settings = new Settings().autoSegmentationSettings;
	settings.mode = 'local';
	settings.localAsrMode = 'quran_word_timing';
	settings.riwayah = 'warsh';
	expect(deriveSelectionState(settings)).toMatchObject({
		aiVersion: 'multi_v2',
		runtime: 'cloud',
		mode: 'api',
		riwayah: 'warsh'
	});
	expect(settings.mode).toBe('local');
	expect(await getPreferredSegmentationMode()).toBe('api');
	expect(await runAutoSegmentationForProject({} as never, {}, 'local')).toMatchObject({
		status: 'failed'
	});
	expect(invoke).not.toHaveBeenCalled();
});
