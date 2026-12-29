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
import { AssetType, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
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
import { Edition } from '$lib/classes/translations/Edition';
import { Translation } from '$lib/classes/translations/Translation.svelte';
import { textSelection } from '$lib/editor/selection/textSelection.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import type { Layer } from '$lib/render/nativeCaptions';
import { previewSize } from '$lib/render/previewSize';

vi.mock('@tauri-apps/api/event', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/event')>()),
	listen: async () => vi.fn()
}));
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
		new ProjectDetail('Preview', 'Reciter', undefined, undefined, null, null, kind),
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

test.each([ProjectEditorTabs.Style, ProjectEditorTabs.VideoEditor])(
	'drags a translation from its presented position before moving Arabic in %s',
	async (tab) => {
		const project = await prepare('recitation');
		project.projectEditorState.currentTab = tab;
		globalState.settings!.persistentUiState.previewSnapping = false;
		const { videoStyle, timeline, projectTranslation } = project.content;
		const clip = timeline.getSubtitleTrack().clips[0] as PredefinedSubtitleClip;
		clip.translations.fr = new Translation('Louange à Allah', 'completed by default');
		projectTranslation.addedTranslationEditions.push(
			new Edition('fr', 'fr', '', 'fr', 'ltr', '', '', '', '')
		);
		videoStyle.styles.push(await VideoStyleFactory.createTranslationStyles('fr'));
		const fr = videoStyle.getStylesOfTarget('fr');
		fr.setStyle('vertical-position', 46);
		fr.setStyle('horizontal-position', 17);
		fr.setStyle('max-height', 245);
		const arabic = videoStyle.getStylesOfTarget('arabic');
		arabic.setStyle('vertical-position', -96);
		const global = videoStyle.getStylesOfTarget('global');
		global.setStyle('anti-collision', true);
		global.setStyle('spacing', 10);
		const geometry: FrameGeometry = {
			...scene,
			layers: [
				{
					...scene.layers[0],
					transform: [1, 0, 0, 1, 960, 444],
					frame: [-768, -72, 1536, 144],
					collisionY: 0
				},
				{
					id: 'fr',
					transform: [1, 0, 0, 1, 960, 648.5],
					frame: [-768, -122.5, 1536, 245],
					ink: [-500, -115, 1000, 60],
					background: null,
					opacity: 1,
					collisionY: 62.5
				}
			]
		};
		let revision = 0,
			viewRevision = 0;
		let presented: number | undefined;
		let rows: Layer[] = [];
		vi.mocked(invoke).mockImplementation(async (_, args) => {
			const request = (
				args as {
					request?: { revision?: number; viewRevision?: number; captions?: { rows: Layer[] }[] };
				}
			)?.request;
			if (request?.revision) revision = request.revision;
			if (request?.viewRevision) viewRevision = request.viewRevision;
			if (request?.captions) rows = request.captions[0].rows;
			return {
				error: '',
				time: presented && presented < revision ? 0.8 : 0.5,
				duration: 2,
				playing: false,
				viewRevision,
				presented: presented ?? revision,
				presentation: presented ?? revision,
				geometryId: presented ?? revision,
				geometry: structuredClone(geometry),
				sampleUs: 500000
			} as never;
		});
		sessionStorage.setItem(diagnostic, '1');
		const { container } = render(VideoPreviewWorkspace, { showControls: false });
		// Les deux calques doivent être dans la portion visible, même en viewport mobile.
		container.querySelector<HTMLElement>('#video-preview-section')!.style.height = '240px';
		window.dispatchEvent(new Event('resize'));
		await expect.poll(() => container.querySelector('[data-native-layer="fr"]')).toBeTruthy();
		const overlay = container.querySelector<HTMLElement>('#overlay')!;
		const rect = overlay.getBoundingClientRect();
		const scale = rect.height / 1080;
		/** @param {string} type Événement du geste. @param {number} dy Mouvement logique. @returns {void} */
		function pointer(type: string, dy: number): void {
			overlay.dispatchEvent(
				new PointerEvent(type, {
					bubbles: true,
					pointerId: 1,
					pointerType: 'mouse',
					clientX: rect.left + 800 * scale,
					clientY: rect.top + (560 + dy) * scale
				})
			);
		}
		pointer('pointerdown', 0);
		geometry.collisions = ['arabic', 'fr'];
		pointer('pointermove', -19.75);
		expect(fr.getEffectiveValue('vertical-position')).toBe(89);
		await expect
			.poll(() => rows.find((r) => r.id === 'global')?.styles['preview-drag'])
			.toMatchObject({ target: 'fr', originY: 108.5 });
		expect(rows.find((r) => r.id === 'fr')?.styles['vertical-position']).toBe(89);
		expect(global.getEffectiveValue('anti-collision')).toBe(true);
		await expect.poll(() => overlay.querySelectorAll('.position-drag-collision').length).toBe(2);
		expect(!!overlay.querySelector('.anti-collision-drag-notice')).toBe(
			tab === ProjectEditorTabs.Style
		);
		// Rust présente le mouvement précédent alors que le suivant est déjà en vol.
		presented = revision;
		pointer('pointermove', 10.25);
		await expect.poll(() => revision).toBeGreaterThan(presented);
		const intermediate = revision;
		pointer('pointermove', 20.25);
		await expect.poll(() => revision).toBeGreaterThan(intermediate);
		geometry.collisions = [];
		geometry.layers[1].transform[5] = 659;
		presented = intermediate;
		await expect
			.poll(() => overlay.querySelector<HTMLElement>('[data-preview-handle="fr"]')?.style.transform)
			.toContain('960, 659)');
		expect(overlay.querySelector('.anti-collision-drag-notice')).toBeNull();
		expect(project.projectEditorState.timeline.cursorPosition).toBe(500);
		presented = undefined;
		expect(fr.getEffectiveValue('horizontal-position')).toBe(17);
		expect(fr.getEffectiveValue('vertical-position')).toBe(129);
		geometry.layers[1].collisionY = 0;
		geometry.layers[1].transform[5] = 669;
		pointer('pointerup', 20);
		await expect
			.poll(() => rows.find((r) => r.id === 'global')?.styles['preview-drag'])
			.toBeUndefined();
		expect(rows.find((r) => r.id === 'fr')?.styles['vertical-position']).toBe(129);
		expect(arabic.getEffectiveValue('vertical-position')).toBe(-96);
		await expect
			.poll(() =>
				container.querySelector('[data-native-layer="fr"]')?.getAttribute('data-collision-y')
			)
			.toBe('0');
		// Le deuxième geste part du vide sous le texte, à l'intérieur du cadre bleu.
		pointer('pointerdown', 120);
		pointer('pointermove', 110);
		expect(fr.getEffectiveValue('vertical-position')).toBe(119);
		await expect
			.poll(() => rows.find((r) => r.id === 'global')?.styles['preview-drag'])
			.toMatchObject({ target: 'fr' });
		pointer('pointercancel', 110);
		await expect
			.poll(() => rows.find((r) => r.id === 'global')?.styles['preview-drag'])
			.toBeUndefined();
		expect(fr.getEffectiveValue('vertical-position')).toBe(129);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(fr.getEffectiveValue('vertical-position')).toBe(46);
	}
);

