import { tick } from 'svelte';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import TranslationWordSelector from '$lib/components/projectEditor/tabs/translationsEditor/workspace/translation/TranslationWordSelector.svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';

import Translation from '$lib/components/projectEditor/tabs/translationsEditor/workspace/translation/Translation.svelte';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { ProjectEditorState } from '$lib/classes/project/ProjectEditorState.svelte';
import {
	PredefinedSubtitleTranslation,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';

describe('translation editor card', () => {
	afterEach(() => {
		cleanup();
		globalState.currentProject = null;
	});

	test.each(['ai trimmed', 'community', 'review first'] as const)(
		'reports edits only for published AI splits (%s)',
		async (scenario) => {
			const status = scenario === 'review first' ? 'ai trimmed' : scenario;
			loadLocale('en');
			setLocale('en');
			const edition = new Edition('', 'english', 'Author', 'English', 'ltr', '', '', '', '');
			const translation = new VerseTranslation('Original', status);
			const ref = {
				id: crypto.randomUUID().replaceAll('-', '').repeat(2),
				updated: 123,
				segment: 0
			};
			translation.publication = {
				...ref,
				start: 0,
				end: 0,
				arabicStart: 0,
				arabicEnd: 0,
				reported: false
			};
			const subtitle = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true, {
				[edition.name]: translation
			});
			const track = new SubtitleTrack();
			track.clips = [subtitle];
			const project = new Project(
				new ProjectDetail('Test', 'test'),
				new ProjectContent(new Timeline([track]))
			);
			project.content.projectTranslation.addedTranslationEditions = [edition];
			project.content.projectTranslation.versesTranslations[edition.name] = {
				[subtitle.getVerseKey()]: 'Original words'
			};
			globalState.currentProject = project;
			const { container, unmount } = render(Translation, { edition, subtitle });
			const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({ reported: true }));
			try {
				expect(container.querySelector('.report')).not.toBeNull();
				if (scenario === 'review first') {
					container.querySelector<HTMLButtonElement>('.status')!.click();
					await tick();
					expect(translation.status).toBe('reviewed');
					expect(container.querySelector('.report')).not.toBeNull();
				}
				if (scenario === 'ai trimmed') {
					container.querySelector<HTMLButtonElement>('[data-word-index="1"]')!.click();
					await tick();
					expect(translation.text).toBe('Original words');
					expect(translation.publication).toBeUndefined();
				} else {
					container.querySelector<HTMLButtonElement>('.manual')!.click();
					await tick();
					expect(fetch).not.toHaveBeenCalled();
					const field = container.querySelector('textarea')!;
					for (const text of ['Changed', 'Changed again']) {
						field.value = text;
						field.dispatchEvent(new Event('input', { bubbles: true }));
						await tick();
					}
				}
				expect(translation.status).toBe('reviewed');
				const flag = container.querySelector<HTMLButtonElement>('.report');
				if (status === 'community') {
					expect(fetch).not.toHaveBeenCalled();
					expect(flag).toBeNull();
					return;
				}
				expect(fetch).toHaveBeenCalledTimes(1);
				expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ ...ref, kind: 'edit' });
				flag!.click();
				await vi.waitFor(() => expect(flag!.title).toBe('Translation reported'));
				expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual(ref);
				await unmount();
				expect(
					render(Translation, { edition, subtitle }).container.querySelector('.report')
				).toBeNull();
			} finally {
				fetch.mockRestore();
			}
		}
	);

	test('keeps separate word links when adding and redrawing a touch range', async () => {
		loadLocale('en');
		setLocale('en');
		const edition = new Edition('', 'english', 'Author', 'English', 'ltr', '', '', '', '');
		const translation = new VerseTranslation('one two three four five six', 'reviewed');
		translation.setWbwRange(0, 0, 2);
		translation.setWbwRange(1, 3, 3);
		const subtitle = new SubtitleClip(0, 1000, 1, 1, 0, 1, 'أ ب', [], true, true, {
			[edition.name]: translation
		});
		const track = new SubtitleTrack();
		track.clips = [subtitle];
		const project = new Project(
			new ProjectDetail('Test', 'test'),
			new ProjectContent(new Timeline([track]))
		);
		project.content.projectTranslation.addedTranslationEditions = [edition];
		project.projectEditorState.translationsEditor.isTranslationWbwMappingMode = true;
		globalState.currentProject = project;
		const { container } = render(Translation, { edition, subtitle });
		const words = container.querySelectorAll<HTMLButtonElement>('.translation-word');
		/** @returns {number[]} Indices affichés pour le mot arabe actif. */
		const chosen = () =>
			Array.from(container.querySelectorAll<HTMLElement>('.chosen'), (el) =>
				Number(el.dataset.wordIndex)
			);
		for (const [from, to, expected] of [
			[5, 4, [0, 1, 2, 4, 5]],
			[0, 1, [0, 1, 4, 5]]
		] as const) {
			for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
				const rect = words[type === 'pointerdown' ? from : to].getBoundingClientRect();
				words[from].dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						cancelable: true,
						pointerType: 'touch',
						isPrimary: true,
						pointerId: 3,
						clientX: rect.left + rect.width / 2,
						clientY: rect.top + rect.height / 2
					})
				);
				await tick();
				if (type !== 'pointerdown') expect(chosen()).toEqual(expected);
			}
		}
		words[0].click();
		await tick();
		expect(chosen()).toEqual([1, 4, 5]);
		words[0].click();
		await tick();
		expect(chosen()).toEqual([0, 1, 4, 5]);
		expect(translation.wbwRanges).toContainEqual({
			arabicWordIndex: 1,
			startUnitIndex: 3,
			endUnitIndex: 3
		});
	});

	test('selects a touch range and ignores scrolling', () => {
		const target = document.createElement('div');
		document.body.append(target);
		const onSelection = vi.fn();
		try {
			render(TranslationWordSelector, {
				target,
				props: {
					words: [
						{ text: 'First', wordIndex: 4 },
						{ text: 'Last', wordIndex: 5 }
					],
					onSelection
				}
			});
			const [first, last] = target.querySelectorAll('button');
			expect(getComputedStyle(first.parentElement!).touchAction).toBe('pan-y');
			const start = first.getBoundingClientRect();
			const end = last.getBoundingClientRect();
			const options = {
				bubbles: true,
				cancelable: true,
				pointerType: 'touch',
				isPrimary: true,
				pointerId: 3,
				clientX: start.left + 2,
				clientY: start.top + 3
			};
			first.dispatchEvent(new PointerEvent('pointerdown', options));
			first.dispatchEvent(new PointerEvent('pointercancel', options));
			expect(onSelection).not.toHaveBeenCalled();
			first.dispatchEvent(new PointerEvent('pointerdown', options));
			first.dispatchEvent(
				new PointerEvent('pointermove', {
					...options,
					clientX: start.left + 12,
					clientY: start.top + 40
				})
			);
			first.dispatchEvent(new PointerEvent('pointerup', options));
			expect(onSelection).not.toHaveBeenCalled();
			first.dispatchEvent(new PointerEvent('pointerdown', options));
			first.dispatchEvent(
				new PointerEvent('pointermove', {
					...options,
					clientX: end.left + 2,
					clientY: end.top + 3
				})
			);
			first.dispatchEvent(new PointerEvent('pointerup', options));
			expect(onSelection).toHaveBeenCalledExactlyOnceWith(4, 5);
		} finally {
			target.remove();
		}
	});

	test('offers word selection only for manual AI errors and keeps the text until selection', async () => {
		const edition = new Edition('', 'english', 'Author', 'English', 'ltr', '', '', '', '');
		const subtitle = new SubtitleClip(0, 1000, 1, 1, 0, 0, 'verse', [], true, true);
		const translation = new VerseTranslation('Free text', 'ai error');
		translation.isBruteForce = true;
		subtitle.translations[edition.name] = translation;
		globalState.currentProject = {
			projectEditorState: new ProjectEditorState(),
			content: {
				timeline: new Timeline([new SubtitleTrack()]),
				projectTranslation: {
					addedTranslationEditions: [edition],
					versesTranslations: { [edition.name]: { [subtitle.getVerseKey()]: 'Original words' } }
				}
			}
		} as never;

		const { container } = render(Translation, { edition, subtitle });
		const field = container.querySelector('textarea')!;
		const button = container.querySelector<HTMLButtonElement>('textarea + button.btn-accent')!;
		expect(button.getBoundingClientRect().top).toBe(field.getBoundingClientRect().bottom);
		expect(getComputedStyle(field).borderBottomLeftRadius).toBe('0px');
		expect(getComputedStyle(button).borderTopLeftRadius).toBe('0px');
		expect(getComputedStyle(button).borderBottomLeftRadius).toBe('6px');
		translation.status = 'reviewed';
		await vi.waitFor(() => expect(container.querySelector('.btn-accent')).toBeNull());
		translation.status = 'ai error';
		await vi.waitFor(() => expect(container.querySelector('.btn-accent')).not.toBeNull());
		container.querySelector<HTMLButtonElement>('.btn-accent')!.click();
		await vi.waitFor(() => expect(container.querySelector('textarea')).toBeNull());
		expect(container.textContent).toContain('Original');
		expect(translation.text).toBe('Free text');
	});

	test('renders a predefined subtitle while WBW mapping mode is active', () => {
		const projectEditorState = new ProjectEditorState();
		projectEditorState.translationsEditor.isTranslationWbwMappingMode = true;
		globalState.currentProject = {
			projectEditorState,
			content: { timeline: new Timeline([new SubtitleTrack()]) }
		} as never;

		const edition = new Edition('', 'english', 'Author', 'English', 'ltr', '', '', '', '');
		const subtitle = new PredefinedSubtitleClip(0, 1_000, 'Sadaqa', '', false, null, null);
		subtitle.translations[edition.name] = new PredefinedSubtitleTranslation(
			'Allah Almighty has spoken the truth'
		);

		const component = render(Translation, { edition, subtitle: subtitle as never });

		expect(component.container.querySelector('input[type="text"]')).toHaveValue(
			'Allah Almighty has spoken the truth'
		);
	});
});

test.each(['pointercancel', 'unmount'])(
	'cancelling a touch drag via %s discards the preview',
	(end) => {
		const target = document.createElement('div');
		document.body.append(target);
		const onSelection = vi.fn();
		try {
			render(TranslationWordSelector, {
				target,
				props: {
					words: [
						{ text: 'First', wordIndex: 4 },
						{ text: 'Last', wordIndex: 5 }
					],
					onSelection
				}
			});
			const [first, last] = target.querySelectorAll('button');
			for (const [type, button] of [
				['pointerdown', first],
				['pointermove', last],
				[end, last]
			] as const) {
				if (type === 'unmount') {
					cleanup();
					break;
				}
				const r = button.getBoundingClientRect();
				first.dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						cancelable: true,
						pointerType: 'touch',
						pointerId: 2,
						isPrimary: true,
						clientX: r.left + 3,
						clientY: r.top + 3
					})
				);
			}
			expect(onSelection).not.toHaveBeenCalled();
		} finally {
			target.remove();
			cleanup();
		}
	}
);
