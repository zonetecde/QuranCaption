import { chooseOption } from '../select';
import '../../../../../src/app.css';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Settings from '$lib/classes/settings/Settings.svelte';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import ShortcutsManager from '$lib/components/settings/ShortcutsManager.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { locales } from '$lib/i18n/i18n-util';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import {
	actionDescription,
	actionLabel,
	contextLabel,
	formatKey,
	shortcutText
} from '$lib/i18n/shortcutKey';

const originalSettings = globalState.settings;

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	vi.spyOn(Settings, 'save').mockResolvedValue();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	globalState.settings = originalSettings;
});

test('lists Ctrl+D with the full-text split and keeps focus on the search wrapper', async () => {
	const ui = render(ShortcutsManager);
	const search = ui.getByRole('searchbox');
	ui.container.classList.add('editor-shell');
	expect(getComputedStyle(search.element()).borderTopWidth).toBe('0px');
	await search.fill('keep the full text');
	expect(getComputedStyle(search.element()).outlineStyle).toBe('none');
	await expect
		.element(ui.getByRole('button', { name: formatKey('ctrl+d'), exact: true }))
		.toBeVisible();
});

test('finds descriptions and recorded wheel bindings, then edits a wheel shortcut', async () => {
	const ui = render(ShortcutsManager);
	const search = ui.getByRole('searchbox');
	await search.fill('preview forward by 2 seconds');
	await expect.element(ui.getByText('Move Forward', { exact: true })).toBeVisible();
	await ui.getByRole('button', { name: shortcutText('record') }).click();
	window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: 1 }));
	await expect.element(ui.getByText('Zoom with Scroll', { exact: true })).toBeVisible();
	expect(ui.container.textContent).not.toContain('Horizontal Scroll');
	expect(Settings.save).not.toHaveBeenCalled();
	await ui
		.getByRole('row', { name: /^Zoom with Scroll/ })
		.getByRole('button', { name: formatKey('ctrl+wheel'), exact: true })
		.click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
	expect(Settings.save).not.toHaveBeenCalled();
	window.dispatchEvent(new WheelEvent('wheel', { shiftKey: true, deltaY: 1 }));
	expect(globalState.settings!.shortcuts.TIMELINE.ZOOM.keys).toEqual(['shift+wheel']);
	expect(Settings.save).toHaveBeenCalledTimes(1);
});

test('adds, finds, removes, disables and restores a shortcut immediately', async () => {
	const action = globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_FORWARD;
	const ui = render(ShortcutsManager);
	const row = ui.getByRole('row', { name: /^Move Forward/ });
	await row.getByRole('button', { name: shortcutText('add') }).click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
	expect(Settings.save).not.toHaveBeenCalled();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, altKey: true }));
	expect(action.keys).toHaveLength(2);
	const combo = formatKey(action.keys[1]);
	await ui.getByRole('button', { name: shortcutText('record') }).click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, altKey: true }));
	await expect.element(ui.getByRole('searchbox')).toHaveValue(combo);
	await expect.element(row).toBeVisible();
	await ui.getByRole('searchbox').fill(combo.toLowerCase());
	await expect.element(row).toBeVisible();
	await ui.getByRole('searchbox').fill('');
	await row.getByRole('button', { name: 'Remove ' + combo }).click();
	expect(action.keys).toEqual(['arrowright']);
	await row.getByRole('button', { name: shortcutText('disable') }).click();
	expect(action.keys).toEqual([]);
	await chooseOption(ui.getByRole('button', { name: 'Filter' }).element(), 'unassigned');
	await row.getByRole('button', { name: 'Reset', exact: true }).click();
	expect(action.keys).toEqual(['arrowright']);
	expect(Settings.save).toHaveBeenCalledTimes(4);
});

test('asks before assigning a conflicting key and identifies both commands', async () => {
	const action = globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_FORWARD;
	const ui = render(ShortcutsManager);
	const binding = ui
		.getByRole('row', { name: /^Move Forward/ })
		.getByRole('button', { name: formatKey('arrowright'), exact: true });
	await binding.click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
	const prompt = ui.getByRole('dialog');
	await expect.element(prompt).toHaveTextContent(/Move Forward[\s\S]+Move Backward/);
	await prompt.getByRole('button', { name: 'Cancel' }).click();
	expect(action.keys).toEqual(['arrowright']);
	expect(Settings.save).not.toHaveBeenCalled();
	await binding.click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
	await prompt.getByRole('button', { name: 'Confirm', exact: true }).click();
	await expect.poll(() => action.keys).toEqual(['arrowleft']);
	await chooseOption(ui.getByRole('button', { name: 'Filter' }).element(), 'conflicts');
	expect(ui.container.textContent).toContain(shortcutText('conflictWith'));
	expect(ui.container.textContent).toContain('Move Backward');
	expect(Settings.save).toHaveBeenCalledTimes(1);
});