test.each(['move', 'resize'])(
	'pauses only on a real %s and keys the presented sample',
	async (gesture) => {
		const project = await prepare('speech');
		const styles = project.content.videoStyle.getStylesOfTarget('arabic');
		const key = gesture === 'move' ? 'vertical-position' : 'max-height';
		if (gesture === 'resize') styles.setStyle('fit-text-to-box', true);
		styles.setKeyframe(key, 0, gesture === 'move' ? -20 : 200);
		let revision = 0,
			viewRevision = 0;
		let playing = true;
		const pauses: number[] = [];
		vi.mocked(invoke).mockImplementation(async (_, args) => {
			const r = (
				args as {
					request?: { action: string; revision?: number; viewRevision?: number; time?: number };
				}
			)?.request;
			if (r?.revision) revision = r.revision;
			if (r?.viewRevision) viewRevision = r.viewRevision;
			if (r?.action === 'pause-at') {
				pauses.push(r.time!);
				playing = false;
			}
			return {
				error: '',
				time: playing ? 0.76 : 0.700125,
				playing,
				duration: 2,
				presented: revision,
				viewRevision,
				presentation: revision,
				geometryId: 1,
				geometry: scene,
				sampleUs: 700125
			} as never;
		});
		sessionStorage.setItem(diagnostic, '1');
		const { container } = render(VideoPreviewWorkspace, { showControls: false });
		const overlay = container.querySelector<HTMLElement>('#overlay')!;
		await expect.poll(() => container.querySelector('[data-native-layer="arabic"]')).toBeTruthy();
		const rect = overlay.getBoundingClientRect();
		const event = {
			bubbles: true,
			pointerType: 'mouse',
			pointerId: 1,
			clientX: rect.left + rect.width / 2,
			clientY: rect.top + rect.height / 2
		};
		overlay.dispatchEvent(new PointerEvent('pointerdown', event));
		overlay.dispatchEvent(new PointerEvent('pointerup', event));
		await tick();
		expect(project.projectEditorState.videoPreview.isPlaying).toBe(true);
		expect(pauses).toEqual([]);
		const target = gesture === 'move' ? overlay : overlay.querySelector('.subtitle-resize-bottom')!;
		target.dispatchEvent(new PointerEvent('pointerdown', event));
		expect(pauses).toEqual([]);
		for (const dy of [10, 20])
			document.dispatchEvent(
				new PointerEvent('pointermove', { ...event, clientY: event.clientY + dy })
			);
		document.dispatchEvent(new PointerEvent('pointerup', event));
		await expect.poll(() => pauses).toEqual([0.700125]);
		expect(styles.getKeyframeTimes(key)).toEqual([0, 700.125]);
		expect(project.projectEditorState.videoPreview.isPlaying).toBe(false);
		expect(project.projectEditorState.timeline.cursorPosition).toBe(700.125);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(styles.getKeyframeTimes(key)).toEqual([0]);
	}
);

