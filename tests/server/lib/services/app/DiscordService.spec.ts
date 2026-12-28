import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { discordService } from '$lib/services/app/DiscordService';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('$lib/platform/capabilities', () => ({ capabilities: { discord: true } }));
vi.mock('$lib/runes/globalState.svelte', () => ({ globalState: {} }));

it('waits for Discord and can reconnect after a failed launch', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		vi.mocked(invoke).mockRejectedValueOnce('Discord unavailable');
		await discordService.updateActivity({});
		expect(invoke).toHaveBeenCalledTimes(1);
		await discordService.updateActivity({});
		expect(vi.mocked(invoke).mock.calls.map(([name]) => name)).toEqual([
			'init_discord_rpc',
			'init_discord_rpc',
			'update_discord_activity'
		]);
	} finally {
		log.mockRestore();
	}
});
