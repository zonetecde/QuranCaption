import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import NewUpdateModal from '$lib/components/home/modals/NewUpdateModal.svelte';

const service = vi.hoisted(() => {
	const old = { id: 'QC-4.0.1', version: '4.0.1', title: 'Old notes' };
	const offered = { id: 'QC-4.0.5', version: '4.0.5', title: 'Current offer' };
	return {
		latestUpdate: offered,
		history: [old, offered],
		checkState: 'ready',
		updateState: 'idle',
		checkForUpdates: async () => ({ history: [old, offered], update: offered }),
		track: vi.fn(),
		startUpdate: vi.fn()
	};
});
vi.mock('$lib/services/app/VersionService.svelte', () => ({ VersionService: service }));
vi.mock('$lib/platform/capabilities', async (original) => ({
	...(await original<typeof import('$lib/platform/capabilities')>()),
	isAndroid: false
}));
afterEach(() => cleanup());

test('opens the actual offer and keeps installation pinned while browsing older notes', async () => {
	render(NewUpdateModal, { mode: 'check', resolve: vi.fn() });
	await vi.waitFor(() => expect(document.querySelector('h3')?.textContent).toBe('Current offer'));
	expect(service.track).toHaveBeenCalledWith('notes_opened', service.latestUpdate);
	document.querySelector<HTMLButtonElement>('nav button')!.click();
	await vi.waitFor(() => expect(document.querySelector('h3')?.textContent).toBe('Old notes'));
	const action = document.querySelector<HTMLButtonElement>('.btn-accent')!;
	expect(action.textContent).toContain('4.0.5');
	action.click();
	expect(service.startUpdate).toHaveBeenCalledWith(service.latestUpdate);
	expect(service.track).toHaveBeenLastCalledWith('notes_opened', service.history[0]);
});
