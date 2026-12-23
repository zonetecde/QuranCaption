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
