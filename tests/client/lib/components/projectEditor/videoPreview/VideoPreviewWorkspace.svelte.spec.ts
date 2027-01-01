import 'material-icons/iconfont/material-icons.css';
import { mount, tick, unmount } from 'svelte';
import { transitionUi } from '$lib/components/projectEditor/timeline/timelineTransitions.svelte';
import {
	inspector,
	selectTimelineClip
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import VideoEditor from '$lib/components/projectEditor/tabs/videoEditor/VideoEditor.svelte';
import ColorControl from '$lib/components/projectEditor/tabs/styleEditor/controls/ColorControl.svelte';
import {
	PredefinedSubtitleClip,
	AssetClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import '../../../../../../src/app.css';
import { page, userEvent } from 'vitest/browser';
import { ToolTask } from '$lib/components/modals/background.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import ModalManager from '$lib/components/modals/ModalManager';
import { display } from '$lib/runes/display.svelte';
import { capabilities, desktopShortcuts, isAndroid } from '$lib/platform/capabilities';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType, TrackType, ProjectEditorTabs } from '$lib/classes/enums';
import { Duration } from '$lib/classes/timeline/Duration';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import Settings from '$lib/classes/settings/Settings.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { Category, Style, StylesData } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import VideoPreviewWorkspace from '$lib/components/projectEditor/videoPreview/VideoPreviewWorkspace.svelte';
import RecitersManager, { Reciter } from '$lib/classes/quran/Reciter';
import { loadingPreviews } from '$lib/services/project/projectThumbnail';

vi.mock('@tauri-apps/api/event', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/event')>()),
	listen: async () => vi.fn(),
	emit: vi.fn()
}));
vi.mock('@tauri-apps/api/webview', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/webview')>()),
	getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() })
}));
vi.mock(
	'$lib/components/projectEditor/tabs/videoEditor/assetsManager/DownloadFromQuranicUniversalAudioSection.svelte',
	async () => ({
		default: (await import('../../../../stubs/EmptyComponent.svelte')).default
	})
);

const installPack = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock('$lib/services/translations/translationCatalog.svelte', async (original) => ({
	...(await original<typeof import('$lib/services/translations/translationCatalog.svelte')>()),
	installResource: installPack
}));

const captionLayers = vi.hoisted(() => [] as string[]);
const useRealCaptions = vi.hoisted(() => ({ enabled: false, calls: 0 }));
vi.mock('$lib/render/nativeCaptions', async (importOriginal) => {
	const { nativeCaptions, resolveWordGuides, nativePilot } =
		await importOriginal<typeof import('$lib/render/nativeCaptions')>();
	return {
		nativePilot,
		resolveWordGuides,
		nativeCaptions: (...args: Parameters<typeof nativeCaptions>) => {
			if (useRealCaptions.enabled) {
				useRealCaptions.calls++;
				return nativeCaptions(...args);
			}
			return captionLayers.length ? [{ rows: captionLayers.map((id) => ({ id, runs: [] })) }] : [];
		}
	};
});
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(),
	convertFileSrc: (path: string) => path
}));

const originalSettings = globalState.settings;
const originalShowVideoPreview = globalState.uiState.showVideoPreview;

/** @returns {{action: string}[]} Commandes transmises au moteur depuis le montage. */
function previewRequests() {
	return vi
		.mocked(invoke)
		.mock.calls.filter(([command]) => command === 'native_preview')
		.map(([, args]) => (args as { request: { action: string } }).request);
}

/** Vérifie le raccourci bureau ou le bouton tactile sans double bascule. @returns {Promise<void>} */
async function expectPlaybackToggle(): Promise<void> {
	if (!desktopShortcuts) {
		await new Promise(requestAnimationFrame);
		expect(previewRequests().some((r) => r.action === 'toggle')).toBe(false);
		document.querySelector<HTMLButtonElement>('[data-command="PLAY_PAUSE"]')!.click();
	}
	await expect
		.poll(() => previewRequests().filter((r) => r.action === 'toggle'))
		.toEqual([{ action: 'toggle' }]);
}

/** Prépare un projet avec un MKV sur la piste audio, sans charger de fichier. @returns {Project} Projet testé. */
function createProject(): Project {
	const asset = new Asset();
	asset.id = 1;
	asset.fileName = 'recording.MKV';
	asset.filePath = '/recording.MKV';
	asset.type = AssetType.Video;
	asset.duration = new Duration(2000);
	const track = new AssetTrack(TrackType.Audio);
	track.clips = [new AssetClip(0, 2000, asset.id)];
	const project = new Project(
		new ProjectDetail('Preview', 'Reciter'),
		new ProjectContent(
			new Timeline([new AssetTrack(TrackType.Video), track, new SubtitleTrack()]),
			[asset]
		)
	);
	project.content.videoStyle.styles.push(
		new StylesData('global', [
			new Category({
				id: 'video',
				styles: [new Style({ id: 'video-dimension', value: { width: 1080, height: 1920 } })]
			})
		])
	);
	globalState.currentProject = project;
	return project;
}

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	installPack.mockReset().mockResolvedValue(undefined);
	vi.mocked(invoke)
		.mockClear()
		.mockResolvedValue({ duration: 2, time: 0, playing: false, error: '' });
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
	cleanup();
	inspector.open = undefined;
	useRealCaptions.enabled = false;
	useRealCaptions.calls = 0;
	globalState.uiState.showVideoPreview = originalShowVideoPreview;
	vi.restoreAllMocks();
	globalState.currentProject = null;
	globalState.settings = originalSettings;
});

test('respects platform shortcuts when segmentation is minimized, even if its animation is cancelled', async () => {
	const project = createProject();
	project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
	render(VideoPreviewWorkspace, { showControls: !desktopShortcuts });
	await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
	const host = document.body.appendChild(document.createElement('div'));
	host.className = 'modal-wrapper';
	const panel = host.appendChild(document.createElement('div'));
	panel.className = 'modal-surface';
	panel.style.cssText = 'width: 240px; height: 160px';
	const task = new ToolTask(host, () => host.remove());
	const pill = document.body.appendChild(document.createElement('button'));
	pill.style.cssText = 'width: 240px; height: 42px';
	task.pill = pill;
	vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	try {
		expect(
			task.start({ project, operation: 'segmentation', title: 'Segmentation', audio: true })
		).toBe(true);
		const confirm = panel.appendChild(document.createElement('button'));
		confirm.focus();
		await userEvent.keyboard(' ');
		expect(previewRequests().some((r) => r.action === 'toggle')).toBe(false);
		task.hide();
		await tick();
		const [motion] = panel.getAnimations();
		motion.pause();
		await userEvent.keyboard(' ');
		await expectPlaybackToggle();
		motion.cancel();
		await expect.poll(() => host.isConnected, { timeout: 1000 }).toBe(false);
	} finally {
		task.complete();
		await task.finish();
		task.remove();
		pill.remove();
		host.remove();
	}
});

test('only shows the notice in Style and disables anti-collision without dismissing it', async () => {
	const project = createProject();
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.categories[0].styles.push(
		new Style({ id: 'anti-collision', value: true, valueType: 'boolean' })
	);
	ProjectHistoryManager.resetForCurrentProject();
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	container.querySelector<HTMLElement>('#video-preview-section')!.style.height = '90vh';
	expect(container.querySelector('#anti-collision-help')).toBeNull();
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	await tick();
	const help = container.querySelector('#anti-collision-help')!;
	expect(help.textContent?.replace(/\s+/g, ' ')).toContain(
		'Style → Composition → General → Subtitles Anti-Collision'
	);
	await page
		.elementLocator(container.querySelector('[aria-controls="anti-collision-help"]')!)
		.hover();
	const button = help.querySelector('button')!;
	expect(button.checkVisibility()).toBe(true);
	await page.elementLocator(button).click();
	await tick();
	expect(globalState.getStyleValue('global', 'anti-collision')).toBe(false);
	expect(container.querySelector('#anti-collision-help')).toBeNull();
	expect(globalState.settings?.persistentUiState.showAntiCollisionNotice).toBe(true);
	expect(ProjectHistoryManager.undo()).toBe(true);
	await tick();
	expect(container.querySelector('#anti-collision-help')).not.toBeNull();
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(container.querySelector('#anti-collision-help')).toBeNull();
});

test('restarts a lost video process once and waits for Retry after another exit', async () => {
	const project = createProject();
	project.projectEditorState.timeline.cursorPosition = 1250;
	let failures = 0;
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		const request = (args as { request?: { action: string } })?.request;
		if (command === 'native_preview' && request?.action === 'status' && failures < 2) {
			failures++;
			return Promise.reject('PREVIEW_PROCESS_EXIT');
		}
		return { error: '' };
	});
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	await expect.poll(() => container.querySelector('output button')).toBeTruthy();
	expect(previewRequests().filter((r) => r.action === 'view')).toHaveLength(2);
	expect(globalState.currentProject).toBe(project);
	expect(globalState.getVideoPreviewState.isPlaying).toBe(false);
	container.querySelector<HTMLButtonElement>('output button')!.click();
	await expect.poll(() => previewRequests().filter((r) => r.action === 'view')).toHaveLength(3);
	await expect.poll(() => container.querySelector('output button')).toBeNull();
	expect(project.projectEditorState.timeline.cursorPosition).toBe(1250);
});

