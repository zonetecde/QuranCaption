import { chooseOption, openOptions } from '../../../select';
import 'material-icons/iconfont/material-icons.css';
import '../../../../../../../src/app.css';
import { page } from 'vitest/browser';
import { render, cleanup } from 'vitest-browser-svelte';
import { test, vi, expect, afterEach } from 'vitest';
import { mockIPC, clearMocks } from '@tauri-apps/api/mocks';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { VideoStyle } from '$lib/classes/styles';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { ToolTask } from '$lib/components/modals/background.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { ProjectService } from '$lib/services/project/ProjectService';
import AutoSegmentationModal from '$lib/components/projectEditor/tabs/subtitlesEditor/modal/AutoSegmentationModal.svelte';
import {
	seedSubtitlesEditorQuranFixture,
	setupSubtitlesEditorProjectFixture,
	resetSubtitlesEditorProjectFixture
} from '../../../../../fixtures/subtitlesEditor/projectFixture';
vi.mock('$lib/services/segmentation/audio', () => ({
	getAutoSegmentationAudioClips: () => [{ startMs: 0, endMs: 42000 }],
	getAutoSegmentationAudioInfo: () => ({ clipCount: 1 }),
	getAutoSegmentationAudioDurationS: () => 0,
	recitationPlan: () => ({ audios: [{ end: 42 }] })
}));
afterEach(async () => {
	await cleanup();
	await Promise.resolve();
	clearMocks();
	resetSubtitlesEditorProjectFixture();
});

test('checks the selected engine before starting a local segmentation', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({});
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	mockIPC(
		(cmd) => {
			if (cmd === 'recitation_engine_status') return { state: 'ready' };
			if (cmd === 'tilawa_status') return { state: 'missing' };
			return 0;
		},
		{ shouldMockEvents: true }
	);
	const view = render(AutoSegmentationModal, { close: vi.fn() });
	await view.getByRole('button', { name: /On device/ }).click();
	const start = view.getByRole('button', { name: 'Detect verses' });
	await expect.element(start).toBeEnabled();
	const select = view.getByRole('button', { name: /AI model/ }).element();
	await chooseOption(select, 'Tilawa');
	await expect.element(start).toBeDisabled();
	await expect.element(view.getByRole('button', { name: 'Download' })).toBeVisible();
	await chooseOption(select, 'QuranReciteToText');
	await expect.element(start).toBeEnabled();
});

test('cancels a queued segmentation from its dialog before the earlier one finishes', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({});
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	globalState.settings!.autoSegmentationSettings.mode = 'api';
	mockIPC(() => ({ configured: false, valid: false }), { shouldMockEvents: true });

	const earlier = new ToolTask();
	await earlier.nativeSlot();
	const target = document.body.appendChild(document.createElement('div'));
	const queued = new ToolTask(target);
	const close = vi.fn();
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	try {
		const view = render(AutoSegmentationModal, {
			props: { close },
			target,
			context: new Map([[ToolTask, queued]])
		});
		await view.getByRole('button', { name: 'Detect verses' }).click();
		await expect.poll(() => queued.queued).toBe(true);
		await view.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect.poll(() => queued.active).toBe(false);
		expect(close).toHaveBeenCalledOnce();
	} finally {
		await earlier.finish();
		await expect.poll(() => queued.active).toBe(false);
		save.mockRestore();
		target.remove();
	}
});

