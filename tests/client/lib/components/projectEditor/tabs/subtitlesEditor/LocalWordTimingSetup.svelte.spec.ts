import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { chooseOption } from '../../../select';
import LocalAiSettings from '$lib/components/settings/LocalAiSettings.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { decodeProject } from '$lib/editor/session/projectFile';
import { globalState } from '$lib/runes/globalState.svelte';
import AnimationControls from '$lib/components/projectEditor/tabs/animations/AnimationControls.svelte';
import { effectScope } from '$lib/editor/styles/styleEffects';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import SubtitlesEditorSettings from '$lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesEditorSettings.svelte';
import type { LocalSegmentationStatus } from '$lib/services/segmentation/types';
import tutorial from '../../../../../../fixtures/projects/1774428451900961.json?raw';
import '../../../../../../../src/app.css';

const mock = vi.hoisted(() => ({
	invoke: vi.fn(),
	openUrl: vi.fn(),
	compute: vi.fn(),
	listeners: new Set<(event: { payload: LocalSegmentationStatus }) => void>()
}));
vi.mock('$lib/services/segmentation/review', async (load) => ({
	...(await load<typeof import('$lib/services/segmentation/review')>()),
	computeWbwTimestampsForClips: mock.compute
}));
vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	invoke: mock.invoke
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: mock.openUrl }));
vi.mock('@tauri-apps/api/event', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/event')>()),
	listen: async (_: string, handler: (event: { payload: LocalSegmentationStatus }) => void) => {
		mock.listeners.add(handler);
		return () => mock.listeners.delete(handler);
	}
}));

afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.settings = undefined;
	mock.invoke.mockReset();
	mock.openUrl.mockReset();
	mock.compute.mockReset();
	mock.listeners.clear();
	vi.restoreAllMocks();
});

it('saves independent engines for word timing and Madd Stretch', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	const settings = globalState.settings.autoSegmentationSettings;
	const save = vi.spyOn(Settings, 'save').mockResolvedValue();
	mock.invoke.mockResolvedValue({ state: 'ready' });
	const view = render(LocalAiSettings);
	await expect.poll(() => mock.invoke.mock.calls.length).toBe(2);
	await chooseOption(
		view.container.querySelector('[data-setting="wordTimingModel"] button'),
		'Tilawa'
	);
	expect(settings.wordTimingModel).toBe('Tilawa');
	expect(settings.maddModel).toBe('QuranReciteToText');
	await chooseOption(view.container.querySelector('[data-setting="maddModel"] button'), 'Tilawa');
	expect(settings.maddModel).toBe('Tilawa');
	expect(settings.localModel).toBe('QuranReciteToText');
	for (const repo of ['Iam-Muslim/QuranReciteToText', 'hussein12347/qrtt-rust']) {
		await view.getByRole('button', { name: repo }).click();
		expect(mock.openUrl).toHaveBeenLastCalledWith('https://github.com/' + repo);
	}
	await view.getByRole('button', { name: 'LICENSE' }).click();
	expect(mock.openUrl).toHaveBeenLastCalledWith(
		expect.stringMatching(/^https:\/\/github\.com\/hussein12347\/qrtt-rust\/blob\/[^/]+\/LICENSE$/)
	);
	expect(save).toHaveBeenCalledTimes(2);
});

it.each([true, false])(
	'computes only missing timings from Animations with model ready: %s',
	async (installed) => {
		loadLocale('en');
		setLocale('en');
		initializeClassRegistry();
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		globalState.settings = new Settings();
		const track = project.content.timeline.getRecitationTrack();
		const missing = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'Verse', [], true, true);
		const manual = missing.cloneWithTimes(1000, 2000);
		manual.wbwTimestampsManuallyEdited = true;
		track.clips = [missing, manual];
		let ready = installed;
		mock.compute.mockResolvedValue({ enriched: 1, total: 1 });
		mock.invoke.mockImplementation(async (command) => {
			if (command === 'recitation_engine_status') return { state: ready ? 'ready' : 'missing' };
			if (command === 'recitation_engine_word_alignment_available') return ready;
			if (command === 'prepare_recitation_engine') ready = true;
			return 1;
		});
		const view = render(AnimationControls, {
			scope: effectScope(project, 'arabic'),
			family: 11,
			animation: { variant: 0, sync: 'word' }
		});
		const action = view.getByRole('button', { name: 'Calculate missing word timings' });
		await action.click();
		const dialog = page.getByRole('dialog', { name: 'Local word timings' });
		if (!installed) {
			await dialog.getByRole('button', { name: 'Close', exact: true }).click();
			expect(mock.compute).not.toHaveBeenCalled();
			await action.click();
			await dialog.getByRole('button', { name: 'Download', exact: true }).click();
		}
		await expect.poll(() => mock.compute.mock.calls.length).toBe(1);
		expect(mock.compute).toHaveBeenCalledWith([missing], {
			localOnly: true,
			localModel: 'QuranReciteToText'
		});
		await expect.element(dialog).not.toBeInTheDocument();
	}
);

