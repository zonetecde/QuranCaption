import { chooseOption } from '../../../../select';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Quran, Surah } from '$lib/classes/quran/Quran';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { QuranicUniversalAudioService } from '$lib/services/quran/QuranicUniversalAudioService';
import { applyPreloadSegmentsToProject } from '$lib/services/segmentation/run-preload';
import { downloadFileWithProgress } from '$lib/services/media/DownloadWithProgress';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { attachEditor, detachEditor } from '$lib/editor/session/projectSession';
import { importAsset } from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/importAsset';
import { applyRecitationSubtitles } from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/insertMedia';
import Recitation from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/DownloadFromQuranicUniversalAudioSection.svelte';

vi.mock('$lib/components/projectEditor/tabs/videoEditor/assetsManager/importAsset', () => ({
	importAsset: vi.fn(() => ({ ensureDurationLoaded: vi.fn() }))
}));
vi.mock('$lib/services/app/UserAttentionService', async (original) => ({
	...(await original<typeof import('$lib/services/app/UserAttentionService')>()),
	notifyLongTaskCompletion: vi.fn()
}));
vi.mock('$lib/services/quran/QuaAudioCache', async (original) => ({
	...(await original<typeof import('$lib/services/quran/QuaAudioCache')>()),
	resolveQuaCachePath: (key: string) => key
}));
vi.mock('$lib/services/media/DownloadWithProgress', async (original) => ({
	...(await original<typeof import('$lib/services/media/DownloadWithProgress')>()),
	downloadFileWithProgress: vi.fn().mockResolvedValue(100),
	bytesToMb: vi.fn()
}));
vi.mock('@tauri-apps/plugin-fs', async (original) => ({
	...(await original<typeof import('@tauri-apps/plugin-fs')>()),
	exists: async () => false
}));

