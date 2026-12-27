import { describe, expect, it } from 'vitest';
import type { Project } from '$lib/classes/project/Project';
import { reviewTranslation } from '$lib/editor/translations/translationEdits';
import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { coverage, translationRows } from '$lib/editor/translations/coverage';

const en = new Edition('', 'en', '', 'English', 'ltr', '', '', '', '');
const source = 'one two two three four';
/** @param {number} start Premier mot arabe. @param {number} end Dernier mot arabe. @param {number} a Début traduit. @param {number} b Fin traduite. @returns {SubtitleClip} Partie du verset. */
function part(start: number, end: number, a: number, b: number): SubtitleClip {
	const t = new VerseTranslation(source, 'reviewed');
	t.selectRange(source, a, b);
	return Object.assign(Object.create(SubtitleClip.prototype), {
		surah: 1,
		verse: 1,
		startWordIndex: start,
		endWordIndex: end,
		isLastWordsOfVerse: end === 3,
		translations: { en: t }
	});
}
describe('verse coverage', () => {
	it('uses positions even with repeated words and preserves surviving styles and links', () => {
		const t = new VerseTranslation(source, 'reviewed');
		t.wbwRanges = [
			{ arabicWordIndex: 0, startUnitIndex: 1, endUnitIndex: 2 },
			{ arabicWordIndex: 1, startUnitIndex: 4, endUnitIndex: 4 }
		];
		t.inlineStyleRuns = [
			{ startWordIndex: 2, endWordIndex: 3, bold: true, italic: false, underline: false }
		];
		t.selectRange(source, 2, 3);
		expect(t.text).toBe('two three');
		expect(t.wbwRanges).toEqual([{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 0 }]);
		expect(t.inlineStyleRuns[0]).toMatchObject({ startWordIndex: 0, endWordIndex: 1, bold: true });
		t.selectRange(source, 1, 3);
		expect(t.wbwRanges[0].startUnitIndex).toBe(1);
		t.selectRange(source, 2, 2);
		t.selectRange(source, 1, 1);
		expect(t.wbwRanges).toEqual([]);
		expect(t.inlineStyleRuns).toEqual([]);
	});
	it('separates recitations, restarts and non-contiguous Arabic', () => {
		const rows = translationRows([
			part(0, 1, 0, 1),
			part(2, 3, 2, 4),
			part(0, 1, 0, 1),
			part(0, 1, 0, 1),
			part(3, 3, 4, 4)
		]);
		expect(rows.map((r) => r.parts.length)).toEqual([2, 2, 1, 1, 1]);
		expect(rows[3].overlap).toBeNull();
	});
	it('allows translated repetitions only where the Arabic overlaps', () => {
		const a = part(0, 1, 0, 2);
		const b = part(1, 3, 2, 4);
		expect(translationRows([a, b])[0].parts).toEqual([a, b]);
		expect(coverage([a, b], en, source)).toEqual([]);
		(b.translations.en as VerseTranslation).selectRange(source, 3, 4);
		expect(coverage([a, b], en, source)).toEqual([{ kind: 'mismatch', indices: [0, 1] }]);
		expect(b.translations.en.status).toBe('reviewed');
	});
	it('limits diagnostics to comparable bounds', () => {
		const a = part(1, 1, 1, 1),
			b = part(2, 2, 3, 3);
		const gap = coverage([a, b], en, source);
		expect(gap).toEqual([{ kind: 'gap', start: 2, end: 2, indices: [0, 1] }]);
		const duplicate = coverage([part(0, 1, 0, 2), part(2, 3, 2, 4)], en, source);
		expect(duplicate[0]).toMatchObject({ kind: 'duplicate', start: 2, end: 2 });
		(a.translations.en as VerseTranslation).isBruteForce = true;
		expect(coverage([a, b], en, source)).toEqual([]);
	});
});

/** @param {(SubtitleClip | PredefinedSubtitleClip)[]} clips Passages ordonnés. @returns {Project} Projet minimal pour tester la propagation. */
function recitation(...clips: (SubtitleClip | PredefinedSubtitleClip)[]): Project {
	const track = { clips, locked: false };
	return {
		kind: 'recitation',
		content: {
			timeline: {
				getSubtitleTrack: () => track,
				getRecitationTrack: () => track,
				translations: {}
			},
			projectTranslation: {
				versesTranslations: { en: { '1:1': source } },
				updateProjectPercentage: () => {}
			}
		}
	} as unknown as Project;
}