test('retries the preview once on CPU at the cursor and honors a later forced GPU choice', async () => {
	createProject().projectEditorState.timeline.cursorPosition = 1250;
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		const request = (args as { request?: { action: string } })?.request;
		if (command === 'native_preview' && request?.action === 'status')
			return { error: 'GPU_DEVICE_LOST', retryCpu: true };
		return { error: '' };
	});
	render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => previewRequests())
		.toContainEqual(expect.objectContaining({ action: 'view', renderer: 'cpu' }));
	await expect.poll(() => previewRequests().filter((r) => r.action === 'load')).toHaveLength(2);
	expect(
		previewRequests()
			.filter((r) => r.action === 'load')
			.at(-1)
	).toMatchObject({ time: 1.25 });
	expect(globalState.settings!.exportSettings.renderer).toBe('auto');
	globalState.settings!.exportSettings.renderer = 'gpu';
	await expect
		.poll(() => previewRequests())
		.toContainEqual(expect.objectContaining({ action: 'view', renderer: 'gpu' }));
	expect(previewRequests().filter((r) => r.action === 'stop')).toHaveLength(2);
});

test('ignores late surface events and stops once when closing a project after GPU failure', async () => {
	createProject();
	const error =
		"Renderer Auto: Limit 'max_compute_workgroup_size_y' value 256 is better than allowed 128";
	vi.mocked(invoke).mockResolvedValue({ error });
	const target = document.body.appendChild(document.createElement('div'));
	const component = mount(VideoPreviewWorkspace, { target, props: { showControls: false } });
	try {
		await expect.poll(() => target.textContent).toContain('max_compute_workgroup_size_y');
		globalState.currentProject = null;
		window.dispatchEvent(new Event('qc-android-surface'));
		window.dispatchEvent(new Event('qc-surface'));
	} finally {
		await unmount(component);
		target.remove();
	}
	await expect.poll(() => previewRequests().filter((r) => r.action === 'stop')).toHaveLength(1);
});

test('opens the actual media in the native renderer and releases it on unmount', async () => {
	const previews = loadingPreviews.size;
	createProject();
	const component = render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => vi.mocked(invoke).mock.calls)
		.toContainEqual([
			'native_preview',
			{
				request: expect.objectContaining({
					action: 'load',
					media: expect.objectContaining({
						audios: [expect.objectContaining({ path: '/recording.MKV' })]
					})
				})
			}
		]);
	expect(loadingPreviews.size).toBe(previews + 1);
	component.unmount();
	expect(loadingPreviews.size).toBe(previews);
	await expect
		.poll(() => vi.mocked(invoke).mock.calls)
		.toContainEqual(['native_preview', { request: { action: 'stop' } }]);
});

test.each([
	{ panel: 'Android tab', playing: false },
	{ panel: 'Android tab', playing: true },
	{ panel: 'word list', playing: false },
	{ panel: 'word list', playing: true },
	{ panel: 'translation catalog', playing: false },
	{ panel: 'translation catalog', playing: true }
])(
	'keeps the native player while the $panel covers the preview (playing=$playing)',
	async ({ panel, playing }) => {
		createProject();
		const { container, unmount } = render(VideoPreviewWorkspace, { showControls: false });
		await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
		if (panel === 'Android tab') {
			window.dispatchEvent(new Event('qc-android-surface'));
			await expect.poll(() => previewRequests().some((r) => r.action === 'rebind')).toBe(true);
		}
		const view = previewRequests().findLast(
			(r) => r.action === 'view' || r.action === 'rebind'
		) as {
			viewRevision?: number;
		};
		const load = previewRequests().find((r) => r.action === 'load') as { revision?: number };
		vi.mocked(invoke).mockResolvedValue({
			duration: 2,
			time: 0,
			playing: false,
			viewRevision: view.viewRevision,
			presented: load.revision
		});
		container.style.backgroundColor = 'rgb(12, 16, 20)';
		await expect.poll(() => getComputedStyle(container).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		const player = globalState.getVideoPreviewState;
		if (playing) {
			player.playFrom(0);
			await expect.poll(() => previewRequests().some((r) => r.action === 'play')).toBe(true);
		}
		const section = container.querySelector<HTMLElement>('#video-preview-section')!;
		if (panel === 'translation catalog') {
			container.classList.add('translation-desk');
			container.inert = true;
			container.style.display = 'none';
		} else {
			if (panel === 'word list') container.classList.add('preview-area', 'listing');
			section.style.display = 'none';
		}
		await new Promise((resolve) => setTimeout(resolve, 750));
		expect(previewRequests().some((r) => r.action === 'stop')).toBe(false);
		expect(previewRequests().some((r) => r.action === 'pause-at')).toBe(playing);
		expect(getComputedStyle(container).backgroundColor).toBe('rgb(12, 16, 20)');

		const count = previewRequests().length;
		player.togglePlayPause();
		globalState.getTimelineState.movePreviewTo = 750;
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(previewRequests()).toHaveLength(count);
		container.classList.remove('listing', 'translation-desk');
		container.inert = false;
		container.style.display = '';
		section.style.display = '';
		await expect
			.poll(() => previewRequests())
			.toContainEqual(expect.objectContaining({ action: 'seek', time: 0.75 }));
		expect(previewRequests().filter((r) => r.action === 'load')).toHaveLength(1);
		expect(getComputedStyle(container).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		unmount();
		await expect.poll(() => previewRequests().some((r) => r.action === 'stop')).toBe(true);
	}
);

test('ignores hidden calligraphy and releases preview priority when a visible pack fails', async () => {
	useRealCaptions.enabled = true;
	installPack.mockRejectedValueOnce(Error('offline'));
	const project = createProject();
	project.detail.reciterCalligraphy = 1042;
	const originalReciters = RecitersManager.reciters;
	RecitersManager.reciters = [
		new Reciter({
			arabic: 'القارئ',
			latin: project.detail.reciter,
			number: 1,
			calligraphies: [1042]
		})
	];
	const arabic = new Style({ id: 'reciter-show-arabic', value: false, valueType: 'boolean' });
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.categories[0].styles.push(
		new Style({ id: 'show-reciter-name', value: true, valueType: 'boolean' }),
		new Style({ id: 'reciter-name-always-show', value: true, valueType: 'boolean' }),
		new Style({ id: 'reciter-name-format', value: '<transliteration>' }),
		new Style({ id: 'reciter-show-latin', value: true, valueType: 'boolean' }),
		new Style({
			id: 'reciter-opacity',
			value: 0,
			keyframes: [
				{ time: 0, value: 0 },
				{ time: 2000, value: 0.75 }
			]
		}),
		arabic
	);
	let viewRevision = 0;
	let presented = 0;
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const request = (
			args as { request?: { action: string; revision?: number; viewRevision?: number } }
		)?.request;
		if (request?.viewRevision) viewRevision = request.viewRevision;
		if (request?.revision) presented = request.revision;
		return {
			error: '',
			duration: 2,
			time: 0,
			playing: false,
			viewRevision,
			presented,
			presentation: presented,
			sampleUs: 0,
			geometryId: 1,
			geometry: { width: 1080, height: 1920, layers: [] }
		} as never;
	});
	try {
		const { container } = render(VideoPreviewWorkspace, { showControls: false });
		await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
		await expect.poll(() => loadingPreviews.size).toBe(0);
		expect(installPack).not.toHaveBeenCalled();
		arabic.value = true;
		await expect
			.poll(() => container.querySelector('output button')?.textContent?.trim())
			.toBe('Retry');
		expect(installPack).toHaveBeenCalledExactlyOnceWith('calligraphy');
		expect(loadingPreviews.size).toBe(0);
		expect(previewRequests().some((r) => r.action === 'paint')).toBe(false);
		const polls = previewRequests().filter((r) => r.action === 'status').length;
		await new Promise((resolve) => setTimeout(resolve, 600));
		expect(previewRequests().filter((r) => r.action === 'status').length - polls).toBeLessThan(3);
		container.querySelector<HTMLButtonElement>('output button')!.click();
		await expect
			.poll(() => previewRequests().findLast((r) => r.action === 'paint'))
			.toMatchObject({
				captions: expect.arrayContaining([
					expect.objectContaining({
						start: 0,
						rows: expect.arrayContaining([
							expect.objectContaining({
								id: 'reciter-name:arabic',
								runs: [expect.objectContaining({ font: 'qc-elgharib' })],
								styles: expect.objectContaining({ 'group-opacity': 0 }),
								curves: expect.objectContaining({
									'group-opacity': [
										[0, 0],
										[2000, 0.75]
									]
								})
							})
						])
					})
				])
			});
		expect(container.querySelector('output button')).toBeNull();
		// An install refreshes the native surface before its promise resolves.
		arabic.value = false;
		window.dispatchEvent(new Event('qc-surface'));
		await expect.poll(() => previewRequests().filter((r) => r.action === 'load')).toHaveLength(2);
		installPack.mockImplementationOnce(async () => {
			window.dispatchEvent(new Event('qc-surface'));
		});
		arabic.value = true;
		globalState.getVideoPreviewState.playRange(200, 500);
		globalState.getVideoPreviewState.playRange(400, 900, [{ start: 500, end: 700 }]);
		await expect
			.poll(() => previewRequests().findLast((r) => r.action === 'seek'))
			.toMatchObject({ time: 0.4, auditionEnd: 0.9, auditionSkips: [[0.5, 0.7]] });
		expect(previewRequests().filter((r) => r.action === 'seek')).toHaveLength(1);
		expect(previewRequests().findLast((r) => r.action === 'load')).toMatchObject({ time: 0.4 });
	} finally {
		RecitersManager.reciters = originalReciters;
	}
});

