import { cleanup, render } from 'vitest-browser-svelte';
import { page } from '@vitest/browser/context';
import { afterEach, describe, expect, test } from 'vitest';

import TitleBar from '$lib/components/shell/TitleBar.svelte';

describe('TitleBar direction', () => {
	afterEach(cleanup);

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
