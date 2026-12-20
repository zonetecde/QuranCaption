import '../../../../../src/app.css';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import Home from '$lib/components/home/Home.svelte';
import ProjectExplorerSidebar from '$lib/components/home/ProjectExplorerSidebar.svelte';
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
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockReturnValue(new Promise(() => {}));
	vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockReturnValue(new Promise(() => {}));
	const project = new ProjectDetail('Local project', 'Reciter');
	globalState.settings.persistentUiState.homeResumeId = project.id;
	globalState.settings.persistentUiState.projectCardView = 'list';

	const { container, getByText } = render(Home);
	expect(container.querySelector('.library[aria-busy="true"] .skeleton-resume')).not.toBeNull();
	expect(container.querySelector('.cards.list .skeleton-block')).not.toBeNull();

	globalState.userProjectsDetails = [project];
	await expect.element(getByText('Local project', { exact: true })).toBeVisible();
	expect(container.querySelector('.skeleton-block')).toBeNull();
});

test.each([0, 1])('offers three actions on first launch and preselects mode %i', async (index) => {
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockResolvedValue([]);
	const { container } = render(Home);
	await vi.waitFor(() => expect(container.querySelectorAll('.welcome button')).toHaveLength(3));
	container.querySelectorAll<HTMLButtonElement>('.choices button')[index].click();
	await vi.waitFor(() =>
		expect(container.querySelectorAll('.panel .choice')[index]?.getAttribute('aria-pressed')).toBe(
			'true'
		)
	);
});

test('features only the last edited project and restores its card when collapsed', async () => {
	globalState.settings = new Settings();
	const last = new ProjectDetail('Editing', 'Reciter');
	const recent = new ProjectDetail('Starred', 'Reciter');
	recent.starred = true;
	globalState.userProjectsDetails = [recent, last];
	globalState.settings.persistentUiState.homeResumeId = last.id;
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	const { container } = render(Home);
	await vi.waitFor(() =>
		expect(container.querySelector('.featured h2')?.textContent).toBe('Editing')
	);
	expect(container.querySelectorAll('[data-project-card]')).toHaveLength(2);
	container.querySelector<HTMLButtonElement>('.fold')!.click();
	await vi.waitFor(() =>
		expect(container.querySelectorAll('.cards [data-project-card]')).toHaveLength(2)
	);
	expect(container.querySelector('.featured')).toBeNull();

	const content = container.querySelector<HTMLElement>('.content')!;
	const footer = content.querySelector('footer')!;
	container.style.height = '1200px';
	expect(content.clientHeight).toBe(1200);
	expect(footer.getBoundingClientRect().bottom).toBeCloseTo(
		content.getBoundingClientRect().bottom,
		0
	);
	container.style.height = '250px';
	expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(
		content.querySelector('.cards')!.getBoundingClientRect().bottom
	);
	expect(content.scrollHeight).toBeGreaterThan(content.clientHeight);
});

test('uses local portraits by project kind and keeps initials for custom names or unavailable images', async () => {
	const { container } = render(ProjectExplorerSidebar, {
		projects: [
			new ProjectDetail('Recitation', 'Mishary Alafasi'),
			new ProjectDetail('Talk', 'Omar Suleiman', undefined, undefined, null, null, 'speech'),
			new ProjectDetail('Custom', 'Omar Suleiman')
		],
		selection: { kind: 'all' },
		batches: 0,
		compact: false,
		activeDropNodeId: null,
		onSelectionChange: vi.fn(),
		collapse: vi.fn(),
		newBatch: vi.fn()
	});
	const images = container.querySelectorAll('.avatar img');
	expect(images).toHaveLength(2);
	expect(images[0].getAttribute('src')).toBe('/portraits.webp');
	expect(
		container
			.querySelector('[data-explorer-node="recitation:Omar Suleiman"] .avatar')
			?.textContent?.trim()
	).toBe('OS');
	images[0].dispatchEvent(new Event('error'));
	await vi.waitFor(() => expect(container.querySelectorAll('.avatar img')).toHaveLength(0));
	expect(
		container
			.querySelector('[data-explorer-node="recitation:Mishary Alafasi"] .avatar')
			?.textContent?.trim()
	).toBe('MA');
});