test('remaps preview snapping independently of grid visibility and saves its setting', async () => {
	const project = await prepare('speech');
	const save = vi.spyOn(Settings, 'save').mockResolvedValue();
	const { container } = render(VideoPreviewWorkspace, { showControls: true });
	const button = container.querySelector<HTMLButtonElement>('[aria-label="Preview snapping"]')!;
	expect(button.getAttribute('aria-pressed')).toBe('true');
	button.click();
	await tick();
	expect(button.getAttribute('aria-pressed')).toBe('false');
	expect(globalState.settings!.persistentUiState.previewSnapping).toBe(false);
	globalState.settings!.shortcuts.VIDEO_PREVIEW.TOGGLE_PREVIEW_SNAP.keys = ['g'];
	await tick();
	expect(button.title).toContain('G');
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
	expect(globalState.settings!.persistentUiState.previewSnapping).toBe(true);
	expect(project.projectEditorState.videoPreview.showAlignmentGrid).toBe(false);
	expect(save).toHaveBeenCalledTimes(2);
});

test('updates the native backdrop only when the modal blur changes', async () => {
	await prepare('recitation');
	const radii: number[] = [];
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const request = (args as { request?: { action: string; backdrop: number } })?.request;
		if (request?.action === 'view') radii.push(request.backdrop);
		return { error: '' } as never;
	});
	render(VideoPreviewWorkspace, { showControls: false });
	await expect.poll(() => radii.at(-1)).toBe(0);
	radii.length = 0;
	const modal = document.createElement('div');
	modal.className = 'modal-wrapper';
	document.body.append(modal);
	try {
		const radius = 8 * devicePixelRatio;
		await expect.poll(() => radii).toEqual([radius]);
		document.body.classList.add('dimmed-modal-backdrop');
		await expect.poll(() => radii).toEqual([radius, 0]);
		document.body.classList.remove('dimmed-modal-backdrop');
		await expect.poll(() => radii).toEqual([radius, 0, radius]);
		modal.remove();
		await expect.poll(() => radii).toEqual([radius, 0, radius, 0]);
	} finally {
		modal.remove();
		document.body.classList.remove('dimmed-modal-backdrop');
	}
});

