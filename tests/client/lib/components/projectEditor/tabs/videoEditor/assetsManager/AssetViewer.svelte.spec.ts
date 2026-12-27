import { chooseOption } from '../../../../select';
import { page, userEvent } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { get } from 'svelte/store';
import '../../../../../../../../src/app.css';
import { currentMenu } from '$lib/components/shared/contextMenu';
import AssetViewer from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/AssetViewer.svelte';
import { AssetTrack } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { TrackType, AssetType } from '$lib/classes/enums';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Duration } from '$lib/classes/timeline/Duration';
import { Project } from '$lib/classes/project/Project';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

describe('asset timeline menu', () => {
	const originalProject = globalState.currentProject;
	let asset: Asset;

	beforeEach(() => {
		loadLocale('en');
		setLocale('en');
		globalState.currentProject = new Project(new ProjectDetail('Cursor test', ''));
		globalState.getTimelineState.cursorPosition = 12345;
		asset = new Asset();
		asset.type = AssetType.Video;
		asset.duration = new Duration(2000);
		vi.spyOn(asset, 'loadTimelineStreams').mockResolvedValue(undefined);
		vi.spyOn(asset, 'checkExistence').mockResolvedValue(undefined);
		globalState.currentProject.content.timeline.tracks.push(new AssetTrack(TrackType.Video));
		globalState.currentProject.content.assets.push(asset);
		globalState.currentProject.projectEditorState.hasAnsweredVideoDimensionPrompt = true;
	});

	afterEach(() => {
		cleanup();
		globalState.currentProject = originalProject;
		vi.restoreAllMocks();
	});

	it.each([false, true])('selects without opening a player (grid=%s)', async (grid) => {
		const onSelect = vi.fn();
		const onToggleSelection = vi.fn();
		render(AssetViewer, { asset, grid, onSelect, onToggleSelection });
		const button = document.querySelector<HTMLButtonElement>('[data-bin-asset]')!;
		button.click();
		await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
		expect(document.querySelector('video')).toBeNull();
		button.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
		button.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(onToggleSelection).toHaveBeenCalledTimes(2);
		expect(onSelect).toHaveBeenCalledOnce();
	});

	it('chooses timeline streams and placement with the keyboard', async () => {
		const component = render(AssetViewer, {
			asset,
			onSelect: vi.fn(),
			onToggleSelection: vi.fn()
		});
		const button = component.getByRole('button', { name: 'Add to Timeline', exact: true });
		(button.element() as HTMLButtonElement).focus({ preventScroll: true });
		await userEvent.keyboard('{Enter}');
		const menu = get(currentMenu)!;
		const streams = menu.querySelector('.panel-select')!;
		expect(document.activeElement).toBe(streams);
		await userEvent.keyboard('{Enter}{ArrowDown}{Enter}');
		expect(get(currentMenu)).toBe(menu);
		expect(streams).toHaveProperty('value', 'video');
		expect(document.activeElement).toBe(streams);

		await userEvent.keyboard('{ArrowDown}{Enter}');
		const tracks = globalState.currentProject!.content.timeline.tracks;
		expect(tracks.find((track) => track.type === TrackType.Video)?.clips).toHaveLength(1);
		expect(tracks.some((track) => track.type === TrackType.Audio)).toBe(false);
		expect(get(currentMenu)).toBeNull();
	});

	it.each([1280, 390])(
		'offers both placements and creates an undoable track on collision at %i px',
		async (width) => {
			await page.viewport(width, 844);
			const component = render(AssetViewer, {
				asset,
				onSelect: vi.fn(),
				onToggleSelection: vi.fn()
			});
			const project = globalState.currentProject!;
			const scroll = vi.fn();
			project.projectEditorState.videoPreview.scrollTimelineToCursor = scroll;
			const tracks = project.content.timeline.tracks;
			const initial = tracks.length;
			const button = component.getByRole('button', { name: 'Add to Timeline', exact: true });
			for (const cursor of [false, true, true]) {
				await button.click();
				const menu = get(currentMenu)!;
				await chooseOption(menu.querySelector('.panel-select'), 'video');
				const actions = menu.querySelectorAll<HTMLButtonElement>('.context-menu-item');
				expect(actions).toHaveLength(2);
				expect(actions[0].textContent).toContain('Add at end');
				expect(actions[1].textContent).toContain('Add at playhead');
				if (width === 390) expect(actions[0].offsetHeight).toBeGreaterThanOrEqual(44);
				actions[Number(cursor)].click();
			}
			await vi.waitFor(() => expect(scroll).toHaveBeenCalledWith(0));
			expect(scroll).toHaveBeenCalledTimes(1);
			expect(tracks).toHaveLength(initial + 1);
			expect(
				tracks.filter((track) => track.clips.some((clip) => clip.startTime === 12345))
			).toHaveLength(2);
			expect(getProjectSession(project).history.undo()).toBe(true);
			expect(project.content.timeline.tracks).toHaveLength(initial);
		}
	);
});
