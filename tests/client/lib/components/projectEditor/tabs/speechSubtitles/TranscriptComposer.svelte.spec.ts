import { Edition } from '$lib/classes/translations/Edition';
import { citationPart, quranPart, textPart } from '$lib/core/speechParts';
import '../../../../../../../src/app.css';
import { page } from 'vitest/browser';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import LL, { setLocale } from '$lib/i18n/i18n-svelte';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { tick } from 'svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { AssetTrack, CustomTextTrack } from '$lib/classes/timeline/tracks';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	seedSubtitlesEditorQuranFixture,
	resetSubtitlesEditorProjectFixture
} from '../../../../../fixtures/subtitlesEditor/projectFixture';
import SubtitlesEditor from '$lib/components/projectEditor/tabs/speechSubtitles/SubtitlesEditor.svelte';
import { getProjectSession } from '$lib/editor/session/projectSession';
import { setSubtitleBoundary } from '$lib/services/subtitles/SubtitleActions';
import { applyTimelineEdit, planTimelineMove } from '$lib/editor/timeline/timelineEdits';
import { applyManualWordTimings } from '$lib/services/segmentation/review';
import { get } from 'svelte/store';

vi.mock('$lib/components/projectEditor/timeline/Timeline.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));
vi.mock('$lib/components/projectEditor/videoPreview/VideoPreview.svelte', async () => ({
	default: (await import('../../../../../stubs/EmptyComponent.svelte')).default
}));

describe('speech transcript composer', () => {
	afterEach(() => {
		cleanup();
		resetSubtitlesEditorProjectFixture();
		vi.restoreAllMocks();
	});
	/**
	 * Monte le compositeur complet avec le corpus local et une piste de discours.
	 * @param {number} width Largeur de la fenêtre en pixels.
	 * @returns {Promise<object>} Éditeur, historique et textes de l'interface.
	 */
	async function mountComposer(width: number) {
		await page.viewport(width, 800);
		loadLocale('en');
		setLocale('en');
		seedSubtitlesEditorQuranFixture();
		globalState.settings = new Settings();
		globalState.currentProject = new Project(
			new ProjectDetail('Lesson', 'Speaker', undefined, undefined, null, null, 'speech'),
			new ProjectContent(new Timeline([new SpeechTrack(), new AssetTrack(TrackType.Audio)]))
		);
		vi.spyOn(globalState, 'updateVideoPreviewUI').mockImplementation(() => undefined);
		globalState.getTimelineState.cursorPosition = 3000;
		const { history } = getProjectSession(globalState.currentProject);
		const unchanged = history.checkpoint();
		const editor = render(SubtitlesEditor);
		const root = editor.container.querySelector<HTMLElement>('.panels')!.parentElement!;
		root.style.height = '760px';
		await tick();
		expect(unchanged()).toBe(true);
		const ll = get(LL);

		vi.spyOn(globalState, 'getStyle').mockReturnValue({ value: 0 } as ReturnType<
			typeof globalState.getStyle
		>);
		return { root, history, ll };
	}

	test('audit - preserve original word styling after quoting a selection', async () => {
		const { root } = await mountComposer(1280);
		const part = textPart('one two three');
		part.inlineStyleRuns = [
			{ startWordIndex: 2, endWordIndex: 2, bold: true, italic: false, underline: false }
		];
		globalState.getSpeechTrack.addTranscript([part], 3000, 0);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		input.focus();
		input.setSelectionRange(4, 7);
		await page.getByRole('button', { name: 'Insert quotation' }).click();
		await tick();
		expect(clip.parts.map((p) => p.type)).toEqual(['text', 'citation', 'text']);
		expect(clip.parts[2].inlineStyleRuns?.[0]?.startWordIndex).toBe(0);
	});

	test('audit - Cancel restores a transcript after a long editing session', async () => {
		const { root } = await mountComposer(1280);
		globalState.getSpeechTrack.addTranscript('Before', 3000, 0);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		input.focus();
		for (let i = 1; i <= 105; i++) {
			input.value = 'a'.repeat(i);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
		}
		expect(clip.text).toBe('a'.repeat(105));
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(clip.text).toBe('Before');
		const { history } = getProjectSession(globalState.currentProject!);
		expect(history.redo()).toBe(true);
		expect(clip.text).toBe('a'.repeat(105));
		expect(history.undo()).toBe(true);
		expect(clip.text).toBe('Before');
		expect(history.undo()).toBe(true);
		expect(globalState.getSpeechClips).toHaveLength(0);
	});

	test('cancel restores the initial parts across more than 100 separate field edits', async () => {
		const { root } = await mountComposer(1280);
		globalState.getSpeechTrack.addTranscript(
			[textPart('Before'), citationPart('Quote'), textPart('After')],
			3000,
			0
		);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		const original = JSON.stringify(clip.parts);
		const fields = root.querySelectorAll<HTMLTextAreaElement>('textarea');
		for (let i = 0; i < 105; i++) {
			const field = fields[i % 2];
			field.value = 'change ' + i;
			field.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
		}
		expect(clip.text).toContain('104');
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(JSON.stringify(clip.parts)).toBe(original);
	});

	test('loads neighbouring words when scrolling in a long speech', async () => {
		const { root } = await mountComposer(1280);
		const track = globalState.getSpeechTrack;
		for (let i = 0; i < 50; i++)
			track.addTranscript(
				'one two three four five six seven eight nine ten',
				(i + 1) * 1000,
				i * 1000
			);
		globalState.getSubtitlesEditorState.editSubtitle = globalState.getSpeechClips[25];
		await expect.poll(() => root.querySelector('[data-word-index="250"]')).toBeTruthy();
		const band = root.querySelector<HTMLElement>('.transcript-band')!;
		expect(band.querySelectorAll('.transcript-word').length).toBeLessThan(500);
		band.scrollLeft = band.scrollWidth;
		band.dispatchEvent(new Event('scroll'));
		await expect.poll(() => !!band.querySelector('[data-word-index="400"]')).toBe(true);
		band.scrollLeft = 0;
		band.dispatchEvent(new Event('scroll'));
		await expect.poll(() => !!band.querySelector('[data-word-index="100"]')).toBe(true);
	});

	test('cancel preserves a vocalized transcript and its translation after removing a quote', async () => {
		initializeClassRegistry();
		const { root, history, ll } = await mountComposer(1280);
		const project = globalState.currentProject!;
		project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
		const fr = new Edition('fr', 'fr', 'Test', 'French', 'ltr', 'project-language', '', '', '');
		globalState.getProjectTranslation.addedTranslationEditions.push(fr);
		const source = textPart('قال');
		const quote = citationPart('Quote');
		globalState.getSpeechTrack.addTranscript([source, quote], 3000, 0);
		const clip = globalState.getSpeechClips[0];
		const tr = clip.getTranslation('fr');
		tr.textPart(source.id).text = 'Il a dit';
		tr.textPart(quote.id).text = 'Citation';
		tr.updateStatus('reviewed', fr, project);
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		root
			.querySelector<HTMLButtonElement>(
				'[data-structured-transcript-editor] button[aria-label="' + ll.common.remove() + '"]'
			)!
			.click();
		await tick();
		expect(tr.parts[quote.id]).toBeUndefined();
		// La vocalisation remplace les portions en conservant les liens de traduction.
		history.track('tashkeel', () => {
			clip.parts = clip.parts.map((p) => (p.id === source.id ? { ...p, text: 'قَالَ' } : p));
		});
		await tick();
		const saved = encodeProject(project);
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(clip.text).toBe('قَالَ');
		expect(encodeProject(project)).toEqual(saved);
		expect(tr.status).toBe('to review');
		expect(decodeProject(saved).content.timeline.getSubtitleTrack().clips[0]).toMatchObject({
			text: 'قَالَ'
		});
	});

	test.each(['start', 'end', 'both', 'move then end'] as const)(
		'cancel restores the original words at the new %s boundary',
		async (edge) => {
			initializeClassRegistry();
			const { root, history } = await mountComposer(1280);
			const project = globalState.currentProject!;
			project.content.timeline.tracks.push(new AssetTrack(TrackType.Video), new CustomTextTrack());
			globalState.getSpeechTrack.addTranscript('Hello world', 3000, 1000);
			const clip = globalState.getSpeechClips[0];
			clip.alignmentMetadata = {
				source: 'manual',
				matchedText: clip.text,
				timeFrom: 1,
				timeTo: 3,
				words: [
					{ word: 'Hello', start: 0.1, end: 0.7 },
					{ word: 'world', start: 1, end: 1.75 }
				]
			};
			clip.wbwTimestampsManuallyEdited = true;
			clip.wordLinks = [1];
			globalState.getSubtitlesEditorState.editSubtitle = clip;
			await tick();
			const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
			input.value = 'Good morning';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
			expect(clip.text).toBe('Good morning');
			const earlier = edge === 'start' || edge === 'both';
			const moved = edge === 'move then end';
			if (moved) {
				expect(await applyTimelineEdit(project, planTimelineMove(project, clip.id, [], 2000))).toBe(
					true
				);
				await tick();
			}
			if (earlier) {
				globalState.getTimelineState.cursorPosition = 500;
				await setSubtitleBoundary('start');
				await tick();
			}
			const end = moved ? 4500 : edge === 'both' ? 2500 : earlier ? 3000 : 3500;
			if (edge !== 'start') {
				globalState.getTimelineState.cursorPosition = end;
				await setSubtitleBoundary('end');
			}
			await page.getByRole('button', { name: 'Cancel', exact: true }).click();
			const saved = encodeProject(project);
			const reopened = decodeProject(saved).content.timeline.getSubtitleTrack().clips[0];
			expect(JSON.stringify(saved)).not.toContain('timelineShift');
			expect(reopened).toMatchObject({
				text: 'Hello world',
				startTime: earlier ? 500 : moved ? 2000 : 1000,
				endTime: end,
				wbwTimestampsManuallyEdited: true,
				wordLinks: [1],
				alignmentMetadata: {
					matchedText: 'Hello world',
					timeFrom: earlier ? 0.5 : moved ? 2 : 1,
					timeTo: end / 1000,
					words: [
						{ word: 'Hello', start: earlier ? 0.6 : 0.1, end: earlier ? 1.2 : 0.7 },
						{
							word: 'world',
							start: earlier ? 1.5 : 1,
							end: edge === 'both' ? 2 : earlier ? 2.25 : 1.75
						}
					]
				}
			});
			expect(history.undo()).toBe(true);
			expect(clip.text).toBe('Good morning');
			expect(history.redo()).toBe(true);
			expect(encodeProject(project)).toEqual(saved);
		}
	);

	test('cancel keeps a new manual timing made on the restored text', async () => {
		const { root } = await mountComposer(1280);
		globalState.getSpeechTrack.addTranscript('Hello', 3000, 0);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		for (const text of ['Hey', 'Hello']) {
			input.value = text;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await tick();
			expect(clip.text).toBe(text);
		}
		const words = [{ word: 'Hello', location: '1', start: 0.1, end: 2.8 }];
		expect(applyManualWordTimings(globalState.currentProject!, clip, words)).toBe(true);
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(clip.wbwTimestampsManuallyEdited).toBe(true);
		expect(clip.alignmentMetadata?.words).toEqual(words);
	});

	test('cancel leaves a separate command intact', async () => {
		const { root, history } = await mountComposer(1280);
		globalState.getSpeechTrack.addTranscript('Before', 3000, 0);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		input.value = 'After';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		history.track('bookmark', () => {
			clip.bookmarked = true;
		});
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect(clip.bookmarked).toBe(true);
		expect(clip.text).toBe('Before');
	});
	test('quotes only the selected text and undoes the insertion in a creation draft', async () => {
		const { root } = await mountComposer(1280);
		const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		await page.getByRole('textbox').fill('Before, quote!\nAfter.');
		input.setSelectionRange(8, 14);
		await page.getByRole('button', { name: 'Insert quotation' }).click();
		const fields = () => Array.from(root.querySelectorAll('textarea'), (el) => el.value);
		expect(fields()).toEqual(['Before, ', 'quote!', '\nAfter.']);
		expect(document.activeElement).toBe(root.querySelector('.transcript-quotation-input'));
		root.querySelector<HTMLButtonElement>('footer .history button')!.click();
		await tick();
		expect(fields()).toEqual(['Before, quote!\nAfter.']);
		root.querySelectorAll<HTMLButtonElement>('footer .history button')[1].click();
		await tick();
		expect(fields()).toEqual(['Before, ', 'quote!', '\nAfter.']);
	});
	test('isolates shortcuts in inputs and in the verse dialog and cancels autosaves', async () => {
		const { root } = await mountComposer(1280);
		const track = globalState.getSpeechTrack;
		track.addTranscript('Before', 3000, 0);
		const clip = globalState.getSpeechClips[0];
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await tick();
		ShortcutService.init();
		try {
			const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
			await page.getByRole('textbox').fill('After');
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));
			expect(clip.text).toBe('After');
			await page.getByRole('button', { name: 'Insert verse' }).click();
			document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));
			expect(track.clips).toHaveLength(1);
			const dialog = root.querySelector('dialog')!;
			dialog.dispatchEvent(new Event('cancel'));
			await tick();
			await page.getByRole('button', { name: 'Cancel', exact: true }).click();
			expect(clip.text).toBe('Before');
		} finally {
			ShortcutService.cleanup();
		}
	});
	test('discards a pending range on cancellation and navigation', async () => {
		const { root, history } = await mountComposer(1280);
		const track = globalState.getSpeechTrack;
		track.addTranscript('one two', 1500, 0);
		track.addTranscript('three four', 3000, 1500);
		globalState.getSubtitlesEditorState.editSubtitle = globalState.getSpeechClips[0];
		await expect.poll(() => root.querySelectorAll('.transcript-word').length).toBe(4);
		const unchanged = history.checkpoint();
		const word = root.querySelector<HTMLButtonElement>('.transcript-word')!;
		word.click();
		await tick();
		root.querySelector<HTMLButtonElement>('.apply + button')!.click();
		await tick();
		expect(root.querySelector('.apply')).toBeNull();
		word.click();
		await tick();
		globalState.getSubtitlesEditorState.editSubtitle = globalState.getSpeechClips[1];
		await tick();
		expect(root.querySelector('.apply')).toBeNull();
		expect(unchanged()).toBe(true);
	});
	test('keeps exact timing offsets and identity through Apply, Save and Undo', async () => {
		const { root, history } = await mountComposer(1280);
		const track = globalState.getSpeechTrack;
		const part = citationPart('first last');
		track.addTranscript([part], 3000, 0);
		const clip = globalState.getSpeechClips[0];
		const last = { word: 'last', start: 1.2, end: 2.8 };
		clip.alignmentMetadata = {
			source: 'manual',
			timeFrom: 0,
			timeTo: 3,
			words: [{ word: 'first', start: 0, end: 1 }, last]
		};
		globalState.getSubtitlesEditorState.editSubtitle = clip;
		await expect.poll(() => root.querySelectorAll('.transcript-word').length).toBe(2);
		const word = page.getByRole('button', { name: 'last', exact: true });
		track.locked = true;
		await word.click();
		await page.getByRole('button', { name: 'Apply', exact: true }).click();
		expect(clip.text).toBe('first last');
		track.locked = false;
		await word.click();
		await page.getByRole('button', { name: 'Apply', exact: true }).click();
		const unchanged = history.checkpoint();
		await page.getByRole('button', { name: 'Save changes', exact: true }).click();
		expect(unchanged()).toBe(true);
		expect(clip.parts[1]).toEqual({ ...part, text: 'last' });
		expect(clip.alignmentMetadata?.words).toEqual([last]);
		expect(history.undo()).toBe(true);
		expect(clip.text).toBe('first last');
		expect(clip.alignmentMetadata?.words).toHaveLength(2);
	});
	test('uses live transcript bindings only in the composer during text entry', async () => {
		const { root } = await mountComposer(1280);
		const keys = globalState.settings!.shortcuts.EDITING;
		keys.SAVE_TRANSCRIPT.keys = ['alt+enter'];
		keys.TRANSCRIPT_NEW_LINE.keys = ['alt+n'];
		keys.TRANSCRIPT_FORWARD.keys = ['alt+j'];
		const field = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		await page.getByRole('textbox').fill('FirstLast');
		field.setSelectionRange(5, 5);
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		expect(globalState.getSpeechClips).toHaveLength(0);
		const options = { bubbles: true, cancelable: true, altKey: true };
		field.dispatchEvent(new KeyboardEvent('keydown', { ...options, key: 'n' }));
		await tick();
		expect(field.value).toBe('First\nLast');
		const other = root.appendChild(document.createElement('textarea'));
		other.dispatchEvent(new KeyboardEvent('keydown', { ...options, key: 'j' }));
		other.remove();
		expect(globalState.getTimelineState.cursorPosition).toBe(3000);
		field.dispatchEvent(new KeyboardEvent('keydown', { ...options, key: 'j' }));
		expect(globalState.getTimelineState.cursorPosition).toBe(5000);
		field.dispatchEvent(new KeyboardEvent('keydown', { ...options, key: 'Enter' }));
		await tick();
		expect(globalState.getSpeechClips[0].text).toBe('First\nLast');
	});

	test('creates and removes a transcript in a real gap without moving its neighbours', async () => {
		const { root, history, ll } = await mountComposer(1280);
		const track = globalState.getSpeechTrack;
		const first = new SpeechClip(1000, 1800, 'First');
		const last = new SpeechClip(3500, 4500, 'Last');
		track.clips = [first, last];
		globalState.getTimelineState.cursorPosition = 2500;
		const key = globalState.settings!.shortcuts.SUBTITLES_EDITOR.EDIT_LAST_SUBTITLE.keys[0];
		ShortcutService.init();
		try {
			document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
			document.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
			await tick();
			expect(track.getCurrentClip(2500)).toBeNull();
			const input = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
			input.value = 'Middle';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
			await tick();
			const added = globalState.getSpeechClips[1];
			expect(added.text).toBe('Middle');
			expect([added.startTime, added.endTime]).toEqual([1800, 3500]);
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(3500);
			expect(track.getCurrentClip(500)).toBeNull();
			expect(track.getCurrentClip(5000)).toBeNull();
			root.querySelector<HTMLElement>('[data-transcript-id="' + added.id + '"]')!.click();
			await tick();
			await page.getByRole('button', { name: ll.editor.removeSubtitleContext() }).click();
			expect(track.clips).toEqual([first, last]);
			expect(track.getCurrentClip(2500)).toBeNull();
			expect(history.undo()).toBe(true);
			expect(track.clips).toEqual([first, added, last]);
			expect(history.redo()).toBe(true);
			globalState.getTimelineState.cursorPosition = 2300;
			const markKey = globalState.settings!.shortcuts.SUBTITLES_EDITOR.MARK_SUBTITLE_START.keys[0];
			document.dispatchEvent(new KeyboardEvent('keydown', { key: markKey, bubbles: true }));
			expect(track.clips).toEqual([first, last]);
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(2300);
			globalState.getTimelineState.cursorPosition = 2700;
			const partial = root.querySelector<HTMLTextAreaElement>('#transcript-text')!;
			partial.value = 'Partial';
			partial.dispatchEvent(new Event('input', { bubbles: true }));
			partial.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
			await tick();
			expect(track.getCurrentClip(2000)).toBeNull();
			expect(track.getCurrentClip(3000)).toBeNull();
			expect(track.getCurrentClip(2500)).toMatchObject({ startTime: 2300, endTime: 2700 });
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(2700);
			expect(history.undo()).toBe(true);
			expect(track.getCurrentClip(2500)).toBeNull();
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(2300);
			expect(history.redo()).toBe(true);
			expect(globalState.getSubtitlesEditorState.markedSubtitleStart).toBe(2700);
		} finally {
			ShortcutService.cleanup();
		}
	});

	test.each(['citation', 'quran'])(
		'removes only the selected %s and restores the same identities with undo/redo',
		async (mode) => {
			const { root, history, ll } = await mountComposer(1280);
			const first =
				mode === 'citation'
					? citationPart('One')
					: quranPart({ surah: 1, verse: 1, startWord: null, endWord: null });
			const second =
				mode === 'citation'
					? citationPart('Two')
					: quranPart({ surah: 1, verse: 1, startWord: null, endWord: null });
			const before = textPart('Before');
			const between = textPart('then');
			const style = {
				startWordIndex: 0,
				endWordIndex: 0,
				bold: true,
				italic: false,
				underline: false
			};
			globalState.getProjectTranslation.addedTranslationEditions.push(
				new Edition('fr', 'fr', 'Test', 'French', 'ltr', 'project-language', '', '', '')
			);
			second.inlineStyleRuns = [style];
			const source = [before, first, between, second];
			expect(
				globalState.getSpeechTrack.addTranscript(
					source,
					globalState.getTimelineState.cursorPosition
				)
			).toBe(true);
			const clip = globalState.getSpeechClips[0];
			const tr = clip.getTranslation('fr');
			tr.textPart(before.id).text = 'Avant';
			tr.textPart(between.id).text = 'puis';
			const trailingSlot = clip.parts.at(-1)!;
			tr.textPart(trailingSlot.id).text = 'après';
			if (mode === 'citation') {
				tr.textPart(first.id).text = 'Un';
				tr.textPart(second.id).text = 'Deux';
			} else
				tr.quranPart(second.id).selection = {
					isBruteForce: true,
					manualText: 'second only',
					startUnitIndex: 0,
					endUnitIndex: 3
				};
			tr.parts[second.id].inlineStyleRuns = [style];
			await tick();
			const row = root.querySelector<HTMLButtonElement>('[data-transcript-id]')!;
			row.click();
			await tick();
			const controls = root.querySelectorAll<HTMLButtonElement>(
				'[data-structured-transcript-editor] button[aria-label="' + ll.common.remove() + '"]'
			);
			expect(controls.length).toBe(2);
			controls[0].click();
			await tick();
			expect(clip.parts.filter((part) => part.type !== 'text').map((part) => part.id)).toEqual([
				second.id
			]);
			expect(tr.parts[first.id]).toBeUndefined();
			expect(clip.parts.find((part) => part.id === second.id)?.inlineStyleRuns).toEqual([style]);
			expect(tr.textPart(before.id).text).toBe('Avant');
			expect(tr.textPart(between.id).text).toBe('puis');
			expect(tr.parts[second.id].inlineStyleRuns).toEqual([style]);
			const translated = mode === 'citation' ? 'Deux' : 'second only';
			expect(row.textContent).toContain(translated);
			expect(history.undo()).toBe(true);
			await tick();
			expect(clip.parts.filter((part) => part.type !== 'text').map((part) => part.id)).toEqual([
				first.id,
				second.id
			]);
			if (mode === 'citation') expect(tr.textPart(first.id).text).toBe('Un');
			expect(history.redo()).toBe(true);
			await tick();
			expect(row.textContent).toContain(translated);
			expect(tr.parts[second.id].inlineStyleRuns).toEqual([style]);
			if (mode === 'citation') {
				const quote = root.querySelector<HTMLTextAreaElement>('.transcript-quotation-input')!;
				quote.value = '';
				quote.dispatchEvent(new Event('input', { bubbles: true }));
				await tick();
				expect(tr.textPart(second.id).text).toBe('Deux');
				quote.value = 'Two';
				quote.dispatchEvent(new Event('input', { bubbles: true }));
				await tick();
				const lastWord = page.getByRole('button', { name: 'Two', exact: true });
				await lastWord.click();
				await page.getByRole('button', { name: 'Apply', exact: true }).click();
				await tick();
				expect(clip.parts.find((part) => part.type === 'citation')?.id).toBe(second.id);
				expect(clip.parts.at(-1)?.id).toBe(trailingSlot.id);
				expect(tr.textPart(trailingSlot.id).text).toBe('après');
				expect(row.textContent).toContain(translated);
			}
		}
	);

	test('applies one edit after confirming a word drag and restores all portions with one undo', async () => {
		const { root, history } = await mountComposer(1280);
		const first = citationPart('Left');
		const last = citationPart('Right');
		expect(
			globalState.getSpeechTrack.addTranscript(
				[first, textPart('one two'), last],
				globalState.getTimelineState.cursorPosition
			)
		).toBe(true);
		const clip = globalState.getSpeechClips[0];
		await tick();
		root.querySelector<HTMLButtonElement>('[data-transcript-id]')!.click();
		await tick();
		await expect.poll(() => root.querySelectorAll('.transcript-word').length).toBe(4);
		const buttons = root.querySelectorAll<HTMLButtonElement>('.transcript-word');
		const unchanged = history.checkpoint();
		buttons[1].dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
		buttons[2].dispatchEvent(new MouseEvent('mouseenter'));
		await tick();
		expect(unchanged()).toBe(true);
		buttons[3].dispatchEvent(new MouseEvent('mouseenter'));
		window.dispatchEvent(new MouseEvent('mouseup'));
		await tick();
		expect(unchanged()).toBe(true);
		await page.getByRole('button', { name: 'Apply', exact: true }).click();
		expect(clip.text).toBe('one two Right');
		expect(clip.parts.find((part) => part.type === 'citation')?.id).toBe(last.id);
		expect(history.undo()).toBe(true);
		expect(clip.parts.filter((part) => part.type === 'citation').map((part) => part.id)).toEqual([
			first.id,
			last.id
		]);
	});

	test('keeps a time as a literal quotation on reopen and conversion', async () => {
		const { root, ll } = await mountComposer(1280);
		await page.getByRole('button', { name: /Insert quotation/ }).click();
		await page.getByRole('textbox').nth(1).fill('10:30');
		document
			.querySelector<HTMLTextAreaElement>('#transcript-text')!
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await tick();
		const clip = globalState.getSpeechClips[0];
		const quote = clip.parts.find((part) => part.type === 'citation')!;
		expect(quote.text).toBe('10:30');
		root.querySelector<HTMLButtonElement>('[data-transcript-id]')!.click();
		await tick();
		await expect.element(page.getByRole('textbox').nth(1)).toHaveValue('10:30');
		root
			.querySelector<HTMLButtonElement>(
				'button[aria-label="' + ll.editor.convertQuotationToText() + '"]'
			)!
			.click();
		await tick();
		expect(clip.parts.find((part) => part.id === quote.id)).toMatchObject({
			type: 'text',
			text: '10:30'
		});
		root
			.querySelector<HTMLButtonElement>(
				'button[aria-label="' + ll.editor.convertToQuotation() + '"]'
			)!
			.click();
		await tick();
		expect(clip.parts.find((part) => part.id === quote.id)).toMatchObject({
			type: 'citation',
			text: '10:30'
		});
	});

	test.each([390, 1280])('creates and edits one mixed segment at width %i', async (width) => {
		const { history, ll } = await mountComposer(width);
		await page.getByRole('textbox').fill('Opening ');
		if (width < 1024) {
			await page.getByRole('button', { name: 'Inspector', exact: true }).click();
			await expect
				.element(page.getByRole('button', { name: /Automatic transcription/ }))
				.toBeVisible();
			await page
				.getByRole('dialog')
				.getByRole('button', { name: ll.common.close(), exact: true })
				.click();
			await page.viewport(844, 390);
			await page.viewport(390, 800);
			await expect.element(page.getByRole('textbox')).toHaveValue('Opening ');
		}

		await page.getByRole('button', { name: /Insert quotation/ }).click();
		await page.getByRole('textbox').nth(1).fill('Quote');
		await page.getByRole('button', { name: /Insert verse/ }).click();
		await page.getByRole('button', { name: 'W1V1-2', exact: true }).click();
		await page
			.getByRole('dialog')
			.getByRole('button', { name: 'Insert verse', exact: true })
			.click();
		await tick();
		const last = document.querySelector<HTMLTextAreaElement>('#transcript-text')!;
		if (width < 1024) await page.getByRole('button', { name: 'Add subtitle', exact: true }).click();
		else last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await tick();
		expect(globalState.getSpeechClips).toHaveLength(1);
		const clip = globalState.getSpeechClips[0];
		expect(clip.parts).toContainEqual(expect.objectContaining({ type: 'citation', text: 'Quote' }));
		expect(clip.parts).toContainEqual(
			expect.objectContaining({
				type: 'quran',
				reference: { surah: 1, verse: 1, startWord: 2, endWord: 2 }
			})
		);
		expect(clip.endTime).toBe(3000);
		const beforeUndo = history.checkpoint();
		expect(history.undo()).toBe(true);
		expect(beforeUndo()).toBe(false);
		const beforeRedo = history.checkpoint();
		await tick();
		expect(beforeRedo()).toBe(true);
		expect(history.redo()).toBe(true);
		expect(beforeRedo()).toBe(false);
		const afterRedo = history.checkpoint();
		await tick();
		expect(afterRedo()).toBe(true);
		if (width < 1024) {
			await page.getByRole('button', { name: ll.editor.subtitles(), exact: true }).click();
		}

		document.querySelector<HTMLButtonElement>('[data-transcript-id]')!.click();
		await tick();
		await page.getByRole('textbox').first().fill('New start ');
		expect(clip.text).toContain('New start');
		expect(clip.parts).toContainEqual(
			expect.objectContaining({
				type: 'quran',
				reference: { surah: 1, verse: 1, startWord: 2, endWord: 2 }
			})
		);
	});
});