test('allows a video command to override a general preview shortcut', async () => {
	const ui = render(ShortcutsManager);
	const row = ui.getByRole('row').filter({ hasText: actionLabel('ADD_TRANSITION') });
	await row.getByRole('button', { name: formatKey('ctrl+t'), exact: true }).click();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
	await expect
		.poll(() => globalState.settings!.shortcuts.MONTAGE.ADD_TRANSITION.keys)
		.toEqual(['space']);
	expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
});

test.each([false, true])(
	'prefers the active video command over playback (reverse %s)',
	(reverse) => {
		const { MONTAGE, VIDEO_PREVIEW } = globalState.settings!.shortcuts;
		MONTAGE.ADD_TRANSITION.keys = ['space'];
		const transition = vi.fn(),
			playback = vi.fn();
		let video = true;
		const bindings = [
			{ key: MONTAGE.ADD_TRANSITION, enabled: () => video, onKeyDown: transition },
			{ key: VIDEO_PREVIEW.PLAY_PAUSE, priority: () => 0, onKeyDown: playback }
		];
		const dispose = ShortcutService.registerShortcuts(reverse ? bindings.reverse() : bindings);
		try {
			const press = new KeyboardEvent('keydown', { key: ' ', code: 'Space' });
			window.dispatchEvent(press);
			expect(transition).toHaveBeenCalledTimes(1);
			expect(playback).not.toHaveBeenCalled();
			video = false;
			window.dispatchEvent(press);
			expect(playback).toHaveBeenCalledTimes(1);
		} finally {
			dispose();
		}
	}
);

test('does not dispatch indistinguishable registrations until one is removed', () => {
	const key = globalState.settings!.shortcuts.VIDEO_PREVIEW.PLAY_PAUSE;
	const first = vi.fn(),
		second = vi.fn();
	const removeFirst = ShortcutService.registerShortcut({ key, onKeyDown: first });
	const removeSecond = ShortcutService.registerShortcut({ key, onKeyDown: second });
	try {
		const press = new KeyboardEvent('keydown', { key: ' ', code: 'Space' });
		window.dispatchEvent(press);
		expect(first).not.toHaveBeenCalled();
		expect(second).not.toHaveBeenCalled();
		removeFirst();
		window.dispatchEvent(press);
		expect(second).toHaveBeenCalledTimes(1);
	} finally {
		removeFirst();
		removeSecond();
	}
});

test('records Escape inside a modal without running its shortcut', async () => {
	const ui = render(ShortcutsManager);
	ui.container.classList.add('modal-wrapper');
	const onKeyDown = vi.fn();
	const dispose = ShortcutService.registerShortcut({
		key: { keys: ['escape'] },
		modal: true,
		onKeyDown
	});
	try {
		const add = ui
			.getByRole('row', { name: /^Move Forward/ })
			.getByRole('button', { name: shortcutText('add') });
		await add.click();
		await ui.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(Settings.save).not.toHaveBeenCalled();
		await add.click();
		add
			.element()
			.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
		expect(ui.container.querySelector('[role="dialog"]')).toBeNull();
		await expect
			.poll(() => globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_FORWARD.keys)
			.toContain('escape');
		expect(onKeyDown).not.toHaveBeenCalled();
	} finally {
		dispose();
	}
});

test('resets a whole category and then all shortcuts regardless of active filters', async () => {
	const shortcuts = globalState.settings!.shortcuts;
	shortcuts.VIDEO_PREVIEW.MOVE_FORWARD.keys = [];
	shortcuts.VIDEO_PREVIEW.MOVE_BACKWARD.keys = [];
	shortcuts.TIMELINE.ZOOM.keys = [];
	const ui = render(ShortcutsManager);
	await chooseOption(ui.getByRole('button', { name: 'Filter' }).element(), 'customized');
	await ui.getByRole('searchbox').fill('Move Forward');
	await ui.getByRole('button', { name: shortcutText('resetCategory') }).click();
	const confirm = ui.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true });
	await confirm.click();
	await expect.poll(() => shortcuts.VIDEO_PREVIEW.MOVE_BACKWARD.keys).toEqual(['arrowleft']);
	expect(shortcuts.TIMELINE.ZOOM.keys).toEqual([]);
	await ui.getByRole('button', { name: shortcutText('resetAll') }).click();
	await confirm.click();
	await expect
		.poll(() => shortcuts.TIMELINE.ZOOM.keys)
		.toEqual(new Settings().shortcuts.TIMELINE.ZOOM.keys);
	expect(Settings.save).toHaveBeenCalledTimes(2);
});

