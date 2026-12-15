import { page } from '@vitest/browser/context';
import { display } from '$lib/runes/display.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import '../../../../../../../src/app.css';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

import StyleEditor from '$lib/components/projectEditor/tabs/styleEditor/StyleEditor.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import {
	DEFAULT_STYLE_PANEL_WIDTH,
	PROJECT_EDITOR_PANEL_WIDTHS
} from '$lib/constants/projectEditor';
import { globalState } from '$lib/runes/globalState.svelte';

vi.mock('$lib/components/projectEditor/timeline/Timeline.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

vi.mock('$lib/components/projectEditor/tabs/styleEditor/StyleEditorSettings.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

describe('style editor panel resizer', () => {
	const stylePanelWidths = PROJECT_EDITOR_PANEL_WIDTHS.style;

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		globalState.currentProject = null;
		globalState.settings = undefined;
		globalState.presetLibrary.libraryOpen = false;
	});

	test('uses a larger default width and bounds it while dragging', async () => {
		await page.viewport(1440, 900);
		await expect.poll(() => display.compact).toBe(false);
		const settings = new Settings();
		globalState.settings = settings;
		vi.spyOn(Settings, 'save').mockResolvedValue();
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			DEFAULT_STYLE_PANEL_WIDTH
		);

		const component = render(StyleEditor);
		const resizer = component.getByTestId('style-panel-resizer').element();

		resizer.dispatchEvent(
			new PointerEvent('pointerdown', {
				bubbles: true,
				button: 0,
				clientX: DEFAULT_STYLE_PANEL_WIDTH
			})
		);
		document.dispatchEvent(
			new PointerEvent('pointermove', {
				bubbles: true,
				clientX: DEFAULT_STYLE_PANEL_WIDTH + 120
			})
		);
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			DEFAULT_STYLE_PANEL_WIDTH + 120
		);

		document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: -200 }));
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			stylePanelWidths.min
		);

		document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 1000 }));
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			stylePanelWidths.max
		);

		document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

		resizer.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Home' }));
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			stylePanelWidths.min
		);

		resizer.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
		expect(settings.persistentUiState.projectEditorLayout.stylePanelWidth).toBe(
			stylePanelWidths.min + 20
		);
	});
});

test('keeps the preview, timeline and inspector mounted from portrait to desktop and back', async () => {
	const initial = [window.innerWidth, window.innerHeight] as const;
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	try {
		await page.viewport(390, 844);
		await expect.poll(() => display.compact).toBe(true);
		const editor = render(StyleEditor);
		const root = editor.container.querySelector<HTMLElement>('.style-editor')!;
		root.style.height = '700px';
		const settings = root.querySelector<HTMLElement>('.settings')!;
		const preview = root.querySelector<HTMLElement>('.preview-area')!;
		const timeline = root.querySelector<HTMLElement>('.timeline-area')!;
		expect(preview.offsetHeight).toBeCloseTo(196, 0);
		expect(settings.offsetHeight).toBeGreaterThan(300);
		expect(timeline.inert).toBe(true);
		await editor.getByRole('button', { name: /Timeline/ }).click();
		expect(settings.inert).toBe(true);
		expect(timeline.inert).toBe(false);
		await page.viewport(844, 390);
		await expect.poll(() => root.classList.contains('landscape')).toBe(true);
		expect(timeline.getBoundingClientRect().left).toBeGreaterThanOrEqual(
			preview.getBoundingClientRect().right - 1
		);
		await page.viewport(1440, 900);
		await expect.poll(() => settings.inert).toBe(false);
		expect(timeline.inert).toBe(false);
		await page.viewport(390, 844);
		await expect.poll(() => settings.inert).toBe(true);
		expect(root.querySelector('.preview-area')).toBe(preview);
		expect(root.querySelector('.timeline-area')).toBe(timeline);
		expect(root.querySelector('.settings')).toBe(settings);
	} finally {
		cleanup();
		globalState.settings = undefined;
		await page.viewport(...initial);
	}
});
