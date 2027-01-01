import { chooseOption, openOptions } from '../select';
import type {} from '@vitest/browser-playwright';
import { AssetTrack } from '$lib/classes/timeline/tracks';
import { DEFAULT_PROJECT_EDITOR_LAYOUT } from '$lib/constants/projectEditor';
import { invoke } from '@tauri-apps/api/core';
import {
	scheduleThumbnail,
	readThumbnail,
	deleteThumbnail
} from '$lib/services/project/projectThumbnail';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Status } from '$lib/classes/project/Status';
import WordInspector from '$lib/components/projectEditor/tabs/styleEditor/WordInspector.svelte';
import { recitationPlan } from '$lib/services/segmentation/audio';
import { mixDigest } from '$lib/services/segmentation/context';
import { maddKey } from '$lib/services/segmentation/madd';
import { animationLabels } from '$lib/components/projectEditor/tabs/animations/animationLabels';
import { readWord, wordEditor } from '$lib/editor/styles/wordStyles.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import TitleBar from '$lib/components/shell/TitleBar.svelte';
import { actionLabel } from '$lib/i18n/shortcutKey';
import TitleBarTools from '$lib/components/shell/TitleBarTools.svelte';
import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
import { open } from '@tauri-apps/plugin-dialog';
import { handleQuickMergeAtCursor } from '$lib/components/projectEditor/timeline/timelineActions';
import AnimationCard from '$lib/components/projectEditor/tabs/animations/AnimationCard.svelte';
import {
	animationScope,
	applyAnimation,
	combinations,
	defaultAnimation,
	getAnimation
} from '$lib/editor/styles/animations';
import { effectPreview } from '$lib/components/projectEditor/tabs/styleEditor/effectPreview.svelte';
import {
	selectTimelineClip,
	studioInspector,
	selectedClipIds
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import {
	selectPreviewLayer,
	textSelection,
	textClipIds
} from '$lib/editor/selection/textSelection.svelte';
import { textPart, citationPart, quranPart } from '$lib/core/speechParts';
import '../../../../../src/app.css';
import { Edition } from '$lib/classes/translations/Edition';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { WbwTranslationService } from '$lib/services/translations/WbwTranslationService';
import { SpeechTranslation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import Exporter from '$lib/services/export/Exporter';
import { generateSubtitlesJson } from '$lib/services/export/subtitleContent';
import CreateProjectModal from '$lib/components/home/modals/CreateProjectModal.svelte';
import { page, userEvent, cdp } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import { VideoStyleFactory } from '$lib/classes/styles/VideoStyleFactory';
import { screenDefaults } from '$lib/core/screenEffects';
import { cameraDefaults, environmentDefaults } from '$lib/core/cameraMotion';
import { AssetType, TrackType, ProjectEditorTabs } from '$lib/classes/enums';
import {
	AssetClip,
	PredefinedSubtitleClip,
	SubtitleClip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import RecitersManager from '$lib/classes/quran/Reciter';
import { Quran } from '$lib/classes/quran/Quran';
import Settings from '$lib/classes/settings/Settings.svelte';
import TransitionLibrary from '$lib/components/projectEditor/tabs/videoEditor/TransitionLibrary.svelte';
import ProjectEditor from '$lib/components/projectEditor/ProjectEditor.svelte';
import tutorial from '../../../../fixtures/projects/1774428451900961.json?raw';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { panelContext } from '$lib/components/projectEditor/panelContext.svelte';
import {
	animationFilters,
	animationUi,
	screenPreview
} from '$lib/components/projectEditor/tabs/animations/animationUi.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { nativeCaptions } from '$lib/render/nativeCaptions';
import { nativeMedia } from '$lib/render/nativeProject';
import { IOSScene } from '$lib/platform/ios/scene';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { globalState } from '$lib/runes/globalState.svelte';
import ExportFileService from '$lib/services/export/ExportFileService';
import ExportService from '$lib/services/export/ExportService';
import { QPCFontProvider } from '$lib/services/styles/FontProvider';
import RiwayahProvider from '$lib/services/quran/RiwayahProvider';
import { ProjectService } from '$lib/services/project/ProjectService';

vi.mock('@tauri-apps/plugin-dialog', async (load) => ({
	...(await load<typeof import('@tauri-apps/plugin-dialog')>()),
	open: vi.fn()
}));
const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@tauri-apps/plugin-fs', async (load) => ({
	...(await load<typeof import('@tauri-apps/plugin-fs')>()),
	exists: async (path: string) => disk.has(path),
	mkdir: async (path: string) => {
		disk.set(path, '');
	},
	readTextFile: async (path: string) => disk.get(path),
	writeTextFile: async (path: string, value: string) => {
		disk.set(path, value);
	},
	rename: async (from: string, to: string) => {
		disk.set(to, disk.get(from)!);
		disk.delete(from);
	},
	remove: async (path: string) => {
		disk.delete(path);
	}
}));
vi.mock('@tauri-apps/api/path', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/path')>()),
	appDataDir: async () => '/test',
	join: async (...parts: string[]) => parts.join('/').replaceAll('//', '/')
}));
vi.mock('@tauri-apps/api/core', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn(async (command: string, args?: { id: string; name: string }) => {
		if (command === 'resource_list') return { qpc2: { item: { version: '2' } } };
		if (command === 'resource_catalog') return { items: [], synced: 1 };
		if (command === 'resource_read' && args?.id === 'qpc2') {
			const data =
				args.name === 'qpc-v2.json'
					? await import('../../../../../resources/qpc2/qpc-v2.json?raw')
					: await import('../../../../../resources/qpc2/verse-mapping.json?raw');
			return new TextEncoder().encode(data.default).buffer;
		}
		if (command === 'recitation_engine_status') return { state: 'ready' };
		if (command === 'get_system_fonts') return ['Lifta Black', 'Arial'];
		if (command === 'get_audio_waveform') return [0, 0.5, 0];
		if (command === 'render_preset_preview') return new ArrayBuffer(0);
	}),
	convertFileSrc: () => 'about:blank'
}));
vi.mock('@tauri-apps/api/event', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/event')>()),
	listen: async () => vi.fn()
}));
vi.mock('@tauri-apps/api/webview', async (load) => ({
	...(await load<typeof import('@tauri-apps/api/webview')>()),
	getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() })
}));
vi.mock('$lib/services/app/DiscordService', () => ({
	discordService: { setEditingState: vi.fn(), setIdleState: vi.fn() }
}));
vi.mock('$lib/services/app/AnalyticsService', () => ({
	AnalyticsService: {
		diagnose: vi.fn(),
		track: vi.fn(),
		checkpoint: vi.fn(),
		trackMediaImported: vi.fn(),
		trackProjectOpened: vi.fn(),
		trackProjectCreated: vi.fn(),
		trackProjectImported: vi.fn(),
		trackEditorSectionViewed: vi.fn(),
		trackProjectEditingSessionCompleted: vi.fn(),
		trackSubtitlesExport: vi.fn()
	}
}));
afterEach(() => {
	cleanup();
	globalState.currentProject = null;
	globalState.settings = undefined;
	globalState.userProjectsDetails = [];
	disk.clear();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** Configure les ressources locales et bloque tout trafic externe. @returns {Promise<ReturnType<typeof vi.spyOn>>} Espion de sortie des sous-titres. */
async function prepareEditor() {
	const localFetch = window.fetch.bind(window);
	vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : String(input), location.href);
		if (url.origin !== location.origin) throw new Error('External requests disabled');
		return localFetch(input, init);
	});
	initializeClassRegistry();
	loadLocale('en');
	setLocale('en');
	await Quran.load();
	await Quran.getSurah(1);
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
	vi.spyOn(ExportService, 'getExportFolder').mockResolvedValue('/test');
	const output = vi.spyOn(ExportFileService, 'saveTextFile').mockResolvedValue('/test/output.srt');
	return output;
}
it.each([390, 1440])('toggles a repeated clip click or tap at %i px', async (width) => {
	await page.viewport(width, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const asset = new Asset();
	asset.filePath = '/test/video.mp4';
	asset.type = AssetType.Video;
	asset.id = 7;
	project.content.assets.push(asset);
	project.content.timeline.getMediaTrack(TrackType.Video).clips = [
		new AssetClip(0, 6000, asset.id)
	];
	project.content.timeline
		.getCustomClipTrack()!
		.addCustomClip(VideoStyleFactory.createCustomCategory(), 0, 4000);
	project.content.cameraMotion.push({ ...cameraDefaults('shake'), start: 1000, end: 5000 });
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	await expect.poll(() => container.querySelector('[data-subtitle-id]')).toBeTruthy();
	const first = container.querySelector<HTMLElement>('[data-subtitle-id]')!;
	const id = Number(first.dataset.subtitleId);
	const translation = container.querySelector<HTMLElement>(
		`[data-edition][data-edit-clip="${id}"]`
	)!;
	const targets = ['Audio', 'Video', 'Animations', 'CustomClip'].map(
		(kind) =>
			container.querySelector<HTMLElement>(`[data-kind="${kind}"] [data-timeline-selectable-clip]`)!
	);
	for (const [clip, selected] of [
		[first, true],
		[first, false],
		[first, true],
		[translation, true],
		[translation, false],
		...targets.flatMap(
			(target) =>
				[
					[target, true],
					[target, false]
				] as const
		)
	] as const) {
		if (width === 390) {
			for (const type of ['pointerdown', 'pointerup', 'click'])
				clip.dispatchEvent(
					new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: true })
				);
		} else if (clip === targets[0]) {
			// Éviter la ligne de volume au milieu du clip audio.
			await userEvent.click(clip, { position: { x: 40, y: 8 } });
		} else await userEvent.click(clip);
		await tick();
		if (clip === translation) {
			expect(selectedClipIds()).toEqual(selected ? [id] : []);
			expect(textSelection(project).layer).toBe(translation.dataset.edition);
		} else
			expect(clip.hasAttribute('data-active-item'), clip.outerHTML.slice(0, 200)).toBe(selected);
	}
});

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations, ProjectEditorTabs.VideoEditor])(
	'clears timeline selections and focus outlines with Escape in %s',
	async (tab) => {
		await page.viewport(1440, 900);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = tab;
		const { container } = render(ProjectEditor);
		container.style.height = 'calc(100vh - 40px)';
		await expect.poll(() => container.querySelector('[data-subtitle-id]')).toBeTruthy();
		const [first, second] = container.querySelectorAll<HTMLElement>('[data-subtitle-id]');
		const audio = container.querySelector<HTMLElement>('[data-kind="Audio"] [data-edit-clip]')!;
		for (const clip of [first, audio, second]) {
			await userEvent.click(clip);
			if (clip === second) {
				await userEvent.click(first, { modifiers: ['Control'] });
				expect(first.hasAttribute('data-active-item')).toBe(true);
			}
			expect(clip.hasAttribute('data-active-item')).toBe(true);
			const tracks = clip.closest('.tracks-content')!;
			expect(getComputedStyle(tracks).outlineStyle).toBe('none');
			await userEvent.keyboard('{Escape}');
			await tick();
			expect(getComputedStyle(tracks).outlineStyle).toBe('none');
			expect(container.querySelectorAll('[data-active-item]').length).toBe(0);
			if (clip !== audio) expect(textSelection(project).layer).toBe('arabic');
		}
		for (const selector of ['.tracks-content', '.ruler-content']) {
			await userEvent.click(first);
			expect(first.hasAttribute('data-active-item')).toBe(true);
			const clientX = container.querySelector('#timeline')!.getBoundingClientRect().left + 420;
			container
				.querySelector(selector)!
				.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX }));
			await tick();
			expect(container.querySelectorAll('[data-active-item]').length).toBe(0);
			expect(textSelection(project).layer).toBe('arabic');
		}
	}
);
it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'tracks a short mobile preview drag in %s without snapping to a limit',
	async (tab) => {
		const root = await openPanelFixture(tab);
		const divider = root.querySelector<HTMLElement>('[data-testid="style-preview-resizer"]')!;
		const start = divider.getBoundingClientRect().top;
		const delta = Number(divider.ariaValueNow) > 46 ? -30 : 30;
		for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
			divider.dispatchEvent(
				new PointerEvent(type, {
					bubbles: true,
					pointerType: 'touch',
					clientY: type === 'pointerdown' ? start : start + delta
				})
			);
		}
		await tick();
		expect(divider.getBoundingClientRect().top - start).toBeCloseTo(delta, 0);
	}
);

it.each([390, 1440])(
	'opens and disables active style effects from the preview at %i px',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, false, width);
		const project = globalState.currentProject!;
		const styles = project.content.videoStyle.getStylesOfTarget('arabic');
		styles.setStyle('text-glow-enable', true);
		styles.setStyle('text-glow-blur', 37);
		await tick();
		const remove = '.applied .chip [aria-label="Remove Glow"]';
		expect(root.querySelector('.applied .duration')).toBeNull();
		await pressPanel(root, '.applied .chip:has([aria-label="Remove Glow"]) button:first-child');
		expect(root.querySelector('[data-style="text-glow-blur"]')).toBeTruthy();
		await pressPanel(root, remove);
		expect(root.querySelector(remove)).toBeNull();
		expect(styles.getEffectiveValue('text-glow-blur')).toBe(37);
		expect(getProjectSession(project).history.undo()).toBe(true);
		await tick();
		expect(root.querySelector(remove)).toBeTruthy();
	}
);

it('keeps desktop Glow controls aligned after a local change', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, false, 1440);
	globalState.settings!.persistentUiState.projectEditorLayout.inspectorWidth = 414;
	const project = globalState.currentProject!;
	const track = project.content.timeline.getSubtitleTrack();
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	selectTimelineClip(track, track.clips[0].id);
	textSelection(project).local = true;
	styles.setStyle('text-glow-enable', true);
	await tick();
	await pressPanel(root, '[data-family="text-glow"]');
	const blur = root.querySelector<HTMLElement>('[data-style="text-glow-blur"]')!;
	const slider = blur.querySelector<HTMLElement>('input[type=range]')!;
	const category = root.querySelector<HTMLElement>('[data-family="text-glow"] .label')!;
	const globalColor = getComputedStyle(category, '::after').backgroundColor;
	const before = slider.getBoundingClientRect();
	const height = blur.getBoundingClientRect().height;
	styles.setStyleForClips([track.clips[0].id], 'text-glow-blur', 50);
	await tick();
	expect(blur.getBoundingClientRect().height).toBeCloseTo(height, 0);
	const marker = blur.querySelector<HTMLElement>('[title="Local change"]')!;
	expect(getComputedStyle(category, '::after').backgroundColor).toBe(
		getComputedStyle(marker).backgroundColor
	);
	expect(getComputedStyle(category, '::after').backgroundColor).not.toBe(globalColor);
	expect(slider.getBoundingClientRect().left).toBeCloseTo(before.left, 0);
	expect(slider.getBoundingClientRect().width).toBeCloseTo(before.width, 0);
	const remove = '.applied .chip [aria-label="Remove Glow"]';
	await pressPanel(root, remove);
	expect(root.querySelector(remove)).toBeNull();
	expect(styles.getEffectiveValue('text-glow-enable')).toBe(true);
	await pressPanel(root, '.scope button');
	expect(root.querySelector(remove)).toBeTruthy();
	expect(getComputedStyle(category, '::after').backgroundColor).toBe(globalColor);
});

it('edits mixed subtitle layers only after Ctrl-click and keeps local targets independent', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	const catalog = data.content.projectTranslation;
	const [en] = catalog.addedTranslationEditions;
	const fr = 'qc-fr-hamidullah';
	catalog.addedTranslationEditions.push({ ...en, name: fr, key: fr, language: 'French' });
	catalog.versesTranslations[fr] = structuredClone(catalog.versesTranslations[en.name]);
	for (const clip of data.content.timeline.tracks[1].clips)
		clip.translations[fr] = structuredClone(clip.translations[en.name]);
	data.content.videoStyle.styles.push({
		...structuredClone(data.content.videoStyle.styles[2]),
		target: fr
	});
	const project = decodeProject(data);
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	state.stylesEditor.libraryTab = 'effects';
	state.timeline.cursorPosition = 1410;
	const [a, b] = project.content.timeline.getRecitationTrack().clips;
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	const [arabic, english, french] = ['arabic', en.name, fr].map((layer) =>
		project.content.videoStyle.getStylesOfTarget(layer)
	);
	await expect
		.poll(() => container.querySelectorAll('[data-edition="' + en.name + '"]').length)
		.toBeGreaterThan(0);
	const source = container.querySelector<HTMLElement>('[data-subtitle-id="' + a.id + '"]')!;
	const first = container.querySelector<HTMLElement>(
		'[data-edition="' + en.name + '"][data-edit-clip="' + a.id + '"]'
	)!;
	const second = container.querySelector<HTMLElement>(
		'[data-edition="' + en.name + '"][data-edit-clip="' + b.id + '"]'
	)!;
	await userEvent.click(first);
	await userEvent.click(source);
	expect(first.classList.contains('active')).toBe(false);
	await userEvent.click(first, { modifiers: ['Control'] });
	await tick();
	expect(source.hasAttribute('data-active-item')).toBe(true);
	expect(first.classList.contains('active')).toBe(true);
	await userEvent.click(first, { modifiers: ['Control'] });
	expect(first.classList.contains('active')).toBe(false);
	expect(source.hasAttribute('data-active-item')).toBe(true);
	await userEvent.click(first, { modifiers: ['Control'] });
	const local = container.querySelector<HTMLButtonElement>('.scope button:last-child')!;
	expect(local.textContent).toContain('2');
	const color = container.querySelector<HTMLInputElement>(
		'[data-style="text-color"] input[type="text"]'
	)!;
	color.value = '#123456';
	color.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	for (const styles of [arabic, english, french])
		expect(styles.getEffectiveValue('text-color')).toBe('#123456');
	expect(getProjectSession(project).history.undo()).toBe(true);
	for (const styles of [arabic, english, french])
		expect(styles.getEffectiveValue('text-color')).not.toBe('#123456');
	await userEvent.click(second);
	await userEvent.click(source, { modifiers: ['Control'] });
	await tick();
	container.querySelector<HTMLButtonElement>('.scope button:last-child')!.click();
	await tick();
	const field = container.querySelector<HTMLInputElement>(
		'[data-style="text-color"] input[type="text"]'
	)!;
	field.value = '#654321';
	field.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(arabic.getEffectiveValue('text-color', a.id)).toBe('#654321');
	expect(english.getEffectiveValue('text-color', b.id)).toBe('#654321');
	expect(arabic.getEffectiveValue('text-color', b.id)).not.toBe('#654321');
	expect(english.getEffectiveValue('text-color', a.id)).not.toBe('#654321');
	expect(french.getEffectiveValue('text-color', b.id)).not.toBe('#654321');
	container.querySelector<HTMLButtonElement>('.catalogue [data-family="background"]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>('.library .cards .card:not(.none)')!.click();
	await tick();
	expect(arabic.getEffectiveValue('background-color', a.id)).toBe('#0d1728');
	expect(english.getEffectiveValue('background-color', b.id)).toBe('#0d1728');
	expect(english.getEffectiveValue('background-color', a.id)).not.toBe('#0d1728');
	expect(french.getEffectiveValue('background-color', b.id)).not.toBe('#0d1728');
	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	await pressPanel(container, '[data-studio="13"]');
	await tick();
	container.querySelector<HTMLButtonElement>('.library [title="Orbit"]')!.click();
	await tick();
	expect(arabic.getEffectiveValue('animation-13', a.id)).toBe('{"variant":0}');
	expect(english.getEffectiveValue('animation-13', b.id)).toBe('{"variant":0}');
	expect(english.getEffectiveValue('animation-13', a.id)).not.toBe('{"variant":0}');
	expect(french.getEffectiveValue('animation-13', b.id)).not.toBe('{"variant":0}');
	const travel = container.querySelector<HTMLInputElement>(
		'[data-slot="13"] [data-field="travel"] input[type="range"]'
	)!;
	travel.value = '800';
	travel.dispatchEvent(new Event('input', { bubbles: true }));
	travel.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	for (const [styles, clip] of [
		[arabic, a],
		[english, b]
	] as const)
		expect(
			JSON.parse(String(styles.getEffectiveValue('animation-13', clip.id))).camera.travel
		).toBe(800);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(english.getEffectiveValue('animation-13', b.id)).toBe('{"variant":0}');
	expect(arabic.getEffectiveValue('animation-13', a.id)).toBe('{"variant":0}');
});

it.each([
	ProjectEditorTabs.Style,
	ProjectEditorTabs.Animations,
	ProjectEditorTabs.VideoEditor,
	ProjectEditorTabs.SubtitlesEditor
])('deletes the selected subtitle instead of the one at the playhead in %s', async (tab) => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = tab;
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	await expect.poll(() => container.querySelector('[data-subtitle-id]')).toBeTruthy();
	const [first, second] = container.querySelectorAll<HTMLElement>('[data-subtitle-id]');
	const track = project.content.timeline.getSubtitleTrack();
	const kept = track.getClipById(Number(first.dataset.subtitleId))!;
	const removed = Number(second.dataset.subtitleId);
	await userEvent.click(second);
	project.projectEditorState.timeline.cursorPosition = kept.startTime + 1;
	await userEvent.keyboard('{Delete}');
	await tick();
	expect(track.getClipById(kept.id)).toBeTruthy();
	expect(track.getClipById(removed)).toBeFalsy();
	expect(project.projectEditorState.subtitlesEditor.editSubtitle).toBeNull();
});

it('selects and deletes timed animations in their own lane', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	const content = project.content;
	content.cameraMotion.push({
		...cameraDefaults('shake'),
		start: 1000,
		end: 2000,
		additionalRanges: [{ startTime: 3000, endTime: 4000 }]
	});
	content.environment = { ...environmentDefaults('goldenHall'), start: 2000, end: 5000 };
	content.screenEffects['screen:test'] = { ...screenDefaults('rain'), start: 1000, end: 5000 };
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	const lane = container.querySelector('[data-kind="Animations"]')!;
	expect(lane.textContent).toContain('Animations');
	expect(lane.textContent).toContain('Golden Hall');
	expect(lane.textContent).toContain('Rain');
	expect(container.querySelector('[data-kind="CustomClip"]')?.textContent ?? '').not.toContain(
		'Shake'
	);
	const clips = [...lane.querySelectorAll<HTMLElement>('[data-timeline-selectable-clip]')];
	expect(clips).toHaveLength(4);
	const shake = clips.filter((node) => node.textContent?.includes('Shake'))[1];
	await userEvent.click(shake);
	expect(shake.hasAttribute('data-active-item')).toBe(true);
	expect(getComputedStyle(shake).outlineColor).toBe('rgb(144, 198, 255)');
	await userEvent.keyboard('{Escape}');
	expect(shake.hasAttribute('data-active-item')).toBe(false);
	await userEvent.click(shake);
	content.cameraMotion[0].locked = true;
	await userEvent.keyboard('{Delete}');
	expect(content.cameraMotion[0].additionalRanges).toHaveLength(1);
	content.cameraMotion[0].locked = false;
	await userEvent.keyboard('{Delete}');
	expect(content.cameraMotion[0]).toMatchObject({ start: 1000, end: 2000, additionalRanges: [] });
	for (const name of ['Rain', 'Golden Hall', 'Shake']) {
		const item = clips.find((node) => node.textContent?.includes(name))!;
		await userEvent.click(item);
		await userEvent.keyboard('{Delete}');
	}
	expect(content.screenEffects['screen:test']).toBeUndefined();
	expect(content.environment).toMatchObject({ kind: 'staticScene', mode: 0 });
	expect(content.cameraMotion).toHaveLength(0);
	expect(container.querySelector('[data-kind="Animations"]')).toBeNull();
});

it('opens the exact camera movement from the timeline and removes one range at a time', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	state.videoPreview.showLayers = true;
	globalState.settings!.persistentUiState.projectEditorLayout.animationPanels = 2;
	const stack = project.content.cameraMotion;
	stack.push(cameraDefaults('shake'), {
		...cameraDefaults('shake'),
		start: 1000,
		end: 2000,
		additionalRanges: [{ startTime: 3000, endTime: 4000 }]
	});
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	/** @returns {Promise<HTMLButtonElement[]>} Menu de la première plage visible de Shake. */
	async function menu(): Promise<HTMLButtonElement[]> {
		await tick();
		const clip = [...container.querySelectorAll('[data-timeline-menu] span')].find(
			(node) => node.textContent?.trim() === 'Shake'
		)!;
		clip.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
		);
		await tick();
		return [...document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]')];
	}
	const items = await menu();
	expect(items).toHaveLength(2);
	expect(items[0].textContent).toContain('Inspector');
	items[0].click();
	await tick();
	await tick();
	expect(state.currentTab).toBe(ProjectEditorTabs.Animations);
	expect(state.stylesEditor.animationTab).toBe('cameraMotion');
	expect(state.stylesEditor.cameraIndex).toBe(1);
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Shake');
	expect(container.querySelector('[data-studio-selection] bdi')?.textContent).toContain('2 / 2');
	stack[1].locked = true;
	expect((await menu())[1].disabled).toBe(true);
	stack[1].locked = false;
	(await menu())[1].click();
	await tick();
	expect(stack[1]).toMatchObject({ start: 3000, end: 4000, additionalRanges: [] });
	(await menu())[1].click();
	await tick();
	expect(stack).toHaveLength(1);
	expect(stack[0].end).toBeNull();
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(project.content.cameraMotion).toHaveLength(2);
});

it('marks active animation categories and clears hidden or removed effects', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Animations, false, 1440);
	const project = globalState.currentProject!;
	const { content } = project;
	const scope = animationScope(project, 'arabic');
	const ids = [-4, -3, -2, 12];
	content.environment = environmentDefaults('goldenHall');
	content.cameraMotion.push(cameraDefaults('shake'));
	content.screenEffects['screen:test'] = screenDefaults('rain');
	applyAnimation(scope, 12, { variant: 0 });
	await tick();
	for (const id of ids) {
		const badge = root.querySelector<HTMLElement>('[data-studio="' + id + '"] .badge')!;
		expect(badge.classList.contains('dot')).toBe(id === -3);
		expect(badge.textContent).toBe(id === -3 ? '' : '1');
		const gap =
			badge.nextElementSibling!.getBoundingClientRect().left - badge.getBoundingClientRect().right;
		expect(gap).toBeGreaterThan(0);
		expect(gap).toBeLessThan(12);
	}
	content.cameraMotion.push(cameraDefaults('impact'));
	await tick();
	expect(root.querySelector('[data-studio="-2"] .badge')?.textContent).toBe('2');
	content.cameraMotion.pop();

	content.environment = environmentDefaults('staticScene');
	content.cameraMotion[0].enabled = false;
	content.layerFlags['screen:test'] = { locked: false, hidden: true };
	applyAnimation(scope, 12, undefined);
	await tick();
	for (const id of ids) expect(root.querySelector('[data-studio="' + id + '"] .badge')).toBeNull();
});

it('keeps Camera independent of text 3D and reuses video parallax with or without a room', async () => {
	await page.viewport(1100, 700);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	project.projectEditorState.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	const history = getProjectSession(project).history;
	const editor = render(ProjectEditor);
	editor.container.style.height = 'calc(100vh - 40px)';
	await pressPanel(editor.container, '[data-studio="-2"]');
	await tick();
	const root = editor.container;
	const impact = root.querySelector<HTMLButtonElement>('.library [title="Impact"]')!;
	impact.click();
	await tick();
	expect(project.content.cameraMotion[0]).toMatchObject({
		kind: 'impact',
		start: 1410,
		target: 'composition',
		edge: 0
	});
	expect(getAnimation(animationScope(project, 'arabic'), 13)).toBeUndefined();
	expect(root.querySelector('.library')).toBeNull();
	await pressPanel(root, '[data-gallery]');
	expect(root.querySelector('.library [title="Impact"]')?.ariaPressed).toBe('true');
	await pressPanel(root, '.library [title="Impact"]');
	expect(project.content.cameraMotion).toHaveLength(1);
	await studioAction(root, 'Duplicate');
	expect(project.content.cameraMotion).toHaveLength(2);
	expect(root.querySelector('[data-studio-selection] bdi')?.textContent).toContain('2 / 2');
	await pressPanel(root, '[data-next]');
	await pressPanel(root, '[data-studio-selection] button[aria-label^="Hide"]');
	expect(project.content.cameraMotion.map((m) => m.enabled)).toEqual([false, true]);
	await pressPanel(root, '[data-next]');
	await studioAction(root, 'Delete');
	expect(project.content.cameraMotion.map((m) => m.enabled)).toEqual([false]);
	expect(history.undo()).toBe(true);
	await tick();
	expect(project.content.cameraMotion).toHaveLength(2);
	expect(history.undo()).toBe(true);
	expect(history.undo()).toBe(true);
	expect(history.undo()).toBe(true);
	await tick();
	expect(project.content.cameraMotion).toHaveLength(0);
	expect(root.querySelector('.library [title="Impact"]')?.ariaPressed).toBe('false');
	await pressPanel(root, '[data-studio="-3"]');

	const env = project.content.environment;
	expect(env.kind).toBe('staticScene');
	const mode = root.querySelector<HTMLButtonElement>('.library section .panel-select')!;
	expect(mode.textContent?.trim()).toBe('Replace Background');
	expect(root.querySelector('.library section input[type=checkbox]')).toBeNull();
	expect(env.mode).toBe(0);
	const none = root.querySelector('.library [title="None"]')!;
	expect(none.querySelector('.strip')?.textContent).toBe('block');
	expect(none.querySelector('img')).toBeNull();
	root.querySelector<HTMLButtonElement>('.library [title="Deep Space"]')!.click();
	await tick();
	expect(env.mode).toBe(0);
	expect(root.textContent).toContain('Moving Fog');
	await pressPanel(root, '[data-gallery]');
	await pressPanel(root, '.library [title="None"]');
	const background = root.querySelector<HTMLButtonElement>('.library section .panel-select')!;
	await chooseOption(background, 2);
	expect(env.mode).toBe(2);
	await pressPanel(root, '[data-gallery]');
	const hall = root.querySelector<HTMLButtonElement>('.library [title="Golden Hall"]')!;
	hall.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => effectPreview.value?.camera?.environment?.kind).toBe('goldenHall');
	hall.dispatchEvent(new PointerEvent('pointerleave'));
	expect(env.kind).toBe('staticScene');
	hall.click();
	await tick();
	expect(env).toMatchObject({ kind: 'goldenHall', mode: 2 });
	root.querySelector<HTMLButtonElement>('.palettes [title="Royal Blue"]')!.click();
	await tick();
	expect(env).toMatchObject({ kind: 'goldenHall', mode: 2, tint: '#4585ff' });
	await pressPanel(root, '[data-gallery]');
	await pressPanel(root, '.library [title="Golden Hall"] ~ .deselect');
	await tick();
	expect(env).toMatchObject({ kind: 'staticScene', mode: 2 });
	expect(history.undo()).toBe(true);
	await tick();
	expect(env.tint).toBe('#4585ff');
	expect(history.undo()).toBe(true);
	await tick();
	expect(env.tint).toBe('#ffa342');
	if (root.querySelector('[data-gallery]')) await pressPanel(root, '[data-gallery]');
	root.querySelectorAll<HTMLButtonElement>('.library .categories button')[2].click();
	await tick();
	expect(root.querySelector('.library [title="Golden Hall"]')).toBeNull();
	root.querySelector<HTMLButtonElement>('.library [title="Cherry Blossom"]')!.click();
	await tick();
	expect(env).toMatchObject({ kind: 'cherryBlossom', mode: 2 });
	expect(history.undo()).toBe(true);
	expect(history.undo()).toBe(true);
	await tick();
	expect(env).toMatchObject({ kind: 'staticScene', mode: 2 });
});

it('filters environments and removes the active scene from its checkmark on mobile', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	const styles = project.projectEditorState.stylesEditor;
	styles.animationTab = 'camera';
	styles.environmentTab = true;
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	await pressPanel(container, '[data-studio="-3"]');
	container.querySelectorAll<HTMLButtonElement>('.library .categories button')[3].click();
	await tick();
	const card = container.querySelector<HTMLButtonElement>('.library [title="Aurora Borealis"]')!;

	const mode = container.querySelector<HTMLButtonElement>('.library section .panel-select')!;
	expect(mode.value).toBe('0');
	await chooseOption(mode, 1);
	card.click();
	await tick();
	expect(project.content.environment).toMatchObject({ kind: 'aurora', mode: 1 });
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe(
		'Aurora Borealis'
	);
	const revision = getProjectSession(project).history.mutation;
	await pressPanel(container, '[data-gallery]');
	await inspectHeldCard(
		container.querySelector<HTMLElement>('.library [title="Aurora Borealis"]')!
	);
	expect(styles.compactAnimationInspector).toBe(true);
	expect(getProjectSession(project).history.mutation).toBe(revision);
	await pressPanel(container, '.studio-title .back');
	await pressPanel(container, '[data-studio="-3"]');
	await pressPanel(container, '[data-gallery]');
	expect(container.querySelectorAll('.library .categories button')[3].ariaPressed).toBe('true');
	container
		.querySelector<HTMLButtonElement>('.library [title="Aurora Borealis"]')!
		.parentElement!.querySelector<HTMLButtonElement>('.deselect')!
		.click();
	await tick();
	expect(project.content.environment).toMatchObject({ kind: 'staticScene', mode: 1 });
	expect(getProjectSession(project).history.undo()).toBe(true);
	styles.compactAnimationInspector = true;
	await tick();
	expect(container.querySelector('.palettes button[aria-pressed=true]')).toBeTruthy();
});

it('previews Moving Capsule colors on translations before closing and undoes the entire gesture', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	selectPreviewLayer(project, edition, 1410);
	const scope = animationScope(project, edition);
	const { container } = render(ProjectEditor);
	await pressPanel(container, '[data-studio="11"]');
	await pressPanel(container, '.library [data-animation="11-3"]');
	const input = container.querySelector<HTMLInputElement>(
		'[data-slot="11"] .word-fields input[type=color]'
	)!;
	const initial = getAnimation(scope, 11)?.appearance?.color;
	const { history } = getProjectSession(project);
	for (const color of ['#1f0404', '#2480dd']) {
		input.value = color;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		await expect.poll(() => getAnimation(scope, 11)?.appearance?.color).toBe(color);
		expect(history.inTransaction).toBe(true);
	}
	input.dispatchEvent(new Event('change', { bubbles: true }));
	expect(history.undo()).toBe(true);
	await tick();
	expect(getAnimation(scope, 11)?.variant).toBe(3);
	expect(getAnimation(scope, 11)?.appearance?.color).toBe(initial);
	input.value = '#012abc';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new Event('cancel'));
	await tick();
	expect(history.inTransaction).toBe(false);
	expect(getAnimation(scope, 11)?.appearance?.color).toBe(initial);
});

it('shows shared translation timings and keeps Current Word Only editable under Spiral', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	const clip = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	const tr = clip.translations[edition] as VerseTranslation;
	tr.setWbwRange(1, 2, 4);
	selectPreviewLayer(project, edition, 1410);
	const scope = animationScope(project, edition);
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="13"]');
	await pressPanel(container, '.library [data-animation="13-2"]');
	const message = get(animationLabels).cameraNonLinear();
	expect(container.querySelector('[data-slot="13"]')?.textContent).toContain(message);
	tr.setWbwRange(1, 3, 4);
	await tick();
	expect(container.querySelector('[data-slot="13"]')?.textContent).not.toContain(message);
	await pressPanel(container, '[data-studio="11"]');
	await pressPanel(container, '.library [data-animation="11-13"]');
	expect(getAnimation(scope, 11)?.variant).toBe(13);
	expect(getAnimation(scope, 13)?.variant).toBe(2);
});

it('previews Orbit without writing, applies it and undoes the scene', async () => {
	await page.viewport(1100, 700);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	project.projectEditorState.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	const history = getProjectSession(project).history;
	const editor = render(ProjectEditor);
	editor.container.style.height = 'calc(100vh - 40px)';
	await pressPanel(editor.container, '[data-studio="13"]');
	await tick();
	const orbit = editor.container.querySelector<HTMLButtonElement>('.library [title="Orbit"]')!;
	const camera = project.content.videoStyle.getStylesOfTarget('arabic').findStyle('animation-13')!;
	const revision3D = history.mutation;
	orbit.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => effectPreview.value?.(camera)).toBe('{"variant":0}');
	orbit.dispatchEvent(new PointerEvent('pointerleave'));
	expect(history.mutation).toBe(revision3D);
	orbit.click();
	await tick();
	expect(camera.value).toBe('{"variant":0}');
	expect(editor.container.querySelector('[data-slot="13"] [data-field="radius"]')).toBeTruthy();
	const direction = editor.container.querySelector<HTMLButtonElement>(
		'[data-slot="13"] .panel-select[id$="reverse"]'
	)!;
	expect(direction.value).toBe('-1');
	for (const value of ['0', '1', '-1']) {
		await chooseOption(direction, ['-1', '1', '0'].indexOf(value));
		expect(JSON.parse(String(camera.value)).camera.reverse).toBe(
			value === '-1' ? undefined : Number(value)
		);
	}
	for (let i = 0; i < 3; i++) expect(history.undo()).toBe(true);
	await tick();
	const travel = editor.container.querySelector<HTMLInputElement>(
		'[data-slot="13"] [data-field="travel"] input[type="range"]'
	)!;
	expect(travel.value).toBe('640');
	for (const side of ['previous', 'following']) {
		const neighbor = editor.container.querySelector<HTMLInputElement>(
			'[data-slot="13"] [data-field="' + side + '"] input[type="range"]'
		)!;
		expect(neighbor.value).toBe('2');
	}
	expect(travel.style.getPropertyValue('--fill')).toMatch(/%$/);
	const transition = editor.container.querySelector<HTMLButtonElement>(
		'[data-slot="13"] .panel-select[id$="transition"]'
	)!;
	expect(transition.value).toBe('0');
	await chooseOption(transition, 2);
	expect(JSON.parse(String(camera.value)).camera.transition).toBe(2);
	expect(history.undo()).toBe(true);
	await tick();
	const link = editor.container.querySelector<HTMLButtonElement>('.word-link')!;
	expect(link.ariaPressed).toBe('false');
	link.click();
	await tick();
	expect(link.ariaPressed).toBe('true');
	expect(history.undo()).toBe(true);
	await tick();
	expect(link.ariaPressed).toBe('false');
	await studioAction(editor.container, get(animationLabels).cameraCompare());
	expect(effectPreview.value?.(camera)).toBe('');
	expect(camera.value).toBe('{"variant":0}');
	await studioAction(editor.container, get(animationLabels).cameraEnd());
	expect(effectPreview.value).toBeUndefined();
	expect(history.undo()).toBe(true);
	await tick();
	expect(camera.value).toBe('');

	expect(editor.container.querySelectorAll('.library svg.diagram')).toHaveLength(27);
	expect(editor.container.querySelectorAll('.library .sample:not(.none)')).toHaveLength(27);
	editor.container.querySelector<HTMLButtonElement>('.library [title="Fly Through"]')!.click();
	await tick();
	expect(JSON.parse(String(camera.value)).variant).toBe(17);
	const crossing = editor.container.querySelector<HTMLInputElement>(
		'[data-slot="13"] [data-field="crossing"] input'
	)!;
	expect(crossing.checked).toBe(true);
	crossing.click();
	await tick();
	expect(JSON.parse(String(camera.value)).camera.crossing).toBe(0);
	expect(history.undo()).toBe(true);
	await tick();
	expect(crossing.checked).toBe(true);
});

it.each(['mushaf-style', 'riwayah', 'fit-text-to-box', 'max-line'] as const)(
	'opens the setting responsible for the typography lock %s',
	async (key) => {
		await page.viewport(1600, 1000);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Style;
		selectPreviewLayer(project, 'arabic', 1410);
		const styles = animationScope(project, 'arabic').styles!;
		if (key === 'mushaf-style') styles.setStyle(key, 'Indopak');
		if (key === 'riwayah') styles.setStyle(key, 'Warsh');
		if (key === 'max-line') styles.setStyle(key, '2');
		if (key === 'fit-text-to-box') {
			styles.setStyle('max-height', 160);
			styles.setStyle(key, true);
		}
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		await tick();
		if (key === 'fit-text-to-box') textSelection(project).fontSizeLimit = 'box';
		if (key === 'max-line') textSelection(project).fontSizeLimit = { lines: 2 };
		await tick();
		const lock = container.querySelector<HTMLButtonElement>('.dock [data-lock="' + key + '"]')!;
		const capped = key === 'fit-text-to-box' || key === 'max-line';
		expect(lock.textContent).toContain(capped ? 'Capped by ' : 'Locked by ');
		expect(lock.querySelector('span')?.textContent).toBe(capped ? 'vertical_align_top' : 'lock');
		if (key !== 'riwayah') expect(lock.title).toBeTruthy();
		lock.click();
		await expect
			.poll(() =>
				container.querySelector('[data-style="' + key + '"], [data-property="' + key + '"]')
			)
			.toBeTruthy();
	}
);
it('opens Progressive Reading from its color lock without changing the saved color', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	const scope = animationScope(project, 'arabic');
	scope.styles!.setStyle('text-color', '#f7c960');
	applyAnimation(scope, 11, defaultAnimation(11, 21));
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	const lock = container.querySelector<HTMLButtonElement>('.dock [data-lock="animation-11"]')!;
	expect(lock.textContent).toContain('Locked by Progressive Reading');
	expect(container.querySelector('.dock [data-style="text-color"][inert]')).toBeTruthy();

	lock.click();
	await expect
		.poll(() => container.querySelector('[data-slot="11"][data-variant="21"]'))
		.toBeTruthy();
	const colors = container.querySelectorAll<HTMLInputElement>(
		'[data-slot="11"] input[type="color"]'
	);
	expect(Array.from(colors, (input) => input.value)).toEqual(['#808080', '#ffffff']);
	expect(scope.styles!.getEffectiveValue('text-color')).toBe('#f7c960');

	await pressPanel(container, '[data-slot="11"] [data-gallery]');
	await tick();
	const cards = Array.from(container.querySelectorAll<HTMLButtonElement>('.library .sample'));
	const index = cards.findIndex((b) => b.textContent?.includes('Cumulative Reading'));
	expect(index).toBeGreaterThanOrEqual(0);
	expect(cards[index + 1].textContent).toContain('Progressive Reading');
	await expect.poll(() => cards[index + 1].querySelector('img')?.naturalWidth).toBeGreaterThan(0);

	await pressPanel(container, '.library [data-animation="11-1"]');
	expect(getAnimation(scope, 11)).toMatchObject({ variant: 1 });
	expect(getAnimation(scope, 11)?.additional).toBeUndefined();
});

it('previews without edits, adjusts timing and keeps the selected layer across Style and Animations', async () => {
	await page.viewport(1100, 700);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	const history = getProjectSession(project).history;
	const editor = render(ProjectEditor);
	editor.container.style.height = 'calc(100vh - 40px)';
	render(TitleBar);
	const tabs = document.querySelectorAll<HTMLButtonElement>(
		'nav[data-tauri-drag-region] button, button.export'
	);
	tabs[4].click();
	await tick();
	const menu = editor.container.querySelector('.catalogue')!;
	expect(
		Array.from(menu.querySelectorAll<HTMLElement>('[data-studio]'), (b) => b.dataset.studio)
	).toEqual(['0', '2', '1', '12', '13', '11', '-4', '-2', '-3', '-1']);
	expect(menu.querySelector('[data-studio="0"]')?.ariaPressed).toBe('true');
	await pressPanel(editor.container, '.catalogue footer [data-studio="-1"]');

	const [reading, ...combos] =
		editor.container.querySelectorAll<HTMLButtonElement>('.library .sample');
	expect(reading.textContent).toContain('Cumulative Reading');
	expect(reading.querySelector('img')?.src).toContain('cumulative-reading-ar.jpg');
	expect(combos.length).toBeGreaterThanOrEqual(combinations.length);
	const rainfall = combinations[0];
	const presetColor = rainfall.look['line-background-color'];
	const entrance = rainfall.animations[0]!;
	const exit = rainfall.animations[1]!;
	combos[0].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => !!effectPreview.value).toBe(true);
	const barColor = project.content.videoStyle
		.getStylesOfTarget('arabic')
		.findStyle('line-background-color')!;
	expect(presetColor).toBeDefined();
	expect(effectPreview.value?.(barColor)).toBe(presetColor);
	combos[0].dispatchEvent(new PointerEvent('pointerleave'));
	const modes = editor.container.querySelectorAll<HTMLButtonElement>('.library .mode button');
	expect(Array.from(modes, (b) => b.ariaPressed)).toEqual(['true', 'false']);
	modes[1].click();
	await tick();
	expect(Array.from(modes, (b) => b.ariaPressed)).toEqual(['false', 'true']);
	combos[0].dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	const entryStyle = project.content.videoStyle
		.getStylesOfTarget('arabic')
		.findStyle('animation-0')!;
	await expect.poll(() => effectPreview.value?.(entryStyle)).toBe(JSON.stringify(entrance));
	expect(effectPreview.value?.(barColor)).toBeUndefined();
	combos[0].dispatchEvent(new PointerEvent('pointerleave'));
	modes[0].click();
	await tick();
	expect(effectPreview.value).toBeUndefined();
	expect(combos[0].querySelector('img')?.src).toContain('mix-0-pair.jpg');
	const hoverToggle = editor.container.querySelector<HTMLButtonElement>(
		'.library header button[aria-label="Preview on hover"]'
	)!;
	hoverToggle.click();
	await tick();
	combos[0].click();
	await tick();
	const confirmation = editor.container.querySelector<HTMLDialogElement>('.library dialog[open]')!;
	expect(confirmation.matches(':modal')).toBe(true);
	expect(editor.container.querySelector('.library .panel-select')).toBeNull();
	expect(confirmation.querySelector('button[aria-pressed]')).toBeNull();
	const preview = confirmation.querySelector<HTMLButtonElement>(
		':scope > div:last-child button:first-child'
	)!;
	preview.dispatchEvent(new PointerEvent('pointerenter'));
	expect(effectPreview.value).toBeUndefined();
	preview.click();
	expect(effectPreview.value?.(barColor)).toBe(presetColor);
	confirmation.dispatchEvent(new Event('cancel'));
	await tick();
	expect(editor.container.querySelector('.library dialog')).toBeNull();
	expect(effectPreview.value).toBeUndefined();
	hoverToggle.click();
	combos[0].click();
	await tick();
	expect(modes[0].ariaPressed).toBe('true');
	const scope = animationScope(project, 'arabic');
	expect(getAnimation(scope, 0)).toBeUndefined();
	expect(history.canUndo).toBe(false);
	editor.container
		.querySelector<HTMLButtonElement>('.library dialog[open] div:last-child button:last-child')!
		.click();
	await tick();
	expect(editor.container.querySelector('.library dialog')).toBeNull();
	expect(barColor.value).toBe(presetColor);
	expect(getAnimation(scope, 0)?.variant).toBe(entrance.variant);
	expect(getAnimation(scope, 1)?.variant).toBe(exit.variant);
	const timingToggle = editor.container.querySelector<HTMLButtonElement>('.stack .duration')!;
	expect(timingToggle.textContent).toContain('Show timing');
	const collapsedColor = getComputedStyle(timingToggle).color;
	await pressPanel(editor.container, '.stack .duration');
	expect(timingToggle.textContent).toContain('Hide timing');
	expect(getComputedStyle(timingToggle).color).not.toBe(collapsedColor);
	expect(editor.container.querySelectorAll('.lane .bar')).toHaveLength(
		Object.keys(rainfall.animations).length
	);
	const inspector = editor.container.querySelector<HTMLElement>('aside.inspector')!;
	const search = inspector.querySelector<HTMLInputElement>('[role="searchbox"]')!;
	const before = history.mutation;
	search.value = 'duration';
	search.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	inspector.querySelector<HTMLButtonElement>('.overflow-y-auto button')!.click();
	await tick();
	expect(inspector.querySelector('[data-field="duration"]')?.closest('details')?.open).toBe(true);
	expect(history.mutation).toBe(before);
	const bars = editor.container.querySelector<HTMLButtonElement>('.bars')!;
	bars.click();
	await tick();
	expect(editor.container.querySelector('.applied .bar')).toBeNull();
	bars.click();
	await tick();
	const seek = editor.container.querySelector<HTMLButtonElement>('.applied .seek')!;
	const rect = seek.getBoundingClientRect();
	vi.spyOn(seek, 'setPointerCapture').mockImplementation(() => {});
	seek.dispatchEvent(
		new PointerEvent('pointerdown', { bubbles: true, clientX: rect.left + rect.width / 2 })
	);
	seek.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	const time = project.projectEditorState.timeline.cursorPosition;
	expect(project.projectEditorState.timeline.movePreviewTo).toBe(time);
	await tick();
	expect(
		parseFloat(editor.container.querySelector<HTMLElement>('.applied .playhead')!.style.left)
	).toBeCloseTo(50, 0);
	expect(history.mutation).toBe(before);
	const handle = editor.container.querySelector<HTMLButtonElement>('.lane .right')!;
	vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
	handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 12 }));
	handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 32 }));
	handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 32 }));
	await tick();
	expect(getAnimation(scope, 0)?.duration).toBeGreaterThan(entrance.duration!);
	expect(project.projectEditorState.timeline.cursorPosition).toBe(time);
	history.undo();
	expect(getAnimation(scope, 0)?.duration).toBe(entrance.duration);
	history.undo();
	expect(getAnimation(scope, 0)).toBeUndefined();
	expect(getAnimation(scope, 1)).toBeUndefined();
	history.redo();
	await pressPanel(editor.container, '[data-studio="0"]');
	const timing = editor.container.querySelectorAll<HTMLButtonElement>(
		'[data-studio="0"],[data-studio="2"],[data-studio="1"]'
	);
	expect(timing[0].ariaPressed).toBe('true');
	expect(editor.container.querySelector('[data-slot="0"]')).toBeTruthy();
	for (const family of [0, 1]) {
		timing[family ? 2 : 0].click();
		await tick();
		await pressPanel(editor.container, '[data-gallery]');
		expect(editor.container.querySelectorAll('.library .sample')).toHaveLength(33);
		const cards = editor.container.querySelectorAll<HTMLButtonElement>('.library .sample');
		const current = Array.from(cards).find((card) => card.ariaPressed === 'true')!;
		expect(current.ariaPressed).toBe('true');
		const slot = scope.styles!.findStyle(family ? 'animation-1' : 'animation-0')!;
		const applied = JSON.stringify(getAnimation(scope, family));
		const mutation = history.mutation;
		current.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
		await expect.poll(() => effectPreview.value?.(slot)).toBe(applied);
		current.dispatchEvent(new PointerEvent('pointerleave'));
		expect(effectPreview.value).toBeUndefined();
		expect(history.mutation).toBe(mutation);
		current.click();
		await tick();
		expect(editor.container.querySelector('.library')).toBeNull();
		await pressPanel(editor.container, '[data-gallery]');
		await pressPanel(editor.container, '.library .deselect');
		await tick();
		expect(getAnimation(scope, family)).toEqual({ variant: 0, duration: 0 });
		expect(editor.container.querySelector('.library .cards [aria-pressed=true].sample')).toBeNull();
		history.undo();
		await tick();
	}
	timing[1].click();
	await tick();
	if (editor.container.querySelector('[data-gallery]')) {
		await pressPanel(editor.container, '[data-gallery]');
		await pressPanel(editor.container, '.clear-family .sample');
	}
	const loop = editor.container.querySelector<HTMLButtonElement>(
		'.library [data-animation="2-10"]'
	)!;
	loop.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => !!effectPreview.value).toBe(true);
	for (const key of ['animation-0', 'animation-1'] as const) {
		expect(effectPreview.value?.(scope.styles!.findStyle(key)!)).toBe(
			JSON.stringify({ variant: 0, duration: 0 })
		);
	}
	loop.dispatchEvent(new PointerEvent('pointerleave'));
	expect(effectPreview.value).toBeUndefined();
	loop.click();
	expect(getAnimation(scope, 0)?.variant).toBe(entrance.variant);
	expect(getAnimation(scope, 1)?.variant).toBe(exit.variant);
	await tick();
	const direction = editor.container.querySelectorAll<HTMLButtonElement>(
		'[data-field="direction"] button[aria-pressed]'
	);
	const ping = editor.container.querySelector<HTMLInputElement>(
		'[data-slot="2"] input[id$="-pingPong"]'
	)!;
	const info = ping.closest('.field')!.querySelector<HTMLButtonElement>('.style-info-trigger')!;
	const tooltip = info.nextElementSibling!;
	info.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	expect(tooltip.matches(':popover-open')).toBe(true);
	expect(tooltip.textContent?.trim()).toBeTruthy();
	info.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
	expect(tooltip.matches(':popover-open')).toBe(false);
	info.focus();
	expect(tooltip.matches(':popover-open')).toBe(true);
	info.click();
	expect(ping.checked).toBe(false);
	info.blur();
	expect(tooltip.matches(':popover-open')).toBe(false);
	expect(direction[0].getAttribute('aria-pressed')).toBe('true');
	for (const value of ['ltr', 'rtl', 'auto']) {
		direction[['auto', 'ltr', 'rtl'].indexOf(value)].click();
		await tick();
		expect(getAnimation(scope, 2)?.reverse).toBe(value === 'auto' ? undefined : value === 'rtl');
	}
	await pressPanel(editor.container, '[data-gallery]');
	const clearLoop = editor.container.querySelector<HTMLButtonElement>('.clear-family .sample')!;
	clearLoop.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	await expect.poll(() => effectPreview.value?.(scope.styles!.findStyle('animation-2')!)).toBe('');
	expect(effectPreview.value?.(scope.styles!.findStyle('animation-0')!)).toBeUndefined();
	expect(getAnimation(scope, 2)?.variant).toBe(10);
	clearLoop.click();
	expect(effectPreview.value).toBeUndefined();
	await tick();
	expect(getAnimation(scope, 2)).toBeUndefined();
	expect(editor.container.querySelector('.library .cards .sample[aria-pressed=true]')).toBeNull();
	expect(getAnimation(scope, 0)?.variant).toBe(entrance.variant);
	expect(getAnimation(scope, 1)?.variant).toBe(exit.variant);
	history.undo();
	await tick();
	expect(editor.container.querySelector('.library [data-animation="2-10"]')?.ariaPressed).toBe(
		'true'
	);
	timing[0].click();
	await tick();
	editor.container.querySelectorAll<HTMLButtonElement>('.scope button')[1].click();
	await tick();
	if (editor.container.querySelector('[data-gallery]'))
		await pressPanel(editor.container, '[data-gallery]');
	await pressPanel(editor.container, '.library [data-animation="0-6"]');
	await tick();
	expect(getAnimation(animationScope(project, 'arabic'), 0)?.variant).toBe(6);
	expect(getAnimation(scope, 0)?.variant).toBe(entrance.variant);
	tabs[3].click();
	await tick();
	tabs[4].click();
	await tick();
	expect(getAnimation(animationScope(project, 'arabic'), 0)?.variant).toBe(6);
	const effects = editor.container.querySelectorAll<HTMLButtonElement>('.catalogue [data-family]');
	expect(effects).toHaveLength(9);
	const [clipId] = animationScope(project, 'arabic').clips;
	for (const button of effects) {
		const beforeHover = history.mutation;
		expect(button.querySelector('.material-icons-outlined')?.textContent).toBeTruthy();
		button.click();
		await tick();
		expect(button.ariaPressed).toBe('true');
		if (editor.container.querySelector('[data-gallery]'))
			await pressPanel(editor.container, '[data-gallery]');
		const card = editor.container.querySelector<HTMLButtonElement>('.library .cards .sample')!;
		expect(card.classList.contains('none')).toBe(false);
		card.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
		await expect.poll(() => !!effectPreview.value).toBe(true);
		for (const key of ['animation-0', 'animation-1'] as const) {
			const edge = scope.styles!.findStyle(key)!;
			expect(effectPreview.value?.(edge, clipId)).toBe(JSON.stringify({ variant: 0, duration: 0 }));
			expect(effectPreview.value?.(edge)).toBeUndefined();
		}
		card.dispatchEvent(new PointerEvent('pointerleave'));
		expect(effectPreview.value).toBeUndefined();
		expect(history.mutation).toBe(beforeHover);
		// A combination can already have selected this card.
		if (card.ariaPressed !== 'true') card.click();
		await tick();
		expect(button.classList.contains('enabled')).toBe(true);
		if (editor.container.querySelector('[data-gallery]'))
			await pressPanel(editor.container, '[data-gallery]');
		expect(editor.container.querySelector('.clear-family .star')).toBeNull();
		await pressPanel(editor.container, '.clear-family .sample');
		expect(editor.container.querySelector('.library .cards .sample[aria-pressed=true]')).toBeNull();
		expect(button.classList.contains('enabled')).toBe(false);
		expect(getAnimation(animationScope(project, 'arabic'), 0)?.variant).toBe(6);
	}
	editor.container.querySelector<HTMLButtonElement>('[data-family="line-background"]')!.click();
	await tick();
	await pressPanel(editor.container, '.library [data-animation="3-0"]');
	await tick();
	const panel = editor.container.querySelector<HTMLElement>('.motion-detail')!;
	expect(window.scrollY).toBe(0);
	expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
	panel.scrollTop = panel.scrollHeight;
	expect(panel.scrollTop).toBeGreaterThan(0);
	expect(window.scrollY).toBe(0);
	const appearanceSearch = editor.container.querySelector<HTMLInputElement>(
		'aside.inspector [role="searchbox"]'
	)!;
	const beforeSearch = history.mutation;
	appearanceSearch.value = 'line-background-color';
	appearanceSearch.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	editor.container
		.querySelector<HTMLButtonElement>('aside.inspector .overflow-y-auto button')!
		.click();
	await tick();
	await tick();
	expect(
		editor.container.querySelector('[data-effect-property="line-background-color"].focused')
	).toBeTruthy();
	expect(history.mutation).toBe(beforeSearch);
	const color = editor.container.querySelector<HTMLInputElement>(
		'[data-slot="3"] [data-style="line-background-color"] input[type="text"]'
	)!;
	color.value = '#123456';
	color.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	const selected = animationScope(project, 'arabic');
	expect(selected.styles!.getEffectiveValue('line-background-color', selected.clips[0])).toBe(
		'#123456'
	);
	expect(scope.styles!.getEffectiveValue('line-background-color')).not.toBe('#123456');
	history.undo();
	expect(selected.styles!.getEffectiveValue('line-background-color', selected.clips[0])).not.toBe(
		'#123456'
	);
});
it.each([390, 1440])('keeps camera and word animations independent at %i px', async (width) => {
	await page.viewport(width, 840);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	await pressPanel(container, '[data-studio="11"]');
	const grid = container.querySelector<HTMLElement>('.library .cards')!;
	expect(grid.querySelectorAll('.sample')).toHaveLength(22);
	expect(getComputedStyle(grid).gridTemplateColumns.split(' ')).toHaveLength(3);
	expect(grid.querySelector('.none')).toBeNull();
	expect(container.querySelector('.library .limit')).toBeNull();
	await pressPanel(container, '.library [data-animation="11-14"]');
	const chips = '.style-editor .stack .chip';
	expect(container.querySelector('.stack .duration:first-child')).toBeTruthy();
	await pressPanel(container, '.stack .duration');
	if (width === 390) await pressPanel(container, '.studio-title .back');
	await pressPanel(container, '[data-target="translation"]');
	expect(container.querySelector('.applied')).toBeNull();
	const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
	applyAnimation(animationScope(project, edition), 11, { variant: 3 });
	await tick();
	expect(container.querySelectorAll(chips)).toHaveLength(1);
	expect(container.querySelector(chips)?.textContent).toContain('Moving Capsule');
	await pressPanel(container, '[data-target="global"]');
	expect(container.querySelector('.applied')).toBeNull();
	expect(container.querySelectorAll('.catalogue [data-family]:disabled')).toHaveLength(0);
	await pressPanel(container, '[data-studio="-2"]');
	await pressPanel(container, '.camera [title="Impact"]');
	expect(container.querySelectorAll(chips)).toHaveLength(1);
	expect(container.querySelector(chips)?.textContent).toContain('Impact');
	expect(container.querySelector('.stack .duration, .applied .seek')).toBeNull();
	await pressPanel(container, chips + ' button:last-child');
	expect(project.content.cameraMotion).toHaveLength(0);
	project.content.screenEffects['screen:rays'] = screenDefaults('rays');
	project.content.screenEffects['screen:leak'] = screenDefaults('leak');
	await tick();
	expect(container.querySelectorAll(chips)).toHaveLength(2);
	expect(container.querySelector(chips)?.textContent).toContain('Light Rays');
	expect(container.querySelector('.stack .chip:last-child')?.textContent).toContain('Light Leaks');
	await pressPanel(container, chips + ' button:first-child');
	expect(container.querySelector('.stack .chip:first-child button')?.ariaPressed).toBe('true');
	if (width === 390) await pressPanel(container, '.studio-title .back');
	const track = globalState.getSubtitleTrack;
	// The first clip is already selected, so another click on it would deselect it.
	const id = track.clips[1].id;
	if (width === 390) selectTimelineClip(track, id, false, false, edition);
	else
		await userEvent.click(
			container.querySelector<HTMLElement>(
				'[data-edition="' + edition + '"][data-edit-clip="' + id + '"]'
			)!
		);
	await tick();
	expect(container.querySelectorAll(chips)).toHaveLength(1);
	expect(container.querySelector(chips)?.textContent).toContain('Moving Capsule');
	const activeTarget = width === 390 ? 'translation' : 'global';
	expect(container.querySelector('[data-target="' + activeTarget + '"]')?.ariaPressed).toBe('true');
	await pressPanel(container, '[data-target="global"]');
	expect(container.querySelectorAll(chips)).toHaveLength(2);
	if (width === 390) selectTimelineClip(track, id);
	else
		await userEvent.click(container.querySelector<HTMLElement>('[data-subtitle-id="' + id + '"]')!);
	await tick();
	expect(container.querySelector(chips)?.textContent).not.toContain('Moving Capsule');
	expect(container.querySelectorAll(chips)).toHaveLength(1);
	expect(container.querySelector('.stack .duration:first-child')?.ariaExpanded).toBe('true');
	await pressPanel(container, chips + ' button:first-child');
	expect(container.querySelector('[data-slot="11"]')).toBeTruthy();
	expect(getAnimation(animationScope(project, 'arabic'), 11)?.variant).toBe(14);
	await pressPanel(container, chips + ' button:last-child');
	expect(container.querySelector(chips)).toBeNull();
	expect(getProjectSession(project).history.undo()).toBe(true);
	await tick();
	expect(container.querySelectorAll(chips)).toHaveLength(1);
});

it('opens anti-collision from an empty Arabic inspector search without changing styles', async () => {
	await page.viewport(1280, 800);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="essentials"]');
	const history = getProjectSession(project).history;
	const before = history.mutation;
	const search = container.querySelector<HTMLInputElement>('.studio-search input')!;
	search.value = 'anti';
	search.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	const inspector = container.querySelector('.style-settings-scroll')!;
	expect(inspector.textContent).toContain('No styles match');
	expect(inspector.querySelector('h3')?.textContent?.trim()).toBe('Suggestions');
	const result = inspector.querySelector<HTMLButtonElement>(
		'[data-result="style:anti-collision"]'
	)!;
	const icon = result.querySelector('.material-icons-outlined')!;
	expect(
		Math.abs(icon.getBoundingClientRect().left - search.getBoundingClientRect().left)
	).toBeLessThan(3);
	result.click();
	await expect.poll(() => container.querySelector('[data-style="anti-collision"]')).toBeTruthy();
	expect(history.mutation).toBe(before);
});

it('keeps conditional Quran controls reachable from text search on Video', async () => {
	await page.viewport(1280, 800);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	globalState.getSubtitleTrack.clips.push(
		new PredefinedSubtitleClip(170000, 171000, 'Basmala', '', false, null, null),
		new PredefinedSubtitleClip(171000, 172000, "Isti'adha", '', false, null, null)
	);
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="quran"]');
	for (const [id, count] of [
		['riwayah', 8],
		['mushaf-style', 4]
	] as const) {
		const picker = container.querySelector<HTMLButtonElement>(
			'[data-style="' + id + '"] .panel-select'
		)!;
		expect(await openOptions(picker)).toHaveLength(count);
		picker.click();
		await tick();
	}
	for (const name of [
		'basmala-style',
		'istiadha-style',
		'word-phonetics',
		'word-translation',
		'show-verse-number'
	])
		expect(container.querySelector('[data-style="' + name + '"]')).toBeTruthy();
	await pressPanel(container, '[data-target="global"]');
	const search = container.querySelector<HTMLInputElement>('.catalogue input')!;
	search.value = 'riwaya';
	search.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	const result = container.querySelector<HTMLButtonElement>('[data-result="style:riwayah"]')!;
	expect(result.disabled).toBe(false);
	result.click();
	await expect.poll(() => container.querySelector('[data-style="riwayah"]')).toBeTruthy();
	const link = '[data-style="verse-number-use-translation-color"]';
	expect(container.querySelector(link)).toBeNull();
	await pressPanel(container, '[data-target="translation"]');
	await pressPanel(container, '[data-studio="quran"]');
	expect(container.querySelector(link)).toBeTruthy();
});

it('labels the source tab from speech without counting quotations or changing the content tabs', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, true, 1440);
	const source = root.querySelector('[data-target="arabic"]')!;
	expect(source.textContent?.trim()).toBe('Source text');
	globalState.getSpeechTrack.clips = [new SpeechClip(0, 2000, 'السلام عليكم ورحمة الله وبركاته')];
	await tick();
	expect(source.textContent?.trim()).toBe('Arabic');
	globalState.getSpeechTrack.clips = [
		new SpeechClip(0, 2000, [
			citationPart('السلام عليكم ورحمة الله وبركاته'.repeat(10)),
			quranPart({ surah: 1, verse: 1, startWord: null, endWord: null }),
			textPart('Bonjour tout le monde, nous allons parler de la prière')
		])
	];
	await tick();
	expect(source.textContent?.trim()).toBe('French');
	expect(root.querySelector('.style-panel-tab')?.textContent).toContain('Normal text');
	globalState.currentProject!.detail.audioLanguage = 'en';
	await tick();
	expect(source.textContent?.trim()).toBe('English');
});

it('offers independent decorative brackets on Speech Quran translations', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, true, 1440);
	const content = globalState.currentProject!.content;
	const edition = new Edition('fr', 'French', 'Test', 'French', 'ltr', '', '', '', '');
	content.videoStyle.styles.push(
		...(await content.videoStyle.prepareSpeechStylesForEdition(edition))
	);
	content.projectTranslation.addedTranslationEditions = [edition];
	await tick();
	await pressPanel(root, '[data-target="translation"]');
	await pressPanel(root, '.style-panel-tab:nth-child(2)');
	await pressPanel(root, '[data-studio="quran"]');
	await pressPanel(root, '.style-control-groups details:last-child summary');
	await expect
		.poll(() => root.querySelector('[data-style="show-decorative-brackets"]'))
		.toBeTruthy();
	const style = '[data-style="decorative-brackets-font-family"]';
	expect(root.querySelector(style)).toBeTruthy();
	content.videoStyle.getStylesOfTarget('French-quran').setStyle('show-decorative-brackets', false);
	await tick();
	expect(root.querySelector(style)).toBeNull();
});

it('links each style to its animations without a reverse shortcut', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	const { container } = render(ProjectEditor);
	await tick();
	const categories = Array.from(
		container.querySelectorAll<HTMLElement>('.catalogue [data-family]'),
		(button) => button.dataset.family
	);
	expect(categories).toHaveLength(9);
	for (const category of categories) {
		const selector = '.catalogue [data-family="' + category + '"]';
		await pressPanel(container, selector);
		await pressPanel(container, '.library [data-effect-link="' + category + '"]');
		expect(state.currentTab).toBe(ProjectEditorTabs.Animations);
		expect(container.querySelector(selector)?.getAttribute('aria-pressed')).toBe('true');
		expect(container.querySelector('.library [data-effect-link]')).toBeNull();
		expect(container.querySelector('.library')?.textContent).not.toContain(
			'Multiple selections allowed'
		);

		const cards = container.querySelectorAll('.library .sample');
		expect(cards[0].classList.contains('none')).toBe(false);
		const first = category === 'word-by-word-highlight' ? 14 : 8;
		for (let i = 0; i <= 6; i++)
			expect(cards[i].querySelector('img')?.src).toContain(
				'-' + (i === 6 ? 0 : first + i) + '-ar.jpg'
			);
		state.currentTab = ProjectEditorTabs.Style;
		await tick();
	}
	container.querySelector<HTMLButtonElement>('.catalogue [data-family="background"]')!.click();
	await tick();
	const card = container.querySelector<HTMLButtonElement>('.library .relative button.card')!;
	card.click();
	await tick();
	expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe(card.title);
	await pressPanel(container, '[data-gallery]');
	expect(container.querySelector('.library .card')?.ariaPressed).toBe('true');
	await pressPanel(container, '.library .deselect');
	expect(container.querySelector('.library .card')?.ariaPressed).toBe('false');
});

it('restores independent library and subtitle tabs per project after navigation and reopening', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	const editor = render(ProjectEditor);
	await tick();
	const video = ['.bin nav button:last-child', '[data-text-library]'];
	for (const selector of video)
		editor.container.querySelector<HTMLButtonElement>(selector)!.click();
	await tick();
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	await tick();
	const subtitles = [
		'.desk .filters button:last-child',
		'.desk .inspector nav button:nth-child(2)'
	];
	for (const selector of subtitles)
		editor.container.querySelector<HTMLButtonElement>(selector)!.click();
	await tick();
	state.currentTab = ProjectEditorTabs.Style;
	await tick();
	const panels = editor.container.querySelectorAll<HTMLButtonElement>(
		'.catalogue .rows [data-studio]'
	);
	expect(
		Array.from(panels)
			.slice(0, 4)
			.map((b) => b.dataset.studio)
	).toEqual(['essentials', 'layout', 'quran', 'word-by-word-highlight']);
	expect(panels[0].ariaPressed).toBe('true');
	expect(editor.container.querySelector('.catalogue footer [data-studio="presets"]')).toBeTruthy();
	const shortcut = editor.container.querySelector<HTMLButtonElement>('.catalogue header .presets')!;
	const search = editor.container.querySelector('.catalogue header input[type="search"]')!;
	expect(shortcut.getBoundingClientRect().height).toBe(search.getBoundingClientRect().height);
	expect(getComputedStyle(shortcut).borderRadius).toBe(getComputedStyle(search).borderRadius);
	expect(shortcut.ariaPressed).toBe('false');
	const idle = getComputedStyle(shortcut).backgroundColor;
	await userEvent.hover(shortcut);
	const hovered = getComputedStyle(shortcut).backgroundColor;
	expect(hovered).toBe(idle);
	await userEvent.click(shortcut);
	expect(state.stylesEditor.libraryTab).toBe('presets');
	expect(shortcut.ariaPressed).toBe('true');
	expect(getComputedStyle(shortcut).backgroundColor).toBe(idle);
	for (const [i, titles] of [
		[1, ['Transform', 'Layout']],
		[2, ['Verse number']],
		[0, ['Typography', 'Spacing']]
	] as const) {
		panels[i].click();
		await tick();
		const panel = editor.container.querySelector('.style-panel-content')!;
		const sections = Array.from(
			panel.querySelectorAll('details[open] summary'),
			(s) => s.textContent
		);
		for (const title of titles) expect(sections).toContainEqual(expect.stringContaining(title));
	}
	expect(editor.container.querySelector('[data-studio="advanced"]')).toBeNull();
	const words = '.catalogue [data-family="word-by-word-highlight"]';
	editor.container.querySelector<HTMLButtonElement>(words)!.click();
	await tick();
	editor.container
		.querySelector<HTMLButtonElement>('[data-word-tools] button[aria-label="List"]')!
		.click();
	await tick();
	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(editor.container.querySelector('[data-studio="0"]')?.ariaPressed).toBe('true');
	await pressPanel(editor.container, '[data-studio="2"]');
	expect(editor.container.querySelector('[data-studio="2"]')?.ariaPressed).toBe('true');
	await pressPanel(editor.container, words);
	expect(state.stylesEditor.animationTiming).toBe(2);
	expect(editor.container.querySelector(words)?.ariaPressed).toBe('true');
	state.currentTab = ProjectEditorTabs.Style;
	await tick();
	expect(editor.container.querySelector(words)?.ariaPressed).toBe('true');
	expect(
		editor.container.querySelector('[data-word-tools] button[aria-label="List"]')?.ariaPressed
	).toBe('true');
	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(editor.container.querySelector(words)?.ariaPressed).toBe('true');
	expect(getProjectSession(project).history.canUndo).toBe(false);
	const file = encodeProject(project);
	await editor.unmount();
	const other = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = other;
	expect(other.projectEditorState.stylesEditor.animationTab).toBe('timing');
	expect(other.projectEditorState.stylesEditor.effectCategory).toBe('');
	const reopened = decodeProject(file);
	globalState.currentProject = reopened;
	const { container } = render(ProjectEditor);
	await tick();
	expect(container.querySelector(words)?.ariaPressed).toBe('true');
	reopened.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
	await tick();
	expect(container.querySelector(subtitles[0])?.ariaPressed).toBe('true');
	expect(container.querySelector(subtitles[1])?.classList.contains('chosen')).toBe(true);
	reopened.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	await tick();
	for (const selector of video) expect(container.querySelector(selector)?.ariaPressed).toBe('true');
});

it('stacks word animations, toggles individual cards and clears only the current family', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	selectPreviewLayer(project, 'arabic', 1410);
	const scope = animationScope(project, 'arabic');
	applyAnimation(scope, 2, { variant: 1 });
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="11"]');
	const cards = Array.from(
		container.querySelectorAll<HTMLButtonElement>('.library .cards .sample')
	);
	expect(cards).toHaveLength(22);
	expect(cards[0].dataset.animation).toBe('11-14');
	expect(container.querySelectorAll('.library .cards')).toHaveLength(1);
	expect(container.querySelectorAll('.library .tile .style-info-trigger')).toHaveLength(1);
	const info = container.querySelector<HTMLButtonElement>('.library .tile .style-info-trigger')!;
	const lastLine = Array.from(info.previousElementSibling!.getClientRects()).at(-1)!;
	const icon = info.getBoundingClientRect();
	expect(icon.left - lastLine.right).toBeGreaterThanOrEqual(0);
	expect(icon.left - lastLine.right).toBeLessThan(8);
	expect(icon.top).toBeLessThan(lastLine.bottom);
	expect(icon.bottom).toBeGreaterThan(lastLine.top);
	const tooltip = info.nextElementSibling!;
	info.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
	expect(tooltip.matches(':popover-open')).toBe(true);
	expect(tooltip.textContent).toContain('Word styles');
	info.click();
	expect(getAnimation(scope, 11)).toBeUndefined();
	info.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
	expect(tooltip.matches(':popover-open')).toBe(false);
	for (const card of cards) {
		const strip = card.querySelector('.strip')!;
		expect(strip.getBoundingClientRect().top).toBe(
			card.getBoundingClientRect().top + card.clientTop
		);
		expect(strip.querySelector('img')?.src).toContain(
			'/styles/animations/' +
				(card.dataset.animation === '11-21' ? 'cumulative-reading' : card.dataset.animation) +
				'-ar.jpg'
		);
	}
	const clip = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
	project.projectEditorState.timeline.cursorPosition = clip.startTime + 250;
	await pressPanel(container, '.library [data-animation="11-20"]');
	await tick();
	expect(getAnimation(scope, 11)?.variant).toBe(20);
	expect(container.querySelector('[data-field="maddMin"]')).toBeTruthy();
	const inspector = container.querySelector('aside.inspector')!;
	const labels = get(animationLabels);
	await vi.waitFor(() => expect(inspector.textContent).toContain(labels.maddCalculate()));
	expect(inspector.textContent).toContain(labels.maddHint());
	const digest = await mixDigest(recitationPlan(project).audios);
	for (const c of project.content.timeline.getRecitationTrack().clips) {
		if (c instanceof SubtitleClip) c.madd = { key: maddKey(c, digest), intervals: [] };
	}
	clip.madd!.intervals.push(
		{ word: 3, letter: 2, start: 200, end: 900 },
		{ word: 3, letter: 5, start: 1500, end: 2300 },
		{ word: 3, letter: 6, start: 2560, end: 2800 }
	);
	await vi.waitFor(() => expect(inspector.textContent).toContain(labels.maddPreview()));
	expect(inspector.querySelector('[data-field="sync"]')).toBeNull();
	expect(inspector.textContent).not.toContain(labels.maddCalculate());
	expect(inspector.textContent).not.toContain(labels.maddHint());
	expect(inspector.textContent).toContain(labels.maddCount());
	expect(scope.styles?.getEffectiveValue('font-family')).toBe('QPC2');
	for (const font of ['Hafs', 'Lifta Black']) {
		const buttons = Array.from(inspector.querySelectorAll('button'));
		buttons.find((b) => b.textContent?.trim() === font)!.click();
		await vi.waitFor(() => expect(scope.styles?.getEffectiveValue('font-family')).toBe(font));
		await tick();
		expect(inspector.textContent).not.toContain(labels.maddRecommended());
		getProjectSession(project).history.undo();
		await tick();
		expect(scope.styles?.getEffectiveValue('font-family')).toBe('QPC2');
	}
	Array.from(inspector.querySelectorAll('button'))
		.find((b) => b.textContent?.includes(labels.maddPreview()))!
		.click();
	await tick();
	expect(project.projectEditorState.timeline.cursorPosition).toBe(clip.startTime + 690);
	const fixed = inspector.querySelector<HTMLInputElement>('[data-field="maddFixed"] input')!;
	expect(fixed.checked).toBe(true);
	fixed.click();
	await tick();
	expect(getAnimation(scope, 11)?.maddFixed).toBe(false);
	getProjectSession(project).history.undo();
	await tick();
	expect(inspector.querySelector<HTMLInputElement>('[data-field="maddFixed"] input')!.checked).toBe(
		true
	);
	const after = container.querySelector<HTMLButtonElement>('[data-field="maddEnd"] .panel-select')!;
	expect(after.value).toBe('keep');
	expect(container.querySelector('[data-field="maddReturn"]')).toBeNull();
	for (const mode of ['shrink', 'next', 'keep']) {
		await chooseOption(after, ['keep', 'shrink', 'next'].indexOf(mode));
		expect(getAnimation(scope, 11)?.maddEnd).toBe(mode);
		expect(!!container.querySelector('[data-field="maddReturn"]')).toBe(mode !== 'keep');
	}
	const markers = container.querySelectorAll<HTMLElement>('.wbw-madd-marker');
	expect(markers).toHaveLength(2);
	expect(parseFloat(markers[1].style.left)).toBeCloseTo((1500 * 100) / clip.duration);
	const inlineTrack = inspector.querySelector('.card-timing .track')!;
	expect(inlineTrack.querySelectorAll('.bar')).toHaveLength(clip.madd!.intervals.length);
	expect(inlineTrack.querySelector('.playhead')).toBeTruthy();
	const width = parseFloat(markers[0].style.width);
	expect(width).toBeCloseTo((700 * 100) / clip.duration);
	await pressPanel(container, '.stack .duration');
	expect(
		Array.from(inlineTrack.querySelectorAll('.bar, .playhead'), (el) => el.getAttribute('style'))
	).toEqual(
		Array.from(container.querySelectorAll('[data-row="11"] :is(.bar, .playhead)'), (el) =>
			el.getAttribute('style')
		)
	);
	const handle = container.querySelector<HTMLButtonElement>('[data-row="11"] .bar .right')!;
	vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
	handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 12 }));
	handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 32 }));
	handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 32 }));
	await tick();
	expect(clip.madd!.intervals[0].end).toBeGreaterThan(900);
	expect(parseFloat(markers[0].style.width)).toBeGreaterThan(width);
	getProjectSession(project).history.undo();
	await tick();
	expect(clip.madd!.intervals[0].end).toBe(900);
	expect(parseFloat(container.querySelector<HTMLElement>('.wbw-madd-marker')!.style.width)).toBe(
		width
	);
	await pressPanel(container, '[data-gallery]');
	await pressPanel(container, '.clear-family .sample');
	await tick();
	expect(container.querySelector('.wbw-madd-marker')).toBeNull();
	await pressPanel(container, '.library [data-animation="11-14"]');
	await tick();
	expect(getAnimation(scope, 11)?.design?.borderWidth).toBe(2);
	const border = container.querySelector<HTMLInputElement>(
		'aside.inspector [data-field="designborderEnabled"] input'
	)!;
	border.click();
	await tick();
	expect(getAnimation(scope, 11)?.design).toMatchObject({ borderEnabled: false, borderWidth: 2 });
	border.click();
	await tick();
	expect(getAnimation(scope, 11)?.design?.borderEnabled).toBe(true);

	for (const [key, value] of [
		['borderWidth', 0],
		['opacity', 43],
		['borderOpacity', 68],
		['travel', 375]
	] as const) {
		const input = container.querySelector<HTMLInputElement>(
			'aside.inspector [data-field="design' + key + '"] input[type="number"]'
		)!;
		input.value = String(value);
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
		await tick();
		expect(getAnimation(scope, 11)?.design?.[key]).toBe(value);
	}
	expect(getAnimation(scope, 11)?.design?.borderWidth).toBe(0);
	await pressPanel(container, '[data-gallery]');
	await pressPanel(container, '.clear-family .sample');
	for (const variant of [11, 12, 13]) {
		const card = '.library [data-animation="11-' + variant + '"]';
		await pressPanel(container, card);
		expect(container.querySelector('[data-slot="11"]')?.getAttribute('data-variant')).toBe(
			String(variant)
		);
		expect(inspector.textContent?.includes('Also apply to verse number')).toBe(variant !== 13);
		await pressPanel(container, '[data-gallery]');
		expect(container.querySelector(card)?.ariaPressed).toBe('true');
		const revision = getProjectSession(project).history.mutation;
		await pressPanel(container, card);
		expect(getProjectSession(project).history.mutation).toBe(revision);
		await pressPanel(container, '[data-gallery]');
		await pressPanel(container, '.library .deselect');
		expect(getAnimation(scope, 11)).toBeUndefined();
	}
	for (const variant of [1, 4, 7]) {
		await pressPanel(container, '.library [data-animation="11-' + variant + '"]');
		expect(container.querySelector('[data-slot="11"]')?.getAttribute('data-variant')).toBe(
			String(variant)
		);
		await pressPanel(container, '[data-gallery]');
	}
	expect(container.querySelectorAll('.library .cards .sample[aria-pressed=true]')).toHaveLength(3);
	const rows = container.querySelectorAll<HTMLButtonElement>('[data-row="11"] .name');
	expect(rows).toHaveLength(3);
	rows[2].click();
	await tick();
	const glowColor = container.querySelector<HTMLInputElement>(
		'[data-slot="11"] .word-fields input[type=color]'
	)!;
	for (const color of ['#ee3456', '#ca6d27']) {
		glowColor.value = color;
		glowColor.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		await expect.poll(() => getAnimation(scope, 11)?.additional?.[1].appearance?.color).toBe(color);
	}
	glowColor.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(getAnimation(scope, 11)?.appearance?.color).toBe('#65e6ca');
	rows[1].click();
	await tick();
	const input = container.querySelector<HTMLInputElement>(
		'[data-field="intensity"] input[type="number"]'
	)!;
	input.value = '150';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	await pressPanel(container, '[data-gallery]');
	await pressPanel(container, '.library [data-animation="11-7"] ~ .deselect');
	expect(container.querySelector('.library [data-animation="11-7"]')?.ariaPressed).toBe('false');
	expect(getAnimation(scope, 11)).toMatchObject({
		variant: 1,
		additional: [{ variant: 4, intensity: 1.5 }]
	});
	await pressPanel(container, '.clear-family .sample');
	await tick();
	expect(getAnimation(scope, 11)).toBeUndefined();
	expect(getAnimation(scope, 2)?.variant).toBe(1);
	getProjectSession(project).history.undo();
	await tick();
	expect(container.querySelector('.library [data-animation="11-4"]')?.ariaPressed).toBe('true');
	await pressPanel(container, '.library [data-animation="11-1"] ~ .deselect');
	await tick();
	expect(getAnimation(scope, 11)).toMatchObject({ variant: 4, intensity: 1.5 });
});

it('adds a loop only where missing and toggles it across mixed clips in one undo step', async () => {
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const scope = animationScope(project, 'arabic');
	const clips = project.content.timeline
		.getRecitationTrack()
		.clips.slice(0, 2)
		.map((c) => c.id);
	const one = { ...scope, clips: [clips[0]] };
	const two = { ...scope, clips: [clips[1]] };
	applyAnimation(scope, 2, { variant: 1, repeat: 4 });
	applyAnimation(two, 2, { variant: 3 });
	const { container } = render(AnimationCard, {
		scope: { ...scope, clips },
		family: 2,
		variant: 1
	});
	const card = container.querySelector<HTMLButtonElement>('.sample')!;
	card.click();
	await tick();
	expect(card.ariaPressed).toBe('true');
	expect(scope.styles!.hasOverrideForAny(one.clips, 'animation-2')).toBe(false);
	expect(getAnimation(two, 2)).toEqual({ variant: 3, additional: [{ variant: 1, repeat: 2 }] });
	card.click();
	await tick();
	expect(getAnimation(one, 2)).toEqual({ variant: 1, repeat: 4 });
	container.querySelector<HTMLButtonElement>('.deselect')!.click();
	await tick();
	expect(getAnimation(one, 2)).toBeUndefined();
	expect(getAnimation(two, 2)).toEqual({ variant: 3 });
	getProjectSession(project).history.undo();
	expect(getAnimation(one, 2)).toEqual({ variant: 1, repeat: 4 });
	expect(getAnimation(two, 2)?.additional?.[0].variant).toBe(1);
});

it('edits word appearance, fades and capsule movement without changing word synchronization', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	selectPreviewLayer(project, 'arabic', 1410);
	const scope = animationScope(project, 'arabic');
	const { container } = render(ProjectEditor);
	await pressPanel(container, '[data-studio="11"]');
	for (let variant = 0; variant < 14; variant++) {
		applyAnimation(scope, 11, { variant, sync: 'word' });
		await tick();
		const panel = container.querySelector<HTMLElement>('aside.inspector [data-slot="11"]')!;
		expect(panel.querySelector('[data-field="sync"] .panel-select')).toBeNull();
		expect(panel.querySelector('[data-field="sync"]')?.textContent).toContain(
			get(animationLabels).word()
		);
		const fields = panel.querySelector<HTMLElement>('.word-fields')!;
		const verse = Array.from(fields.querySelectorAll('label'))
			.find((label) => label.textContent?.includes('Also apply to verse number'))
			?.querySelector('input');
		if (variant === 6 || variant === 13) expect(verse).toBeUndefined();
		else {
			expect(verse?.checked).toBe(false);
			verse!.click();
			await tick();
			expect(getAnimation(scope, 11)?.appearance?.applyToVerseNumber).toBe(true);
		}
		if (variant === 2 || variant === 3) {
			const key = variant === 2 ? 'offset' : 'paddingX';
			const auto = fields.querySelector<HTMLButtonElement>('button[id$="-' + key + '"]')!;
			expect(auto.textContent).toContain(variant === 2 ? '0.46 em' : '0.12 em');
			auto.click();
			await tick();
			expect(getAnimation(scope, 11)?.appearance?.[key]).toBeTypeOf('number');
			fields.querySelector<HTMLButtonElement>('.numeric button.col-start-3')!.click();
			await tick();
			expect(getAnimation(scope, 11)?.appearance?.[key]).toBeUndefined();
		}
		const sliders = fields.querySelectorAll<HTMLInputElement>('input[type=range]');
		const numbers = fields.querySelectorAll<HTMLInputElement>('input[type=number]');
		expect(sliders).toHaveLength(numbers.length);
		if (variant === 8) {
			expect(sliders).toHaveLength(5);
			sliders[4].value = '-12';
			sliders[4].dispatchEvent(new Event('input', { bubbles: true }));
			sliders[4].dispatchEvent(new Event('change', { bubbles: true }));
			await tick();
			expect(numbers[4].value).toBe('-12');
			numbers[4].dispatchEvent(
				new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 })
			);
			await tick();
			expect(sliders[4].value).toBe('-11');
			expect(getAnimation(scope, 11)?.appearance?.offset).toBe(-11);
			getProjectSession(project).history.undo();
			await tick();
			expect(numbers[4].value).toBe('-12');
		}
		for (const key of ['fadeIn', 'fadeOut', 'moveDuration'] as const) {
			const input = panel.querySelector<HTMLInputElement>(
				`[data-field="${key}"] input[type="number"]`
			);
			if (key === 'moveDuration' && variant !== 3) {
				expect(input).toBeNull();
				continue;
			}
			input!.value = key === 'fadeIn' ? '0' : '320';
			input!.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
			expect(getAnimation(scope, 11)).toMatchObject({
				sync: 'word',
				[key]: key === 'fadeIn' ? 0 : 320
			});
		}
	}
});

it('keeps the dragged interval and uses the visual merge only on its target', async () => {
	await page.viewport(1100, 700);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Animations;
	const [first, second] = project.content.timeline.getRecitationTrack().clips as SubtitleClip[];
	first.startTime = 0;
	first.endTime = second.startTime = 1000;
	second.endTime = 5000;
	state.timeline.cursorPosition = 250;
	selectPreviewLayer(project, 'arabic', 250);
	const scope = animationScope(project, 'arabic');
	for (const family of [0, 1]) applyAnimation(scope, family, { variant: 0, duration: 750 });
	const editor = render(ProjectEditor);
	editor.container.style.height = 'calc(100vh - 40px)';
	await tick();
	await pressPanel(editor.container, '.stack .duration');
	const inspector = editor.container.querySelector<HTMLElement>('.applied')!;
	const handle = inspector.querySelector<HTMLButtonElement>('.lane .right')!;
	const width = inspector.querySelector<HTMLElement>('.lane .track')!.clientWidth;
	expect(handle.title).toBe('0 – 500 ms');
	vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
	handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: width / 2 }));
	handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: width * 0.4 }));
	await tick();
	const draft = handle.title;
	expect(draft).toBe('0 – 400 ms');
	handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
	await tick();
	expect(handle.title).toBe(draft);
	expect(getAnimation(scope, 0)?.duration).toBe(500);
	expect(getAnimation(scope, 1)?.duration).toBe(750);
	first.endTime = second.startTime = 2000;
	for (const clip of [first, second]) {
		clip.setVisualMerge('test', project.content.videoStyle.styles[2].target);
	}
	const translation = project.content.videoStyle.styles[2].target;
	applyAnimation(animationScope(project, translation), 0, { variant: 0, duration: 750 });
	selectPreviewLayer(project, translation, 250);
	await tick();
	expect(inspector.textContent).toContain('5.00');
	state.timeline.cursorPosition = 3500;
	await tick();
	expect(inspector.textContent).toContain('5.00');
	selectPreviewLayer(project, 'arabic', 3500);
	await tick();
	expect(inspector.textContent).toContain('3.00');
});
it('lists simultaneous ruler keys and opens the exact layer and transform', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	const video = project.content.videoStyle;
	video
		.getStylesOfTarget('global')
		.findStyle('surah-name-horizontal-position')!
		.setKeyframe(2710, 42);
	video.getStylesOfTarget('arabic').findStyle('vertical-position')!.setKeyframe(2710, 12);
	const { container } = render(ProjectEditor);
	await tick();
	const marker = container.querySelector<HTMLButtonElement>(
		'.ruler-content [aria-label="00:02.71"]'
	)!;
	expect(getComputedStyle(marker).cursor).toBe('pointer');
	await page.elementLocator(marker).click();
	await tick();
	const items = [...document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]')];
	expect(items).toHaveLength(2);
	items.find((item) => item.textContent?.includes('Horizontal Position'))!.click();
	await tick();
	expect(state.timeline.cursorPosition).toBe(2710);
	expect(state.currentTab).toBe(ProjectEditorTabs.Style);
	expect(textSelection(project).layer).toBe('surah-name');
	expect(
		container.querySelector<HTMLInputElement>(
			'[data-property="horizontal-position"] input[type=number]'
		)?.valueAsNumber
	).toBe(42);
});

it.each([ProjectEditorTabs.VideoEditor, ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'keeps the inspected layer when seeking on empty tracks or the ruler in %s',
	async (tab) => {
		await page.viewport(1440, 900);
		await prepareEditor();
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		const state = project.projectEditorState;
		state.currentTab = tab;
		selectPreviewLayer(project, 'surah-name', 0);
		const { container } = render(ProjectEditor);
		await tick();
		let clientX = container.querySelector('#timeline')!.getBoundingClientRect().left + 320;
		for (const selector of ['.tracks-content', '.ruler-content']) {
			const surface = container.querySelector(selector)!;
			const before = state.timeline.cursorPosition;
			for (const type of ['mousedown', 'click'])
				surface.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }));
			await tick();
			expect(state.timeline.cursorPosition).not.toBe(before);
			expect(textSelection(project).layer).toBe('surah-name');
			clientX += 50;
		}
	}
);
it.each([
	[1440, false],
	[390, true]
] as const)('chooses custom text direction in the style inspector at %i', async (width, speech) => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, speech, width);
	const project = globalState.currentProject!;
	const { prepare, rank, reveal, requirement } = await import(
		'$lib/components/shell/search/navigate'
	);
	const { entries, index } = prepare('en', width === 390, speech);
	const [card] = rank('custom text direction', entries, index);
	expect(card.id).toBe('style:custom-text-direction');
	expect(requirement(card)).toBeTruthy();
	project.content.videoStyle.addCustomClip(0, 5000, 'محمد عبد الحليم');
	const clip = project.content.timeline.getCustomClipTrack()!.clips.at(-1)!;
	selectPreviewLayer(project, 'custom:' + clip.id, 1000);
	await tick();
	expect(requirement(card)).toBe('');
	expect(await reveal(card)).toBe(true);
	const selector = '[data-style="custom-text-direction"] button[aria-haspopup="menu"]';
	const button = root.querySelector<HTMLButtonElement>(selector)!;
	expect(button.getAttribute('aria-label')).toBe('Text Direction Automatic');
	for (const [value, label] of [
		['ltr', 'Left to right'],
		['rtl', 'Right to left'],
		['auto', 'Automatic']
	]) {
		await pressPanel(root, selector);
		await pressPanel(document.body, '[data-value="' + value + '"]');
		await expect.poll(() => button.textContent).toContain(label);
		const row = nativeCaptions(project, 30, [1000, 1001])[0].rows.find(
			(row) => row.id === 'custom:' + clip.id
		);
		expect(row?.styles['custom-text-direction']).toBe(value);
		expect(root.querySelector<HTMLInputElement>('[data-style="text"] input')?.dir).toBe(value);
	}
});

it('inserts Quran tags at the selected custom text and filters format shortcuts', async () => {
	await page.viewport(1190, 790);
	await prepareEditor();
	vi.spyOn(QPCFontProvider, 'loadEditorPages').mockImplementation(() => {});
	vi.spyOn(QPCFontProvider, 'loadCalligraphy').mockResolvedValue();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	project.content.videoStyle.addCustomClip(0, 5000, 'Surah <surah> Verse 7');
	const text = project.content.timeline.getCustomClipTrack()!.clips.at(-1)!;
	selectPreviewLayer(project, 'custom:' + text.id, 1410);
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	container.classList.add('editor-shell');
	await tick();
	const field = container.querySelector<HTMLTextAreaElement>('[data-text-content]')!;
	expect(field.value).toBe('Surah <surah> Verse 7');
	const group = field.parentElement!.querySelector<HTMLElement>('[role="group"]')!;
	const verse = group.querySelector<HTMLButtonElement>('[data-tag="<verse>"]')!;
	expect(verse.textContent?.trim()).toBe('Verse number');
	field.focus();
	field.setSelectionRange(field.value.length - 1, field.value.length);
	await userEvent.hover(verse);
	expect(group.querySelector('[role="tooltip"]:popover-open')?.textContent).toContain(
		'previous verse'
	);
	await userEvent.click(verse);
	expect(group.querySelector('[role="tooltip"]:popover-open')).toBeNull();
	await userEvent.hover(field);
	expect(field.value).toBe('Surah <surah> Verse <verse>');
	expect(field.selectionStart).toBe(field.value.length);
	expect(document.activeElement).toBe(field);
	expect(group.querySelector('[data-tag="<translation-fr>"]')).toBeNull();
	await userEvent.click(group.querySelector<HTMLButtonElement>('[aria-expanded]')!);
	loadLocale('fr');
	setLocale('fr');
	await tick();
	expect(verse.textContent?.trim()).toBe('N° de verset');
	setLocale('en');
	await tick();
	field.setSelectionRange(6, 6);
	await userEvent.click(group.querySelector<HTMLButtonElement>('[data-tag="<translation-fr>"]')!);
	expect(field.value).toBe('Surah <translation-fr><surah> Verse <verse>');
	expect(field.selectionStart).toBe('Surah <translation-fr>'.length);
	expect(group.querySelector('[data-tag="<translation-fr>"]')).toBeNull();
	state.currentTab = ProjectEditorTabs.Style;
	await tick();
	selectPreviewLayer(project, 'surah-name', 1410);
	const name = '.dock [data-style="surah-name-format"]';
	await expect.poll(() => container.querySelector(name + ' [role="group"]')).toBeTruthy();
	const row = container.querySelector<HTMLElement>(name)!;
	expect(row.querySelector('[data-tag="<transliteration>"]')).toBeTruthy();
	expect(row.querySelector('[data-tag="<verse>"]')).toBeNull();
	const format = row.querySelector('input')!;
	format.select();
	row.querySelector<HTMLButtonElement>('[data-tag="<surah>"]')!.focus();
	await userEvent.keyboard('{Enter}');
	expect(format.value).toBe('<surah>');
	expect(document.activeElement).toBe(format);
	selectPreviewLayer(project, 'reciter-name', 1410);
	const reciter = '.dock [data-style="reciter-name-format"]';
	await expect.poll(() => container.querySelector(reciter + ' [role="group"]')).toBeTruthy();
	expect(container.querySelector(reciter + ' [data-tag="<arabic>"]')).toBeTruthy();
	expect(container.querySelector(reciter + ' [data-tag="<surah>"]')).toBeNull();
	project.content.videoStyle.getStylesOfTarget('global').setStyle('show-verse-number', true);
	selectPreviewLayer(project, 'verse-number', 1410);
	const numbers = '.dock [data-style="verse-number-format"]';
	await expect.poll(() => container.querySelector(numbers + ' [data-tag="<verse>"]')).toBeTruthy();
	expect(container.querySelector(numbers + ' [data-tag="<arabic>"]')).toBeNull();
	const result = ModalManager.inputModal(
		'Custom Text',
		'Surah <surah> Verse ',
		undefined,
		undefined,
		'custom-text'
	);
	await tick();
	const dialog = document.querySelector<HTMLElement>(
		'.modal-wrapper [aria-labelledby="dialog-heading"]'
	)!;
	const input = dialog.querySelector('textarea')!;
	input.focus();
	input.setSelectionRange(input.value.length, input.value.length);
	await userEvent.click(dialog.querySelector<HTMLButtonElement>('[data-tag="<verse>"]')!);
	dialog.querySelector<HTMLButtonElement>('.btn-accent')!.click();
	expect(await result).toBe('Surah <surah> Verse <verse>');
});
it.each(['arabic', 'translation'])(
	'previews %s fonts without committing or reviving stale downloads',
	async (layer) => {
		await page.viewport(1240, 800);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		vi.spyOn(QPCFontProvider, 'loadImportedFonts').mockResolvedValue([]);
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Style;
		const target =
			layer === 'arabic'
				? layer
				: project.content.projectTranslation.addedTranslationEditions[0].name;
		selectPreviewLayer(project, target, 1410);
		const style = project.content.videoStyle.getStylesOfTarget(target).findStyle('font-family')!;
		const initial = style.value;
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		await tick();
		const field = container.querySelector<HTMLElement>('.dock [data-style="font-family"]')!;
		field.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!.click();
		await expect.poll(() => field.querySelector('[role="option"]')).toBeTruthy();
		const options = Array.from(field.querySelectorAll<HTMLElement>('[role="option"]'));
		const family = layer === 'arabic' ? 'Scheherazade New' : 'Arial';
		const sample = options.find((option) =>
			option.textContent?.includes(layer === 'arabic' ? 'Scheherazade' : family)
		)!;
		const history = getProjectSession(project).history;
		await userEvent.hover(sample);
		await expect.poll(() => effectPreview.value?.(style)).toBe(family);
		const row = nativeCaptions(
			project,
			30,
			[1410, 1411],
			undefined,
			effectPreview.value
		)[0].rows.find((r) => r.id === target)!;
		expect(row.styles['font-family']).toBe(family);
		if (layer === 'arabic') {
			expect(row.runs[0].font).toBe('Scheherazade New');
			expect(row.runs[0].text).toMatch(/[\u0600-\u06ff]/);
		}
		expect(style.value).toBe(initial);
		await userEvent.hover(field.querySelector<HTMLElement>('[role="searchbox"]')!);
		await expect.poll(() => effectPreview.value).toBeUndefined();
		expect(history.canUndo).toBe(false);
		if (layer === 'translation') {
			await userEvent.click(sample);
			expect(style.value).toBe(family);
			expect(effectPreview.value).toBeUndefined();
			expect(history.undo()).toBe(true);
			expect(style.value).toBe(initial);
			return;
		}
		const [, madina, oldMadina] = options;
		const pending = Promise.withResolvers<void>();
		const load = vi.spyOn(QPCFontProvider, 'loadLayout').mockReturnValueOnce(pending.promise);
		oldMadina.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }));
		await tick();
		expect(load).not.toHaveBeenCalled();
		await userEvent.hover(oldMadina);
		expect(load).toHaveBeenCalledWith('1');
		await userEvent.hover(madina);
		await expect.poll(() => effectPreview.value?.(style)).toBe('QPC2');
		pending.resolve();
		await tick();
		expect(effectPreview.value?.(style)).toBe('QPC2');
		await userEvent.keyboard('{Escape}');
		expect(effectPreview.value).toBeUndefined();
		expect(history.canUndo).toBe(false);
	}
);

it('locks Minimal Quran only while Lifta Black is selected for Hafs', async () => {
	await page.viewport(1240, 800);
	await prepareEditor();
	vi.spyOn(QPCFontProvider, 'loadImportedFonts').mockResolvedValue([]);
	vi.spyOn(QPCFontProvider, 'loadEditorPages').mockImplementation(() => {});
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	const font = '.dock [data-style="font-family"]';
	const mushaf = '.dock [data-style="mushaf-style"]';
	const tabs = '.catalogue';
	container.querySelector<HTMLButtonElement>(font + ' [aria-haspopup="listbox"]')!.click();
	const preview = font + ' [role="option"] [dir="rtl"][style*="Lifta"]';
	await expect.poll(() => container.querySelectorAll(preview).length).toBe(1);
	const sample = container.querySelector<HTMLElement>(preview)!;
	expect(sample.textContent).toContain('اللَّهِ');
	expect(await document.fonts.load('16px "Lifta Black"', 'اللَّهِ')).toHaveLength(1);
	await userEvent.click(sample);
	await expect.poll(() => styles.findStyle('font-family')?.value).toBe('Lifta Black');
	expect(styles.findStyle('mushaf-style')?.value).toBe('Minimal Quran');
	container.querySelector<HTMLButtonElement>(tabs + ' [data-studio="quran"]')!.click();
	await expect.poll(() => container.querySelector<HTMLElement>(mushaf)?.inert).toBe(true);
	const history = getProjectSession(project).history;
	expect(history.undo()).toBe(true);
	await tick();
	expect(styles.findStyle('font-family')?.value).not.toBe('Lifta Black');
	expect(styles.findStyle('mushaf-style')?.value).toBe('Uthmani');
	expect(history.redo()).toBe(true);
	await tick();
	expect(container.querySelector<HTMLElement>(mushaf)?.inert).toBe(true);
	container.querySelector<HTMLButtonElement>(tabs + ' [data-studio="essentials"]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>(font + ' [aria-haspopup="listbox"]')!.click();
	await expect.poll(() => container.querySelector(font + ' [role="option"]')).toBeTruthy();
	container.querySelector<HTMLButtonElement>(font + ' [role="option"]')!.click();
	await expect.poll(() => styles.findStyle('font-family')?.value).toBe('Scheherazade New');
	container.querySelector<HTMLButtonElement>(tabs + ' [data-studio="quran"]')!.click();
	await expect.poll(() => container.querySelector<HTMLElement>(mushaf)?.inert).toBe(false);
	vi.spyOn(RiwayahProvider, 'getVerseSlice').mockReturnValue(null);
	vi.spyOn(RiwayahProvider, 'getTranslationVerseNumber').mockReturnValue(undefined);
	styles.setStyle('riwayah', 'Warsh');
	container.querySelector<HTMLButtonElement>(tabs + ' [data-studio="essentials"]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>(font + ' [aria-haspopup="listbox"]')!.click();
	await expect.poll(() => container.querySelector(font + ' [role="option"]')).toBeTruthy();
	expect(container.querySelector(font)?.textContent).not.toContain('Lifta Black');
	styles.setStyle('riwayah', 'Hafs');
	await tick();
});
it.each(['surah-name', 'arabic'])(
	'selects and restores the %s calligraphy in the inspector',
	async (layer) => {
		await page.viewport(1240, 700);
		await prepareEditor();
		vi.spyOn(QPCFontProvider, 'loadCalligraphy').mockResolvedValue();
		vi.spyOn(QPCFontProvider, 'loadEditorPages').mockImplementation(() => {});
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Style;
		const arabic = layer === 'arabic';
		selectPreviewLayer(project, arabic ? 'arabic' : 'surah-name', 1410);
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		await tick();
		if (arabic) container.querySelector<HTMLButtonElement>('[data-studio="quran"]')!.click();
		const id = arabic ? 'verse-number-style' : 'surah-calligraphy-style';
		const target = arabic ? 'arabic' : 'global';
		const choice = arabic ? 'Nûn' : 'qc-surah-s11';
		const selector = `.dock [data-style="${id}"] .style-control-direct-body button[aria-pressed]`;
		await expect.poll(() => container.querySelectorAll(selector).length).toBe(8);
		if (!arabic) {
			container.classList.add('editor-shell');
			for (const index of [0, 1]) {
				const preview = container.querySelectorAll(selector)[index].querySelector('text')!;
				expect(getComputedStyle(preview).letterSpacing).toBe('normal');
			}
		}
		const more = container
			.querySelector(selector)!
			.parentElement!.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
		await userEvent.click(more);
		const choices = container.querySelectorAll<HTMLButtonElement>(selector);
		expect(choices).toHaveLength(arabic ? 16 : 21);
		const button = choices[choices.length - 1];
		await userEvent.click(button);
		await userEvent.click(more);
		expect(container.querySelectorAll(selector)).toHaveLength(8);
		expect(button.isConnected).toBe(true);
		expect(button.getAttribute('aria-pressed')).toBe('true');
		const saved = decodeProject(encodeProject(project));
		expect(saved.content.videoStyle.getStylesOfTarget(target).findStyle(id)?.value).toBe(choice);
		expect(getProjectSession(project).history.undo()).toBe(true);
		await tick();
		expect(button.isConnected).toBe(false);
		if (arabic) {
			project.content.videoStyle.getStylesOfTarget(target).setStyle('show-verse-number', false);
			await expect.poll(() => container.querySelector(selector)).toBeNull();
		}
	}
);

it('selects, undoes and restores calligraphy only for its reciter', async () => {
	await page.viewport(1240, 700);
	await prepareEditor();
	const people = RecitersManager.reciters;
	try {
		await RecitersManager.loadReciters();
		vi.spyOn(QPCFontProvider, 'loadCalligraphy').mockResolvedValue();
		vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Style;
		selectPreviewLayer(project, 'reciter-name', 1410);
		const { container } = render(ProjectEditor);
		await tick();
		const panel = container.querySelector<HTMLElement>('.dock [data-category="reciter-name"]')!;
		await expect.poll(() => panel.querySelectorAll('fieldset button').length).toBe(5);
		const buttons = panel.querySelectorAll<HTMLButtonElement>('fieldset button');
		expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
		await userEvent.click(buttons[1]);
		expect(project.detail.reciterCalligraphy).toBe(3);
		expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
		const { history } = getProjectSession(project);
		expect(history.undo()).toBe(true);
		await tick();
		expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
		expect(history.redo()).toBe(true);
		await tick();
		expect(decodeProject(encodeProject(project)).detail.reciterCalligraphy).toBe(3);
		await userEvent.click(buttons[2]);
		expect(decodeProject(encodeProject(project)).detail.reciterCalligraphy).toBe(1042);
		const input = panel.querySelector<HTMLInputElement>('[data-style="reciter-name"] input')!;
		await userEvent.fill(input, 'Ahmad bin Talib');
		await userEvent.keyboard('{Enter}');
		await tick();
		expect(project.detail.reciterCalligraphy).toBeNull();
		const choices = panel.querySelectorAll<HTMLButtonElement>('fieldset button');
		expect(choices).toHaveLength(5);
		await userEvent.click(choices[2]);
		expect(project.detail.reciterCalligraphy).toBe(22);
		await userEvent.fill(input, 'Abdullah Al-Buaijan');
		await userEvent.keyboard('{Enter}');
		await tick();
		const variants = panel.querySelectorAll<HTMLButtonElement>('fieldset button');
		expect(variants[0].getAttribute('aria-pressed')).toBe('true');
		await userEvent.click(variants[2]);
		expect(project.detail.reciterCalligraphy).toBe(0);
	} finally {
		RecitersManager.reciters = people;
	}
});

it('keeps Style open for both names and exposes separate Arabic and Latin controls', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	state.stylesEditor.libraryTab = 'effects';
	vi.spyOn(RecitersManager, 'getReciterObject').mockReturnValue({
		latin: project.detail.reciter,
		arabic: 'ياسر الدوسري',
		number: 92
	});
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	await tick();
	for (const kind of ['surah', 'reciter'] as const) {
		selectPreviewLayer(project, `${kind}-name`, 1410);
		await tick();
		expect(state.stylesEditor.libraryTab).toBe('effects');
		for (const family of ['outline', 'text-glow'])
			expect(container.querySelector(`.catalogue [data-family="${family}"]`)).toBeTruthy();
		const panel = container.querySelector(`.dock [data-category="${kind}-name"]`)!;
		const latin = panel.querySelector(`[data-style="${kind}-latin-text-style"]`)!;
		expect(latin.querySelector('[data-style="opacity"]')).toBeTruthy();
		expect(latin.querySelector('[data-style="text-color"]')).toBeTruthy();
		expect(panel.querySelector(`[data-style="${kind}-arabic-color"]`)).toBeTruthy();
		const slider = panel.querySelector<HTMLInputElement>(
			`[data-style="${kind}-arabic-opacity"] input[type="range"]`
		)!;
		slider.value = '0.4';
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		slider.dispatchEvent(new Event('change', { bubbles: true }));
		await tick();
		const styles = project.content.videoStyle.getStylesOfTarget('global');
		expect(styles.getEffectiveValue(`${kind}-arabic-opacity`)).toBe(0.4);
		expect(
			latin.querySelector<HTMLInputElement>('[data-style="opacity"] input[type="range"]')!.value
		).toBe('1');
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(styles.getEffectiveValue(`${kind}-arabic-opacity`)).toBe(1);
	}
	state.stylesEditor.libraryTab = 'elements';
	selectPreviewLayer(project, 'surah-name', 1410);
	await tick();
	expect(state.stylesEditor.libraryTab).toBe('effects');
	expect(container.querySelector('.dock [data-category="surah-name"]')).toBeTruthy();
});

it.each([0, 1])('opens Progressive Ink with a continuous word sweep on edge %i', async (edge) => {
	const root = await openPanelFixture(ProjectEditorTabs.Animations, false, 1440);
	await pressPanel(root, '[data-studio="' + edge + '"]');
	if (root.querySelector('[data-gallery]')) await pressPanel(root, '[data-gallery]');
	await pressPanel(root, '.library [data-animation="' + edge + '-31"]');
	expect(
		root.querySelector('[data-field="unit"] .segments button:last-child[aria-pressed="true"]')
	).toBeTruthy();
	expect(
		root.querySelector('[data-field="easing"] .curves button:first-child[aria-pressed="true"]')
	).toBeTruthy();
	expect(root.querySelector('[data-field="stagger"]')).toBeNull();
	await pressPanel(root, '[data-field="unit"] .segments button', 1);
	expect(root.querySelector('[data-field="stagger"]')).toBeTruthy();
	await pressPanel(root, '[data-field="unit"] .segments button', 2);
	expect(root.querySelector('[data-field="stagger"]')).toBeNull();
});

it.each(
	[390, 1440].flatMap((width) =>
		[ProjectEditorTabs.Style, ProjectEditorTabs.Animations].map((tab) => ({ width, tab }))
	)
)('previews Bézier edits during a drag in $tab at $width px', async ({ width, tab }) => {
	const root = await openPanelFixture(tab, false, width);
	const project = globalState.currentProject!;
	const overlay = tab === ProjectEditorTabs.Style;
	project.projectEditorState.timeline.cursorPosition = 1410;
	if (overlay) {
		project.content.videoStyle.getStylesOfTarget('global').setStyle('overlay-enable', false);
		await pressPanel(root, '[data-studio="overlay"]');
		await pressPanel(root, '[data-zone-add="fade-top-bottom"]');
		await pressPanel(root, '[data-zone="fade-up"] .segments button:last-child');
	} else {
		await pressPanel(root, '[data-studio="0"]');
		if (root.querySelector('[data-gallery]')) await pressPanel(root, '[data-gallery]');
		await pressPanel(root, '.library [data-animation="0-6"]');
		await pressPanel(root, '[data-field="easing"] .curves button:last-child');
	}

	/** @returns {number[]} Control points sent to the native renderer at the playhead. */
	function points(): number[] {
		const rows = nativeCaptions(project, 30, [1410, 1411])[0].rows;
		if (overlay)
			return rows.find((row) => row.id === 'global')!.zones![1].styles.bezier as number[];
		return JSON.parse(String(rows.find((row) => row.id === 'arabic')!.styles['animation-0']))
			.easing;
	}
	const graph = root.querySelector<HTMLElement>('.graph')!;
	const point = width === 390 ? 1 : 0;
	const handle = graph.querySelectorAll('button')[point];
	vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});
	const rect = graph.getBoundingClientRect();
	const initial = points();
	const pointer = {
		bubbles: true,
		pointerId: 7,
		isPrimary: true,
		pointerType: width === 390 ? 'touch' : 'mouse'
	};
	handle.dispatchEvent(
		new PointerEvent('pointerdown', {
			...pointer,
			clientX: rect.left + initial[2 * point] * rect.width,
			clientY: rect.bottom - initial[2 * point + 1] * rect.height
		})
	);
	for (const x of [0.6, 0.8]) {
		handle.dispatchEvent(
			new PointerEvent('pointermove', {
				...pointer,
				clientX: rect.left + rect.width * x,
				clientY: rect.top + rect.height / 2
			})
		);
		await tick();
		const expected = [...initial];
		expected.splice(2 * point, 2, x, 0.5);
		expect(points()).toEqual(expected);
	}
	handle.dispatchEvent(new PointerEvent('pointerup', pointer));
	await tick();
	expect(points()[2 * point]).toBe(0.8);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(points()).toEqual(initial);
});

it.each([390, 1440])('edits independent overlay zones at %i px', async (width) => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, width === 390, width);
	const project = globalState.currentProject!;
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('overlay-enable', false);
	styles.setStyle('video-frame-enable', false);
	await tick();
	const dot = '[data-studio="overlay"] .dot';
	expect(root.querySelector(dot)).toBeNull();
	styles.setStyle('video-frame-enable', true);
	await tick();
	expect(root.querySelector(dot)).toBeTruthy();
	styles.setStyle('video-frame-enable', false);
	await pressPanel(root, '[data-studio="overlay"]');
	expect(root.querySelectorAll('[data-zone-add]')).toHaveLength(15);
	const panel = '[data-style="overlay-zones"]';
	const thumb = root.querySelector<HTMLElement>(panel + ' [data-zone-add] .thumb')!;
	expect(thumb.clientWidth).toBeGreaterThan(60);
	expect(thumb.clientHeight).toBeGreaterThan(38);
	const image = new Image();
	image.src = getComputedStyle(thumb, '::before').backgroundImage.slice(5, -2);
	await image.decode();
	await pressPanel(root, '[data-zone-add="fade-top-bottom"]');
	const add = panel + ' .studio-title [data-gallery]';
	await pressPanel(root, add);
	expect(root.querySelectorAll('[data-zone-add]')).toHaveLength(12);
	expect(root.querySelector('[data-zone], [data-category="video-frame"]')).toBeNull();
	await pressPanel(root, panel + ' .studio-title button');
	expect(root.querySelectorAll('[data-zone]')).toHaveLength(2);
	await pressPanel(root, add);
	await pressPanel(root, '[data-zone-add="fade-vignette"]');
	expect(root.querySelector('[data-zone-add]')).toBeNull();
	await pressPanel(root, '[data-zone="fade-vignette"] header button', 1);
	expect(root.querySelectorAll('[data-zone]')).toHaveLength(2);
	const top = '[data-zone="fade-down"]';
	const bottom = '[data-zone="fade-up"]';
	const handles = root.querySelectorAll<HTMLButtonElement>('#preview .guides button');
	expect(handles).toHaveLength(2);
	handles[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
	await tick();
	expect(styles.getEffectiveValue('background-overlay-fade-softness')).toBe(0.25);
	await pressPanel(root, top + ' header button');
	expect(root.querySelectorAll('#preview .guides button')).toHaveLength(1);
	await pressPanel(root, top + ' header button');
	const card = root.querySelector<HTMLElement>(top + ' .settings')!;
	expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
	const slider = root.querySelector<HTMLInputElement>(bottom + ' input[type="range"]')!;
	expect(slider.clientWidth).toBeGreaterThan(100);
	slider.value = '72';
	slider.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	await pressPanel(root, top + ' .segments button', 3);
	expect(root.querySelectorAll(top + ' .graph button')).toHaveLength(2);
	const saved = decodeProject(encodeProject(project)).content.videoStyle.getStylesOfTarget(
		'global'
	);
	expect(saved.getEffectiveValue('overlay-opacity')).toBe(0.3);
	const zones = JSON.parse(String(saved.getEffectiveValue('overlay-zones')));
	expect(zones[0].bezier).toHaveLength(4);
	expect(zones[1]['overlay-opacity']).toBe(0.72);
	expect(saved.getEffectiveValue('video-frame-enable')).toBe(false);
	await pressPanel(root, top + ' header button', 1);
	expect(styles.getEffectiveValue('overlay-opacity')).toBe(0.72);
	expect(root.querySelector(top)).toBeNull();
	await pressPanel(root, bottom + ' header button', 1);
	expect(styles.getEffectiveValue('overlay-enable')).toBe(false);
	expect(root.querySelectorAll('[data-zone-add]')).toHaveLength(15);
});

it('draws the audio visualizer in the iOS canvas for a speech project', async () => {
	await prepareEditor();
	const project = await ProjectService.createEmptyProject({
		name: 'Wave',
		kind: 'speech',
		videoDimensions: { width: 1080, height: 1920 }
	});
	const asset = new Asset();
	asset.filePath = '/test/audio.mp3';
	asset.type = AssetType.Audio;
	asset.id = 7;
	project.content.assets.push(asset);
	project.content.timeline.getMediaTrack(TrackType.Audio).clips = [new AssetClip(0, 4000, 7)];
	const styles = project.content.videoStyle.getStylesOfTarget('global');
	styles.setStyle('audio-visualizer-enable', true);
	styles.setStyle('audio-visualizer-floor', 0);
	const scene = new IOSScene();
	scene.media = nativeMedia(project);
	scene.media.visualizer!.peaks[asset.filePath] = btoa(
		String.fromCharCode(...new Array(100).fill(200))
	);
	scene.captions = nativeCaptions(project);
	for (const caption of scene.captions)
		caption.rows = caption.rows.filter((row) => row.id === 'audio-visualizer');
	const geometry = await scene.draw(0.5, true);
	expect(geometry.layers[0]?.id).toBe('audio-visualizer');
	const active = scene.canvas.toDataURL();
	await scene.draw(3, false);
	expect(scene.canvas.toDataURL()).not.toBe(active);
	await scene.draw(0.5, false);
	expect(scene.canvas.toDataURL()).toBe(active);
	scene.dispose();
});

it.each([false, true])(
	'opens the audio visualizer in On-screen elements from the preview and search (speech %s)',
	async (speech) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, speech, 1440);
		const project = globalState.currentProject!;
		selectPreviewLayer(project, 'arabic', 1410);
		await tick();
		/** @returns {number[]} Desktop navigation, preview and inspector geometry. */
		const geometry = () => {
			const position = root.querySelector('[data-studio="layout"]')!.getBoundingClientRect();
			const preview = root.querySelector('.preview-area')!.getBoundingClientRect();
			return [
				position.top,
				position.width,
				preview.top,
				// La barre des effets actifs occupe le bas du lecteur seulement sur les calques concernés.
				preview.height +
					(root.querySelector('.work-area > .applied')?.getBoundingClientRect().height ?? 0),
				root.querySelector('.dock .style-settings-scroll')!.clientWidth
			];
		};
		await new Promise(requestAnimationFrame);
		await document.fonts.ready;
		await new Promise(requestAnimationFrame);
		const before = geometry();
		await pressPanel(root, '[data-studio="elements"]');
		expect(root.querySelector('.elements [data-category="audio-visualizer"]')).toBeTruthy();
		project.content.videoStyle
			.getStylesOfTarget('global')
			.setStyle('audio-visualizer-enable', true);
		selectPreviewLayer(project, 'audio-visualizer', 1410);
		await tick();
		expect(root.querySelector('.dock .studio-title strong')?.textContent).toBe(
			'On-screen elements'
		);
		expect(root.querySelector('.dock [data-style="audio-visualizer-color"]')).toBeTruthy();
		await new Promise(requestAnimationFrame);
		expect(geometry()).toEqual(before);
		await page.viewport(390, 844);
		await tick();
		const { prepare, reveal } = await import('$lib/components/shell/search/navigate');
		const hits = prepare('en', true, speech).entries.filter(
			(d) => d.id === 'style:audio-visualizer-color'
		);
		expect(hits).toHaveLength(1);
		expect(await reveal(hits[0])).toBe(true);
		expect(project.projectEditorState.stylesEditor.currentPanel).toBe('on-screen');
	}
);

it('opens and persists the audio visualizer from Elements independently of the overlay', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="elements"]');
	await pressPanel(container, '.elements [data-category="audio-visualizer"] input');
	await expect
		.poll(() => container.querySelector('.dock [data-style="audio-visualizer-color"]'))
		.toBeTruthy();
	const saved = decodeProject(encodeProject(project));
	const rows = nativeCaptions(saved, 30, [1410, 1411])[0].rows;
	expect(rows.find((r) => r.id === 'audio-visualizer')?.styles).toMatchObject({
		'audio-visualizer-enable': true,
		'audio-visualizer-count': 64
	});
});

it('lets the video frame run independently of the overlay in Elements', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-studio="elements"]');
	await tick();
	expect(container.querySelector('.dock .studio-title strong')?.textContent).toBe('Elements');
	expect(container.querySelector('.dock .studio-title small')?.textContent).toBe('Video');
	expect(container.querySelectorAll('.elements .pick')).toHaveLength(7);
	const overlay = container.querySelector<HTMLInputElement>(
		'.elements [data-category="overlay"] input'
	)!;
	const frame = container.querySelector<HTMLInputElement>(
		'.elements [data-category="overlay"] + [data-category="video-frame"] input'
	)!;
	if (overlay.checked) overlay.click();
	frame.click();
	await tick();
	await expect
		.poll(() => container.querySelector('.dock [data-style="video-frame-color"]'))
		.toBeTruthy();
	const styles = decodeProject(encodeProject(project)).content.videoStyle.getStylesOfTarget(
		'global'
	);
	expect(styles.getEffectiveValue('video-frame-enable')).toBe(true);
	expect(styles.getEffectiveValue('overlay-enable')).toBe(false);
	await pressPanel(container, '[data-studio="elements"]');
	await pressPanel(container, '.elements [data-category="overlay"] input');
	await tick();
	expect(styles.getEffectiveValue('video-frame-enable')).toBe(true);
	expect(
		project.content.videoStyle.getStylesOfTarget('global').getEffectiveValue('overlay-enable')
	).toBe(true);
});
it.each([390, 1440])(
	'opens Merge only for consecutive subtitles on one track at %i px',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, false, width);
		const track = globalState.getSubtitleTrack;
		const [a, b, c] = track.clips as SubtitleClip[];
		a.endTime = b.startTime;
		const translation = globalState.getProjectTranslation.addedTranslationEditions[0].name;
		const merge = '[data-studio="merge"]';
		const { prepare, requirement } = await import('$lib/components/shell/search/navigate');
		const entry = prepare('en', width === 390, false).entries.find(
			(item) => item.id === 'style.studio.merge'
		)!;
		expect(requirement(entry)).toBeTruthy();
		for (const layer of ['arabic', translation]) {
			selectTimelineClip(track, a.id, false, false, layer);
			await tick();
			expect(root.querySelector(merge)).toBeNull();
			selectTimelineClip(track, c.id, true, false, layer);
			await tick();
			expect(root.querySelector(merge)).toBeNull();
			selectTimelineClip(track, a.id, false, false, layer);
			selectTimelineClip(track, b.id, true, false, layer);
			await tick();
			expect(root.querySelector('[data-testid="Merge Arabic"]')).toBeNull();
			expect(requirement(entry)).toBe('');
			await pressPanel(root, merge);
			await pressPanel(root, '#style-panel-merge [data-merge-target="' + layer + '"]');
			expect(track.getVisualMergeGroupForClipId(a.id, layer)?.clips).toHaveLength(2);
			await pressPanel(root, '#style-panel-merge button.btn');
			expect(track.getVisualMergeGroupForClipId(a.id, layer)).toBeFalsy();
			selectTimelineClip(track, a.id, false, false, layer);
			await tick();
			expect(root.querySelector('#style-panel-merge')).toBeNull();
			if (width === 390) await pressPanel(root, '.studio-title .back');
		}
		selectTimelineClip(track, a.id);
		selectTimelineClip(track, b.id, true, false, translation);
		await tick();
		expect(root.querySelector(merge)).toBeNull();
	}
);

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'switches between the clip inspector and every desktop section in %s',
	async (tab) => {
		const root = await openPanelFixture(tab, false, 1440);
		const project = globalState.currentProject!;
		const video = project.content.timeline.getMediaTrack(TrackType.Video);
		const asset = new Asset();
		asset.type = AssetType.Video;
		asset.fileName = 'clip.mp4';
		project.content.assets.push(asset);
		const clip = new AssetClip(0, 6000, asset.id);
		video.clips = [clip];
		await tick();
		const active = '.catalogue :is([data-studio], [data-family], .presets)[aria-pressed="true"]';
		const media = '.panel-end .inspector .identity';
		const rows =
			tab === ProjectEditorTabs.Style
				? [
						'overlay',
						'video',
						'elements',
						'misc',
						'presets',
						'layout',
						'essentials',
						'quran',
						'word-by-word-highlight'
					]
				: ['-2', '-3', '-4', '-1', '0', '1', '2', '11', '12', '13'];
		for (const selector of [
			...rows.map((id) => '[data-studio="' + id + '"]'),
			'[data-family="border"]',
			'.catalogue .presets'
		]) {
			selectTimelineClip(video, clip.id, false, true);
			await tick();
			expect(root.querySelector(media)?.textContent, selector).toContain(asset.fileName);
			expect(root.querySelector(active), selector).toBeNull();
			await pressPanel(root, selector);
			expect(studioInspector(), selector).toBeUndefined();
			expect(root.querySelector(media), selector).toBeNull();
			expect(root.querySelector(selector)?.getAttribute('aria-pressed'), selector).toBe('true');
			if (selector === '[data-studio="video"]')
				expect(
					root.querySelector('#style-panel-video [data-style="video-dimension"]')
				).toBeTruthy();
			if (selector === '[data-studio="overlay"]') {
				expect(root.querySelector('[data-style="overlay-zones"]')).toBeTruthy();
				expect(globalState.selectedStyleVideos.map((c) => c.id)).toEqual([clip.id]);
			}
		}
	}
);

it.each([390, 1440])(
	'opens the requested video style panel in one click at %i px',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, false, width);
		const state = globalState.getStylesState;
		for (const panel of ['overlay', 'misc', 'video']) {
			await pressPanel(root, '[data-target="arabic"]');
			expect(state.currentSelection).toBe('arabic');
			await pressPanel(root, '[data-studio="' + panel + '"]');
			expect(state.currentSelection).toBe('global');
			expect(state.currentPanel).toBe(panel);
			expect(root.querySelector('#style-panel-' + panel)).toBeTruthy();
			expect(root.querySelector('.dock .studio-title small')?.textContent).toBe('Video');
			if (width === 390) await pressPanel(root, '.studio-title .back');
		}
	}
);

it.each([390, 1440])(
	'restores the last text target when leaving Video through a category at %i px',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, false, width);
		const project = globalState.currentProject!;
		const state = project.projectEditorState.stylesEditor;
		for (const target of ['arabic', 'translation']) {
			await pressPanel(root, '[data-target="' + target + '"]');
			const previous = textSelection(project).layer;
			const edition = root.querySelector('.catalogue .edition')?.textContent?.trim();
			expect(state.currentSelection).toBe(target);
			await pressPanel(root, '[data-studio="overlay"]');
			if (width === 390) await pressPanel(root, '.studio-title .back');
			await pressPanel(root, '[data-studio="layout"]');
			expect(state.currentSelection).toBe(target);
			expect(textSelection(project).layer).toBe(previous);
			expect(state.currentPanel).toBe('layout');
			if (target === 'translation') {
				expect(edition).toBeTruthy();
				expect(root.querySelector('.studio-title small')?.textContent).toBe(edition);
			}
			if (width === 390) await pressPanel(root, '.studio-title .back');
			await pressPanel(root, '[data-target="global"]');
			await pressPanel(root, '[data-family="border"]');
			expect(textSelection(project).layer).toBe(previous);
			expect(state.effectCategory).toBe('border');
			if (width === 390) await pressPanel(root, '.studio-title .back');
		}
		project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
		await tick();
		const previous = textSelection(project).layer;
		const buttons = root.querySelectorAll('.catalogue .motions button');
		expect(buttons[5].textContent).toContain('Word by Word Animation');
		const rows = Array.from(buttons, (button) => button.getBoundingClientRect());
		if (width === 390) {
			expect(rows[0].top).toBe(rows[2].top);
			expect(rows[3].top).toBeGreaterThan(rows[2].top);
			expect(rows[3].top).toBe(rows[4].top);
			expect(rows[5].width).toBeCloseTo(rows[4].right - rows[3].left, 0);
		}
		expect(rows[5].top).toBeGreaterThan(rows[4].top);
		await pressPanel(root, '[data-target="global"]');
		await pressPanel(root, '[data-studio="11"]');
		expect(textSelection(project).layer).toBe(previous);
		expect(root.querySelector('.library [data-animation="11-14"]')).toBeTruthy();
	}
);

it.each([390, 1440])('aligns style settings with the effect gallery at %i px', async (width) => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, false, width);
	await pressPanel(root, '[data-target="arabic"]');
	const positions = [];
	for (const panel of ['border', 'essentials', 'layout', 'quran', 'word-by-word-highlight']) {
		await pressPanel(
			root,
			panel === 'border' ? '[data-family="border"]' : '[data-studio="' + panel + '"]'
		);
		const dock = root.querySelector<HTMLElement>('.dock')!;
		const search = (width === 390 ? root.querySelector('.catalogue')! : dock)
			.querySelector<HTMLElement>('[role="searchbox"]')!
			.getBoundingClientRect();
		const title = dock.querySelector<HTMLElement>('.studio-title strong')!;
		expect(title, panel).toBeTruthy();
		const box = title.getBoundingClientRect();
		expect(dock.querySelector('.studio-title small')?.textContent).toBe('Arabic Text');
		const start = title.closest('.back')?.getBoundingClientRect().left ?? box.left;
		if (width === 390) expect(box.left).toBeGreaterThan(start);
		else expect(start).toBe(search.left);
		if (panel === 'essentials') {
			const sections = dock.querySelectorAll<HTMLDetailsElement>('#style-panel-essentials details');
			const css = sections[sections.length - 1];
			expect(sections[sections.length - 2].querySelector('summary')?.textContent).toContain(
				'Spacing'
			);
			expect(css.querySelector('summary')?.textContent).toContain('Custom CSS');
			expect(css.open).toBe(false);
			await pressPanel(css, 'summary');
			await expect.poll(() => css.querySelector('[data-style="custom-css"]')).toBeTruthy();
		}
		positions.push([start, box.top - search.bottom]);
		if (width === 390) await pressPanel(root, '.studio-title .back');
	}
	for (const position of positions) expect(position).toEqual(positions[0]);
});

it('opens Hifz under Composition in Style and hides Composition in Animations', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	await tick();
	const dock = container.querySelector('.dock')!;
	const composition = container.querySelector<HTMLButtonElement>('[data-studio="video"]')!;
	expect(composition.textContent).toContain('Composition');
	const typography = dock.querySelector<HTMLElement>('[data-category="text"] summary')!;
	const { fontSize, fontWeight, color, minHeight, gap } = getComputedStyle(typography);
	const accent = getComputedStyle(typography.querySelector('.material-icons-outlined')!).color;
	composition.click();
	await tick();
	const general = dock.querySelector<HTMLButtonElement>(
		'[data-category="general"] .section-title'
	)!;
	expect(getComputedStyle(general)).toMatchObject({ fontSize, fontWeight, color, minHeight, gap });
	expect(getComputedStyle(general.querySelector('.material-icons-outlined')!).color).toBe(accent);
	expect(container.querySelector('[data-studio="misc"]')?.textContent).toContain('Hifz Mode');
	expect(dock.textContent).not.toContain('Hifz Mode');
	await pressPanel(container, '[data-studio="misc"]');
	await tick();
	expect(dock.textContent).toContain('Hifz Mode');
	await pressPanel(container, '[data-target="arabic"]');
	await tick();
	expect(textSelection(project).layer).toBe('arabic');
	project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(container.querySelector('.catalogue [data-studio="video"]')).toBeNull();
	expect(container.querySelector('button.composition')).toBeNull();
});
it('shares the layer stack across desktop workspaces and keeps hidden entries accessible', async () => {
	await page.viewport(1200, 780);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	container.style.height = '720px';
	await tick();
	render(TitleBar);
	const tabs = document.querySelectorAll<HTMLButtonElement>('nav[data-tauri-drag-region] button');
	await pressPanel(container, '.style-tools .layers');
	await tick();
	const global = project.content.videoStyle.getStylesOfTarget('global');
	expect(container.querySelector('[data-layer="verse-number"]')).toBeNull();
	expect(container.querySelector('[data-layer="ayah-container"]')).toBeNull();
	expect(container.querySelector('[data-layer="overlay-svg"]')).toBeNull();
	expect(container.querySelector('[data-layer^="track:"]')).toBeNull();
	global.setStyle('show-ayah-container', true);
	global.setStyle('ayah-container-image', 'banniere_1.png');
	global.setStyle('always-show', false);
	global.setStyle('ayah-container-time-ranges', [{ startTime: 1500, endTime: 2000 }]);
	global.setKeyframe('video-frame-enable', 0, false);
	global.setKeyframe('video-frame-enable', 1800, true);
	global.setKeyframe('video-frame-enable', 1900, false);
	await tick();
	expect(container.querySelector('[data-layer="video-frame"]')).toBeTruthy();
	const modes = container.querySelectorAll<HTMLButtonElement>('.layers .modes button');
	modes[1].click();
	await tick();
	expect(container.querySelector('[data-layer="ayah-container"]')).toBeNull();
	expect(decodeProject(encodeProject(project)).projectEditorState.videoPreview).toMatchObject({
		showLayers: true,
		layersNow: true
	});
	modes[0].click();
	await tick();
	expect(project.projectEditorState.videoPreview.showLayers).toBe(true);
	const banner = container.querySelector<HTMLElement>('[data-layer="ayah-container"]')!;
	const arabic = container.querySelector<HTMLElement>('[data-layer="arabic"]')!;
	expect(banner).toBeTruthy();
	const parent = project.content.timeline.getCustomClipTrack()!;
	parent.name = 'Decorations';
	parent.locked = true;
	await tick();
	const inherited = banner.querySelector<HTMLButtonElement>(
		'button[aria-label*="Inherited lock"]'
	)!;
	expect(inherited.disabled).toBe(false);
	expect(inherited.title).toContain('Unlock track · Decorations');
	inherited.click();
	await tick();
	expect(parent.locked).toBe(true);
	expect(project.content.layerFlags['ayah-container']?.locked).toBeFalsy();
	parent.locked = false;
	await tick();
	const from = banner.getBoundingClientRect();
	const to = arabic.getBoundingClientRect();
	const pointer = {
		bubbles: true,
		pointerId: 1,
		button: 0,
		clientX: to.left + 40,
		clientY: to.top + 4
	};
	banner
		.querySelector('.name')!
		.dispatchEvent(
			new PointerEvent('pointerdown', { ...pointer, clientY: from.top + 12, buttons: 1 })
		);
	arabic.dispatchEvent(new PointerEvent('pointermove', { ...pointer, buttons: 1 }));
	await tick();
	expect(arabic.classList.contains('before')).toBe(true);
	arabic.dispatchEvent(new PointerEvent('pointerup', pointer));
	await tick();
	expect(globalState.overlayOrder.indexOf('ayah-container')).toBe(
		globalState.overlayOrder.indexOf('arabic') + 1
	);
	const buttons = banner.querySelectorAll('button');
	buttons[0].click();
	buttons[1].click();
	buttons[2].click();
	await tick();
	expect(banner.getAttribute('aria-selected')).toBe('true');
	expect(project.content.layerFlags['ayah-container']).toMatchObject({
		hidden: true,
		locked: true
	});
	expect(banner.draggable).toBe(false);
	const search = container.querySelector<HTMLInputElement>('.layers input')!;
	search.value = buttons[0].title;
	search.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(container.querySelectorAll('.stack .row')).toHaveLength(1);
	buttons[1].click();
	buttons[2].click();
	await tick();
	expect(project.content.layerFlags['ayah-container']).toMatchObject({
		hidden: false,
		locked: false
	});
	for (const index of [4, 0]) {
		tabs[index].click();
		await tick();
		expect(container.querySelector('.layers')).toBeTruthy();
	}
	container.querySelector<HTMLButtonElement>('.dock nav button:first-child')!.click();
	await tick();
	expect(container.querySelector('.layers')).toBeNull();
});
it('edits one V4 project across six tabs, reopens it and exports Arabic and translated SRT', async () => {
	await page.viewport(1440, 900);
	const output = await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.export.selectedChoice = 'subtitles';
	const session = getProjectSession(project);
	const created = await ProjectService.createEmptyProject({ name: 'New project', reciter: 'Test' });
	const detail = globalState.userProjectsDetails.find((p) => p.id === created.detail.id)!;
	await Promise.all([
		ProjectService.updateLibrary(detail.id, 'toggleStar'),
		ProjectService.updateLibrary(detail.id, { reciter: 'Edited' }),
		ProjectService.updateLibrary(detail.id, { status: Status.EXPORTED })
	]);
	const empty = await ProjectService.load(created.detail.id);
	expect(empty.detail.starred).toBe(true);
	expect(empty.detail.reciter).toBe('Edited');
	expect(empty.detail.status.status).toBe(Status.EXPORTED.status);
	expect(empty.detail.updatedAt).toEqual(created.detail.updatedAt);
	expect(empty.content.videoStyle.styles.map((styles) => styles.target)).toEqual([
		'global',
		'arabic'
	]);
	expect(empty.content.timeline.tracks).toHaveLength(4);
	expect(globalState.currentProject).toBe(project);
	expect(session.history.canUndo).toBe(false);
	const editor = render(ProjectEditor);
	render(TitleBar);
	const buttons = document.querySelectorAll<HTMLButtonElement>(
		'nav[data-tauri-drag-region] button, button.export'
	);
	expect(document.querySelectorAll('nav[data-tauri-drag-region] button')).toHaveLength(5);
	expect(buttons.length).toBe(6);
	await tick();
	const player = editor.container.querySelector('.native');
	expect(player).toBeTruthy();
	const tabs = [
		[ProjectEditorTabs.VideoEditor, 'video'],
		[ProjectEditorTabs.SubtitlesEditor, 'subtitles-left'],
		[ProjectEditorTabs.Translations, 'translations-left'],
		[ProjectEditorTabs.Style, 'style'],
		[ProjectEditorTabs.Animations, 'style'],
		[ProjectEditorTabs.Export, 'export']
	] as const;
	const track = globalState.getRecitationTrack;
	const clip = track.getCurrentClip(1410) as SubtitleClip;
	const count = track.clips.length;
	for (const [index, [tab, panel]] of tabs.entries()) {
		buttons[index].click();
		await tick();
		expect(buttons[index].getAttribute('aria-current')).toBe('page');
		expect(editor.container.querySelector('.native')).toBe(player);
		expect(editor.getByTestId(panel + '-panel-resizer').element()).toBeInTheDocument();
		expect(globalState.currentProject?.projectEditorState.currentTab).toBe(tab);
		expect(getProjectSession(globalState.currentProject!)).toBe(session);
		if (tab === ProjectEditorTabs.SubtitlesEditor) {
			globalState.getTimelineState.cursorPosition = 1410;
			vi.spyOn(project.content.projectTranslation, 'downloadVerseTranslation').mockResolvedValue(
				'In the name of Allah'
			);
			expect(await track.splitSubtitle(clip.id, globalState.getTimelineState.cursorPosition)).toBe(
				true
			);
			expect(track.clips).toHaveLength(count + 1);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'z' }));
			expect(track.clips).toHaveLength(count);
			window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'y' }));
		}
		if (index > 0) expect(track.clips).toHaveLength(count + 1);
	}
	document.querySelector<HTMLButtonElement>('[data-choice="subtitles"]')!.click();
	await tick();
	const right = track.clips[1] as SubtitleClip;
	window.dispatchEvent(new Event('blur'));
	await expect.poll(() => session.history.dirty).toBe(false);
	await editor.unmount();
	globalState.currentProject = null;
	const reopened = await ProjectService.load(project.detail.id);
	globalState.currentProject = reopened;
	expect(getProjectSession(reopened)).not.toBe(session);
	expect(reopened.projectEditorState.currentTab).toBe(ProjectEditorTabs.Export);
	expect(globalState.getSubtitleTrack.getClipById(right.id)).toMatchObject({
		id: right.id,
		text: right.text,
		startTime: right.startTime
	});
	const restored = render(ProjectEditor);
	// Une réouverture sur l'export SRT ne doit pas placer le lecteur sous les panneaux.
	expect(restored.container.querySelector('#video-preview-section')!.getClientRects()).toHaveLength(
		0
	);
	const edition = reopened.content.projectTranslation.addedTranslationEditions[0].name;
	const include = restored.container.querySelector<HTMLInputElement>('#include-' + edition)!;
	if (!include.checked) include.click();
	await tick();
	expect(globalState.settings!.subtitleExportSettings.includedTarget[edition]).toBe(true);
	expect(
		(globalState.getSubtitleTrack.getClipById(clip.id) as SubtitleClip).getTranslation(edition).text
	).toContain('In the Name');
	await restored
		.getByRole('button', { name: get(LL).export.exportSubtitlesHeading(), exact: true })
		.click();
	await expect.poll(() => output.mock.calls.length).toBe(1);
	const [name, srt] = output.mock.calls[0];
	expect(name).toMatch(/\.srt$/);
	expect(srt).toMatch(/[\u0600-\u06ff]/);
	expect(srt).toContain('In the Name');
	expect(srt).toMatch(/00:00:01,410/);
}, 20000);

it.each([
	[390, 844],
	[1440, 900]
])(
	'keeps speech passages editable at %i × %i, reopens and exports without leaking them into a recitation',
	async (width, height) => {
		await page.viewport(width, height);
		const output = await prepareEditor();
		const close = vi.fn();
		const modal = render(CreateProjectModal, { close });
		const ll = get(LL);
		await modal.getByRole('button', { name: new RegExp(ll.home.speech()) }).click();
		await modal.getByPlaceholder(ll.home.speechExample()).fill('Friday');
		await modal.getByPlaceholder(ll.home.searchSpeakers()).fill('Guest');
		await modal.getByRole('button', { name: new RegExp(ll.home.createProject()) }).click();
		await expect.poll(() => close.mock.calls.length).toBe(1);
		await modal.unmount();
		const project = globalState.currentProject!;
		expect(project.kind).toBe('speech');
		expect(() => project.content.timeline.getRecitationTrack()).toThrow(
			'Expected recitation track'
		);
		expect(project.detail.speaker).toBe('Guest');
		const initial = encodeProject(project);
		expect(initial.detail).not.toHaveProperty('reciter');
		expect(initial.detail).toHaveProperty('speaker', 'Guest');
		project.projectEditorState.export.selectedChoice = 'subtitles';
		const editor = render(ProjectEditor);
		const titleBar = render(TitleBar);
		const buttons = document.querySelectorAll<HTMLButtonElement>(
			'nav[data-tauri-drag-region] button'
		);
		buttons[1].click();
		await tick();
		expect(editor.container.querySelector('textarea')).toBeTruthy();
		const catalog = project.content.projectTranslation;
		const { history } = getProjectSession(project);
		globalState.getTimelineState.cursorPosition = 3000;
		const quote = citationPart('10:30');
		const verse = quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 });
		const full = { ...verse, reference: { ...verse.reference, startWord: null, endWord: null } };
		const source = [textPart('Intro '), quote, textPart(' then '), verse, textPart(' end')];
		expect(
			globalState.getSpeechTrack.addTranscript(
				source.map((part) => (part.id === verse.id ? full : part)),
				globalState.getTimelineState.cursorPosition
			)
		).toBe(true);
		await titleBar.getByRole('button', { name: actionLabel('UNDO'), exact: true }).click();
		expect(globalState.getSpeechClips).toHaveLength(0);
		await titleBar.getByRole('button', { name: actionLabel('REDO'), exact: true }).click();
		expect(globalState.getSpeechClips).toHaveLength(1);
		buttons[2].click();
		await tick();
		const clip = globalState.getSpeechClips[0];
		const edition = new Edition('en-test', 'en-test', 'Test', 'English', 'ltr', 'test', '', '', '');
		vi.spyOn(catalog, 'downloadVerseTranslation').mockResolvedValue(
			'In the name of Allah—the Most Merciful.'
		);
		const lang = (await catalog.addLanguage(project, 'English', edition))!;
		expect(lang?.quranEdition?.name).toBe('en-test');
		expect(clip.translations[lang.name]).toBeInstanceOf(SpeechTranslation);
		await tick();
		const card = editor.container.querySelector<HTMLElement>('[data-translation-clip-id]')!;
		expect(card.querySelector('.tools')?.textContent).toContain(ll.translations.fullVerse());
		expect(card.querySelector('.translation-word')).toBeNull();
		expect(globalState.getSpeechTrack.editTranscript(clip, source)).toBe(true);
		await tick();
		expect(card.querySelector('.tools')?.textContent).toContain(ll.editor.toReview());
		expect(card.querySelector('.tools')?.textContent).not.toContain(ll.translations.fullVerse());
		const fields = editor.container.querySelectorAll<HTMLTextAreaElement>(
			'[data-translation-clip-id] textarea'
		);
		expect(fields.length).toBeGreaterThanOrEqual(4);
		expect(fields[0].placeholder).toBe('Enter your translation here...');
		fields[0].value = 'Opening ';
		fields[0].dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		fields[1].value = 'a quotation';
		fields[1].dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		const translation = clip.translations[lang.name];
		expect(translation.parts[quote.id]).toEqual({ type: 'citation', text: 'a quotation' });
		expect(clip.parts[3]).toEqual(verse);
		const before = JSON.stringify(translation);
		for (const apply of [false, true]) {
			if (apply) {
				expect(card.querySelector('.translation-word')).toBeNull();
				card.querySelector<HTMLButtonElement>('.tools button')!.click();
				await tick();
			}
			const words = card.querySelectorAll<HTMLButtonElement>('.translation-word');
			expect(words).toHaveLength(8);
			expect(words[4].textContent?.trim()).toBe('Allah—');
			expect(words[5].textContent?.trim()).toBe('the');
			const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 5 };
			for (const [index, selected] of [
				[4, [0, 1, 2, 3, 4]],
				[4, [4]],
				[6, [4, 5, 6]],
				[0, [0]]
			] as const) {
				const word = words[index];
				if (width === 390) {
					word.dispatchEvent(new PointerEvent('pointerdown', touch));
					word.dispatchEvent(new PointerEvent('pointerup', touch));
				} else {
					word.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
					await tick();
					expect(words[0].ariaPressed).toBe(String(selected[0] === 0));
					word.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				}
				await tick();
				expect(Array.from(words).flatMap((w, i) => (w.ariaPressed === 'true' ? [i] : []))).toEqual(
					selected
				);
			}
			if (width === 390) {
				for (const word of [words[0], words[2]]) {
					word.dispatchEvent(new PointerEvent('pointerdown', touch));
					word.dispatchEvent(new PointerEvent('pointerup', touch));
				}
			} else {
				words[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
				words[2].dispatchEvent(new MouseEvent('mouseenter'));
				words[2].dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
			}
			await tick();
			expect(JSON.stringify(translation)).toBe(before);
			const actions = card.querySelectorAll<HTMLButtonElement>('.tools button');
			actions[apply ? 2 : 1].click();
			await tick();
			if (!apply) expect(JSON.stringify(translation)).toBe(before);
		}
		expect(translation.getQuranSegment(verse.id, 7).endUnitIndex).toBe(2);
		expect(catalog.resolveStructuredTranslationText(lang, clip, translation)).toContain(
			'In the name'
		);
		const savedVerse = catalog.versesTranslations[lang.name]['1:1'];
		delete catalog.versesTranslations[lang.name]['1:1'];
		await tick();
		const manual = editor.container.querySelector<HTMLInputElement>(
			'[data-translation-clip-id] label input[type="checkbox"]'
		)!;
		manual.click();
		await tick();
		const override = editor.container.querySelector<HTMLTextAreaElement>(
			`[data-translation-clip-id] textarea[aria-label="${ll.translations.manualTranslation()}"]`
		)!;
		override.value = 'Offline';
		override.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(catalog.resolveStructuredTranslationText(lang, clip, translation)).toContain(
			'Opening a quotation Offline'
		);
		manual.click();
		catalog.versesTranslations[lang.name]['1:1'] = savedVerse;
		await tick();
		const preview = editor.container.querySelector<HTMLButtonElement>(
			'.translation-desk .preview'
		)!;
		const toolbar = preview.closest('nav')!;
		const toolbarHeight = toolbar.offsetHeight;
		preview.click();
		await tick();
		expect(toolbar.offsetHeight).toBe(toolbarHeight);
		expect(card.querySelector('.reading')?.textContent).toContain('Opening a quotation');
		expect(card.querySelector('.reading mark')).toBeTruthy();
		preview.click();
		await tick();
		expect(toolbar.offsetHeight).toBe(toolbarHeight);
		expect(card.querySelector('textarea')?.value).toBe('Opening ');
		buttons[3].click();
		await tick();
		expect(project.content.videoStyle.styles.map((item) => item.target)).toEqual(
			expect.arrayContaining(['arabic', 'arabic-quran', 'arabic-citation', lang.name])
		);
		if (width === 1440) {
			const track = globalState.getSpeechTrack;
			expect(track.addTranscript('Second', 6000, 3000)).toBe(true);
			expect(track.addTranscript('Third', 9000, 6000)).toBe(true);
			await tick();
			expect(editor.container.querySelector('.verse')).toBeNull();
			const edges = editor.container.querySelectorAll<HTMLButtonElement>(
				'[data-kind="translation"] .timeline-quick-merge-button'
			);
			expect(edges).toHaveLength(2);
			edges[1].click();
			editor.container
				.querySelector<HTMLButtonElement>('[data-kind="Subtitle"] .timeline-quick-merge-button')!
				.click();
			await tick();
			const restored = decodeProject(encodeProject(project)).content.timeline.getSubtitleTrack();
			expect(restored.linked(1, lang.name)).toBe(true);
			expect(restored.linked(0, lang.name)).toBe(false);
			expect(restored.linked(0, 'arabic')).toBe(true);
			for (let i = 0; i < 4; i++) expect(history.undo()).toBe(true);
			expect(track.clips).toHaveLength(1);
			selectPreviewLayer(project, 'arabic', clip.startTime);
			globalState.getTimelineState.cursorPosition = clip.startTime;
			buttons[4].click();
			await tick();
			const inspector = editor.container.querySelector<HTMLElement>('aside.inspector')!;
			await pressPanel(editor.container, '.stack .duration');
			expect(editor.container.querySelector('.schedule')?.textContent).toContain(
				((clip.endTime - clip.startTime) / 1000).toFixed(2)
			);
			expect(inspector.querySelector('[data-field="wholeAyah"]')).toBeNull();
		}
		document.querySelector<HTMLButtonElement>('button.export')!.click();
		await tick();
		expect(globalState.currentProject?.projectEditorState.currentTab).toBe(
			ProjectEditorTabs.Export
		);
		expect(globalState.getExportState.selectedChoice).toBe('video');
		document.querySelector<HTMLButtonElement>('[data-choice="subtitles"]')!.click();
		await tick();
		expect(globalState.getExportState.selectedChoice).toBe('subtitles');
		const include = editor.container.querySelector<HTMLInputElement>('#include-' + lang.name);
		expect(include).toBeTruthy();
		if (!include!.checked) include!.click();
		await tick();
		expect(globalState.settings!.subtitleExportSettings.includedTarget[lang.name]).toBe(true);

		await editor.unmount();
		await ProjectService.saveAndIndex(project);
		const file = encodeProject(project);
		expect(() => decodeProject({ ...file, kind: 'recitation' })).toThrow();
		const incomplete = structuredClone(file);
		const segment = incomplete.content.timeline.tracks.find((track) => track.type === 'Subtitle')!
			.clips[0];
		expect(segment).not.toHaveProperty('text');
		expect(segment.translations![lang.name]).not.toHaveProperty('text');
		expect(segment.parts).toEqual(source);
		const stored = segment.translations![lang.name];
		const translatedParts = stored.parts as Record<string, unknown>;
		translatedParts.orphan = { type: 'text', text: 'bad' };
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech translation');
		delete translatedParts.orphan;
		translatedParts[quote.id] = { type: 'quran' };
		expect(() => decodeProject(incomplete)).toThrow('Invalid translated part');
		translatedParts[quote.id] = { type: 'citation', text: 'a quotation' };
		segment.parts = [...source, quote];
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech part');
		segment.parts = source;
		delete segment.translations![lang.name];
		expect(() => decodeProject(incomplete)).toThrow('Invalid speech translation');
		const saved = await ProjectService.load(project.detail.id);
		const summary = await ProjectService.load(saved.detail.id, true);
		expect(summary.kind).toBe('speech');
		expect(summary.detail.speaker).toBe('Guest');
		await ProjectService.importProject(file);
		const imported = globalState.userProjectsDetails.find(
			(item) => item.id !== saved.detail.id && item.name === 'Friday'
		)!;
		expect(imported.kind).toBe('speech');
		const importedProject = await ProjectService.load(imported.id);
		expect(importedProject.content.timeline.getSubtitleTrack().clips[0]).toBeInstanceOf(SpeechClip);
		expect(
			importedProject.content.projectTranslation.addedTranslationEditions[0].quranEdition?.name
		).toBe('en-test');
		const copy = await ProjectService.duplicate(saved.detail.id);
		expect(copy.kind).toBe('speech');
		expect(copy.detail.starred).toBe(project.detail.starred);
		expect(copy.detail.id).not.toBe(project.detail.id);
		globalState.currentProject = copy;
		const restored = globalState.getSpeechClips[0];
		expect(restored).toBeInstanceOf(SpeechClip);
		expect(restored.parts).toEqual(source);
		expect(restored.translations[lang.name]).toBeInstanceOf(SpeechTranslation);
		expect(restored.translations[lang.name].parts).toEqual(translation.parts);
		expect(JSON.parse(generateSubtitlesJson(copy).content).project.speaker).toBe('Guest');
		expect(copy.content.projectTranslation.addedTranslationEditions[0].name).toBe(lang.name);
		const snap = copy.clone();
		expect(snap.content.projectTranslation.addedTranslationEditions[0].name).toBe(lang.name);
		expect(
			(snap.content.timeline.getSubtitleTrack().clips[0] as SpeechClip).getTranslation(lang.name)
		).toBeInstanceOf(SpeechTranslation);
		await Exporter.exportSubtitles(
			globalState.currentProject!,
			globalState.settings!.subtitleExportSettings
		);
		const srt = output.mock.calls[0][1];
		expect(srt).toContain('Intro 10:30');
		expect(srt).toContain('Opening a quotation');
		expect(srt).toContain('In the name');
		expect(srt).not.toContain('{{');
		globalState.currentProject = decodeProject(JSON.parse(tutorial));
		expect(globalState.currentProject.kind).toBe('recitation');
		expect(globalState.getSubtitleClips[0]).toBeInstanceOf(SubtitleClip);
		expect(
			globalState.getProjectTranslation.addedTranslationEditions.some(
				(entry) => entry.name === lang.name
			)
		).toBe(false);
		expect(() => globalState.getSpeechTrack).toThrow();
	},
	20000
);

it('joins overlapping desktop lanes and reopens their independent boundaries', async () => {
	await page.viewport(1440, 960);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	const catalog = data.content.projectTranslation;
	const [en] = catalog.addedTranslationEditions;
	const fr = 'qc-fr-hamidullah';
	catalog.addedTranslationEditions.push({
		...en,
		name: fr,
		key: fr,
		language: 'French',
		author: 'Muhammad Hamidullah'
	});
	catalog.versesTranslations[fr] = structuredClone(catalog.versesTranslations[en.name]);
	for (const clip of data.content.timeline.tracks[1].clips)
		clip.translations[fr] = structuredClone(clip.translations[en.name]);
	const project = decodeProject(data);
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	const track = project.content.timeline.getRecitationTrack();
	const [a, b, c] = track.clips as SubtitleClip[];
	a.startTime = 0;
	a.endTime = b.startTime = 1000;
	b.endTime = c.startTime = 2000;
	c.endTime = 3000;
	a.duration = b.duration = c.duration = 1000;
	state.timeline.zoom = 100;
	globalState.settings!.persistentUiState.projectEditorLayout.timelineHeight = 414;
	const { container } = render(ProjectEditor);
	container.style.height = 'calc(100vh - 40px)';
	const history = getProjectSession(project).history;
	await expect
		.poll(() => container.querySelectorAll('.timeline-quick-merge-button').length)
		.toBeGreaterThanOrEqual(6);
	expect(
		container.querySelector('[data-lane="translation:qc-fr-hamidullah"] strong')?.textContent
	).toBe('Muhammad Hamidullah');
	const stack = container.querySelectorAll<HTMLElement>('.caption[data-edit-clip="' + a.id + '"]');
	expect(stack).toHaveLength(3);
	for (const [index, block] of stack.entries()) {
		const style = getComputedStyle(block);
		expect(style.borderTopLeftRadius).toBe(index === 0 ? '5px' : '0px');
		expect(style.borderBottomRightRadius).toBe(index === 2 ? '5px' : '0px');
		expect(style.borderTopWidth).toBe(index === 0 ? '1px' : '0px');
		expect(style.borderBottomWidth).toBe(index === 2 ? '1px' : '0px');
		if (index) {
			const above = stack[index - 1].getBoundingClientRect();
			const rect = block.getBoundingClientRect();
			expect(rect.top).toBeCloseTo(above.bottom);
			expect(rect.left).toBeCloseTo(above.left);
			expect(rect.right).toBeCloseTo(above.right);
		}
	}
	const translations = a.translations;
	const middle = stack[1].dataset.edition!;
	a.translations = { [middle]: translations[middle] };
	await tick();
	expect(getComputedStyle(stack[1]).borderBottomRightRadius).toBe('5px');
	a.translations = {};
	await tick();
	expect(getComputedStyle(stack[0]).borderBottomRightRadius).toBe('5px');
	a.translations = translations;
	await tick();
	const source = container.querySelector<HTMLButtonElement>(
		'[data-kind="Subtitle"] .timeline-quick-merge-button'
	)!;
	await userEvent.hover(source);
	await expect.poll(() => getComputedStyle(source).opacity).toBe('1');
	await userEvent.click(source);
	await tick();
	const french = container.querySelectorAll<HTMLButtonElement>(
		'[data-lane="translation:qc-fr-hamidullah"] .timeline-quick-merge-button'
	)[1];
	await userEvent.click(french);
	await tick();
	expect(track.linked(0, 'arabic')).toBe(true);
	expect(track.linked(1, fr)).toBe(true);
	expect(track.linked(1, en.name)).toBe(false);
	expect(history.undo()).toBe(true);
	expect(track.linked(1, fr)).toBe(false);
	expect(history.redo()).toBe(true);
	const reopened = decodeProject(encodeProject(project)).content.timeline.getRecitationTrack();
	expect(reopened.linked(0, 'arabic')).toBe(true);
	expect(reopened.linked(1, fr)).toBe(true);
	expect(reopened.linked(0, fr)).toBe(false);
	expect(reopened.linked(1, en.name)).toBe(false);
	for (const edition of ['arabic', en.name, fr]) {
		const selector =
			edition === 'arabic' ? '[data-subtitle-id]' : '[data-edition="' + edition + '"]';
		const node = container.querySelector(selector + '[data-edit-clip="' + c.id + '"]')!;
		node.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
		);
		await tick();
		const menu = document.querySelector<HTMLElement>('[role=menu]')!;
		expect(textSelection(project).layer).toBe(edition);
		expect(menu.textContent?.includes('Refetch WBW Timestamps')).toBe(edition === 'arabic');
		for (const label of ['Copy', 'Cut', 'Duplicate']) expect(menu.textContent).toContain(label);
		if (edition !== 'arabic') {
			const text = menu.textContent!;
			expect(text).toContain('Source and all translations');
			expect(text.indexOf('Cut')).toBeGreaterThan(text.indexOf('Source and all translations'));
		}
		expect(menu.textContent).not.toMatch(
			/Edit translation|Edit subtitle|Edit WBW timestamp|Wbw Style\/Translation/
		);
		expect(menu.textContent?.includes('Unmerge Group')).toBe(edition === fr);
	}
	const pin = container.querySelectorAll<HTMLButtonElement>('.timeline-toolbar [aria-pressed]')[1];
	const eye = container.querySelector<HTMLButtonElement>(
		'nav.timeline-toolbar [aria-label="Display"]'
	)!;
	/** @param {number} index Option d’affichage. @returns {Promise<void>} */
	async function toggleDisplay(index: number): Promise<void> {
		eye.click();
		await tick();
		const options = document.querySelectorAll<HTMLInputElement>(
			'.context-menu input[type=checkbox]'
		);
		expect(options).toHaveLength(2);
		const other = options[1 - index].checked;
		await userEvent.click(options[index]);
		expect(options[1 - index].checked).toBe(other);
		eye.click();
		await tick();
	}
	await toggleDisplay(0);
	container.querySelectorAll<HTMLButtonElement>('.verse')[1].click();
	expect(state.timeline.cursorPosition).toBe(1000);
	await tick();
	const grip = container.querySelector<HTMLButtonElement>('.header-resize')!;
	const header = container.querySelector<HTMLElement>('.ruler-header-spacer')!;
	globalState.settings!.persistentUiState.projectEditorLayout.timelineHeaderWidth = 315;
	await tick();
	expect(header.offsetWidth).toBe(315);
	await userEvent.dblClick(grip);
	expect(header.offsetWidth).toBe(193);
	const side = container.querySelector<HTMLElement>('.tracks-viewport > .header-resize')!;
	const row = container.querySelector<HTMLElement>('[data-kind="Subtitle"] .track-left-part')!;
	const box = row.getBoundingClientRect();
	expect(document.elementFromPoint(box.right - 2, box.top + 15)).toBe(side);
	expect(getComputedStyle(side).cursor).toBe('col-resize');
	const time = state.timeline.cursorPosition;
	await userEvent.dragAndDrop(side, row, { targetPosition: { x: 200, y: 15 } });
	expect(row.offsetWidth).toBeGreaterThanOrEqual(200);
	expect(row.offsetWidth).toBeLessThan(214);
	expect(header.offsetWidth).toBe(row.offsetWidth);
	expect(state.timeline.cursorPosition).toBe(time);
	await userEvent.dblClick(side);
	expect(row.offsetWidth).toBe(193);
	for (const pane of container.querySelectorAll('[data-pane]')) {
		const rows = pane.querySelectorAll('[data-lane]');
		for (const [index, lane] of rows.entries()) {
			expect(!!lane.querySelector('.track-left-part .size')).toBe(index < rows.length - 1);
		}
	}
	const bottom = row.querySelector<HTMLButtonElement>('.size')!;
	const title = row.querySelector<HTMLButtonElement>('.title')!;
	await userEvent.click(title);
	expect(title.ariaPressed).toBe('true');
	await userEvent.click(title);
	expect(title.ariaPressed).toBe('false');
	await userEvent.click(title);
	await userEvent.click(grip);
	expect(title.ariaPressed).toBe('false');
	const renameTrack = vi.spyOn(ModalManager, 'inputModal').mockResolvedValue('Recitation');
	await userEvent.dblClick(title);
	expect(renameTrack).toHaveBeenCalledOnce();
	await vi.waitFor(() => expect(title.title).toBe('Recitation'));
	renameTrack.mockRestore();
	const originalHeight = row.offsetHeight;
	await userEvent.dragAndDrop(bottom, row, { targetPosition: { x: 120, y: originalHeight - 18 } });
	expect(row.offsetHeight).toBeLessThan(originalHeight);
	await userEvent.dblClick(bottom);
	expect(row.offsetHeight).toBe(originalHeight);
	const idle = getComputedStyle(pin);
	expect(idle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
	const color = idle.color;
	await userEvent.hover(pin);
	expect(idle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(idle.color).toBe(color);
	const tracks = container.querySelector<HTMLElement>('[data-selected-lane]')!;
	await userEvent.click(
		container.querySelector<HTMLButtonElement>('[data-lane="translation:qc-fr-hamidullah"] .title')!
	);
	const ruler = container.querySelector<HTMLElement>('.ruler-content')!;
	ruler.dispatchEvent(
		new MouseEvent('click', {
			bubbles: true,
			clientX: tracks.getBoundingClientRect().left + header.offsetWidth + 101
		})
	);
	await tick();
	expect(tracks.dataset.selectedLane).toBe('translation:' + fr);
	handleQuickMergeAtCursor(tracks);
	await tick();
	expect(track.linked(0, fr)).toBe(true);
	expect(track.linked(0, 'arabic')).toBe(true);
	handleQuickMergeAtCursor(tracks);
	await tick();
	expect(track.linked(0, fr)).toBe(false);
	await toggleDisplay(0);
	expect(container.querySelector('.verse')).toBeNull();
	await userEvent.click(pin);
	expect(pin.getAttribute('aria-pressed')).toBe('true');
	expect(source.closest('.timeline-container.pin-links')).toBeTruthy();
	await userEvent.click(source);
	expect(track.linked(0, 'arabic')).toBe(false);
	expect(track.linked(1, fr)).toBe(true);
	await toggleDisplay(0);
	c.alignmentMetadata!.words = [
		{ word: 'الأول', location: '1:3:1', start: 0, end: 0.4 },
		{ word: 'الثاني', location: '1:3:2', start: 0.4, end: 1 }
	];
	state.timeline.cursorPosition = 2500;
	await tick();
	const words = container.querySelectorAll<HTMLElement>(
		'[data-subtitle-id="' + c.id + '"] .wbw-word-marker'
	);
	expect(words).toHaveLength(2);
	expect(words[1].classList.contains('live')).toBe(true);
	expect(words[0].offsetHeight).toBe(18);
	await toggleDisplay(1);
	expect(container.querySelector('.wbw-word-marker')).toBeNull();
	await toggleDisplay(1);
	expect(container.querySelector('.wbw-word-marker')).not.toBeNull();
	for (const kind of ['translation', 'Subtitle']) {
		const node = container.querySelector<HTMLElement>(
			'[data-kind="' + kind + '"] [data-edit-clip="' + c.id + '"]'
		)!;
		const box = node.getBoundingClientRect();
		const down = {
			bubbles: true,
			pointerType: 'mouse',
			isPrimary: true,
			pointerId: 6,
			clientX: box.left + 25,
			clientY: box.top + 20
		};
		node.dispatchEvent(new PointerEvent('pointerdown', down));
		const start = c.startTime;
		for (const delta of [80, 160]) {
			document.dispatchEvent(
				new PointerEvent('pointermove', { ...down, clientX: down.clientX + delta })
			);
			await tick();
			const projected = container.querySelector<HTMLElement>('[data-kind="Subtitle"] .projected')!;
			const translations = container.querySelectorAll<HTMLElement>('.projected-translation');
			expect(translations).toHaveLength(2);
			const verse = container.querySelector<HTMLElement>('.verse[aria-label="1:3"]')!;
			expect(verse.getBoundingClientRect().left).toBeCloseTo(box.left + delta, 0);
			expect(verse.offsetWidth).toBe(box.width);
			expect(container.querySelector('.verse-guide')).toBeNull();
			for (const translation of translations)
				expect(translation.getBoundingClientRect().left).toBeCloseTo(
					projected.getBoundingClientRect().left,
					0
				);
			expect(projected.getBoundingClientRect().left).toBeCloseTo(box.left + delta, 0);
			expect(c.startTime).toBe(start);
		}
		document.dispatchEvent(
			new PointerEvent(kind === 'translation' ? 'pointerup' : 'pointercancel', {
				...down,
				clientX: down.clientX + 160
			})
		);
		await tick();
		expect(c.startTime).toBe(kind === 'translation' ? start + 1600 : start);
		expect(container.querySelector('.projected-translation')).toBeNull();
		expect(
			container.querySelector('.verse[aria-label="1:3"]')!.getBoundingClientRect().left
		).toBeCloseTo(box.left + (kind === 'translation' ? 160 : 0), 0);
	}
	const captions = container.querySelectorAll<HTMLElement>('[data-edit-clip="' + c.id + '"]');
	expect(captions).toHaveLength(3);
	const translated = container.querySelector<HTMLElement>(
		'[data-edition="' + fr + '"][data-edit-clip="' + c.id + '"]'
	)!;
	for (const [index, grip] of translated
		.querySelectorAll<HTMLElement>('.timeline-grip')
		.entries()) {
		const down = {
			bubbles: true,
			pointerType: 'mouse',
			pointerId: 7,
			clientX: grip.getBoundingClientRect().left + 2
		};
		const moved = { ...down, clientX: down.clientX + (index ? -10 : 10) };
		grip.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(new PointerEvent('pointermove', moved));
		await tick();
		expect(container.querySelector('.projected-translation')).toBeNull();
		expect(c.duration).toBe(900 - index * 100);
		expect(
			container.querySelector('[data-subtitle-id="' + c.id + '"] .wbw-word-marker')
		).toBeNull();
		for (const caption of captions) expect(caption.offsetWidth).toBe(90 - index * 10);
		document.dispatchEvent(new PointerEvent('pointerup', moved));
		await tick();
	}
	expect(c.startTime).toBe(3700);
	expect(c.endTime).toBe(4500);
	track.clips = [
		new SubtitleClip(0, 999, 1, 1, 0, 1, 'A', [], false, false),
		new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'B', [], false, true),
		new SubtitleClip(2000, 3000, 1, 1, 0, 1, 'A', [], false, false),
		new SubtitleClip(3200, 4000, 1, 1, 2, 3, 'B', [], false, true),
		new SubtitleClip(4000, 5000, 2, 1, 0, 1, 'C', [], true, true)
	];
	await tick();
	const verses = Array.from(container.querySelectorAll<HTMLButtonElement>('.verse'));
	expect(verses.map((v) => v.ariaLabel)).toEqual(['1:1', '1:1', '1:1', '2:1']);
	expect(verses[0].offsetWidth).toBe(200);
	expect(verses[0].title).toBe('1:1');
	expect(verses[0].textContent?.trim()).toBe('1:1');
	expect(verses[0].offsetHeight).toBe(16);
	expect(verses[2].offsetLeft - verses[1].offsetLeft).toBe(120);
});

it('opens a gap from the grip menu and lets the edge move independently', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	project.projectEditorState.timeline.zoom = 100;
	const track = project.content.timeline.getRecitationTrack();
	const left = new SubtitleClip(1000, 2000, 1, 1, 0, 1, 'A', [], false, false);
	const right = new SubtitleClip(2000, 3000, 1, 1, 2, 3, 'B', [], false, true);
	track.clips = [left, right];
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	const selector = '[data-subtitle-id="' + left.id + '"] .timeline-grip';
	await expect.poll(() => container.querySelector(selector)).toBeTruthy();
	const grip = container.querySelectorAll<HTMLElement>(selector)[1];
	grip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
	await tick();
	const items = Array.from(document.querySelectorAll<HTMLElement>('[role=menu] .btn-icon'));
	items.find((item) => item.textContent?.includes('Add gap after'))!.click();
	await tick();
	expect([left.endTime, right.startTime]).toEqual([1800, 2000]);
	const down = { bubbles: true, pointerId: 7, clientX: 500 };
	grip.dispatchEvent(new PointerEvent('pointerdown', down));
	document.dispatchEvent(new PointerEvent('pointermove', { ...down, clientX: 490 }));
	document.dispatchEvent(new PointerEvent('pointerup', down));
	expect([left.endTime, right.startTime]).toEqual([1700, 2000]);
});

it.each(['start', 'end'] as const)(
	'drags the %s edge with Shift across a gap into a word transfer',
	async (edge) => {
		await page.viewport(1440, 900);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		project.projectEditorState.timeline.zoom = 100;
		project.content.projectTranslation.addedTranslationEditions = [];
		const track = project.content.timeline.getRecitationTrack();
		const left = new SubtitleClip(1000, 2000, 1, 1, 0, 1, 'A', [], false, false);
		const right = new SubtitleClip(2500, 3500, 1, 1, 2, 3, 'B', [], false, true);
		for (const clip of [left, right]) {
			clip.alignmentMetadata = {
				source: 'local',
				segment: 0,
				matchedText: clip.text,
				timeFrom: clip.startTime / 1000,
				timeTo: clip.endTime / 1000,
				refFrom: '1:1:' + (clip.startWordIndex + 1),
				refTo: '1:1:' + (clip.endWordIndex + 1),
				words: [0, 1].map((i) => ({
					location: '1:1:' + (clip.startWordIndex + i + 1),
					word: clip.text,
					start: i / 2,
					end: (i + 1) / 2
				}))
			};
		}
		track.clips = [left, right];
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		const fromRight = edge === 'start';
		const id = fromRight ? right.id : left.id;
		const selector = '[data-subtitle-id="' + id + '"] .timeline-grip';
		await expect.poll(() => container.querySelector(selector)).toBeTruthy();
		const grip = container.querySelectorAll<HTMLElement>(selector)[fromRight ? 0 : 1];
		const down = { bubbles: true, pointerId: 7, shiftKey: true, clientX: 500 };
		grip.dispatchEvent(new PointerEvent('pointerdown', down));
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientX: fromRight ? 480 : 520 })
		);
		expect([left.endTime, right.startTime]).toEqual(fromRight ? [2000, 2300] : [2200, 2500]);
		document.dispatchEvent(
			new PointerEvent('pointermove', { ...down, clientX: fromRight ? 400 : 600 })
		);
		await expect.poll(() => right.startWordIndex).toBe(fromRight ? 1 : 3);
		document.dispatchEvent(new PointerEvent('pointerup', down));
		expect(left.alignmentMetadata?.words.length).toBe(fromRight ? 1 : 3);
		expect(right.alignmentMetadata?.words.length).toBe(fromRight ? 3 : 1);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect([track.clips[0].endTime, track.clips[1].startTime]).toEqual([2000, 2500]);
	}
);

it('imports a sparse SRT in the chosen language and keeps the flag after reopening', async () => {
	await page.viewport(1280, 800);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const track = project.content.timeline.getRecitationTrack();
	track.clips = [
		new SubtitleClip(0, 4000, 1, 1, 0, 1, 'A', [], false, false),
		new SubtitleClip(4000, 5000, 1, 1, 2, 3, 'B', [], false, true)
	];
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const filename = 'passage.srt';
	disk.set(filename, '1\n00:00:04,000 --> 00:00:05,000\nextrait');
	vi.mocked(open).mockResolvedValueOnce(filename);
	const previous = translationCatalog.availableTranslations;
	translationCatalog.availableTranslations = {
		French: translationCatalog.getTranslationMetadata('French'),
		English: translationCatalog.getTranslationMetadata('English')
	};
	try {
		const tools = render(TitleBarTools).container;
		tools.querySelector<HTMLButtonElement>('#tools-popover-button')!.click();
		await tick();
		const button = Array.from(
			tools.querySelectorAll<HTMLButtonElement>('#tools-popover button')
		).find((b) => b.textContent?.includes(get(LL).tools.importSrtTranslation()))!;
		button.click();
		await expect.poll(() => document.querySelector('.modal-wrapper .panel-select')).toBeTruthy();
		const language = document.querySelector<HTMLButtonElement>('.modal-wrapper .panel-select')!;
		expect(language.value).toBe('');
		await chooseOption(language, 'French');
		document.querySelector<HTMLButtonElement>('.modal-wrapper .btn-accent')!.click();
		await expect
			.poll(() => project.content.projectTranslation.addedTranslationEditions.at(-1)?.name)
			.toBe(filename);
		const reopened = decodeProject(encodeProject(project));
		globalState.currentProject = reopened;
		expect(reopened.content.projectTranslation.addedTranslationEditions.at(-1)?.language).toBe(
			'French'
		);
		const editor = render(ProjectEditor).container;
		editor.style.height = '760px';
		await tick();
		const lane = editor.querySelector('[data-lane="translation:passage.srt"]')!;
		expect(lane.querySelector('img')?.getAttribute('src')).toBe(
			translationCatalog.getTranslationMetadata('French').flag
		);
		expect(lane.querySelectorAll('[data-edit-clip]')).toHaveLength(1);
		const second = reopened.content.timeline.getRecitationTrack().clips[1] as SubtitleClip;
		const imported = second.translations[filename];
		expect(imported.text).toBe('extrait');
		expect(lane.querySelector('[data-edit-clip]')?.textContent).toBe(
			imported.getText(filename, second)
		);
	} finally {
		translationCatalog.availableTranslations = previous;
	}
});

it.each(['direct', 'words', 'cursor', 'keep', 'touch'])(
	'splits the clicked caption from the %s menu action',
	async (mode) => {
		const touch = mode === 'touch';
		await page.viewport(touch ? 390 : 1440, 900);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		globalState.settings!.shortcuts.SUBTITLES_EDITOR.SPLIT_SUBTITLE.keys = ['j'];
		const track = project.content.timeline.getRecitationTrack();
		const text = (track.clips[0] as SubtitleClip).text;
		const count = track.clips.length;
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		const selector = '[data-timeline-selectable-clip][data-subtitle-id]';
		await expect.poll(() => container.querySelector(selector)).toBeTruthy();
		project.projectEditorState.timeline.cursorPosition = 1250;
		const nearRight = mode === 'keep';
		container.querySelector(selector)!.dispatchEvent(
			new MouseEvent('contextmenu', {
				bubbles: true,
				cancelable: true,
				button: 2,
				clientX: nearRight ? 1430 : 90,
				clientY: 680
			})
		);
		await tick();
		const parent = document.querySelector<HTMLButtonElement>(
			'[role=menuitem][aria-haspopup=menu]'
		)!;
		expect(parent.textContent).toContain('Split subtitle');
		const menu = parent.closest('ul')!;
		if (mode === 'direct') await userEvent.click(parent);
		else {
			if (touch) await userEvent.click(parent.nextElementSibling as HTMLElement);
			else await userEvent.hover(parent);
			await expect.poll(() => menu.querySelector('ul')).toBeTruthy();
			const panel = menu.querySelector('ul')!;
			const items = panel.querySelectorAll<HTMLButtonElement>('[role=menuitem]');
			expect(items[0].textContent).toContain('Split by words');
			expect(items[1].textContent).toContain('Split by words at cursor');
			expect(items[2].textContent).toContain('Split and keep text');
			expect(getComputedStyle(parent).borderTopRightRadius).toBe('0px');
			expect(getComputedStyle(parent.nextElementSibling!).borderTopLeftRadius).toBe('0px');
			if (touch) expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(390);
			else {
				expect(items[0].querySelector('kbd')?.textContent).toBe('J');
				expect(items[1].querySelector('kbd')).toBeNull();
				expect(items[2].querySelector('kbd')?.textContent).toBe('Ctrl+D');
				const rect = panel.getBoundingClientRect();
				const root = menu.getBoundingClientRect();
				if (nearRight) expect(rect.right).toBeLessThanOrEqual(root.left + 2);
				else expect(rect.left).toBeGreaterThanOrEqual(root.right - 2);
			}
			if (nearRight) {
				parent.focus();
				await userEvent.keyboard('{ArrowRight}');
				expect(document.activeElement).toBe(items[0]);
				await userEvent.keyboard('{ArrowDown}');
				expect(document.activeElement).toBe(items[1]);
				await userEvent.keyboard('{ArrowDown}');
				expect(document.activeElement).toBe(items[2]);
				await userEvent.keyboard('{Enter}');
			} else await userEvent.click(items[touch ? 2 : mode === 'cursor' ? 1 : 0]);
		}
		await expect.poll(() => track.clips.length).toBe(count + 1);
		expect(menu.isConnected).toBe(false);
		if (nearRight || touch) {
			expect(track.clips[0]).toMatchObject({ text, endTime: 1250 });
			expect(track.clips[1]).toMatchObject({ text, startTime: 1250 });
		} else {
			if (mode === 'cursor') expect(track.clips[0].endTime).toBe(1250);
			else expect(track.clips[0].endTime).not.toBe(1250);
			expect((track.clips[0] as SubtitleClip).text).not.toBe(text);
		}
	}
);

it('keeps the complete recitation text on both sides of Ctrl+D', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
	const track = project.content.timeline.getRecitationTrack();
	const text = (track.clips[0] as SubtitleClip).text;
	const count = track.clips.length;
	const { container } = render(ProjectEditor);
	await expect.poll(() => container.querySelector('.word-button')).toBeTruthy();
	project.projectEditorState.timeline.cursorPosition = 1250;
	await userEvent.keyboard('{Control>}d{/Control}');
	await expect.poll(() => track.clips.length).toBe(count + 1);
	expect(track.clips[0]).toMatchObject({ text, endTime: 1250 });
	expect(track.clips[1]).toMatchObject({ text, startTime: 1250 });
});

it('keeps editor shortcuts active across timeline focus changes and leaves text fields alone', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	const track = project.content.timeline.getRecitationTrack();
	track.clips = [];
	project.content.projectTranslation.addedTranslationEditions = [];
	globalState.getSubtitlesEditorState.selectedSurah = 1;
	globalState.getSubtitlesEditorState.selectedVerse = 1;
	globalState.getSubtitlesEditorState.startWordIndex =
		globalState.getSubtitlesEditorState.endWordIndex = 0;
	const { container } = render(ProjectEditor);
	container.style.height = '860px';
	await expect.poll(() => container.querySelector('.word-button')).toBeTruthy();
	expect(container.querySelector('.welcome')).toBeTruthy();
	const snap = container.querySelector<HTMLButtonElement>('.timeline-toolbar [aria-pressed]')!;
	const pressed = snap.ariaPressed;
	const markers = project.content.timeline.markers;
	markers.push({ time: 250, name: 'Manual' });
	state.timeline.cursorPosition = 0;
	snap.focus();
	await userEvent.keyboard('{ArrowRight}');
	expect(state.timeline.cursorPosition).toBe(2000);
	await userEvent.keyboard('{ArrowLeft}');
	expect(state.timeline.cursorPosition).toBe(0);
	await userEvent.keyboard('s');
	expect(container.querySelector('.subtitle-start')).toBeTruthy();
	expect(container.querySelector('.welcome')).toBeNull();
	snap.focus();
	await userEvent.keyboard('{ArrowUp}');
	await expect.poll(() => state.subtitlesEditor.endWordIndex).toBe(1);
	await userEvent.keyboard('{ArrowDown}');
	await expect.poll(() => state.subtitlesEditor.endWordIndex).toBe(0);
	const space = new KeyboardEvent('keydown', {
		key: ' ',
		code: 'Space',
		bubbles: true,
		cancelable: true
	});
	snap.dispatchEvent(space);
	expect(space.defaultPrevented).toBe(true);
	await userEvent.keyboard('{Escape}');
	expect(state.subtitlesEditor.markedSubtitleStart).toBeNull();
	expect(container.querySelector('.subtitle-start')).toBeTruthy();
	state.timeline.cursorPosition = 250;
	await userEvent.keyboard('s');
	const start = container.querySelector<HTMLButtonElement>('.timeline-marker.subtitle-start')!;
	const manual = container.querySelector<HTMLButtonElement>('.timeline-marker[title="Manual"]')!;
	expect(start.title).toBe('Start of next subtitle');
	expect(start.offsetLeft).toBe(manual.offsetLeft);
	expect(start.offsetTop).toBe(manual.offsetTop);
	expect(getComputedStyle(start).backgroundColor).not.toBe(
		getComputedStyle(manual).backgroundColor
	);
	state.timeline.cursorPosition = 1000;
	await userEvent.hover(start);
	expect(start.matches(':hover')).toBe(true);
	state.timeline.zoom = 100;
	await tick();
	const pointer = { bubbles: true, isPrimary: true, pointerId: 7, clientX: 400 };
	start.dispatchEvent(new PointerEvent('pointerdown', pointer));
	start.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 450 }));
	expect(state.subtitlesEditor.markedSubtitleStart).toBe(750);
	start.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 425 }));
	start.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientX: 425 }));
	expect(state.subtitlesEditor.markedSubtitleStart).toBe(500);
	expect(state.timeline.cursorPosition).toBe(1000);
	expect(markers[0].time).toBe(250);
	await userEvent.keyboard('{Control>}z{/Control}');
	expect(state.subtitlesEditor.markedSubtitleStart).toBe(250);
	await userEvent.keyboard('{Control>}y{/Control}');
	expect(state.subtitlesEditor.markedSubtitleStart).toBe(500);
	await userEvent.keyboard('{Enter}');
	await expect.poll(() => track.clips.length).toBe(1);
	expect(track.clips[0].startTime).toBe(500);
	await expect.poll(() => start.offsetLeft).toBeGreaterThan(manual.offsetLeft);
	state.timeline.cursorPosition = 1500;
	await userEvent.click(start);
	expect(state.timeline.cursorPosition).toBe(track.clips[0].endTime);
	expect(manual.isConnected).toBe(true);
	expect(snap.ariaPressed).toBe(pressed);
	state.timeline.cursorPosition = 2000;
	const field = document.createElement('textarea');
	container.append(field);
	field.focus();
	await userEvent.keyboard('{Enter}');
	expect(field.value).toBe('\n');
	expect(track.clips).toHaveLength(1);
	const settings = globalState.settings!.clone();
	settings.shortcuts.SUBTITLES_EDITOR.ADD_SUBTITLE.keys = ['j'];
	globalState.settings = settings;
	await tick();
	container.querySelector<HTMLButtonElement>('.word-button')!.focus();
	await userEvent.keyboard('j');
	await expect.poll(() => track.clips.length).toBe(2);
	expect(track.clips[1].startTime).toBe(track.clips[0].endTime);
	await expect.poll(() => state.subtitlesEditor.markedSubtitleStart).toBe(2000);
	state.timeline.cursorPosition = 750;
	await userEvent.keyboard('s');
	await expect.poll(() => state.subtitlesEditor.markedSubtitleStart).toBe(750);
	expect(start.classList.contains('overwrite')).toBe(true);
	expect(container.querySelector('.hint.warning')?.textContent).toContain('an existing subtitle');
	state.timeline.cursorPosition = 1500;
	await tick();
	expect(container.querySelector('.hint.warning')?.textContent).toContain('2 existing subtitles');
	start.dispatchEvent(new PointerEvent('pointerdown', pointer));
	start.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 425 }));
	start.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientX: 425 }));
	await tick();
	expect(state.subtitlesEditor.markedSubtitleStart).toBe(1000);
	expect(container.querySelector('.hint.warning')?.textContent).toContain('an existing subtitle');
	state.timeline.cursorPosition = 2000;
	await userEvent.keyboard('s');
	await tick();
	expect(start.classList.contains('overwrite')).toBe(false);
	expect(container.querySelector('.hint.warning')).toBeNull();
	const caption = container.querySelector<HTMLElement>(
		'[data-timeline-selectable-clip][data-subtitle-id]'
	)!;
	await userEvent.click(caption);
	expect(state.subtitlesEditor.editSubtitle?.id).toBe(Number(caption.dataset.subtitleId));
	expect(caption.hasAttribute('data-active-item')).toBe(true);
	await userEvent.click(caption);
	expect(state.subtitlesEditor.editSubtitle).toBeNull();
	expect(caption.hasAttribute('data-active-item')).toBe(false);
	expect(caption.classList.contains('active')).toBe(false);
	state.currentTab = ProjectEditorTabs.VideoEditor;
	await tick();
	expect(container.querySelector('.subtitle-start')).toBeNull();
	const header = container.querySelector<HTMLButtonElement>(
		'[data-kind="Subtitle"] .track-left-part .title'
	)!;
	const clip = container.querySelector<HTMLElement>('[data-subtitle-id]')!;
	await userEvent.click(header);
	header.blur();
	state.timeline.cursorPosition = 1500;
	await userEvent.keyboard('{ArrowUp}');
	expect(state.timeline.cursorPosition).toBe(1500);
	await userEvent.click(clip);
	header.focus();
	await userEvent.keyboard('{Control>}c{/Control}');
	state.timeline.cursorPosition = 3000;
	await userEvent.keyboard('{Control>}v{/Control}');
	await expect.poll(() => track.clips.length).toBe(3);
	expect(track.clips.at(-1)?.startTime).toBe(3000);
});

it('keeps review alerts through seeking, marking, filtering and reopening a recitation', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	const track = globalState.getRecitationTrack;
	const clip = track.getCurrentClip(1410) as SubtitleClip;
	clip.needsCoverageReview = true;
	clip.hasBeenVerified = false;
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await expect.poll(() => container.querySelector('.word-button')).toBeTruthy();
	const entry = container.querySelector<HTMLButtonElement>(
		'.caption-list [data-subtitle-id="' + clip.id + '"]'
	)!;
	entry.click();
	await tick();
	state.timeline.cursorPosition = 1410;
	await tick();
	expect(clip.hasBeenVerified).toBe(false);
	container.querySelector<HTMLButtonElement>('.inspector button[title="Mark subtitle"]')!.click();
	await tick();
	expect(clip.bookmarked).toBe(true);
	container.querySelector<HTMLButtonElement>('.filters button:last-child')!.click();
	await tick();
	expect(container.querySelectorAll('.entry')).toHaveLength(1);
	const copy = decodeProject(encodeProject(project))
		.content.timeline.getRecitationTrack()
		.getClipById(clip.id);
	expect(copy).toMatchObject({
		bookmarked: true,
		needsCoverageReview: true,
		hasBeenVerified: false
	});
	container.querySelector<HTMLButtonElement>('.commit .primary')!.click();
	await tick();
	await tick();
	expect(clip.hasBeenVerified).toBe(true);
	expect(getProjectSession(project).history.undo()).toBe(true);
	expect(clip.hasBeenVerified).toBe(false);
});
it('keeps one mobile navigation and switches between the preview, words and tool sheets', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await expect.poll(() => container.querySelector('.word-button')).toBeTruthy();
	// Les libellés traduits ne doivent pas repousser les commandes du montage hors écran.
	await page.viewport(360, 720);
	try {
		for (const language of ['fr', 'id', 'ar', 'en'] as const) {
			loadLocale(language);
			setLocale(language);
			document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
			await tick();
			const bar = container.querySelector<HTMLElement>('.commit')!;
			const [start, inspector, tools, add] = Array.from(
				bar.querySelectorAll(':scope > button'),
				(button) => button.getBoundingClientRect()
			);
			const bounds = bar.getBoundingClientRect();
			const rtl = language === 'ar';
			expect(start.width).toBeCloseTo(add.width, 0);
			expect(
				((rtl ? tools.left : inspector.left) + (rtl ? inspector.right : tools.right)) / 2
			).toBeCloseTo(bounds.left + bounds.width / 2, 0);
			expect((rtl ? add : start).left - bounds.left).toBeLessThan(10);
			expect(bounds.right - (rtl ? start : add).right).toBeLessThan(10);
			const icons = container.querySelectorAll<SVGElement>('.commit > button > svg');
			expect(icons).toHaveLength(4);
			for (const icon of icons) expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
			for (const row of container.querySelectorAll(
				'.commit,.range,.transport,.subtitles-workspace header'
			)) {
				expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
			}
		}
	} finally {
		setLocale('en');
		document.documentElement.removeAttribute('dir');
	}
	await page.viewport(390, 844);
	const player = container.querySelector('.native');
	const preview = container.querySelector<HTMLButtonElement>(
		'.transport button[aria-label="Video preview" i]'
	)!;
	preview.click();
	await tick();
	expect(container.querySelector('.right.resting')).toBeNull();
	expect(container.querySelector('.native')).toBe(player);
	preview.click();
	await tick();
	expect(container.querySelector('.right.resting')).toBeTruthy();
	expect(container.querySelectorAll('.timeline-toolbar')).toHaveLength(1);
	const actions = container.querySelectorAll<HTMLButtonElement>('.commit > button');
	expect(actions[1].textContent?.trim()).toBe('Inspector');
	expect(actions[2].textContent?.trim()).toBe('Tools');
	expect(actions[3].classList.contains('primary')).toBe(true);
	for (const button of [
		actions[2],
		actions[1],
		...container.querySelectorAll<HTMLButtonElement>('.launcher')
	]) {
		button.click();
		await tick();
		const drawer = container.querySelector<HTMLElement>('.drawer')!;
		if (button === actions[2] || button === actions[1])
			expect(drawer.querySelector('nav .chosen')?.textContent?.trim()).toBe(
				button.textContent?.trim()
			);
		expect(drawer.querySelector('.handle')?.clientHeight).toBeGreaterThan(0);
		expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.clientWidth);
		drawer.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
		await tick();
		expect(container.querySelector('.drawer')).toBeNull();
	}
});

it('only exposes manual background ranges in Custom Timing on mobile', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.stylesEditor.effectCategory = 'background';
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	styles.setStyle('background-enable', true);
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-family="background"]');
	const timing = container.querySelector<HTMLButtonElement>(
		'[data-effect-property="background-timing"] .panel-select'
	)!;
	expect((await openOptions(timing)).map((option) => option.textContent?.trim())).toEqual([
		'Follow Subtitles',
		'Always Visible',
		'Custom Timing'
	]);
	timing.click();
	await tick();
	expect(timing.value).toBe('follow-subtitles');
	for (const mode of ['custom-timing', 'always-visible', 'follow-subtitles']) {
		await chooseOption(
			timing,
			['follow-subtitles', 'always-visible', 'custom-timing'].indexOf(mode)
		);
		expect(styles.getEffectiveValue('background-timing')).toBe(mode);
		expect(!!container.querySelector('[data-effect-property="time-ranges"]')).toBe(
			mode === 'custom-timing'
		);
	}
	getProjectSession(project).history.undo();
	await tick();
	expect(timing.value).toBe('always-visible');
});

it('shares desktop hover between style choices and animations without editing the project', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	state.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	state.stylesEditor.effectCategory = 'background';
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	await pressPanel(container, '[data-family="background"]');
	const enabled = project.content.videoStyle
		.getStylesOfTarget('arabic')
		.findStyle('background-enable')!;
	const before = getProjectSession(project).history.mutation;
	const preset = container.querySelector<HTMLButtonElement>('.library .cards .card')!;
	const custom = container.querySelector<HTMLButtonElement>('.library .card.custom')!;
	await userEvent.hover(preset);
	await expect.poll(() => effectPreview.value?.(enabled)).toBe(true);
	await userEvent.hover(custom);
	await expect.poll(() => effectPreview.value?.(enabled)).toBe(true);
	preset.dispatchEvent(new FocusEvent('blur'));
	expect(effectPreview.value?.(enabled)).toBe(true);
	await pressPanel(container, '.library button[aria-label="Preview on hover"]');
	expect(effectPreview.value).toBeUndefined();

	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	const eye = container.querySelector<HTMLButtonElement>(
		'.library header button[aria-label="Preview on hover"]'
	)!;
	expect(eye.ariaPressed).toBe('false');
	await userEvent.hover(container.querySelector<HTMLButtonElement>('.library .sample:not(.none)')!);
	await new Promise((resolve) => setTimeout(resolve, 180));
	expect(effectPreview.value).toBeUndefined();
	expect(getProjectSession(project).history.mutation).toBe(before);
});

it('previews mobile cards only while held and consumes the release click', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	state.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	state.stylesEditor.effectCategory = 'background';
	const { container } = render(ProjectEditor);
	await tick();
	await pressPanel(container, '[data-family="background"]');
	const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 5 };
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const color = styles.findStyle('background-color')!;
	const initial = color.value;
	const card = container.querySelector<HTMLButtonElement>('.library .relative button.card')!;
	card.dispatchEvent(new PointerEvent('pointerdown', touch));
	await expect.poll(() => effectPreview.value?.(color)).toBe('#0d1728');
	expect(color.value).toBe(initial);
	card.dispatchEvent(new PointerEvent('pointerup', touch));
	card.dispatchEvent(new PointerEvent('click', { ...touch, detail: 1 }));
	expect(effectPreview.value).toBeUndefined();
	expect(color.value).toBe(initial);
	expect(getProjectSession(project).history.canUndo).toBe(false);

	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	await pressPanel(container, '[data-studio="0"]');
	const animation = container.querySelectorAll<HTMLButtonElement>('.library button.sample')[1];
	animation.dispatchEvent(new PointerEvent('pointerdown', touch));
	await expect.poll(() => effectPreview.value?.(styles.findStyle('animation-0')!)).toBeTruthy();
	animation.dispatchEvent(new PointerEvent('pointercancel', touch));
	expect(effectPreview.value).toBeUndefined();
	expect(state.timeline.cursorPosition).toBe(1410);
	expect(getProjectSession(project).history.canUndo).toBe(false);
	animation.dispatchEvent(new PointerEvent('pointerdown', touch));
	animation.dispatchEvent(new PointerEvent('pointerup', touch));
	animation.click();
	expect(getAnimation(animationScope(project, 'arabic'), 0)).toBeTruthy();
});

it.each([
	ProjectEditorTabs.Style,
	ProjectEditorTabs.Animations,
	ProjectEditorTabs.VideoEditor,
	ProjectEditorTabs.SubtitlesEditor
])('selects multiple subtitles after a stationary touch hold in %s', async (tab) => {
	const root = await openPanelFixture(tab);
	// Le montage vidéo en portrait réserve ses pistes aux médias.
	if (tab === ProjectEditorTabs.VideoEditor) await page.viewport(844, 390);
	await expect.poll(() => root.querySelectorAll('[data-subtitle-id]').length).toBeGreaterThan(1);
	const [first, second] = root.querySelectorAll<HTMLElement>('[data-subtitle-id]');
	const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7, detail: 1 };
	first.dispatchEvent(new PointerEvent('pointerdown', touch));
	await expect.poll(() => first.hasAttribute('data-held-clip')).toBe(true);
	first.dispatchEvent(new PointerEvent('pointerup', touch));
	first.dispatchEvent(new PointerEvent('click', touch));
	await tick();
	expect(selectedClipIds()).toEqual([Number(first.dataset.subtitleId)]);
	for (const [clip, expected] of [
		[second, [first, second]],
		[first, [second]],
		[second, []]
	] as const) {
		clip.dispatchEvent(new PointerEvent('pointerdown', touch));
		clip.dispatchEvent(new PointerEvent('pointerup', touch));
		clip.dispatchEvent(new PointerEvent('click', touch));
		await tick();
		expect(selectedClipIds()).toEqual(expected.map((item) => Number(item.dataset.subtitleId)));
	}
});

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'targets the entire tapped track in mobile %s',
	async (tab) => {
		const root = await openPanelFixture(tab);
		const project = globalState.currentProject!;
		const track = project.content.timeline.getSubtitleTrack();
		const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
		const translation = '[data-lane="translation:' + edition + '"] .track-left-part .title';
		const source = '[data-kind="Subtitle"] .track-left-part .title';
		selectTimelineClip(track, track.clips[0].id);
		await tick();
		await pressPanel(root, translation);
		expect(textSelection(project).layer).toBe(edition);
		expect(selectedClipIds()).toEqual([]);
		expect(root.querySelector('[data-target="translation"]')?.ariaPressed).toBe('true');
		expect(root.querySelector('.studio-scope strong')).toBeNull();
		selectTimelineClip(track, track.clips[0].id, false, false, edition);
		await tick();
		await pressPanel(root, translation);
		expect(textClipIds(project, edition)).toEqual([]);
		expect(textSelection(project).layer).toBe(edition);
		await pressPanel(root, '[data-kind="Video"] .track-left-part .title');
		expect(root.querySelector('[data-target="global"]')?.ariaPressed).toBe('true');
		await pressPanel(root, source);
		expect(root.querySelector('[data-target="arabic"]')?.ariaPressed).toBe('true');
		expect(textSelection(project).layer).toBe('arabic');
		expect(textClipIds(project, 'arabic')).toEqual([]);
		expect(document.querySelector('.context-menu')).toBeNull();
	}
);

it.each([
	ProjectEditorTabs.Style,
	ProjectEditorTabs.Animations,
	ProjectEditorTabs.SubtitlesEditor,
	ProjectEditorTabs.VideoEditor
])('opens the mobile track menu only on hold in %s', async (tab) => {
	const root = await openPanelFixture(tab);
	const header = root.querySelector<HTMLButtonElement>('.track-left-part .title')!;
	await userEvent.click(header);
	expect(document.querySelector('.context-menu')).toBeNull();
	expect(getComputedStyle(header.closest('.track-left-part')!).boxShadow).toBe('none');
	const project = globalState.currentProject!;
	const track = project.content.timeline.getSubtitleTrack();
	if (tab === ProjectEditorTabs.Style || tab === ProjectEditorTabs.Animations) {
		selectTimelineClip(track, track.clips[0].id);
		await tick();
	}
	const before = selectedClipIds();
	// Laisser Chromium produire (ou annuler) le clic de compatibilité après le maintien.
	const box = header.getBoundingClientRect();
	const frame = window.frameElement?.getBoundingClientRect();
	const zoom = frame ? frame.width / innerWidth : 1;
	const session = cdp();
	await session.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [
			{
				x: (frame?.x ?? 0) + (box.x + box.width / 2) * zoom,
				y: (frame?.y ?? 0) + (box.y + box.height / 2) * zoom
			}
		]
	});
	try {
		await expect
			.poll(() => document.querySelector('.context-menu')?.textContent)
			.toContain('Rename track');
	} finally {
		await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	}
	await new Promise(requestAnimationFrame);
	expect(selectedClipIds()).toEqual(before);
	expect(document.querySelector('.context-menu')).toBeTruthy();
	await userEvent.keyboard('{Escape}');
	await userEvent.click(header);
	expect(document.querySelector('.context-menu')).toBeNull();
});

it('keeps the tapped translation local across mobile Style and Animations', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style);
	const project = globalState.currentProject!;
	await expect.poll(() => root.querySelector('[data-edition][data-edit-clip]')).toBeTruthy();
	const translation = root.querySelector<HTMLElement>('[data-edition][data-edit-clip]')!;
	const edition = translation.dataset.edition!;
	const id = Number(translation.dataset.editClip);
	const selected = project.content.timeline.getSubtitleTrack().getClipById(id);
	project.projectEditorState.timeline.cursorPosition = selected.endTime;
	const other = project.content.timeline.getSubtitleTrack().clips.find((item) => item.id !== id)!;
	const styles = project.content.videoStyle.getStylesOfTarget(edition);
	const arabic = project.content.videoStyle.getStylesOfTarget('arabic');
	const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7, detail: 1 };
	translation.dispatchEvent(new PointerEvent('click', touch));
	await tick();
	expect(textClipIds(project, edition)).toEqual([id]);
	expect(textClipIds(project, 'arabic')).toEqual([]);
	expect(translation.classList.contains('active')).toBe(true);
	expect(project.projectEditorState.timeline.cursorPosition).toBeGreaterThan(selected.startTime);
	expect(project.projectEditorState.timeline.cursorPosition).toBeLessThan(selected.endTime);
	await pressPanel(root, '[data-studio="essentials"]');
	const size = root.querySelector<HTMLInputElement>(
		'.settings [data-style="font-size"] input[type="range"]'
	)!;
	size.value = '77';
	size.dispatchEvent(new Event('input', { bubbles: true }));
	size.dispatchEvent(new Event('change', { bubbles: true }));
	await tick();
	expect(Number(styles.getEffectiveValue('font-size', id))).toBe(77);
	expect(Number(styles.getEffectiveValue('font-size'))).not.toBe(77);
	expect(Number(styles.getEffectiveValue('font-size', other.id))).not.toBe(77);
	expect(Number(arabic.getEffectiveValue('font-size', id))).not.toBe(77);
	await pressPanel(root, '[data-tab][title="Animations"]');
	expect(animationScope(project, edition).clips).toEqual([id]);
	await pressPanel(root, '[data-studio="0"]');
	if (root.querySelector('[data-gallery]')) await pressPanel(root, '[data-gallery]');
	await pressPanel(root, '.library [data-animation="0-6"]');
	expect(getAnimation(animationScope(project, edition), 0)?.variant).toBe(6);
	expect(styles.getEffectiveValue('animation-0', id)).not.toEqual(
		styles.getEffectiveValue('animation-0')
	);
	expect(styles.getEffectiveValue('animation-0', other.id)).toEqual(
		styles.getEffectiveValue('animation-0')
	);
	expect(arabic.getEffectiveValue('animation-0', id)).toEqual(
		arabic.getEffectiveValue('animation-0')
	);
	for (const tab of ['Style', 'Style', 'Animations']) {
		await pressPanel(root, '[data-tab][title="' + tab + '"]');
		expect(root.querySelector('.catalogue .items')).toBeTruthy();
		expect(textClipIds(project, edition)).toEqual([id]);
	}
	root
		.querySelector<HTMLElement>('[data-subtitle-id="' + id + '"]')!
		.dispatchEvent(new PointerEvent('click', touch));
	await tick();
	expect(textClipIds(project, 'arabic')).toEqual([id]);
	expect(textClipIds(project, edition)).toEqual([]);
	selectPreviewLayer(project, edition, (selected.startTime + selected.endTime) / 2);
	await tick();
	expect(textClipIds(project, edition)).toEqual([id]);
	expect(textClipIds(project, 'arabic')).toEqual([]);
});

it('keeps a speech clip selected in both mobile studios on a small screen', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, true, 320);
	const project = globalState.currentProject!;
	const clip = new SpeechClip(0, 2000, 'First');
	globalState.getSpeechTrack.clips = [clip, new SpeechClip(2000, 4000, 'Second')];
	await page.viewport(320, 640);
	await expect.poll(() => root.querySelector('[data-edit-clip="' + clip.id + '"]')).toBeTruthy();
	root
		.querySelector<HTMLElement>('[data-edit-clip="' + clip.id + '"]')!
		.dispatchEvent(
			new PointerEvent('click', { bubbles: true, pointerType: 'touch', isPrimary: true, detail: 1 })
		);
	await tick();
	for (const tab of ['Animations', 'Style']) {
		await pressPanel(root, '[data-tab][title="' + tab + '"]');
		expect(textClipIds(project, 'arabic')).toEqual([clip.id]);
		const bar = root.querySelector('nav.timeline-toolbar.mobile')!;
		expect(bar.querySelector('[data-command="DELETE_SELECTION"]')).toBeTruthy();
		expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
		expect(root.querySelector('.settings')!.getBoundingClientRect().height).toBeGreaterThan(150);
	}
});

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'hides mobile targets on scroll down and restores them on scroll up in %s',
	async (tab) => {
		const root = await openPanelFixture(tab);
		await page.viewport(360, 680);
		const items = root.querySelector<HTMLElement>('.catalogue .items')!;
		const targets = items.querySelector('.targets')!;
		const search = root.querySelector('.catalogue input')!;
		await expect.poll(() => items.scrollHeight - items.clientHeight).toBeGreaterThan(100);
		await new Promise(requestAnimationFrame);
		const top = search.getBoundingClientRect().top;
		const start = items.getBoundingClientRect().top;
		items.scrollTop = 100;
		await expect.poll(() => targets.getBoundingClientRect().bottom).toBeLessThanOrEqual(start + 1);
		expect(search.getBoundingClientRect().top).toBeCloseTo(top);
		items.scrollTop = 80;
		await expect.poll(() => targets.getBoundingClientRect().top).toBeCloseTo(start, 0);
		expect(items.scrollTop).toBeGreaterThan(targets.getBoundingClientRect().height);
		expect(search.getBoundingClientRect().top).toBeCloseTo(top);
	}
);

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'keeps one toolbar below the mobile preview while browsing %s',
	async (tab) => {
		const root = await openPanelFixture(tab);
		await new Promise(requestAnimationFrame);
		await new Promise(requestAnimationFrame);
		const style = tab === ProjectEditorTabs.Style;
		const search = root.querySelector<HTMLInputElement>('.catalogue input[type=search]')!;
		const top = search.getBoundingClientRect().top;
		await pressPanel(root, style ? '[data-studio="essentials"]' : '[data-studio="0"]');
		await new Promise(requestAnimationFrame);
		expect(root.querySelector('.studio-title')).toBeTruthy();
		expect(root.querySelectorAll('.panel-start input[type=search]')).toHaveLength(1);
		expect(root.querySelector('.catalogue input')).toBe(search);
		expect(search.getBoundingClientRect().top).toBeCloseTo(top);
		expect(top).toBeGreaterThan(
			root.querySelector('.preview-area')!.getBoundingClientRect().bottom
		);
		expect(root.querySelector('.style-tools .modes')).toBeNull();
		const timeline = root.querySelector('.timeline-area')!.getBoundingClientRect();
		expect(timeline.top).toBeGreaterThan(
			root.querySelector('.preview-area')!.getBoundingClientRect().bottom
		);
		expect(timeline.bottom).toBeLessThan(top);
		expect(timeline.height).toBeGreaterThan(130);
		expect(root.querySelector('[data-testid="style-timeline-resizer"]')).toBeTruthy();
		expect(root.querySelector('.catalogue .layers')).toBeTruthy();
		const styles = globalState.getStylesState;
		await userEvent.fill(search, 'fade');
		expect(style ? styles.searchQuery : animationFilters(globalState.currentProject!).query).toBe(
			'fade'
		);
		await userEvent.fill(search, '');
		await pressPanel(root, '.catalogue .presets');
		expect(root.querySelector('.catalogue .presets')?.ariaPressed).toBe('true');
		await new Promise(requestAnimationFrame);
		expect(search.getBoundingClientRect().top).toBeCloseTo(top);
		await page.viewport(360, 780);
		await new Promise(requestAnimationFrame);
		const toolbar = root.querySelector('.catalogue header')!;
		expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
		expect(search.getBoundingClientRect().width).toBeGreaterThan(50);
	}
);

it.each([ProjectEditorTabs.Style, ProjectEditorTabs.Animations])(
	'shows mobile scope and clears local targeting in %s',
	async (tab) => {
		const root = await openPanelFixture(tab);
		const project = globalState.currentProject!;
		const track = project.content.timeline.getSubtitleTrack();
		selectTimelineClip(track, null);
		const bar = root.querySelector<HTMLElement>('nav.timeline-toolbar.mobile')!;
		const toolbar = root.querySelector<HTMLElement>('.catalogue header')!;
		const width = toolbar.querySelector('input')!.getBoundingClientRect().width;
		await pressPanel(
			root,
			tab === ProjectEditorTabs.Style ? '[data-studio="layout"]' : '[data-studio="11"]'
		);
		await pressPanel(toolbar, '.layers');
		expect(project.projectEditorState.videoPreview.showLayers).toBe(true);
		expect(toolbar.querySelector('.mode[aria-label="Back"]')).toBeTruthy();
		expect(toolbar.querySelector('input')!.getBoundingClientRect().width).toBeCloseTo(width);
		expect(bar.querySelector('.studio-scope strong')).toBeNull();
		selectTimelineClip(track, track.clips[0].id);
		await tick();
		expect(project.projectEditorState.videoPreview.showLayers).toBe(false);
		expect(bar.querySelector('.studio-scope')?.textContent).toContain('Selected Clips (1)');
		expect(textClipIds(project, 'arabic')).toEqual([track.clips[0].id]);
		expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
		expect(root.querySelector('.catalogue .items')).toBeTruthy();
		expect(root.querySelector('.catalogue [data-studio][aria-pressed=true]')).toBeNull();
		await pressPanel(root, '[data-family="background"]');
		expect(root.querySelector('.catalogue .items')).toBeNull();
		await pressPanel(root, '[data-tab][aria-current=page]');
		expect(root.querySelector('.catalogue .items')).toBeTruthy();
		expect(root.querySelector('.catalogue [data-family][aria-pressed=true]')).toBeNull();
		expect(textClipIds(project, 'arabic')).toEqual([track.clips[0].id]);
		await pressPanel(bar, '[aria-label="Clear selection" i]');
		expect(textClipIds(project, 'arabic')).toEqual([]);
		expect(bar.querySelector('.studio-scope strong')).toBeNull();
	}
);

it('keeps mobile style and animation libraries reachable across selection and rotation', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	expect(container.querySelector('.settings .inspector-tabs')).toBeNull();
	await pressPanel(container, '[data-target="global"]');
	expect(container.querySelectorAll('.catalogue [data-family]:disabled')).toHaveLength(0);
	expect(container.querySelector<HTMLButtonElement>('[data-studio="essentials"]')!.disabled).toBe(
		false
	);
	await pressPanel(container, '[data-studio="video"]');
	expect(container.querySelector('[data-category="general"]')).toBeTruthy();
	await pressPanel(container, '.catalogue .mode.layers');
	expect(container.querySelector('.settings .layers')).toBeTruthy();
	await pressPanel(container, '.catalogue .mode[aria-label="Back"]');
	await pressPanel(container, '[data-target="arabic"]');
	for (const id of ['layout', 'quran', 'essentials']) {
		await pressPanel(container, '[data-studio="' + id + '"]');
		expect(container.querySelector('#style-panel-' + id)).toBeTruthy();
		await pressPanel(container, '.studio-title .back');
	}
	expect(container.querySelectorAll('.catalogue [data-family]')).toHaveLength(9);
	expect(container.querySelector('.catalogue footer')).toBeNull();
	expect(container.querySelector('.catalogue .items h3:last-of-type')?.textContent).toBe('Presets');
	expect(
		container.querySelector('.catalogue .items > [data-studio="presets"]:last-child')
	).toBeTruthy();
	await pressPanel(container, '[data-target="translation"]');
	expect(state.stylesEditor.getCurrentSelection()).toBe(
		project.content.videoStyle.styles[2].target
	);
	container.querySelector<HTMLButtonElement>('[data-family="word-by-word-highlight"]')!.click();
	await tick();
	expect(container.querySelector('[data-word-list]')).toBeNull();
	await pressPanel(container, '[data-word-tools] button[aria-label="List"]');
	expect(container.querySelector('[data-word-list] [data-word]')).toBeTruthy();
	expect(container.querySelector('.library [data-word-inspector]')).toBeTruthy();
	expect(state.stylesEditor.wordList).toBe(false);
	await pressPanel(container, '.studio-title .back');
	await tick();
	const timelineNav = container.querySelector<HTMLElement>('nav.timeline-toolbar.mobile')!;
	expect(getComputedStyle(timelineNav).overflowY).toBe('hidden');
	expect(timelineNav.scrollHeight).toBe(timelineNav.clientHeight);
	const eye = timelineNav.querySelector<HTMLButtonElement>('[aria-label="Display"]')!;
	eye.click();
	await tick();
	const options = document.querySelectorAll<HTMLInputElement>('.context-menu input[type=checkbox]');
	expect(Array.from(options, (option) => option.checked)).toEqual([false, true]);
	options[0].click();
	options[1].click();
	await tick();
	expect(Array.from(options, (option) => option.checked)).toEqual([true, false]);
	eye.click();
	await tick();
	expect(container.querySelector('[data-word-tools]')).toBeNull();
	await pressPanel(timelineNav, 'button[aria-label="Select all" i]');
	expect(globalState.selectedStyleSubtitles.length).toBeGreaterThan(0);
	expect(container.querySelector('.studio-scope strong')).toBeTruthy();
	await pressPanel(container, '[data-studio="elements"]');
	await tick();
	expect(container.querySelectorAll('.elements .pick')).toHaveLength(7);
	container.querySelector<HTMLButtonElement>('[data-category="reciter-name"] .pick')!.click();
	await tick();
	expect(state.stylesEditor.selectedSubtitles).toHaveLength(0);
	expect(container.querySelector('.settings-content [data-category="reciter-name"]')).toBeTruthy();
	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(container.querySelectorAll('.catalogue [data-family]')).toHaveLength(9);
	expect(container.querySelector('.catalogue footer')).toBeNull();
	expect(container.querySelector('.catalogue .items h3:last-of-type')?.textContent).toBe('Presets');
	await pressPanel(container, '.catalogue .items > [data-studio="-1"]:last-child');
	container.querySelector<HTMLButtonElement>('.mixes .sample')!.click();
	await tick();
	const dialog = container.querySelector<HTMLDialogElement>('dialog[open]')!;
	const preview = dialog.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
	await userEvent.click(preview);
	expect(preview.ariaPressed).toBe('true');
	expect(getComputedStyle(dialog).opacity).toBe('1');
	await userEvent.click(preview);
	expect(preview.ariaPressed).toBe('false');
	await page.viewport(844, 390);
	await expect.poll(() => container.querySelector('.style-editor.landscape')).toBeTruthy();
	const timeline = container.querySelector('.timeline-area')!.getBoundingClientRect();
	expect(timeline.top).toBeGreaterThanOrEqual(
		container.querySelector('.preview-area')!.getBoundingClientRect().bottom
	);
	expect(timeline.right).toBeLessThanOrEqual(
		container.querySelector('.settings')!.getBoundingClientRect().left
	);
	for (const section of container.querySelectorAll('.studio-scope, .library, .style-editor')) {
		expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth + 1);
	}
});

it('keeps the underline position automatic until a manual offset is selected', async () => {
	await prepareEditor();
	globalState.currentProject = decodeProject(JSON.parse(tutorial));
	const editor = wordEditor(globalState.currentProject);
	editor.brush = { ...editor.brush, underline: true };
	const { container } = render(WordInspector);
	const field = container.querySelector('.numeric')!;
	expect(field.querySelector('button')!.textContent?.trim()).toBe('Auto');
	await userEvent.click(field.querySelector('button')!);
	const offset = container.querySelector<HTMLInputElement>('.numeric input[type=number]')!;
	await userEvent.fill(offset, '0');
	expect(editor.brush.appearance?.offset).toBe(0);
	await userEvent.click(field.querySelector('button')!);
	expect(editor.brush.appearance?.offset).toBeUndefined();
	expect(field.querySelector('button')!.textContent?.trim()).toBe('Auto');
});

it('saves, reorders and deletes global word presets across projects', async () => {
	await prepareEditor();
	vi.mocked(Settings.save).mockRestore();
	vi.spyOn(ModalManager, 'inputModal')
		.mockResolvedValueOnce('  ')
		.mockResolvedValueOnce('  Gold  ')
		.mockResolvedValueOnce('Red');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const editor = wordEditor(project);
	const { container } = render(WordInspector);
	const [save, unset] = container.querySelectorAll<HTMLButtonElement>('[data-word-actions] button');
	expect(unset.textContent?.trim()).toBe('Unset all');
	expect(save.getBoundingClientRect().right).toBeLessThan(unset.getBoundingClientRect().left);
	await userEvent.click(save);
	expect(globalState.settings!.wordPresets).toHaveLength(0);
	const gold = {
		bold: true,
		italic: false,
		underline: false,
		color: '#ffbb22',
		appearance: { outlineColor: '#223344', outlineWidth: 4, opacity: 0 }
	};
	editor.brush = gold;
	await userEvent.click(save);
	editor.brush = { bold: false, italic: false, underline: true, color: '#ff0000' };
	await userEvent.click(save);
	const path = '/test/v4/settings.json';
	await expect.poll(() => JSON.parse(disk.get(path) ?? '{}').wordPresets?.length).toBe(2);
	const [goldButton, redButton] =
		container.querySelectorAll<HTMLButtonElement>('[data-word-preset]');
	await userEvent.dragAndDrop(goldButton, redButton);
	await expect.poll(() => JSON.parse(disk.get(path)!).wordPresets[0].name).toBe('Red');
	expect(editor.brush.color).toBe('#ff0000');
	globalState.settings = Settings.fromJSON(JSON.parse(disk.get(path)!)) as Settings;
	const other = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = other;
	await tick();
	const [second, first] = container.querySelectorAll<HTMLButtonElement>(
		'[data-word-presets] button'
	);
	expect(first.textContent?.trim()).toBe('Gold');
	await userEvent.dragAndDrop(first, second);
	await expect.poll(() => JSON.parse(disk.get(path)!).wordPresets[0].name).toBe('Gold');
	expect(wordEditor(other).brush.color).toBe('#ff5252');
	await userEvent.click(unset);
	expect(wordEditor(other).brush.color).toBeFalsy();
	await userEvent.click(first);
	expect(wordEditor(other).brush).toEqual(gold);
	wordEditor(other).brush.appearance!.outlineWidth = 9;
	await userEvent.click(first);
	expect(wordEditor(other).brush.appearance?.outlineWidth).toBe(4);
	first.dispatchEvent(
		new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
	);
	await tick();
	const remove = document.querySelector<HTMLButtonElement>('[role=menuitem]')!;
	expect(remove.textContent).toContain('Delete');
	await userEvent.click(remove);
	await expect
		.poll(() => JSON.parse(disk.get(path)!).wordPresets.map((p: { name: string }) => p.name))
		.toEqual(['Red']);
	expect(first.isConnected).toBe(false);
	await userEvent.click(second);
	expect(wordEditor(other).brush).toEqual(editor.brush);
});

it('opens Word styles from Speech Quran and citation tabs and edits source and translated words', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Style, true, 1440);
	const project = globalState.currentProject!;
	const { videoStyle, projectTranslation } = project.content;
	const edition = new Edition('fr', 'French', 'Test', 'French', 'ltr', '', '', '', '');
	videoStyle.styles.push(...(await videoStyle.prepareSpeechStylesForEdition(edition)));
	projectTranslation.addedTranslationEditions = [edition];
	projectTranslation.versesTranslations.French = { '1:1': 'Au nom de Dieu' };
	const verse = quranPart({ surah: 1, verse: 1, startWord: null, endWord: null });
	const quote = citationPart('Example');
	const parts = [textPart('Intro'), verse, quote];
	const tr = new SpeechTranslation(parts, 'reviewed');
	tr.textPart(quote.id).text = 'Exemple';
	const clip = new SpeechClip(0, 4000, parts, { French: tr });
	globalState.getSpeechTrack.clips = [clip];
	await tick();
	for (const [layer, part, tab] of [
		['arabic', verse.id, 2],
		['French', quote.id, 3]
	] as const) {
		await pressPanel(
			root,
			layer === 'arabic' ? '[data-target="arabic"]' : '[data-target="translation"]'
		);
		await pressPanel(root, '[data-studio="essentials"]');
		await pressPanel(root, '.style-panel-tab:nth-child(' + tab + ')');
		await pressPanel(root, '[data-studio="word-by-word-highlight"]');
		expect(root.querySelector('[data-word-inspector]')).toBeTruthy();
		await pressPanel(root, '[data-word-tools] button[aria-label="List"]');
		const key = JSON.stringify([clip.id, layer, part, 0]);
		const selector = '[data-word="' + CSS.escape(key) + '"]';
		await expect.poll(() => root.querySelector(selector)).toBeTruthy();
		await pressPanel(root, selector);
		expect(readWord(project, key)?.color).toBe('#ff5252');
		expect(readWord(decodeProject(encodeProject(project)), key)?.color).toBe('#ff5252');
		getProjectSession(project).history.undo();
		expect(readWord(project, key)?.color).toBeFalsy();
	}
});

it('paints across subtitle rows without seeking and erases only the selected word', async () => {
	await page.viewport(1280, 800);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	project.projectEditorState.timeline.cursorPosition = 1410;
	selectPreviewLayer(project, 'arabic', 1410);
	const { container } = render(ProjectEditor);
	container.style.height = '100vh';
	await tick();
	container.querySelector<HTMLButtonElement>('.catalogue [data-family="effects"]')!.click();
	await tick();
	const video = container.querySelector('#video-preview-section')!;
	const timeline = container.querySelector('.timeline-section')!;
	const height = video.clientHeight;
	const timelineTop = timeline.getBoundingClientRect().top;
	container
		.querySelector<HTMLButtonElement>('.catalogue [data-family="word-by-word-highlight"]')!
		.click();
	await tick();
	expect(video.clientHeight).toBe(height);
	expect(timeline.getBoundingClientRect().top).toBe(timelineTop);
	const tools = container.querySelectorAll<HTMLButtonElement>('[data-word-tools] button');
	expect(tools).toHaveLength(6);
	expect(tools[1].getAttribute('aria-pressed')).toBe('true');
	expect(container.querySelector('.library [data-word]')).toBeNull();
	const preview = video.getBoundingClientRect();
	const left = tools[0].getBoundingClientRect();
	const right = tools[5].getBoundingClientRect();
	expect(left.top).toBeGreaterThanOrEqual(preview.top);
	expect(left.bottom).toBeLessThan(preview.bottom);
	expect(left.left + right.right).toBeCloseTo(preview.left + preview.right, 0);
	await userEvent.click(tools[5]);
	const bottom = tools[0].getBoundingClientRect();
	expect(preview.bottom - bottom.bottom).toBeCloseTo(left.top - preview.top, 0);
	expect(timeline.getBoundingClientRect().top).toBe(timelineTop);
	await userEvent.click(tools[5]);
	expect(tools[0].getBoundingClientRect().top).toBe(left.top);
	project.content.videoStyle.getStylesOfTarget('arabic').setStyle('show-verse-number', true);
	await userEvent.click(tools[4]);
	await tick();
	const rows = container.querySelectorAll('[data-word-list] article');
	expect(rows.length).toBeGreaterThan(1);
	expect(timeline.getBoundingClientRect().top).toBe(timelineTop);
	expect(rows[0].textContent).not.toContain('Source');
	const first = rows[0].querySelector<HTMLButtonElement>('[data-word]')!;
	const next = rows[1].querySelector<HTMLButtonElement>('[data-word]')!;
	const key = next.dataset.word!;
	await userEvent.click(tools[0]);
	const number = rows[0].querySelector<HTMLButtonElement>('.arabic [data-word]:last-of-type')!;
	expect(JSON.parse(number.dataset.word!)[4]).toBe(true);
	await userEvent.click(number);
	expect(wordEditor(project).selected).toEqual([number.dataset.word]);
	await userEvent.click(first);
	expect(first.getAttribute('aria-pressed')).toBe('true');
	await userEvent.click(first);
	expect(first.getAttribute('aria-pressed')).toBe('false');
	await userEvent.click(first);
	next.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
	await tick();
	expect(wordEditor(project).selected).toHaveLength(2);
	await userEvent.click(next);
	expect(wordEditor(project).selected).toEqual([first.dataset.word]);
	next.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
	await tick();
	container
		.querySelector<HTMLButtonElement>('[data-word-inspector] button[aria-label="Bold"]')!
		.click();
	await tick();
	expect(readWord(project, key)?.bold).toBe(true);
	expect(readWord(project, first.dataset.word!)?.bold).toBe(true);
	vi.spyOn(ModalManager, 'inputModal').mockResolvedValueOnce('Bold');
	const presets = container.querySelector('[data-word-presets]')!;
	await userEvent.click(container.querySelector<HTMLButtonElement>('[data-word-actions] button')!);
	getProjectSession(project).history.undo();
	await tick();
	expect(readWord(project, key)?.bold).toBe(false);
	await userEvent.click(presets.querySelector('button:last-child')!);
	expect(readWord(project, key)?.bold).toBe(true);
	expect(readWord(project, first.dataset.word!)?.bold).toBe(true);
	getProjectSession(project).history.undo();
	await tick();
	expect(readWord(project, key)?.bold).toBe(false);
	tools[1].click();
	await tick();
	await userEvent.click(next);
	await tick();
	expect(readWord(project, key)?.color).toBe('#ff5252');
	expect(readWord(decodeProject(encodeProject(project)), key)?.color).toBe('#ff5252');
	expect(getComputedStyle(next.querySelector('span')!).fontFamily).toContain('Hafs');
	expect(parseFloat(getComputedStyle(next).fontSize)).toBeGreaterThanOrEqual(28);
	const modes = container.querySelectorAll<HTMLButtonElement>('[data-brush-mode] button');
	expect(modes[0].textContent).toContain('Replace styles');
	expect(modes[0].getAttribute('aria-pressed')).toBe('true');
	modes[1].click();
	const [color, outline] = container.querySelectorAll<HTMLInputElement>(
		'[data-word-inspector] .field:has(input[type="color"]) input[type="checkbox"]'
	);
	color.click();
	outline.click();
	await tick();
	await userEvent.click(next);
	expect(readWord(project, key)).toMatchObject({
		color: '#ff5252',
		appearance: { outlineColor: '#10151f' }
	});
	await userEvent.click(next);
	expect(readWord(project, key)?.appearance).toBeUndefined();
	expect(readWord(project, key)?.color).toBe('#ff5252');
	outline.click();
	color.click();
	await tick();
	await userEvent.click(next);
	expect(readWord(project, key)?.color).toBeNull();
	await userEvent.click(next);
	modes[0].click();
	color.click();
	outline.click();
	await tick();
	await userEvent.click(next);
	await userEvent.click(next);
	expect(readWord(project, key)?.color).toBeNull();
	expect(readWord(project, key)?.appearance?.outlineColor).toBe('#10151f');
	await userEvent.hover(tools[1]);
	expect(getComputedStyle(next).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
	const text = next.querySelector('span')!;
	expect(getComputedStyle(text).textDecorationLine).toBe('none');
	expect(parseFloat(getComputedStyle(text).webkitTextStrokeWidth)).toBeGreaterThan(0);
	const underline = container.querySelector<HTMLButtonElement>(
		'[data-word-inspector] button[aria-label="Underline"]'
	)!;
	underline.click();
	await userEvent.click(next);
	expect(getComputedStyle(text).textDecorationLine).toBe('underline');
	underline.click();
	outline.click();
	color.click();
	await tick();
	await userEvent.click(next);
	expect(readWord(project, key)?.appearance).toBeUndefined();
	expect(readWord(project, key)?.color).toBe('#ff5252');
	const translated = [...rows[1].querySelectorAll<HTMLButtonElement>('[data-word]')].find(
		(button) => JSON.parse(button.dataset.word!)[1] !== 'arabic'
	)!;
	expect(getComputedStyle(translated.querySelector('span')!).fontFamily).toBe(
		getComputedStyle(container).fontFamily
	);
	expect(parseFloat(getComputedStyle(translated).fontSize)).toBeGreaterThanOrEqual(16);
	for (const word of [next, translated]) {
		expect(parseFloat(getComputedStyle(word).paddingInlineStart)).toBeLessThanOrEqual(2);
		expect(getComputedStyle(word.parentElement!).columnGap).toBe('normal');
	}
	await userEvent.click(translated);
	await tick();
	expect(readWord(project, translated.dataset.word!)?.color).toBe('#ff5252');
	tools[2].click();
	await tick();
	next.click();
	await tick();
	expect(readWord(project, key)?.color).toBeNull();
	tools[3].click();
	await tick();
	expect(container.querySelector('[data-word-list]')).toBeNull();
	expect(project.projectEditorState.timeline.cursorPosition).toBe(1410);
});

it('translations desk keeps complete verses until the filters change or the tab reopens', async () => {
	await page.viewport(1440, 910);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	const clips = data.content.timeline.tracks[1].clips;
	const middle = clips.at(-2);
	const first = structuredClone(middle);
	first.id = clips.at(-3).id;
	first.startTime = clips.at(-3).startTime;
	first.endTime = middle.startTime;
	first.duration = first.endTime - first.startTime;
	first.endWordIndex = 1;
	middle.startWordIndex = 2;
	clips.at(-1).startWordIndex = middle.endWordIndex;
	clips[clips.length - 3] = first;
	const project = decodeProject(data);
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Translations;
	state.translationsEditor.checkOnlyFilters(['to review', 'ai error', 'error']);
	const [edition] = project.content.projectTranslation.addedTranslationEditions;
	const [a, b, c] = globalState.getSubtitleClips.slice(-3);
	a.translations[edition.name].status = 'to review';
	b.translations[edition.name].status = 'to review';
	c.translations[edition.name].status = 'reviewed';
	const root = render(ProjectEditor).container;
	root.style.height = '100dvh';
	await tick();
	const cards = '[data-translation-clip-id]';
	const parts = root.querySelectorAll<HTMLElement>(cards);
	expect(parts).toHaveLength(3);
	for (const [i, part] of parts.entries()) {
		const label = i + 1 + '/3';
		expect(part.querySelector('header')?.textContent).toContain(label);
		expect(root.querySelectorAll('.entry')[i].textContent).toContain(label);
		if (i)
			expect(part.getBoundingClientRect().top).toBe(parts[i - 1].getBoundingClientRect().bottom);
	}
	root
		.querySelector<HTMLButtonElement>(`[data-translation-clip-id="${b.id}"] .translation-word`)!
		.click();
	await tick();
	expect(b.translations[edition.name].status).toBe('reviewed');
	expect(root.querySelectorAll(cards)).toHaveLength(3);
	state.currentTab = ProjectEditorTabs.SubtitlesEditor;
	await tick();
	state.currentTab = ProjectEditorTabs.Translations;
	await tick();
	expect(root.querySelectorAll(cards)).toHaveLength(3);
	root
		.querySelector<HTMLButtonElement>(`[data-translation-clip-id="${a.id}"] .translation-word`)!
		.click();
	await tick();
	expect(a.translations[edition.name].status).toBe('reviewed');
	expect(root.querySelectorAll(cards)).toHaveLength(3);
	expect(root.querySelectorAll('.entry')).toHaveLength(3);
	state.translationsEditor.searchQuery = '1:7';
	await tick();
	expect(root.querySelectorAll(cards)).toHaveLength(0);
	state.translationsEditor.searchQuery = '';
	await tick();
	expect(root.querySelectorAll(cards)).toHaveLength(0);
});

it('translations desk advances only after the current subtitle or whole verse is complete', async () => {
	await page.viewport(1440, 910);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	const clips = data.content.timeline.tracks[1].clips;
	clips[1].verse = clips[0].verse;
	const project = decodeProject(data);
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Translations;
	const editor = state.translationsEditor;
	editor.focusByVerse = false;
	editor.focus = true;
	editor.checkOnlyFilters(['reviewed', 'to review', 'automatically trimmed']);
	const [a, b, c] = globalState.getSubtitleClips;
	const [edition] = project.content.projectTranslation.addedTranslationEditions;
	const first = a.translations[edition.name];
	const second = b.translations[edition.name];
	first.status = second.status = 'to review';
	c.translations[edition.name].status = 'reviewed';
	editor.lastReadClipId = a.id;
	const root = render(ProjectEditor).container;
	await tick();
	const next = root.querySelector<HTMLButtonElement>('#translations-workspace footer .btn-accent')!;
	expect(next.disabled).toBe(true);
	await userEvent.keyboard('{ArrowRight}{Enter}');
	expect(editor.lastReadClipId).toBe(a.id);
	first.status = 'reviewed';
	await tick();
	expect(next.disabled).toBe(false);
	await userEvent.keyboard('{Enter}');
	await tick();
	expect(editor.lastReadClipId).toBe(b.id);
	expect(next.disabled).toBe(true);
	editor.lastReadClipId = a.id;
	editor.focusByVerse = true;
	await tick();
	expect(next.disabled).toBe(true);
	expect(next.textContent).not.toContain('1/2');
	await userEvent.keyboard('{ArrowRight}{Enter}');
	expect(editor.lastReadClipId).toBe(a.id);
	second.status = 'automatically trimmed';
	await tick();
	expect(next.disabled).toBe(false);
	await userEvent.keyboard('{ArrowRight}');
	await tick();
	expect(editor.lastReadClipId).toBe(c.id);
	expect(second.status).toBe('automatically trimmed');
});

it('scrolls through 779 translations without resize errors or blank passages', async () => {
	await page.viewport(1536, 816);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	delete data.preferences.translationsEditor.filters;
	const track = data.content.timeline.tracks[1];
	track.clips = Array.from({ length: 779 }, (_, i) => {
		const clip = structuredClone(track.clips[i % 8]);
		const shift = Math.floor(i / 8) * 48000;
		return {
			...clip,
			id: 10000 + i,
			startTime: clip.startTime + shift,
			endTime: clip.endTime + shift
		};
	});
	const project = decodeProject(data);
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Translations;
	const errors: string[] = [];
	/** @param {ErrorEvent} event Erreur de la WebView. @returns {void} */
	function record(event: ErrorEvent): void {
		errors.push(event.message);
	}
	window.addEventListener('error', record);
	try {
		const root = render(ProjectEditor).container;
		root.style.height = '100dvh';
		await tick();
		const pane = root.querySelector<HTMLElement>('#translations-workspace .passages')!;
		await expect.poll(() => pane.scrollHeight).toBeGreaterThan(100000);
		for (const position of [0.12, 0.41, 0.55, 0.85, 0.98, 0.22, 0]) {
			pane.scrollTop = pane.scrollHeight * position;
			for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
			const top = pane.getBoundingClientRect().top;
			const visible = [...pane.querySelectorAll('[data-translation-clip-id]')].some((card) => {
				const rect = card.getBoundingClientRect();
				return (
					rect.top < top + (2 * pane.clientHeight) / 3 && rect.bottom > top + pane.clientHeight / 3
				);
			});
			expect(visible).toBe(true);
		}
		expect(errors).toEqual([]);
	} finally {
		window.removeEventListener('error', record);
	}
});

it('translations desk uses the same passages in continuous and focus', async () => {
	await page.viewport(1440, 910);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const data = JSON.parse(tutorial);
	delete data.preferences.translationsEditor.filters;
	const catalog = data.content.projectTranslation;
	const [en] = catalog.addedTranslationEditions;
	const fr = 'qc-fr-hamidullah';
	catalog.addedTranslationEditions.push({
		...en,
		name: fr,
		key: fr,
		language: 'French',
		author: 'Muhammad Hamidullah'
	});
	catalog.versesTranslations[fr] = structuredClone(catalog.versesTranslations[en.name]);
	for (const clip of data.content.timeline.tracks[1].clips)
		clip.translations[fr] = structuredClone(clip.translations[en.name]);
	const project = decodeProject(data);
	globalState.currentProject = project;
	const state = project.projectEditorState;

	state.currentTab = ProjectEditorTabs.Translations;
	vi.spyOn(WbwTranslationService, 'getWordsForRange').mockResolvedValue([
		'One',
		'Two',
		'Three',
		'Four'
	]);
	const history = getProjectSession(project).history;
	const [first, second] = globalState.getSubtitleClips.slice(-2);
	const neighbor = second.translations[en.name] as VerseTranslation;
	neighbor.status = 'to review';
	neighbor.reviewReason = 'Check wording';
	first.translations[fr].manuallyEdited = true;
	const initial = neighbor.toJSON();

	expect(Object.values(state.translationsEditor.filters).every(Boolean)).toBe(true);
	const editor = render(ProjectEditor);
	const root = editor.container;
	root.style.height = '100dvh';
	await tick();
	expect(root.querySelector('[data-translation-clip-id]')).toBeTruthy();
	/** @param {string} selector Sélecteur du contrôle. @param {number} index Position. @returns {HTMLButtonElement} Bouton affiché. */
	const button = (selector: string, index = 0) =>
		root.querySelectorAll<HTMLButtonElement>(selector)[index];
	expect(root.querySelector('.translation-desk nav .side')).toBeNull();
	await panelAction(root, false, true);
	await panelAction(root, true, true);
	await tick();
	expect(root.querySelectorAll('.translation-desk > .rail')).toHaveLength(2);
	button('.translation-desk > .rail').click();
	button('.translation-desk > .rail.right').click();
	await tick();
	expect(root.querySelectorAll('.translation-desk > aside')).toHaveLength(2);
	expect(root.querySelector('.list .search button.chosen')).toBeNull();
	expect(root.querySelector('.list .entry')).toBeTruthy();
	button('.list header [aria-pressed]', 1).click();
	await tick();
	button('.review-notice button').click();
	await tick();
	expect(Object.values(state.translationsEditor.filters).every(Boolean)).toBe(true);
	expect(root.querySelector('.review-notice')).toBeNull();
	const pane = root.querySelector<HTMLElement>('#translations-workspace .passages')!;
	const bar = root.querySelector<HTMLElement>('.translation-desk main nav')!;
	await expect.poll(() => pane.clientHeight).toBe(bar.parentElement!.clientHeight);
	const paneHeight = pane.clientHeight;
	pane.scrollTop = 180;
	await expect
		.poll(() => bar.getBoundingClientRect().top - bar.parentElement!.getBoundingClientRect().top)
		.toBe(-bar.offsetHeight);
	expect(pane.clientHeight).toBe(paneHeight);
	pane.scrollTop -= 5;
	await expect
		.poll(() => bar.getBoundingClientRect().top - bar.parentElement!.getBoundingClientRect().top)
		.toBe(0);
	pane.scrollTop = 0;
	button('.list .search button').click();
	await tick();
	const advanced = root.querySelector('.advanced')!;
	expect(advanced.querySelectorAll('use[href$="#ChevronDown"]')).toHaveLength(2);
	expect(advanced.textContent).not.toContain('Unknown');
	const presets = advanced.querySelectorAll<HTMLButtonElement>('.panel-select')[1];
	for (const [preset, checked] of [
		['ai', ['ai error', 'error', 'ai trimmed']],
		['partial', ['to review', 'ai error', 'error', 'automatically trimmed', 'reviewed']],
		['review', ['to review', 'ai error', 'error']],
		['manual', ['reviewed']],
		['split', ['reviewed', 'to review', 'automatically trimmed']],
		[
			'',
			[
				'to translate',
				'to review',
				'ai error',
				'error',
				'ai trimmed',
				'automatically trimmed',
				'community',
				'fetched',
				'reviewed',
				'completed by default'
			]
		]
	] as const) {
		await chooseOption(presets, preset);
		expect(presets.value).toBe(preset);
		expect(advanced.querySelectorAll('input:checked')).toHaveLength(checked.length);
		for (const status of checked) expect(state.translationsEditor.filters[status]).toBe(true);
	}
	const waiting = globalState.getSubtitleClips[2];
	const completed = waiting.translations;
	waiting.translations = {
		[en.name]: new VerseTranslation('', 'to translate'),
		[fr]: new VerseTranslation('', 'to translate')
	};
	const pending = [...advanced.querySelectorAll('label')]
		.find((label) => label.textContent?.includes(get(LL).status.toTranslate()))!
		.querySelector('input')!;
	expect(pending.checked).toBe(true);
	pending.click();
	await tick();
	expect(state.translationsEditor.filters['to translate']).toBe(false);
	expect(root.querySelectorAll('.list .entry')).toHaveLength(7);
	pending.click();
	await tick();
	expect(root.querySelectorAll('.list .entry')).toHaveLength(8);
	waiting.translations = completed;
	await userEvent.hover(button('.advanced .style-info-trigger'));
	expect(advanced.querySelector('[role="tooltip"]')?.matches(':popover-open')).toBe(true);
	button('.list .search button').click();
	await tick();
	root.querySelectorAll<HTMLButtonElement>('.entry')[6].click();
	await expect
		.poll(() => bar.getBoundingClientRect().top - bar.parentElement!.getBoundingClientRect().top)
		.toBe(-bar.offsetHeight);
	root.querySelectorAll<HTMLButtonElement>('.modes button')[1].click();
	await expect
		.poll(() => bar.getBoundingClientRect().top - bar.parentElement!.getBoundingClientRect().top)
		.toBe(0);
	await expect
		.poll(() => root.querySelector('.focused .meanings')?.textContent?.trim())
		.toBe('One Two Three Four');
	const center = root.querySelector<HTMLInputElement>('.focus-mode + label input')!;
	expect(center.checked).toBe(false);
	const words = root.querySelector<HTMLElement>('.focused .words')!;
	const meanings = root.querySelector<HTMLElement>('.focused .meanings')!;
	expect(getComputedStyle(words).justifyContent).toBe('flex-start');
	expect(getComputedStyle(meanings).textAlign).toBe('left');
	center.click();
	await tick();
	expect(getComputedStyle(words).justifyContent).toBe('center');
	expect(getComputedStyle(meanings).textAlign).toBe('center');
	center.click();
	await tick();
	const translationWord = button('.focused .translation-word');
	expect(getComputedStyle(translationWord).fontSize).toBe('16px');
	button('.size-control button', 1).click();
	await tick();
	expect(getComputedStyle(meanings).fontSize).toBe('15.75px');
	expect(getComputedStyle(translationWord).fontSize).toBe('16px');
	button('.size-control button', 3).click();
	await tick();
	expect(getComputedStyle(translationWord).fontSize).toBe('18px');
	expect(getComputedStyle(meanings).fontSize).toBe('15.75px');
	button('.size-control button').click();
	button('.size-control button', 2).click();
	await tick();
	expect(button('.focus-mode button').getAttribute('aria-pressed')).toBe('true');
	expect(root.querySelectorAll('section.focused')).toHaveLength(2);
	button('.focus-mode button', 1).click();
	await tick();
	await userEvent.keyboard('{ArrowRight}');
	expect(state.translationsEditor.lastReadClipId).toBe(second.id);
	await userEvent.keyboard('{ArrowLeft}');
	expect(state.translationsEditor.lastReadClipId).toBe(first.id);
	button('.focus-mode button').click();
	await tick();
	expect(root.querySelectorAll('section.focused')).toHaveLength(2);
	expect(root.querySelector('#translations-workspace footer small')?.textContent?.trim()).toBe(
		'7 / 7'
	);
	expect(button('#translations-workspace footer .btn-accent').disabled).toBe(true);
	await userEvent.keyboard('{ArrowLeft}');
	expect(root.querySelectorAll('section.focused')).toHaveLength(1);
	expect(state.translationsEditor.lastReadClipId).toBe(globalState.getSubtitleClips[5].id);
	await userEvent.keyboard('{ArrowRight}');
	expect(root.querySelectorAll('section.focused')).toHaveLength(2);
	root.querySelectorAll<HTMLButtonElement>('.entry')[7].click();
	await tick();
	expect(state.translationsEditor.lastReadClipId).toBe(second.id);
	expect(root.querySelectorAll('section.focused')).toHaveLength(2);
	button('.focus-mode button', 1).click();
	await tick();
	expect(root.querySelectorAll('section.focused')).toHaveLength(1);
	await userEvent.keyboard('{ArrowLeft}');
	const focusKeys = globalState.settings!.shortcuts.TRANSLATIONS;
	focusKeys.FOCUS_NEXT_SUBTITLE.keys = ['j'];
	await tick();
	expect(button('#translations-workspace footer .btn-accent').title.toLowerCase()).toContain('j');
	await userEvent.keyboard('{ArrowRight}');
	expect(state.translationsEditor.lastReadClipId).toBe(first.id);
	await userEvent.keyboard('j');
	expect(state.translationsEditor.lastReadClipId).toBe(second.id);
	await userEvent.keyboard('{ArrowLeft}');
	const language = button('#wbw-translation-language');
	expect(await openOptions(language)).toHaveLength(7);
	language.click();
	await tick();
	const secondWord = button('.focused .words button', 1);
	const tooltip = secondWord.querySelector<HTMLElement>('[role="tooltip"]')!;
	expect(getComputedStyle(tooltip).display).toBe('none');
	await userEvent.hover(secondWord);
	expect(getComputedStyle(tooltip).display).toBe('block');
	expect(tooltip.textContent).toBe('Two');
	expect(tooltip.getBoundingClientRect().bottom).toBeLessThanOrEqual(
		secondWord.getBoundingClientRect().top + 1
	);
	globalState.settings!.persistentUiState.wbwTranslationLanguage = 'ur';
	await expect.poll(() => root.querySelector<HTMLElement>('.focused .meanings')?.dir).toBe('rtl');
	expect(secondWord.querySelector<HTMLElement>('[role="tooltip"]')?.dir).toBe('rtl');
	globalState.settings!.persistentUiState.wbwTranslationLanguage = 'en';
	const arabic = root.querySelector<HTMLElement>('.focused .words .arabic')!;
	expect(arabic.textContent).toBe('صِرَٰطَ');
	expect(getComputedStyle(arabic).letterSpacing).toBe('normal');
	const pressed = button('.focused .translation-word', 4);
	pressed.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
	await tick();
	expect(pressed.parentElement!.querySelectorAll('.chosen')).toHaveLength(5);
	pressed.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	await tick();
	expect(pressed.parentElement!.querySelectorAll('.chosen')).toHaveLength(5);
	const firstWord = button('.focused .translation-word');
	const middleWord = button('.focused .translation-word', 1);
	const lastWord = button('.focused .translation-word', 4);
	expect(getComputedStyle(firstWord).borderStartStartRadius).toBe('8px');
	expect(getComputedStyle(middleWord).borderStartStartRadius).toBe('0px');
	expect(getComputedStyle(lastWord).borderStartEndRadius).toBe('8px');
	expect(firstWord.getBoundingClientRect().right).toBe(middleWord.getBoundingClientRect().left);
	expect(getComputedStyle(middleWord).borderInlineStartWidth).toBe('0px');
	expect(parseFloat(getComputedStyle(middleWord).paddingInlineStart)).toBe(
		parseFloat(getComputedStyle(document.documentElement).fontSize) / 4
	);
	expect(getComputedStyle(middleWord).borderInlineEndWidth).toBe('0px');
	firstWord.click();
	await tick();
	expect(getComputedStyle(firstWord).borderRadius).toBe('8px');
	expect(history.undo()).toBe(true);
	await tick();
	expect((first.translations[en.name] as VerseTranslation).endWordIndex).toBe(4);
	expect((first.translations[fr] as VerseTranslation).endWordIndex).toBe(6);
	expect(neighbor.startWordIndex).toBe(5);
	expect(neighbor.status).toBe('automatically trimmed');
	expect(history.undo()).toBe(true);
	expect(neighbor.toJSON()).toEqual(initial);
	await tick();
	// Une traduction déjà validée reste intacte, même en cas de trou.
	neighbor.status = 'reviewed';
	button('.focused .translation-word', 4).click();
	await tick();
	expect(neighbor.startWordIndex).toBe(7);
	neighbor.status = 'to review';
	const filters = state.translationsEditor;
	filters.editionFilter = fr;
	filters.rangeFilter = 'gap';
	await tick();
	expect(root.querySelectorAll('.entry')).toHaveLength(0);
	filters.editionFilter = en.name;
	await tick();
	expect(root.querySelectorAll('.entry')).toHaveLength(2);
	const flag = button('.list button[aria-label="Translation issues"]');
	expect(flag.querySelector('bdi')?.textContent?.trim()).toBe('2');
	filters.rangeFilter = '';
	const translation = first.translations[en.name];
	const status = translation.status;
	translation.status = 'reviewed';
	await tick();
	expect(getComputedStyle(flag).color).toBe('rgb(248, 81, 73)');
	expect(root.querySelector('.focused .card.reviewed')).toBeTruthy();
	flag.click();
	await tick();
	expect(getComputedStyle(flag).color).not.toBe('rgb(248, 81, 73)');
	const warning = button('.focused .card .issue');
	expect(warning.closest('.card')?.classList.contains('reviewed')).toBe(false);
	await userEvent.hover(warning);
	const issueTooltip = document.getElementById(warning.getAttribute('aria-describedby')!)!;
	expect(issueTooltip.matches('[role="tooltip"]:popover-open')).toBe(true);
	expect(issueTooltip.textContent).toContain('Unassigned words');
	expect(issueTooltip.querySelector('span')?.textContent).toBe('Click the triangle to ignore');
	expect(getComputedStyle(issueTooltip).textAlign).toBe('center');
	const header = warning.closest('header')!;
	const entry = root.querySelector('.entry .alert')!.closest('.entry')!;
	const headerHeight = header.getBoundingClientRect().height;
	const entryHeight = entry.getBoundingClientRect().height;
	expect(getComputedStyle(warning).color).toBe('rgb(248, 81, 73)');
	warning.click();
	await tick();
	expect(flag.querySelector('bdi')?.textContent?.trim()).toBe('0');
	expect(root.querySelector('.focused .card .issue')).toBeNull();
	expect(header.getBoundingClientRect().height).toBe(headerHeight);
	expect(entry.getBoundingClientRect().height).toBe(entryHeight);
	expect(translation.status).toBe('reviewed');
	const reopened = decodeProject(JSON.parse(JSON.stringify(encodeProject(project))));
	const saved = reopened.content.timeline.getRecitationTrack().clips.find((c) => c.id === first.id);
	expect(saved instanceof SubtitleClip && saved.translations[en.name].ignoredIssues).toHaveLength(
		1
	);
	expect(history.undo()).toBe(true);
	await tick();
	expect(flag.querySelector('bdi')?.textContent?.trim()).toBe('2');
	await page.viewport(390, 844);
	await expect.poll(() => root.querySelector('.translation-desk > aside')).toBeNull();
	const issue = '.focused .card .issue';
	await pressPanel(root, issue);
	expect(root.querySelector('.issue-details')?.textContent).toContain('Unassigned words');
	await pressPanel(root, '.issue-details button[aria-label]');
	expect(root.querySelector('.issue-details')).toBeNull();
	expect(root.querySelector(issue)).toBeTruthy();
	await pressPanel(root, issue);
	await pressPanel(root, '.issue-details > button');
	expect(root.querySelector(issue)).toBeNull();
	expect(translation.status).toBe('reviewed');
	expect(history.undo()).toBe(true);
	await tick();
	expect(root.querySelector(issue)).toBeTruthy();
	await page.viewport(1440, 900);
	await expect.poll(() => root.querySelector('.translation-desk > aside')).toBeTruthy();
	translation.status = status;
	await tick();
	expect(history.undo()).toBe(true);
	await tick();
	expect(
		root.querySelector('.list button[aria-label="Translation issues"] bdi')?.textContent?.trim()
	).toBe('0');
	expect(root.querySelectorAll('.entry')).toHaveLength(2);
	neighbor.status = 'ai error';
	await tick();
	expect(
		button('.list button[aria-label="Translation issues"]')
			.querySelector('bdi')
			?.textContent?.trim()
	).toBe('1');
	expect(root.querySelector('.banner')?.textContent).toMatch(
		/Translation issues\s+1\s+Subtitles including context\s+2/
	);
	expect(root.querySelector('.entry [role="tooltip"]')?.textContent?.trim()).toBe('AI error');
	neighbor.status = 'to review';
	filters.rangeFilter = '';
	await tick();
	filters.editionFilter = '';

	await page.viewport(1040, 800);
	button('.modes button').click();
	await tick();
	const card = root.querySelector<HTMLElement>('#translations-workspace section.current')!;
	expect(getComputedStyle(card).boxShadow).toBe('none');
	expect(getComputedStyle(card.querySelector('.translation-word')!).fontSize).toBe('14px');
	await expect
		.poll(() => getComputedStyle(card.querySelector('.words')!).justifyContent)
		.toBe('flex-start');
	expect(card.querySelector('.words')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
		card.querySelector('header')!.getBoundingClientRect().bottom
	);
	await expect.poll(() => card.querySelector('.meanings')).toBeTruthy();
	expect(getComputedStyle(card.querySelector('.meanings')!).textAlign).toBe('left');
	expect(root.querySelector('.inspector')?.textContent).not.toContain('Center text');
	await page.viewport(390, 844);
	await expect.poll(() => root.querySelector('.translation-desk > aside')).toBeNull();
	expect(getComputedStyle(root.querySelector('.current .words .arabic')!).letterSpacing).toBe(
		'normal'
	);
	expect(root.querySelector('.ai.pending')?.textContent?.trim()).toBe('Trim with AI');
	root.querySelectorAll<HTMLButtonElement>('.side')[1].click();
	await tick();
	button('.drawer nav button', 1).click();
	await tick();
	Array.from(root.querySelectorAll<HTMLButtonElement>('.action'))
		.find((b) => b.textContent?.includes('Link words'))!
		.click();
	await tick();
	expect(state.translationsEditor.isTranslationWbwMappingMode).toBe(true);
	const mapped = first.translations[en.name] as VerseTranslation;
	const before = JSON.stringify(mapped.wbwRanges);
	button('.current .words button', 1).click();
	await tick();
	button('.current .translation-word', 1).click();
	await tick();
	expect(JSON.stringify(mapped.wbwRanges)).not.toBe(before);
	const arabicButtons = root.querySelectorAll<HTMLButtonElement>('.current .words button');
	const controls = Array.from(root.querySelectorAll<HTMLButtonElement>('.current .card button'));
	const prevWord = controls.find((b) => b.textContent?.trim() === 'Previous word')!;
	const nextWord = controls.find((b) => b.textContent?.trim() === 'Next word')!;
	expect(arabicButtons[1].classList.contains('active')).toBe(true);
	nextWord.click();
	await tick();
	expect(arabicButtons[2].classList.contains('active')).toBe(true);
	const meaning = root.querySelector('.current .card b.arabic + bdi')!;
	expect(meaning.textContent).toBe('Three');
	expect(meaning.getBoundingClientRect().left).toBeGreaterThan(
		meaning.previousElementSibling!.getBoundingClientRect().right
	);
	expect(button('.current .translation-word', 1).classList.contains('used')).toBe(true);
	prevWord.click();
	await tick();
	expect(meaning.textContent).toBe('Two');
	expect(button('.current .translation-word', 1).classList.contains('chosen')).toBe(true);
	nextWord.click();
	await tick();
	button('.current .translation-word', 2).click();
	await tick();
	expect(arabicButtons[2].classList.contains('active')).toBe(true);
	nextWord.click();
	await tick();
	expect(nextWord.disabled).toBe(true);
	expect(button('.current .translation-word', 1).classList.contains('used')).toBe(false);
	expect(button('.current .translation-word', 2).classList.contains('used')).toBe(true);
	arabicButtons[0].click();
	await tick();
	expect(prevWord.disabled).toBe(true);
	expect(root.querySelector('.current .translation-word.used')).toBeNull();
	button('.banner button', 1).click();
	await tick();
	expect(state.translationsEditor.isTranslationWbwMappingMode).toBe(false);
	button('.ai').click();
	await tick();
	expect(root.querySelectorAll('.choose button')).toHaveLength(3);
	const chooser = root.querySelector<HTMLElement>('.choose')!;
	const backdrop = button('.modal-wrapper > button');
	expect(getComputedStyle(chooser).borderTopWidth).toBe('1px');
	for (const inset of [0, 24, 48, 64]) {
		chooser.parentElement!.style.setProperty('--modal-bottom', inset + 'px');
		const bottom = window.innerHeight - inset;
		expect(chooser.getBoundingClientRect().bottom).toBeCloseTo(bottom, 0);
		expect(
			chooser.querySelector(':scope > button:last-of-type')!.getBoundingClientRect().bottom
		).toBeLessThanOrEqual(bottom);
	}
	await userEvent.hover(chooser);
	const background = getComputedStyle(backdrop).backgroundColor;
	await userEvent.hover(backdrop, { position: { x: 4, y: 4 } });
	await Promise.all(backdrop.getAnimations().map((animation) => animation.finished));
	expect(getComputedStyle(backdrop).backgroundColor).toBe(background);
	button('.choose button').click();
	for (const language of ['ar', 'id', 'fr', 'en'] as const) {
		loadLocale(language);
		setLocale(language);
		root.dir = language === 'ar' ? 'rtl' : 'ltr';
		root.classList.toggle('theme-polar-ice', language === 'ar' || language === 'fr');
		await page.viewport(360, 780);
		await tick();
		expect(root.scrollWidth).toBeLessThanOrEqual(360);
	}
});

it.each([
	[390, 844],
	[1440, 900]
])('review audit - do not auto-review missing speech parts on %i x %i', async (width, height) => {
	await page.viewport(width, height);
	await prepareEditor();
	const close = vi.fn();
	const modal = render(CreateProjectModal, { close });
	const ll = get(LL);
	await modal.getByRole('button', { name: new RegExp(ll.home.speech()) }).click();
	await modal.getByPlaceholder(ll.home.speechExample()).fill('Friday');
	await modal.getByPlaceholder(ll.home.searchSpeakers()).fill('Guest');
	await modal.getByRole('button', { name: new RegExp(ll.home.createProject()) }).click();
	await expect.poll(() => close.mock.calls.length).toBe(1);
	await modal.unmount();
	const project = globalState.currentProject!;
	expect(project.kind).toBe('speech');
	expect(() => project.content.timeline.getRecitationTrack()).toThrow('Expected recitation track');
	expect(project.detail.speaker).toBe('Guest');
	project.projectEditorState.export.selectedChoice = 'subtitles';
	const editor = render(ProjectEditor);
	const titleBar = render(TitleBar);
	const buttons = document.querySelectorAll<HTMLButtonElement>(
		'nav[data-tauri-drag-region] button'
	);
	buttons[1].click();
	await tick();
	expect(editor.container.querySelector('textarea')).toBeTruthy();
	const catalog = project.content.projectTranslation;

	globalState.getTimelineState.cursorPosition = 3000;
	const quote = citationPart('10:30');
	const verse = quranPart({ surah: 1, verse: 1, startWord: 1, endWord: 2 });
	const source = [textPart('Intro '), quote, textPart(' then '), verse, textPart(' end')];
	expect(
		globalState.getSpeechTrack.addTranscript(source, globalState.getTimelineState.cursorPosition)
	).toBe(true);
	await titleBar.getByRole('button', { name: actionLabel('UNDO'), exact: true }).click();
	expect(globalState.getSpeechClips).toHaveLength(0);
	await titleBar.getByRole('button', { name: actionLabel('REDO'), exact: true }).click();
	expect(globalState.getSpeechClips).toHaveLength(1);
	buttons[2].click();
	await tick();
	const clip = globalState.getSpeechClips[0];
	const edition = new Edition('en-test', 'en-test', 'Test', 'English', 'ltr', 'test', '', '', '');
	vi.spyOn(catalog, 'downloadVerseTranslation').mockResolvedValue('In the name of Allah');
	const lang = (await catalog.addLanguage(project, 'English', edition))!;
	expect(lang?.quranEdition?.name).toBe('en-test');
	expect(clip.translations[lang.name]).toBeInstanceOf(SpeechTranslation);
	await tick();
	const fields = editor.container.querySelectorAll<HTMLTextAreaElement>(
		'[data-translation-clip-id] textarea'
	);
	expect(fields.length).toBeGreaterThanOrEqual(4);
	fields[0].value = 'Opening ';
	fields[0].dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	const translation = clip.translations[lang.name];
	expect(translation.parts[quote.id]).toMatchObject({ text: '' });
	expect(translation.status).not.toBe('reviewed');
	expect(project.detail.translations[lang.name].percentage).toBe(0);
	for (const field of Array.from(fields).slice(1)) {
		field.value = 'Translated';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
	}
	expect(translation.status).toBe('reviewed');
	expect(project.detail.translations[lang.name].percentage).toBe(100);
	fields[1].value = ' ';
	fields[1].dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(translation.status).toBe('to translate');
	expect(project.detail.translations[lang.name].percentage).toBe(0);
});

it.each([390, 1440])(
	'opens manual editing without approval and undoes only real edits at %i',
	async (width) => {
		await page.viewport(width, 844);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Translations;
		const editor = project.projectEditorState.translationsEditor;
		const [edition] = project.content.projectTranslation.addedTranslationEditions;
		const first = globalState.getSubtitleClips.at(-2)!;
		const tr = first.translations[edition.name];
		tr.status = 'to review';
		tr.reviewReason = 'Check the wording';
		editor.lastReadClipId = first.id;
		editor.checkOnlyFilters(['to review']);
		const root = render(ProjectEditor).container;
		await tick();
		const card = root.querySelector<HTMLElement>('[data-translation-clip-id="' + first.id + '"]')!;
		expect(card.querySelector('textarea')).toBeNull();
		card.querySelector<HTMLButtonElement>('.manual')!.click();
		await tick();
		expect(card.querySelector('textarea')).not.toBeNull();
		const history = getProjectSession(project).history;
		const before = JSON.stringify(first.translations);
		const neighbor = globalState.getSubtitleClips.at(-1)!;
		const untouched = JSON.stringify(neighbor.translations);
		expect([tr.status, tr.reviewReason]).toEqual(['to review', 'Check the wording']);
		const field = card.querySelector('textarea')!;
		field.focus();
		field.dispatchEvent(new Event('input', { bubbles: true }));
		field.blur();
		card.querySelector<HTMLButtonElement>('.manual')!.click();
		await tick();
		expect(card.querySelector('textarea')).toBeNull();
		expect(JSON.stringify(first.translations)).toBe(before);
		expect(JSON.stringify(neighbor.translations)).toBe(untouched);
		expect(history.canUndo).toBe(false);
		card.querySelector<HTMLButtonElement>('.manual')!.click();
		await tick();
		const input = card.querySelector('textarea')!;
		input.value = 'New wording';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(tr).toMatchObject({ status: 'reviewed', reviewReason: '', text: 'New wording' });
		expect(history.undo()).toBe(true);
		expect(JSON.stringify(first.translations)).toBe(before);
		expect(history.redo()).toBe(true);
		await tick();
		const restored = card.querySelector('textarea')!;
		restored.value = ' ';
		restored.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		expect(tr.status).toBe('to review');
		expect(card.querySelector<HTMLButtonElement>('.status')!.disabled).toBe(true);
		expect(history.undo()).toBe(true);
		expect(tr.text).toBe('New wording');
	}
);

it('coalesces home previews, skips metadata and preserves the last image on failure', async ({
	onTestFinished
}) => {
	await prepareEditor();
	const project = await ProjectService.createEmptyProject({
		name: 'Portrait',
		kind: 'speech',
		videoDimensions: { width: 1080, height: 1920 }
	});
	const id = project.detail.id;
	const asset = new Asset();
	asset.filePath = '/test/portrait.jpg';
	asset.type = AssetType.Image;
	asset.id = 7;
	project.content.assets.push(asset);
	const video = project.content.timeline.getMediaTrack(TrackType.Video);
	video.clips = [new AssetClip(0, 6000, asset.id)];
	const ipc = vi.mocked(invoke);
	// Les tâches d’un éditeur précédent peuvent encore terminer leur rendu.
	const originalInvoke = ipc.getMockImplementation();
	const renderThumbnail = vi.fn().mockResolvedValue(new Uint8Array([255, 216, 255, 217]).buffer);
	ipc.mockImplementation((command, args, options) => {
		if (command !== 'render_preset_preview')
			return originalInvoke?.(command, args, options) ?? Promise.resolve();
		return (args as { timeMs?: number })?.timeMs === 3000
			? renderThumbnail(command, args)
			: Promise.resolve(new ArrayBuffer(0));
	});
	onTestFinished(() => {
		if (originalInvoke) ipc.mockImplementation(originalInvoke);
		else ipc.mockReset();
	});
	for (let i = 0; i < 20; i++) scheduleThumbnail(project);
	scheduleThumbnail(project, true);
	await vi.waitFor(
		async () => expect((await readThumbnail(id))?.jpeg).toContain('data:image/jpeg'),
		{ timeout: 3000 }
	);
	expect(renderThumbnail).toHaveBeenCalledOnce();
	expect(renderThumbnail).toHaveBeenCalledWith(
		'render_preset_preview',
		expect.objectContaining({
			timeMs: 3000,
			caption: expect.objectContaining({ output: [270, 480] })
		})
	);
	const original = await readThumbnail(id);
	project.detail.starred = true;
	project.detail.name = 'Renamed';
	scheduleThumbnail(project, true);
	await new Promise((resolve) => setTimeout(resolve, 80));
	expect(renderThumbnail).toHaveBeenCalledOnce();
	asset.filePath = '/test/missing.jpg';
	renderThumbnail.mockRejectedValueOnce(new Error('Missing media'));
	scheduleThumbnail(project, true);
	await vi.waitFor(() => expect(renderThumbnail).toHaveBeenCalledTimes(2));
	expect(await readThumbnail(id)).toEqual(original);
	video.clips = [];
	asset.type = AssetType.Audio;
	project.content.timeline.getMediaTrack(TrackType.Audio).clips = [
		new AssetClip(0, 6000, asset.id)
	];
	// Les montages audio utilisent aussi le compositeur, pour inclure leurs titres.
	scheduleThumbnail(project, true);
	await vi.waitFor(async () => expect((await readThumbnail(id))?.key).not.toBe(original?.key));
	expect((await readThumbnail(id))?.jpeg).toContain('data:image/jpeg');
	expect(renderThumbnail).toHaveBeenCalledTimes(3);
	expect(renderThumbnail).toHaveBeenLastCalledWith(
		'render_preset_preview',
		expect.objectContaining({ media: expect.objectContaining({ videos: [], audios: [] }) })
	);
	await deleteThumbnail(id);
	expect(await readThumbnail(id)).toBeUndefined();
});

/**
 * @param {HTMLElement} root Éditeur rendu.
 * @param {boolean} end Volet de fin de ligne.
 * @param {boolean} close Fermer au lieu de basculer la hauteur.
 * @returns {Promise<void>} Application du choix dans le menu contextuel.
 */
async function panelAction(root: HTMLElement, end: boolean, close = false): Promise<void> {
	const panel = root.querySelector<HTMLElement>(
		end
			? '.panel-end:not(.rail),.export-desk > .output-stack'
			: '.panel-start:not(.rail),.export-desk > aside.left'
	)!;
	const target = panel.querySelector('header,nav,h2') ?? panel;
	const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
	target.dispatchEvent(event);
	await tick();
	expect(event.defaultPrevented).toBe(true);
	const items = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
	expect(items.length).toBe(root.querySelector('.translation-desk') ? 1 : 2);
	items[close ? items.length - 1 : 0].click();
	await tick();
}

it.each(['fr', 'id', 'en', 'ar'] as const)(
	'keeps the project and export buttons reachable on narrow screens in %s',
	async (lang) => {
		await page.viewport(360, 800);
		await prepareEditor();
		loadLocale(lang);
		setLocale(lang);
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
		const { container } = render(TitleBar);
		container.classList.add('editor-shell', 'flex', 'flex-col', 'overflow-hidden');
		container.dataset.display = 'mobile';
		container.dir = lang === 'ar' ? 'rtl' : 'ltr';
		container.lang = lang;
		try {
			const toggle = container.querySelector<HTMLButtonElement>('#export-mode')!;
			const menu = container.querySelector<HTMLButtonElement>('.project > [aria-expanded]')!;
			for (const width of [360, 320, 390, 420]) {
				await page.viewport(width, 800);
				await document.fonts.ready;
				await userEvent.click(menu);
				expect(menu.getAttribute('aria-expanded')).toBe('true');
				await userEvent.click(menu);
				for (const tab of [ProjectEditorTabs.Export, ProjectEditorTabs.VideoEditor]) {
					const box = toggle.getBoundingClientRect();
					expect(box.left).toBeGreaterThanOrEqual(0);
					expect(box.right).toBeLessThanOrEqual(width);
					expect(menu.offsetWidth).toBeGreaterThanOrEqual(28);
					await userEvent.click(toggle);
					expect(project.projectEditorState.currentTab).toBe(tab);
				}
			}
		} finally {
			setLocale('en');
		}
	}
);

it('keeps edit and export framing separate and restores auto fit on request', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	state.timeline.zoom = 48;
	state.timeline.scrollX = 520;
	render(TitleBar);
	const { container } = render(ProjectEditor);
	container.style.height = '842px';
	const toggle = document.querySelector<HTMLButtonElement>('#export-mode')!;
	await expect.poll(() => container.querySelector('#timeline')?.scrollLeft).toBe(520);
	const editorIcons = Array.from(document.querySelectorAll('nav [data-tab] use'), (icon) =>
		icon.getAttribute('href')
	);
	toggle.click();
	await tick();
	const formatIcons = Array.from(document.querySelectorAll('nav [data-choice] use'), (icon) =>
		icon.getAttribute('href')
	);
	expect(new Set(formatIcons).size).toBe(6);
	expect(formatIcons.some((icon) => editorIcons.includes(icon))).toBe(false);
	expect(container.querySelector('.lane[inert]')).toBeTruthy();
	const rail = container.querySelector<HTMLElement>('.rail')!;
	await expect.poll(() => rail.offsetWidth).toBeGreaterThan(1100);
	const initial = rail.offsetWidth;
	await panelAction(container, true);
	await expect.poll(() => rail.offsetWidth).toBeLessThan(initial);
	await panelAction(container, true);
	await expect.poll(() => rail.offsetWidth).toBe(initial);
	container.querySelector<HTMLButtonElement>('.zoom button:last-child')!.click();
	await expect.poll(() => rail.offsetWidth).toBeGreaterThan(initial);
	const manual = rail.offsetWidth;
	await panelAction(container, true);
	await tick();
	expect(rail.offsetWidth).toBe(manual);
	await panelAction(container, true);
	await tick();
	state.timeline.cursorPosition = 14000;
	toggle.click();
	await expect.poll(() => container.querySelector('#timeline')?.scrollLeft).toBe(520);
	expect(state.timeline.zoom).toBe(48);
	expect(state.timeline.cursorPosition).toBe(14000);
	toggle.click();
	await expect.poll(() => container.querySelector<HTMLElement>('.rail')?.offsetWidth).toBe(manual);
	container.querySelector<HTMLButtonElement>('.fit')!.click();
	await expect.poll(() => container.querySelector<HTMLElement>('.rail')?.offsetWidth).toBe(initial);
	expect(getProjectSession(project).history.canUndo).toBe(false);
});

it('keeps Speech playback from Export read-only across destinations and resumes review in the editor', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	const project = await ProjectService.createEmptyProject({
		name: 'Speech',
		kind: 'speech',
		videoDimensions: { width: 1920, height: 1080 }
	});
	globalState.currentProject = project;
	const clip = new SpeechClip(2000, 4000, 'Speech sample');
	clip.needsReview = true;
	clip.hasBeenVerified = false;
	globalState.getSpeechTrack.clips = [clip];
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Export;
	const { container } = render(ProjectEditor);
	container.style.height = '780px';
	await tick();
	state.videoPreview.isPlaying = true;
	for (const choice of ['subtitles', 'project', 'video', 'images', 'subtitles'] as const) {
		state.export.selectedChoice = choice;
		await tick();
		state.timeline.cursorPosition += 450;
		await tick();
		expect(clip.hasBeenVerified).toBe(false);
	}
	state.timeline.cursorPosition = 2600;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	await tick();
	state.timeline.cursorPosition = 2850;
	await tick();
	state.videoPreview.isPlaying = false;
	await tick();
	for (const tab of [
		ProjectEditorTabs.Style,
		ProjectEditorTabs.Animations,
		ProjectEditorTabs.VideoEditor
	]) {
		state.currentTab = tab;
		await tick();
		expect(clip.hasBeenVerified).toBe(false);
		expect(clip.needsReview).toBe(true);
	}
	expect(getProjectSession(project).history.canUndo).toBe(false);
	state.timeline.cursorPosition = 1000;
	await tick();
	state.timeline.cursorPosition = 3100;
	await tick();
	expect(clip.hasBeenVerified).toBe(true);
});

it('minimizes either video panel only on release below its minimum width', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const { container } = render(ProjectEditor);
	container.style.height = '842px';
	await tick();
	const editor = container.querySelector('.video-editor')!;
	for (const side of ['start', 'end']) {
		const divider = editor.querySelector('.split-' + side)!;
		const selector = '.panel-' + side + ':not(.rail)';
		const width = editor.querySelector(selector)!.getBoundingClientRect().width;
		const clientX = side === 'start' ? 100 : 1300;
		divider.dispatchEvent(new PointerEvent('pointerdown', { clientX: 700, bubbles: true }));
		document.dispatchEvent(new PointerEvent('pointermove', { clientX }));
		await tick();
		const overlay = editor.querySelector('.reduce')!;
		expect(overlay.textContent).toContain('Minimize');
		const panel = editor.querySelector(selector)!.getBoundingClientRect();
		expect(Math.abs(overlay.getBoundingClientRect().left - panel.left)).toBeLessThan(2);
		expect(overlay.getBoundingClientRect().width).toBeCloseTo(panel.width, 0);
		expect(editor.querySelector('button.rail')).toBeNull();
		document.dispatchEvent(new PointerEvent('pointermove', { clientX: 700 }));
		await tick();
		expect(editor.querySelector('.reduce')).toBeNull();
		document.dispatchEvent(new PointerEvent('pointermove', { clientX }));
		document.dispatchEvent(new PointerEvent('pointerup', { clientX }));
		await tick();
		editor.querySelector<HTMLButtonElement>('button.rail.panel-' + side)!.click();
		await tick();
		expect(editor.querySelector(selector)!.getBoundingClientRect().width).toBe(width);
	}
});

it('retains the collapsed video panels independently of Style and restores both locally', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.VideoEditor;
	const { container } = render(ProjectEditor);
	container.style.height = '842px';
	const tabs = container.querySelector<HTMLElement>('.media-dock nav')!;
	expect(tabs.querySelector('.icon-button')).toBeNull();
	const active = tabs.querySelector<HTMLElement>('[aria-pressed=true]')!;
	expect(
		Math.abs(tabs.getBoundingClientRect().bottom - active.getBoundingClientRect().bottom)
	).toBeLessThanOrEqual(1);
	await panelAction(container, false, true);
	await panelAction(container, true, true);
	await tick();
	expect(container.querySelectorAll('.video-editor button.rail')).toHaveLength(2);
	expect(container.querySelector<HTMLElement>('.timeline-row')!.offsetWidth).toBe(1440);
	state.currentTab = ProjectEditorTabs.Style;
	await tick();
	expect(container.querySelector('.style-editor button.rail')).toBeNull();
	state.currentTab = ProjectEditorTabs.VideoEditor;
	await tick();
	const rails = container.querySelectorAll<HTMLButtonElement>('.video-editor button.rail');
	expect(rails).toHaveLength(2);
	rails.forEach((button) => button.click());
	await tick();
	expect(container.querySelector('.video-editor button.rail')).toBeNull();
	expect(!!container.querySelector('.extend-start')).toBe(true);
	expect(container.querySelector<HTMLElement>('.timeline-row')!.offsetWidth).toBe(1137);
});

it.each(['recitation', 'speech'] as const)(
	'fits every desktop panel layout without moving the %s preview',
	async (kind) => {
		const speech = kind === 'speech';
		await page.viewport(speech ? 1024 : 1440, speech ? 768 : 900);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = speech
			? await ProjectService.createEmptyProject({
					name: 'Layout',
					kind,
					videoDimensions: { width: 1920, height: 1080 }
				})
			: decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		const state = project.projectEditorState;
		state.currentTab = ProjectEditorTabs.VideoEditor;
		const { container } = render(ProjectEditor);
		container.style.height = 'calc(100dvh - 58px)';
		if (speech) {
			loadLocale('ar');
			setLocale('ar');
			container.dir = 'rtl';
			container.classList.add('theme-polar-ice');
		}
		try {
			for (const [tab, initial] of [
				[ProjectEditorTabs.VideoEditor, 1],
				[ProjectEditorTabs.Style, 3],
				[ProjectEditorTabs.Animations, 3],
				[ProjectEditorTabs.SubtitlesEditor, 0],
				[ProjectEditorTabs.Export, 0]
			] as const) {
				state.currentTab = tab;
				await tick();
				if (!speech && tab === ProjectEditorTabs.SubtitlesEditor)
					container
						.querySelector<HTMLButtonElement>('.panel-transport button[aria-pressed]:last-child')
						?.click();
				await new Promise(requestAnimationFrame);
				await new Promise(requestAnimationFrame);
				expect(container.querySelector('.panel-extension')).toBeNull();
				expect(!!container.querySelector('.extend-start')).toBe(!!(initial & 1));
				expect(!!container.querySelector('.extend-end')).toBe(!!(initial & 2));
				const preview = container.querySelector<HTMLElement>('#preview')!;
				const frame = preview.getBoundingClientRect().toJSON();
				if (tab === ProjectEditorTabs.Style || tab === ProjectEditorTabs.Animations) {
					const tools = container.querySelector('.style-tools')!.getBoundingClientRect();
					expect(tools.bottom).toBeLessThanOrEqual(frame.top);
				}
				const timeline = container.querySelector<HTMLElement>('.timeline-row')!;
				const grid = container.querySelector<HTMLElement>('.timeline-layout')!;
				for (const mask of [0, 1, 3, 2]) {
					if (!!container.querySelector('.extend-start') !== !!(mask & 1))
						await panelAction(container, false);
					if (!!container.querySelector('.extend-end') !== !!(mask & 2))
						await panelAction(container, true);
					await tick();
					await new Promise(requestAnimationFrame);
					expect(container.querySelector('#preview')).toBe(preview);
					expect(preview.getBoundingClientRect().toJSON()).toEqual(frame);
					expect(container.querySelector('.timeline-row')).toBe(timeline);
					const left = grid
						.querySelector<HTMLElement>('.panel-start,.left')!
						.getBoundingClientRect();
					const right = grid
						.querySelector<HTMLElement>('.panel-end,.output-stack')!
						.getBoundingClientRect();
					const row = timeline.getBoundingClientRect();
					expect(row.width).toBe(
						grid.clientWidth - (mask & 1 ? left.width + 1 : 0) - (mask & 2 ? right.width + 1 : 0)
					);
					expect(row.left).toBe(
						speech ? (mask & 2 ? right.right + 1 : 0) : mask & 1 ? left.right + 1 : 0
					);
					expect(left.bottom === row.bottom).toBe(!!(mask & 1));
					expect(right.bottom === row.bottom).toBe(!!(mask & 2));
					const tools = timeline.querySelector<HTMLElement>('.timeline-toolbar,.range-tools')!;
					expect(tools.scrollWidth).toBeLessThanOrEqual(tools.clientWidth + 1);
				}
				await panelAction(container, false, true);
				await panelAction(container, true, true);
				expect(grid.querySelectorAll('button.rail')).toHaveLength(2);
				expect(timeline.offsetWidth).toBe(grid.clientWidth);
				for (const rail of grid.querySelectorAll<HTMLButtonElement>('button.rail')) rail.click();
				await tick();
				expect(grid.querySelectorAll('button.rail')).toHaveLength(0);
				expect(container.querySelector('.extend-end')).toBeTruthy();
			}
			state.export.selectedChoice = 'images';
			await tick();
			expect(!!container.querySelector('.extend-end')).toBe(true);
			expect(!!container.querySelector('.extend-start')).toBe(false);
			state.export.selectedChoice = 'subtitles';
			await tick();
			expect(container.querySelector('.panel-extension')).toBeNull();
			state.currentTab = ProjectEditorTabs.Translations;
			await tick();
			expect(container.querySelector('.panel-extension')).toBeNull();
			state.currentTab = ProjectEditorTabs.VideoEditor;
			for (const [width, height] of [
				[390, 844],
				[844, 390]
			]) {
				await page.viewport(width, height);
				await expect.poll(() => container.querySelector('.timeline-layout')).toBeNull();
				expect(container.querySelector('.timeline-layout')).toBeNull();
			}
			expect(getProjectSession(project).history.canUndo).toBe(false);
		} finally {
			setLocale('en');
		}
	},
	30000
);

it('keeps the visible playhead anchored and shares only sizes across desktop workspaces', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Style;
	state.timeline.zoom = 60;
	state.timeline.cursorPosition = 18000;
	state.timeline.scrollX = 860;
	render(TitleBar);
	const { container } = render(ProjectEditor);
	container.style.height = '842px';
	const tracks = container.querySelector<HTMLElement>('#timeline')!;
	await expect.poll(() => tracks.scrollLeft).toBe(860);
	const cursor = container.querySelector<HTMLElement>('.playhead-ruler')!;
	const x = cursor.getBoundingClientRect().left;
	await panelAction(container, false);
	await expect.poll(() => cursor.getBoundingClientRect().left).toBeCloseTo(x, 0);
	expect(tracks.scrollLeft).toBe(557);
	expect(state.timeline.zoom).toBe(60);
	expect(state.timeline.cursorPosition).toBe(18000);
	const layout = globalState.settings!.persistentUiState.projectEditorLayout;
	expect(layout.styleExtensions).toBe(2);
	expect(layout.animationExtensions).toBe(3);
	container
		.querySelector<HTMLElement>('[data-testid="timeline-height-resizer"]')!
		.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
	container
		.querySelector<HTMLElement>('[data-testid="style-panel-resizer"]')!
		.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	state.currentTab = ProjectEditorTabs.Animations;
	await tick();
	expect(container.querySelector<HTMLElement>('.panel-start')!.offsetWidth).toBe(322);
	expect(container.querySelector<HTMLElement>('.timeline-row')!.offsetHeight).toBe(326);
	await page.viewport(1024, 768);
	await expect
		.poll(() => container.querySelector<HTMLElement>('.panel-start')!.offsetWidth)
		.toBe(292);
	expect(layout.videoEditorPanelWidth).toBe(322);
	await page.viewport(1440, 900);
	await expect
		.poll(() => container.querySelector<HTMLElement>('.panel-start')!.offsetWidth)
		.toBe(322);
	state.currentTab = ProjectEditorTabs.Style;
	await tick();
	expect(container.querySelector<HTMLElement>('.panel-start')!.offsetWidth).toBe(322);
	expect(!!container.querySelector('.extend-start')).toBe(false);
	document.querySelector<HTMLButtonElement>('.project > [aria-expanded]')!.click();
	await tick();
	Array.from(document.querySelectorAll<HTMLButtonElement>('.project .popup > button'))
		.find((button) => button.textContent?.includes('Reset layout'))!
		.click();
	await tick();
	expect(globalState.settings!.persistentUiState.projectEditorLayout).toEqual(
		DEFAULT_PROJECT_EDITOR_LAYOUT
	);
	expect(!!container.querySelector('.extend-start')).toBe(true);
	expect(getProjectSession(project).history.canUndo).toBe(false);
});

it.each(['video', 'subtitles', 'project', 'images'])(
	'does not verify a Speech subtitle on return from %s after keyboard navigation',
	async (choice) => {
		await page.viewport(1440, 900);
		await prepareEditor();
		const project = await ProjectService.createEmptyProject({
			name: 'Speech',
			kind: 'speech',
			videoDimensions: { width: 1920, height: 1080 }
		});
		globalState.currentProject = project;
		const clip = new SpeechClip(2000, 4000, 'Speech sample');
		clip.hasBeenVerified = false;
		clip.needsReview = true;
		globalState.getSpeechTrack.clips = [clip];
		const state = project.projectEditorState;
		state.currentTab = ProjectEditorTabs.VideoEditor;
		render(TitleBar);
		const { container } = render(ProjectEditor);
		container.style.height = '842px';
		const toggle = document.querySelector<HTMLButtonElement>('#export-mode')!;
		toggle.click();
		await tick();
		expect(
			Array.from(document.querySelectorAll('nav [data-choice]'), (el) =>
				el.getAttribute('data-choice')
			)
		).toEqual(['video', 'subtitles', 'project', 'images']);
		document.querySelector<HTMLButtonElement>(`nav [data-choice="${choice}"]`)!.click();
		await tick();
		expect(state.export.selectedChoice).toBe(choice);
		await userEvent.keyboard('{ArrowUp}');
		await tick();
		expect(state.timeline.cursorPosition).toBeGreaterThanOrEqual(clip.startTime);
		expect(state.timeline.cursorPosition).toBeLessThan(clip.endTime);
		await tick();
		expect(clip.hasBeenVerified).toBe(false);
		toggle.click();
		await tick();
		expect(clip.hasBeenVerified).toBe(false);
		expect(clip.needsReview).toBe(true);
		expect(getProjectSession(project).history.canUndo).toBe(false);
	}
);

it('keeps the end handle under the pointer during a drag in fit mode', async () => {
	await page.viewport(1440, 900);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	// Le média continue après le dernier sous-titre.
	project.content.timeline.getSubtitleTrack().clips.splice(2);

	render(TitleBar);
	const { container } = render(ProjectEditor);
	container.style.height = '842px';
	const toggle = document.querySelector<HTMLButtonElement>('#export-mode')!;

	toggle.click();
	await tick();

	const rail = container.querySelector<HTMLElement>('.rail')!;
	await expect.poll(() => rail.offsetWidth).toBeGreaterThan(1100);
	const opts = globalState.getExportState;
	const duration = project.content.timeline.getLongestTrackDuration().ms;
	opts.exportRangeMode = 'time';
	opts.videoStartTime = 0;
	opts.videoEndTime = duration;
	await tick();
	await new Promise(requestAnimationFrame);
	const start = rail.querySelector<HTMLButtonElement>('[data-edge="start"]')!;
	const end = rail.querySelector<HTMLButtonElement>('[data-edge="end"]')!;
	const first = start.getBoundingClientRect();
	expect(first.right).toBeCloseTo(rail.getBoundingClientRect().left, 0);
	expect(document.elementFromPoint(first.left + 5, first.top + 10)).toBe(start);
	/** @returns {number} Position de la poignée dans le document. */
	const edgeX = () => end.getBoundingClientRect().x;
	const x = edgeX();

	// Vitest peut réduire son iframe. Chromium reçoit les coordonnées du document parent.
	const frame = window.frameElement?.getBoundingClientRect();
	const zoom = frame ? frame.width / innerWidth : 1;
	const session = cdp();
	/** @param {string} type Phase du geste. @param {number} dx Déplacement en pixels. @returns {Promise<unknown>} Envoi à Chromium. */
	const drag = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', dx: number) =>
		session.send('Input.dispatchMouseEvent', {
			type,
			button: 'left',
			buttons: type === 'mouseReleased' ? 0 : 1,
			clickCount: 1,
			x: (frame?.x ?? 0) + (x + 10 + dx) * zoom,
			y: (frame?.y ?? 0) + (end.getBoundingClientRect().y + 30) * zoom
		});
	const width = rail.offsetWidth;
	await drag('mousePressed', 0);
	try {
		await drag('mouseMoved', -150);
		await new Promise(requestAnimationFrame);
		expect(rail.offsetWidth).toBe(width);
		await drag('mouseMoved', -300);
		await tick();
		await new Promise(requestAnimationFrame);
		expect(rail.offsetWidth).toBe(width);
		expect(opts.videoEndTime).toBeLessThan(duration);
		expect(Math.abs(edgeX() - (x - 300))).toBeLessThan(8);
	} finally {
		await drag('mouseReleased', -300);
	}
	// Le cadrage automatique conserve toute la durée du montage au relâchement.
	await tick();
	await new Promise(requestAnimationFrame);
	expect(rail.offsetWidth).toBe(width);
	expect(Math.abs(edgeX() - (x - 300))).toBeLessThan(8);
	opts.videoStartTime = 1000;
	opts.skipRanges = [{ startTime: 3000, endTime: 5000 }];
	await tick();
	const frameBox = rail.querySelector('.range-frame')!.getBoundingClientRect();
	const skipBox = rail.querySelector('.cut:not(.outside)')!.getBoundingClientRect();
	expect(frameBox.left).toBeGreaterThan(rail.getBoundingClientRect().left);
	expect(frameBox.right).toBeLessThan(rail.getBoundingClientRect().right);
	for (const handle of rail.querySelectorAll<HTMLButtonElement>('[data-edge]')) {
		const box = handle.getBoundingClientRect();
		const start = handle.dataset.edge === 'start';
		if (handle.hasAttribute('data-skip')) {
			expect(box.top).toBeGreaterThan(skipBox.top);
			expect(box.bottom).toBeLessThan(skipBox.bottom);
			if (start) expect(box.left).toBeCloseTo(skipBox.left, 0);
			else expect(box.right).toBeCloseTo(skipBox.right, 0);
		} else {
			expect(box.height).toBe(rail.getBoundingClientRect().height);
			if (start) expect(box.right).toBeCloseTo(frameBox.left, 0);
			else expect(box.left).toBeCloseTo(frameBox.right, 0);
		}
	}
	expect(container.querySelector('.fit')?.ariaPressed).toBe('true');

	// La lecture a pu déplacer la vue depuis le dernier zoom manuel.
	const tracks = container.querySelector<HTMLElement>('#timeline')!;
	container.querySelector<HTMLButtonElement>('.zoom button:last-child')!.click();
	await new Promise(requestAnimationFrame);
	tracks.scrollLeft = 50;
	tracks.dispatchEvent(new Event('scroll'));
	const skipEnd = rail.querySelector<HTMLButtonElement>('[data-skip="0"][data-edge=end]')!;
	vi.spyOn(rail, 'setPointerCapture').mockImplementation(() => {});
	skipEnd.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 500 }));
	rail.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 540 }));
	await tick();
	expect(opts.skipRanges[0].endTime).toBeGreaterThan(5000);
	expect(tracks.scrollLeft).toBe(50);
	rail.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true }));
	await new Promise(requestAnimationFrame);
	expect(tracks.scrollLeft).toBe(50);

	opts.skipRanges.unshift({ startTime: 1500, endTime: 2000 });
	await tick();
	const cut = rail.querySelectorAll('.cut:not(.outside)')[1].getBoundingClientRect();
	const clientX = cut.left + cut.width / 2;
	const clientY = cut.top + cut.height / 2;
	document
		.elementFromPoint(clientX, clientY)!
		.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2, clientX, clientY }));
	await tick();
	const remove = document.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
	expect(remove.textContent).toContain('Remove skip');
	remove.click();
	expect(opts.skipRanges).toEqual([{ startTime: 1500, endTime: 2000 }]);
});
it('a 5 px drag moves a proportionally reduced divider by 5 px', async () => {
	await page.viewport(1024, 800);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const layout = globalState.settings!.persistentUiState.projectEditorLayout;
	layout.videoEditorPanelWidth = 390;
	layout.inspectorWidth = 435;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	const { container } = render(ProjectEditor);
	container.style.height = '742px';
	await tick();
	const grip = container.querySelector<HTMLElement>('[data-testid="video-panel-resizer"]')!;
	/** @returns {number} Largeur présentée par le séparateur. */
	const getWidth = () => Number(grip.getAttribute('aria-valuenow'));
	const start = getWidth();
	expect(start).toBe(254);
	grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: start, bubbles: true }));
	document.dispatchEvent(new PointerEvent('pointermove', { clientX: start - 5 }));
	document.dispatchEvent(new PointerEvent('pointerup', { clientX: start - 5 }));
	await tick();
	const other = container.querySelector<HTMLElement>('[data-testid="inspector-resizer"]')!;
	expect(getWidth()).toBeCloseTo(start - 5, 0);
	expect(other.getAttribute('aria-valuenow')).toBe('288');
	container.dir = 'rtl';
	other.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
	await tick();
	expect(other.getAttribute('aria-valuenow')).toBe('268');
	expect(getWidth()).toBe(249);
	grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
	await tick();
	expect(getWidth()).toBe(220);
	grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
	await tick();
	expect(getWidth()).toBe(274);
	await page.viewport(1440, 900);
	await expect.poll(() => Number(grip.getAttribute('aria-valuemax'))).toBe(560);
	expect(getWidth()).toBe(274);
	expect(other.getAttribute('aria-valuenow')).toBe('268');
});
it('allows vertical touch scrolling over both headers and clip bodies in mobile export without seeking during a swipe or pinch', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.VideoEditor;
	for (const kind of [TrackType.Audio, TrackType.Video] as const)
		for (let i = 0; i < 9; i++) project.content.timeline.tracks.push(new AssetTrack(kind));
	render(TitleBar);
	const { container } = render(ProjectEditor);
	container.style.height = '780px';
	document.querySelector<HTMLButtonElement>('#export-mode')!.click();
	await expect
		.poll(() => container.querySelector<HTMLElement>('[data-pane="picture"]')?.clientHeight ?? 0)
		.toBeGreaterThan(40);
	const pane = container.querySelector<HTMLElement>('[data-pane="picture"]')!;
	const audio = container.querySelector<HTMLElement>('[data-pane="audio"]')!;
	const cursor = project.projectEditorState.timeline.cursorPosition;
	// Vitest peut réduire son iframe. Chromium reçoit les coordonnées du document parent.
	const frame = window.frameElement?.getBoundingClientRect();
	const session = cdp();
	/** @param {number} n Délai en ms. @returns {Promise<void>} Attente des événements natifs. */
	const wait = (n: number) => new Promise<void>((resolve) => setTimeout(resolve, n));
	const zoom = frame ? frame.width / innerWidth : 1;
	/** @param {number} x Abscisse. @param {number} y Ordonnée. @returns {{x:number,y:number}} Point dans la fenêtre Chromium. */
	const point = (x: number, y: number) => ({
		x: (frame?.x ?? 0) + x * zoom,
		y: (frame?.y ?? 0) + y * zoom
	});
	/** @param {HTMLElement} pane Groupe de pistes. @param {number} x Abscisse. @returns {Promise<number>} Décalage après le balayage. */
	const swipe = async (pane: HTMLElement, x: number) => {
		const start = pane.getBoundingClientRect().bottom - 20;
		pane.scrollTop = 0;
		await wait(100);
		await session.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [point(x, start)]
		});
		for (let i = 1; i <= 8; i++) {
			await session.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [point(x, start - i * 14)]
			});
			await wait(28);
		}
		await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await wait(350);
		return pane.scrollTop;
	};
	expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight);
	const body = await swipe(pane, 186);
	const header = await swipe(pane, 34);
	expect(header).toBeGreaterThan(0);
	expect(body).toBeGreaterThan(0);
	expect(await swipe(audio, 186)).toBeGreaterThan(0);
	expect(project.projectEditorState.timeline.cursorPosition).toBe(cursor);
	const y = pane.getBoundingClientRect().bottom - 20;
	const rail = container.querySelector<HTMLElement>('.rail')!;
	const width = rail.offsetWidth;
	const opts = globalState.getExportState;
	const end = opts.videoEndTime;
	await session.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [point(155, y), point(225, y)]
	});
	await session.send('Input.dispatchTouchEvent', {
		type: 'touchMove',
		touchPoints: [point(100, y), point(280, y)]
	});
	await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect.poll(() => rail.offsetWidth).toBeGreaterThan(width * 2);
	expect(project.projectEditorState.timeline.cursorPosition).toBe(cursor);
	expect(opts.videoEndTime).toBe(end);
	await session.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [point(205, y)]
	});
	await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect.poll(() => project.projectEditorState.timeline.cursorPosition).toBeGreaterThan(0);
});

it('remembers the last inertial scroll position when returning to the export timeline', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	const state = project.projectEditorState;
	state.currentTab = ProjectEditorTabs.Export;
	const { container } = render(ProjectEditor);
	container.style.height = '780px';
	const tracks = container.querySelector<HTMLElement>('#timeline')!;
	await expect.poll(() => tracks.clientWidth).toBe(390);
	for (let i = 0; i < 4; i++) {
		container.querySelector<HTMLButtonElement>('.zoom button:last-child')!.click();
		await tick();
	}
	await expect.poll(() => tracks.scrollWidth).toBeGreaterThan(600);
	tracks.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
	tracks.scrollLeft = 80;
	tracks.dispatchEvent(new Event('scroll'));
	tracks.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
	// La dernière notification du moteur de défilement arrive après le lever du doigt.
	tracks.scrollLeft = 170;
	tracks.dispatchEvent(new Event('scroll'));
	tracks.dispatchEvent(new Event('scrollend'));
	state.export.selectedChoice = 'project';
	await tick();
	state.export.selectedChoice = 'video';
	await expect.poll(() => container.querySelector('#timeline')?.scrollLeft).toBe(170);
});

it.each([1440, 390])(
	'adds screen effects independently of the text target at %i px',
	async (width) => {
		await page.viewport(width, width === 390 ? 844 : 900);
		await prepareEditor();
		const project = decodeProject(JSON.parse(tutorial));
		project.content.timeline.getSubtitleTrack().clips = [];
		globalState.currentProject = project;
		project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
		const editor = render(ProjectEditor);
		editor.container.style.height = 'calc(100vh - 40px)';
		render(TitleBar);
		await tick();
		const root = editor.container;
		await pressPanel(root, '[data-studio="-4"]');

		expect(root.querySelectorAll('[data-screen]')).toHaveLength(20);
		// Exercise every control set in both layouts before testing the layer actions.
		const kinds = Array.from(
			root.querySelectorAll<HTMLButtonElement>('[data-screen]'),
			(el) => el.dataset.screen!
		);
		for (const kind of kinds) {
			root.querySelector<HTMLButtonElement>('[data-screen="' + kind + '"]')!.click();
			await tick();
			const effect = project.content.screenEffects[globalState.overlayOrder.at(-1)!];
			expect(effect.kind).toBe(kind);
			expect(root.querySelector('.library [data-screen]')).toBeNull();
			expect(root.querySelector('[data-gallery]')?.textContent).toContain('Add');
			const first = root.querySelector<HTMLInputElement>(
				'.screen-inspector details:first-of-type input[type=checkbox]'
			)!;
			expect(first.type).toBe('checkbox');
			expect(first.checked).toBe(false);
			expect(
				root.querySelectorAll('.screen-inspector details:nth-of-type(2) .setting')
			).toHaveLength(Object.keys(effect.controls).length);
			expect(getProjectSession(project).history.undo()).toBe(true);
			await tick();
			expect(root.querySelectorAll('[data-screen]')).toHaveLength(20);
		}
		const button = root.querySelector<HTMLButtonElement>('[data-screen="glass"]')!;
		if (width === 1440) {
			await userEvent.hover(button);
			await tick();
			await expect.poll(() => screenPreview.effect).toMatchObject({ kind: 'glass' });
			expect(Object.keys(project.content.screenEffects)).toHaveLength(0);
			await userEvent.hover(root.querySelector<HTMLElement>('.library header')!);
			await tick();
			expect(screenPreview.effect).toBeUndefined();
		} else {
			const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 5 };
			button.dispatchEvent(new PointerEvent('pointerdown', touch));
			await expect.poll(() => screenPreview.held).toMatchObject({ kind: 'glass' });
			expect(button.ariaPressed).toBe('false');
			expect(getComputedStyle(button.querySelector('img')!).pointerEvents).toBe('none');
			button.dispatchEvent(new PointerEvent('pointerup', touch));
			button.dispatchEvent(new PointerEvent('click', { ...touch, detail: 1 }));
			expect(screenPreview.held).toBeUndefined();
			expect(screenPreview.effect).toBeUndefined();
			expect(Object.keys(project.content.screenEffects)).toHaveLength(0);
		}
		button.click();
		await tick();
		await pressPanel(root, '[data-gallery]');
		if (width === 390) {
			expect(Object.keys(project.content.screenEffects)).toHaveLength(1);
			expect(root.querySelector('[data-screen="glass"]')?.getAttribute('aria-pressed')).toBe(
				'true'
			);
			await tick();
			await inspectHeldCard(root.querySelector<HTMLButtonElement>('[data-screen="glass"]')!);
			expect(Object.keys(project.content.screenEffects)).toHaveLength(1);
		}

		const id = globalState.overlayOrder.at(-1)!;
		expect(project.content.screenEffects[id].kind).toBe('glass');
		if (width === 1440) {
			await userEvent.hover(root.querySelector<HTMLElement>('[data-screen="glass"]')!);
			await expect.poll(() => screenPreview.effect).toBe(id);
			await userEvent.hover(root.querySelector<HTMLElement>('.library header')!);
			expect(screenPreview.effect).toBeUndefined();
			await pressPanel(root, '.library header button[aria-label="Back"]');
		}
		const timeline = project.projectEditorState.timeline;
		const speed = '[data-screen-field="speed"]';
		const start = timeline.cursorPosition;
		await pressPanel(root, speed + ' .keyframe-toggle');
		expect(root.querySelectorAll(speed + ' .keyframe-nav')).toHaveLength(2);
		timeline.cursorPosition = start + 500;
		await tick();
		await pressPanel(root, speed + ' .keyframe-toggle');
		expect(project.content.screenEffects[id].parameters?.speed).toHaveLength(2);
		await pressPanel(root, speed + ' .keyframe-nav');
		expect(timeline.cursorPosition).toBe(start);
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(getProjectSession(project).history.undo()).toBe(true);
		await tick();
		await pressPanel(root, '.screen-inspector details:first-of-type input[type=checkbox]');
		await tick();
		expect(project.content.screenEffects[id].protect).toBe(true);
		expect(getProjectSession(project).history.undo()).toBe(true);
		await tick();
		expect(project.content.screenEffects[id].protect).toBe(false);
		expect(root.querySelector('.timeline-tracks')?.textContent).not.toContain('Rain on Glass');

		const history = getProjectSession(project).history;
		const timing = root.querySelector<HTMLDetailsElement>(
			'.screen-inspector details:last-of-type'
		)!;
		timing.open = true;
		timing.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
		await tick();
		timing.querySelector<HTMLButtonElement>('.btn-accent')!.click();
		await tick();
		expect(timing.querySelectorAll('input[type=time]')).toHaveLength(4);
		expect(project.content.screenEffects[id].additionalRanges).toHaveLength(1);
		expect(history.undo()).toBe(true);
		expect(history.undo()).toBe(true);
		await tick();
		expect(project.content.screenEffects[id].end).toBeNull();
		await pressPanel(root, '.modes .mode.layers');
		await tick();
		const fxRow = root.querySelector<HTMLButtonElement>('[data-layer="' + id + '"] .name');
		expect(fxRow).toBeTruthy();
		root
			.querySelector<HTMLButtonElement>('[data-layer="' + id + '"] [aria-label^="Hide "]')!
			.click();
		await tick();
		expect(project.content.layerFlags[id].hidden).toBe(true);
		expect(history.undo()).toBe(true);
		await tick();
		expect(project.content.layerFlags[id]?.hidden).toBeFalsy();
		fxRow!.click();
		await tick();
		expect(root.querySelector('.screen-inspector')).toBeTruthy();
		expect(history.undo()).toBe(true);
		await tick();
		expect(project.content.screenEffects[id]).toBeUndefined();
		expect(history.redo()).toBe(true);
		await tick();
		expect(globalState.overlayOrder.at(-1)).toBe(id);
		expect(project.content.screenEffects[id].kind).toBe('glass');
		if (width === 1440) {
			await pressPanel(root, '[data-gallery]');
			const preset = root.querySelector<HTMLButtonElement>('.screens button:has(.cover)')!;
			preset.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
			await expect.poll(() => screenPreview.preset?.map((fx) => fx.kind)).toEqual(['fog', 'rain']);
			expect(Object.keys(project.content.screenEffects)).toEqual([id]);
			preset.dispatchEvent(new PointerEvent('pointerleave'));
			expect(screenPreview.preset).toBeUndefined();
			const confirm = vi.spyOn(ModalManager, 'confirmModal');
			confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
			preset.click();
			await tick();
			expect(Object.keys(project.content.screenEffects)).toEqual([id]);
			preset.click();
			await tick();
			expect(confirm).toHaveBeenCalledTimes(2);
			confirm.mockRestore();
			expect(Object.values(project.content.screenEffects).map((fx) => fx.kind)).toEqual([
				'fog',
				'rain'
			]);
			history.undo();
			await tick();
			await pressPanel(root, '[data-gallery]');
			const restored = root.querySelector<HTMLButtonElement>('[data-screen="glass"]')!;
			expect(project.content.screenEffects[id].kind).toBe('glass');
			project.content.layerFlags[id] = { locked: true, hidden: false };
			await tick();
			expect(restored.parentElement!.querySelector('.deselect')).toBeNull();
			project.content.layerFlags[id].locked = false;
			await tick();
			restored.parentElement!.querySelector<HTMLButtonElement>('.deselect')!.click();
			await tick();
			expect(project.content.screenEffects[id]).toBeUndefined();
		}
	}
);
/** @param {HTMLElement} card Effet appliqué. @returns {Promise<void>} Ouvre ses réglages via le menu tactile. */
async function inspectHeldCard(card: HTMLElement): Promise<void> {
	const touch = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7 };
	card.dispatchEvent(new PointerEvent('pointerdown', touch));
	const options = '.context-menu [role=menuitem]';
	await expect.poll(() => document.querySelectorAll(options).length).toBe(2);
	card.dispatchEvent(new PointerEvent('pointerup', touch));
	card.dispatchEvent(new PointerEvent('click', { ...touch, detail: 1 }));
	await tick();
	const items = document.querySelectorAll<HTMLButtonElement>(options);
	expect(items).toHaveLength(2);
	expect(items[1].textContent).toContain('Inspector');
	items[1].click();
	await tick();
}

/** @param {ProjectEditorTabs} tab Espace initial. @param {boolean} speech Ouvrir un projet de discours. @param {number} width Largeur de la fenêtre. @returns {Promise<HTMLElement>} Éditeur affiché. */
async function openPanelFixture(
	tab: ProjectEditorTabs,
	speech = false,
	width = 390
): Promise<HTMLElement> {
	await page.viewport(width, 844);
	await prepareEditor();
	await QPCFontProvider.loadLayout('2');
	const project = speech
		? await ProjectService.createEmptyProject({
				name: 'Panels',
				kind: 'speech',
				videoDimensions: { width: 1920, height: 1080 }
			})
		: decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = tab;
	const { container } = render(ProjectEditor);
	container.style.height = '100dvh';
	await tick();
	return container;
}

it.each([390, 1440])(
	'marks missing words and verses in red from subtitle tools at %i',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor, false, width);
		const project = globalState.currentProject!;
		const track = project.content.timeline.getRecitationTrack();
		track.clips = [
			new SubtitleClip(0, 1000, 112, 1, 0, 0, 'قل', [], false, false),
			new SubtitleClip(1000, 2000, 112, 1, 2, 3, 'الله أحد', [], false, true),
			new SubtitleClip(2000, 3000, 112, 3, 0, 3, 'لم يلد ولم يولد', [], true, true),
			new SubtitleClip(3000, 4000, 112, 4, 0, 1, 'ولم يكن', [], false, false)
		];
		const [first, second] = globalState.getSubtitleClips;
		first.hasBeenVerified = true;
		second.needsLongReview = true;
		const { prepare, rank, reveal } = await import('$lib/components/shell/search/navigate');
		const { entries, index } = prepare('en', width === 390, false);
		const [card] = rank('missing verses', entries, index);
		expect(card.id).toBe('editor.captionDesk.gaps');
		expect(await reveal(card)).toBe(true);
		const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button.action')).find(
			(el) => el.textContent?.includes(card.title)
		)!;
		track.locked = true;
		await tick();
		expect(button.disabled).toBe(true);
		track.locked = false;
		await tick();
		const before = encodeProject(project).content;
		expect(first.needsCoverageReview).toBe(false);
		button.click();
		await expect.poll(() => first.needsCoverageReview).toBe(true);
		expect(globalState.getSubtitleClips.map((c) => c.needsCoverageReview)).toEqual([
			true,
			true,
			true,
			false
		]);
		expect(first.hasBeenVerified).toBe(false);
		expect(second.needsLongReview).toBe(true);
		if (width === 1440)
			expect(
				root.querySelector('[data-subtitle-id="' + first.id + '"].ai-coverage-gap')
			).toBeTruthy();
		expect(getProjectSession(project).history.undo()).toBe(true);
		expect(encodeProject(project).content).toEqual(before);
	}
);

it('keeps the active timing draft when search targets another tab', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor, false, 1440);
	const { enterManualWordByWordEdit } = await import('$lib/services/translations/WbwHelper');
	const { prepare, reveal } = await import('$lib/components/shell/search/navigate');
	const card = prepare('en', false, false).entries.find((d) => d.id === 'motion:freeCamera')!;
	const project = globalState.currentProject!;
	const clip = globalState.getSubtitleClips[0] as SubtitleClip;
	expect(await enterManualWordByWordEdit(clip)).toBe(true);
	await tick();
	const cut = root.querySelector<HTMLButtonElement>('.cut')!;
	cut.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
	await tick();
	const discard = vi.spyOn(ModalManager, 'confirmModal').mockResolvedValue(true);
	expect(await reveal(card)).toBe(false);
	expect(discard).not.toHaveBeenCalled();
	expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.SubtitlesEditor);
	expect(globalState.shared.wbwEdit.active).toBe(true);
	expect(await globalState.shared.wbwEdit.requestClose!()).toBe(true);
	expect(discard).toHaveBeenCalledOnce();
	expect(await reveal(card)).toBe(true);
	expect(globalState.shared.wbwEdit.active).toBe(false);
});

/** @param {HTMLElement} root Éditeur. @param {string} label Commande de la sélection. @returns {Promise<void>} Exécute une action du menu. */
async function studioAction(root: HTMLElement, label: string): Promise<void> {
	await pressPanel(root, '[data-studio-selection] [aria-haspopup="menu"]');
	const item = Array.from(
		document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]')
	).find((el) => el.textContent?.trim() === label);
	expect(item, label).toBeTruthy();
	item!.click();
	await tick();
}
/** @param {HTMLElement} root Éditeur. @param {string} selector Bouton. @param {number} index Position. @returns {Promise<void>} Vue mise à jour. */
async function pressPanel(root: HTMLElement, selector: string, index = 0): Promise<void> {
	const button = root.querySelectorAll<HTMLButtonElement>(selector)[index];
	expect(button).toBeTruthy();
	button.click();
	await tick();
}

it.each([false, true])(
	'follows playback without changing the editing selection (speech %s)',
	async (speech) => {
		const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor, speech);
		await page.viewport(1440, 900);
		const project = globalState.currentProject!;
		if (speech)
			globalState.getSpeechTrack.clips = [
				new SpeechClip(0, 2000, 'First'),
				new SpeechClip(2000, 4000, 'Next')
			];
		const [first, next] = speech ? globalState.getSpeechClips : globalState.getSubtitleClips;
		const state = project.projectEditorState;
		const target = `[data-${speech ? 'transcript' : 'subtitle'}-id="${next.id}"]`;
		await expect.poll(() => !!root.querySelector(target)).toBe(true);
		const center = vi.spyOn(root.querySelector<HTMLElement>(target)!, 'scrollIntoView');
		state.subtitlesEditor.editSubtitle = first;
		state.timeline.cursorPosition = next.startTime + 10;
		state.videoPreview.isPlaying = true;
		await expect.poll(() => center.mock.calls.length).toBeGreaterThan(0);
		expect(state.subtitlesEditor.editSubtitle?.id).toBe(first.id);
		state.videoPreview.isPlaying = false;
	}
);

it.each([false, true])(
	'opens Style effect settings on reselection without reapplying (speech %s)',
	async (speech) => {
		const root = await openPanelFixture(ProjectEditorTabs.Style, speech);

		await pressPanel(root, '[data-family="background"]');
		const card = '.library .card:not(.none):not(.custom)';
		await pressPanel(root, card);
		const history = getProjectSession(globalState.currentProject!).history;
		const revision = history.mutation;
		expect(root.querySelector('.dock [data-effect-property="background-color"]')).toBeTruthy();
		await pressPanel(root, '[data-gallery]');
		await inspectHeldCard(root.querySelector<HTMLElement>(card)!);
		expect(root.querySelector('.dock [data-effect-property="background-color"]')).toBeTruthy();
		expect(history.mutation).toBe(revision);
	}
);

it.each([390, 1440])(
	'centers Free Camera and loops visible camera thumbnails at %i',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Animations);
		await page.viewport(width, 844);
		await pressPanel(root, '[data-studio="-2"]');
		expect(root.querySelectorAll('.camera .sample')).toHaveLength(18);
		const strip = root.querySelector<HTMLElement>('[data-animation="motion:freeCamera"] .strip')!;
		const icon = strip
			.querySelector<HTMLElement>('.material-icons-outlined')!
			.getBoundingClientRect();
		const box = strip.getBoundingClientRect();
		expect(icon.height).toBeGreaterThan(0);
		expect(Math.abs(icon.left + icon.right - box.left - box.right)).toBeLessThan(2);
		expect(Math.abs(icon.top + icon.bottom - box.top - box.bottom)).toBeLessThan(2);
		const images = root.querySelectorAll<HTMLImageElement>(
			'.library [data-animation^="motion:"] img'
		);
		expect(images).toHaveLength(17);
		const first = images[0],
			last = images[images.length - 1];
		await expect.poll(() => first.getAnimations()[0]?.playState).toBe('running');
		expect(last.getAnimations()).toHaveLength(0);
		last.parentElement!.scrollIntoView({ block: 'nearest' });
		await expect.poll(() => last.getAnimations()[0]?.playState).toBe('running');
		expect(first.getAnimations()).toHaveLength(0);
		expect(globalState.currentProject!.content.cameraMotion).toHaveLength(0);
	}
);

it.each([390, 1440])(
	'edits independent Free Camera tracks and finds their controls at %i',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Animations);
		await page.viewport(width, 844);
		const project = globalState.currentProject!;
		const { prepare, reveal, requirement } = await import('$lib/components/shell/search/navigate');
		const { entries } = prepare('en', width === 390, false);
		const card = entries.find((d) => d.id === 'motion:freeCamera')!;
		const zoom = entries.find((d) => d.id === 'freeCamera:zoom')!;
		expect(requirement(zoom)).toBeTruthy();
		expect(await reveal(card)).toBe(true);
		await pressPanel(root, '[data-animation="motion:freeCamera"]');
		expect(requirement(zoom)).toBe('');
		expect(await reveal(zoom)).toBe(true);
		expect(root.querySelectorAll('[data-free-field] .keyframe-toggle')).toHaveLength(10);
		for (const field of ['z', 'pitch', 'yaw', 'rotation', 'fov']) {
			const matches = entries.filter((d) => d.id === 'freeCamera:' + field);
			expect(matches).toHaveLength(1);
			expect(await reveal(matches[0])).toBe(true);
		}
		const timeline = project.projectEditorState.timeline;
		timeline.cursorPosition = 500;
		await tick();
		await pressPanel(root, '[data-free-field=zoom] .keyframe-toggle');
		timeline.cursorPosition = 1500;
		await tick();
		const input = root.querySelector<HTMLInputElement>(
			'[data-free-field=zoom] input[type=number]'
		)!;
		input.value = '145';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		const motion = project.content.cameraMotion[0];
		expect(motion.curves).toEqual({
			zoom: [
				{ time: 500, value: 100 },
				{ time: 1500, value: 145 }
			]
		});
		await pressPanel(root, '[data-free-field=zoom] button[aria-label]');
		const easing = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(
			(button) => button.textContent?.trim() === 'Ease in'
		);
		expect(easing).toBeTruthy();
		easing!.click();
		await tick();
		expect(motion.curves?.zoom?.[0].easing).toBe('easeIn');
		await pressPanel(root, '[data-free-field=zoom] .keyframe-nav');
		expect(timeline.cursorPosition).toBe(500);
		await pressPanel(root, '[data-free-field=z] .keyframe-toggle');
		expect(motion.curves?.z).toEqual([{ time: 500, value: 0 }]);
		const drag = getComputedStyle(root.querySelector('[data-free-field=drag]')!);
		expect(drag.alignItems).toBe('center');
		expect(drag.justifyContent).toBe('center');
		await pressPanel(root, '[data-free-field=drag]');
		expect(panelContext(project, 'camera-inspector').dragCamera).toBe(motion);
		await studioAction(root, 'Duplicate');
		expect(panelContext(project, 'camera-inspector').dragCamera).toBeUndefined();
		expect(project.content.cameraMotion[1].curves).toEqual(motion.curves);
		expect(project.content.cameraMotion[1].curves).not.toBe(motion.curves);
	}
);

it('matches a camera card by target before selecting an existing motion', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Animations);
	const project = globalState.currentProject!;
	await pressPanel(root, '[data-studio="-2"]');
	const card = '.library .sample';
	await pressPanel(root, card);
	await pressPanel(root, '[data-gallery]');
	const target = root.querySelector<HTMLButtonElement>('.library button.camera-target')!;
	const labels = get(animationLabels);
	expect(target.textContent?.trim()).toBe(labels.camComposition());
	await userEvent.click(target);
	const options = document.querySelectorAll<HTMLButtonElement>('.context-menu [role=menuitem]');
	expect(options).toHaveLength(3);
	expect(document.querySelector('.context-menu input')).toBeNull();
	expect(options[0].textContent?.trim()).toBe(labels.camBackground());
	await userEvent.keyboard('en');
	expect(document.activeElement).toBe(options[2]);
	expect(target.textContent?.trim()).toBe(labels.camComposition());
	await userEvent.keyboard('{Escape}');
	expect(document.activeElement).toBe(target);
	expect(target.textContent?.trim()).toBe(labels.camComposition());
	await userEvent.click(target);
	await userEvent.keyboard('ba');
	expect(document.activeElement?.textContent?.trim()).toBe(labels.camBackground());
	await userEvent.keyboard('{Enter}');
	await tick();
	expect(target.textContent?.trim()).toBe(labels.camBackground());
	expect(root.querySelector(card)?.ariaPressed).toBe('false');
	await pressPanel(root, card);
	expect(project.content.cameraMotion.map((m) => m.target)).toEqual(['composition', 'background']);
	await pressPanel(root, '[data-gallery]');
	await inspectHeldCard(root.querySelector<HTMLElement>(card)!);
	expect(root.querySelector('.dock button.camera-target')?.textContent?.trim()).toBe(
		labels.camBackground()
	);
	expect(project.content.cameraMotion).toHaveLength(2);
});

it('shows source passages without review controls before adding a translation', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor);
	const project = globalState.currentProject!;
	project.content.projectTranslation.addedTranslationEditions = [];
	project.projectEditorState.currentTab = ProjectEditorTabs.Translations;
	await tick();
	await pressPanel(root, 'main nav button.side');
	expect(root.querySelector('.list .entry')).toBeTruthy();
	expect(root.querySelector('.list progress, .list .search button, .list footer')).toBeNull();
});

it.each([390, 1440])('keeps advanced video settings open across changes at %i', async (width) => {
	const root = await openPanelFixture(ProjectEditorTabs.Export, false, width);
	const panel = root.querySelector<HTMLDetailsElement>('.export-desk .right details')!;
	const summary = panel.querySelector('summary')!;
	if (!panel.open) summary.click();
	await tick();
	const [background, verse, subtitle] =
		panel.querySelectorAll<HTMLInputElement>('input[role=switch]');
	for (const toggle of [background, background, verse, subtitle, subtitle]) {
		toggle.closest('label')!.click();
		await tick();
		expect(panel.open).toBe(true);
	}
	summary.click();
	await tick();
	expect(panel.open).toBe(false);
	const opts = globalState.getExportState;
	opts.bitrate = 250;
	await tick();
	expect(panel.open).toBe(true);
	opts.bitrate = 0;
	await tick();
	expect(panel.open).toBe(true);
});

it('split video export queues the displayed files and drops fully skipped subtitles', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Export, false, 1440);
	const project = globalState.currentProject!;
	project.content.projectTranslation.addedTranslationEditions = [];
	project.content.timeline.getRecitationTrack().clips = [
		new SubtitleClip(0, 1000, 1, 1, 0, 1, 'A', [], true, false),
		new SubtitleClip(1000, 2000, 1, 1, 2, 3, 'B', [], false, true),
		new SubtitleClip(2000, 3000, 1, 2, 0, 1, 'C', [], true, true)
	];
	const opts = project.projectEditorState.export;
	opts.exportRangeMode = 'time';
	opts.videoStartTime = 200;
	opts.videoEndTime = 2700;
	opts.skipRanges = [
		{ startTime: 200, endTime: 350 },
		{ startTime: 600, endTime: 700 }
	];
	await tick();
	const [_, verse, subtitle] = root.querySelectorAll<HTMLInputElement>(
		'.export-desk .right details input[role=switch]'
	);
	const queue = vi.spyOn(Exporter, 'queueVideoRanges').mockResolvedValue();
	verse.click();
	await tick();
	expect(verse.checked).toBe(true);
	const rail = root.querySelector<HTMLElement>('.export-timeline .rail')!;
	expect(rail.querySelectorAll('.file-boundary')).toHaveLength(1);
	opts.skipRanges.push({ startTime: 2000, endTime: 2700 });
	await tick();
	expect(rail.querySelector('.file-boundary')).toBeNull();
	expect(root.querySelector('.right')?.textContent).toContain('1 × MP4');
	subtitle.click();
	await tick();
	expect(verse.checked).toBe(false);
	expect(subtitle.checked).toBe(true);
	expect(root.querySelector('.right')?.textContent).toContain('2 × MP4');
	const frame = rail.querySelector('.range-frame')!.getBoundingClientRect();
	const cuts = Array.from(rail.querySelectorAll('.cut:not(.outside)'), (cut) =>
		cut.getBoundingClientRect()
	);
	expect(cuts).toHaveLength(3);
	expect(Math.abs(cuts[0].left - frame.left)).toBeLessThan(1);
	expect(Math.abs(cuts[2].right - frame.right)).toBeLessThan(1);
	const lines = rail.querySelectorAll('.file-boundary');
	expect(lines).toHaveLength(1);
	const line = lines[0].getBoundingClientRect();
	const secondStart = frame.left + (frame.width * (1000 - 200)) / (2700 - 200);
	expect(Math.abs(line.left + line.width / 2 - secondStart)).toBeLessThan(1);
	root.querySelector<HTMLInputElement>('.warning input[type=checkbox]')?.click();
	await tick();
	root.querySelector<HTMLButtonElement>('.export-desk footer .action button')!.click();
	await tick();
	expect(queue).toHaveBeenCalledExactlyOnceWith(
		project,
		[
			{ startTime: 200, endTime: 1000 },
			{ startTime: 1000, endTime: 2000 }
		],
		true
	);
	subtitle.click();
	await tick();
	expect(rail.querySelector('.file-boundary')).toBeNull();
	expect(subtitle.checked).toBe(false);
	expect(verse.checked).toBe(false);
});

it.each([false, true])(
	'keeps the mobile player across rapid export switches (speech: %s)',
	async (speech) => {
		const root = await openPanelFixture(ProjectEditorTabs.VideoEditor, speech);
		const editor = globalState.currentProject!.projectEditorState;
		const player = root.querySelector('.workspace-viewer #preview');
		expect(player).toBeTruthy();
		const calls = vi.mocked(invoke).mock.calls;
		const start = calls.length;
		for (let i = 0; i < 8; i++) {
			editor.currentTab = i % 2 ? ProjectEditorTabs.VideoEditor : ProjectEditorTabs.Export;
			await tick();
			await new Promise(requestAnimationFrame);
			expect(root.querySelector('.workspace-viewer #preview')).toBe(player);
			expect(root.querySelectorAll('#preview')).toHaveLength(1);
		}
		expect(calls.slice(start)).not.toContainEqual([
			'native_preview',
			{ request: expect.objectContaining({ action: 'stop' }) }
		]);
	}
);

it.each(['video', 'images'] as const)(
	'compact %s export shows the preview, timeline and scrollable settings together',
	async (kind) => {
		const root = await openPanelFixture(ProjectEditorTabs.Export);
		expect(root.querySelector('nav.exporting .panel-select')).toBeNull();
		root.querySelector<HTMLButtonElement>(`nav [data-choice="${kind}"]`)!.click();
		await tick();
		const desk = root.querySelector<HTMLElement>('.export-desk')!;
		const settings = desk.querySelector<HTMLElement>('aside.left')!;
		const timeline = desk.querySelector<HTMLElement>('.export-timeline')!;
		const preview = desk.querySelector<HTMLElement>('.center')!;
		const footer = desk.querySelector<HTMLElement>('footer')!;
		expect(settings.querySelector('aside.right')).toBeTruthy();
		expect(desk.querySelector('.panels')).toBeNull();
		expect(preview.offsetHeight).toBeGreaterThan(0);
		expect(timeline.offsetHeight).toBeGreaterThan(0);
		expect(settings.offsetHeight).toBeGreaterThan(0);
		expect(preview.getBoundingClientRect().bottom).toBeLessThan(
			timeline.getBoundingClientRect().top
		);
		expect(timeline.getBoundingClientRect().bottom).toBeLessThan(
			settings.getBoundingClientRect().top
		);
		const top = footer.getBoundingClientRect().top;
		settings.scrollTop = settings.scrollHeight;
		expect(footer.getBoundingClientRect().top).toBe(top);
		const divider = desk.querySelector<HTMLElement>('[data-testid="export-settings-resizer"]')!;
		const before = settings.offsetHeight;
		divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
		await tick();
		expect(settings.offsetHeight).toBeGreaterThan(before);
		await page.viewport(844, 390);
		await expect
			.poll(() => desk.querySelector('.preview-divider')?.getAttribute('aria-orientation'))
			.toBe('vertical');
		expect(preview.getBoundingClientRect().right).toBeLessThan(
			timeline.getBoundingClientRect().left
		);
		expect(settings.offsetHeight).toBeGreaterThan(0);
	}
);

it('returns from separate mobile recitation and stock sheets to the imported assets', async ({
	onTestFinished
}) => {
	const root = await openPanelFixture(ProjectEditorTabs.VideoEditor);
	const project = globalState.currentProject!;
	const initial = project.content.assets.length;
	const ipc = vi.mocked(invoke);
	const original = ipc.getMockImplementation()!;
	const download = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(128);
	ipc.mockImplementation((command, args, options) => {
		if (command === 'download_file') return download();
		if (command === 'preload_segments')
			return Promise.resolve({
				audio_url: 'https://example.org/1.mp3',
				segments: [{ ref_from: '1:1:1', ref_to: '1:1:4', time_from: 0, time_to: 3 }]
			});
		if (command === 'search_stock_media')
			return Promise.resolve({
				results: [
					{
						id: 'sky',
						source: 'pinterest',
						type: 'photo',
						width: 800,
						height: 600,
						downloadUrl: 'https://example.org/sky.jpg',
						thumbnailUrl: 'about:blank'
					}
				],
				hasMore: false
			});
		return original(command, args, options);
	});
	onTestFinished(() => {
		ipc.mockImplementation(original);
	});
	const { QuranicUniversalAudioService } = await import(
		'$lib/services/quran/QuranicUniversalAudioService'
	);
	vi.spyOn(QuranicUniversalAudioService, 'getRecitations').mockResolvedValue([
		{
			slug: 'first',
			label: 'First',
			chapters: [1],
			reciter: { reciter_id: '1', name_en: 'First', name_ar: '' },
			riwayah: 'hafs',
			style: '',
			channel: '',
			source: ''
		}
	]);
	vi.spyOn(QuranicUniversalAudioService, 'getAudioRecitations').mockResolvedValue([]);
	const sources = '.bin.tray .sources button';
	const drawer = '.mobile-editor-sheet';
	await pressPanel(root, sources, 2);
	expect(root.querySelector('.drawer header strong')?.textContent).toBe('Stock Media');
	expect(root.querySelector('.media-dock .panel-tabs')).toBeNull();
	const card = '.media-dock button[aria-busy]';
	await expect.poll(() => root.querySelector(card)).toBeTruthy();
	await pressPanel(root, card);
	await expect.poll(() => download.mock.calls.length).toBe(1);
	await expect.poll(() => globalState.stockMediaLibrary.downloadingId).toBeNull();
	expect(root.querySelector(drawer)).toBeTruthy();
	expect(project.content.assets).toHaveLength(initial);
	await pressPanel(root, card);
	await expect.poll(() => root.querySelector(drawer)).toBeNull();
	expect(root.querySelector('.bin.tray')?.textContent).toContain('sky.jpg');
	await pressPanel(root, sources, 1);
	expect(root.querySelector('.drawer header strong')?.textContent).toBe('Quran recitation');
	expect(root.querySelector('.media-dock .panel-tabs')).toBeNull();
	await page.getByLabelText('Recitation', { exact: true }).click();
	await page.getByRole('button', { name: 'First', exact: true }).click();
	await page.getByLabelText('Surah', { exact: true }).click();
	await page.getByRole('button', { name: /^(1\. )?Al-Fatihah/ }).click();
	await pressPanel(root, '.recitation-form .download-btn');
	await expect.poll(() => root.querySelector(drawer)).toBeNull();
	expect(project.content.assets).toHaveLength(initial + 2);
	expect(root.querySelector('.bin.tray')?.textContent).toContain('1.mp3');
});

it('compact panels retain the query and limit select all to matching assets', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.VideoEditor, true);
	const p = globalState.currentProject!;
	vi.spyOn(Asset.prototype, 'checkExistence').mockImplementation(async () => {});
	for (const [i, name] of ['alpha.mp3', 'beta.mp3', 'gamma.mp3'].entries()) {
		const asset = new Asset();
		asset.id = i + 1;
		asset.fileName = name;
		asset.type = AssetType.Audio;
		p.content.assets.push(asset);
	}
	await pressPanel(root, '.bin.tray .sources button:last-child');
	const drawer = root.querySelector('.mobile-editor-sheet')!;
	await expect.poll(() => drawer.contains(document.elementFromPoint(195, 820))).toBe(true);
	const search = '.bin input[type=search]';
	const input = root.querySelector<HTMLInputElement>(search)!;
	input.value = 'alpha';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	await pressPanel(root, '.bin button[title]');
	expect(root.querySelectorAll('[data-bin-asset]')).toHaveLength(1);
	expect(root.querySelector('.bin .btn')?.ariaLabel).toMatch(/ 1$/);
	await page.viewport(844, 390);
	await pressPanel(root, '.drawer header button', 1);
	await pressPanel(root, '.asset-switch');
	expect(root.querySelector<HTMLInputElement>(search)?.value).toBe('alpha');
	expect(root.querySelector('.bin .btn')?.ariaLabel).toMatch(/ 1$/);
});

it.each([false, true])(
	'keeps translation panels above mobile navigation (speech %s)',
	async (speech) => {
		const root = await openPanelFixture(ProjectEditorTabs.Translations, speech);
		const buttons = root.querySelectorAll<HTMLButtonElement>('.shortcuts button');
		expect(Array.from(buttons, (button) => button.textContent?.trim())).toEqual([
			'Subtitles',
			'Editions',
			'Tools'
		]);
		const nav = root.querySelector('[data-tab]')!.getBoundingClientRect();
		for (const button of buttons) {
			button.click();
			await tick();
			const panel = root.querySelector('.drawer')!;
			if (button !== buttons[0]) {
				expect(panel.querySelector('.panel-tabs [aria-pressed=true]')?.textContent?.trim()).toBe(
					button.textContent?.trim()
				);
			}
			await expect
				.poll(() =>
					panel.contains(
						document.elementFromPoint(nav.left + nav.width / 2, nav.top + nav.height / 2)
					)
				)
				.toBe(true);
			await userEvent.keyboard('{Escape}');
			await tick();
			expect(root.querySelector('.drawer')).toBeNull();
		}
	}
);

it('compact panels open Tools directly and restore navigation on Escape', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Translations);
	const launcher = root.querySelectorAll<HTMLButtonElement>('main nav button.side')[2];
	launcher.focus();
	launcher.click();
	await tick();
	const active = '.drawer .panel-tabs [aria-pressed=true]';
	expect(root.querySelector(active)?.textContent?.trim()).toBe('Tools');
	await page.viewport(844, 390);
	expect(root.querySelectorAll(active)).toHaveLength(1);
	await userEvent.keyboard('{Home}');
	await tick();
	expect(root.querySelector(active)).toBe(root.querySelector('.drawer .panel-tabs button'));
	await userEvent.keyboard('{Escape}');
	await tick();
	expect(root.querySelector('.drawer')).toBeNull();
	expect(document.activeElement).toBe(launcher);
});

it('compact panels distinguish speech playback from selection and include the exact word threshold', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor, true);
	await page.viewport(1440, 900);
	globalState.getSpeechTrack.clips = [
		new SpeechClip(0, 2000, 'One two three'),
		new SpeechClip(2000, 4000, 'Four five six seven')
	];
	await tick();
	const row = '[data-transcript-id]';
	await expect.poll(() => root.querySelectorAll(row).length).toBe(2);
	await pressPanel(root, row);
	const timeline = globalState.currentProject!.projectEditorState.timeline;
	timeline.cursorPosition = 2600;
	await tick();
	expect(root.querySelectorAll(row + '.active')).toHaveLength(1);
	await pressPanel(root, row);
	expect(timeline.cursorPosition).toBe(2600);
	const minimum = root.querySelector<HTMLInputElement>('.panel-start input[type=number]')!;
	minimum.value = '3';
	minimum.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(root.querySelectorAll(row)).toHaveLength(2);
});

it('compact panels restore the paged speech list and reset it for a new filter', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.SubtitlesEditor, true);
	const project = globalState.currentProject!;
	await page.viewport(1440, 900);
	await expect.poll(() => !!root.querySelector('.panel-start input[type=number]')).toBe(true);
	globalState.getSpeechTrack.clips = Array.from(
		{ length: 95 },
		(_, i) => new SpeechClip(i * 1000, (i + 1) * 1000, 'Segment ' + i)
	);
	const rows = '[data-transcript-id]';
	await expect.poll(() => root.querySelectorAll(rows).length).toBe(80);
	const list = root.querySelector(rows)!.parentElement!;
	list.scrollTop = list.scrollHeight;
	list.dispatchEvent(new Event('scroll'));
	await expect.poll(() => root.querySelectorAll(rows).length).toBe(95);
	list.scrollTop = list.scrollHeight - list.clientHeight - 60;
	await new Promise(requestAnimationFrame);
	const offset = list.scrollTop;
	expect(offset).toBeGreaterThan(0);
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	await tick();
	expect(root.querySelector(rows)).toBeNull();
	project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor;
	await expect.poll(() => root.querySelectorAll(rows).length).toBe(95);
	await expect.poll(() => root.querySelector(rows)?.parentElement?.scrollTop).toBe(offset);
	const minimum = root.querySelector<HTMLInputElement>('.panel-start input[type=number]')!;
	minimum.value = '3';
	minimum.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	expect(root.querySelector(rows)).toBeNull();
});

it('compact panels insert text only once for a double tap and accept touch on a wide screen', async () => {
	await page.viewport(390, 844);
	await prepareEditor();
	globalState.currentProject = decodeProject(JSON.parse(tutorial));
	const insert = vi.fn();
	const { container } = render(TransitionLibrary, {
		texts: true,
		beginTextDrag: insert,
		beginTransitionDrag: vi.fn()
	});
	const card = container.querySelector<HTMLButtonElement>('[data-text-template=title]')!;
	for (const pointerType of ['touch', 'mouse']) {
		for (const detail of [1, 2]) {
			card.dispatchEvent(new PointerEvent('click', { bubbles: true, detail, pointerType }));
		}
		card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
		expect(insert).toHaveBeenCalledTimes(1);
		insert.mockClear();
	}
	await page.viewport(1440, 900);
	await tick();
	card.dispatchEvent(new PointerEvent('click', { bubbles: true, detail: 1, pointerType: 'touch' }));
	expect(insert).toHaveBeenCalledTimes(1);
	card.click();
	expect(insert).toHaveBeenCalledTimes(2);
});

it('compact panels cancel touch previews and reopen a screen effect without a second history entry', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Animations);
	const project = globalState.currentProject!;
	await pressPanel(root, '[data-studio="-4"]');
	const first = root.querySelector<HTMLElement>('[data-screen]')!;
	first.dispatchEvent(
		new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true })
	);
	try {
		await expect.poll(() => !!screenPreview.held).toBe(true);
	} finally {
		first.dispatchEvent(
			new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', isPrimary: true })
		);
	}
	await expect.poll(() => !!screenPreview.held).toBe(false);
	expect(Object.keys(project.content.screenEffects)).toHaveLength(0);
	await pressPanel(root, '[data-screen]');
	expect(root.querySelector('.screen-inspector')).toBeTruthy();
	await pressPanel(root, '[data-gallery]');
	await pressPanel(root, '[data-screen]');
	expect(Object.keys(project.content.screenEffects)).toHaveLength(1);
	await pressPanel(root, '[data-gallery]');
	await inspectHeldCard(root.querySelector<HTMLElement>('[data-screen]')!);
	expect(Object.keys(project.content.screenEffects)).toHaveLength(1);
	expect(root.querySelector('.screen-inspector')).toBeTruthy();
	const history = getProjectSession(project).history;
	expect(history.undo()).toBe(true);
	expect(Object.keys(project.content.screenEffects)).toHaveLength(0);
	expect(history.redo()).toBe(true);
	expect(Object.keys(project.content.screenEffects)).toHaveLength(1);
});

it.each([390, 1440])('offers track and project audio normalization at %i px', async (width) => {
	const root = await openPanelFixture(ProjectEditorTabs.VideoEditor, false, width);
	const project = globalState.currentProject!;
	const audio = project.content.timeline.getMediaTrack(TrackType.Audio);
	audio.name = 'Narration';
	const clip = audio.clips[0]!;
	await tick();
	for (const selector of [
		'.track-left-part[aria-label="Narration"]',
		'[data-edit-clip="' + clip.id + '"]'
	]) {
		await expect.poll(() => root.querySelector(selector)).toBeTruthy();
		root
			.querySelector(selector)!
			.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
		await tick();
		await pressPanel(document.body, '.branch:has([aria-label="Normalize audio"]) [role=menuitem]');
		const items = document.querySelectorAll<HTMLButtonElement>('.branch ul [role=menuitem]');
		expect(Array.from(items, (item) => item.textContent?.trim())).toEqual([
			'This track',
			'All audio tracks'
		]);
		items[0].click();
		await tick();
	}
	if (width === 1440) {
		await pressPanel(root, '.effects button[aria-haspopup=menu]');
		expect(document.querySelector('.context-menu')?.textContent).toContain('This track');
		await pressPanel(document.body, '.context-menu [role=menuitem]', 1);
	}
	const tools = render(TitleBarTools).container;
	await pressPanel(tools, '#tools-popover-button');
	const button = Array.from(
		tools.querySelectorAll<HTMLButtonElement>('#tools-popover button')
	).find((b) => b.textContent?.includes('Normalize audio'))!;
	button.click();
	await tick();
	expect(document.querySelector('.context-menu')?.textContent).toContain('Narration');
	expect(document.querySelector('.context-menu')?.textContent).toContain('All audio tracks');
});

it('separates the home button from the project menu only when the desktop brand is hidden', async () => {
	await page.viewport(1530, 900);
	await prepareEditor();
	globalState.currentProject = decodeProject(JSON.parse(tutorial));
	const save = vi.spyOn(ProjectService, 'saveAndIndex').mockResolvedValue();
	const { container } = render(TitleBar);
	const brand = container.querySelector<HTMLElement>('.brand strong')!;
	expect(brand.offsetWidth).toBeGreaterThan(0);
	await pressPanel(container, '.project .name');
	expect(container.querySelector('.project-menu')).toBeTruthy();
	await pressPanel(container, '.project .name');
	await page.viewport(1529, 900);
	await expect.poll(() => container.querySelector('.project .icon-button')).toBeTruthy();
	expect(brand.offsetWidth).toBe(0);
	await pressPanel(container, '.project > [aria-expanded]');
	expect(container.querySelector('.project-menu')).toBeTruthy();
	expect(save).not.toHaveBeenCalled();
	await pressPanel(container, '.project .name');
	await expect.poll(() => globalState.currentProject).toBeNull();
	expect(save).toHaveBeenCalledOnce();
	expect(globalState.currentPage).toBe('home');
});

it('keeps the tools menu inside a small viewport when resized', async () => {
	await page.viewport(440, 768);
	await prepareEditor();
	globalState.currentProject = decodeProject(JSON.parse(tutorial));
	const { container } = render(TitleBar);
	await tick();
	container.querySelector<HTMLButtonElement>('.project > [aria-expanded]')!.click();
	await tick();
	container.querySelector<HTMLButtonElement>('#tools-popover-button')!.click();
	await tick();
	const menu = container.querySelector<HTMLElement>('#tools-popover')!;
	await Promise.all(menu.getAnimations().map((animation) => animation.finished));
	for (const [width, height] of [
		[440, 768],
		[360, 480],
		[580, 280]
	]) {
		await page.viewport(width, height);
		await expect
			.poll(() => {
				const rect = menu.getBoundingClientRect();
				return rect.top >= 0 && rect.left >= 0 && rect.right <= width && rect.bottom <= height;
			})
			.toBe(true);
		menu.scrollTop = menu.scrollHeight;
		expect(menu.scrollTop).toBeGreaterThan(0);
		expect(menu.lastElementChild!.getBoundingClientRect().bottom).toBeLessThanOrEqual(height);
	}
});

it.each([390, 1440])(
	'F1 preserves compatible animation targets and filters at %i',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Animations);
		await page.viewport(width, 844);
		const project = globalState.currentProject!;
		const styles = project.projectEditorState.stylesEditor;
		const { prepare, reveal, requirement } = await import('$lib/components/shell/search/navigate');
		const { entries } = prepare('en', width === 390, false);
		/** @param {string} id Identifiant stable de la destination. @returns {Promise<void>} Navigation seule. */
		async function go(id: string) {
			const item = entries.find((d) => d.id === id)!;
			expect(requirement(item), id).toBe('');
			await reveal(item);
		}
		const filters = panelContext(project, 'animation-camera-environment');
		const scenes = panelContext(project, 'environment-library');
		scenes.criteria = 'skyScenes';
		filters.query = 'aurora';

		globalState.settings!.animationFavorites.push('environment:aurora');
		await go('environment:aurora');
		expect(scenes.criteria).toBe('skyScenes');
		expect(filters.query).toBe('aurora');
		expect(
			root.querySelector('button[data-animation="environment:aurora"]')?.getAnimations().length
		).toBeGreaterThan(0);
		await go('environment:nebula');
		expect(scenes.criteria).toBe('skyScenes');
		expect(filters.query).toBe('');
		expect(
			root.querySelector('button[data-animation="environment:nebula"]')?.getAnimations().length
		).toBeGreaterThan(0);

		project.content.screenEffects['screen:first'] = screenDefaults('rain');
		project.content.screenEffects['screen:second'] = screenDefaults('rain');
		styles.screenId = 'screen:second';
		await go('control:rain:density');
		expect(styles.screenId).toBe('screen:second');
		expect(
			root.querySelector('[data-screen-field="density"]')?.getAnimations().length
		).toBeGreaterThan(0);

		const scope = animationScope(project, 'arabic');
		applyAnimation(scope, 2, { variant: 1 });
		applyAnimation(scope, 11, { ...defaultAnimation(11, 20), maddEnd: 'shrink' });
		const revision = getProjectSession(project).history.mutation;
		await go('animation:11-20');
		expect(
			root.querySelector('button[data-animation="11-20"]')?.getAnimations().length
		).toBeGreaterThan(0);
		for (const key of [
			'maddMin',
			'maddMax',
			'maddFixed',
			'maddVisible',
			'maddReveal',
			'maddEnd',
			'maddReturn',
			'maddRate',
			'maddCalculate',
			'intensity'
		]) {
			await go('style.animationControls.' + key);
			expect(animationUi.variant).toBe(20);
			const field = key === 'maddRate' ? 'intensity' : key;
			expect(
				root.querySelector('[data-slot="11"] [data-field="' + field + '"]')?.getAnimations().length,
				key
			).toBeGreaterThan(0);
		}
		expect(getProjectSession(project).history.mutation).toBe(revision);
		const edition = project.content.projectTranslation.addedTranslationEditions[0].name;
		textSelection(project).layer = edition;
		await go('style:custom-css');
		expect(styles.currentPanel).toBe('essentials');
		expect(
			root.querySelector('[data-category="custom-css"] details[open] [data-style="custom-css"]')
		).toBeTruthy();
		await go('style:font-size');
		expect(textSelection(project).layer).toBe(edition);
		expect(root.querySelector('[data-style="font-size"]')?.getAnimations().length).toBeGreaterThan(
			0
		);
		if (width === 390) {
			const clip = project.content.timeline.getRecitationTrack().clips[0] as SubtitleClip;
			styles.selectedSubtitles = [clip];
			const global = entries.find(
				(d) => d.group === 'global' && d.area === ProjectEditorTabs.Style
			)!;
			expect(requirement(global)).toBeTruthy();
			expect(await reveal(global)).toBe(false);
			expect(styles.selectedSubtitles[0]).toBe(clip);
		}
	}
);

it.each([
	[1440, 900, 'fr', false],
	[390, 844, 'en', false],
	[820, 1180, 'ar', true],
	[1180, 820, 'id', true]
] as const)(
	'finds features without editing at %i × %i in %s',
	async (width, height, lang, speech) => {
		await page.viewport(width, height);
		await prepareEditor();
		await QPCFontProvider.loadLayout('2');
		const project = speech
			? await ProjectService.createEmptyProject({
					name: 'Speech',
					kind: 'speech',
					videoDimensions: { width: 1920, height: 1080 }
				})
			: decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		loadLocale(lang);
		setLocale(lang);
		project.projectEditorState.currentTab = ProjectEditorTabs.Translations;
		document.body.dir = lang === 'ar' ? 'rtl' : 'ltr';
		const bar = render(TitleBar);
		const { container } = render(ProjectEditor);
		container.style.height = 'calc(100dvh - 54px)';
		localStorage.removeItem('qc-feature-search');
		try {
			await tick();
			const content = JSON.stringify(encodeProject(project).content);
			/** @param {string} query Saisie. @param {string} id Premier résultat attendu. @returns {Promise<void>} */
			const ask = async (query: string, id: string) => {
				await userEvent.keyboard('{F1}');
				await expect.poll(() => document.activeElement?.getAttribute('role')).toBe('combobox');
				const input = document.activeElement as HTMLInputElement;
				await userEvent.fill(input, query);
				await expect.poll(() => document.getElementById('feature-0')?.dataset.destination).toBe(id);
			};
			await ask('Overlay zones', 'style:overlay-zones');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => document.querySelector('[data-style="overlay-zones"]')?.clientWidth)
				.toBeGreaterThan(0);
			await ask('3D Motion Orbit', 'animation:13-0');
			await userEvent.keyboard('{Escape}');
			await ask('Camera Motion Shake', 'motion:shake');
			await userEvent.keyboard('{Escape}');
			await ask('madd stretch', 'animation:11-20');
			expect(document.querySelector('#feature-0')?.getAttribute('aria-disabled')).toBe(
				String(speech)
			);
			await userEvent.keyboard('{Escape}');
			if (!speech) {
				await ask('local aligner update', 'editor.localTimingTitle');
				await userEvent.keyboard('{Escape}');
			}
			await ask('chroma key', 'editor.nativePreview.key');
			expect(document.querySelector('#feature-0')?.getAttribute('aria-disabled')).toBe('true');
			await userEvent.keyboard('{Escape}');
			await ask(lang === 'fr' ? 'faire trembler la vidéo' : 'camera shake', 'motion:shake');
			await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}');
			await expect
				.poll(
					() => document.querySelector('[data-animation="motion:shake"]')?.getAnimations().length
				)
				.toBeGreaterThan(0);
			expect(project.projectEditorState.currentTab).toBe(ProjectEditorTabs.Animations);
			await userEvent.click(bar.container.querySelector('#qc-find')!);
			await expect
				.poll(() => document.getElementById('feature-0')?.dataset.destination)
				.toBe('motion:shake');
			await userEvent.keyboard('{Escape}');
			if (!speech) {
				await ask('trim translation', 'editor.translationDesk.trim');
				await userEvent.keyboard('{Enter}');
				await expect
					.poll(() =>
						Array.from(container.querySelectorAll('button')).some(
							(el) =>
								el.getAnimations().length &&
								el.textContent?.includes(get(LL).editor.translationDesk.trim())
						)
					)
					.toBe(true);
			}
			await ask('rain effect', 'screen:rain');
			await userEvent.click(document.getElementById('feature-0')!);
			await expect
				.poll(() => document.querySelector('[data-screen="rain"]')?.getAnimations().length)
				.toBeGreaterThan(0);
			await ask('font size', 'style:font-size');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => document.querySelector('[data-style="font-size"]')?.getAnimations().length)
				.toBeGreaterThan(0);
			await ask(
				speech ? 'speech to text' : 'segmantation',
				speech ? 'editor.speechToText.title' : 'editor.autoSegment'
			);
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => project.projectEditorState.currentTab)
				.toBe(ProjectEditorTabs.SubtitlesEditor);
			await expect
				.poll(() =>
					Array.from(container.querySelectorAll('button')).some(
						(el) =>
							el.getAnimations().length &&
							el.textContent?.includes(
								speech ? get(LL).editor.speechToText.title() : get(LL).editor.autoSegment()
							)
					)
				)
				.toBe(true);
			expect(JSON.stringify(encodeProject(project).content)).toBe(content);
			await ask('echo delay', 'tools.echoDelay');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() =>
					Array.from(document.querySelectorAll('.modal-wrapper label')).some(
						(el) => el.getAnimations().length && el.textContent?.includes(get(LL).tools.echoDelay())
					)
				)
				.toBe(true);
			await userEvent.click(
				document.querySelector(
					'.modal-wrapper header button[aria-label="' + get(LL).common.close() + '"]'
				)!
			);
			expect(JSON.stringify(encodeProject(project).content)).toBe(content);
			await ask('video resolution', 'export.desk.resolution');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() =>
					Array.from(container.querySelectorAll('.export-desk label')).some(
						(el) =>
							el.getAnimations().length &&
							el.textContent?.includes(get(LL).export.desk.resolution())
					)
				)
				.toBe(true);
			const splitId = speech ? 'export.oneVideoPerSubtitle' : 'export.oneVideoPerVerse';
			await ask(speech ? 'export one video per subtitle' : 'export one video per verse', splitId);
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() =>
					Array.from(
						container.querySelectorAll<HTMLInputElement>(
							'.export-desk .right details[open] label input[role=switch]'
						)
					).some((input) => !input.checked && input.closest('label')!.getAnimations().length)
				)
				.toBe(true);
			await ask('recovery file', 'exporterMonitor.history');
			await userEvent.keyboard('{Escape}');
			await ask('WARP', 'setting:default-values:renderer');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => document.querySelector('[data-setting="renderer"] button'))
				.toBeTruthy();
			const renderer = document.querySelector<HTMLButtonElement>(
				'[data-setting="renderer"] button'
			)!;
			for (const mode of ['gpu', 'auto']) {
				renderer.click();
				await tick();
				document.querySelector<HTMLElement>(`[data-value="${mode}"]`)!.click();
				await expect.poll(() => globalState.settings!.exportSettings.renderer).toBe(mode);
			}
			globalState.uiState.isSettingsOpen = false;
			await tick();
			await ask('report a bug', 'settings.preferences.bug');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => document.querySelector('[data-settings-content] form textarea'))
				.toBeTruthy();
			globalState.uiState.isSettingsOpen = false;
			await tick();
			await ask('language', 'setting:theme:language');
			await userEvent.keyboard('{Enter}');
			await expect
				.poll(() => document.querySelector('[data-setting="language"]')?.getAnimations().length)
				.toBeGreaterThan(0);
		} finally {
			globalState.uiState.isSettingsOpen = false;
			localStorage.removeItem('qc-feature-search');
			document.body.removeAttribute('dir');
			setLocale('en');
		}
	},
	30000
);

it.each([390, 1200, 1810])('aligns the Style and Animations inspectors at %i px', async (width) => {
	await page.viewport(width, 840);
	await prepareEditor();
	const project = decodeProject(JSON.parse(tutorial));
	globalState.currentProject = project;
	project.projectEditorState.currentTab = ProjectEditorTabs.Style;
	selectPreviewLayer(project, 'arabic', 1410);
	applyAnimation(animationScope(project, 'arabic'), 11, defaultAnimation(11, 14));
	const { container } = render(ProjectEditor);
	container.classList.add('editor-shell');
	container.style.height = '100dvh';
	await tick();
	await pressPanel(container, '.catalogue [data-family="line-background"]');
	const positions = [];
	for (const tab of [ProjectEditorTabs.Style, ProjectEditorTabs.Animations]) {
		if (tab === ProjectEditorTabs.Animations)
			await pressPanel(container, '.library [data-effect-link="line-background"]');
		const dock = container.querySelector<HTMLElement>('.dock')!;
		const search = (width === 390 ? container.querySelector('.catalogue')! : dock)
			.querySelector<HTMLElement>('[role="searchbox"]')!
			.getBoundingClientRect();
		const title = dock.querySelector<HTMLElement>('.studio-title strong')!.getBoundingClientRect();
		const card = dock.querySelector<HTMLElement>('.cards .library-choice')!.getBoundingClientRect();
		expect(search.bottom).toBeLessThan(title.top);
		const start =
			dock.querySelector('.studio-title .back')?.getBoundingClientRect().left ?? title.left;
		if (width !== 390) expect(start).toBe(search.left);
		expect(card.left).toBe(start);
		positions.push([
			search.x,
			search.y,
			search.width,
			search.height,
			title.y,
			card.y,
			card.width,
			card.height
		]);
	}
	expect(positions[1]).toEqual(positions[0]);
	const panel = container.querySelector<HTMLElement>('.motion-detail')!;
	expect(panel.scrollWidth).toBe(panel.clientWidth);
});

it.each([390, 1440])(
	'cycles applied backgrounds after restoring the panel at %i px',
	async (width) => {
		const root = await openPanelFixture(ProjectEditorTabs.Animations, false, width);
		await pressPanel(root, '[data-family="background"]');
		await pressPanel(root, '.library [data-animation="5-1"]');
		await pressPanel(root, '[data-gallery]');
		await pressPanel(root, '.library [data-animation="5-5"]');
		const history = getProjectSession(globalState.currentProject!).history;
		const before = history.mutation;
		animationUi.focused = -1;
		await tick();
		const name = '[data-studio-selection] strong';
		expect(root.querySelector(name)?.textContent).toBe('Rising Panel');
		for (const [variant, title] of [
			[5, 'Passing Reflection'],
			[1, 'Rising Panel'],
			[5, 'Passing Reflection']
		] as const) {
			await pressPanel(root, '[data-next]');
			expect(root.querySelector(name)?.textContent).toBe(title);
			expect(root.querySelector('[data-slot="5"]')?.getAttribute('data-variant')).toBe(
				String(variant)
			);
		}
		expect(history.mutation).toBe(before);
	}
);

it('seeks to and inspects a stacked animation on keyboard or assistive activation', async () => {
	const root = await openPanelFixture(ProjectEditorTabs.Animations);
	const project = globalState.currentProject!;
	const scope = animationScope(project, 'arabic');
	const clip = project.content.timeline.getRecitationTrack().clips[0];
	const timeline = project.projectEditorState.timeline;
	timeline.cursorPosition = clip.startTime + 200;
	applyAnimation(scope, 5, {
		...defaultAnimation(5, 1),
		sync: 'fixed',
		delay: 50,
		additional: [{ ...defaultAnimation(5, 5), sync: 'fixed', delay: 100 }]
	});
	await tick();
	await pressPanel(root, '[data-family="background"]');
	await pressPanel(root, '.stack .duration');
	const history = getProjectSession(project).history;
	const before = history.mutation;
	const first = root.querySelector<HTMLButtonElement>(
		'[data-row="5"][data-animation="5-1"] .seek'
	)!;
	const second = root.querySelector<HTMLButtonElement>(
		'[data-row="5"][data-animation="5-5"] .seek'
	)!;
	expect(first).toBeTruthy();
	expect(second).toBeTruthy();
	second.focus({ preventScroll: true });
	await userEvent.keyboard('{Enter}');
	expect(timeline.cursorPosition).toBe(clip.startTime + 100);
	expect(root.querySelector('[data-slot="5"]')?.getAttribute('data-variant')).toBe('5');
	first.click();
	await tick();
	expect(timeline.cursorPosition).toBe(clip.startTime + 50);
	expect(root.querySelector('[data-slot="5"]')?.getAttribute('data-variant')).toBe('1');
	second.focus({ preventScroll: true });
	await userEvent.keyboard(' ');
	expect(timeline.cursorPosition).toBe(clip.startTime + 100);
	expect(root.querySelector('[data-slot="5"]')?.getAttribute('data-variant')).toBe('5');
	expect(history.mutation).toBe(before);
});

it.each([390, 1810])(
	'opens the selected preset and switches stacked effects directly at %i px',
	async (width) => {
		await page.viewport(width, width === 390 ? 844 : 980);
		await prepareEditor();
		const project = decodeProject(JSON.parse(tutorial));
		globalState.currentProject = project;
		const state = project.projectEditorState;
		state.currentTab = ProjectEditorTabs.Style;
		selectPreviewLayer(project, 'arabic', 1410);
		const { container } = render(ProjectEditor);
		container.style.height = '100dvh';
		await tick();
		await pressPanel(container, '[data-family="line-background"]');
		const revision = getProjectSession(project).history.mutation;
		await pressPanel(container, '.library [title="Lagoon"] ~ .star');
		expect(container.querySelector('.library .cards .card')?.getAttribute('title')).toBe('Lagoon');
		expect(container.querySelectorAll('.library .cards .card')).toHaveLength(6);
		expect(Settings.save).toHaveBeenCalled();
		expect(getProjectSession(project).history.mutation).toBe(revision);
		await pressPanel(container, '.library [title="Lagoon"]');
		expect(container.querySelector('[data-gallery]')?.textContent).toContain('Change');
		await pressPanel(container, '[data-gallery]');
		expect(container.querySelector('.library [title="Lagoon"]')?.ariaPressed).toBe('true');
		await pressPanel(container, '.library header button[aria-label="Back"]');
		expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Lagoon');
		state.currentTab = ProjectEditorTabs.Animations;
		await tick();
		await pressPanel(container, '[data-studio="13"]');
		expect(container.querySelectorAll('.library svg.diagram')).toHaveLength(27);
		await pressPanel(container, '.library [title="Spiral"] ~ .star');
		expect(container.querySelector('.library .cards .sample')?.getAttribute('title')).toBe(
			'Spiral'
		);
		await pressPanel(container, '.library [title="Orbit"]');
		expect(container.querySelector('[data-gallery]')?.textContent).toContain('Change');
		await pressPanel(container, '[data-gallery]');
		await pressPanel(container, '.library [title="Spiral"]');
		expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe('Spiral');
		expect(container.querySelector('[data-next]')).toBeNull();
		if (width === 390) await pressPanel(container, '.studio-title .back');
		await pressPanel(container, '[data-studio="-4"]');
		await pressPanel(container, '[data-screen="rain"]');
		expect(container.querySelector('[data-gallery]')?.textContent).toContain('Add');
		await pressPanel(container, '[data-gallery]');
		await pressPanel(container, '[data-screen="glass"]');
		const before = getProjectSession(project).history.mutation;
		await pressPanel(container, '[data-next]');
		expect(container.querySelector('[data-studio-selection] strong')?.textContent).toBe(
			'Light Rain'
		);
		expect(Object.keys(project.content.screenEffects)).toHaveLength(2);
		expect(getProjectSession(project).history.mutation).toBe(before);
	}
);
