import ModalManager from '$lib/components/modals/ModalManager';
import Exporter from '$lib/services/export/Exporter';
import { open } from '@tauri-apps/plugin-dialog';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { tick } from 'svelte';
import { page } from 'vitest/browser';
import toast from 'svelte-5-french-toast';
import '../../../../../src/app.css';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, test, vi } from 'vitest';
import { Batch } from '$lib/classes/project/Batch';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import TitleBar from '$lib/components/shell/TitleBar.svelte';
import Home from '$lib/components/home/Home.svelte';
import ProjectExplorerSidebar from '$lib/components/home/ProjectExplorerSidebar.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import { BatchService } from '$lib/services/batch/BatchService';
import { VersionService } from '$lib/services/app/VersionService.svelte';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	globalState.uiState.searchQuery = '';
	globalState.userProjectsDetails = [];
	globalState.userBatchDetails = [];
	globalState.settings = undefined;
});

test('opens mobile project search on tap and clears it on close', async () => {
	await page.viewport(390, 844);
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	globalState.userProjectsDetails = [
		new ProjectDetail('Al-Fatiha', 'Mishary Alafasy'),
		new ProjectDetail('Maryam', 'Abdul Basit')
	];
	const { container } = render(TitleBar);
	const home = render(Home);
	const toggle = container.querySelector<HTMLButtonElement>('#library-search-toggle')!;
	expect(container.querySelector('#qc-find, .home-search')).toBeNull();
	toggle.click();
	await tick();
	const input = container.querySelector<HTMLInputElement>('.home-search input')!;
	expect(document.activeElement).toBe(input);
	expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
		toggle.getBoundingClientRect().bottom
	);
	input.value = 'Maryam';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.blur();
	await tick();
	expect(input.isConnected).toBe(true);
	expect(home.container.querySelectorAll('[data-project-card]')).toHaveLength(1);
	expect(home.container.querySelector('[data-project-card]')?.textContent).toContain('Maryam');
	toggle.click();
	await tick();
	expect(container.querySelector('.home-search')).toBeNull();
	expect(globalState.uiState.searchQuery).toBe('');
	expect(home.container.querySelectorAll('[data-project-card]')).toHaveLength(2);
});

test('finds the migration dialog without importing a project', async () => {
	await page.viewport(1440, 900);
	globalState.settings = new Settings();
	globalState.userProjectsDetails = [new ProjectDetail('Visible', 'Person')];
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	const { container } = render(Home);
	const { prepare, reveal, rank } = await import('$lib/components/shell/search/navigate');
	const { entries, index } = prepare('en', false, false);
	const [migration] = rank('recover old projects', entries, index);
	await reveal(migration);
	expect(container.querySelector('#dialog-heading')?.getAnimations().length).toBeGreaterThan(0);
	expect(globalState.userProjectsDetails).toHaveLength(1);
});

test('keeps project and people skeletons when batches arrive first', async () => {
	await page.viewport(1440, 900);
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

	globalState.userBatchDetails = [new Batch('Example').toDetail()];
	await tick();
	expect(container.querySelector('.cards.list .skeleton-block')).not.toBeNull();
	expect(container.querySelector('.library[aria-busy="true"] .rounded-full')).not.toBeNull();
	globalState.userProjectsDetails = [project];
	await expect.element(getByText('Local project', { exact: true })).toBeVisible();
	expect(container.querySelector('.skeleton-block')).toBeNull();
});