test('keeps progress until the matching frame and retries a rejected scene', async () => {
	createProject();
	let revision = 0,
		viewRevision = 0;
	let rejected = true,
		presented = 0;
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const request = (
			args as { request?: { action: string; revision?: number; viewRevision?: number } }
		)?.request;
		if (request?.viewRevision) viewRevision = request.viewRevision;
		if (request?.action === 'load') {
			revision = request.revision!;
			if (rejected) throw Error('test media');
		}
		return {
			error: '',
			duration: 2,
			time: 0,
			playing: false,
			viewRevision,
			presented,
			preparing: [revision, 'frame'],
			presentation: presented ? 1 : 0,
			sampleUs: 0,
			geometryId: 0
		} as never;
	});
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => container.querySelector('output button')?.textContent?.trim())
		.toBe('Retry');
	const failed = revision;
	rejected = false;
	container.querySelector<HTMLButtonElement>('output button')!.click();
	await expect.poll(() => revision).toBeGreaterThan(failed);
	presented = failed;
	await expect.poll(() => container.querySelector('progress')?.value).toBe(4);
	expect(container.querySelector('progress')?.getAttribute('aria-label')).toBe(
		'Rendering the first frame'
	);
	presented = revision;
	await expect.poll(() => container.querySelector('progress')).toBeNull();
	expect(container.querySelector('output button')).toBeNull();
});

test('mutes only the native preview and restores the original audio track', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1280, 800);
		await expect.poll(() => display.compact).toBe(false);
		const project = createProject();
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		const track = project.content.timeline.getFirstTrack(TrackType.Audio);
		const component = render(VideoPreviewWorkspace, { showControls: true });
		const sound = component.container.querySelector<HTMLButtonElement>('.sound')!;
		await expect
			.poll(() => previewRequests().findLast((r) => r.action === 'load'))
			.toMatchObject({ media: { audios: [{ path: '/recording.MKV' }] } });
		sound.click();
		await expect
			.poll(() => previewRequests().findLast((r) => r.action === 'load'))
			.toMatchObject({ media: { audios: [] } });
		expect(track.hidden).toBeFalsy();
		expect(track.clips).toHaveLength(1);
		sound.click();
		await expect
			.poll(() => previewRequests().findLast((r) => r.action === 'load'))
			.toMatchObject({ media: { audios: [{ path: '/recording.MKV' }] } });
	} finally {
		await page.viewport(...initial);
	}
});

test.each([390, 1280])(
	'changes playback quality without reloading media at %i px',
	async (width) => {
		const initial = [window.innerWidth, window.innerHeight] as const;
		try {
			await page.viewport(width, 800);
			await expect.poll(() => display.compact).toBe(width === 390);
			createProject().projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
			const { container } = render(VideoPreviewWorkspace, { showControls: true });
			await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
			const options = container.querySelector<HTMLButtonElement>(
				display.compact ? '.playback .preview-settings' : '.format'
			)!;
			options.click();
			await tick();
			document
				.querySelector<HTMLButtonElement>('button[aria-label="Scene quality during playback"]')!
				.click();
			await tick();
			const half = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(
				(item) => item.textContent?.trim() === '50%'
			);
			half!.click();
			await expect
				.poll(() => previewRequests().findLast((r) => r.action === 'quality'))
				.toMatchObject({ quality: 50 });
			expect(previewRequests().filter((r) => r.action === 'load')).toHaveLength(1);
		} finally {
			await page.viewport(...initial);
		}
	}
);

test('keeps mobile sound and ratios off the canvas and reachable from playback', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(390, 844);
		await expect.poll(() => display.compact).toBe(true);
		const project = createProject();
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		const { container } = render(VideoPreviewWorkspace, { showControls: true });
		const settings = container.querySelector<HTMLButtonElement>('.playback .preview-settings')!;
		expect(container.querySelector('#video-preview-section .preview-options')).toBeNull();
		for (const width of [320, 390, 393, 844]) {
			await page.viewport(width, 720);
			await expect.poll(() => display.width).toBe(width);
			const transport = container.querySelector('.playback .transport')!;
			expect(transport.getBoundingClientRect().right).toBeLessThanOrEqual(
				settings.getBoundingClientRect().left
			);
		}
		settings.click();
		await tick();
		const mute = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(
			(item) => item.textContent?.includes('Mute preview')
		);
		mute!.click();
		await tick();
		settings.click();
		await tick();
		expect(document.querySelector('[role=menu]')?.textContent).toContain('Unmute preview');
		const landscape = Array.from(
			document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')
		).find((item) => item.textContent?.includes('16:9'));
		landscape!.click();
		await tick();
		expect(globalState.getStyle('global', 'video-dimension')?.value).toEqual({
			width: 1920,
			height: 1080
		});
	} finally {
		await page.viewport(...initial);
	}
});

test('exposes native playback errors in the preview', async () => {
	createProject();
	vi.mocked(invoke).mockResolvedValue({
		duration: 2,
		time: 0,
		playing: false,
		error: 'Unsupported media'
	});
	const component = render(VideoPreviewWorkspace, { showControls: false });
	await expect.poll(() => component.container.textContent).toContain('Unsupported media');
});

test('passes clip gain above 100% on load and on changes', async () => {
	const project = createProject();
	const clip = project.content.timeline.getFirstTrack(TrackType.Audio).clips[0] as AssetClip;
	clip.volumePercent = 150;
	render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => previewRequests().find((r) => r.action === 'load'))
		.toMatchObject({ media: { audios: [{ appearance: { volume: 150 } }] } });
	clip.volumePercent = 200;
	clip.adjustments.balance = -40;
	await expect
		.poll(() => previewRequests().find((r) => r.action === 'paint' && 'composition' in r))
		.toMatchObject({ composition: { clips: { [clip.id]: { volume: 200, balance: -40 } } } });
	expect(previewRequests().filter((r) => r.action === 'load')).toHaveLength(1);
});

test.each([
	[0, 0.4],
	[650, 0.4],
	[1050, 1.5],
	[2000, 1.5],
	[1450, undefined]
])(
	'previews combined preset motion at %i ms without moving the playhead',
	async (cursor, midpoint) => {
		useRealCaptions.enabled = true;
		const project = createProject();
		const { timeline, videoStyle } = project.content;
		timeline.getSubtitleTrack().clips = [
			new PredefinedSubtitleClip(200, 600, 'Other', 'نص'),
			new PredefinedSubtitleClip(800, 900, 'Other', ''),
			new PredefinedSubtitleClip(1200, 1800, 'Other', 'مثال')
		];
		const motion = {
			'animation-0': '{"variant":1}',
			'animation-2': '{"variant":3}',
			'animation-1': '{"variant":2}'
		};
		const styles = Object.entries(motion).map(
			([id, value]) => new Style({ id, value, valueType: 'animation' })
		);
		videoStyle.styles.push(new StylesData('arabic', [new Category({ id: 'text', styles })]));
		globalState.getTimelineState.cursorPosition = cursor;
		globalState.getTimelineState.movePreviewTo = cursor;
		render(VideoPreviewWorkspace, { showControls: false });
		await expect
			.poll(() => previewRequests())
			.toContainEqual(expect.objectContaining({ action: 'load' }));
		const ui = globalState.presetLibrary;
		ui.previewMode = 'hover';
		initializeClassRegistry();
		ui.preview = project.clone();
		await expect
			.poll(() => previewRequests())
			.toContainEqual(
				expect.objectContaining({
					...(midpoint === undefined ? {} : { action: 'seek', time: midpoint, scrub: true }),
					captions: expect.arrayContaining([
						expect.objectContaining({
							start: cursor <= 650 ? 200 : 1200,
							rows: expect.arrayContaining([
								expect.objectContaining({
									id: 'arabic',
									styles: expect.objectContaining({ ...motion, 'preview-motion': -1 })
								})
							])
						})
					])
				})
			);
		expect(globalState.getTimelineState.cursorPosition).toBe(cursor);
		expect(globalState.getVideoPreviewState.isPlaying).toBe(false);
		ui.preview = undefined;
		if (midpoint !== undefined)
			await expect
				.poll(() => previewRequests().findLast((r) => r.action === 'seek'))
				.toMatchObject({ time: cursor / 1000, scrub: false });
		await expect
			.poll(() => JSON.stringify(previewRequests().findLast((r) => 'captions' in r && r.captions)))
			.not.toContain('preview-motion');
	}
);

test('uses the longest track in the editor and seeks relative to the export selection', async () => {
	const editor = createProject().projectEditorState;
	editor.currentTab = ProjectEditorTabs.VideoEditor;
	editor.export.videoStartTime = 500;
	editor.export.videoEndTime = 1500;
	vi.mocked(invoke).mockResolvedValue({ duration: 122, time: 0, playing: false, error: '' });
	const { container } = render(VideoPreviewWorkspace, { showControls: true });
	await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
	const bar = container.querySelector<HTMLInputElement>('.preview-progress')!;
	expect(bar.max).toBe('2000');
	expect(container.querySelector('.times span')?.textContent).toContain('00:02');
	editor.currentTab = ProjectEditorTabs.Export;
	await tick();
	expect(bar.max).toBe('1000');
	bar.value = '250';
	bar.dispatchEvent(new Event('input', { bubbles: true }));
	expect(globalState.getTimelineState.cursorPosition).toBe(750);
	editor.export.videoEndTime = 1250;
	await tick();
	expect(bar.max).toBe('750');
	editor.currentTab = ProjectEditorTabs.Style;
	await tick();
	expect(bar.max).toBe('2000');
});