test('keeps the context searchable and shows it with the action description on hover or focus', async () => {
	const ui = render(ShortcutsManager);
	await ui.getByRole('searchbox').fill('Style Editor');
	const row = ui.getByRole('row', { name: /^Show alignment grid/ });
	const info = row.getByRole('button', { name: /^Details/ });
	const tooltip = ui.getByRole('tooltip');
	await expect.element(row).toBeVisible();
	expect((row.element() as HTMLElement).innerText).not.toContain('Style Editor');
	await info.hover();
	await expect.element(tooltip).toBeVisible();
	await expect.element(tooltip).toHaveTextContent(/Style Editor/);
	await expect.element(tooltip).toHaveTextContent(/preview/);
	await ui.getByRole('searchbox').hover();
	await expect.element(tooltip).not.toBeInTheDocument();
	(info.element() as HTMLButtonElement).focus();
	await expect.element(tooltip).toBeVisible();
	info.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	await expect.element(tooltip).not.toBeInTheDocument();
	await info.click();
	await expect.element(tooltip).toBeVisible();
	ui.container.querySelector('table')!.parentElement!.dispatchEvent(new Event('scroll'));
	await expect.element(tooltip).not.toBeInTheDocument();
});

test('describes the tabs, project types and editing conditions that apply to each command', () => {
	expect(contextLabel('SELECT_NEXT_WORD')).toMatch(/Subtitles Editor.*Quran recitation/);
	expect(contextLabel('TRANSCRIPT_BACKWARD')).toMatch(/Subtitles Editor.*Speech/);
	expect(contextLabel('FRAME_FORWARD')).toMatch(
		/Video editor.*Subtitles Editor.*Style Editor.*Export.*paused/
	);
	expect(contextLabel('NEXT_SUBTITLE')).not.toContain('Subtitles Editor');
	expect(contextLabel('TOGGLE_GRID')).toBe('Style Editor');
	expect(actionDescription('EDIT_LAST_SUBTITLE')).toMatch(/cursor.*Hold/);
});

test.each(locales)('shows localized actions and contexts in %s', (language) => {
	loadLocale(language);
	setLocale(language);
	const ui = render(ShortcutsManager);
	const buttons = ui.container.querySelectorAll('th[scope="row"] button[aria-describedby]');
	const commands = Object.values(globalState.settings!.shortcuts).flatMap(Object.keys);
	expect(buttons).toHaveLength(commands.length);
	buttons.forEach((button, index) => {
		const id = commands[index];
		const tooltip = document.getElementById(button.getAttribute('aria-describedby')!);
		expect(button.getAttribute('aria-label'), id).toContain(actionLabel(id));
		expect(tooltip?.getAttribute('role'), id).toBe('tooltip');
		expect(contextLabel(id).trim(), id).toBeTruthy();
		expect(actionDescription(id).trim(), id).toBeTruthy();
		expect(tooltip?.textContent, id).toContain(actionDescription(id));
		expect(tooltip?.textContent, id).toContain(contextLabel(id));
	});
	expect(ui.container.textContent).not.toContain('undefined');
	if (language === 'fr' && import.meta.env.TAURI_ENV_PLATFORM !== 'macos') {
		expect(formatKey('ctrl+shift+wheel')).toBe('Ctrl+Maj+Molette');
		expect(formatKey('space')).toBe('Espace');
		expect(formatKey('arrowleft')).toBe('←');
	}
});

