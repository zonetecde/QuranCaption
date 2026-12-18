import { render, cleanup } from 'vitest-browser-svelte';
import { test, vi, expect, afterEach } from 'vitest';
import { mockIPC, clearMocks } from '@tauri-apps/api/mocks';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { VideoStyle } from '$lib/classes/styles';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import AutoSegmentationModal from '$lib/components/projectEditor/tabs/subtitlesEditor/modal/AutoSegmentationModal.svelte';
import {
	setupSubtitlesEditorProjectFixture,
	resetSubtitlesEditorProjectFixture
} from '../../../../../fixtures/subtitlesEditor/projectFixture';
vi.mock('$lib/services/segmentation/audio', () => ({
	getAutoSegmentationAudioClips: () => [],
	getAutoSegmentationAudioInfo: () => null,
	getAutoSegmentationAudioDurationS: () => 0,
	recitationPlan: () => ({ audios: [{ end: 42 }] })
}));
afterEach(async () => {
	await cleanup();
	await Promise.resolve();
	clearMocks();
	resetSubtitlesEditorProjectFixture();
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
	mockIPC(
		(cmd) => {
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
	const select = view
		.getByRole('combobox', { name: 'All Audio Tracks' })
		.element() as HTMLSelectElement;
	expect(select.selectedIndex).toBe(0);
	expect(select.options.length).toBe(3);
	await view.getByRole('button', { name: 'Disconnect' }).click();
	await view.getByRole('button', { name: 'Connect', exact: true }).click();
	await view.getByPlaceholder('hf_...').fill('hf_test');
	await view.getByRole('button', { name: 'Add token' }).last().click();
	await expect.element(view.getByText('@connected')).toBeVisible();
	const reading = view.getByRole('combobox', { name: 'Riwayah' });
	await reading.selectOptions('warsh');
	await view.getByRole('button', { name: /On device/ }).click();
	await expect.element(reading).not.toBeInTheDocument();
	await expect.element(view.getByRole('button', { name: 'Start Segmentation' })).toBeEnabled();
	await expect.element(view.getByText('@connected')).not.toBeInTheDocument();
	expect(calls.filter((c) => c.startsWith('hugging_face_'))).toEqual([
		'hugging_face_account_status',
		'hugging_face_account_disconnect',
		'hugging_face_account_connect'
	]);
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
	const start = view.getByRole('button', { name: 'Start Segmentation' });
	await expect.element(start).toBeDisabled();
	const action = view.getByRole('button', { name: state === 'missing' ? 'Download' : 'Retry' });
	if (retry) {
		await action.click();
		await expect.element(start).toBeEnabled();
	} else await expect.element(action).not.toBeInTheDocument();
});