it('shows remaining model size in the mobile sheet and resumes an interrupted download', async () => {
	await page.viewport(390, 844);
	loadLocale('en');
	setLocale('en');
	initializeClassRegistry();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	let state: LocalSegmentationStatus = { state: 'missing' };
	let remaining = 92400000;
	let attempts = 0;
	let interrupted: (() => void) | undefined;

	/** Transmet le même état aux commandes et aux écouteurs Tauri simulés.
	 * @param {LocalSegmentationStatus} value État du moteur.
	 * @returns {void} Met à jour les panneaux montés.
	 */
	function publish(value: LocalSegmentationStatus): void {
		state = value;
		for (const listener of mock.listeners) listener({ payload: value });
	}

	mock.invoke.mockImplementation(async (command, args) => {
		switch (command) {
			case 'recitation_engine_status':
				return state;
			case 'recitation_engine_download_size':
				return remaining;
			case 'recitation_engine_word_alignment_available':
				return state.state === 'ready';
			case 'begin_segmentation_operation':
				return 2;
			case 'prepare_recitation_engine':
				if (++attempts === 1) {
					publish({ state: 'downloading', progress: 25 });
					return new Promise<void>((resolve) => (interrupted = resolve));
				}
				if (attempts === 3) throw new Error('offline');
				publish({ state: 'ready', letters: args.letters ?? true });
				return undefined;
			case 'cancel_segmentation_operation':
				if (interrupted) {
					remaining = 69300000;
					publish({ state: 'retry' });
					interrupted();
					interrupted = undefined;
				}
				return undefined;
		}
	});

	const view = render(SubtitlesEditorSettings, {
		target: document.body.appendChild(document.createElement('div')),
		props: {
			compact: false,
			tools: true,
			onDone: vi.fn(),
			segment: vi.fn(),
			intro: vi.fn(),
			guide: vi.fn()
		}
	});
	await expect.element(view.getByRole('button', { name: /Guided review/ })).toBeVisible();
	await expect.element(view.getByRole('button', { name: /Split by rules/ })).toBeVisible();
	await expect.element(view.getByRole('button', { name: /Split by meaning/ })).toBeVisible();
	await expect
		.element(view.getByRole('button', { name: 'Local word timings' }))
		.not.toBeInTheDocument();
	await view.getByRole('button', { name: /Word timings/ }).click();
	await view.getByRole('button', { name: 'Local word timings', exact: true }).click();
	const drawer = page.getByRole('dialog', { name: 'Local word timings' });
	await expect.element(drawer.getByText(/92.4/)).toBeVisible();
	const toggle = drawer.getByRole('checkbox', { name: 'Auto-time subtitles' });
	await expect.element(toggle).toBeChecked();
	const button = drawer.getByRole('button', { name: 'Download', exact: true });
	await expect.element(button).toHaveClass('btn-accent');
	for (const width of [390, 1280]) {
		await page.viewport(width, 844);
		const action = button.element();
		expect(action.clientWidth).toBeGreaterThanOrEqual(action.parentElement!.clientWidth - 3);
		expect(action.getBoundingClientRect().top).toBeGreaterThan(
			toggle.element().getBoundingClientRect().bottom
		);
	}
	await page.viewport(390, 844);
	await toggle.click();
	expect(globalState.settings.autoSegmentationSettings.autoTimeSubtitles).toBe(false);
	await button.click();
	await expect.element(drawer.getByRole('progressbar')).toHaveAttribute('value', '25');
	await drawer.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect.element(drawer.getByText(/69.3/)).toBeVisible();
	await drawer.getByRole('button', { name: /retry|try again/i }).click();
	await expect.element(drawer.getByText(/ready to use/i)).toBeVisible();
	expect(attempts).toBe(2);
	const upgrade = drawer.getByRole('button', { name: 'Update local aligner' });
	await expect.element(drawer.getByText('Local aligner up to date')).toBeVisible();
	await expect.element(upgrade).not.toBeInTheDocument();
	// Simule une installation classique détectée avant la mise à jour.
	publish({ state: 'ready', letters: false });
	await expect.element(upgrade).toBeVisible();
	expect(upgrade.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
	await upgrade.click();
	await expect.element(drawer.getByText(/Update failed/)).toBeVisible();
	await expect.element(upgrade).toBeVisible();
	await upgrade.click();
	await expect.element(drawer.getByText('Local aligner up to date')).toBeVisible();
	await expect.element(upgrade).not.toBeInTheDocument();
	await expect.element(drawer.getByRole('button', { name: 'Use classic' })).not.toBeInTheDocument();
	expect(mock.invoke).toHaveBeenCalledWith('prepare_recitation_engine', {
		operationId: 2,
		letters: true
	});
	expect(mock.invoke).toHaveBeenCalledWith('cancel_segmentation_operation', { operationId: 2 });
	await drawer.getByRole('button', { name: 'Close', exact: true }).click();
	await expect.element(drawer).not.toBeInTheDocument();
	await view.container.querySelector<HTMLButtonElement>('.back')!.click();
	await expect.element(view.getByRole('button', { name: /Word timings/ })).toBeVisible();
});