test('resizes the desktop explorer and restores its width from the collapsed rail', async () => {
	await page.viewport(1440, 900);
	globalState.settings = new Settings();
	globalState.userProjectsDetails = [new ProjectDetail('Visible', 'Person')];
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	const { container } = render(Home);
	const sidebar = container.querySelector('nav')!;
	const divider = container.querySelector('[role=separator]')!;
	const people = sidebar.querySelector('.people-list')!;
	expect(people.getBoundingClientRect().right).toBeCloseTo(sidebar.getBoundingClientRect().right);
	expect(getComputedStyle(people, '::-webkit-scrollbar').width).toBe('4px');
	expect(getComputedStyle(divider, '::before').insetInlineStart).toBe('0px');
	const width = sidebar.clientWidth + 40;
	divider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200 }));
	document.dispatchEvent(new PointerEvent('pointermove', { clientX: 240 }));
	document.dispatchEvent(new PointerEvent('pointerup'));
	await expect.poll(() => sidebar.clientWidth).toBe(width);
	expect(globalState.settings.persistentUiState.homeExplorerWidth).toBe(width);
	const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
	sidebar.dispatchEvent(event);
	await tick();
	expect(event.defaultPrevented).toBe(true);
	document.querySelector<HTMLButtonElement>('.context-menu [role=menuitem]')!.click();
	await tick();
	const rail = container.querySelector<HTMLButtonElement>('button.rail')!;
	expect(rail.clientWidth).toBeLessThanOrEqual(32);
	expect(container.querySelector('[role=separator]')).toBeNull();
	expect(globalState.settings.persistentUiState.homeExplorerVisible).toBe(false);
	rail.click();
	await expect.poll(() => container.querySelector('nav')?.clientWidth).toBe(width);
	await page.viewport(390, 844);
	await expect.poll(() => container.querySelector('nav.compact')).toBeTruthy();
	expect(container.querySelector('[role=separator], button.rail')).toBeNull();
	await page.viewport(1440, 900);
	await expect.poll(() => container.querySelector('nav')?.clientWidth).toBe(width);
});

test.each([0, 1])(
	'offers migration and the four existing actions on first launch and preselects mode %i',
	async (index) => {
		globalState.settings = new Settings();
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
		vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
		vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockResolvedValue([]);
		const { container } = render(Home);
		await vi.waitFor(() => expect(container.querySelectorAll('.welcome button')).toHaveLength(5));
		container.querySelectorAll<HTMLButtonElement>('.choices button')[index].click();
		await vi.waitFor(() =>
			expect(
				container.querySelectorAll('.panel .choice')[index]?.getAttribute('aria-pressed')
			).toBe('true')
		);
	}
);