test('only isolates 3D captions at export boundaries while the Export tab is active', async () => {
	useRealCaptions.enabled = true;
	const project = createProject();
	const editor = project.projectEditorState;
	const { timeline, videoStyle } = project.content;
	timeline.getSubtitleTrack().clips = [
		new PredefinedSubtitleClip(0, 1000, 'Other', 'نص'),
		new PredefinedSubtitleClip(1000, 2000, 'Other', 'مثال'),
		new PredefinedSubtitleClip(2000, 3000, 'Other', 'نص')
	];
	const tunnel = new Style({ id: 'animation-13', value: '{"variant":1}', valueType: 'animation' });
	videoStyle.styles.push(
		new StylesData('arabic', [new Category({ id: 'text', styles: [tunnel] })])
	);
	editor.export.videoStartTime = 1000;
	editor.export.videoEndTime = 2000;
	editor.currentTab = ProjectEditorTabs.Animations;
	render(VideoPreviewWorkspace, { showControls: false });
	await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
	/** @returns {string} Dernière scène envoyée au lecteur, même après un changement d’onglet. */
	const captions = () =>
		JSON.stringify(previewRequests().findLast((r) => 'captions' in r && r.captions));
	expect(captions()).toContain('animation-13');
	expect(captions()).not.toContain('camera-no-');
	editor.currentTab = ProjectEditorTabs.Export;
	await expect.poll(captions).toContain('camera-no-prev');
	expect(captions()).toContain('camera-no-next');
	editor.export.videoStartTime = 0;
	editor.export.videoEndTime = 3000;
	editor.export.skipRanges = [
		{ startTime: 1000, endTime: 1750 },
		{ startTime: 1500, endTime: 2000 }
	];
	await expect.poll(() => captions().match(/camera-no-next/g)?.length).toBe(2);
	expect(captions().match(/camera-no-prev/g)).toHaveLength(2);
	editor.currentTab = ProjectEditorTabs.VideoEditor;
	await expect.poll(captions).not.toContain('camera-no-');
	expect(previewRequests().filter(({ action }) => action === 'load')).toHaveLength(1);
});

test('coalesces rapid framing, chroma key and text picker updates without reloading playback', async () => {
	useRealCaptions.enabled = true;
	const project = createProject();
	const { timeline, videoStyle } = project.content;
	const clip = new AssetClip(0, 2000, 1);
	timeline.getFirstTrack(TrackType.Video).clips = [clip];
	timeline.getSubtitleTrack().clips = [new PredefinedSubtitleClip(0, 2000, 'Other', 'نص')];
	const textColor = new Style({ id: 'text-color', value: '#ffffff' });
	videoStyle.styles.push(
		new StylesData('arabic', [new Category({ id: 'text', styles: [textColor] })])
	);
	globalState.uiState.showVideoPreview = true;
	const previewStatus = { duration: 2, time: 0, playing: false, error: '' };
	render(VideoPreviewWorkspace, { showControls: false });
	const picker = render(ColorControl, {
		value: textColor.value,
		onChange: (value) => {
			textColor.value = value;
		}
	}).container.querySelector<HTMLInputElement>('input[type="color"]')!;

	await expect
		.poll(() => previewRequests())
		.toContainEqual(expect.objectContaining({ action: 'load' }));

	// Un lecteur en pause ne doit pas reconstruire les sous-titres à chaque trame.
	await new Promise(requestAnimationFrame);
	const calls = useRealCaptions.calls;
	expect(calls).toBeGreaterThan(0);
	await new Promise(requestAnimationFrame);
	await new Promise(requestAnimationFrame);
	expect(useRealCaptions.calls).toBe(calls);

	let releasePaint: () => void = () => undefined;
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		if (
			command === 'native_preview' &&
			(args as { request: { action: string } }).request.action === 'paint'
		) {
			await new Promise<void>((resolve) => {
				releasePaint = resolve;
			});
		}
		return previewStatus as never;
	});
	try {
		picker.value = '#ff0000';
		picker.dispatchEvent(new Event('input', { bubbles: true }));
		await expect
			.poll(() => previewRequests().filter(({ action }) => action === 'paint'))
			.toEqual([
				expect.objectContaining({
					captions: expect.arrayContaining([
						expect.objectContaining({
							rows: expect.arrayContaining([
								expect.objectContaining({
									id: 'arabic',
									styles: expect.objectContaining({ 'text-color': '#ff0000' })
								})
							])
						})
					])
				})
			]);

		for (const position of [-100, 100, -90, 90, 50]) {
			clip.adjustments = { x: position, chroma: true, tolerance: Math.abs(position) };
			picker.value = position === 50 ? '#00c0ff' : '#00ff00';
			picker.dispatchEvent(new Event('input', { bubbles: true }));
			await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		}
		picker.dispatchEvent(new Event('change', { bubbles: true }));
		expect(previewRequests().filter(({ action }) => action === 'paint')).toHaveLength(1);
	} finally {
		vi.mocked(invoke).mockResolvedValue(previewStatus);
		releasePaint();
	}

	await expect
		.poll(() => previewRequests().filter(({ action }) => action === 'paint'))
		.toHaveLength(2);
	expect(previewRequests().findLast(({ action }) => action === 'paint')).toMatchObject({
		composition: {
			clips: {
				[clip.id]: {
					settings: { chroma: true, color: [0, 1, 0], tolerance: 50, x: 50 }
				}
			}
		},
		captions: expect.arrayContaining([
			expect.objectContaining({
				rows: expect.arrayContaining([
					expect.objectContaining({
						id: 'arabic',
						styles: expect.objectContaining({ 'text-color': '#00c0ff' })
					})
				])
			})
		])
	});
	expect(previewRequests().filter(({ action }) => action === 'load')).toHaveLength(1);
});

test('loads only the settled media schedule when changing a transition duration', async () => {
	const { timeline } = createProject().content;
	const track = timeline.getFirstTrack(TrackType.Video);
	const outgoing = new AssetClip(0, 1000, 1);
	const incoming = new AssetClip(1000, 2000, 1);
	incoming.sourceStartTime = 500;
	track.clips = [outgoing, incoming];
	track.transitions = [
		{
			effect: 'cross-dissolve',
			outgoingId: outgoing.id,
			incomingId: incoming.id,
			duration: 100,
			alignment: 'center',
			curve: [1 / 3, 2 / 3],
			settings: {}
		}
	];
	render(VideoPreviewWorkspace, { showControls: false });
	await expect
		.poll(() => previewRequests())
		.toContainEqual(
			expect.objectContaining({
				action: 'load',
				media: expect.objectContaining({
					transitions: [expect.objectContaining({ startMs: 950, endMs: 1050 })]
				})
			})
		);

	for (const duration of [250, 50, 400, 200]) {
		track.transitions[0].duration = duration;
		await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
	}
	expect(previewRequests().filter(({ action }) => action === 'load')).toHaveLength(1);
	await expect
		.poll(() => previewRequests().filter(({ action }) => action === 'load'))
		.toEqual([
			expect.objectContaining({
				media: expect.objectContaining({
					transitions: [expect.objectContaining({ startMs: 950, endMs: 1050 })]
				})
			}),
			expect.objectContaining({
				media: expect.objectContaining({
					transitions: [expect.objectContaining({ startMs: 900, endMs: 1100 })]
				})
			})
		]);
});

test('updates mobile quick actions for the playhead, selection and track lock', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(393, 873);
		await expect.poll(() => display.compact).toBe(true);
		const project = createProject();
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const track = project.content.timeline.getSubtitleTrack();
		const audio = project.content.timeline.getFirstTrack(TrackType.Audio);
		const view = project.projectEditorState.timeline;
		view.cursorPosition = 1;
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		const scissors = container.querySelector<HTMLButtonElement>(
			'[data-command="SPLIT_SELECTION"]'
		)!;
		expect(scissors.disabled).toBe(true);
		const quick = container.querySelector<HTMLButtonElement>('[aria-label="Quick actions"]')!;
		quick.click();
		await tick();
		const dialog = container.querySelector('.quick-actions')!;
		const shortcut = dialog.querySelector<HTMLButtonElement>(
			'[data-command="SPLIT_SUBTITLE_EXACT"]'
		)!;
		expect(shortcut.disabled).toBe(true);
		const multiple = dialog.querySelector<HTMLButtonElement>('[aria-label="Multiple selection"]')!;
		multiple.click();
		await tick();
		expect(multiple.getAttribute('aria-pressed')).toBe('true');
		multiple.click();
		await tick();
		const split = dialog.querySelector<HTMLButtonElement>('[data-command="SPLIT_SUBTITLE"]')!;
		const back = dialog.querySelector<HTMLButtonElement>('[data-command="MOVE_BACKWARD"]')!;
		expect(split.disabled).toBe(true);
		expect(back.disabled).toBe(true);
		const sections = dialog.querySelectorAll('section');
		expect(sections[0].contains(split)).toBe(true);
		expect(sections[1].contains(back)).toBe(true);
		expect(back.textContent).toContain('Back 2 seconds');
		expect(dialog.querySelectorAll('[data-command="CENTER_PLAYHEAD"]')).toHaveLength(1);
		expect(dialog.querySelector('[data-command="FRAME_BACKWARD"]')?.textContent).toContain(
			'Previous Frame'
		);
		for (const action of dialog.querySelectorAll('.action-grid button')) {
			expect(action.querySelector('[aria-hidden=true]')).toBeTruthy();
			expect(action.scrollWidth).toBeLessThanOrEqual(action.clientWidth + 1);
		}
		split.click();
		expect(dialog.isConnected).toBe(true);
		track.clips = [new SubtitleClip(0, 1000, 93, 1, 0, 1, 'Verse', [], true, true)];
		selectTimelineClip(audio, audio.clips[0].id);
		view.cursorPosition = 500;
		await tick();
		expect(scissors.disabled).toBe(false);
		expect(split.disabled).toBe(false);
		expect(shortcut.disabled).toBe(false);
		expect(back.disabled).toBe(false);
		track.locked = true;
		audio.locked = true;
		await tick();
		expect(shortcut.disabled).toBe(true);
		expect(split.disabled).toBe(true);
		expect(scissors.disabled).toBe(true);
		track.locked = false;
		view.cursorPosition = 960;
		await tick();
		expect(split.disabled).toBe(true);
		view.cursorPosition = 1200;
		await tick();
		expect(dialog.querySelector('[data-command="PREVIOUS_SUBTITLE"]:enabled')).toBeTruthy();
		view.cursorPosition = 2500;
		await tick();
		back.click();
		await tick();
		expect(view.cursorPosition).toBe(500);
	} finally {
		await page.viewport(...initial);
	}
});