test('summarizes discarded timings and rejected verses before applying a partial result', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({ clips: [] });
	seedSubtitlesEditorQuranFixture();
	initializeClassRegistry();
	const timeline = globalState.currentProject!.content.timeline;
	timeline.tracks.push(new AssetTrack(TrackType.Audio));
	globalState.currentProject = new Project(
		new ProjectDetail('Test', ''),
		new ProjectContent(timeline)
	);
	globalState.settings!.autoSegmentationSettings.mode = 'api';
	const segment = {
		time_from: 1,
		time_to: 3,
		ref_from: '1:2:1',
		ref_to: '1:2:2',
		words: [{ location: '1:2:3', start: 0, end: 1 }]
	};
	mockIPC(
		(cmd) => {
			if (cmd === 'segment_quran_audio')
				return {
					segments: [
						segment,
						{ ...segment, time_from: 4, time_to: 6, ref_to: '1:200:1' },
						{ time_from: 7, time_to: 9, error: 'No match' }
					]
				};
			return { configured: false, valid: false };
		},
		{ shouldMockEvents: true }
	);
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	const diagnose = vi.spyOn(AnalyticsService, 'diagnose').mockImplementation(() => {});
	const finish = vi.spyOn(AnalyticsService, 'trackSegmentationUsage').mockImplementation(() => {});
	try {
		const view = render(AutoSegmentationModal, { close: vi.fn() });
		await view.getByRole('button', { name: 'Detect verses' }).click();
		await expect
			.element(view.getByText(/1 subtitle is missing word-by-word timestamps/))
			.toBeVisible();
		await expect.element(view.getByText(/Invalid Quran reference.*1:200:1/)).toBeVisible();
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);
		await view.getByRole('button', { name: /^Apply( and close)?$/i }).click();
		await expect.poll(() => finish.mock.calls[0]?.[1]).toBe('partial');
		expect(finish.mock.calls[0][2]).toMatchObject({
			completed_count: 1,
			failed_count: 2,
			diagnostic_step: 'response',
			diagnostic_code: 'segment_error',
			provider: 'hugging_face'
		});
		expect(diagnose).toHaveBeenCalledWith(
			'segmentation',
			'response',
			undefined,
			expect.objectContaining({ code: 'segment_error', provider: 'hugging_face' })
		);
		expect(globalState.getSubtitleTrack.clips).toHaveLength(1);
		for (const code of ['invalid_word_reference', 'invalid_segment_reference']) {
			expect(diagnose).toHaveBeenCalledWith(
				'segmentation',
				'apply',
				undefined,
				expect.objectContaining({ code, outcome: 'partial', mode: 'cloud' })
			);
		}
	} finally {
		diagnose.mockRestore();
		finish.mockRestore();
		save.mockRestore();
	}
});

test('separates invalid JSON from applying a valid import and opening review', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({ clips: [] });
	seedSubtitlesEditorQuranFixture();
	initializeClassRegistry();
	const timeline = globalState.currentProject!.content.timeline;
	timeline.tracks.push(new AssetTrack(TrackType.Audio));
	globalState.currentProject = new Project(
		new ProjectDetail('Import', ''),
		new ProjectContent(timeline)
	);
	globalState.settings!.autoSegmentationSettings.mode = 'api';
	mockIPC(() => ({ configured: false, valid: false }), { shouldMockEvents: true });
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	const finish = vi.spyOn(AnalyticsService, 'trackSegmentationUsage').mockImplementation(() => {});
	try {
		const view = render(AutoSegmentationModal, { close: vi.fn() });
		await view.getByRole('button', { name: 'Import Hugging Face JSON' }).click();
		const input = view.getByRole('textbox');
		await input.fill('{"segments":');
		await view.getByRole('button', { name: 'Preview subtitles' }).click();
		await expect
			.poll(() => finish.mock.calls[0]?.[2])
			.toMatchObject({
				diagnostic_step: 'import',
				diagnostic_code: 'syntax_error'
			});
		expect(globalState.getSubtitleTrack.clips).toHaveLength(0);
		await input.fill(
			JSON.stringify([
				{
					time_from: 1,
					time_to: 3,
					ref_from: '1:2:1',
					ref_to: '1:2:2',
					confidence: 0.5
				}
			])
		);
		await view.getByRole('button', { name: 'Preview subtitles' }).click();
		await view.getByRole('button', { name: 'Apply and review' }).click();
		await expect.poll(() => finish.mock.calls[1]?.[1]).toBe('completed');
		expect(finish.mock.calls[1][2]).toMatchObject({
			completed_count: 1,
			failed_count: 0,
			needs_review_count: 1
		});
	} finally {
		save.mockRestore();
		finish.mockRestore();
	}
});

test('offers a compatible local setup and keeps cloud retries explicit', async () => {
	loadLocale('fr');
	setLocale('fr');
	setupSubtitlesEditorProjectFixture({ clips: [] });
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	globalState.settings!.autoSegmentationSettings.mode = 'api';
	const requests: string[] = [];
	mockIPC(
		(cmd) => {
			if (cmd === 'segment_quran_audio' || cmd === 'segment_quran_audio_local') {
				requests.push(cmd);
				throw 'alignment request (502 Bad Gateway): {"message":"Service unavailable hf_secret"}';
			}
			if (cmd === 'recitation_engine_status') return { state: 'ready' };
			return { configured: false, valid: false };
		},
		{ shouldMockEvents: true }
	);
	const finish = vi.spyOn(AnalyticsService, 'trackSegmentationUsage').mockImplementation(() => {});
	try {
		const view = render(AutoSegmentationModal, { close: vi.fn() });
		await view.getByRole('button', { name: 'Détecter les versets' }).click();
		await expect.element(view.getByRole('alert')).toHaveTextContent('temporairement indisponible');
		const local = view.getByRole('button', { name: /Essayer sur cet appareil/ });
		await expect.element(local).toBeVisible();
		await expect
			.poll(() => finish.mock.calls[0]?.[2])
			.toMatchObject({
				provider: 'hugging_face',
				diagnostic_code: 'service_unavailable',
				http_status: 502
			});
		await view.getByText('Détails techniques', { exact: false }).click();
		await expect.element(view.getByText(/Service unavailable \[redacted\]/)).toBeVisible();
		expect(document.body.textContent).not.toContain('hf_secret');
		await view.getByRole('button', { name: 'Réessayer' }).click();
		await local.click();
		await expect.element(view.getByText('Prêt à l’emploi')).toBeVisible();
		expect(requests).toEqual(['segment_quran_audio', 'segment_quran_audio']);
		await expect.element(view.getByRole('alert')).not.toBeInTheDocument();
	} finally {
		finish.mockRestore();
	}
});

