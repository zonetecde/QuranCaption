import '../../../../../../src/app.css';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { invoke } from '@tauri-apps/api/core';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import {
	transitionUi,
	builtInTransition,
	previewTransition
} from '$lib/components/projectEditor/timeline/timelineTransitions.svelte';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetType, TrackType } from '$lib/classes/enums';
import { Duration } from '$lib/classes/timeline/Duration';
import { AssetClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { textPart } from '$lib/core/speechParts';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import VideoPreviewWorkspace from '$lib/components/projectEditor/videoPreview/VideoPreviewWorkspace.svelte';
import {
	projectGeometry,
	type FrameGeometry
} from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';
import { previewSize } from '$lib/render/previewSize';

vi.mock('@tauri-apps/api/event', () => ({ listen: async () => vi.fn() }));
vi.mock('@tauri-apps/api/core', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(),
	convertFileSrc: (path: string) => path
}));

const settings = globalState.settings;
const diagnostic = 'qc.previewGeometry';
const scene: FrameGeometry = {
	width: 1920,
	height: 1080,
	layers: [
		{
			id: 'arabic',
			transform: [1, 0, 0, 1, 960, 540],
			frame: [-200, -100, 400, 200],
			ink: [-100, -50, 200, 100],
			opacity: 1,
			collisionY: 20,
			background: [-150, -80, 300, 160]
		}
	]
};

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	vi.mocked(invoke).mockReset().mockResolvedValue({ error: '' });
});
afterEach(() => {
	cleanup();
	transitionUi.hover = undefined;
	sessionStorage.removeItem(diagnostic);
	globalState.currentProject = null;
	globalState.settings = settings;
	vi.restoreAllMocks();
});

/** @param {'recitation'|'speech'} kind Projet réel sans décodeur média.
 * @returns {Promise<Project>} Document prêt pour le montage.
 */
async function prepare(kind: 'recitation' | 'speech') {
	const content = await ProjectContent.getDefaultProjectContent(kind);
	const project = new Project(
		new ProjectDetail('Preview', 'Reciter', undefined, undefined, undefined, null, null, kind),
		content
	);
	const clip =
		kind === 'speech'
			? new SpeechClip(0, 2000, [textPart('درس Speech')])
			: new PredefinedSubtitleClip(0, 2000, 'Other', 'نص');
	content.timeline.getSubtitleTrack().clips = [clip];
	project.projectEditorState.timeline.cursorPosition = 500;
	globalState.currentProject = project;
	return project;
}

test('masks actual subtitle, banner and background independently of the editor language', async () => {
	const project = await prepare('recitation');
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('ayah-container-image', 'banniere_1.png');
	styles.setStyle('always-show', true);
	const custom = await VideoStyleFactory.createCustomCategory('image');
	custom.getStyle('always-show')!.value = true;
	custom.getStyle('opacity')!.value = 1;
	custom.getStyle('filepath')!.value = '/ayah-container/banniere_1.png';
	project.content.timeline.getCustomClipTrack()!.addCustomClip(custom, 'image');
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	const image = container.querySelector<HTMLImageElement>('[data-overlay-layer="ayah"] img')!;
	const customLayer = container.querySelector<HTMLElement>('[data-overlay-layer^="custom:"]')!;
	expect(customLayer.style.opacity).toBe('1');
	expect(getComputedStyle(customLayer).opacity).toBe('0');
	expect(getComputedStyle(customLayer).pointerEvents).toBe('none');
	const names = new Set();
	for (const locale of ['en', 'ar', 'fr', 'id'] as const) {
		loadLocale(locale);
		setLocale(locale);
		await tick();
		names.add(image.alt);
		expect(getComputedStyle(image).opacity).toBe('0');
	}
	expect(names.size).toBeGreaterThan(1);
	const text = container.querySelector(
		'#subtitles-container .subtitle > span:not(.subtitle-resize-frame)'
	)!;
	expect(text.textContent).toContain('نص');
	expect(getComputedStyle(text).opacity).toBe('0');
	expect(getComputedStyle(container.querySelector('#subtitles-backgrounds')!).opacity).toBe('0');
	expect(container.querySelector('[data-preview-geometry]')).toBeNull();
});