test('deletes only explicit editable selections from the mobile timeline toolbar', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(844, 390);
		await expect.poll(() => display.compact).toBe(true);
		const project = createProject();
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const timeline = project.content.timeline;
		const audio = timeline.getFirstTrack(TrackType.Audio);
		const video = timeline.getFirstTrack(TrackType.Video);
		video.clips = [new AssetClip(0, 2000, 1)];
		const subtitles = timeline.getSubtitleTrack();
		subtitles.clips = [new SubtitleClip(0, 1000, 93, 1, 0, 0, 'Verse', [], true, true)];
		const text = new CustomTextTrack();
		text.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 1000);
		timeline.tracks.push(text);
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		const remove = '.timeline-toolbar > [data-command="DELETE_SELECTION"]';
		expect(container.querySelector(remove)).toBeNull();
		audio.locked = true;
		selectTimelineClip(audio, audio.clips[0].id);
		await tick();
		expect(container.querySelector(remove)).toBeNull();
		audio.locked = false;
		for (const track of [audio, video, text, subtitles]) {
			selectTimelineClip(track, track.clips[0].id);
			await tick();
			const button = container.querySelector<HTMLButtonElement>(remove)!;
			expect(button.checkVisibility()).toBe(true);
			expect(getComputedStyle(button).color).not.toBe(
				getComputedStyle(button.parentElement!).color
			);
			button.click();
			await tick();
			expect(track.clips).toHaveLength(0);
			expect(container.querySelector(remove)).toBeNull();
		}
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(project.content.timeline.getSubtitleTrack().clips).toHaveLength(1);
	} finally {
		await page.viewport(...initial);
	}
});

test('fits both mobile video toolbars without scrolling and keeps the timeline scrollable', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		const project = createProject();
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		project.content.timeline.getSubtitleTrack().clips = [
			new SubtitleClip(0, 1000, 93, 1, 0, 0, 'Verse', [], true, true),
			new SubtitleClip(1000, 2000, 93, 2, 0, 0, 'Verse', [], true, true)
		];
		project.projectEditorState.timeline.cursorPosition = 100;
		project.projectEditorState.timeline.zoom = 80;
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		for (const [width, height] of [
			[320, 640],
			[360, 800],
			[393, 873],
			[844, 390]
		]) {
			await page.viewport(width, height);
			await expect.poll(() => display.width).toBe(width);
			await tick();
			const bars = container.querySelectorAll<HTMLElement>('.timeline-toolbar');
			expect(bars).toHaveLength(2);
			expect(bars[0].querySelector('.zoom input')).toBeNull();
			expect(bars[0].querySelectorAll('.zoom button')).toHaveLength(2);
			const audio = project.content.timeline.getFirstTrack(TrackType.Audio);
			selectTimelineClip(audio, audio.clips[0].id);
			await tick();
			if (isAndroid) expect(container.querySelector('nav.mobileVideo .asset-switch')).toBeTruthy();
			else if (width < 400) expect(bars[0].querySelector('.asset-switch span')).toBeNull();
			const row = bars[0].firstElementChild!;
			expect(row.scrollWidth, String(width)).toBeLessThanOrEqual(row.clientWidth + 1);
			selectTimelineClip(audio, null);
			await tick();
			for (const bar of bars) {
				expect(bar.scrollWidth, String(width)).toBeLessThanOrEqual(bar.clientWidth + 1);
				expect(bar.scrollHeight, String(width)).toBeLessThanOrEqual(bar.clientHeight + 1);
			}
			const tracks = container.querySelector<HTMLElement>('.timeline-tracks')!;
			expect(getComputedStyle(tracks).scrollbarWidth).toBe('none');
			expect(getComputedStyle(tracks).overflowX).toBe('auto');
		}
		if (isAndroid) {
			container.querySelector<HTMLButtonElement>('[aria-label="Quick actions"]')!.click();
			await tick();
		}
		const more = container.querySelector<HTMLButtonElement>(
			isAndroid ? '.quick-actions .commands button' : 'nav.mobileVideo .more'
		)!;
		expect(more.textContent).toContain('Ayah 1');
		more.click();
		await tick();
		const verse = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(
			(item) => item.textContent?.includes('93:2')
		);
		expect(verse).toBeDefined();
		verse!.click();
		await tick();
		expect(project.projectEditorState.timeline.cursorPosition).toBe(1000);
	} finally {
		await page.viewport(...initial);
	}
});

test('keeps Android preview warm through rotation, file pickers and surface replacement', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1280, 800);
		const project = createProject();
		const editor = project.projectEditorState;
		editor.timeline.cursorPosition = 1250;
		editor.timeline.zoom = 35;
		project.content.timeline.tracks.unshift(new CustomTextTrack());
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const component = render(VideoEditor);
		component.container.style.cssText = 'width:100%;height:90vh';
		const tracks = component.container.querySelector('#timeline');
		const preview = component.container.querySelector('#preview');
		expect(tracks).toBeTruthy();
		expect(preview).toBeTruthy();
		await expect.poll(() => display.mode).toBe('expanded');
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual(['native_preview', { request: expect.objectContaining({ action: 'load' }) }]);
		vi.mocked(invoke).mockClear();

		await page.viewport(390, 844);
		await expect.poll(() => display.mode).toBe('compact');
		expect(display.orientation).toBe('portrait');
		component.container
			.querySelector<HTMLButtonElement>('.bin.tray .sources button:last-child')!
			.click();
		await expect.poll(() => component.container.querySelector('.dock.drawer')).toBeTruthy();
		const select = component.container.querySelector<HTMLButtonElement>(
			'[aria-label="Select media"]'
		)!;
		select.click();
		await expect.poll(() => select.getAttribute('aria-pressed')).toBe('true');
		await page.viewport(844, 390);
		await expect.poll(() => display.orientation).toBe('landscape');
		expect(component.container.querySelector('#timeline')).toBe(tracks);
		expect(component.container.querySelector('#preview')).toBe(preview);
		expect(component.container.querySelector('.asset-switch')?.getAttribute('aria-expanded')).toBe(
			'true'
		);
		expect(select.getAttribute('aria-pressed')).toBe('true');
		expect(globalState.getTimelineState.zoom).toBe(35);
		expect(vi.mocked(invoke).mock.calls).not.toContainEqual([
			'native_preview',
			{ request: { action: 'stop' } }
		]);

		window.dispatchEvent(new Event('qc-android-surface'));
		await expect.poll(() => previewRequests().some((r) => r.action === 'rebind')).toBe(true);
		const hidden = vi.spyOn(document, 'hidden', 'get');
		for (const replace of [false, true]) {
			vi.mocked(invoke).mockClear();
			hidden.mockReturnValue(true);
			document.dispatchEvent(new Event('visibilitychange'));
			if (replace) window.dispatchEvent(new Event('qc-android-surface'));
			hidden.mockReturnValue(false);
			document.dispatchEvent(new Event('visibilitychange'));
			await expect
				.poll(() => vi.mocked(invoke).mock.calls)
				.toContainEqual([
					'native_preview',
					{ request: expect.objectContaining({ action: 'rebind' }) }
				]);
			for (const action of ['stop', 'load']) {
				expect(vi.mocked(invoke).mock.calls).not.toContainEqual([
					'native_preview',
					{ request: expect.objectContaining({ action }) }
				]);
			}
		}
		expect(globalState.currentProject?.projectEditorState).toBe(editor);
		expect(globalState.getTimelineState.cursorPosition).toBe(1250);
		cleanup();
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual(['native_preview', { request: { action: 'stop' } }]);
	} finally {
		await page.viewport(...initial);
	}
});

test('a coarse pointer enables touch controls without switching the desktop layout', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	const touch = vi.spyOn(display, 'hasTouch', 'get').mockReturnValue(true);
	try {
		await page.viewport(390, 844);
		await expect.poll(() => display.compact).toBe(true);
		await page.viewport(1280, 800);
		await expect.poll(() => display.mode).toBe('expanded');
		expect(display.compact).toBe(false);
		expect(display.touchControls).toBe(true);
	} finally {
		touch.mockRestore();
		await page.viewport(...initial);
	}
});