vi.mock('$lib/services/segmentation/run-preload', () => ({
	applyPreloadSegmentsToProject: vi.fn()
}));
const previous = globalState.currentProject;
afterEach(() => {
	cleanup();
	globalState.currentProject = previous;
	vi.restoreAllMocks();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

it.each([
	['download', 'm4a', 'subtitles'],
	['download', 'm4a', 'audio'],
	['flac', 'flac', 'unavailable']
])('imports Listen2Quran %s (%s) with %s', async (route, ext, mode) => {
	loadLocale('en');
	setLocale('en');
	globalState.currentProject = new Project(new ProjectDetail('Test', 'Reciter'));
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	vi.spyOn(Quran, 'getSurahs').mockReturnValue([new Surah(1, '', 'Fatiha', 'Opening', 7, '', '')]);
	vi.spyOn(QuranicUniversalAudioService, 'getRecitations').mockResolvedValue([]);
	vi.spyOn(QuranicUniversalAudioService, 'getAudioRecitations').mockResolvedValue([]);
	vi.stubGlobal(
		'fetch',
		vi
			.fn()
			.mockResolvedValueOnce(
				Response.json({
					reciters: [
						{
							slug: 'yasser-al-dosari',
							name_en: 'Yasser',
							name_ar: 'ياسر',
							available_surahs: [1],
							timing_available_surahs: mode === 'unavailable' ? [] : [1],
							stream_available_surahs: ext === 'm4a' ? [1] : []
						}
					]
				})
			)
			.mockResolvedValueOnce(
				Response.json({
					surah: 1,
					words: [
						[1, 1, 169, 825, 1],
						[1, 2, 825, 1425, 1],
						[1, 3, 1425, 2386, 1],
						[1, 4, 2386, 3200, 1],
						[2, 1, 3369, 3866, 1],
						...[3, 4, 5, 6, 7].map((verse) => [verse, 1, verse * 2000, verse * 2000 + 800, 1])
					]
				})
			)
	);
	const ui = render(Recitation);
	await expect
		.element(ui.getByRole('button', { name: 'Quranic Universal Audio' }))
		.toHaveAttribute('aria-pressed', 'true');
	await expect
		.poll(() => ui.container.querySelector<HTMLButtonElement>('.panel-select')?.value)
		.toBe('audio_segments');
	await ui.getByRole('button', { name: 'Listen2Quran' }).click();
	expect(globalState.currentProject!.projectEditorState.listen2Quran).toBe(true);
	expect(ui.container.querySelector('#qua-ayah-from')).toBeNull();
	await ui.getByLabelText('Recitation').click();
	expect(ui.container.textContent).not.toContain('no built-in subtitles');
	await ui.getByRole('button', { name: /Yasser/ }).click();
	await ui.getByLabelText('Surah').click();
	await ui.getByRole('button', { name: /Fatiha/ }).click();
	if (mode === 'audio')
		await chooseOption(ui.container.querySelector('.panel-select'), 'audio_only');
	if (mode === 'unavailable')
		await expect
			.poll(() => ui.container.querySelector<HTMLButtonElement>('.panel-select')?.value)
			.toBe('audio_only');
	ui.container.querySelector<HTMLButtonElement>('.download-btn')!.click();
	await expect.poll(() => vi.mocked(importAsset).mock.calls.length).toBe(1);
	const project = globalState.currentProject!;
	const metadata = vi.mocked(importAsset).mock.calls[0][4]!;
	expect(project.content.timeline.tracks).toHaveLength(0);
	expect(applyPreloadSegmentsToProject).not.toHaveBeenCalled();
	if (mode === 'subtitles') {
		const asset = new Asset();
		asset.metadata = metadata;
		attachEditor(project, vi.fn());
		try {
			await applyRecitationSubtitles(project, asset, 3500, 7);
		} finally {
			detachEditor(project);
		}
		expect(applyPreloadSegmentsToProject).toHaveBeenCalledOnce();
		expect(fetch).toHaveBeenCalledWith(
			'https://listen2quraan.pages.dev/timing/yasser-al-dosari/001'
		);
		const [, payload, options] = vi.mocked(applyPreloadSegmentsToProject).mock.calls[0];
		expect(options).toMatchObject({ audioClipId: 3500, timeOffsetMs: 0, audioTrackId: 7 });
		const { segments } = payload as { segments: unknown[] };
		expect(segments).toHaveLength(7);
		expect(segments.slice(0, 2)).toMatchObject([
			{ ref_from: '1:1:1', ref_to: '1:1:4', time_from: 0.169, time_to: 3.2 },
			{
				ref_from: '1:2:1',
				time_from: 3.369,
				words: [{ location: '1:2:1', start: 0, end: 0.497 }]
			}
		]);
	} else {
		expect(applyPreloadSegmentsToProject).not.toHaveBeenCalled();
		expect(metadata.recitationSubtitles).toBeUndefined();
		expect(fetch).toHaveBeenCalledTimes(1);
	}
	expect(downloadFileWithProgress).toHaveBeenCalledWith(
		'https://listen2quraan.pages.dev/audio/' +
			(route === 'flac' ? 'flac/' : '') +
			'yasser-al-dosari/001',
		'listen2quran-yasser-al-dosari/001.' + ext,
		expect.any(Function)
	);
});

const recitation = {
	slug: 'first',
	label: 'First',
	reciter: { reciter_id: '1', name_en: 'First', name_ar: '' },
	riwayah: 'hafs',
	style: '',
	channel: '',
	source: '',
	chapters: [1]
};

it.each(['audio_segments', 'audio_only'])(
	'stores QUA %s in Project Media without inserting clips',
	async (mode) => {
		loadLocale('en');
		setLocale('en');
		const project = new Project(new ProjectDetail('Test', 'Reciter'));
		globalState.currentProject = project;
		vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
		vi.spyOn(Quran, 'getSurahs').mockReturnValue([
			new Surah(1, '', 'Fatiha', 'Opening', 7, '', '')
		]);
		vi.spyOn(QuranicUniversalAudioService, 'getRecitations').mockResolvedValue([recitation]);
		vi.spyOn(QuranicUniversalAudioService, 'getAudioRecitations').mockResolvedValue([recitation]);
		const audio_url = 'https://example.org/1.mp3?start_ms=320&end_ms=5000';
		const segments = [{ ref_from: '1:1:1', ref_to: '1:1:4', time_from: 0, time_to: 3 }];
		vi.spyOn(QuranicUniversalAudioService, 'getSegments').mockResolvedValue({
			audio_url,
			segments
		});
		vi.spyOn(QuranicUniversalAudioService, 'getAudioUrl').mockResolvedValue({ audio_url });
		const ui = render(Recitation);
		if (mode === 'audio_only')
			await chooseOption(ui.container.querySelector('.panel-select'), mode);
		await ui.getByLabelText('Recitation').click();
		await ui.getByRole('button', { name: 'First', exact: true }).click();
		await ui.getByLabelText('Surah').click();
		await ui.getByRole('button', { name: /Fatiha/ }).click();
		ui.container.querySelector<HTMLButtonElement>('.download-btn')!.click();
		await expect.poll(() => vi.mocked(importAsset).mock.calls.length).toBe(1);
		const [content, , , , metadata] = vi.mocked(importAsset).mock.calls[0];
		expect(content).toBe(project.content);
		expect(applyPreloadSegmentsToProject).not.toHaveBeenCalled();
		if (mode === 'audio_segments')
			expect(metadata?.recitationSubtitles).toMatchObject({ segments, timeOffsetMs: 320 });
		else expect(metadata?.recitationSubtitles).toBeUndefined();
	}
);

it('groups QUA results by subtitle availability and downloads the selected audio-only recording', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.currentProject = new Project(new ProjectDetail('Test', 'Reciter'));
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	vi.spyOn(Quran, 'getSurahs').mockReturnValue([new Surah(1, '', 'Fatiha', 'Opening', 7, '', '')]);
	vi.spyOn(QuranicUniversalAudioService, 'getRecitations').mockResolvedValue([recitation]);
	vi.spyOn(QuranicUniversalAudioService, 'getAudioRecitations').mockResolvedValue([
		recitation,
		{ ...recitation, slug: 'second', label: 'Second' }
	]);
	const audio = vi
		.spyOn(QuranicUniversalAudioService, 'getAudioUrl')
		.mockResolvedValue({ audio_url: 'https://example.org/1.mp3' });
	const segments = vi.spyOn(QuranicUniversalAudioService, 'getSegments');
	const ui = render(Recitation);
	const search = ui.getByLabelText('Recitation');
	const divider = 'The recitations below have no built-in subtitles.';
	await search.click();
	const results = ui.container.querySelector('#qua-recitation-select + div')!;
	await expect
		.poll(() => Array.from(results.children, (row) => row.textContent?.trim()))
		.toEqual(['First', divider, 'Second']);
	await search.fill('Fir');
	expect(results.textContent).not.toContain(divider);
	await search.fill('below');
	expect(results.querySelector('button')).toBeNull();
	await search.fill('Sec');
	expect(results.textContent).toContain(divider);
	expect(results.textContent).not.toContain('First');
	await ui.getByRole('button', { name: 'Second' }).click();
	await expect.element(search).toHaveValue('Second');
	expect(ui.container.querySelector<HTMLButtonElement>('.panel-select')?.value).toBe('audio_only');
	await ui.getByLabelText('Surah').click();
	await ui.getByRole('button', { name: /Fatiha/ }).click();
	ui.container.querySelector<HTMLButtonElement>('.download-btn')!.click();
	await expect.poll(() => vi.mocked(importAsset).mock.calls.length).toBe(1);
	expect(audio.mock.calls[0].slice(0, 2)).toEqual(['second', 1]);
	expect(segments).not.toHaveBeenCalled();
	await search.click();
	await ui.getByRole('button', { name: 'First', exact: true }).click();
	expect(ui.container.querySelector<HTMLButtonElement>('.panel-select')?.value).toBe(
		'audio_segments'
	);
});