test('opens the empty library and remembers the welcome dismissal on remount', async () => {
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockResolvedValue([]);
	const { container } = render(Home);
	await vi.waitFor(() => expect(container.querySelector('.welcome')).toBeTruthy());
	container.querySelector<HTMLButtonElement>('.welcome section > button:last-child')!.click();
	await tick();
	expect(container.querySelector('.heading .count')?.textContent).toBe('0');
	expect(globalState.settings.persistentUiState.homeWelcomeDismissed).toBe(true);
	cleanup();
	const next = render(Home);
	await vi.waitFor(() =>
		expect(next.container.querySelector('.heading .count')?.textContent).toBe('0')
	);
	expect(next.container.querySelector('.welcome, [data-project-card]')).toBeNull();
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
	expect(images[0].getAttribute('src')).toBe('/people/portraits.webp');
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

test.each([390, 1440])(
	'keeps the previous favorite visible after a failed write at %i px',
	async (width) => {
		await page.viewport(width, 850);
		globalState.settings = new Settings();
		const project = new ProjectDetail('Visible', 'Person');
		globalState.userProjectsDetails = [project];
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
		vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
		const write = vi
			.spyOn(ProjectService, 'updateLibrary')
			.mockRejectedValue(new Error('disk full'));
		const notify = vi.spyOn(toast, 'error').mockReturnValue('error');
		const { container } = render(Home);
		const star = container.querySelector<HTMLButtonElement>('button.star')!;
		star.click();
		await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('disk full'));
		expect(write).toHaveBeenCalledWith(project.id, 'toggleStar');
		expect(star.getAttribute('aria-pressed')).toBe('false');
		expect(globalState.userProjectsDetails[0].starred).toBe(false);
	}
);

test.each(['recitation', 'speech'] as const)(
	'drops a %s project onto another person without mutating its card before persistence',
	async (kind) => {
		await page.viewport(1440, 900);
		globalState.settings = new Settings();
		const source = new ProjectDetail('Start', 'First', undefined, undefined, null, null, kind);
		const target = new ProjectDetail('End', 'Second', undefined, undefined, null, null, kind);
		globalState.userProjectsDetails = [source, target];
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
		vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
		const write = vi.spyOn(ProjectService, 'updateLibrary').mockResolvedValue();
		const { container } = render(Home);
		const card = container.querySelector('[data-project-card="' + source.id + '"] .open')!;
		const person = container.querySelector('[data-explorer-node="' + kind + ':Second"]')!;
		vi.spyOn(document, 'elementFromPoint').mockReturnValue(person);
		expect(person).not.toBeNull();
		card.dispatchEvent(
			new PointerEvent('pointerdown', { pointerType: 'mouse', button: 0, bubbles: true })
		);
		window.dispatchEvent(new PointerEvent('pointermove', { clientX: 45 }));
		window.dispatchEvent(new PointerEvent('pointerup', { clientX: 45 }));
		expect(write).toHaveBeenCalledWith(source.id, { reciter: 'Second' });
		expect(source.reciter).toBe('First');
	}
);

test('imports .qc and .qc.zip packages including Android duplicate names from Home', async () => {
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	globalState.userProjectsDetails = [new ProjectDetail('Visible', 'Person')];
	vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	vi.spyOn(ProjectService, 'loadUserProjectsDetails').mockResolvedValue([]);
	vi.spyOn(AnalyticsService, 'trackProjectImported').mockImplementation(() => {});
	const packages = vi.spyOn(ProjectService, 'importProjectPackage').mockResolvedValue(undefined);
	const paths = ['a.qc', 'b.qc.zip', 'c.QC.ZIP', 'd.qc (1)', 'e.qc (2).zip', 'f.qc.zip (1)'];
	vi.mocked(open).mockResolvedValueOnce(paths);
	const { container } = render(Home);
	container.querySelector<HTMLButtonElement>('button.secondary[aria-label]')!.click();
	await expect.poll(() => packages.mock.calls.flat()).toEqual(paths);
});

test.each(['grid', 'list'] as const)(
	'acts only on Ctrl-selected projects in %s view',
	async (view) => {
		globalState.settings = new Settings();
		globalState.settings.persistentUiState.projectCardView = view;
		const projects = ['One', 'Two', 'Three'].map((name) => new ProjectDetail(name, 'Person'));
		projects[0].starred = true;
		globalState.userProjectsDetails = projects;
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		vi.spyOn(VersionService, 'init').mockReturnValue(new Promise(() => {}));
		vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
		const star = vi.spyOn(ProjectService, 'updateLibrary').mockResolvedValue(undefined);
		const confirm = vi
			.spyOn(ModalManager, 'confirmModal')
			.mockResolvedValueOnce(false)
			.mockResolvedValue(true);
		const remove = vi.spyOn(ProjectService, 'deleteMany').mockResolvedValue(undefined);
		const load = vi
			.spyOn(ProjectService, 'load')
			.mockResolvedValue({} as Awaited<ReturnType<typeof ProjectService.load>>);
		const save = vi.spyOn(Exporter, 'exportProjectData').mockResolvedValue(undefined);
		const { container } = render(Home);
		const cards = projects
			.slice(0, 2)
			.map(
				(p) =>
					container.querySelector<HTMLButtonElement>('[data-project-card="' + p.id + '"] .open')!
			);
		for (const action of [0, 1, 2, 2]) {
			for (const card of cards) {
				if (card.getAttribute('aria-pressed') !== 'true')
					card.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
			}
			await tick();
			expect(container.querySelectorAll('.open[aria-pressed=true]')).toHaveLength(2);
			cards[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
			await tick();
			const items = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
			expect(items).toHaveLength(3);
			items[action].click();
			await tick();
			if (confirm.mock.calls.length === 1) expect(remove).not.toHaveBeenCalled();
		}
		expect(star).toHaveBeenCalledExactlyOnceWith(projects[1].id, 'toggleStar');
		expect(save).toHaveBeenCalledTimes(2);
		expect(load).not.toHaveBeenCalledWith(projects[2].id);
		expect(confirm).toHaveBeenCalledTimes(2);
		expect(remove).toHaveBeenCalledExactlyOnceWith(
			expect.arrayContaining(projects.slice(0, 2).map((p) => p.id))
		);
		expect(remove.mock.calls[0][0]).toHaveLength(2);
	}
);