test.each(['seek', 'pause-at', 'end'])(
	'only restarts at zero when the last reported end is still current (%s)',
	async (action) => {
		const { timeline, videoPreview } = createProject().projectEditorState;
		render(VideoPreviewWorkspace, { showControls: false });
		await expect.poll(() => previewRequests().some((r) => r.action === 'load')).toBe(true);
		const view = previewRequests().findLast((r) => r.action === 'view') as {
			viewRevision?: number;
		};
		const load = previewRequests().findLast((r) => r.action === 'load') as { revision?: number };
		// Le moteur n'a pas encore présenté la nouvelle image au prochain appui sur Lecture.
		vi.mocked(invoke).mockResolvedValue({
			duration: 2,
			time: 2,
			playing: false,
			viewRevision: view.viewRevision,
			presented: load.revision,
			presentation: 1,
			sampleUs: 1_999_999
		});
		await expect.poll(() => timeline.cursorPosition).toBe(2000);
		if (action === 'seek') timeline.movePreviewTo = timeline.cursorPosition = 1250;
		if (action === 'pause-at') videoPreview.pauseAt(1250);
		if (action !== 'end')
			await expect.poll(() => previewRequests().some((r) => r.action === action)).toBe(true);
		videoPreview.togglePlayPause();
		await expect.poll(() => previewRequests().some((r) => r.action === 'toggle')).toBe(true);
		const positions = previewRequests().filter(
			(r) => r.action === 'seek' || r.action === 'pause-at'
		);
		expect(positions).toMatchObject([
			action === 'end' ? { action: 'seek', time: 0 } : { action, time: 1.25 }
		]);
	}
);

test('replays the same passage from its first millisecond without pausing another seek', async () => {
	createProject();
	render(VideoPreviewWorkspace, { showControls: false });
	const calls = vi.mocked(invoke).mock.calls;
	await expect
		.poll(() => calls)
		.toContainEqual([
			'native_preview',
			{
				request: expect.objectContaining({ action: 'load' })
			}
		]);
	const player = globalState.getVideoPreviewState;
	player.playFrom(0);
	await expect.poll(() => previewRequests().filter((r) => r.action === 'play')).toHaveLength(1);
	player.isPlaying = true;
	player.playFrom(0);
	await expect.poll(() => previewRequests().filter((r) => r.action === 'play')).toHaveLength(2);
	expect(previewRequests().some((r) => r.action === 'seek' || r.action === 'toggle')).toBe(false);
	expect(calls).toContainEqual([
		'native_preview',
		{ request: expect.objectContaining({ action: 'play', time: 0 }) }
	]);
});

test('keeps all preview layers and avoids repainting while a preset is rendered offscreen', async () => {
	createProject();
	const library = globalState.presetLibrary;
	const originalSelection = library.publication;
	captionLayers.push('arabic', 'custom:3', 'custom:42');
	try {
		library.publication = globalState.getVideoStyle.exportStylesData(new Set([42]));
		library.publishMode = true;
		render(VideoPreviewWorkspace, { showControls: false });
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual([
				'native_preview',
				{
					request: expect.objectContaining({
						action: 'load',
						captions: [{ rows: captionLayers.map((id) => ({ id, runs: [] })) }]
					})
				}
			]);
		library.publishMode = false;
		await new Promise(requestAnimationFrame);
		expect(vi.mocked(invoke).mock.calls).not.toContainEqual([
			'native_preview',
			{ request: expect.objectContaining({ action: 'paint' }) }
		]);
	} finally {
		captionLayers.length = 0;
		library.publishMode = false;
		library.publication = originalSelection;
	}
});

test('routes Space from the timeline ruler and tracks while preserving nested buttons', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		globalState.uiState.showVideoPreview = true;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual(['native_preview', { request: expect.objectContaining({ action: 'load' }) }]);
		for (const selector of ['.ruler-content', '.tracks-content']) {
			const surface = container.querySelector<HTMLElement>(selector)!;
			surface.focus();
			expect(document.activeElement === surface).toBe(true);
			vi.mocked(invoke).mockClear();
			const space = new KeyboardEvent('keydown', {
				key: ' ',
				code: 'Space',
				bubbles: true,
				cancelable: true
			});
			surface.dispatchEvent(space);
			expect(space.defaultPrevented).toBe(desktopShortcuts);
			await expectPlaybackToggle();
		}
		const button = container.querySelector<HTMLButtonElement>('.ruler-content button')!;
		const press = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
		button.dispatchEvent(press);
		expect(press.defaultPrevented).toBe(false);
	} finally {
		await page.viewport(initial[0], initial[1]);
	}
});

test('holds a mobile transition, previews a full-clip overlap and undoes both edits together', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(393, 873);
		await expect.poll(() => display.compact).toBe(true);
		const project = createProject();
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const confirm = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
		const track = project.content.timeline.getFirstTrack(TrackType.Video);
		const incoming = new AssetClip(2000, 4000, 1);
		track.clips = [new AssetClip(0, 2000, 1), incoming];
		project.projectEditorState.timeline.zoom = 60;
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await page.getByRole('button', { name: 'Transitions', exact: true }).click();
		await tick();
		const item = container.querySelector('[data-transition-effect="cross-dissolve"]')!;
		const touch = { pointerType: 'touch', isPrimary: true, pointerId: 7, bubbles: true };
		item.dispatchEvent(new PointerEvent('pointerdown', touch));
		await expect.poll(() => container.querySelector('.drawer:not([hidden])')).toBeNull();
		const box = container
			.querySelector('[data-edit-clip="' + incoming.id + '"]')!
			.getBoundingClientRect();
		const point = { ...touch, clientX: box.left + 1, clientY: box.top + box.height / 2 };
		document.dispatchEvent(new PointerEvent('pointermove', point));
		await tick();
		expect(container.querySelector('[data-transition-draft]')).not.toBeNull();
		expect(incoming.startTime).toBe(2000);
		document.dispatchEvent(new PointerEvent('pointerup', point));
		await expect.poll(() => track.transitions.length).toBe(1);
		expect(confirm).toHaveBeenCalledOnce();
		expect(incoming.startTime).toBeLessThan(2000);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(track.transitions).toEqual([]);
		expect(track.clips.map((clip) => [clip.startTime, clip.endTime])).toEqual([
			[0, 2000],
			[2000, 4000]
		]);
	} finally {
		await page.viewport(...initial);
	}
});

test('drops a transition at a cut, keeps the clips in place and undoes the change', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		globalState.uiState.showVideoPreview = true;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const track = project.content.timeline.getFirstTrack(TrackType.Video);
		const outgoing = new AssetClip(0, 600, 1);
		const incoming = new AssetClip(600, 1300, 1);
		incoming.sourceStartTime = 500;
		track.clips = [outgoing, incoming];
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		const item = container.querySelector<HTMLElement>('[data-transition-effect="cross-dissolve"]');
		expect(item).not.toBeNull();
		const rect = item!.getBoundingClientRect();
		for (const position of [0.25, 0.75]) {
			const previous = transitionUi.hover?.time;
			item!.dispatchEvent(
				new PointerEvent('pointermove', {
					pointerType: 'mouse',
					clientX: rect.left + rect.width * position
				})
			);
			expect(transitionUi.hover?.time).toBeGreaterThan(previous ?? -1);
		}
		item!.dispatchEvent(new PointerEvent('pointerleave'));
		expect(transitionUi.hover).toBeUndefined();
		expect(track.transitions).toHaveLength(0);
		const clip = container.querySelector('[data-edit-clip="' + incoming.id + '"]')!;
		const point = clip.getBoundingClientRect();
		item!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
		const drag = {
			bubbles: true,
			cancelable: true,
			clientX: point.left + 1,
			clientY: point.top + point.height / 2
		};
		document.dispatchEvent(new PointerEvent('pointermove', drag));
		await tick();
		expect(container.querySelector('[data-transition-draft]')).not.toBeNull();
		for (const event of [new PointerEvent('pointercancel', drag), new Event('blur')]) {
			if (event.type === 'blur') window.dispatchEvent(event);
			else document.dispatchEvent(event);
			await tick();
			expect(container.querySelector('[data-transition-draft]')).toBeNull();
			expect(track.transitions).toEqual([]);
			expect(ProjectHistoryManager.undo()).toBe(false);
			item!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
			document.dispatchEvent(new PointerEvent('pointermove', drag));
			await tick();
		}
		document.dispatchEvent(new PointerEvent('pointerup', drag));
		await tick();
		expect(track.transitions).toMatchObject([
			{ effect: 'cross-dissolve', outgoingId: outgoing.id, incomingId: incoming.id, duration: 1000 }
		]);
		expect([outgoing.startTime, outgoing.endTime, incoming.startTime, incoming.endTime]).toEqual([
			0, 600, 600, 1300
		]);
		const effect = container.querySelector<HTMLButtonElement>(
			'[data-transition-outgoing] .effect'
		)!;
		effect.click();
		container
			.querySelector('.ruler-content')!
			.dispatchEvent(
				new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: point.left + 5 })
			);
		await tick();
		expect(project.projectEditorState.timeline.wasCursorDragged).toBe(true);
		expect(effect.ariaPressed).toBe('true');

		selectTimelineClip(track, outgoing.id);
		selectTimelineClip(track, incoming.id, true);
		const original = container.querySelector<HTMLElement>('[data-transition-outgoing]')!.style.left;
		const down = { ...drag, pointerId: 5, pointerType: 'mouse', clientX: point.left + 10 };
		clip.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientX: down.clientX + 100 })
		);
		await vi.waitFor(() => {
			const bands = container.querySelectorAll<HTMLElement>('[data-transition-outgoing]');
			expect(bands).toHaveLength(1);
			expect(parseFloat(bands[0].style.left) - parseFloat(original)).toBeCloseTo(100, 0);
			const moving = container.querySelector('.projected.moving')!;
			expect(Number(getComputedStyle(bands[0].parentElement!).zIndex)).toBeGreaterThan(
				Number(getComputedStyle(moving).zIndex)
			);
		});
		expect(outgoing.startTime).toBe(0);
		document.dispatchEvent(new PointerEvent('pointercancel', down));
		await tick();
		expect(container.querySelector<HTMLElement>('[data-transition-outgoing]')!.style.left).toBe(
			original
		);
		expect(ProjectHistoryManager.undo()).toBe(true);
		await tick();
		expect(track.transitions).toEqual([]);
		expect(container.querySelector('[data-transition-outgoing]')).toBeNull();
	} finally {
		await page.viewport(initial[0], initial[1]);
	}
});