test('keeps portrait guides without mounting subtitle, banner or custom text replicas', async () => {
	const project = await prepare('recitation');
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('show-ayah-container', true);
	styles.setStyle('ayah-container-image', 'banniere_1.png');
	styles.setStyle('always-show', true);
	const custom = VideoStyleFactory.createCustomCategory();
	project.content.timeline.getCustomClipTrack()!.addCustomClip(custom);
	const { container } = render(VideoPreviewWorkspace, { showControls: false });
	styles.setStyle('video-dimension', { width: 540, height: 960 });
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.videoPreview.showTikTokOverlay = true;
	project.projectEditorState.videoPreview.showAlignmentGrid = true;
	await tick();
	expect(container.querySelector('.tiktok-overlay')).toBeTruthy();
	expect(container.querySelector('.alignment-grid')).toBeTruthy();
	expect(
		container.querySelector(
			'[data-overlay-layer], #subtitles-container, #subtitles-backgrounds, #overlay img, #overlay canvas'
		)
	).toBeNull();
	styles.setStyle('video-dimension', { width: 960, height: 540 });
	await tick();
	expect(container.querySelector('.tiktok-overlay')).toBeNull();
	expect(container.querySelector('[data-preview-geometry]')).toBeNull();
});

test.each(['recitation', 'speech'] as const)(
	'uses only presented frames after paint, seek and surface replacement (%s)',
	async (kind) => {
		const project = await prepare(kind);
		const selection = textSelection(project);
		selection.layer = 'arabic';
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
			geometry: {
				...scene,
				layers: [
					{ ...scene.layers[0], fontSizeLimit: { lines: 1 } },
					{ ...scene.layers[0], id: 'reciter-name' }
				]
			}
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
		expect(selection.fontSizeLimit).toEqual({ lines: 1 });
		// Couleur ou taille modifiée, emprises finales identiques, aucune retransmission nécessaire.
		response = { ...first, presented: revision, presentation: 3, geometry: undefined };
		await expect.poll(box).toBeTruthy();
		const surface = container.querySelector<HTMLElement>('#overlay')!;
		const rect = surface.getBoundingClientRect();
		/** @returns {void} Sélection au centre des deux calques superposés. */
		function clickCenter(): void {
			for (const type of ['pointerdown', 'pointerup'])
				surface.dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						pointerType: 'mouse',
						pointerId: 1,
						clientX: rect.left + rect.width / 2,
						clientY: rect.top + rect.height / 2
					})
				);
		}
		clickCenter();
		expect(selection.layer).toBe('reciter-name');
		for (const pointerType of ['mouse', 'touch']) {
			surface.dispatchEvent(
				new PointerEvent('pointerdown', {
					bubbles: true,
					isPrimary: true,
					pointerType,
					clientX: rect.left + 2,
					clientY: rect.top + 2
				})
			);
			expect(selection.layer).toBe('reciter-name');
		}
		const reordered = revision;
		project.content.overlayLayerOrder = ['reciter-name', 'arabic'];
		await expect.poll(() => revision).toBeGreaterThan(reordered);
		response = { ...first, presented: revision, presentation: 4, geometry: undefined };
		await expect.poll(box).toBeTruthy();
		clickCenter();
		expect(selection.layer).toBe('arabic');
		const previous = revision;
		/** @returns {Element|null} Indicateur de chargement de l'aperçu. */
		const progress = () => container.querySelector('[role="status"]:has(progress)');
		expect(progress()).toBeNull();
		project.projectEditorState.timeline.movePreviewTo = 1100;
		await expect.poll(() => revision).toBeGreaterThan(previous);
		expect(box()).toBeNull();
		await expect.poll(() => getComputedStyle(progress()!).opacity).toBe('1');
		response = { ...first, presented: revision, presentation: 5, sampleUs: 1100000 };
		await expect.poll(box).toBeTruthy();
		expect(progress()).toBeNull();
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
		expect(selection.fontSizeLimit).toBeUndefined();
		const previousView = viewRevision;
		globalState.getVideoPreviewState.isFullscreen = true;
		await expect.poll(() => viewRevision).toBeGreaterThan(previousView);
		response = { ...first, presented: revision, viewRevision, presentation: 3 };
		await expect.poll(box).toBeTruthy();
		const previousProject = revision;
		const detail = new ProjectDetail('Reopened', 'Reciter', undefined, undefined, null, null, kind);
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
				{ ...base, id: 'ayah-container', ink: [-960, -540, 1920, 1080], background: null },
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
	expect(projection.hit(1, 235)).toBe('ayah-container');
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