test('keeps the selected reading after a cloud failure and never offers Hafs for Warsh', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({ clips: [] });
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	globalState.settings!.autoSegmentationSettings.mode = 'api';
	mockIPC(
		(cmd) => {
			if (cmd === 'segment_quran_audio') throw 'alignment request (429 Too Many Requests)';
			if (cmd === 'recitation_engine_status') return { state: 'ready' };
			return { configured: false, valid: false };
		},
		{ shouldMockEvents: true }
	);
	const view = render(AutoSegmentationModal, { close: vi.fn() });
	const reading = view.getByRole('button', { name: 'Reading' });
	await chooseOption(reading.element(), 'warsh');
	await view.getByRole('button', { name: 'Detect verses' }).click();
	await expect.element(view.getByRole('alert')).toHaveTextContent('Cloud usage limit reached');
	await expect
		.element(view.getByRole('button', { name: /Try on this device/ }))
		.not.toBeInTheDocument();
	await view.getByRole('button', { name: 'Back' }).click();
	await expect.element(reading).toHaveAttribute('value', 'warsh');
});

test('defaults to all tracks and keeps account actions optional and cloud-only', async () => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({});
	const project = globalState.currentProject!;
	project.content.videoStyle = new VideoStyle();
	project.content.timeline.tracks.push(
		new AssetTrack(TrackType.Audio),
		new AssetTrack(TrackType.Audio)
	);
	const calls: string[] = [];
	const links: string[] = [];
	mockIPC(
		(cmd, args) => {
			if (cmd === 'plugin:opener|open_url') links.push((args as { url: string }).url);
			calls.push(cmd);
			if (cmd === 'recitation_engine_status') return { state: 'ready' };
			if (cmd === 'hugging_face_account_status')
				return { configured: true, valid: true, username: 'test-user' };
			if (cmd === 'hugging_face_account_connect')
				return { configured: true, valid: true, username: 'connected' };
			return 1;
		},
		{ shouldMockEvents: true }
	);
	const view = render(AutoSegmentationModal, { close: vi.fn() });
	await expect.element(view.getByText('@test-user')).toBeVisible();
	const application = view.getByRole('button', { name: 'Existing subtitles' });
	await expect.element(application).toHaveAttribute('value', 'replace');
	const select = view
		.getByRole('button', { name: 'All Audio Tracks' })
		.element() as HTMLButtonElement;
	expect(select.value).toBe('');
	expect(await openOptions(select)).toHaveLength(3);
	select.click();
	await view.getByRole('button', { name: 'Disconnect' }).click();
	await view.getByRole('button', { name: 'Connect', exact: true }).click();
	await view.getByPlaceholder('hf_...').fill('hf_test');
	await view.getByRole('button', { name: 'Add token' }).last().click();
	await expect.element(view.getByText('@connected')).toBeVisible();
	const reading = view.getByRole('button', { name: 'Reading' });
	expect(
		(await openOptions(reading.element())).map((option) => option.textContent?.trim())
	).toEqual(['Hafs', 'Warsh', 'Qaloon', 'Shouba']);
	await reading.click();
	await view.getByRole('button', { name: 'qud.dev' }).click();
	await view.getByRole('button', { name: 'Leave feedback' }).click();
	expect(links).toEqual([
		'https://qud.dev',
		'https://huggingface.co/spaces/QUD-Technologies/quranic-universal-aligner/discussions'
	]);
	const jsonImport = view.getByRole('button', { name: 'Import Hugging Face JSON' });
	await expect.element(jsonImport).toBeVisible();
	await chooseOption(reading.element(), 'warsh');
	await view.getByRole('button', { name: /On device/ }).click();
	await expect.element(application).toHaveAttribute('value', 'replace');
	await expect.element(reading).not.toBeInTheDocument();
	await expect.element(jsonImport).not.toBeInTheDocument();
	await view.getByRole('button', { name: 'Show advanced options' }).click();
	await view.getByRole('spinbutton', { name: 'Start earlier (ms)' }).fill('125');
	await view.getByRole('spinbutton', { name: 'End later (ms)' }).fill('250');
	const split = view.getByRole('checkbox', { name: 'Maximum words per subtitle' });
	await split.click();
	const limit = view.getByRole('spinbutton', { name: 'Maximum words per subtitle' });
	await limit.fill('0');
	await expect.element(view.getByRole('button', { name: 'Detect verses' })).toBeDisabled();
	await limit.fill('4');
	await view.getByRole('checkbox', { name: 'Respect stop signs' }).click();
	await chooseOption(application.element(), 'align');
	await expect.element(split).not.toBeInTheDocument();
	await expect
		.element(view.getByRole('spinbutton', { name: 'Start earlier (ms)' }))
		.toHaveValue(125);
	await chooseOption(application.element(), 'replace');
	await view.getByRole('button', { name: 'Iam-Muslim/QuranReciteToText' }).click();
	expect(links.at(-1)).toBe('https://github.com/Iam-Muslim/QuranReciteToText');
	await view.getByRole('button', { name: /hussein12347\/qrtt-rust/ }).click();
	expect(links.at(-1)).toBe('https://github.com/hussein12347/qrtt-rust');
	await expect.element(view.getByRole('button', { name: 'Detect verses' })).toBeEnabled();
	await expect.element(view.getByText('@connected')).not.toBeInTheDocument();
	expect(calls.filter((c) => c.startsWith('hugging_face_'))).toEqual([
		'hugging_face_account_status',
		'hugging_face_account_disconnect',
		'hugging_face_account_connect'
	]);
});

