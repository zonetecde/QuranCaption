import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import Home from '$lib/components/home/Home.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { BatchService } from '$lib/services/batch/BatchService';
import { VersionService } from '$lib/services/app/VersionService.svelte';

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	globalState.userProjectsDetails = [];
	globalState.settings = undefined;
});

test('shows local projects while updates and batches are still pending after a reload', async () => {
	globalState.settings = new Settings();
	globalState.settings.persistentUiState.hasSeenTour = true;
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockReturnValue(new Promise(() => {}));
	vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockImplementation(async () => {
		globalState.userProjectsDetails = [new ProjectDetail('Local project', 'Reciter')];
		return undefined;
	});

	const { container, getByText } = render(Home);
	await expect.element(getByText('Local project', { exact: true })).toBeVisible();
	expect(container.querySelector('.skeleton-block')).toBeNull();
});