test.each(['recitation', 'speech'] as const)(
	'uses only presented frames after paint, seek and surface replacement (%s)',
	async (kind) => {
		const project = await prepare(kind);
		sessionStorage.setItem(diagnostic, '1');
		let revision = 0,
			viewRevision = 0;
		let response: object = {};
		vi.mocked(invoke).mockImplementation(async (_, args) => {
			const request = (
				args as { request?: { action: string; revision?: number; viewRevision?: number } }
			)?.request;
			if (request?.revision) revision = request.revision;
			if (request?.viewRevision) viewRevision = request.viewRevision;
			return { error: '', time: 0.5, duration: 2, playing: false, ...response } as never;
		});
		const { container } = render(VideoPreviewWorkspace, { showControls: false });
		/** @returns {Element|null} Cadre de la source. */
		const box = () => container.querySelector('[data-native-layer="arabic"]');
		await expect.poll(() => revision).toBeGreaterThan(0);
		expect(box()).toBeNull();
		const first = {
			presented: revision,
			viewRevision,
			presentation: 1,
			sampleUs: 500000,
			geometryId: 1,
			geometry: scene
		};
		response = first;
		await expect.poll(box).toBeTruthy();
		expect(box()?.getAttribute('transform')).toBe('matrix(1 0 0 1 960 540)');
		expect(box()?.querySelectorAll('rect')).toHaveLength(3);
		expect(getComputedStyle(box()!).pointerEvents).toBe('none');
		response = { ...first, presentation: 2, geometry: undefined };
		await expect
			.poll(() => vi.mocked(invoke).mock.calls)
			.toContainEqual(['native_preview', { request: { action: 'status', knownGeometry: 1 } }]);
		expect(box()).toBeTruthy();
		project.content.videoStyle.getStylesOfTarget('arabic').setStyle('font-size', 68);
		await expect.poll(() => revision).toBeGreaterThan(first.presented);
		expect(box()).toBeNull();
		// Couleur ou taille modifiée, emprises finales identiques, aucune retransmission nécessaire.
		response = { ...first, presented: revision, presentation: 3, geometry: undefined };
		await expect.poll(box).toBeTruthy();
		const previous = revision;
		project.projectEditorState.timeline.movePreviewTo = 1100;
		await expect.poll(() => revision).toBeGreaterThan(previous);
		expect(box()).toBeNull();
		response = { ...first, presented: revision, presentation: 4, sampleUs: 1100000 };
		await expect.poll(box).toBeTruthy();
		const seekRevision = revision;
		window.dispatchEvent(new Event('qc-surface'));
		await expect.poll(() => revision).toBeGreaterThan(seekRevision);
		await expect.poll(() => viewRevision).toBeGreaterThan(first.viewRevision);
		expect(box()).toBeNull();
		response = { ...first, presented: revision, viewRevision, presentation: 1 };
		await expect.poll(box).toBeTruthy();
		response = {
			...first,
			presented: revision,
			viewRevision,
			presentation: 2,
			geometryId: 2,
			geometry: { ...scene, layers: [] }
		};
		await expect.poll(box).toBeNull();
		const previousView = viewRevision;
		globalState.getVideoPreviewState.isFullscreen = true;
		await expect.poll(() => viewRevision).toBeGreaterThan(previousView);
		response = { ...first, presented: revision, viewRevision, presentation: 3 };
		await expect.poll(box).toBeTruthy();
		const previousProject = revision;
		const detail = new ProjectDetail(
			'Reopened',
			'Reciter',
			undefined,
			undefined,
			undefined,
			null,
			null,
			kind
		);
		detail.id = project.detail.id;
		globalState.currentProject = new Project(
			detail,
			await ProjectContent.getDefaultProjectContent(kind)
		);
		await expect.poll(() => revision).toBeGreaterThan(previousProject);
		expect(box()).toBeNull();
	}
);