test('selects a title through the glow outside another text frame', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const projection = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'surah-name', background: null },
				{
					...base,
					id: 'arabic',
					transform: [1, 0, 0, 1, 960, 640],
					frame: [-200, -40, 400, 80],
					ink: [-250, -150, 500, 300]
				}
			]
		},
		view,
		1
	);
	expect(projection.hit(960, 540)).toBe('surah-name');
	expect(projection.hit(960, 640)).toBe('arabic');
	expect(projection.hit(960, 760)).toBe('arabic');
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
				{
					...base,
					id: 'video-frame',
					frame: [0, 0, 1920, 1080],
					ink: [0, 0, 1920, 1080],
					transform: [1, 0, 0, 1, 0, 0],
					aperture: [950, 530, 4, 0]
				}
			]
		},
		view,
		1
	);
	expect(projection.layers).toHaveLength(2);
	expect(projection.hit(3, 540)).toBe('video-frame');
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
	let playing = false;
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const request = (args as { request?: { revision?: number; viewRevision?: number } })?.request;
		if (request?.revision) revision = request.revision;
		if (request?.viewRevision) viewRevision = request.viewRevision;
		return {
			error: '',
			time: transitionUi.hover ? 0.7 : 0.5,
			duration: 2,
			playing,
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
	const spinner = '#preview-container [role="status"]';
	await expect.poll(() => container.querySelector(spinner)).toBeTruthy();
	presented = revision;
	await expect.poll(box).toBeTruthy();
	expect(container.querySelector(spinner)).toBeNull();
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
	project.projectEditorState.videoPreview.togglePlayPause();
	await expect.poll(() => container.querySelector(spinner)).toBeTruthy();
	playing = true;
	await expect.poll(() => container.querySelector(spinner)).toBeNull();
});

test('uses empty subtitle frames only when no painted layer is hit', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const geometry = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'custom:1', background: null, transform: [1, 0, 0, 1, 1120, 540] },
				{ ...base, background: null }
			]
		},
		view,
		1
	);
	const subtitles = new Set(['arabic']);
	expect(geometry.hit(800, 540)).toBeUndefined();
	expect(geometry.hit(800, 540, subtitles)).toBe('arabic');
	expect(geometry.hit(1120, 540, subtitles)).toBe('custom:1');
	expect(geometry.hit(1280, 540, subtitles)).toBeUndefined();
});

test('excludes clipped layers and orders opaque backgrounds with their own text above the banner', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const geometry = projectGeometry(
		{
			...scene,
			layers: [
				{ ...base, id: 'ayah-container', ink: [-960, -540, 1920, 1080], background: null },
				{ ...base, id: 'custom:1', background: null },
				{ ...base, id: 'English', ink: [0, 0, 0, 0] },
				{ ...base, id: 'custom:2', transform: [1, 0, 0, 1, -800, 540] }
			]
		},
		view,
		1
	);
	expect(geometry.layers.map(({ id }) => id)).toEqual(['ayah-container', 'custom:1', 'English']);
	expect(geometry.hits(960, 540)).toEqual(['English', 'custom:1', 'ayah-container']);
	expect(geometry.hit(1080, 540)).toBe('English');
	expect(geometry.hit(1200, 540)).toBe('ayah-container');
});

test('selects through keyed video pixels and cycles layers in project order', () => {
	const base = scene.layers[0];
	const view = { size: [1920, 1080], rect: [0, 0, 1920, 1080], clip: [0, 0, 1920, 1080] };
	const geometry = projectGeometry(
		{
			...scene,
			layers: [
				{
					...base,
					id: 'track:7',
					frame: [0, 0, 1, 1],
					ink: [0, 0, 1, 1],
					background: null,
					transform: [1920, 0, 0, 1080, 0, 0],
					mask: Array(32).fill(1 << 16)
				},
				{ ...base, id: 'arabic' }
			]
		},
		view,
		1,
		new Map([
			['track:7', 1],
			['arabic', 0]
		])
	);
	expect(geometry.hits(960, 540)).toEqual(['track:7', 'arabic']);
	expect(geometry.hits(940, 540)).toEqual(['arabic']);
});