describe('reviewing consecutive translations', () => {
	it('starts the intermediate part, waits for review, then completes and readjusts the final part', () => {
		const first = part(0, 0, 0, 1),
			middle = part(1, 1, 0, 0),
			last = part(2, 3, 0, 4);
		const project = recitation(first, middle, last);
		const b = middle.translations.en as VerseTranslation,
			c = last.translations.en as VerseTranslation;
		b.status = 'to review';
		c.status = 'ai error';
		reviewTranslation(project, first, en);
		expect(b).toMatchObject({
			startWordIndex: 2,
			endWordIndex: 4,
			status: 'to review',
			text: 'two three four'
		});
		expect(c.status).toBe('ai error');
		b.selectRange(source, 2, 2);
		reviewTranslation(project, middle, en);
		expect(c).toMatchObject({
			startWordIndex: 3,
			endWordIndex: 4,
			status: 'automatically trimmed',
			text: 'three four'
		});
		b.selectRange(source, 2, 3);
		reviewTranslation(project, middle, en);
		expect(c.text).toBe('four');
	});
	it('copies exact repetitions including annotations and continues from the last repetition', () => {
		const a = part(0, 1, 0, 1),
			b = part(0, 1, 0, 4),
			c = part(2, 3, 0, 4);
		b.translations.en.status = c.translations.en.status = 'to review';
		const first = a.translations.en as VerseTranslation;
		first.wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 1 }];
		reviewTranslation(recitation(a, b, c), a, en);
		expect(b.translations.en).toMatchObject({
			text: 'one two',
			status: 'reviewed',
			wbwRanges: first.wbwRanges
		});
		expect((b.translations.en as VerseTranslation).wbwRanges).not.toBe(first.wbwRanges);
		expect(c.translations.en.text).toBe('two three four');
	});
	it('does not propagate a reviewed translation across a recitation formula', () => {
		const first = part(0, 1, 0, 1);
		const formula = new PredefinedSubtitleClip(1000, 1500, 'Basmala');
		const repeated = part(0, 1, 2, 4);
		first.translations.en.status = repeated.translations.en.status = 'to review';
		const before = repeated.translations.en.toJSON();

		reviewTranslation(recitation(first, formula, repeated), first, en);

		expect(first.translations.en.status).toBe('reviewed');
		expect(repeated.translations.en.toJSON()).toEqual(before);
	});
	it('reviews an SRT cue without copying its text to a repeated verse', () => {
		const edition = new Edition('srt-test', 'SRT', '', 'English', 'ltr', 'srt-import', '', '', '');
		const first = part(0, 1, 0, 1);
		const repeated = part(0, 1, 0, 1);
		const next = new VerseTranslation('', 'to translate');
		next.isBruteForce = true;
		first.translations[edition.name] = new VerseTranslation('From the file', 'fetched');
		repeated.translations[edition.name] = next;

		reviewTranslation(recitation(first, repeated), first, edition);

		expect(first.translations[edition.name].status).toBe('reviewed');
		expect(repeated.translations[edition.name]).toMatchObject({
			text: '',
			status: 'to translate',
			isBruteForce: true
		});
	});
	it.each(['reviewed', 'completed by default', 'ai trimmed', 'fetched'] as const)(
		'protects a %s neighbor',
		(status) => {
			const a = part(0, 1, 0, 1),
				b = part(2, 3, 1, 3);
			b.translations.en.status = status;
			reviewTranslation(recitation(a, b), a, en);
			expect(b.translations.en).toMatchObject({ text: 'two two three', status });
		}
	);
	it('ignores discontinuities, different verses, manual sources and locks', () => {
		const a = part(0, 1, 0, 1),
			b = part(3, 3, 0, 4);
		b.translations.en.status = 'to review';
		const project = recitation(a, b);
		reviewTranslation(project, a, en);
		b.startWordIndex = 2;
		b.verse = 2;
		reviewTranslation(project, a, en);
		b.verse = 1;
		(a.translations.en as VerseTranslation).isBruteForce = true;
		reviewTranslation(project, a, en);
		(a.translations.en as VerseTranslation).isBruteForce = false;
		project.content.timeline.getSubtitleTrack().locked = true;
		reviewTranslation(project, a, en);
		expect(b.translations.en).toMatchObject({ text: source, status: 'to review' });
	});
});

it.each(['reviewed', 'to review'] as const)(
	'only recalculates a manual neighbor returned to review, status %s',
	(status) => {
		const a = part(0, 1, 0, 1),
			b = part(2, 3, 2, 4);
		const t = b.translations.en as VerseTranslation;
		t.status = status;
		t.manuallyEdited = true;
		t.isBruteForce = true;
		t.text = 'My own wording';
		t.wbwRanges = [{ arabicWordIndex: 0, startUnitIndex: 0, endUnitIndex: 1 }];
		const before = t.toJSON();
		reviewTranslation(recitation(a, b), a, en);
		if (status === 'reviewed') expect(t.toJSON()).toEqual(before);
		else
			expect(t).toMatchObject({
				text: 'two three four',
				isBruteForce: false,
				manuallyEdited: false,
				status: 'automatically trimmed',
				wbwRanges: []
			});
	}
);
