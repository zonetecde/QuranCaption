import { page, userEvent } from '@vitest/browser/context';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Select from '$lib/components/shared/Select.svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import '../../../../../src/app.css';

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
});

afterEach(cleanup);

it.each([1280, 390])('searches and chooses an option from the keyboard at %i px', async (width) => {
	await page.viewport(width, 844);
	// Le menu se ferme sur resize. Laisser le navigateur terminer le changement de taille.
	await new Promise(requestAnimationFrame);
	const onChange = vi.fn();
	const options = [
		{ value: 'zero', label: 'Zero' },
		...Array.from({ length: 10 }, (_, index) => ({
			value: String(index),
			label: 'Option ' + index,
			disabled: index === 3
		}))
	];
	const component = render(Select, { value: 'zero', options, onChange });
	const trigger = component.getByRole('button', { name: 'Zero' });
	(trigger.element() as HTMLButtonElement).focus();
	await userEvent.keyboard('{Enter}');
	const search = page.getByRole('searchbox');
	await expect.element(search).toHaveFocus();
	await userEvent.keyboard('3{Enter}');
	expect(onChange).not.toHaveBeenCalled();
	await userEvent.keyboard('{Escape}');
	await expect.element(trigger).toHaveFocus();
	await expect.element(search).not.toBeInTheDocument();

	await userEvent.keyboard('{Enter}');
	await expect.element(search).toHaveFocus();
	await userEvent.keyboard('7{ArrowDown}');
	await expect.element(page.getByRole('menuitem', { name: 'Option 7' })).toHaveFocus();
	await userEvent.keyboard('{Enter}');
	expect(onChange).toHaveBeenCalledExactlyOnceWith('7');
	await expect.element(trigger).toHaveFocus();
});