test('keeps only the latest video hover position while a frame is being rendered', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	let release: () => void = () => {};
	const rendering = new Promise<void>((resolve) => (release = resolve));
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		globalState.uiState.showVideoPreview = true;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const track = project.content.timeline.getFirstTrack(TrackType.Video);
		const incoming = new AssetClip(600, 1300, 1);
		incoming.sourceStartTime = 500;
		track.clips = [new AssetClip(0, 600, 1), incoming];
		project.projectEditorState.timeline.cursorPosition = 600;
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await expect.poll(() => previewRequests().some(({ action }) => action === 'load')).toBe(true);
		const item = container.querySelector('[data-transition-effect="cross-dissolve"]')!;
		const rect = item.getBoundingClientRect();
		vi.mocked(invoke).mockImplementation(async (_, args) => {
			if ((args as { request?: { scrub?: boolean } })?.request?.scrub) await rendering;
			return { duration: 2, time: 0, playing: false, error: '' };
		});
		for (const fraction of [0.1, 0.3, 0.5, 0.8]) {
			item.dispatchEvent(
				new PointerEvent('pointermove', {
					bubbles: true,
					pointerType: 'mouse',
					clientX: rect.left + rect.width * fraction
				})
			);
			if (fraction === 0.1)
				await expect
					.poll(() => previewRequests())
					.toContainEqual(expect.objectContaining({ action: 'load', scrub: true }));
			await new Promise(requestAnimationFrame);
		}
		expect(previewRequests().filter(({ action }) => action === 'seek')).toHaveLength(0);
		release();
		await expect
			.poll(() => previewRequests().filter(({ action }) => action === 'seek'))
			.toEqual([expect.objectContaining({ scrub: true, time: expect.closeTo(0.9, 2) })]);
		item.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
		await expect
			.poll(() =>
				previewRequests()
					.filter(({ action }) => action === 'load')
					.at(-1)
			)
			.toMatchObject({ time: 0.6, scrub: false });
		expect(track.transitions).toEqual([]);
		expect(project.projectEditorState.timeline.cursorPosition).toBe(600);
	} finally {
		release();
		await page.viewport(initial[0], initial[1]);
	}
});

test('auditions an audio transition on hover without editing the project or moving the cursor', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		globalState.uiState.showVideoPreview = true;
		project.content.assets[0].type = AssetType.Audio;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const track = project.content.timeline.getFirstTrack(TrackType.Audio);
		const incoming = new AssetClip(600, 1300, 1);
		incoming.sourceStartTime = 500;
		track.clips = [new AssetClip(0, 600, 1), incoming];
		project.projectEditorState.timeline.cursorPosition = 600;
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await expect.poll(() => previewRequests().some(({ action }) => action === 'load')).toBe(true);
		const item = container.querySelector('[data-transition-effect="cross-fade-plus-3db"]')!;
		item.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
		await expect
			.poll(() => previewRequests())
			.toContainEqual(expect.objectContaining({ action: 'load', time: 0.1, auditionEnd: 1.1 }));
		expect(track.transitions).toEqual([]);
		expect(project.projectEditorState.timeline.cursorPosition).toBe(600);
		item.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
		await expect
			.poll(() => previewRequests())
			.toContainEqual(expect.objectContaining({ action: 'pause-audition' }));
		await expect
			.poll(() =>
				previewRequests()
					.filter(({ action }) => action === 'load')
					.at(-1)
			)
			.toMatchObject({ time: 0.6, auditionEnd: undefined });
		vi.mocked(invoke).mockClear();
		item.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
		await expect
			.poll(() => previewRequests())
			.toContainEqual(expect.objectContaining({ action: 'load', auditionEnd: 1.1 }));
		container.querySelector<HTMLButtonElement>('[aria-label="Play/Pause"]')!.click();
		await expect
			.poll(() =>
				previewRequests()
					.filter(({ action }) => action === 'load' || action === 'play')
					.slice(-2)
			)
			.toEqual([
				expect.objectContaining({ action: 'load', time: 0.6, auditionEnd: undefined }),
				expect.objectContaining({ action: 'play', time: 0.6 })
			]);
	} finally {
		await page.viewport(initial[0], initial[1]);
	}
});

test('hides recitation imports when moving from a recitation to a speech project', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await page.getByRole('button', { name: 'Quran recitation', exact: true }).click();
		globalState.currentProject = new Project(
			new ProjectDetail('Speech', '', undefined, undefined, null, null, 'speech'),
			await ProjectContent.getDefaultProjectContent('speech')
		);
		await tick();
		expect(container.textContent).not.toContain('Quran recitation');
		expect(container.textContent).not.toContain('Start with the recitation');
		await expect
			.element(page.getByRole('button', { name: 'Stock Media', exact: true }))
			.toHaveAttribute('aria-pressed', 'true');
		container.querySelector<HTMLButtonElement>('.import button[aria-haspopup="menu"]')!.click();
		await expect
			.poll(() =>
				Array.from(document.querySelectorAll('[role=menuitem]'), (node) => node.textContent?.trim())
			)
			.toEqual(capabilities.youtubeDownload ? ['Local files', 'From link'] : ['Local files']);
	} finally {
		await page.viewport(initial[0], initial[1]);
	}
});

test('shares the library split and timeline height across projects', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		const layout = globalState.settings!.persistentUiState.projectEditorLayout;
		project.content.timeline.tracks.push(new AssetTrack(TrackType.Audio));
		expect(layout.timelineHeight).toBe(0);
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';

		const panel = container.querySelector('#video-lower-panel')!;
		const timeline = container.querySelector('.timeline-section')!;
		const divider = container.querySelector('[data-testid="video-panel-height-resizer"]')!;
		const initialHeight = timeline.getBoundingClientRect().height;
		expect(initialHeight).toBeCloseTo(306, 0);
		const initialPanel = panel.getBoundingClientRect().height;
		expect(initialPanel).toBeCloseTo((container.clientHeight - 307) * 0.4, 0);
		const start = divider.getBoundingClientRect().top;
		divider.dispatchEvent(
			new PointerEvent('pointerdown', { button: 0, clientY: start, bubbles: true })
		);
		document.dispatchEvent(new PointerEvent('pointermove', { clientY: start - 80 }));
		document.dispatchEvent(new PointerEvent('pointerup'));
		await tick();
		expect(panel.getBoundingClientRect().height).toBeCloseTo(initialPanel + 80, 0);
		expect(timeline.getBoundingClientRect().height).toBeCloseTo(initialHeight, 0);
		for (const pane of container.querySelectorAll<HTMLElement>('[data-pane]')) {
			const rows = pane.querySelectorAll<HTMLElement>('[data-lane]');
			expect(rows).toHaveLength(2);
			await expect
				.poll(() =>
					Math.abs(rows[1].getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom)
				)
				.toBeLessThan(1);
			// Android reserves extra height for the subtitle lane while the video lane is empty.
			if (isAndroid && pane.dataset.pane === 'picture') {
				expect(rows[1].classList.contains('emptyVideo')).toBe(true);
				expect(rows[1].clientHeight).toBe(36);
				expect(rows[1].clientHeight).toBeLessThan(rows[0].clientHeight);
			} else {
				expect(rows[0].clientHeight).toBe(rows[1].clientHeight);
			}
		}
		project.content.timeline.getSubtitleTrack().height = 60;
		project.content.timeline.getFirstTrack(TrackType.Video).height = 140;
		layout.timelineHeight = 460;
		await tick();
		expect(panel.getBoundingClientRect().height).toBeCloseTo(
			((container.clientHeight - 461) * layout.libraryHeightPercent) / 100,
			0
		);
		const picture = container.querySelectorAll<HTMLElement>('[data-pane=picture] [data-lane]');
		await expect
			.poll(() => picture[0].offsetHeight / (picture[0].offsetHeight + picture[1].offsetHeight))
			.toBeCloseTo(0.3, 2);

		expect(Settings.save).toHaveBeenCalled();
		const next = createProject();
		vi.spyOn(next.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		await tick();
		expect(panel.getBoundingClientRect().height).toBeCloseTo(
			((container.clientHeight - 461) * layout.libraryHeightPercent) / 100,
			0
		);
		expect(timeline.getBoundingClientRect().height).toBeCloseTo(460, 0);
		globalState.currentProject = project;
		await tick();
		expect(timeline.getBoundingClientRect().height).toBeCloseTo(460, 0);

		await page.viewport(390, 844);
		await expect.poll(() => container.querySelector('#video-lower-panel')).toBeNull();
	} finally {
		await page.viewport(initial[0], initial[1]);
	}
});