test.each([
	[1280, 900],
	[360, 760]
])('offers compact segmentation controls at %i × %i', async (width, height) => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({});
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	mockIPC(() => ({ configured: false, valid: false }), { shouldMockEvents: true });
	try {
		await page.viewport(width, height);
		const view = render(AutoSegmentationModal, { close: vi.fn() });
		const show = view.getByRole('button', { name: 'Show advanced options' });
		const info = view.getByRole('button', { name: /Optional. Connect your free account/ });
		const options = view.getByRole('group', { name: 'Advanced options' });
		await expect.element(options).not.toBeInTheDocument();
		await expect
			.element(view.getByRole('heading', { name: 'Detect Quran verses with AI' }))
			.toBeVisible();
		await expect
			.element(view.getByText('Your audio is sent to QUD via Hugging Face.'))
			.toBeVisible();
		await expect.element(view.getByText('Your audio stays on this device.')).toBeVisible();
		await expect.element(view.getByRole('tooltip')).not.toBeInTheDocument();
		if (width > 640) await info.hover();
		else await info.click();
		await expect.element(view.getByRole('tooltip')).toBeVisible();
		await show.click();
		await view.getByRole('checkbox', { name: 'Maximum words per subtitle' }).click();
		await expect.element(options).toBeVisible();
		const main = options.element().closest('main')!;
		expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
		expect(options.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
			main.getBoundingClientRect().bottom
		);
		await view.getByRole('button', { name: 'Hide advanced options' }).click();
		await expect.element(options).not.toBeInTheDocument();
		await show.click();
		await expect
			.element(view.getByRole('checkbox', { name: 'Maximum words per subtitle' }))
			.toBeChecked();
	} finally {
		await page.viewport(...initial);
	}
});

test.each([
	['platform', 'operating system', false],
	['architecture', 'processor architecture', false],
	['module', 'Android installation', false],
	['invalid', 'verified', false],
	['installing', 'Google Play', false],
	['downloading', '47%', false],
	['missing', 'missing', true],
	['retry', 'interrupted', true],
	['storage', 'free space', true]
] as const)('shows relevant local actions for %s', async (state, text, retry) => {
	loadLocale('en');
	setLocale('en');
	setupSubtitlesEditorProjectFixture({});
	globalState.currentProject!.content.videoStyle = new VideoStyle();
	let current: string = state;
	mockIPC(
		(cmd) => {
			if (cmd === 'recitation_engine_status') return { state: current, progress: 47 };
			if (cmd === 'prepare_recitation_engine') current = 'ready';
			return {};
		},
		{ shouldMockEvents: true }
	);
	const view = render(AutoSegmentationModal, { close: vi.fn() });
	await view.getByRole('button', { name: /On device/ }).click();
	await expect.element(view.getByText(text, { exact: false })).toBeVisible();
	const start = view.getByRole('button', { name: 'Detect verses' });
	await expect.element(start).toBeDisabled();
	const action = view.getByRole('button', { name: state === 'missing' ? 'Download' : 'Retry' });
	if (retry) {
		await action.click();
		await expect.element(start).toBeEnabled();
	} else await expect.element(action).not.toBeInTheDocument();
});
