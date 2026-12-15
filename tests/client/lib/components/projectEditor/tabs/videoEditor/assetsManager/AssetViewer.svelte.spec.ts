import { page } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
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

	it.each([false, true])('passes the cursor only when Ctrl is held (%s)', async (ctrlKey) => {
		await page.viewport(1280, 800);
		const component = render(AssetViewer, { asset, onToggleSelection: vi.fn() });
		await component.getByRole('button', { name: 'Add to Timeline', exact: true }).click();
		await tick();
		const menu = get(currentMenu);
		if (!menu) throw new Error('Timeline menu did not open');
		const option = Array.from(menu.querySelectorAll<HTMLButtonElement>('.context-menu-item')).find(
			(button) => button.textContent?.includes('Video Only')
		)!;
		expect(option).toBeDefined();
		option.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, ctrlKey }));
		await vi.waitFor(() =>
			expect(globalState.getVideoTrack.clips[0]?.startTime).toBe(ctrlKey ? 12345 : 0)
		);
		const hint = Array.from(menu.querySelectorAll('li')).find((item) =>
			item.textContent?.includes('Hold Ctrl while clicking')
		)!;
		expect(hint.previousElementSibling?.tagName).toBe('HR');
		expect(hint.classList.contains('text-xs')).toBe(true);
	});

	it('keeps the menu open when choosing insertion at the playhead on a phone', async () => {
		await page.viewport(390, 844);
		const toggle = vi.fn();
		const component = render(AssetViewer, { asset, onToggleSelection: toggle });
		await component.getByRole('button', { name: 'Select media' }).click();
		expect(toggle).toHaveBeenCalledOnce();
		await component.getByRole('button', { name: 'Add to Timeline', exact: true }).click();
		const menu = get(currentMenu);
		if (!menu) throw new Error('Timeline menu did not open');
		expect(menu.querySelector<HTMLElement>('[role=menuitem]')!.offsetHeight).toBeGreaterThanOrEqual(
			44
		);
		menu.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
		await tick();
		expect(get(currentMenu)).toBe(menu);
		Array.from(menu.querySelectorAll<HTMLElement>('.context-menu-item'))
			.find((entry) => entry.textContent?.includes('Video Only'))!
			.click();
		await vi.waitFor(() => expect(globalState.getVideoTrack.clips[0]?.startTime).toBe(12345));
	});
});