test('inspects the selected stream, edits local keys and keeps the preview mounted on resize and mobile', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
		globalState.uiState.showVideoPreview = true;
		const { timeline } = project.content;
		const video = timeline.getFirstTrack(TrackType.Video);
		const audio = timeline.getFirstTrack(TrackType.Audio);
		const clip = new AssetClip(100, 1900, 1);
		video.clips = [clip];
		clip.linkId = audio.clips[0].linkId = 42;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		await expect
			.poll(() => container.querySelector('[data-testid="inspector-resizer"]'))
			.toBeTruthy();
		const viewer = container.querySelector('#preview');
		const timelineNode = container.querySelector('#timeline');
		await page
			.elementLocator(container.querySelector('[data-edit-clip="' + clip.id + '"]')!)
			.click();
		project.projectEditorState.timeline.cursorPosition = 300;
		await tick();
		const field = container.querySelector<HTMLInputElement>(
			'[data-property=zoom] input[type=number]'
		)!;
		const position = container.querySelector<HTMLElement>('[data-property=position]')!;
		const fields = position.querySelectorAll<HTMLInputElement>('input[type=number]');
		expect(fields).toHaveLength(2);
		expect(fields[0].getBoundingClientRect().top).toBe(fields[1].getBoundingClientRect().top);
		expect(position.querySelectorAll('.keyframe-toggle')).toHaveLength(1);
		const rotation = container.querySelector('[data-property=rotation] input[type=range]')!;
		expect(rotation.getBoundingClientRect().width).toBeGreaterThan(100);
		const diamond = container.querySelector<HTMLButtonElement>(
			'[data-property=zoom] .keyframe-toggle'
		)!;
		diamond.click();
		await tick();
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 100 }]);
		project.projectEditorState.timeline.cursorPosition = 1300;
		await tick();
		field.value = '160';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		field.dispatchEvent(new Event('change', { bubbles: true }));
		await tick();
		expect(clip.curves.zoomY).toEqual([
			{ time: 200, value: 100 },
			{ time: 1200, value: 160 }
		]);
		expect(clip.curves.zoomX).toEqual(clip.curves.zoomY);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(clip.curves.zoomY).toHaveLength(1);
		expect(ProjectHistoryManager.redo()).toBe(true);
		project.projectEditorState.timeline.cursorPosition = 800;
		await tick();
		expect(field.valueAsNumber).toBe(130);
		diamond.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		await tick();
		const modes = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
		expect(modes).toHaveLength(5);
		modes[4].click();
		await tick();
		expect(clip.curves.zoomX?.[0].easing).toBe('instant');
		expect(clip.curves.zoomY?.[0].easing).toBe('instant');
		expect(field.valueAsNumber).toBe(100);
		expect(ProjectHistoryManager.undo()).toBe(true);
		await tick();
		expect(field.valueAsNumber).toBe(130);
		const prev = container.querySelector<HTMLButtonElement>('[data-property=zoom] .keyframe-nav')!;
		prev.click();
		expect(globalState.getTimelineState.movePreviewTo).toBe(300);
		await tick();
		expect(globalState.getTimelineState.cursorPosition).toBe(300);
		const marker = container.querySelector<HTMLButtonElement>(
			'[data-edit-clip] [data-keyframe-marker]'
		)!;
		await page.elementLocator(marker).click();
		const axes = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
		expect(axes).toHaveLength(2);
		axes[1].click();
		await tick();
		expect(globalState.getTimelineState.cursorPosition).toBe(300);
		expect(document.activeElement).toBe(
			container.querySelectorAll('[data-property=zoom] input[type=number]')[1]
		);
		const before = container.querySelector('aside.inspector')!.getBoundingClientRect();
		const divider = container.querySelector<HTMLElement>('[data-testid="inspector-resizer"]')!;
		divider.dispatchEvent(
			new PointerEvent('pointerdown', { button: 0, clientX: 800, bubbles: true })
		);
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 760, bubbles: true }));
		document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		await tick();
		expect(
			container.querySelector('aside.inspector')!.getBoundingClientRect().width
		).toBeGreaterThan(before.width);
		container.querySelector<HTMLButtonElement>('[data-property=zoom] .reset')!.click();
		await tick();
		expect(clip.curves.zoomX).toBeUndefined();
		expect(clip.curves.zoomY).toBeUndefined();
		const link = container.querySelector<HTMLButtonElement>('[data-property=zoom] .mini')!;
		link.click();
		await tick();
		diamond.click();
		await tick();
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 100 }]);
		expect(clip.curves.zoomY).toEqual(clip.curves.zoomX);
		expect(container.querySelectorAll('[data-property=zoom] .keyframe-toggle')).toHaveLength(1);
		const pointer = { pointerId: 7, isPrimary: true, pointerType: 'mouse', bubbles: true };
		field.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, clientX: 100 }));
		window.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 130 }));
		await tick();
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 115 }]);
		window.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 150 }));
		window.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientX: 150 }));
		await tick();
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 125 }]);
		expect(clip.curves.zoomY).toEqual([{ time: 200, value: 100 }]);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 100 }]);
		expect(ProjectHistoryManager.redo()).toBe(true);
		expect(clip.curves.zoomX).toEqual([{ time: 200, value: 125 }]);
		diamond.click();
		await tick();
		expect(clip.curves.zoomX).toBeUndefined();
		expect(clip.curves.zoomY).toBeUndefined();
		video.locked = true;
		await tick();
		expect(field.matches(':disabled')).toBe(true);
		await page
			.elementLocator(container.querySelector('[data-edit-clip="' + audio.clips[0].id + '"]')!)
			.click();
		await tick();
		expect(container.querySelector('[data-property=balance]')).toBeTruthy();
		expect(container.querySelector('[data-property=zoom]')).toBeNull();
		expect(container.querySelector('aside.inspector button[aria-label="Close"]')).toBeNull();
		inspector.open = false;
		await tick();
		expect(container.querySelector('aside.inspector')).toBeNull();
		await page.viewport(390, 844);
		await expect.poll(() => display.compact).toBe(true);
		container.querySelector<HTMLButtonElement>('.inspector-switch')!.click();
		await tick();
		const panel = container.querySelector<HTMLElement>('.drawer .inspector')!;
		expect(panel.querySelector('[data-property=volumePercent]')).toBeTruthy();
		expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
		expect(container.querySelector('#preview')).toBe(viewer);
		expect(container.querySelector('#timeline')).toBe(timelineNode);
	} finally {
		await page.viewport(...initial);
	}
});

test('drops a title on a text lane, edits its content and undoes both changes', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	try {
		await page.viewport(1440, 900);
		const project = createProject();
		const track = new CustomTextTrack();
		project.content.timeline.tracks.unshift(track);
		globalState.uiState.showVideoPreview = true;
		vi.spyOn(project.content.assets[0], 'checkExistence').mockResolvedValue(undefined);
		ProjectHistoryManager.resetForCurrentProject();
		const { container } = render(VideoEditor);
		container.style.cssText = 'width:100%;height:90vh';
		const tab = container.querySelector<HTMLButtonElement>('[data-text-library]');
		expect(tab).toBeTruthy();
		tab!.click();
		await tick();
		const item = container.querySelector<HTMLElement>('[data-text-template=title]')!;
		const body = container.querySelector<HTMLElement>('[data-kind=CustomClip] .lane-body')!;
		const rect = body.getBoundingClientRect();
		const drag = {
			bubbles: true,
			cancelable: true,
			clientX: rect.left + 230,
			clientY: rect.top + rect.height / 2
		};
		item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
		document.dispatchEvent(new PointerEvent('pointermove', drag));
		await tick();
		expect(container.querySelector('[data-text-draft]')).toBeTruthy();
		document.dispatchEvent(new PointerEvent('pointerup', drag));
		await vi.waitFor(() => expect(track.clips.length).toBe(1));
		const text = container.querySelector<HTMLTextAreaElement>('[data-text-content]')!;
		expect(text).toBeTruthy();
		expect(container.querySelector('.scope button')?.getAttribute('aria-pressed')).toBe('true');
		const before = text.value;
		text.value = 'New title';
		text.dispatchEvent(new Event('input', { bubbles: true }));
		text.dispatchEvent(new Event('change', { bubbles: true }));
		await tick();
		expect(text.value).toBe('New title');
		expect(ProjectHistoryManager.undo()).toBe(true);
		await tick();
		expect(text.value).toBe(before);
		expect(ProjectHistoryManager.undo()).toBe(true);
		expect(track.clips.length).toBe(0);
		await tick();
		const basic = container.querySelector<HTMLElement>('[data-text-template=basic]')!;
		const tracks = project.content.timeline.tracks;
		const original = tracks.length;
		for (const cancel of [true, false]) {
			const lane = container.querySelector<HTMLElement>('[data-kind=CustomClip]')!;
			const edge = { ...drag, clientY: lane.getBoundingClientRect().top + (cancel ? 3 : -3) };
			basic.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
			document.dispatchEvent(new PointerEvent('pointermove', edge));
			await tick();
			const preview = container.querySelector<HTMLElement>('[data-provisional]')!;
			expect(preview.querySelector('[data-text-draft]')).toBeTruthy();
			expect(preview.nextElementSibling).toBe(lane);
			expect(tracks).toHaveLength(original);
			document.dispatchEvent(new PointerEvent(cancel ? 'pointercancel' : 'pointerup', edge));
			await tick();
			expect(container.querySelector('[data-provisional]')).toBeNull();
			if (!cancel) {
				const added = tracks[tracks.indexOf(track) - 1];
				expect(added.id).toBe(Number(preview.dataset.lane));
				expect(added.clips).toHaveLength(1);
				expect(track.clips).toHaveLength(0);
				expect(ProjectHistoryManager.undo()).toBe(true);
				await tick();
			}
			expect(tracks).toHaveLength(original);
		}
		for (const [kind, tag] of [
			['verse', '<surah>:<verse>'],
			['surah', '<transliteration>']
		]) {
			container.querySelector<HTMLButtonElement>('[data-text-template=' + kind + ']')!.click();
			await tick();
			expect(container.querySelector<HTMLTextAreaElement>('[data-text-content]')!.value).toBe(tag);
			expect(ProjectHistoryManager.undo()).toBe(true);
			await tick();
		}
	} finally {
		await page.viewport(...initial);
	}
});