test('maps rotated ink to clipped screen coordinates once and respects native paint order', () => {
	const base = scene.layers[0];
	const view = { size: [1800, 1200], rect: [-100, 200, 960, 540], clip: [0, 200, 860, 740] };
	const projection = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'ayah', ink: [-960, -540, 1920, 1080], background: null },
				{ ...base, id: 'English', background: null },
				{
					...base,
					id: 'custom:5',
					transform: [0, 2, -2, 0, 960, 540],
					ink: [-100, -20, 200, 40],
					background: null
				},
				{ ...base, id: 'arabic', opacity: 0 }
			]
		},
		view,
		2
	);
	expect(projection.hit(190, 235)).toBe('custom:5');
	expect(projection.hit(210, 235)).toBe('English');
	expect(projection.hit(1, 235)).toBe('ayah');
	expect(projection.hit(-1, 235)).toBeUndefined();
	expect(projection.layers.at(-1)?.rect.toJSON()).toMatchObject({
		left: 180,
		top: 185,
		width: 20,
		height: 100
	});
	expect(previewSize({ width: 1080, height: 1920 })).toEqual([608, 1080]);
	expect(previewSize({ width: 3840, height: 2160 })).toEqual([1920, 1080]);
	expect(previewSize({ width: 2400, height: 1000 })).toEqual([1920, 800]);
});

test('keeps calligraphy and title selectable as one layer without filling the gap', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const projection = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'reciter-name:arabic', transform: [1, 0, 0, 1, 960, 300], background: null },
				{ ...base, id: 'reciter-name', background: null },
				{ ...base, id: 'video-frame' }
			]
		},
		view,
		1
	);
	expect(projection.layers).toHaveLength(1);
	expect(projection.layers[0].rect.height).toBe(340);
	expect(projection.hit(960, 300)).toBe('reciter-name');
	expect(projection.hit(960, 540)).toBe('reciter-name');
	expect(projection.hit(960, 420)).toBeUndefined();
});

test('keeps the cursor independent from the displayed transition and rejects stale hover frames', async () => {
	const project = await prepare('recitation');
	const asset = new Asset();
	asset.id = 1;
	asset.filePath = '/test.mp4';
	asset.fileName = 'test.mp4';
	asset.type = AssetType.Video;
	asset.duration = new Duration(2000);
	project.content.assets.push(asset);
	const track = project.content.timeline.getFirstTrack(TrackType.Video);
	const incoming = new AssetClip(500, 1200, 1);
	incoming.sourceStartTime = 500;
	track.clips = [new AssetClip(0, 500, 1), incoming];
	sessionStorage.setItem(diagnostic, '1');
	let revision = 0,
		viewRevision = 0;
	let presented = 0;
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const request = (args as { request?: { revision?: number; viewRevision?: number } })?.request;
		if (request?.revision) revision = request.revision;
		if (request?.viewRevision) viewRevision = request.viewRevision;
		return {
			error: '',
			time: transitionUi.hover ? 0.7 : 0.5,
			duration: 2,
			playing: false,
			viewRevision,
			presented,
			presentation: presented,
			geometryId: presented,
			sampleUs: transitionUi.hover ? 700000 : 500000,
			geometry: scene
		} as never;
	});
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	/** @returns {Element|null} Calque de la trame acceptée. */
	const box = () => container.querySelector('[data-native-layer="arabic"]');
	await expect.poll(() => revision).toBeGreaterThan(0);
	presented = revision;
	await expect.poll(box).toBeTruthy();
	previewTransition(builtInTransition('cross-dissolve'), 0.7);
	await expect.poll(() => revision).toBeGreaterThan(presented);
	expect(box()).toBeNull();
	presented = revision;
	await expect.poll(box).toBeTruthy();
	expect(project.projectEditorState.timeline.cursorPosition).toBe(500);
	transitionUi.hover = undefined;
	await expect.poll(() => revision).toBeGreaterThan(presented);
	expect(box()).toBeNull();
	presented = revision;
	await expect.poll(box).toBeTruthy();
	expect(track.transitions).toEqual([]);
});

test('excludes clipped layers and keeps subtitle backgrounds below ink and above the banner', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const geometry = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'ayah', ink: [-960, -540, 1920, 1080], background: null },
				{ ...base, id: 'custom:1', background: null },
				{ ...base, id: 'English', ink: [0, 0, 0, 0] },
				{ ...base, id: 'custom:2', transform: [1, 0, 0, 1, -800, 540] }
			]
		},
		view,
		1
	);
	expect(geometry.layers.map(({ id }) => id)).toEqual(['ayah', 'custom:1', 'English']);
	expect(geometry.hit(960, 540)).toBe('custom:1');
	expect(geometry.hit(1080, 540)).toBe('English');
	expect(geometry.hit(1200, 540)).toBe('ayah');
});