test('routes only the highest active command and respects focus, menus, repeats and overlays', () => {
	const key = { keys: ['k'] };
	const primary = vi.fn(),
		fallback = vi.fn();
	let active = true;
	const dispose = ShortcutService.registerShortcuts([
		{ key, onKeyDown: fallback, repeat: true },
		{ key, onKeyDown: primary, priority: 10, enabled: () => active, overlay: true }
	]);
	const target = document.createElement('input');
	document.body.append(target);
	try {
		const press = new KeyboardEvent('keydown', { key: 'k', bubbles: true });
		target.dispatchEvent(press);
		target.setAttribute('role', 'menu');
		window.dispatchEvent(press);
		expect(primary).not.toHaveBeenCalled();
		target.removeAttribute('role');
		window.dispatchEvent(press);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: true }));
		expect(primary).toHaveBeenCalledTimes(1);
		expect(fallback).not.toHaveBeenCalled();
		active = false;
		target.dataset.shortcutOverlay = '';
		window.dispatchEvent(press);
		expect(fallback).not.toHaveBeenCalled();
		delete target.dataset.shortcutOverlay;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', repeat: true }));
		expect(fallback).toHaveBeenCalledTimes(1);
	} finally {
		target.remove();
		dispose();
	}
});

test('keeps Space available on the dialog background without stealing it from controls or modal commands', () => {
	const play = vi.fn(),
		local = vi.fn();
	const key = globalState.settings!.shortcuts.VIDEO_PREVIEW.PLAY_PAUSE;
	const dispose = ShortcutService.registerShortcut({ key, onKeyDown: play, allowOnButton: true });
	const dialog = document.body.appendChild(document.createElement('dialog'));
	dialog.innerHTML = '<button>Accept</button><input>';
	dialog.showModal();
	let enabled = false;
	const remove = ShortcutService.registerShortcut({
		key: { keys: ['space'] },
		modal: true,
		onKeyDown: local,
		enabled: () => enabled
	});
	try {
		const press = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true });
		for (const control of dialog.children) control.dispatchEvent(press);
		expect(play).not.toHaveBeenCalled();
		dialog.dispatchEvent(press);
		expect(play).toHaveBeenCalledTimes(1);
		enabled = true;
		dialog.dispatchEvent(press);
		expect(local).toHaveBeenCalledTimes(1);
		expect(play).toHaveBeenCalledTimes(1);
	} finally {
		remove();
		dispose();
		dialog.remove();
	}
});

test('ignores inactive dialogs, menus and overlays while respecting a second open dialog', () => {
	const play = vi.fn();
	const dispose = ShortcutService.registerShortcut({ key: { keys: ['k'] }, onKeyDown: play });
	const host = document.body.appendChild(document.createElement('div'));
	try {
		host.innerHTML = `
			<div inert><div class="modal-wrapper"></div></div>
			<div hidden><div role="menu"></div></div>
			<div aria-hidden="true"><div data-shortcut-overlay></div></div>
			<div style="display:none"><div role="dialog"></div></div>
			<div style="visibility:hidden" data-shortcut-capture></div>
			<dialog role="dialog"></dialog>`;
		const press = new KeyboardEvent('keydown', { key: 'k' });
		window.dispatchEvent(press);
		expect(play).toHaveBeenCalledTimes(1);
		const dialog = host.querySelector('dialog')!;
		dialog.show();
		window.dispatchEvent(press);
		expect(play).toHaveBeenCalledTimes(1);
		dialog.close();
		window.dispatchEvent(press);
		expect(play).toHaveBeenCalledTimes(2);
	} finally {
		host.remove();
		dispose();
	}
});

test('releases a held action once after modifier changes, blur or unmount', () => {
	const onKeyDown = vi.fn(),
		onKeyUp = vi.fn(),
		cancel = vi.fn();
	const dispose = ShortcutService.registerShortcut({
		key: { keys: ['ctrl+k', 'j'] },
		onKeyDown,
		onKeyUp,
		cancel
	});
	const press = new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true });
	try {
		window.dispatchEvent(press);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ' }));
		window.dispatchEvent(new KeyboardEvent('keyup', { key: 'k', code: 'KeyK' }));
		expect(onKeyDown).toHaveBeenCalledTimes(1);
		expect(onKeyUp).not.toHaveBeenCalled();
		window.dispatchEvent(new KeyboardEvent('keyup', { key: 'j', code: 'KeyJ' }));
		expect(onKeyUp).toHaveBeenCalledTimes(1);
		window.dispatchEvent(press);
		window.dispatchEvent(new Event('blur'));
		expect(cancel).toHaveBeenCalledTimes(1);
		window.dispatchEvent(press);
	} finally {
		dispose();
	}
	expect(cancel).toHaveBeenCalledTimes(2);
	window.dispatchEvent(press);
	expect(onKeyDown).toHaveBeenCalledTimes(3);
});
