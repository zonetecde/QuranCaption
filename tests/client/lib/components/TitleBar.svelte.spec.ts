import { cleanup, render } from 'vitest-browser-svelte';
import { page } from '@vitest/browser/context';
import { afterEach, describe, expect, test } from 'vitest';

import '../../../../src/app.css';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import TitleBar from '$lib/components/shell/TitleBar.svelte';

describe('TitleBar direction', () => {
	afterEach(() => {
		cleanup();
		globalState.userProjectsDetails = [];
	});

	test('focuses home search with Ctrl+K without a second outline', async () => {
		await page.viewport(1440, 900);
		globalState.userProjectsDetails = [new ProjectDetail('Test', 'Reciter')];
		const { container } = render(TitleBar);
		const input = container.querySelector<HTMLInputElement>('.home-search input')!;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
		await expect.poll(() => document.activeElement === input).toBe(true);
		expect(getComputedStyle(input).outlineStyle).toBe('none');
		expect(getComputedStyle(input.parentElement!).borderTopWidth).toBe('1px');
	});

	test.each(['ltr', 'rtl'])('keeps window controls in LTR order in a %s layout', async (dir) => {
		await page.viewport(1440, 900);
		const { container } = render(TitleBar);
		container.dir = dir;

		expect(getComputedStyle(container.querySelector('header')!).direction).toBe(dir);
		const buttons = container.querySelectorAll('.window button');
		expect(buttons).toHaveLength(3);
		const [minimize, maximize, close] = Array.from(
			buttons,
			(button) => button.getBoundingClientRect().left
		);
		expect(minimize).toBeLessThan(maximize);
		expect(maximize).toBeLessThan(close);
	});
});
